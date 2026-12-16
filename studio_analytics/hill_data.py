"""Normalize Garmin readings and estimate ascents separately from the reported scores."""
from bisect import bisect_left, bisect_right
from datetime import date, timedelta
from hashlib import sha256
from itertools import pairwise
from math import floor
import math
from statistics import median

KINDS = {
    "running": "run", "trail_running": "run", "track_running": "run",
    "walking": "walk", "hiking": "hike", "ultra_run": "run",
}


def number(n):
    return round(n, 3) if type(n) in (float, int) and math.isfinite(n) else None


def samples(raw):
    columns = {m["key"]: m["metricsIndex"] for m in raw["metricDescriptors"]}
    keys = ["sumDistance", "sumElapsedDuration", "directElevation", "directHeartRate"]
    if not all(k in columns for k in keys[:3]):
        return []
    result = []
    for row in raw["activityDetailMetrics"]:
        m = row.get("metrics") or []
        result.append([number(m[columns[k]]) if k in columns and 0 <= columns[k] < len(m) else None for k in keys])
    return result


def blocks(samples):
    """Split at missing samples, pauses, resets and implausible jumps."""
    block = []
    for row in samples:
        d, t, z, hr = row
        if d is None or t is None or z is None or d < 0:
            if block:
                yield block
            block = []
            continue
        if block:
            dx = d - block[-1][0]
            dt = t - block[-1][1]
            if not (0 < dt <= 10 and 0 <= dx <= min(25, 10 * dt)) or abs(z - block[-1][2]) > 5:
                yield block
                block = []
        block.append(row)
    if block:
        yield block


def intervals(block, size=100):
    distances = [p[0] for p in block]

    def at(m):
        j = bisect_left(distances, m)
        if j == 0:
            if distances[0] - m > 5:
                return None
            seconds = block[0][1]
        elif j == len(block):
            return None
        else:
            d, t, _, _ = block[j-1]
            seconds = t + (m-d)/(distances[j]-d) * (block[j][1]-t)
        nearby = block[bisect_left(distances, m-10):bisect_right(distances, m+10)]
        if len(nearby) < 2:
            return None
        return seconds, median(p[2] for p in nearby)

    first = max(0, floor((distances[0]-5)/size)*size)
    prev = at(first)
    for end in range(first+size, floor(distances[-1])+1, size):
        start = end-size
        left, prev = prev, at(end)
        if left is None or prev is None:
            continue
        seconds = prev[0] - left[0]
        if not size/10 <= seconds <= size*1.5:
            continue
        span = block[max(0,bisect_left(distances,start)-1):bisect_right(distances,end)+1]
        covered = total = 0
        stationary = 0
        for a,b in pairwise(span):
            dt = min(b[1],prev[0]) - max(a[1],left[0])
            if dt <= 0:
                continue
            stationary = stationary + dt if b[0] == a[0] else 0
            if stationary > 3:
                break
            if a[3] is not None and 30 <= a[3] <= 230:
                total += dt * a[3]
                covered += dt
        if stationary > 3:
            continue
        hr = round(total/covered) if covered >= .8*seconds else None
        yield dict(start=start, gain=round(prev[1]-left[1], 2), seconds=round(seconds,2),
                   hr=hr, hr_time=covered, hr_total=total, duration=seconds,
                   z0=round(left[1],1), z1=round(prev[1],1))


def analyze(session, rows):
    profile = [None] * (int((session["distance"] or 0)//100)+1)
    climbs = []
    valid = set()
    for block in blocks(rows):
        climb = None
        for part in intervals(block):
            i = part["start"]//100
            if i+1 >= len(profile) or i in valid:
                continue
            valid.add(i)
            profile[i:i+2] = part["z0"], part["z1"]
            if part["gain"] <= 2:
                continue
            if not climb or climb["start"]+len(climb["bins"])*100 != part["start"]:
                climb = dict(start=part["start"], bins=[], hr_time=0, hr_total=0, duration=0)
                climbs.append(climb)
            for key in ("hr_time", "hr_total", "duration"):
                climb[key] += part[key]
            climb["bins"].append([part["gain"],part["seconds"],part["hr"]])
    for c in climbs:
        bins = c["bins"]
        c["length"] = 100*len(bins)
        c["gain"] = round(sum(b[0] for b in bins), 2)
        duration, covered, total = c.pop("duration"), c.pop("hr_time"), c.pop("hr_total")
        c["seconds"] = round(duration, 2)
        c["hr"] = round(total/covered) if covered >= duration*.8 else None
    # Store only relative elevations. No coordinates, raw timestamps, account or device IDs.
    base = next((h for h in profile if h is not None),0)
    return dict(date=session["date"], kind=session["kind"], distance=round(session["distance"] or 0),
                gain=session["gain"], covered=100*len(valid), climbs=climbs,
                breaks=[i+1 for i in range(len(profile)-1) if i not in valid],
                profile=[round(h-base,1) if h is not None else None for h in profile])


def score_value(n):
    value = number(n)
    if value is not None and 0 <= value <= 100 and value == int(value):
        return int(value)
    return None


def readings(raw, metrics, start, end):
    vo2 = {}
    for entry in metrics:
        if not isinstance(entry, dict) or not isinstance(entry.get("generic"), dict):
            continue
        row = entry["generic"]
        v = number(row.get("vo2MaxPreciseValue")) or number(row.get("vo2MaxValue"))
        if v and 0 < v <= 120 and isinstance(row.get("calendarDate"), str):
            vo2[row.get("calendarDate")] = v
    scores = {}
    for r in raw["hillScoreDTOList"]:
        if not isinstance(r, dict) or not isinstance(r.get("calendarDate"), str):
            continue
        d = r["calendarDate"]
        if (start <= d <= end and (d not in scores or scores[d]["score"] is None
                or (r.get("primaryTrainingDevice") is True and score_value(r.get("overallScore")) is not None))):
            scores[d] = {key: score_value(r.get(field)) for key, field in (
                ("score", "overallScore"), ("strength", "strengthScore"), ("endurance", "enduranceScore"))}
    days = []
    for i in range(90):
        d = (date.fromisoformat(start) + timedelta(days=i)).isoformat()
        fields = scores.get(d, {})
        days.append(dict(date=d, vo2=vo2.get(d), **{k: fields.get(k) for k in ("score", "strength", "endurance")}))
    if not any(d["score"] is not None for d in days):
        raise ValueError("No Hill Score records")
    return days


def activities(rows, start, end):
    sessions = {}
    for r in rows:
        if not isinstance(r, dict) or not isinstance(r.get("activityType"), dict):
            continue
        kind = KINDS.get((r.get("activityType") or {}).get("typeKey"))
        d = (r.get("startTimeLocal") or "")[:10]
        if not kind or not start <= d <= end or r.get("startLatitude") is None:
            continue
        key = str(r.get("activityId", ""))
        if not key.isascii() or not key.isdigit() or not 0 < (number(r.get("distance")) or 0) <= 2000000:
            continue
        file = sha256(key.encode()).hexdigest()[:20] + ".json"
        sessions[key] = dict(date=d, kind=kind, file=file, distance=number(r.get("distance")),
                             gain=number(r.get("elevationGain")))
    return sorted(sessions.items(), key=lambda item: item[1]["date"], reverse=True)
