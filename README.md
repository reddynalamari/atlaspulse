<div align="center">

# AtlasPulse

### Explore your Google Maps Timeline and location history on real interactive maps.
Nothing sent to third-party analytics servers: runs locally in Python Flask with accurate street paths, place clustering, deep insights, and follow-camera walkthroughs.

![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Flask 3+](https://img.shields.io/badge/Flask-3.0%2B-000000?style=for-the-badge&logo=flask&logoColor=white)
![Zero API Keys](https://img.shields.io/badge/Map%20Tiles-Keyless-1A9E55?style=for-the-badge)
![Local First](https://img.shields.io/badge/Privacy-Local%20First-0071E3?style=for-the-badge)

[Features](#features) · [Views](#views) · [Supported formats](#supported-formats) · [Quick start](#quick-start) · [Privacy and security](#privacy-and-security) · [Troubleshooting](#troubleshooting)

</div>

---

## What it is

AtlasPulse turns raw Google Maps location exports into a clean, Apple-inspired **interactive map and personal movement dashboard**. Upload any supported file from your browser—all file parsing, route reconstruction, place clustering, and analytics run **100% client-side in your browser** (so even 36 MB–200+ MB files work seamlessly on free **Vercel** serverless hosting with zero upload size limits), while the local Flask backend also supports 1-click workspace loading and on-demand OpenStreetMap address lookups.

It is built with **Python Flask**, **Leaflet**, **JSZip**, and **Chart.js**, with all frontend libraries bundled locally (`static/vendor/`) for fast, reliable rendering on both desktop and mobile browsers.

## Features

| Area | What you get |
|---|---|
| **Real map styles** | Switch instantly between **Streets** (Esri World Street Map), **Minimal** (Light Gray Canvas), **OSM** (OpenStreetMap), **Dark** (Dark Gray Canvas), **Satellite** (Esri World Imagery), and **Terrain** (OpenTopoMap) with zero API keys. |
| **Accurate route paths** | Slices timestamped `timelinePath` breadcrumbs into each trip segment using binary search so routes follow real roads instead of straight lines. |
| **Date range & calendar** | Filter by presets (`All`, `7d`, `30d`, `90d`, `1y`), custom date windows, or switch to **Single Day** mode with an interactive month calendar and active-day steppers. |
| **Data layers** | Toggle **Travel Routes**, clustered **Visited Places**, **Density Heatmap**, **Parking Locations**, and **Raw GPS & Wi-Fi** signals individually. |
| **Walkthrough replay** | Replay any day with smooth polyline interpolation and customizable preferences: **Walk With Me** (zoom `16` follow camera), **Street 17x** (tight street-level follow), or **Overview**, plus **Draw Live** progressive trail or **Full Path** at `1x`–`30x` speed. |
| **Place visit history** | Click any place in **Top Visited Places**, **Places**, or map popups to open its full visit history with total visits, unique days, total hours, and every recorded date/time (tap any date to jump to that day's story). |
| **Custom labels & addresses** | Rename any clustered location (saved locally to `place_labels.json`) or resolve street/area names on demand via OpenStreetMap Nominatim (cached locally in `geocode_cache.json`). |
| **Insights & rhythm** | Total distance, Earth circumference %, active streaks, transport mode breakdown, monthly/yearly trends, 7x24 weekly-hourly activity matrix, frequent origin-destination routes, and standout records. |
| **Export & themes** | Export any filtered date range as **GeoJSON** or **CSV**, and switch between **Light** and **Dark** themes with a mobile bottom navigation bar for small screens. |

## Views

| View | What it is for |
|---|---|
| **Map** | Full-screen interactive map with floating controls sheet (bottom sheet on mobile), basemap switcher, range/single-day calendar, layer toggles, transport mode pills, and live walkthrough bar. |
| **Insights** | Movement summary hero card, clickable monthly **Activity Calendar**, transport mode chart, monthly/yearly travel trend, 7x24 rhythm matrix, frequent routes, records, and top visited places table. |
| **Places** | Searchable and filterable (`All`, `Home`, `Work`, `Other`) directory of all clustered places with distance from Home, visit counts, custom renaming, and visit-date history. |
| **Day Story** | Chronological timeline for any chosen date synced to a split map with basemap selector, calendar drawer, and inline walkthrough replay. |

## Supported formats

| Format | Details |
|---|---|
| **On-device `Timeline.json`** | Google Maps mobile exports containing `semanticSegments`, `rawSignals`, and `userLocationProfile`. |
| **Takeout Semantic History** | Monthly `timelineObjects` JSON files (`placeVisit` and `activitySegment`), or full Google Takeout `.zip` archives. |
| **Takeout `Records.json`** | Raw `locations` arrays (`latitudeE7` / `longitudeE7`), automatically clustered into stays and trips. |
| **GeoJSON & GPX** | Standard `FeatureCollection` / `Feature` files (`.geojson` / `.json`) and `.gpx` tracks/waypoints. |

## Quick start

1. Clone the repository:

```bash
git clone https://github.com/reddynalamari/AtlasPulse.git
cd AtlasPulse
```

2. Install dependencies:

```bash
pip install -r requirements.txt
```

3. Start the Flask server:

```bash
python app.py
```

4. Open **`http://127.0.0.1:5000`** in your browser.
5. Drag and drop your location export (`.json`, `.geojson`, `.gpx`, or `.zip`), or place `Timeline.json` in the project root and click it under **Workspace Data**.

## Privacy and security

**Local & in-browser processing**
- When you drop or pick files in the browser (`client_engine.js`), parsing, spatial clustering, distance calculations, filtering, and GeoJSON/CSV exports execute **entirely inside your browser's memory**—0 bytes of your location file are uploaded to Vercel or any external server.
- Custom place labels and resolved addresses cache in browser `localStorage` (and locally to `place_labels.json` / `geocode_cache.json` when running `python app.py`).

**Data kept out of Git**
- `.gitignore` excludes `Timeline.json`, `Records.json`, `geocode_cache.json`, `place_labels.json`, and all `.json`, `.geojson`, `.gpx`, `.kml`, `.zip`, `.csv`, and `uploads/` files so personal location history is never committed or pushed.

**Optional address lookup**
- Place names are not resolved automatically on upload. Street/area lookups only query OpenStreetMap Nominatim (`https://nominatim.openstreetmap.org/reverse`) when you click **Lookup Address** or **Resolve Top Place Names**, and results are cached locally in `geocode_cache.json`.

## Troubleshooting

| Problem | Try this |
|---|---|
| **Old UI or blank map after an update** | Perform a hard refresh (`Ctrl + Shift + R`) so the browser loads the latest `templates/index.html`, `style.css`, and `app.js`. |
| **Port `5000` already in use** | Stop any previous `python app.py` process or update the port at the bottom of `app.py`. |
| **Address lookup shows rate-limit or fails** | Batch lookup is capped at 12 places per click with a 1-second pause to respect OpenStreetMap Nominatim limits; wait a moment and try again. |
| **Large file fails to parse** | Check that the file is valid UTF-8 JSON, GeoJSON, GPX, or a `.zip` containing supported files (max upload size is 512 MB). |

---

Built by **Shashidhar Reddy**.
