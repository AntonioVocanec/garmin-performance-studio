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
        self.ratio_generation = 0
        self.ratio_capability = False

    async def serve(self, executable: str, tokens: str, *, load_ratio=False, companion=None):
        self.loop = asyncio.get_running_loop()
        allowed = "get_sleep_data,get_heart_rates,get_daily_steps,get_stress_data,get_activity_exercise_sets"
        if load_ratio:
            allowed += ",get_studio_dated_load_ratio"
        command, args = (companion[0], ["-I", "-B", companion[1]]) if companion else (executable, [])
        params = StdioServerParameters(command=command, args=args, env={
            "GARMINTOKENS": tokens,
            "GARMIN_ENABLED_TOOLS": allowed,
        })
        while True:
            try:
                with open(os.devnull, "w") as discarded:
                    async with stdio_client(params, errlog=discarded) as streams:
                        async with ClientSession(*streams) as session:
                            async with asyncio.timeout(15):
                                await session.initialize()
                            if load_ratio:
                                from studio_analytics.load_ratio_history import CATALOG
                                try:
                                    async with asyncio.timeout(3):
                                        advertised = await session.list_tools()
                                    self.ratio_capability = any(
                                        tool.name == "get_studio_dated_load_ratio" and CATALOG in (tool.description or "")
                                        for tool in advertised.tools
                                    )
                                except Exception:
                                    self.ratio_capability = False
                            self.reconnect = asyncio.Event()
                            self.ratio_generation += 1
                            self.session = session
                            try:
                                await self.reconnect.wait()
                            finally:
                                self.session = None
                                self.reconnect = None
                                self.ratio_capability = False
            except Exception:
                logger.warning("Garmin MCP unavailable; using direct Garmin access.")
            await asyncio.sleep(60)

    async def ratio_status(self, day):
        """Background-only read through the configured trusted local MCP session."""
        from studio_analytics.load_ratio_history import ContractMissing, RateLimited, SourceAuthentication, SourceUnavailable
        session = self.session
        if session is None:
            raise SourceUnavailable
        if not self.ratio_capability:
            raise ContractMissing
        if time.monotonic() < self.retry_after:
            raise RateLimited
        from studio_diagnostics import observe
        observe("outbound MCP tool")
        try:
            async with asyncio.timeout(12):
                result = await session.call_tool("get_studio_dated_load_ratio", {"date": str(day)})
        except Exception as exc:
            # Do not reconnect or block the other dashboard MCP readers on this queue.
            raise SourceUnavailable from exc
        if len(result.content) != 1:
            raise SourceUnavailable
        raw = getattr(result.content[0], "text", "")
        if not isinstance(raw, str) or len(raw) > 65536:
            raise SourceUnavailable
        if result.isError or not raw.lstrip().startswith("{"):
            if re.search(r"\b429\b|too many requests", raw, re.I):
                self.retry_after = max(self.retry_after, time.monotonic() + 300)
                raise RateLimited
            if raw.strip() == "Error: Garmin authentication unavailable.":
                raise SourceAuthentication
            raise SourceUnavailable
        try:
            data = json.loads(raw)
        except ValueError:
            raise SourceUnavailable from None
        if not isinstance(data, dict):
            raise SourceUnavailable
        # A completed read may belong to a connection already retired by the
        # shared MCP reconnect loop. Do not write its same-day values. The
        # preceding error handling still honors a late upstream rate refusal.
        if session is not self.session or not self.ratio_capability:
            raise SourceUnavailable
        return data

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
