"""Read-only existing Garmin MCP source and durable refusal barrier.

The stock SDK may renew or retry internally; this module counts logical MCP
calls only. It never retries or switches providers after an uncertain or rejected
submitted call. Persistent metadata contains no credentials nor measurements.
"""
from __future__ import annotations

import asyncio
from concurrent.futures import CancelledError
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import date,datetime,timezone
from hashlib import sha256
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
import tempfile
from threading import Event,Lock,RLock,local
import time

from garmin_reads import UNBOUNDED_HOLD
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

logger = logging.getLogger(__name__)
GUARD_NAME = 'garmin-mcp-source-guard.json'
_PHASES = {'clear','pending','rate_limited','authentication','uncertain','fault'}
_RATE = re.compile(r'\b429\b|too many requests|\brate limit(?:ed| hit)?\b',re.I)
_AUTH = re.compile(r'\b401\b|authentication (?:failed|unavailable)|\bunauthorized\b|\bMFA\b',re.I)
_DENIED = re.compile(r'\b403\b|\bforbidden\b',re.I)
_TIMEOUT = re.compile(r'\btimeout\b|timed? out|did not return|abandoned',re.I)
_HASH = re.compile(r'[a-f0-9]{64}\Z')
_NUMERIC_PROFILE = re.compile(r'[1-9][0-9]{0,19}\Z')
EXTENDED_READ_TOOLS=frozenset(('get_studio_running_economy_daily','get_studio_dated_spo2_raw','get_studio_dated_hrv_raw','get_studio_dated_hydration_raw','get_studio_ecg_list','get_studio_ecg_detail','get_studio_endurance_daily','get_studio_activity_gear_rich',
    'get_studio_activity_fit_page','get_studio_gear_inventory_page','get_studio_personal_records',
    'get_studio_gps_catalogue','get_studio_activity_gps',
    'get_studio_fitness_age_detail','get_studio_fitness_age_daily','get_studio_health_status_range','get_studio_race_predictions_daily'))
READ_TOOLS=frozenset((
    'get_user_profile','get_device_last_used','get_sleep_data','get_heart_rates','get_daily_steps','get_stress_data',
    'get_activity_exercise_sets','get_activity_fit_messages','get_activity','get_activity_splits','get_activity_typed_splits',
    'get_activity_gear','get_activities','get_user_summary','get_stats_range','get_spo2_data','get_vo2max_trend',
    'get_weigh_ins','get_hill_score','get_training_readiness','get_running_tolerance_trend',
    'get_heart_rate_zones','get_endurance_score',
    'get_userprofile_settings','get_race_predictions','get_body_composition',
    'get_studio_dated_load_ratio',
)) | EXTENDED_READ_TOOLS

class SourceBlocked(Exception):
    """Current request must not be sent to a different provider."""
    status=503
    retry_after=None
    def __init__(self,status=503,reason='unavailable',retry_after=None):
        super().__init__('Garminov izvor trenutno nije dostupan.')
        self.status=status
        self.reason=reason
        self.retry_after=retry_after

class SourceLimited(SourceBlocked):
    def __init__(self,retry_after=UNBOUNDED_HOLD):
        super().__init__(429,'limited',retry_after)

def _plain(path):
    if any(p.is_symlink() or (hasattr(p,'is_junction') and p.is_junction()) for p in (path,*path.parents)):
        raise ValueError('Unsafe source guard path')
    return path

class Reservation:
    def __init__(self):self.cancelled=Event()

