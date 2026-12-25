"""Local supplement ledger. A dose freezes its bottle and declaration on confirmation."""
import json
from decimal import Decimal

from .engine import decimal, fixed, text
from .repository import DomainError, digest, dumps, now, one, rows, uid

BOTTLE_COLUMNS = """b.id AS bottle_id,b.product_id,b.quantity AS stock,b.tracking,
                    d.id AS declaration_id,d.data_json,d.front_thumbnail IS NOT NULL AS has_front,
                    d.label_image IS NOT NULL AS has_label"""
BOTTLE_JOIN = """JOIN supplement_declarations d ON d.id=b.declaration_id"""
PLAN_SQL = """
    SELECT s.id,v.meal, v.bottle_id,v.quantity, o.meal AS override_meal,
           o.bottle_id AS override_bottle,o.quantity AS override_quantity
    FROM supplement_slots s
    JOIN supplement_slot_versions v ON v.slot_id=s.id AND v.effective_date=(
        SELECT MAX(effective_date) FROM supplement_slot_versions
        WHERE slot_id=s.id AND effective_date<=:day)
    LEFT JOIN supplement_slot_overrides o ON o.slot_id=s.id AND o.entry_date=:day
    WHERE s.start_date<=:day AND (s.end_date IS NULL OR :day<s.end_date)
      AND s.weekdays & :weekday
"""


def _public_bottle(item):
    return {'id': item['bottle_id'], 'productId': item['product_id'],
            'declarationId': item['declaration_id'], 'declaration': json.loads(item['data_json']),
            'stock': text(decimal(item['stock'])) if item['tracking'] else None,
            'hasFront': bool(item['has_front']), 'hasLabel': bool(item['has_label'])}


def _bottle(db, bottle_id, declaration_id=None):
    if declaration_id is None:
        return one(db, f'SELECT {BOTTLE_COLUMNS} FROM supplement_bottles b {BOTTLE_JOIN} WHERE b.id=?', (bottle_id,))
    return one(db, f'''SELECT {BOTTLE_COLUMNS} FROM supplement_bottles b
        JOIN supplement_declarations d ON b.product_id=d.product_id AND d.id=? WHERE b.id=?''',
        (declaration_id, bottle_id))


def _active_bottle(db, bottle_id):
    item=_bottle(db,bottle_id)
    if db.execute('SELECT 1 FROM nutrition_supplement_archives WHERE bottle_id=?',(bottle_id,)).fetchone():
        raise DomainError('Dodatak je uklonjen iz zaliha. Ponovno otvori katalog.')
    return item


def _credit_stock(db, bottle_id, amount):
    db.execute('UPDATE supplement_bottles SET quantity=quantity+? WHERE id=?',(amount,bottle_id))
    if amount>0:
        # Undo/reopen of a real previous receipt must not hide returned physical stock.
        db.execute('DELETE FROM nutrition_supplement_archives WHERE bottle_id=?',(bottle_id,))


def _plan_rows(db, day, slot_id=None):
    filters = {'day': str(day), 'weekday': 1 << day.weekday(), 'slot': slot_id}
    sql = PLAN_SQL + (' AND s.id=:slot' if slot_id else '') + ' ORDER BY s.rowid'
    for row in rows(db, sql, filters):
        yield {'id': row['id'], 'meal': row['override_meal'] or row['meal'],
               'bottle_id': row['override_bottle'] or row['bottle_id'],
               'quantity': row['override_quantity'] or row['quantity'],
               'base': {k: row[k] for k in ('meal', 'bottle_id', 'quantity')}}


def _plan(db, day, slot_id):
    return next(iter(_plan_rows(db, day, slot_id)), None)


def _divisor(declaration):
    basis = declaration['basis']
    return (Decimal(declaration['servingSize']) if basis == 'serving'
            else Decimal(1) if basis == 'unit' else Decimal(100))


