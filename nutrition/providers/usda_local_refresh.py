"""Daily USDA archive updater. Only 'check' goes online. Not imported by endpoints to start a task."""
from __future__ import annotations

import argparse
import calendar
import contextlib
import dataclasses
import datetime as dt
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
import time
from urllib import error, parse, request
import uuid
import zipfile

URL = "https://fdc.nal.usda.gov/download-datasets/"
KINDS = {"foundation": ("foundation_food_json", "Foundation"),
         "sr": ("sr_legacy_food_csv", "SR Legacy"), "branded": ("branded_food_json", "Branded")}
FORMAT = 1  # includes the on-disk importer/projection contract; bump to force a generation rebuild
MAX_META = 1_000_000
BLOCK = 1024 * 1024
MAX_COMPRESSED = 1_000_000_000
MAX_EXPANDED = 12_000_000_000
MIN_FREE = 5 * 1024**3
VERSION = re.compile(r"v1-[0-9a-f]{64}")
REC = re.compile(r"/fdc-datasets/FoodData_Central_(foundation_food_json|sr_legacy_food_csv|branded_food_json)_(\d{4}-\d{2}(?:-\d{2})?)\.zip", re.I)


class CatalogUnavailable(RuntimeError):
    pass


class CatalogError(RuntimeError):
    pass


class Busy(CatalogError):
    pass


@dataclasses.dataclass(frozen=True)
class ActiveCatalog:
    version: str
    db_path: Path


@dataclasses.dataclass(frozen=True)
class Archive:
    url: str
    date: str
    size: int
    etag: str
    modified: str


@dataclasses.dataclass(frozen=True)
class Policy:
    free_bytes: int = MIN_FREE
    min_counts: tuple = (350, 7700, 380000)  # Foundation / SR / Branded: refuse fixture-sized production releases
    min_fraction: float = 0.9


def zagreb_day(instant):
    """IANA when installed; Windows without tzdata uses EU CET/CEST since 1996."""
    if instant.tzinfo is None:
        raise CatalogError("timezone-aware timestamp required")
    utc = instant.astimezone(dt.timezone.utc)
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    try:
        return utc.astimezone(ZoneInfo("Europe/Zagreb")).date().isoformat()
    except ZoneInfoNotFoundError:
        def boundary(month):
            day = 31 - (dt.date(utc.year, month, 31).weekday() - 6) % 7
            return dt.datetime(utc.year, month, day, 1, tzinfo=dt.timezone.utc)
        return (utc + dt.timedelta(hours=1 + (boundary(3) <= utc < boundary(10)))).date().isoformat()


def _json(path, default=None):
    if not path.exists():
        return default
    with path.open("rb") as f:
        raw = f.read(MAX_META + 1)
    if len(raw) > MAX_META:
        raise CatalogError("oversize local metadata")
    return json.loads(raw)


def stable(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=True, separators=(",", ":"), allow_nan=False).encode()


