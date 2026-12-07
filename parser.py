"""
Universal Location & Google Maps Timeline Parser + Analytics Engine.

Supports:
  - Google Maps on-device Timeline.json (semanticSegments, rawSignals, userLocationProfile)
  - Google Takeout Semantic Location History (timelineObjects: placeVisit, activitySegment)
  - Google Takeout Records.json (locations with latitudeE7 / longitudeE7)
  - GeoJSON (FeatureCollection / Feature)
  - GPX XML tracks & waypoints
  - Generic JSON arrays of coordinate records
  - ZIP archives containing any of the above (e.g., full Google Takeout export)
"""

from __future__ import annotations

import bisect
import io
import json
import math
import re
import uuid
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple


EARTH_RADIUS_M = 6371000.0
COORD_RE = re.compile(r"(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)")

MODE_LABELS = {
    "IN_PASSENGER_VEHICLE": "Car / Passenger",
    "MOTORCYCLING": "Motorcycle",
    "WALKING": "Walking",
    "ON_FOOT": "Walking",
    "RUNNING": "Running",
    "CYCLING": "Cycling",
    "ON_BICYCLE": "Cycling",
    "IN_BUS": "Bus",
    "IN_SUBWAY": "Subway / Metro",
    "IN_TRAIN": "Train",
    "IN_TRAM": "Tram",
    "IN_FERRY": "Ferry",
    "FLYING": "Flight",
    "IN_VEHICLE": "Vehicle",
    "IN_ROAD_VEHICLE": "Road Vehicle",
    "IN_TWO_WHEELER_VEHICLE": "Two-Wheeler",
    "SKIING": "Skiing",
    "STILL": "Stationary",
    "UNKNOWN": "Other / Unknown",
    "UNKNOWN_ACTIVITY_TYPE": "Other / Unknown",
}

