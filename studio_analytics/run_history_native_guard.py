"""An explicit archive-only saved Garmin session. Never refresh, sign in or redirect."""
from importlib.metadata import version
from garmin_reads import retry_after_seconds, UNBOUNDED_HOLD
from math import ceil
import time
import os
from pathlib import Path
import re
from threading import Lock
from urllib.parse import urlsplit


RATE_HOLD_SECONDS=1800

def _rate_wait(header):
    return max(RATE_HOLD_SECONDS,retry_after_seconds(header,time.time()) or 0)


def elapsed_remaining(state, key, elapsed, maximum):
    if key not in state:
        return 0  # Old ledgers relied on the wall-clock deadline only.
    old=state[key]
    if type(old) not in (int,float) or not 0<=old<=2**53:
        return maximum  # Damaged marker: never release early.
    return min(maximum,max(0,old-elapsed))


def restored_hold(state, deadline_key, wall, elapsed):
    until=state.get(deadline_key)
    if type(until) not in (int,float) or not 0<=until<=2**53:
        return UNBOUNDED_HOLD
    maximum=state.get('rateDelay',0)
    if type(maximum) is not int or not 0<=maximum<=UNBOUNDED_HOLD:
        return UNBOUNDED_HOLD
    return min(UNBOUNDED_HOLD,ceil(max(0,until-wall,elapsed_remaining(state,'rateElapsed',elapsed,maximum))))


class NativeHold(Exception):
    def __init__(self,status,reason,retry_after=None):
        super().__init__(reason)
        self.status=status
        self.reason=reason
        self.retry_after=retry_after


class ExistingActivitySession:
    def __init__(self,core):
        self.core=core
        self._lock=Lock()

    def session_folder(self):
        return Path(os.getenv('GARMIN_CONNECT_TOKEN_PATH') or getattr(self.core,'ENV',{}).get('GARMIN_CONNECT_TOKEN_PATH') or Path.home()/'.garminconnect').expanduser()

    def saved_session_revision(self):
        # A local change permits one later, paced owner check; it is NOT proof of login.
        # No token bytes, identifiers, path or credentials are read or returned.
        folder=self.session_folder()
        marker=folder/'garmin_tokens.json'
        try:
            if folder.is_symlink() or marker.is_symlink() or not marker.is_file():return None
            return marker.stat().st_mtime_ns
        except OSError:
            return None

    def _session(self):
        try:
            if version('garminconnect')!='0.3.20':
                raise ValueError('unsupported SDK')
            from garminconnect import Garmin
            api=Garmin()
            api.client.load(str(self.session_folder()))  # established authorization only
            if not api.client.is_authenticated or any(a.max_retries.total!=0 for a in api.client._api_session.adapters.values()):
                raise ValueError('session unavailable')
            if api.client._token_expires_soon():raise NativeHold(401,'session_due')
            return api
        except NativeHold:
            raise
        except Exception:
            raise NativeHold(401,'existing_session') from None

    def read(self,kind,id_):
        if not re.fullmatch(r'[1-9][0-9]{0,19}',str(id_)) or kind not in ('summary','track','typed','page','gear','swim','splits','sets'):
            raise NativeHold(422,'invalid_activity')
        # A scheduler permission is only for the installed MCP transport.
        if getattr(self.core,'mcp_only',lambda:False)():
            raise NativeHold(503,'local_only')
        mcp=getattr(self.core,'garmin_mcp_source',None)
        if mcp is not None:
            try:mcp.client.check_provider()
            except mcp.SourceBlocked as exc:raise NativeHold(exc.status,'source_cooldown',exc.retry_after) from None
        if not self._lock.acquire(False):
            raise NativeHold(503,'busy')
        try:
            with self.core._garmin_connect_api_lock:
                cooldown=max(self.core._cooldown('garmin:activity-service'),self.core._cooldown('garmin-auth'))
                if cooldown:
                    raise NativeHold(429,'source_cooldown',cooldown)
                if not self.core._external_reads.acquire(False):
                    raise NativeHold(503,'busy')
                try:
                    if mcp is not None:
                        try:mcp.client.check_provider()
                        except mcp.SourceBlocked as exc:raise NativeHold(exc.status,'source_cooldown',exc.retry_after) from None
                    return self._get(kind,str(id_))
                finally:
                    self.core._external_reads.release()
        finally:
            self._lock.release()

    def _get(self,kind,id_):
        api=self._session()
        client=api.client
        suffix={'summary':'','track':'/details','typed':'/typedsplits','sets':'/exerciseSets',
                'swim':'/swimDetails','splits':'/splits','gear':'','page':''}[kind]
        expected_path=f'{api.garmin_connect_activity}/{id_}{suffix}'
        params={'maxChartSize':'10000','maxPolylineSize':'0'} if kind=='track' else None
        if kind=='swim':params={'maxChartSize':10000,'maxPolylineSize':0}
        if kind=='page':
            expected_path='/activitylist-service/activities/search/activities'
            params={'start':str(int(id_)-1),'limit':'100'}
        elif kind=='gear':
            expected_path=api.garmin_connect_gear
            params={'activityId':id_}
        original=client._api_session.request
        sent=False
        blocked=None
        def deny():
            raise NativeHold(401,'renewal_refused')
        def one_get(method,url,**kw):
            nonlocal sent,blocked
            target=urlsplit(url)
            if (sent or method!='GET' or target.scheme!='https' or not target.hostname
                    or not(target.hostname=='garmin.com' or target.hostname.endswith('.garmin.com'))
                    or target.path!=expected_path or target.query or target.fragment or target.username or target.password
                    or (kw.get('params') if params else (kw.get('params') or None))!=params):
                blocked=NativeHold(503,'unexpected_request')
                raise blocked
            sent=True
            kw.update(timeout=12,allow_redirects=False)
            response=original(method,url,**kw)
            status=response.status_code
            if not 200<=status<300:
                wait=None
                if status==429:
                    wait=_rate_wait(response.headers.get('Retry-After'))
                    self.core._limit('garmin:activity-service',wait)
                blocked=NativeHold(status,'http',wait)
                raise blocked
            return response
        client._refresh_session=deny
        client._api_session.request=one_get
        try:
            result=(api.get_activities(start=int(id_)-1,limit=100) if kind=='page' else
                    api.get_activity_swim_details(id_,maxchart=10000,maxpoly=0) if kind=='swim' else
                    api.get_activity_splits(id_) if kind=='splits' else
                    api.get_activity_gear(id_) if kind=='gear' else
                    api.get_activity_exercise_sets(id_) if kind=='sets' else
                    api.get_activity_details(id_,maxchart=10000,maxpoly=0) if kind=='track' else
                    api.get_activity_typed_splits(id_) if kind=='typed' else api.get_activity(id_))
        except NativeHold:
            raise
        except Exception:
            raise (blocked or NativeHold(503,'request_failed')) from None
        if not sent or not isinstance(result,list if kind=='page' else (list,dict) if kind=='gear' else dict):
            raise NativeHold(502,'envelope')
        return result

