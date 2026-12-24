"""Retained current configuration from the installed, owner-bound local MCP.

Running zone floors are account settings observed at a verified instant, NOT a
measurement for the chosen calendar day. No dated sensor value is invented.
Daily-source-history namespaces and rollback readers are unchanged.
"""
from datetime import datetime, timezone
from pathlib import Path
import json
import re
from zipfile import ZipFile

from . import daily_source_archive as archive, period_archive_retention as retention
from .local_mcp_refresh import RefreshJob, Outcome

TOOL='get_heart_rate_zones'
ARGS={'sport':'RUNNING'}
PATH='biometric-service/heartRateZones/v2'
FOLDER='overview-current-settings-v1'
PREFIX='overview-current-settings/'
FILE='running-hr-zones.json'
KIND='owner-bound-running-zones-config-v1'
MAX_BYTES=4096
# Current configuration changes much less often than daily observations. The
# existing scheduler checks eligibility every 600s; explicit Refresh uses its
# existing manual gate. Do not query these preferences on a page navigation.
INTERVAL=21600


def covered_exact(path, params):
    return path==PATH and params in (None,{})


def _bpm(value):
    return type(value) is int and 1<=value<=300


def _configuration(raw):
    """Preserve stock native fields, using the installed setter's BPM contract.

    The stock tool returns one original RUNNING config. Do not substitute
    DEFAULT, infer zone durations, percentages or a missing zone floor.
    """
    if not isinstance(raw,dict) or raw.get('sport')!='RUNNING':
        raise ValueError('Different HR zone sport')
    floors=[raw.get(f'zone{i}Floor') for i in range(1,6)]
    maximum=raw.get('maxHeartRateUsed')
    if (not _bpm(maximum) or not all(_bpm(x) for x in floors)
            or any(a>=b for a,b in zip(floors,floors[1:])) or floors[-1]>maximum):
        raise ValueError('Invalid native running HR zone floors')
    config={'sport':'RUNNING','maxHeartRateUsed':maximum,
            **{f'zone{i}Floor':floor for i,floor in enumerate(floors,1)}}
    for key in ('restingHeartRateUsed','lactateThresholdHeartRateUsed'):
        value=raw.get(key)
        if value is not None:
            if not _bpm(value) or value>maximum or key=='restingHeartRateUsed' and value>=maximum:
                raise ValueError('Invalid native HR zone threshold')
            config[key]=value
    method=raw.get('trainingMethod')
    if method is not None:
        if not isinstance(method,str) or not re.fullmatch(r'[A-Z][A-Z0-9_]{0,40}',method):
            raise ValueError('Invalid native HR zone method')
        config['trainingMethod']=method  # preserve exactly; no inferred method
    return config


def _scope(directory, db, owner):
    # A distinct non-dated namespace. Validate the same immutable private
    # binding, path and hash conventions without changing the daily schemas.
    if not isinstance(owner,tuple) or len(owner)!=2 or not all(
            isinstance(part,str) and re.fullmatch(r'[a-f0-9]{64}',part) for part in owner):
        raise ValueError('Invalid settings scope')
    directory=retention._plain(directory)
    if retention.checked_bound_scope(directory,db,{'account':owner[1]})!=owner:
        raise ValueError('Different source settings owner')
    return retention._plain(directory/FOLDER/owner[0]/owner[1])


def _validate(raw,owner):
    if (not isinstance(raw,dict) or set(raw)!={'kind','archive','account','requestedAt','observedAt','configuration'}
            or raw['kind']!=KIND or (raw['archive'],raw['account'])!=owner):
        raise ValueError('Invalid HR zone snapshot scope')
    started,fetched=archive._instant(raw['requestedAt']),archive._instant(raw['observedAt'])
    if started>fetched or fetched>datetime.now(timezone.utc):
        raise ValueError('Invalid HR zone configuration observation time')
    config=raw['configuration']
    if config is not None and _configuration(config)!=config:
        raise ValueError('Invalid retained HR zone config')
    return raw


def _pairs(items):
    result={}
    for key,value in items:
        if key in result:raise ValueError('Duplicate running settings field')
        result[key]=value
    return result


def _load(directory,db,owner):
    folder=_scope(directory,db,owner)
    try:raw=retention._get(folder/FILE,MAX_BYTES)
    except FileNotFoundError:return None
    data=_validate(json.loads(raw,object_pairs_hook=_pairs),owner)
    _scope(directory,db,owner)
    return data


