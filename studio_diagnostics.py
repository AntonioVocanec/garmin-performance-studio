"""Process-local bounded telemetry. Only program-defined labels enter the report."""
from collections import deque
from contextvars import ContextVar
from datetime import datetime, timezone
from threading import Lock
from time import monotonic
from uuid import uuid4

from studio_history import HourlyHistory

history = HourlyHistory()
request_id = ContextVar('studio_request_id', default=None)
_started = monotonic()
_lock = Lock()
_metrics = {}
_recent = deque(maxlen=64)


def observe(label, elapsed=0., *, error=False, threshold=.25):
    ms = round(1000 * elapsed, 2)
    history.observe(label, ms, error, elapsed >= threshold)
    with _lock:
        item = _metrics.setdefault(label, [0, 0., 0.])
        item[0] += 1
        item[1] += ms
        item[2] = max(item[2], ms)
        if error or elapsed >= threshold:
            _recent.append(dict(at=datetime.now(timezone.utc).isoformat(timespec='seconds'),
                                operation=label, ms=ms, requestId=request_id.get(), error=error))


def snapshot():
    with _lock:
        return {'uptimeSeconds': int(monotonic()-_started),
                'operations': {k:dict(count=n, meanMs=round(total/n,2), maxMs=peak)
                               for k,(n,total,peak) in _metrics.items()}, 'recent':list(_recent)}


class RequestTiming:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or not scope['path'].startswith('/api/'):
            return await self.app(scope, receive, send)
        ident = uuid4().hex
        token = request_id.set(ident)
        started = monotonic()
        status = 500

        async def send_with_id(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
                route = getattr(scope.get('route'), 'path', 'unmatched')
                observe('headers '+route, monotonic()-started, threshold=1.)
                message.setdefault('headers', []).append((b'x-request-id', ident.encode()))
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            # Starlette's registered route template has no actual IDs or query values.
            route = getattr(scope.get('route'), 'path', 'unmatched')
            observe('api '+route, monotonic()-started, error=status>=500, threshold=1.)
            request_id.reset(token)
