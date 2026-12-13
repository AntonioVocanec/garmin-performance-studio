"""Dated plan attribution and distance-based instructions. Never infer intent from performance."""
from collections import OrderedDict
from hashlib import sha256
import re
from threading import Lock
from time import monotonic

from .health import finite
from .training_decision import plan_intent

INTENTS = ('easy', 'long', 'tempo', 'intervals', 'recovery')
_HINTS = OrderedDict()
_GUARD = Lock()
_TOTAL = re.compile(r'(?<![\w/.,])(\d{1,3}(?:[.,]\d{1,3})?)\s*(km|kms|k|mi|miles?)\b', re.I)
_TARGET = re.compile(r'\b(\d{1,2}):([0-5]\d)\s*/\s*km\b', re.I)


def distance_hint(title, archived):
    """Only explicit totals, Runna's final bullet or an unambiguous single-run title."""
    km = finite(archived)
    if km is not None:
        return (km, 'archive') if 0 < km <= 500 else (None, 'invalidDistance')
    text = (title or '')[:500].strip()
    exact = re.search(r'(?:[•·|]|\b(?:total|overall|ukupno)\s*:?)\s*' + _TOTAL.pattern + r'\s*$', text, re.I)
    if not exact:
        matches = list(_TOTAL.finditer(text))
        if (len(matches) != 1 or re.search(r'\d\s*[x×]|(?<![#\d])\d+(?:[.,]\d+)?\s*[-–+]\s*\d|\d\s*m\b|\+|(?:interval|repeat|repetition|fartlek|ponavljan)', text, re.I)
                or plan_intent(text) not in ('long', 'easy', 'recovery', 'tempo')):
            return None, 'missingDistance'
        exact = matches[0]
    distance = float(exact[1].replace(',', '.')) * (1.609344 if exact[2].lower().startswith('mi') else 1)
    return (distance, 'title') if 0 < distance <= 500 else (None, 'invalidDistance')


def _intent(text):
    detected = plan_intent(text)
    if detected != 'undecided':
        return detected
    if re.search(r'\b(?:tempo|easy run|long run|recovery run|intervals?)\b', text, re.I):
        return 'undecided'
    if re.search(r'\b(?:repeats?|repetitions?|fartlek)\b', text, re.I):
        return 'intervals'
    return 'undecided'


def _key(day, title, km):
    return day, sha256((title or '').encode('utf-8')).digest(), km


def _role(intensity, text):
    if intensity == 'WARMUP' or re.search(r'\bwarm[ -]?up\b', text):
        return 'warmup'
    if intensity == 'COOLDOWN' or re.search(r'\bcool[ -]?down\b', text):
        return 'cooldown'
    if intensity in ('RECOVERY', 'REST') or re.search(r'\b(recovery|rest|walk)\b', text):
        return 'recovery'
    if re.search(r'\b(progressive|progression|build)\b', text):
        return 'progression'
    if re.search(r'\b(easy|conversational|relaxed)\b', text):
        return 'easy'
    if re.search(r'\bsteady\b', text):
        return 'steady'
    if _TARGET.search(text) or re.search(r'\b(fast|hard|tempo|threshold)\b', text):
        return 'fast'
    return None


def _block(start, length, kind, text):
    item = dict(startMeters=start, endMeters=start+length, kind=kind)
    pace = _TARGET.search(text)
    if pace and kind in ('fast', 'steady', 'progression'):
        item['targetPace'] = int(pace[1])*60+int(pace[2])
    return item


def description_blocks(description, km):
    """Parse simple, explicit distance instructions only when their sum matches the plan."""
    if not km or not description:
        return []
    raw = description[:4000].lower().split('📲')[0]
    raw = re.sub(r'^\s*[^•\n]+•\s*\d+(?:[.,]\d+)?\s*km\s*(?:•[^\n]*?(?=\s{2,}|\n|$))?', '', raw)
    if re.search(r'\d\s*[x×]|repeats?|\d+\s*(?:s|seconds?|mins?|minutes?)\b|\d+:\d\d(?!\s*/km)|^\s*•\s*\d', raw, re.M):
        return []
    result = []
    end = 0
    for part in re.split(r'\s{2,}|\n+|,\s+(?=\d)|;\s*', raw):
        step = re.fullmatch(r'\s*(\d{1,6}(?:[.,]\d{1,3})?)\s*(km|m)\b(.*)', part.strip())
        if not step or '•' in part:
            if '•' not in part and re.search(r'\d\s*(?:[km]|min)\b|warm[ -]?up|cool[ -]?down',part):
                return []
            continue
        if re.search(r'\d\s*(?:km|m)\b',step[3]):
            return []
        length = round(float(step[1].replace(',', '.'))*(1000 if step[2]=='km' else 1))
        kind = _role('', step[3])
        if not kind or length <= 0:
            return []
        result.append(_block(end, length, kind, step[3]))
        end += length
    return result if abs(end-km*1000) <= 2 and len(result) <= 80 else []


def remember_plans(events):
    # The calendar already passed through the normal dashboard sync. Keep only
    # derived instructions in memory, never calendar text, URLs or identifiers.
    for event in events:
        day, title = event.get('date'), event.get('title')
        if not day or not title:
            continue
        km, _ = distance_hint(title, event.get('distanceKm'))
        desc = (event.get('description') or '')[:4000]
        blocks = description_blocks(desc, km)
        intent = _intent(desc.split('•')[0][:60])
        key = _key(day, title, km)
        with _GUARD:
            _HINTS[key] = (intent, blocks)
            _HINTS.move_to_end(key)
            if len(_HINTS) > 1024:
                _HINTS.popitem(last=False)


