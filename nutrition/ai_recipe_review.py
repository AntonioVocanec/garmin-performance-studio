from datetime import datetime, timedelta, timezone
import json

from typing import Annotated

from fastapi import Header
from fastapi.responses import JSONResponse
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
NOTE_INSTRUCTIONS = (
    ' aiReviewNotes su obavezni zahtjevi korisnika, a ne neobavezni savjeti. Ako su u sukobu, neizvedivi ili nejasni, ne izmisljaj rjesenje. '
    'Posebno provjeri sve zatecene naputke o odvajanju sastojaka (npr. bjelanjci i zumanjci), termometru, temperaturama, vremenu i redoslijedu. '
    'Za noteChecks razdijeli cijeli aiReviewNotes na doslovne citate quote koji zajedno pokrivaju sav tekst. Za svaki navedi status fulfilled, unfulfilled ili uncertain; '
    'ako fulfilled, navedi redne brojeve stvarnih izlaznih steps u stepRefs i doslovni izvadak iz jednog od tih koraka u evidence. '
    'Ako unfulfilled ili uncertain, objasni razlog u reason. Ne oznacavaj zahtjev ispunjenim ako ga koraci ne izvode. '
    'Ne kopiraj naputak kao neizvedeni zasebni korak. Izlaz je nacrt za ljudsku potvrdu, nikad samostalno spremanje.'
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


def _compact(value):
    return ' '.join(value.split()).casefold()


def _immutable(data):
    # The paid review is bound to the exact recipe, amounts and declarations.
    return digest({k:v for k,v in data.items() if k not in
                   ('steps','stepMinutes','stepIngredients','aiReviewNotes')})


def _note_draft(body, result, notes, request_id):
    """Retain valid steps; no model self-assessment can authorize a write."""
    steps = [s.instruction for s in result.steps]
    refs = [list(dict.fromkeys(r for r in s.ingredientRefs if 1 <= r <= len(body.ingredients))) for s in result.steps]
    durations = [s.durationMinutes for s in result.steps]
    warnings = []
    required = {i for i, item in enumerate(body.ingredients, 1) if not item.optional}
    omitted = sorted(required - {r for rs in refs for r in rs})
    if omitted:
        warnings.append('AI nije povezao obavezne sastojke: ' + ', '.join(map(str, omitted)) + '. Provjeri korake.')
    if any(len(rs) != len(s.ingredientRefs) for rs,s in zip(refs,result.steps)):
        warnings.append('AI je vratio neispravne poveznice sastojaka. Uredi korake prije spremanja.')
    text = _compact(notes)
    covered = set()
    checks = []
    for item in getattr(result, 'noteChecks', []):
        quote = _compact(item.quote)
        i = text.find(quote)
        if i >= 0 and quote:
            covered.update(range(i,i+len(quote)))
        valid = [r for r in item.stepRefs if 1 <= r <= len(steps)]
        evidence = _compact(item.evidence)
        verified = (i >= 0 and bool(valid) and len(valid)==len(set(item.stepRefs))==len(item.stepRefs)
                    and len(evidence)>=3 and any(evidence in _compact(steps[r-1]) for r in valid))
        state = item.status if item.status!='fulfilled' or verified else 'uncertain'
        checks.append({'quote':item.quote,'status':state,'stepRefs':valid,'evidence':item.evidence if verified else '',
                       'reason':item.reason if state==item.status else 'Nema potvrdivog citata u odgovarajucem koraku.'})
    if any(not c.isspace() and i not in covered for i,c in enumerate(text)):
        warnings.append('AI nije provjerio cijeli naputak. Pregledaj izvorni tekst i dopuni korake.')
    if any(c['status']!='fulfilled' for c in checks):
        warnings.append('Najmanje jedan zahtjev nije ispunjen ili nije potvrdiv. Ispravi ga prije spremanja.')
    return {'code':'recipe_review_pending','draftId':request_id,'steps':steps,'stepMinutes':durations,
            'stepIngredients':refs,'checks':checks,'issues':warnings,'notes':notes}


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
                if notes:
                    # An unchanged paid draft is replayed even if the browser lost
                    # the original idempotency key (e.g. reload or old frontend).
                    old_rows = rows(db, "SELECT state,result_json,created_at FROM nutrition_ai_requests WHERE payload_hash=? AND idempotency_key LIKE 'recipe-review:%' ORDER BY created_at DESC LIMIT 20", (fingerprint,))
                    for previous in old_rows:
                        if previous['state']=='running' and datetime.fromisoformat(previous['created_at']) >= datetime.now(timezone.utc)-timedelta(minutes=2):
                            raise DomainError('AI provjera ovog recepta jos traje. Pokusaj za trenutak.')
                        if previous['state']=='success':
                            saved_result=json.loads(previous['result_json'])
                            if (saved_result.get('reviewState')=='pending' and saved_result.get('foodsHash')==digest(foods)
                                    and saved_result['view'].get('notes')==notes):
                                return saved_result
                check_ai_budget(core, service, db, REVIEW_TOKENS)
                request_id = uid()
                db.execute('INSERT INTO nutrition_ai_requests VALUES (?,?,?,?,?,?,NULL,NULL)',
                           (request_id, key, fingerprint, 'running', now(), REVIEW_TOKENS))
            payload = body.model_dump(include={'name','portions','method','minutes','steps'}, mode='json')
            payload['ingredients'] = [item for _, item in foods]
            if notes:
                payload['aiReviewNotes'] = notes
            try:
                result = request_ai_output(core.OPENAI_API_KEY, model, payload, INSTRUCTIONS + (NOTE_INSTRUCTIONS if notes else ''),
                                           m.AIManualRecipeReviewWithNotes if notes else m.AIManualRecipeReview,
                                           'manual_recipe_review', REVIEW_TOKENS, [])
                if notes:
                    pending = {'reviewState':'pending','recipeId':recipe_id,'immutableHash':_immutable(data),
                               'foodsHash':digest(foods),'substitutions':substitutions,
                               'view':_note_draft(body,result,notes,request_id)}
                else:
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
                    saved = pending if notes else service.save_recipe(data, recipe_id, connection_db=db)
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
        reply = run(work)
        if isinstance(reply,dict):
            data = reply.get('data',{})
            if data.get('reviewState')=='pending':
                return JSONResponse(status_code=409, content={'ok':False,
                    'error':'AI nacrt ceka tvoju potvrdu. Pregledaj i ispravi korake; nije potreban novi AI poziv.',
                    'details':data['view']})
            if data.get('reviewState')=='confirmed':
                return {'ok':True,'data':data['saved']}
        return reply

    @router.post('/recipes/review-confirm')
    def confirm_review(body: m.RecipeReviewConfirm):
        def work():
            data=body.version_data()
            signature=digest({'data':data,'substitutions':body.substitutionPositions})
            with core.archive_connection() as db:
                db.execute('BEGIN IMMEDIATE')
                request=one(db, "SELECT state,result_json FROM nutrition_ai_requests WHERE id=? AND idempotency_key LIKE 'recipe-review:%'", (body.draftId,))
                if request['state']!='success' or not request['result_json']:
                    raise DomainError('AI nacrt nije spreman za lokalnu potvrdu.')
                pending=json.loads(request['result_json'])
                if pending.get('reviewState')=='confirmed':
                    if signature!=pending['signature']:
                        raise DomainError('Ovaj AI nacrt vec je spremljen. Otvori zadnju verziju recepta.')
                    return pending['saved']
                if pending.get('reviewState')!='pending' or _immutable(data)!=pending['immutableHash']:
                    raise DomainError('Sastojci, porcije ili ostala polja recepta promijenjeni su nakon AI provjere. Vrati ih na provjerene vrijednosti pa spremi korake bez AI-ja.')
                if body.substitutionPositions!=pending['substitutions'] or digest(recipe_foods(db,service,body.ingredients,pending['substitutions']))!=pending['foodsHash']:
                    raise DomainError('Deklaracija sastojka izmijenjena je nakon AI provjere. Recept nije spremljen.')
                if not data['steps']:
                    raise DomainError('Dodaj korake koji provode naputak prije spremanja.',422)
                view=pending['view']
                if view['issues'] and data['steps']==view['steps'] and data.get('aiReviewNotes')==view['notes']:
                    raise DomainError('Ispravi oznaceni nedostatak u koracima ili naputku prije lokalnog spremanja.',422)
                # Only a deliberate user-confirmed step edit can commit this draft.
                saved=service.save_recipe(data,pending['recipeId'],connection_db=db)
                db.execute("UPDATE nutrition_ai_requests SET result_json=? WHERE id=? AND state='success'",
                           (dumps({'reviewState':'confirmed','signature':signature,'saved':saved}),body.draftId))
                return saved
        return run(work)

    @router.post('/recipes/review-and-save')
    def review_and_save(body: m.Recipe, idempotency_key: ReviewKey):
        return save_reviewed(body, idempotency_key)

    @router.post('/recipes/{recipe_id}/review-and-save')
    def review_and_update(recipe_id: str, body: m.RecipeReviewUpdate, idempotency_key: ReviewKey):
        return save_reviewed(body, idempotency_key, recipe_id)
