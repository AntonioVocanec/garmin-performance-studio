import json
import unicodedata
from contextlib import closing, nullcontext
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_DOWN
from .engine import KEYS, LABEL_KEYS, rescale_snapshot, decimal, fixed, nutrition_factor, quantity_units, scaled, text, total
from .cooking import allocated_recipe_units, cooking_plan
from . import fiber, macros, usda_carbs
from .usda_quality import resolved_food
from .models import OPTIONAL_MEALS, RECIPE_DETAIL_FIELDS
from .repository import DomainError, Repository, dumps, now, one, rows, uid
from .normalization import nutrition_metadata, comparison, comparable_snapshot, combined_status
from .availability import lot_availability, available_lots
from .micronutrients import food_micros, combine_micros, scale_micros, identified_micros, recipe_detail_nutrients, declared_micros, explain_gaps, catalogue_reference


def frozen_foods(db, recipe_version_id):
    records = rows(db, 'SELECT food_snapshot_json FROM nutrition_recipe_ingredients '
                       'WHERE version_id=? ORDER BY position', (recipe_version_id,))
    return [usda_carbs.project(json.loads(record['food_snapshot_json'])) for record in records]


def check_picked_revision(food, expected):
    if expected is not None and food['version'] != expected:
        raise DomainError('Deklaracija je u međuvremenu izmijenjena. Osvježi popis i ponovno odaberi namirnicu.', 409, {'code':'food_selection_changed'})


def recipe_display_quantity(ingredient, food):
    if ingredient.get('quantityInputUnit') == 'g' and food['unit']=='piece' and food.get('gramsPerUnit'):
        return {'unit':'g','quantity':text(Decimal(ingredient['quantity'])*Decimal(food['gramsPerUnit']))}
    return {'unit':food['unit'],'quantity':ingredient['quantity']}


def ingredient_source(food):
    return {'foodId': food['id'], 'foodVersion': food['version'],
            'nutritionVersionId': food['nutritionVersionId'], 'source': food['source'],
            'sourceId': food.get('sourceId'), 'state': food['state'],
            'nutritionData': food.get('nutritionData', {})}


