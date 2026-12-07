"""
Flask Backend for Universal Maps & Timeline Explorer.
"""

from __future__ import annotations

import csv
import io
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from flask import Flask, Response, jsonify, render_template, request

from parser import parse_uploaded_files

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path("/tmp") if os.environ.get("VERCEL") else BASE_DIR
GEOCODE_CACHE_FILE = DATA_DIR / "geocode_cache.json"
PLACE_LABELS_FILE = DATA_DIR / "place_labels.json"

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 512 * 1024 * 1024  # 512 MB max upload

# In-memory store of parsed datasets (keeps the most recent 5 datasets)
DATASETS: Dict[str, Dict[str, Any]] = {}
DATASET_ORDER: List[str] = []


def _load_json_dict(path: Path) -> Dict[str, Any]:
    if path.exists():
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    return data
        except Exception:
            pass
    return {}


def _save_json_dict(path: Path, data: Dict[str, Any]) -> None:
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except Exception:
        pass


GEOCODE_CACHE: Dict[str, Dict[str, str]] = _load_json_dict(GEOCODE_CACHE_FILE)
PLACE_LABELS: Dict[str, str] = _load_json_dict(PLACE_LABELS_FILE)


def _coord_key(lat: float, lng: float) -> str:
    return f"{round(lat, 4):.4f},{round(lng, 4):.4f}"


def _reverse_geocode_osm(lat: float, lng: float) -> Dict[str, str]:
    key = _coord_key(lat, lng)
    if key in GEOCODE_CACHE:
        return GEOCODE_CACHE[key]

    url = (
        "https://nominatim.openstreetmap.org/reverse?"
        + urllib.parse.urlencode({
            "format": "jsonv2",
            "lat": f"{lat:.6f}",
            "lon": f"{lng:.6f}",
            "zoom": 17,
            "addressdetails": 1,
        })
    )
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "TimelineExplorerFlaskApp/1.0 (local personal analytics)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        addr = payload.get("address") or {}
        short_parts = [
            payload.get("name")
            or addr.get("amenity")
            or addr.get("building")
            or addr.get("shop")
            or addr.get("road")
            or addr.get("neighbourhood")
            or addr.get("suburb"),
            addr.get("suburb") or addr.get("city_district") or addr.get("town") or addr.get("city"),
            addr.get("state"),
        ]
        seen = []
        for p in short_parts:
            if p and p not in seen:
                seen.append(p)
        short_name = ", ".join(seen[:2]) if seen else payload.get("display_name", f"{lat:.4f}, {lng:.4f}")
        result = {
            "name": short_name,
            "display_name": payload.get("display_name", short_name),
            "city": addr.get("city") or addr.get("town") or addr.get("village") or addr.get("state_district") or "",
            "country": addr.get("country") or "",
        }
        GEOCODE_CACHE[key] = result
        _save_json_dict(GEOCODE_CACHE_FILE, GEOCODE_CACHE)
        return result
    except Exception as exc:
        return {"name": "", "display_name": "", "error": str(exc)}


def _apply_cached_names(ds: Dict[str, Any]) -> None:
    """Attach cached reverse-geocoded names and custom user labels onto clusters & top_routes."""
    cluster_names: Dict[int, str] = {}
    for c in ds.get("clusters", []):
        key = _coord_key(c["lat"], c["lng"])
        cached = GEOCODE_CACHE.get(key)
        if cached and cached.get("name"):
            c["resolved_name"] = cached["name"]
            c["resolved_address"] = cached.get("display_name", "")
            if c["label"].startswith("Place #"):
                c["label"] = cached["name"]
        custom = PLACE_LABELS.get(key)
        if custom:
            c["custom_label"] = custom
            c["label"] = custom
        cluster_names[c["cluster_id"]] = c["label"]

    for tr in ds.get("overview", {}).get("top_routes", []):
        if tr.get("from_id") in cluster_names:
            tr["from_label"] = cluster_names[tr["from_id"]]
        if tr.get("to_id") in cluster_names:
            tr["to_label"] = cluster_names[tr["to_id"]]


def _store_dataset(ds: Dict[str, Any], source_name: str) -> None:
    ds["source_name"] = source_name
    _apply_cached_names(ds)
    did = ds["id"]
    DATASETS[did] = ds
    DATASET_ORDER.append(did)
    while len(DATASET_ORDER) > 5:
        oldest = DATASET_ORDER.pop(0)
        DATASETS.pop(oldest, None)


