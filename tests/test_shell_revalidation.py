import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import app


class ShellCacheTests(unittest.TestCase):
    def test_reload_and_new_release(self):
        client = TestClient(app.app)
        with tempfile.TemporaryDirectory() as root:
            entry = Path(root) / "index.html"
            entry.write_bytes(b"first" * 1000)
            with patch.object(app, "frontend_index", return_value=entry):
                initial = client.get("/")
                self.assertEqual(initial.status_code, 200)
                self.assertEqual(initial.content, entry.read_bytes())
                tag = initial.headers["etag"]
                for url, condition in (("/", tag), ("/index.html", '"older", W/' + tag)):
                    cached = client.get(url, headers={"If-None-Match": condition})
                    self.assertEqual(cached.status_code, 304)
                    self.assertEqual(cached.content, b"")
                    self.assertEqual(cached.headers["etag"], tag)
                    self.assertEqual(cached.headers["cache-control"], "no-cache")
                entry.write_bytes(b"replacement" * 1000)
                updated = client.get("/", headers={"If-None-Match": tag})
                self.assertEqual(updated.status_code, 200)
                self.assertNotEqual(updated.headers["etag"], tag)
                self.assertEqual(updated.content, entry.read_bytes())