def sync_directory(path):
    if os.name == "posix":
        fd = os.open(path, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def atomic_json(path, obj):
    fd, tmp = tempfile.mkstemp(prefix=".next-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(stable(obj))
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, path)
        sync_directory(path.parent)
    finally:
        Path(tmp).unlink(missing_ok=True)


@contextlib.contextmanager
def lock(root):
    root.mkdir(exist_ok=True, parents=True)
    file = (root / ".update.lock").open("a+b")
    try:
        if os.name == "nt":
            import msvcrt
            file.seek(0, 2)
            if not file.tell():
                file.write(b"0"); file.flush()
            file.seek(0)
            try:
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError as exc:
                raise Busy("update already in progress") from exc
        else:
            import fcntl
            try:
                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as exc:
                raise Busy("update already in progress") from exc
        yield
    finally:
        file.close()  # OS releases lock even if updater crashed; never unlink this lock


def _owned(root):
    marker = root / ".gps-usda-catalogue-v1"
    if marker.is_file():
        if marker.read_text(encoding="ascii") != "USDA public catalogue v1":
            raise CatalogError("unknown catalogue directory owner")
        return
    if any(p.name != ".update.lock" for p in root.iterdir()):
        raise CatalogError("catalogue root must be an empty dedicated directory")
    with marker.open("x", encoding="ascii") as f:
        f.write("USDA public catalogue v1"); f.flush(); os.fsync(f.fileno())


def _plain_dir(child):
    return not child.is_symlink() and not child.is_junction() and child.is_dir()


def _prune(root, keep, older=7*86400):
    """Only our files inside verified stage/generation directories. Leave active/previous and open files alone."""
    cutoff = time.time() - older
    for p in root.iterdir():
        if not re.fullmatch(r"stage-[a-zA-Z0-9_-]{8}",p.name) or not _plain_dir(p):continue
        try:
            if p.stat().st_mtime >= cutoff:continue
            entries=list(p.iterdir())
            if entries and (len(entries)!=1 or entries[0].name!="candidate" or not _plain_dir(entries[0])): continue
            if entries:
                child=entries[0]
                fs=list(child.iterdir())
                if any(f.name not in {"catalog.sqlite3","catalog.sqlite3-wal","catalog.sqlite3-shm","catalog.sqlite3-journal","seal.json"} or f.is_symlink() or not f.is_file() for f in fs):continue
                for f in fs:f.unlink()
                child.rmdir()
            p.rmdir()
        except OSError:continue
    gens = root / "generations"
    cache = root / "sources"
    # Age all abandoned copies, even those never promoted; keep any referred-to source files.
    kept_keys = set()
    if gens.exists() and _plain_dir(gens):
        for p in gens.iterdir():
            if not VERSION.fullmatch(p.name) or not _plain_dir(p): continue
            try:
                seal = _json(p/"seal.json",{})
                if seal.get("version")!=p.name:
                    return  # unexpected state: never try to prune the shared source cache
                if p.name not in keep and p.stat().st_mtime < cutoff:
                    entries=list(p.iterdir())
                    if all(f.name in {"catalog.sqlite3","seal.json"} and f.is_file() and not f.is_symlink() for f in entries):
                        # Open Windows DB: first unlink fails, leaving the seal and pinned data intact.
                        (p/"catalog.sqlite3").unlink()
                        (p/"seal.json").unlink()
                        p.rmdir()
                        continue
                for spec in seal["sources"].values():
                    kept_keys.add(hashlib.sha256(stable(identity(Archive(**spec)))).hexdigest())
            except (OSError,ValueError,TypeError,KeyError):
                return
    if cache.exists() and _plain_dir(cache):
        for p in cache.iterdir():
            if not p.is_file() or p.is_symlink(): continue
            key, ext = os.path.splitext(p.name)
            if not (re.fullmatch(r"fetch-[0-9a-f]{32}",p.name) or
                    (re.fullmatch(r"[a-f0-9]{64}",key) and ext in {".json",".zip"} and key not in kept_keys)):
                continue
            try:
                if p.stat().st_mtime < cutoff:p.unlink()
            except OSError:pass


def _version_path(root, version):
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        raise CatalogUnavailable("invalid generation pointer")
    return Path(root) / "generations" / version


def read_active(root):
    """One local read + file-stat; never schedules, searches online, or silently repins."""
    try:
        info = _json(Path(root) / "active.json", {})
        version = info["current"]
        path = _version_path(root, version) / "catalog.sqlite3"
        if not path.is_file():
            raise CatalogUnavailable("pinned catalogue missing")
        return ActiveCatalog(version, path)
    except (OSError, KeyError, TypeError, ValueError) as err:
        raise CatalogUnavailable("no valid active local catalogue") from err


class _Latest(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_heading = False
        self.heading = ""
        self.in_latest = False
        self.refs = {}

    def handle_starttag(self, tag, attrs):
        if tag == "h2":
            self.in_heading = True
            self.in_latest = False
            self.heading = ""
        if tag != "a" or not self.in_latest:
            return
        href = dict(attrs).get("href") or ""
        url = parse.urljoin(URL, href)
        parts = parse.urlsplit(url)
        if parts.scheme != "https" or parts.netloc != "fdc.nal.usda.gov" or parts.query or parts.fragment:
            return
        match = REC.fullmatch(parts.path)
        if match:
            source = next(k for k, v in KINDS.items() if v[0] == match[1].lower())
            if source in self.refs:
                raise CatalogError("ambiguous latest USDA links")
            date = match[2]
            dt.date.fromisoformat(date if len(date) == 10 else date + "-01")
            self.refs[source] = [url, date]

    def handle_data(self, data):
        if self.in_heading:
            self.heading += data

    def handle_endtag(self, tag):
        if tag == "h2":
            self.in_latest = self.heading.strip() == "Latest Downloads"
            self.in_heading = False


def parse_latest(html):
    parser = _Latest()
    parser.feed(html)
    parser.close()
    if set(parser.refs) != set(KINDS):
        raise CatalogError("incomplete latest USDA archive list")
    return parser.refs


class _SameOrigin(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        # The verified public page and exact archive endpoints are direct. Don't follow alternate content.
        raise CatalogError("unexpected archive service redirect")


class Publisher:
    def __init__(self):
        self.open = request.build_opener(_SameOrigin()).open

    def _open(self, url, method="GET", headers=None):
        opts = {"Accept-Encoding": "identity", "User-Agent": "GarminStudio-LocalCatalog/1"}
        opts.update(headers or {})
        return self.open(request.Request(url, method=method, headers=opts), timeout=20)

    def releases(self, saved):
        prior = saved
        validators = {}
        if saved.get("etag"):
            validators["If-None-Match"] = saved["etag"]
        if saved.get("modified"):
            validators["If-Modified-Since"] = saved["modified"]
        try:
            with self._open(URL, headers=validators) as res:
                if res.status != 200: raise CatalogError("unexpected index HTTP status")
                deadline = time.monotonic() + 60
                chunks, n = [], 0
                while True:
                    if time.monotonic() > deadline: raise CatalogError("metadata download timed out")
                    read = getattr(res, "read1", res.read)
                    part = read(min(65536, MAX_META + 1 - n))
                    if not part: break
                    n += len(part)
                    if n > MAX_META: raise CatalogError("oversized release page")
                    chunks.append(part)
                raw = b"".join(chunks)
                refs = parse_latest(raw.decode("utf-8"))
                saved = {"etag": res.headers.get("ETag"), "modified": res.headers.get("Last-Modified"), "refs": refs}
        except error.HTTPError as ex:
            if ex.code != 304 or set(saved.get("refs", {})) != set(KINDS): raise
            ex.close()
        result = {}
        for key in KINDS:
            url, date = saved["refs"][key]
            # Do not let a cached index URI broaden the authorized destination on 304.
            if url != URL.split("/download-datasets")[0] + "/fdc-datasets/FoodData_Central_" + KINDS[key][0] + "_" + date + ".zip" or not re.fullmatch(r"\d{4}-\d{2}(?:-\d{2})?", date):
                raise CatalogError("unapproved archive URI")
            cached = prior.get("descriptors", {}).get(key, {})
            if cached.get("url") == url and cached.get("date") == date and 0 < cached.get("size", 0) <= MAX_COMPRESSED:
                result[key] = Archive(**cached)
                continue
            with self._open(url, "HEAD") as res:
                if res.status != 200: raise CatalogError("unexpected HEAD HTTP status")
                size = int(res.headers.get("Content-Length", "0"))
                etag, modified = res.headers.get("ETag", ""), res.headers.get("Last-Modified", "")
                if not 0 < size <= MAX_COMPRESSED or not (etag or modified):
                    raise CatalogError("cannot identify archive size/version")
                result[key] = Archive(url, date, size, etag, modified)
        saved["descriptors"] = {k:dataclasses.asdict(v) for k,v in result.items()}
        return result, saved

    def download(self, archive, dest):
        deadline = time.monotonic() + 1800
        # USDA alternates mirrors with different ETag/mtime for identical release files.
        # Pin the official dated publication and expected byte length; verify ZIP, SHA and rows.
        with self._open(archive.url) as res, dest.open("xb") as out:
            if res.status != 200 or int(res.headers.get("Content-Length", "0")) != archive.size:
                raise CatalogError("archive length changed")
            n = 0
            remaining = archive.size
            while remaining:
                if time.monotonic() > deadline:
                    raise CatalogError("total download time exceeded")
                chunk = res.read1(min(BLOCK, remaining)) if hasattr(res, "read1") else res.read(min(BLOCK, remaining))
                if not chunk:
                    raise CatalogError("incomplete archive")
                n += len(chunk)
                if n > archive.size:
                    raise CatalogError("excess archive content")
                out.write(chunk)
                remaining -= len(chunk)
            out.flush(); os.fsync(out.fileno())


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def inspect_zip(path):
    with zipfile.ZipFile(path) as z:
        items = z.infolist()
        if not 0 < len(items) <= 1024 or sum(i.file_size for i in items) > MAX_EXPANDED:
            raise CatalogError("invalid or oversized expanded archive")
        if any(i.flag_bits & 1 for i in items):
            raise CatalogError("encrypted archive not supported")
        # No extraction. Importers stream required members and ZIP verifies member CRC at EOF.


def actual_build(db_path, archives, releases):
    from . import usda_local_store as store, usda_local_basics as basics, usda_local_branded as branded
    with contextlib.closing(sqlite3.connect(db_path)) as db:
        store.initialize(db)
        basics.import_foundation(db, archives["foundation"], releases["foundation"].date)
        basics.import_sr_legacy(db, archives["sr"], releases["sr"].date)
        branded.import_branded(db, archives["branded"], releases["branded"].date)
        store.finish(db)
        db.commit()


def counts(db_path):
    with contextlib.closing(sqlite3.connect(db_path.resolve().as_uri() + "?immutable=1&mode=ro", uri=True)) as db:
        if db.execute("pragma integrity_check").fetchall() != [("ok",)]:
            raise CatalogError("SQLite integrity check failed")
        if db.execute("pragma user_version").fetchone()[0] != 1:
            raise CatalogError("catalogue schema mismatch")
        if db.execute("SELECT value FROM catalog_meta WHERE key='state'").fetchone() != ("ready",):
            raise CatalogError("catalogue build not marked ready")
        c = dict(db.execute("SELECT data_type,COUNT(*) FROM foods GROUP BY data_type"))
        if db.execute("SELECT COUNT(*) FROM foods_fts").fetchone()[0] != sum(c.values()):
            raise CatalogError("search index is incomplete")
        return c


def verify(db_path, policy, last_counts):
    if not db_path.is_file() or db_path.stat().st_size == 0:
        raise CatalogError("catalogue not built")
    if any(Path(str(db_path) + suffix).exists() for suffix in ("-wal", "-journal")):
        raise CatalogError("database still has an unsealed write journal")
    c = counts(db_path)
    for (key, (_, label)), floor in zip(KINDS.items(), policy.min_counts):
        if c.get(label, 0) < max(floor, last_counts.get(label, 0) * policy.min_fraction):
            raise CatalogError("incomplete catalogue for " + key)
    return c


def _version(releases):
    return "v1-" + hashlib.sha256(stable({"format": FORMAT, "sources": {k:identity(v) for k,v in releases.items()}})).hexdigest()


def identity(spec):
    return {"url":spec.url, "date":spec.date, "bytes":spec.size}


PINNED = {
    # Locally established fingerprints of the full linked public USDA release, not USDA-authored checksums.
    "foundation":("2026-10-29","dd414cc9f1a132626bad354ef6655972c78b44aff14f16114dc899708663c579",424),
    "sr":("2018-04","b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0",7793),
    "branded":("2026-10-29","149e0bce3477e90953d90b65b1af69b16407bfadc86926a9f4e16ba7dc227f4e",434001),
}


def _verify_pins(refs, hashes, c):
    for k, (date, sha, n) in PINNED.items():
        if refs[k].date == date and (hashes[k] != sha or c.get(KINDS[k][1]) != n):
            raise CatalogError("pinned USDA release content or record count changed: " + k)


def _seal_file(path):
    with path.open("r+b") as f:
        f.flush(); os.fsync(f.fileno())


def _stage_archive(root, kind, spec, publisher, accepted_sha=None):
    cache = root / "sources"
    key = hashlib.sha256(stable(identity(spec))).hexdigest()
    target, receipt = cache / (key + ".zip"), cache / (key + ".json")
    # A download receipt alone does not mean a catalogue was ever successfully built.
    # Trust known pinned inputs, or bytes previously accepted in the active seal.
    required_sha = PINNED[kind][1] if spec.date == PINNED[kind][0] else accepted_sha
    if required_sha is not None and target.is_file() and receipt.is_file():
        try:
            saved = _json(receipt)
            sha = saved.get("sha256") if isinstance(saved,dict) else None
            if target.stat().st_size == spec.size and sha == required_sha and digest(target) == sha:
                return target, sha
        except (ValueError,TypeError):
            pass
        # The cache is disposable; a damaged file can be replaced only by a complete verified re-fetch.
        # Neither the active nor the previous database is modified.
    tmp = cache / ("fetch-" + uuid.uuid4().hex)
    try:
        publisher.download(spec, tmp)
        if tmp.stat().st_size != spec.size:
            raise CatalogError("incomplete source archive")
        inspect_zip(tmp)
        sha = digest(tmp)
        if required_sha is not None and sha != required_sha:
            raise CatalogError("public archive differs from verified accepted release")
        os.replace(tmp, target)
        atomic_json(receipt, {"spec":dataclasses.asdict(spec), "sha256":sha})
    finally:
        tmp.unlink(missing_ok=True)
    return target, sha


def _sealed(root, version, policy):
    path = _version_path(root, version)
    seal = _json(path / "seal.json", {})
    db = path / "catalog.sqlite3"
    if seal.get("version") != version or seal.get("db_sha256") != digest(db):
        raise CatalogError("unsealed or corrupt generation")
    c = verify(db, policy, {})
    if c != seal.get("counts"):
        raise CatalogError("mismatched sealed counts")
    sources = {k: Archive(**v) for k,v in seal["sources"].items()}
    if _version(sources) != version:
        raise CatalogError("mismatched source release")
    _verify_pins(sources, seal["source_sha256"], c)
    return seal


def _promote(root, current, previous=None, blocked=None):
    atomic_json(root / "active.json", {"current":current, "previous":previous, "blocked":blocked})


def refresh(root, *, now=None, publisher=None, build=None, policy=Policy(), only_empty=False):
    """One check per Zagreb calendar date (including failures), non-blocking writer exclusion."""
    root = Path(root)
    with lock(root):
        _owned(root)
        if only_empty and (root / "active.json").exists():
            raise CatalogError("offline prime requires an unpublished target")
        st_path = root / "check.json"
        state = _json(st_path, {})
        day = zagreb_day(now or dt.datetime.now(dt.timezone.utc))
        if state.get("day", "") >= day:
            return {"status":"already_checked", "day":day, "last":state.get("result")}
        # Crash / network outage: do not make a new request on every app launch.
        state.update(day=day, result="attempting")
        atomic_json(st_path, state)
        try:
            publisher, build = publisher or Publisher(), build or actual_build
            refs, page = publisher.releases(state.get("page", {}))
            if set(refs) != set(KINDS): raise CatalogError("incomplete releases")
            plan = _version(refs)
            ptr = _json(root / "active.json", {})
            old = ptr.get("current")
            previous = old
            if old == plan:
                active = read_active(root)
                receipt = _json(active.db_path.parent / "seal.json", {})
                if receipt.get("version") != old or digest(active.db_path) != receipt.get("db_sha256"):
                    raise CatalogError("active catalogue integrity changed; inspect or roll back")
                result = "unchanged"
            elif plan == ptr.get("blocked"):
                if old: read_active(root)
                result = "held_after_rollback"
            else:
                last = _json(_version_path(root, old) / "seal.json") if old else {}
                if old and (not last or last.get("version") != old):
                    raise CatalogError("active catalogue missing its receipt")
                # Once promoted, 'previous' is the only supported rollback target.
                # Never replace a healthy fallback with a damaged current generation.
                if old:
                    try:
                        # Accept a rollback target only if rollback itself could open it:
                        # valid DB bytes alone can't validate a damaged receipt or write journal.
                        _sealed(root, old, policy)
                    except (CatalogError, FileNotFoundError, sqlite3.DatabaseError):
                        previous = ptr.get("previous")
                        if not previous or previous == old:
                            raise CatalogError("active catalogue integrity changed; no verified fallback")
                        fallback = _sealed(root, previous, policy)
                        # We still compare dates and accepted hashes against the current receipt.
                        # If its descriptors no longer identify that generation, fail closed.
                        descriptors = {key: Archive(**spec) for key, spec in last["sources"].items()}
                        if set(descriptors) != set(KINDS) or _version(descriptors) != old:
                            raise CatalogError("cannot verify current release identity to recover")
                        # A damaged current counter must not lower a verified previous minimum.
                        last = dict(last, counts={label: max(n, last.get("counts", {}).get(label, 0))
                                                  for label, n in fallback["counts"].items()})
                for k, archive in refs.items():
                    prior_date = (last.get("sources", {}).get(k) or {}).get("date", "")
                    if archive.date < prior_date:
                        raise CatalogError("release would go backwards")
                gens, cache = root / "generations", root / "sources"
                gens.mkdir(exist_ok=True); cache.mkdir(exist_ok=True)
                final = _version_path(root, plan)
                if final.exists():
                    _sealed(root, plan, policy)  # previous crash between rename and pointer commit
                else:
                    if shutil.disk_usage(root).free < policy.free_bytes + sum(x.size for x in refs.values()):
                        raise CatalogError("insufficient free disk for staging")
                    files, hashes = {}, {}
                    for k, spec in refs.items():
                        approved_sha = None
                        prior = last.get("sources", {}).get(k)
                        if prior and identity(Archive(**prior)) == identity(spec):
                            approved_sha = last["source_sha256"][k]
                            if not isinstance(approved_sha, str) or not re.fullmatch(r"[a-f0-9]{64}", approved_sha):
                                raise CatalogError("invalid accepted source receipt")
                        files[k], hashes[k] = _stage_archive(root, k, spec, publisher, approved_sha)
                    # Stage and final live on same volume. Previous validated DB is never rewritten.
                    with tempfile.TemporaryDirectory(prefix="stage-", dir=root) as tmp:
                        staging = Path(tmp) / "candidate"
                        staging.mkdir()
                        db = staging / "catalog.sqlite3"
                        build(db, files, refs)
                        c = verify(db, policy, last.get("counts", {}))
                        _verify_pins(refs, hashes, c)
                        _seal_file(db)
                        seal = {"version":plan, "counts":c, "db_sha256":digest(db),
                                "source_sha256":hashes, "sources":{k:dataclasses.asdict(v) for k,v in refs.items()}}
                        atomic_json(staging / "seal.json", seal)
                        os.replace(staging, final)
                        sync_directory(gens)
                _promote(root, plan, previous)
                result = "published"
            live = _json(root / "active.json", {})
            # Retention is non-critical after a committed transaction; disk errors must not undo the switch.
            try: _prune(root, {live.get("current"), live.get("previous")})
            except OSError: pass
            state.update(page=page, result=result)
            state.pop("error_type", None)
            try:
                atomic_json(st_path, state)
            except OSError:
                if result != "published": raise
                # Pointer is the commit boundary. Later status-only failure must not undo new DB.
                return {"status":result, "version":plan, "day":day, "check_state_persisted":False}
            return {"status":result, "version":plan, "day":day}
        except Exception as exc:
            # URLs, credentials, exception bodies and source records never enter status.
            state.update(result="failed", error_type=type(exc).__name__)
            try: atomic_json(st_path, state)
            except OSError: pass
            raise


def prime_existing(root, db_path, archives, releases, *, expected_db_sha256, now=None):
    """Seal a *trusted publisher-built full database* from the same three known public archives.
    Offline test/deployment/bootstrap step, never called by a search. COPY, do not hard-link mutable files.
    The destination must be unpublished, and the original DB must be finalized/closed by its importer.
    """
    if set(archives) != set(KINDS) or set(releases) != set(KINDS):
        raise CatalogError("all three verified local archives and releases are required")
    if not re.fullmatch(r"[a-f0-9]{64}", expected_db_sha256):
        raise CatalogError("trusted full database fingerprint required")
    src = Path(db_path)
    if any(Path(str(src) + s).exists() for s in ("-wal", "-journal")):
        raise CatalogError("source DB has a write journal")
    class Files:
        def releases(self, _):
            rets = {}
            links = {}
            for k, p in archives.items():
                date = releases[k]
                if not re.fullmatch(r"\d{4}-\d{2}(?:-\d{2})?", date):
                    raise CatalogError("invalid seed release date")
                pin = PINNED.get(k)
                if not pin or date != pin[0]:
                    raise CatalogError("unrecognized offline seed archive; use normal release check")
                url = URL.split("/download-datasets")[0] + "/fdc-datasets/FoodData_Central_" + KINDS[k][0] + "_" + date + ".zip"
                size = Path(p).stat().st_size
                if not 0 < size <= MAX_COMPRESSED:
                    raise CatalogError("seed archive size out of range")
                rets[k] = Archive(url, date, size, "", "")
                links[k] = [url, date]
            return rets, {"refs":links, "descriptors":{k:dataclasses.asdict(v) for k,v in rets.items()}}
        def download(self, archive, dest):
            kind = next(k for k in archives if KINDS[k][0] in archive.url)
            shutil.copyfile(archives[kind], dest)
            _seal_file(dest)
    def copy_and_verify(dest, _files, _refs):
        shutil.copyfile(src, dest)
        if digest(dest) != expected_db_sha256:
            raise CatalogError("seeded database differs from its verified input")
    return refresh(root, now=now, publisher=Files(), build=copy_and_verify, only_empty=True)


def rollback(root, policy=Policy()):
    root = Path(root)
    with lock(root):
        _owned(root)
        ptr = _json(root / "active.json", {})
        if not ptr.get("previous"):
            raise CatalogError("no prior generation")
        _sealed(root, ptr["previous"], policy)
        _promote(root, ptr["previous"], None, ptr["current"])
        return {"status":"rolled_back", "version":ptr["previous"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=os.environ.get("GPS_USDA_CATALOG_ROOT"))
    parser.add_argument("command", choices=["check", "status", "rollback"])
    args = parser.parse_args()
    if not args.root:
        parser.error("set GPS_USDA_CATALOG_ROOT or --root")
    try:
        if args.command == "status":
            print(json.dumps({"active": _json(args.root / "active.json"),
                              "check": (_json(args.root / "check.json", {}) or {}).get("result")}))
        else:
            print(json.dumps(refresh(args.root) if args.command == "check" else rollback(args.root)))
    except Busy:
        print('{"status":"already_running"}')
    except Exception as exc:
        print(json.dumps({"status":"failed", "error_type":type(exc).__name__}))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
