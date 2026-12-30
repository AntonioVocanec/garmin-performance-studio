"""Synthetic binary FIT builder for MCP-13; no real Garmin or user data."""
import struct
from datetime import datetime,timezone

FIT_EPOCH=631065600
START=int(datetime(2026,12,24,9,tzinfo=timezone.utc).timestamp())
CRC_TABLE=(0x0000,0xCC01,0xD801,0x1400,0xF001,0x3C00,0x2800,0xE401,
           0xA001,0x6C00,0x7800,0xB401,0x5000,0x9C01,0x8801,0x4400)


def crc(data,value=0):
    for byte in data:
        tmp=CRC_TABLE[value&0xf];value=(value>>4)&0xfff;value^=tmp^CRC_TABLE[byte&0xf]
        tmp=CRC_TABLE[value&0xf];value=(value>>4)&0xfff;value^=tmp^CRC_TABLE[(byte>>4)&0xf]
    return value


def definition(local,number,fields):
    # normal header, architecture little-endian, standard FIT known fields.
    return struct.pack('<BBBH B',0x40|local,0,0,number,len(fields))+b''.join(bytes(f) for f in fields)


def build_fit(seconds=900,*,times=None,timer=None,sport=1,record_count=None,multisport=False,dynamics=False):
    if times is None:
        times=range(seconds+1) if record_count is None else range(record_count)
    times=list(times)
    if timer is None:timer=seconds
    chunks=[definition(0,20,[(253,4,0x86),(5,4,0x86),(3,1,0x02),(73,4,0x86),(6,2,0x84),
                              (78,4,0x86),(2,2,0x84),(7,2,0x84),(4,1,0x02),(53,1,0x02),(0,4,0x85)]
                              + ([(f,2,0x84) for f in (85,41,39,83)] if dynamics else [])),
            definition(1,18,[(2,4,0x86),(253,4,0x86),(5,1,0x00),(6,1,0x00),(7,4,0x86),(8,4,0x86),(9,4,0x86)])]
    start=START-FIT_EPOCH
    def record(t,dist):
        raw=struct.pack('<BII BIHIHHBBi',0,start+t,dist*100,120+t%30,3011,3000,3250,3250,0 if t%2 else 230,82,32,987654)
        return raw+struct.pack('<HHHH',10930,2712,730,668 if t else 65535) if dynamics else raw
    def session(lo,hi,sport_,timer_,distance_):
        return struct.pack('<BIIBBIII',1,start+lo,start+hi,sport_,0,(hi-lo)*1000,timer_*1000,distance_*100)
    if multisport:
        assert seconds==600
        # Distances restart on the next sport. Boundary timestamps are not
        # duplicated; transitions really are separate FIT session rows.
        chunks.extend(record(t,t*3) for t in range(0,201));chunks.append(session(0,200,1,200,600))
        chunks.extend(record(t,0) for t in range(201,221));chunks.append(session(200,220,3,20,0))
        chunks.extend(record(t,(t-220)*3) for t in range(221,601));chunks.append(session(220,600,2,380,1140))
    else:
        chunks.extend(record(t,t*3) for t in times);chunks.append(session(0,seconds,sport,timer,seconds*3))
    payload=b''.join(chunks);header=struct.pack('<BBHI4s',12,0x20,100,len(payload),b'.FIT')
    return header+payload+struct.pack('<H',crc(header+payload))