def attribution(run, plans, count, manual=None):
    status = 'ambiguous' if plans else 'missing'
    intent, title, source, km, blocks = 'undecided', None, None, None, []
    reason = 'manyRuns' if count > 1 and plans else 'manyPlans' if plans else 'missing'
    if count == len(plans) == 1:
        title, archived = plans[0]
        km, source = distance_hint(title, archived)
        recorded = finite(run.get('distanceMeters'))
        status, reason = 'unverified', source if not km else 'distance'
        if km and recorded and abs(recorded/1000 - km) <= km*.1 + 1e-8:
            with _GUARD:
                hint, blocks = _HINTS.get(_key(run['date'], title, km), ('undecided', []))
            intent = _intent(title)
            if intent == 'undecided' and hint != 'undecided':
                intent, source = hint, 'description'
            status = 'matched' if intent != 'undecided' else 'unclassified'
            reason = None if status == 'matched' else status
    result = dict(status=status, intent=intent, title=title, distanceKm=km, source=source,
                  reason=reason, manual=False, blocks=blocks)
    if manual in INTENTS:
        result.update(status='matched', manual=True, intent=manual, automaticIntent=intent,
                      automaticStatus=status, source='manual')
        if manual != intent:
            result['blocks'] = []
    return result


def workout_blocks(workouts, total, title=''):
    """Only use ordered distance instructions. A timed recovery has no exact distance boundary."""
    if not isinstance(workouts, list) or len(workouts) != 1 or not isinstance(workouts[0], dict):
        return [], 'missing'
    workout = workouts[0]
    steps = workout.get('steps')
    if not isinstance(steps, list) or not steps or len(steps) > 80:
        return [], 'missing'
    end, blocks = 0, []
    for i, step in enumerate(steps):
        if not isinstance(step, dict) or step.get('stepIndex', i) != i:
            return [], 'ambiguous'
        typ = step.get('durationType')
        if typ == 'REPEAT_UNTIL_STEPS_CMPLT':
            first, count = finite(step.get('durationValue')), finite(step.get('targetValue'))
            if (first is None or count is None or not first.is_integer() or not count.is_integer()
                    or not 0 <= first < i or not 2 <= count <= 50 or i != len(blocks)
                    or len(blocks)+(i-first)*(count-1) > 80):
                return [], 'ambiguous'
            for copy in blocks[int(first):]*int(count-1):
                length = copy['endMeters']-copy['startMeters']
                blocks.append({**copy, 'startMeters':end, 'endMeters':end+length})
                end += length
            continue
        if typ != 'DISTANCE':
            return [], 'timed'
        length = finite(step.get('durationValue'))
        if not length or not 1 <= length <= 500000:
            return [], 'ambiguous'
        text = str(step.get('notes') or step.get('name') or '')[:500].lower()
        kind = _role(step.get('intensity'), text)
        if not kind:
            return [], 'unknownRole'
        blocks.append(_block(end, round(length), kind, text))
        end += round(length)
    if not total or abs(total-end) > .1*end+1e-8:
        return [], 'distance'
    if 'progress' in (title+' '+str(workout.get('workoutName') or '')).lower():
        targets = [b for b in blocks if b['kind']=='fast' and b.get('targetPace')]
        if len(targets)>1 and all(b['targetPace']<a['targetPace'] for a,b in zip(targets,targets[1:])):
            for block in targets:
                block['kind']='progression'
    return blocks, None


def enrich(run, reader, *, cached_only=False):
    """Bounded workout lookups shared by progression, section comparisons and questions."""
    if run.get('blocks') or not hasattr(reader, 'paths') or not hasattr(reader, 'read'):
        return run
    if not re.fullmatch(r'[1-9]\d{0,19}',str(run.get('id',''))):
        return run
    key = (run['id'], run['date'], run.get('distanceMeters'), run.get('durationSeconds'))
    with _GUARD:
        if not hasattr(reader, '_block_cache'):
            reader._block_cache = OrderedDict()
        saved = reader._block_cache.get(key)
        if saved and saved[0] > monotonic():
            return dict(run, **saved[1])
    if cached_only:
        return run
    path = reader.paths(run['id']).get('workouts')
    if not path:
        return run
    try:
        response = reader.read(*path)
    except (ValueError, OSError, OverflowError):
        return run
    if (not isinstance(response,dict) or not response.get('ok') or response.get('partial')
            or response.get('freshness') == 'stale'):
        return run
    data = response.get('data')
    if isinstance(data,list) and any(isinstance(w,dict) and w.get('activityId') is not None
                                    and str(w['activityId']) != str(run['id']) for w in data):
        return run
    blocks, reason = workout_blocks(data, run.get('distanceMeters'), run.get('name') or '')
    result = dict(blocks=blocks, blockSource='garmin' if blocks else None, blockReason=reason)
    with _GUARD:
        reader._block_cache[key] = monotonic() + (900 if blocks else 120), result
        reader._block_cache.move_to_end(key)
        if len(reader._block_cache) > 128:
            reader._block_cache.popitem(last=False)
    return dict(run, **result)