def _list_local_data_files() -> List[Dict[str, Any]]:
    results = []
    for p in sorted(BASE_DIR.iterdir()):
        if (
            p.is_file()
            and p.suffix.lower() in (".json", ".geojson", ".gpx", ".zip")
            and p.name not in ("geocode_cache.json", "place_labels.json", "vercel.json")
        ):
            results.append({
                "name": p.name,
                "size_mb": round(p.stat().st_size / (1024 * 1024), 2),
            })
    return results


@app.route("/")
def index():
    return render_template("index.html", local_files=_list_local_data_files())


@app.route("/api/local-files", methods=["GET"])
def api_local_files():
    return jsonify({"files": _list_local_data_files()})


@app.route("/api/upload", methods=["POST"])
def api_upload():
    """Upload one or more location files, or load a local workspace file."""
    t0 = time.perf_counter()
    files_to_parse: List[Tuple[str, bytes]] = []
    source_label = ""

    if request.is_json:
        body = request.get_json(silent=True) or {}
        if body.get("load_local"):
            fname = Path(str(body.get("filename", "Timeline.json"))).name
            target = BASE_DIR / fname
            if not target.exists() or not target.is_file() or target.name in ("geocode_cache.json", "place_labels.json", "vercel.json"):
                return jsonify({"error": f"Local file '{fname}' not found in workspace."}), 404
            files_to_parse.append((fname, target.read_bytes()))
            source_label = fname
    else:
        uploaded = request.files.getlist("files")
        if not uploaded:
            f_single = request.files.get("file")
            if f_single:
                uploaded = [f_single]
        for uf in uploaded:
            if uf and uf.filename:
                files_to_parse.append((uf.filename, uf.read()))
        source_label = ", ".join(name for name, _ in files_to_parse)

    if not files_to_parse:
        return jsonify({"error": "No valid files provided. Upload .json, .geojson, .gpx, or .zip."}), 400

    try:
        ds = parse_uploaded_files(files_to_parse)
    except Exception as exc:
        return jsonify({"error": f"Failed to parse location data: {exc}"}), 400

    if (
        not ds["visits"]
        and not ds["activities"]
        and not ds["raw_positions"]
        and not ds["paths_by_date"]
    ):
        return jsonify({"error": "No valid coordinates or timeline segments were found in the uploaded file(s)."}), 400

    _store_dataset(ds, source_label)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    return jsonify({
        "dataset_id": ds["id"],
        "source_name": source_label,
        "parse_ms": elapsed_ms,
        "center": ds["center"],
        "home_coords": ds["home_coords"],
        "date_min": ds["date_min"],
        "date_max": ds["date_max"],
        "active_dates": ds["active_dates"],
        "daily_stats": ds["daily_stats"],
        "overview": ds["overview"],
    })


@app.route("/api/dataset/<dataset_id>/overview", methods=["GET"])
def api_overview(dataset_id: str):
    ds = DATASETS.get(dataset_id)
    if not ds:
        return jsonify({"error": "Dataset expired or not found. Please re-upload."}), 404
    _apply_cached_names(ds)
    return jsonify({
        "dataset_id": dataset_id,
        "source_name": ds["source_name"],
        "center": ds["center"],
        "home_coords": ds["home_coords"],
        "active_dates": ds["active_dates"],
        "daily_stats": ds["daily_stats"],
        "overview": ds["overview"],
    })