def supplement_macros(items):
    """Count only declared kcal and grams of fat from confirmed, frozen doses."""
    totals = {}
    for item in items:
        if item['status'] != 'taken':
            continue
        declaration = item['bottle']['declaration']
        for key in ('kcal', 'fat'):
            if declaration.get(key) is not None:
                amount = Decimal(declaration[key]) * Decimal(item['quantity']) / _divisor(declaration)
                totals[key] = totals.get(key, Decimal(0)) + amount
    return totals


def _components(declaration, quantity):
    factor = decimal(quantity) / _divisor(declaration)
    return [{**i, 'amount': None if i['amount'] is None else text(Decimal(i['amount']) * factor)}
            for i in declaration['ingredients']]


def _public_item(db, item, bottle):
    from .supplement_micros import supplement_micros
    from .supplement_ai import cached_purpose, ingredient_info, ingredient_key
    public = _public_bottle(bottle)
    components = _components(public['declaration'], item['quantity'])
    summaries = cached_purpose(db, components)
    for ingredient in components:
        info = ingredient_info(ingredient['name'])
        if info and (summary := summaries.get(ingredient_key(ingredient['name']))):
            info['summary'] = summary
        ingredient['info'] = info
        if not supplement_micros([ingredient]):
            ingredient['microNote'] = 'Izostavljeno iz vitamina i minerala: sastojak, oblik ili jedinica nisu usporedivi.'
        elif ingredient['amount'] is None:
            ingredient['microNote'] = 'Količina za dnevni zbroj nije poznata.'
    return {'id': item['id'], 'slotId': item['slot_id'], 'meal': item['meal'], 'status': item['status'],
            'quantity': text(decimal(item['quantity'])), 'revision': item.get('revision'),
            'bottle': public, 'ingredients': components}


def taken_for_trends(db, start, end):
    """Read confirmed doses and their frozen declarations in one pass, without photos."""
    days = {}
    for day, dose, meal, quantity, data in db.execute("""
            SELECT s.entry_date,s.id,s.meal,s.quantity,d.data_json
            FROM supplement_doses s JOIN supplement_declarations d ON d.id=s.declaration_id
            WHERE s.status='taken' AND s.entry_date BETWEEN ? AND ?""", (start, end)):
        declaration = json.loads(data)
        days.setdefault(day, []).append(dict(status='taken', id=dose, meal=meal, quantity=text(decimal(quantity)),
            bottle={'declaration': declaration}, ingredients=_components(declaration, quantity)))
    return days


def daily_supplements(db, day):
    saved = rows(db, "SELECT * FROM supplement_doses WHERE entry_date=? AND status IN ('taken','skipped') ORDER BY rowid",
                 (str(day),))
    planned = {plan['id']: plan for plan in _plan_rows(db, day)}
    result = []
    for item in saved:
        plan = planned.pop(item['slot_id'], None)
        if item['status'] == 'taken':
            result.append(_public_item(db, item, _bottle(db, item['bottle_id'], item['declaration_id'])))
        elif plan:
            # A skipped occurrence retains its status. Its live plan remains editable.
            result.append(_public_item(db, {**item, 'meal': plan['meal'], 'quantity': plan['quantity']},
                                       _bottle(db, plan['bottle_id'])))
    for slot_id, plan in planned.items():
        result.append(_public_item(db, {**plan, 'slot_id': slot_id, 'status': 'planned'}, _bottle(db, plan['bottle_id'])))
    return result


