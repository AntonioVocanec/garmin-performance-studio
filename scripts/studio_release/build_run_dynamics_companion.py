"""Stage the pinned GPS companion with the running-dynamics FIT projection."""
from pathlib import Path
import ast
import re

from scripts.studio_release.build_mcp13_companion import checked_file, digest, once

LAUNCHER = '724f3710f368e951b9e0e952db7b33d2adcd898120b164fbfe40bf70d8daedf7'
FIT = 'mcp_activity_fit_companion_contract.py'


def build(launcher: Path, destination: Path):
    launcher, destination = Path(launcher).absolute(), Path(destination).absolute()
    if launcher.name != 'launcher.py' or destination.exists() or destination.is_relative_to(launcher.parent):
        raise ValueError('Expected an installed launcher and a new staging directory')
    source = checked_file(launcher)
    if digest(source) != LAUNCHER:
        raise ValueError('Unrecognized GPS companion')
    # The pinned launcher already lists the exact runtime modules and their hashes.
    manifest = ast.parse(source)
    pins = dict(ast.literal_eval(next(item.iter for item in ast.walk(manifest)
                                      if isinstance(item, ast.For) and isinstance(item.iter, ast.Tuple))))
    pins['training.py'] = next(item.value.value for item in manifest.body
                               if isinstance(item, ast.Assign) and item.targets[0].id == 'COMPANION_SHA')
    pins['launcher.py'] = LAUNCHER
    if len(pins) != 10 or FIT not in pins or not all(re.fullmatch(r'[a-z_]+\.py', k) for k in pins):
        raise ValueError('Unexpected GPS module set')
    files = {name: checked_file(launcher.with_name(name)) for name in pins}
    if any(digest(raw) != pins[name] for name, raw in files.items()):
        raise ValueError('Unexpected companion input')
    files[FIT] = checked_file(Path(__file__).resolve().parents[2] / 'studio_analytics' / FIT)
    old, new = pins[FIT].encode(), digest(files[FIT]).encode()
    files['training.py'] = once(files['training.py'], old, new)
    files['launcher.py'] = once(once(source, old, new), pins['training.py'].encode(),
                                digest(files['training.py']).encode())
    target = {name: digest(raw) for name, raw in files.items()}
    changed = {k: [pins[k], v] for k, v in target.items() if v != pins[k]}
    if set(changed) != {'launcher.py', 'training.py', FIT}:
        raise ValueError('Expected only the FIT module and its two pins to change')
    for name, raw in files.items():
        compile(raw, name, 'exec')
    destination.mkdir()
    for name, raw in files.items():
        (destination / name).write_bytes(raw)
    return dict(prior=pins, target=target, changed=changed)
