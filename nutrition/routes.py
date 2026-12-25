"""Nutrition API. All writes remain local except explicit AI/import actions."""
import base64
import binascii
import json
import sqlite3
from time import monotonic
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from threading import BoundedSemaphore
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated, Any, Generic, TypeVar
from fastapi import APIRouter, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response as RawResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel
from . import models as m
from .repository import DomainError, digest, dumps, now, one, rows, uid
from .engine import LABEL_KEYS, decimal, fixed, text
from .service import NutritionService
from .providers import open_food_facts


# A slow goal lookup can finish warming the existing Garmin source cache.
# Bound outstanding work as well as the wait on the interactive diary path.
_goal_workers = ThreadPoolExecutor(max_workers=4, thread_name_prefix='nutrition-goal')
_goal_slots = BoundedSemaphore(4)


def bounded_goal_lookup(provider, days, timeout=1.0):
    if not _goal_slots.acquire(blocking=False):
        return {}
    try:
        job = _goal_workers.submit(provider, days)
    except BaseException:
        _goal_slots.release()
        raise
    job.add_done_callback(lambda _: _goal_slots.release())
    try:
        return job.result(timeout=timeout)
    except FutureTimeout:
        return {}


T = TypeVar('T')


class Response(BaseModel, Generic[T]):
    ok: bool = True
    data: T


class RecipeChoice(BaseModel):
    versionId: str
    name: str
    portions: Decimal
    perPortion: m.CalculatedNutrients


