import io
import json
import re
import unittest
import zipfile
from pathlib import Path

from app import app
from parser import parse_uploaded_files

ROOT = Path(__file__).resolve().parent.parent


class AtlasPulseTestSuite(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_index_and_vercel_config(self):
        resp = self.client.get("/")
        self.assertEqual(resp.status_code, 200)
        self.assertIn(b"AtlasPulse", resp.data)
        self.assertNotIn(b"vercel.json", resp.data)

        vcfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
        self.assertEqual(vcfg["builds"][0]["src"], "app.py")
        self.assertEqual(vcfg["routes"][0]["dest"], "app.py")

    def test_frontend_integrity(self):
        html = (ROOT / "templates" / "index.html").read_text(encoding="utf-8")
        css = (ROOT / "static" / "css" / "style.css").read_text(encoding="utf-8")
        app_js = (ROOT / "static" / "js" / "app.js").read_text(encoding="utf-8")
        engine_js = (ROOT / "static" / "js" / "client_engine.js").read_text(encoding="utf-8")

        for name, content in [("index.html", html), ("style.css", css), ("app.js", app_js), ("client_engine.js", engine_js)]:
            self.assertNotIn("cartocdn", content.lower(), f"CartoDB URL found in {name}")
            for ch in content:
                self.assertLess(ord(ch), 0x1F300, f"Emoji character found in {name}")

        html_ids = set(re.findall(r'id="([^"]+)"', html)) | set(re.findall(r'id="([^"]+)"', app_js))
        js_ids = set(re.findall(r'\$\("([^"]+)"\)', app_js))
        missing = js_ids - html_ids
        self.assertEqual(missing, set(), f"Missing HTML IDs referenced in app.js: {missing}")

        for asset in (
            "static/vendor/leaflet.js",
            "static/vendor/leaflet.css",
            "static/vendor/leaflet.markercluster.js",
            "static/vendor/leaflet-heat.js",
            "static/vendor/chart.umd.min.js",
            "static/vendor/jszip.min.js",
        ):
            p = ROOT / asset
            self.assertTrue(p.exists() and p.stat().st_size > 1000, f"Missing vendor asset: {asset}")

    def test_on_device_timeline_endpoints(self):
        payload = {
            "semanticSegments": [
                {
                    "startTime": "2026-04-01T08:00:00.000+05:30",
                    "endTime": "2026-04-01T09:00:00.000+05:30",
                    "timelinePath": [
                        {"point": "17.3409°, 78.5655°", "time": "2026-04-01T08:15:00.000+05:30"},
                        {"point": "17.3800°, 78.5100°", "time": "2026-04-01T08:30:00.000+05:30"},
                        {"point": "17.4144°, 78.3385°", "time": "2026-04-01T08:50:00.000+05:30"},
                    ],
                },
                {
                    "startTime": "2026-04-01T08:05:00.000+05:30",
                    "endTime": "2026-04-01T08:55:00.000+05:30",
                    "activity": {
                        "start": {"latLng": "17.3409°, 78.5655°"},
                        "end": {"latLng": "17.4144°, 78.3385°"},
                        "distanceMeters": 25400,
                        "topCandidate": {"type": "MOTORCYCLING", "probability": 0.9},
                    },
                },
                {
                    "startTime": "2026-04-01T09:00:00.000+05:30",
                    "endTime": "2026-04-01T17:30:00.000+05:30",
                    "visit": {
                        "topCandidate": {
                            "placeId": "ChIJWorkTest",
                            "semanticType": "WORK",
                            "placeLocation": {"latLng": "17.4144°, 78.3385°"},
                        }
                    },
                },
            ]
        }
        buf = io.BytesIO(json.dumps(payload).encode("utf-8"))
        up = self.client.post("/api/upload", data={"files": (buf, "Timeline.json")}, content_type="multipart/form-data")
        self.assertEqual(up.status_code, 200)
        up_data = up.get_json()
        did = up_data["dataset_id"]

        self.assertEqual(up_data["overview"]["total_trips"], 1)
        self.assertEqual(up_data["overview"]["total_visits"], 1)

        m = self.client.get(f"/api/dataset/{did}/map")
        self.assertEqual(m.status_code, 200)
        m_data = m.get_json()
        self.assertGreater(len(m_data["activities"][0]["path"]), 2)

        d = self.client.get(f"/api/dataset/{did}/day/2026-04-01")
        self.assertEqual(d.status_code, 200)
        self.assertEqual(len(d.get_json()["events"]), 2)

        pl = self.client.get(f"/api/dataset/{did}/places?q=Work")
        self.assertEqual(pl.status_code, 200)
        self.assertEqual(pl.get_json()["total"], 1)

        pv = self.client.get(f"/api/dataset/{did}/place/0/visits")
        self.assertEqual(pv.status_code, 200)
        self.assertEqual(pv.get_json()["unique_dates"], ["2026-04-01"])

        gj = self.client.get(f"/api/dataset/{did}/export?format=geojson")
        self.assertEqual(gj.status_code, 200)
        self.assertEqual(json.loads(gj.data.decode("utf-8"))["type"], "FeatureCollection")

        csv_resp = self.client.get(f"/api/dataset/{did}/export?format=csv")
        self.assertEqual(csv_resp.status_code, 200)
        self.assertIn(b"kind,date,start", csv_resp.data)

    def test_takeout_zip_and_records_synthesis(self):
        takeout_semantic = json.dumps({
            "timelineObjects": [
                {
                    "placeVisit": {
                        "location": {"latitudeE7": 173408950, "longitudeE7": 785655314, "name": "Cafe"},
                        "duration": {"startTimestamp": "2026-01-10T09:00:00Z", "endTimestamp": "2026-01-10T10:30:00Z"},
                    }
                },
                {
                    "activitySegment": {
                        "startLocation": {"latitudeE7": 173408950, "longitudeE7": 785655314},
                        "endLocation": {"latitudeE7": 174144512, "longitudeE7": 783385574},
                        "duration": {"startTimestamp": "2026-01-10T10:30:00Z", "endTimestamp": "2026-01-10T11:15:00Z"},
                        "activityType": "IN_PASSENGER_VEHICLE",
                        "distance": 26500,
                    }
                },
            ]
        }).encode("utf-8")
        zbuf = io.BytesIO()
        with zipfile.ZipFile(zbuf, "w") as zf:
            zf.writestr("Takeout/Semantic/2026_JANUARY.json", takeout_semantic)
        ds_zip = parse_uploaded_files([("takeout.zip", zbuf.getvalue())])
        self.assertEqual(ds_zip["overview"]["total_visits"], 1)
        self.assertEqual(ds_zip["overview"]["total_trips"], 1)

        records_bytes = json.dumps({
            "locations": [
                {"latitudeE7": 173400000, "longitudeE7": 785600000, "timestamp": "2026-02-01T08:00:00Z"},
                {"latitudeE7": 173400100, "longitudeE7": 785600100, "timestamp": "2026-02-01T08:30:00Z"},
                {"latitudeE7": 173800000, "longitudeE7": 784800000, "timestamp": "2026-02-01T09:15:00Z"},
                {"latitudeE7": 173800100, "longitudeE7": 784800100, "timestamp": "2026-02-01T10:00:00Z"},
            ]
        }).encode("utf-8")
        ds_rec = parse_uploaded_files([("Records.json", records_bytes)])
        self.assertEqual(ds_rec["overview"]["total_visits"], 2)
        self.assertEqual(ds_rec["overview"]["total_trips"], 1)


if __name__ == "__main__":
    unittest.main()
