"""An identical canonical query must not repeat ranking within one request."""
from unittest.mock import patch
import unittest
from nutrition.providers import usda_manual_local as local
import test_local_picker_snapshot_r52 as fixture

class CanonicalGreek(unittest.TestCase):
    def setUp(self):
        self.fixture = fixture.SearchSnapshotTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)

    def test_same_canonical_lookup_runs_once_per_request_not_across_requests(self):
        core = self.fixture.core
        versions = self.fixture.editions
        with patch.object(local.refresh, 'read_active', side_effect=versions),\
             patch.object(local, '_ranked_generation', wraps=local._ranked_generation) as rank:
            old = local.search(core, 'grcki jogurt', set())
            new = local.search(core, 'grcki jogurt', set())
            self.assertEqual(rank.call_count, 2)
        self.assertTrue(old and new)
        self.assertEqual({x['release'] for x in old}, {versions[0].version})
        self.assertEqual({x['release'] for x in new}, {versions[1].version})
        self.assertEqual([x['sourceId'] for x in old], [x['sourceId'] for x in new])

    def test_no_generation_still_uses_confirmed_norwegian_snapshot(self):
        with patch.object(local.refresh, 'read_active', side_effect=local.refresh.CatalogUnavailable),\
             patch.object(local, '_ranked_generation', wraps=local._ranked_generation) as rank:
            result = local.search(self.fixture.core, 'grcki jogurt', set())
        self.assertEqual(rank.call_count, 1)
        self.assertTrue(result)
        self.assertTrue(all(x['provider'] == local.no.PROVIDER and x['release'] == local.no.RELEASE for x in result))
