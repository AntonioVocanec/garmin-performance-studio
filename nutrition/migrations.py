"""Additive migrations registered by the existing archive runner."""
import sqlite3


def create(db: sqlite3.Connection, statements: list[str]) -> None:
    for statement in statements:
        db.execute(statement)


def migration_4(db: sqlite3.Connection) -> None:
    create(db, [
        "CREATE TABLE nutrition_profiles (id INTEGER PRIMARY KEY CHECK(id=1), data_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)",
        "CREATE TABLE nutrition_target_periods (effective_date TEXT PRIMARY KEY, data_json TEXT NOT NULL)",
        "CREATE TABLE nutrition_foods (id TEXT PRIMARY KEY, name TEXT NOT NULL, state TEXT NOT NULL, unit TEXT NOT NULL, grams_per_unit INTEGER, minimum_quantity INTEGER NOT NULL DEFAULT 0 CHECK(minimum_quantity>=0), allergens_json TEXT NOT NULL, allergens_known INTEGER NOT NULL DEFAULT 0, dietary_tags_json TEXT NOT NULL DEFAULT '[]', archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1)",
        "CREATE TABLE nutrition_nutrition_versions (id TEXT PRIMARY KEY, food_id TEXT NOT NULL REFERENCES nutrition_foods(id), source TEXT NOT NULL, source_id TEXT, retrieved_at TEXT NOT NULL, basis TEXT NOT NULL DEFAULT '100g', UNIQUE(food_id,id))",
        "CREATE TABLE nutrition_nutrient_values (version_id TEXT NOT NULL REFERENCES nutrition_nutrition_versions(id), nutrient TEXT NOT NULL, value INTEGER NOT NULL CHECK(value>=0), unit TEXT NOT NULL, PRIMARY KEY(version_id,nutrient))",
        "CREATE TABLE nutrition_operations (id TEXT PRIMARY KEY, operation_type TEXT NOT NULL, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL, result_json TEXT NOT NULL, created_at TEXT NOT NULL, reversed_by TEXT REFERENCES nutrition_operations(id), UNIQUE(operation_type,idempotency_key))",
        "CREATE TABLE nutrition_inventory_lots (id TEXT PRIMARY KEY, food_id TEXT REFERENCES nutrition_foods(id), batch_id TEXT REFERENCES nutrition_prep_batches(id), quantity INTEGER NOT NULL CHECK(quantity>=0), initial_quantity INTEGER NOT NULL CHECK(initial_quantity>0), unit TEXT NOT NULL, location TEXT NOT NULL, expires_on TEXT, received_at TEXT NOT NULL, cost INTEGER CHECK(cost>=0), version INTEGER NOT NULL DEFAULT 1, CHECK((food_id IS NULL) != (batch_id IS NULL)))",
        "CREATE TABLE nutrition_inventory_transactions (id TEXT PRIMARY KEY, operation_id TEXT NOT NULL REFERENCES nutrition_operations(id), lot_id TEXT NOT NULL REFERENCES nutrition_inventory_lots(id), delta INTEGER NOT NULL, reason TEXT NOT NULL)",
        "CREATE INDEX nutrition_lot_fefo ON nutrition_inventory_lots(food_id,expires_on,received_at)",
        "CREATE INDEX nutrition_transaction_operation ON nutrition_inventory_transactions(operation_id)",
        "CREATE TABLE nutrition_price_history (id TEXT PRIMARY KEY, food_id TEXT NOT NULL REFERENCES nutrition_foods(id), quantity INTEGER NOT NULL CHECK(quantity>0), unit TEXT NOT NULL, cost INTEGER NOT NULL CHECK(cost>=0), currency TEXT NOT NULL CHECK(currency='EUR'), purchased_on TEXT NOT NULL, operation_id TEXT REFERENCES nutrition_operations(id))",
    ])


