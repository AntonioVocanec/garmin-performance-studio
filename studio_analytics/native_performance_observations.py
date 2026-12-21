"""Opt-in local journal for observations already returned by Studio's existing native SDK read."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from hashlib import sha256
import hmac
import json
import logging
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from threading import Condition, Lock, Thread

from .native_performance_history import (
    PERIOD, SOURCE, TYPES, _unique, exact_day, measure, read_snapshot,
)

_LOG = logging.getLogger(__name__)
_SUFFIX = ".native-performance-observations.json"
_MAX = 262_144
_HEX = re.compile(r"[0-9a-f]{64}")
_IO = Lock()


@dataclass(frozen=True)
class Settings:
    sealed: Path
    checkout: Path
    key: bytes = field(repr=False)

    @property
    def journal(self):
        return self.sealed.with_suffix(_SUFFIX)


def _setting(core, name):
    return os.environ.get(name) or getattr(core, "ENV", {}).get(name)


def settings(core):
    if _setting(core, "GARMIN_STUDIO_NATIVE_PERFORMANCE_OBSERVE") != "1":
        return None
    sealed = _setting(core, "GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH")
    secret = _setting(core, "GARMIN_STUDIO_NATIVE_PERFORMANCE_BINDING_KEY")
    if not sealed or not isinstance(secret, str) or not _HEX.fullmatch(secret):
        raise ValueError("Missing or invalid native performance journal configuration")
    return Settings(Path(sealed), Path(core.ROOT), bytes.fromhex(secret))


def _digest(key, purpose, value):
    return hmac.digest(key, purpose + b"\x00" + value.encode("ascii"), "sha256").hex()


def binding(config, profile_id):
    # This profileId was already populated by the installed SDK's ordinary session setup.
    # Do NOT request a new profile or place the raw ID/secret in the journal, API or logs.
    if type(profile_id) is not int or not 1 <= profile_id <= 2**63 - 1:
        return None
    return _digest(config.key, b"garmin-native-profile-v1", str(profile_id))


def _local(path, checkout, *, outside):
    p = Path(path)
    if not p.is_absolute() or p.is_symlink():
        raise ValueError("Non-private native performance journal path")
    r, root = p.resolve(), Path(checkout).resolve()
    if (outside and r.is_relative_to(root)) or any(
        r.is_relative_to((root / part).resolve()) for part in ("dist", "public")
    ):
        raise ValueError("Non-private native performance journal path")
    return p


def _prepared(config):
    snapshot, digest = read_snapshot(str(config.sealed), checkout=config.checkout)
    if snapshot is None or digest is None:
        raise ValueError("A verified seed snapshot is required")
    return digest, _local(config.journal, config.checkout, outside=True)


def _decode(raw, config, seed_hash):
    o = json.loads(raw, object_pairs_hook=_unique)
    k = {"version","source","scope","seed","account","confirmation","through","metrics"}
    if (not isinstance(o,dict) or set(o)!=k or type(o["version"]) is not int or o["version"]!=1
            or o["source"]!=SOURCE or o["scope"]!="garmin-account" or o["seed"]!=seed_hash
            or not isinstance(o["account"],str) or not _HEX.fullmatch(o["account"])
            or not isinstance(o["confirmation"],str)):
        raise ValueError("Unrecognized native performance journal")
    proof = _digest(config.key,b"studio-native-binding-v1",seed_hash+o["account"])
    if not o["confirmation"].isascii() or not hmac.compare_digest(proof,o["confirmation"]):
        raise ValueError("Native performance journal account binding changed")
    through=exact_day(o["through"])
    if through is None or through <= date.min+timedelta(days=PERIOD):
        raise ValueError("Invalid native performance journal date")
    earliest=through-timedelta(days=PERIOD-1)
    groups=o["metrics"]
    if not isinstance(groups,dict) or set(groups)!=set(TYPES):
        raise ValueError("Invalid native performance journal types")
    for metric, days in groups.items():
        if not isinstance(days,dict) or len(days)>PERIOD:
            raise ValueError("Oversized native performance journal")
        for key, items in days.items():
            stamp=exact_day(key)
            if (stamp is None or not earliest<=stamp<=through or not isinstance(items,dict)
                    or not items or not set(items)<=TYPES[metric]):
                raise ValueError("Invalid native performance observation")
            for pair in items.values():
                if not isinstance(pair,list) or len(pair)!=2 or measure(pair[1]) is None:
                    raise ValueError("Invalid native performance observation")
                received=exact_day(pair[0])
                if received is None or not stamp<=received<=through:
                    raise ValueError("Invalid native performance observation date")
    return o


def _load(path, config, seed_hash):
    try:
        with path.open("rb") as f:
            raw=f.read(_MAX+1)
    except FileNotFoundError:
        return None
    if len(raw)>_MAX:
        raise ValueError("Oversized native performance journal")
    return _decode(raw,config,seed_hash)


def _write(path,state,*,replace):
    temp=None
    try:
        with NamedTemporaryFile(dir=path.parent,prefix=".native-performance-",suffix=".part",
                                delete=False,mode="w",encoding="utf-8") as file:
            temp=Path(file.name)
            json.dump(state,file,separators=(",",":"),sort_keys=True,allow_nan=False)
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
        if replace:
            os.replace(temp,path)
        else:
            # Atomically publish without overwriting an existing copy, even on a race.
            os.link(temp,path)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


def _commit(config, account, newest, rows):
    with _IO:
        stamp,path=_prepared(config)
        original=_load(path,config,stamp)
        if original and not hmac.compare_digest(account,original["account"]):
            raise ValueError("Native Garmin account changed")
        if original and exact_day(original["through"])>newest:
            # Never age a newer journal backwards if the host clock moves back.
            return
        earliest=(newest-timedelta(days=PERIOD-1)).isoformat()
        groups={metric:{on:dict(values) for on,values in (original["metrics"][metric] if original else {}).items()
                        if earliest<=on} for metric in TYPES}
        changed=False
        for (metric,on,field),(received,value) in rows.items():
            if on<earliest or received>newest.isoformat():
                continue
            fields=groups[metric].setdefault(on,{})
            prior=fields.get(field)
            # Update today's provisional observation. The first later confirmed observation
            # settles it, and subsequent reads cannot overwrite a settled native value.
            if prior is not None and (prior[0]>on or prior[0]>received):
                continue
            if prior!=[received,value]:
                fields[field]=[received,value]
                changed=True
        if not changed:
            return
        state={"version":1,"source":SOURCE,"scope":"garmin-account","seed":stamp,"account":account,
               "confirmation":_digest(config.key,b"studio-native-binding-v1",stamp+account),
               "through":newest.isoformat(),"metrics":groups}
        # Never discard the valid old bytes if validation or atomic publication fails.
        _decode(json.dumps(state),config,stamp)
        _write(path,state,replace=True)


_LIMIT=sum(len(allowed) for allowed in TYPES.values())*PERIOD


class Queue:
    """One bounded, coalescing worker, started only by already returned native observations."""
    def __init__(self):
        self.cv=Condition()
        self.pending={}
        self.owner=None
        self.newest=None
        self.running=False
        self.warned=False

    def submit(self,config,account,today,rows):
        if not rows:
            return False
        with self.cv:
            owner=(config,account)
            if self.owner not in (None,owner):
                return False
            self.owner=owner
            self.newest=max(self.newest or today,today)
            first=(self.newest-timedelta(days=PERIOD-1)).isoformat()
            self.pending={k:v for k,v in self.pending.items() if k[1]>=first}
            for k,value in rows.items():
                if k[1]<first or k not in self.pending and len(self.pending)>=_LIMIT:
                    continue
                old=self.pending.get(k)
                if old is None or (old[0]<=k[1] and value[0]>=old[0]):
                    self.pending[k]=value
            if self.running:
                return True
            self.running=True
            try:
                Thread(target=self._serve,daemon=True,name="native-performance-journal").start()
            except RuntimeError:
                self.running=False
                self.owner=None
                self.newest=None
                self.pending={}
                self.cv.notify_all()
                raise
            return True

    def _serve(self):
        while True:
            with self.cv:
                if not self.pending:
                    self.owner=None
                    self.newest=None
                    self.running=False
                    self.cv.notify_all()
                    return
                (config,account), newest, rows=self.owner,self.newest,self.pending
                self.pending={}
            try:
                _commit(config,account,newest,rows)
            except (OSError,ValueError,RuntimeError,TypeError):
                if not self.warned:
                    _LOG.warning("Native performance journal not updated; existing private observations kept.")
                    self.warned=True

    def wait_idle(self,timeout=2):
        """Validation/diagnostics only; the ingestion/read paths never wait for the worker."""
        with self.cv:
            return self.cv.wait_for(lambda:not self.running,timeout)


_QUEUE=Queue()


def accept_batch(target,today,endurance,tolerance):
    if type(target) is not date or type(today) is not date or not today-timedelta(days=PERIOD-1)<=target<=today:
        return {}
    after=max(target-timedelta(days=27),today-timedelta(days=PERIOD-1))
    rows={}
    for metric,group in (("endurance",endurance),("tolerance",tolerance)):
        for row in group:
            on=row.get("date")
            day=exact_day(on)
            if day is None or not after<=day<=target:
                continue
            for field in TYPES[metric]:
                value=measure(row.get(field))
                if value is not None:
                    rows[(metric,on,field)]=(today.isoformat(),value)
    return rows


def enqueue_received(core,profile_id,target,today,endurance,tolerance):
    """Call only from the successful Garmin fetch, never from a cached dashboard/HTTP history."""
    config=settings(core)
    account=binding(config,profile_id) if config else None
    if account is None:
        return False
    return _QUEUE.submit(config,account,today,accept_batch(target,today,endurance,tolerance))


def with_observations(core,snapshot,stamp,metric):
    """Read/merge passive data without creating files, fetching Garmin or mutating the seed."""
    if snapshot is None or stamp is None:
        return snapshot
    config=settings(core)
    if config is None:
        return snapshot
    path=_local(config.journal,config.checkout,outside=True)
    data=_load(path,config,stamp)
    if data is None or data["through"]>core.iso_today().isoformat():
        return snapshot
    current=getattr(getattr(core,"_garmin_connect_api",None),"profile_id",None)
    current_binding=binding(config,current)
    if current_binding is not None and not hmac.compare_digest(current_binding,data["account"]):
        return snapshot
    days=data["metrics"][metric]
    merged={on:{k:pair[1] for k,pair in fields.items()} for on,fields in days.items()}
    # The separately verified immutable import has priority; a normal cache cycle
    # never overwrites it. Both inputs bear their original exact calendar date.
    for on,fields in snapshot["metrics"][metric].items():
        merged[on]={**merged.get(on,{}),**fields}
    return {**snapshot,"metrics":{**snapshot["metrics"],metric:merged},
            "through":max([snapshot["through"],*days])}


def backup(core,destination):
    config=settings(core)
    if config is None:
        return None
    with _IO:
        stamp,path=_prepared(config)
        state=_load(path,config,stamp)
        if state is None:
            return None
        companion=_local(Path(destination).with_suffix(_SUFFIX),config.checkout,outside=False)
        _write(companion,state,replace=False)
        return companion


def restore(core,companion,*,profile_id):
    """Offline only, writes exclusively to an empty destination for the same key/account/seed."""
    config=settings(core)
    wanted=binding(config,profile_id) if config else None
    if wanted is None:
        raise ValueError("Native performance restore needs the same verified account")
    with _IO:
        stamp,path=_prepared(config)
        state=_load(_local(companion,config.checkout,outside=False),config,stamp)
        if state is None or not hmac.compare_digest(state["account"],wanted):
            raise ValueError("Native performance backup account mismatch or missing")
        _write(path,state,replace=False)
        return path

