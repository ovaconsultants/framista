import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
from main import app


class JamendoTest(unittest.TestCase):
    @patch.dict(os.environ)
    def test_local_config(self):
        os.environ.pop("JAMENDO_CLIENT_ID", None)
        with TemporaryDirectory() as folder, TestClient(app) as client:
            path = Path(folder, "config.ini")
            with patch("jamendo.CONFIG_FILE", path):
                self.assertFalse(client.get("/api/jamendo/status").json()["configured"])
                path.write_text("[jamendo]\nclient_id = test-id\n", encoding="utf-8")
                self.assertEqual(client.get("/api/jamendo/status").json(), {"configured": True})
                with patch("jamendo.build_opener") as opener:
                    opener.return_value.open.side_effect = TimeoutError()
                    client.get("/api/jamendo/search?q=test")
                    url = opener.return_value.open.call_args.args[0]
                    self.assertEqual(parse_qs(urlsplit(url).query)["client_id"], ["test-id"])

    @patch.dict(os.environ, {"JAMENDO_CLIENT_ID": ""})
    def test_offline(self):
        with TestClient(app) as client:
            self.assertFalse(client.get("/api/jamendo/status").json()["configured"])
            self.assertEqual(client.get("/api/jamendo/search?q=test").status_code, 503)

    @patch.dict(os.environ, {"JAMENDO_CLIENT_ID": "test-secret"})
    @patch("jamendo.build_opener")
    def test_discovery(self, opener):
        upstream = opener.return_value.open
        upstream.return_value.__enter__.return_value.read.return_value = json.dumps({
            "headers": {"status": "success"},
            "results": [{"id": "12", "name": "Title", "artist_name": "Artist",
                         "duration": 123, "audio": "test-secret", "audiodownload_allowed": True,
                         "license_ccurl": "http://creativecommons.org/licenses/by/4.0/"}]})
        with TestClient(app) as client:
            query = "हिंदी & pop"
            response = client.get("/api/jamendo/search", params={"q": query})
            self.assertEqual(response.status_code, 200)
            self.assertNotIn("test-secret", response.text)
            self.assertNotIn("audio", response.text)
            self.assertEqual(response.json()[0]["license"], "https://creativecommons.org/licenses/by/4.0/")
            self.assertEqual(parse_qs(urlsplit(upstream.call_args.args[0]).query)["search"], [query])
            upstream.side_effect = TimeoutError("test-secret")
            error = client.get("/api/jamendo/search?q=test")
            self.assertEqual(error.status_code, 502)
            self.assertNotIn("test-secret", error.text)