MODE_COLORS = {
    "IN_PASSENGER_VEHICLE": "#38bdf8",
    "MOTORCYCLING": "#f59e0b",
    "WALKING": "#34d399",
    "ON_FOOT": "#34d399",
    "RUNNING": "#10b981",
    "CYCLING": "#a3e635",
    "ON_BICYCLE": "#a3e635",
    "IN_BUS": "#fb7185",
    "IN_SUBWAY": "#c084fc",
    "IN_TRAIN": "#818cf8",
    "IN_TRAM": "#a78bfa",
    "IN_FERRY": "#22d3ee",
    "FLYING": "#f472b6",
    "IN_VEHICLE": "#60a5fa",
    "IN_ROAD_VEHICLE": "#60a5fa",
    "IN_TWO_WHEELER_VEHICLE": "#fbbf24",
    "UNKNOWN": "#94a3b8",
}


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Return great-circle distance in meters between two WGS84 points."""
    rlat1, rlon1, rlat2, rlon2 = map(math.radians, (lat1, lon1, lat2, lon2))
    dlat = rlat2 - rlat1
    dlon = rlon2 - rlon1
    a = math.sin(dlat / 2.0) ** 2 + math.cos(rlat1) * math.cos(rlat2) * math.sin(dlon / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def valid_coord(lat: Optional[float], lng: Optional[float]) -> bool:
    if lat is None or lng is None:
        return False
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
        return False
    if abs(lat) < 1e-6 and abs(lng) < 1e-6:
        return False
    return True


def parse_lat_lng(val: Any) -> Optional[Tuple[float, float]]:
    """Parse lat/lng from string ('17.34°, 78.56°', 'geo:17.34,78.56') or dict."""
    if val is None:
        return None
    if isinstance(val, str):
        s = val.replace("geo:", "").strip()
        m = COORD_RE.search(s)
        if m:
            lat, lng = float(m.group(1)), float(m.group(2))
            return (lat, lng) if valid_coord(lat, lng) else None
        return None
    if isinstance(val, dict):
        if "latLng" in val:
            return parse_lat_lng(val["latLng"])
        if "LatLng" in val:
            return parse_lat_lng(val["LatLng"])
        if "latitudeE7" in val and "longitudeE7" in val:
            lat_e7 = int(val["latitudeE7"])
            lng_e7 = int(val["longitudeE7"])
            if lat_e7 > 2**31 - 1:
                lat_e7 -= 2**32
            if lng_e7 > 2**31 - 1:
                lng_e7 -= 2**32
            lat, lng = lat_e7 / 1e7, lng_e7 / 1e7
            return (lat, lng) if valid_coord(lat, lng) else None
        for lat_k, lng_k in (("lat", "lng"), ("latitude", "longitude"), ("lat", "lon")):
            if lat_k in val and lng_k in val:
                try:
                    lat, lng = float(val[lat_k]), float(val[lng_k])
                    return (lat, lng) if valid_coord(lat, lng) else None
                except (TypeError, ValueError):
                    return None
    if isinstance(val, (list, tuple)) and len(val) >= 2:
        try:
            # GeoJSON [lng, lat] handled by GeoJSON parser explicitly
            lat, lng = float(val[0]), float(val[1])
            return (lat, lng) if valid_coord(lat, lng) else None
        except (TypeError, ValueError):
            return None
    return None


def parse_timestamp(ts: Any) -> Optional[datetime]:
    """Parse ISO-8601 string or epoch ms/seconds into timezone-aware datetime."""
    if ts is None or ts == "":
        return None
    if isinstance(ts, (int, float)):
        val = float(ts)
        if val > 1e12:
            val /= 1000.0
        try:
            return datetime.fromtimestamp(val, tz=timezone.utc)
        except (OSError, ValueError):
            return None
    s = str(ts).strip()
    if s.isdigit():
        return parse_timestamp(int(s))
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def normalize_mode(mode: Optional[str]) -> str:
    if not mode:
        return "UNKNOWN"
    m = str(mode).upper().strip()
    if m == "ON_FOOT":
        return "WALKING"
    if m == "ON_BICYCLE":
        return "CYCLING"
    if m == "UNKNOWN_ACTIVITY_TYPE":
        return "UNKNOWN"
    return m


def mode_display(mode: str) -> str:
    return MODE_LABELS.get(mode, mode.replace("_", " ").title())


def mode_color(mode: str) -> str:
    return MODE_COLORS.get(mode, "#94a3b8")


def _extract_from_on_device(data: Dict[str, Any], acc: Dict[str, Any]) -> None:
    """Extract semanticSegments, rawSignals, and userLocationProfile."""
    acc["formats"].add("Google Maps On-Device Timeline")
    for seg in data.get("semanticSegments", []):
        if not isinstance(seg, dict):
            continue
        start_dt = parse_timestamp(seg.get("startTime"))
        end_dt = parse_timestamp(seg.get("endTime"))
        if not start_dt:
            continue
        if not end_dt:
            end_dt = start_dt

        # 1. Timeline path breadcrumbs
        if "timelinePath" in seg and isinstance(seg["timelinePath"], list):
            for pt in seg["timelinePath"]:
                if not isinstance(pt, dict):
                    continue
                coords = parse_lat_lng(pt.get("point"))
                pt_dt = parse_timestamp(pt.get("time")) or start_dt
                if coords and pt_dt:
                    acc["path_points"].append((pt_dt.timestamp(), coords[0], coords[1], pt_dt.isoformat()))

        # 2. Visit segment
        if "visit" in seg and isinstance(seg["visit"], dict):
            v = seg["visit"]
            tc = v.get("topCandidate") or {}
            coords = parse_lat_lng(tc.get("placeLocation")) or parse_lat_lng(v.get("placeLocation"))
            if coords:
                dur_min = max(0.0, (end_dt - start_dt).total_seconds() / 60.0)
                sem_type = (tc.get("semanticType") or "UNKNOWN").upper()
                place_id = tc.get("placeId") or ""
                acc["visits"].append({
                    "id": len(acc["visits"]),
                    "start": start_dt.isoformat(),
                    "end": end_dt.isoformat(),
                    "start_ts": start_dt.timestamp(),
                    "end_ts": end_dt.timestamp(),
                    "date": start_dt.strftime("%Y-%m-%d"),
                    "hour": start_dt.hour,
                    "weekday": start_dt.weekday(),
                    "duration_min": round(dur_min, 2),
                    "lat": coords[0],
                    "lng": coords[1],
                    "semantic_type": sem_type,
                    "place_id": place_id,
                    "name": tc.get("name") or "",
                    "address": tc.get("address") or "",
                    "probability": v.get("probability") or tc.get("probability"),
                })

        # 3. Activity segment
        if "activity" in seg and isinstance(seg["activity"], dict):
            a = seg["activity"]
            s_coords = parse_lat_lng(a.get("start"))
            e_coords = parse_lat_lng(a.get("end"))
            if s_coords and e_coords:
                tc = a.get("topCandidate") or {}
                mode = normalize_mode(tc.get("type"))
                dur_sec = max(0.0, (end_dt - start_dt).total_seconds())
                dist_m = a.get("distanceMeters")
                if dist_m is None or dist_m < 0:
                    dist_m = haversine_m(s_coords[0], s_coords[1], e_coords[0], e_coords[1])
                parking_coords = None
                parking_time = None
                if isinstance(a.get("parking"), dict):
                    parking_coords = parse_lat_lng(a["parking"].get("location"))
                    parking_time = a["parking"].get("startTime")
                acc["activities"].append({
                    "id": len(acc["activities"]),
                    "start": start_dt.isoformat(),
                    "end": end_dt.isoformat(),
                    "start_ts": start_dt.timestamp(),
                    "end_ts": end_dt.timestamp(),
                    "date": start_dt.strftime("%Y-%m-%d"),
                    "hour": start_dt.hour,
                    "weekday": start_dt.weekday(),
                    "duration_min": round(dur_sec / 60.0, 2),
                    "distance_m": round(float(dist_m), 1),
                    "mode": mode,
                    "mode_label": mode_display(mode),
                    "color": mode_color(mode),
                    "start_lat": s_coords[0],
                    "start_lng": s_coords[1],
                    "end_lat": e_coords[0],
                    "end_lng": e_coords[1],
                    "parking": {"lat": parking_coords[0], "lng": parking_coords[1], "time": parking_time} if parking_coords else None,
                    "probability": a.get("probability") or tc.get("probability"),
                    "path": [],
                })

        # 4. Timeline memory (trips)
        if "timelineMemory" in seg and isinstance(seg["timelineMemory"], dict):
            trip = seg["timelineMemory"].get("trip")
            if isinstance(trip, dict):
                acc["memories"].append({
                    "start": start_dt.isoformat(),
                    "end": end_dt.isoformat(),
                    "date": start_dt.strftime("%Y-%m-%d"),
                    "distance_kms": trip.get("distanceFromOriginKms"),
                    "destinations": [
                        d.get("identifier", {}).get("placeId")
                        for d in trip.get("destinations", [])
                        if isinstance(d, dict)
                    ],
                })

    # 5. Raw signals (GPS / WiFi / Cell positions)
    for sig in data.get("rawSignals", []):
        if not isinstance(sig, dict):
            continue
        pos = sig.get("position")
        if isinstance(pos, dict):
            coords = parse_lat_lng(pos)
            dt = parse_timestamp(pos.get("timestamp"))
            if coords and dt:
                acc["raw_positions"].append({
                    "ts": dt.timestamp(),
                    "time": dt.isoformat(),
                    "date": dt.strftime("%Y-%m-%d"),
                    "lat": coords[0],
                    "lng": coords[1],
                    "accuracy": pos.get("accuracyMeters"),
                    "altitude": pos.get("altitudeMeters"),
                    "speed": pos.get("speedMetersPerSecond"),
                    "source": pos.get("source", "UNKNOWN"),
                })

    # 6. User Location Profile
    ulp = data.get("userLocationProfile")
    if isinstance(ulp, dict):
        fp_map = {}
        for fp in ulp.get("frequentPlaces", []):
            if not isinstance(fp, dict):
                continue
            coords = parse_lat_lng(fp.get("placeLocation"))
            pid = fp.get("placeId", "")
            if coords:
                entry = {
                    "place_id": pid,
                    "lat": coords[0],
                    "lng": coords[1],
                    "label": fp.get("label") or "",
                }
                acc["frequent_places"].append(entry)
                if pid:
                    fp_map[pid] = entry
        for ft in ulp.get("frequentTrips", []):
            if not isinstance(ft, dict):
                continue
            wps = []
            for wid in ft.get("waypointIds", []):
                if wid in fp_map:
                    wps.append(fp_map[wid])
            modes = ft.get("modeDistribution", [])
            top_mode = max(modes, key=lambda x: x.get("rate", 0)).get("mode") if modes else "UNKNOWN"
            acc["frequent_trips"].append({
                "waypoints": wps,
                "duration_min": ft.get("durationMinutes"),
                "confidence": ft.get("confidence"),
                "direction": ft.get("commuteDirection", ""),
                "mode": normalize_mode(top_mode),
                "mode_label": mode_display(normalize_mode(top_mode)),
            })


def _extract_from_takeout_semantic(data: Dict[str, Any], acc: Dict[str, Any]) -> None:
    """Extract Google Takeout Semantic Location History (timelineObjects)."""
    acc["formats"].add("Google Takeout Semantic History")
    for obj in data.get("timelineObjects", []):
        if not isinstance(obj, dict):
            continue
        if "placeVisit" in obj:
            pv = obj["placeVisit"]
            loc = pv.get("location") or {}
            coords = parse_lat_lng(loc)
            dur = pv.get("duration") or {}
            start_dt = parse_timestamp(dur.get("startTimestamp") or dur.get("startTimestampMs"))
            end_dt = parse_timestamp(dur.get("endTimestamp") or dur.get("endTimestampMs")) or start_dt
            if coords and start_dt:
                dur_min = max(0.0, (end_dt - start_dt).total_seconds() / 60.0)
                sem = (loc.get("semanticType") or pv.get("placeConfidence") or "UNKNOWN").upper()
                if "HOME" in str(loc.get("semanticType", "")).upper():
                    sem = "HOME"
                elif "WORK" in str(loc.get("semanticType", "")).upper():
                    sem = "WORK"
                else:
                    sem = "UNKNOWN"
                acc["visits"].append({
                    "id": len(acc["visits"]),
                    "start": start_dt.isoformat(),
                    "end": end_dt.isoformat(),
                    "start_ts": start_dt.timestamp(),
                    "end_ts": end_dt.timestamp(),
                    "date": start_dt.strftime("%Y-%m-%d"),
                    "hour": start_dt.hour,
                    "weekday": start_dt.weekday(),
                    "duration_min": round(dur_min, 2),
                    "lat": coords[0],
                    "lng": coords[1],
                    "semantic_type": sem,
                    "place_id": loc.get("placeId") or "",
                    "name": loc.get("name") or "",
                    "address": loc.get("address") or "",
                    "probability": pv.get("locationConfidence"),
                })

        if "activitySegment" in obj:
            seg = obj["activitySegment"]
            s_coords = parse_lat_lng(seg.get("startLocation"))
            e_coords = parse_lat_lng(seg.get("endLocation"))
            dur = seg.get("duration") or {}
            start_dt = parse_timestamp(dur.get("startTimestamp") or dur.get("startTimestampMs"))
            end_dt = parse_timestamp(dur.get("endTimestamp") or dur.get("endTimestampMs")) or start_dt
            if s_coords and e_coords and start_dt:
                mode = normalize_mode(seg.get("activityType"))
                dur_sec = max(0.0, (end_dt - start_dt).total_seconds())
                dist_m = seg.get("distance")
                if dist_m is None:
                    dist_m = haversine_m(s_coords[0], s_coords[1], e_coords[0], e_coords[1])

                path = []
                wp_path = seg.get("waypointPath", {}).get("waypoints") or []
                for wp in wp_path:
                    c = parse_lat_lng(wp)
                    if c:
                        path.append([c[0], c[1]])
                raw_pts = seg.get("simplifiedRawPath", {}).get("points") or []
                if len(raw_pts) > len(path):
                    path = []
                    for rp in raw_pts:
                        c = parse_lat_lng(rp)
                        if c:
                            path.append([c[0], c[1]])
                            p_dt = parse_timestamp(rp.get("timestamp") or rp.get("timestampMs")) or start_dt
                            acc["path_points"].append((p_dt.timestamp(), c[0], c[1], p_dt.isoformat()))

                if not path:
                    path = [[s_coords[0], s_coords[1]], [e_coords[0], e_coords[1]]]

                acc["activities"].append({
                    "id": len(acc["activities"]),
                    "start": start_dt.isoformat(),
                    "end": end_dt.isoformat(),
                    "start_ts": start_dt.timestamp(),
                    "end_ts": end_dt.timestamp(),
                    "date": start_dt.strftime("%Y-%m-%d"),
                    "hour": start_dt.hour,
                    "weekday": start_dt.weekday(),
                    "duration_min": round(dur_sec / 60.0, 2),
                    "distance_m": round(float(dist_m), 1),
                    "mode": mode,
                    "mode_label": mode_display(mode),
                    "color": mode_color(mode),
                    "start_lat": s_coords[0],
                    "start_lng": s_coords[1],
                    "end_lat": e_coords[0],
                    "end_lng": e_coords[1],
                    "parking": None,
                    "probability": seg.get("confidence"),
                    "path": path,
                })


def _extract_from_takeout_records(data: Dict[str, Any], acc: Dict[str, Any]) -> None:
    """Extract Google Takeout Records.json (locations array)."""
    acc["formats"].add("Google Takeout Records.json")
    locs = data.get("locations", [])
    for item in locs:
        if not isinstance(item, dict):
            continue
        coords = parse_lat_lng(item)
        dt = parse_timestamp(item.get("timestamp") or item.get("timestampMs"))
        if not coords or not dt:
            continue
        acc["raw_positions"].append({
            "ts": dt.timestamp(),
            "time": dt.isoformat(),
            "date": dt.strftime("%Y-%m-%d"),
            "lat": coords[0],
            "lng": coords[1],
            "accuracy": item.get("accuracy"),
            "altitude": item.get("altitude"),
            "speed": item.get("velocity"),
            "source": item.get("source", "RECORD"),
        })
        acc["path_points"].append((dt.timestamp(), coords[0], coords[1], dt.isoformat()))


def _extract_from_geojson(data: Dict[str, Any], acc: Dict[str, Any]) -> None:
    acc["formats"].add("GeoJSON")
    features = data.get("features", []) if data.get("type") == "FeatureCollection" else [data]
    for feat in features:
        if not isinstance(feat, dict):
            continue
        geom = feat.get("geometry") or {}
        props = feat.get("properties") or {}
        gtype = geom.get("type")
        coords_raw = geom.get("coordinates")
        if not coords_raw:
            continue
        start_dt = parse_timestamp(
            props.get("startTime") or props.get("timestamp") or props.get("time") or props.get("date")
        ) or datetime.now(timezone.utc)
        end_dt = parse_timestamp(props.get("endTime")) or start_dt

        if gtype == "Point" and len(coords_raw) >= 2:
            lng, lat = float(coords_raw[0]), float(coords_raw[1])
            if valid_coord(lat, lng):
                acc["visits"].append({
                    "id": len(acc["visits"]),
                    "start": start_dt.isoformat(),
                    "end": end_dt.isoformat(),
                    "start_ts": start_dt.timestamp(),
                    "end_ts": end_dt.timestamp(),
                    "date": start_dt.strftime("%Y-%m-%d"),
                    "hour": start_dt.hour,
                    "weekday": start_dt.weekday(),
                    "duration_min": max(0.0, round((end_dt - start_dt).total_seconds() / 60.0, 2)),
                    "lat": lat,
                    "lng": lng,
                    "semantic_type": str(props.get("semanticType") or props.get("category") or "UNKNOWN").upper(),
                    "place_id": str(props.get("placeId") or ""),
                    "name": str(props.get("name") or props.get("title") or ""),
                    "address": str(props.get("address") or ""),
                    "probability": None,
                })
        elif gtype in ("LineString", "MultiLineString"):
            lines = [coords_raw] if gtype == "LineString" else coords_raw
            for line in lines:
                pts = [[float(c[1]), float(c[0])] for c in line if len(c) >= 2 and valid_coord(float(c[1]), float(c[0]))]
                if len(pts) >= 2:
                    dist = sum(haversine_m(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) for i in range(len(pts) - 1))
                    mode = normalize_mode(props.get("mode") or props.get("activityType") or "UNKNOWN")
                    acc["activities"].append({
                        "id": len(acc["activities"]),
                        "start": start_dt.isoformat(),
                        "end": end_dt.isoformat(),
                        "start_ts": start_dt.timestamp(),
                        "end_ts": end_dt.timestamp(),
                        "date": start_dt.strftime("%Y-%m-%d"),
                        "hour": start_dt.hour,
                        "weekday": start_dt.weekday(),
                        "duration_min": max(0.0, round((end_dt - start_dt).total_seconds() / 60.0, 2)),
                        "distance_m": round(dist, 1),
                        "mode": mode,
                        "mode_label": mode_display(mode),
                        "color": mode_color(mode),
                        "start_lat": pts[0][0],
                        "start_lng": pts[0][1],
                        "end_lat": pts[-1][0],
                        "end_lng": pts[-1][1],
                        "parking": None,
                        "probability": None,
                        "path": pts,
                    })


def _extract_from_generic_list(items: List[Any], acc: Dict[str, Any]) -> None:
    acc["formats"].add("Generic Location JSON")
    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        coords = parse_lat_lng(item)
        if not coords:
            continue
        dt = parse_timestamp(
            item.get("timestamp") or item.get("time") or item.get("startTime") or item.get("date")
        ) or datetime.now(timezone.utc)
        acc["raw_positions"].append({
            "ts": dt.timestamp(),
            "time": dt.isoformat(),
            "date": dt.strftime("%Y-%m-%d"),
            "lat": coords[0],
            "lng": coords[1],
            "accuracy": item.get("accuracy"),
            "altitude": item.get("altitude"),
            "speed": item.get("speed"),
            "source": item.get("source") or item.get("name") or "POINT",
        })
        acc["path_points"].append((dt.timestamp(), coords[0], coords[1], dt.isoformat()))


def _extract_from_gpx(xml_bytes: bytes, acc: Dict[str, Any]) -> None:
    acc["formats"].add("GPX")
    root = ET.fromstring(xml_bytes)
    ns = ""
    if root.tag.startswith("{"):
        ns = root.tag.split("}")[0] + "}"

    for wpt in root.findall(f".//{ns}wpt"):
        try:
            lat, lng = float(wpt.attrib["lat"]), float(wpt.attrib["lon"])
        except (KeyError, ValueError):
            continue
        if not valid_coord(lat, lng):
            continue
        name_el = wpt.find(f"{ns}name")
        time_el = wpt.find(f"{ns}time")
        dt = parse_timestamp(time_el.text if time_el is not None else None) or datetime.now(timezone.utc)
        acc["visits"].append({
            "id": len(acc["visits"]),
            "start": dt.isoformat(),
            "end": dt.isoformat(),
            "start_ts": dt.timestamp(),
            "end_ts": dt.timestamp(),
            "date": dt.strftime("%Y-%m-%d"),
            "hour": dt.hour,
            "weekday": dt.weekday(),
            "duration_min": 0.0,
            "lat": lat,
            "lng": lng,
            "semantic_type": "WAYPOINT",
            "place_id": "",
            "name": name_el.text if name_el is not None and name_el.text else "",
            "address": "",
            "probability": None,
        })

    for trk in root.findall(f".//{ns}trk"):
        name_el = trk.find(f"{ns}name")
        pts = []
        times = []
        for pt in trk.findall(f".//{ns}trkpt"):
            try:
                lat, lng = float(pt.attrib["lat"]), float(pt.attrib["lon"])
            except (KeyError, ValueError):
                continue
            if not valid_coord(lat, lng):
                continue
            t_el = pt.find(f"{ns}time")
            dt = parse_timestamp(t_el.text if t_el is not None else None)
            pts.append([lat, lng])
            if dt:
                times.append(dt)
                acc["path_points"].append((dt.timestamp(), lat, lng, dt.isoformat()))
        if len(pts) >= 2:
            start_dt = min(times) if times else datetime.now(timezone.utc)
            end_dt = max(times) if times else start_dt
            dist = sum(haversine_m(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) for i in range(len(pts) - 1))
            acc["activities"].append({
                "id": len(acc["activities"]),
                "start": start_dt.isoformat(),
                "end": end_dt.isoformat(),
                "start_ts": start_dt.timestamp(),
                "end_ts": end_dt.timestamp(),
                "date": start_dt.strftime("%Y-%m-%d"),
                "hour": start_dt.hour,
                "weekday": start_dt.weekday(),
                "duration_min": max(0.0, round((end_dt - start_dt).total_seconds() / 60.0, 2)),
                "distance_m": round(dist, 1),
                "mode": "UNKNOWN",
                "mode_label": name_el.text if name_el is not None and name_el.text else "GPX Track",
                "color": "#38bdf8",
                "start_lat": pts[0][0],
                "start_lng": pts[0][1],
                "end_lat": pts[-1][0],
                "end_lng": pts[-1][1],
                "parking": None,
                "probability": None,
                "path": pts,
            })


def _ingest_bytes(filename: str, raw_bytes: bytes, acc: Dict[str, Any]) -> None:
    lower = filename.lower()
    if lower.endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                inner_name = info.filename.lower()
                if inner_name.endswith((".json", ".geojson", ".gpx")):
                    with zf.open(info) as inner_file:
                        _ingest_bytes(info.filename, inner_file.read(), acc)
        return

    if lower.endswith(".gpx") or raw_bytes.lstrip().startswith(b"<?xml") or raw_bytes.lstrip().startswith(b"<gpx"):
        _extract_from_gpx(raw_bytes, acc)
        return

    data = json.loads(raw_bytes.decode("utf-8"))
    if isinstance(data, dict):
        if any(k in data for k in ("semanticSegments", "rawSignals", "userLocationProfile")):
            _extract_from_on_device(data, acc)
        elif "timelineObjects" in data:
            _extract_from_takeout_semantic(data, acc)
        elif "locations" in data:
            _extract_from_takeout_records(data, acc)
        elif data.get("type") in ("FeatureCollection", "Feature"):
            _extract_from_geojson(data, acc)
        else:
            # Try finding any list of coordinate objects inside
            for v in data.values():
                if isinstance(v, list) and v and isinstance(v[0], dict):
                    _extract_from_generic_list(v, acc)
    elif isinstance(data, list):
        _extract_from_generic_list(data, acc)


def _synthesize_records_into_segments(acc: Dict[str, Any]) -> None:
    """If dataset only has raw_positions (e.g. Records.json), synthesize stays & trips cleanly."""
    if acc["visits"] or acc["activities"] or not acc["raw_positions"]:
        return

    pts = sorted(acc["raw_positions"], key=lambda p: p["ts"])
    # Simple spatial-temporal clustering: stay if within 120m for >= 10 minutes
    cluster_pts = [pts[0]]
    for p in pts[1:]:
        anchor = cluster_pts[0]
        dist = haversine_m(anchor["lat"], anchor["lng"], p["lat"], p["lng"])
        if dist <= 120 and (p["ts"] - cluster_pts[-1]["ts"]) <= 7200:
            cluster_pts.append(p)
        else:
            _flush_synth_cluster(cluster_pts, acc)
            cluster_pts = [p]
    _flush_synth_cluster(cluster_pts, acc)

    # Create trip segments between consecutive stays or day buckets
    if len(acc["visits"]) >= 2:
        for i in range(len(acc["visits"]) - 1):
            v1, v2 = acc["visits"][i], acc["visits"][i + 1]
            if v2["start_ts"] > v1["end_ts"]:
                dist = haversine_m(v1["lat"], v1["lng"], v2["lat"], v2["lng"])
                if dist >= 150:
                    acc["activities"].append({
                        "id": len(acc["activities"]),
                        "start": v1["end"],
                        "end": v2["start"],
                        "start_ts": v1["end_ts"],
                        "end_ts": v2["start_ts"],
                        "date": v1["date"],
                        "hour": datetime.fromisoformat(v1["end"]).hour,
                        "weekday": datetime.fromisoformat(v1["end"]).weekday(),
                        "duration_min": round((v2["start_ts"] - v1["end_ts"]) / 60.0, 2),
                        "distance_m": round(dist, 1),
                        "mode": "UNKNOWN",
                        "mode_label": "Trip",
                        "color": "#38bdf8",
                        "start_lat": v1["lat"],
                        "start_lng": v1["lng"],
                        "end_lat": v2["lat"],
                        "end_lng": v2["lng"],
                        "parking": None,
                        "probability": None,
                        "path": [],
                    })


def _flush_synth_cluster(cpts: List[Dict[str, Any]], acc: Dict[str, Any]) -> None:
    dur_min = (cpts[-1]["ts"] - cpts[0]["ts"]) / 60.0
    if dur_min < 10 and len(cpts) < 3:
        return
    avg_lat = sum(p["lat"] for p in cpts) / len(cpts)
    avg_lng = sum(p["lng"] for p in cpts) / len(cpts)
    dt0 = datetime.fromtimestamp(cpts[0]["ts"], tz=timezone.utc)
    dt1 = datetime.fromtimestamp(cpts[-1]["ts"], tz=timezone.utc)
    acc["visits"].append({
        "id": len(acc["visits"]),
        "start": dt0.isoformat(),
        "end": dt1.isoformat(),
        "start_ts": cpts[0]["ts"],
        "end_ts": cpts[-1]["ts"],
        "date": dt0.strftime("%Y-%m-%d"),
        "hour": dt0.hour,
        "weekday": dt0.weekday(),
        "duration_min": round(dur_min, 2),
        "lat": avg_lat,
        "lng": avg_lng,
        "semantic_type": "UNKNOWN",
        "place_id": "",
        "name": "",
        "address": "",
        "probability": None,
    })


def _cluster_places(visits: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], Optional[Tuple[float, float]]]:
    """Cluster nearby visits (~100m or matching place_id) into ranked unique Places."""
    clusters: List[Dict[str, Any]] = []
    place_id_to_idx: Dict[str, int] = {}
    grid: Dict[Tuple[int, int], List[int]] = defaultdict(list)

    for v in visits:
        lat, lng = v["lat"], v["lng"]
        pid = v.get("place_id") or ""
        matched_idx = None

        if pid and pid in place_id_to_idx:
            cand_idx = place_id_to_idx[pid]
            c = clusters[cand_idx]
            if haversine_m(lat, lng, c["lat"], c["lng"]) <= 350:
                matched_idx = cand_idx

        if matched_idx is None:
            gx, gy = int(round(lat * 1000)), int(round(lng * 1000))
            best_dist = 110.0  # meters threshold
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for c_idx in grid.get((gx + dx, gy + dy), []):
                        c = clusters[c_idx]
                        d = haversine_m(lat, lng, c["lat"], c["lng"])
                        if d < best_dist:
                            best_dist = d
                            matched_idx = c_idx

        if matched_idx is None:
            idx = len(clusters)
            clusters.append({
                "cluster_id": idx,
                "lat": lat,
                "lng": lng,
                "lat_sum": lat,
                "lng_sum": lng,
                "visit_count": 1,
                "total_minutes": v["duration_min"],
                "first_visit": v["start"],
                "last_visit": v["end"],
                "semantic_types": Counter([v["semantic_type"]]),
                "place_ids": Counter([pid]) if pid else Counter(),
                "names": Counter([v["name"]]) if v.get("name") else Counter(),
                "addresses": Counter([v["address"]]) if v.get("address") else Counter(),
                "hour_hist": [0] * 24,
                "weekday_hist": [0] * 7,
            })
            clusters[idx]["hour_hist"][v["hour"]] += 1
            clusters[idx]["weekday_hist"][v["weekday"]] += 1
            gx, gy = int(round(lat * 1000)), int(round(lng * 1000))
            grid[(gx, gy)].append(idx)
            if pid:
                place_id_to_idx[pid] = idx
            v["cluster_id"] = idx
        else:
            c = clusters[matched_idx]
            c["visit_count"] += 1
            c["lat_sum"] += lat
            c["lng_sum"] += lng
            c["lat"] = c["lat_sum"] / c["visit_count"]
            c["lng"] = c["lng_sum"] / c["visit_count"]
            c["total_minutes"] += v["duration_min"]
            if v["start"] < c["first_visit"]:
                c["first_visit"] = v["start"]
            if v["end"] > c["last_visit"]:
                c["last_visit"] = v["end"]
            c["semantic_types"][v["semantic_type"]] += 1
            if pid:
                c["place_ids"][pid] += 1
                place_id_to_idx.setdefault(pid, matched_idx)
            if v.get("name"):
                c["names"][v["name"]] += 1
            if v.get("address"):
                c["addresses"][v["address"]] += 1
            c["hour_hist"][v["hour"]] += 1
            c["weekday_hist"][v["weekday"]] += 1
            v["cluster_id"] = matched_idx

    home_coords: Optional[Tuple[float, float]] = None
    best_home_mins = -1.0

    formatted: List[Dict[str, Any]] = []
    for c in clusters:
        sem_counts = c["semantic_types"]
        # Determine best semantic label
        if sem_counts.get("HOME", 0) > 0:
            sem = "HOME"
        elif sem_counts.get("WORK", 0) > 0:
            sem = "WORK"
        elif sem_counts.get("INFERRED_WORK", 0) > 0:
            sem = "INFERRED_WORK"
        elif sem_counts.get("ALIASED_LOCATION", 0) > 0:
            sem = "ALIASED_LOCATION"
        else:
            sem = sem_counts.most_common(1)[0][0] if sem_counts else "UNKNOWN"

        explicit_name = c["names"].most_common(1)[0][0] if c["names"] else ""
        explicit_addr = c["addresses"].most_common(1)[0][0] if c["addresses"] else ""
        top_pid = c["place_ids"].most_common(1)[0][0] if c["place_ids"] else ""

        if explicit_name:
            display_label = explicit_name
        elif sem == "HOME":
            display_label = "Home"
        elif sem in ("WORK", "INFERRED_WORK"):
            display_label = "Work"
        elif sem == "SEARCHED_ADDRESS":
            display_label = "Searched Place"
        elif sem == "ALIASED_LOCATION":
            display_label = "Saved Place"
        else:
            display_label = f"Place #{c['cluster_id'] + 1}"

        if sem == "HOME" and c["total_minutes"] > best_home_mins:
            best_home_mins = c["total_minutes"]
            home_coords = (c["lat"], c["lng"])

        formatted.append({
            "cluster_id": c["cluster_id"],
            "lat": round(c["lat"], 6),
            "lng": round(c["lng"], 6),
            "label": display_label,
            "semantic_type": sem,
            "place_id": top_pid,
            "address": explicit_addr,
            "visit_count": c["visit_count"],
            "total_minutes": round(c["total_minutes"], 1),
            "total_hours": round(c["total_minutes"] / 60.0, 1),
            "avg_minutes": round(c["total_minutes"] / c["visit_count"], 1),
            "first_visit": c["first_visit"],
            "last_visit": c["last_visit"],
            "hour_hist": c["hour_hist"],
            "weekday_hist": c["weekday_hist"],
        })

    # Fallback home if none labeled HOME
    if home_coords is None and formatted:
        top_stay = max(formatted, key=lambda x: x["total_minutes"])
        home_coords = (top_stay["lat"], top_stay["lng"])

    formatted.sort(key=lambda x: (x["total_minutes"], x["visit_count"]), reverse=True)
    return formatted, home_coords


def _attach_paths_to_activities(
    activities: List[Dict[str, Any]],
    path_points: List[Tuple[float, float, float, str]],
) -> None:
    """Slice exact timelinePath breadcrumbs into each activity using binary search."""
    if not activities:
        return
    path_points.sort(key=lambda x: x[0])
    ts_index = [p[0] for p in path_points]

    for act in activities:
        if act["path"]:
            continue
        i0 = bisect.bisect_left(ts_index, act["start_ts"] - 30)
        i1 = bisect.bisect_right(ts_index, act["end_ts"] + 30)
        pts: List[List[float]] = [[round(act["start_lat"], 6), round(act["start_lng"], 6)]]
        for _, plat, plng, _ in path_points[i0:i1]:
            if not pts or haversine_m(pts[-1][0], pts[-1][1], plat, plng) > 4.0:
                pts.append([round(plat, 6), round(plng, 6)])
        end_pt = [round(act["end_lat"], 6), round(act["end_lng"], 6)]
        if haversine_m(pts[-1][0], pts[-1][1], end_pt[0], end_pt[1]) > 4.0:
            pts.append(end_pt)
        act["path"] = pts

        # If Google reported 0 or tiny distance but path has real distance, improve accuracy
        if len(pts) >= 2:
            path_dist = sum(
                haversine_m(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1])
                for k in range(len(pts) - 1)
            )
            if act["distance_m"] < 20 and path_dist > 50:
                act["distance_m"] = round(path_dist, 1)


def _compute_streaks(sorted_dates: List[str]) -> int:
    if not sorted_dates:
        return 0
    best = 1
    cur = 1
    prev = datetime.strptime(sorted_dates[0], "%Y-%m-%d").date()
    for d_str in sorted_dates[1:]:
        d_obj = datetime.strptime(d_str, "%Y-%m-%d").date()
        diff = (d_obj - prev).days
        if diff == 1:
            cur += 1
            if cur > best:
                best = cur
        elif diff > 1:
            cur = 1
        prev = d_obj
    return best


def parse_uploaded_files(files: List[Tuple[str, bytes]]) -> Dict[str, Any]:
    """Parse one or more uploaded files into a unified, analytics-ready dataset."""
    acc: Dict[str, Any] = {
        "formats": set(),
        "visits": [],
        "activities": [],
        "path_points": [],
        "raw_positions": [],
        "frequent_places": [],
        "frequent_trips": [],
        "memories": [],
    }

    for fname, raw in files:
        _ingest_bytes(fname, raw, acc)

    _synthesize_records_into_segments(acc)

    acc["visits"].sort(key=lambda v: v["start_ts"])
    acc["activities"].sort(key=lambda a: a["start_ts"])
    acc["raw_positions"].sort(key=lambda r: r["ts"])

    # Re-index after sorting
    for idx, v in enumerate(acc["visits"]):
        v["id"] = idx
    for idx, a in enumerate(acc["activities"]):
        a["id"] = idx

    _attach_paths_to_activities(acc["activities"], acc["path_points"])

    clusters, home_coords = _cluster_places(acc["visits"])
    cluster_by_id = {c["cluster_id"]: c for c in clusters}

    # Distance from home for every cluster
    for c in clusters:
        if home_coords:
            c["distance_from_home_km"] = round(haversine_m(home_coords[0], home_coords[1], c["lat"], c["lng"]) / 1000.0, 2)
        else:
            c["distance_from_home_km"] = None

    # Enrich visits with cluster label
    for v in acc["visits"]:
        c = cluster_by_id.get(v.get("cluster_id"))
        if c:
            v["label"] = c["label"]

    # Detect top origin -> destination routes between consecutive visits
    od_counter: Dict[Tuple[int, int], Dict[str, Any]] = {}
    for i in range(len(acc["visits"]) - 1):
        v1, v2 = acc["visits"][i], acc["visits"][i + 1]
        c1, c2 = v1.get("cluster_id"), v2.get("cluster_id")
        if c1 is None or c2 is None or c1 == c2:
            continue
        gap_hrs = (v2["start_ts"] - v1["end_ts"]) / 3600.0
        if gap_hrs < 0 or gap_hrs > 12:
            continue
        pair = (c1, c2)
        if pair not in od_counter:
            dist_km = round(haversine_m(v1["lat"], v1["lng"], v2["lat"], v2["lng"]) / 1000.0, 2)
            od_counter[pair] = {
                "from_id": c1,
                "to_id": c2,
                "count": 0,
                "distance_km": dist_km,
                "total_gap_min": 0.0,
            }
        od_counter[pair]["count"] += 1
        od_counter[pair]["total_gap_min"] += gap_hrs * 60.0

    top_routes = sorted(od_counter.values(), key=lambda r: r["count"], reverse=True)[:15]
    for tr in top_routes:
        c_from = cluster_by_id.get(tr["from_id"], {})
        c_to = cluster_by_id.get(tr["to_id"], {})
        tr["from_label"] = c_from.get("label", "Place")
        tr["to_label"] = c_to.get("label", "Place")
        tr["from_lat"] = c_from.get("lat")
        tr["from_lng"] = c_from.get("lng")
        tr["to_lat"] = c_to.get("lat")
        tr["to_lng"] = c_to.get("lng")
        tr["avg_min"] = round(tr["total_gap_min"] / max(1, tr["count"]), 1)

    # Index path points by date for fast day story queries
    paths_by_date: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for ts, lat, lng, iso_str in acc["path_points"]:
        paths_by_date[iso_str[:10]].append({
            "ts": ts,
            "time": iso_str,
            "lat": round(lat, 6),
            "lng": round(lng, 6),
        })

    raw_by_date: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for r in acc["raw_positions"]:
        raw_by_date[r["date"]].append(r)

    # Compute rich analytics
    active_dates_set = set()
    monthly_stats: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"distance_km": 0.0, "trips": 0, "visits": 0, "travel_min": 0.0})
    daily_stats: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"distance_km": 0.0, "trips": 0, "visits": 0, "travel_min": 0.0, "stay_min": 0.0})
    mode_stats: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"count": 0, "distance_m": 0.0, "duration_min": 0.0})
    heatmap_matrix = [[0 for _ in range(24)] for _ in range(7)]  # weekday (0=Mon..6=Sun) x hour

    total_distance_m = 0.0
    total_travel_min = 0.0
    total_stay_min = 0.0

    longest_trip = None
    longest_dur_trip = None
    furthest_point = None

    for a in acc["activities"]:
        d_str = a["date"]
        m_str = d_str[:7]
        active_dates_set.add(d_str)
        dist = a["distance_m"]
        dur = a["duration_min"]
        total_distance_m += dist
        total_travel_min += dur

        ms = mode_stats[a["mode"]]
        ms["count"] += 1
        ms["distance_m"] += dist
        ms["duration_min"] += dur

        monthly_stats[m_str]["distance_km"] += dist / 1000.0
        monthly_stats[m_str]["trips"] += 1
        monthly_stats[m_str]["travel_min"] += dur

        daily_stats[d_str]["distance_km"] += dist / 1000.0
        daily_stats[d_str]["trips"] += 1
        daily_stats[d_str]["travel_min"] += dur

        heatmap_matrix[a["weekday"]][a["hour"]] += 1

        if longest_trip is None or dist > longest_trip["distance_m"]:
            longest_trip = a
        if longest_dur_trip is None or dur > longest_dur_trip["duration_min"]:
            longest_dur_trip = a

        if home_coords:
            for plat, plng in ((a["start_lat"], a["start_lng"]), (a["end_lat"], a["end_lng"])):
                dfh = haversine_m(home_coords[0], home_coords[1], plat, plng)
                if furthest_point is None or dfh > furthest_point["distance_m"]:
                    furthest_point = {
                        "distance_m": dfh,
                        "distance_km": round(dfh / 1000.0, 2),
                        "lat": round(plat, 6),
                        "lng": round(plng, 6),
                        "date": d_str,
                        "label": a["mode_label"],
                    }

    longest_stay = None
    for v in acc["visits"]:
        d_str = v["date"]
        m_str = d_str[:7]
        active_dates_set.add(d_str)
        total_stay_min += v["duration_min"]
        monthly_stats[m_str]["visits"] += 1
        daily_stats[d_str]["visits"] += 1
        daily_stats[d_str]["stay_min"] += v["duration_min"]
        if longest_stay is None or v["duration_min"] > longest_stay["duration_min"]:
            longest_stay = v
        if home_coords:
            dfh = haversine_m(home_coords[0], home_coords[1], v["lat"], v["lng"])
            if furthest_point is None or dfh > furthest_point["distance_m"]:
                furthest_point = {
                    "distance_m": dfh,
                    "distance_km": round(dfh / 1000.0, 2),
                    "lat": round(v["lat"], 6),
                    "lng": round(v["lng"], 6),
                    "date": d_str,
                    "label": v.get("label") or "Visit",
                }

    for r in acc["raw_positions"]:
        active_dates_set.add(r["date"])
    for d_str in paths_by_date:
        active_dates_set.add(d_str)

    sorted_dates = sorted(active_dates_set)
    busiest_day = None
    if daily_stats:
        b_date, b_val = max(daily_stats.items(), key=lambda kv: kv[1]["distance_km"])
        busiest_day = {
            "date": b_date,
            "distance_km": round(b_val["distance_km"], 2),
            "trips": b_val["trips"],
            "visits": b_val["visits"],
        }

    # Mode breakdown sorted by distance
    modes_breakdown = []
    for mode, st in mode_stats.items():
        dist_km = st["distance_m"] / 1000.0
        hrs = st["duration_min"] / 60.0
        avg_kmh = (dist_km / hrs) if hrs > 0.05 else 0.0
        modes_breakdown.append({
            "mode": mode,
            "label": mode_display(mode),
            "color": mode_color(mode),
            "count": st["count"],
            "distance_km": round(dist_km, 2),
            "hours": round(hrs, 2),
            "avg_kmh": round(avg_kmh, 1),
            "pct_distance": round((st["distance_m"] / total_distance_m * 100.0) if total_distance_m > 0 else 0.0, 1),
        })
    modes_breakdown.sort(key=lambda x: x["distance_km"], reverse=True)

    monthly_series = [
        {
            "month": m,
            "distance_km": round(v["distance_km"], 2),
            "trips": v["trips"],
            "visits": v["visits"],
            "travel_hours": round(v["travel_min"] / 60.0, 1),
        }
        for m, v in sorted(monthly_stats.items())
    ]

    yearly_map: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"distance_km": 0.0, "trips": 0, "visits": 0, "travel_hours": 0.0})
    for m_item in monthly_series:
        yr = m_item["month"][:4]
        yearly_map[yr]["distance_km"] += m_item["distance_km"]
        yearly_map[yr]["trips"] += m_item["trips"]
        yearly_map[yr]["visits"] += m_item["visits"]
        yearly_map[yr]["travel_hours"] += m_item["travel_hours"]
    yearly_series = [
        {
            "year": y,
            "distance_km": round(v["distance_km"], 2),
            "trips": v["trips"],
            "visits": v["visits"],
            "travel_hours": round(v["travel_hours"], 1),
        }
        for y, v in sorted(yearly_map.items())
    ]

    # Altitude stats from raw positions
    altitudes = [r["altitude"] for r in acc["raw_positions"] if isinstance(r.get("altitude"), (int, float))]
    max_alt = round(max(altitudes), 1) if altitudes else None
    min_alt = round(min(altitudes), 1) if altitudes else None

    # Weekday vs Weekend distance
    weekday_km = sum(a["distance_m"] / 1000.0 for a in acc["activities"] if a["weekday"] < 5)
    weekend_km = sum(a["distance_m"] / 1000.0 for a in acc["activities"] if a["weekday"] >= 5)

    total_dist_km = round(total_distance_m / 1000.0, 2)
    date_min = sorted_dates[0] if sorted_dates else None
    date_max = sorted_dates[-1] if sorted_dates else None
    span_days = 0
    if date_min and date_max:
        span_days = (datetime.strptime(date_max, "%Y-%m-%d").date() - datetime.strptime(date_min, "%Y-%m-%d").date()).days + 1

    # Bounding box / center
    all_lats = [v["lat"] for v in acc["visits"]] or [r["lat"] for r in acc["raw_positions"][:500]]
    all_lngs = [v["lng"] for v in acc["visits"]] or [r["lng"] for r in acc["raw_positions"][:500]]
    center = (
        [home_coords[0], home_coords[1]]
        if home_coords
        else (
            [sum(all_lats) / len(all_lats), sum(all_lngs) / len(all_lngs)]
            if all_lats
            else [20.5937, 78.9629]
        )
    )

    dataset_id = uuid.uuid4().hex[:12]
    return {
        "id": dataset_id,
        "formats": sorted(acc["formats"]),
        "center": center,
        "home_coords": list(home_coords) if home_coords else None,
        "date_min": date_min,
        "date_max": date_max,
        "active_dates": sorted_dates,
        "visits": acc["visits"],
        "activities": acc["activities"],
        "clusters": clusters,
        "raw_positions": acc["raw_positions"],
        "paths_by_date": dict(paths_by_date),
        "raw_by_date": dict(raw_by_date),
        "frequent_places": acc["frequent_places"],
        "frequent_trips": acc["frequent_trips"],
        "memories": acc["memories"],
        "daily_stats": {
            d: {
                "distance_km": round(v["distance_km"], 2),
                "trips": v["trips"],
                "visits": v["visits"],
                "travel_min": round(v["travel_min"], 1),
                "stay_min": round(v["stay_min"], 1),
            }
            for d, v in daily_stats.items()
        },
        "overview": {
            "formats": sorted(acc["formats"]),
            "date_min": date_min,
            "date_max": date_max,
            "span_days": span_days,
            "active_days": len(sorted_dates),
            "longest_streak_days": _compute_streaks(sorted_dates),
            "total_distance_km": total_dist_km,
            "earth_circumference_pct": round(total_dist_km / 40075.0 * 100.0, 2),
            "total_visits": len(acc["visits"]),
            "unique_places": len(clusters),
            "total_trips": len(acc["activities"]),
            "total_path_points": len(acc["path_points"]),
            "total_raw_signals": len(acc["raw_positions"]),
            "total_travel_hours": round(total_travel_min / 60.0, 1),
            "total_stay_hours": round(total_stay_min / 60.0, 1),
            "weekday_km": round(weekday_km, 2),
            "weekend_km": round(weekend_km, 2),
            "modes": modes_breakdown,
            "monthly": monthly_series,
            "yearly": yearly_series,
            "heatmap_matrix": heatmap_matrix,
            "top_places": clusters[:50],
            "top_routes": top_routes,
            "frequent_trips": acc["frequent_trips"][:15],
            "records": {
                "longest_trip": {
                    "distance_km": round(longest_trip["distance_m"] / 1000.0, 2),
                    "duration_min": longest_trip["duration_min"],
                    "mode": longest_trip["mode_label"],
                    "date": longest_trip["date"],
                    "id": longest_trip["id"],
                } if longest_trip else None,
                "longest_duration_trip": {
                    "duration_min": longest_dur_trip["duration_min"],
                    "distance_km": round(longest_dur_trip["distance_m"] / 1000.0, 2),
                    "mode": longest_dur_trip["mode_label"],
                    "date": longest_dur_trip["date"],
                } if longest_dur_trip else None,
                "furthest_from_home": furthest_point,
                "busiest_day": busiest_day,
                "longest_stay": {
                    "hours": round(longest_stay["duration_min"] / 60.0, 1),
                    "label": longest_stay.get("label") or "Visit",
                    "date": longest_stay["date"],
                    "lat": longest_stay["lat"],
                    "lng": longest_stay["lng"],
                } if longest_stay else None,
                "altitude": {"min_m": min_alt, "max_m": max_alt} if max_alt is not None else None,
            },
        },
    }
