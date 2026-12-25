"""Build the MCP-13 overlay in a new staging directory, never in the installation.
Only the existing pinned Studio companion is accepted. No Garmin login, network,
SDK upgrade, configuration copy, source calls or token access. The resulting
files are switched by the official sealed production publisher only.
"""
from hashlib import sha256
from pathlib import Path
import argparse
import json

PINS = {
    'launcher.py':'d50347ba4a0aca88b3f6fce7e8252e27139c9c7227deed38c431b2ba13c65645',
    'training.py':'b9e80ee1db8a19a3afdf266bd110831017c7a3749cde13a37b942254fbeddde4',
    'mcp_activity_gear_companion_contract.py':'f857b42cef7e13ad2e38a086a1c05b4073f74c247b3e42f5e49c956e9585827f',
    'mcp_economy_companion_contract.py':'79799ba8d1c81268dc3a9e91bc843182fb4a461f4180f1db699f20cf5319c497',
    'mcp_endurance_companion_contract.py':'e2465d7553d545b9ff2ea414b9f018b1a7ee1f8e05d1cf2becae3dbde7efb980',
    'mcp_health_companion_contract.py':'5d8d7f07b4e2c1e6e47599e6c5213b6f1d35365bc5b10df535a6cfcd03ee4e5e',
    'mcp_training_contract.py':'635c27f4e35fb9506f2d9cdcfdaff6b93faae87b5754d5031cd567c31cd8eaaf',
}
HEALTH='mcp_health_companion_contract.py'
NEW={'mcp_activity_fit_companion_contract.py':'_studio_fit_contract',
     'mcp_profile_companion_contract.py':'_studio_profile_contract'}


def digest(raw):return sha256(raw).hexdigest()


def checked_file(path):
    if not path.is_file() or any(p.is_symlink() or p.is_junction() for p in (path,*path.parents)):
        raise ValueError('Unsafe companion file')
    return path.read_bytes()


def once(raw,needle,replacement):
    if raw.count(needle)!=1:raise ValueError('Unrecognized pinned overlay insertion point')
    return raw.replace(needle,replacement)


def build(installed, repository, destination):
    installed=Path(installed).resolve();repository=Path(repository).resolve();destination=Path(destination).resolve()
    if destination.exists() or destination==installed or destination.is_relative_to(installed):
        raise ValueError('Use a new private staging directory outside installation')
    original={name:checked_file(installed/name) for name in PINS}
    if any(digest(raw)!=PINS[name] for name,raw in original.items()):raise ValueError('Unknown existing MCP overlay')
    versions={**original}
    for name in (HEALTH,*NEW):
        versions[name]=checked_file(repository/'studio_analytics'/name)
    training=original['training.py'];launcher=original['launcher.py']
    health_pin=PINS[HEALTH].encode();health_new=digest(versions[HEALTH]).encode()
    training=once(training,health_pin,health_new);launcher=once(launcher,health_pin,health_new)
    marker=b'    _studio_gear_contract["register_tools"](app,garmin_client,capability_type=Garmin)'
    extra=b'';pins=b''
    for name,var in NEW.items():
        pin=digest(versions[name]);extra+=f'\n    {var}=_checked_sidecar("{name}","{pin}")\n    {var}["register_tools"](app,garmin_client,capability_type=Garmin)'.encode()
        pins+=f", ('{name}', '{pin}')".encode()
    training=once(training,marker,marker+extra)
    gear_pin=PINS['mcp_activity_gear_companion_contract.py']
    last=f"('mcp_activity_gear_companion_contract.py', '{gear_pin}')".encode()
    launcher=once(launcher,last,last+pins)
    launcher=once(launcher,PINS['training.py'].encode(),digest(training).encode())
    versions.update({'training.py':training,'launcher.py':launcher})
    # Compile before any output; no imports or auth.
    for name,raw in versions.items():compile(raw,name,'exec')
    destination.mkdir(parents=False,exist_ok=False)
    for name,raw in versions.items():(destination/name).write_bytes(raw)
    return {'prior':PINS,'target':{name:digest(raw) for name,raw in versions.items()},
            'changed':{name:[PINS.get(name),digest(raw)] for name,raw in versions.items() if PINS.get(name)!=digest(raw)}}


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--installed',required=True,type=Path);p.add_argument('--repository',required=True,type=Path);p.add_argument('--destination',required=True,type=Path);a=p.parse_args()
    print(json.dumps(build(a.installed,a.repository,a.destination),sort_keys=True,indent=2))

if __name__=='__main__':main()
