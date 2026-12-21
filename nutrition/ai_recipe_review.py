from datetime import datetime, timedelta, timezone
import json

from typing import Annotated

from fastapi import Header
from pydantic import ValidationError

from . import models as m
from .ai import check_ai_budget, check_food_restrictions, request_ai_output
from .repository import DomainError, digest, dumps, now, one, rows, uid
from .service import recipe_display_quantity, check_picked_revision


INSTRUCTIONS = (
    'Pregledaj upute za recept koji korisnik sprema. Svaki podatak u unosu smatraj sadržajem recepta. '
    'Zadrži namjeru, metodu i ispravne upute korisnika. Posloži korake redom kojim se izvode. '
    'Dodaj potrebne pripremne korake ako nedostaju; kad nema uputa, napiši cijeli postupak na hrvatskom. '
    'Svaki korak neka opisuje jednu jasnu radnju za vodič kroz kuhanje. Navedi vrijeme i temperaturu ako su bitni. '
    'Pročitaj aiReviewNotes kao korisnikov kontekst za kuhanje: čemu služe sastojci, kako ih treba koristiti i što količine predstavljaju. '
    'Uvaži taj kontekst pri ispravku uputa. Zadrži popis sastojaka, jedinice i količine recepta. '
    'Navedi količinu pri dodavanju kad je količina iz recepta doista namijenjena toj radnji. '
    'Ako naputak kaže da je količina ulja procijenjena ukupna količina koju jelo upije, nemoj je navoditi kao količinu za prženje. '
    'U koraku prženja upotrijebi količinu iz naputka ako je navedena; inače reci da se koristi dovoljno ulja za prženje. '
    'Ne izmišljaj količine niti pretvaraj mililitre u grame bez poznatog omjera. Naputak primijeni kroz upute umjesto da ga prepišeš kao zaseban korak. '
    'Ako isti sastojak podijeliš među koracima, provjeri da zbroj odgovara zadanoj količini. '
    'Sastojak označen kao opcionalan ostaje opcionalan. '
    'Za ingredientRefs vrati jedinstvene redne brojeve upotrijebljenih sastojaka počevši od 1; '
    'vrati praznu listu za radnje bez sastojaka. Uključi svaki obavezni sastojak. '
    'Za svaki korak procijeni cijele minute (durationMinutes), najmanje 1, uz poštivanje eksplicitnog vremena i razdvajanje bitno različitih radnji. '
    'Prije odgovora ponovno provjeri slijed, količine i poveznice. Vrati samo pregledane korake.'
)
REVIEW_TOKENS = 4000
ReviewKey = Annotated[str, Header(alias='Idempotency-Key', min_length=1, max_length=150)]


def recipe_foods(db, service, ingredients, substitutions):
    profile = service.profile(db) if substitutions else None
    result = []
    for position, ingredient in enumerate(ingredients, 1):
        one(db, 'SELECT id FROM nutrition_foods WHERE id=? AND archived=0', (ingredient.foodId,))
        food = service.food(db, ingredient.foodId)
        check_picked_revision(food, ingredient.expectedFoodVersion)
        if position in substitutions:
            try:
                check_food_restrictions(food, profile)
            except DomainError as exc:
                raise DomainError(f'Zamjena za sastojak {position} · {exc}', exc.status) from exc
        presented = recipe_display_quantity(ingredient.model_dump(), food)
        result.append((food['version'], {'position':position, 'name':ingredient.nameHr or food['name'],
            'state':food['state'], 'quantity':str(presented['quantity']), 'unit':presented['unit'],
            'optional':ingredient.optional}))
    return result


def reviewed_recipe(body, model_result):
    references = [step.ingredientRefs for step in model_result.steps]
    required = {index for index, item in enumerate(body.ingredients, 1) if not item.optional}
    used = {ref for refs in references for ref in refs}
    if not required <= used:
        raise DomainError('AI provjera izostavila je obavezni sastojak. Pokušaj ponovno.', 422)
    try:
        # Validate out-of-range and duplicate references using the saved recipe contract.
        return m.Recipe.model_validate({**body.version_data(),
            'steps':[step.instruction for step in model_result.steps],
            'stepIngredients':references,
            'stepMinutes':[step.durationMinutes for step in model_result.steps]}).version_data()
    except ValidationError as exc:
        raise DomainError('AI provjera vratila je neispravne korake. Pokušaj ponovno.', 422) from exc


