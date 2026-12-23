"""Read-only inventory and proposed retention. No delete mode."""
import argparse
from datetime import datetime, timedelta
from pathlib import Path
import json
import os
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import shutil


def files(root):
    for directory, dirs, names in os.walk(root):
        dirs[:] = [n for n in dirs if n not in ('.git', 'node_modules') and not (Path(directory)/n).is_symlink() and not (Path(directory)/n).is_junction()]
        for n in names:
            yield Path(directory)/n


# Rolling names record the Studio clock at creation. A later authorised Lab
# scrub changes SQLite mtime, but not the date of the restore point.
_ROLLING_NAME = re.compile(
    r"garmin-dashboard-(\d{8}-\d{6})(?:-(\d{6})(?:-[a-f0-9]{32})?)?\.sqlite3"
)


def _clock():
    try:
        return ZoneInfo("Europe/Zagreb")  # same calendar as server.backup_archive
    except ZoneInfoNotFoundError:
        return None  # host local wall time; do not claim a historical Zagreb offset


def _snapshot_time(p, tz):
    stat = p.stat()
    match = _ROLLING_NAME.fullmatch(p.name)
    if match:
        try:
            local = datetime.strptime(match[1], "%Y%m%d-%H%M%S").replace(microsecond=int(match[2] or 0))
            # Round-trip both sides of a fall-back; never invent an offset for
            # an impossible spring-forward time or an indeterminate repeated hour.
            options = set()
            for fold in (0, 1):
                stamp = local.replace(tzinfo=tz, fold=fold).timestamp()
                if datetime.fromtimestamp(stamp, tz).replace(tzinfo=None) == local:
                    options.add(stamp)
        except (OverflowError, OSError, ValueError):
            options = set()
        if options:
            if len(options) == 1:
                stamp, = options
                if tz is None:
                    return local, stamp, stamp, "backup-name-local-offset-unverified"
                return local.replace(tzinfo=tz), stamp, stamp, "backup-name"
            return local, min(options), max(options), "backup-name-ambiguous-hour"
    # Preserve the old fallback for custom or malformed legacy names, explicitly
    # labelling the estimate rather than presenting it as verified creation time.
    fallback = datetime.fromtimestamp(stat.st_mtime, tz)
    if tz is None:
        fallback = fallback.astimezone()
    return fallback, stat.st_mtime, stat.st_mtime, "mtime-fallback"


def review(repo, qa):
    now = datetime.now().astimezone()
    root = repo/'backups'
    entries = []
    used = set()
    tz = _clock()
    dated = [(p, *_snapshot_time(p, tz)) for p in root.glob('garmin-dashboard-*.sqlite3')]
    latest_start = max((lo for _, _, lo, _, _ in dated), default=None)
    for p, t, lo, hi, time_source in sorted(dated, key=lambda a: (a[3], a[2], a[0].name), reverse=True):
        age = timedelta(seconds=now.timestamp()-hi)
        reasons = []
        for kind, window, period in [('daily',14,t.date()),('weekly',84,t.isocalendar()[:2]),('monthly',365,t.strftime('%Y-%m'))]:
            key = kind,period
            if age < timedelta(days=window) and key not in used:
                reasons.append(kind)
                used.add(key)
        if hi >= latest_start: reasons.append('latest')  # keep every possible latest point on a clock overlap
        size = sum(q.stat().st_size for q in [p,Path(str(p)+'-wal'),Path(str(p)+'-shm')] if q.exists())
        entries.append(dict(file=p.name, bytes=size, created=t.isoformat(), createdSource=time_source, retain=reasons))
    release = {}
    for p in files(root):
        rel=p.relative_to(root)
        if len(rel.parts)>1:
            release[rel.parts[0]]=release.get(rel.parts[0],0)+p.stat().st_size
    # Release directories may be the only working rollback package. Keep them
    # until a replacement has been restored and the owner explicitly retires it.
    qa_sizes = {}
    qa_candidates = {}
    for base in qa:
        for p in files(base):
            kind='sqlite' if '.sqlite' in p.name else 'trace' if 'trace' in p.name.lower() else 'other'
            stat=p.stat()
            qa_sizes[kind]=qa_sizes.get(kind,0)+stat.st_size
            if (p.name=='trace.zip' and any(v.startswith('test-results') for v in p.parts)
                    and now-datetime.fromtimestamp(stat.st_mtime,now.tzinfo)>timedelta(days=14)):
                qa_candidates[str(p)]=stat.st_size
    return dict(databaseBytes=(repo/'garmin-dashboard.sqlite3').stat().st_size,
                freeBytes=shutil.disk_usage(repo).free,backupBytes=sum(p.stat().st_size for p in files(root)),
                periodic=entries, candidateBytes=sum(e['bytes'] for e in entries if not e['retain']),
                retainedReleaseOrManualDirectories=release, liveFrontendBytes=sum(p.stat().st_size for p in files(repo/'dist')),
                qaBytes=qa_sizes, oldQaTraceCandidates=qa_candidates)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('repo',type=Path)
    parser.add_argument('--qa',action='append',type=Path,default=[])
    args=parser.parse_args()
    print(json.dumps(review(args.repo,args.qa),indent=2))
