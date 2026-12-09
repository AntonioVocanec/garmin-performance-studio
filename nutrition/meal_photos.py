"""Meal photographs and thumbnails share one transactional SQLite record."""
import hashlib
from io import BytesIO

from PIL import Image

from .repository import DomainError, now, uid

PHOTO_LIMIT = 3


def thumbnail(jpeg):
    with Image.open(BytesIO(jpeg)) as image:
        size = image.size
        image.thumbnail((96, 96))
        output = BytesIO()
        image.convert('RGB').save(output, 'JPEG', quality=78)
    return output.getvalue(), *size


def change(service, day, meal, key, *, jpeg=None, target=None, legacy=False):
    """Serialize limit checks and changes. Replays always return the current collection."""
    scope = (str(day), meal)
    preview = thumbnail(jpeg) if jpeg else None
    def write(db, operation):
        if target:
            old = db.execute('SELECT position FROM nutrition_meal_photos WHERE entry_date=? AND meal=? AND photo_id=?',
                             (*scope, target)).fetchone()
            if not old:
                raise DomainError('Fotografija je u međuvremenu uklonjena ili zamijenjena.', 409)
            position = old[0]
            db.execute('DELETE FROM nutrition_meal_photos WHERE photo_id=?', (target,))
        else:
            count, last = db.execute('SELECT count(*), coalesce(max(position),0) FROM nutrition_meal_photos WHERE entry_date=? AND meal=?', scope).fetchone()
            if count >= PHOTO_LIMIT:
                raise DomainError(f'Obrok već ima {PHOTO_LIMIT} fotografije.')
            position = last + 1
        photo_id = None
        if jpeg:
            photo_id = uid()
            db.execute('INSERT INTO nutrition_meal_photos(entry_date,meal,photo_id,jpeg,thumbnail,width,height,position,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
                       (*scope, photo_id, jpeg, *preview, position, now()))
        return {'photoId':photo_id}

    with service.connection() as db:
        db.execute('BEGIN IMMEDIATE')
        if legacy:
            existing = db.execute('SELECT photo_id FROM nutrition_meal_photos WHERE entry_date=? AND meal=?', scope).fetchall()
            if len(existing)>1:
                raise DomainError('Za uređivanje galerije osvježi aplikaciju.')
            target = existing[0][0] if existing else None
            if jpeg is None and target is None:
                return {'photoId':None, 'photos':[]}
        payload = {'day':scope[0], 'meal':meal, 'target':target, 'image':hashlib.sha256(jpeg).hexdigest() if jpeg else None}
        result = service.repo.record_operation(db, 'meal_photo', key, payload, write)
        ids = db.execute('SELECT photo_id FROM nutrition_meal_photos WHERE entry_date=? AND meal=? ORDER BY position', scope)
        return {**result, 'photos':[row[0] for row in ids]}
