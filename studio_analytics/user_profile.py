"""Private Studio profile and user-entered mass observations; no Garmin writes."""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from uuid import uuid4
from math import isfinite
from fastapi import HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import Field, ValidationError, field_validator, model_validator
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect
from .summary_goals import PRIVATE, StrictRecord, _exclusive, _origin_guard, _safe_path, _write

CAP=5000
MAX_FILE=1_000_000
MAX_BODY=2048
REV=r'^(?:empty|[0-9a-f]{32})$'
ID=r'^[0-9a-f]{32}$'

def problem(status,detail):return HTTPException(status,detail,headers=PRIVATE)

def civil(value):
    if type(value) is not str or len(value)!=10:raise ValueError('Invalid date')
    result=date.fromisoformat(value)
    if result.isoformat()!=value:raise ValueError('Invalid date')
    return result

class Personal(StrictRecord):
    birthDate:str|None=None
    sex:Literal['male','female']|None=None
    heightCm:float|None=Field(default=None,ge=50,le=260,allow_inf_nan=False)
    @field_validator('birthDate')
    @classmethod
    def dob(cls,value):
        if value is not None and civil(value)<date(1900,1,1):raise ValueError('Invalid birth date')
        return value

class Manual(StrictRecord):
    id:str=Field(pattern=ID)
    date:str
    measuredAtMs:int=Field(gt=0)
    weightKg:float=Field(ge=1,le=1000,allow_inf_nan=False)
    @field_validator('date')
    @classmethod
    def check_day(cls,value):civil(value);return value

class State(StrictRecord):
    schemaVersion:Literal[1]
    revision:str=Field(pattern=REV)
    personal:Personal
    manual:list[Manual]=Field(max_length=CAP)
    @model_validator(mode='after')
    def consistent(self):
        if len({r.id for r in self.manual})!=len(self.manual) or self.revision=='empty' and (self.manual or self.personal!=Personal()):raise ValueError('Invalid profile state')
        return self

class Change(StrictRecord):
    revision:str=Field(pattern=REV)
    action:Literal['personal','weight','remove']
    personal:Personal|None=None
    date:str|None=None
    time:str|None=Field(default=None,pattern=r'^\d{2}:\d{2}$')
    weightKg:float|None=Field(default=None,ge=1,le=1000,allow_inf_nan=False)
    id:str|None=Field(default=None,pattern=ID)
    @model_validator(mode='after')
    def consistent(self):
        data={'personal':self.personal,'date':self.date,'time':self.time,'weightKg':self.weightKg,'id':self.id}
        allowed={'personal':{'personal'},'weight':{'date','time','weightKg'},'remove':{'id'}}[self.action]
        if {key for key,v in data.items() if v is not None}!=allowed:raise ValueError('Invalid profile operation')
        return self

def location(core):
    p=Path(core.ARCHIVE_PATH)
    return _safe_path(core,p.with_name(p.name+'-user-profile.json'))

def load_path(p,*,missing=True):
    try:
        with p.open('rb') as f:raw=f.read(MAX_FILE+1)
        if len(raw)>MAX_FILE:raise ValueError('Oversized profile')
        return State.model_validate_json(raw)
    except FileNotFoundError:
        if missing:return State(schemaVersion=1,revision='empty',personal=Personal(),manual=[])
        raise problem(503,'Sigurnosna kopija profila nije dostupna.') from None
    except (OSError,ValueError,ValidationError):raise problem(503,'Spremljeni profil trenutačno nije dostupan.') from None

def load(core):return load_path(location(core))

