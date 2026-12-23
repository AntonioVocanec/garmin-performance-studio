"""Keep Runna's timed workout reports separate from the intended calendar prescription."""
from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import json
import re

# The same header is filtered from old cached dashboard rows by overviewTraining.ts.
_REPORT = re.compile(r'^\s*(?:📊\ufe0f?\s*)?Summary\s*:\s*Distance\s*:.{1,60}?\bTime\s*:.{1,60}?\b(?:Avg\.?|Average)\s+Pace\s*:', re.I | re.S)
_DESCRIPTION = re.compile(r'(?:📋\ufe0f?\s*)?\bDescription\s*:\s*', re.I)
_END = re.compile(r'(?:♻\ufe0f?\s*)?\bLaps\s*:|📲|View in the Runna app\s*:', re.I)
_SUFFIX = re.compile(r'\s*[•·]\s*(\d+(?:[.,]\d+)?)\s*km\s*$', re.I)
_TARGET = re.compile(r'^\W*(\d+(?:[.,]\d+)?)\s*km\s+(?:[a-z-]+\s+){0,3}(?:easy|long|steady|recovery|tempo|progression|pace)\s+run\b', re.I)


def is_report(event):
    return bool(_REPORT.match(event.get('description') or ''))


def instructions(event):
    sections = _DESCRIPTION.split(event.get('description') or '', maxsplit=1)
    return _END.split(sections[1], maxsplit=1)[0].strip() if len(sections) == 2 else ''


def _identity(event):
    return event['date'], ' '.join(_SUFFIX.sub('', event['title']).casefold().split())


_RESULT = re.compile(
    r'^\s*(?:📊\ufe0f?\s*)?Summary\s*:\s*Distance\s*:\s*(\d{1,4}[.,]\d{2})\s*km\s+'
    r'Time\s*:\s*(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)\s+(?:Avg\.?|Average)\s+Pace\s*:', re.I)


def measured_report(event):
    """Only keep the measured header, never a second plan, laps or source links."""
    match = _RESULT.match(event.get('description') or '')
    start = event.get('start')
    if not match or event.get('allDay') or not isinstance(start, str):
        return None
    return dict(date=event['date'], start=start, description=match[0], _sequence=event.get('_sequence', 0))


def report_matches(report, run):
    """Compare recorded values only. A result never supplies a planned distance."""
    result = _RESULT.match(report.get('description') or '')
    start, actual = report.get('start'), run['date']
    if not result or report.get('allDay') or not start or not actual:
        return False
    try:
        zone = ZoneInfo('Europe/Zagreb')
        stamps = []
        for index, raw in enumerate((start, actual)):
            if not re.match(r'^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d', raw):
                return False
            t = datetime.fromisoformat(raw)
            if t.tzinfo is None:
                if index == 0 or t.replace(tzinfo=zone).utcoffset() != t.replace(tzinfo=zone, fold=1).utcoffset():
                    return False
                t = t.replace(tzinfo=zone)
            if t.astimezone(zone).date().isoformat() != report['date']:
                return False
            stamps.append(t.timestamp())
    except (ValueError, TypeError, OverflowError, ZoneInfoNotFoundError):
        return False
    meters = round(float(result[1].replace(',', '.')) * 1000)
    seconds = int(result[2] or 0) * 3600 + int(result[3]) * 60 + int(result[4])
    return (stamps[0] == stamps[1] and meters > 0 and seconds > 0
            and (run['distanceMeters'] or 0) > 0 and abs(run['distanceMeters'] - meters) <= 5
            and (run['durationSeconds'] or 0) > 0 and abs(run['durationSeconds'] - seconds) <= 1)


def archived_target(title, km):
    """A missing legacy total can be recovered when both planned labels agree."""
    if km is not None:
        return km
    title = title or ''
    suffix, prefix = _SUFFIX.search(title), _TARGET.match(title)
    if suffix and prefix:
        first, last = (float(m[1].replace(',', '.')) for m in (prefix, suffix))
        if first == last and 0 < first < 1e5:
            return first
    return None


def from_instructions(event):
    """Use a prescription only. Summary, elapsed time and laps never supply a plan."""
    text = instructions(event)
    if not text or not re.search(r'\b(?:warm up|cool down|pace|repeats?|easy run|target)\b|\bat\s+\d+:\d+\s*/km\b', text, re.I):
        return None
    labels = {float(m[1].replace(',', '.')) for m in (_SUFFIX.search(event['title']), _TARGET.match(event['title'])) if m}
    km = labels.pop() if len(labels) == 1 and 0 < min(labels) < 1e5 else None
    return dict(date=event['date'], title=event['title'], description=text, start=None, allDay=False,
                distanceKm=km, intervalDistanceKm=None,
                distanceStatus='planned_title' if km else 'unknown', durationRangeSeconds=None,
                durationSeconds=None, runnaUrl=event.get('runnaUrl'), planSource='completedInstructions')


