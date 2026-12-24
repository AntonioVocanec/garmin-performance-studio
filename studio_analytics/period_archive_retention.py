"""Passive retention: never contact a provider or import a last-known display value.
Only an explicitly provisioned private account+Studio binding may append. A single
existing background thread calls observe(); GETs never take the archive write lock.
Backups contain this verified pack only inside an existing private local backup.
"""
from contextlib import contextmanager
import hashlib, json, logging, os, re, threading
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from . import hill_dated_archive as hill, vo2_dated_archive as vo2

BIND='chart-account-binding-v1.json'
PREFIX='chart-history/'
from . import vo2_reported as reported
STORE=(hill,vo2)
MAX=2097152
_PROTECT=threading.RLock()
def root(): return vo2.private_destination().parent
def _names(): return [BIND,*[m.private_destination().name for m in STORE]]
def _owner(s):
    v=s.get('account') if isinstance(s,dict) else None
    return v if isinstance(v,str) and re.fullmatch('[a-f0-9]{64}',v) else None
def _ref(db):
    if not db or str(db)==':memory:':raise ValueError('Not a persistent Studio')
    return hashlib.sha256(os.path.normcase(str(Path(db).resolve())).encode()).hexdigest()
def _plain(p):
    p=Path(p)
    if p.is_symlink() or any(q.is_symlink() or (hasattr(q,'is_junction') and q.is_junction()) for q in (p,*p.parents)):
        raise ValueError('Unsafe archive location')
    return p
def _get(p,cap=MAX):
    p=_plain(p)
    with p.open('rb') as f:raw=f.read(cap+1)
    if len(raw)>cap:raise ValueError('Archive size limit')
    return raw
def _pin(raw, db=None):
    v=json.loads(raw)
    if not isinstance(v,dict) or set(v)!={'kind','account','archive'} or v['kind']!='dated-history-binding-v1' or not _owner(v) or not re.fullmatch('[a-f0-9]{64}',str(v['archive'])):
        raise ValueError('Invalid account binding')
    if db is not None and v['archive']!=_ref(db):raise ValueError('Different Studio database')
    return v
def _binding(db,owner):
    if not _owner({'account':owner}):raise ValueError('Missing source owner')
    return json.dumps(dict(kind='dated-history-binding-v1',account=owner,archive=_ref(db)),separators=(',',':')).encode()
