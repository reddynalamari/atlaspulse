(() => {
  "use strict";

  // 100% Free, API-keyless map tile providers (no CartoDB API key watermarks)
  const BASEMAPS = {
    streets: {
      layers: [
        {
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
          attr: "Tiles &copy; Esri",
          maxZoom: 19,
        },
      ],
    },
    minimal: {
      layers: [
        {
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
          attr: "Tiles &copy; Esri",
          maxZoom: 16,
        },
        {
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
          attr: "",
          maxZoom: 16,
        },
      ],
    },
    osm: {
      layers: [
        {
          url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          attr: "&copy; OpenStreetMap contributors",
          maxZoom: 19,
        },
      ],
    },
    dark: {
      layers: [
        {
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
          attr: "Tiles &copy; Esri",
          maxZoom: 16,
        },
        {
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
          attr: "",
          maxZoom: 16,
        },
      ],
    },
    satellite: {
      layers: [
        {
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          attr: "Tiles &copy; Esri",
          maxZoom: 19,
        },
        {
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
          attr: "",
          maxZoom: 19,
        },
      ],
    },
    terrain: {
      layers: [
        {
          url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
          attr: "&copy; OpenTopoMap",
          maxZoom: 17,
        },
      ],
    },
  };

  // Crisp inline SVG icons (zero emojis)
  const SVG = {
    pin: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>',
    home: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/></svg>',
    work: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>',
    route: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>',
    arrowRight: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    left: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
    right: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  };

  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const state = {
    datasetId: null,
    clientDataset: null,
    overview: null,
    activeDates: [],
    activeDateSet: new Set(),
    dailyStats: {},
    dateMin: "",
    dateMax: "",
    dateMode: "range", // 'range' | 'day'
    selectedSingleDate: "",
    mapCalMonth: "",
    insCalMonth: "",
    dailyCalMonth: "",
    trendGrain: "monthly",
    placesFilterType: "ALL",
    selectedModes: new Set(),
    allModes: [],
    currentView: "map",
    basemapKey: "streets",
    mainMap: null,
    dailyMap: null,
    baseGroupMain: null,
    baseGroupDaily: null,
    layers: {
      routes: null,
      places: null,
      heatmap: null,
      parking: null,
      raw: null,
    },
    dailyLayers: null,
    charts: {
      modeDonut: null,
      monthly: null,
    },
    replay: {
      target: "main", // 'main' | 'daily'
      timer: null,
      frames: [],
      index: 0,
      playing: false,
      date: "",
      marker: null,
      polyline: null,
      activePolyline: null,
      stopMarkers: null,
      dayData: null,
    },
    walkPrefs: {
      camera: localStorage.getItem("atlaspulse_walk_cam") || "follow",
      trail: localStorage.getItem("atlaspulse_walk_trail") || "progressive",
    },
    dailyBounds: null,
    renameTarget: null,
  };

  const $ = (id) => document.getElementById(id);

  function fmtNum(n, dec = 0) {
    if (n === null || n === undefined || Number.isNaN(n)) return "—";
    return Number(n).toLocaleString(undefined, {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
    });
  }

  function fmtDuration(mins) {
    if (!mins && mins !== 0) return "—";
    if (mins < 60) return `${Math.round(mins)}m`;
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  function fmtTimeShort(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function fmtPrettyDate(dateStr) {
    if (!dateStr) return "—";
    const [y, m, d] = dateStr.split("-").map(Number);
    if (!y || !m || !d) return dateStr;
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(t._tid);
    t._tid = setTimeout(() => t.classList.remove("on"), 2600);
  }

  function haversineKm(a, b) {
    const R = 6371;
    const dLat = ((b[0] - a[0]) * Math.PI) / 180;
    const dLon = ((b[1] - a[1]) * Math.PI) / 180;
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  // Theme management (Apple Light / Dark)
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("atlaspulse_theme", theme);
    $("themeIconSun").classList.toggle("hidden", theme === "light");
    $("themeIconMoon").classList.toggle("hidden", theme === "dark");
    if (state.overview) {
      renderMonthlyChart();
    }
  }

  function initTheme() {
    const saved = localStorage.getItem("atlaspulse_theme") || "light";
    applyTheme(saved);
  }

  // Upload & Ingestion
  function showUploadModal(canClose) {
    $("uploadOverlay").classList.remove("hidden");
    $("closeUploadBtn").classList.toggle("hidden", !canClose);
    $("uploadError").classList.add("hidden");
  }

  function hideUploadModal() {
    $("uploadOverlay").classList.add("hidden");
  }

  function setUploading(active, text = "Analyzing segments, routes, and places...") {
    $("uploadStatus").classList.toggle("hidden", !active);
    $("uploadStatusText").textContent = text;
    if (active) $("uploadError").classList.add("hidden");
  }

  function showUploadError(msg) {
    setUploading(false);
    $("uploadError").textContent = msg;
    $("uploadError").classList.remove("hidden");
  }

  async function uploadFiles(fileList) {
    if (!fileList || !fileList.length) return;
    setUploading(true, `Analyzing ${fileList.length} file(s) locally in your browser...`);
    try {
      if (window.AtlasClientEngine) {
        const ds = await window.AtlasClientEngine.parseUploadedFiles(fileList);
        onDatasetLoaded({
          dataset_id: ds.id,
          source_name: ds.source_name,
          parse_ms: ds.parse_ms,
          center: ds.center,
          home_coords: ds.home_coords,
          date_min: ds.date_min,
          date_max: ds.date_max,
          active_dates: ds.active_dates,
          daily_stats: ds.daily_stats,
          overview: ds.overview,
        }, ds);
        return;
      }
      const fd = new FormData();
      for (const f of fileList) fd.append("files", f);
      const resp = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "Upload failed");
      onDatasetLoaded(data, null);
    } catch (err) {
      console.error("Upload error:", err);
      showUploadError(err.message);
      showToast("Error: " + err.message);
    }
  }

  async function loadLocalFile(filename) {
    setUploading(true, `Loading ${filename}...`);
    try {
      const resp = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ load_local: true, filename }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "Failed to load file");
      onDatasetLoaded(data, null);
    } catch (err) {
      console.error("Load local file error:", err);
      showUploadError(err.message);
      showToast("Error: " + err.message);
    }
  }

  function onDatasetLoaded(data, clientDs = null) {
    setUploading(false);
    hideUploadModal();

    state.datasetId = data.dataset_id;
    state.clientDataset = clientDs;
    state.overview = data.overview;
    state.activeDates = data.active_dates || [];
    state.activeDateSet = new Set(state.activeDates);
    state.dailyStats = data.daily_stats || {};
    state.dateMin = data.date_min || "";
    state.dateMax = data.date_max || "";
    state.selectedSingleDate = state.activeDates.length ? state.activeDates[state.activeDates.length - 1] : state.dateMax;
    const initMonth = (state.selectedSingleDate || "2026-01-01").slice(0, 7);
    state.mapCalMonth = initMonth;
    state.insCalMonth = initMonth;
    state.dailyCalMonth = initMonth;

    const modes = (data.overview.modes || []).map((m) => m.mode);
    state.allModes = modes;
    state.selectedModes = new Set(modes);

    $("mainNav").classList.remove("hidden");
    $("mobileNav").classList.remove("hidden");
    $("appMain").classList.remove("hidden");
    $("datasetBadge").classList.remove("hidden");
    $("exportWrap").classList.remove("hidden");
    $("badgeSourceName").textContent = data.source_name;
    $("badgeDateRange").textContent = `${state.dateMin} to ${state.dateMax}`;

    $("filterStartDate").value = state.dateMin;
    $("filterEndDate").value = state.dateMax;
    $("filterStartDate").min = state.dateMin;
    $("filterStartDate").max = state.dateMax;
    $("filterEndDate").min = state.dateMin;
    $("filterEndDate").max = state.dateMax;

    $("mapSingleDateInput").min = state.dateMin;
    $("mapSingleDateInput").max = state.dateMax;
    $("mapSingleDateInput").value = state.selectedSingleDate;

    initMapsIfNeeded(data.center);
    buildModeFilterPills();
    renderMapCalendar();
    renderInsights();
    loadPlacesDirectory();
    initDailyView();
    refreshMapData(true);
    showToast(`Loaded ${data.source_name} in ${data.parse_ms} ms`);
  }

  // Maps & Basemap Layers
  function initMapsIfNeeded(center) {
    const startCenter = center && center.length === 2 ? center : [20.5937, 78.9629];

    if (!state.mainMap) {
      state.mainMap = L.map("mainMap", { zoomControl: false, preferCanvas: true, maxZoom: 19 }).setView(startCenter, 12);
      L.control.zoom({ position: "topright" }).addTo(state.mainMap);
      state.baseGroupMain = L.layerGroup().addTo(state.mainMap);
    } else {
      state.mainMap.setView(startCenter, 12);
    }

    if (!state.dailyMap) {
      state.dailyMap = L.map("dailyMap", { zoomControl: false, preferCanvas: true, maxZoom: 19 }).setView(startCenter, 12);
      L.control.zoom({ position: "topright" }).addTo(state.dailyMap);
      state.baseGroupDaily = L.layerGroup().addTo(state.dailyMap);
    } else {
      state.dailyMap.setView(startCenter, 12);
    }

    // Apply tile layers first so map.getMaxZoom() is always defined before markerClusterGroup
    setBasemap(state.basemapKey);

    if (!state.layers.routes) state.layers.routes = L.layerGroup().addTo(state.mainMap);
    if (!state.layers.places) {
      state.layers.places = (
        typeof L.markerClusterGroup === "function"
          ? L.markerClusterGroup({ maxClusterRadius: 40, spiderfyOnMaxZoom: true, showCoverageOnHover: false })
          : L.layerGroup()
      ).addTo(state.mainMap);
    }
    if (!state.layers.parking) state.layers.parking = L.layerGroup();
    if (!state.layers.raw) state.layers.raw = L.layerGroup();
    if (!state.dailyLayers) state.dailyLayers = L.layerGroup().addTo(state.dailyMap);
  }

  function applyBasemapToGroup(group, key) {
    if (!group) return;
    group.clearLayers();
    const def = BASEMAPS[key] || BASEMAPS.streets;
    for (const lyr of def.layers) {
      L.tileLayer(lyr.url, { attribution: lyr.attr, maxZoom: lyr.maxZoom }).addTo(group);
    }
  }

  function setBasemap(key) {
    state.basemapKey = key;
    applyBasemapToGroup(state.baseGroupMain, key);
    applyBasemapToGroup(state.baseGroupDaily, key);
    document.querySelectorAll(".basemap-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.layer === key);
    });
  }

  // Reusable Apple-style Month Calendar Grid
  function stepMonthStr(ym, delta) {
    const [y, m] = ym.split("-").map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
  }

  function renderMonthCalendar(container, ym, selectedDate, opts) {
    const [year, month] = ym.split("-").map(Number);
    const firstDow = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const title = `${MON[month - 1]} ${year}`;

    let maxKm = 1;
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${ym}-${String(d).padStart(2, "0")}`;
      const st = state.dailyStats[ds];
      if (st && st.distance_km > maxKm) maxKm = st.distance_km;
    }

    let html = "";
    if (!opts.hideHeader) {
      html += `
        <div class="cal-head-mini">
          <button type="button" class="ibtn sm" data-cal-nav="-1">${SVG.left}</button>
          <span class="num">${title}</span>
          <button type="button" class="ibtn sm" data-cal-nav="1">${SVG.right}</button>
        </div>`;
    }

    html += `<div class="cal">`;
    ["S", "M", "T", "W", "T", "F", "S"].forEach((d) => {
      html += `<div class="h">${d}</div>`;
    });
    for (let i = 0; i < firstDow; i++) {
      html += `<div class="e"></div>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${ym}-${String(d).padStart(2, "0")}`;
      const st = state.dailyStats[ds];
      const hasData = state.activeDateSet.has(ds);
      const km = st ? st.distance_km : 0;
      const alpha = km > 0 ? (0.12 + (km / maxKm) * 0.34).toFixed(2) : 0;
      const bgStyle = km > 0 ? `style="background:rgba(0,113,227,${alpha})"` : "";
      const cls = [
        hasData ? "heat" : "empty-day",
        ds === selectedDate ? "on" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const sub = opts.showKm && km > 0 ? `<small class="num">${km >= 10 ? Math.round(km) : km.toFixed(1)}k</small>` : "";
      html += `<button type="button" class="${cls}" ${bgStyle} data-cal-date="${ds}" title="${ds}: ${km.toFixed(1)} km"><b>${d}</b>${sub}</button>`;
    }
    html += `</div>`;
    container.innerHTML = html;

    container.querySelectorAll("[data-cal-nav]").forEach((b) => {
      b.addEventListener("click", () => opts.onMonthStep(Number(b.dataset.calNav)));
    });
    container.querySelectorAll("[data-cal-date]").forEach((b) => {
      b.addEventListener("click", () => opts.onSelectDate(b.dataset.calDate));
    });
  }

  function renderMapCalendar() {
    if (!state.mapCalMonth) return;
    renderMonthCalendar($("mapCalendarBox"), state.mapCalMonth, state.selectedSingleDate, {
      showKm: false,
      onMonthStep: (delta) => {
        state.mapCalMonth = stepMonthStr(state.mapCalMonth, delta);
        renderMapCalendar();
      },
      onSelectDate: (ds) => {
        state.selectedSingleDate = ds;
        $("mapSingleDateInput").value = ds;
        renderMapCalendar();
        refreshMapData(true);
      },
    });
  }

  function renderInsightsCalendar() {
    if (!state.insCalMonth) return;
    const [y, m] = state.insCalMonth.split("-").map(Number);
    $("insCalMonthLabel").textContent = `${MON[m - 1]} ${y}`;
    renderMonthCalendar($("insightsCalendar"), state.insCalMonth, $("dailyDateInput").value, {
      hideHeader: true,
      showKm: true,
      onMonthStep: () => {},
      onSelectDate: (ds) => {
        window.__openDayStory(ds);
      },
    });
  }

  function renderDailyCalendar() {
    if (!state.dailyCalMonth) return;
    renderMonthCalendar($("dailyCalendarDrawer"), state.dailyCalMonth, $("dailyDateInput").value, {
      showKm: false,
      onMonthStep: (delta) => {
        state.dailyCalMonth = stepMonthStr(state.dailyCalMonth, delta);
        renderDailyCalendar();
      },
      onSelectDate: (ds) => {
        $("dailyDateInput").value = ds;
        $("dailyCalendarDrawer").classList.add("hidden");
        loadDayStory(ds);
      },
    });
  }

  function buildModeFilterPills() {
    const wrap = $("modeFilterPills");
    wrap.innerHTML = "";
    for (const m of state.overview.modes || []) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mode-pill active";
      btn.dataset.mode = m.mode;
      btn.innerHTML = `<span class="mode-dot" style="background:${m.color}"></span>${escapeHtml(m.label)} <span class="muted">(${m.count})</span>`;
      btn.addEventListener("click", () => {
        if (state.selectedModes.has(m.mode)) {
          state.selectedModes.delete(m.mode);
          btn.classList.remove("active");
        } else {
          state.selectedModes.add(m.mode);
          btn.classList.add("active");
        }
        refreshMapData(false);
      });
      wrap.appendChild(btn);
    }
  }

  async function refreshMapData(fitBounds = false) {
    if (!state.datasetId) return;
    const startDate = state.dateMode === "day" ? state.selectedSingleDate : ($("filterStartDate").value || "");
    const endDate = state.dateMode === "day" ? state.selectedSingleDate : ($("filterEndDate").value || "");

    const params = new URLSearchParams({
      start_date: startDate,
      end_date: endDate,
      include_raw: $("layerRaw").checked ? "1" : "0",
      include_paths: "1",
    });
    if (state.selectedModes.size > 0 && state.selectedModes.size < state.allModes.length) {
      params.set("modes", Array.from(state.selectedModes).join(","));
    } else if (state.allModes.length > 0 && state.selectedModes.size === 0) {
      params.set("modes", "__NONE__");
    }

    let data;
    if (state.clientDataset) {
      data = window.AtlasClientEngine.getMapData(state.clientDataset, {
        startDate,
        endDate,
        modes: params.get("modes") || "",
        includeRaw: $("layerRaw").checked,
      });
    } else {
      const resp = await fetch(`/api/dataset/${state.datasetId}/map?${params.toString()}`);
      if (!resp.ok) return;
      data = await resp.json();
    }

    $("mapStatDist").textContent = `${fmtNum(data.stats.distance_km, 1)} km`;
    $("mapStatTrips").textContent = fmtNum(data.stats.trips_count);
    $("mapStatPlaces").textContent = fmtNum(data.stats.unique_places);
    $("mapStatHours").textContent = `${fmtNum(data.stats.travel_hours, 1)} hrs`;

    renderMapLayers(data, fitBounds);
  }

  function getPlaceColor(sem) {
    if (sem === "HOME") return "#1a9e55";
    if (sem === "WORK" || sem === "INFERRED_WORK") return "#0071e3";
    if (sem === "ALIASED_LOCATION") return "#e98a00";
    return "#5e5ce6";
  }

  function renderMapLayers(data, fitBounds) {
    const map = state.mainMap;
    state.layers.routes.clearLayers();
    state.layers.places.clearLayers();
    state.layers.parking.clearLayers();
    state.layers.raw.clearLayers();
    if (state.layers.heatmap) {
      map.removeLayer(state.layers.heatmap);
      state.layers.heatmap = null;
    }

    const bounds = [];

    // 1. Travel routes
    for (const act of data.activities || []) {
      if (!act.path || act.path.length < 2) continue;
      const line = L.polyline(act.path, {
        color: act.color || "#0071e3",
        weight: 3.5,
        opacity: 0.82,
      });
      const km = (act.distance_m / 1000).toFixed(2);
      const hrs = act.duration_min / 60;
      const spd = hrs > 0.02 ? `${(km / hrs).toFixed(1)} km/h` : "—";
      line.bindPopup(`
        <div class="popup-title" style="color:${act.color}">${escapeHtml(act.mode_label)}</div>
        <div class="popup-row"><strong>Date:</strong> ${fmtPrettyDate(act.date)}</div>
        <div class="popup-row"><strong>Time:</strong> ${fmtTimeShort(act.start)} to ${fmtTimeShort(act.end)}</div>
        <div class="popup-row"><strong>Distance:</strong> ${km} km (${fmtDuration(act.duration_min)})</div>
        <div class="popup-row"><strong>Avg Speed:</strong> ${spd}</div>
        <div class="popup-actions">
          <button class="btn sm" onclick="window.__openDayStory('${act.date}')">Open Day Story</button>
        </div>
      `);
      state.layers.routes.addLayer(line);
      bounds.push(act.path[0], act.path[act.path.length - 1]);

      if (act.parking) {
        const pk = L.circleMarker([act.parking.lat, act.parking.lng], {
          radius: 5,
          color: "#fff",
          weight: 1.5,
          fillColor: "#e98a00",
          fillOpacity: 0.95,
        }).bindPopup(`
          <div class="popup-title">Parked Location</div>
          <div class="popup-row">${fmtPrettyDate(act.date)} at ${fmtTimeShort(act.parking.time)}</div>
          <div class="popup-row num">${act.parking.lat.toFixed(5)}, ${act.parking.lng.toFixed(5)}</div>
        `);
        state.layers.parking.addLayer(pk);
      }
    }

    // 2. Clustered places
    for (const c of data.place_clusters || []) {
      const color = getPlaceColor(c.semantic_type);
      const radius = Math.min(16, Math.max(6, 5 + Math.log2(c.total_hours + 1) * 1.9));
      const marker = L.circleMarker([c.lat, c.lng], {
        radius,
        color: "#ffffff",
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      });

      const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;
      const addrLine = c.address ? `<div class="popup-row">${escapeHtml(c.address)}</div>` : "";
      marker.bindPopup(`
        <div class="popup-title">${escapeHtml(c.label)}</div>
        ${addrLine}
        <div class="popup-row"><strong>Category:</strong> ${escapeHtml(c.semantic_type)}</div>
        <div class="popup-row"><strong>Visits:</strong> ${c.visit_count} &middot; <strong>Total:</strong> ${c.total_hours} hrs</div>
        <div class="popup-row num">${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}</div>
        <div class="popup-actions">
          <button class="btn sm" onclick="window.__openPlaceHistory(${c.cluster_id})">Visit Dates</button>
          <button class="btn sm ghost" onclick="window.__lookupAddress(${c.lat}, ${c.lng}, ${c.cluster_id}, this)">Address</button>
          <button class="btn sm ghost" onclick="window.__openRename(${c.lat}, ${c.lng}, '${escapeHtml(c.label)}')">Rename</button>
          <a class="btn sm ghost" href="${gmapsUrl}" target="_blank" rel="noopener">Google Maps</a>
        </div>
      `);
      state.layers.places.addLayer(marker);
      bounds.push([c.lat, c.lng]);
    }

    // 3. Heatmap
    if ($("layerHeatmap").checked && data.heat_points && data.heat_points.length && typeof L.heatLayer === "function") {
      state.layers.heatmap = L.heatLayer(data.heat_points, {
        radius: 22,
        blur: 18,
        maxZoom: 16,
        gradient: { 0.2: "#0071e3", 0.5: "#1a9e55", 0.75: "#e98a00", 1.0: "#e5383b" },
      }).addTo(map);
    }

    // 4. Raw signals
    if ($("layerRaw").checked) {
      for (const r of data.raw_positions || []) {
        const dot = L.circleMarker([r.lat, r.lng], {
          radius: 3.2,
          color: "#0071e3",
          weight: 1,
          fillColor: "#2997ff",
          fillOpacity: 0.75,
        }).bindPopup(`
          <div class="popup-title">Signal (${escapeHtml(r.source)})</div>
          <div class="popup-row">${fmtPrettyDate(r.date)} &middot; ${fmtTimeShort(r.time)}</div>
          <div class="popup-row">Accuracy: ${r.accuracy ?? "—"} m &middot; Alt: ${r.altitude ? r.altitude.toFixed(1) + " m" : "—"}</div>
          <div class="popup-row num">${r.lat.toFixed(6)}, ${r.lng.toFixed(6)}</div>
        `);
        state.layers.raw.addLayer(dot);
      }
    }

    syncLayerVisibility();

    if (fitBounds && bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds).pad(0.08), { maxZoom: 15 });
    }
  }

  function syncLayerVisibility() {
    const map = state.mainMap;
    if (!map) return;

    const toggle = (chkId, layer) => {
      if (!layer) return;
      if ($(chkId).checked) {
        if (!map.hasLayer(layer)) map.addLayer(layer);
      } else {
        if (map.hasLayer(layer)) map.removeLayer(layer);
      }
    };
    toggle("layerRoutes", state.layers.routes);
    toggle("layerPlaces", state.layers.places);
    toggle("layerParking", state.layers.parking);
    toggle("layerRaw", state.layers.raw);
  }

  // Reverse Geocode & Custom Rename
  window.__lookupAddress = async (lat, lng, clusterId, btnEl) => {
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "Resolving...";
    }
    try {
      const resp = await fetch("/api/geocode/reverse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points: [{ lat, lng, cluster_id: clusterId }] }),
      });
      const data = await resp.json();
      const item = (data.results || [])[0];
      if (item && item.name) {
        if (state.clientDataset) window.AtlasClientEngine.saveGeocodeResults(data.results);
        if (btnEl) btnEl.textContent = item.name;
        await reloadOverview();
        refreshMapData(false);
        showToast(`Resolved: ${item.name}`);
      } else if (btnEl) {
        btnEl.textContent = "Not found";
      }
    } catch {
      if (btnEl) btnEl.textContent = "Failed";
    }
  };

  window.__openRename = (lat, lng, currentLabel) => {
    state.renameTarget = { lat, lng };
    $("renameCoordsText").textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    $("renameInput").value = currentLabel && !currentLabel.startsWith("Place #") ? currentLabel : "";
    $("renameModal").classList.remove("hidden");
    setTimeout(() => $("renameInput").focus(), 40);
  };

  async function saveRename(labelVal) {
    if (!state.renameTarget) return;
    if (state.clientDataset) {
      window.AtlasClientEngine.savePlaceLabel(state.renameTarget.lat, state.renameTarget.lng, labelVal);
    } else {
      await fetch("/api/place/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: state.renameTarget.lat,
          lng: state.renameTarget.lng,
          label: labelVal,
        }),
      });
    }
    $("renameModal").classList.add("hidden");
    await reloadOverview();
    loadPlacesDirectory();
    refreshMapData(false);
    showToast(labelVal ? `Saved label "${labelVal}"` : "Label reset");
  }

  async function resolveTopPlacesBatch() {
    if (!state.overview || !state.overview.top_places) return;
    const targets = state.overview.top_places
      .filter((p) => !p.resolved_name)
      .slice(0, 12)
      .map((p) => ({ lat: p.lat, lng: p.lng, cluster_id: p.cluster_id }));

    if (!targets.length) {
      showToast("Top places are already resolved.");
      return;
    }

    const btn = $("resolvePlacesBtn");
    btn.disabled = true;
    $("geocodeStatusText").textContent = `Resolving ${targets.length} places...`;
    try {
      const resp = await fetch("/api/geocode/reverse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points: targets }),
      });
      const gdata = await resp.json();
      if (state.clientDataset) window.AtlasClientEngine.saveGeocodeResults(gdata.results);
      await reloadOverview();
      loadPlacesDirectory();
      refreshMapData(false);
      $("geocodeStatusText").textContent = "Place names cached locally.";
      showToast("Resolved top places via OpenStreetMap");
    } catch {
      $("geocodeStatusText").textContent = "Lookup failed.";
    } finally {
      btn.disabled = false;
    }
  }

  async function reloadOverview() {
    if (!state.datasetId) return;
    if (state.clientDataset) {
      window.AtlasClientEngine.applyLocalCaches(state.clientDataset);
      state.overview = state.clientDataset.overview;
      renderInsights();
      return;
    }
    const resp = await fetch(`/api/dataset/${state.datasetId}/overview`);
    if (!resp.ok) return;
    const data = await resp.json();
    state.overview = data.overview;
    renderInsights();
  }

  // Insights Dashboard
  function renderInsights() {
    const ov = state.overview;
    if (!ov) return;

    $("insightsFormatBadge").textContent = ov.formats.join(" / ");
    $("insightsSubtitle").textContent = `${fmtPrettyDate(ov.date_min)} to ${fmtPrettyDate(ov.date_max)} (${ov.span_days} day span)`;
    $("heroTotalDist").textContent = `${fmtNum(ov.total_distance_km, 1)} km`;

    $("heroSubPills").innerHTML = `
      <span class="delta-pill num">${ov.earth_circumference_pct}% of Earth circumference</span>
      <span class="delta-pill num">${ov.longest_streak_days}-day streak</span>
    `;

    $("heroStatsRow").innerHTML = `
      <div><small>Active Days</small><b class="num">${fmtNum(ov.active_days)}</b></div>
      <div><small>Trips Recorded</small><b class="num">${fmtNum(ov.total_trips)}</b></div>
      <div><small>Unique Places</small><b class="num">${fmtNum(ov.unique_places)}</b></div>
    `;

    const kpis = [
      { color: "#0071e3", label: "Travel Time", val: `${fmtNum(ov.total_travel_hours, 1)} hrs`, sub: "Moving across all modes" },
      { color: "#1a9e55", label: "Stationary Time", val: `${fmtNum(ov.total_stay_hours, 0)} hrs`, sub: `${fmtNum(ov.total_visits)} recorded visits` },
      { color: "#5e5ce6", label: "Data Points", val: fmtNum(ov.total_path_points + ov.total_raw_signals), sub: `${fmtNum(ov.total_path_points)} path + ${fmtNum(ov.total_raw_signals)} GPS` },
    ];
    $("kpiGrid").innerHTML = kpis
      .map(
        (k) => `
      <div class="kpi">
        <small><i style="background:${k.color}"></i>${escapeHtml(k.label)}</small>
        <b class="num">${escapeHtml(k.val)}</b>
        <span>${escapeHtml(k.sub)}</span>
      </div>`
      )
      .join("");

    renderInsightsCalendar();
    renderModeCharts(ov.modes || []);
    renderMonthlyChart();
    renderRhythmMatrix(ov.heatmap_matrix || [], ov.weekday_km, ov.weekend_km);
    renderTopRoutes(ov.top_routes || []);
    renderRecords(ov.records || {});
    renderTopPlaces(ov.top_places || []);
  }

  function renderModeCharts(modes) {
    if (typeof Chart !== "undefined") {
      const ctx = $("modeDonutChart").getContext("2d");
      if (state.charts.modeDonut) state.charts.modeDonut.destroy();

      state.charts.modeDonut = new Chart(ctx, {
        type: "doughnut",
        data: {
          labels: modes.map((m) => m.label),
          datasets: [
            {
              data: modes.map((m) => m.distance_km),
              backgroundColor: modes.map((m) => m.color),
              borderWidth: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "68%",
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (c) => ` ${c.label}: ${fmtNum(c.parsed, 1)} km` } },
          },
        },
      });
    }

    const maxKm = Math.max(1, ...modes.map((m) => m.distance_km));
    $("modeBreakdownTable").innerHTML = modes
      .map(
        (m) => `
      <div class="rk">
        <div class="rk-top">
          <span class="rk-left">
            <span class="mode-dot" style="background:${m.color}"></span>
            <b>${escapeHtml(m.label)}</b>
            <span class="muted num">(${m.pct_distance}%)</span>
          </span>
          <span class="num"><b>${fmtNum(m.distance_km, 1)} km</b> &middot; <span class="muted">${fmtNum(m.hours, 1)}h</span></span>
        </div>
        <div class="bar"><i style="width:${(m.distance_km / maxKm) * 100}%;background:${m.color}"></i></div>
      </div>`
      )
      .join("");
  }

  function renderMonthlyChart() {
    if (typeof Chart === "undefined") return;
    const ov = state.overview;
    if (!ov) return;
    const series = state.trendGrain === "yearly" ? (ov.yearly || []) : (ov.monthly || []);
    const labels = series.map((s) => (state.trendGrain === "yearly" ? s.year : s.month));
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const tickCol = isDark ? "#8e8e93" : "#86868b";
    const gridCol = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)";

    const ctx = $("monthlyChart").getContext("2d");
    if (state.charts.monthly) state.charts.monthly.destroy();

    state.charts.monthly = new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Distance (km)",
            data: series.map((s) => s.distance_km),
            backgroundColor: isDark ? "rgba(41, 151, 255, 0.8)" : "rgba(0, 113, 227, 0.8)",
            borderRadius: 6,
            yAxisID: "y",
          },
          {
            label: "Trips",
            data: series.map((s) => s.trips),
            type: "line",
            borderColor: "#e98a00",
            backgroundColor: "#e98a00",
            tension: 0.32,
            yAxisID: "y1",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { color: tickCol } } },
        scales: {
          x: { ticks: { color: tickCol }, grid: { color: gridCol } },
          y: { position: "left", ticks: { color: tickCol }, grid: { color: gridCol } },
          y1: { position: "right", ticks: { color: "#e98a00" }, grid: { drawOnChartArea: false } },
        },
      },
    });
  }

  function renderRhythmMatrix(matrix, weekdayKm, weekendKm) {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    let maxVal = 1;
    for (const row of matrix) {
      for (const v of row) if (v > maxVal) maxVal = v;
    }

    let html = "";
    matrix.forEach((row, dIdx) => {
      html += `<div class="rhythm-row"><span class="rhythm-day">${days[dIdx]}</span>`;
      row.forEach((val, hr) => {
        const alpha = val === 0 ? 0.08 : 0.2 + (val / maxVal) * 0.8;
        const bg = val === 0 ? "var(--fill)" : `rgba(0, 113, 227, ${alpha.toFixed(2)})`;
        html += `<div class="rhythm-cell" style="background:${bg}" title="${days[dIdx]} ${String(hr).padStart(2, "0")}:00 — ${val} trips"></div>`;
      });
      html += `</div>`;
    });

    html += `<div class="rhythm-hours"><span></span>`;
    for (let h = 0; h < 24; h++) html += `<span>${h % 3 === 0 ? h : ""}</span>`;
    html += `</div>`;
    $("rhythmMatrix").innerHTML = html;

    $("weekdaySplit").innerHTML = `
      <div class="split-pill"><span class="muted">Weekday Travel</span><strong class="num">${fmtNum(weekdayKm, 1)} km</strong></div>
      <div class="split-pill"><span class="muted">Weekend Travel</span><strong class="num">${fmtNum(weekendKm, 1)} km</strong></div>
    `;
  }

  function renderTopRoutes(routes) {
    const wrap = $("topRoutesList");
    if (!routes.length) {
      wrap.innerHTML = `<div class="muted">No repeated point-to-point routes detected yet.</div>`;
      return;
    }
    const maxCnt = Math.max(1, ...routes.map((r) => r.count));
    wrap.innerHTML = routes
      .slice(0, 8)
      .map(
        (r) => `
      <div class="rk">
        <div class="rk-top">
          <span class="rk-left">
            ${SVG.route}
            <b>${escapeHtml(r.from_label)}</b>
            ${SVG.arrowRight}
            <b>${escapeHtml(r.to_label)}</b>
          </span>
          <span class="num"><b>${r.count}x</b> &middot; <span class="muted">${r.distance_km} km</span></span>
        </div>
        <div class="bar"><i style="width:${(r.count / maxCnt) * 100}%;background:var(--accent)"></i></div>
      </div>`
      )
      .join("");
  }

  function renderRecords(rec) {
    const items = [];
    if (rec.longest_trip) {
      items.push({
        title: "Longest Single Trip",
        val: `${fmtNum(rec.longest_trip.distance_km, 1)} km`,
        meta: `${rec.longest_trip.mode} • ${fmtDuration(rec.longest_trip.duration_min)} • ${fmtPrettyDate(rec.longest_trip.date)}`,
        date: rec.longest_trip.date,
      });
    }
    if (rec.furthest_from_home) {
      items.push({
        title: "Furthest From Home",
        val: `${fmtNum(rec.furthest_from_home.distance_km, 1)} km`,
        meta: `${rec.furthest_from_home.label} • ${fmtPrettyDate(rec.furthest_from_home.date)}`,
        date: rec.furthest_from_home.date,
      });
    }
    if (rec.busiest_day) {
      items.push({
        title: "Busiest Day",
        val: `${fmtNum(rec.busiest_day.distance_km, 1)} km`,
        meta: `${fmtPrettyDate(rec.busiest_day.date)} • ${rec.busiest_day.trips} trips`,
        date: rec.busiest_day.date,
      });
    }
    if (rec.longest_stay) {
      items.push({
        title: "Longest Single Stay",
        val: `${fmtNum(rec.longest_stay.hours, 1)} hrs`,
        meta: `${rec.longest_stay.label} • ${fmtPrettyDate(rec.longest_stay.date)}`,
        date: rec.longest_stay.date,
      });
    }
    if (rec.altitude) {
      items.push({
        title: "Elevation Range",
        val: `${rec.altitude.min_m}m – ${rec.altitude.max_m}m`,
        meta: "Measured from raw GPS altitude",
      });
    }

    $("recordsGrid").innerHTML = items
      .map(
        (it) => `
      <div class="record-item" ${it.date ? `style="cursor:pointer" onclick="window.__openDayStory('${it.date}')"` : ""}>
        <div class="record-title">${escapeHtml(it.title)}</div>
        <div class="record-val num">${escapeHtml(it.val)}</div>
        <div class="record-meta">${escapeHtml(it.meta)}</div>
      </div>`
      )
      .join("");
  }

  function renderTopPlaces(places) {
    $("topPlacesBody").innerHTML = places
      .map(
        (p, idx) => `
      <tr class="clickable-row" onclick="window.__openPlaceHistory(${p.cluster_id})">
        <td class="num muted">${idx + 1}</td>
        <td>
          <strong>${escapeHtml(p.label)}</strong>
          ${p.resolved_address ? `<div class="muted" style="font-size:12px">${escapeHtml(p.resolved_address)}</div>` : ""}
        </td>
        <td><span class="tag-sem ${escapeHtml(p.semantic_type)}">${escapeHtml(p.semantic_type)}</span></td>
        <td class="r num">${p.visit_count}</td>
        <td class="r num">${p.total_hours} hrs</td>
        <td class="r num">${p.distance_from_home_km != null ? p.distance_from_home_km + " km" : "—"}</td>
        <td class="r" onclick="event.stopPropagation()">
          <button type="button" class="pill-btn" onclick="window.__openPlaceHistory(${p.cluster_id})">Dates</button>
          <button type="button" class="pill-btn" onclick="window.__openRename(${p.lat}, ${p.lng}, '${escapeHtml(p.label)}')">Rename</button>
          <button type="button" class="pill-btn" onclick="window.__zoomToPlace(${p.lat}, ${p.lng})">Map</button>
        </td>
      </tr>`
      )
      .join("");
  }

  // Places Directory View
  async function loadPlacesDirectory() {
    if (!state.datasetId) return;
    const q = $("placesSearchInput").value.trim();
    let data;
    if (state.clientDataset) {
      data = window.AtlasClientEngine.getPlacesSearch(state.clientDataset, q, state.placesFilterType);
    } else {
      const params = new URLSearchParams({ q, type: state.placesFilterType });
      const resp = await fetch(`/api/dataset/${state.datasetId}/places?${params.toString()}`);
      if (!resp.ok) return;
      data = await resp.json();
    }

    $("placesCountMeta").textContent = `Showing ${data.places.length} of ${data.total} places`;
    $("placesDirectoryGrid").innerHTML = data.places
      .map(
        (p) => `
      <div class="place-card clickable-card" onclick="window.__openPlaceHistory(${p.cluster_id})">
        <div>
          <div class="place-card-top">
            <strong style="font-size:15px">${escapeHtml(p.label)}</strong>
            <span class="tag-sem ${escapeHtml(p.semantic_type)}">${escapeHtml(p.semantic_type)}</span>
          </div>
          ${p.resolved_address ? `<div class="muted" style="font-size:12px;margin-top:4px">${escapeHtml(p.resolved_address)}</div>` : ""}
          <div class="muted num" style="font-size:12px;margin-top:6px">
            ${p.visit_count} visits &middot; ${p.total_hours} hrs ${p.distance_from_home_km != null ? `&middot; ${p.distance_from_home_km} km from Home` : ""}
          </div>
        </div>
        <div class="place-card-actions" onclick="event.stopPropagation()">
          <button type="button" class="pill-btn" onclick="window.__openPlaceHistory(${p.cluster_id})">Visit Dates</button>
          <button type="button" class="pill-btn" onclick="window.__zoomToPlace(${p.lat}, ${p.lng})">View on Map</button>
          <button type="button" class="pill-btn" onclick="window.__openRename(${p.lat}, ${p.lng}, '${escapeHtml(p.label)}')">Rename</button>
          <button type="button" class="pill-btn" onclick="window.__lookupAddress(${p.lat}, ${p.lng}, ${p.cluster_id}, this)">Address</button>
        </div>
      </div>`
      )
      .join("");
  }

  window.__openPlaceHistory = async (clusterId) => {
    if (!state.datasetId) return;
    let data;
    if (state.clientDataset) {
      data = window.AtlasClientEngine.getPlaceVisits(state.clientDataset, clusterId);
      if (!data) {
        showToast("Could not load place visit history");
        return;
      }
    } else {
      const resp = await fetch(`/api/dataset/${state.datasetId}/place/${clusterId}/visits`);
      if (!resp.ok) {
        showToast("Could not load place visit history");
        return;
      }
      data = await resp.json();
    }
    const p = data.place;
    $("phTitle").textContent = p.label;
    $("phSubtitle").textContent = p.resolved_address || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
    $("phStatsRow").innerHTML = `
      <div class="ph-stat"><small>Total Visits</small><b class="num">${p.visit_count}</b></div>
      <div class="ph-stat"><small>Unique Days</small><b class="num">${data.unique_dates.length}</b></div>
      <div class="ph-stat"><small>Total Time</small><b class="num">${p.total_hours} hrs</b></div>
    `;
    $("phActionsRow").innerHTML = `
      <button type="button" id="phViewMapBtn" class="btn sm">View on Map</button>
      <button type="button" id="phRenameBtn" class="btn sm ghost">Rename</button>
    `;
    $("phViewMapBtn").addEventListener("click", () => {
      $("placeHistoryModal").classList.add("hidden");
      window.__zoomToPlace(p.lat, p.lng);
    });
    $("phRenameBtn").addEventListener("click", () => {
      $("placeHistoryModal").classList.add("hidden");
      window.__openRename(p.lat, p.lng, p.label);
    });
    $("phVisitsList").innerHTML = data.visits
      .map(
        (v) => `
      <button type="button" class="ph-visit-row" data-visit-date="${v.date}">
        <div>
          <strong>${fmtPrettyDate(v.date)}</strong>
          <span class="num">${fmtTimeShort(v.start)} – ${fmtTimeShort(v.end)}</span>
        </div>
        <span class="pill-btn num">${fmtDuration(v.duration_min)}</span>
      </button>`
      )
      .join("");
    $("phVisitsList").querySelectorAll("[data-visit-date]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("placeHistoryModal").classList.add("hidden");
        window.__openDayStory(btn.dataset.visitDate);
      });
    });
    $("placeHistoryModal").classList.remove("hidden");
  };

  window.__zoomToPlace = (lat, lng) => {
    switchView("map");
    if (window.innerWidth <= 860) {
      $("mapPanel").classList.add("collapsed");
      $("openPanelBtn").classList.remove("hidden");
    }
    setTimeout(() => {
      state.mainMap.setView([lat, lng], 16);
    }, 100);
  };

  // Day-by-Day Story
  function initDailyView() {
    if (!state.activeDates.length) return;
    const latest = state.activeDates[state.activeDates.length - 1];
    $("dailyDateInput").min = state.dateMin;
    $("dailyDateInput").max = state.dateMax;
    $("dailyDateInput").value = latest;
    state.dailyCalMonth = latest.slice(0, 7);
    renderDailyCalendar();
    loadDayStory(latest);
  }

  window.__openDayStory = (dateStr) => {
    switchView("daily");
    $("dailyDateInput").value = dateStr;
    state.dailyCalMonth = dateStr.slice(0, 7);
    renderDailyCalendar();
    loadDayStory(dateStr);
  };

  async function loadDayStory(dateStr) {
    if (!state.datasetId || !dateStr) return;
    let data;
    if (state.clientDataset) {
      data = window.AtlasClientEngine.getDayStory(state.clientDataset, dateStr);
    } else {
      const resp = await fetch(`/api/dataset/${state.datasetId}/day/${dateStr}`);
      if (!resp.ok) return;
      data = await resp.json();
    }

    const s = data.summary || {};
    $("dailySummaryCards").innerHTML = `
      <div class="mini-stat"><span class="mini-lbl">Distance</span><span class="mini-val num">${fmtNum(s.distance_km || 0, 1)} km</span></div>
      <div class="mini-stat"><span class="mini-lbl">Trips</span><span class="mini-val num">${s.trips || 0}</span></div>
      <div class="mini-stat"><span class="mini-lbl">Visits</span><span class="mini-val num">${s.visits || 0}</span></div>
    `;

    const list = $("dailyTimelineList");
    if (!data.events.length && !data.path_points.length) {
      list.innerHTML = `<div class="muted" style="padding:16px">No recorded segments on ${fmtPrettyDate(dateStr)}.</div>`;
    } else {
      list.innerHTML = data.events
        .map((ev) => {
          if (ev.kind === "visit") {
            const ic = ev.semantic_type === "HOME" ? SVG.home : ev.semantic_type.includes("WORK") ? SVG.work : SVG.pin;
            return `
            <div class="timeline-event visit" onclick="window.__focusDailyPoint(${ev.lat}, ${ev.lng})">
              <div class="ev-time num">${fmtTimeShort(ev.start)} – ${fmtTimeShort(ev.end)} (${fmtDuration(ev.duration_min)})</div>
              <div class="ev-title">${ic}<span>${escapeHtml(ev.label)}</span></div>
              <div class="ev-meta">${escapeHtml(ev.semantic_type)}${ev.address ? " &middot; " + escapeHtml(ev.address) : ""}</div>
            </div>`;
          }
          const km = (ev.distance_m / 1000).toFixed(2);
          return `
          <div class="timeline-event" style="border-left-color:${ev.color}" onclick="window.__focusDailyPath(${ev.id})">
            <div class="ev-time num">${fmtTimeShort(ev.start)} – ${fmtTimeShort(ev.end)} (${fmtDuration(ev.duration_min)})</div>
            <div class="ev-title" style="color:${ev.color}">${SVG.route}<span>${escapeHtml(ev.mode_label)} &middot; ${km} km</span></div>
            <div class="ev-meta">Tap to focus route</div>
          </div>`;
        })
        .join("");
    }

    // Draw on dailyMap
    state.dailyLayers.clearLayers();
    const bounds = [];
    window.__dailyEventPaths = {};

    if (data.path_points && data.path_points.length >= 2) {
      const coords = data.path_points.map((p) => [p.lat, p.lng]);
      L.polyline(coords, { color: "#86868b", weight: 2, dashArray: "4,6", opacity: 0.6 }).addTo(state.dailyLayers);
      coords.forEach((c) => bounds.push(c));
    }

    for (const ev of data.events) {
      if (ev.kind === "activity" && ev.path && ev.path.length >= 2) {
        const line = L.polyline(ev.path, { color: ev.color || "#0071e3", weight: 4.5, opacity: 0.92 })
          .bindPopup(`<strong>${escapeHtml(ev.mode_label)}</strong><br>${(ev.distance_m / 1000).toFixed(2)} km &middot; ${fmtDuration(ev.duration_min)}`)
          .addTo(state.dailyLayers);
        window.__dailyEventPaths[ev.id] = line;
        bounds.push(ev.path[0], ev.path[ev.path.length - 1]);
      } else if (ev.kind === "visit") {
        L.circleMarker([ev.lat, ev.lng], {
          radius: 8,
          color: "#ffffff",
          weight: 2,
          fillColor: getPlaceColor(ev.semantic_type),
          fillOpacity: 0.95,
        })
          .bindPopup(`<strong>${escapeHtml(ev.label)}</strong><br>${fmtTimeShort(ev.start)} – ${fmtTimeShort(ev.end)} (${fmtDuration(ev.duration_min)})`)
          .addTo(state.dailyLayers);
        bounds.push([ev.lat, ev.lng]);
      }
    }

    if (bounds.length) {
      state.dailyBounds = L.latLngBounds(bounds).pad(0.12);
      state.dailyMap.fitBounds(state.dailyBounds, { maxZoom: 15 });
    } else {
      state.dailyBounds = null;
    }

    state.replay.dayData = data;
  }

  window.__focusDailyPoint = (lat, lng) => state.dailyMap.setView([lat, lng], 16);
  window.__focusDailyPath = (id) => {
    const line = window.__dailyEventPaths && window.__dailyEventPaths[id];
    if (line) {
      state.dailyMap.fitBounds(line.getBounds().pad(0.15));
      line.openPopup();
    }
  };

  function stepActiveDate(currentDate, delta) {
    if (!state.activeDates.length) return currentDate;
    let idx = state.activeDates.indexOf(currentDate);
    if (idx === -1) {
      idx = delta > 0 ? 0 : state.activeDates.length - 1;
    } else {
      idx = Math.max(0, Math.min(state.activeDates.length - 1, idx + delta));
    }
    return state.activeDates[idx];
  }

  // Smooth Animated Replay (works on both Main Map and Day Story Map)
  function buildReplayFrames(data) {
    const raw = [];
    for (const ev of data.events || []) {
      if (ev.kind === "activity" && ev.path && ev.path.length >= 2) {
        const t0 = new Date(ev.start).getTime();
        const t1 = new Date(ev.end).getTime();
        const n = ev.path.length;
        ev.path.forEach((pt, idx) => {
          const frac = n > 1 ? idx / (n - 1) : 0;
          raw.push({
            lat: pt[0],
            lng: pt[1],
            time: new Date(t0 + frac * (t1 - t0)).toISOString(),
            label: ev.mode_label,
          });
        });
      } else if (ev.kind === "visit") {
        raw.push({ lat: ev.lat, lng: ev.lng, time: ev.start, label: ev.label });
      }
    }
    if (raw.length < 2 && data.path_points && data.path_points.length >= 2) {
      for (const p of data.path_points) {
        raw.push({ lat: p.lat, lng: p.lng, time: p.time, label: "Moving" });
      }
    }
    if (raw.length < 2) return [];

    // Interpolate smooth intermediate frames & compute cumulative distance
    const frames = [];
    let cumKm = 0;
    for (let i = 0; i < raw.length - 1; i++) {
      const a = raw[i];
      const b = raw[i + 1];
      const segKm = haversineKm([a.lat, a.lng], [b.lat, b.lng]);
      const steps = Math.min(12, Math.max(1, Math.ceil(segKm * 8)));
      const tA = new Date(a.time).getTime();
      const tB = new Date(b.time).getTime();
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        frames.push({
          lat: a.lat + (b.lat - a.lat) * f,
          lng: a.lng + (b.lng - a.lng) * f,
          time: new Date(tA + (tB - tA) * f).toISOString(),
          cumKm: cumKm + segKm * f,
          label: a.label,
        });
      }
      cumKm += segKm;
    }
    const last = raw[raw.length - 1];
    frames.push({ ...last, cumKm });
    return frames;
  }

  function syncWalkPrefButtons() {
    document.querySelectorAll("[data-pref-cam] button").forEach((b) => {
      b.classList.toggle("on", b.dataset.cam === state.walkPrefs.camera);
    });
    document.querySelectorAll("[data-pref-trail] button").forEach((b) => {
      b.classList.toggle("on", b.dataset.trail === state.walkPrefs.trail);
    });
  }

  async function startReplayForDate(dateStr, target = "main") {
    if (!state.datasetId || !dateStr) return;
    let data;
    if (state.clientDataset) {
      data = window.AtlasClientEngine.getDayStory(state.clientDataset, dateStr);
    } else {
      const resp = await fetch(`/api/dataset/${state.datasetId}/day/${dateStr}`);
      if (!resp.ok) return;
      data = await resp.json();
    }

    const frames = buildReplayFrames(data);
    if (frames.length < 2) {
      showToast(`No movement path recorded on ${fmtPrettyDate(dateStr)}`);
      return;
    }

    stopReplay();
    state.replay.target = target;
    state.replay.date = dateStr;
    state.replay.frames = frames;
    state.replay.index = 0;
    state.replay.playing = true;

    if (target === "main" && window.innerWidth <= 860) {
      $("mapPanel").classList.add("collapsed");
      $("openPanelBtn").classList.remove("hidden");
    }

    const targetMap = target === "daily" ? state.dailyMap : state.mainMap;
    const coords = frames.map((f) => [f.lat, f.lng]);
    const isProg = state.walkPrefs.trail === "progressive";

    state.replay.polyline = L.polyline(coords, {
      color: isProg ? "#86868b" : "#e98a00",
      weight: isProg ? 3 : 4.5,
      dashArray: isProg ? "5,6" : null,
      opacity: isProg ? 0.45 : 0.88,
    }).addTo(targetMap);

    state.replay.activePolyline = L.polyline([coords[0]], {
      color: "#0071e3",
      weight: 5,
      opacity: 0.95,
    }).addTo(targetMap);

    state.replay.stopMarkers = L.layerGroup().addTo(targetMap);
    for (const ev of data.events || []) {
      if (ev.kind === "visit") {
        L.circleMarker([ev.lat, ev.lng], {
          radius: 7,
          color: "#ffffff",
          weight: 2,
          fillColor: getPlaceColor(ev.semantic_type),
          fillOpacity: 0.95,
        })
          .bindPopup(`<strong>${escapeHtml(ev.label)}</strong><br>${fmtTimeShort(ev.start)} – ${fmtTimeShort(ev.end)}`)
          .addTo(state.replay.stopMarkers);
      }
    }

    state.replay.marker = L.circleMarker(coords[0], {
      radius: 10,
      color: "#ffffff",
      weight: 3,
      fillColor: "#e5383b",
      fillOpacity: 1,
    }).addTo(targetMap);

    if (state.walkPrefs.camera === "street") {
      targetMap.setView(coords[0], 17, { animate: true });
    } else if (state.walkPrefs.camera === "follow") {
      targetMap.setView(coords[0], 16, { animate: true });
    } else {
      targetMap.fitBounds(state.replay.polyline.getBounds().pad(0.15));
    }

    syncWalkPrefButtons();

    if (target === "daily") {
      $("dailyReplayBar").classList.remove("hidden");
      $("dailyReplayDateLabel").textContent = fmtPrettyDate(dateStr);
      $("dailyReplayScrubber").max = String(frames.length - 1);
      $("dailyReplayScrubber").value = "0";
      $("dailyReplayPlayPause").textContent = "Pause";
    } else {
      $("replayBar").classList.remove("hidden");
      $("replayDateLabel").textContent = fmtPrettyDate(dateStr);
      $("replayScrubber").max = String(frames.length - 1);
      $("replayScrubber").value = "0";
      $("replayBtnText").textContent = "Pause";
      $("replayPlayIcon").classList.add("hidden");
      $("replayPauseIcon").classList.remove("hidden");
    }

    updateReplayFrame();
    runReplayLoop();
  }

  function runReplayLoop() {
    clearInterval(state.replay.timer);
    const speedSel = state.replay.target === "daily" ? $("dailyReplaySpeed") : $("replaySpeed");
    const speed = Number(speedSel.value) || 4;
    const intervalMs = Math.max(30, Math.round(280 / speed));

    state.replay.timer = setInterval(() => {
      if (!state.replay.playing) return;
      state.replay.index++;
      if (state.replay.index >= state.replay.frames.length) {
        state.replay.playing = false;
        if (state.replay.target === "daily") {
          $("dailyReplayPlayPause").textContent = "Replay";
        } else {
          $("replayBtnText").textContent = "Replay";
          $("replayPlayIcon").classList.remove("hidden");
          $("replayPauseIcon").classList.add("hidden");
        }
        clearInterval(state.replay.timer);
        return;
      }
      updateReplayFrame();
    }, intervalMs);
  }

  function updateReplayFrame() {
    const f = state.replay.frames[state.replay.index];
    if (!f || !state.replay.marker) return;
    const targetMap = state.replay.target === "daily" ? state.dailyMap : state.mainMap;

    state.replay.marker.setLatLng([f.lat, f.lng]);

    if (state.replay.activePolyline) {
      if (state.walkPrefs.trail === "progressive") {
        const passed = state.replay.frames.slice(0, state.replay.index + 1).map((p) => [p.lat, p.lng]);
        state.replay.activePolyline.setLatLngs(passed);
      } else {
        state.replay.activePolyline.setLatLngs([]);
      }
    }

    // Walkthrough Camera follow & zoom
    if (targetMap && state.walkPrefs.camera !== "overview") {
      const targetZoom = state.walkPrefs.camera === "street" ? 17 : 16;
      if (Math.abs(targetMap.getZoom() - targetZoom) > 0.5) {
        targetMap.setView([f.lat, f.lng], targetZoom, { animate: true });
      } else {
        targetMap.panTo([f.lat, f.lng], { animate: true, duration: 0.22 });
      }
    }

    const totalKm = state.replay.frames[state.replay.frames.length - 1].cumKm.toFixed(1);
    if (state.replay.target === "daily") {
      $("dailyReplayScrubber").value = String(state.replay.index);
      $("dailyReplayTime").textContent = fmtTimeShort(f.time);
      $("dailyReplayDist").textContent = `${f.cumKm.toFixed(1)} / ${totalKm} km`;
      $("dailyReplayActivityLabel").textContent = f.label || "Moving";
    } else {
      $("replayScrubber").value = String(state.replay.index);
      $("replayTime").textContent = fmtTimeShort(f.time);
      $("replayDistProgress").textContent = `${f.cumKm.toFixed(1)} / ${totalKm} km`;
      $("replayActivityLabel").textContent = f.label || "Moving";
    }
  }

  function stopReplay() {
    clearInterval(state.replay.timer);
    state.replay.playing = false;
    const map = state.replay.target === "daily" ? state.dailyMap : state.mainMap;
    if (state.replay.marker && map) map.removeLayer(state.replay.marker);
    if (state.replay.polyline && map) map.removeLayer(state.replay.polyline);
    if (state.replay.activePolyline && map) map.removeLayer(state.replay.activePolyline);
    if (state.replay.stopMarkers && map) map.removeLayer(state.replay.stopMarkers);
    state.replay.marker = null;
    state.replay.polyline = null;
    state.replay.activePolyline = null;
    state.replay.stopMarkers = null;
    $("replayBar").classList.add("hidden");
    $("dailyReplayBar").classList.add("hidden");
  }

  // View Switching
  function switchView(name) {
    state.currentView = name;
    document.querySelectorAll("#mainNav .seg-btn").forEach((b) => b.classList.toggle("on", b.dataset.view === name));
    document.querySelectorAll("#mobileNav .mnav-btn").forEach((b) => b.classList.toggle("on", b.dataset.view === name));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));

    setTimeout(() => {
      if (name === "map" && state.mainMap) state.mainMap.invalidateSize();
      if (name === "daily" && state.dailyMap) {
        state.dailyMap.invalidateSize();
        if (state.dailyBounds && !state.replay.playing) {
          state.dailyMap.fitBounds(state.dailyBounds, { maxZoom: 15 });
        }
      }
    }, 60);
  }

  // Event Bindings
  function bindEvents() {
    initTheme();

    $("themeToggleBtn").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      applyTheme(cur === "dark" ? "light" : "dark");
    });

    // Export dropdown
    $("exportMenuBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      $("exportDropdown").classList.toggle("hidden");
    });
    document.addEventListener("click", () => $("exportDropdown").classList.add("hidden"));
    document.querySelectorAll("[data-export]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.datasetId) return;
        const start = state.dateMode === "day" ? state.selectedSingleDate : ($("filterStartDate").value || "");
        const end = state.dateMode === "day" ? state.selectedSingleDate : ($("filterEndDate").value || "");
        if (state.clientDataset) {
          const { blob, filename } = window.AtlasClientEngine.buildExportBlob(state.clientDataset, btn.dataset.export, start, end);
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = filename;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1500);
          return;
        }
        const url = `/api/dataset/${state.datasetId}/export?format=${btn.dataset.export}&start_date=${start}&end_date=${end}`;
        window.location.href = url;
      });
    });

    // Upload controls
    const dz = $("dropZone");
    const fi = $("fileInput");
    $("openUploadBtn").addEventListener("click", () => showUploadModal(Boolean(state.datasetId)));
    $("closeUploadBtn").addEventListener("click", hideUploadModal);
    $("browseBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      fi.click();
    });
    dz.addEventListener("click", () => fi.click());
    fi.addEventListener("change", () => uploadFiles(fi.files));
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      uploadFiles(e.dataTransfer.files);
    });
    document.querySelectorAll(".local-file-btn").forEach((btn) => {
      btn.addEventListener("click", () => loadLocalFile(btn.dataset.filename));
    });

    // Top & Mobile Nav
    document.querySelectorAll("#mainNav .seg-btn, #mobileNav .mnav-btn").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    // Basemap switching (works in both Live Map and Day Story)
    document.querySelectorAll(".basemap-btn").forEach((btn) => {
      btn.addEventListener("click", () => setBasemap(btn.dataset.layer));
    });

    // Date Mode (Range vs Single Day)
    document.querySelectorAll("#dateModeSeg button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#dateModeSeg button").forEach((b) => b.classList.remove("on"));
        btn.classList.add("on");
        state.dateMode = btn.dataset.dmode;
        $("dateRangeBox").classList.toggle("hidden", state.dateMode !== "range");
        $("singleDayBox").classList.toggle("hidden", state.dateMode !== "day");
        if (state.dateMode === "day") renderMapCalendar();
        refreshMapData(true);
      });
    });

    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const val = btn.dataset.days;
        if (val === "all") {
          $("filterStartDate").value = state.dateMin;
          $("filterEndDate").value = state.dateMax;
        } else if (state.dateMax) {
          const end = new Date(state.dateMax);
          const start = new Date(end);
          start.setDate(start.getDate() - Number(val));
          const sIso = start.toISOString().slice(0, 10);
          $("filterStartDate").value = sIso < state.dateMin ? state.dateMin : sIso;
          $("filterEndDate").value = state.dateMax;
        }
        refreshMapData(true);
      });
    });

    $("filterStartDate").addEventListener("change", () => refreshMapData(true));
    $("filterEndDate").addEventListener("change", () => refreshMapData(true));

    // Single day controls on Live Map
    $("mapSingleDateInput").addEventListener("change", (e) => {
      state.selectedSingleDate = e.target.value;
      state.mapCalMonth = e.target.value.slice(0, 7);
      renderMapCalendar();
      refreshMapData(true);
    });
    $("mapPrevDayBtn").addEventListener("click", () => {
      const next = stepActiveDate(state.selectedSingleDate, -1);
      state.selectedSingleDate = next;
      $("mapSingleDateInput").value = next;
      state.mapCalMonth = next.slice(0, 7);
      renderMapCalendar();
      refreshMapData(true);
    });
    $("mapNextDayBtn").addEventListener("click", () => {
      const next = stepActiveDate(state.selectedSingleDate, 1);
      state.selectedSingleDate = next;
      $("mapSingleDateInput").value = next;
      state.mapCalMonth = next.slice(0, 7);
      renderMapCalendar();
      refreshMapData(true);
    });
    $("mapReplayDayBtn").addEventListener("click", () => {
      startReplayForDate(state.selectedSingleDate, "main");
    });

    // Map layer toggles & collapse
    ["layerRoutes", "layerPlaces", "layerParking"].forEach((id) => {
      $(id).addEventListener("change", syncLayerVisibility);
    });
    $("layerHeatmap").addEventListener("change", () => refreshMapData(false));
    $("layerRaw").addEventListener("change", () => refreshMapData(false));
    $("toggleAllModesBtn").addEventListener("click", () => {
      const selectAll = state.selectedModes.size < state.allModes.length;
      state.selectedModes = selectAll ? new Set(state.allModes) : new Set();
      document.querySelectorAll(".mode-pill").forEach((p) => p.classList.toggle("active", selectAll));
      refreshMapData(false);
    });
    $("fitBoundsBtn").addEventListener("click", () => refreshMapData(true));
    $("collapsePanelBtn").addEventListener("click", () => {
      $("mapPanel").classList.add("collapsed");
      $("openPanelBtn").classList.remove("hidden");
    });
    $("openPanelBtn").addEventListener("click", () => {
      $("mapPanel").classList.remove("collapsed");
      $("openPanelBtn").classList.add("hidden");
    });

    // Insights controls
    $("resolvePlacesBtn").addEventListener("click", resolveTopPlacesBatch);
    $("insCalPrev").addEventListener("click", () => {
      state.insCalMonth = stepMonthStr(state.insCalMonth, -1);
      renderInsightsCalendar();
    });
    $("insCalNext").addEventListener("click", () => {
      state.insCalMonth = stepMonthStr(state.insCalMonth, 1);
      renderInsightsCalendar();
    });
    document.querySelectorAll("#trendGrainSeg button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#trendGrainSeg button").forEach((b) => b.classList.remove("on"));
        btn.classList.add("on");
        state.trendGrain = btn.dataset.grain;
        renderMonthlyChart();
      });
    });

    // Places Directory controls
    let searchTimer = null;
    $("placesSearchInput").addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadPlacesDirectory, 180);
    });
    document.querySelectorAll("#placesTypeSeg button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#placesTypeSeg button").forEach((b) => b.classList.remove("on"));
        btn.classList.add("on");
        state.placesFilterType = btn.dataset.ptype;
        loadPlacesDirectory();
      });
    });

    // Day Story controls
    $("dailyDateInput").addEventListener("change", (e) => {
      state.dailyCalMonth = e.target.value.slice(0, 7);
      renderDailyCalendar();
      loadDayStory(e.target.value);
    });
    $("prevDayBtn").addEventListener("click", () => {
      const next = stepActiveDate($("dailyDateInput").value, -1);
      $("dailyDateInput").value = next;
      state.dailyCalMonth = next.slice(0, 7);
      renderDailyCalendar();
      loadDayStory(next);
    });
    $("nextDayBtn").addEventListener("click", () => {
      const next = stepActiveDate($("dailyDateInput").value, 1);
      $("dailyDateInput").value = next;
      state.dailyCalMonth = next.slice(0, 7);
      renderDailyCalendar();
      loadDayStory(next);
    });
    $("toggleDailyCalBtn").addEventListener("click", () => {
      $("dailyCalendarDrawer").classList.toggle("hidden");
      renderDailyCalendar();
    });
    $("replayDayOnMapBtn").addEventListener("click", () => {
      startReplayForDate($("dailyDateInput").value, "daily");
    });
    $("openDayInMainMapBtn").addEventListener("click", () => {
      const d = $("dailyDateInput").value;
      state.dateMode = "day";
      state.selectedSingleDate = d;
      $("mapSingleDateInput").value = d;
      state.mapCalMonth = d.slice(0, 7);
      document.querySelectorAll("#dateModeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.dmode === "day"));
      $("dateRangeBox").classList.add("hidden");
      $("singleDayBox").classList.remove("hidden");
      renderMapCalendar();
      switchView("map");
      refreshMapData(true);
    });

    // Main Replay Bar controls
    $("replayPrevDay").addEventListener("click", () => {
      const next = stepActiveDate(state.replay.date, -1);
      state.selectedSingleDate = next;
      $("mapSingleDateInput").value = next;
      startReplayForDate(next, "main");
    });
    $("replayNextDay").addEventListener("click", () => {
      const next = stepActiveDate(state.replay.date, 1);
      state.selectedSingleDate = next;
      $("mapSingleDateInput").value = next;
      startReplayForDate(next, "main");
    });
    $("replayPlayPause").addEventListener("click", () => {
      if (state.replay.index >= state.replay.frames.length - 1) state.replay.index = 0;
      state.replay.playing = !state.replay.playing;
      $("replayBtnText").textContent = state.replay.playing ? "Pause" : "Play";
      $("replayPlayIcon").classList.toggle("hidden", state.replay.playing);
      $("replayPauseIcon").classList.toggle("hidden", !state.replay.playing);
      if (state.replay.playing) runReplayLoop();
    });
    $("replaySpeed").addEventListener("change", () => {
      if (state.replay.playing) runReplayLoop();
    });
    $("replayScrubber").addEventListener("input", (e) => {
      state.replay.index = Number(e.target.value);
      updateReplayFrame();
    });
    $("replayClose").addEventListener("click", stopReplay);

    // Daily Replay Bar controls & Walkthrough Preferences
    $("dailyReplayPrevDay").addEventListener("click", async () => {
      const next = stepActiveDate(state.replay.date || $("dailyDateInput").value, -1);
      $("dailyDateInput").value = next;
      state.dailyCalMonth = next.slice(0, 7);
      renderDailyCalendar();
      await loadDayStory(next);
      startReplayForDate(next, "daily");
    });
    $("dailyReplayNextDay").addEventListener("click", async () => {
      const next = stepActiveDate(state.replay.date || $("dailyDateInput").value, 1);
      $("dailyDateInput").value = next;
      state.dailyCalMonth = next.slice(0, 7);
      renderDailyCalendar();
      await loadDayStory(next);
      startReplayForDate(next, "daily");
    });
    $("replayPrefsToggle").addEventListener("click", () => $("replayPrefsDrawer").classList.toggle("hidden"));
    $("dailyReplayPrefsToggle").addEventListener("click", () => $("dailyReplayPrefsDrawer").classList.toggle("hidden"));
    document.querySelectorAll("[data-pref-cam] button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.walkPrefs.camera = btn.dataset.cam;
        localStorage.setItem("atlaspulse_walk_cam", btn.dataset.cam);
        syncWalkPrefButtons();
        const targetMap = state.replay.target === "daily" ? state.dailyMap : state.mainMap;
        if (targetMap && state.walkPrefs.camera === "overview" && state.replay.polyline) {
          targetMap.fitBounds(state.replay.polyline.getBounds().pad(0.15));
        } else {
          updateReplayFrame();
        }
      });
    });
    document.querySelectorAll("[data-pref-trail] button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.walkPrefs.trail = btn.dataset.trail;
        localStorage.setItem("atlaspulse_walk_trail", btn.dataset.trail);
        syncWalkPrefButtons();
        if (state.replay.polyline) {
          const isProg = state.walkPrefs.trail === "progressive";
          state.replay.polyline.setStyle({
            color: isProg ? "#86868b" : "#e98a00",
            weight: isProg ? 3 : 4.5,
            dashArray: isProg ? "5,6" : null,
            opacity: isProg ? 0.45 : 0.88,
          });
        }
        updateReplayFrame();
      });
    });
    $("dailyReplayPlayPause").addEventListener("click", () => {
      if (state.replay.index >= state.replay.frames.length - 1) state.replay.index = 0;
      state.replay.playing = !state.replay.playing;
      $("dailyReplayPlayPause").textContent = state.replay.playing ? "Pause" : "Play";
      if (state.replay.playing) runReplayLoop();
    });
    $("dailyReplaySpeed").addEventListener("change", () => {
      if (state.replay.playing) runReplayLoop();
    });
    $("dailyReplayScrubber").addEventListener("input", (e) => {
      state.replay.index = Number(e.target.value);
      updateReplayFrame();
    });
    $("dailyReplayClose").addEventListener("click", stopReplay);

    // Place History Modal
    $("phCloseBtn").addEventListener("click", () => $("placeHistoryModal").classList.add("hidden"));
    $("placeHistoryModal").addEventListener("click", (e) => {
      if (e.target === $("placeHistoryModal")) $("placeHistoryModal").classList.add("hidden");
    });

    // Rename Modal
    $("renameCancelBtn").addEventListener("click", () => $("renameModal").classList.add("hidden"));
    $("renameSaveBtn").addEventListener("click", () => saveRename($("renameInput").value.trim()));
    $("renameClearBtn").addEventListener("click", () => saveRename(""));
    $("renameInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") saveRename($("renameInput").value.trim());
    });
  }

  bindEvents();
})();