class ProviderGuard:
    """Single Studio process; durable before dispatch, fail closed on ambiguous outcome."""
    def __init__(self,path=None):
        self.lock=RLock()
        self.path=Path(path) if path is not None else None
        self.phase='clear'
        self.reserved_attempts=0
        self.active=None
        if self.path is not None:
            try:
                p=_plain(self.path)
                with p.open('rb') as f:raw=f.read(4097)
                if len(raw)>4096:raise ValueError('guard size')
                data=json.loads(raw)
                if (not isinstance(data,dict) or not {'version','phase'}<=set(data)<={'version','phase','reservedLogicalAttempts'} or type(data['version']) is not int
                        or data['version']!=1 or data['phase'] not in _PHASES
                        or type(data.get('reservedLogicalAttempts',0)) is not int or not 0<=data.get('reservedLogicalAttempts',0)<2**53):
                    raise ValueError('guard schema')
                self.phase=data['phase']
                self.reserved_attempts=data.get('reservedLogicalAttempts',0)
            except FileNotFoundError:
                pass # First installation. Restore procedure must retain the current guard.
            except (OSError,ValueError,TypeError):
                self.phase='fault'

    def _save(self,phase):
        count=self.reserved_attempts+(1 if phase=='pending' else 0)
        if count>=2**53:raise ValueError('guard counter')
        # Caller holds lock. Never mutate the authoritative phase to clear until
        # bytes are saved atomically. Failed completion leaves pending on disk.
        if self.path is not None:
            p=_plain(self.path)
            p.parent.mkdir(parents=False,exist_ok=True)
            _plain(p)
            temp=None
            try:
                with tempfile.NamedTemporaryFile(dir=p.parent,prefix='mcp-hold-',suffix='.tmp',delete=False) as out:
                    temp=Path(out.name)
                    out.write(json.dumps({'version':1,'phase':phase,'reservedLogicalAttempts':count},separators=(',',':')).encode())
                    out.flush()
                    os.fsync(out.fileno())
                # Windows readers can briefly deny replacement. Retry only the
                # atomic rename of the same fsynced bytes, never the request.
                for delay in (.02, .05, .1, None):
                    try:
                        os.replace(temp,p)
                        break
                    except OSError as exc:
                        if delay is None or os.name!='nt' or getattr(exc,'winerror',None) not in (5,32,33):
                            raise
                        time.sleep(delay)
            finally:
                if temp is not None:
                    temp.unlink(missing_ok=True)
        self.phase=phase
        self.reserved_attempts=count

    def check(self):
        with self.lock:
            if self.phase=='clear':return
            if self.phase=='rate_limited':raise SourceLimited()
            if self.phase=='authentication':raise SourceBlocked(401,'authentication')
            if self.phase=='pending' and self.active:raise SourceBlocked(503,'busy')
            raise SourceBlocked(503,'uncertain')

    def blocked(self):
        try:self.check()
        except SourceBlocked as e:return e
        return None

    def begin(self,reservation):
        with self.lock:
            if reservation.cancelled.is_set():raise SourceBlocked(503,'cancelled')
            self.check()
            try:self._save('pending')
            except (OSError,ValueError,TypeError):
                self.phase='fault'
                raise SourceBlocked(503,'storage') from None
            self.active=reservation

    def finish(self,reservation,phase):
        with self.lock:
            if self.active is not reservation or self.phase!='pending':
                raise SourceBlocked(503,'uncertain')
            self.active=None
            try:self._save(phase)
            except (OSError,ValueError,TypeError):
                self.phase='uncertain'
                raise SourceBlocked(503,'storage') from None

    def abandon(self,reservation):
        """A lost waiter cannot later clear the reservation even if the SDK returns."""
        with self.lock:
            if self.active is reservation and self.phase=='pending':
                self.active=None
                try:self._save('uncertain')
                except (OSError,ValueError,TypeError):self.phase='uncertain'

def _unique_pairs(pairs):
    out={}
    for key,value in pairs:
        if key in out:raise ValueError('duplicate key')
        out[key]=value
    return out

def _bad_constant(value):raise ValueError('nonfinite JSON')

def _phase(error):
    if error.status==429:return 'rate_limited'
    if error.status in (401,403):return 'authentication'
    return 'uncertain'

def _error(text):
    if _RATE.search(text):return SourceLimited()
    if _DENIED.search(text):return SourceBlocked(403,'authentication')
    if _AUTH.search(text):return SourceBlocked(401,'authentication')
    if _TIMEOUT.search(text):return SourceBlocked(504,'uncertain')
    # No proof of a safe empty result; do not make a follow-up source attempt.
    return SourceBlocked(502,'uncertain')

