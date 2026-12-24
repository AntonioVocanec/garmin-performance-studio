"""One explicitly provisioned six-night sleep-debt repair, on Studio's own MCP worker.
No automatic provisioning, recurring history registry, browser dispatch or separate session.
"""
from contextlib import contextmanager
from datetime import date, timedelta
import json
import time
import sqlite3
from . import daily_source_archive as archive, daily_source_api as adapter
from . import period_archive_retention as retention
from .local_mcp_refresh import _state_lock, DISPATCH_GAP
from .native_performance_history import _unique
from .run_purpose import _save

NAME = 'mcp-sleep-debt-once-v1.json'
IDLE_MARGIN = 17 + DISPATCH_GAP  # existing MCP response bound plus ordinary dispatch gap
TOOL = 'get_sleep_data'
FIELDS = ('totalSeconds', 'sleepTargetMinutes', 'napSeconds')
STATES = {'admitted', 'received', 'partial', 'empty', 'skipped', 'uncertain'}


def days(anchor):
    return tuple(str(anchor-timedelta(days=i)) for i in range(1,7))


def load(path, owner, today):
    env=json.loads(retention._get(path,8192),object_pairs_hook=_unique)
    if not isinstance(env,dict) or set(env)!={'version','choices'} or type(env['version']) is not int or env['version']!=1:
        raise ValueError('Invalid sleep debt receipt')
    plan=env['choices']
    if (not isinstance(plan,dict) or set(plan)!={'owner','anchor','receipts'} or plan['owner']!=list(owner)
            or plan['anchor']!=str(today) or not isinstance(plan['receipts'],dict)
            or any(d not in days(today) or v not in STATES for d,v in plan['receipts'].items())):
        raise ValueError('Unapproved sleep debt dates or owner')
    return plan


def provision(core, owner, anchor):
    # Explicit, owner-bound local maintenance only; never called by the worker.
    if type(anchor) is not date or anchor!=core.iso_today():raise ValueError('Expired approved date window')
    folder=retention._plain(retention.root())
    if retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]})!=owner:
        raise ValueError('Invalid sleep debt owner')
    path=retention._plain(folder/NAME)
    with _state_lock(path):
        if path.exists():raise ValueError('Already provisioned')
        _save(path,{'owner':list(owner),'anchor':str(anchor),'receipts':{}})


def complete(fields):
    return all(k in fields for k in FIELDS[:2]) and fields['sleepTargetMinutes']['value']>0


@contextmanager
def recent_idle(core,mcp,history):
    """Exclusive optional sleep tail, not an activity reservation.

    The activity-only cadence is preserved by its own job. An explicitly
    approved sleep read is non-activity traffic, so its serial slot need not
    wait for all catalogue/detail obligations to drain. Never overlap native
    history or ignore its pending authentication/cooldown; the MCP provider
    guard and 17-second response bound also remain in force.
    """
    if history is None or not history.busy.acquire(False):
        yield False;return
    try:
        try:
            owner=mcp.current_producer()
            safe=bool(owner and owner==mcp.current_scope()
                and not core._cooldown('garmin:activity-service') and not core._cooldown('garmin-auth'))
        except (OSError,ValueError,TypeError,KeyError,AttributeError):
            safe=False
        yield safe is True
    finally:
        history.busy.release()



def ready(core,mcp):
    try:
        owner=mcp.current_scope()
        if owner is None or mcp.current_producer()!=owner:return False
        path=retention._plain(retention.root()/NAME)
        plan=load(path,owner,core.iso_today())
        r=plan['receipts']
        return len(r)<6 and not any(v in ('admitted','uncertain') for v in r.values())
    except (OSError,ValueError,TypeError,KeyError):return False


def run(core,mcp,history,deadline,*,monotonic=time.monotonic,gate=recent_idle):
    from .mcp_refresh_jobs import _daily_contract
    owner=mcp.current_scope()
    today=core.iso_today()
    folder=retention._plain(retention.root())
    path=retention._plain(folder/NAME)
    def safe():
        return (core.iso_today()==today and owner is not None and mcp.current_scope()==owner
                and mcp.current_producer()==owner and mcp.tools is not None and TOOL in mcp.tools
                and mcp.guard.blocked() is None and deadline-monotonic()>=IDLE_MARGIN)
    def stored(day):
        return archive.read_day(folder,core.ARCHIVE_PATH,owner,day=day,source='sleep',zone=core.LOCAL_TZ).get('mcp',{})
    try:
        if not safe() or not ready(core,mcp):return
        if retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]})!=owner:return
        with gate(core,mcp,history) as idle:
            if not idle or not safe():return
            with _state_lock(path):
                plan=load(path,owner,today); r=plan['receipts']
                if any(v in ('admitted','uncertain') for v in r.values()):return
                for day in days(today):
                    if day in r:continue
                    if complete(stored(day)):
                        r[day]='skipped';_save(path,plan);continue
                    if not safe():return
                    r[day]='admitted';_save(path,plan)
                    try:
                        if not safe():raise ValueError('Sleep debt deadline')
                        with mcp.refresh_permission():
                            raw=mcp.read_bound(TOOL,{'date':day},owner)
                        marker,stamps=mcp.marker(),mcp.stamps()
                        if (raw is None or not mcp.marker_current(marker) or not isinstance(stamps,tuple)
                                or len(stamps)!=2 or mcp.guard.blocked() is not None):
                            raise ValueError('Unverified sleep response')
                        _daily_contract(TOOL,day,raw,owner)
                        projected=adapter._projection(core,'sleep',raw['dailySleepDTO'],date.fromisoformat(day))
                        with mcp.producer_lease(owner):
                            if mcp.current_scope()!=owner or not mcp.marker_current(marker):raise ValueError('Retired owner')
                            existing=stored(day)
                            values={k:projected[k] for k in FIELDS if k in projected and k not in existing}
                            if values:
                                archive.save_day(folder,core.ARCHIVE_PATH,owner,day=day,source_date=day,source='sleep',
                                    producer='mcp',values=values,requested_at=stamps[0],fetched_at=stamps[1],zone=core.LOCAL_TZ)
                            persisted=stored(day)
                            if not mcp.marker_current(marker) or any(k not in persisted for k in values):raise ValueError('Missing receipt')
                            r[day]='received' if complete(persisted) else 'partial' if values else 'empty'
                    except Exception:
                        r[day]='uncertain'  # never replay a possibly sent request
                    _save(path,plan)
                    return  # at most one source admission per successful natural cycle
    except (OSError,ValueError,TypeError,KeyError,AttributeError,sqlite3.Error):
        return