class SupplementService:
    def __init__(self, nutrition):
        self.nutrition = nutrition
        self.repo = nutrition.repo
        self.today = nutrition.today

    def catalogue(self, db):
        return [_public_bottle(item) for item in rows(db, f'''
            SELECT {BOTTLE_COLUMNS} FROM supplement_bottles b {BOTTLE_JOIN}
            WHERE NOT EXISTS(SELECT 1 FROM nutrition_supplement_archives a WHERE a.bottle_id=b.id)
            ORDER BY b.created_at,b.rowid''')]

    def _operation(self, kind, key, payload, action):
        return self.repo.operation('supplement_' + kind, key, payload, action)

    def archive(self, key, bottle_id, data):
        def apply(db,_operation):
            b=_active_bottle(db,bottle_id)
            if b['declaration_id']!=data['expectedDeclarationId'] or (fixed(data['expectedStock']) if data['expectedStock'] is not None else None)!=(b['stock'] if b['tracking'] else None):
                raise DomainError('Deklaracija ili zaliha promijenjena je. Ponovno otvori dodatak.')
            if b['stock']>0:
                raise DomainError('Dodatak jos ima zalihu. Prvo ispravi stvarno stanje.')
            today=str(self.today())
            # Refuse any version or override that may govern today or a future active slot.
            used=db.execute("""SELECT 1 FROM supplement_slot_versions v JOIN supplement_slots s ON s.id=v.slot_id
                WHERE v.bottle_id=? AND max(?,v.effective_date,s.start_date)<min(coalesce(s.end_date,'9999-12-31'),
                  coalesce((SELECT min(v2.effective_date) FROM supplement_slot_versions v2 WHERE v2.slot_id=v.slot_id AND v2.effective_date>v.effective_date),'9999-12-31'))
                UNION ALL SELECT 1 FROM supplement_slot_overrides o JOIN supplement_slots s ON s.id=o.slot_id
                WHERE o.bottle_id=? AND o.entry_date>=? AND o.entry_date>=s.start_date AND (s.end_date IS NULL OR o.entry_date<s.end_date) LIMIT 1""",
                (bottle_id,today,bottle_id,today)).fetchone()
            if used:raise DomainError('Dodatak je u aktivnom ili buducem rasporedu. Prvo izmijeni ili zavrsi raspored.')
            db.execute('INSERT INTO nutrition_supplement_archives VALUES (?,?)',(bottle_id,now()))
            return {'bottleId':bottle_id,'archived':True}
        return self._operation('archive',key,{'bottle':bottle_id,**data},apply)

    def save_package(self, key, data, images, bottle_id=None):
        def save(db, _operation):
            active = _active_bottle(db, bottle_id) if bottle_id else None
            if active and active['declaration_id'] != data['expectedDeclarationId']:
                raise DomainError('Deklaracija je u međuvremenu izmijenjena. Ponovno otvori proizvod.')
            separate = not active or data.get('addBottle')
            declaration = data['declaration']
            if active and not separate and json.loads(active['data_json'])['unit'] != declaration['unit']:
                raise DomainError('Za drugu jedinicu proizvoda dodaj zasebnu bočicu.', 422)

            product_id = active['product_id'] if active else uid()
            declaration_id = uid()
            if not active:
                db.execute('INSERT INTO supplement_products VALUES (?,?)', (product_id, now()))
            origin = active['declaration_id'] if active else None
            previous = json.loads(active['data_json']) if active else None
            label_origin = origin if previous and all(
                dumps(previous.get(field)) == dumps(declaration.get(field))
                for field in ('unit', 'servingSize', 'basis', 'ingredients', 'kcal', 'fat')) else None
            db.execute('''INSERT INTO supplement_declarations VALUES (?,?,?,
                COALESCE(?,(SELECT front_image FROM supplement_declarations WHERE id=?)),
                COALESCE(?,(SELECT front_thumbnail FROM supplement_declarations WHERE id=?)),
                COALESCE(?,(SELECT label_image FROM supplement_declarations WHERE id=?)),?)''',
                (declaration_id, product_id, dumps(declaration), images.get('front'), origin,
                 images.get('thumbnail'), origin, images.get('label'), label_origin, now()))
            if separate:
                selected = uid()
                db.execute('INSERT INTO supplement_bottles VALUES (?,?,?,?,?,?)',
                           (selected, product_id, declaration_id, data['tracking'],
                            fixed(data['quantity']) if data['tracking'] else 0, now()))
            else:
                selected = bottle_id
                db.execute('UPDATE supplement_bottles SET declaration_id=? WHERE id=?',
                           (declaration_id, selected))
            return {'bottle': _public_bottle(_bottle(db, selected))}

        # The operation fingerprint includes the exact confirmed image payload.
        return self._operation('package', key, {'bottle': bottle_id, **data}, save)

    def stock(self, key, bottle_id, data):
        def change(db, _operation):
            b = _active_bottle(db, bottle_id)
            mode = data['mode']
            if data.get('expectedDeclarationId') not in (None, b['declaration_id']):
                raise DomainError('Deklaracija je promijenjena. Ponovno otvori stanje dodatka.')
            if mode != 'add' and 'expectedStock' in data:
                expected = data['expectedStock']
                if (fixed(expected) if expected is not None else None) != (b['stock'] if b['tracking'] else None):
                    raise DomainError('Zaliha je promijenjena. Zatvori obrazac i provjeri novo stanje.')
            if not b['tracking'] and mode in ('add', 'set'):
                raise DomainError('Prvo uključi praćenje zalihe.')
            quantity = fixed(data['quantity'])
            if mode == 'add':
                quantity += b['stock']
            elif mode == 'disable':
                quantity = b['stock']
            if mode in ('set', 'enable'):
                # A physical count supersedes previous debits. Preserve the intake
                # history, but undo must not credit stock from before this count.
                db.execute("UPDATE supplement_doses SET deducted=0 WHERE bottle_id=? AND deducted>0",
                           (bottle_id,))
            db.execute('UPDATE supplement_bottles SET quantity=?, tracking=? WHERE id=?',
                       (quantity, int(mode != 'disable'), bottle_id))
            return {'bottle': _public_bottle(_bottle(db, bottle_id))}
        return self._operation('stock', key, {'bottle': bottle_id, **data}, change)

    def create_slot(self, key, data):
        def create(db, _operation):
            self.nutrition._require_enabled_meal(db, data['meal'])
            _active_bottle(db, data['bottleId'])
            slot_id = uid()
            db.execute('INSERT INTO supplement_slots VALUES (?,?,?,NULL)',
                       (slot_id, sum(1 << d for d in data['weekdays']), str(data['start'])))
            db.execute('INSERT INTO supplement_slot_versions VALUES (?,?,?,?,?)',
                       (slot_id, str(data['start']), data['bottleId'], data['meal'], fixed(data['quantity'])))
            return {'slotId': slot_id}
        return self._operation('slot', key, {**data, 'weekdays': sorted(data['weekdays'])}, create)

    def amend_slot(self, key, slot_id, data):
        def amend(db, _operation):
            day = data['day']
            plan = _plan(db, day, slot_id)
            if plan is None:
                raise DomainError('Odabrani dan nema planiranu dozu.', 404)
            if db.execute("SELECT 1 FROM supplement_doses WHERE slot_id=? AND entry_date=? AND status='taken'",
                          (slot_id, str(day))).fetchone():
                raise DomainError('Za ovaj datum doza je već evidentirana.')
            if data['meal']:
                self.nutrition._require_enabled_meal(db, data['meal'])
            if data['bottleId']:
                _active_bottle(db, data['bottleId'])
            quantity = fixed(data['quantity']) if data['quantity'] is not None else None
            if data['scope'] == 'today':
                db.execute('''INSERT INTO supplement_slot_overrides VALUES (?,?,?,?,?)
                    ON CONFLICT(slot_id,entry_date) DO UPDATE SET
                    bottle_id=COALESCE(excluded.bottle_id,bottle_id),
                    meal=COALESCE(excluded.meal,meal),quantity=COALESCE(excluded.quantity,quantity)''',
                    (slot_id, str(day), data['bottleId'], data['meal'], quantity))
            else:
                base = plan['base']
                db.execute('''INSERT INTO supplement_slot_versions VALUES (?,?,?,?,?)
                    ON CONFLICT(slot_id,effective_date) DO UPDATE SET bottle_id=excluded.bottle_id,
                    meal=excluded.meal,quantity=excluded.quantity''',
                    (slot_id, str(day), data['bottleId'] or base['bottle_id'], data['meal'] or base['meal'],
                     quantity or base['quantity']))
                # An explicit future change replaces the selected property on later revisions
                # and exceptions. Other properties stay as individually configured.
                if data['bottleId']:
                    db.execute('UPDATE supplement_slot_versions SET bottle_id=?,quantity=? WHERE slot_id=? AND effective_date>?',
                               (data['bottleId'], quantity, slot_id, str(day)))
                    db.execute('UPDATE supplement_slot_overrides SET bottle_id=NULL,quantity=NULL WHERE slot_id=? AND entry_date>=?',
                               (slot_id, str(day)))
                if data['meal']:
                    db.execute('UPDATE supplement_slot_versions SET meal=? WHERE slot_id=? AND effective_date>?',
                               (data['meal'], slot_id, str(day)))
                    db.execute('UPDATE supplement_slot_overrides SET meal=NULL WHERE slot_id=? AND entry_date>=?',
                               (slot_id, str(day)))
            return {'slotId': slot_id}
        return self._operation('slot_change', key, {'slot': slot_id, **data}, amend)

    def end_slot(self, key, slot_id, first_day):
        def end(db, _operation):
            slot = one(db, 'SELECT * FROM supplement_slots WHERE id=?', (slot_id,))
            if str(first_day) < slot['start_date']:
                raise DomainError('Datum završetka ne može prethoditi početku rasporeda.', 422)
            db.execute('UPDATE supplement_slots SET end_date=? WHERE id=?',
                       (min(str(first_day), slot['end_date'] or str(first_day)), slot_id))
            return {'slotId': slot_id}
        return self._operation('slot_end', key, {'slot': slot_id, 'day': first_day}, end)

    def _require_day(self, day):
        if day > self.today():
            raise DomainError('Uzimanje možeš evidentirati za danas ili raniji datum.', 422)

    @staticmethod
    def _consume(db, bottle, quantity):
        if not bottle['tracking']:
            return 0
        used = min(quantity, bottle['stock'])
        db.execute('UPDATE supplement_bottles SET quantity=quantity-? WHERE id=?', (used, bottle['bottle_id']))
        return used

    def _result(self, db, item, shortage=False):
        bottle = _bottle(db, item['bottle_id'], item['declaration_id'])
        warn = shortage and not self.nutrition.profile(db).get('ignoreSupplementStockShortages', False)
        return {'dose': _public_item(db, item, bottle), 'stockShortage': warn}

    def log(self, key, data, slot_id=None):
        def log(db, _operation):
            return self._record_dose(db, data, slot_id)
        return self._operation('log', key, {'slot': slot_id, **data}, log)

    def completion_plan(self, db, day, items):
        planned = [i for i in items if i['status'] == 'planned']
        if not planned:
            return {'token': digest([day, []]), 'count': 0, 'manual': 0}, []
        # Undo intentionally exposes the slot for manual confirmation again.
        # Never reinstate it implicitly or duplicate a matching unscheduled dose.
        # Reopening a day or undoing a skip restores eligibility for day confirmation.
        voided = {slot: (revision if reopened else None) for slot, revision, reopened in db.execute('''
            SELECT d.slot_id, d.revision, o.id FROM supplement_doses d
            LEFT JOIN nutrition_operations o ON o.operation_type='supplement_reopen'
                AND o.idempotency_key=d.id || ':' || d.revision
            WHERE d.entry_date=? AND d.status='voided' ''', (str(day),))}
        manual = {(i['meal'], i['bottle']['id']) for i in items if i['status']=='taken' and not i['slotId']}
        settings = self.nutrition.profile(db).get('mealSettings', {})
        doses = []
        for i in planned:
            meal, bottle = i['meal'], i['bottle']
            if (voided.get(i['slotId'], 0) is None or (meal, bottle['id']) in manual
                    or not self.nutrition.meal_enabled(settings, meal)):
                continue
            doses.append(dict(slot=i['slotId'], expectedMeal=meal, expectedQuantity=i['quantity'],
                              expectedBottleId=bottle['id'], expectedDeclarationId=bottle['declarationId']))
            # Invalidate a delayed close request even if the schedule is unchanged.
            if i['slotId'] in voided:
                doses[-1]['reopenedRevision'] = voided[i['slotId']]
        return {'token': digest([day, doses]), 'count': len(doses), 'manual': len(planned)-len(doses)}, doses

    def confirm_for_day(self, db, day, token):
        # The caller holds the diary write transaction for the entire batch.
        plan, doses = self.completion_plan(db, day, daily_supplements(db, day))
        if token != plan['token']:
            raise DomainError('Raspored dodataka se promijenio. Pregledaj osvježeni dnevnik i ponovno ga zaključi.',
                              details={'code': 'supplement_plan_changed'})
        shortages = 0
        for dose in doses:
            result = self._record_dose(db, {**dose, 'day': day, 'status': 'taken'}, dose['slot'])
            dose = result['dose']
            self._mark_day_change(db, 'supplement_confirm', day, dose['id'], dose['revision'])
            shortages += int(result['stockShortage'])
        return {'supplementsTaken': len(doses), 'supplementShortages': shortages}

    def _mark_day_change(self, db, kind, day, dose_id, revision, *, stock_changed=False):
        # The same scheduled row is reused on subsequent confirmations. Record
        # provenance for this exact revision, in the diary's write transaction.
        record = dict(day=str(day), doseId=dose_id, revision=revision)
        if stock_changed:
            record['stockChanged'] = True
        self.repo.record_operation(db, kind, f'{dose_id}:{revision}', record, lambda *_: dict(record))

    def reopen_day(self, db, day):
        doses = rows(db, '''
            SELECT d.* FROM supplement_doses d
            JOIN nutrition_operations o ON o.operation_type='supplement_confirm'
                AND o.idempotency_key=d.id || ':' || d.revision
            WHERE d.entry_date=? AND d.status='taken' AND d.slot_id IS NOT NULL
            ''', (str(day),))
        for dose in doses:
            self._void_dose(db, dose)
            self._mark_day_change(db, 'supplement_reopen', day, dose['id'], dose['revision'] + 1,
                                  stock_changed=bool(dose['deducted']))
        return len(doses)

    @staticmethod
    def _void_dose(db, item):
        # A shortage or a newer physical count may have reduced the debit to zero.
        _credit_stock(db,item['bottle_id'],item['deducted'])
        db.execute("UPDATE supplement_doses SET deducted=0, status='voided', revision=revision+1 WHERE id=?",
                   (item['id'],))

    def _record_dose(self, db, data, slot_id):
        day = data['day']
        self._require_day(day)
        prior = (rows(db, 'SELECT * FROM supplement_doses WHERE slot_id=? AND entry_date=?',
                      (slot_id, str(day))) if slot_id else [])
        status = data.get('status', 'taken')
        if prior and prior[0]['status'] == 'taken':
            if status != 'taken':
                raise DomainError('Doza je već uzeta. Prvo poništi unos.')
            recorded = prior[0]
            if (recorded['bottle_id'] != data['expectedBottleId'] or recorded['meal'] != data['expectedMeal']
                    or recorded['declaration_id'] != data['expectedDeclarationId']
                    or recorded['quantity'] != fixed(data['expectedQuantity'])):
                raise DomainError('Za ovaj termin već je potvrđena druga doza. Ponovno otvori dan.')
            return self._result(db, recorded)
        if slot_id:
            plan = _plan(db, day, slot_id)
            if not plan:
                raise DomainError('Odabrani dan nema planiranu dozu.', 404)
            bottle_id, meal, quantity = plan['bottle_id'], plan['meal'], plan['quantity']
            if (bottle_id != data['expectedBottleId'] or meal != data['expectedMeal']
                    or quantity != fixed(data['expectedQuantity'])):
                raise DomainError('Planirana bočica, obrok ili količina promijenjeni su. Ponovno otvori dan.')
        else:
            bottle_id, meal, quantity = data['bottleId'], data['meal'], fixed(data['quantity'])
        self.nutrition._require_enabled_meal(db, meal)
        bottle = _active_bottle(db, bottle_id)
        if bottle['declaration_id'] != data['expectedDeclarationId']:
            raise DomainError('Deklaracija je promijenjena. Provjeri dozu prije spremanja.')
        deducted = self._consume(db, bottle, quantity) if status == 'taken' else 0
        dose_id = prior[0]['id'] if prior else uid()
        revision = prior[0]['revision'] + 1 if prior else 1
        db.execute('''INSERT INTO supplement_doses VALUES (?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET meal=excluded.meal,bottle_id=excluded.bottle_id,
            declaration_id=excluded.declaration_id,status=excluded.status,quantity=excluded.quantity,
            deducted=excluded.deducted,revision=excluded.revision''',
            (dose_id, slot_id, str(day), meal, bottle_id, bottle['declaration_id'], status, quantity, deducted, revision))
        return self._result(db, one(db, 'SELECT * FROM supplement_doses WHERE id=?', (dose_id,)),
                            status=='taken' and bottle['tracking'] and deducted<quantity)

    def change_dose(self, key, dose_id, data):
        def change(db, _operation):
            item = one(db, 'SELECT * FROM supplement_doses WHERE id=?', (dose_id,))
            quantity = fixed(data['quantity']) if 'quantity' in data else None
            if item['status'] == 'voided' and quantity is None:
                return {'doseId': dose_id}
            restore_plan = item['status'] == 'skipped' and quantity is None
            if item['status'] != 'taken' and not restore_plan:
                raise DomainError('Doza trenutno nije evidentirana kao uzeta.')
            if quantity is not None and item['quantity'] == quantity:
                return self._result(db, item)
            if item['revision'] != data['expectedRevision']:
                raise DomainError('Doza je u međuvremenu izmijenjena. Ponovno otvori dan.')
            if quantity is None:
                self._void_dose(db, item)
                if restore_plan:
                    self._mark_day_change(db, 'supplement_reopen', item['entry_date'], dose_id, item['revision'] + 1)
                return {'doseId': dose_id}
            old_deduction = item['deducted']
            # A count can supersede an earlier debit. New deductions then apply
            # to the tail of the dose, not to the already-counted first units.
            ranges = [[0, old_deduction]] if old_deduction else []
            if old_deduction and old_deduction < item['quantity']:
                marker = db.execute(
                    'SELECT result_json FROM nutrition_operations WHERE operation_type=? AND idempotency_key=?',
                    ('supplement_debit_ranges', f"{dose_id}:{item['revision']}")).fetchone()
                if marker:
                    ranges = json.loads(marker[0])['ranges']
            bottle = _bottle(db, item['bottle_id'])
            shortage = False
            if quantity > item['quantity']:
                increase = quantity - item['quantity']
                extra = self._consume(db, bottle, increase)
                if extra:
                    if ranges and ranges[-1][1] == item['quantity']:
                        ranges[-1][1] += extra
                    else:
                        ranges.append([item['quantity'], item['quantity'] + extra])
                deduction = old_deduction + extra
                shortage = bool(bottle['tracking'] and extra < increase)
            else:
                ranges = [[start, min(end, quantity)] for start, end in ranges if start < quantity]
                deduction = sum(end - start for start, end in ranges)
                _credit_stock(db,item['bottle_id'],old_deduction-deduction)
            if ranges and ranges != [[0, deduction]]:
                # A later physical count zeroes deducted; a newly confirmed dose
                # gets a different revision. Normal contiguous debits need no marker.
                self.repo.record_operation(db, 'supplement_debit_ranges', f"{dose_id}:{item['revision'] + 1}",
                                           {'ranges': ranges}, lambda *_: {'ranges': ranges})
            db.execute('''UPDATE supplement_doses SET quantity=?, deducted=?, revision=revision+1
                WHERE id=?''', (quantity, deduction, dose_id))
            return self._result(db, one(db, 'SELECT * FROM supplement_doses WHERE id=?', (dose_id,)), shortage)
        return self._operation('edit_dose', key, {'dose': dose_id, **data}, change)