# Verified on the pinned installed MCP 8358db9 and SDK 0.3.2. These exact
# successful empty branches occur after a GET for the requested ID; exceptions
# always use a different "Error retrieving ..." branch. This is not a generic
# parser for empty/error messages, a synthetic provider activityId, or a retry.
def _confirmed_empty(tool, arguments, raw, *, bound, is_error):
    messages={'get_activity_splits':'No splits found for activity with ID ',
              'get_activity_typed_splits':'No typed splits found for activity with ID ',
              'get_activity_gear':'No gear data found for activity with ID ',
              'get_activity_exercise_sets':'No exercise sets found for activity with ID '}
    if not bound or is_error is not False or not isinstance(arguments,dict):return None
    date_messages={'get_spo2_data':'No SpO2 data found for ',
                   'get_training_readiness':'No training readiness data found for '}
    # Exact non-error responses from the installed MCP. No denial, failed
    # dispatch or free-form message can be interpreted as absence.
    empty_profile = {'get_userprofile_settings':'No user profile settings found.',
                     'get_device_last_used':'No last used device found.',
                     'get_race_predictions':'No race predictions found.'}
    if tool in empty_profile and arguments=={} and raw==empty_profile[tool]:
        return {'_studioConfirmedEmpty':True,'emptyTool':tool}
    if tool=='get_body_composition':
        start,end=arguments.get('start_date'),arguments.get('end_date')
        if set(arguments)!={'start_date','end_date'} or not isinstance(start,str) or not isinstance(end,str):return None
        try:
            first,last=date.fromisoformat(start),date.fromisoformat(end)
            if str(first)!=start or str(last)!=end or not 1<=(last-first).days+1<=365:return None
        except ValueError:return None
        if raw!=f'No body composition data found between {start} and {end}':return None
        return {'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedStart':start,'requestedEnd':end}
    if tool=='get_heart_rate_zones':
        if (arguments!={'sport':'RUNNING'} or raw!='No configured heart-rate zones found for sport RUNNING.'):
            return None
        return {'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedSport':'RUNNING'}
    if tool=='get_running_tolerance_trend':
        start,end=arguments.get('start_date'),arguments.get('end_date')
        if (set(arguments)!={'start_date','end_date','aggregation'} or arguments['aggregation']!='daily'
                or not isinstance(start,str) or not isinstance(end,str)):return None
        try:
            first,last=date.fromisoformat(start),date.fromisoformat(end)
            if str(first)!=start or str(last)!=end or not 1<=(last-first).days+1<=3:return None
        except ValueError:return None
        if raw!=f'No running tolerance data found between {start} and {end}.':return None
        return {'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedStart':start,'requestedEnd':end}
    if tool=='get_weigh_ins':
        start,end=arguments.get('start_date'),arguments.get('end_date')
        if set(arguments)!={'start_date','end_date'} or not isinstance(start,str) or not isinstance(end,str):return None
        try:
            first,last=date.fromisoformat(start),date.fromisoformat(end)
            if str(first)!=start or str(last)!=end or not 1<=(last-first).days+1<=14:return None
        except ValueError:return None
        if raw!=f'No weight measurements found between {start} and {end}.':return None
        return {'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedStart':start,'requestedEnd':end}
    if tool in date_messages:
        day=arguments.get('date')
        if set(arguments)!={'date'} or not isinstance(day,str):return None
        try:
            if str(date.fromisoformat(day))!=day or raw!=date_messages[tool]+day:return None
        except ValueError:return None
        return {'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedDate':day}
    if tool=='get_activity_fit_messages':
        from studio_analytics.mcp_activity_details import fit_args
        aid=arguments.get('activity_id')
        if (type(aid) is not str or not re.fullmatch(r'[1-9][0-9]{0,19}',aid) or arguments!=fit_args(aid)
                or raw!=f'No FIT data returned for activity {aid}'):return None
        return {'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedActivityId':aid}
    prefix=messages.get(tool)
    if prefix is None or set(arguments)!={'activity_id'}:return None
    aid=arguments['activity_id']
    if type(aid) not in (str,int) or not re.fullmatch(r'[1-9][0-9]{0,19}',str(aid)) or raw!=prefix+str(aid):
        return None
    return {'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedActivityId':str(aid)}

def _scope(value):
    return value if isinstance(value,tuple) and len(value)==2 and all(isinstance(x,str) and _HASH.fullmatch(x) for x in value) else None