def migration_5(db: sqlite3.Connection) -> None:
    create(db, [
        "CREATE TABLE nutrition_recipes (id TEXT PRIMARY KEY, name TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1)",
        "CREATE TABLE nutrition_recipe_versions (id TEXT PRIMARY KEY, recipe_id TEXT NOT NULL REFERENCES nutrition_recipes(id), version_number INTEGER NOT NULL, data_json TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(recipe_id,version_number))",
        "CREATE TABLE nutrition_recipe_ingredients (version_id TEXT NOT NULL REFERENCES nutrition_recipe_versions(id), position INTEGER NOT NULL, food_id TEXT NOT NULL REFERENCES nutrition_foods(id), quantity INTEGER NOT NULL CHECK(quantity>0), optional INTEGER NOT NULL DEFAULT 0, food_snapshot_json TEXT NOT NULL, PRIMARY KEY(version_id,position))",
        "CREATE TABLE nutrition_recipe_steps (version_id TEXT NOT NULL REFERENCES nutrition_recipe_versions(id), position INTEGER NOT NULL, instruction TEXT NOT NULL, PRIMARY KEY(version_id,position))",
    ])


def migration_6(db: sqlite3.Connection) -> None:
    create(db, [
        "CREATE TABLE nutrition_prep_batches (id TEXT PRIMARY KEY, recipe_version_id TEXT NOT NULL REFERENCES nutrition_recipe_versions(id), operation_id TEXT NOT NULL UNIQUE REFERENCES nutrition_operations(id), portions INTEGER NOT NULL CHECK(portions>0), cooked_mass INTEGER CHECK(cooked_mass>0), snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL)",
        "CREATE TABLE nutrition_prepared_portions (id TEXT PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES nutrition_prep_batches(id), lot_id TEXT NOT NULL UNIQUE REFERENCES nutrition_inventory_lots(id))",
        "CREATE TABLE nutrition_food_log_entries (id TEXT PRIMARY KEY, entry_date TEXT NOT NULL, meal TEXT NOT NULL, name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), unit TEXT NOT NULL, snapshot_json TEXT NOT NULL, operation_id TEXT UNIQUE REFERENCES nutrition_operations(id), voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)",
        "CREATE TABLE nutrition_food_log_nutrients (entry_id TEXT NOT NULL REFERENCES nutrition_food_log_entries(id), nutrient TEXT NOT NULL, value INTEGER NOT NULL CHECK(value>=0), PRIMARY KEY(entry_id,nutrient))",
        "CREATE TABLE nutrition_diary_days (entry_date TEXT PRIMARY KEY, complete INTEGER NOT NULL CHECK(complete IN (0,1)))",
        "CREATE INDEX nutrition_log_date ON nutrition_food_log_entries(entry_date)",
    ])


def migration_7(db: sqlite3.Connection) -> None:
    create(db, [
        "CREATE TABLE nutrition_meal_plan_entries (id TEXT PRIMARY KEY, entry_date TEXT NOT NULL, meal TEXT NOT NULL, recipe_version_id TEXT NOT NULL REFERENCES nutrition_recipe_versions(id), portions INTEGER NOT NULL CHECK(portions>0), status TEXT NOT NULL DEFAULT 'planned', version INTEGER NOT NULL DEFAULT 1)",
        "CREATE INDEX nutrition_plan_date ON nutrition_meal_plan_entries(entry_date)",
        "CREATE TABLE nutrition_inventory_reservations (id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES nutrition_meal_plan_entries(id) ON DELETE CASCADE, lot_id TEXT NOT NULL REFERENCES nutrition_inventory_lots(id), quantity INTEGER NOT NULL CHECK(quantity>0))",
        "CREATE TABLE nutrition_shopping_lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)",
        "CREATE TABLE nutrition_shopping_items (id TEXT PRIMARY KEY, list_id TEXT NOT NULL REFERENCES nutrition_shopping_lists(id), food_id TEXT NOT NULL REFERENCES nutrition_foods(id), required INTEGER NOT NULL CHECK(required>=0), quantity INTEGER NOT NULL CHECK(quantity>=0), package_size INTEGER CHECK(package_size>0), checked INTEGER NOT NULL DEFAULT 0, received INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, UNIQUE(list_id,food_id))",
        "CREATE TABLE nutrition_shopping_sources (item_id TEXT NOT NULL REFERENCES nutrition_shopping_items(id), plan_id TEXT NOT NULL REFERENCES nutrition_meal_plan_entries(id), PRIMARY KEY(item_id,plan_id))",
    ])