@app.route("/api/dataset/<dataset_id>/map", methods=["GET"])
def api_map_data(dataset_id: str):
    ds = DATASETS.get(dataset_id)
    if not ds:
        return jsonify({"error": "Dataset expired or not found. Please re-upload."}), 404
    _apply_cached_names(ds)

    start_date = request.args.get("start_date") or ds["date_min"] or ""
    end_date = request.args.get("end_date") or ds["date_max"] or ""
    modes_raw = request.args.get("modes", "").strip()
    allowed_modes = set(modes_raw.split(",")) if modes_raw else None
    visit_type = request.args.get("visit_type", "ALL").upper().strip()
    include_raw = request.args.get("include_raw", "0") == "1"
    include_paths = request.args.get("include_paths", "1") == "1"

    def in_range(d_str: str) -> bool:
        if start_date and d_str < start_date:
            return False
        if end_date and d_str > end_date:
            return False
        return True

    cluster_lookup = {c["cluster_id"]: c for c in ds["clusters"]}

    # Filter visits
    filtered_visits = []
    cluster_agg: Dict[int, Dict[str, Any]] = {}
    for v in ds["visits"]:
        if not in_range(v["date"]):
            continue
        if visit_type != "ALL":
            if visit_type == "HOME_WORK" and v["semantic_type"] not in ("HOME", "WORK", "INFERRED_WORK"):
                continue
            elif visit_type == "OTHER" and v["semantic_type"] in ("HOME", "WORK", "INFERRED_WORK"):
                continue
        cid = v.get("cluster_id")
        c_info = cluster_lookup.get(cid, {})
        label = c_info.get("label") or v.get("label") or "Visit"
        filtered_visits.append({
            "id": v["id"],
            "cluster_id": cid,
            "lat": v["lat"],
            "lng": v["lng"],
            "start": v["start"],
            "end": v["end"],
            "date": v["date"],
            "duration_min": v["duration_min"],
            "semantic_type": v["semantic_type"],
            "label": label,
            "address": c_info.get("resolved_address") or v.get("address") or "",
        })
        if cid is not None:
            if cid not in cluster_agg:
                cluster_agg[cid] = {
                    "cluster_id": cid,
                    "lat": c_info.get("lat", v["lat"]),
                    "lng": c_info.get("lng", v["lng"]),
                    "label": label,
                    "address": c_info.get("resolved_address") or c_info.get("address") or "",
                    "semantic_type": c_info.get("semantic_type", v["semantic_type"]),
                    "visit_count": 0,
                    "total_minutes": 0.0,
                    "first_visit": v["start"],
                    "last_visit": v["end"],
                }
            ca = cluster_agg[cid]
            ca["visit_count"] += 1
            ca["total_minutes"] += v["duration_min"]
            if v["start"] < ca["first_visit"]:
                ca["first_visit"] = v["start"]
            if v["end"] > ca["last_visit"]:
                ca["last_visit"] = v["end"]

    # Filter activities
    filtered_activities = []
    filtered_dist_m = 0.0
    filtered_travel_min = 0.0
    for a in ds["activities"]:
        if not in_range(a["date"]):
            continue
        if allowed_modes and a["mode"] not in allowed_modes:
            continue
        filtered_dist_m += a["distance_m"]
        filtered_travel_min += a["duration_min"]
        path = a["path"] if include_paths else [[a["start_lat"], a["start_lng"]], [a["end_lat"], a["end_lng"]]]
        filtered_activities.append({
            "id": a["id"],
            "start": a["start"],
            "end": a["end"],
            "date": a["date"],
            "duration_min": a["duration_min"],
            "distance_m": a["distance_m"],
            "mode": a["mode"],
            "mode_label": a["mode_label"],
            "color": a["color"],
            "parking": a["parking"],
            "path": path,
        })

    # Heatmap points (weighted by stay duration + sampled path breadcrumbs)
    heat_points: List[List[float]] = []
    for ca in cluster_agg.values():
        weight = min(1.0, 0.25 + (ca["total_minutes"] / 600.0))
        heat_points.append([ca["lat"], ca["lng"], round(weight, 3)])

    # Add path points for heatmap coverage (sampled if > 12000)
    path_heat: List[List[float]] = []
    for d_str, pts in ds["paths_by_date"].items():
        if in_range(d_str):
            for p in pts:
                path_heat.append([p["lat"], p["lng"], 0.35])
    if len(path_heat) > 10000:
        step = max(1, len(path_heat) // 10000)
        path_heat = path_heat[::step]
    heat_points.extend(path_heat)

    # Raw positions if requested
    raw_positions = []
    if include_raw:
        raw_all = []
        for d_str, pts in ds["raw_by_date"].items():
            if in_range(d_str):
                raw_all.extend(pts)
        if len(raw_all) > 4000:
            step = max(1, len(raw_all) // 4000)
            raw_all = raw_all[::step]
        raw_positions = raw_all

    # Cap individual visits payload only if enormous; keep place_clusters complete
    place_clusters = sorted(cluster_agg.values(), key=lambda x: x["total_minutes"], reverse=True)
    for pc in place_clusters:
        pc["total_minutes"] = round(pc["total_minutes"], 1)
        pc["total_hours"] = round(pc["total_minutes"] / 60.0, 1)

    return jsonify({
        "place_clusters": place_clusters,
        "visits": filtered_visits[-2500:],
        "activities": filtered_activities,
        "heat_points": heat_points,
        "raw_positions": raw_positions,
        "stats": {
            "distance_km": round(filtered_dist_m / 1000.0, 2),
            "travel_hours": round(filtered_travel_min / 60.0, 1),
            "trips_count": len(filtered_activities),
            "visits_count": len(filtered_visits),
            "unique_places": len(place_clusters),
        },
    })


@app.route("/api/dataset/<dataset_id>/day/<date_str>", methods=["GET"])
def api_day_story(dataset_id: str, date_str: str):
    ds = DATASETS.get(dataset_id)
    if not ds:
        return jsonify({"error": "Dataset expired or not found."}), 404
    _apply_cached_names(ds)

    cluster_lookup = {c["cluster_id"]: c for c in ds["clusters"]}
    events = []

    for v in ds["visits"]:
        if v["date"] == date_str:
            c_info = cluster_lookup.get(v.get("cluster_id"), {})
            events.append({
                "kind": "visit",
                "id": v["id"],
                "cluster_id": v.get("cluster_id"),
                "start": v["start"],
                "end": v["end"],
                "start_ts": v["start_ts"],
                "duration_min": v["duration_min"],
                "lat": v["lat"],
                "lng": v["lng"],
                "semantic_type": v["semantic_type"],
                "label": c_info.get("label") or v.get("label") or "Place",
                "address": c_info.get("resolved_address") or v.get("address") or "",
            })

    for a in ds["activities"]:
        if a["date"] == date_str:
            events.append({
                "kind": "activity",
                "id": a["id"],
                "start": a["start"],
                "end": a["end"],
                "start_ts": a["start_ts"],
                "duration_min": a["duration_min"],
                "distance_m": a["distance_m"],
                "mode": a["mode"],
                "mode_label": a["mode_label"],
                "color": a["color"],
                "parking": a["parking"],
                "path": a["path"],
                "start_lat": a["start_lat"],
                "start_lng": a["start_lng"],
                "end_lat": a["end_lat"],
                "end_lng": a["end_lng"],
            })

    events.sort(key=lambda e: e["start_ts"])
    path_points = ds["paths_by_date"].get(date_str, [])
    raw_points = ds["raw_by_date"].get(date_str, [])

    return jsonify({
        "date": date_str,
        "summary": ds["daily_stats"].get(date_str, {"distance_km": 0, "trips": 0, "visits": 0, "travel_min": 0, "stay_min": 0}),
        "events": events,
        "path_points": path_points,
        "raw_positions": raw_points,
    })


@app.route("/api/geocode/reverse", methods=["POST"])
def api_reverse_geocode():
    """On-demand reverse geocoding via OpenStreetMap Nominatim with local disk caching."""
    body = request.get_json(silent=True) or {}
    points = body.get("points")
    if not points and "lat" in body and "lng" in body:
        points = [{"lat": body["lat"], "lng": body["lng"], "cluster_id": body.get("cluster_id")}]

    if not points or not isinstance(points, list):
        return jsonify({"error": "Provide 'points' list or 'lat'/'lng'."}), 400

    results = []
    uncached_calls = 0
    for pt in points[:15]:
        try:
            lat = float(pt["lat"])
            lng = float(pt["lng"])
        except (KeyError, TypeError, ValueError):
            continue
        key = _coord_key(lat, lng)
        if key not in GEOCODE_CACHE:
            if uncached_calls > 0:
                time.sleep(1.05)  # Polite Nominatim rate limit
            uncached_calls += 1
        info = _reverse_geocode_osm(lat, lng)
        results.append({
            "cluster_id": pt.get("cluster_id"),
            "lat": lat,
            "lng": lng,
            **info,
        })

    # Refresh names in any active datasets
    for ds in DATASETS.values():
        _apply_cached_names(ds)

    return jsonify({"results": results})


@app.route("/api/place/rename", methods=["POST"])
def api_place_rename():
    """Persist a custom user label for a place coordinate."""
    body = request.get_json(silent=True) or {}
    try:
        lat = float(body["lat"])
        lng = float(body["lng"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "Invalid coordinates"}), 400
    label = str(body.get("label", "")).strip()
    key = _coord_key(lat, lng)
    if label:
        PLACE_LABELS[key] = label[:80]
    else:
        PLACE_LABELS.pop(key, None)
    _save_json_dict(PLACE_LABELS_FILE, PLACE_LABELS)
    for ds in DATASETS.values():
        _apply_cached_names(ds)
    return jsonify({"ok": True, "key": key, "label": label})


@app.route("/api/dataset/<dataset_id>/places", methods=["GET"])
def api_places_search(dataset_id: str):
    """Search across all clustered places in the dataset."""
    ds = DATASETS.get(dataset_id)
    if not ds:
        return jsonify({"error": "Dataset expired or not found."}), 404
    _apply_cached_names(ds)
    q = request.args.get("q", "").strip().lower()
    sem = request.args.get("type", "").strip().upper()
    results = []
    for c in ds["clusters"]:
        if sem and sem != "ALL" and c.get("semantic_type") != sem:
            continue
        if q:
            hay = f"{c.get('label','')} {c.get('resolved_address','')} {c.get('address','')} {c.get('semantic_type','')}".lower()
            if q not in hay:
                continue
        results.append(c)
    return jsonify({"places": results[:120], "total": len(results)})


@app.route("/api/dataset/<dataset_id>/place/<int:cluster_id>/visits", methods=["GET"])
def api_place_visits(dataset_id: str, cluster_id: int):
    """Return all recorded visit dates & durations for a specific clustered place."""
    ds = DATASETS.get(dataset_id)
    if not ds:
        return jsonify({"error": "Dataset expired or not found."}), 404
    _apply_cached_names(ds)

    place = next((c for c in ds["clusters"] if c["cluster_id"] == cluster_id), None)
    if not place:
        return jsonify({"error": "Place not found."}), 404

    visits = [
        {
            "id": v["id"],
            "date": v["date"],
            "start": v["start"],
            "end": v["end"],
            "duration_min": v["duration_min"],
            "semantic_type": v["semantic_type"],
        }
        for v in ds["visits"]
        if v.get("cluster_id") == cluster_id
    ]
    visits.sort(key=lambda x: x["start"], reverse=True)
    unique_dates = sorted({v["date"] for v in visits}, reverse=True)

    return jsonify({
        "place": place,
        "visits": visits,
        "unique_dates": unique_dates,
    })


@app.route("/api/dataset/<dataset_id>/export", methods=["GET"])
def api_export(dataset_id: str):
    """Export filtered trips and visits as GeoJSON or CSV."""
    ds = DATASETS.get(dataset_id)
    if not ds:
        return jsonify({"error": "Dataset expired or not found."}), 404
    _apply_cached_names(ds)

    fmt = request.args.get("format", "geojson").lower()
    start_date = request.args.get("start_date") or ""
    end_date = request.args.get("end_date") or ""

    def in_range(d_str: str) -> bool:
        if start_date and d_str < start_date:
            return False
        if end_date and d_str > end_date:
            return False
        return True

    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["kind", "date", "start", "end", "duration_min", "distance_km", "mode_or_type", "label", "lat", "lng"])
        for v in ds["visits"]:
            if in_range(v["date"]):
                writer.writerow(["visit", v["date"], v["start"], v["end"], v["duration_min"], "", v["semantic_type"], v.get("label", ""), v["lat"], v["lng"]])
        for a in ds["activities"]:
            if in_range(a["date"]):
                writer.writerow(["trip", a["date"], a["start"], a["end"], a["duration_min"], round(a["distance_m"] / 1000.0, 3), a["mode_label"], "", a["start_lat"], a["start_lng"]])
        return Response(
            buf.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": f"attachment; filename=timeline_export_{start_date or 'all'}.csv"},
        )

    features = []
    for v in ds["visits"]:
        if in_range(v["date"]):
            features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [v["lng"], v["lat"]]},
                "properties": {
                    "kind": "visit",
                    "label": v.get("label", "Visit"),
                    "semanticType": v["semantic_type"],
                    "startTime": v["start"],
                    "endTime": v["end"],
                    "durationMin": v["duration_min"],
                },
            })
    for a in ds["activities"]:
        if in_range(a["date"]) and len(a["path"]) >= 2:
            features.append({
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": [[p[1], p[0]] for p in a["path"]]},
                "properties": {
                    "kind": "trip",
                    "mode": a["mode_label"],
                    "startTime": a["start"],
                    "endTime": a["end"],
                    "durationMin": a["duration_min"],
                    "distanceMeters": a["distance_m"],
                },
            })

    return Response(
        json.dumps({"type": "FeatureCollection", "features": features}, indent=2),
        mimetype="application/geo+json",
        headers={"Content-Disposition": f"attachment; filename=timeline_export_{start_date or 'all'}.geojson"},
    )


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
