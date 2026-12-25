"""Bounded MCP refresh evidence; never a source-admission or owner authority.

The v1 scheduler ledger remains byte-schema compatible with rollback. This
separate, optional local sidecar stores only timestamps, allowlisted job
names, outcomes, and numeric counts. No source body, identifiers or GPS.
If unavailable/corrupt, evidence is unknown and the protected ledger still
controls the only worker.
"""
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
import json
from math import isfinite
import os
import tempfile

from .period_archive_retention import _plain

COVERAGE = frozenset({'current', 'provisional', 'partial', 'missing', 'confirmed_empty',
                      'unsupported', 'unknown', 'unchanged', 'stale'})
EVENTS = frozenset({'activity','sleep','weight','ecg'})
STATES = frozenset({'received','empty','deferred','blocked','failed','admitted','state_unavailable','idle','disabled','interrupted'})
MAX_BYTES = 192 * 1024
MAX_CYCLES = 8
MAX_KEYS = 32


def _instant(value):
    if value is None:return None
    if not isinstance(value,str) or len(value)>40:raise ValueError('Invalid evidence time')
    stamp=datetime.fromisoformat(value)
    if stamp.utcoffset() is None:raise ValueError('Unknown evidence timezone')
    return stamp.astimezone(timezone.utc).isoformat(timespec='microseconds')


def _date(value):
    if value is None:return None
    if type(value) is not str or len(value)!=10 or date.fromisoformat(value).isoformat()!=value:
        raise ValueError('Invalid evidence day')
    return value


def _integer(value):
    if value is None:return None
    if type(value) is not int or not 0<=value<2**53:raise ValueError('Invalid evidence count')
    return value


def _boolean(value):
    if value is not None and type(value) is not bool:raise ValueError('Invalid evidence flag')
    return value


def _oneof(value, values):
    if value is None:return None
    if type(value) is not str or value not in values:raise ValueError('Invalid evidence state')
    return value


def _epoch(value):
    if value is None:return None
    if type(value) not in (int,float) or not isfinite(value) or not 0<=value<2**53:
        raise ValueError('Invalid evidence clock')
    return value


@dataclass(frozen=True)
class Observation:
    """Evidence from an already verified local writer, not a provider request.

    `changed` compares actual retained measurements (not fetch timestamps).
    `coverage` describes the known completeness, not a successful transport.
    `source_day` and `measurement_at` must be explicitly supported by source.
    `fetched_at` is actual verified provider return, not local cache read.
    `records` is source-specific verified record count, not HTTP requests.
    `event` denotes a confirmed change, never merely opening a browser card.
    """
    changed: bool | None=None
    coverage: str='unknown'
    source_day: str | None=None
    measurement_at: str | None=None
    fetched_at: str | None=None
    records: int | None=None
    event: str | None=None

    def as_dict(self):
        return dict(changed=_boolean(self.changed), coverage=_oneof(self.coverage,COVERAGE) or 'unknown',
                    sourceDay=_date(self.source_day), measurementAt=_instant(self.measurement_at),
                    fetchedAt=_instant(self.fetched_at), records=_integer(self.records),event=_oneof(self.event,EVENTS))


# Whitelist every field even on read, so an arbitrary file cannot become a
# response/log of sensitive provider values. Sidecar is never admission input.
JOB_FIELDS = {
    'lastAttemptAt':_instant, 'lastSuccessfulJobAt':_instant,'lastSuccessfulFetchAt':_instant,
    'lastChangeAt':_instant,'measurementAt':_instant,'sourceDay':_date,
    'coverage':lambda x:_oneof(x,COVERAGE),'state':lambda x:_oneof(x,STATES),
    'nextAllowedAt':_epoch,'manualAfter':_epoch,'lastChanged':_boolean,
    'records':_integer,'durationMs':_integer,'waitMs':_integer,
    'reservedLogicalAttempts':_integer,'mcpToolCalls':_integer,'responseBytes':_integer,
}
TRACE_FIELDS = dict(state=lambda x:_oneof(x,STATES),changed=_boolean,
                    coverage=lambda x:_oneof(x,COVERAGE),durationMs=_integer,waitMs=_integer,
                    reservedLogicalAttempts=_integer,mcpToolCalls=_integer,responseBytes=_integer,records=_integer)