def migration_8(db: sqlite3.Connection) -> None:
    create(db, [
        "CREATE TABLE nutrition_ai_requests (id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, payload_hash TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL, tokens_reserved INTEGER NOT NULL, result_json TEXT, error TEXT)",
        "CREATE TABLE nutrition_ai_drafts (id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES nutrition_ai_requests(id), proposal_json TEXT NOT NULL, saved_recipe_id TEXT REFERENCES nutrition_recipes(id))",
    ])


def migration_9(db: sqlite3.Connection) -> None:
    db.execute("CREATE TABLE nutrition_prep_schedule (id TEXT PRIMARY KEY, planned_date TEXT NOT NULL, recipe_version_id TEXT NOT NULL REFERENCES nutrition_recipe_versions(id), portions INTEGER NOT NULL CHECK(portions>0), status TEXT NOT NULL DEFAULT 'planned', operation_id TEXT REFERENCES nutrition_operations(id))")
    db.execute('CREATE INDEX nutrition_prep_schedule_date ON nutrition_prep_schedule(planned_date,status)')


def migration_10(db: sqlite3.Connection) -> None:
    db.execute('ALTER TABLE nutrition_nutrition_versions ADD COLUMN metadata_json TEXT')


def migration_11(db: sqlite3.Connection) -> None:
    db.execute('ALTER TABLE nutrition_inventory_lots ADD COLUMN available_on TEXT')
    db.execute('ALTER TABLE nutrition_inventory_transactions ADD COLUMN event_date TEXT')


def migration_13(db: sqlite3.Connection) -> None:
    db.execute('DROP INDEX nutrition_lot_fefo')
    db.execute('ALTER TABLE nutrition_inventory_lots DROP COLUMN expires_on')
    db.execute('CREATE INDEX nutrition_lot_received ON nutrition_inventory_lots(food_id, available_on, received_at)')


def migration_14(db: sqlite3.Connection) -> None:
    db.execute("CREATE TABLE nutrition_food_barcodes ("
               "gtin TEXT PRIMARY KEY NOT NULL, food_id TEXT NOT NULL REFERENCES nutrition_foods(id))")


def migration_15(db: sqlite3.Connection) -> None:
    db.execute("""CREATE TABLE nutrition_weight_goals (
        id TEXT PRIMARY KEY, started_on TEXT NOT NULL, started_at_ms INTEGER NOT NULL,
        start_measurement_on TEXT NOT NULL, start_weight INTEGER NOT NULL CHECK(start_weight>0),
        target_weight INTEGER NOT NULL CHECK(target_weight>0 AND target_weight<>start_weight),
        completed_on TEXT, completed_weight INTEGER CHECK(completed_weight>0), cancelled_on TEXT,
        CHECK((completed_on IS NULL)=(completed_weight IS NULL)),
        CHECK(completed_on IS NULL OR cancelled_on IS NULL)
    )""")
    db.execute("""CREATE UNIQUE INDEX nutrition_one_active_weight_goal
        ON nutrition_weight_goals ((1)) WHERE completed_on IS NULL AND cancelled_on IS NULL""")


def migration_16(db: sqlite3.Connection) -> None:
    db.execute('CREATE TABLE nutrition_final_garmin_targets (entry_date TEXT PRIMARY KEY, calories TEXT NOT NULL)')


def migration_17(db: sqlite3.Connection) -> None:
    db.execute("""CREATE TABLE nutrition_meal_photos (
        entry_date TEXT NOT NULL, meal TEXT NOT NULL,
        photo_id TEXT NOT NULL UNIQUE, jpeg BLOB NOT NULL,
        PRIMARY KEY(entry_date, meal))""")