def measurement_stamp(core,day,clock):
    try:
        d=civil(day); hour,minute=map(int,clock.split(':'))
        naive=datetime(d.year,d.month,d.day,hour,minute)
        zone=core.LOCAL_TZ
        variants=[naive.replace(tzinfo=zone,fold=fold) for fold in (0,1)]
        # Reject the ambiguous or nonexistent civil hour at DST transitions.
        valid={int(a.timestamp()*1000) for a in variants if datetime.fromtimestamp(a.timestamp(),zone).replace(tzinfo=None)==naive}
        if len(valid)!=1:raise ValueError('Ambiguous time')
        stamp=valid.pop()
        if d>core.iso_today() or stamp>int(datetime.now(timezone.utc).timestamp()*1000):raise ValueError('Future measurement')
        if d<date(1900,1,1):raise ValueError('Invalid date')
        return stamp
    except (ValueError,OverflowError,TypeError):raise problem(422,'Odaberi valjani datum i vrijeme mjerenja u prošlosti.') from None

def apply(core,change):
    path=location(core)
    with _exclusive(core,path):
        previous=load_path(path)
        if change.revision!=previous.revision:return previous,False
        personal=previous.personal;manual=list(previous.manual)
        if change.action=='personal':
            personal=change.personal
            if personal.birthDate and civil(personal.birthDate)>core.iso_today():raise problem(422,'Datum rođenja ne može biti u budućnosti.')
        elif change.action=='weight':
            stamp=measurement_stamp(core,change.date,change.time)
            if len(manual)>=CAP:raise problem(409,'Dosegnut kapacitet ručnih mjerenja.')
            if any(r.measuredAtMs==stamp and r.weightKg==change.weightKg for r in manual):return previous,True
            manual.append(Manual(id=uuid4().hex,date=change.date,measuredAtMs=stamp,weightKg=change.weightKg))
        else:
            if not any(r.id==change.id for r in manual):return previous,False
            manual=[r for r in manual if r.id!=change.id]
        if personal==previous.personal and manual==previous.manual:return previous,True
        state=State(schemaVersion=1,revision=uuid4().hex,personal=personal,manual=manual)
        if len(state.model_dump_json().encode('utf-8'))>MAX_FILE:raise problem(409,'Dosegnut kapacitet privatnog profila.')
        _write(path,state);return state,True

def manual_rows(core,first,last,state=None):
    current=state or load(core)
    rows=[]
    for r in current.manual:
        if str(first)<=r.date<=str(last) and r.measuredAtMs<=int(datetime.now(timezone.utc).timestamp()*1000):
            if datetime.fromtimestamp(r.measuredAtMs/1000,core.LOCAL_TZ).date().isoformat()!=r.date:raise problem(503,'Nesklad datuma ručnog mjerenja.')
            rows.append({**r.model_dump(),'source':'manual'})
    return rows

def merge_weight(core,first,last,result,state=None):
    # Garmin observations are copied, not edited. Date-only values rank below
    # explicit times on the same day. Equal timestamps preserve both; the most
    # recent deliberate manual correction is shown last (stable append order).
    original=result.get('data',[]) if result.get('ok') else []
    rows=[]
    for row in original:
        if not isinstance(row,dict):continue
        d=row.get('date');v=row.get('weightKg');ms=row.get('measuredAtMs')
        if not isinstance(d,str) or not str(first)<=d<=str(last) or type(v) not in (int,float) or not isfinite(v) or not 1<=v<=1000:continue
        rows.append({**row,'source':row.get('source') or 'garmin'})
    rows+=manual_rows(core,first,last,state)
    return sorted(rows,key=lambda r:(r['date'],r.get('measuredAtMs') or 0,r['source']=='manual'))

def reference_bands(core,end,state=None):
    from .vo2_rating_reference import rating_profile
    p=(state or load(core)).personal
    if not p.birthDate or not p.sex:return None
    return rating_profile({'ok':True,'data':{'sex':p.sex,'birthDate':p.birthDate}},None,end)