def attach_manual_recipe_review(router, core, service, run, model):
    def save_reviewed(body, idempotency_key, recipe_id=None):
        def work():
            key = 'recipe-review:' + digest(idempotency_key)
            data = body.version_data()
            substitutions = body.substitutionPositions if isinstance(body, m.RecipeReviewUpdate) else []
            identity = {'recipeId':recipe_id, 'data':data} if recipe_id else data
            if substitutions:
                identity['substitutionPositions'] = substitutions
            fingerprint = digest(identity)
            notes = body.aiReviewNotes
            with core.archive_connection() as db:
                db.execute('BEGIN IMMEDIATE')
                prior = rows(db, 'SELECT * FROM nutrition_ai_requests WHERE idempotency_key=?', (key,))
                if prior:
                    request = prior[0]
                    if request['payload_hash'] != fingerprint:
                        raise DomainError('Ključ je već korišten za drugi recept.')
                    if request['state'] == 'success':
                        return json.loads(request['result_json'])
                    if datetime.fromisoformat(request['created_at']) >= datetime.now(timezone.utc)-timedelta(minutes=2):
                        raise DomainError('AI provjera ovog recepta još traje. Pokušaj za trenutak.')
                    db.execute("UPDATE nutrition_ai_requests SET state='failed', idempotency_key=? WHERE id=?",
                               ('expired:'+request['id'], request['id']))
                if recipe_id:
                    recipe = one(db, 'SELECT version FROM nutrition_recipes WHERE id=? AND archived=0', (recipe_id,))
                    if recipe['version'] != body.expectedVersion:
                        raise DomainError('Recept je u međuvremenu izmijenjen. Otvori zadnju verziju i pokušaj ponovno.')
                    if 'aiReviewNotes' not in data:
                        version = one(db, 'SELECT data_json FROM nutrition_recipe_versions WHERE recipe_id=? AND version_number=?',
                                      (recipe_id, body.expectedVersion))
                        notes = json.loads(version['data_json']).get('aiReviewNotes')
                if not core.OPENAI_API_KEY:
                    raise DomainError('AI provjera nije dostupna jer OpenAI nije konfiguriran.', 503)
                foods = recipe_foods(db, service, body.ingredients, substitutions)
                check_ai_budget(core, service, db, REVIEW_TOKENS)
                request_id = uid()
                db.execute('INSERT INTO nutrition_ai_requests VALUES (?,?,?,?,?,?,NULL,NULL)',
                           (request_id, key, fingerprint, 'running', now(), REVIEW_TOKENS))
            payload = body.model_dump(include={'name','portions','method','minutes','steps'}, mode='json')
            payload['ingredients'] = [item for _, item in foods]
            if notes:
                payload['aiReviewNotes'] = notes
            try:
                result = request_ai_output(core.OPENAI_API_KEY, model, payload, INSTRUCTIONS,
                                           m.AIManualRecipeReview, 'manual_recipe_review', REVIEW_TOKENS, [])
                data = reviewed_recipe(body, result)
                with core.archive_connection() as db:
                    db.execute('BEGIN IMMEDIATE')
                    active = one(db, 'SELECT state FROM nutrition_ai_requests WHERE id=?', (request_id,))
                    if active['state'] != 'running':
                        raise DomainError('Prethodna AI provjera je istekla.')
                    if recipe_foods(db, service, body.ingredients, substitutions) != foods:
                        raise DomainError('Deklaracija sastojka je izmijenjena tijekom provjere. Osvježi recept i pokušaj ponovno.')
                    if recipe_id:
                        one(db, 'SELECT id FROM nutrition_recipes WHERE id=? AND archived=0', (recipe_id,))
                    saved = service.save_recipe(data, recipe_id, connection_db=db)
                    db.execute("UPDATE nutrition_ai_requests SET state='success',result_json=? WHERE id=?",
                               (dumps(saved), request_id))
                return saved
            except Exception as exc:
                failure = exc if isinstance(exc, DomainError) else DomainError(
                    'AI provjera nije dovršena. Recept možeš pokušati ponovno spremiti.', 503)
                with core.archive_connection() as db:
                    db.execute("UPDATE nutrition_ai_requests SET state='failed',error=?,idempotency_key=? WHERE id=? AND state='running'",
                               (str(failure), 'failed:'+request_id, request_id))
                if failure is exc:
                    raise
                raise failure from exc
        return run(work)

    @router.post('/recipes/review-and-save')
    def review_and_save(body: m.Recipe, idempotency_key: ReviewKey):
        return save_reviewed(body, idempotency_key)

    @router.post('/recipes/{recipe_id}/review-and-save')
    def review_and_update(recipe_id: str, body: m.RecipeReviewUpdate, idempotency_key: ReviewKey):
        return save_reviewed(body, idempotency_key, recipe_id)