def migration_18(db: sqlite3.Connection) -> None:
    from .meal_photos import thumbnail
    db.execute('ALTER TABLE nutrition_meal_photos RENAME TO nutrition_meal_photos_old')
    db.execute("""CREATE TABLE nutrition_meal_photos (
        photo_id TEXT PRIMARY KEY NOT NULL, entry_date TEXT NOT NULL, meal TEXT NOT NULL,
        jpeg BLOB NOT NULL, thumbnail BLOB NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
        position INTEGER NOT NULL, created_at TEXT, UNIQUE(entry_date, meal, position))""")
    for day, meal, photo_id, jpeg in db.execute('SELECT entry_date,meal,photo_id,jpeg FROM nutrition_meal_photos_old'):
        db.execute('INSERT INTO nutrition_meal_photos VALUES (?,?,?,?,?,?,?,1,NULL)',
                   (photo_id, day, meal, jpeg, *thumbnail(jpeg)))
    # A downgrade exposes one picture to old clients and retains the others in the
    # same database. Restore those rows when the collection schema becomes active.
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meal_photos_rollback_v18'").fetchone():
        db.execute("""UPDATE nutrition_meal_photos SET (position,created_at)=(SELECT position,created_at
            FROM meal_photo_first_metadata_v18 AS m WHERE m.photo_id=nutrition_meal_photos.photo_id)
            WHERE photo_id IN (SELECT photo_id FROM meal_photo_first_metadata_v18)""")
        db.execute('DROP TABLE meal_photo_first_metadata_v18')
        db.execute("""INSERT INTO nutrition_meal_photos
            SELECT * FROM meal_photos_rollback_v18 ORDER BY entry_date,meal,position""")
        db.execute('DROP TABLE meal_photos_rollback_v18')
    db.execute('DROP TABLE nutrition_meal_photos_old')


def migration_19(db: sqlite3.Connection) -> None:
    statements = [
        """CREATE TABLE supplement_products (
            id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL)""",
        """CREATE TABLE supplement_declarations (
            id TEXT PRIMARY KEY NOT NULL, product_id TEXT NOT NULL REFERENCES supplement_products(id),
            data_json TEXT NOT NULL, front_image BLOB, front_thumbnail BLOB, label_image BLOB,
            created_at TEXT NOT NULL, UNIQUE(product_id,id))""",
        """CREATE TABLE supplement_bottles (
            id TEXT PRIMARY KEY NOT NULL, product_id TEXT NOT NULL REFERENCES supplement_products(id),
            declaration_id TEXT NOT NULL, tracking INTEGER NOT NULL CHECK(tracking IN (0,1)),
            quantity INTEGER NOT NULL CHECK(quantity>=0), created_at TEXT NOT NULL,
            FOREIGN KEY(product_id,declaration_id) REFERENCES supplement_declarations(product_id,id))""",
        """CREATE TABLE supplement_slots (
            id TEXT PRIMARY KEY NOT NULL, weekdays INTEGER NOT NULL CHECK(weekdays BETWEEN 1 AND 127),
            start_date TEXT NOT NULL, end_date TEXT, CHECK(end_date IS NULL OR end_date>=start_date))""",
        """CREATE TABLE supplement_slot_versions (
            slot_id TEXT NOT NULL REFERENCES supplement_slots(id), effective_date TEXT NOT NULL,
            bottle_id TEXT NOT NULL REFERENCES supplement_bottles(id), meal TEXT NOT NULL,
            quantity INTEGER NOT NULL CHECK(quantity>0), PRIMARY KEY(slot_id,effective_date))""",
        """CREATE TABLE supplement_slot_overrides (
            slot_id TEXT NOT NULL REFERENCES supplement_slots(id), entry_date TEXT NOT NULL,
            bottle_id TEXT REFERENCES supplement_bottles(id), meal TEXT,
            quantity INTEGER CHECK(quantity>0), PRIMARY KEY(slot_id,entry_date))""",
        """CREATE TABLE supplement_doses (
            id TEXT PRIMARY KEY NOT NULL, slot_id TEXT REFERENCES supplement_slots(id), entry_date TEXT NOT NULL,
            meal TEXT NOT NULL, bottle_id TEXT NOT NULL REFERENCES supplement_bottles(id),
            declaration_id TEXT NOT NULL REFERENCES supplement_declarations(id),
            status TEXT NOT NULL CHECK(status IN ('taken','skipped','voided')),
            quantity INTEGER NOT NULL CHECK(quantity>0), deducted INTEGER NOT NULL CHECK(deducted BETWEEN 0 AND quantity),
            revision INTEGER NOT NULL CHECK(revision>0), UNIQUE(slot_id,entry_date))""",
        "CREATE INDEX supplement_doses_day ON supplement_doses(entry_date,status)",
    ]
    existing = db.execute("SELECT name, type, sql FROM sqlite_master WHERE name GLOB 'supplement_*' ORDER BY name").fetchall()
    if not existing:
        create(db, statements)
        return
    # Rollback to v18 retains this additive schema and its rows. Validate
    # exactly what the current migration would create before reusing it.
    from contextlib import closing
    with closing(sqlite3.connect(':memory:')) as reference:
        create(reference, statements)
        expected = reference.execute(
            "SELECT name, type, sql FROM sqlite_master WHERE name GLOB 'supplement_*' ORDER BY name"
        ).fetchall()
    if [tuple(row) for row in existing] != expected:
        raise sqlite3.DatabaseError('Nespojiva postojeća shema dodataka prehrani.')



