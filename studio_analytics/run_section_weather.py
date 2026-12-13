"""Weather for a consented, exact distance window. Never reuse whole-run values."""
from collections import defaultdict
from threading import Lock

_WEATHER_LOCK=Lock()
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from . import run_weather
from .run_conditions import HOUR, MIN_COVERAGE, _blend, _project
from .run_sections import leg_range


def conditions(source, start, end):
    legs=source['legs']
    left,right=leg_range(legs,start,end)
    if left>=right or source.get('start') is None or source.get('end') is None:
        return None
    mid=legs[(left+right)//2]
    try:
        hours=run_weather.history(round(mid.lat,1),round(mid.lon,1),source['start'],source['end'])
    except (OSError,ValueError,OverflowError):
        return None
    if not hours:
        return None
    lengths=defaultdict(float)
    head=temp=wind_m=temp_m=0.
    for leg in legs[left:right]:
        a=max(start-leg.offset,0)
        b=min(end-leg.offset,leg.meters)
        if b<=a:
            continue
        dt=(leg.end-leg.start)/leg.meters
        cut=replace(leg,start=leg.start+a*dt,end=leg.start+b*dt,meters=b-a)
        wind=_project(cut,hours,lengths)
        if wind is not None:
            head+=wind[0]*(b-a)
            wind_m+=b-a
        midtime=(cut.start+cut.end)/2
        hour=int(midtime//HOUR)*HOUR
        if hour in hours and hour+HOUR in hours:
            value=_blend(hours[hour].temp,hours[hour+HOUR].temp,(midtime-hour)/HOUR)
            if value is not None:
                temp+=value*(b-a)
                temp_m+=b-a
    required=MIN_COVERAGE*(end-start)
    return dict(head=head/wind_m if wind_m>=required else None,
                temp=temp/temp_m if temp_m>=required else None)


def attach(report, sources, selected):
    info=report['section']
    start,end=info['offsetMeters'],info['endMeters']
    if report['anchor']['reason']:
        return
    def load(row):
        key=row['id']
        source=sources.get(key)
        if row.get('reason') or not source or not source['legs']:
            return
        with _WEATHER_LOCK:
            cache=source.get('_intervalWeather',{}).get((start,end))
        if cache:
            result=cache
        elif key in selected:
            result=conditions(source,start,end)
            if result and None not in result.values():
                with _WEATHER_LOCK:
                    saved=source.setdefault('_intervalWeather',{})
                    saved[(start,end)]=result
                    if len(saved)>12:
                        saved.pop(next(iter(saved)))
        else:
            return
        row['section']['weather']=result
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(load,[report['anchor'],*report['candidates']]))