class GarminMcp:
    def __init__(self):
        self.session = None
        self.loop = None
        self.retry_after = 0.0  # compatibility; no new arbitrary retry timers
        self.reconnect = None
        self.ratio_generation = 0
        self.ratio_capability = False
        self.training_capability = False
        self.tools = None
        self.guard=ProviderGuard()
        self._lock=RLock()
        self._profile_lock=Lock()
        self._expected=None
        self._owner=None
        self._unsupported_generation=None
        self._contract_faults=set()
        self._profile_requests=0
        self._summary_binding_requests=0
        self._transport_stats={}  # finite, allowlisted tool names only; never payloads
        self._profile_attempted_generation=None
        self._summary_attempted_generation=None
        self._binding_summary=None
        self._profile_fields={}
        self._profile_match=None
        self._rating_bands=None
        self.local_only=False
        self._local_loader=None
        self._local_covered=None
        self._local_writer=None
        self._refresh_permission=ContextVar('garmin_refresh_permission',default=False)
        self._local=local()

    def configure(self,path,expected_scope=None,*,local_only=False,local_loader=None,local_writer=None,local_covered=None):
        # Called before any live worker starts; never clear a shared guard by
        # configuring it again in the middle of an operation.
        with self._lock:
            if self.session is not None or self.guard.active:raise ValueError('MCP already active')
            self.guard=ProviderGuard(path)
            self.local_only=bool(local_only)
            self._local_loader=local_loader
            self._local_covered=local_covered
            self._local_writer=local_writer
            self._expected=expected_scope
            self._owner=None
            self._unsupported_generation=None
            self._contract_faults.clear()
            self._profile_fields={}
            self._profile_match=None
            self._rating_bands=None
            self._profile_attempted_generation=None
            self._summary_attempted_generation=None
            self._binding_summary=None

    def detach_archive(self):
        # The ASGI lifespan owns its archive callbacks. Do not retain an old
        # DB/account in another app lifespan or discard an active refusal guard.
        with self._lock:
            if self.session is None and not self.guard.active:
                self._expected=self._local_loader=self._local_writer=self._local_covered=None
                self._rating_bands=None
                self.local_only=False

    def current_scope(self):
        if self._expected is None:return None
        try:return _scope(self._expected())
        except (OSError,ValueError,TypeError,AttributeError):return None

    def current_producer(self):
        with self._lock:
            owner=self._owner
            if owner and self.session is owner[0] and self.ratio_generation==owner[1] and self.current_scope()==owner[2]:
                return owner[2]
            return None

    @contextmanager
    def producer_lease(self,scope):
        """For future local writers; retain the session-generation fence through commit."""
        with self._lock:
            if self.current_producer()!=scope or scope is None:raise SourceBlocked(403,'identity')
            yield

    def clear_marker(self):
        self._local.marker=None
        self._local.stamps=None

    def marker(self):
        return getattr(self._local,'marker',None)

    def stamps(self):return getattr(self._local,'stamps',None)

    def marker_current(self,marker):
        with self._lock:
            return isinstance(marker,tuple) and len(marker)==2 and marker[0]==self.ratio_generation and marker[1]==self.current_producer() and marker[1] is not None

    @contextmanager
    def refresh_permission(self):
        # Only the coordinated server refresh owner enters this context.
        # Passive page/route reads do not gain permission from force_refresh.
        token=self._refresh_permission.set(True)
        try:yield
        finally:self._refresh_permission.reset(token)

    def passive_only(self):
        return self.local_only and not self._refresh_permission.get()

    def local_snapshot(self,path,params):
        # The immutable stored DB/account pin suffices for previously verified
        # local observations, even if MCP is disconnected after restart.
        scope=self.current_scope()
        if scope is None or self._local_loader is None:return None
        try:value=self._local_loader(path,params,scope)
        except (OSError,ValueError,TypeError,sqlite3.Error):return None
        if self.current_scope()!=scope or not isinstance(value,dict) or not value.get('ok'):
            return None
        return {**value,'_noSourceRead':True}

    def passive_snapshot(self,path,params):
        # Selective rollout: a confirmed stored DTO is always locally readable.
        # Explicitly registered/covered slots remain local when their particular
        # day is missing or their persisted record is damaged. Uncovered routes
        # retain old behavior until their own scheduler/persistence is proved.
        if self._refresh_permission.get():return False,None
        if not self.local_only and self._local_loader is None and self._local_covered is None:
            return False,None
        covered=self.local_only
        if not covered and self._local_covered is not None:
            try:covered=self._local_covered(path,params) is True
            except (OSError,ValueError,TypeError,sqlite3.Error):covered=True
        persisted=self.local_snapshot(path,params)
        return covered or persisted is not None,persisted

    def capture_local(self,path,params,data,marker,stamps):
        if self._local_writer is None:return True
        if not self.marker_current(marker) or not isinstance(stamps,tuple) or len(stamps)!=2:
            return False
        with self.producer_lease(marker[1]):
            if not self.marker_current(marker):return False
            result=self._local_writer(path,params,data,'mcp',marker[1],stamps[0],stamps[1])
            return result is not False and self.marker_current(marker)

    def check_provider(self):
        if self.passive_only():raise SourceBlocked(503,'local_only')
        self.guard.check()

    async def serve(self, executable: str, tokens: str, *, load_ratio=False, companion=None, refresh=None):
        self.loop = asyncio.get_running_loop()
        allow=READ_TOOLS if load_ratio else READ_TOOLS-{"get_studio_dated_load_ratio"}
        extended=load_ratio and companion and len(companion)==3 and companion[2]=='studio-mcp-direct-v1'
        if not extended:allow=allow-EXTENDED_READ_TOOLS
        allowed=",".join(sorted(allow))
        command, args = (companion[0], ["-I", "-B", companion[1]]) if companion else (executable, [])
        params = StdioServerParameters(command=command, args=args, env={
            "GARMINTOKENS": tokens,
            "GARMIN_ENABLED_TOOLS": allowed,
        })
        while True:
            # Do not recreate a provider process to evade an unresolved refusal.
            if self.guard.blocked():
                await asyncio.sleep(60)
                continue
            try:
                with open(os.devnull, "w") as discarded:
                    async with stdio_client(params, errlog=discarded) as streams:
                        async with ClientSession(*streams) as session:
                            async with asyncio.timeout(15):
                                await session.initialize()
                            names=None;ratio=False;training=False
                            try:
                                async with asyncio.timeout(3):
                                    advertised = await session.list_tools()
                                names={tool.name for tool in advertised.tools}
                                if load_ratio:
                                    from studio_analytics.load_ratio_history import CATALOG
                                    ratio=any(tool.name=="get_studio_dated_load_ratio" and CATALOG in (tool.description or "") for tool in advertised.tools)
                                    training=bool(extended and ratio and any(tool.name=="get_studio_dated_load_ratio" and "studio-dated-training-v1" in (tool.description or "") for tool in advertised.tools))
                            except Exception:
                                # An unconfirmed catalogue does not authorize dispatch.
                                names=set()
                            with self._lock:
                                self.reconnect = asyncio.Event()
                                self.ratio_generation += 1
                                self.session = session
                                self.tools=names
                                self.ratio_capability=ratio
                                self.training_capability=training
                                self._owner=None
                                self._unsupported_generation=None
                                self._contract_faults.clear()
                                self._profile_fields={}
                                self._profile_match=None
                                self._profile_attempted_generation=None
                                self._summary_attempted_generation=None
                                self._binding_summary=None
                            try:
                                if refresh is None:await self.reconnect.wait()
                                else:await refresh.serve_until(self.reconnect)
                            finally:
                                with self._lock:
                                    self.session = None
                                    self.reconnect = None
                                    self.ratio_capability = False
                                    self.training_capability = False
                                    self.tools=None
                                    self._owner=None
                                    self._unsupported_generation=None
            except Exception:
                logger.warning("Garmin MCP process unavailable.")
            await asyncio.sleep(60)

    def _snapshot(self,tool):
        self.check_provider()
        with self._lock:
            if self.session is None or self.loop is None or time.monotonic()<self.retry_after:
                return None # proven pre-dispatch unavailability
            if tool not in READ_TOOLS or self.tools is not None and tool not in self.tools:return None
            if tool in self._contract_faults:raise SourceBlocked(422,'contract')
            return self.session,self.ratio_generation

    def block_contract(self,tool):
        with self._lock:
            self._contract_faults.add(tool)

    def _current(self,snapshot):
        with self._lock:
            return self.session is snapshot[0] and self.ratio_generation==snapshot[1]

    async def _invoke(self,tool,arguments,snapshot,reservation,validate,binding_summary=False):
        if not self._current(snapshot):
            raise SourceBlocked(503,'generation')
        self.guard.begin(reservation)
        started=time.monotonic();response_bytes=None;received=False
        try:
            from studio_diagnostics import observe
            observe("outbound MCP tool")
            async with asyncio.timeout(15):
                if tool=="get_user_profile":
                    with self._lock:self._profile_requests+=1
                elif binding_summary:
                    with self._lock:self._summary_binding_requests+=1
                result=await snapshot[0].call_tool(tool,arguments)
            content=getattr(result,'content',None)
            if not isinstance(content,list) or len(content)!=1:
                raise SourceBlocked(502,'uncertain')
            raw=getattr(content[0],'text',None)
            if not isinstance(raw,str) or len(raw)>2_000_000:raise SourceBlocked(502,'uncertain')
            response_bytes=len(raw.encode('utf-8'))
            empty=_confirmed_empty(tool,arguments,raw,bound=validate is not None,
                                  is_error=getattr(result,'isError',None))
            if empty is not None:
                structured=getattr(result,'structuredContent',None)
                if structured is not None and structured!={'result':raw}:raise SourceBlocked(502,'uncertain')
                data=empty
            else:
                if getattr(result,'isError',False) or not raw.lstrip().startswith(('{','[')):
                    raise _error(raw)
                try:data=json.loads(raw,object_pairs_hook=_unique_pairs,parse_constant=_bad_constant)
                except (ValueError,TypeError,RecursionError):raise SourceBlocked(502,'uncertain') from None
                if isinstance(data,dict) and '_studioConfirmedEmpty' in data:raise SourceBlocked(502,'uncertain')
            if isinstance(data,dict):
                status=data.get('statusCode',data.get('status_code'))
                error=data.get('error')
                if status in (401,403,429):
                    raise _error(str(status))
                if error or data.get('ok') is False or data.get('status') in ('error','failed','rate_limited'):
                    # Do not echo arbitrary JSON or any private fields.
                    raise _error(error if isinstance(error,str) else 'unknown')
                # Some stock MCP trend tools catch individual endpoint errors
                # and still return success JSON. A partial response after any
                # such error cannot authorize more provider calls. Inspect
                # error fields without logging the response or private data.
                if 'request_errors' in data:
                    errors=data['request_errors']
                    if not isinstance(errors,list):raise SourceBlocked(502,'uncertain')
                    if errors:
                        details=[]
                        for item in errors:
                            if isinstance(item,str):details.append(item)
                            elif isinstance(item,dict):
                                details.extend(str(item[k]) for k in ('error','message','statusCode','status_code','status')
                                               if k in item and type(item[k]) in (str,int))
                        classified=[_error(value) for value in details]
                        for status in (429,403,401):
                            match=next((failure for failure in classified if failure.status==status),None)
                            if match is not None:raise match
                        raise SourceBlocked(502,'uncertain')
            if not self._current(snapshot):
                raise SourceBlocked(503,'generation')
            if validate is not None:validate(data)
        except asyncio.CancelledError:
            self.guard.abandon(reservation)
            raise
        except SourceBlocked as e:
            self.guard.finish(reservation,_phase(e))
            raise
        except Exception:
            self.guard.abandon(reservation)
            raise SourceBlocked(504,'uncertain') from None
        else:
            self.guard.finish(reservation,'clear')
            received=True
            return data
        finally:
            # Measure logical tool calls at the admission boundary; a client
            # may send zero, one or multiple physical HTTP requests internally.
            # No arguments, activity IDs, measurements, raw data or URLs retained.
            if tool in READ_TOOLS:
                elapsed=max(0.,time.monotonic()-started)*1000
                with self._lock:
                    stat=self._transport_stats.setdefault(tool,dict(calls=0,received=0,failed=0,
                        totalMs=0.,maxMs=0.,responseBytes=0,byteSamples=0))
                    stat['calls']+=1;stat['received']+=int(received);stat['failed']+=int(not received)
                    stat['totalMs']+=elapsed;stat['maxMs']=max(stat['maxMs'],elapsed)
                    if response_bytes is not None:
                        stat['responseBytes']+=response_bytes;stat['byteSamples']+=1

    def _send(self,tool,args,snapshot,validate=None,binding_summary=False):
        reservation=Reservation()
        req=asyncio.run_coroutine_threadsafe(self._invoke(tool,args,snapshot,reservation,validate,binding_summary),self.loop)
        try:return req.result(timeout=17)
        except (TimeoutError,CancelledError):
            reservation.cancelled.set();self.guard.abandon(reservation);req.cancel()
            raise SourceBlocked(504,'uncertain') from None

    @staticmethod
    def _owner_values(obj,include_user_data=False):
        if not isinstance(obj,dict):return []
        records=[obj]
        if include_user_data and isinstance(obj.get('userData'),dict):
            records.append(obj['userData'])
        values=[]
        for record in records:
            for field in ('profileId','userProfileId','userProfilePK','userProfilePk','ownerId'):
                value=record.get(field)
                if value is not None:
                    if type(value) not in (str,int) or not _NUMERIC_PROFILE.fullmatch(str(value)):
                        raise SourceBlocked(403,'identity')
                    values.append(str(value))
        return values

    def _observe_profile_shape(self,data,prefix=''):
        obj=data if isinstance(data,dict) else {}
        user=obj.get('userData') if isinstance(obj.get('userData'),dict) else {}
        def shape(v):
            if v is None:return 'absent'
            if type(v) is int:return 'integer'
            if isinstance(v,str):return 'string'
            return 'other'
        with self._lock:
            for key in ('profileId','userProfileId','userProfilePK','userProfilePk','ownerId'):
                self._profile_fields[prefix+key]=shape(obj.get(key))
                if not prefix:self._profile_fields['userData.'+key]=shape(user.get(key))

    def _verified_binding(self,snapshot,probe_day=None):
        if not self._profile_lock.acquire(False):
            raise SourceBlocked(503,'busy')
        try:
            expected=self.current_scope()
            if expected is None:return None
            with self._lock:
                if self._owner is not None:
                    if self._owner[0] is snapshot[0] and self._owner[1]==snapshot[1] and self._owner[2]==expected:
                        return expected
                    raise SourceBlocked(403,'identity')
                if self._unsupported_generation==snapshot[1]:return None
            def validate(data,summary=False):
                self._observe_profile_shape(data,'summary.' if summary else '')
                values=self._owner_values(data,not summary)
                if summary:
                    if not isinstance(data,dict) or data.get('calendarDate')!=probe_day or data.get('privacyProtected') is True:
                        raise SourceBlocked(403,'identity')
                if values:
                    with self._lock:self._profile_match=all(sha256(v.encode()).hexdigest()==expected[1] for v in values)
                    if not self._profile_match:raise SourceBlocked(403,'identity')
            matched=False
            if self._profile_attempted_generation!=snapshot[1] and (self.tools is None or 'get_user_profile' in self.tools):
                self._profile_attempted_generation=snapshot[1]
                try:data=self._send('get_user_profile',{},snapshot,validate)
                except SourceBlocked as exc:
                    if exc.reason in ('busy','cancelled','local_only'):self._profile_attempted_generation=None
                    raise
                matched=bool(self._owner_values(data,True))
            if not matched:
                # The stock profile tool is raw but does not guarantee a
                # numeric owner. One raw authenticated self-summary can prove
                # the same owner for an explicit date without guessing/display names.
                if probe_day is None:return None
                try:
                    if not isinstance(probe_day,str) or str(date.fromisoformat(probe_day))!=probe_day:
                        raise ValueError
                except (ValueError,TypeError):
                    raise SourceBlocked(422,'date') from None
                if self._summary_attempted_generation==snapshot[1]:return None
                if self.tools is not None and 'get_user_summary' not in self.tools:
                    self._unsupported_generation=snapshot[1]
                    return None
                self._summary_attempted_generation=snapshot[1]
                requested=datetime.now(timezone.utc).isoformat(timespec='microseconds')
                try:data=self._send('get_user_summary',{'date':probe_day},snapshot,lambda raw:validate(raw,True),True)
                except SourceBlocked as exc:
                    if exc.reason in ('busy','cancelled','local_only'):self._summary_attempted_generation=None
                    raise
                fetched=datetime.now(timezone.utc).isoformat(timespec='microseconds')
                matched=bool(self._owner_values(data))
                if not matched:
                    self._unsupported_generation=snapshot[1]
                    return None
                # Reuse the already confirmed same-date summary once for the
                # actual nutrition/health data slot. Never fetch it twice just to bind.
                self._binding_summary=(snapshot,expected,probe_day,data,(requested,fetched))
            with self._lock:
                if not self._current(snapshot) or self.current_scope()!=expected:
                    raise SourceBlocked(403,'identity')
                self._owner=(snapshot[0],snapshot[1],expected)
            return expected
        finally:
            self._profile_lock.release()

    @staticmethod
    def _validate_explicit_owner(data,scope):
        pending=[data]
        while pending:
            item=pending.pop()
            if isinstance(item,dict):
                for key,value in item.items():
                    if key in ('ownerId','userProfilePK','userProfilePk','userProfileId','profileId') and value is not None:
                        if type(value) not in (str,int) or not _NUMERIC_PROFILE.fullmatch(str(value)) or sha256(str(value).encode()).hexdigest()!=scope[1]:
                            raise SourceBlocked(403,'identity')
                    if isinstance(value,(dict,list)):pending.append(value)
            elif isinstance(item,list):
                pending.extend(x for x in item if isinstance(x,(dict,list)))

    def refresh_telemetry_snapshot(self):
        # Monotonic, process-local counters for the central worker's per-job
        # delta. These measure logical invocations and textual response bytes,
        # not actual HTTP or responses lost before the transport returned.
        with self._lock:
            return (self.ratio_generation, sum(v['calls'] for v in self._transport_stats.values()),
                    sum(v['responseBytes'] for v in self._transport_stats.values()))

    def binding_status(self):
        # Local diagnostic only: a logical tool count is NOT HTTP call count.
        with self._lock:
            producer=self.current_producer()
            return {'state':'verified' if producer else 'unsupported' if self._unsupported_generation==self.ratio_generation else 'profile_missing' if self._profile_attempted_generation==self.ratio_generation else 'unverified',
                    'ownerMatch':True if producer else False if self._profile_match is False else None,
                    'logicalProfileRequests':self._profile_requests,
                    'logicalSummaryBindingRequests':self._summary_binding_requests,
                    'providerHold':self.guard.phase if self.guard.phase!='clear' else None,
                    'reservedLogicalAttempts':self.guard.reserved_attempts,
                    'externalHttpRequests':None,  # unobservable from Studio; never infer from logical calls
                    'logicalToolStats':{k:{**v,'totalMs':round(v['totalMs'],2),'maxMs':round(v['maxMs'],2)}
                                        for k,v in self._transport_stats.items()},
                    'fieldTypes':dict(self._profile_fields)}

    def probe_binding(self,day=None):
        # One safe bounded profile operation via this already configured
        # session; no parallel login/client and no repeated unsupported probe.
        try:
            snapshot=self._snapshot('get_user_profile')
            if snapshot is None and day is not None:snapshot=self._snapshot('get_user_summary')
            if snapshot is not None and self.current_scope() is not None:
                self._verified_binding(snapshot,day)
        except SourceBlocked:
            pass
        return self.binding_status()

    def read_bound(self,tool,arguments,scope):
        """Optional dedicated local consumers use verified account lease."""
        self.clear_marker()
        snapshot=self._snapshot(tool)
        if snapshot is None:return None
        if _scope(scope) is None or scope!=self.current_scope() or scope!=self._verified_binding(snapshot):return None
        with self._lock:
            cached=self._binding_summary
            if (tool=='get_user_summary' and cached is not None and cached[0][0] is snapshot[0]
                    and cached[0][1]==snapshot[1] and cached[1]==scope and arguments=={'date':cached[2]}):
                self._binding_summary=None
                data=cached[3]
                requested,fetched=cached[4]
            else:
                data=None
        if data is None:
            requested=datetime.now(timezone.utc).isoformat(timespec='microseconds')
            def validate(value):
                self._validate_explicit_owner(value,scope)
                if tool=='get_device_last_used' and isinstance(value,dict):
                    self._validate_explicit_owner({'userProfileId':value.get('user_profile_id')},scope)
            data=self._send(tool,arguments,snapshot,validate)
            fetched=datetime.now(timezone.utc).isoformat(timespec='microseconds')
        with self._lock:
            if not self._current(snapshot) or self.current_producer()!=scope:
                raise SourceBlocked(403,'identity')
            self._local.marker=(snapshot[1],scope)
            self._local.stamps=(requested,fetched)
        return data

    def read(self,tool,arguments):
        self.clear_marker()
        snapshot=self._snapshot(tool)
        if snapshot is None:return None
        if self._expected is not None:
            expected=self.current_scope()
            if expected is None:return None
            return self.read_bound(tool,arguments,expected)
        # Library-only compatibility; active Studio always configures owner scope.
        data=self._send(tool,arguments,snapshot)
        if not self._current(snapshot):raise SourceBlocked(503,'generation')
        return data

    async def ratio_status(self,day):
        from studio_analytics.load_ratio_history import ContractMissing,RateLimited,SourceAuthentication,SourceUnavailable
        if self.session is not None and not self.ratio_capability:raise ContractMissing
        try:
            # Binding and dispatch use the shared synchronous API on a worker thread.
            if self._expected is None and self.session is not None and self.loop is None:
                # A library-only async fixture may supply its session directly.
                # Production always sets loop and expected scope before startup.
                snap=(self.session,self.ratio_generation)
                data=await self._invoke('get_studio_dated_load_ratio',{'date':str(day)},snap,Reservation(),None)
            else:
                def perform():
                    data=self.read('get_studio_dated_load_ratio',{'date':str(day)})
                    return data,self.marker()
                data,marker=await asyncio.to_thread(perform)
                if marker is not None:
                    if not self.marker_current(marker):raise SourceBlocked(403,'identity')
                    if isinstance(data,dict):data={**data,'_mcpProducer':marker}
        except SourceLimited:raise RateLimited from None
        except SourceBlocked as exc:
            if exc.status in (401,403):raise SourceAuthentication from None
            raise SourceUnavailable from None
        if not isinstance(data,dict):raise SourceUnavailable
        return data

