"""Find one earlier workout by task name, then verify Garmin execution."""
from datetime import date
import re
from unicodedata import normalize

from .health import finite
from .run_patterns import pulse_quality, valid_pair
from .run_similarity_segments import compare_efforts, compare_segments


_WEEK = re.compile(r'^.*?\bw(?:eek)?\s*\d+\s+(?:mon|tue|wed|thu|fri|sat|sun)\w*\s+', re.I)
_TOTAL = r'\d+(?:[.,]\d+)?\s*(?:km|mi)'
_GENERIC = {'tempo', 'intervals', 'interval', 'run', 'running', 'trčanje', 'trail running',
            'track running', 'treadmill running', 'morning run', 'evening run', 'afternoon run'}


def _label(text):
    text = normalize('NFKC', (text or '')[:500]).translate(str.maketrans('–—−‑‐', '-----'))
    text = _WEEK.sub('', text)
    text = re.sub(r'(?:[•·|]|\()\s*'+_TOTAL+r'\s*\)?\s*$', '', text, flags=re.I)
    # Garmin may truncate the parenthesised overall distance at any character.
    text = re.sub(r'\s+\(\s*[\d.,\s]*(?:k|km|m|mi)?$', '', text, flags=re.I)
    text = re.sub(r'\s*#\s*\d+\b', '', text)
    text = re.sub(r'^[^\w]+', '', text).strip()
    # Garmin often includes the location, week and workout category before the actual task.
    text = re.sub(r'(?<=\d)\s*-\s*(?=\d)', '-', text)

    text = re.sub(r'(?<=\d)\s*[x×]\s*(?=\d)', ' × ', text, flags=re.I)
    text = re.sub(r'(?<=\d)\s*(km|m|min|mi)\b', r' \1', text, flags=re.I)
    parts = re.split(r'\s+-\s+', text)
    # Location/category prefixes may be dropped, but never discard an explicit
    # workout just because a surface or venue follows the last separator.
    first_task = next((i for i, part in enumerate(parts) if _prescription(part)), len(parts)-1)
    text = ' - '.join(parts[first_task:]).strip()
    if re.search(r'\b(easy|long|recovery|lagano|oporavak|dužina)\b', text, re.I):
        text = re.sub('^'+_TOTAL+r'\s+|\s+'+_TOTAL+'$', '', text, flags=re.I)
    text = ' '.join(text.split())
    if re.search(r'\s+(?:running|trčanje)$', text, re.I) or text.casefold() in _GENERIC or not re.search(r'[^\W\d_]', text) or re.fullmatch(_TOTAL, text, re.I):
        return ''
    return text


def _task(run):
    plan = run['plan']
    if plan.get('settingsUnavailable') or (plan.get('manual') and
            plan.get('automaticIntent') not in (None, 'undecided', plan['intent'])):
        return None
    status = plan.get('automaticStatus', plan.get('status'))
    title = _label(plan.get('title')) if status in ('matched', 'inferred', 'unclassified') else ''
    name = _label(run.get('name'))
    # A different explicit ladder or repetition prescription cannot confirm this plan.
    if title and name and _prescription(title) and _prescription(name) and _prescription(title) != _prescription(name):
        return None
    label = name if _prescription(name) and not _prescription(title) else title or name
    # Some Garmin summaries cut off the final word. Only expand known task names.
    if re.fullmatch(r'Easy(?: R(?:u(?:n)?)?)?', label, re.I):
        return 'Easy Run'
    if plan['intent'] == 'long':
        short = re.sub('^'+_TOTAL+r'\s+', '', label, flags=re.I).casefold()
        for full in ('Progressive Long Run', 'Block Long Run', 'Long Run'):
            if len(short) >= 6 and full.casefold().startswith(short):
                return full
    return label


def _prescription(text):
    matches = re.findall(r'\d+(?:[.,]\d+)?(?:-\d+(?:[.,]\d+)?|\s*×\s*\d+(?:[.,]\d+)?)+(?:\s*(?:km|min|m|s)\b)?', text, re.I)
    return '|'.join(part.casefold().replace(',', '.') for part in matches)


def _metrics(row, data):
    pace, pulse = finite(row.get('paceSecondsPerKm')), finite(row.get('avgHeartRate'))
    if not valid_pair(pace,pulse) or pulse_quality(data, row['distanceMeters'])['partial']:
        pulse = None
    return (pace if pace and 90 <= pace <= 900 else None), pulse


def similar_session(run, trusted, store, *, report=None, core=None):
    """Use screened earlier records only. Never select by the resulting pace or pulse."""
    distance = finite(run.get('distanceMeters'))
    title = _task(run)
    if not distance or distance <= 0 or title is None:
        return None
    current = store.read(run)
    intent = run['plan']['intent']
    best = result = conflict = None
    for old in trusted:
        if (old['date'] >= run['date'] or str(old['id']) == str(run['id']) or old['type'] != run['type']
                or old['plan']['intent'] not in (intent, 'undecided') and intent != 'undecided'):
            continue
        meters = finite(old.get('distanceMeters'))
        other = _task(old)
        if not meters or meters <= 0 or other is None:
            continue
        named = bool(title) and title.casefold() == other.casefold()
        if not named and _prescription(title) and _prescription(other) and _prescription(title) != _prescription(other):
            continue
        data = store.read(old)
        if old['plan']['intent'] != intent:
            from .run_duel import sensor
            if sensor(old,data)['status'] == 'check':
                continue
        segments = compare_segments(current, data)
        different_recovery = segments is False
        different_structure = False
        if different_recovery:
            segments = compare_efforts(current, data) if named else None
            if not segments:
                # The exact named interval task can be compared descriptively as
                # whole activities, never as equivalent repetitions or a baseline.
                different_structure = bool(named and intent == old['plan']['intent'] == 'intervals')
                if not different_structure:
                    if named and (not conflict or old['date'] > conflict):
                        conflict = old['date']
                    continue
        if not segments and not different_structure and (not named or min(meters, distance) < .75*max(meters, distance)):
            continue
        rank = (not named, not segments, different_recovery, abs(meters-distance), -date.fromisoformat(old['date']).toordinal(), str(old['id']))
        if best is None or rank < best:
            best, previous = rank, old
            pace, pulse = _metrics(old, data)
            current_pace, current_pulse = _metrics(run, current)
            result = dict(day=old['date'], id=str(old['id']), name=old.get('name') or other, meters=meters,
                          pace=pace, pulse=pulse, currentPace=current_pace, currentPulse=current_pulse,
                          basis='blocks' if segments else 'title', label=title if named else segments,
                          segments=segments if named else None,
                          differentRecovery=bool(segments and different_recovery))
            if different_structure:
                result['differentStructure'] = True
    if conflict and not result and report is not None:
        report['differentSegmentsDay'] = conflict
    if result and result['basis']=='title' and core is not None:
        from .run_duel import watch_records, watch_km
        pair = watch_records(core, store, (run, previous))
        if pair and all(pair):
            a, b = pair
            result['watchPair'] = dict(current=len(a['rows']), previous=len(b['rows']),
                commonKm=len(watch_km(a).keys() & watch_km(b).keys()), type=run['type'],
                structured=intent=='intervals' or bool(_prescription(title)))
    return result
