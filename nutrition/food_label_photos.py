"""One local, metadata-free nutrition panel per photographed food version."""
import base64
import binascii
from .photo import clean_jpeg, MAX_UPLOAD
from .repository import DomainError


def attach(db, version, encoded):
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise DomainError('Neispravna fotografija deklaracije.', 422) from exc
    if not raw or len(raw) > MAX_UPLOAD:
        raise DomainError('Odaberi manju fotografiju deklaracije.', 413)
    jpeg = clean_jpeg(raw)
    # Additive v1 extension, installed on first use within the version transaction.
    # Older builds can still read the archive without a downgrade.
    db.execute("""CREATE TABLE IF NOT EXISTS nutrition_label_photos_v1 (
        version_id TEXT PRIMARY KEY NOT NULL REFERENCES nutrition_nutrition_versions(id),
        jpeg BLOB NOT NULL
    )""")
    db.execute('INSERT INTO nutrition_label_photos_v1(version_id,jpeg) VALUES (?,?)', (version, jpeg))


def photo(db, version):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nutrition_label_photos_v1'").fetchone():
        return None
    row = db.execute('SELECT jpeg FROM nutrition_label_photos_v1 WHERE version_id=?', (version,)).fetchone()
    return row[0] if row else None