def migration_22(db: sqlite3.Connection) -> None:
    # Separate tombstones retain all declarations, doses and inventory row IDs.
    db.execute("""CREATE TABLE IF NOT EXISTS nutrition_supplement_archives (
        bottle_id TEXT PRIMARY KEY NOT NULL REFERENCES supplement_bottles(id), archived_at TEXT NOT NULL)""")


def install_ai_chat_v1(db: sqlite3.Connection) -> None:
    """Additive extension, safe for the previous Studio to open after rollback."""
    from .repository import digest

    db.execute("""CREATE TABLE IF NOT EXISTS nutrition_ai_tastes_v1 (
        id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, items_json TEXT NOT NULL)""")
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nutrition_ai_chat_v1'").fetchone():
        return
    db.execute("""CREATE TABLE nutrition_ai_chat_v1 (
        request_id TEXT PRIMARY KEY NOT NULL REFERENCES nutrition_ai_requests(id),
        preview_id TEXT NOT NULL UNIQUE REFERENCES nutrition_ai_requests(id),
        thread_id TEXT NOT NULL REFERENCES nutrition_ai_requests(id))""")
    db.execute("CREATE INDEX nutrition_ai_chat_thread_v1 ON nutrition_ai_chat_v1(thread_id)")
    # Older creative requests fingerprint their own preview ID. Never pair by
    # timestamp or include unrelated AI tools, pending previews or failed calls.
    previews = {digest(pid): pid for (pid,) in db.execute("""
        SELECT id FROM nutrition_ai_requests WHERE state='used' AND idempotency_key='preview:'||id
        AND json_extract(CASE WHEN json_valid(result_json) THEN result_json END,'$.format')='creative-brief-v1'""")}
    for rid, ref in db.execute("""
        SELECT min(r.id),r.payload_hash FROM nutrition_ai_requests r
        JOIN nutrition_ai_drafts d ON d.request_id=r.id
        WHERE r.state='success' AND json_extract(CASE WHEN json_valid(d.proposal_json)
            THEN d.proposal_json END,'$.format')='creative-brief-v1'
        GROUP BY r.payload_hash HAVING count(*)=1"""):
        if ref in previews:
            db.execute("INSERT INTO nutrition_ai_chat_v1 VALUES (?,?,?)", (rid, previews[ref], rid))


MIGRATIONS = {4: migration_4, 5: migration_5, 6: migration_6, 7: migration_7, 8: migration_8, 9:migration_9, 10:migration_10, 11:migration_11, 13:migration_13, 14:migration_14, 15:migration_15, 16:migration_16, 17:migration_17, 18:migration_18, 19:migration_19, 22:migration_22}
