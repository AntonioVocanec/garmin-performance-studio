"""Weather in Bjelovar for today and the next seven Zagreb calendar days."""

from datetime import date, datetime, timedelta
from http.client import HTTPException
import json
import math
import re
from threading import Lock
from urllib.parse import urlencode
from urllib.request import urlopen
from zoneinfo import ZoneInfo

ZONE = ZoneInfo("Europe/Zagreb")
FORECAST_DAYS = 8
LOCAL_STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?")
FIELDS = {
    "code": "weather_code",
    "low": "temperature_2m_min",
    "high": "temperature_2m_max",
    "rainChance": "precipitation_probability_max",
}
HOURLY = {
    "temp": "temperature_2m", "rain": "precipitation_probability",
    "wind": "wind_speed_10m", "direction": "wind_direction_10m",
    "feels": "apparent_temperature", "gust": "wind_gusts_10m", "humidity": "relative_humidity_2m",
}
CURRENT = {**HOURLY, "code": "weather_code", "daylight": "is_day"}
URL = "https://api.open-meteo.com/v1/forecast?" + urlencode({
    "latitude": 45.90, "longitude": 16.84, "timezone": ZONE.key,
    "hourly": ",".join(HOURLY.values()),
    "current": ",".join(v for k, v in CURRENT.items() if k != "rain"),
    "forecast_days": FORECAST_DAYS, "daily": ",".join(FIELDS.values()),
})


class ForecastUnavailable(Exception):
    pass


def reading(value, key):
    if type(value) not in (int, float) or not math.isfinite(value):
        return None
    if key in ("rain", "humidity") and not 0 <= value <= 100:
        return None
    if key in ("wind", "gust") and value < 0:
        return None
    if key == "direction" and not 0 <= value <= 360:
        return None
    return value


def load_forecast(today: date) -> dict:
    with urlopen(URL, timeout=5) as response:
        payload = json.load(response)
    daily = payload.get("daily") if isinstance(payload, dict) else None
    dates = daily.get("time") if isinstance(daily, dict) else None
    # Keep a shorter seven-day response usable. T+7 must then stay unavailable.
    if (not isinstance(dates, list) or len(dates) not in (7, FORECAST_DAYS)
            or dates != [(today + timedelta(days=i)).isoformat() for i in range(len(dates))]):
        raise ValueError("Unexpected forecast dates")
    days = [{"date": day} for day in dates]
    for key, field in FIELDS.items():
        values = daily.get(field)
        if values is None:
            values = [None] * len(dates)
        if not isinstance(values, list) or len(values) != len(dates):
            raise ValueError("Unexpected daily series")
        for row, value in zip(days, values):
            valid = type(value) in (int, float) and math.isfinite(value)
            if valid and key == "rainChance":
                valid = 0 <= value <= 100
            row[key] = value if valid else None
    if not any(row[key] is not None for row in days for key in FIELDS):
        raise ValueError("Empty forecast")
    hourly = payload.get("hourly") if isinstance(payload.get("hourly"), dict) else {}
    by_date = {row["date"]: row for row in days}
    for row in days:
        row["hours"] = []
    current = payload.get("current") if isinstance(payload.get("current"), dict) else {}
    timestamp = current.get("time")
    current_row = None
    if isinstance(timestamp, str) and LOCAL_STAMP.fullmatch(timestamp) and timestamp[:10] == dates[0]:
        current_row = {k: reading(current.get(field), k) for k, field in CURRENT.items()}
        current_row["time"] = timestamp
    stamps = hourly.get("time")
    current_rain = []
    for i, stamp in enumerate(stamps if isinstance(stamps, list) else []):
        if (not isinstance(stamp, str) or not LOCAL_STAMP.fullmatch(stamp)
                or stamp[:10] not in by_date or stamp[14:16] != "00"):
            continue
        hour = {"time": stamp}
        for key, field in HOURLY.items():
            series = hourly.get(field)
            value = series[i] if isinstance(series, list) and i < len(series) else None
            hour[key] = reading(value, key)
        by_date[stamp[:10]]["hours"].append(hour)
        if current_row and stamp[:13] == timestamp[:13]:
            current_rain.append(hour["rain"])
    # Local timestamps without a UTC offset can repeat after the autumn clock change.
    # Keep both observations but avoid assigning one of them to the current reading.
    if current_row and len(current_rain) == 1:
        current_row["rain"] = current_rain[0]
    return {"days": days, "current": current_row}


class ForecastCache:
    def __init__(self):
        self.lock = Lock()
        self.saved_at: datetime | None = None
        self.data: dict = {}

    def get(self) -> dict:
        with self.lock:
            now = datetime.now(ZONE)
            same_day = self.saved_at is not None and self.saved_at.date() == now.date()
            stale = False
            if not same_day or now.timestamp() - self.saved_at.timestamp() >= 3600:
                try:
                    data = load_forecast(now.date())
                except (OSError, HTTPException, ValueError, OverflowError) as exc:
                    if not same_day or datetime.now(ZONE).date() != now.date():
                        raise ForecastUnavailable from exc
                    stale = True
                else:
                    if datetime.now(ZONE).date() != now.date():
                        raise ForecastUnavailable
                    self.data = data
                    self.saved_at = now
            return {**self.data, "updatedAt": self.saved_at.isoformat(), "stale": stale}


forecast = ForecastCache()
