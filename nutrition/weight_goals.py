"""Garmin-backed weight goals, stored locally with their original baseline."""
from datetime import datetime, timezone

from .engine import decimal, fixed, text
from .repository import DomainError, one, rows, uid


def serialize(row):
    return {'id': row['id'], 'startedOn': row['started_on'],
            'startMeasurementOn': row['start_measurement_on'], 'startKg': text(decimal(row['start_weight'])),
            'targetKg': text(decimal(row['target_weight'])), 'completedOn': row['completed_on'],
            'completedKg': text(decimal(row['completed_weight'])) if row['completed_weight'] is not None else None,
            'cancelledOn': row['cancelled_on']}


def history(db):
    return [serialize(row) for row in rows(db, 'SELECT * FROM nutrition_weight_goals ORDER BY started_at_ms DESC, rowid DESC')]


def active(db):
    return next(iter(rows(db, 'SELECT * FROM nutrition_weight_goals WHERE completed_on IS NULL AND cancelled_on IS NULL')), None)


def start(db, day, target_kg, baseline):
    if active(db):
        raise DomainError('Već postoji aktivan cilj tjelesne mase.')
    target = fixed(target_kg)
    weight = fixed(baseline['weightKg'])
    if target == weight:
        raise DomainError('Ciljna masa mora se razlikovati od početne.', 422)
    goal_id = uid()
    started_at = int(datetime.now(timezone.utc).timestamp() * 1000)
    db.execute("""INSERT INTO nutrition_weight_goals
        (id, started_on, started_at_ms, start_measurement_on, start_weight, target_weight)
        VALUES (?, ?, ?, ?, ?, ?)""",
        (goal_id, str(day), started_at, baseline['date'], weight, target))
    return serialize(one(db, 'SELECT * FROM nutrition_weight_goals WHERE id=?', (goal_id,)))


def cancel(db, goal_id, day):
    result = db.execute("""UPDATE nutrition_weight_goals SET cancelled_on=?
        WHERE id=? AND completed_on IS NULL AND cancelled_on IS NULL""", (str(day), goal_id))
    if not result.rowcount:
        raise DomainError('Taj cilj više nije aktivan. Osvježi prikaz.')
    return serialize(one(db, 'SELECT * FROM nutrition_weight_goals WHERE id=?', (goal_id,)))


def completion(goal, measurements):
    for measurement in measurements:
        day = measurement['date']
        if day < goal['started_on'] or (day == goal['started_on'] and
                (measurement.get('measuredAtMs') or 0) <= goal['started_at_ms']):
            continue
        weight = fixed(measurement['weightKg'])
        if (goal['target_weight'] < goal['start_weight'] and weight <= goal['target_weight']
                or goal['target_weight'] > goal['start_weight'] and weight >= goal['target_weight']):
            return day, weight
    return None


def complete(db, goal_id, match):
    db.execute("""UPDATE nutrition_weight_goals SET completed_on=?, completed_weight=?
        WHERE id=? AND completed_on IS NULL AND cancelled_on IS NULL""", (*match, goal_id))
