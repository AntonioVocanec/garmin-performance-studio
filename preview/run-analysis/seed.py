"""Synthetic fixtures for a fresh, isolated Run Analysis preview database."""
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path

from nutrition.normalization import comparison
from studio_analytics.health import METRICS, store_activities
from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_purpose import _path, _save


def seed(core, today):
    today = date.fromisoformat(str(today))
    stamp = datetime.now(timezone.utc).isoformat()

    def day(offset):
        return str(today - timedelta(days=offset))

    def run(key, offset, title, km, pulse, hour, rpe):
        return dict(id=str(key), date=f'{day(offset)}T{hour:02d}:30:00', name=title,
                    type='running', isRun=True, distanceMeters=km*1000, durationSeconds=km*315,
                    paceSecondsPerKm=315, avgHeartRate=pulse, elevationGain=km*2,
                    trainingLoad=km*6, rpe=rpe)

    activities = [run(9101, 0, 'Jutarnje trčanje uz rijeku', 8, 140, 7, 3),
                  run(9102, 0, 'Večernje trčanje', 4, 144, 18, None)]
    # Six separate days make three pairs. A seventh run follows an open diary.
    for i, offset in enumerate(range(1, 20, 3)):
        title = 'Lagano trčanje uz rijeku' if i % 2 == 0 else 'Lagani krug kroz park'
        activities.append(run(9103+i, offset, title, 8, 150 if i % 2 == 0 else 145, 7, 4))
    archive = Path(core.ARCHIVE_PATH)
    store = LocalRuns(archive)
    with core.archive_connection() as db:
        if (archive.name == 'garmin-dashboard.sqlite3' or store.folder.exists() or
                _path(db).exists() or any(db.execute(f'SELECT 1 FROM {table} LIMIT 1').fetchone()
                for table in ('activities', 'nutrition_food_log_entries', 'health_observations'))):
            raise ValueError('Za probu je potrebna prazna izdvojena baza.')
        _save(_path(db), {a['date'][:10]+'/'+a['id']:'easy' for a in activities})
        for a in activities:
            if a['rpe'] is not None:
                db.execute('INSERT INTO activity_reviews (activity_id,watch_rpe) VALUES (?,?)',
                           (a['id'], a['rpe']))
        for i in range(30):
            metrics = {'sleepSeconds': 26400 + (i % 3)*300, 'hrv': 68 + i % 6,
                       'restingHeartRate': 49 - i % 4, 'sleepScore': 83 + i % 7}
            if i:
                metrics['burnedTotal'] = 2300
            for key, value in metrics.items():
                source = 'dailySummaries' if key == 'burnedTotal' else METRICS[key][0]
                db.execute('INSERT INTO health_observations VALUES (?,?,?,?,?)',
                           (day(i), key, value, source, stamp))
            for source in ('dailySummaries', 'hrv', 'sleepHistory'):
                db.execute('INSERT INTO health_fetches VALUES (?,?,?,?,NULL)',
                           (day(i), source, 'available', stamp))
            lower_intake = i % 6 == 2  # 180 g and 2400 kcal versus 260 g and 2000 kcal.
            db.execute('INSERT INTO nutrition_diary_days VALUES (?,?)', (day(i), i not in (0,20)))
            meals = [('breakfast', 'Zobena kaša s bananom', 500, 60, 25),
                     ('lunch', 'Rižoto s povrćem', 800, 45 if lower_intake else 140, 25),
                     ('dinner', 'Tjestenina s piletinom', 700, 60, 45)]
            if lower_intake:
                meals.append(('snack', 'Orašasti plodovi i skyr', 400, 15, 30))
            for meal, title, kcal, grams, protein in meals[:1] if i == 0 else meals:
                snapshot = dict(kcal=kcal, carbs=grams, protein=protein,
                                fat=round((kcal-4*(grams+protein))/9, 2), sourceKind='food')
                snapshot['comparableNutrients'], snapshot['carbComparison'] = comparison(
                    snapshot, {'carbDefinition':'eu_available'})
                db.execute("""INSERT INTO nutrition_food_log_entries
                    (id,entry_date,meal,name,quantity,unit,snapshot_json,voided,created_at)
                    VALUES (?,?,?,?,1000,'g',?,0,?)""",
                    (f'preview-{i}-{meal}',day(i),meal,title,json.dumps(snapshot),stamp))

    core.persist_activities(activities)
    store_activities(core, activities, dict(ok=True, _fetchedAt=stamp), today-timedelta(days=90), today)
    for a in activities:
        if a['id'] == '9102':
            continue
        pattern = [-5, -3, -1, 1, 0, 3, 2, 3]
        splits = [dict(km=n, pace=315, moving=315, pulse=a['avgHeartRate']+pattern[n-1], elapsed=315*n,
                       ascent=2, stopped=0, power=300, coverage=1, pulseCoverage=1)
                  for n in range(1, 9)]
        store.update(a, km=splits, elapsed=a['durationSeconds'])
    return [dict(a, date=a['date'][:10], startedAt=a['date']) for a in activities]
