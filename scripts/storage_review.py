"""Read-only inventory and proposed retention. No delete mode."""
import argparse
from datetime import datetime, timedelta
from pathlib import Path
import json
import os
import shutil


def files(root):
    for directory, dirs, names in os.walk(root):
        dirs[:] = [n for n in dirs if n not in ('.git', 'node_modules') and not (Path(directory)/n).is_symlink() and not (Path(directory)/n).is_junction()]
        for n in names:
            yield Path(directory)/n


def review(repo, qa):
    now = datetime.now().astimezone()
    root = repo/'backups'
    entries = []
    used = set()
    for p in sorted(root.glob('garmin-dashboard-*.sqlite3'), key=lambda p:p.stat().st_mtime, reverse=True):
        t = datetime.fromtimestamp(p.stat().st_mtime, now.tzinfo)
        age = now-t
        reasons = []
        for kind, window, period in [('daily',14,t.date()),('weekly',84,t.isocalendar()[:2]),('monthly',365,t.strftime('%Y-%m'))]:
            key = kind,period
            if age < timedelta(days=window) and key not in used:
                reasons.append(kind)
                used.add(key)
        if not entries: reasons.append('latest')
        size = sum(q.stat().st_size for q in [p,Path(str(p)+'-wal'),Path(str(p)+'-shm')] if q.exists())
        entries.append(dict(file=p.name, bytes=size, created=t.isoformat(), retain=reasons))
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