def create_router(core):
    router = APIRouter(prefix='/api/nutrition', tags=['nutrition'])
    service = NutritionService(core.archive_connection, core.iso_today, lambda days: garmin_calorie_goals(core, days))

    def run(action):
        core.initialize_archive()
        try:
            return {'ok': True, 'data': json.loads(dumps(action()))}
        except DomainError as e:
            if e.details is not None:
                return JSONResponse(status_code=e.status, content=json.loads(dumps(
                    {'ok':False, 'error':str(e), 'details':e.details})))
            raise HTTPException(e.status, str(e)) from e
        except sqlite3.IntegrityError as e:
            raise HTTPException(409, 'Promjena nije spremljena zbog sukoba podataka.') from e
        except sqlite3.Error as e:
            raise HTTPException(503, 'Lokalna arhiva prehrane trenutačno nije dostupna.') from e

    def read(action):
        def work():
            with core.archive_connection() as db:
                return action(db)
        return run(work)

    Key = Annotated[str, Header(alias='Idempotency-Key', min_length=1, max_length=150)]

    def food_input(body: m.Food) -> dict:
        exclude = {'nutrients': set(LABEL_KEYS) - body.nutrients.model_fields_set}
        if body.nutritionData and body.nutritionData.usda:
            original = body.nutritionData.usda.nutrients
            exclude['nutritionData'] = {'usda': {'nutrients': set(LABEL_KEYS) - original.model_fields_set}}
        if body.labelIcon is None:
            exclude['labelIcon'] = True
        if body.labelPhoto is None:
            exclude['labelPhoto'] = True
        return body.model_dump(exclude=exclude)

    def read_with_goals(start, end, action, completed_goals=None, *, interactive=False, force=False):
        def work():
            provider = (lambda days: garmin_calorie_goals(core, days, True)) if force else service.garmin_goals
            def lookup(days):
                # Garmin caches each date range separately. Read the selected day
                # with the same cache key as the diary, even for a 28-day summary.
                if end not in days or len(days) == 1:
                    return bounded_goal_lookup(provider, days) if interactive else provider(days)
                history = [day for day in days if day != end]
                if not interactive:
                    return {**provider([end]), **provider(history)}
                deadline = monotonic() + 1.0
                selected = bounded_goal_lookup(provider, [end])
                remaining = deadline - monotonic()
                if remaining > 0:
                    selected.update(bounded_goal_lookup(provider, history, remaining))
                return selected

            garmin = {} if interactive and start > core.iso_today() else service.garmin_targets_for_range(start, end, lookup)
            with core.archive_connection() as db:
                result = action(db, garmin)
            if completed_goals:
                service.finalize_resolved_goals(completed_goals(result))
            return result
        return run(work)

    @router.get('/profile', response_model=Response)
    def profile(): return read(service.profile)

    @router.get('/profile/summary', response_model=Response)
    def profile_summary(response: RawResponse, date: date):
        if date > core.iso_today(): raise HTTPException(422, 'Odaberi valjani datum.')
        response.headers['Cache-Control']='private, no-store'
        def work(db, garmin):
            target=service.resolve_targets(db, dict(service.target_periods(db,date,date)), garmin)[str(date)]
            profile=service.profile(db)
            from .weight_goals import active, serialize
            row=active(db);goal=serialize(row) if row else None
            return {'date':str(date),'targets':{k:target.get(k) for k in ('calories','protein','carbs','fat','calorieGoalMode','macroShares')},
                    'preferences':{k:profile.get(k,[]) for k in ('restrictions','allergens','excludedFoods')},
                    'weightGoal':goal,'provisional':date==core.iso_today() and target.get('calorieGoalMode')=='garmin'}
        return read_with_goals(date,date,work)

    @router.put('/profile', response_model=Response)
    def save_profile(body: m.Profile):
        data = body.model_dump(exclude=(set(LABEL_KEYS) | {'calorieGoalMode', 'macroShares', 'micronutrientGoals'}) - body.model_fields_set)
        return run(lambda: service.save_profile(data))

    @router.put('/profile/diary-stock', response_model=Response)
    def save_diary_stock_preference(body: m.DiaryStockPreference):
        return run(lambda: service.save_diary_stock_preference(body.model_dump()))

    @router.put('/profile/meal-settings', response_model=Response)
    def save_meal_settings(body: m.MealSettingsUpdate):
        return run(lambda: service.save_meal_settings(body.model_dump()))

    @router.get('/foods', response_model=Response[list[m.FoodResponse]])
    def foods(planner: bool = False): return read(lambda db: service.foods(db, planner=planner))

    @router.post('/foods', response_model=Response[m.FoodResponse])
    def create_food(body: m.Food, allowDuplicate: bool = False,
                    idempotency_key: Annotated[str | None, Header(alias='Idempotency-Key')] = None):
        data = food_input(body)
        if body.labelPhoto:
            return run(lambda: service.repo.operation('food_label_create', idempotency_key, data,
                                                       lambda db, _: service.write_food(db, data)))
        if body.nutritionData and (body.nutritionData.usda or body.nutritionData.matvaretabellen):
            return run(lambda: service.create_reviewed_food(data, idempotency_key, allowDuplicate))
        if idempotency_key is not None:
            return run(lambda: service.repo.operation('food_create', idempotency_key, data,
                                                       lambda db, _: service.write_food(db, data)))
        return run(lambda: service.save_food(data))

    @router.patch('/foods/{food_id}', response_model=Response[m.FoodResponse])
    def update_food(food_id: str, body: m.Food):
        data = food_input(body)
        return run(lambda: service.save_food(data, food_id))

    @router.delete('/foods/{food_id}', response_model=Response)
    def archive_food(food_id: str, body: m.ArchiveFood):
        return run(lambda: service.archive_food(food_id, body.expectedVersion))

    @router.get('/food-labels/{version_id}/photo')
    def food_label_photo(version_id: str):
        from .food_label_photos import photo
        core.initialize_archive()
        with core.archive_connection() as db:
            jpeg = photo(db, version_id)
        if jpeg is None:
            raise HTTPException(404, 'Nema fotografije za ovu deklaraciju.')
        return RawResponse(jpeg, media_type='image/jpeg',
                           headers={'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff'})

    @router.get('/barcodes/{code}', response_model=Response)
    def barcode(code: str):
        def find():
            canonical = open_food_facts.gtin(code)
            with core.archive_connection() as db:
                food = service.barcode_food(db, canonical)
            if food:
                return {'food':food, 'product':None}
            return {'food':None, 'product':open_food_facts.lookup(code, canonical)}
        return run(find)

    @router.post('/barcodes/{code}', response_model=Response[m.FoodResponse])
    def save_barcode_food(code: str, body: m.BarcodeLink | m.Food, idempotency_key: Key):
        existing = isinstance(body, m.BarcodeLink)
        data = body.model_dump() if existing else food_input(body)
        return run(lambda: service.save_barcode_food(open_food_facts.gtin(code), data,
                                                     idempotency_key, existing=existing))

    @router.get('/inventory', response_model=Response[list[m.LotResponse]])
    def inventory(asOf:date|None=None): return read(lambda db:service.inventory(db, asOf))

    def validate_consumption_end(end: date):
        if end < date.min + timedelta(days=29) or end > core.iso_today():
            raise HTTPException(422, 'Odaberi današnji ili raniji datum.')

    @router.get('/inventory/consumption', response_model=Response)
    def consumption(end: date):
        validate_consumption_end(end)
        return read(lambda db: service.consumption(db, end))

    @router.get('/inventory/history', response_model=Response)
    def history(limit: int = Query(100, ge=1, le=500), wholeOperations: bool = False):
        # Undo affects every transaction in an operation. The history view needs
        # both sides even when the last visible transfer crosses the row limit.
        window = '''
            WHERE t.operation_id IN (
                SELECT operation_id FROM nutrition_inventory_transactions ORDER BY rowid DESC LIMIT ?
            ) ORDER BY t.rowid DESC
        ''' if wholeOperations else 'ORDER BY t.rowid DESC LIMIT ?'
        return read(lambda db: rows(db, '''
            SELECT t.*,o.created_at,o.operation_type,o.reversed_by,l.unit,l.location,
                   COALESCE(f.name, json_extract(b.snapshot_json,'$.name')) AS name
            FROM nutrition_inventory_transactions t
            JOIN nutrition_operations o ON o.id=t.operation_id
            JOIN nutrition_inventory_lots l ON l.id=t.lot_id
            LEFT JOIN nutrition_foods f ON f.id=l.food_id
            LEFT JOIN nutrition_prep_batches b ON b.id=l.batch_id
        ''' + window, (limit,)))

    @router.post('/inventory/receipts', response_model=Response)
    def receipt(body: m.Receipt, idempotency_key: Key):
        data=body.model_dump()
        return run(lambda: service.repo.operation('receipt',idempotency_key,data,lambda db,op:service.receive(db,op,data)))

    @router.post('/inventory/{kind}', response_model=Response)
    def lot_change(kind: str,body: m.LotChange,idempotency_key: Key):
        names={'adjustments':'adjustment','transfers':'transfer','waste':'waste'}
        if kind not in names:raise HTTPException(404,'Nepoznata inventarna operacija.')
        return run(lambda:service.lot_change(names[kind],idempotency_key,body.model_dump()))

    @router.get('/recipes', response_model=Response[list[m.RecipeResponse]])
    def recipes(): return read(service.active_recipes)

    @router.get('/recipes/choices', response_model=Response[list[RecipeChoice]])
    def recipe_choices():
        """Diary picker for active versions. Use /recipes/versions/{version_id} for frozen details."""
        return read(lambda db: service.active_recipes(db, choices=True))

    @router.post('/recipes/nutrition-preview', response_model=Response)
    def recipe_nutrition_preview(body: m.RecipeNutritionPreview):
        def work(db):
            automatic = {}
            if body.draftId:
                draft = one(db, 'SELECT proposal_json FROM nutrition_ai_drafts WHERE id=?', (body.draftId,))
                automatic = json.loads(draft['proposal_json']).get('automaticFoods', {})
            return service.recipe_portion_preview(db, body.ingredients, body.portions, automatic)
        return read(work)

    @router.get('/recipes/versions/{version_id}', response_model=Response[m.RecipeResponse])
    def recipe_version(version_id: str):
        return read(lambda db: service.recipe(db, version_id=version_id))

    @router.get('/recipes/{recipe_id}', response_model=Response[m.RecipeResponse])
    def recipe(recipe_id:str):return read(lambda db:service.recipe(db,recipe_id))

    @router.post('/recipes', response_model=Response[m.RecipeResponse])
    def create_recipe(body:m.RecipeCreate, idempotency_key:Annotated[str | None, Header(alias='Idempotency-Key')]=None):
        data = body.version_data()
        if idempotency_key is None:
            return run(lambda:service.save_recipe(data))
        return run(lambda:service.repo.operation('recipe_create', idempotency_key, data,
                                                 lambda db, _:service.save_recipe(data, connection_db=db)))

    @router.patch('/recipes/{recipe_id}', response_model=Response[m.RecipeResponse])
    def update_recipe(recipe_id:str,body:m.RecipeUpdate):return run(lambda:service.save_recipe(body.version_data(),recipe_id))

    @router.delete('/recipes/{recipe_id}/variant', response_model=Response)
    def archive_variant(recipe_id: str, body: m.ArchiveVariant):
        return run(lambda: service.archive_variant(recipe_id, body.expectedVersion))

    @router.post('/recipes/{recipe_id}/duplicate', response_model=Response)
    def duplicate(recipe_id: str, idempotency_key: Annotated[str | None, Header(alias='Idempotency-Key')] = None):
        def copy_recipe(db, _operation=None):
            recipe = service.recipe(db, recipe_id)
            data = {k: v for k, v in recipe.items() if k in m.Recipe.model_fields}
            suffix = ' · kopija'
            data['name'] = data['name'][:m.RECIPE_NAME_MAX - len(suffix)].rstrip() + suffix
            return service.save_recipe(m.Recipe.model_validate(data).model_dump(), connection_db=db)

        def work():
            if idempotency_key is not None:
                return service.repo.operation('recipe_duplicate', idempotency_key, {'recipeId': recipe_id}, copy_recipe)
            with core.archive_connection() as db:
                db.execute('BEGIN IMMEDIATE')
                return copy_recipe(db)
        return run(work)

    @router.post('/recipes/{recipe_id}/scale-preview', response_model=Response)
    def scale(recipe_id:str,body:m.Scale):return read(lambda db:service.scale(db,service.recipe(db,recipe_id),body.model_dump()))

    @router.post('/prep/preview', response_model=Response)
    def prep_preview(body:m.Cook):return read(lambda db:service.preview_cook(db,body.model_dump()))

    @router.post('/prep/batches', response_model=Response)
    def cook(body:m.Cook,idempotency_key:Key):return run(lambda:service.cook(idempotency_key,body.model_dump()))

    @router.get('/prep/batches', response_model=Response)
    def batches():return read(service.batches)

    @router.get('/prep/portions', response_model=Response)
    def portions(asOf:date|None=None, recipeId:str|None=None):
        def work(db):
            lots = [lot for lot in service.inventory(db, asOf)
                    if lot['batch_id'] and (recipeId is None or lot.get('recipeId') == recipeId)]
            if asOf is None:
                return lots
            return [{**lot, 'quantity':lot['availableQuantity']} for lot in lots if Decimal(lot['availableQuantity'])>0]
        return read(work)

    @router.get('/prep/schedule', response_model=Response)
    def prep_schedule():
        return read(lambda db: rows(db, """SELECT s.*, json_extract(v.data_json, '$.name') AS name
            FROM nutrition_prep_schedule s JOIN nutrition_recipe_versions v ON v.id=s.recipe_version_id
            WHERE s.status=? ORDER BY planned_date LIMIT 100""", ('planned',)))

    @router.post('/prep/schedule', response_model=Response)
    def schedule_prep(body:m.PrepSchedule,idempotency_key:Key):
        def action(db,op):
            if body.plannedDate<core.iso_today():raise DomainError('Planirana priprema ne može biti u prošlosti.',422)
            service.require_active_recipe(db, body.recipeVersionId)
            schedule_id=uid()
            db.execute('INSERT INTO nutrition_prep_schedule(id,planned_date,recipe_version_id,portions) VALUES (?,?,?,?)',(schedule_id,str(body.plannedDate),body.recipeVersionId,fixed(body.portions)))
            return {'id':schedule_id}
        return run(lambda:service.repo.operation('schedule-prep',idempotency_key,body.model_dump(),action))

    @router.delete('/prep/schedule/{schedule_id}', response_model=Response)
    def cancel_prep(schedule_id:str):
        def action(db):
            result = db.execute("UPDATE nutrition_prep_schedule SET status='cancelled' WHERE id=? AND status='planned'", (schedule_id,))
            if not result.rowcount:
                saved = db.execute('SELECT status FROM nutrition_prep_schedule WHERE id=?', (schedule_id,)).fetchone()
                if saved is None:
                    raise DomainError('Zakazana priprema nije pronađena.', 404)
                if saved[0] != 'cancelled':
                    raise DomainError('Priprema je već izvršena. Osvježi raspored; zaliha nije promijenjena.', 409)
            return {'id': schedule_id}
        return read(action)

    @router.get('/diary', response_model=Response)
    def diary(date: date, force: bool = False):
        return read_with_goals(date, date, lambda db, garmin: service.diary(db, date, garmin=garmin),
                               lambda result: [result], interactive=True, force=force)

    @router.get('/diary/recent-foods', response_model=Response)
    def recent_foods(date:date):return read(lambda db:service.recent_foods(db,date))

    @router.get('/diary/previous-meals', response_model=Response)
    def previous_meals(date: date, meal: m.Meal):
        return read(lambda db: service.previous_meals(db, date, meal))

    @router.post('/diary/repeat-meal', response_model=Response)
    def repeat_meal(body: m.RepeatMeal, idempotency_key: Key):
        return run(lambda: service.repeat_meal(idempotency_key, body.model_dump()))

    @router.post('/diary/entries', response_model=Response)
    def log(body:m.Log,idempotency_key:Key):return run(lambda:service.log(idempotency_key,body.model_dump()))

    @router.post('/diary/photo-preview', response_model=Response)
    def preview_photo(body: list[m.PhotoCatalogueEntry]):
        if not 1 <= len(body) <= 20:
            raise HTTPException(422, 'Pregled može sadržavati između 1 i 20 stavki.')
        return read(lambda db:service.preview_photo(db, [item.model_dump() for item in body]))

    @router.post('/diary/photo-entries', response_model=Response)
    def log_photo(body:m.PhotoLog,idempotency_key:Key):return run(lambda:service.log_photo(idempotency_key,body.model_dump()))

    @router.post('/diary/entries/{entry_id}/quantity', response_model=Response)
    def edit_log_quantity(entry_id:str, body:m.LogQuantity, idempotency_key:Key):
        return run(lambda:service.edit_log_quantity(idempotency_key, entry_id, body.model_dump()))

    @router.put('/diary/days/{day}', response_model=Response)
    def complete_day(day:date,body:m.Day):
        def work(db, garmin):
            return service.complete_day(db, day, body.complete, garmin, body.supplementPlan)
        start = date.fromordinal(max(1, day.toordinal()-27)) if body.complete else day
        return read_with_goals(start, day, work, interactive=True)

    @router.post('/operations/{operation_id}/reverse', response_model=Response)
    def reverse(operation_id:str,idempotency_key:Key):return run(lambda:service.reverse(idempotency_key,operation_id))

    @router.get('/plan', response_model=Response)
    def plan(week:date, days:Annotated[int,Query(ge=1,le=7)]=7):
        return read(lambda db:service.plan(db,week,week+timedelta(days=days-1)))

    @router.get('/plan/summary', response_model=Response)
    def plan_summary(week:date):return read(lambda db:service.plan_summary(db,week,week+timedelta(days=6)))

    @router.post('/plan/entries', response_model=Response)
    def create_plan(body:m.Plan, idempotency_key:Annotated[str | None, Header(alias='Idempotency-Key', min_length=1, max_length=150)]=None):
        return run(lambda:service.save_plan(body.model_dump(), key=idempotency_key))

    @router.post('/plan/entries/{plan_id}/consume', response_model=Response)
    def consume_plan(plan_id:str, body:m.PlanConsumption, idempotency_key:Key):
        return run(lambda:service.consume_plan(idempotency_key, plan_id, body.model_dump()))

    @router.patch('/plan/entries/{plan_id}', response_model=Response)
    def update_plan(plan_id:str,body:m.Plan):return run(lambda:service.save_plan(body.model_dump(),plan_id))

    @router.delete('/plan/entries/{plan_id}', response_model=Response)
    def delete_plan(plan_id:str, expectedVersion:Annotated[int,Query(ge=1)]):
        return run(lambda:service.delete_plan(plan_id, expectedVersion))

    def shopping_token(body, items):
        return digest({'start': body.start, 'end': body.end,
                       'items': sorted(items, key=lambda item: item['foodId'])})

    @router.post('/shopping/preview', response_model=Response)
    def shopping_preview(body: m.ShoppingBuild, includeToken: bool = False):
        def work(db):
            items = service.shopping(db, body.start, body.end)
            return {'items': items, 'token': shopping_token(body, items)} if includeToken else items
        return read(work)

    @router.post('/shopping/lists', response_model=Response)
    def shopping_create(body:m.ShoppingCreate,idempotency_key:Key):
        def action(db,op):
            items=service.shopping(db,body.start,body.end)
            if body.previewToken is not None and body.previewToken != shopping_token(body, items):
                raise DomainError('Manjkovi su se promijenili. Izračunaj ih ponovno prije spremanja.')
            list_id=uid()
            db.execute('INSERT INTO nutrition_shopping_lists VALUES (?,?,?,1)',(list_id,body.name,now()))
            for item in items:
                if Decimal(item['quantity'])<=0:continue
                item_id=uid()
                db.execute('INSERT INTO nutrition_shopping_items (id,list_id,food_id,required,quantity) VALUES (?,?,?,?,?)',(item_id,list_id,item['foodId'],fixed(item['required']),fixed(item['quantity'])))
                for plan_id in item['planIds']:db.execute('INSERT INTO nutrition_shopping_sources VALUES (?,?)',(item_id,plan_id))
            return {'id':list_id}
        return run(lambda:service.repo.operation('shopping',idempotency_key,body.model_dump(exclude_none=True),action))

    @router.post('/shopping/lists/from-consumption', response_model=Response)
    def shopping_from_consumption(body: m.ConsumptionShopping, idempotency_key: Key):
        validate_consumption_end(body.end)
        return run(lambda: service.shopping_from_consumption(idempotency_key, body.model_dump()))

    @router.post('/shopping/lists/empty', response_model=Response)
    def shopping_empty(idempotency_key: Key):
        def create(db, _operation):
            list_id = uid()
            db.execute('INSERT INTO nutrition_shopping_lists VALUES (?,?,?,1)',
                       (list_id, 'Popis za kupovinu', now()))
            return {'id': list_id}
        return run(lambda: service.repo.operation('shopping-empty', idempotency_key, {}, create))

    @router.get('/shopping/lists', response_model=Response)
    def shopping_lists():
        def work(db):
            lists=rows(db,'SELECT * FROM nutrition_shopping_lists ORDER BY created_at DESC, rowid DESC LIMIT 30')
            for l in lists:
                l['items']=rows(db,'SELECT i.*,f.name,f.unit,f.archived FROM nutrition_shopping_items i JOIN nutrition_foods f ON f.id=i.food_id WHERE list_id=?',(l['id'],))
                for i in l['items']:
                    i['quantity']=text(decimal(i['quantity']));i['required']=text(decimal(i['required']));i['packageSize']=text(decimal(i['package_size'])) if i['package_size'] else None
            return lists
        return read(work)

    @router.patch('/shopping/items/{item_id}', response_model=Response)
    def shopping_edit(item_id:str,body:m.ShoppingEdit):
        def work(db):
            cur=db.execute('UPDATE nutrition_shopping_items SET quantity=?,package_size=?,checked=?,version=version+1 WHERE id=? AND version=? AND received=0',(fixed(body.quantity),fixed(body.packageSize) if body.packageSize else None,int(body.checked),item_id,body.expectedVersion))
            if cur.rowcount!=1:raise DomainError('Stavka je promijenjena ili već zaprimljena.')
            return {'id':item_id}
        return read(work)

    @router.post('/shopping/lists/{list_id}/items', response_model=Response)
    def shopping_manual(list_id:str,body:m.ShoppingManual,idempotency_key:Key):
        def action(db,op):
            one(db,'SELECT id FROM nutrition_shopping_lists WHERE id=?',(list_id,));service.food(db,body.foodId)
            existing=rows(db,'SELECT id FROM nutrition_shopping_items WHERE list_id=? AND food_id=?',(list_id,body.foodId))
            if existing:raise DomainError('Namirnica je već na listi. Uredi postojeću količinu.')
            item_id=uid()
            db.execute('INSERT INTO nutrition_shopping_items(id,list_id,food_id,required,quantity,package_size) VALUES (?,?,?,?,?,?)',(item_id,list_id,body.foodId,0,fixed(body.quantity),fixed(body.packageSize) if body.packageSize else None))
            return {'id':item_id}
        return run(lambda:service.repo.operation('shopping-manual',idempotency_key,{'listId':list_id,**body.model_dump()},action))

    @router.post('/shopping/receive', response_model=Response)
    def purchase(body:m.Purchase,idempotency_key:Key):
        def action(db,op):
            item=one(db,'SELECT * FROM nutrition_shopping_items WHERE id=?',(body.itemId,))
            if item['received'] or item['version']!=body.expectedVersion:raise DomainError('Stavka je već zaprimljena ili promijenjena.')
            result=service.receive(db,op,{'foodId':item['food_id'],**body.model_dump()},allow_archived=True)
            db.execute('UPDATE nutrition_foods SET archived=0,version=version+1 WHERE id=? AND archived=1',
                       (item['food_id'],))
            db.execute('UPDATE nutrition_shopping_items SET received=1,checked=1,version=version+1 WHERE id=?',(body.itemId,))
            result.update(itemId=body.itemId, previouslyChecked=bool(item['checked']))
            return result
        return run(lambda:service.repo.operation('purchase',idempotency_key,body.model_dump(),action))

    @router.get('/dashboard', response_model=Response)
    def dashboard(date:date):
        def work(db, garmin):
            diary=service.diary(db,date,garmin=garmin);inventory=service.inventory(db,date)
            return {'diary':diary,'profile':service.profile(db),'meals':service.plan(db,date,date),'portions':[{**l,'quantity':l['availableQuantity']} for l in inventory if l['batch_id'] and Decimal(l['availableQuantity'])>0],'lowStock':[f for f in service.foods(db) if sum(Decimal(l['availableQuantity']) for l in inventory if l['food_id']==f['id'])<Decimal(f['minimumQuantity'])]}
        return read_with_goals(date, date, work, lambda result: [result['diary']])

    @router.get('/analytics', response_model=Response)
    def analytics(start:date,end:date,summary:bool=False,trendDetails:bool=False,intelligence:bool=False,planner:bool=False):
        if end < start or (end-start).days > (365 if summary else 90):
            raise HTTPException(422, 'Odaberi raspon do 366 dana.' if summary else 'Odaberi raspon do 90 dana.')
        if planner and not intelligence:
            raise HTTPException(422, 'Planer zahtijeva povijest prehrane.')
        if intelligence:
            if not summary or not trendDetails or (end-start).days >= 90 or end >= service.today():
                raise HTTPException(422, 'Odaberi do 90 završenih dana.')
            # Pure simulation. Use only archived goals and never finalize or fetch a target.
            return read(lambda db: service.intelligence_history(db, start, end, planner=planner))
        def work(db, garmin):
            db.execute('BEGIN')
            if summary:
                return service.trend_days(db, start, end, garmin, trend_details=trendDetails)
            return [service.diary(db, date.fromisoformat(item['date']), {
                        **item['targets'], 'micronutrientGoals': item['micronutrientGoals'],
                        'calorieGoalProvisional': item['calorieGoalProvisional'],
                    }) for item in service.trend_days(db, start, end, garmin)]
        return read_with_goals(start, end, work, lambda result: result)

    from .garmin_adapter import attach_energy_routes, garmin_calorie_goals
    from .adaptive import SportsAdjustment, preview as sports_preview
    @router.post('/adaptive/preview', response_model=Response)
    def adaptive(body:SportsAdjustment,date:date):
        return read(lambda db:sports_preview(service.diary(db,date)['targets'],body))
    @router.post('/adaptive/apply', response_model=Response)
    def adaptive_apply(body:SportsAdjustment,date:date):
        def work():
            with core.archive_connection() as db:
                profile=service.profile(db)
                targets=sports_preview(service.diary(db,date)['targets'],body)
            data={k:v for k,v in profile.items() if k in m.Profile.model_fields}
            rules=profile.get('sportsRules',[])
            rule={k:v for k,v in body.model_dump().items() if k!='expectedVersion'}
            data.update(effectiveDate=date,expectedVersion=body.expectedVersion,calories=targets['calories'],carbs=targets['carbs'],sportsRules=[*rules[-29:],rule])
            return service.save_profile(m.Profile.model_validate(data).model_dump())
        return run(work)
    attach_energy_routes(router,core,service,run)
    from .ai import attach_ai_routes
    attach_ai_routes(router,core,service,run)
    from .photo import MAX_UPLOAD, analyze_photo, attach_photo_routes, clean_jpeg, read_jpeg
    attach_photo_routes(router,core,service,run)
    from .meal_text import attach_meal_text_routes, interpret
    attach_meal_text_routes(router,core,service,run)

    @router.post('/ai/meal')
    async def ai_meal(request: Request, key: Key):
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > (MAX_UPLOAD * 4 // 3) + 16384:
                raise HTTPException(413, 'Fotografija premašuje 1 MB.')
            body.extend(chunk)
        try:
            data = json.loads(body)
            description = data.get('text', '').strip()
            image = data.get('image')
            if image is not None and (not isinstance(image, str) or not image):
                raise ValueError
        except (ValueError, AttributeError):
            raise HTTPException(422, 'Opis ili fotografija nisu valjani.') from None
        if len(description) > 1500 or not image and len(description) < 2:
            raise HTTPException(422, 'Upiši opis obroka ili dodaj fotografiju.')
        if not image:
            return await run_in_threadpool(run, lambda: interpret(core, service, description, key))
        if data.get('photoConsent') is not True:
            raise HTTPException(422, 'Prvo potvrdi slanje fotografije OpenAI-ju.')
        try:
            jpeg = base64.b64decode(image, validate=True)
        except (ValueError, TypeError, binascii.Error):
            raise HTTPException(422, 'Fotografija nije valjana.') from None
        if len(jpeg) > MAX_UPLOAD:
            raise HTTPException(413, 'Fotografija premašuje 1 MB.')
        return await run_in_threadpool(run, lambda: analyze_photo(core, service, jpeg, key, description))

    @router.post('/diary/{day}/{meal}/clear')
    def clear_meal(day: date, meal: m.Meal, body: dict[str, int], idempotency_key: Key):
        return run(lambda: service.clear_meal(idempotency_key, day, meal, body))

    from .meal_photos import change as change_photo

    @router.get('/meal-photos/{photo_id}')
    def meal_photo(photo_id: str, request: Request, thumb: bool = False):
        core.initialize_archive()
        column = 'thumbnail' if thumb else 'jpeg'
        # Replacements get new IDs. Check existence even on a conditional hit
        # so a removed photo cannot be revived by a cached validator.
        tag = f'"{photo_id}-{column}"'
        validators = request.headers.get('if-none-match', '').split(',')
        matched = any(item.strip().removeprefix('W/') in ('*', tag) for item in validators)
        projection = '1' if matched else column
        with core.archive_connection() as db:
            record = db.execute(f'SELECT {projection} FROM nutrition_meal_photos WHERE photo_id=?', (photo_id,)).fetchone()
        if not record:
            raise HTTPException(404, 'Fotografija više nije dostupna.', headers={'Cache-Control': 'private, no-store'})
        headers = {'ETag': 'W/' + tag, 'Cache-Control': 'private, no-cache'}
        if matched:
            return RawResponse(status_code=304, headers=headers)
        return RawResponse(record[0], media_type='image/jpeg', headers=headers)

    @router.post('/meal-photos/{day}/{meal}')
    async def save_meal_photo(day: date, meal: m.Meal, request: Request, idempotency_key: Key, replace: str | None = None):
        raw = await read_jpeg(request)
        return await run_in_threadpool(run, lambda: change_photo(service, day, meal, idempotency_key, jpeg=clean_jpeg(raw), target=replace))

    # Previously installed clients identify a single photo by day and meal.
    @router.put('/meal-photos/{day}/{meal}')
    async def legacy_save_photo(day: date, meal: m.Meal, request: Request):
        raw = await read_jpeg(request)
        return await run_in_threadpool(run, lambda: change_photo(service, day, meal, uid(), jpeg=clean_jpeg(raw), legacy=True))

    @router.delete('/meal-photos/{day}/{meal}')
    def legacy_delete_photo(day: date, meal: m.Meal):
        return run(lambda: change_photo(service, day, meal, uid(), legacy=True))

    @router.delete('/meal-photos/{day}/{meal}/{photo_id}')
    def delete_meal_photo(day: date, meal: m.Meal, photo_id: str, idempotency_key: Key):
        return run(lambda: change_photo(service, day, meal, idempotency_key, target=photo_id))

    from .catalog_quality import attach
    attach(router, service, core, read, run)
    from .providers.usda import attach_food_routes
    attach_food_routes(router,core,service,run)
    from .supplement_routes import attach_supplement_routes
    attach_supplement_routes(router, core, service, run, read)
    return router