def visible_plan(data):
    if is_report(data):
        return None if data.get('_hiddenReport') else from_instructions(data)
    result = {k:v for k,v in data.items() if not k.startswith('_')}
    if result.get('distanceKm') is None:
        result['distanceKm'] = archived_target(result.get('title'), None)
        if result['distanceKm'] is not None:
            result['distanceStatus'] = 'planned_title'
    if not result.get('description') and data.get('_instructions'):
        result['description'] = data['_instructions']
    if not result.get('runnaUrl') and data.get('_workoutUrl'):
        result['runnaUrl'] = data['_workoutUrl']
    return result


def enrich(original, report):
    # Keep the effective plan unchanged for revision checks. These fields are
    # fallback metadata for old planned rows that lacked the full instructions.
    text = instructions(report)
    if text and not original.get('description'):
        original['_instructions'] = text
    if report.get('runnaUrl') and not original.get('runnaUrl'):
        original['_workoutUrl'] = report['runnaUrl']


def _rehome_decision(db, revision, destination):
    """A hidden report must not keep an activity reserved or erase an undo."""
    row = db.execute('''SELECT activity_id,action,decided_at FROM overview_link_history
                        WHERE current=1 AND revision=?''', (revision,)).fetchone()
    if not row:
        return
    db.execute('UPDATE overview_link_history SET current=0 WHERE current=1 AND revision=?', (revision,))
    if not destination:
        return
    key, rev = destination
    if db.execute('SELECT 1 FROM overview_link_history WHERE plan_id=? AND current=1', (key,)).fetchone():
        return
    version = db.execute('SELECT COALESCE(max(version),0)+1 FROM overview_link_history WHERE revision=?', (rev,)).fetchone()[0]
    db.execute('''INSERT INTO overview_link_history(plan_id,revision,activity_id,version,action,decided_at,current)
                  VALUES(?,?,?,?,?,?,1)''', (key, rev, row[0], version, row[1], row[2]))


def _recover_decision(db, revision):
    # Older V1 also disabled the latest user decision when it marked a missing
    # all-day plan removed. Never take back an activity confirmed elsewhere.
    row = db.execute('''SELECT version,activity_id,action,current FROM overview_link_history
                        WHERE revision=? ORDER BY version DESC LIMIT 1''', (revision,)).fetchone()
    if not row or row[3]:
        return
    if row[2] == 'confirm' and db.execute("""SELECT 1 FROM overview_link_history
        WHERE activity_id=? AND action='confirm' AND current=1""", (row[1],)).fetchone():
        return
    db.execute('UPDATE overview_link_history SET current=1 WHERE revision=? AND version=?', (revision,row[0]))


def reconcile(db):
    """Repair earlier V1 imports and keep completion reports out of projected plans.

    Only match on date + exact normalized planned title. A matching report can
    protect a disappearing all-day plan. Different real plans are never merged.
    """
    originals, reports, withdrawn = defaultdict(list), defaultdict(list), set()
    for key, rev, raw, removed, changed in db.execute('''SELECT plan_id,revision,payload,removed,changed
                                                        FROM overview_plan_history WHERE current=1'''):
        item = json.loads(raw)
        if is_report(item):
            if not removed:
                reports[_identity(item)].append((rev, item))
            continue
        # Older V1 omitted all-day plans by flipping 'removed' on the original
        # row. An explicit cancellation always produced a changed revision.
        recoverable = bool(item.get('allDay') and not changed and not item.get('_withdrawn'))
        if not removed or recoverable:
            originals[_identity(item)].append((key, rev, item, removed, changed))
        elif item.get('_withdrawn'):
            withdrawn.add(_identity(item))
    protected = set()
    for identity, group in reports.items():
        choices = originals[identity]
        active = [entry for entry in choices if not entry[3]]
        if active or identity in withdrawn:
            choices = active
        matching = len(choices) == len(group) == 1
        destination = None
        if matching:
            key, rev, original, removed, changed = choices[0]
            updated = dict(original)
            enrich(updated, group[0][1])
            if removed or updated != original:
                db.execute('UPDATE overview_plan_history SET payload=?,removed=0 WHERE revision=?',
                           (json.dumps(updated, ensure_ascii=False), rev))
            if not changed:
                destination = key, rev
        protected.update(option[0] for option in choices if not option[3] or matching)
        for report_rev, report in group:
            hide = bool(choices) or identity in withdrawn or not from_instructions(report)
            if hide:
                _rehome_decision(db, report_rev, destination)
                if not report.get('_hiddenReport'):
                    report['_hiddenReport'] = True
                    db.execute('UPDATE overview_plan_history SET payload=? WHERE revision=?',
                               (json.dumps(report, ensure_ascii=False), report_rev))
        if matching and removed:
            _recover_decision(db, rev)
    return protected


def legacy_reports(db, start, end):
    """Match only known report timestamps in the older archive lacking descriptions."""
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='overview_plan_history'").fetchone():
        return set()
    excluded = set()
    for (raw,) in db.execute('SELECT payload FROM overview_plan_history WHERE day BETWEEN ? AND ?', (str(start), str(end))):
        item = json.loads(raw)
        if is_report(item):
            excluded.add((item['date'], item['title'], item['start']))
    return excluded
