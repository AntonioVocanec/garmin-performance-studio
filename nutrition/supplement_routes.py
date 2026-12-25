"""Supplement routes use the existing nutrition transaction and error boundary."""
import base64
import binascii
from datetime import date
from io import BytesIO
from typing import Annotated, Literal

from fastapi import BackgroundTasks, Header, HTTPException, Query
from fastapi.responses import Response
from PIL import Image, ImageChops, ImageOps

from . import supplement_models as m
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
        with Image.open(BytesIO(raw), formats=['JPEG', 'PNG']) as image:
            if image.width * image.height > 25_000_000:
                raise DomainError('Fotografija ima previše piksela.', 413)
            if getattr(image, 'is_animated', False):
                raise DomainError('Odaberi jednu statičnu fotografiju.', 422)
            image.load()
        return raw
    except DomainError:
        raise
    except (ValueError, binascii.Error, OSError, Image.DecompressionBombError) as error:
        raise DomainError('Fotografija nije čitljiv JPEG ili PNG. Odaberi drugu sliku.', 422) from error


def display_photo(raw, *, small=False):
    """Render a derivative only. Never rewrite a saved label or use the preview for OCR."""
    with Image.open(BytesIO(raw)) as original:
        if small:
            original.draft('RGB', (240, 240))
        image = ImageOps.exif_transpose(original)
        if image.has_transparency_data:
            image = image.convert('RGBA')
            image = image.crop(image.getchannel('A').getbbox() or (0, 0, *image.size))
        elif original.format == 'JPEG':
            image = _legacy_packshot(image.convert('RGB'))
            if not small and image.mode == 'RGB':
                return raw
        elif not small:
            return raw
        if small:
            image.thumbnail((180, 180), Image.Resampling.LANCZOS)
        output = BytesIO()
        image.save(output, 'PNG', compress_level=2)
        return output.getvalue()


def _legacy_packshot(image):
    # Older uploads were composited onto pure white. Only handle isolated
    # portrait packshots with a wide, blank outer frame. Keep white labels
    # opaque by clearing outside the product's silhouette, never by colour key.
    w, h = image.size
    if w >= h or w < 60 or h > 2400:
        return image
    r, g, b = image.split()
    ink = ImageChops.darker(ImageChops.darker(r, g), b).point(lambda v: 255 if v < 252 else 0)
    box = ink.getbbox()
    if not box:
        return image
    l, t, right, bottom = box
    if min(l, w-right) < w*.06 or min(t, h-bottom) < h*.06 or bottom-t < h*.25 or right-l < w*.2:
        return image
    # Ignore single-row compression speckles and guard against gaps in the outline.
    rows = [ink.crop((0, y, w, y+1)).getbbox() for y in range(t, bottom)]
    radius = max(2, len(rows)//120)
    mask = Image.new('L', image.size)
    for i in range(len(rows)):
        neighbors = [row for row in rows[max(0, i-radius):i+radius+1] if row]
        if not neighbors:
            return image
        left = min(v[0] for v in neighbors)
        end = max(v[2] for v in neighbors)
        if left > w//2 or end < w//2:
            return image
        mask.paste(255, (left, t+i, end, t+i+1))
    result = image.crop(box)
    result.putalpha(mask.crop(box))
    return result


def package_images(body):
    images = {name: package_photo(encoded) for name, encoded in [('front', body.front), ('label', body.label)] if encoded}
    if 'front' in images:
        images['thumbnail'] = display_photo(images['front'], small=True)
    return images


def attach_supplement_routes(router, core, nutrition, run, read):
    service = SupplementService(nutrition)

    from . import dsld_catalog

    @router.get('/supplements/dsld/search')
    def dsld_search(q: Annotated[str, Query(min_length=2,max_length=100)]):
        try:return {'ok':True,'data':dsld_catalog.search(core,q)}
        except DomainError as e:raise HTTPException(e.status,str(e)) from e

    @router.get('/supplements/dsld/{label_id}')
    def dsld_preview(label_id: int):
        try:return {'ok':True,'data':dsld_catalog.preview(core,label_id)}
        except DomainError as e:raise HTTPException(e.status,str(e)) from e

    @router.delete('/supplements/bottles/{bottle_id}')
    def archive_bottle(bottle_id: m.Id, body: m.ArchiveBottle, key: Key):
        return run(lambda: service.archive(key,bottle_id,body.model_dump()))

    @router.get('/supplements/catalogue')
    def catalogue():
        return read(service.catalogue)

    def save_with_purpose(body, key, background, bottle_id=None):
        response = run(lambda: service.save_package(key, body.model_dump(), package_images(body), bottle_id))
        if isinstance(response, dict) and response.get('ok') and not body.declaration.dsldRef:
            background.add_task(prepare_purpose, core, nutrition, response['data']['bottle']['declaration']['ingredients'])
        return response

    @router.post('/supplements/catalogue')
    def add_package(body: m.Package, key: Key, background: BackgroundTasks):
        return save_with_purpose(body, key, background)

    @router.put('/supplements/bottles/{bottle_id}/declaration')
    def revise_package(bottle_id: m.Id, body: m.RevisePackage, key: Key, background: BackgroundTasks):
        return save_with_purpose(body, key, background, bottle_id)

    @router.get('/supplements/declarations/{declaration_id}/photo/{kind}')
    def photo(declaration_id: m.Id, kind: Literal['front', 'thumbnail', 'label'], display: bool = False):
        core.initialize_archive()
        column = {'front': 'front_image', 'thumbnail': 'front_thumbnail', 'label': 'label_image'}[kind]
        if display and kind == 'thumbnail':
            # New thumbnails already preserve alpha. Only legacy JPEGs need the full original.
            column = "CASE WHEN substr(front_thumbnail,1,2)=X'FFD8' THEN front_image ELSE front_thumbnail END"
        with core.archive_connection() as db:
            row = db.execute(f'SELECT {column} FROM supplement_declarations WHERE id=?', (declaration_id,)).fetchone()
        if not row or row[0] is None:
            raise HTTPException(404, 'Fotografija nije dostupna.')
        data = row[0]
        if display and (kind != 'thumbnail' or data.startswith(b'\xff\xd8')):
            data = display_photo(data, small=kind == 'thumbnail')
        mime = 'image/png' if data.startswith(b'\x89PNG') else 'image/jpeg'
        return Response(data, media_type=mime, headers={'Cache-Control': 'private, max-age=86400'})

    @router.post('/supplements/bottles/{bottle_id}/stock')
    def stock(bottle_id: m.Id, body: m.StockChange, key: Key):
        return run(lambda: service.stock(key, bottle_id, body.model_dump(exclude_unset=True)))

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
