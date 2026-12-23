"""Capacity to use current stock on a business date, in fixed integer units."""
from .repository import dumps, rows


def lot_availability(db, lot, as_of, *, events=None):
    day = str(as_of)
    physical = lot['quantity']
    received = lot.get('available_on')
    capacity = 0
    if received and received <= day:
        if events is None:
            events = rows(db, 'SELECT event_date,SUM(delta) AS delta FROM nutrition_inventory_transactions '
                              'WHERE lot_id=? GROUP BY event_date ORDER BY event_date', (lot['id'],))
        # An undated ledger cannot prove that a historical consumption is valid.
        if all(event['event_date'] for event in events):
            balance = sum(event['delta'] for event in events if event['event_date'] <= day)
            capacity = min(physical, balance)
            for event in events:
                if event['event_date'] > day:
                    balance += event['delta']
                    capacity = min(capacity, balance)
    return {'physical':physical, 'available':max(0, capacity),
            'receivedOn':received, 'dateKnown':bool(received)}


def available_lots(db, as_of, food_id=None, recipe_version_id=None):
    filters = ''
    args = []
    if food_id is not None:
        filters += ' AND l.food_id=?'
        args.append(food_id)
    if recipe_version_id is not None:
        filters += ' AND b.recipe_version_id=?'
        args.append(recipe_version_id)
    lots = rows(db, 'SELECT l.*,b.recipe_version_id FROM nutrition_inventory_lots l '
                    'LEFT JOIN nutrition_prep_batches b ON b.id=l.batch_id WHERE l.quantity>0' + filters +
                    ' ORDER BY l.available_on,l.received_at,l.id', args)
    # Several open lots share the same transaction ledger. Read its daily signed
    # balances once, retaining undated events so historical capacity stays unknown.
    day = str(as_of)
    eligible = [lot['id'] for lot in lots if lot.get('available_on') and lot['available_on'] <= day]
    ledger = None
    if len(eligible) > 1:
        ledger = {}
        for event in rows(db, 'SELECT lot_id,event_date,SUM(delta) AS delta FROM nutrition_inventory_transactions '
                          'WHERE lot_id IN (SELECT value FROM json_each(?)) GROUP BY lot_id,event_date '
                          'ORDER BY lot_id,event_date', (dumps(eligible),)):
            ledger.setdefault(event['lot_id'], []).append(event)
    result = []
    for lot in lots:
        events = ledger.get(lot['id'], ()) if ledger is not None else None
        capacity = lot_availability(db, lot, as_of, events=events)['available']
        if capacity:
            result.append({**lot, 'quantity':capacity})
    return result
