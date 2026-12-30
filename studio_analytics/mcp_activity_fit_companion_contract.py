"""Bounded original FIT projection in the existing authenticated Studio MCP.

A download is admitted only by a fresh open. Every continuation is local to
this one MCP process, consumes the exact opaque cursor, and never invokes the
SDK. No original file or GPS coordinates are persisted or returned. The wire
uses source-decoder columns without resampling. A final page requires EOF/CRC.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import gzip
import io
import json
from math import isfinite
import re
import secrets
from threading import RLock
import time
import zipfile

TOOL = 'get_studio_activity_fit_page'
CONTRACT = 'studio-activity-fit-pages-v1'
SOURCE = 'garmin_original_fit'
MAX_BYTES = 16 * 1024 * 1024
MAX_RECORDS = 60_000
MAX_MESSAGES = 180_000
MAX_SESSIONS = 32
PAGE_RECORDS = 1500
PAGE_SCAN = 4000
MAX_PAGE_BYTES = 400_000
TTL_SECONDS = 180
ID = re.compile(r'[1-9][0-9]{0,19}\Z')
TOKEN = re.compile(r'[A-Za-z0-9_-]{32}\Z')
# Each (name, unit) is the original pinned FIT decoder's output unit; UTC
# timestamps are emitted losslessly as ISO datetimes. The enhanced and
# ordinary fields are separately retained rather than averaged or inferred.
RECORD_FIELDS = (
    ('timestamp', None), ('distance','m'), ('heart_rate','bpm'),
    ('enhanced_speed','m/s'), ('speed','m/s'),
    ('enhanced_altitude','m'), ('altitude','m'), ('power','watts'),
    ('cadence','rpm'), ('fractional_cadence','rpm'),
    ('step_length','mm'), ('stance_time','ms'),
    ('vertical_oscillation','mm'), ('vertical_ratio','percent'),
)
SESSION_FIELDS = (
    ('start_time',None), ('timestamp',None), ('sport',None), ('sub_sport',None),
    ('total_elapsed_time','s'), ('total_timer_time','s'), ('total_distance','m'),
)

class FitBound(ValueError):
    """Confirmed resource restriction; not a provider refusal."""


def ident(value):
    return str(value) if type(value) in (str,int) and ID.fullmatch(str(value)) else None


def extract(raw):
    """Single exact FIT, bounded before/while expanding ZIP/GZIP."""
    if type(raw) not in (bytes,bytearray,memoryview) or not 1<=len(raw)<=MAX_BYTES:
        raise FitBound('download_size')
    raw=bytes(raw)
    if raw.startswith(b'PK'):
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            entries=archive.infolist()
            if len(entries)>128:
                raise FitBound('archive_entries')
            files=[f for f in entries if not f.is_dir() and f.filename.lower().endswith('.fit')]
            if len(files)!=1:
                raise FitBound('multiple_or_missing_fit_files')
            info=files[0]
            if info.flag_bits & 1 or not 1<=info.file_size<=MAX_BYTES:
                raise FitBound('fit_file_size')
            with archive.open(info) as inp:
                data=inp.read(MAX_BYTES+1)
            if len(data)!=info.file_size:
                raise ValueError('fit_zip_length')
    elif raw.startswith(b'\x1f\x8b'):
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as inp:
            data=inp.read(MAX_BYTES+1)
    else:
        data=raw
    if not 14<=len(data)<=MAX_BYTES:
        raise FitBound('fit_file_size')
    # Pinned FitFile can parse concatenated files; do not silently select one
    # or recurse through adversarial empty headers. A single FIT may contain
    # many sessions, which the app checks against the activity totals.
    header=data[0]
    if not 12<=header<=64 or data[8:12]!=b'.FIT':
        raise ValueError('fit_header')
    if header + int.from_bytes(data[4:8],'little') + 2 != len(data):
        raise ValueError('fit_declared_length')
    return data


def pinned_parser(data):
    import fitparse
    # The sole private adapter below intentionally relies on this exact
    # decoder version. Stock public get_messages() retains all decoded
    # objects; discard its already-yielded cache to keep the stream bounded.
    if fitparse.__version__!='1.2.0':
        raise FitBound('decoder_version')
    class Processor(fitparse.FitFileDataProcessor):
        def __init__(self):
            self._scrubbed_method_names={}
        def _scrub_method_name(self,name):
            if name not in self._scrubbed_method_names and len(self._scrubbed_method_names)>=4096:
                raise FitBound('decoder_fields')
            return super()._scrub_method_name(name)
    class Stream(fitparse.FitFile):
        def _parse_message(self):
            message=super()._parse_message()
            self._messages.clear()
            return message
    return Stream(io.BytesIO(data),check_crc=True,data_processor=Processor())


def _project(message, fields):
    from fitparse.records import DevFieldDefinition
    wanted=dict(fields); out={}; direct={}
    for field in message.fields:
        name=field.name
        if name not in wanted or isinstance(field.field_def,DevFieldDefinition) or field.value is None:
            continue
        v=field.value
        if field.units!=wanted[name]:
            raise ValueError('selected_field_units')
        if name in ('timestamp','start_time'):
            if not isinstance(v,datetime) or (v.tzinfo is not None and v.utcoffset()!=timezone.utc.utcoffset(v)):
                raise ValueError('selected_field_clock')
            v=v.replace(tzinfo=timezone.utc).isoformat()
        elif name in ('sport','sub_sport'):
            # Preserve an unknown raw subtype code without assigning a name.
            if not (type(v) is str and re.fullmatch(r'[a-z0-9_]{1,60}',v) or
                    name=='sub_sport' and type(v) is int and 0<=v<=254):
                raise ValueError('selected_sport')
        elif type(v) not in (int,float) or not isfinite(v):
            raise ValueError('selected_field_number')
        explicit=field.field_def is not None
        # The decoder can expose both compressed component and explicitly
        # encoded enhanced speed/altitude. Prefer explicit wire measurement
        # over the component, and reject contradictory equal-priority fields.
        if name in out and direct[name]==explicit and out[name]!=v:
            raise ValueError('duplicate_selected_field')
        if name not in out or explicit:
            out[name]=v;direct[name]=explicit
    return [out.get(name) for name,_ in fields]


class FitPages:
    """One bounded, ephemeral reader attached to the existing MCP client."""
    def __init__(self,client,capability_type,*,clock=time.monotonic):
        self.client=client
        self.capability_type=capability_type
        self.clock=clock
        self.active=None
        self.lock=RLock()

    def _identity(self):
        value=getattr(self.client,'profile_id',None)
        owner=ident(value)
        if value is not None and owner is None:
            raise ValueError('authenticated_profile')
        return owner,getattr(self.client,'display_name',None)

    def _close(self):
        state=self.active;self.active=None
        if state is not None:
            timer=state.get('timer')
            if timer is not None:timer.cancel()
            try:state['parser'].close()
            finally:
                # The FIT buffer is referenced only by the parser/file.
                # No temporary disk file, raw payload log or retained cache.
                state['developer'].clear()

    def _expire(self,token):
        with self.lock:
            if self.active is not None and self.active['token']==token:self._close()

    @staticmethod
    def _base(activity,owner,state):
        result={'contract':CONTRACT,'source':SOURCE,'requestedActivityId':activity,'state':state}
        if owner is not None:result['profileId']=owner
        return result

    def _open(self,activity,identity):
        if self.active is not None:
            raise ValueError('previous_fit_cursor_active')
        # Sole SDK/Garmin read; never catch/convert provider exceptions to empty.
        raw=self.client.download_activity(int(activity),dl_fmt=self.capability_type.ActivityDownloadFormat.ORIGINAL)
        if self._identity()!=identity:raise ValueError('authenticated_profile_changed')
        owner=identity[0]
        if raw is None or type(raw) in (bytes,bytearray,memoryview) and not len(raw):
            return self._base(activity,owner,'empty')
        try:
            data=extract(raw)
            parser=pinned_parser(data)
        except FitBound as exc:
            return dict(self._base(activity,owner,'bounded'),reason=str(exc))
        except (ValueError,OSError,EOFError,zipfile.BadZipFile):
            return dict(self._base(activity,owner,'invalid'),reason='fit_container')
        except Exception:
            return dict(self._base(activity,owner,'invalid'),reason='fit_decoder')
        token=secrets.token_urlsafe(24)
        state={'activity':activity,'identity':identity,'token':token,'parser':parser,
               'iterator':parser.get_messages(with_definitions=True),'developer':{},'offset':0,
               'records':0,'sessions':0,'size':len(data),'expires':self.clock()+TTL_SECONDS}
        self.active=state
        try:loop=asyncio.get_running_loop()
        except RuntimeError:loop=None
        if loop is not None:state['timer']=loop.call_later(TTL_SECONDS,self._expire,token)
        return dict(self._base(activity,owner,'opened'),token=token,offset=0,fitSizeBytes=len(data),
                    recordFields=[list(f) for f in RECORD_FIELDS],sessionFields=[list(f) for f in SESSION_FIELDS])

    def _page(self,state,offset):
        from fitparse import records as fit_records
        rows=[];sessions=[];complete=False
        # Fitparse's developer field registry is module-global. Isolate it
        # to this file/page; never keep another activity's device/application
        # metadata nor leak our private decoded developer descriptors.
        earlier=fit_records.DEV_TYPES;fit_records.DEV_TYPES=state['developer']
        try:
            for _ in range(PAGE_SCAN):
                try:message=next(state['iterator'])
                except StopIteration:
                    complete=True;break
                if state['offset']>=MAX_MESSAGES:raise FitBound('message_count')
                index=state['offset'];state['offset']+=1
                if message.type!='data':continue
                if message.name=='record':
                    if state['records']>=MAX_RECORDS:raise FitBound('record_count')
                    rows.append([index,*_project(message,RECORD_FIELDS)]);state['records']+=1
                elif message.name=='session':
                    if state['sessions']>=MAX_SESSIONS:raise FitBound('session_count')
                    sessions.append([index,*_project(message,SESSION_FIELDS)]);state['sessions']+=1
                if len(fit_records.DEV_TYPES)>64 or sum(len(x['fields']) for x in fit_records.DEV_TYPES.values())>4096:
                    raise FitBound('developer_fields')
                if len(rows)+len(sessions)>=PAGE_RECORDS:break
            if complete and state['offset']<1:raise ValueError('no_decoded_messages')
            result=dict(self._base(state['activity'],state['identity'][0],'complete' if complete else 'partial'),
                        token=state['token'],offset=offset,nextOffset=state['offset'],fitSizeBytes=state['size'],
                        records=rows,sessions=sessions,recordCount=state['records'],sessionCount=state['sessions'])
            if len(json.dumps(result,ensure_ascii=True,allow_nan=False,separators=(',',':')))>MAX_PAGE_BYTES:
                raise FitBound('page_size')
            return result
        finally:
            fit_records.DEV_TYPES=earlier

    def read(self,activity_id,offset=0,token=None):
        activity=ident(activity_id)
        if activity is None or type(offset) is not int or not 0<=offset<=MAX_MESSAGES:
            raise ValueError('invalid_fit_arguments')
        with self.lock:
            if self.active is not None and self.clock()>=self.active['expires']:self._close()
            identity=self._identity();owner=identity[0]
            if token is None:
                if offset!=0:raise ValueError('continuation_requires_token')
                return self._open(activity,identity)
            # Never initiate a new download when a cursor is lost, expired,
            # replayed, wrong-activity or foreign-profile.
            if type(token) is not str or not TOKEN.fullmatch(token):raise ValueError('invalid_fit_cursor')
            state=self.active
            if state is None or state['token']!=token or state['activity']!=activity:
                return dict(self._base(activity,owner,'invalid'),reason='unknown_cursor')
            if state['identity']!=identity:
                self._close();raise ValueError('authenticated_profile_changed')
            if state['offset']!=offset:
                self._close();return dict(self._base(activity,owner,'invalid'),reason='cursor_order')
            try:
                result=self._page(state,offset)
                if self._identity()!=identity:raise RuntimeError('authenticated_profile_changed')
            except FitBound as exc:
                self._close();return dict(self._base(activity,owner,'bounded'),reason=str(exc))
            except RuntimeError:
                self._close();raise
            except Exception:
                self._close();return dict(self._base(activity,owner,'invalid'),reason='fit_decode_or_crc')
            if result['state']=='complete':self._close()
            return result


def register_tools(app,client,*,capability_type=None):
    if capability_type is None:
        from garminconnect import Garmin
        capability_type=Garmin
    if not callable(getattr(capability_type,'download_activity',None)):return ()
    try:
        import fitparse
        if fitparse.__version__!='1.2.0':return ()
    except ImportError:return ()
    pages=FitPages(client,capability_type)

    @app.tool()
    async def get_studio_activity_fit_page(activity_id: str, offset: int=0, token: str|None=None) -> str:
        """One original FIT download, bounded local continuation, no new Garmin read on cursor pages."""
        return json.dumps(pages.read(activity_id,offset,token),ensure_ascii=True,allow_nan=False,separators=(',',':'))
    return (TOOL,)
