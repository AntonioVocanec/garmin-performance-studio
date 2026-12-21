
"""Stage an immutable Studio release label and finalize only after verified activation.

No activation, process restart, live file copy, scheduler, or Git operations here.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

ID = re.compile(r"GPS-\d{8}-[A-Za-z0-9][A-Za-z0-9-]{0,62}-\d{2}\Z")
DIGEST = re.compile(r"[0-9a-f]{64}\Z")
META_OPEN = b'<meta name="gps-production-release-id" content="'
META = re.compile(re.escape(META_OPEN) + rb'([^"<>]+)">')
FOOT_BEGIN = '<footer id="gps-production-version" class="note" style="margin-top:12px;color:var(--ps-muted,#b0c6d0);font-size:.75rem;overflow-wrap:anywhere">Učitano izdanje: <code>'.encode('utf-8')
FOOT_END = b'</code></footer>'
FOOT = re.compile(re.escape(FOOT_BEGIN) + rb'([^<>]+)' + re.escape(FOOT_END))
PTR = "current-production.md"
HISTORY = "production-history.md"
POINTER = ("<!-- gps-production-pointer:start -->\n"
           "- [Trenutačno produkcijsko izdanje](current-production.md)\n"
           "- [Povijest produkcijskih promjena](production-history.md)\n"
           "<!-- gps-production-pointer:end -->\n").encode("utf-8")
CATALOG = b"<!-- wiki:catalog -->"
STATE = re.compile(rb"^<!-- gps-production-state: (.+) -->$", re.M)
LIMIT = 2 * 1024 * 1024


class IdentityError(RuntimeError):
    pass


class WikiPending(IdentityError):
    """Live origin checks passed; Wiki reconciliation was not confirmed."""


def need(ok, reason):
    if not ok:
        raise IdentityError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def release_id(value):
    need(isinstance(value, str) and ID.fullmatch(value), "invalid Studio release ID")
    try:
        datetime.strptime(value[4:12], "%Y%m%d")
    except ValueError as exc:
        raise IdentityError("invalid date in Studio release ID") from exc
    return value


def aware_time(value):
    try:
        x = datetime.fromisoformat(value)
        need(x.utcoffset() is not None, "release timestamp must carry an offset")
    except (ValueError,TypeError) as exc:
        raise IdentityError("invalid release timestamp") from exc
    return x.isoformat(timespec="seconds")


def read_html_id(data):
    meta, foot = META.findall(data), FOOT.findall(data)
    need(data.count(META_OPEN) == data.count(b'id="gps-production-version"') == 1
         and len(meta) == len(foot) == 1 and meta[0] == foot[0], "missing, duplicate or inconsistent release labels")
    try:
        return release_id(meta[0].decode("ascii"))
    except UnicodeError as exc:
        raise IdentityError("release label must be ASCII") from exc


def stamp_html(data, next_id, previous_id=None):
    """Can stamp a fresh bundle, or re-stamp the exact entry document of a backend-only release."""
    key = release_id(next_id).encode("ascii")
    need(len(data) <= LIMIT, "oversize Studio index")
    if META_OPEN in data or b'id="gps-production-version"' in data:
        current = read_html_id(data)
        if current == next_id:
            return data
        need(previous_id is not None and current == release_id(previous_id), "release re-stamp precondition failed")
        stamped = META.sub(lambda _: META_OPEN+key+b'">', data, count=1)
        stamped = FOOT.sub(lambda _: FOOT_BEGIN+key+FOOT_END, stamped, count=1)
    else:
        need(previous_id is None, "cannot re-stamp an unlabelled entry")
        need(data.count(b"</head>") == data.count(b"</main>") == 1, "unexpected Studio entry markup")
        stamped = data.replace(b"</head>", b"  "+META_OPEN+key+b'">\n</head>', 1)
        stamped = stamped.replace(b"</main>", b"  "+FOOT_BEGIN+key+FOOT_END+b"\n</main>", 1)
    need(read_html_id(stamped) == next_id, "stamped entry mismatch")
    return stamped


@dataclass(frozen=True)
class Release:
    key: str
    index_hash: str
    built_at: str

    @classmethod
    def from_manifest(cls, doc):
        try:
            work = cls(release_id(doc["release"]), doc["frontendFilesSha256"]["index.html"], aware_time(doc["at"]))
            need(isinstance(work.index_hash, str) and DIGEST.fullmatch(work.index_hash), "invalid index digest")
        except (KeyError, TypeError) as exc:
            raise IdentityError("invalid release manifest") from exc
        return work


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise IdentityError("unexpected redirect from Studio origin")


def validate_origins(origins):
    need(len(origins) == 2 and len(set(origins)) == 2, "two distinct Studio origins required")
    parsed = [urlsplit(x) for x in origins]
    need(all(not p.path and not p.query and not p.fragment and not p.username and not p.password for p in parsed),
         "Studio origin must not contain credentials, paths, or queries")
    need(any(p.scheme == "http" and p.hostname == "127.0.0.1" and p.port == 8787 for p in parsed),
         "Studio loopback origin required")
    need(any(p.scheme == "https" and p.hostname and p.hostname.endswith(".ts.net") and p.port in (None,443) for p in parsed),
         "Studio private HTTPS origin required")


def read_index(origin):
    op = build_opener(ProxyHandler({}), NoRedirect())
    req = Request(origin+"/", headers={"Accept":"text/html","Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with op.open(req, timeout=12) as res:
        need(res.status == 200 and res.headers.get_content_type() == "text/html", "Studio index is not healthy HTML")
        data = res.read(LIMIT+1)
    need(len(data) <= LIMIT, "oversize Studio response")
    return data


def verify_served(release, origins, fetch=read_index):
    origins = tuple(origins)
    validate_origins(origins)
    for origin in origins:
        content = fetch(origin)
        need(sha(content) == release.index_hash, "served Studio index digest mismatch")
        need(read_html_id(content) == release.key, "served Studio release ID mismatch")
    return len(origins)


def atomic_write(path, data):
    path = Path(path)
    need(not path.is_symlink() and not path.is_junction(), "refusing redirected publication target")
    fd, tmp = tempfile.mkstemp(prefix="."+path.name+".", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as file:
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
        os.replace(tmp, path)
        if os.name != "nt":
            dfd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(dfd)
            finally:
                os.close(dfd)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


@contextmanager
def publish_lock(journal):
    p = journal/"publish.lock"
    with p.open("a+b") as lock:
        if lock.seek(0, os.SEEK_END) == 0:
            lock.write(b"L"); lock.flush()
        lock.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
            try:
                yield
            finally:
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def compact_json(x):
    return json.dumps(x, sort_keys=True, ensure_ascii=True, separators=(",",":")).encode("ascii")


def release_changes(changes):
    need(type(changes) is list and 1 <= len(changes) <= 8,"a curated nonempty release changelog is required")
    result=[]
    for row in changes:
        need(type(row) is dict and set(row)=={"kind","area","summary"},"invalid changelog row")
        kind,area,summary=row["kind"],row["area"],row["summary"]
        need(kind in ("added","changed","fixed","removed","rollback") and area in ("app","publish"),"invalid changelog category")
        need(isinstance(summary,str) and 12 <= len(summary) <= 240 and summary==summary.strip()
             and not any(ord(c)<32 or c in "<>[]\x60" for c in summary)
             and not re.search(r"https?://|(?:[A-Za-z]:[\\/])|//",summary,re.I),
             "invalid or private changelog text")
        clean={"kind":kind,"area":area,"summary":summary}
        need(clean not in result,"duplicate changelog fact")
        result.append(clean)
    return result


def display_changes(changes):
    kinds={"added":"Dodano","changed":"Promijenjeno","fixed":"Ispravljeno","removed":"Uklonjeno","rollback":"Vraćeno"}
    areas={"app":"Aplikacija","publish":"Postupak objave"}
    return "".join(f"- {kinds[c['kind']]} ({areas[c['area']]}): {c['summary']}\n" for c in changes)


def transition(release, from_key, switched_at, operation, changes):
    need(operation in ("activate","rollback"), "unknown transition")
    release_id(from_key)
    need(release.key != from_key, "transition has identical current and previous release")
    changes=release_changes(changes)
    need(operation=="rollback" and any(c["kind"]=="rollback" for c in changes) or
         operation=="activate" and all(c["kind"]!="rollback" for c in changes),"changelog classification differs from real action")
    doc = {"schema":1,"release":release.key,"indexSHA256":release.index_hash,"previousRelease":from_key,
           "builtAt":release.built_at,"verifiedSwitchAt":aware_time(switched_at),"operation":operation,"changes":changes}
    return {**doc,"eventID":sha(compact_json(doc))}


def verified_note(doc):
    return (("# Trenutačno produkcijsko izdanje Garmin Studija\n\n"
             f"**{doc['release']}**\n\n"
             f"- Provjerena promjena: {doc['verifiedSwitchAt']}\n"
             f"- Prethodno aktivno: {doc['previousRelease']}\n"
             f"- Postupak: {'povrat na prethodno izdanje' if doc['operation']=='rollback' else 'aktivacija'}\n"
             f"- Potvrđeno na obje adrese; SHA-256 ulaznog HTML-a: \u0060{doc['indexSHA256']}\u0060\n"
             "- Otvoren tab ili offline aplikacija mogu prikazivati ranije učitano izdanje.\n\n"
             "## Što se promijenilo u odnosu na prethodno izdanje\n\n"
             +display_changes(doc["changes"])+"\n[Provjerena povijest promjena](production-history.md)\n\n").encode("utf-8")
             +b"<!-- gps-production-state: "+compact_json(doc)+b" -->\n")


def current_note(path):
    if not path.exists():
        return None
    data = path.read_bytes()
    marker = STATE.findall(data)
    need(len(marker) == 1, "existing current-release Wiki note is not tool-managed")
    try:
        doc = json.loads(marker[0])
        release_id(doc["release"]); release_id(doc["previousRelease"])
        need(DIGEST.fullmatch(doc["eventID"]) and DIGEST.fullmatch(doc["indexSHA256"]), "existing Wiki pointer is invalid")
        return doc
    except (ValueError,TypeError,KeyError) as exc:
        raise IdentityError("invalid current Wiki release state") from exc


def ensure_link(wiki, write=atomic_write):
    p=wiki/"index.md"
    old=p.read_bytes()
    marker=b"<!-- gps-production-pointer:start -->"
    need(old.count(marker) <= 1, "duplicate Wiki current-production pointer")
    if marker in old:
        need(POINTER in old, "existing Wiki pointer block differs")
        return
    need(CATALOG not in old or old.count(CATALOG) == 1, "multiple Wiki catalogue markers")
    addition=old.replace(CATALOG, POINTER+b"\n"+CATALOG, 1) if CATALOG in old else old.rstrip()+b"\n\n"+POINTER
    need(p.read_bytes()==old, "Wiki index changed during reconciliation; retry")
    write(p, addition)


def record_history(wiki,doc,write=atomic_write):
    p=wiki/HISTORY
    start=("# Povijest provjerenih produkcijskih promjena Garmin Studija\n\n"
           "Zapisi nastaju tek nakon provjera stvarno posluženog izdanja na obje adrese.\n").encode("utf-8")
    old=p.read_bytes() if p.exists() else start
    need(old.startswith(start),"existing release history is not tool-managed")
    mark=f"<!-- gps-production-event:{doc['eventID']} -->".encode("ascii")
    fragment=(mark+b"\n"+(f"## {doc['verifiedSwitchAt']} · {doc['release']}\n\n"
      f"Prethodno aktivno: **{doc['previousRelease']}**. "
      f"{'Provjeren povrat izdanja.' if doc['operation']=='rollback' else 'Provjerena aktivacija.'}\n\n"
      +display_changes(doc["changes"])).encode("utf-8"))
    need(old.count(mark)<=1,"duplicate release history entry")
    if mark in old:
        need(fragment in old,"existing release history event differs")
        return
    need(not p.exists() or p.read_bytes()==old,"Wiki history changed during reconciliation; retry")
    write(p,old.rstrip()+b"\n\n"+fragment)
    need(fragment in p.read_bytes(),"Wiki history could not be verified")


def finalize(release, from_key, switched_at, operation, origins, wiki, journal, *,
             checks_passed, changes, bootstrap=False, fetch=read_index, wiki_write=atomic_write):
    """Finalize/retry a verified, already-completed switch; will never perform the switch."""
    need(checks_passed is True, "deployment checks did not pass; do not record activation")
    doc = transition(release, from_key, switched_at, operation, changes)
    wiki, journal = Path(wiki), Path(journal)
    need(journal.is_dir(), "expected an existing private release journal")
    state_path = wiki/PTR
    record = journal/(doc["eventID"]+".json")
    with publish_lock(journal):
        result = verify_served(release, origins, fetch)
        if record.exists():
            parsed=json.loads(record.read_bytes())
            need(parsed["event"]==doc and parsed["originsChecked"]==result, "journal receipt mismatch")
        else:
            parsed={"event":doc,"originsChecked":result,"wiki":"pending"}
            atomic_write(record, compact_json(parsed)+b"\n")
        try:
            current=current_note(state_path)
            if current == doc:
                record_history(wiki,doc,wiki_write)
                ensure_link(wiki, wiki_write)
            else:
                need(parsed["wiki"] != "verified", "previously recorded event cannot replace another current release")
                need((current is None and bootstrap and operation=="activate") or
                     (current is not None and current["release"]==from_key and
                      datetime.fromisoformat(doc["verifiedSwitchAt"])>=datetime.fromisoformat(current["verifiedSwitchAt"])),
                     "stale or uninitialized Wiki production transition")
                # Revalidate served identity again before a transition changes the pointer.
                verify_served(release, origins, fetch)
                # First installation must not publish a link to a missing target.
                if current is not None:
                    ensure_link(wiki, wiki_write)
                record_history(wiki,doc,wiki_write)
                wiki_write(state_path, verified_note(doc))
                need(current_note(state_path)==doc, "Wiki write could not be verified")
                ensure_link(wiki, wiki_write)
        except Exception as exc:
            raise WikiPending("verified live release; Wiki update pending or stale; retry only against the exact served entry") from exc
        if parsed["wiki"]!="verified":
            parsed["wiki"]="verified"
            atomic_write(record, compact_json(parsed)+b"\n")
        return parsed


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    s=sub.add_parser("stamp",help="write a labelled copy of an entry document before sealing, never overwrite")
    s.add_argument("--source",type=Path,required=True); s.add_argument("--out",type=Path,required=True)
    s.add_argument("--release",required=True); s.add_argument("--previous")
    f=sub.add_parser("finalize",help="verify an already-promoted exact release and record the Wiki pointer")
    f.add_argument("--manifest",type=Path,required=True); f.add_argument("--previous",required=True)
    f.add_argument("--switch-time",required=True); f.add_argument("--operation",choices=["activate","rollback"],required=True)
    f.add_argument("--origin",action="append",required=True); f.add_argument("--wiki",type=Path,required=True)
    f.add_argument("--journal",type=Path,required=True); f.add_argument("--checks-passed",action="store_true")
    f.add_argument("--bootstrap",action="store_true")
    args=parser.parse_args()
    if args.command=="stamp":
        need(args.out.resolve()!=args.source.resolve(), "use a fresh staging file, not the current index")
        content=stamp_html(args.source.read_bytes(), args.release, args.previous)
        with args.out.open("xb") as file:
            file.write(content); file.flush(); os.fsync(file.fileno())
        print(sha(content))
    else:
        manifest=json.loads(args.manifest.read_bytes())
        Iprev=manifest.get("previousRelease")
        need(Iprev==args.previous and manifest.get("operation")==args.operation and manifest.get("at")==aware_time(args.switch_time),
             "reconciliation arguments do not match exact verified receipt")
        print(json.dumps(finalize(Release.from_manifest(manifest),args.previous,args.switch_time,
             args.operation,args.origin,args.wiki,args.journal,checks_passed=args.checks_passed,changes=manifest.get("changes"),bootstrap=args.bootstrap),
             indent=2,ensure_ascii=True))

if __name__=="__main__":
    try:
        main()
    except WikiPending as exc:
        print(str(exc), file=sys.stderr)
        raise SystemExit(75) from exc
