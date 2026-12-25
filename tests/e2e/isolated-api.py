"""Loopback-only Playwright worker. Serve the built UI and selected local APIs."""
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading

import uvicorn
from fastapi.responses import Response

ROOT = Path(__file__).resolve().parents[2]


def main():
    (ROOT / 'tmp').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT/'tmp', prefix='qa-worker-') as folder, socket.socket() as sock:
        base = int(os.getenv('QA_PORT', '18100'))
        first, stop = (base + 1, base + 10) if 18100 <= base <= 18227 else (18101, 18237)
        for port in range(first, stop):
            try:
                sock.bind(('127.0.0.1', port))
                break
            except OSError:
                continue
        else:
            raise RuntimeError('No free local QA port')
        os.environ.update(GARMIN_DASHBOARD_DB_PATH=str(Path(folder)/'archive.sqlite3'),
                          GARMIN_DASHBOARD_BACKUP_DIR=str(Path(folder)/'backup'),
                          GARMIN_DASHBOARD_HOST='127.0.0.1', GARMIN_DASHBOARD_PORT=str(port),
                          GARMIN_MCP_EXECUTABLE='', GARMIN_CONNECT_TOKEN_PATH=str(Path(folder)/'no-token'))
        os.environ.update(LOCALAPPDATA=folder, GPS_USDA_CATALOG_ROOT=str(Path(folder)/'usda'),
                          DSLD_CATALOG_PATH=str(Path(folder)/'dsld.sqlite3'), OPENAI_API_KEY='')

        def offline(event, args):
            if event in ('socket.connect', 'socket.getaddrinfo'):
                dest = args[1][0] if event == 'socket.connect' else args[0]
                if dest not in ('127.0.0.1', '::1', 'localhost'):
                    raise OSError('External networking is disabled in this test')

        sys.addaudithook(offline)
        sys.path.insert(0, str(ROOT))
        from app import app, core
        if os.getenv('GPS_QA_DIST_ROOT'):
            core.ROOT = Path(os.environ['GPS_QA_DIST_ROOT']).resolve(strict=True)
        core.initialize_archive()

        # No background jobs or provider calls, even if a browser mock is missing.
        async def local_only(scope, receive, send):
            path = scope['path']
            local = (path in ('/api/analytics/vo2-profile', '/api/analytics/nutrition-patterns',
                              '/api/analytics/training-nutrition')
                     or path.startswith('/api/nutrition/')
                     or path.startswith('/api/lab-reports') and not path.endswith('/analyze'))
            if path.startswith('/api/') and not local:
                return await Response(status_code=503)(scope, receive, send)
            return await app(scope, receive, send)

        server = uvicorn.Server(uvicorn.Config(local_only, lifespan='off', log_level='error',
                                              timeout_graceful_shutdown=3, ws='none'))

        def shutdown_on_disconnect():
            sys.stdin.read()
            server.should_exit = True

        threading.Thread(target=shutdown_on_disconnect, daemon=True).start()
        sock.listen()
        print(f'http://127.0.0.1:{port}', flush=True)
        server.run(sockets=[sock])


if __name__ == '__main__':
    main()
