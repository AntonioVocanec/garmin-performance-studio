"""Supplement routes use the existing nutrition transaction and error boundary."""
import base64
import binascii
from datetime import date
from io import BytesIO
from typing import Annotated, Literal

from fastapi import BackgroundTasks, Header, HTTPException
from fastapi.responses import Response
from PIL import Image, ImageOps

from . import supplement_models as m
from .meal_photos import thumbnail
from .repository import DomainError
from .supplements import SupplementService, daily_supplements
from .supplement_ai import explain, ingredient_info, prepare_purpose, review_label

Key = Annotated[str, Header(alias='Idempotency-Key', min_length=1, max_length=150)]
MAX_IMAGE_BYTES = 5 * 1024 * 1024


def package_photo(encoded):
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > MAX_IMAGE_BYTES:
            raise DomainError('Fotografija premašuje 5 MB.', 413)
        with Image.open(BytesIO(raw), formats=['JPEG']) as image:
            if image.width * image.height > 25_000_000:
                raise DomainError('Fotografija ima previše piksela.', 413)
            image.load()
        return raw
    except DomainError:
        raise
    except (ValueError, binascii.Error, OSError, Image.DecompressionBombError) as error:
        raise DomainError('Fotografija nije čitljiv JPEG. Odaberi drugu sliku.', 422) from error


def package_images(body):
    images = {name: package_photo(encoded) for name, encoded in [('front', body.front), ('label', body.label)] if encoded}
    if 'front' in images:
        with Image.open(BytesIO(images['front'])) as image:
            canvas = BytesIO()
            ImageOps.exif_transpose(image).convert('RGB').save(canvas, 'JPEG')
        images['thumbnail'] = thumbnail(canvas.getvalue())[0]
    return images


def attach_supplement_routes(router, core, nutrition, run, read):
    service = SupplementService(nutrition)

    @router.get('/supplements/catalogue')
    def catalogue():
        return read(service.catalogue)

    def save_with_purpose(body, key, background, bottle_id=None):
        response = run(lambda: service.save_package(key, body.model_dump(), package_images(body), bottle_id))
        if isinstance(response, dict) and response.get('ok'):
            background.add_task(prepare_purpose, core, nutrition, response['data']['bottle']['declaration']['ingredients'])
        return response

    @router.post('/supplements/catalogue')
    def add_package(body: m.Package, key: Key, background: BackgroundTasks):
        return save_with_purpose(body, key, background)

    @router.put('/supplements/bottles/{bottle_id}/declaration')
    def revise_package(bottle_id: m.Id, body: m.RevisePackage, key: Key, background: BackgroundTasks):
        return save_with_purpose(body, key, background, bottle_id)

    @router.get('/supplements/declarations/{declaration_id}/photo/{kind}')
    def photo(declaration_id: m.Id, kind: Literal['front', 'thumbnail', 'label']):
        core.initialize_archive()
        column = {'front': 'front_image', 'thumbnail': 'front_thumbnail', 'label': 'label_image'}[kind]
        with core.archive_connection() as db:
            row = db.execute(f'SELECT {column} FROM supplement_declarations WHERE id=?', (declaration_id,)).fetchone()
        if not row or row[0] is None:
            raise HTTPException(404, 'Fotografija nije dostupna.')
        return Response(row[0], media_type='image/jpeg', headers={'Cache-Control': 'private, max-age=86400'})

    @router.post('/supplements/bottles/{bottle_id}/stock')
    def stock(bottle_id: m.Id, body: m.StockChange, key: Key):
        return run(lambda: service.stock(key, bottle_id, body.model_dump()))

    @router.put('/profile/supplement-stock-preference')
    def preference(body: m.StockPreference):
        return run(lambda: nutrition._update_profile_settings(
            body.expectedVersion, ignoreSupplementStockShortages=body.ignoreSupplementStockShortages))

    @router.get('/supplements/day/{day}')
    def day_items(day: date):
        return read(lambda db: daily_supplements(db, day))

    @router.post('/supplements/schedules')
    def add_schedule(body: m.Slot, key: Key):
        return run(lambda: service.create_slot(key, body.model_dump()))

    @router.put('/supplements/schedules/{slot_id}')
    def amend_schedule(slot_id: m.Id, body: m.AmendSlot, key: Key):
        return run(lambda: service.amend_slot(key, slot_id, body.model_dump()))

    @router.post('/supplements/schedules/{slot_id}/end')
    def end_schedule(slot_id: m.Id, body: m.EndSlot, key: Key):
        return run(lambda: service.end_slot(key, slot_id, body.firstDayWithoutDose))

    @router.post('/supplements/schedules/{slot_id}/dose')
    def confirm_planned(slot_id: m.Id, body: m.PlannedDose, key: Key):
        return run(lambda: service.log(key, body.model_dump(), slot_id))

    @router.post('/supplements/doses')
    def one_off(body: m.OneOff, key: Key):
        return run(lambda: service.log(key, body.model_dump()))

    @router.patch('/supplements/doses/{dose_id}')
    def edit(dose_id: m.Id, body: m.EditDose, key: Key):
        return run(lambda: service.change_dose(key, dose_id, body.model_dump()))

    @router.post('/supplements/doses/{dose_id}/undo')
    def undo(dose_id: m.Id, body: m.UndoDose, key: Key):
        return run(lambda: service.change_dose(key, dose_id, body.model_dump()))

    @router.get('/supplements/ingredients')
    def info(name: m.Name):
        return {'ok': True, 'data': ingredient_info(name)}

    @router.post('/supplements/ai/label')
    def label_review(body: m.LabelReview, key: Key):
        return run(lambda: review_label(core, nutrition, key, package_photo(body.front), package_photo(body.label)))

    @router.post('/supplements/ai/explanation')
    def explanation(body: m.IngredientExplanation, key: Key):
        return run(lambda: explain(core, nutrition, key, body.name))
