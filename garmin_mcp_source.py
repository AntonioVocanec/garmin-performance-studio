"""Read-only Garmin MCP session shared by dashboard worker threads."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

logger = logging.getLogger(__name__)


class SourceLimited(Exception):
    """The MCP tool explicitly reported an upstream quota response."""


class GarminMcp:
    def __init__(self):
        self.session = None
        self.loop = None
        self.retry_after = 0.0
        self.reconnect = None

    async def serve(self, executable: str, tokens: str):
        self.loop = asyncio.get_running_loop()
        params = StdioServerParameters(command=executable, env={
            "GARMINTOKENS": tokens,
            "GARMIN_ENABLED_TOOLS": "get_sleep_data,get_heart_rates,get_daily_steps,get_stress_data",
        })
        while True:
            try:
                with open(os.devnull, "w") as discarded:
                    async with stdio_client(params, errlog=discarded) as streams:
                        async with ClientSession(*streams) as session:
                            async with asyncio.timeout(15):
                                await session.initialize()
                            self.reconnect = asyncio.Event()
                            self.session = session
                            try:
                                await self.reconnect.wait()
                            finally:
                                self.session = None
                                self.reconnect = None
            except Exception:
                logger.warning("Garmin MCP unavailable; using direct Garmin access.")
            await asyncio.sleep(60)

    def read(self, tool, arguments):
        session = self.session
        if session is None or time.monotonic() < self.retry_after:
            return None
        from studio_diagnostics import observe
        observe("outbound MCP tool")
        request = asyncio.run_coroutine_threadsafe(session.call_tool(tool, arguments), self.loop)
        try:
            result = request.result(timeout=4)
            if any((result.isError or getattr(item, "text", "").startswith("Error"))
                   and re.search(r"\b429\b|too many requests", getattr(item, "text", ""), re.I) for item in result.content):
                raise SourceLimited
            if result.isError or len(result.content) != 1:
                return None
            return json.loads(result.content[0].text)
        except SourceLimited:
            raise
        except (ValueError, AttributeError):
            return None
        except Exception:
            request.cancel()
            reconnect = self.reconnect
            if reconnect is not None and session is self.session:
                self.loop.call_soon_threadsafe(reconnect.set)
            self.retry_after = time.monotonic() + 30
            return None


client = GarminMcp()


def read_compatible(path, params):
    day = (params or {}).get("date")
    if day and path == "sleep-service/sleep/dailySleep":
        data = client.read("get_sleep_data", {"date": day})
        dto = data.get("dailySleepDTO") if isinstance(data, dict) else None
        if isinstance(dto, dict) and dto.get("calendarDate") == day and dto.get("sleepTimeSeconds") is not None:
            return data
    elif day and path == "wellness-service/wellness/dailyHeartRate":
        data = client.read("get_heart_rates", {"date": day})
        if isinstance(data, dict) and data.get("calendarDate") == day and data.get("restingHeartRate") is not None:
            return data
    elif re.fullmatch(r"wellness-service/wellness/dailyStress/\d{4}-\d{2}-\d{2}", path):
        day = path.rsplit("/", 1)[1]
        data = client.read("get_stress_data", {"date": day})
        if isinstance(data, dict) and data.get("calendarDate") == day and isinstance(data.get("bodyBatteryValuesArray"), list):
            return data
    elif path.startswith("usersummary-service/stats/steps/daily/"):
        start, end = path.rsplit("/", 2)[1:]
        data = client.read("get_daily_steps", {"start_date": start, "end_date": end})
        if isinstance(data, list) and data and all(
            isinstance(row, dict) and start <= str(row.get("calendarDate")) <= end
            and row.get("totalSteps") is not None for row in data
        ):
            return data
    return None
