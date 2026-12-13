"""Persistent post-workout ratings for one archived activity."""
from time import time
from datetime import datetime, timezone
from fastapi import HTTPException


def decode(summary):
    raw = summary.get('directWorkoutRpe')
    feel = summary.get('directWorkoutFeel')
    rpe = int(raw / 10) if type(raw) in (float, int) and raw in range(0, 101, 10) else None
    return rpe, feel if type(feel) in (float, int) and feel in (0, 25, 50, 75, 100) else None


def read(db, key, day):
    row = db.execute("""SELECT v.watch_rpe,v.watch_feel,coalesce(v.manual_rpe,r.rpe),
        v.manual_feel,v.checked_at FROM activities a LEFT JOIN activity_reviews v USING(activity_id)
        LEFT JOIN activity_rpe r USING(activity_id) WHERE a.activity_id=? AND a.activity_date=?""",
        (key, str(day))).fetchone()
    if row is None:
        raise HTTPException(404, 'Aktivnost nije na odabranom datumu.')
    return dict(ok=True, **dict(zip(('watchRpe','watchFeel','manualRpe','manualFeel','checkedAt'), row)))


def review(core, key, day, manual=None):
    with core.archive_connection() as db:
        state = read(db,key,day)
        if manual is not None:
            db.execute("""INSERT INTO activity_reviews(activity_id,manual_rpe,manual_feel) VALUES(?,?,?)
                ON CONFLICT(activity_id) DO UPDATE SET manual_rpe=coalesce(excluded.manual_rpe,manual_rpe),
                manual_feel=coalesce(excluded.manual_feel,manual_feel)""",(key,manual.rpe,manual.feel))
            if manual.rpe is not None:
                # Preserve the activity note and keep the weekly report in sync.
                stamp = datetime.now(timezone.utc).isoformat()
                updated = db.execute("UPDATE activity_rpe SET rpe=?,updated_at=? WHERE activity_id=?",
                                     (manual.rpe,stamp,key))
                if not updated.rowcount:
                    db.execute("INSERT INTO activity_rpe(activity_id,activity_date,rpe,updated_at) VALUES(?,?,?,?)",
                               (key,str(day),manual.rpe,stamp))
            db.commit()
            return read(db,key,day)
    now = int(time())
    if state['checkedAt'] and now - state['checkedAt'] < 300:
        return state
    response = core.safe_call('activity-service/activity/'+key, None)
    if not response.get('ok'):
        return state
    data = response.get('data') or {}
    if not isinstance(data, dict) or str(data.get('activityId',key)) != key:
        return state
    rpe, feel = decode(data.get('summaryDTO') or data)
    with core.archive_connection() as db:
        read(db,key,day)
        db.execute("""INSERT INTO activity_reviews(activity_id,watch_rpe,watch_feel,checked_at)
            VALUES(?,?,?,?) ON CONFLICT(activity_id) DO UPDATE SET
            watch_rpe=coalesce(excluded.watch_rpe,watch_rpe), watch_feel=coalesce(excluded.watch_feel,watch_feel),
            checked_at=excluded.checked_at WHERE checked_at IS NULL OR checked_at<=excluded.checked_at""",
            (key,rpe,feel,now))
        db.commit()
        return read(db,key,day)
