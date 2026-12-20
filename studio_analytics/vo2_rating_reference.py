"""Private in-process projection from existing successful Garmin Settings read.
Never returns identifiers, date of birth or a personal measurement.
"""
from datetime import date, timedelta


def _fresh(result):
    return (isinstance(result, dict) and result.get("ok") is True
            and not result.get("_pending") and not result.get("partial")
            and result.get("freshness") not in {"stale", "expired", "error"})


def _civil(value):
    if not isinstance(value, str) or len(value) != 10:
        return None
    try:
        day = date.fromisoformat(value)
        return day if day.isoformat() == value else None
    except ValueError:
        return None


def rating_profile(settings, fitness, end):
    if not _fresh(settings) or type(end) is not date:
        return None
    raw = settings.get("data")
    if not isinstance(raw, dict):
        return None
    # Garmin settings put these in userData; accept the flat profile form as
    # well, but never silently override a conflict between the two.
    scopes = [raw]
    if isinstance(raw.get("userData"), dict):
        scopes.append(raw["userData"])
    sexes = {str(r[k]).strip().lower() for r in scopes for k in ("gender", "sex") if r.get(k) is not None}
    if len(sexes) != 1 or not sexes.issubset({"male", "female"}):
        return None
    sex = sexes.pop()
    births = [_civil(r[k]) for r in scopes for k in ("birthDate", "dateOfBirth") if r.get(k) is not None]
    if births:
        dob = births[0]
        if dob is None or any(d != dob for d in births) or dob > end:
            return None
        rows = []
        for n in range(364, -1, -1):
            d = end - timedelta(days=n)
            age = d.year - dob.year - ((d.month, d.day) < (dob.month, dob.day))
            if not 20 <= age < 80:
                continue
            band = age // 10 * 10
            if rows and rows[-1]["band"] == band:
                rows[-1]["to"] = d.isoformat()
            else:
                rows.append({"from": d.isoformat(), "to": d.isoformat(), "band": band})
        return {"sex": sex, "bands": rows} if rows else None
    # Without DOB, a dated chronological-age reading proves exactly one day.
    # An un-dated/cached age, fitness age and today's age prove no past bucket.
    data = fitness.get("data") if _fresh(fitness) else None
    if not isinstance(data, dict):
        return None
    stamp = _civil(data.get("calendarDate"))
    age = data.get("chronologicalAge")
    if (stamp != end or isinstance(age, bool) or not isinstance(age, (int, float))
            or not 20 <= age < 80 or not float(age).is_integer()):
        return None
    return {"sex": sex, "bands": [{"from": end.isoformat(), "to": end.isoformat(), "band": int(age)//10*10}]}
