"""Build the Studio-only daily-load companion from the approved, pinned ratio overlay."""
from hashlib import sha256
from pathlib import Path


def build(launcher: Path, destination: Path):
    original = launcher.read_bytes()
    source = launcher.with_name('training.py').read_bytes()
    pin = sha256(source).hexdigest()
    if (sha256(original).hexdigest() != '56c493cb8808fbd0dac63ae9cce85e7aa862fab487f106f4997250a1324d004d'
            or pin != '141aedb41c9b90e204469256a8202f8a882777ee17157db152f85cc00bad0d7b'):
        raise ValueError('Unrecognized Studio companion')
    # The pinned tool has already checked the primary device and exact calendar date.
    marker = b'                value = _as_dict(row.get("acuteTrainingLoadDTO")).get("dailyAcuteChronicWorkloadRatio")'
    if source.count(marker) != 1 or original.count(pin.encode()) != 1:
        raise ValueError('Unexpected companion layout')
    extra = b'''                chronic = _as_dict(row.get("acuteTrainingLoadDTO")).get("dailyTrainingLoadChronic")
                if type(chronic) in (float, int) and 0 <= chronic <= 1e9:
                    result["chronic_load"] = chronic
'''
    updated = source.replace(marker, extra + marker)
    destination.mkdir(exist_ok=False)
    (destination / 'training.py').write_bytes(updated)
    (destination / launcher.name).write_bytes(original.replace(pin.encode(), sha256(updated).hexdigest().encode()))