def latest_fitness_observation(core, through):
    """As-of view of owner-confirmed observations; never relabel an older day."""
    from . import mcp_rich_passive, mcp_profile_extra
    if not mcp_rich_passive.enabled(core) or through > core.iso_today():
        return None
    try:
        client, scope = mcp_rich_passive.context(core)
        if scope is None:
            return None
        first = through - timedelta(days=364)
        # Exact detail and lightweight history are independently retained.
        # Prefer details only for the SAME source day, never mix fields.
        candidates = []
        for priority, key in enumerate(('fitness_age_history', 'fitness_age')):
            for stamp, record in mcp_profile_extra._date_records(core, scope, key, first, through).items():
                if not record or record.get('coverage') != 'current':
                    continue
                row = record.get('data')
                if not isinstance(row, dict):
                    continue
                value = row.get('fitnessAge')
                if type(value) not in (int, float) or not isfinite(value) or not 0 < value <= 150:
                    continue
                day = civil(row.get('calendarDate'))
                if str(day) == stamp and first <= day <= through:
                    candidates.append((day, priority, record))
        if mcp_rich_passive.verified_scope(core, client) != scope or not candidates:
            return None
        _, priority, record = max(candidates, key=lambda x: (x[0], x[1]))
        return {'ok': True, 'data': record['data'], '_fetchedAt': record['observedAt'],
                '_noSourceRead': True, 'freshness': 'stale', 'partial': priority == 0}
    except (OSError, ValueError, TypeError, AttributeError, KeyError, OverflowError):
        return None


def latest_fitness_age(core, today):
    result = latest_fitness_observation(core, today)
    if not result:
        return None
    row = result['data']
    return {'date': row['calendarDate'], 'years': row['fitnessAge'], 'source': 'garmin'}


def muscle_estimate(personal: Personal, weight):
    """Lee et al. (2000), model 2, DOI 10.1093/ajcn/72.3.796. Age at weighing."""
    if (not isinstance(weight, dict) or not personal.birthDate or not personal.heightCm
            or personal.sex not in ('male','female')):
        return 'missing'
    kg = weight.get('weightKg')
    if type(kg) not in (int,float) or not 0 < kg <= 1000:
        return 'missing'
    try:
        born, day = civil(personal.birthDate), civil(weight.get('date'))
    except ValueError:
        return 'missing'
    age = day.year-born.year-((day.month,day.day) < (born.month,born.day))
    height = personal.heightCm/100
    if not 20 <= age <= 81 or not 20 <= kg/(height*height) < 30:
        return 'outside'
    base = .244*kg + 7.8*height + (6.6 if personal.sex=='male' else 0) - .098*age - 3.3
    # Endpoints span published group coefficients, not a confidence interval.
    low, high = base-1.2, base+1.4
    if low <= 0 or high >= kg:
        return 'outside'
    return dict(low=low, high=high, age=age)


def scale_composition(core, today):
    """A dated Garmin scale observation, independent of any manual weight."""
    from . import mcp_profile_refresh, mcp_rich_passive
    if not mcp_rich_passive.enabled(core):
        return None
    try:
        client, scope = mcp_rich_passive.context(core)
        if scope is None:
            return None
        rows = mcp_profile_refresh.read(core, scope, 'profile_body') or []
        days = {}
        for row in rows:
            day = civil(row['calendarDate'])
            if not today-timedelta(days=364) <= day <= today:
                continue
            # Garmin dateWeightList represents all three masses in grams.
            weight = row.get('weight')
            if type(weight) not in (int,float) or not 1000 <= weight <= 1_000_000:
                continue
            def kg(field):
                grams = row.get(field)
                return grams/1000 if type(grams) in (int,float) and 0 < grams < weight else None
            bone, muscle = kg('boneMass'), kg('muscleMass')
            if (bone or muscle) and (bone or 0)+(muscle or 0) <= weight/1000:
                days.setdefault(day,set()).add((bone,muscle))
        if mcp_rich_passive.verified_scope(core,client) != scope:
            return None
        # There is no within-day clock in this projection. Never mix readings
        # or choose between conflicting observations on the same date.
        fallback = None
        for day in sorted(days,reverse=True):
            if len(days[day]) != 1:
                continue
            bone, muscle = next(iter(days[day]))
            item = dict(date=str(day),boneMassKg=bone,muscleMassKg=muscle)
            if bone is not None:
                return item
            fallback = fallback or item
        return fallback
    except (OSError,ValueError,TypeError,AttributeError,KeyError,OverflowError):
        return None