class NutritionService:
    def __init__(self, connection, today, garmin_goals=None):
        self.repo = Repository(connection)
        self.connection = connection
        self.today = today
        self.garmin_goals = garmin_goals

    def profile(self, db):
        found = rows(db, 'SELECT * FROM nutrition_profiles WHERE id=1')
        return {**json.loads(found[0]['data_json']), 'version': found[0]['version']} if found else {'version': 0}

    def save_profile(self, data):
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            profile = self.profile(db)
            if profile['version'] != data['expectedVersion']:
                raise DomainError('Profil je u međuvremenu izmijenjen.')
            validate_grams = 'macroShares' in data and data['macroShares'] is None
            data = {**{field: profile[field] for field in (*LABEL_KEYS, 'calorieGoalMode', 'calorieAdjustment', 'macroShares', 'micronutrientGoals') if field in profile}, **data}
            adjustment = data.get('calorieAdjustment', 0)
            if str(data['effectiveDate']) < str(self.today()):
                if adjustment != profile.get('calorieAdjustment', 0):
                    raise DomainError('Za promjenu prilagodbe odaberi današnji ili budući datum.', 422)
                # A profile edit on an older day must not apply today's preference to that day.
                day = date.fromisoformat(str(data['effectiveDate']))
                adjustment = next(self.target_periods(db, day, day))[1].get('calorieAdjustment', 0)
            version = profile['version'] + 1
            for field in ('mealSettings', 'mealTargets', 'ignoreDiaryStockShortages', 'ignoreSupplementStockShortages'):
                if field in profile:
                    data = {**data, field: profile[field]}
            db.execute('INSERT INTO nutrition_profiles VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET data_json=excluded.data_json,version=excluded.version', (dumps(data), version))
            targets = {key:data.get(key) for key in ('calories', *KEYS[1:])}
            shares = data.get('macroShares')
            if shares:
                targets['macroShares'] = shares
            elif validate_grams and data.get('calorieGoalMode') != 'garmin' and data.get('calories'):
                energy = sum(Decimal(str(data.get(key) or 0)) * factor for key, factor in (('carbs', 4), ('protein', 4), ('fat', 9)))
                if energy > Decimal(str(data['calories'])):
                    raise DomainError('Uskladi makronutrijente s kalorijskim ciljem.', 422)
            if data.get('micronutrientGoals'):
                targets['micronutrientGoals'] = data['micronutrientGoals']
            if data.get('calorieGoalMode') == 'garmin':
                targets['calorieGoalMode'] = 'garmin'
                if adjustment:
                    targets['calorieAdjustment'] = str(adjustment)
            db.execute('INSERT INTO nutrition_target_periods VALUES (?,?) ON CONFLICT(effective_date) DO UPDATE SET data_json=excluded.data_json',
                       (str(data['effectiveDate']), dumps(targets)))
            return {**data, 'version': version}

    def save_meal_settings(self, data):
        return self._update_profile_settings(data['expectedVersion'], mealSettings=data['meals'], mealTargets=data['targets'])

    def save_diary_stock_preference(self, data):
        return self._update_profile_settings(data['expectedVersion'], ignoreDiaryStockShortages=data['ignoreDiaryStockShortages'])

    def _update_profile_settings(self, expected_version, **settings):
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            profile = self.profile(db)
            version = profile.pop('version')
            if version != expected_version:
                raise DomainError('Profil je u međuvremenu izmijenjen. Osvježi prehranu i pokušaj ponovno.')
            if ('mealSettings' in settings and not OPTIONAL_MEALS <= settings['mealSettings'].keys()
                    and OPTIONAL_MEALS & profile.get('mealSettings', {}).keys()):
                raise DomainError('Osvježi aplikaciju prije spremanja postavki dodatnih obroka.')
            profile.update(settings)
            db.execute('INSERT INTO nutrition_profiles VALUES (1,?,?) ON CONFLICT(id) DO UPDATE '
                       'SET data_json=excluded.data_json,version=excluded.version', (dumps(profile), version + 1))
            return {**profile, 'version': version + 1}

    @staticmethod
    def meal_enabled(settings, meal):
        return settings.get(meal, {}).get('enabled', meal not in OPTIONAL_MEALS)

    def _require_enabled_meal(self, db, meal):
        settings = self.profile(db).get('mealSettings', {})
        if not self.meal_enabled(settings, meal):
            raise DomainError('Odabrani obrok je isključen u postavkama. Odaberi uključen obrok.')

    def food(self, db, food_id):
        f = one(db, 'SELECT f.*, EXISTS(SELECT 1 FROM nutrition_food_barcodes b WHERE b.food_id=f.id) '
                    'AS barcode_linked FROM nutrition_foods f WHERE f.id=?', (food_id,))
        v = rows(db, 'SELECT * FROM nutrition_nutrition_versions WHERE food_id=? ORDER BY rowid DESC LIMIT 1', (food_id,))
        values = rows(db, 'SELECT * FROM nutrition_nutrient_values WHERE version_id=?', (v[0]['id'],)) if v else []
        return self._food_data(f, v[0] if v else None, values)

    @staticmethod
    def _food_data(f, version, values):
        nutrients = {k: None for k in KEYS}
        micros = {}
        for n in values:
            if n['nutrient'].startswith('micro:'):micros[n['nutrient'][6:]]={'value':text(decimal(n['value'])),'unit':n['unit']}
            else:nutrients[n['nutrient']] = text(decimal(n['value']))
        metadata = json.loads(version['metadata_json']) if version and version['metadata_json'] else {}
        nutrients['fiber'] = fiber.declared(nutrients, metadata)
        comparable, status = comparison(nutrients, metadata)
        food = {'id': f['id'], 'name': f['name'], 'state': f['state'], 'unit': f['unit'], 'version': f['version'], 'gramsPerUnit': text(decimal(f['grams_per_unit'])) if f['grams_per_unit'] else None, 'minimumQuantity': text(decimal(f['minimum_quantity'])), 'allergens': json.loads(f['allergens_json']), 'allergensKnown':bool(f['allergens_known']),'dietaryTags':json.loads(f['dietary_tags_json']), 'micronutrients':declared_micros(micros, metadata), 'nutrients': nutrients, 'source': version['source'] if version else None, 'sourceId': version['source_id'] if version else None, 'nutritionVersionId': version['id'] if version else None,'retrievedAt':version['retrieved_at'] if version else None,
                'nutritionData':metadata, 'comparableNutrients':comparable, 'carbComparison':status}

        if f['barcode_linked']:
            food['barcodeLinked'] = True
        return resolved_food(food)

    def foods(self, db, *, planner=False):
        if db.in_transaction:
            return self._foods(db, planner=planner)
        with db:
            db.execute('BEGIN')
            return self._foods(db, planner=planner)

    def _foods(self, db, *, planner=False):
        active = rows(db, 'SELECT f.*, f.id IN (SELECT food_id FROM nutrition_food_barcodes) AS barcode_linked '
                          'FROM nutrition_foods f WHERE f.archived=0 ORDER BY f.name')
        versions = {v['food_id']: v for v in rows(db,
            'SELECT v.* FROM nutrition_nutrition_versions v JOIN nutrition_foods f ON f.id=v.food_id '
            'WHERE f.archived=0 AND v.rowid IN (SELECT MAX(rowid) FROM nutrition_nutrition_versions GROUP BY food_id)')}
        values = {}
        ids = [v['id'] for v in versions.values()]
        for start in range(0, len(ids), 500):
            batch = ids[start:start + 500]
            marks = ','.join('?' for _ in batch)
            for n in rows(db, f'SELECT * FROM nutrition_nutrient_values WHERE version_id IN ({marks})', batch):
                values.setdefault(n['version_id'], []).append(n)
        foods = []
        for f in active:
            version = versions.get(f['id'])
            foods.append(self._food_data(f, version, values.get(version['id'], ()) if version else ()))
        if planner:
            for food in foods:
                quantity = Decimal(1 if food['unit'] == 'piece' else 100)
                factor = nutrition_factor(quantity, food)
                nutrients = scaled(food['nutrients'], factor) if factor is not None else dict.fromkeys(KEYS)
                info = fiber.coverage([nutrients['fiber']], estimated=bool(food.get('declaredNutrients')))
                if factor is not None:
                    info.update(fiber.recipe_references([food], [quantity], [nutrients], Decimal(1)))
                food['plannerNutrition'] = dict(nutrients=nutrients, fiberInfo=info,
                                                macroInfo=macros.recipe([(food, quantity)], Decimal(1)))
        return foods

    def barcode_food(self, db, code):
        matches = rows(db, 'SELECT b.food_id FROM nutrition_food_barcodes b '
                           'JOIN nutrition_foods f ON f.id=b.food_id WHERE b.gtin=? AND f.archived=0', (code,))
        return self.food(db, matches[0]['food_id']) if matches else None

    def save_barcode_food(self, code, data, key, *, existing=False):
        def save(db, _operation):
            linked = self.barcode_food(db, code)
            if linked and existing and linked['id'] == data['foodId']:
                return linked
            if linked:
                raise DomainError('Barkod je već povezan s namirnicom. Ponovno pretraži kod.')
            if existing:
                food = one(db, 'SELECT id FROM nutrition_foods WHERE id=? AND archived=0', (data['foodId'],))
                food = self.food(db, food['id'])
            else:
                food = self.write_food(db, data)
            db.execute('INSERT INTO nutrition_food_barcodes VALUES (?,?) '
                       'ON CONFLICT(gtin) DO UPDATE SET food_id=excluded.food_id', (code, food['id']))
            return self.food(db, food['id'])
        return self.repo.operation('barcode_link', key, {'code':code, 'existing':existing, 'data':data}, save)

    def save_food(self, data, food_id=None):
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            return self.write_food(db, data, food_id)

    @staticmethod
    def require_active_food(db, food_id):
        row = one(db, 'SELECT archived FROM nutrition_foods WHERE id=?', (food_id,))
        if row['archived']:
            raise DomainError('Namirnica je uklonjena iz kataloga. Osvježi popis i ponovno odaberi namirnicu.')

    def archive_food(self, food_id, expected_version):
        # A catalogue removal is not a stock transaction or a history deletion.
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            food = one(db, 'SELECT archived,version FROM nutrition_foods WHERE id=?', (food_id,))
            if food['archived'] and food['version'] == expected_version + 1:
                return {'id': food_id, 'archived': True, 'version': food['version']}
            if food['archived'] or food['version'] != expected_version:
                raise DomainError('Namirnica je već uklonjena ili izmijenjena. Osvježi katalog.')
            if db.execute('SELECT 1 FROM nutrition_inventory_lots WHERE food_id=? AND quantity>0 LIMIT 1', (food_id,)).fetchone():
                raise DomainError('Namirnica još ima fizičku zalihu. Prvo ispravi ili otpiši zalihu.')
            if db.execute('SELECT 1 FROM nutrition_inventory_reservations r JOIN nutrition_inventory_lots l ON l.id=r.lot_id '
                          'WHERE l.food_id=? LIMIT 1', (food_id,)).fetchone():
                raise DomainError('Namirnica ima rezerviranu zalihu. Prvo riješi rezervaciju.')
            recipe = db.execute("""
                SELECT r.name FROM nutrition_recipe_ingredients i
                JOIN nutrition_recipe_versions v ON v.id=i.version_id
                JOIN nutrition_recipes r ON r.id=v.recipe_id
                WHERE i.food_id=? AND r.archived=0 AND v.version_number=r.version
                ORDER BY r.name LIMIT 1
            """, (food_id,)).fetchone()
            if recipe:
                raise DomainError(f'Namirnicu koristi aktivni recept „{recipe[0]}”. Prvo zamijeni sastojak u receptu.')
            if db.execute("""
                SELECT 1 FROM nutrition_recipe_ingredients i JOIN nutrition_meal_plan_entries p
                    ON p.recipe_version_id=i.version_id WHERE i.food_id=? AND p.status IN ('planned','prepared')
                UNION ALL SELECT 1 FROM nutrition_recipe_ingredients i JOIN nutrition_prep_schedule p
                    ON p.recipe_version_id=i.version_id WHERE i.food_id=? AND p.status='planned'
                LIMIT 1
            """, (food_id, food_id)).fetchone():
                raise DomainError('Namirnica je u aktivnom planu obroka ili pripreme. Prvo izmijeni taj plan.')
            if db.execute('SELECT 1 FROM nutrition_shopping_items WHERE food_id=? AND received=0 LIMIT 1', (food_id,)).fetchone():
                raise DomainError('Namirnica je na otvorenom popisu kupovine. Prvo je ukloni s popisa.')
            db.execute('UPDATE nutrition_foods SET archived=1,version=version+1 WHERE id=?', (food_id,))
            return {'id': food_id, 'archived': True, 'version': expected_version + 1}

    def create_reviewed_food(self, data, key, allow_duplicate):
        is_norway=bool((data.get('nutritionData') or {}).get('matvaretabellen'))
        prefix='Matvaretabellen %' if is_norway else 'USDA FoodData Central%'
        def write(db, _operation):
            if not allow_duplicate and db.execute(
                "SELECT 1 FROM nutrition_nutrition_versions v JOIN nutrition_foods f ON f.id=v.food_id "
                "WHERE f.archived=0 AND v.source_id=? AND v.source LIKE ? "
                "AND v.rowid=(SELECT MAX(rowid) FROM nutrition_nutrition_versions WHERE food_id=f.id)",
                (data['sourceId'],prefix)).fetchone():
                raise DomainError('Ovaj zapis vec postoji. Odaberi postojecu namirnicu ili potvrdi novi unos.' if is_norway
                                  else 'Ovaj FDC zapis vec postoji. Odaberi postojeci ili potvrdi novi unos.')
            return self.write_food(db, data)
        kind='matvaretabellen_food_create' if is_norway else 'usda_food_create'
        return self.repo.operation(kind, key, {**data, 'allowDuplicate':allow_duplicate}, write)

    def write_food(self, db, data, food_id=None):
        old = None
        if food_id:
            self.require_active_food(db, food_id)
            old = self.food(db, food_id)
            if old['version'] != data['expectedVersion']:
                raise DomainError('Namirnica je u međuvremenu izmijenjena.')
            if old['unit'] != data['unit']:
                raise DomainError('Za drugu inventarnu jedinicu kreiraj novu namirnicu.')
            data = {**data, 'nutrients': {**{field: old.get('declaredNutrients', old['nutrients'])[field] for field in LABEL_KEYS}, **data['nutrients']}}
            db.execute('UPDATE nutrition_foods SET name=?,state=?,grams_per_unit=?,minimum_quantity=?,allergens_json=?,version=version+1 WHERE id=?', (data['name'].strip(), data['state'], fixed(data['gramsPerUnit']) if data['gramsPerUnit'] else None, fixed(data['minimumQuantity']), dumps(data['allergens']), food_id))
        else:
            food_id = uid()
            db.execute('INSERT INTO nutrition_foods (id,name,state,unit,grams_per_unit,minimum_quantity,allergens_json) VALUES (?,?,?,?,?,?,?)', (food_id, data['name'].strip(), data['state'], data['unit'], fixed(data['gramsPerUnit']) if data['gramsPerUnit'] else None, fixed(data['minimumQuantity']), dumps(data['allergens'])))
        version_id = uid()
        db.execute('UPDATE nutrition_foods SET allergens_known=?,dietary_tags_json=? WHERE id=?',(int(data.get('allergensKnown',False)),dumps(data.get('dietaryTags',[])),food_id))
        metadata = nutrition_metadata(data)
        old_meta=old['nutritionData'] if old else {}
        same_source=bool(old_meta.get('matvaretabellen') and old['sourceId']==data['sourceId'] and old['source']==data['source'])
        # A legacy editor can omit provider-specific fields. Its free-text source
        # and missing piece mass must not detach a verified label from its food.
        if old_meta.get('matvaretabellen') and not same_source:
            raise DomainError('Za drugi izvor spremi zasebnu namirnicu.',422)
        if same_source and data['unit'] != 'g' and not data.get('gramsPerUnit'):
            raise DomainError('Za ovaj izvor upisi potvrdenu masu po inventarnoj jedinici.',422)
        if same_source and (metadata.get('usda') or metadata.get('openFoodFacts') or data.get('labelPhoto') or metadata.get('basis') != '100g'):
            raise DomainError('Za ovaj zapis zadrzi jedan izvor na 100 g.',422)
        if same_source and not metadata.get('matvaretabellen'):
            metadata.update({k:old_meta[k] for k in ('matvaretabellen','basis','carbDefinition','energyMethod','originalValues')})
        if metadata.get('matvaretabellen'):
            from .providers import matvaretabellen
            supplied=metadata['matvaretabellen']
            if same_source:
                reference=old_meta['matvaretabellen']
                observations=old_meta['originalValues']
            else:
                verified=matvaretabellen.draft(data['sourceId']).model_dump()
                reference=verified['nutritionData']['matvaretabellen']
                observations=verified['nutritionData']['originalValues']
            if any(supplied[k]!=reference[k] for k in ('foodId','description','release','url')):
                raise DomainError('Izvor Matvaretabellen ne odgovara odabranom zapisu.',422)
            values=reference['nutrients']
            def numeric(v):return None if v is None else Decimal(str(v))
            modified=any(numeric(data['nutrients'].get(k))!=numeric(values.get(k)) for k in KEYS)
            # Original micros and all source observations remain a separate immutable reference.
            if same_source:
                baseline_micros=old_meta.get('matvaretabellenOriginalMicros',{})
            else:
                baseline_micros=verified.get('micronutrients',{})
            def micros_key(rows):return {k:(numeric(v['value']),v['unit']) for k,v in rows.items()}
            metadata['matvaretabellenOriginalMicros']=baseline_micros
            modified=modified or micros_key(data.get('micronutrients',{}))!=micros_key(baseline_micros)
            modified=modified or data['name'].strip()!=reference['description'] or data['state']!='label'
            modified=modified or metadata['carbDefinition']!=('eu_available' if values.get('carbs') is not None else 'unknown')
            modified=modified or metadata['energyMethod']!=('declared' if values.get('kcal') is not None else 'unknown')
            metadata['matvaretabellen']={**reference,'modified':modified}
            metadata['originalValues']=observations
        # Presentation preference is versioned with the selected food, not with stock.
        # Older clients omit it, so they must not reset an explicitly chosen preference.
        if data['unit'] == 'piece' and data['gramsPerUnit'] and metadata['basis'] == '100g':
            prior_preference = old['nutritionData'].get('preferredQuantityUnit') if old else None
            if metadata.get('preferredQuantityUnit') is None and prior_preference:
                metadata['preferredQuantityUnit'] = prior_preference
        if metadata.get('preferredQuantityUnit') is None:
            metadata.pop('preferredQuantityUnit', None)
        from .catalog_quality import retain_origins
        retain_origins(data, metadata, old)
        if metadata.get('matvaretabellen'):
            # Retain exact per-field provenance even on first save, where an old
            # form (or a new import with manual corrections) has no previous row.
            edited = {key: 'manual' for key, value in data['nutrients'].items()
                      if value is not None and numeric(value) != numeric(values.get(key))}
            original_micros = micros_key(baseline_micros)
            edited.update({'micro:' + key: 'manual'
                           for key, reading in micros_key(data.get('micronutrients', {})).items()
                           if original_micros.get(key) != reading})
            if edited:
                metadata.setdefault('fieldOrigins', {}).update(edited)
        image = data.get('labelPhoto')
        if image:
            if metadata.get('usda') or metadata.get('openFoodFacts') or metadata.get('matvaretabellen'):
                raise DomainError('Fotografiranu deklaraciju spremi kao zaseban izvor.', 422)
            if old and metadata['basis'] != old['nutritionData'].get('basis', '100g'):
                raise DomainError('Osnovica fotografije ne odgovara postojećoj deklaraciji.', 422)
            metadata['labelPhotoVersion'] = version_id
            if data.get('labelIcon'):
                metadata['labelIcon'] = data['labelIcon']
        elif old and old['nutritionData'].get('labelPhotoVersion') and data['source'] == old['source']:
            metadata['labelPhotoVersion'] = old['nutritionData']['labelPhotoVersion']
            if old['nutritionData'].get('labelIcon'):
                metadata['labelIcon'] = old['nutritionData']['labelIcon']
        db.execute('INSERT INTO nutrition_nutrition_versions (id,food_id,source,source_id,retrieved_at,metadata_json) VALUES (?,?,?,?,?,?)', (version_id, food_id, data['source'], data.get('sourceId'), now(), dumps(metadata)))
        if image:
            from .food_label_photos import attach
            attach(db, version_id, image)
        for key, value in data['nutrients'].items():
            if value is not None:
                db.execute('INSERT INTO nutrition_nutrient_values VALUES (?,?,?,?)', (version_id, key, fixed(value), 'kcal' if key == 'kcal' else 'g'))
        for key,value in data.get('micronutrients',{}).items():
            db.execute('INSERT INTO nutrition_nutrient_values VALUES (?,?,?,?)',(version_id,'micro:'+key,fixed(value['value']),value['unit']))
        return self.food(db, food_id)

    def change(self, db, operation, lot_id, delta, reason, event_date=None):
        lot = one(db, 'SELECT * FROM nutrition_inventory_lots WHERE id=?', (lot_id,))
        if lot['quantity'] + delta < 0:
            raise DomainError('Nedostatne zalihe. Osvježi pregled.')
        db.execute('UPDATE nutrition_inventory_lots SET quantity=quantity+?,version=version+1 WHERE id=?', (delta, lot_id))
        # Explicit undo may return stock to a previously empty, removed food.
        # Keep restored physical stock visible in the ordinary catalogue.
        if delta > 0 and lot['food_id']:
            db.execute('UPDATE nutrition_foods SET archived=0,version=version+1 WHERE id=? AND archived=1', (lot['food_id'],))
        day = str(event_date or self.today())
        db.execute('INSERT INTO nutrition_inventory_transactions(id,operation_id,lot_id,delta,reason,event_date) VALUES (?,?,?,?,?,?)', (uid(), operation, lot_id, delta, reason, day))

    def receive(self, db, op, data, *, allow_archived=False):
        if not allow_archived:
            self.require_active_food(db, data['foodId'])
        food = self.food(db, data['foodId'])
        lot_id = uid()
        quantity = fixed(data['quantity'])
        received_on = data.get('receivedOn') or self.today()
        if str(received_on) > str(self.today()):
            raise DomainError('Primitak ne može biti u budućnosti.', 422)
        if quantity <= 0:
            raise DomainError('Količina je premala.', 422)
        db.execute('INSERT INTO nutrition_inventory_lots (id,food_id,quantity,initial_quantity,unit,location,received_at,cost) VALUES (?,?,?,?,?,?,?,?)', (lot_id, food['id'], 0, quantity, food['unit'], data['location'], now(), fixed(data['cost'],10000) if data.get('cost') is not None else None))
        db.execute('UPDATE nutrition_inventory_lots SET available_on=? WHERE id=?', (str(received_on), lot_id))
        self.change(db, op, lot_id, quantity, 'receipt', received_on)
        if data.get('cost') is not None:
            db.execute('INSERT INTO nutrition_price_history VALUES (?,?,?,?,?,?,?,?)', (uid(), food['id'], quantity, food['unit'], fixed(data['cost'],10000), 'EUR', str(received_on), op))
        return {'lotId': lot_id}

    def inventory(self, db, as_of=None):
        if db.in_transaction:
            return self._inventory(db, as_of)
        with db:
            db.execute('BEGIN')
            return self._inventory(db, as_of)

    def _inventory(self, db, as_of=None):
        result = []
        day = as_of or self.today()
        lots = rows(db, 'SELECT l.*,f.name,b.snapshot_json AS batch_snapshot,v.recipe_id AS batch_recipe '
                        'FROM nutrition_inventory_lots l LEFT JOIN nutrition_foods f ON f.id=l.food_id '
                        'LEFT JOIN nutrition_prep_batches b ON b.id=l.batch_id '
                        'LEFT JOIN nutrition_recipe_versions v ON v.id=b.recipe_version_id '
                        'WHERE l.quantity>0 ORDER BY l.available_on,l.received_at,l.id')
        ledger = {}
        if lots:
            for event in rows(db,
                    'SELECT t.lot_id,t.event_date,SUM(t.delta) AS delta FROM nutrition_inventory_transactions t '
                    'JOIN nutrition_inventory_lots l ON l.id=t.lot_id WHERE l.quantity>0 AND l.available_on<=? '
                    'GROUP BY t.lot_id,t.event_date ORDER BY t.lot_id,t.event_date', (str(day),)):
                ledger.setdefault(event['lot_id'], []).append(event)
        for lot in lots:
            snapshot = lot.pop('batch_snapshot')
            recipe_id = lot.pop('batch_recipe')
            if lot['batch_id']:
                if not snapshot or recipe_id is None:
                    raise DomainError('Zapis nije pronađen.', 404)
                lot['name'] = json.loads(snapshot)['name']
                lot['recipeId'] = recipe_id
            availability = lot_availability(db, lot, day, events=ledger.get(lot['id'], ()))
            result.append({**lot, 'quantity': text(decimal(lot['quantity'])), 'cost': text(decimal(lot['cost'],10000)) if lot['cost'] is not None else None,
                           'receivedOn':availability['receivedOn'], 'dateKnown':availability['dateKnown'],
                           'availableQuantity':text(decimal(availability['available']))})
        return result

    def allocate(self, db, food_id, quantity, as_of):
        lots = available_lots(db, as_of, food_id=food_id)
        remaining = quantity
        allocations = []
        for lot in lots:
            take = min(remaining, lot['quantity'])
            if take:
                allocations.append({'lotId': lot['id'], 'quantity': take})
                remaining -= take
        return allocations, remaining

    def lot_change(self, kind, key, data):
        def action(db, op):
            lot = one(db, 'SELECT * FROM nutrition_inventory_lots WHERE id=?', (data['lotId'],))
            if lot['version'] != data['expectedVersion']:
                raise DomainError('Stanje lota je izmijenjeno.')
            quantity = fixed(data['quantity'])
            if quantity<=0 and kind!='adjustment':raise DomainError('Za potrošnju ili premještanje unesi pozitivnu količinu.',422)
            if kind == 'transfer':
                if not data.get('location'):
                    raise DomainError('Odaberi lokaciju.',422)
                if data['location'] == lot['location']:
                    raise DomainError('Odaberi lokaciju razlicitu od polazne.',422)
                new_id = uid()
                day = str(self.today())
                undated = db.execute('SELECT 1 FROM nutrition_inventory_transactions WHERE lot_id=? AND event_date IS NULL LIMIT 1', (lot['id'],)).fetchone()
                available_on = max(day, lot['available_on']) if lot['available_on'] and not undated else None
                cost = (fixed(decimal(lot['cost'], 10000) * quantity / lot['initial_quantity'], 10000)
                        if lot['cost'] is not None and lot['initial_quantity'] else None)
                db.execute('INSERT INTO nutrition_inventory_lots (id,food_id,batch_id,quantity,initial_quantity,unit,location,received_at,cost,available_on) VALUES (?,?,?,?,?,?,?,?,?,?)',
                           (new_id,lot['food_id'],lot['batch_id'],0,quantity,lot['unit'],data['location'],now(),cost,available_on))
                self.change(db,op,lot['id'],-quantity,'transfer')
                self.change(db,op,new_id,quantity,'transfer')
            elif kind == 'adjustment':
                self.change(db,op,lot['id'],quantity-lot['quantity'],data['reason'])
            else:
                self.change(db,op,lot['id'],-quantity,'waste: '+data['reason'])
            return {'ok':True}
        return self.repo.operation(kind,key,data,action)

    def _ingredient_prices(self, db, keys):
        # Older receipts stamped the entry day in price history. Their ledger still
        # records the actual receipt day; undated legacy prices retain their own date.
        prices = rows(db, """
            SELECT food_id, unit, quantity, cost, purchased_on FROM (
                SELECT p.food_id, p.unit, p.quantity, p.cost,
                       COALESCE(t.event_date,p.purchased_on) AS purchased_on,
                       ROW_NUMBER() OVER (PARTITION BY p.food_id,p.unit
                           ORDER BY COALESCE(t.event_date,p.purchased_on) DESC,p.rowid DESC) AS position
                FROM nutrition_price_history p
                LEFT JOIN nutrition_operations o ON o.id=p.operation_id
                LEFT JOIN nutrition_inventory_transactions t ON t.operation_id=p.operation_id AND t.reason='receipt'
                WHERE o.reversed_by IS NULL AND (p.food_id,p.unit) IN (
                    SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))
            ) WHERE position=1
        """, (dumps(list(keys)),))
        return {(p.pop('food_id'), p.pop('unit')): p for p in prices}

    def recipe_ingredient_price(self, db, food):
        key = (food['id'], food['unit'])
        return self._ingredient_prices(db, [key]).get(key)

    def active_recipes(self, db, *, choices=False):
        versions = rows(db, """
            SELECT v.*, json_extract(parent.data_json,'$.name') AS parent_name
            FROM nutrition_recipes r
            JOIN nutrition_recipe_versions v ON v.recipe_id=r.id AND v.version_number=r.version
            LEFT JOIN nutrition_recipe_versions parent ON parent.id=json_extract(v.data_json,'$.variantOf')
            WHERE r.archived=0 ORDER BY r.name, r.rowid
        """)
        if not versions:
            return []
        foods = {v['id']: [] for v in versions}
        for version, snapshot in db.execute("""
            SELECT version_id, food_snapshot_json FROM nutrition_recipe_ingredients
            WHERE version_id IN (SELECT value FROM json_each(?)) ORDER BY version_id, position
        """, (dumps(list(foods)),)):
            foods[version].append(usda_carbs.project(json.loads(snapshot)))
        prices = {} if choices else self._ingredient_prices(db, {
            (f['id'], f['unit']) for group in foods.values() for f in group})
        return [self._recipe_details(v, foods[v['id']], prices, choice=choices) for v in versions]

    def recipe(self, db, recipe_id=None, version_id=None, *, include_prices=True):
        v = one(db, """
            SELECT v.*, json_extract(parent.data_json,'$.name') AS parent_name
            FROM nutrition_recipe_versions v JOIN nutrition_recipes r ON r.id=v.recipe_id
            LEFT JOIN nutrition_recipe_versions parent ON parent.id=json_extract(v.data_json,'$.variantOf')
            WHERE """ + ('v.id=?' if version_id else 'r.id=?') + ' ORDER BY v.version_number DESC LIMIT 1',
            (version_id or recipe_id,))
        foods = frozen_foods(db, v['id'])
        prices = self._ingredient_prices(db, {(f['id'], f['unit']) for f in foods}) if include_prices else {}
        return self._recipe_details(v, foods, prices)

    def _recipe_details(self, v, foods, prices, *, choice=False):
        data = json.loads(v['data_json'])
        if data.get('variantOf'):
            if v.get('parent_name') is None:
                raise DomainError('Zapis nije pronađen.', 404)
            data['variantSourceName'] = v['parent_name']
        parts, comparable_parts, micro_parts, detail_parts, statuses = [], [], [], [], []
        cost = Decimal(0)
        cost_complete = True
        price_sources=[]
        for ingredient, food in zip(data['ingredients'], foods, strict=True):
            quantity = Decimal(ingredient['quantity'])
            factor = nutrition_factor(quantity, food)
            values = dict(food['nutrients'], fiber=fiber.declared(food['nutrients'], food.get('nutritionData') or {}))
            parts.append(scaled(values,factor) if factor is not None else {k:None for k in KEYS})
            if choice:
                continue
            micros = food_micros(food, quantity, linked=True)
            micro_parts.append(micros)
            detail_parts.append(recipe_detail_nutrients(food, factor, micros))
            comparable_parts.append(scaled(comparable_snapshot(food), factor) if factor is not None else {k:None for k in KEYS})
            statuses.append(food.get('carbComparison', 'unavailable') if factor is not None else 'unavailable')
            price = prices.get((food['id'], food['unit']))
            if price:
                price_sources.append({'foodId':food['id'],'name':food['name'],'date':price['purchased_on']})
                cost += decimal(price['cost'],10000)*Decimal(ingredient['quantity'])/decimal(price['quantity'])
            else:
                cost_complete=False
        nutrients=total(parts)
        portions = Decimal(data['portions'])
        per_portion = scaled(nutrients,1/portions)
        if choice:
            return dict(versionId=v['id'], name=data['name'], portions=data['portions'], perPortion=per_portion)
        comparable = total(comparable_parts)
        nutrition_per_portion = self._recipe_nutrition_preview(parts, comparable_parts, micro_parts, detail_parts, statuses, portions)
        nutrition_per_portion['macroInfo'] = macros.recipe(
            [(food, Decimal(i['quantity'])) for food, i in zip(foods, data['ingredients'], strict=True)], portions)
        nutrition_per_portion['fiberInfo'].update(fiber.recipe_references(
            foods, (Decimal(i['quantity']) for i in data['ingredients']), parts, portions))
        return {**data,'id':v['recipe_id'],'versionId':v['id'],'version':v['version_number'],'nutrients':nutrients,'perPortion':per_portion,'cost':text(cost) if cost_complete else None,'costPerPortion':text(cost/Decimal(data['portions'])) if cost_complete else None,'nutritionComplete':all(nutrients[k] is not None for k in ('kcal','protein','carbs','fat')),'priceSources':price_sources,
                'ingredientSources': [ingredient_source(food) for food in foods],
                'nutritionPerPortion': nutrition_per_portion,
                'cookingIngredients': [{'name': food['name'], **recipe_display_quantity(item, food),
                                        'optional': item.get('optional', False), 'nameEn': item.get('nameEn'), 'nameHr': item.get('nameHr')}
                                       for item, food in zip(data['ingredients'], foods, strict=True)],
                'comparableNutrients':comparable, 'perPortionComparable':scaled(comparable, 1/Decimal(data['portions'])),
                'carbComparison':combined_status(statuses)}

    @staticmethod
    def has_archived_ingredient(db, version_id):
        return db.execute('SELECT 1 FROM nutrition_recipe_ingredients i JOIN nutrition_foods f ON f.id=i.food_id '
                          'WHERE i.version_id=? AND f.archived=1 LIMIT 1', (version_id,)).fetchone() is not None

    @staticmethod
    def require_active_recipe(db, version_id, *, current=False):
        source = one(db, """SELECT r.archived,r.version,v.version_number FROM nutrition_recipe_versions v
                            JOIN nutrition_recipes r ON r.id=v.recipe_id WHERE v.id=?""", (version_id,))
        if source['archived'] or (current and source['version'] != source['version_number']):
            raise DomainError('Recept je izmijenjen ili arhiviran. Osvježi recepte.')

        if NutritionService.has_archived_ingredient(db, version_id):
            raise DomainError('Ova verzija recepta sadrži uklonjenu namirnicu. Odaberi aktualni recept.')

    @staticmethod
    def _current_recipe_data(db, recipe_id, expected_version):
        row = one(db, """SELECT r.version,r.archived,v.data_json FROM nutrition_recipes r
                         JOIN nutrition_recipe_versions v ON v.recipe_id=r.id AND v.version_number=r.version
                         WHERE r.id=?""", (recipe_id,))
        if row['archived'] or row['version'] != expected_version:
            raise DomainError('Recept je u međuvremenu izmijenjen ili arhiviran.')
        return json.loads(row['data_json'])

    def archive_variant(self, recipe_id, expected_version):
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            saved = self._current_recipe_data(db, recipe_id, expected_version)
            if not saved.get('variantOf'):
                raise DomainError('Arhivirati se može samo varijanta recepta.')
            # Check every revision, including older versions still in meal plans or stock.
            active = db.execute("""
                WITH versions AS (SELECT id FROM nutrition_recipe_versions WHERE recipe_id=?)
                SELECT 1 FROM nutrition_meal_plan_entries
                    WHERE recipe_version_id IN versions AND status IN ('planned','prepared')
                UNION ALL SELECT 1 FROM nutrition_prep_schedule
                    WHERE recipe_version_id IN versions AND status='planned'
                UNION ALL SELECT 1 FROM nutrition_prep_batches b JOIN nutrition_inventory_lots l ON l.batch_id=b.id
                    WHERE b.recipe_version_id IN versions AND l.quantity>0
                LIMIT 1
            """, (recipe_id,)).fetchone()
            if active:
                raise DomainError('Varijanta je u planu obroka, rasporedu pripreme ili zalihi porcija.')
            db.execute('UPDATE nutrition_recipes SET archived=1 WHERE id=?', (recipe_id,))
            return {'id': recipe_id, 'archived': True}

    @staticmethod
    def _check_variant_name(db, recipe_id, name):
        def normalized(value):
            return ' '.join(unicodedata.normalize('NFKC', value).casefold().split())

        key = normalized(name)
        if not key:
            raise DomainError('Upiši naziv varijante.', 422)
        names = db.execute('SELECT name FROM nutrition_recipes WHERE archived=0 AND id IS NOT ?', (recipe_id,))
        if any(normalized(other) == key for other, in names):
            raise DomainError('Recept s tim nazivom već postoji.')

    def save_recipe(self,data,recipe_id=None,connection_db=None):
        with (nullcontext(connection_db) if connection_db is not None else self.connection()) as db:
            if not db.in_transaction:db.execute('BEGIN IMMEDIATE')
            # Keep the preview guard in the idempotency fingerprint, outside the saved version.
            data = dict(data)
            food_versions = data.pop('foodVersions', None)
            # Selection revision is transient request state, not part of the persisted recipe.
            picks = [dict(item) for item in data['ingredients']]
            for pick in picks:
                guard=pick.pop('expectedFoodVersion', None)
                if guard is not None:
                    check_picked_revision(self.food(db, pick['foodId']), guard)
            data['ingredients']=picks
            version = 1
            if recipe_id:
                saved = self._current_recipe_data(db, recipe_id, data['expectedVersion'])
                if data.get('variantOf', saved.get('variantOf')) != saved.get('variantOf'):
                    raise DomainError('Izvor varijante nije moguće promijeniti.')
                version = data['expectedVersion'] + 1
                preserved = {'variantOf', *RECIPE_DETAIL_FIELDS} - {'stepIngredients', 'stepMinutes'}
                # Older editors may change a portion count without sending portion metadata.
                # Never carry forward a mass ratio that no longer describes the recipe.
                if 'portionMode' not in data and Decimal(str(data['portions'])) != Decimal(str(saved['portions'])):
                    data.update(portionMode='count', cookedMassGrams=None, portionMassGrams=None)
                data.update({key: saved[key] for key in preserved - data.keys() if key in saved})
            elif data.get('variantOf'):
                self.require_active_recipe(db, data['variantOf'], current=True)
            if data.get('variantOf'):
                self._check_variant_name(db, recipe_id, data['name'])
            if recipe_id:
                db.execute('UPDATE nutrition_recipes SET name=?,version=? WHERE id=?',(data['name'],version,recipe_id))
            else:
                recipe_id=uid()
                db.execute('INSERT INTO nutrition_recipes(id,name) VALUES (?,?)',(recipe_id,data['name']))
            v=uid()
            db.execute('INSERT INTO nutrition_recipe_versions VALUES (?,?,?,?,?)',(v,recipe_id,version,dumps(data),now()))
            for i,item in enumerate(data['ingredients']):
                self.require_active_food(db, item['foodId'])
                food = self.food(db, item['foodId'])
                if item.get('quantityInputUnit') == 'g' and (food['unit']!='piece' or not food.get('gramsPerUnit')):
                    raise DomainError('Za izvagani sastojak potrebna je potvrdena masa komada.', 422)
                if data.get('variantOf'):
                    one(db, 'SELECT id FROM nutrition_foods WHERE id=? AND archived=0', (food['id'],))
                    if food_versions is not None and food_versions.get(food['id']) != food['version']:
                        raise DomainError('Namirnica je izmijenjena. Osvježi pregled varijante.')
                    if nutrition_factor(Decimal(item['quantity']), food) is None:
                        raise DomainError('Nedostaje podatak za preračun količine sastojka.', 422)
                db.execute('INSERT INTO nutrition_recipe_ingredients VALUES (?,?,?,?,?,?)',
                           (v,i,item['foodId'],fixed(item['quantity']),int(item['optional']),dumps(food)))
            for i,step in enumerate(data['steps']):
                db.execute('INSERT INTO nutrition_recipe_steps VALUES (?,?,?)',(v,i,step))
            return self.recipe(db,recipe_id)

    def requirements(self,recipe,portions):
        needs = {}
        factor = Decimal(str(portions)) / Decimal(recipe['portions'])
        rows = [(pos, item['foodId'], item['quantity']) for pos, item in enumerate(recipe['ingredients'])
                if not item.get('optional')]
        for _, _, quantity in rows:
            requested = Decimal(quantity) * factor
            if requested:
                quantity_units(requested)  # Keep the existing per-line minimum for planning.
        by_row = allocated_recipe_units(rows, portions, recipe['portions'])
        for pos, food_id, _ in rows:
            needs[food_id] = needs.get(food_id, 0) + by_row[pos]
        return needs

    def scale_stock(self, db, recipe, foods, portions, day):
        required = {}
        for item, food in zip(recipe['ingredients'], foods, strict=True):
            if not item.get('optional'):
                amount, _ = required.get(food['id'], (Decimal(0), food))
                required[food['id']] = (amount + Decimal(item['quantity']), food)

        missing, limits = [], []
        original, requested = fixed(recipe['portions']), fixed(portions)
        for food_id, (amount, food) in required.items():
            lots, _ = self.allocate(db, food_id, 10**18, day)
            available = sum(lot['quantity'] for lot in lots)
            full = fixed(amount)
            # Same half-up debit as preparation, applied once to the whole food.
            # For a proposed portion count n (thousandths), a debit fits iff
            # 2*full*n < (2*available+1)*original. The exact tie does not fit.
            limits.append(((2 * available + 1) * original - 1) // (2 * full))
            needed = max(1, (2 * full * requested + original) // (2 * original))
            if needed > available:
                missing.append({'foodId':food_id, 'name':food['name'], 'unit':food['unit'],
                                'required':text(decimal(needed)), 'available':text(decimal(available)),
                                'quantity':text(decimal(needed-available))})
        maximum = None
        if limits:
            cap = min(limits)
            # If even the largest affordable portion cannot represent every required
            # row in inventory units, there is no feasible nonzero batch.
            smallest = min(fixed(item['quantity']) for item in recipe['ingredients'] if not item.get('optional'))
            maximum = decimal(cap) if smallest * cap >= original else Decimal(0)
        return {'maxPortions':text(maximum) if maximum is not None else None, 'missing':missing}

    def scale(self,db,recipe,data):
        if data.get('checkStock') is not None:
            portions = Decimal(str(data.get('portions') or recipe['portions']))
            factor = portions/Decimal(recipe['portions'])
            foods = frozen_foods(db, recipe['versionId'])
            ingredients = [
                {**item, 'name':food['name'], 'unit':food['unit'], 'quantity':text(Decimal(item['quantity'])*factor)}
                for item, food in zip(recipe['ingredients'], foods, strict=True)
            ]
            return {'portions':text(portions), 'ingredients':ingredients,
                    'nutrients':scaled(recipe['nutrients'],factor),
                    'stock':self.scale_stock(db, recipe, foods, portions, data['asOf']) if data['checkStock'] else None}

        needs=self.requirements(recipe,recipe['portions'])
        factors=[]
        missing=[]
        for food_id,quantity in needs.items():
            available=sum(a['quantity'] for a in self.allocate(db,food_id,10**18,data['asOf'])[0])
            factors.append((Decimal(available)/quantity,food_id))
        if data.get('byInventory'):
            factor,limiting=min(factors) if factors else (Decimal(0),None)
            portions=(Decimal(recipe['portions'])*factor).quantize(Decimal('.001'),rounding=ROUND_DOWN)
            factor=portions/Decimal(recipe['portions'])
        else:
            portions=Decimal(str(data.get('portions') or recipe['portions']))
            factor=portions/Decimal(recipe['portions'])
            limiting=None
        for food_id,quantity in self.requirements(recipe,portions).items():
            allocations,short=self.allocate(db,food_id,quantity,data['asOf'])
            if short:
                missing.append({'foodId':food_id,'name':self.food(db,food_id)['name'],'quantity':text(decimal(short))})
        scaled_ingredients = [
            {**item, 'name':food['name'], 'unit':food['unit'], 'quantity':text(Decimal(item['quantity'])*factor)}
            for item, food in zip(recipe['ingredients'], frozen_foods(db, recipe['versionId']), strict=True)
        ]
        return {'portions':text(portions),'factor':text(factor),'limitingFoodId':limiting,'missing':missing,'feasible':not missing and portions>0,'ingredients':scaled_ingredients,'nutrients':scaled(recipe['nutrients'],factor),'warnings':['Opcionalne sastojke potvrdi zasebno prije kuhanja.'] if any(i.get('optional') for i in recipe['ingredients']) else []}

    def preview_cook(self, db, data):
        if not db.in_transaction:
            db.execute('BEGIN')
        return cooking_plan(self, db, data)

    def cook(self,key,data):
        def action(db,op):
            self.require_active_recipe(db, data['recipeVersionId'])
            plan = cooking_plan(self, db, data)
            token = data.get('previewToken')
            if token and token != plan['previewToken']:
                raise DomainError('Uvjeti pripreme su promijenjeni. Osvježi pregled prije potvrde.', 409,
                                  {'code':'preview_changed', 'refreshPreview':True, 'currentPreview':plan})
            if not plan['feasible']:
                raise DomainError('Priprema nije izvediva. Provjeri objašnjenja u pregledu.', 422,
                                  {'code':'invalid_cooking_plan', 'refreshPreview':True, 'currentPreview':plan})
            if token and rows(db, "SELECT id FROM nutrition_operations WHERE operation_type='cook' "
                                 "AND json_extract(result_json,'$.previewToken')=?", (token,)):
                raise DomainError('Ovaj pregled je već potvrđen. Osvježi pregled.', 409,
                                  {'code':'preview_already_committed', 'refreshPreview':True})
            if data.get('scheduleId'):
                db.execute('UPDATE nutrition_prep_schedule SET status=?,operation_id=? WHERE id=?',('prepared',op,data['scheduleId']))
            for allocation in plan['allocations']:
                self.change(db,op,allocation['lotId'],-fixed(allocation['quantity']),'cooking', data['asOf'])
            batch=uid()
            sources = [ingredient['source'] for ingredient in plan['ingredients']]
            snapshot = {'name': plan['name'], 'nutrients': plan['nutrients'],
                        'perPortion': plan['perPortion'], 'ingredients': plan['ingredients'],
                        'ingredientSources': sources, 'nutritionVersionIds': [s['nutritionVersionId'] for s in sources],
                        'perPortionComparable':plan['perPortionComparable'], 'carbComparison':plan['carbComparison'],
                        'cost':plan['cost'], 'costPerPortion':plan['costPerPortion'],
                        'massPerPortion':plan['massPerPortion'], 'previewToken':plan['previewToken']}
            portions=fixed(data['portions'])
            snapshot['micronutrients'] = self._batch_micros(db, plan['recipeVersionId'], snapshot, decimal(portions), linked=True)
            db.execute('INSERT INTO nutrition_prep_batches VALUES (?,?,?,?,?,?,?)',(batch,plan['recipeVersionId'],op,portions,fixed(data['cookedMass']) if data.get('cookedMass') else None,dumps(snapshot),now()))
            # A lot tracks fractional portions without assigning raw mass to cooked food.
            lot=uid()
            db.execute('INSERT INTO nutrition_inventory_lots (id,batch_id,quantity,initial_quantity,unit,location,received_at) VALUES (?,?,?,?,?,?,?)',(lot,batch,0,portions,'portion',data['location'],now()))
            db.execute('UPDATE nutrition_inventory_lots SET available_on=? WHERE id=?', (str(data['asOf']), lot))
            self.change(db,op,lot,portions,'prepared', data['asOf'])
            db.execute('INSERT INTO nutrition_prepared_portions VALUES (?,?,?)',(uid(),batch,lot))
            return {'batchId':batch,'lotId':lot, 'previewToken':plan['previewToken']}
        payload = {k:v for k,v in data.items() if k not in ('previewToken','optionalIngredientPositions') or v is not None}
        return self.repo.operation('cook',key,payload,action)

    def batch_snapshot(self, db, batch):
        snapshot = json.loads(batch['snapshot_json'])
        if 'ingredientSources' not in snapshot:
            # Older batches recorded current catalogue IDs alongside frozen recipe values.
            foods = frozen_foods(db, batch['recipe_version_id'])
            snapshot['ingredientSources'] = [ingredient_source(food) for food in foods]
            snapshot['nutritionVersionIds'] = [food['nutritionVersionId'] for food in foods]
        return snapshot

    def _batch_micros(self, db, version_id, snapshot, portions, *, linked=False):
        foods = frozen_foods(db, version_id)
        parts = []
        for ingredient in snapshot.get('ingredients', []):
            position = ingredient.get('position')
            if (not isinstance(position, int) or not 0 <= position < len(foods)
                    or foods[position]['id'] != ingredient.get('foodId') or 'quantity' not in ingredient):
                return []
            parts.append(food_micros(foods[position], Decimal(str(ingredient['quantity'])), linked=linked))
        return scale_micros(combine_micros(parts), Decimal(1), portions)

    def _portion_micros(self, db, batch, snapshot, quantity):
        items = snapshot.get('micronutrients')
        if items is None:
            items = self._batch_micros(db, batch['recipe_version_id'], snapshot, decimal(batch['portions']))
        return scale_micros(items, quantity, Decimal(1))

    def batches(self, db):
        batches = rows(db, 'SELECT * FROM nutrition_prep_batches ORDER BY created_at DESC LIMIT 100')
        for batch in batches:
            batch['snapshot_json'] = dumps(self.batch_snapshot(db, batch))
        return batches

    def log(self,key,data):
        return self.repo.operation('log', key, data, lambda db, op:self._write_log(db, op, data))

    def checked_catalogue_food(self, db, item):
        one(db, 'SELECT id FROM nutrition_foods WHERE id=? AND archived=0', (item['foodId'],))
        food = self.food(db, item['foodId'])
        if food['unit'] != item['unit'] or food['version'] != item['expectedVersion']:
            raise DomainError('Deklaracija namirnice promijenjena je nakon odabira. Osvježi katalog i ponovno odaberi namirnicu.', 409)
        return food

    def _food_nutrients(self, food, quantity):
        factor = nutrition_factor(quantity, food)
        nutrients = scaled(food['nutrients'], factor) if factor is not None else dict.fromkeys(KEYS)
        comparable = scaled(food['comparableNutrients'], factor) if factor is not None else dict.fromkeys(KEYS)
        return nutrients, comparable, food_micros(food, quantity, linked=True), factor

    def recipe_portion_preview(self, db, ingredients, portions, automatic=None):
        parts, comparable_parts, micro_parts, detail_parts, statuses = [], [], [], [], []
        foods = []
        for ingredient in ingredients:
            food = (automatic or {}).get(ingredient.foodId)
            if food:
                metadata = nutrition_metadata(food)
                comparable_values, status = comparison(food['nutrients'], metadata)
                food = resolved_food({**food, 'nutritionData': metadata, 'comparableNutrients': comparable_values,
                                      'carbComparison': status})
            else:
                self.require_active_food(db, ingredient.foodId)
                food = self.food(db, ingredient.foodId)
                check_picked_revision(food, ingredient.expectedFoodVersion)
            foods.append(food)
            nutrients, comparable, micros, factor = self._food_nutrients(food, ingredient.quantity)
            parts.append(nutrients)
            comparable_parts.append(comparable)
            micro_parts.append(micros)
            detail_parts.append(recipe_detail_nutrients(food, factor, micros))
            statuses.append(food['carbComparison'] if factor is not None else 'unavailable')
        result = self._recipe_nutrition_preview(parts, comparable_parts, micro_parts, detail_parts, statuses, portions)
        result['macroInfo'] = macros.recipe(
            [(food, i.quantity) for food, i in zip(foods, ingredients, strict=True)], portions)
        result['fiberInfo'].update(fiber.recipe_references(
            foods, (i.quantity for i in ingredients), parts, portions))
        return result

    @staticmethod
    def _recipe_nutrition_preview(parts, comparable_parts, micro_parts, detail_parts, statuses, portions):
        # Use comparable carbohydrates only if all ingredients support the comparison.
        comparable_carbs = total(comparable_parts)['carbs']
        amounts, partial = {}, {}
        for key in KEYS:
            values = [Decimal(part[key]) for part in parts if part[key] is not None]
            amounts[key] = text(sum(values) / portions) if values else None
            partial[key] = bool(values) and len(values) < len(parts)
        if comparable_carbs is not None:
            amounts['carbs'] = text(Decimal(comparable_carbs) / portions)
        additional = {}
        for key in {key for part in detail_parts for key in part}:
            values = [part[key] for part in detail_parts if key in part]
            additional[key] = {'value':text(sum(values) / portions), 'partial':len(values) < len(detail_parts)}
        return {'fiberInfo': fiber.coverage([part['fiber'] for part in parts], divisor=portions),
                'nutrients': amounts, 'partial': partial, 'carbComparison': combined_status(statuses),
                'additional': additional,
                'micronutrients': scale_micros(combine_micros(micro_parts), Decimal(1), portions)}

    def preview_photo(self, db, entries):
        previews = []
        for item in entries:
            food = self.checked_catalogue_food(db, item)
            nutrients, comparable, micros, _ = self._food_nutrients(food, item['quantity'])
            previews.append({'nutrients': nutrients, 'comparableNutrients': comparable,
                             'micronutrients': identified_micros(micros)})
        return previews

    def _check_diary_shortages(self, db, shortages, data):
        if shortages and not data.get('allowShortage') and not self.profile(db).get('ignoreDiaryStockShortages', False):
            raise DomainError('Zalihe su preniske.', details={'code': 'diary_stock_shortage', 'shortages': shortages})

    def log_photo(self, key, data):
        def save(db, operation):
            results, shortages = [], []
            for index, item in enumerate(data['entries']):
                record = {'date':data['date'], 'meal':data['meal'], 'kind':item['kind'],
                          'quantity':item['quantity'], 'sourceId':None, 'photoEstimate':True,
                          'allowShortage':True, 'consumeInventory':False}
                if item['kind'] == 'food':
                    food = self.checked_catalogue_food(db, item)
                    record.update(sourceId=food['id'], consumeInventory=item['consumeInventory'])
                else:
                    record.update(estimatedName=item['name'],
                                  estimatedNutrients={key: item.get(key) for key in KEYS},
                                  estimatedMicros=item.get('micronutrients', []))
                result = self.repo.record_operation(db, 'log', f'photo:{operation}:{index}', record,
                                                    lambda connection, op:self._write_log(connection, op, record))
                results.append(result)
                shortages.extend(result['shortages'])
            self._check_diary_shortages(db, shortages, data)
            return {'entries':results}
        return self.repo.operation('photo_log', key, data, save)

    def _previous_meal_entries(self, db, day, meal):
        monday = day - timedelta(days=day.weekday())
        entries = rows(db, """
            SELECT * FROM nutrition_food_log_entries
            WHERE entry_date >= ? AND entry_date < ? AND meal = ? AND voided = 0
            ORDER BY entry_date DESC, rowid
        """, (monday.isoformat(), day.isoformat(), meal))
        if day > self.today() and monday < day:
            for plan in self._diary_plans(db, max(monday,self.today()), day-timedelta(days=1), active_only=True, meal=meal):
                snapshot = {**plan['nutrients'], 'micronutrients':plan['micronutrients'],
                            'provenance':{'recipeVersionId':plan['plan']['recipeVersionId']}}
                entries.append({**plan, 'quantity':fixed(plan['quantity']), 'snapshot_json':dumps(snapshot)})
            entries.sort(key=lambda entry:entry['entry_date'], reverse=True)
        return entries

    def previous_meals(self, db, day, meal):
        groups = {}
        recipe_items = {}
        for entry in self._previous_meal_entries(db, day, meal):
            snapshot = json.loads(entry['snapshot_json'])
            provenance = snapshot.get('provenance') or {}
            item = {
                'id': entry['id'], 'name': entry['name'], 'unit': entry['unit'],
                'quantity': text(decimal(entry['quantity'])), 'kcal': snapshot.get('kcal'),
                'repeatable': self._repeatable_source(db, entry, snapshot, day),
            }
            if snapshot.get('sourceKind') in ('recipe', 'portion'):
                version = snapshot.get('sourceId') if snapshot['sourceKind'] == 'recipe' else provenance.get('recipeVersionId')
                recipe_items.setdefault(version, []).append(item)
                item['recipeIconId'] = None
            else:
                icon = (provenance.get('nutritionData') or {}).get('labelIcon')
                if icon:
                    item['labelIcon'] = icon
                if entry['unit'] == 'piece' and snapshot.get('quantityInputUnit') == 'g' and provenance.get('gramsPerUnit'):
                    item['gramsPerUnit'] = provenance['gramsPerUnit']
            groups.setdefault(entry['entry_date'], []).append(item)
        if recipe_items:
            for version, icon in db.execute(
                    "SELECT id, json_extract(data_json,'$.iconId') FROM nutrition_recipe_versions "
                    "WHERE id IN (SELECT value FROM json_each(?))", (dumps(list(recipe_items)),)):
                for item in recipe_items[version]:
                    item['recipeIconId'] = icon
        return [{'date': day, 'entries': entries} for day, entries in groups.items()]

    def _repeatable_source(self, db, entry, snapshot, target_day):
        kind, source = snapshot.get('sourceKind'), snapshot.get('sourceId')
        if kind == 'recipe' and source and self.has_archived_ingredient(db, source):
            return False
        if target_day > self.today():
            if kind == 'portion':
                return False
            if kind == 'recipe':
                return bool(source) and db.execute(
                    'SELECT 1 FROM nutrition_recipe_versions v JOIN nutrition_recipes r ON r.id=v.recipe_id '
                    'WHERE v.id=? AND r.archived=0', (source,)).fetchone() is not None
        if kind == 'estimate':
            return True
        if kind == 'food' and source:
            return db.execute('SELECT 1 FROM nutrition_foods WHERE id=? AND unit=? AND archived=0',
                              (source, entry['unit'])).fetchone() is not None
        return kind in ('recipe', 'portion') and bool(source)

    def repeat_meal(self, key, data):
        def save(db, operation):
            self._require_enabled_meal(db, data['meal'])
            source_day = data['sourceDate'].isoformat()
            originals = {entry['id']: entry for entry in self._previous_meal_entries(db, data['date'], data['meal'])
                         if entry['entry_date'] == source_day}
            quantities = {item['entryId']: item['quantity'] for item in data['entries']}
            # Every source row must be accounted for exactly once, even after an intentional omission.
            excluded = data.get('excludedEntryIds', [])
            if (not quantities or len(originals) != len(data['entries']) + len(excluded)
                    or originals.keys() != quantities.keys() | set(excluded)):
                raise DomainError('Prethodni obrok se promijenio ili je izvan odabranog tjedna. Ponovno otvori pregled.')
            results, shortages = [], []
            for index, (entry_id, entry) in enumerate(originals.items()):
                if entry_id not in quantities:
                    continue
                snapshot = json.loads(entry['snapshot_json'])
                if not self._repeatable_source(db, entry, snapshot, data['date']):
                    raise DomainError('Neke stavke ovog obroka više se ne mogu ponoviti.')
                record = {'date': data['date'], 'meal': data['meal'], 'kind': snapshot['sourceKind'],
                          'sourceId': snapshot.get('sourceId'), 'quantity': quantities[entry_id],
                          'consumeInventory': snapshot.get('consumeInventory', snapshot['sourceKind'] != 'estimate'),
                          'allowShortage': True}
                if snapshot['sourceKind'] == 'recipe' and data['date'] > self.today():
                    # Future recipe entries are plans regardless of which day they were copied from.
                    # Keep planner, shopping and later realization on the same row.
                    plan = {'date': data['date'], 'meal': data['meal'],
                            'recipeVersionId': record['sourceId'], 'portions': record['quantity']}
                    created = self.repo.record_operation(db, 'create-plan', f'repeat:{operation}:{index}', plan,
                        lambda connection, op: self._create_plan(connection, plan))
                    results.append({'entryId': created['id'], 'date': created['date'],
                                    'operationId': created['operationId'], 'shortages': []})
                    continue
                result = self.repo.record_operation(db, 'log', f'repeat:{operation}:{index}', record,
                    lambda connection, op: self._write_log(connection, op, record, previous=entry))
                results.append(result)
                shortages.extend(result['shortages'])
            self._check_diary_shortages(db, shortages, data)
            return {'entries': results}
        return self.repo.operation('repeat_meal', key, data, save)

    def edit_log_quantity(self, key, entry_id, data, *, automatic_day=None):
        def edit(db, op):
            entry = one(db, 'SELECT * FROM nutrition_food_log_entries WHERE id=?', (entry_id,))
            if entry['voided']:
                raise DomainError('Unos je već izmijenjen ili poništen. Osvježi dnevnik.')
            snapshot = json.loads(entry['snapshot_json'])
            kind, source_id = snapshot.get('sourceKind'), snapshot.get('sourceId')
            if not entry['operation_id'] or (kind != 'estimate' and (kind not in ('food', 'recipe', 'portion') or not source_id)):
                raise DomainError('Ovaj stari unos nema spremljen izvor za ispravak količine.')
            original_operation = entry['operation_id']
            has_consumption = bool(db.execute(
                'SELECT 1 FROM nutrition_inventory_transactions WHERE operation_id=? AND delta<0 LIMIT 1',
                (original_operation,),
            ).fetchone())
            if automatic_day is not None:
                self._check_automatic_day(db, entry, automatic_day)
                if has_consumption or not snapshot.get('inventoryOnDate'):
                    raise DomainError('Zaliha je već obrađena.')
            consume_inventory = snapshot.get('inventoryOnDate') or snapshot.get('consumeInventory',
                has_consumption or bool(snapshot.get('stockShortages')))
            self.repo.record_operation(db, 'reverse', op, {'id':original_operation},
                lambda connection, reversal:self._reverse_operation(connection, reversal, original_operation))
            # Missing prepared portions have no inventory debit. Keep their
            # shortage visible across edits without consuming raw ingredients.
            record = dict(data)
            if automatic_day is not None or snapshot.get('automaticPlan'):
                record['automaticPlan'] = True
            if snapshot.get('planId') and kind == 'recipe' and not consume_inventory:
                shortage = {'name': entry['name'], 'unit': 'portion', 'quantity': text(data['quantity'])}
                self._check_diary_shortages(db, [shortage], data)
                record['preparedShortage'] = shortage
            return self._write_log(db, op, {
                **record, 'date':entry['entry_date'], 'meal':entry['meal'], 'kind':kind,
                'sourceId':source_id, 'consumeInventory':consume_inventory,
            }, previous=entry, plan_id=snapshot.get('planId'))
        return self.repo.operation('log', key, {**data, 'replaces':entry_id}, edit)

    def _write_log(self, db, op, data, previous=None, *, plan_id=None):
        if previous is None and plan_id is None:
            self._require_enabled_meal(db, data['meal'])
        inventory_on_date = False
        if str(data['date'])>str(self.today()):
            if data['kind']=='portion':
                raise DomainError('Gotovu porciju možeš potrošiti na dan obroka.',422)
            inventory_on_date = data['kind'] in ('food', 'recipe') and data.get('consumeInventory', True)
            data = {**data, 'consumeInventory': False}
        quantity=Decimal(str(data['quantity']))
        provenance={}
        needs = {}
        shortages = []
        status = 'unavailable'
        if data['kind']=='estimate':
            name = data.get('estimatedName') or previous['name']
            unit = 'g'
            nutrients = {**dict.fromkeys(KEYS), **data.get('estimatedNutrients', {})}
            comparable = dict(nutrients)
            status = 'estimated' if nutrients.get('carbs') is not None else 'unavailable'
            source_micros = {item['name']: item for item in data.get('estimatedMicros', [])}
            micros = [{**item, 'estimated': True} for item in food_micros(
                {'unit': 'g', 'micronutrients': source_micros}, Decimal(100))]
            provenance = {'source':'Procjena sa slike'}
        elif data['kind']=='portion':
            lot=one(db,'SELECT * FROM nutrition_inventory_lots WHERE id=? AND batch_id IS NOT NULL',(data['sourceId'],))
            if not lot['available_on'] or lot['available_on'] > str(data['date']):
                raise DomainError('Porcija nije bila pripremljena na odabrani datum ili datum pripreme nije poznat.')
            requested = fixed(quantity)
            taken = min(requested, lot_availability(db, lot, data['date'])['available'])
            batch=one(db,'SELECT * FROM nutrition_prep_batches WHERE id=?',(lot['batch_id'],))
            snap = self.batch_snapshot(db, batch)
            provenance={'batchId':batch['id'],'recipeVersionId':batch['recipe_version_id'],
                        'ingredientSources': snap['ingredientSources']}
            nutrients=scaled(snap['perPortion'],quantity)
            comparable = scaled(snap.get('perPortionComparable') or comparison(snap['perPortion'])[0], quantity)
            status = snap.get('carbComparison', 'unavailable')
            micros = self._portion_micros(db, batch, snap, quantity)
            name=snap['name'];unit='portion'
            if taken:
                self.change(db, op, lot['id'], -taken, 'consumption', data['date'])
            if taken < requested:
                shortages.append({'name': name, 'unit': unit, 'quantity': text(decimal(requested-taken))})
        elif data['kind']=='food':
            if previous is None:
                self.require_active_food(db, data['sourceId'])
            food=self.food(db,data['sourceId'])
            check_picked_revision(food, data.get('expectedFoodVersion'))
            if data.get('quantityInputUnit') == 'g' and (food['unit']!='piece' or not food.get('gramsPerUnit')):
                raise DomainError('Za izvagani unos potrebna je potvrdena masa komada.', 422)
            provenance={'nutritionVersionId':food['nutritionVersionId'],'source':food['source'],'state':food['state']}
            provenance.update(sourceId=food['sourceId'], nutritionData=food['nutritionData'])
            if food.get('barcodeLinked'):
                provenance['barcodeLinked'] = True
            if food.get('declaredNutrients'):
                provenance['macroReference'] = 172336
            if food['gramsPerUnit']:
                provenance['gramsPerUnit'] = food['gramsPerUnit']
            nutrients, comparable, micros, factor = self._food_nutrients(food, quantity)
            status = food['carbComparison'] if factor is not None else 'unavailable'
            name=food['name'];unit=food['unit']
            needs = {food['id']: (fixed(quantity), name, unit)}
        else:
            if previous is None and self.has_archived_ingredient(db, data['sourceId']):
                raise DomainError('Ova verzija recepta sadrži uklonjenu namirnicu. Odaberi aktualni recept.')
            recipe=self.recipe(db,version_id=data['sourceId'])
            provenance={'recipeVersionId':recipe['versionId'], 'ingredientSources':recipe['ingredientSources']}
            nutrients=scaled(recipe['perPortion'],quantity);name=recipe['name'];unit='portion'
            comparable = scaled(recipe['perPortionComparable'], quantity)
            status = recipe['carbComparison']
            factor = quantity / Decimal(recipe['portions'])
            parts = []
            by_row = allocated_recipe_units(((i, e['foodId'], e['quantity']) for i, e in enumerate(recipe['ingredients'])),
                                            quantity, recipe['portions'])
            for pos, (ingredient, food) in enumerate(zip(recipe['ingredients'], frozen_foods(db, recipe['versionId']), strict=True)):
                parts.append(food_micros(food, Decimal(ingredient['quantity'])*factor, linked=True))
                already_needed, _, _ = needs.get(food['id'], (0, food['name'], food['unit']))
                needs[food['id']] = (already_needed + by_row[pos],
                                     food['name'], food['unit'])
            micros = combine_micros(parts)
        if data.get('consumeInventory', True):
            for food_id, (required, food_name, food_unit) in needs.items():
                allocations, missing = self.allocate(db, food_id, required, data['date'])
                for allocation in allocations:
                    self.change(db, op, allocation['lotId'], -allocation['quantity'], 'consumption', data['date'])
                if missing:
                    shortages.append({'name': food_name, 'unit': food_unit, 'quantity': text(decimal(missing))})
        self._check_diary_shortages(db, shortages, data)
        if previous is not None:
            original = json.loads(previous['snapshot_json'])
            old_quantity = decimal(previous['quantity'])
            nutrients = rescale_snapshot(original, quantity, old_quantity)
            comparable = rescale_snapshot(comparable_snapshot(original), quantity, old_quantity)
            provenance = original.get('provenance', {})
            status = original.get('carbComparison', 'unavailable')
            name, unit = previous['name'], previous['unit']
            logged = [dict(nutrients=original, unit=unit, quantity=old_quantity)]
            self._recorded_micros(db, logged, fiber.frozen_data(db, logged, include_macros=True))
            micros = scale_micros(logged[0]['micronutrients'], quantity, old_quantity)
        entry=uid()
        snapshot={**nutrients,'sourceKind':data['kind'],'sourceId':data['sourceId'],'recordedAt':now(),'provenance':provenance,
                  'comparableNutrients':comparable, 'carbComparison':status, 'stockShortages':shortages,
                  'consumeInventory':data.get('consumeInventory', True), 'micronutrients':micros}
        if unit == 'piece' and provenance.get('gramsPerUnit') and (
            data.get('quantityInputUnit') == 'g' or (previous is not None and original.get('quantityInputUnit') == 'g')
        ):
            snapshot['quantityInputUnit'] = 'g'
        if inventory_on_date:
            snapshot['inventoryOnDate'] = True
        if data.get('automaticPlan'):
            snapshot['automaticPlan'] = True
        if plan_id:
            snapshot['planId'] = plan_id
            if data.get('preparedShortage'):
                snapshot['stockShortages'].append(data['preparedShortage'])
        if data.get('photoEstimate') or (previous is not None and original.get('photoEstimate')):
            snapshot['photoEstimate'] = True
        db.execute('INSERT INTO nutrition_food_log_entries VALUES (?,?,?,?,?,?,?,?,0,?)',(entry,str(data['date']),data['meal'],name,fixed(quantity),unit,dumps(snapshot),op,now()))
        for k in KEYS:
            if nutrients[k] is not None:db.execute('INSERT INTO nutrition_food_log_nutrients VALUES (?,?,?)',(entry,k,fixed(nutrients[k])))
        self._open_diary_after_food_change(db, data['date'])
        return {'entryId':entry, 'shortages':shortages, 'date':str(data['date'])}

    def recent_foods(self, db, day):
        history = rows(db, """
            WITH uses AS (
                SELECT f.id AS food_id, e.quantity, e.unit, e.meal, e.entry_date, e.rowid AS entry_order,
                       ROW_NUMBER() OVER (PARTITION BY f.id ORDER BY e.entry_date DESC, e.rowid DESC) AS position,
                       MAX(e.entry_date || ':' || printf('%020d', e.rowid)) OVER
                           (PARTITION BY f.id, e.meal) AS meal_recency
                FROM nutrition_food_log_entries e
                JOIN nutrition_foods f ON f.id = json_extract(e.snapshot_json, '$.sourceId')
                WHERE e.voided = 0 AND f.archived = 0 AND e.unit = f.unit
                  AND json_extract(e.snapshot_json, '$.sourceKind') = 'food'
                  AND e.entry_date BETWEEN date(?, '-29 days') AND ?
            ), latest_meals AS (
                SELECT food_id, meal, MAX(meal_recency) AS meal_recency FROM uses GROUP BY food_id, meal
            )
            SELECT u.food_id, u.quantity, u.unit,
                   (SELECT json_group_object(m.meal, m.meal_recency)
                    FROM latest_meals m WHERE m.food_id = u.food_id) AS meals
            FROM uses u WHERE u.position = 1
            ORDER BY u.entry_date DESC, u.entry_order DESC LIMIT 30
        """, (str(day), str(day)))
        return [{'foodId': item['food_id'], 'quantity': text(decimal(item['quantity'])),
                 'unit': item['unit'], 'meals': json.loads(item['meals'])} for item in history]

    @staticmethod
    def target_periods(db, start, end):
        bounds = (str(start), str(end))
        periods = iter(rows(db, '''SELECT effective_date, data_json FROM nutrition_target_periods
                       WHERE effective_date BETWEEN ? AND ?
                          OR effective_date=(SELECT MAX(effective_date) FROM nutrition_target_periods WHERE effective_date<?)
                       ORDER BY effective_date''', (*bounds, bounds[0])))
        next_period = next(periods, None)
        current = {}
        for offset in range((end-start).days+1):
            day = str(start + timedelta(days=offset))
            while next_period and next_period['effective_date'] <= day:
                current = json.loads(next_period['data_json'])
                next_period = next(periods, None)
            yield day, current

    def garmin_targets_for_range(self, start, end, fetch_goals=None):
        with self.connection() as db:
            days = [day for day, target in self.target_periods(db, start, end) if target.get('calorieGoalMode') == 'garmin']
            frozen = {row['entry_date'] for row in rows(db, 'SELECT entry_date FROM nutrition_final_garmin_targets WHERE entry_date BETWEEN ? AND ?',
                                                        (str(start), str(end)))} if days else set()
        pending = [date.fromisoformat(day) for day in days if day not in frozen]
        provider = fetch_goals or self.garmin_goals
        return provider(pending) if pending and provider else {}

    def resolve_targets(self, db, targets_by_day, garmin=None):
        auto_days = [day for day, targets in targets_by_day.items() if targets.get('calorieGoalMode') == 'garmin']
        frozen = {}
        if auto_days:
            frozen = {row['entry_date']: row['calories'] for row in rows(db,
                'SELECT entry_date, calories FROM nutrition_final_garmin_targets WHERE entry_date BETWEEN ? AND ?',
                (min(auto_days), max(auto_days)))}
        pending = [date.fromisoformat(day) for day in auto_days if day not in frozen]
        if garmin is None:
            garmin = self.garmin_goals(pending) if pending and self.garmin_goals else {}
        resolved = {}
        for day, raw in targets_by_day.items():
            targets = dict(raw)
            if day in auto_days:
                goal = garmin.get(date.fromisoformat(day), {})
                value = goal.get('targetCalories')
                # Frozen values are always the unadjusted Garmin reference, including legacy rows.
                base = frozen.get(day, text(value) if value is not None else None)
                targets['calories'] = base
                if targets.get('calorieAdjustment'):
                    targets['maintenanceCalories'] = base
                    adjusted = Decimal(base) + int(targets['calorieAdjustment']) if base is not None else None
                    targets['calories'] = text(adjusted) if adjusted is not None and adjusted > 0 else None
                targets['calorieGoalProvisional'] = day not in frozen and (
                    date.fromisoformat(day) >= self.today() or goal.get('provisional') is True)
            if shares := targets.get('macroShares'):
                calories = targets.get('calories')
                for key, factor in (('carbs', 4), ('protein', 4), ('fat', 9)):
                    targets[key] = (text((Decimal(str(calories)) * Decimal(str(shares[key])) / (100 * factor)).quantize(Decimal('.001')))
                                    if calories is not None else None)
            resolved[day] = targets
        return resolved

    def freeze_completed_goal(self, db, day, targets, *, provisional=False):
        if (not provisional and day < self.today() and targets.get('calorieGoalMode') == 'garmin'
                and targets.get('calories') is not None):
            db.execute('INSERT OR IGNORE INTO nutrition_final_garmin_targets VALUES (?,?)', (str(day), targets.get('maintenanceCalories', targets['calories'])))

    def finalize_resolved_goals(self, summaries):
        today = str(self.today())
        completed = {item['date']: item['targets'].get('maintenanceCalories', item['targets']['calories'])
                     for item in summaries
                     if item['complete'] and item['date'] < today
                     and not item.get('calorieGoalProvisional', False)
                     and item['targets'].get('calorieGoalMode') == 'garmin'
                     and item['targets'].get('calories') is not None}
        if not completed:
            return
        with self.connection() as db:
            existing = rows(db, 'SELECT entry_date FROM nutrition_final_garmin_targets WHERE entry_date BETWEEN ? AND ?',
                            (min(completed), max(completed)))
            for row in existing:
                completed.pop(row['entry_date'], None)
            if completed:
                db.executemany('INSERT OR IGNORE INTO nutrition_final_garmin_targets VALUES (?,?)', completed.items())

    def diary_completion_summary(self, db, day, garmin=None):
        monday = day - timedelta(days=day.weekday())
        start = date.fromordinal(max(1, day.toordinal() - 27))
        # Only the selected week and its backwards streak are used in this summary.
        # Walk the existing date index; a gap before Monday ends the scan.
        completed = set()
        monday_text = monday.isoformat()
        next_day = day.toordinal()
        wanted = day.isoformat()
        with closing(db.execute("""SELECT entry_date FROM nutrition_diary_days
                WHERE complete=1 AND entry_date<=? ORDER BY entry_date DESC""", (wanted,))) as cur:
            for (day_text,) in cur:
                if day_text >= monday_text:
                    completed.add(day_text)
                if day_text == wanted:
                    next_day -= 1
                    wanted = date.fromordinal(next_day).isoformat() if next_day else ''
                elif day_text < wanted and day_text < monday_text:
                    break
        streak = day.toordinal() - next_day
        week = []
        for offset in range(7):
            current = monday + timedelta(days=offset)
            week.append({'date':current.isoformat(), 'state':'upcoming' if current > day else
                         'complete' if current.isoformat() in completed else 'incomplete'})

        records = rows(db, """
            SELECT e.entry_date, e.snapshot_json,
                   (SELECT p.data_json FROM nutrition_target_periods p
                    WHERE p.effective_date<=e.entry_date
                    ORDER BY p.effective_date DESC LIMIT 1) AS target
            FROM nutrition_food_log_entries e
            JOIN nutrition_diary_days d ON d.entry_date=e.entry_date AND d.complete=1
            WHERE e.voided=0 AND e.entry_date BETWEEN ? AND ?
        """, (start.isoformat(), day.isoformat()))
        calories_by_day, targets = {}, {}
        for record in records:
            key = record['entry_date']
            calories_by_day.setdefault(key, []).append(json.loads(record['snapshot_json']).get('kcal'))
            targets[key] = json.loads(record['target']) if record['target'] else {}
        # Match trend_details: only recorded food contributes, even on a confirmed day.
        deviations = {}
        resolved = self.resolve_targets(db, targets, garmin)
        for key, calories in calories_by_day.items():
            target = resolved[key].get('calories')
            if target is not None and Decimal(str(target)) > 0 and all(value is not None for value in calories):
                deviations[key] = sum(Decimal(str(value)) for value in calories) - Decimal(str(target))

        def comparison(window):
            first = date.fromordinal(max(1, day.toordinal() - window + 1)).isoformat()
            values = [value for key, value in deviations.items() if key >= first]
            return {'averageDelta': text(sum(values) / len(values)) if values else None,
                    'days': len(values), 'windowDays': window}

        return {'date':day.isoformat(), 'streak':streak, 'week':week,
                'calories':comparison(28), 'weeklyCalories':comparison(7)}

    def _diary_plans(self, db, start, end, *, active_only=False, meal=None):
        # A plan keeps its original identity for shopping and versioned updates.
        # Only pending portions contribute nutrients. Closed plans are history.
        condition = " AND p.status IN ('planned','prepared')" if active_only else ''
        parameters = [str(start), str(end)]
        if meal is not None:
            condition += ' AND p.meal=?'
            parameters.append(meal)
        plans = rows(db, '''
            SELECT p.*, json_extract(v.data_json, '$.name') AS name,
                   EXISTS(SELECT 1 FROM nutrition_shopping_sources s WHERE s.plan_id=p.id) AS linked
            FROM nutrition_meal_plan_entries p JOIN nutrition_recipe_versions v ON v.id=p.recipe_version_id
            WHERE p.entry_date BETWEEN ? AND ?''' + condition + ' ORDER BY p.entry_date,p.rowid', parameters)
        recipes = {}
        for plan in plans:
            quantity = decimal(plan['portions'])
            version = plan['recipe_version_id']
            entry = {'id':plan['id'], 'entry_date':plan['entry_date'], 'meal':plan['meal'], 'name':plan['name'],
                     'quantity':text(quantity), 'unit':'portion', 'operation_id':None,
                     'plan':{'version':plan['version'], 'recipeVersionId':version,
                             'status':plan['status'], 'linkedToShopping':bool(plan['linked'])}}
            if plan['status'] in ('planned', 'prepared'):
                if version not in recipes:
                    recipes[version] = self.recipe(db, version_id=version, include_prices=False)
                recipe = recipes[version]
                entry.update(quantityEditable=True, nutrients={
                    **scaled(recipe['perPortion'], quantity), 'sourceKind':'recipe', 'sourceId':version,
                    'comparableNutrients':scaled(recipe['perPortionComparable'], quantity),
                    'carbComparison':recipe['carbComparison']},
                    micronutrients=identified_micros(scale_micros(
                        recipe['nutritionPerPortion']['micronutrients'], quantity, Decimal(1))))
            yield entry

    @staticmethod
    def _trend_item(entry):
        snap = entry['nutrients']
        info = entry['fiberInfo']
        # The primary sum always excludes reference estimates.
        return dict(name=entry['name'], meal=entry['meal'], macroInfo=entry['macroInfo'],
                    nutrients={**{key: snap.get(key) for key in KEYS}, 'fiber': info['knownSum']},
                    euCarbs=comparable_snapshot(snap).get('carbs'),
                    estimated=bool(snap.get('photoEstimate') or snap.get('sourceKind') == 'estimate'),
                    missingFiber=[{k: row[k] for k in ('name', 'reason', 'reference') if k in row}
                                  for row in info.get('missing', [])])

    def intelligence_history(self, db, start, end, *, planner=False):
        from studio_analytics.training import read_activities
        db.execute('BEGIN')
        days = self.trend_days(db, start, end, {}, trend_details=True, intelligence=True, planner=planner)
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        covered, active = set(), set()
        if {'activities', 'analytics_activity_snapshots', 'analytics_activity_coverage'} <= tables:
            covered = {r[0] for r in db.execute('''SELECT activity_date FROM analytics_activity_coverage
                WHERE complete=1 AND activity_date BETWEEN ? AND ?''', (str(start), str(end)))}
            factory = db.row_factory
            try:
                active = {item['date'] for item in read_activities(db, start, end) if not item['isSauna']}
            finally:
                db.row_factory = factory
        for day in days:
            key = day['date']
            day['training'] = True if key in active else False if key in covered else None
        return days

    def trend_days(self, db, start, end, garmin=None, *, recorded_only=False, contribution_day=None,
                   trend_details=False, intelligence=False, planner=False):
        bounds = (str(start), str(end))
        resolved = self.resolve_targets(db, dict(self.target_periods(db, start, end)), garmin)
        micro_dates = {day for day, target in resolved.items()
                       if trend_details and not intelligence and target.get('micronutrientGoals')}
        from .supplements import taken_for_trends, supplement_macros
        from .supplement_micros import diary_micros
        # Existing catalogues without declared macros need no dose scan for energy trends.
        needs_doses = micro_dates or recorded_only or db.execute(
            "SELECT 1 FROM supplement_declarations WHERE json_extract(data_json,'$.kcal') IS NOT NULL "
            "OR json_extract(data_json,'$.fat') IS NOT NULL LIMIT 1").fetchone()
        doses = taken_for_trends(db, *bounds) if needs_doses else {}
        snapshots = {}
        fiber_rows = []
        contributions = []
        for row in rows(db, '''SELECT entry_date, snapshot_json, quantity, unit, name, meal
                               FROM nutrition_food_log_entries
                               WHERE entry_date BETWEEN ? AND ? AND voided=0''', bounds):
            snapshot = json.loads(row['snapshot_json'])
            snapshots.setdefault(row['entry_date'], []).append(snapshot)
            fiber_rows.append(dict(entry_date=row['entry_date'], name=row['name'], unit=row['unit'],
                                   quantity=decimal(row['quantity']), meal=row['meal'], nutrients=snapshot))

        logged_counts = {day: len(parts) for day, parts in snapshots.items()}
        for plan in (() if recorded_only or trend_details else self._diary_plans(db, start, end, active_only=True)):
            snapshots.setdefault(plan['entry_date'], []).append(plan['nutrients'])
            fiber_rows.append(plan)
        frozen = fiber.frozen_data(db, fiber_rows, include_macros=True)
        usda_carbs.project_entries(fiber_rows, frozen)
        if recorded_only and contribution_day:
            for row in fiber_rows:
                if row['entry_date'] != contribution_day:
                    continue
                snapshot = row['nutrients']
                contributions.append(dict(name=row['name'], meal=row['meal'], kcal=snapshot.get('kcal'),
                    carbs=comparable_snapshot(snapshot).get('carbs'), recordedCarbs=snapshot.get('carbs'),
                    estimated=bool(snapshot.get('photoEstimate') or snapshot.get('sourceKind')=='estimate'),
                    carbsEstimated=snapshot.get('carbComparison')=='estimated'))
        if trend_details or recorded_only:
            if trend_details:
                macros.annotate(db, fiber_rows, frozen=frozen)
            else:
                fiber.annotate(db, fiber_rows, frozen=frozen)
            relevant = fiber_rows if recorded_only else [e for e in fiber_rows if e['entry_date'] in micro_dates]
            self._recorded_micros(db, relevant, frozen)
        else:
            fiber.annotate(db, fiber_rows, frozen=frozen)
        by_date = {}
        for entry in fiber_rows:
            by_date.setdefault(entry['entry_date'], []).append(entry)
        completed = {row['entry_date'] for row in rows(db, '''SELECT entry_date FROM nutrition_diary_days
                     WHERE entry_date BETWEEN ? AND ? AND complete=1''', bounds)}
        result = []
        if intelligence and trend_details:
            ids = {version for entry in fiber_rows if (version := fiber._ids(entry['nutrients'])[0])}
            versions = dict(db.execute(
                'SELECT id,recipe_id FROM nutrition_recipe_versions WHERE id IN (SELECT value FROM json_each(?))',
                (json.dumps(sorted(ids)),))) if ids else {}
        for day, target in resolved.items():
            entries = snapshots.get(day, [])
            extra = supplement_macros(doses.get(day, []))
            summary = self._diary_totals(day, entries, day in completed, target, extra)
            info = fiber.aggregate(by_date.get(day, []), summary['nutrients']['fiber'])
            summary['fiberInfo'] = info
            if info['knownSum'] is not None and not info['partial']:
                summary['nutrients']['fiber'] = info['knownSum']
            count = logged_counts.get(day, 0)
            if count != len(entries) or (trend_details and not count):
                summary['recordedKcal'] = self._diary_totals(day, entries[:count], False, {}, extra)['nutrients']['kcal']
            known = {'fiber': info['knownSum']} if info['partial'] else {}
            for key in (('protein', 'fat', 'addedSugars') if trend_details else ()) + ('carbs', 'sugars', 'saturatedFat'):
                if summary['nutrients'][key] is not None:
                    continue
                values = [Decimal(str(entry[key])) for entry in entries if entry.get(key) is not None]
                if values or key in extra:
                    known[key] = text(sum(values) + extra.get(key, 0))
            if known:
                summary['partialNutrients'] = known
            if trend_details:
                summary['items'] = [self._trend_item(entry) for entry in by_date.get(day, [])]
                summary['macroInfo'] = macros.aggregate([item['macroInfo'] for item in summary['items']])
                self._add_declared_fat(summary['macroInfo'], extra)
                if intelligence:
                    for item, entry in zip(summary['items'], by_date.get(day, []), strict=True):
                        version, _ = fiber._ids(entry['nutrients'])
                        item['recipeId'] = versions.get(version)
                        item['fiberInfo'] = {key: value for key, value in entry['fiberInfo'].items()
                                             if key not in ('missing', 'references')}
                        item.pop('missingFiber')
                        if planner:
                            item.update(unit=entry['unit'], quantity=text(entry['quantity']), recipeVersionId=version)
                        else:
                            item.pop('name')
            if recorded_only or day in micro_dates:
                totals = diary_micros([e['micronutrients'] for e in by_date.get(day, [])], doses.get(day, []))
            if day in micro_dates:
                # Match the diary's units, forms and dose semantics. Keep the range payload
                # compact. The client already owns the exact comparison rules for each goal.
                summary['goalMicros'] = []
                for item in totals:
                    value = None if item.get('unknownAmount') else item['value']
                    sources = item.get('sources') or {}
                    summary['goalMicros'].append(dict(name=item['name'], unit=item['unit'], value=value,
                        partial=item['partial'], estimated=bool(item.get('estimated')),
                        food=sources.get('food', value), supplements=sources.get('supplements')))
            if recorded_only:
                summary.update(self._recorded_quality(entries, summary, extra), micronutrients=totals)
                summary['metrics']['fiber'].update(info)
                if day == contribution_day:
                    for dose in doses.get(day, []):
                        amounts = supplement_macros([dose])
                        if 'kcal' in amounts:
                            contributions.append(dict(name=dose['bottle']['declaration']['name'], meal=dose['meal'],
                                kcal=text(amounts['kcal']), carbs=None, recordedCarbs=None, estimated=False, carbsEstimated=False))
                    summary['contributions'] = {
                        key: sorted((entry for entry in contributions if entry[key] is not None),
                             key=lambda entry: (-Decimal(str(entry[key])), entry['meal'], entry['name']))[:3]
                        for key in ('kcal','carbs','recordedCarbs')
                    }
            result.append(summary)
        return result

    @staticmethod
    def _archived_unit_masses(db, entries):
        # A piece or ml may have changed mass since the log was saved.
        needed = set()
        for entry in entries:
            snap = entry['nutrients']
            source = snap.get('provenance') or {}
            version = source.get('nutritionVersionId')
            if (version and snap.get('sourceKind') == 'food' and entry['unit'] in ('piece', 'ml')
                    and not source.get('gramsPerUnit')):
                needed.add((version, snap.get('sourceId'), entry['unit']))
        if not needed:
            return {}
        masses = {}
        for version, food_id, unit, grams in db.execute("""
                SELECT v.id, f.id, f.unit, f.grams_per_unit FROM nutrition_nutrition_versions v
                JOIN nutrition_foods f ON f.id=v.food_id
                WHERE v.id IN (SELECT value FROM json_each(?))
                AND v.rowid=(SELECT MAX(rowid) FROM nutrition_nutrition_versions WHERE food_id=f.id)
                AND f.grams_per_unit IS NOT NULL""", (json.dumps([k[0] for k in needed]),)):
            masses[version, food_id, unit] = decimal(grams)
        missing = needed - masses.keys()
        if missing:
            # Frozen recipe ingredients can still carry that exact version's conversion.
            candidates = {}
            for version, food_id, unit, grams in db.execute("""
                    SELECT json_extract(food_snapshot_json, '$.nutritionVersionId'),
                           json_extract(food_snapshot_json, '$.id'),
                           json_extract(food_snapshot_json, '$.unit'),
                           json_extract(food_snapshot_json, '$.gramsPerUnit')
                    FROM nutrition_recipe_ingredients
                    WHERE json_extract(food_snapshot_json, '$.nutritionVersionId') IN
                          (SELECT value FROM json_each(?))""", (json.dumps([k[0] for k in missing]),)):
                if grams is not None and (version, food_id, unit) in missing:
                    candidates.setdefault((version, food_id, unit), set()).add(Decimal(str(grams)))
            masses.update({key: next(iter(values)) for key, values in candidates.items() if len(values) == 1})
        return masses

    @staticmethod
    def _recorded_micros(db, entries, frozen, *, explain=False):
        """One read path for diary entries and trends, always using the logged versions."""
        masses = NutritionService._archived_unit_masses(db, entries)
        versions = {(e['nutrients'].get('provenance') or {}).get('nutritionVersionId')
                    for e in entries if e['nutrients'].get('sourceKind') == 'food'}
        versions.discard(None)
        # Match the archived version, never the latest composition of the food.
        archived = {}
        foods = {}
        if versions:
            for version, food_id, source, fdc, metadata in db.execute("""
                    SELECT v.id, v.food_id, v.source, v.source_id, v.metadata_json
                    FROM nutrition_nutrition_versions v
                    WHERE v.id IN (SELECT value FROM json_each(?))
                    AND NOT EXISTS (SELECT 1 FROM nutrition_food_barcodes b WHERE b.food_id=v.food_id)""",
                    (json.dumps(sorted(versions)),)):
                archived[version, food_id] = (source, fdc, json.loads(metadata or '{}'))
            for version, food_id, name, value, unit in db.execute("""
                    SELECT n.version_id,v.food_id,n.nutrient,n.value,n.unit FROM nutrition_nutrient_values n
                    JOIN nutrition_nutrition_versions v ON v.id=n.version_id
                    WHERE n.version_id IN (SELECT value FROM json_each(?)) AND n.nutrient LIKE 'micro:%'""",
                    (json.dumps(sorted(versions)),)):
                foods.setdefault((version, food_id), {})[name[6:]] = dict(value=decimal(value), unit=unit)

        coverage = []
        for entry in entries:
            snap = entry['nutrients']
            source = snap.get('provenance') or {}
            quantity = Decimal(str(entry['quantity']))
            components = []
            stored = identified_micros(snap.get('micronutrients', []))
            recovered = []
            if snap.get('sourceKind') == 'food':
                key = (source.get('nutritionVersionId'), snap.get('sourceId'))
                grams = source.get('gramsPerUnit') or masses.get((*key, entry['unit']))
                food = dict(unit=entry['unit'], gramsPerUnit=grams, micronutrients=foods.get(key, {}),
                            nutritionData=source.get('nutritionData'), sourceId=source.get('sourceId'),
                            state=source.get('state'), name=entry.get('name'))
                identity = (source.get('source'), source.get('sourceId'), source.get('nutritionData'))
                food['source'] = source.get('source')
                linked = (not snap.get('photoEstimate') and archived.get(key) == identity
                          and catalogue_reference(food) is not None)
                if not linked and 'micronutrients' in snap:
                    food['micronutrients'] = {}
                recovered = food_micros(food, quantity, linked=linked)
                if explain:
                    components.append((food, quantity, set()))
            elif entry['unit'] == 'portion':
                parts = fiber.ingredients(snap, *frozen)
                if parts:
                    count, ingredients = parts
                    # Resolve each frozen ingredient, using actual batch quantities when prepared.
                    readings = [food_micros(food, weight, linked=not snap.get('photoEstimate'))
                                for food, weight in ingredients]
                    recovered = scale_micros(combine_micros(readings), quantity, count)
                    if explain:
                        for (food, weight), rows in zip(ingredients, readings):
                            known = {row['key'] for row in identified_micros(rows)}
                            components.append((food, weight * quantity / count, known))
            # Restore gaps only. An explicit snapshot (including zero) takes precedence.
            values = {row['key']: row for row in stored}
            for row in identified_micros(recovered):
                old = values.get(row['key'])
                if old is None:
                    values[row['key']] = row
                elif old['partial'] and row.get('covered', 0) > old.get('covered', 0):
                    if entry['unit'] == 'portion' and row.get('usdaRefs'):
                        # Preserve the logged subtotal, including explicit zero. Only add
                        # contributions absent from the original ingredient coverage.
                        if old.get('total') != row['total']:
                            continue
                        estimates = [Decimal(r['value']) for part in readings for r in part
                                     if r.get('usdaRefs') and not set(r['usdaRefs']).intersection(old.get('usdaRefs', []))
                                     and (r['name'], r['unit']) == (row['name'], row['unit'])]
                        expected = old.get('covered', 0) + len(estimates)
                        if expected > row['covered']:
                            continue
                        if expected == row['covered']:
                            row['value'] = text(Decimal(old['value']) + sum(estimates) * quantity / count)
                    values[row['key']] = row
            entry['micronutrients'] = list(values.values())
            if explain:
                coverage.append((entry, components, {k for k, row in values.items() if not row['partial']}))
            if snap.get('photoEstimate'):
                for row in entry['micronutrients']:
                    row['estimated'] = True

        return coverage

    @staticmethod
    def _recorded_quality(entries, summary, extra):
        comparable = [comparable_snapshot(e) for e in entries]
        estimates = sum(bool(e.get('photoEstimate') or e.get('sourceKind') == 'estimate') for e in entries)
        metrics = {}
        for key in ('kcal','carbs','protein','fat','fiber'):
            parts = comparable if key == 'carbs' else entries
            values = [Decimal(str(e[key])) for e in parts if e.get(key) is not None]
            full = summary['comparableNutrients' if key == 'carbs' else 'nutrients'][key]
            metrics[key] = dict(value=full, knownSum=text(sum(values) + extra.get(key, 0)) if values else full,
                covered=len(values), total=len(parts), unit='kcal' if key=='kcal' else 'g',
                definition='eu_available' if key=='carbs' else key,
                estimated=bool(estimates or (key=='carbs' and any(e.get('carbComparison')=='estimated' for e in entries))))
        # The diary's recorded carbohydrate total is independent of comparison eligibility.
        recorded_carbs = [e for e in entries if e.get('carbs') is not None]
        metrics['carbs']['recorded'] = dict(
            value=summary['nutrients']['carbs'] if recorded_carbs else None,
            knownSum=text(sum(Decimal(str(e['carbs'])) for e in recorded_carbs)) if recorded_carbs else None,
            covered=len(recorded_carbs),
            estimated=any(e.get('photoEstimate') or e.get('sourceKind') == 'estimate' for e in recorded_carbs),
        )
        return dict(entryCount=len(entries),realized=sum(bool(e.get('planId')) for e in entries),
            sources=sorted({e.get('sourceKind') or 'unknown' for e in entries}),
            nutrientSources=sorted({str(e.get('provenance',{}).get('source') or 'unknown') for e in entries}),
            estimates=estimates,metrics=metrics)

    @staticmethod
    def _add_declared_fat(info, extra):
        if 'fat' not in extra:
            return
        fat = info.setdefault('fat', {})
        if 'value' in fat and fat['value'] is None:
            fat['partial'] = True
        fat['value'] = text(Decimal(fat.get('value') or '0') + extra['fat'])

    @staticmethod
    def _diary_totals(day, snapshots, complete, targets, extra=None):
        nutrients = total(snapshots) if snapshots else dict.fromkeys(KEYS, '0' if complete else None)
        comparable = total([comparable_snapshot(snapshot) for snapshot in snapshots]) if snapshots else dict(nutrients)
        # A confirmed supplement contributes only what its frozen label declares.
        # It is not a food entry and cannot make an unknown food value complete.
        for key, amount in (extra or {}).items():
            for values in (nutrients, comparable):
                if not snapshots or values[key] is not None:
                    values[key] = text(Decimal(values[key] or '0') + amount)
        status = combined_status(snapshot.get('carbComparison', 'unavailable') for snapshot in snapshots)
        if not snapshots and not complete:
            status = 'unavailable'
        return {'date': str(day), 'nutrients': nutrients, 'complete': complete, 'targets': {key: value for key, value in targets.items() if key not in ('macroShares', 'micronutrientGoals', 'calorieGoalProvisional')},
                'micronutrientGoals': targets.get('micronutrientGoals', {}),
                'calorieGoalProvisional': targets.get('calorieGoalProvisional', False),
                'comparableNutrients': comparable, 'carbComparison': status, 'targetCarbDefinition': 'eu_available'}

    def _open_diary_after_food_change(self, db, day):
        # Food writes and undo already reopen a confirmed day. Apply the same
        # exact-revision supplement reversal inside the current transaction.
        day = str(day)
        previous = db.execute('SELECT complete FROM nutrition_diary_days WHERE entry_date=?', (day,)).fetchone()
        if previous and previous[0]:
            from .supplements import SupplementService
            SupplementService(self).reopen_day(db, day)
        db.execute('INSERT INTO nutrition_diary_days VALUES (?,0) ON CONFLICT(entry_date) DO UPDATE SET complete=0', (day,))

    def complete_day(self, db, day, complete, garmin, supplement_plan=None):
        from .supplements import SupplementService
        if day > self.today():
            raise DomainError('Budući dan ne može biti zaključen.', 422)
        db.execute('BEGIN IMMEDIATE')
        previous = db.execute('SELECT complete FROM nutrition_diary_days WHERE entry_date=?', (str(day),)).fetchone()
        confirmed = {}
        reopened = 0
        if complete and supplement_plan and not (previous and previous[0]):
            confirmed = SupplementService(self).confirm_for_day(db, day, supplement_plan)
        elif not complete and previous and previous[0]:
            reopened = SupplementService(self).reopen_day(db, day)
        db.execute('INSERT INTO nutrition_diary_days VALUES (?,?) ON CONFLICT(entry_date) DO UPDATE SET complete=excluded.complete',
                   (str(day), int(complete)))
        diary = self.diary(db, day, garmin=garmin)
        if complete:
            self.freeze_completed_goal(db, day, diary['targets'],
                                       provisional=diary['calorieGoalProvisional'])
            diary['completionSummary'] = {**self.diary_completion_summary(db, day, garmin), **confirmed}
        else:
            diary['supplementsReopened'] = reopened
        return diary

    def diary(self,db,day,resolved_targets=None,garmin=None,*,include_plans=True):
        if not db.in_transaction:
            db.execute('BEGIN')
        entries=rows(db,'SELECT * FROM nutrition_food_log_entries WHERE entry_date=? AND voided=0 ORDER BY created_at',(str(day),))
        for e in entries:
            e['nutrients'] = json.loads(e.pop('snapshot_json'))
            e['quantity'] = text(decimal(e['quantity']))
            kind = e['nutrients'].get('sourceKind')
            e['quantityEditable'] = bool(e['operation_id'] and (kind == 'estimate'
                or (kind in ('food', 'recipe', 'portion') and e['nutrients'].get('sourceId'))))
            provenance = e['nutrients'].get('provenance', {})
            if provenance.get('recipeVersionId') and 'ingredientSources' not in provenance:
                foods = frozen_foods(db, provenance['recipeVersionId'])
                provenance['ingredientSources'] = [ingredient_source(food) for food in foods]
        logged_count = len(entries)
        realized_plans = {e['nutrients']['planId'] for e in entries if 'planId' in e['nutrients']}
        plan_history = []
        for plan in (self._diary_plans(db, day, day) if include_plans else ()):
            if 'nutrients' in plan:
                entries.append(plan)
            elif plan['id'] not in realized_plans:
                plan_history.append(plan)
        complete=rows(db,'SELECT complete FROM nutrition_diary_days WHERE entry_date=?',(str(day),))
        if resolved_targets is None:
            targets=rows(db,'SELECT data_json FROM nutrition_target_periods WHERE effective_date<=? ORDER BY effective_date DESC LIMIT 1',(str(day),))
            resolved_targets = self.resolve_targets(db, {str(day): json.loads(targets[0]['data_json']) if targets else {}}, garmin)[str(day)]
        frozen = fiber.frozen_data(db, entries, include_macros=True)
        usda_carbs.project_entries(entries, frozen)
        from .supplements import SupplementService, daily_supplements, supplement_macros
        supplements = daily_supplements(db, day)
        extra = supplement_macros(supplements)
        totals = self._diary_totals(day, [entry['nutrients'] for entry in entries],
                                    bool(complete and complete[0]['complete']), resolved_targets, extra)
        from .meal_photos import PHOTO_LIMIT
        photos = {}
        for meal, photo_id in db.execute('SELECT meal, photo_id FROM nutrition_meal_photos WHERE entry_date=? ORDER BY meal,position', (str(day),)):
            photos.setdefault(meal, []).append(photo_id)
        from .supplement_micros import diary_micros
        if not totals['complete'] and day <= self.today():
            totals['supplementCompletion'], _ = SupplementService(self).completion_plan(db, day, supplements)
        macros.annotate(db, entries, frozen=frozen)
        coverage = self._recorded_micros(db, entries[:logged_count], frozen, explain=True)
        micro_parts = [e['micronutrients'] for e in entries[:logged_count]]
        recorded_micros = diary_micros(micro_parts, supplements)
        partial = {row['key'] for row in recorded_micros if row['partial']}
        for entry, components, complete in coverage:
            if partial - complete:
                explain_gaps(entry, partial - complete, components)
        # Keep the existing plan-inclusive contract for the planner, calendar and meals.
        def macro_totals(parts):
            result = macros.diary_totals(parts)
            self._add_declared_fat(result['macroInfo'], extra)
            for meal, amounts in per_meal.items():
                if 'fat' in amounts:
                    self._add_declared_fat(result['mealMacros'].setdefault(meal, {}), amounts)
            return result

        per_meal = {}
        if extra:
            for meal in {item['meal'] for item in supplements}:
                amounts = supplement_macros([item for item in supplements if item['meal'] == meal])
                if amounts:
                    per_meal[meal] = amounts
            totals['supplementMeals'] = {meal: {key: text(v) for key, v in values.items()}
                                         for meal, values in per_meal.items()}
        if logged_count != len(entries):
            logged = entries[:logged_count]
            actual = self._diary_totals(day, [e['nutrients'] for e in logged], False, {}, extra)
            totals['recorded'] = {key: actual[key] for key in ('nutrients', 'comparableNutrients', 'carbComparison')}
            totals['recorded']['micronutrients'] = recorded_micros
            micro_parts.extend(e['micronutrients'] for e in entries[logged_count:])
            totals['recorded']['fiberInfo'] = fiber.aggregate(logged, actual['nutrients']['fiber'])
            totals['recorded']['mealFiber'] = fiber.meal_totals(logged)
            totals['recorded'].update(macro_totals(logged))
        if resolved_targets.get('calorieGoalMode') == 'garmin' and garmin and day in garmin:
            goal = garmin[day]
            if goal.get('targetCalories') is not None and not db.execute(
                    'SELECT 1 FROM nutrition_final_garmin_targets WHERE entry_date=?', (str(day),)).fetchone():
                totals['goalParts'] = {key: goal.get(key) for key in ('restingCalories', 'activeCalories', 'daysUsed')}
        meals = fiber.meal_totals(entries)
        return {**totals, **(macro_totals(entries) if entries or extra else {}),
                'fiberInfo': fiber.aggregate(entries, totals['nutrients']['fiber']),
                **({'mealFiber': meals} if meals else {}),
                'entries': entries, 'micronutrients': recorded_micros if logged_count == len(entries) else diary_micros(micro_parts, supplements),
                **({'supplements': supplements} if supplements else {}),
                'mealPhotos': {meal: ids[0] for meal, ids in photos.items()}, 'mealPhotoGallery': photos, 'mealPhotoLimit': PHOTO_LIMIT,
                **({'planHistory': plan_history} if plan_history else {})}

    def clear_meal(self, key, day, meal, expected):
        def clear(db, operation):
            entries = rows(db, """SELECT id,operation_id FROM nutrition_food_log_entries
                WHERE entry_date=? AND meal=? AND voided=0 ORDER BY rowid DESC""", (str(day),meal))
            plans = list(self._diary_plans(db,day,day,active_only=True,meal=meal))
            actual = {entry['id']:0 for entry in entries}
            actual.update({plan['id']:plan['plan']['version'] for plan in plans})
            if actual != expected:
                raise DomainError('Obrok se promijenio. Ponovno otvori dnevnik prije brisanja.')
            for entry in entries:
                original = entry['operation_id']
                if not original or db.execute('SELECT count(*) FROM nutrition_food_log_entries WHERE operation_id=? AND voided=0',(original,)).fetchone()[0] != 1:
                    raise DomainError('Ovaj unos zahtijeva pojedinačnu provjeru.')
                self.repo.record_operation(db,'reverse',uid(),{'id':original},
                    lambda connection, op: self._reverse_operation(connection,op,original))
            for plan in plans:
                if plan['plan']['linkedToShopping']:
                    db.execute("UPDATE nutrition_meal_plan_entries SET status='skipped',version=version+1 WHERE id=?", (plan['id'],))
                else:
                    db.execute('DELETE FROM nutrition_meal_plan_entries WHERE id=?',(plan['id'],))
            return {'date':str(day)}
        return self.repo.operation('clear-meal',key,{'day':str(day),'meal':meal,'entries':expected},clear)

    def reverse(self,key,operation_id):
        return self.repo.operation('reverse', key, {'id':operation_id},
            lambda db, op:self._reverse_operation(db, op, operation_id))

    def _reverse_operation(self, db, op, operation_id):
        old=one(db,'SELECT * FROM nutrition_operations WHERE id=?',(operation_id,))
        if old['operation_type'] in ('create-plan', 'consume-plan'):
            raise DomainError('Plan ili evidentirane porcije izmijeni u dnevniku.')
        if old['operation_type'] in ('meal_text_log', 'repeat_meal'):
            raise DomainError('Poništi pojedine stavke obroka u dnevniku.')
        if old['operation_type'] in ('photo_log', 'usda_food_create', 'matvaretabellen_food_create'):
            if old['operation_type']=='photo_log':
                raise DomainError('Poništi pojedine unose fotografije u dnevniku.')
            raise DomainError('Namirnicu možeš urediti u katalogu.')
        if old['reversed_by'] or old['operation_type']=='reverse':raise DomainError('Operacija je već poništena ili je kompenzacijska.')
        transactions=rows(db,'SELECT * FROM nutrition_inventory_transactions WHERE operation_id=?',(operation_id,))
        restores_consumption = old['operation_type'] == 'log' and all(t['delta'] < 0 for t in transactions)
        for t in transactions:
            newer = rows(db, '''
                SELECT o.operation_type FROM nutrition_inventory_transactions t
                JOIN nutrition_operations o ON o.id=t.operation_id
                WHERE t.lot_id=?
                  AND t.rowid>(SELECT MAX(rowid) FROM nutrition_inventory_transactions WHERE operation_id=?)
                  AND o.reversed_by IS NULL AND o.operation_type<>'reverse'
            ''', (t['lot_id'], operation_id))
            if restores_consumption:
                # Relative changes can coexist with restoring stock. An absolute count supersedes it.
                if any(change['operation_type'] == 'adjustment' for change in newer):
                    raise DomainError('Stanje zalihe naknadno je ručno postavljeno. Prvo provjeri tu korekciju.')
            elif newer:
                raise DomainError('Lot ima kasnije promjene. Najprije poništi povezane novije operacije.')
        for t in reversed(transactions):
            if not t['event_date']:
                raise DomainError('Za poništavanje stare operacije nedostaje poslovni datum.', 409)
            self.change(db,op,t['lot_id'],-t['delta'],'reversal', t['event_date'])
        db.execute('UPDATE nutrition_food_log_entries SET voided=1 WHERE operation_id=?',(operation_id,))
        affected = rows(db, 'SELECT DISTINCT entry_date FROM nutrition_food_log_entries WHERE operation_id=?', (operation_id,))
        for entry in affected:
            self._open_diary_after_food_change(db, entry['entry_date'])
        db.execute('UPDATE nutrition_operations SET reversed_by=? WHERE id=?',(op,operation_id))
        db.execute('UPDATE nutrition_prep_schedule SET status=?,operation_id=NULL WHERE operation_id=?',('planned',operation_id))
        if old['operation_type']=='purchase':
            request_result=json.loads(old['result_json'])
            db.execute('UPDATE nutrition_shopping_items SET received=0,checked=?,version=version+1 WHERE id=?',
                       (int(bool(request_result.get('previouslyChecked'))),request_result.get('itemId')))
        return {'reversed':operation_id, **({'date':affected[0]['entry_date']} if len(affected)==1 else {})}

    def plan(self,db,start,end):
        entries = rows(db, '''
            SELECT p.*, EXISTS(SELECT 1 FROM nutrition_shopping_sources s WHERE s.plan_id=p.id) AS linkedToShopping
            FROM nutrition_meal_plan_entries p
            WHERE entry_date BETWEEN ? AND ? ORDER BY entry_date,meal
        ''', (str(start), str(end)))
        for e in entries:
            e['linkedToShopping']=bool(e['linkedToShopping'])
            recipe=self.recipe(db,version_id=e['recipe_version_id'])
            e['portions']=text(decimal(e['portions']));e['name']=recipe['name'];e['nutrients']=scaled(recipe['perPortion'],Decimal(e['portions']));e['estimatedCost']=text(Decimal(recipe['costPerPortion'])*Decimal(e['portions'])) if recipe['costPerPortion'] is not None else None
            e['comparableNutrients'] = scaled(recipe['perPortionComparable'], Decimal(e['portions']))
            e['carbComparison'] = recipe['carbComparison']
        return entries

    def plan_summary(self,db,start,end):
        entries=[e for e in self.plan(db,start,end) if e['status']!='skipped']
        return {'nutrients':total([e['nutrients'] for e in entries]),'estimatedCost':text(sum((Decimal(e['estimatedCost']) for e in entries),Decimal(0))) if all(e['estimatedCost'] is not None for e in entries) else None,
                'comparableNutrients':total([e['comparableNutrients'] for e in entries]),
                'carbComparison':combined_status(e['carbComparison'] for e in entries),
                'days':[{'date':str(start+timedelta(days=i)),'nutrients':total([e['nutrients'] for e in entries if e['entry_date']==str(start+timedelta(days=i))])} for i in range((end-start).days+1)]}

    @staticmethod
    def _plan_has_current_diary_entry(db, plan_id):
        return db.execute("""
            SELECT 1 FROM nutrition_meal_plan_entries p JOIN nutrition_food_log_entries e
              ON e.entry_date=p.entry_date AND e.voided=0
            WHERE p.id=? AND p.status='consumed' AND json_extract(e.snapshot_json,'$.planId')=p.id LIMIT 1
        """, (plan_id,)).fetchone()

    def delete_plan(self, plan_id, expected_version):
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            version = db.execute('SELECT version FROM nutrition_meal_plan_entries WHERE id=?', (plan_id,)).fetchone()
            if not version or version[0] != expected_version:
                raise DomainError('Plan je promijenjen ili uklonjen. Osvježi dnevnik.')
            if db.execute('SELECT 1 FROM nutrition_shopping_sources WHERE plan_id=? LIMIT 1', (plan_id,)).fetchone():
                raise DomainError('Plan je povezan s kupovinom. Za otkazivanje odaberi status Preskočeno.')
            if self._plan_has_current_diary_entry(db, plan_id):
                raise DomainError('Obrok je već realiziran. Količinu možeš izmijeniti u dnevniku.')
            db.execute('DELETE FROM nutrition_meal_plan_entries WHERE id=?', (plan_id,))
            return {'id':plan_id}

    def _create_plan(self, db, data):
        self._require_enabled_meal(db, data['meal'])
        self.require_active_recipe(db, data['recipeVersionId'])
        new_id = uid()
        db.execute('INSERT INTO nutrition_meal_plan_entries (id,entry_date,meal,recipe_version_id,portions,status) VALUES (?,?,?,?,?,?)',
                   (new_id, str(data['date']), data['meal'], data['recipeVersionId'],
                    fixed(data['portions']), data.get('status', 'planned')))
        return {'id': new_id, 'date': str(data['date'])}

    def save_plan(self,data,plan_id=None, *, key=None):
        def write(db, operation=None):
            if not plan_id:
                return self._create_plan(db, data)
            self.require_active_recipe(db, data['recipeVersionId'])
            previous = db.execute('SELECT meal FROM nutrition_meal_plan_entries WHERE id=? AND version=?',
                                  (plan_id, data['expectedVersion'])).fetchone()
            if previous and previous[0] != data['meal']:
                self._require_enabled_meal(db, data['meal'])
            if self._plan_has_current_diary_entry(db, plan_id):
                raise DomainError('Obrok je već realiziran. Količinu možeš izmijeniti u dnevniku.')
            cur=db.execute('UPDATE nutrition_meal_plan_entries SET entry_date=?,meal=?,recipe_version_id=?,portions=?,status=?,version=version+1 WHERE id=? AND version=?',(str(data['date']),data['meal'],data['recipeVersionId'],fixed(data['portions']),data.get('status','planned'),plan_id,data['expectedVersion']))
            if cur.rowcount!=1:raise DomainError('Plana nema ili je promijenjen.')
            return {'id':plan_id, 'date':str(data['date'])}
        # The existing operation timestamp distinguishes advance plans from a
        # plan added or moved to today after midnight, even for keyless callers.
        result = self.repo.operation('create-plan', key if key is not None else uid(), data, write)
        if key is None:
            result.pop('operationId')
        return result

    def _check_automatic_day(self, db, entry, day):
        # Inside the same write lock as realization, after any manual edit.
        if (day != self.today() or entry['entry_date'] != str(day) or db.execute(
                'SELECT 1 FROM nutrition_diary_days WHERE entry_date=? AND complete=1', (str(day),)).fetchone()):
            raise DomainError('Dan je zaključen ili je datum promijenjen.')

    def record_due_meals(self, day, local_tz):
        """Post only this local day's advance plans. Replays never reopen old days."""
        if day != self.today():
            return 0
        start = datetime.combine(day, datetime.min.time(), local_tz).astimezone(timezone.utc).isoformat(timespec='seconds')
        with self.connection() as db:
            if db.execute('SELECT 1 FROM nutrition_diary_days WHERE entry_date=? AND complete=1', (str(day),)).fetchone():
                return 0
            plans = rows(db, """SELECT p.id,p.version FROM nutrition_meal_plan_entries p
                WHERE p.entry_date=? AND p.status IN ('planned','prepared')
                AND NOT EXISTS (SELECT 1 FROM nutrition_operations o WHERE o.operation_type='create-plan'
                    AND o.created_at>=? AND json_extract(o.result_json,'$.id')=p.id)
                ORDER BY p.rowid""", (str(day), start))
            deferred = rows(db, """SELECT id,quantity FROM nutrition_food_log_entries
                WHERE entry_date=? AND voided=0 AND json_extract(snapshot_json,'$.inventoryOnDate')=1
                ORDER BY rowid""", (str(day),))
        skipped = 0
        for plan in plans:
            try:
                self.consume_plan(f"due:{plan['id']}:{plan['version']}", plan['id'],
                    {'expectedVersion': plan['version'], 'allowShortage': True}, automatic_day=day)
            except DomainError:
                # A concurrent manual action wins. Never block the other meals.
                skipped += 1
        for entry in deferred:
            try:
                # Replace the pending log through the normal correction path to
                # preserve its nutrients and leave exactly one reversible entry.
                self.edit_log_quantity('due:' + entry['id'], entry['id'],
                    {'quantity': decimal(entry['quantity']), 'allowShortage': True}, automatic_day=day)
            except DomainError:
                skipped += 1
        return skipped

    def consume_plan(self, key, plan_id, data, *, automatic_day=None):
        def consume(db, operation):
            plan = one(db, 'SELECT * FROM nutrition_meal_plan_entries WHERE id=?', (plan_id,))
            if automatic_day is not None:
                self._check_automatic_day(db, plan, automatic_day)
            if plan['entry_date'] > str(self.today()):
                raise DomainError('Obrok možeš evidentirati kao pojeden od dana koji si odabrao.', 422)
            if plan['version'] != data['expectedVersion'] or plan['status'] not in ('planned','prepared'):
                raise DomainError('Plan je u međuvremenu izmijenjen. Osvježi dnevnik.')
            quantity = decimal(plan['portions'])
            record = {'date':plan['entry_date'], 'meal':plan['meal'], 'sourceId':plan['recipe_version_id'],
                      'kind':'recipe', 'quantity':quantity, 'allowShortage':data['allowShortage']}
            if automatic_day is not None:
                record['automaticPlan'] = True
            records = []
            if plan['status'] == 'planned':
                records.append(record)
            else:
                remaining = plan['portions']
                for lot in available_lots(db, plan['entry_date'], recipe_version_id=plan['recipe_version_id']):
                    take = min(remaining, lot['quantity'])
                    records.append({**record, 'sourceId':lot['id'], 'kind':'portion', 'quantity':decimal(take)})
                    remaining -= take
                    if not remaining:
                        break
                if remaining:
                    name = one(db, "SELECT json_extract(data_json,'$.name') AS name FROM nutrition_recipe_versions WHERE id=?",
                               (plan['recipe_version_id'],))['name']
                    shortage = {'name':name, 'unit':'portion', 'quantity':text(decimal(remaining))}
                    self._check_diary_shortages(db, [shortage], data)
                    # Prepared ingredients have already been used. Only debit available cooked portions.
                    records.append({**record, 'quantity':decimal(remaining), 'consumeInventory':False,
                                    'preparedShortage':shortage})
            for index, item in enumerate(records):
                self.repo.record_operation(db, 'log', f'plan:{operation}:{index}', item,
                    lambda connection, op: self._write_log(connection, op, item, plan_id=plan_id))
            db.execute("UPDATE nutrition_meal_plan_entries SET status='consumed',version=version+1 WHERE id=?", (plan_id,))
            return {'date':plan['entry_date'], 'id':plan_id}
        return self.repo.operation('consume-plan', key, {'planId':plan_id, **data}, consume)

    def consumption(self, db, end):
        start = end - timedelta(days=29)
        records = rows(db, """
            SELECT f.id AS foodId, f.name, f.unit,
                   (SELECT json_extract(v.metadata_json, '$.labelIcon') FROM nutrition_nutrition_versions v
                    WHERE v.food_id=f.id ORDER BY v.rowid DESC LIMIT 1) AS labelIcon,
                   SUM(-t.delta) AS quantity, MAX(t.event_date) AS lastUsed
            FROM nutrition_inventory_transactions t
            JOIN nutrition_operations o ON o.id=t.operation_id
            JOIN nutrition_inventory_lots l ON l.id=t.lot_id
            JOIN nutrition_foods f ON f.id=l.food_id
            WHERE t.event_date BETWEEN ? AND ?
              AND t.delta<0 AND o.reversed_by IS NULL
              AND ((o.operation_type='log' AND t.reason='consumption')
                OR (o.operation_type='cook' AND t.reason='cooking'))
            GROUP BY f.id, f.name, f.unit
            ORDER BY f.unit, quantity DESC, f.name COLLATE NOCASE, f.id
        """, (str(start), str(end)))
        for item in records:
            if not item['labelIcon']:
                item.pop('labelIcon')
            item['quantity'] = text(decimal(item['quantity']))
        return {'start': str(start), 'end': str(end), 'items': records}

    def shopping_from_consumption(self, key, data):
        end = data['end']
        selected = sorted(data['items'], key=lambda item: item['foodId'])

        def create(db, _operation):
            consumed = {item['foodId']: Decimal(item['quantity'])
                        for item in self.consumption(db, end)['items']}
            if any(consumed.get(item['foodId']) != item['quantity'] for item in selected):
                raise DomainError('Potrošnja se promijenila. Osvježi pregled i ponovno odaberi namirnice.')
            list_id = uid()
            db.execute('INSERT INTO nutrition_shopping_lists VALUES (?,?,?,1)',
                       (list_id, f'Kupovina prema potrošnji · {end.strftime("%d.%m.%Y.")}', now()))
            for item in selected:
                quantity = fixed(item['quantity'])
                db.execute('INSERT INTO nutrition_shopping_items (id,list_id,food_id,required,quantity) VALUES (?,?,?,?,?)',
                           (uid(), list_id, item['foodId'], quantity, quantity))
            return {'id': list_id}

        return self.repo.operation('shopping-consumption', key, {'end': end, 'items': selected}, create)

    def shopping(self,db,start,end):
        if end<start or (end-start).days>90:raise DomainError('Odaberi raspon do 90 dana.',422)
        entries=self.plan(db,start,end);needs={};sources={}
        # Simulated allocation across meals avoids reusing the same stock for each recipe.
        # Plans are ordered by date. A later replenishment or count does not
        # increase the same lot's spendable balance on an earlier date.
        allocated={}
        def reserve(lot, requested):
            used=allocated.get(lot['id'],0)
            take=min(requested,max(0,lot['quantity']-used))
            allocated[lot['id']]=used+take
            return take
        for entry in entries:
            if entry['status'] in ('consumed','skipped'):continue
            recipe=self.recipe(db,version_id=entry['recipe_version_id'])
            portions=Decimal(entry['portions'])
            for lot in available_lots(db, entry['entry_date'], recipe_version_id=recipe['versionId']):
                portions-=decimal(reserve(lot,fixed(portions)))
            for fid,q in self.requirements(recipe,portions).items():
                sources.setdefault(fid,set()).add(entry['id'])
                required=q
                for lot in available_lots(db, entry['entry_date'], food_id=fid):
                    q-=reserve(lot,q)
                n=needs.setdefault(fid,{'required':0,'missing':0});n['required']+=required;n['missing']+=q
        items=[]
        for fid,n in needs.items():
            food=self.food(db,fid)
            price=self.recipe_ingredient_price(db,food)
            cost=decimal(price['cost'],10000)*Decimal(n['missing'])/price['quantity'] if price else None
            items.append({'foodId':fid,'name':food['name'],'unit':food['unit'],'required':text(decimal(n['required'])),'available':text(decimal(n['required']-n['missing'])),'quantity':text(decimal(n['missing'])),'cost':text(cost) if cost is not None else None,'priceDate':price['purchased_on'] if price else None,'planIds':sorted(sources[fid])})
        return items
