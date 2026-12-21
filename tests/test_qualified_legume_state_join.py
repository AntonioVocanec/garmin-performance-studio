"""A join between preparation states is neither a second food nor an alternative."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class WholeLegumePreparationJoin(unittest.TestCase):
    def setUp(self):
        # Published row forms match the existing isolated R6 attribution cohort.
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        db_path = Path(self.home.name) / "catalog.sqlite3"
        self.core = SimpleNamespace(ARCHIVE_PATH=db_path, ENV={})
        with closing(sqlite3.connect(db_path)) as db:
            store.initialize(db)
            for identifier, name in (
                (9101, "Chickpeas (garbanzo beans, bengal gram), mature seeds, canned, drained solids"),
                (9104, "Carrot, green beans, peas, frozen"),
            ):
                store.put_food(db, dict(fdcId=identifier, description=name,
                               dataType="Foundation", foodNutrients=[]), "fixture")
            store.finish(db)
            db.commit()
        use_fixture = patch.object(manual.refresh, "read_active",
                                   return_value=SimpleNamespace(db_path=db_path, version="fixture"))
        use_fixture.start()
        self.addCleanup(use_fixture.stop)

    def ids(self, text):
        return [(row["provider"], row["sourceId"]) for row in manual.search(self.core, text, set())]

    def test_publisher_matches_both_preparations_regardless_of_join(self):
        for text in ("green peas, canned and drained", "canned and drained green peas",
                     "green peas drained and tinned", "konzervirani i ocijeđeni zeleni grašak",
                     "peas, green, canned & drained"):
            with self.subTest(text=text):
                self.assertEqual(self.ids(text), [("matvaretabellen", "06.028")])
        for text in ("canned and drained chickpeas", "garbanzo beans drained and canned"):
            with self.subTest(text=text):
                self.assertEqual(self.ids(text), [("usda", "9101")])
        # Combinations are not restricted to the example from the public record.
        self.assertEqual(manual._legume_intent("boiled and frozen peas"),
                         ("pea", frozenset({"boiled", "frozen"})))
        self.assertNotIn(("usda","9104"), self.ids("boiled and frozen peas"))

    def test_keep_mixtures_exclusions_alternatives_and_unknowns(self):
        for text in ("green peas and carrots", "peas and chickpeas canned and drained",
                     "canned or drained green peas", "canned and not drained green peas",
                     "canned and drained green peas without salt", "green and yellow peas",
                     "canned and brandname peas", "canned and and drained peas"):
            with self.subTest(text=text):
                self.assertIsNone(manual._legume_intent(text))
        for text in ("canned and frozen green peas", "canned and uncooked chickpeas",
                     "canned and drained green peas without salt", "canned or drained green peas"):
            with self.subTest(text=text):
                self.assertEqual(self.ids(text), [])
        self.assertEqual(self.ids("Carrot, cauliflower, green beans, peas, frozen")[0],
                         ("matvaretabellen", "06.075"))