SUMMARY_FIELDS = dict(startedAt=_instant,finishedAt=_instant,durationMs=_integer,remainingSeconds=_integer,
                    manual=_boolean,complete=_boolean,registered=_integer,eligible=_integer,
                    skipped=_integer,oldestDueAt=_epoch,received=_integer,empty=_integer,deferred=_integer,
                    blocked=_integer,failed=_integer,unchanged=_integer,incomplete=_integer,
                    reservedLogicalAttempts=_integer,knownReservationJobs=_integer,mcpToolCalls=_integer,
                    responseBytes=_integer,externalHttpRequests=_integer,historyFound=_integer,historyFilled=_integer,
                    tailState=lambda x:_oneof(x,STATES),tailInvoked=_boolean,tailDurationMs=_integer,
                    tailReservedLogicalAttempts=_integer,tailMcpToolCalls=_integer,tailResponseBytes=_integer,
                    state=lambda x:_oneof(x,STATES))


def _filter(record, fields):
    if not isinstance(record,dict) or not set(record)<=fields.keys():raise ValueError('Invalid evidence fields')
    return {key:fields[key](value) for key,value in record.items()}


def _validated(raw, keys):
    if not isinstance(raw,dict) or set(raw)!={'schema','jobs','cycles'} or type(raw['schema']) is not int or raw['schema']!=1:
        raise ValueError('Invalid evidence schema')
    jobs, cycles=raw['jobs'],raw['cycles']
    if not isinstance(jobs,dict) or len(jobs)>MAX_KEYS or not isinstance(cycles,list) or len(cycles)>MAX_CYCLES:
        raise ValueError('Evidence bound')
    if not set(jobs)<=keys:raise ValueError('Unknown job')
    result={'schema':1,'jobs':{key:_filter(val,JOB_FIELDS) for key,val in jobs.items()},'cycles':[]}
    for cycle in cycles:
        if not isinstance(cycle,dict) or 'jobs' not in cycle:raise ValueError('Invalid cycle')
        ordered=cycle['jobs']; summary=_filter({k:v for k,v in cycle.items() if k!='jobs'},SUMMARY_FIELDS)
        if not isinstance(ordered,list) or len(ordered)>MAX_KEYS:raise ValueError('Too many cycle jobs')
        result_jobs=[]
        for row in ordered:
            if not isinstance(row,dict) or row.get('key') not in keys:raise ValueError('Unknown trace job')
            job=_filter({k:v for k,v in row.items() if k!='key'},TRACE_FIELDS)
            result_jobs.append(dict(key=row['key'],**job))
        summary['jobs']=result_jobs;result['cycles'].append(summary)
    return result


def load(path,keys):
    try:
        with _plain(path).open('rb') as stream: raw=stream.read(MAX_BYTES+1)
        if len(raw)>MAX_BYTES:raise ValueError('Evidence too large')
        return _validated(json.loads(raw),keys),True
    except FileNotFoundError:
        return {'schema':1,'jobs':{},'cycles':[]},True
    except (OSError,ValueError,TypeError,ArithmeticError,KeyError):
        return {'schema':1,'jobs':{},'cycles':[]},False


def save(path,state,keys):
    value=_validated(state,keys)
    raw=json.dumps(value,allow_nan=False,sort_keys=True,separators=(',',':')).encode()
    if len(raw)>MAX_BYTES:raise ValueError('Evidence too large')
    path=_plain(Path(path))
    fd,temp=tempfile.mkstemp(prefix=path.name+'.',suffix='.part',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as stream:
            stream.write(raw);stream.flush();os.fsync(stream.fileno())
        os.replace(temp,path)
    finally:Path(temp).unlink(missing_ok=True)


def utc_at(epoch):
    return datetime.fromtimestamp(epoch,timezone.utc).isoformat(timespec='microseconds')
