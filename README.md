# AtlasPulse — Universal Maps & Timeline Explorer

A local-first Python Flask web application for exploring Google Maps Timeline and location history exports on real interactive maps with analytics, place clustering, and day-by-day route walkthroughs.

## Supported Data Formats
- **Google Maps On-Device `Timeline.json`** (`semanticSegments`, `rawSignals`, `userLocationProfile`)
- **Google Takeout Semantic Location History** (`timelineObjects`, or full `.zip` exports)
- **Google Takeout `Records.json`** (`locations` with `latitudeE7` / `longitudeE7`)
- **GeoJSON** (`FeatureCollection` / `Feature`) & **GPX** (`.gpx`)

## Features
- **Interactive Real Maps:** 6 free keyless tile styles (`Streets`, `Minimal`, `OSM`, `Dark`, `Satellite`, `Terrain`), route polylines reconstructed from `timelinePath`, clustered place pins, density heatmap, parking spots, and raw GPS/Wi-Fi signal overlays.
- **Date Range & Single-Day Calendar:** Filter by preset ranges, custom date windows, or pick individual days on an interactive month calendar.
- **Insights & Analytics:** Distance, travel vs. stationary time, transport mode breakdown, monthly/yearly trends, 7x24 activity rhythm heatmap, frequent point-to-point routes, and milestones/records.
- **Places Directory & Visit History:** Searchable places, custom persistent place labels (`place_labels.json`), optional OpenStreetMap Nominatim address lookup (`geocode_cache.json`), and full per-place visit date history.
- **Day Story & Walkthrough Replay:** Chronological daily timeline synced to the map with animated **Walk With Me** / **Street 17x** / **Overview** camera modes and progressive trail drawing.
- **Export & Themes:** Export filtered trips/visits as **GeoJSON** or **CSV**, with Light and Dark themes and mobile-responsive bottom navigation.

## Quick Start
```bash
pip install -r requirements.txt
python app.py
```
Open `http://127.0.0.1:5000` in your browser and upload your location export (or place it in the project root for 1-click local loading). All personal data files are git-ignored by default.
