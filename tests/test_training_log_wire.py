"""Training-log API response stays private, complete, and cheap on the ASGI loop."""
import sqlite3
import threading
import unittest
from contextlib import closing, contextmanager
from datetime import date
from unittest.mock import patch

from httpx import ASGITransport, AsyncClient

import app


class TrainingLogWireTests(unittest.IsolatedAsyncioTestCase):
    async def test_no_generic_main_loop_json_walk_or_change_to_wire_contract(self):
        import fastapi.routing as routing
        from studio_analytics.training_log import training_log

        day = date(2024, 12, 31)
        answer = {"ok": True, "date": str(day), "activities": [
            {"id": "test", "name": "Četvrtak", "distanceMeters": 0.0, "trainingLoad": None}
        ], "olderActivities": [], "coverage": {"2024-12-30": False}, "history": [],
            "calendarGoalStart": {"date": "2024-01-01", "verified": False, "activities": []}}
        chronic = {"chronicSnapshot": {"state": "unavailable"}, "chronicObservations": []}
        loop_owner = threading.get_ident()
        loop_walks = []
        encoder = routing.jsonable_encoder

        def observe(value, *args, **kwargs):
            if isinstance(value, dict) and "activities" in value and threading.get_ident() == loop_owner:
                loop_walks.append(True)
            return encoder(value, *args, **kwargs)

        @contextmanager
        def db():
            with closing(sqlite3.connect(":memory:")) as connection:
                yield connection

        with (patch.object(app.core, "archive_connection", db),
              patch("studio_analytics.training_log.training_log", autospec=training_log, return_value=answer) as local,
              patch("studio_analytics.chronic_snapshot.view", return_value=chronic),
              patch.object(routing, "jsonable_encoder", observe)):
            async with AsyncClient(transport=ASGITransport(app=app.app), base_url="http://fixture.invalid") as client:
                good = await client.get("/api/analytics/training-log?day=2024-12-31&calendarGoalStart=true")
                chart = await client.get("/api/analytics/training-log?day=2024-12-31&includeOlder=false")
                bad = await client.get("/api/analytics/training-log?day=1850-01-01")
        self.assertEqual(good.status_code, 200)
        self.assertEqual(good.headers["cache-control"], "private, no-store")
        self.assertEqual(good.headers["content-type"], "application/json")
        self.assertEqual(good.json(), {**answer, **chronic})
        self.assertEqual(bad.status_code, 422)
        self.assertEqual(chart.status_code, 200)
        self.assertEqual(local.call_count, 2)
        self.assertTrue(local.call_args_list[0].kwargs["calendar_goal_start"])
        self.assertTrue(local.call_args_list[0].kwargs["include_older"])
        self.assertFalse(local.call_args_list[1].kwargs["include_older"])
        self.assertEqual(loop_walks, [], "Do not recursively encode the annual archive on the event loop.")