def _encode(data):
    raw=json.dumps(data,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
    if len(raw)>MAX_BYTES:raise ValueError('HR zone configuration snapshot too large')
    return raw


def capture(core,mcp,raw,owner,marker,stamps,*,directory=None):
    """One already authorized transport response; writes only observed config."""
    if (owner is None or mcp.current_scope()!=owner or mcp.current_producer()!=owner
            or not mcp.marker_current(marker) or not isinstance(stamps,tuple) or len(stamps)!=2):
        raise ValueError('Missing HR zone producer')
    mcp._validate_explicit_owner(raw,owner)
    if raw=={'_studioConfirmedEmpty':True,'emptyTool':TOOL,'requestedSport':'RUNNING'}:
        config=None  # source-confirmed absence of sport override; no default fabricated
    else:
        config=_configuration(raw)
    record={'kind':KIND,'archive':owner[0],'account':owner[1],
            'requestedAt':archive._iso(archive._instant(stamps[0])),
            'observedAt':archive._iso(archive._instant(stamps[1])),
            'configuration':config}
    _validate(record,owner)
    directory=retention.root() if directory is None else Path(directory)
    with mcp.producer_lease(owner),retention._lock(directory):
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError('Retired HR zone producer')
        previous=_load(directory,core.ARCHIVE_PATH,owner)
        # Exact observation order, not transport completion order.
        if previous is not None and archive._instant(record['requestedAt'])<=archive._instant(previous['requestedAt']):
            return False
        folder=_scope(directory,core.ARCHIVE_PATH,owner)
        folder.mkdir(parents=True,exist_ok=True)
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError('Retired HR zone producer')
        archive._replace(retention._plain(folder/FILE),_encode(record))
    return True


def read_exact(core,path,params,owner,*,directory=None):
    if not covered_exact(path,params) or owner is None:return None
    directory=retention.root() if directory is None else Path(directory)
    snapshot=_load(directory,core.ARCHIVE_PATH,owner)
    if snapshot is None:return None
    config=snapshot['configuration']
    return {'ok':True,'data':[] if config is None else [config],
            '_fetchedAt':snapshot['observedAt'],'_noSourceRead':True,
            'freshness':'stale','partial':False,'currentSettingsOnly':True}


def make_job(core,mcp,scope):
    def run():
        if mcp.tools is None or TOOL not in mcp.tools:return Outcome('deferred')
        with mcp.refresh_permission():
            owner=scope()
            if owner is None:return Outcome('blocked')
            if mcp.current_producer()!=owner and mcp.probe_binding(day=str(core.iso_today())).get('state')!='verified':
                return Outcome('blocked')
            raw=mcp.read_bound(TOOL,dict(ARGS),owner)
            if raw is None:return Outcome('deferred')
            marker,stamps=mcp.marker(),mcp.stamps()
            if not mcp.marker_current(marker) or scope()!=owner:return Outcome('blocked')
            capture(core,mcp,raw,owner,marker,stamps)
            return Outcome('empty' if isinstance(raw,dict) and raw.get('_studioConfirmedEmpty') is True else 'received')
    return RefreshJob('running_hr_zones',INTERVAL,run,retry=1800)


def backup_entries(directory,db,owner):
    # Optional current config companion; only the checked same-owner record.
    with retention._lock(directory):
        snapshot=_load(directory,db,owner)
        return {} if snapshot is None else {PREFIX+FILE:_encode(snapshot)}


def restore(zippath,directory,db,owner):
    """Explicit offline same-account restore only, never overwrite a setting.

    Caller provisions the archive identity and obtains project restore approval.
    Old database fingerprint is rebound only after full envelope validation.
    """
    with retention._lock(directory),ZipFile(zippath) as z:
        names=[i for i in z.infolist() if i.filename.startswith(PREFIX)]
        if (len(names)!=1 or names[0].filename!=PREFIX+FILE or names[0].is_dir()
                or names[0].file_size>MAX_BYTES or names[0].compress_size>MAX_BYTES or names[0].flag_bits&1):
            raise ValueError('Invalid running settings backup')
        raw=z.read(names[0])
        if len(raw)>MAX_BYTES:raise ValueError('Running settings backup size')
        item=json.loads(raw,object_pairs_hook=_pairs)
        if (not isinstance(item,dict) or item.get('account')!=owner[1] or not isinstance(item.get('archive'),str)
                or not re.fullmatch(r'[a-f0-9]{64}',item['archive'])):
            raise ValueError('Different source settings account')
        _validate(item,(item['archive'],owner[1]))
        folder=_scope(directory,db,owner)
        leaf=retention._plain(folder/FILE)
        if leaf.exists():raise ValueError('Settings already present')
        item['archive']=owner[0]
        _validate(item,owner)
        folder.mkdir(parents=True,exist_ok=True)
        _scope(directory,db,owner)
        archive._replace(leaf,_encode(item))
