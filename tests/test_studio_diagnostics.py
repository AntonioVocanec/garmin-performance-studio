import asyncio
import unittest

from garmin_reads import GarminReadPool
from studio_diagnostics import RequestTiming, request_id, snapshot


class DiagnosticsTest(unittest.TestCase):
    def test_request_id_propagates_to_workers_without_logging_raw_url(self):
        replies = []
        ids = []
        pool = GarminReadPool(1, 1)

        async def handler(scope, receive, send):
            ids.append(pool.submit('test', request_id.get).result(timeout=2))
            await send({'type':'http.response.start', 'status':503, 'headers':[]})

        async def capture(message):
            replies.append(message)

        try:
            asyncio.run(RequestTiming(handler)({'type':'http','path':'/api/private-marker',
                                               'query_string':b'secret-marker'}, None, capture))
        finally:
            pool.executor.shutdown()
        self.assertEqual(dict(replies[0]['headers'])[b'x-request-id'].decode(), ids[0])
        entry = snapshot()['recent'][-1]
        self.assertEqual(entry['requestId'], ids[0])
        self.assertTrue(entry['error'])
        self.assertNotIn('private-marker', str(entry))
        self.assertNotIn('secret-marker', str(entry))
        self.assertIsNone(request_id.get())
