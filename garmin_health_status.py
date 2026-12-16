"""Garmin Health Status GraphQL reads and validated daily summaries."""
from datetime import date, timedelta
from math import isfinite

FIELDS = "calendarDate outliersCount metrics { type value baselineLowerLimit baselineUpperLimit status }"


def read_week(api, through: date):
    dates = [(through - timedelta(days=i)).isoformat() for i in reversed(range(7))]
    parts = [f'd{i}: healthStatusSummary(calendarDate:"{day}") {{ {FIELDS} }}'
             for i, day in enumerate(dates)]
    response = api.query_garmin_graphql({"query": "query { " + " ".join(parts) + " }"})
    if response.get("errors"):
        raise ValueError("Incomplete response")
    result = []
    for i, day in enumerate(dates):
        record = response["data"][f"d{i}"]
        if record is None:
            record = {"calendarDate": day, "outliersCount": None, "metrics": []}
        if record.get("calendarDate") != day:
            raise ValueError("Calendar date mismatch")
        result.append(record)
    return result


TYPES = {"HR": "heart", "HRV": "hrv", "RESPIRATION": "respiration",
         "SKIN_TEMP_C": "temperature", "SPO2": "oxygen"}
STATUSES = {"IN_RANGE": "within", "ABOVE": "high", "BELOW": "low"}


def normalize_days(records):
    """Keep only the fields used by Health Status. Garmin owns each nightly range."""

    timeline = []
    for record in records:
        day = date.fromisoformat(record["calendarDate"])
        if timeline and day != date.fromisoformat(timeline[-1]["date"]) + timedelta(days=1):
            raise ValueError("Non-contiguous dates")
        readings = {}
        for m in record["metrics"] or []:
            kind = m["type"]
            if kind == "SKIN_TEMP_F":
                continue  # Same observation in a second unit.
            key = TYPES[kind]
            if key in readings:
                raise ValueError("Duplicate observation")
            value, low, high = m["value"], m["baselineLowerLimit"], m["baselineUpperLimit"]
            for number in (value, low, high):
                if number is None:
                    continue
                if type(number) not in (int, float) or not isfinite(number):
                    raise ValueError("Invalid measurement")
                if (key != "temperature" and number < 0) or (key == "oxygen" and number > 100):
                    raise ValueError("Invalid unit")
                digits = 1 if key in ("temperature", "respiration") else 0
                if round(number, digits) != number:
                    raise ValueError("Unexpected precision")
            if (low is None) != (high is None) or (low is not None and low > high):
                raise ValueError("Invalid bounds")
            if m["status"] == "UNKNOWN":
                if key != "temperature" and value == 0:
                    value = None
                status = "missing" if value is None else "unknown"
            else:
                status = STATUSES[m["status"]]
                if value is None or low is None or (value == 0 and key != "temperature"):
                    raise ValueError("Missing data for comparable measurement")
                relation = "low" if value < low else "high" if value > high else "within"
                if status != relation:
                    raise ValueError("Source status and displayed bounds differ")
            readings[key] = dict(value=value, low=low, high=high, status=status, count=None)
        for key in TYPES.values():
            readings.setdefault(key, dict(value=None, low=None, high=None, status="missing", count=None))
        total = record["outliersCount"]
        flagged = sum(r["status"] in ("low", "high") for r in readings.values())
        if total is None:
            if record["metrics"]:
                raise ValueError("Missing Garmin outlier count")
        elif type(total) is not int or total != flagged:
            raise ValueError("Outlier count mismatch")
        timeline.append(dict(date=day.isoformat(), outliers=total, readings=readings))
    return timeline


def normalize(records):
    timeline = normalize_days(records)
    if len(timeline) != 56 or not any(n["outliers"] is not None for n in timeline):
        raise ValueError("No complete reporting window")
    return timeline