@contextmanager
def _lock(directory):
    # Nonblocking interprocess lock. Contended capture retries on a normal future refresh.
    p=_plain(Path(directory)/(BIND+'.lock'))
    with _PROTECT:
        fd=os.open(p,os.O_RDWR|os.O_CREAT|getattr(os,'O_NOFOLLOW',0),0o600)
        try:
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(fd,msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
            yield
        finally:os.close(fd)
def stage_binding(directory,db,snapshot):
    """Explicit offline provisioning for verified existing same-account seed; never TOFU on HTTP."""
    folder=_plain(directory);owner=_owner(snapshot)
    # Anchor mandatory, never provision an owner from an empty/undated snapshot.
    if not owner or not hill.from_cached_hill(snapshot):raise ValueError('No dated owner evidence')
    with _lock(folder):
        dst=folder/BIND
        if dst.exists():
            if _pin(_get(dst,2048),db)['account']!=owner:raise ValueError('Binding already exists')
        else:
            with dst.open('xb') as f:
                f.write(_binding(db,owner));f.flush();os.fsync(f.fileno())
def checked_bound_scope(directory,db,snapshot):
    """Verified immutable scope; distinguish invalid binding from read failure."""
    pin=_pin(_get(Path(directory)/BIND,2048),db)
    if pin['account']!=_owner(snapshot):raise ValueError('Different source owner')
    return (pin['archive'],pin['account'])
def bound_scope(directory,db,snapshot):
    try:return checked_bound_scope(directory,db,snapshot)
    except (OSError,ValueError,TypeError):return None
def representation_scope(scope):
    """Opaque VO2 representation tag from a verified database+account only."""
    return hashlib.sha256(f'vo2-representation-v1:{scope[0]}:{scope[1]}'.encode()).hexdigest()
def account_ok(directory,db,snapshot):
    return bound_scope(directory,db,snapshot) is not None
def _capture_one(m,p,rows):
    # Only skip a conflicting *row*: it must not discard other genuine new days.
    with m._LOCK:
        old=m._load(p);pending=[];conflicts=0
        for row in rows:
            existing=old.get(row['date'])
            if existing is not None:
                trial={row['date']:existing}
                try: (hill._merge if m is hill else vo2._put)(trial,row)
                except ValueError:
                    conflicts+=1;continue
            pending.append(row)
        return {'state':'saved','added':m.store(p,pending),'conflicts':conflicts}
def observe(directory,db,snapshot,previous,*,today):
    folder=Path(directory)
    if (not account_ok(folder,db,snapshot) or _owner(previous)!=_owner(snapshot) or snapshot.get('end')!=str(today)
            or not isinstance(snapshot.get('issues'),list)):
        return {'state':'unbound'}
    with _lock(folder):
        out={}
        if not account_ok(folder,db,snapshot):return {'state':'unbound'}
        for key,m in [('hill',hill),('vo2',vo2)]:
            p=_plain(folder/m.private_destination().name)
            # Archive must exist; a damaged/missing deployment is not a blank year.
            if not isinstance(snapshot.get('datedSourceVerified'),dict) or snapshot['datedSourceVerified'].get(key) is not True:
                out[key]={'state':'unverified_source'};continue
            if not p.is_file():out[key]={'state':'not_provisioned'};continue
            try:out[key]=_capture_one(m,p,m.from_cached_hill(snapshot))
            except (OSError,ValueError,TypeError):out[key]={'state':'deferred'}
        return out
def retain_mcp_vo2(directory,db,payload,*,start,end,producer_scope,current_producer,today):
    """Call under the transport's generation lease. No implicit network, TOFU or user-supplied owner."""
    if vo2._date(end)>vo2._date(str(today)):raise ValueError('Future MCP window')
    folder=_plain(directory)
    with _lock(folder):
        def verified():
            pin=_pin(_get(folder/BIND,2048),db)
            if (pin['archive'],pin['account'])!=producer_scope or current_producer()!=producer_scope:
                raise ValueError('MCP producer or local owner changed')
        verified()
        if not _plain(folder/vo2.private_destination().name).is_file():
            raise ValueError('VO2 archive not provisioned')
        return reported.retain(_plain(folder/reported.FILE),producer_scope[1],reported.rows(payload,start,end),verified)

def backup_entries(db,directory=None):
    """Atomically read an allowlisted snapshot; skip a different Studio or absent opt-in."""
    folder=Path(directory) if directory is not None else root()
    if not (folder/BIND).is_file():return {}
    pin=_pin(_get(folder/BIND,2048))
    if pin['archive']!=_ref(db):return {}
    with _lock(folder):
        data={BIND:_get(folder/BIND,2048)}
        pin=_pin(data[BIND],db)
        for m in STORE:
            p=_plain(folder/m.private_destination().name)
            m._load(p);data[p.name]=_get(p)
        pack={PREFIX+n:v for n,v in data.items()}
        try:
            extra=_plain(folder/reported.FILE)
            if extra.is_file():
                reported.load(extra,pin['account']);pack[reported.BACKUP]=_get(extra)
        except (OSError,ValueError,TypeError):
            logging.getLogger(__name__).warning('MCP display archive unavailable for backup; preserved native chart history.')
        try:
            from . import mcp_training_archive as training
            pack.update(training.backup_entry_locked(folder,db,(pin['archive'],pin['account'])))
        except (OSError,ValueError,TypeError):
            logging.getLogger(__name__).warning('Optional dated MCP training archive unavailable; native pack preserved.')
        return pack
def restore_entries(zippath,directory,db,snapshot):
    """Explicit offline operation only. No overwrite; never use extractall; bind to a matching verified owner."""
    folder=_plain(directory);owner=_owner(snapshot)
    if not owner or not hill.from_cached_hill(snapshot):raise ValueError('No matching owner evidence')
    names=_names();folder.mkdir(parents=True,exist_ok=True)
    with ZipFile(zippath) as z, TemporaryDirectory(dir=folder) as tmp, _lock(folder):
        infos=[i for i in z.infolist() if i.filename.startswith(PREFIX)]
        if len(infos)!=len(names) or {i.filename for i in infos}!={PREFIX+n for n in names}:raise ValueError('Missing/duplicate/unexpected entries')
        stage=Path(tmp)
        extras=[i for i in z.infolist() if i.filename.startswith('mcp-chart-display/')]
        if extras:
            if [i.filename for i in extras]!=[reported.BACKUP]:raise ValueError('Invalid MCP display backup')
            names=[*names,reported.FILE]
        from . import mcp_training_archive as training
        training_extras=[i for i in z.infolist() if i.filename.startswith('mcp-training-history/')]
        if training_extras:
            if [i.filename for i in training_extras]!=[training.BACKUP]:raise ValueError('Invalid MCP training backup')
            names=[*names,training.FILE]
        for i in [*infos,*extras,*training_extras]:
            name=(reported.FILE if i.filename==reported.BACKUP else training.FILE if i.filename==training.BACKUP else i.filename[len(PREFIX):]);cap=2048 if name==BIND else MAX
            if (i.is_dir() or i.file_size>cap or i.compress_size>MAX or i.flag_bits & 1):raise ValueError('Unsafe backup entry')
            buf=z.read(i)
            if len(buf)>cap:raise ValueError('Backup size limit')
            (stage/name).write_bytes(buf)
        old_pin=_pin(_get(stage/BIND,2048))
        if old_pin['account']!=owner:raise ValueError('Different Garmin account')
        for m in STORE:m._load(stage/m.private_destination().name)
        if extras:reported.load(stage/reported.FILE,owner)
        if training_extras:
            p=stage/training.FILE
            p.write_bytes(training.restored_bytes(_get(p),(old_pin['archive'],owner),(_ref(db),owner)))
        (stage/BIND).write_bytes(_binding(db,owner))
        if any(_plain(folder/n).exists() for n in {*names,reported.FILE,training.FILE}):raise ValueError('Destination already initialized')
        added=[]
        try:
            for n in [*names[1:],BIND]: # binding last: no partial pack is usable
                os.link(stage/n,folder/n);added.append(n)
        except Exception:
            for n in added:(folder/n).unlink(missing_ok=True)
            raise
        return len(added)