def profile_view(core,state=None):
    from .vo2_profile import load as legacy_load,location as legacy_location
    from nutrition.local_garmin import weight_history
    state=state or load(core);today=core.iso_today();first=today-timedelta(days=365)
    result=weight_history(core,first,today)
    rows=merge_weight(core,first,today,result,state)
    all_manual=manual_rows(core,date(1900,1,1),today,state)
    if not rows and all_manual:rows=sorted(all_manual,key=lambda r:(r['date'],r['measuredAtMs']))
    legacy=legacy_load(legacy_location(core)).reference
    profile=state.personal
    if profile.birthDate or profile.sex and legacy and profile.sex!=legacy.sex:legacy=None
    bands=reference_bands(core,today,state)
    age=None
    if profile.birthDate:
        dob=civil(profile.birthDate); age=today.year-dob.year-((today.month,today.day)<(dob.month,dob.day))
    return {'revision':state.revision,'personal':profile.model_dump(),'age':age,'reference':bands,
            'legacyReference':legacy.model_dump() if legacy else None,
            'latestWeight':rows[-1] if rows else None,'weightHistory':[r for r in rows if r['date']>=str(today-timedelta(days=27))],
            'manualHistory':all_manual,'garminAvailable':bool(result.get('ok')),
            'fitnessAge':latest_fitness_age(core,today), 'scaleComposition':scale_composition(core,today),
            'muscleEstimate':muscle_estimate(profile, rows[-1] if rows else None)}

async def parse_body(request):
    if request.headers.get('content-type','').partition(';')[0].strip().lower()!='application/json':raise problem(415,'Zahtjev mora biti JSON.')
    try:
        raw=bytearray()
        async for part in request.stream():
            raw.extend(part)
            if len(raw)>MAX_BODY:raise problem(413,'Zahtjev je prevelik.')
        return Change.model_validate_json(raw)
    except ClientDisconnect:raise problem(400,'Zahtjev je prekinut.') from None
    except (ValidationError,ValueError):raise problem(422,'Provjeri unesene podatke.') from None

def register_user_profile(router,core):
    @router.get('/user-profile')
    def get_user_profile(request:Request,response:Response):
        _origin_guard(request,writing=False);response.headers.update(PRIVATE);return profile_view(core)
    @router.put('/user-profile')
    async def put_user_profile(request:Request,response:Response):
        _origin_guard(request,writing=True);change=await parse_body(request)
        state,ok=await run_in_threadpool(apply,core,change)
        view=await run_in_threadpool(profile_view,core,state)
        if not ok:return JSONResponse({'reason':'revision','current':view},status_code=409,headers=PRIVATE)
        response.headers.update(PRIVATE);return view
    @router.get('/user-profile/reference')
    def get_reference(date:date,request:Request,response:Response):
        _origin_guard(request,writing=False);response.headers.update(PRIVATE)
        if date>core.iso_today():raise problem(422,'Datum nije valjan.')
        state=load(core);return {'configured':bool(state.personal.birthDate and state.personal.sex),'profile':reference_bands(core,date,state)}

def backup_user_profile(core,destination):
    state=load(core)
    if state.revision=='empty':return None
    backup=_safe_path(core,Path(destination).with_suffix('.user-profile.json'))
    if backup.exists():raise problem(409,'Kopija profila već postoji.')
    _write(backup,state);return backup

def restore_user_profile(core,companion):
    state=load_path(_safe_path(core,Path(companion)),missing=False)
    path=location(core)
    with _exclusive(core,path):
        if path.exists():raise problem(409,'Profil već postoji. Obnova ga ne prepisuje.')
        saved=State(schemaVersion=1,revision=uuid4().hex,personal=state.personal,manual=state.manual)
        _write(path,saved);return saved
