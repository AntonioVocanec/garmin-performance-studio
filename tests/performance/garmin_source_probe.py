"""Count upstream reads through the real daily route and cache with synthetic transport."""
import json
import sys
from datetime import date
from pathlib import Path
from unittest.mock import patch

from fastapi import APIRouter

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import server
from nutrition.garmin_adapter import attach_energy_routes


def measure():
    router = APIRouter()
    attach_energy_routes(router, server, None, lambda work: work())
    energy = next(route.endpoint for route in router.routes if route.name == 'energy')
    samples = []
    with patch.object(server.garmin_mcp_source, 'read_compatible', return_value=[]) as transport, \
            patch.object(server, 'garmin_get', side_effect=AssertionError('unexpected network')):
        for index in range(20):
            day = date(2025, 6, index+1)
            for scenario, force in [('cold', False), ('warm', False), ('explicit-refresh', True)]:
                before = transport.call_count
                energy(day, daily=True, force=force)
                samples.append({'scenario': scenario, 'reads': transport.call_count-before})
    return samples


if __name__ == '__main__':
    print(json.dumps(measure()))