client=GarminMcp()

def _same_day(value,day):
    if not isinstance(value,dict) or value.get('calendarDate')!=day:
        raise SourceBlocked(422,'date')
    return value

def _numeric(value,low,high):
    return type(value) in (int,float) and low<=value<=high

def _read_compatible(path,params):
    client.clear_marker()
    day=(params or {}).get('date')
    if day and path=='sleep-service/sleep/dailySleep':
        data=client.read('get_sleep_data',{'date':day})
        if data is not None:
            if not isinstance(data,dict):raise SourceBlocked(422,'contract')
            dto=_same_day(data.get('dailySleepDTO'),day)
            value=dto.get('sleepTimeSeconds')
            if value is not None:
                if not _numeric(value,0,90000):raise SourceBlocked(422,'contract')
                return data
    elif day and path=='wellness-service/wellness/dailyHeartRate':
        data=client.read('get_heart_rates',{'date':day})
        if data is not None:
            value=_same_day(data,day).get('restingHeartRate')
            if value is not None:
                if not _numeric(value,25,240):raise SourceBlocked(422,'contract')
                return data
    elif re.fullmatch(r'wellness-service/wellness/dailyStress/\d{4}-\d{2}-\d{2}',path):
        day=path.rsplit('/',1)[1]
        data=client.read('get_stress_data',{'date':day})
        if data is not None:
            dto=_same_day(data,day)
            battery=dto.get('bodyBatteryValuesArray')
            if battery is not None:
                if not isinstance(battery,list):raise SourceBlocked(422,'contract')
                return data
    elif path.startswith('usersummary-service/stats/steps/daily/'):
        start,end=path.rsplit('/',2)[1:]
        data=client.read('get_daily_steps',{'start_date':start,'end_date':end})
        if data is not None:
            if not isinstance(data,list):raise SourceBlocked(422,'contract')
            seen={}
            for row in data:
                key=row.get('calendarDate') if isinstance(row,dict) else None
                if not isinstance(key,str) or not start<=key<=end or key in seen:
                    raise SourceBlocked(422,'date')
                try:
                    if date.fromisoformat(key).isoformat()!=key:raise ValueError
                except ValueError:raise SourceBlocked(422,'date') from None
                n=row.get('totalSteps')
                if n is not None and not _numeric(n,0,1000000):raise SourceBlocked(422,'contract')
                seen[key]=row
            if data and all(r.get('totalSteps') is not None for r in data):return data
    # No applicable tool, pre-dispatch missing session, or explicit successful
    # same date/range response with an absent requested field. No guessed values.
    client.clear_marker()
    return None


def read_compatible(path,params):
    try:return _read_compatible(path,params)
    except SourceBlocked as exc:
        # Valid transport completion with an incompatible dated response is
        # not a quota refusal, but do not hammer that tool within this generation.
        if exc.status==422:
            tool=None
            if path=='sleep-service/sleep/dailySleep':tool='get_sleep_data'
            elif path=='wellness-service/wellness/dailyHeartRate':tool='get_heart_rates'
            elif path.startswith('wellness-service/wellness/dailyStress/'):tool='get_stress_data'
            elif path.startswith('usersummary-service/stats/steps/daily/'):tool='get_daily_steps'
            if tool:client.block_contract(tool)
        raise
