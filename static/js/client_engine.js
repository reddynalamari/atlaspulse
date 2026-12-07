/* client_engine.js — Browser-side location parser & analytics engine for zero-limit uploads (Vercel-ready) */
window.AtlasClientEngine = (() => {
  "use strict";

  const EARTH_RADIUS_M = 6371000.0;
  const COORD_RE = /(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)/;
  const LABELS_KEY = "atlaspulse_place_labels_v1";
  const GEOCACHE_KEY = "atlaspulse_geocode_cache_v1";

  const MODE_LABELS = {
    IN_PASSENGER_VEHICLE: "Car / Passenger",
    MOTORCYCLING: "Motorcycle",
    WALKING: "Walking",
    ON_FOOT: "Walking",
    RUNNING: "Running",
    CYCLING: "Cycling",
    ON_BICYCLE: "Cycling",
    IN_BUS: "Bus",
    IN_SUBWAY: "Subway / Metro",
    IN_TRAIN: "Train",
    IN_TRAM: "Tram",
    IN_FERRY: "Ferry",
    FLYING: "Flight",
    IN_VEHICLE: "Vehicle",
    IN_ROAD_VEHICLE: "Road Vehicle",
    IN_TWO_WHEELER_VEHICLE: "Two-Wheeler",
    SKIING: "Skiing",
    STILL: "Stationary",
    UNKNOWN: "Other / Unknown",
    UNKNOWN_ACTIVITY_TYPE: "Other / Unknown",
  };

  const MODE_COLORS = {
    IN_PASSENGER_VEHICLE: "#38bdf8",
    MOTORCYCLING: "#f59e0b",
    WALKING: "#34d399",
    ON_FOOT: "#34d399",
    RUNNING: "#10b981",
    CYCLING: "#a3e635",
    ON_BICYCLE: "#a3e635",
    IN_BUS: "#fb7185",
    IN_SUBWAY: "#c084fc",
    IN_TRAIN: "#818cf8",
    IN_TRAM: "#a78bfa",
    IN_FERRY: "#22d3ee",
    FLYING: "#f472b6",
    IN_VEHICLE: "#60a5fa",
    IN_ROAD_VEHICLE: "#60a5fa",
    IN_TWO_WHEELER_VEHICLE: "#fbbf24",
    UNKNOWN: "#94a3b8",
  };

  function haversineM(lat1, lon1, lat2, lon2) {
    const toRad = Math.PI / 180;
    const rlat1 = lat1 * toRad;
    const rlat2 = lat2 * toRad;
    const dlat = (lat2 - lat1) * toRad;
    const dlon = (lon2 - lon1) * toRad;
    const a = Math.sin(dlat / 2) ** 2 + Math.cos(rlat1) * Math.cos(rlat2) * Math.sin(dlon / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function validCoord(lat, lng) {
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) return false;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
    if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return false;
    return true;
  }

  function parseLatLng(val) {
    if (val == null) return null;
    if (typeof val === "string") {
      const m = COORD_RE.exec(val.replace("geo:", "").trim());
      if (m) {
        const lat = parseFloat(m[1]);
        const lng = parseFloat(m[2]);
        return validCoord(lat, lng) ? [lat, lng] : null;
      }
      return null;
    }
    if (typeof val === "object" && !Array.isArray(val)) {
      if (val.latLng !== undefined) return parseLatLng(val.latLng);
      if (val.LatLng !== undefined) return parseLatLng(val.LatLng);
      if (val.latitudeE7 !== undefined && val.longitudeE7 !== undefined) {
        let latE7 = Number(val.latitudeE7);
        let lngE7 = Number(val.longitudeE7);
        if (latE7 > 2147483647) latE7 -= 4294967296;
        if (lngE7 > 2147483647) lngE7 -= 4294967296;
        const lat = latE7 / 1e7;
        const lng = lngE7 / 1e7;
        return validCoord(lat, lng) ? [lat, lng] : null;
      }
      for (const [lk, gk] of [["lat", "lng"], ["latitude", "longitude"], ["lat", "lon"]]) {
        if (val[lk] !== undefined && val[gk] !== undefined) {
          const lat = Number(val[lk]);
          const lng = Number(val[gk]);
          return validCoord(lat, lng) ? [lat, lng] : null;
        }
      }
    }
    if (Array.isArray(val) && val.length >= 2) {
      const lat = Number(val[0]);
      const lng = Number(val[1]);
      return validCoord(lat, lng) ? [lat, lng] : null;
    }
    return null;
  }

  function parseTimestamp(ts) {
    if (ts == null || ts === "") return null;
    if (typeof ts === "number" || /^\d+$/.test(String(ts).trim())) {
      let n = Number(ts);
      if (n > 1e12) n /= 1000;
      const d = new Date(n * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const s = String(ts).trim();
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return null;
    // Preserve original local date/hour/weekday from ISO string offset when present
    const isoMatch = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(s);
    return {
      epochSec: d.getTime() / 1000,
      iso: s.includes("T") ? s : d.toISOString(),
      date: isoMatch ? isoMatch[1] : d.toISOString().slice(0, 10),
      hour: isoMatch ? Number(isoMatch[2]) : d.getUTCHours(),
      weekday: (() => {
        const ymd = isoMatch ? isoMatch[1] : d.toISOString().slice(0, 10);
        const [yy, mm, dd] = ymd.split("-").map(Number);
        const jsDay = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay(); // 0=Sun
        return (jsDay + 6) % 7; // 0=Mon..6=Sun
      })(),
    };
  }

  function tsFromDate(d) {
    const iso = d.toISOString();
    return {
      epochSec: d.getTime() / 1000,
      iso,
      date: iso.slice(0, 10),
      hour: d.getUTCHours(),
      weekday: (d.getUTCDay() + 6) % 7,
    };
  }

  function safeParseTime(ts) {
    const res = parseTimestamp(ts);
    if (res instanceof Date) return tsFromDate(res);
    return res;
  }

  function normalizeMode(mode) {
    if (!mode) return "UNKNOWN";
    const m = String(mode).toUpperCase().trim();
    if (m === "ON_FOOT") return "WALKING";
    if (m === "ON_BICYCLE") return "CYCLING";
    if (m === "UNKNOWN_ACTIVITY_TYPE") return "UNKNOWN";
    return m;
  }

  function modeDisplay(m) {
    return MODE_LABELS[m] || m.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function modeColor(m) {
    return MODE_COLORS[m] || "#94a3b8";
  }

  function roundN(n, dec) {
    const f = 10 ** dec;
    return Math.round(n * f) / f;
  }

  function extractFromOnDevice(data, acc) {
    acc.formats.add("Google Maps On-Device Timeline");
    for (const seg of data.semanticSegments || []) {
      if (!seg || typeof seg !== "object") continue;
      const startInfo = safeParseTime(seg.startTime);
      if (!startInfo) continue;
      const endInfo = safeParseTime(seg.endTime) || startInfo;

      if (Array.isArray(seg.timelinePath)) {
        for (const pt of seg.timelinePath) {
          if (!pt || typeof pt !== "object") continue;
          const coords = parseLatLng(pt.point);
          const ptInfo = safeParseTime(pt.time) || startInfo;
          if (coords && ptInfo) {
            acc.pathPoints.push([ptInfo.epochSec, coords[0], coords[1], ptInfo.iso, ptInfo.date]);
          }
        }
      }

      if (seg.visit && typeof seg.visit === "object") {
        const v = seg.visit;
        const tc = v.topCandidate || {};
        const coords = parseLatLng(tc.placeLocation) || parseLatLng(v.placeLocation);
        if (coords) {
          const durMin = Math.max(0, (endInfo.epochSec - startInfo.epochSec) / 60);
          acc.visits.push({
            id: acc.visits.length,
            start: startInfo.iso,
            end: endInfo.iso,
            start_ts: startInfo.epochSec,
            end_ts: endInfo.epochSec,
            date: startInfo.date,
            hour: startInfo.hour,
            weekday: startInfo.weekday,
            duration_min: roundN(durMin, 2),
            lat: coords[0],
            lng: coords[1],
            semantic_type: String(tc.semanticType || "UNKNOWN").toUpperCase(),
            place_id: tc.placeId || "",
            name: tc.name || "",
            address: tc.address || "",
          });
        }
      }

      if (seg.activity && typeof seg.activity === "object") {
        const a = seg.activity;
        const sCoords = parseLatLng(a.start);
        const eCoords = parseLatLng(a.end);
        if (sCoords && eCoords) {
          const tc = a.topCandidate || {};
          const mode = normalizeMode(tc.type);
          const durSec = Math.max(0, endInfo.epochSec - startInfo.epochSec);
          let distM = a.distanceMeters;
          if (distM == null || distM < 0) {
            distM = haversineM(sCoords[0], sCoords[1], eCoords[0], eCoords[1]);
          }
          let parking = null;
          if (a.parking && typeof a.parking === "object") {
            const pc = parseLatLng(a.parking.location);
            if (pc) parking = { lat: pc[0], lng: pc[1], time: a.parking.startTime || null };
          }
          acc.activities.push({
            id: acc.activities.length,
            start: startInfo.iso,
            end: endInfo.iso,
            start_ts: startInfo.epochSec,
            end_ts: endInfo.epochSec,
            date: startInfo.date,
            hour: startInfo.hour,
            weekday: startInfo.weekday,
            duration_min: roundN(durSec / 60, 2),
            distance_m: roundN(Number(distM), 1),
            mode,
            mode_label: modeDisplay(mode),
            color: modeColor(mode),
            start_lat: sCoords[0],
            start_lng: sCoords[1],
            end_lat: eCoords[0],
            end_lng: eCoords[1],
            parking,
            path: [],
          });
        }
      }
    }

    for (const sig of data.rawSignals || []) {
      if (!sig || typeof sig !== "object") continue;
      const pos = sig.position;
      if (pos && typeof pos === "object") {
        const coords = parseLatLng(pos);
        const dt = safeParseTime(pos.timestamp);
        if (coords && dt) {
          acc.rawPositions.push({
            ts: dt.epochSec,
            time: dt.iso,
            date: dt.date,
            lat: coords[0],
            lng: coords[1],
            accuracy: pos.accuracyMeters ?? null,
            altitude: pos.altitudeMeters ?? null,
            speed: pos.speedMetersPerSecond ?? null,
            source: pos.source || "UNKNOWN",
          });
        }
      }
    }
  }

  function extractFromTakeoutSemantic(data, acc) {
    acc.formats.add("Google Takeout Semantic History");
    for (const obj of data.timelineObjects || []) {
      if (!obj || typeof obj !== "object") continue;
      if (obj.placeVisit) {
        const pv = obj.placeVisit;
        const loc = pv.location || {};
        const coords = parseLatLng(loc);
        const dur = pv.duration || {};
        const startInfo = safeParseTime(dur.startTimestamp || dur.startTimestampMs);
        const endInfo = safeParseTime(dur.endTimestamp || dur.endTimestampMs) || startInfo;
        if (coords && startInfo) {
          const semRaw = String(loc.semanticType || "").toUpperCase();
          const sem = semRaw.includes("HOME") ? "HOME" : semRaw.includes("WORK") ? "WORK" : "UNKNOWN";
          acc.visits.push({
            id: acc.visits.length,
            start: startInfo.iso,
            end: endInfo.iso,
            start_ts: startInfo.epochSec,
            end_ts: endInfo.epochSec,
            date: startInfo.date,
            hour: startInfo.hour,
            weekday: startInfo.weekday,
            duration_min: roundN(Math.max(0, (endInfo.epochSec - startInfo.epochSec) / 60), 2),
            lat: coords[0],
            lng: coords[1],
            semantic_type: sem,
            place_id: loc.placeId || "",
            name: loc.name || "",
            address: loc.address || "",
          });
        }
      }
      if (obj.activitySegment) {
        const seg = obj.activitySegment;
        const sCoords = parseLatLng(seg.startLocation);
        const eCoords = parseLatLng(seg.endLocation);
        const dur = seg.duration || {};
        const startInfo = safeParseTime(dur.startTimestamp || dur.startTimestampMs);
        const endInfo = safeParseTime(dur.endTimestamp || dur.endTimestampMs) || startInfo;
        if (sCoords && eCoords && startInfo) {
          const mode = normalizeMode(seg.activityType);
          const distM = seg.distance != null ? seg.distance : haversineM(sCoords[0], sCoords[1], eCoords[0], eCoords[1]);
          let path = [];
          for (const wp of seg.waypointPath?.waypoints || []) {
            const c = parseLatLng(wp);
            if (c) path.push([c[0], c[1]]);
          }
          const rawPts = seg.simplifiedRawPath?.points || [];
          if (rawPts.length > path.length) {
            path = [];
            for (const rp of rawPts) {
              const c = parseLatLng(rp);
              if (c) {
                path.push([c[0], c[1]]);
                const pDt = safeParseTime(rp.timestamp || rp.timestampMs) || startInfo;
                acc.pathPoints.push([pDt.epochSec, c[0], c[1], pDt.iso, pDt.date]);
              }
            }
          }
          if (!path.length) path = [[sCoords[0], sCoords[1]], [eCoords[0], eCoords[1]]];
          acc.activities.push({
            id: acc.activities.length,
            start: startInfo.iso,
            end: endInfo.iso,
            start_ts: startInfo.epochSec,
            end_ts: endInfo.epochSec,
            date: startInfo.date,
            hour: startInfo.hour,
            weekday: startInfo.weekday,
            duration_min: roundN(Math.max(0, (endInfo.epochSec - startInfo.epochSec) / 60), 2),
            distance_m: roundN(Number(distM), 1),
            mode,
            mode_label: modeDisplay(mode),
            color: modeColor(mode),
            start_lat: sCoords[0],
            start_lng: sCoords[1],
            end_lat: eCoords[0],
            end_lng: eCoords[1],
            parking: null,
            path,
          });
        }
      }
    }
  }

  function extractFromTakeoutRecords(data, acc) {
    acc.formats.add("Google Takeout Records.json");
    for (const item of data.locations || []) {
      if (!item || typeof item !== "object") continue;
      const coords = parseLatLng(item);
      const dt = safeParseTime(item.timestamp || item.timestampMs);
      if (!coords || !dt) continue;
      acc.rawPositions.push({
        ts: dt.epochSec,
        time: dt.iso,
        date: dt.date,
        lat: coords[0],
        lng: coords[1],
        accuracy: item.accuracy ?? null,
        altitude: item.altitude ?? null,
        speed: item.velocity ?? null,
        source: item.source || "RECORD",
      });
      acc.pathPoints.push([dt.epochSec, coords[0], coords[1], dt.iso, dt.date]);
    }
  }

  function extractFromGeoJSON(data, acc) {
    acc.formats.add("GeoJSON");
    const features = data.type === "FeatureCollection" ? (data.features || []) : [data];
    for (const feat of features) {
      if (!feat || typeof feat !== "object") continue;
      const geom = feat.geometry || {};
      const props = feat.properties || {};
      const coordsRaw = geom.coordinates;
      if (!coordsRaw) continue;
      const startInfo = safeParseTime(props.startTime || props.timestamp || props.time || props.date) || tsFromDate(new Date());
      const endInfo = safeParseTime(props.endTime) || startInfo;

      if (geom.type === "Point" && coordsRaw.length >= 2) {
        const lng = Number(coordsRaw[0]);
        const lat = Number(coordsRaw[1]);
        if (validCoord(lat, lng)) {
          acc.visits.push({
            id: acc.visits.length,
            start: startInfo.iso,
            end: endInfo.iso,
            start_ts: startInfo.epochSec,
            end_ts: endInfo.epochSec,
            date: startInfo.date,
            hour: startInfo.hour,
            weekday: startInfo.weekday,
            duration_min: roundN(Math.max(0, (endInfo.epochSec - startInfo.epochSec) / 60), 2),
            lat,
            lng,
            semantic_type: String(props.semanticType || props.category || "UNKNOWN").toUpperCase(),
            place_id: String(props.placeId || ""),
            name: String(props.name || props.title || ""),
            address: String(props.address || ""),
          });
        }
      } else if (geom.type === "LineString" || geom.type === "MultiLineString") {
        const lines = geom.type === "LineString" ? [coordsRaw] : coordsRaw;
        for (const line of lines) {
          const pts = line
            .filter((c) => c.length >= 2 && validCoord(Number(c[1]), Number(c[0])))
            .map((c) => [Number(c[1]), Number(c[0])]);
          if (pts.length >= 2) {
            let dist = 0;
            for (let i = 0; i < pts.length - 1; i++) dist += haversineM(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
            const mode = normalizeMode(props.mode || props.activityType || "UNKNOWN");
            acc.activities.push({
              id: acc.activities.length,
              start: startInfo.iso,
              end: endInfo.iso,
              start_ts: startInfo.epochSec,
              end_ts: endInfo.epochSec,
              date: startInfo.date,
              hour: startInfo.hour,
              weekday: startInfo.weekday,
              duration_min: roundN(Math.max(0, (endInfo.epochSec - startInfo.epochSec) / 60), 2),
              distance_m: roundN(dist, 1),
              mode,
              mode_label: modeDisplay(mode),
              color: modeColor(mode),
              start_lat: pts[0][0],
              start_lng: pts[0][1],
              end_lat: pts[pts.length - 1][0],
              end_lng: pts[pts.length - 1][1],
              parking: null,
              path: pts,
            });
          }
        }
      }
    }
  }

  function extractFromGenericList(items, acc) {
    acc.formats.add("Generic Location JSON");
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const coords = parseLatLng(item);
      if (!coords) continue;
      const dt = safeParseTime(item.timestamp || item.time || item.startTime || item.date) || tsFromDate(new Date());
      acc.rawPositions.push({
        ts: dt.epochSec,
        time: dt.iso,
        date: dt.date,
        lat: coords[0],
        lng: coords[1],
        accuracy: item.accuracy ?? null,
        altitude: item.altitude ?? null,
        speed: item.speed ?? null,
        source: item.source || item.name || "POINT",
      });
      acc.pathPoints.push([dt.epochSec, coords[0], coords[1], dt.iso, dt.date]);
    }
  }

  function extractFromGPX(xmlStr, acc) {
    acc.formats.add("GPX");
    const doc = new DOMParser().parseFromString(xmlStr, "text/xml");
    for (const wpt of doc.querySelectorAll("wpt")) {
      const lat = parseFloat(wpt.getAttribute("lat"));
      const lng = parseFloat(wpt.getAttribute("lon"));
      if (!validCoord(lat, lng)) continue;
      const nameEl = wpt.querySelector("name");
      const timeEl = wpt.querySelector("time");
      const dt = safeParseTime(timeEl?.textContent) || tsFromDate(new Date());
      acc.visits.push({
        id: acc.visits.length,
        start: dt.iso,
        end: dt.iso,
        start_ts: dt.epochSec,
        end_ts: dt.epochSec,
        date: dt.date,
        hour: dt.hour,
        weekday: dt.weekday,
        duration_min: 0,
        lat,
        lng,
        semantic_type: "WAYPOINT",
        place_id: "",
        name: nameEl?.textContent || "",
        address: "",
      });
    }
    for (const trk of doc.querySelectorAll("trk")) {
      const nameEl = trk.querySelector("name");
      const pts = [];
      const times = [];
      for (const pt of trk.querySelectorAll("trkpt")) {
        const lat = parseFloat(pt.getAttribute("lat"));
        const lng = parseFloat(pt.getAttribute("lon"));
        if (!validCoord(lat, lng)) continue;
        pts.push([lat, lng]);
        const dt = safeParseTime(pt.querySelector("time")?.textContent);
        if (dt) {
          times.push(dt);
          acc.pathPoints.push([dt.epochSec, lat, lng, dt.iso, dt.date]);
        }
      }
      if (pts.length >= 2) {
        const startInfo = times.length ? times.reduce((a, b) => (a.epochSec < b.epochSec ? a : b)) : tsFromDate(new Date());
        const endInfo = times.length ? times.reduce((a, b) => (a.epochSec > b.epochSec ? a : b)) : startInfo;
        let dist = 0;
        for (let i = 0; i < pts.length - 1; i++) dist += haversineM(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        acc.activities.push({
          id: acc.activities.length,
          start: startInfo.iso,
          end: endInfo.iso,
          start_ts: startInfo.epochSec,
          end_ts: endInfo.epochSec,
          date: startInfo.date,
          hour: startInfo.hour,
          weekday: startInfo.weekday,
          duration_min: roundN(Math.max(0, (endInfo.epochSec - startInfo.epochSec) / 60), 2),
          distance_m: roundN(dist, 1),
          mode: "UNKNOWN",
          mode_label: nameEl?.textContent || "GPX Track",
          color: "#38bdf8",
          start_lat: pts[0][0],
          start_lng: pts[0][1],
          end_lat: pts[pts.length - 1][0],
          end_lng: pts[pts.length - 1][1],
          parking: null,
          path: pts,
        });
      }
    }
  }

  async function ingestFile(name, arrayBuf, acc) {
    const lower = name.toLowerCase();
    if (lower.endsWith(".zip")) {
      if (typeof JSZip === "undefined") throw new Error("JSZip library unavailable for .zip extraction");
      const zip = await JSZip.loadAsync(arrayBuf);
      const entries = Object.values(zip.files).filter((f) => !f.dir && /\.(json|geojson|gpx)$/i.test(f.name));
      for (const entry of entries) {
        const text = await entry.async("string");
        ingestText(entry.name, text, acc);
      }
      return;
    }
    const text = new TextDecoder("utf-8").decode(arrayBuf);
    ingestText(name, text, acc);
  }

  function ingestText(name, text, acc) {
    const lower = name.toLowerCase();
    const trimmed = text.trimStart();
    if (lower.endsWith(".gpx") || trimmed.startsWith("<?xml") || trimmed.startsWith("<gpx")) {
      extractFromGPX(text, acc);
      return;
    }
    const data = JSON.parse(text);
    if (data && typeof data === "object" && !Array.isArray(data)) {
      if (data.semanticSegments || data.rawSignals || data.userLocationProfile) {
        extractFromOnDevice(data, acc);
      } else if (data.timelineObjects) {
        extractFromTakeoutSemantic(data, acc);
      } else if (data.locations) {
        extractFromTakeoutRecords(data, acc);
      } else if (data.type === "FeatureCollection" || data.type === "Feature") {
        extractFromGeoJSON(data, acc);
      } else {
        for (const v of Object.values(data)) {
          if (Array.isArray(v) && v.length && typeof v[0] === "object") extractFromGenericList(v, acc);
        }
      }
    } else if (Array.isArray(data)) {
      extractFromGenericList(data, acc);
    }
  }

  function synthesizeRecordsIntoSegments(acc) {
    if (acc.visits.length || acc.activities.length || !acc.rawPositions.length) return;
    const pts = [...acc.rawPositions].sort((a, b) => a.ts - b.ts);
    let cluster = [pts[0]];
    const flush = (cpts) => {
      const durMin = (cpts[cpts.length - 1].ts - cpts[0].ts) / 60;
      if (durMin < 10 && cpts.length < 3) return;
      const lat = cpts.reduce((s, p) => s + p.lat, 0) / cpts.length;
      const lng = cpts.reduce((s, p) => s + p.lng, 0) / cpts.length;
      const dt0 = tsFromDate(new Date(cpts[0].ts * 1000));
      const dt1 = tsFromDate(new Date(cpts[cpts.length - 1].ts * 1000));
      acc.visits.push({
        id: acc.visits.length,
        start: dt0.iso,
        end: dt1.iso,
        start_ts: cpts[0].ts,
        end_ts: cpts[cpts.length - 1].ts,
        date: dt0.date,
        hour: dt0.hour,
        weekday: dt0.weekday,
        duration_min: roundN(durMin, 2),
        lat,
        lng,
        semantic_type: "UNKNOWN",
        place_id: "",
        name: "",
        address: "",
      });
    };

    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const anchor = cluster[0];
      if (haversineM(anchor.lat, anchor.lng, p.lat, p.lng) <= 120 && p.ts - cluster[cluster.length - 1].ts <= 7200) {
        cluster.push(p);
      } else {
        flush(cluster);
        cluster = [p];
      }
    }
    flush(cluster);

    for (let i = 0; i < acc.visits.length - 1; i++) {
      const v1 = acc.visits[i];
      const v2 = acc.visits[i + 1];
      if (v2.start_ts > v1.end_ts) {
        const dist = haversineM(v1.lat, v1.lng, v2.lat, v2.lng);
        if (dist >= 150) {
          const dt = safeParseTime(v1.end);
          acc.activities.push({
            id: acc.activities.length,
            start: v1.end,
            end: v2.start,
            start_ts: v1.end_ts,
            end_ts: v2.start_ts,
            date: v1.date,
            hour: dt ? dt.hour : 0,
            weekday: dt ? dt.weekday : 0,
            duration_min: roundN((v2.start_ts - v1.end_ts) / 60, 2),
            distance_m: roundN(dist, 1),
            mode: "UNKNOWN",
            mode_label: "Trip",
            color: "#38bdf8",
            start_lat: v1.lat,
            start_lng: v1.lng,
            end_lat: v2.lat,
            end_lng: v2.lng,
            parking: null,
            path: [],
          });
        }
      }
    }
  }

  function bisectLeft(arr, x) {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function bisectRight(arr, x) {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] <= x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function attachPathsToActivities(activities, pathPoints) {
    if (!activities.length) return;
    pathPoints.sort((a, b) => a[0] - b[0]);
    const tsIndex = pathPoints.map((p) => p[0]);

    for (const act of activities) {
      if (act.path && act.path.length) continue;
      const i0 = bisectLeft(tsIndex, act.start_ts - 30);
      const i1 = bisectRight(tsIndex, act.end_ts + 30);
      const pts = [[roundN(act.start_lat, 6), roundN(act.start_lng, 6)]];
      for (let i = i0; i < i1; i++) {
        const plat = pathPoints[i][1];
        const plng = pathPoints[i][2];
        const last = pts[pts.length - 1];
        if (haversineM(last[0], last[1], plat, plng) > 4.0) {
          pts.push([roundN(plat, 6), roundN(plng, 6)]);
        }
      }
      const endPt = [roundN(act.end_lat, 6), roundN(act.end_lng, 6)];
      const last = pts[pts.length - 1];
      if (haversineM(last[0], last[1], endPt[0], endPt[1]) > 4.0) pts.push(endPt);
      act.path = pts;

      if (pts.length >= 2) {
        let pDist = 0;
        for (let k = 0; k < pts.length - 1; k++) pDist += haversineM(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
        if (act.distance_m < 20 && pDist > 50) act.distance_m = roundN(pDist, 1);
      }
    }
  }

  function clusterPlaces(visits) {
    const clusters = [];
    const pidMap = new Map();
    const grid = new Map();

    for (const v of visits) {
      const { lat, lng } = v;
      const pid = v.place_id || "";
      let matched = null;

      if (pid && pidMap.has(pid)) {
        const candIdx = pidMap.get(pid);
        const c = clusters[candIdx];
        if (haversineM(lat, lng, c.lat, c.lng) <= 350) matched = candIdx;
      }

      if (matched === null) {
        const gx = Math.round(lat * 1000);
        const gy = Math.round(lng * 1000);
        let bestDist = 110;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const list = grid.get(`${gx + dx},${gy + dy}`);
            if (!list) continue;
            for (const cIdx of list) {
              const d = haversineM(lat, lng, clusters[cIdx].lat, clusters[cIdx].lng);
              if (d < bestDist) {
                bestDist = d;
                matched = cIdx;
              }
            }
          }
        }
      }

      if (matched === null) {
        const idx = clusters.length;
        const semCounts = new Map([[v.semantic_type, 1]]);
        clusters.push({
          cluster_id: idx,
          lat,
          lng,
          latSum: lat,
          lngSum: lng,
          visit_count: 1,
          total_minutes: v.duration_min,
          first_visit: v.start,
          last_visit: v.end,
          semCounts,
          names: v.name ? new Map([[v.name, 1]]) : new Map(),
          addresses: v.address ? new Map([[v.address, 1]]) : new Map(),
        });
        const gx = Math.round(lat * 1000);
        const gy = Math.round(lng * 1000);
        const key = `${gx},${gy}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(idx);
        if (pid) pidMap.set(pid, idx);
        v.cluster_id = idx;
      } else {
        const c = clusters[matched];
        c.visit_count += 1;
        c.latSum += lat;
        c.lngSum += lng;
        c.lat = c.latSum / c.visit_count;
        c.lng = c.lngSum / c.visit_count;
        c.total_minutes += v.duration_min;
        if (v.start < c.first_visit) c.first_visit = v.start;
        if (v.end > c.last_visit) c.last_visit = v.end;
        c.semCounts.set(v.semantic_type, (c.semCounts.get(v.semantic_type) || 0) + 1);
        if (pid && !pidMap.has(pid)) pidMap.set(pid, matched);
        if (v.name) c.names.set(v.name, (c.names.get(v.name) || 0) + 1);
        if (v.address) c.addresses.set(v.address, (c.addresses.get(v.address) || 0) + 1);
        v.cluster_id = matched;
      }
    }

    let homeCoords = null;
    let bestHomeMins = -1;
    const topKey = (map) => {
      let bestK = "", bestV = -1;
      for (const [k, val] of map.entries()) if (val > bestV) { bestK = k; bestV = val; }
      return bestK;
    };

    const formatted = clusters.map((c) => {
      const sc = c.semCounts;
      let sem = "UNKNOWN";
      if ((sc.get("HOME") || 0) > 0) sem = "HOME";
      else if ((sc.get("WORK") || 0) > 0) sem = "WORK";
      else if ((sc.get("INFERRED_WORK") || 0) > 0) sem = "INFERRED_WORK";
      else if ((sc.get("ALIASED_LOCATION") || 0) > 0) sem = "ALIASED_LOCATION";
      else sem = topKey(sc) || "UNKNOWN";

      const expName = topKey(c.names);
      const expAddr = topKey(c.addresses);
      let label = `Place #${c.cluster_id + 1}`;
      if (expName) label = expName;
      else if (sem === "HOME") label = "Home";
      else if (sem === "WORK" || sem === "INFERRED_WORK") label = "Work";
      else if (sem === "SEARCHED_ADDRESS") label = "Searched Place";
      else if (sem === "ALIASED_LOCATION") label = "Saved Place";

      if (sem === "HOME" && c.total_minutes > bestHomeMins) {
        bestHomeMins = c.total_minutes;
        homeCoords = [c.lat, c.lng];
      }

      return {
        cluster_id: c.cluster_id,
        lat: roundN(c.lat, 6),
        lng: roundN(c.lng, 6),
        label,
        base_label: label,
        semantic_type: sem,
        address: expAddr,
        visit_count: c.visit_count,
        total_minutes: roundN(c.total_minutes, 1),
        total_hours: roundN(c.total_minutes / 60, 1),
        avg_minutes: roundN(c.total_minutes / c.visit_count, 1),
        first_visit: c.first_visit,
        last_visit: c.last_visit,
      };
    });

    if (!homeCoords && formatted.length) {
      const topStay = formatted.reduce((a, b) => (a.total_minutes > b.total_minutes ? a : b));
      homeCoords = [topStay.lat, topStay.lng];
    }

    formatted.sort((a, b) => (b.total_minutes - a.total_minutes) || (b.visit_count - a.visit_count));
    return { clusters: formatted, homeCoords };
  }

  function computeStreaks(sortedDates) {
    if (!sortedDates.length) return 0;
    let best = 1, cur = 1;
    let prev = Date.parse(sortedDates[0] + "T00:00:00Z");
    for (let i = 1; i < sortedDates.length; i++) {
      const curMs = Date.parse(sortedDates[i] + "T00:00:00Z");
      const diff = Math.round((curMs - prev) / 86400000);
      if (diff === 1) {
        cur++;
        if (cur > best) best = cur;
      } else if (diff > 1) {
        cur = 1;
      }
      prev = curMs;
    }
    return best;
  }

  function coordKey(lat, lng) {
    return `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
  }

  function loadJsonLS(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "{}") || {};
    } catch {
      return {};
    }
  }

  function saveJsonLS(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj));
    } catch {}
  }

  function applyLocalCaches(ds) {
    const geo = loadJsonLS(GEOCACHE_KEY);
    const labels = loadJsonLS(LABELS_KEY);
    const clusterNames = new Map();

    for (const c of ds.clusters) {
      const k = coordKey(c.lat, c.lng);
      c.label = c.base_label;
      if (geo[k] && geo[k].name) {
        c.resolved_name = geo[k].name;
        c.resolved_address = geo[k].display_name || "";
        if (c.label.startsWith("Place #")) c.label = geo[k].name;
      }
      if (labels[k]) {
        c.custom_label = labels[k];
        c.label = labels[k];
      }
      clusterNames.set(c.cluster_id, c.label);
    }

    for (const tr of ds.overview.top_routes || []) {
      if (clusterNames.has(tr.from_id)) tr.from_label = clusterNames.get(tr.from_id);
      if (clusterNames.has(tr.to_id)) tr.to_label = clusterNames.get(tr.to_id);
    }
  }

  async function parseUploadedFiles(fileList) {
    const t0 = performance.now();
    const acc = {
      formats: new Set(),
      visits: [],
      activities: [],
      pathPoints: [],
      rawPositions: [],
    };
    const names = [];
    for (const f of fileList) {
      names.push(f.name);
      const buf = await f.arrayBuffer();
      await ingestFile(f.name, buf, acc);
    }

    synthesizeRecordsIntoSegments(acc);

    if (!acc.visits.length && !acc.activities.length && !acc.rawPositions.length && !acc.pathPoints.length) {
      throw new Error("No valid coordinates or timeline segments were found in the selected file(s).");
    }

    acc.visits.sort((a, b) => a.start_ts - b.start_ts);
    acc.activities.sort((a, b) => a.start_ts - b.start_ts);
    acc.rawPositions.sort((a, b) => a.ts - b.ts);
    acc.visits.forEach((v, i) => (v.id = i));
    acc.activities.forEach((a, i) => (a.id = i));

    attachPathsToActivities(acc.activities, acc.pathPoints);

    const { clusters, homeCoords } = clusterPlaces(acc.visits);
    const clusterById = new Map();
    for (const c of clusters) {
      c.distance_from_home_km = homeCoords ? roundN(haversineM(homeCoords[0], homeCoords[1], c.lat, c.lng) / 1000, 2) : null;
      clusterById.set(c.cluster_id, c);
    }
    for (const v of acc.visits) {
      const c = clusterById.get(v.cluster_id);
      if (c) v.label = c.label;
    }

    // Top O-D routes
    const odMap = new Map();
    for (let i = 0; i < acc.visits.length - 1; i++) {
      const v1 = acc.visits[i], v2 = acc.visits[i + 1];
      if (v1.cluster_id == null || v2.cluster_id == null || v1.cluster_id === v2.cluster_id) continue;
      const gapHrs = (v2.start_ts - v1.end_ts) / 3600;
      if (gapHrs < 0 || gapHrs > 12) continue;
      const key = `${v1.cluster_id}->${v2.cluster_id}`;
      if (!odMap.has(key)) {
        odMap.set(key, {
          from_id: v1.cluster_id,
          to_id: v2.cluster_id,
          count: 0,
          distance_km: roundN(haversineM(v1.lat, v1.lng, v2.lat, v2.lng) / 1000, 2),
          total_gap_min: 0,
        });
      }
      const entry = odMap.get(key);
      entry.count += 1;
      entry.total_gap_min += gapHrs * 60;
    }
    const topRoutes = Array.from(odMap.values()).sort((a, b) => b.count - a.count).slice(0, 15);
    for (const tr of topRoutes) {
      const cf = clusterById.get(tr.from_id) || {};
      const ct = clusterById.get(tr.to_id) || {};
      tr.from_label = cf.label || "Place";
      tr.to_label = ct.label || "Place";
      tr.avg_min = roundN(tr.total_gap_min / Math.max(1, tr.count), 1);
    }

    const pathsByDate = {};
    for (const [ts, lat, lng, iso, dateStr] of acc.pathPoints) {
      if (!pathsByDate[dateStr]) pathsByDate[dateStr] = [];
      pathsByDate[dateStr].push({ ts, time: iso, lat: roundN(lat, 6), lng: roundN(lng, 6) });
    }
    const rawByDate = {};
    for (const r of acc.rawPositions) {
      if (!rawByDate[r.date]) rawByDate[r.date] = [];
      rawByDate[r.date].push(r);
    }

    const activeDatesSet = new Set();
    const monthlyStats = {};
    const dailyStats = {};
    const modeStats = {};
    const heatmapMatrix = Array.from({ length: 7 }, () => Array(24).fill(0));
    let totalDistanceM = 0, totalTravelMin = 0, totalStayMin = 0;
    let longestTrip = null, longestDurTrip = null, furthestPoint = null;

    for (const a of acc.activities) {
      const d = a.date, m = d.slice(0, 7);
      activeDatesSet.add(d);
      totalDistanceM += a.distance_m;
      totalTravelMin += a.duration_min;

      if (!modeStats[a.mode]) modeStats[a.mode] = { count: 0, distance_m: 0, duration_min: 0 };
      modeStats[a.mode].count += 1;
      modeStats[a.mode].distance_m += a.distance_m;
      modeStats[a.mode].duration_min += a.duration_min;

      if (!monthlyStats[m]) monthlyStats[m] = { distance_km: 0, trips: 0, visits: 0, travel_min: 0 };
      monthlyStats[m].distance_km += a.distance_m / 1000;
      monthlyStats[m].trips += 1;
      monthlyStats[m].travel_min += a.duration_min;

      if (!dailyStats[d]) dailyStats[d] = { distance_km: 0, trips: 0, visits: 0, travel_min: 0, stay_min: 0 };
      dailyStats[d].distance_km += a.distance_m / 1000;
      dailyStats[d].trips += 1;
      dailyStats[d].travel_min += a.duration_min;

      if (a.weekday >= 0 && a.weekday < 7 && a.hour >= 0 && a.hour < 24) heatmapMatrix[a.weekday][a.hour] += 1;

      if (!longestTrip || a.distance_m > longestTrip.distance_m) longestTrip = a;
      if (!longestDurTrip || a.duration_min > longestDurTrip.duration_min) longestDurTrip = a;

      if (homeCoords) {
        for (const [plat, plng] of [[a.start_lat, a.start_lng], [a.end_lat, a.end_lng]]) {
          const dfh = haversineM(homeCoords[0], homeCoords[1], plat, plng);
          if (!furthestPoint || dfh > furthestPoint.distance_m) {
            furthestPoint = { distance_m: dfh, distance_km: roundN(dfh / 1000, 2), lat: roundN(plat, 6), lng: roundN(plng, 6), date: d, label: a.mode_label };
          }
        }
      }
    }

    let longestStay = null;
    for (const v of acc.visits) {
      const d = v.date, m = d.slice(0, 7);
      activeDatesSet.add(d);
      totalStayMin += v.duration_min;
      if (!monthlyStats[m]) monthlyStats[m] = { distance_km: 0, trips: 0, visits: 0, travel_min: 0 };
      monthlyStats[m].visits += 1;
      if (!dailyStats[d]) dailyStats[d] = { distance_km: 0, trips: 0, visits: 0, travel_min: 0, stay_min: 0 };
      dailyStats[d].visits += 1;
      dailyStats[d].stay_min += v.duration_min;

      if (!longestStay || v.duration_min > longestStay.duration_min) longestStay = v;
      if (homeCoords) {
        const dfh = haversineM(homeCoords[0], homeCoords[1], v.lat, v.lng);
        if (!furthestPoint || dfh > furthestPoint.distance_m) {
          furthestPoint = { distance_m: dfh, distance_km: roundN(dfh / 1000, 2), lat: roundN(v.lat, 6), lng: roundN(v.lng, 6), date: d, label: v.label || "Visit" };
        }
      }
    }

    for (const r of acc.rawPositions) activeDatesSet.add(r.date);
    for (const d of Object.keys(pathsByDate)) activeDatesSet.add(d);

    const sortedDates = Array.from(activeDatesSet).sort();
    let busiestDay = null;
    for (const [dStr, val] of Object.entries(dailyStats)) {
      if (!busiestDay || val.distance_km > busiestDay.distance_km) {
        busiestDay = { date: dStr, distance_km: roundN(val.distance_km, 2), trips: val.trips, visits: val.visits };
      }
    }

    const modesBreakdown = Object.entries(modeStats).map(([mode, st]) => {
      const distKm = st.distance_m / 1000;
      const hrs = st.duration_min / 60;
      return {
        mode,
        label: modeDisplay(mode),
        color: modeColor(mode),
        count: st.count,
        distance_km: roundN(distKm, 2),
        hours: roundN(hrs, 2),
        avg_kmh: roundN(hrs > 0.05 ? distKm / hrs : 0, 1),
        pct_distance: roundN(totalDistanceM > 0 ? (st.distance_m / totalDistanceM) * 100 : 0, 1),
      };
    }).sort((a, b) => b.distance_km - a.distance_km);

    const monthlySeries = Object.keys(monthlyStats).sort().map((m) => ({
      month: m,
      distance_km: roundN(monthlyStats[m].distance_km, 2),
      trips: monthlyStats[m].trips,
      visits: monthlyStats[m].visits,
      travel_hours: roundN(monthlyStats[m].travel_min / 60, 1),
    }));

    const yearlyMap = {};
    for (const mItem of monthlySeries) {
      const y = mItem.month.slice(0, 4);
      if (!yearlyMap[y]) yearlyMap[y] = { distance_km: 0, trips: 0, visits: 0, travel_hours: 0 };
      yearlyMap[y].distance_km += mItem.distance_km;
      yearlyMap[y].trips += mItem.trips;
      yearlyMap[y].visits += mItem.visits;
      yearlyMap[y].travel_hours += mItem.travel_hours;
    }
    const yearlySeries = Object.keys(yearlyMap).sort().map((y) => ({
      year: y,
      distance_km: roundN(yearlyMap[y].distance_km, 2),
      trips: yearlyMap[y].trips,
      visits: yearlyMap[y].visits,
      travel_hours: roundN(yearlyMap[y].travel_hours, 1),
    }));

    let minAlt = null, maxAlt = null;
    for (const r of acc.rawPositions) {
      if (typeof r.altitude === "number") {
        if (minAlt === null || r.altitude < minAlt) minAlt = r.altitude;
        if (maxAlt === null || r.altitude > maxAlt) maxAlt = r.altitude;
      }
    }

    let weekdayKm = 0, weekendKm = 0;
    for (const a of acc.activities) {
      if (a.weekday < 5) weekdayKm += a.distance_m / 1000;
      else weekendKm += a.distance_m / 1000;
    }

    const totalDistKm = roundN(totalDistanceM / 1000, 2);
    const dateMin = sortedDates[0] || null;
    const dateMax = sortedDates[sortedDates.length - 1] || null;
    const spanDays = dateMin && dateMax ? Math.round((Date.parse(dateMax + "T00:00:00Z") - Date.parse(dateMin + "T00:00:00Z")) / 86400000) + 1 : 0;

    let center = [20.5937, 78.9629];
    if (homeCoords) center = homeCoords;
    else if (acc.visits.length) center = [acc.visits[0].lat, acc.visits[0].lng];
    else if (acc.rawPositions.length) center = [acc.rawPositions[0].lat, acc.rawPositions[0].lng];

    const formattedDailyStats = {};
    for (const [d, v] of Object.entries(dailyStats)) {
      formattedDailyStats[d] = {
        distance_km: roundN(v.distance_km, 2),
        trips: v.trips,
        visits: v.visits,
        travel_min: roundN(v.travel_min, 1),
        stay_min: roundN(v.stay_min, 1),
      };
    }

    const ds = {
      id: "client_" + Math.random().toString(36).slice(2, 10),
      source_name: names.join(", "),
      parse_ms: roundN(performance.now() - t0, 1),
      center,
      home_coords: homeCoords,
      date_min: dateMin,
      date_max: dateMax,
      active_dates: sortedDates,
      visits: acc.visits,
      activities: acc.activities,
      clusters,
      clusterById,
      raw_positions: acc.rawPositions,
      paths_by_date: pathsByDate,
      raw_by_date: rawByDate,
      daily_stats: formattedDailyStats,
      overview: {
        formats: Array.from(acc.formats).sort(),
        date_min: dateMin,
        date_max: dateMax,
        span_days: spanDays,
        active_days: sortedDates.length,
        longest_streak_days: computeStreaks(sortedDates),
        total_distance_km: totalDistKm,
        earth_circumference_pct: roundN((totalDistKm / 40075) * 100, 2),
        total_visits: acc.visits.length,
        unique_places: clusters.length,
        total_trips: acc.activities.length,
        total_path_points: acc.pathPoints.length,
        total_raw_signals: acc.rawPositions.length,
        total_travel_hours: roundN(totalTravelMin / 60, 1),
        total_stay_hours: roundN(totalStayMin / 60, 1),
        weekday_km: roundN(weekdayKm, 2),
        weekend_km: roundN(weekendKm, 2),
        modes: modesBreakdown,
        monthly: monthlySeries,
        yearly: yearlySeries,
        heatmap_matrix: heatmapMatrix,
        top_places: clusters.slice(0, 50),
        top_routes: topRoutes,
        records: {
          longest_trip: longestTrip ? { distance_km: roundN(longestTrip.distance_m / 1000, 2), duration_min: longestTrip.duration_min, mode: longestTrip.mode_label, date: longestTrip.date, id: longestTrip.id } : null,
          longest_duration_trip: longestDurTrip ? { duration_min: longestDurTrip.duration_min, distance_km: roundN(longestDurTrip.distance_m / 1000, 2), mode: longestDurTrip.mode_label, date: longestDurTrip.date } : null,
          furthest_from_home: furthestPoint,
          busiest_day: busiestDay,
          longest_stay: longestStay ? { hours: roundN(longestStay.duration_min / 60, 1), label: longestStay.label || "Visit", date: longestStay.date, lat: longestStay.lat, lng: longestStay.lng } : null,
          altitude: maxAlt !== null ? { min_m: roundN(minAlt, 1), max_m: roundN(maxAlt, 1) } : null,
        },
      },
    };

    applyLocalCaches(ds);
    return ds;
  }

  function getMapData(ds, opts) {
    applyLocalCaches(ds);
    const start = opts.startDate || ds.date_min || "";
    const end = opts.endDate || ds.date_max || "";
    const allowedModes = opts.modes ? new Set(opts.modes.split(",")) : null;
    const inRange = (d) => (!start || d >= start) && (!end || d <= end);

    const clusterAgg = new Map();
    const filteredVisits = [];
    for (const v of ds.visits) {
      if (!inRange(v.date)) continue;
      const cInfo = ds.clusterById.get(v.cluster_id) || {};
      const label = cInfo.label || v.label || "Visit";
      filteredVisits.push({
        id: v.id,
        cluster_id: v.cluster_id,
        lat: v.lat,
        lng: v.lng,
        start: v.start,
        end: v.end,
        date: v.date,
        duration_min: v.duration_min,
        semantic_type: v.semantic_type,
        label,
        address: cInfo.resolved_address || v.address || "",
      });
      if (v.cluster_id != null) {
        if (!clusterAgg.has(v.cluster_id)) {
          clusterAgg.set(v.cluster_id, {
            cluster_id: v.cluster_id,
            lat: cInfo.lat ?? v.lat,
            lng: cInfo.lng ?? v.lng,
            label,
            address: cInfo.resolved_address || cInfo.address || "",
            semantic_type: cInfo.semantic_type || v.semantic_type,
            visit_count: 0,
            total_minutes: 0,
            first_visit: v.start,
            last_visit: v.end,
          });
        }
        const ca = clusterAgg.get(v.cluster_id);
        ca.visit_count += 1;
        ca.total_minutes += v.duration_min;
        if (v.start < ca.first_visit) ca.first_visit = v.start;
        if (v.end > ca.last_visit) ca.last_visit = v.end;
      }
    }

    const filteredActivities = [];
    let fDistM = 0, fTravelMin = 0;
    for (const a of ds.activities) {
      if (!inRange(a.date)) continue;
      if (allowedModes && !allowedModes.has(a.mode)) continue;
      fDistM += a.distance_m;
      fTravelMin += a.duration_min;
      filteredActivities.push(a);
    }

    const placeClusters = Array.from(clusterAgg.values()).sort((a, b) => b.total_minutes - a.total_minutes);
    for (const pc of placeClusters) {
      pc.total_minutes = roundN(pc.total_minutes, 1);
      pc.total_hours = roundN(pc.total_minutes / 60, 1);
    }

    const heatPoints = placeClusters.map((ca) => [ca.lat, ca.lng, roundN(Math.min(1, 0.25 + ca.total_minutes / 600), 3)]);
    let pathHeat = [];
    for (const [dStr, pts] of Object.entries(ds.paths_by_date)) {
      if (inRange(dStr)) {
        for (const p of pts) pathHeat.push([p.lat, p.lng, 0.35]);
      }
    }
    if (pathHeat.length > 10000) {
      const step = Math.max(1, Math.floor(pathHeat.length / 10000));
      pathHeat = pathHeat.filter((_, i) => i % step === 0);
    }
    heatPoints.push(...pathHeat);

    let rawPositions = [];
    if (opts.includeRaw) {
      let rawAll = [];
      for (const [dStr, pts] of Object.entries(ds.raw_by_date)) {
        if (inRange(dStr)) rawAll.push(...pts);
      }
      if (rawAll.length > 4000) {
        const step = Math.max(1, Math.floor(rawAll.length / 4000));
        rawAll = rawAll.filter((_, i) => i % step === 0);
      }
      rawPositions = rawAll;
    }

    return {
      place_clusters: placeClusters,
      visits: filteredVisits.slice(-2500),
      activities: filteredActivities,
      heat_points: heatPoints,
      raw_positions: rawPositions,
      stats: {
        distance_km: roundN(fDistM / 1000, 2),
        travel_hours: roundN(fTravelMin / 60, 1),
        trips_count: filteredActivities.length,
        visits_count: filteredVisits.length,
        unique_places: placeClusters.length,
      },
    };
  }

  function getDayStory(ds, dateStr) {
    applyLocalCaches(ds);
    const events = [];
    for (const v of ds.visits) {
      if (v.date === dateStr) {
        const cInfo = ds.clusterById.get(v.cluster_id) || {};
        events.push({
          kind: "visit",
          id: v.id,
          cluster_id: v.cluster_id,
          start: v.start,
          end: v.end,
          start_ts: v.start_ts,
          duration_min: v.duration_min,
          lat: v.lat,
          lng: v.lng,
          semantic_type: v.semantic_type,
          label: cInfo.label || v.label || "Place",
          address: cInfo.resolved_address || v.address || "",
        });
      }
    }
    for (const a of ds.activities) {
      if (a.date === dateStr) events.push({ kind: "activity", ...a });
    }
    events.sort((a, b) => a.start_ts - b.start_ts);
    return {
      date: dateStr,
      summary: ds.daily_stats[dateStr] || { distance_km: 0, trips: 0, visits: 0, travel_min: 0, stay_min: 0 },
      events,
      path_points: ds.paths_by_date[dateStr] || [],
      raw_positions: ds.raw_by_date[dateStr] || [],
    };
  }

  function getPlacesSearch(ds, q, type) {
    applyLocalCaches(ds);
    const query = (q || "").trim().toLowerCase();
    const sem = (type || "").trim().toUpperCase();
    const res = [];
    for (const c of ds.clusters) {
      if (sem && sem !== "ALL" && c.semantic_type !== sem) continue;
      if (query) {
        const hay = `${c.label || ""} ${c.resolved_address || ""} ${c.address || ""} ${c.semantic_type || ""}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }
      res.push(c);
    }
    return { places: res.slice(0, 120), total: res.length };
  }

  function getPlaceVisits(ds, clusterId) {
    applyLocalCaches(ds);
    const place = ds.clusterById.get(clusterId);
    if (!place) return null;
    const visits = ds.visits
      .filter((v) => v.cluster_id === clusterId)
      .map((v) => ({ id: v.id, date: v.date, start: v.start, end: v.end, duration_min: v.duration_min, semantic_type: v.semantic_type }))
      .sort((a, b) => (b.start > a.start ? 1 : -1));
    const uniqueDates = Array.from(new Set(visits.map((v) => v.date))).sort().reverse();
    return { place, visits, unique_dates: uniqueDates };
  }

  function buildExportBlob(ds, format, startDate, endDate) {
    applyLocalCaches(ds);
    const inRange = (d) => (!startDate || d >= startDate) && (!endDate || d <= endDate);
    if (format === "csv") {
      const rows = [["kind", "date", "start", "end", "duration_min", "distance_km", "mode_or_type", "label", "lat", "lng"].join(",")];
      const csvEsc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      for (const v of ds.visits) {
        if (inRange(v.date)) rows.push(["visit", v.date, v.start, v.end, v.duration_min, "", v.semantic_type, csvEsc(v.label || ""), v.lat, v.lng].join(","));
      }
      for (const a of ds.activities) {
        if (inRange(a.date)) rows.push(["trip", a.date, a.start, a.end, a.duration_min, roundN(a.distance_m / 1000, 3), csvEsc(a.mode_label), "", a.start_lat, a.start_lng].join(","));
      }
      return { blob: new Blob([rows.join("\n")], { type: "text/csv" }), filename: `timeline_export_${startDate || "all"}.csv` };
    }
    const features = [];
    for (const v of ds.visits) {
      if (inRange(v.date)) {
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [v.lng, v.lat] },
          properties: { kind: "visit", label: v.label || "Visit", semanticType: v.semantic_type, startTime: v.start, endTime: v.end, durationMin: v.duration_min },
        });
      }
    }
    for (const a of ds.activities) {
      if (inRange(a.date) && a.path && a.path.length >= 2) {
        features.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: a.path.map((p) => [p[1], p[0]]) },
          properties: { kind: "trip", mode: a.mode_label, startTime: a.start, endTime: a.end, durationMin: a.duration_min, distanceMeters: a.distance_m },
        });
      }
    }
    return {
      blob: new Blob([JSON.stringify({ type: "FeatureCollection", features }, null, 2)], { type: "application/geo+json" }),
      filename: `timeline_export_${startDate || "all"}.geojson`,
    };
  }

  function savePlaceLabel(lat, lng, label) {
    const labels = loadJsonLS(LABELS_KEY);
    const k = coordKey(lat, lng);
    if (label) labels[k] = label.slice(0, 80);
    else delete labels[k];
    saveJsonLS(LABELS_KEY, labels);
  }

  function saveGeocodeResults(results) {
    const geo = loadJsonLS(GEOCACHE_KEY);
    for (const r of results || []) {
      if (r.name) geo[coordKey(r.lat, r.lng)] = { name: r.name, display_name: r.display_name || r.name };
    }
    saveJsonLS(GEOCACHE_KEY, geo);
  }

  return {
    parseUploadedFiles,
    applyLocalCaches,
    getMapData,
    getDayStory,
    getPlacesSearch,
    getPlaceVisits,
    buildExportBlob,
    savePlaceLabel,
    saveGeocodeResults,
  };
})();
