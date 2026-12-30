"""Only read the public Croatia extract. Return map geometry in the selected route's drawing plane."""
from contextlib import closing
from math import isfinite
import sqlite3
from struct import error, iter_unpack, unpack_from

from . import period_archive_retention as retention

# Public OpenStreetMap extract, separate from both the app bundle and activity data.
URI=(retention.root()/'karte'/'croatia.offline.gpkg').absolute().as_uri()+'?mode=ro&immutable=1'
LAND={'forest':'forest','scrub':'forest','wood':'forest','nature_reserve':'forest',
      'park':'park','meadow':'grass','grass':'grass','recreation_ground':'park','cemetery':'park',
      'farmland':'farmland','vineyard':'farmland','orchard':'farmland','allotments':'farmland',
      'residential':'residential_area','industrial':'industrial','commercial':'industrial','retail':'industrial'}
PARKS={'park':'park','pitch':'pitch','stadium':'pitch','golf_course':'park','sports_centre':'pitch','playground':'park'}
ROADS={'motorway':'motorway','trunk':'motorway','primary':'primary','secondary':'secondary','tertiary':'tertiary',
       'residential':'street','unclassified':'street','living_street':'street','service':'service',
       'pedestrian':'service','cycleway':'cycleway','footway':'path','path':'path','steps':'path','bridleway':'path'}
LAYERS=('landuse_a','natural_a','pois_a','water_a','waterways','buildings_a','railways','roads','places')

def kind(layer,category):
    if layer=='landuse_a':return LAND.get(category)
    if layer=='natural_a':return 'beach' if category=='beach' else LAND.get(category)
    if layer=='pois_a':return PARKS.get(category)
    if layer=='water_a':return 'water'
    if layer=='waterways':return 'river' if category in ('river','canal') else 'stream'
    if layer=='buildings_a':return 'building'
    if layer=='railways':return 'rail'
    if layer=='roads':return 'path' if category.startswith('track') else ROADS.get(category.removesuffix('_link'))
    if category in ('city','town','suburb','village','hamlet'):return category

def rings(blob):
    # The prepared WGS84 GeoPackage contains little-endian 2D WKB.
    if blob[:3]!=b'GP\x00' or blob[3] not in (1,3):raise ValueError('geometry')
    pos=40 if blob[3]==3 else 8
    buf=memoryview(blob)
    def count():
        nonlocal pos
        n=unpack_from('<I',buf,pos)[0]
        pos+=4
        return n
    def line(n):
        nonlocal pos
        start=pos
        pos+=n*16
        if pos>len(buf):raise ValueError('short geometry')
        return iter_unpack('<dd',buf[start:pos])
    def read(depth=0):
        nonlocal pos
        if depth>1 or buf[pos]!=1:raise ValueError('WKB')
        pos+=1
        code=count()
        if code==1:yield line(1)
        elif code==2:yield line(count())
        elif code==3:
            for _ in range(count()):yield line(count())
        elif code in (5,6):
            for _ in range(count()):yield from read(depth+1)
        else:raise ValueError('geometry type')
    yield from read()
    if pos!=len(buf):raise ValueError('geometry size')

def clip(points,bounds):
    # Sutherland–Hodgman clipping bounds even large forest polygons and their holes.
    for d,edge,sign in bounds:
        if not points:break
        out=[]
        a=points[-1]
        inside=sign*(a[d]-edge)>=0
        for b in points:
            keep=sign*(b[d]-edge)>=0
            if inside!=keep:
                t=(edge-a[d])/(b[d]-a[d])
                out.append((a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])))
            if keep:out.append(b)
            a,inside=b,keep
        points=out
    return points

def vectors(db,frame,w,h):
    lon,lat,factor,unit=frame
    m=111195*unit
    if not all(map(isfinite,frame)) or not (0<m<300 and 0<factor<=1 and 13<lon<20 and 42<lat<47):
        return
    sx,sy=100*factor/unit,-100/unit
    xmin,xmax=lon-w*100/sx,lon+w*100/sx
    ymin,ymax=lat+h*100/sy,lat-h*100/sy
    bounds=((0,xmin,1),(0,xmax,-1),(1,ymin,1),(1,ymax,-1))
    extent=max(w,h)*m
    for layer in LAYERS:
        if layer=='buildings_a' and extent>1450:continue
        area=layer.endswith('_a')
        sql=f"""SELECT a.fclass,a.name,a.geom,i.xmin,i.xmax,i.ymin,i.ymax
            FROM idx_{layer} i CROSS JOIN gis_osm_{layer}_free a ON a.fid=i.fid
            WHERE i.xmin<=? AND i.xmax>=? AND i.ymin<=? AND i.ymax>=?"""
        if area:sql+=' AND (i.xmax-i.xmin>=? OR i.ymax-i.ymin>=?)'
        params=(xmax,xmin,ymax,ymin)
        if area:params+=(unit*1.1/factor,unit*1.1)
        for category,name,blob,l,r,b,t in db.execute(sql,params):
            k=kind(layer,category)
            if not k:continue
            if extent>16000 and k in ('path','service','farmland','building','pitch','grass'):continue
            if extent>32000 and k in ('street','cycleway','stream','industrial','hamlet'):continue
            lines=[]
            cut=area and (l<xmin or r>xmax or b<ymin or t>ymax)
            for points in rings(blob):
                if cut:points=clip(list(points),bounds)
                xy=[]
                for x,y in points:
                    u,v=round(25000+(x-lon)*sx),round(18000+(y-lat)*sy)
                    if len(xy)>=4 and abs(u-xy[-2])+abs(v-xy[-1])<10:
                        xy[-2:]=[u,v]
                    else:xy.extend((u,v))
                if len(xy)>=(6 if area else 2 if layer=='places' else 4):lines.append(xy)
            if lines:yield (k,(name or '')[:96] if layer in ('places','roads') else '',lines)

def packet(frame,w=350,h=300):
    if isinstance(frame,tuple):
        try:
            with closing(sqlite3.connect(URI,uri=True)) as db:
                db.execute('pragma trusted_schema=off')
                db.execute('pragma query_only=on')
                features=list(vectors(db,frame,w,h))
                if features:return dict(available=True,metersPerUnit=111195*frame[-1],features=features)
        except (sqlite3.Error,OSError,ValueError,TypeError,IndexError,error,OverflowError):
            pass
    return dict(available=False)
