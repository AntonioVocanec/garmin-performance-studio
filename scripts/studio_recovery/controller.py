"""Independent loopback-only recovery for the existing Windows Studio task."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler

from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.responses import HTMLResponse, JSONResponse
from starlette.routing import Route

PORT = 8791
PREFIX = '/studio-recovery/'
LOCAL = f'http://127.0.0.1:{PORT}'
UI = 'http://127.0.0.1:8787'
COOKIE = 'studio_recovery'
MAX_AGE = 90 * 86400
HERE = Path(__file__).resolve().parent


def digest(value):
    return hashlib.sha256(value if isinstance(value, bytes) else value.encode()).hexdigest()


def read(path):
    if path.is_symlink() or path.is_junction() or path.stat().st_size > 4_000_000:
        raise ValueError('Unsafe file')
    return json.loads(path.read_bytes())


def write(path, data):
    if path.is_symlink() or path.is_junction():
        raise ValueError('Unsafe file')
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(json.dumps(data, sort_keys=True).encode())
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def live_state():
    # A timeout, proxy HTML or occupied port is never permission to start.
    with socket.socket() as sock:
        sock.settimeout(3)
        if sock.connect_ex(('127.0.0.1', 8787)) in (10061, 111):
            return 'absent'
    with build_opener(ProxyHandler({}), NoRedirect()).open(UI+'/api/source-refresh',timeout=2) as reply:
        state = json.loads(reply.read(32768))
    if state.get('enabled') is not True or not state.get('registered'):
        return 'unknown'
    if state.get('paused') or state.get('pauseRequested'):
        return 'maintenance'
    if state.get('activeCycle') or state.get('pending') or state.get('running'):
        return 'busy'
    return 'running' if state.get('running') is False else 'unknown'


class Publishing(Exception):
    pass


@contextmanager
def publish_lock(base):
    """Same byte as production_publish.py. Never create or reset a missing lock."""
    import msvcrt
    path = base/'studio-production-publish/lock/publish.lock'
    if path.is_symlink() or path.stat().st_size != 1:
        raise ValueError('Cannot establish publication state')
    with path.open('r+b') as f:
        try:
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as exc:
            raise Publishing from exc
        try:
            yield
        finally:
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)


def task(config, action):
    script = (HERE/'task.ps1').read_bytes()
    if digest(script) != config['scriptHash'] or action not in ('start','check'):
        raise ValueError('Unverified task')
    env = dict(os.environ, STUDIO_ACTION=action, STUDIO_TASK_PIN=config['taskHash'],
               STUDIO_TARGET=config['root'], STUDIO_LAUNCHER_PIN=config['launcherHash'],
               STUDIO_PYTHON_PIN=config['pythonHash'])
    powershell = Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
    proc = subprocess.run([str(powershell),'-NoProfile','-NonInteractive','-Command',script.decode('utf-8')],
                          env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=16,
                          creationflags=subprocess.CREATE_NO_WINDOW)
    return ('starting' if action=='start' else 'stopped') if proc.returncode==0 and proc.stdout.strip()==(
        b'starting' if action=='start' else b'stopped') else 'unknown'


def safe_to_start(base, config):
    root = Path(config['root'])
    html = (root/'dist/index.html').read_bytes()
    ids = re.findall(rb'<meta name="gps-production-release-id" content="(GPS-[a-zA-Z0-9-]+)">', html)
    if len(ids)!=1:
        return False
    release = ids[0].decode('ascii')
    manifest = read(base/release/'release-manifest.json')
    if manifest['release']!=release or manifest['frontendFilesSha256']['index.html']!=digest(html):
        return False
    for name,pair in manifest['inheritedRuntimeDelta'].items():
        item = (root/name).resolve()
        if not item.is_relative_to(root) or (digest(item.read_bytes()) if item.is_file() else None)!=pair[1]:
            return False
    guard = read(root/'garmin-dashboard.sqlite3-run-data/garmin-mcp-source-guard.json')
    queue = read(root/'garmin-dashboard.sqlite3-mcp-refresh.json')
    if (guard.get('phase')!='clear' or type(guard.get('reservedLogicalAttempts')) is not int
            or queue.get('schema')!=1 or not queue.get('jobs')):
        return False
    return all(job['state'] in ('received','empty','deferred') for job in queue['jobs'].values())


class Control:
    def __init__(self, path):
        self.home = path
        self.base = path.parent
        self.cfg = read(path/'settings.json')
        self.mode = path/'mode.json'
        self.devices = path/'paired.json'
        self.lock = threading.RLock()
        self.pin = None
        self.challenges = {}

    def inspect(self, start=False):
        if not self.lock.acquire(blocking=False):
            return 'unknown'
        try:
            with publish_lock(self.base):
                mode = read(self.mode)
                if mode['state']=='maintenance':
                    return 'maintenance'
                if mode['state']!='ready':
                    return 'unknown'
                live = live_state()
                if live!='absent':
                    return live
                if time.time() < mode['nextStart']:
                    return 'starting'
                if not safe_to_start(self.base,self.cfg):
                    return 'unknown'
                if start:
                    # Persist the cooldown before dispatch, including ambiguous
                    # Windows acknowledgements. Re-check under the same lock.
                    write(self.mode,dict(state='ready',nextStart=time.time()+90))
                return task(self.cfg, 'start' if start else 'check')
        except Publishing:
            return 'maintenance'
        except Exception:
            return 'unknown'
        finally:
            self.lock.release()

    def maintenance(self, begin):
        # A local CLI only. No HTTP endpoint can change maintenance state.
        with self.lock, publish_lock(self.base):
            current = read(self.mode)
            if begin and current['state']=='ready' and live_state()=='running':
                write(self.mode, dict(state='maintenance',nextStart=0))
            elif not begin and current['state']=='maintenance' and live_state() in ('running','busy'):
                write(self.mode,dict(state='ready',nextStart=0))
            else:
                raise RuntimeError('Check worker and maintenance state')

    def allowed(self, request):
        if not request.client or request.client.host!='127.0.0.1':
            return None
        headers=request.headers
        if len(headers.getlist('host'))!=1 or len(headers.getlist('origin'))>1:
            return None
        host=headers['host'].lower()
        if host==LOCAL[7:]:
            if any(k.startswith(('tailscale-','x-forwarded-')) or k=='forwarded' for k in headers):
                return None
            return LOCAL
        login=headers.getlist('tailscale-user-login')
        if (host in (self.cfg['host'],self.cfg['host']+':443') and len(login)==1
                and secrets.compare_digest(digest(login[0].casefold()),self.cfg['ownerHash'])):
            return 'https://'+self.cfg['host']
        return None

    def paired(self, token, origin):
        if not token:
            return False
        return read(self.devices).get(digest(origin+'|'+token),0)>time.time()

    def grant(self, response, origin):
        now=time.time()
        paired={k:v for k,v in read(self.devices).items() if v>now}
        if len(paired)>=12:
            return False
        token=secrets.token_urlsafe(32)
        paired[digest(origin+'|'+token)]=now+MAX_AGE
        write(self.devices,paired)
        response.set_cookie(COOKIE,token,max_age=MAX_AGE,path=PREFIX,secure=origin!=LOCAL,
                            httponly=True,samesite='strict')
        return True

    def action(self, action, origin, token, body):
        with self.lock:
            local=origin==LOCAL
            now=time.monotonic()
            paired=self.paired(token, origin)
            if action=='pair' and not paired:
                if not local:
                    code=body.get('code')
                    if not self.pin or now >= self.pin[1] or self.pin[2] <= 0:
                        return error(403)
                    self.pin[2] -= 1
                    if not isinstance(code,str) or not re.fullmatch('[0-9]{8}',code) or not secrets.compare_digest(
                            digest(code),self.pin[0]):
                        return error(403)
                    self.pin=None
                reply=JSONResponse({'paired':True})
                return reply if self.grant(reply,origin) else error(409)
            if not paired:
                return error(403)
            if action=='invite' and local:
                code=f'{secrets.randbelow(100_000_000):08d}'
                self.pin=[digest(code),now+180,5]
                return JSONResponse({'code':code})
            if action=='revoke':
                keys=read(self.devices)
                if local:
                    keys={}
                    self.pin=None
                    self.challenges.clear()
                else:
                    keys.pop(digest(origin+'|'+token),None)
                write(self.devices,keys)
                reply=JSONResponse({'paired':False})
                reply.delete_cookie(COOKIE,path=PREFIX,secure=not local,httponly=True,samesite='strict')
                return reply
            if action=='prepare':
                state=self.inspect()
                if state!='stopped':
                    return JSONResponse({'state':state},status_code=409)
                challenge=secrets.token_urlsafe(24)
                self.challenges[digest(token)]=(digest(challenge),time.monotonic()+60)
                return JSONResponse({'challenge':challenge})
            if action=='start':
                entry=self.challenges.pop(digest(token),None)
                value=body.get('challenge')
                if (body.get('confirm') is not True or not entry or now>=entry[1]
                        or not isinstance(value,str) or not secrets.compare_digest(digest(value),entry[0])):
                    return error(403)
                state=self.inspect(start=True)
                return JSONResponse({'state':state},status_code=202 if state=='starting' else 409)
            return error(403)


def error(status):
    return JSONResponse({'error':'unavailable'},status_code=status)


def create(control):
    async def dispatch(request):
        origin=control.allowed(request)
        if not origin or request.url.query:
            return error(403)
        local=origin==LOCAL
        path=request.url.path
        if not path.startswith(PREFIX) and local:
            return error(404)
        op=path.removeprefix(PREFIX) if path.startswith(PREFIX) else path[1:]
        caller=request.headers.get('origin')
        if request.method=='GET' and op=='status':
            cors={}
            if local and caller in (UI,'http://localhost:8787'):
                cors={'Access-Control-Allow-Origin':caller,'Vary':'Origin'}
            elif caller and caller!=origin:
                return error(403)
            state=await run_in_threadpool(control.inspect)
            return JSONResponse({'service':'studio-recovery','state':state},headers=cors)
        if request.method=='GET' and op=='':
            nonce=secrets.token_urlsafe(24)
            source=(HERE/'panel.html').read_text(encoding='utf-8')
            policy=("default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+
                    "'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
            return HTMLResponse(source.replace('__NONCE__',nonce),headers={'Content-Security-Policy':policy})
        token=request.cookies.get(COOKIE,'')
        if request.method=='GET' and op=='session':
            paired=await run_in_threadpool(control.paired,token,origin)
            return JSONResponse({'local':local,'paired':paired})
        if (request.method!='POST' or caller!=origin or request.headers.get('x-studio-confirm')!='1'
                or request.headers.get('sec-fetch-site','same-origin')!='same-origin'
                or request.headers.get('content-type')!='application/json'):
            return error(403)
        size=request.headers.get('content-length','')
        if not re.fullmatch('[0-9]{1,3}',size) or int(size)>256:
            return error(400)
        data=await request.json()
        if not isinstance(data,dict):
            return error(400)
        return await run_in_threadpool(control.action,op,origin,token,data)

    async def respond(request):
        try:
            result=await dispatch(request)
        except Exception:
            result=error(503)
        result.headers.update({'Cache-Control':'private, no-store', 'X-Frame-Options':'DENY',
                               'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
        return result

    return Starlette(routes=[Route('/{path:path}',respond,methods=['GET','POST'])])


if __name__=='__main__':
    state=Control(HERE)
    if sys.argv[1:] in (['begin'],['end']):
        state.maintenance(sys.argv[1]=='begin')
    elif not sys.argv[1:]:
        import uvicorn
        uvicorn.run(create(state),host='127.0.0.1',port=PORT,access_log=False,log_config=None,
                    log_level='critical',server_header=False,proxy_headers=False,ws='none')
    else:
        raise SystemExit(2)
