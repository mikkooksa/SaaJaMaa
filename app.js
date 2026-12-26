(() => {
  'use strict';

  // ==================== Configuration ====================
  const SAMPLE_INTERVAL_M = 50000; // ~50 km
  const DIGITRAFFIC_HEADER = { 'Digitraffic-User': 'Matkasaa/1.0' };
  const STORAGE_KEY = 'matkasaa_last_route_v1';

  const QUICK_ROUTES = {
    'hel-tre': {
      origin: { lat: 60.1699, lon: 24.9384, label: 'Helsinki' },
      dest: { lat: 61.4978, lon: 23.7610, label: 'Tampere' }
    },
    'hel-oul': {
      origin: { lat: 60.1699, lon: 24.9384, label: 'Helsinki' },
      dest: { lat: 65.0121, lon: 25.4651, label: 'Oulu' }
    },
    'tku-jkl': {
      origin: { lat: 60.4518, lon: 22.2666, label: 'Turku' },
      dest: { lat: 62.2426, lon: 25.7473, label: 'Jyväskylä' }
    }
  };

  // Official FMI WeatherSymbol3 table (41-53 = snow, 71-83 = sleet)
  const FMI_SYMBOLS = {
    1:  { day: '☀️', night: '🌙', text: 'Selkeää' },
    2:  { day: '⛅', night: '☁️', text: 'Puolipilvistä' },
    3:  { day: '☁️', night: '☁️', text: 'Pilvistä' },
    21: { day: '🌦️', night: '🌧️', text: 'Heikkoja sadekuuroja' },
    22: { day: '🌧️', night: '🌧️', text: 'Sadekuuroja' },
    23: { day: '🌧️', night: '🌧️', text: 'Voimakkaita sadekuuroja' },
    31: { day: '🌦️', night: '🌧️', text: 'Heikkoa vesisadetta' },
    32: { day: '🌧️', night: '🌧️', text: 'Vesisadetta' },
    33: { day: '🌧️', night: '🌧️', text: 'Voimakasta vesisadetta' },
    41: { day: '🌨️', night: '🌨️', text: 'Heikkoja lumikuuroja' },
    42: { day: '❄️', night: '❄️', text: 'Lumikuuroja' },
    43: { day: '❄️', night: '❄️', text: 'Voimakkaita lumikuuroja' },
    51: { day: '🌨️', night: '🌨️', text: 'Heikkoa lumisadetta' },
    52: { day: '❄️', night: '❄️', text: 'Lumisadetta' },
    53: { day: '❄️', night: '❄️', text: 'Voimakasta lumisadetta' },
    61: { day: '⛈️', night: '⛈️', text: 'Ukkoskuuroja' },
    62: { day: '⛈️', night: '⛈️', text: 'Voimakkaita ukkoskuuroja' },
    63: { day: '⛈️', night: '⛈️', text: 'Ukkosta' },
    64: { day: '⛈️', night: '⛈️', text: 'Voimakasta ukkosta' },
    71: { day: '🌨️', night: '🌨️', text: 'Heikkoja räntäkuuroja' },
    72: { day: '🌨️', night: '🌨️', text: 'Räntäkuuroja' },
    73: { day: '🌨️', night: '🌨️', text: 'Voimakkaita räntäkuuroja' },
    81: { day: '🌨️', night: '🌨️', text: 'Heikkoa räntäsadetta' },
    82: { day: '🌨️', night: '🌨️', text: 'Räntäsadetta' },
    83: { day: '🌨️', night: '🌨️', text: 'Voimakasta räntäsadetta' },
    91: { day: '🌫️', night: '🌫️', text: 'Utua' },
    92: { day: '🌫️', night: '🌫️', text: 'Sumua' }
  };

  const SITUATION_META = {
    TRAFFIC_ANNOUNCEMENT: { label: 'Liikennetiedote', color: '#ef4444' },
    ROAD_WORK:            { label: 'Tietyö', color: '#f59e0b' },
    WEIGHT_RESTRICTION:   { label: 'Painorajoitus', color: '#a855f7' },
    EXEMPTED_TRANSPORT:   { label: 'Erikoiskuljetus', color: '#a855f7' }
  };

  // ==================== State ====================
  const state = {
    origin: null,     // { lat, lon, label }
    dest: null,       // { lat, lon, label }
    vias: [],         // [{ id, lat, lon, label, inputVal, etaText }]
    nextViaSeq: 1,
    pickMode: null,   // 'origin' | 'dest' | 'via:<id>' | null
    activeTab: 'all',
    isLoading: false,
    refreshNonce: Date.now(),
    routeData: null,  // { polyline, totalDist, totalDur, waypoints, disruptions, roadNumbers }
    caches: {
      camStations: null,       // GeoJSON features
      camDetails: new Map(),   // id -> { detail, data }
      trafficMessages: null    // GeoJSON features
    }
  };

  // ==================== DOM References ====================
  const el = {
    originInput: document.getElementById('originInput'),
    destInput: document.getElementById('destInput'),
    originSuggestions: document.getElementById('originSuggestions'),
    destSuggestions: document.getElementById('destSuggestions'),
    originCoords: document.getElementById('originCoords'),
    destCoords: document.getElementById('destCoords'),
    originGpsBtn: document.getElementById('originGpsBtn'),
    destGpsBtn: document.getElementById('destGpsBtn'),
    originMapBtn: document.getElementById('originMapBtn'),
    destMapBtn: document.getElementById('destMapBtn'),
    viaPointsList: document.getElementById('viaPointsList'),
    addViaBtn: document.getElementById('addViaBtn'),
    swapBtn: document.getElementById('swapBtn'),
    departureInput: document.getElementById('departureInput'),
    searchRouteBtn: document.getElementById('searchRouteBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    lastUpdated: document.getElementById('lastUpdated'),
    statusBanner: document.getElementById('statusBanner'),
    routeSummary: document.getElementById('routeSummary'),
    sumDistance: document.getElementById('sumDistance'),
    sumDuration: document.getElementById('sumDuration'),
    sumArrival: document.getElementById('sumArrival'),
    sumDisruptions: document.getElementById('sumDisruptions'),
    summaryRoads: document.getElementById('summaryRoads'),
    viewTabs: document.getElementById('viewTabs'),
    tabWeatherCount: document.getElementById('tabWeatherCount'),
    tabDisruptionCount: document.getElementById('tabDisruptionCount'),
    disruptionsSection: document.getElementById('disruptionsSection'),
    disruptionsBadge: document.getElementById('disruptionsBadge'),
    disruptionsList: document.getElementById('disruptionsList'),
    waypointsSection: document.getElementById('waypointsSection'),
    waypointsBadge: document.getElementById('waypointsBadge'),
    waypointsList: document.getElementById('waypointsList'),
    mapDiv: document.getElementById('map'),
    mapPickBanner: document.getElementById('mapPickBanner'),
    mapPickText: document.getElementById('mapPickText'),
    cancelMapPickBtn: document.getElementById('cancelMapPickBtn'),
    toggleWeather: document.getElementById('toggleWeather'),
    toggleCameras: document.getElementById('toggleCameras'),
    toggleDisruptions: document.getElementById('toggleDisruptions'),
    toggleFuel: document.getElementById('toggleFuel'),
    locateMeBtn: document.getElementById('locateMeBtn'),
    fitRouteBtn: document.getElementById('fitRouteBtn'),
    appLayout: document.getElementById('appLayout'),
    togglePanelBtn: document.getElementById('togglePanelBtn'),
    lightbox: document.getElementById('lightbox'),
    lightboxTitle: document.getElementById('lightboxTitle'),
    lightboxMeta: document.getElementById('lightboxMeta'),
    lightboxPresets: document.getElementById('lightboxPresets'),
    lightboxImg: document.getElementById('lightboxImg'),
    lightboxClose: document.getElementById('lightboxClose')
  };

  // ==================== Map Initialization (OpenStreetMap) ====================
  const map = L.map('map', { zoomControl: true }).setView([62.4, 25.7], 6);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);

  const layers = {
    endpoints: L.layerGroup().addTo(map),
    myLocation: L.layerGroup().addTo(map),
    route: L.layerGroup().addTo(map),
    weather: L.layerGroup().addTo(map),
    cameras: L.layerGroup().addTo(map),
    fuel: L.layerGroup().addTo(map),
    disruptions: L.layerGroup().addTo(map)
  };

  let originMarker = null;
  let destMarker = null;
  const viaMarkers = new Map(); // viaId -> L.Marker

  function viaLetter(idx) {
    // C, D, E, F, ... Z, then V25...
    if (idx < 24) return String.fromCharCode(67 + idx);
    return `V${idx + 1}`;
  }

  function updateAddViaBtnLabel() {
    if (!el.addViaBtn) return;
    const nextL = viaLetter(state.vias.length);
    el.addViaBtn.textContent = `+ Lisää välietappi (${nextL})`;
  }

  // ==================== Utilities ====================
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setStatus(message, type = 'info') {
    if (!message) {
      el.statusBanner.hidden = true;
      return;
    }
    el.statusBanner.textContent = message;
    el.statusBanner.className = `status-banner ${type}`;
    el.statusBanner.hidden = false;
  }

  function toDatetimeLocalValue(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function getDepartureDate() {
    const val = el.departureInput.value;
    if (val) {
      const parsed = new Date(val);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  }

  function formatDurationFi(seconds) {
    const totalMin = Math.round(seconds / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0) return `${m} min`;
    return `${h} h ${m} min`;
  }

  function formatTimeFi(date) {
    return date.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
  }

  function formatDateShortFi(date) {
    const days = ['su', 'ma', 'ti', 'ke', 'to', 'pe', 'la'];
    return `${days[date.getDay()]} ${date.getDate()}.${date.getMonth() + 1}.`;
  }

  function formatIsoLocalFi(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getDate()}.${d.getMonth() + 1}. klo ${formatTimeFi(d)}`;
  }

  function windDirToText(deg) {
    if (deg == null || Number.isNaN(deg)) return '';
    const dirs = ['P', 'Ko', 'I', 'Ka', 'E', 'Lo', 'L', 'Lu'];
    return dirs[Math.round(((deg % 360) / 45)) % 8];
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Fast equirectangular distance in meters from point P to segment AB
  function pointToSegmentMeters(pLat, pLon, aLat, aLon, bLat, bLon) {
    const cosLat = Math.cos(((aLat + bLat) * 0.5) * Math.PI / 180);
    const kx = 111320 * cosLat;
    const ky = 110540;
    const px = pLon * kx, py = pLat * ky;
    const ax = aLon * kx, ay = aLat * ky;
    const bx = bLon * kx, by = bLat * ky;
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    }
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    return { dist: Math.hypot(px - cx, py - cy), t };
  }

  // Extract Finnish national/regional road numbers (e.g., Vt 4, Kt 51, St 110, 3, E75;4 -> [4])
  function extractFinnishRoadNumbers(refStr, nameStr) {
    const nums = new Set();
    const combined = `${refStr || ''} ${nameStr || ''}`;
    // Split semicolon/comma separated OSM refs like "E75;4" or "Vt 4; E75"
    const tokens = combined.split(/[;,/]+/);
    for (const raw of tokens) {
      const tok = raw.trim();
      if (!tok) continue;
      // Ignore pure European route codes like "E75", "E18", "E8"
      if (/^E\s*\d+$/i.test(tok)) continue;
      // Standalone number from OSRM ref like "3", "4", "51", "101"
      if (/^\d{1,5}$/.test(tok)) {
        nums.add(parseInt(tok, 10));
        continue;
      }
      // Finnish road prefixes in name or ref
      const m = tok.match(/\b(?:vt|kt|st|mt|valtatie|kantatie|seututie|yhdystie|tie)\s*(\d{1,5})\b/i);
      if (m) nums.add(parseInt(m[1], 10));
      // Kehä I / II / III
      if (/kehä\s*i\b/i.test(tok) && !/kehä\s*ii/i.test(tok)) nums.add(101);
      if (/kehä\s*ii\b/i.test(tok) && !/kehä\s*iii/i.test(tok)) nums.add(102);
      if (/kehä\s*iii\b/i.test(tok)) nums.add(50);
    }
    return [...nums];
  }

  function extractRoadNumberFromCamName(camName) {
    if (!camName) return null;
    const m = camName.match(/^(?:vt|kt|st|mt|tie)(\d{1,5})(?:_|$)/i);
    if (m) return parseInt(m[1], 10);
    return null;
  }

  function formatRoadBadge(roadNum) {
    if (!roadNum) return '';
    if (roadNum <= 29) return `Vt ${roadNum}`;
    if (roadNum <= 99) return `Kt ${roadNum}`;
    if (roadNum <= 999) return `St ${roadNum}`;
    return `Tie ${roadNum}`;
  }

  async function mapPool(items, concurrency, fn) {
    const results = new Array(items.length);
    let idx = 0;
    async function worker() {
      while (idx < items.length) {
        const i = idx++;
        results[i] = await fn(items[i], i);
      }
    }
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, worker);
    await Promise.all(workers);
    return results;
  }

  // ==================== Point Selection (Address, GPS, Map) ====================
  function setPoint(which, point, { pan = true, updateInput = true } = {}) {
    state[which] = { lat: point.lat, lon: point.lon, label: point.label };
    const input = which === 'origin' ? el.originInput : el.destInput;
    const hint = which === 'origin' ? el.originCoords : el.destCoords;
    if (updateInput) input.value = point.label;
    hint.textContent = `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`;

    const icon = L.divIcon({
      className: '',
      html: `<div class="marker-ab ${which === 'origin' ? 'marker-a' : 'marker-b'}">${which === 'origin' ? 'A' : 'B'}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    });

    if (which === 'origin') {
      if (originMarker) layers.endpoints.removeLayer(originMarker);
      originMarker = L.marker([point.lat, point.lon], { icon, draggable: true, zIndexOffset: 900 })
        .addTo(layers.endpoints)
        .bindTooltip(`Lähtö: ${escapeHtml(point.label)}`);
      originMarker.on('dragend', async () => {
        const ll = originMarker.getLatLng();
        const label = await reverseGeocodeLabel(ll.lat, ll.lng);
        setPoint('origin', { lat: ll.lat, lon: ll.lng, label }, { pan: false });
        if (state.origin && state.dest && state.routeData) runRouteSearch(false);
      });
    } else {
      if (destMarker) layers.endpoints.removeLayer(destMarker);
      destMarker = L.marker([point.lat, point.lon], { icon, draggable: true, zIndexOffset: 900 })
        .addTo(layers.endpoints)
        .bindTooltip(`Kohde: ${escapeHtml(point.label)}`);
      destMarker.on('dragend', async () => {
        const ll = destMarker.getLatLng();
        const label = await reverseGeocodeLabel(ll.lat, ll.lng);
        setPoint('dest', { lat: ll.lat, lon: ll.lng, label }, { pan: false });
        if (state.origin && state.dest && state.routeData) runRouteSearch(false);
      });
    }

    if (pan && !state.routeData) {
      map.setView([point.lat, point.lon], Math.max(map.getZoom(), 9));
    }
    saveLastPoints();
  }

  function setPickMode(mode) {
    state.pickMode = mode;
    el.originMapBtn.classList.toggle('active', mode === 'origin');
    el.destMapBtn.classList.toggle('active', mode === 'dest');
    el.viaPointsList.querySelectorAll('[data-via-map]').forEach(btn => {
      btn.classList.toggle('active', mode === `via:${btn.dataset.viaMap}`);
    });
    el.mapDiv.classList.toggle('pick-mode', Boolean(mode));
    if (mode) {
      if (mode === 'origin') {
        el.mapPickText.textContent = 'Klikkaa kartalta lähtöpiste (A)';
      } else if (mode === 'dest') {
        el.mapPickText.textContent = 'Klikkaa kartalta kohde (B)';
      } else if (mode.startsWith('via:')) {
        const vid = mode.slice(4);
        const idx = state.vias.findIndex(v => v.id === vid);
        const letter = idx >= 0 ? viaLetter(idx) : 'C';
        el.mapPickText.textContent = `Klikkaa kartalta välietappi (${letter})`;
      }
      el.mapPickBanner.hidden = false;
    } else {
      el.mapPickBanner.hidden = true;
    }
  }

  // ==================== Via-Points (C, D, E, F...) Management ====================
  function syncViaMarkers() {
    for (const marker of viaMarkers.values()) {
      layers.endpoints.removeLayer(marker);
    }
    viaMarkers.clear();

    state.vias.forEach((via, idx) => {
      if (via.lat == null || via.lon == null) return;
      const letter = viaLetter(idx);
      const icon = L.divIcon({
        className: '',
        html: `<div class="marker-ab marker-via">${escapeHtml(letter)}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15]
      });

      const tip = `Välietappi ${letter}: ${escapeHtml(via.label || `${via.lat.toFixed(4)}, ${via.lon.toFixed(4)}`)}${via.etaText ? ` (${escapeHtml(via.etaText)})` : ''}`;
      const marker = L.marker([via.lat, via.lon], { icon, draggable: true, zIndexOffset: 880 })
        .addTo(layers.endpoints)
        .bindTooltip(tip);

      const popEl = document.createElement('div');
      popEl.className = 'popup-box';
      popEl.innerHTML = `
        <h4>Välietappi ${escapeHtml(letter)}</h4>
        <p>${escapeHtml(via.label || `${via.lat.toFixed(4)}, ${via.lon.toFixed(4)}`)}</p>
        ${via.etaText ? `<p style="color:#93c5fd;">${escapeHtml(via.etaText)}</p>` : ''}
        <p style="font-size:11px;color:#94a3b8;">Voit siirtää pistettä raahaamalla kartalla.</p>
        <div class="popup-actions">
          <button type="button" class="popup-btn secondary" data-del-via="${escapeHtml(via.id)}">Poista etappi (${escapeHtml(letter)})</button>
        </div>
      `;
      popEl.querySelector('[data-del-via]').addEventListener('click', () => {
        map.closePopup();
        removeViaPoint(via.id);
      });
      marker.bindPopup(popEl);

      marker.on('dragend', async () => {
        const ll = marker.getLatLng();
        const label = await reverseGeocodeLabel(ll.lat, ll.lng);
        setViaPoint(via.id, { lat: ll.lat, lon: ll.lng, label }, { pan: false });
        if (state.origin && state.dest && state.routeData) runRouteSearch(false);
      });

      viaMarkers.set(via.id, marker);
    });
  }

  function renderViaPointsList() {
    updateAddViaBtnLabel();
    el.viaPointsList.innerHTML = state.vias.map((via, idx) => {
      const letter = viaLetter(idx);
      const coordParts = [];
      if (via.lat != null && via.lon != null) {
        coordParts.push(`${via.lat.toFixed(4)}, ${via.lon.toFixed(4)}`);
      }
      if (via.etaText) coordParts.push(via.etaText);
      const isPickActive = state.pickMode === `via:${via.id}`;

      return `
        <div class="via-item" data-via-id="${escapeHtml(via.id)}">
          <div class="via-item-head">
            <label for="via-input-${escapeHtml(via.id)}">Välietappi (${escapeHtml(letter)})</label>
            <div class="via-item-controls">
              <button type="button" class="btn-mini" data-via-move="up" data-via-id="${escapeHtml(via.id)}" ${idx === 0 ? 'disabled' : ''} title="Siirrä ylemmäs" aria-label="Siirrä välietappia ${escapeHtml(letter)} ylemmäs">↑</button>
              <button type="button" class="btn-mini" data-via-move="down" data-via-id="${escapeHtml(via.id)}" ${idx === state.vias.length - 1 ? 'disabled' : ''} title="Siirrä alemmas" aria-label="Siirrä välietappia ${escapeHtml(letter)} alemmas">↓</button>
              <button type="button" class="btn-mini danger" data-via-remove="${escapeHtml(via.id)}" title="Poista välietappi" aria-label="Poista välietappi ${escapeHtml(letter)}">✕</button>
            </div>
          </div>
          <div class="input-row">
            <div class="autocomplete-wrap">
              <span class="pin-dot pin-via" aria-hidden="true">${escapeHtml(letter)}</span>
              <input id="via-input-${escapeHtml(via.id)}" type="text" value="${escapeHtml(via.inputVal ?? via.label ?? '')}" placeholder="Välietapin osoite tai valitse kartalta..." autocomplete="off">
              <div id="via-sug-${escapeHtml(via.id)}" class="suggestions" role="listbox" hidden></div>
            </div>
            <button type="button" class="btn-icon" data-via-gps="${escapeHtml(via.id)}" title="Käytä omaa sijaintia (GPS)" aria-label="Käytä omaa sijaintia välietapille ${escapeHtml(letter)}">📍</button>
            <button type="button" class="btn-icon ${isPickActive ? 'active' : ''}" data-via-map="${escapeHtml(via.id)}" title="Valitse välietappi kartalta" aria-label="Valitse välietappi ${escapeHtml(letter)} kartalta">🗺️</button>
          </div>
          <div id="via-coords-${escapeHtml(via.id)}" class="coord-hint">${escapeHtml(coordParts.join(' · '))}</div>
        </div>
      `;
    }).join('');

    // Wire autocomplete for each rendered via input
    state.vias.forEach(via => {
      const inp = document.getElementById(`via-input-${via.id}`);
      const box = document.getElementById(`via-sug-${via.id}`);
      if (inp && box) setupViaAutocomplete(via.id, inp, box);
    });
  }

  function addViaPoint(point = null, { focus = true, autoRoute = false } = {}) {
    const id = `via_${state.nextViaSeq++}`;
    const via = {
      id,
      lat: point?.lat ?? null,
      lon: point?.lon ?? null,
      label: point?.label ?? '',
      inputVal: point?.label ?? '',
      etaText: ''
    };
    state.vias.push(via);
    renderViaPointsList();
    syncViaMarkers();
    saveLastPoints();
    if (focus) {
      const inp = document.getElementById(`via-input-${id}`);
      if (inp) inp.focus();
    }
    if (autoRoute && state.origin && state.dest && state.routeData) {
      runRouteSearch(false);
    }
    return via;
  }

  function setViaPoint(viaId, point, { pan = true, updateInput = true } = {}) {
    const via = state.vias.find(v => v.id === viaId);
    if (!via) return;
    via.lat = point.lat;
    via.lon = point.lon;
    via.label = point.label;
    via.inputVal = point.label;
    via.etaText = '';

    const inp = document.getElementById(`via-input-${viaId}`);
    const hint = document.getElementById(`via-coords-${viaId}`);
    if (inp && updateInput) inp.value = point.label;
    if (hint) hint.textContent = `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`;

    syncViaMarkers();
    if (pan && !state.routeData) {
      map.setView([point.lat, point.lon], Math.max(map.getZoom(), 9));
    }
    saveLastPoints();
  }

  function removeViaPoint(viaId) {
    const idx = state.vias.findIndex(v => v.id === viaId);
    if (idx < 0) return;
    const hadCoords = state.vias[idx].lat != null;
    state.vias.splice(idx, 1);
    if (state.pickMode === `via:${viaId}`) setPickMode(null);
    renderViaPointsList();
    syncViaMarkers();
    saveLastPoints();
    if (hadCoords && state.origin && state.dest && state.routeData) {
      runRouteSearch(false);
    }
  }

  function moveViaPoint(viaId, direction) {
    const idx = state.vias.findIndex(v => v.id === viaId);
    if (idx < 0) return;
    const target = direction === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= state.vias.length) return;
    const [item] = state.vias.splice(idx, 1);
    state.vias.splice(target, 0, item);
    renderViaPointsList();
    syncViaMarkers();
    saveLastPoints();
    if (state.origin && state.dest && state.routeData) {
      runRouteSearch(false);
    }
  }

  function clearAllVias() {
    state.vias = [];
    if (state.pickMode && state.pickMode.startsWith('via:')) setPickMode(null);
    renderViaPointsList();
    syncViaMarkers();
    saveLastPoints();
  }

  function setupViaAutocomplete(viaId, inputEl, boxEl) {
    let timer = null;
    let lastResults = [];
    const hide = () => { boxEl.hidden = true; };

    inputEl.addEventListener('input', () => {
      const via = state.vias.find(v => v.id === viaId);
      if (via) {
        via.inputVal = inputEl.value;
        if (via.lat != null && inputEl.value.trim() !== via.label) {
          via.lat = null;
          via.lon = null;
          via.label = '';
          via.etaText = '';
          const hint = document.getElementById(`via-coords-${viaId}`);
          if (hint) hint.textContent = '';
          syncViaMarkers();
          saveLastPoints();
        }
      }
      clearTimeout(timer);
      const q = inputEl.value.trim();
      if (q.length < 2) { hide(); return; }
      timer = setTimeout(async () => {
        const results = await geocodeSearch(q);
        lastResults = results;
        if (!results.length) { hide(); return; }
        boxEl.innerHTML = results.map((r, i) => `
          <div class="suggestion-item" role="option" data-idx="${i}">
            <span class="suggestion-main">${escapeHtml(r.main)}</span>
            ${r.sub ? `<span class="suggestion-sub">${escapeHtml(r.sub)}</span>` : ''}
          </div>
        `).join('');
        boxEl.hidden = false;
      }, 300);
    });

    boxEl.addEventListener('mousedown', ev => {
      const item = ev.target.closest('.suggestion-item');
      if (!item) return;
      ev.preventDefault();
      const chosen = lastResults[Number(item.dataset.idx)];
      if (chosen) {
        setViaPoint(viaId, chosen);
        hide();
      }
    });

    inputEl.addEventListener('keydown', async ev => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (!boxEl.hidden && lastResults.length > 0) {
          setViaPoint(viaId, lastResults[0]);
          hide();
        } else if (inputEl.value.trim().length >= 2) {
          const results = await geocodeSearch(inputEl.value.trim());
          if (results.length > 0) {
            setViaPoint(viaId, results[0]);
            hide();
          }
        }
      } else if (ev.key === 'Escape') {
        hide();
      }
    });

    inputEl.addEventListener('blur', () => setTimeout(hide, 160));
  }

  // ==================== User Own Location on Map ====================
  let myLocationMarker = null;
  let myLocationCircle = null;

  function renderMyLocationMarker(lat, lon, accuracy = null, label = null) {
    layers.myLocation.clearLayers();
    const updatedAt = new Date().toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    if (accuracy && accuracy > 15) {
      myLocationCircle = L.circle([lat, lon], {
        radius: Math.min(accuracy, 2500),
        color: '#3b82f6',
        weight: 1.5,
        fillColor: '#3b82f6',
        fillOpacity: 0.14,
        interactive: false
      }).addTo(layers.myLocation);
    }

    myLocationMarker = L.marker([lat, lon], {
      icon: L.divIcon({
        className: '',
        html: '<div class="marker-my-loc" title="Oma sijainti"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      }),
      zIndexOffset: 950
    }).addTo(layers.myLocation);

    const placeText = label || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const accText = accuracy ? ` · ±${Math.round(accuracy)} m` : '';
    myLocationMarker.bindTooltip(`📍 Oma sijainti (${updatedAt})`);

    const popEl = document.createElement('div');
    popEl.className = 'popup-box';
    popEl.innerHTML = `
      <h4>📍 Oma sijainti</h4>
      <p>${escapeHtml(placeText)}</p>
      <p style="font-size:12px;color:#93c5fd;">Päivitetty klo ${escapeHtml(updatedAt)}${escapeHtml(accText)}</p>
      <div class="popup-actions">
        <button type="button" class="popup-btn origin" data-act="set-origin">Lähtöpiste (A)</button>
        <button type="button" class="popup-btn" data-act="refresh-loc">↻ Päivitä</button>
      </div>
    `;
    popEl.querySelector('[data-act="set-origin"]').addEventListener('click', () => {
      map.closePopup();
      setPoint('origin', { lat, lon, label: placeText }, { pan: false });
      if (state.origin && state.dest && state.routeData) runRouteSearch(false);
    });
    popEl.querySelector('[data-act="refresh-loc"]').addEventListener('click', () => {
      map.closePopup();
      updateMyLocation({ pan: true, silent: false });
    });
    myLocationMarker.bindPopup(popEl);
  }

  function updateMyLocation({ pan = true, silent = false } = {}) {
    if (!navigator.geolocation) {
      if (!silent) setStatus('Selaimesi ei tue GPS-paikannusta.', 'error');
      return;
    }
    if (!silent) {
      el.locateMeBtn.disabled = true;
      el.locateMeBtn.textContent = '📍 Haetaan...';
    }
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const { latitude: lat, longitude: lon, accuracy } = pos.coords;
        renderMyLocationMarker(lat, lon, accuracy, null);
        if (pan) {
          map.setView([lat, lon], Math.max(map.getZoom(), 11));
        }
        if (!silent) {
          el.locateMeBtn.disabled = false;
          el.locateMeBtn.textContent = '📍 Päivitä sijainti';
        }
        const label = await reverseGeocodeLabel(lat, lon);
        renderMyLocationMarker(lat, lon, accuracy, label);
      },
      err => {
        if (!silent) {
          el.locateMeBtn.disabled = false;
          el.locateMeBtn.textContent = '📍 Päivitä sijainti';
          setStatus(`Omaa sijaintia ei saatu haettua (${err.message || 'lupa evätty'}).`, 'warn');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  function useGpsForVia(viaId) {
    if (!navigator.geolocation) {
      setStatus('Selaimesi ei tue GPS-paikannusta.', 'error');
      return;
    }
    setStatus('Haetaan omaa sijaintia...', 'info');
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const label = await reverseGeocodeLabel(lat, lon);
        renderMyLocationMarker(lat, lon, pos.coords.accuracy, label);
        setViaPoint(viaId, { lat, lon, label });
        setStatus('');
      },
      err => {
        setStatus(`Sijaintia ei saatu haettua (${err.message || 'lupa evätty'}). Voit valita pisteen myös kartalta.`, 'warn');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  async function geocodeSearch(query) {
    const q = query.trim();
    if (q.length < 2) return [];

    // Try Photon (fast OSM autocomplete) biased toward Finland
    try {
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=62.5&lon=25.5&limit=6`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const items = (data.features || []).map(f => {
          const p = f.properties || {};
          const [lon, lat] = f.geometry.coordinates;
          const main = [p.name, p.street && p.housenumber ? `${p.street} ${p.housenumber}` : p.street]
            .filter(Boolean)
            .filter((v, i, a) => a.indexOf(v) === i)
            .join(', ') || p.city || p.county || q;
          const sub = [p.city || p.town || p.village || p.municipality, p.state, p.country]
            .filter(Boolean)
            .filter(v => v !== main)
            .join(', ');
          const isFi = (p.countrycode || '').toUpperCase() === 'FI';
          return { lat, lon, main, sub, label: sub ? `${main}, ${sub.split(',')[0]}` : main, isFi };
        });
        items.sort((a, b) => Number(b.isFi) - Number(a.isFi));
        if (items.length > 0) return items;
      }
    } catch (_) {
      // Fallback below
    }

    // Fallback to Nominatim (OSM)
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=fi&accept-language=fi&limit=6&q=${encodeURIComponent(q)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        return data.map(item => {
          const parts = item.display_name.split(',').map(s => s.trim());
          return {
            lat: parseFloat(item.lat),
            lon: parseFloat(item.lon),
            main: parts[0],
            sub: parts.slice(1, 3).join(', '),
            label: parts.slice(0, 2).join(', ')
          };
        });
      }
    } catch (_) {
      // ignore
    }
    return [];
  }

  async function reverseGeocodeLabel(lat, lon) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=fi&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const a = data.address || {};
        const place = a.city || a.town || a.village || a.municipality || a.county;
        const road = a.road ? (a.house_number ? `${a.road} ${a.house_number}` : a.road) : null;
        if (road && place) return `${road}, ${place}`;
        if (place) return place;
        if (data.display_name) return data.display_name.split(',').slice(0, 2).join(', ');
      }
    } catch (_) {
      // fallback
    }
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }

  function setupAutocomplete(which, inputEl, boxEl) {
    let timer = null;
    let lastResults = [];

    const hide = () => { boxEl.hidden = true; };

    inputEl.addEventListener('input', () => {
      // Clear resolved coordinates when user edits text manually
      if (state[which] && inputEl.value.trim() !== state[which].label) {
        state[which] = null;
        (which === 'origin' ? el.originCoords : el.destCoords).textContent = '';
      }
      clearTimeout(timer);
      const q = inputEl.value.trim();
      if (q.length < 2) { hide(); return; }
      timer = setTimeout(async () => {
        const results = await geocodeSearch(q);
        lastResults = results;
        if (!results.length) { hide(); return; }
        boxEl.innerHTML = results.map((r, i) => `
          <div class="suggestion-item" role="option" data-idx="${i}">
            <span class="suggestion-main">${escapeHtml(r.main)}</span>
            ${r.sub ? `<span class="suggestion-sub">${escapeHtml(r.sub)}</span>` : ''}
          </div>
        `).join('');
        boxEl.hidden = false;
      }, 300);
    });

    boxEl.addEventListener('mousedown', ev => {
      const item = ev.target.closest('.suggestion-item');
      if (!item) return;
      ev.preventDefault();
      const chosen = lastResults[Number(item.dataset.idx)];
      if (chosen) {
        setPoint(which, chosen);
        hide();
      }
    });

    inputEl.addEventListener('keydown', async ev => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (!boxEl.hidden && lastResults.length > 0) {
          setPoint(which, lastResults[0]);
          hide();
        } else if (inputEl.value.trim().length >= 2) {
          const results = await geocodeSearch(inputEl.value.trim());
          if (results.length > 0) {
            setPoint(which, results[0]);
            hide();
          }
        }
      } else if (ev.key === 'Escape') {
        hide();
      }
    });

    inputEl.addEventListener('blur', () => setTimeout(hide, 160));
  }

  function useGpsFor(which) {
    if (!navigator.geolocation) {
      setStatus('Selaimesi ei tue GPS-paikannusta.', 'error');
      return;
    }
    setStatus('Haetaan omaa sijaintia...', 'info');
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const label = await reverseGeocodeLabel(lat, lon);
        renderMyLocationMarker(lat, lon, pos.coords.accuracy, label);
        setPoint(which, { lat, lon, label });
        setStatus('');
      },
      err => {
        setStatus(`Sijaintia ei saatu haettua (${err.message || 'lupa evätty'}). Voit valita pisteen myös kartalta.`, 'warn');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  // ==================== OSRM Routing & ~50 km Sampling ====================
  async function fetchOsrmRoute(stops) {
    const coordStr = stops.map(s => `${s.lon},${s.lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=true`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Reitityspalvelu vastasi virheellä (${res.status}).`);
    const data = await res.json();
    if (!data.routes || !data.routes.length) {
      throw new Error('Autoreittiä ei löytynyt valittujen pisteiden välille.');
    }
    return data.routes[0];
  }

  function buildDetailedPolyline(route) {
    const points = [];
    let cumDist = 0;
    let cumDur = 0;
    const allRoadNumbers = new Set();

    const steps = route.legs.flatMap(leg => leg.steps || []);
    for (const step of steps) {
      const coords = step.geometry && step.geometry.coordinates ? step.geometry.coordinates : [];
      if (!coords.length) continue;

      const roadNums = extractFinnishRoadNumbers(step.ref, step.name);
      roadNums.forEach(n => allRoadNumbers.add(n));
      const roadLabel = roadNums.length
        ? `${formatRoadBadge(roadNums[0])}${step.name && !step.name.includes(String(roadNums[0])) ? ` (${step.name})` : ''}`
        : (step.name || step.ref || '');

      // Compute raw segment lengths inside this step so we distribute step.duration accurately
      const segLens = [];
      let rawTotal = 0;
      for (let i = 1; i < coords.length; i++) {
        const d = haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
        segLens.push(d);
        rawTotal += d;
      }

      const stepDist = step.distance || rawTotal;
      const stepDur = step.duration || 0;

      for (let i = 0; i < coords.length; i++) {
        const [lon, lat] = coords[i];
        if (i === 0 && points.length > 0) {
          const prev = points[points.length - 1];
          if (Math.abs(prev.lat - lat) < 1e-6 && Math.abs(prev.lon - lon) < 1e-6) {
            if (!prev.roadNums.length && roadNums.length) {
              prev.roadNums = roadNums;
              prev.roadLabel = roadLabel;
            }
            continue;
          }
        }
        if (i > 0) {
          const frac = rawTotal > 0 ? segLens[i - 1] / rawTotal : 1 / Math.max(1, coords.length - 1);
          cumDist += stepDist * frac;
          cumDur += stepDur * frac;
        }
        points.push({ lat, lon, cumDist, cumDur, roadNums, roadLabel });
      }
    }

    // Fallback to overview geometry if steps were somehow empty
    if (points.length < 2 && route.geometry && route.geometry.coordinates) {
      const coords = route.geometry.coordinates;
      let dAcc = 0;
      for (let i = 0; i < coords.length; i++) {
        if (i > 0) dAcc += haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
        const frac = route.distance > 0 ? dAcc / route.distance : 0;
        points.push({
          lat: coords[i][1],
          lon: coords[i][0],
          cumDist: dAcc,
          cumDur: frac * route.duration,
          roadNums: [],
          roadLabel: ''
        });
      }
    }

    return {
      points,
      totalDist: points.length ? points[points.length - 1].cumDist : route.distance,
      totalDur: points.length ? points[points.length - 1].cumDur : route.duration,
      allRoadNumbers: [...allRoadNumbers]
    };
  }

  function interpolatePointAtDistance(polyline, targetDist) {
    const pts = polyline.points;
    if (targetDist <= 0) return { ...pts[0] };
    const last = pts[pts.length - 1];
    if (targetDist >= last.cumDist) return { ...last };

    // Binary search for segment containing targetDist
    let lo = 0, hi = pts.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].cumDist <= targetDist) lo = mid;
      else hi = mid;
    }

    const a = pts[lo];
    const b = pts[hi];
    const span = b.cumDist - a.cumDist;
    const t = span > 0 ? (targetDist - a.cumDist) / span : 0;
    return {
      lat: a.lat + (b.lat - a.lat) * t,
      lon: a.lon + (b.lon - a.lon) * t,
      cumDist: targetDist,
      cumDur: a.cumDur + (b.cumDur - a.cumDur) * t,
      roadNums: b.roadNums.length ? b.roadNums : a.roadNums,
      roadLabel: b.roadLabel || a.roadLabel || ''
    };
  }

  function collectNearbyRoadNumbers(polyline, centerDist, windowMeters = 8000) {
    const nums = new Set();
    for (const p of polyline.points) {
      if (p.cumDist >= centerDist - windowMeters && p.cumDist <= centerDist + windowMeters) {
        for (const n of p.roadNums) nums.add(n);
      }
    }
    return [...nums];
  }

  function sampleRouteWaypoints(polyline, departureDate, originLabel, destLabel) {
    const total = polyline.totalDist;
    const targetDistances = [0];

    if (total > 35000) {
      // Aim for ~50 km spacing with balanced final segment
      const segments = total >= 65000 ? Math.max(2, Math.round(total / SAMPLE_INTERVAL_M)) : 2;
      const step = total / segments;
      for (let i = 1; i < segments; i++) {
        targetDistances.push(step * i);
      }
    }
    targetDistances.push(total);

    return targetDistances.map((dist, idx) => {
      const p = interpolatePointAtDistance(polyline, dist);
      const eta = new Date(departureDate.getTime() + p.cumDur * 1000);
      const isStart = idx === 0;
      const isEnd = idx === targetDistances.length - 1;
      const nearbyRoadNums = collectNearbyRoadNumbers(polyline, dist, 8000);
      const primaryRoad = p.roadNums[0] || nearbyRoadNums[0] || null;

      return {
        index: idx,
        isStart,
        isEnd,
        lat: p.lat,
        lon: p.lon,
        distMeters: dist,
        durSeconds: p.cumDur,
        eta,
        roadNum: primaryRoad,
        nearbyRoadNums,
        roadLabel: p.roadLabel || (primaryRoad ? formatRoadBadge(primaryRoad) : ''),
        placeLabel: isStart ? originLabel : isEnd ? destLabel : (p.roadLabel || `Piste ${Math.round(dist / 1000)} km`),
        weather: null,
        camera: null
      };
    });
  }

  // ==================== Ilmatieteen laitos (FMI Open Data WFS) ====================
  async function fetchFmiForecastForWaypoint(wp) {
    const etaMs = wp.eta.getTime();
    const startDate = new Date(Math.floor((etaMs - 3600000) / 3600000) * 3600000);
    const endDate = new Date(Math.ceil((etaMs + 3600000) / 3600000) * 3600000);
    const fmtIso = d => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

    const params = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'getFeature',
      storedquery_id: 'fmi::forecast::edited::weather::scandinavia::point::simple',
      latlon: `${wp.lat.toFixed(4)},${wp.lon.toFixed(4)}`,
      starttime: fmtIso(startDate),
      endtime: fmtIso(endDate),
      timestep: '60',
      parameters: 'Temperature,WindSpeedMS,HourlyMaximumGust,WindDirection,Precipitation1h,WeatherSymbol3,SmartSymbol,TotalCloudCover,Humidity'
    });

    const url = `https://opendata.fmi.fi/wfs?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`FMI HTTP ${res.status}`);
    const xmlText = await res.text();

    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const elements = doc.getElementsByTagNameNS('*', 'BsWfsElement');
    if (!elements.length) {
      return { unavailable: true, reason: 'Ennuste ei saatavilla tälle ajankohdalle (FMI: n. 9 vrk)' };
    }

    const byTime = new Map();
    for (const node of elements) {
      const tNode = node.getElementsByTagNameNS('*', 'Time')[0];
      const pNode = node.getElementsByTagNameNS('*', 'ParameterName')[0];
      const vNode = node.getElementsByTagNameNS('*', 'ParameterValue')[0];
      if (!tNode || !pNode || !vNode) continue;
      const timeStr = tNode.textContent.trim();
      const paramName = pNode.textContent.trim();
      const valNum = parseFloat(vNode.textContent.trim());
      if (Number.isNaN(valNum)) continue;
      if (!byTime.has(timeStr)) byTime.set(timeStr, {});
      byTime.get(timeStr)[paramName] = valNum;
    }

    if (!byTime.size) {
      return { unavailable: true, reason: 'Ennustetta ei löytynyt tälle ajankohdalle' };
    }

    // Pick forecast hour closest to waypoint ETA
    const sortedTimes = [...byTime.keys()].sort((a, b) =>
      Math.abs(new Date(a).getTime() - etaMs) - Math.abs(new Date(b).getTime() - etaMs)
    );

    const pickVal = key => {
      for (const t of sortedTimes) {
        if (byTime.get(t)[key] !== undefined) return byTime.get(t)[key];
      }
      return null;
    };

    const bestTime = new Date(sortedTimes[0]);
    const symbolCode = Math.round(pickVal('WeatherSymbol3') ?? 3);
    const smartSymbol = pickVal('SmartSymbol');
    const isNight = smartSymbol != null ? smartSymbol >= 100 : (bestTime.getHours() < 6 || bestTime.getHours() >= 21);
    const symInfo = FMI_SYMBOLS[symbolCode] || { day: '🌤️', night: '🌙', text: 'Vaihtelevaa' };

    return {
      unavailable: false,
      forecastTime: bestTime,
      temp: pickVal('Temperature'),
      windSpeed: pickVal('WindSpeedMS'),
      windGust: pickVal('HourlyMaximumGust'),
      windDir: pickVal('WindDirection'),
      precip1h: pickVal('Precipitation1h') ?? 0,
      clouds: pickVal('TotalCloudCover'),
      humidity: pickVal('Humidity'),
      symbolCode,
      icon: isNight ? symInfo.night : symInfo.day,
      description: symInfo.text
    };
  }

  // ==================== Digitraffic Weather Cameras (Same-Road Priority) ====================
  async function getWeathercamStations(forceRefresh = false) {
    if (!forceRefresh && state.caches.camStations) return state.caches.camStations;
    const res = await fetch('https://tie.digitraffic.fi/api/weathercam/v1/stations', {
      headers: DIGITRAFFIC_HEADER
    });
    if (!res.ok) throw new Error(`Digitraffic kamerat HTTP ${res.status}`);
    const data = await res.json();
    const active = (data.features || []).filter(f => {
      const p = f.properties || {};
      const presets = p.presets || [];
      return p.collectionStatus === 'GATHERING' && presets.some(pr => pr.inCollection);
    }).map(f => {
      const [lon, lat] = f.geometry.coordinates;
      const p = f.properties;
      return {
        id: p.id,
        name: p.name || p.id,
        lat,
        lon,
        roadNum: extractRoadNumberFromCamName(p.name),
        presets: (p.presets || []).filter(pr => pr.inCollection)
      };
    });
    state.caches.camStations = active;
    return active;
  }

  async function fetchCameraDetailAndData(stationId, forceRefresh = false) {
    if (!forceRefresh && state.caches.camDetails.has(stationId)) {
      return state.caches.camDetails.get(stationId);
    }
    const [detailRes, dataRes] = await Promise.all([
      fetch(`https://tie.digitraffic.fi/api/weathercam/v1/stations/${stationId}`, { headers: DIGITRAFFIC_HEADER }),
      fetch(`https://tie.digitraffic.fi/api/weathercam/v1/stations/${stationId}/data`, { headers: DIGITRAFFIC_HEADER })
    ]);
    const detail = detailRes.ok ? await detailRes.json() : null;
    const data = dataRes.ok ? await dataRes.json() : null;
    const bundle = { detail, data };
    state.caches.camDetails.set(stationId, bundle);
    return bundle;
  }

  function minDistanceToRouteSegment(lat, lon, polyline, aroundDist, windowMeters = 30000) {
    const pts = polyline.points;
    let best = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      if (a.cumDist < aroundDist - windowMeters) continue;
      if (a.cumDist > aroundDist + windowMeters) break;
      const b = pts[i + 1];
      const { dist } = pointToSegmentMeters(lat, lon, a.lat, a.lon, b.lat, b.lon);
      if (dist < best) best = dist;
    }
    return best;
  }

  function matchBestCameraForWaypoint(wp, stations, polyline) {
    const wpRoads = new Set(wp.nearbyRoadNums || []);
    if (wp.roadNum) wpRoads.add(wp.roadNum);

    const tier1SameRoad = [];
    const tier2OnRoute = [];
    const tier3Nearby = [];

    for (const st of stations) {
      // Quick bounding box pre-filter (~35 km)
      if (Math.abs(st.lat - wp.lat) > 0.35 || Math.abs(st.lon - wp.lon) > 0.75) continue;
      const distWp = haversineMeters(wp.lat, wp.lon, st.lat, st.lon);
      if (distWp > 35000) continue;

      const distRoute = minDistanceToRouteSegment(st.lat, st.lon, polyline, wp.distMeters, 30000);
      const isSameRoad = st.roadNum != null && wpRoads.has(st.roadNum);

      if (isSameRoad && distRoute <= 2000 && distWp <= 25000) {
        tier1SameRoad.push({ st, distWp, distRoute, matchType: 'same-road' });
      } else if (distRoute <= 800 && distWp <= 22000) {
        tier2OnRoute.push({ st, distWp, distRoute, matchType: 'on-route' });
      } else if (distWp <= 30000) {
        tier3Nearby.push({ st, distWp, distRoute, matchType: 'nearby' });
      }
    }

    tier1SameRoad.sort((a, b) => a.distWp - b.distWp);
    tier2OnRoute.sort((a, b) => a.distWp - b.distWp);
    tier3Nearby.sort((a, b) => a.distWp - b.distWp);

    return tier1SameRoad[0] || tier2OnRoute[0] || tier3Nearby[0] || null;
  }

  // ==================== Digitraffic Traffic Messages (All Disruptions on Route) ====================
  async function getTrafficMessages(forceRefresh = false) {
    if (!forceRefresh && state.caches.trafficMessages) return state.caches.trafficMessages;
    const url = 'https://tie.digitraffic.fi/api/traffic-message/v1/messages?inactiveHours=0&includeAreaGeometry=false';
    const res = await fetch(url, { headers: DIGITRAFFIC_HEADER });
    if (!res.ok) throw new Error(`Digitraffic liikennetiedotteet HTTP ${res.status}`);
    const data = await res.json();
    state.caches.trafficMessages = data.features || [];
    return state.caches.trafficMessages;
  }

  function extractFeatureCoords(geometry) {
    if (!geometry || !geometry.coordinates) return [];
    const t = geometry.type;
    if (t === 'Point') return [geometry.coordinates];
    if (t === 'LineString') return geometry.coordinates;
    if (t === 'MultiLineString') return geometry.coordinates.flat();
    if (t === 'Polygon') return geometry.coordinates.flat();
    if (t === 'MultiPolygon') return geometry.coordinates.flat(2);
    return [];
  }

  function matchDisruptionsOnRoute(features, polyline, departureDate) {
    const pts = polyline.points;
    if (pts.length < 2) return [];

    // Compute route bounding box with small margin (~2 km)
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    const padLat = 0.025, padLon = 0.05;

    // Downsample polyline slightly for fast exact-segment distance checks (every ~120 m)
    const fastPts = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      if (pts[i].cumDist - fastPts[fastPts.length - 1].cumDist >= 120) {
        fastPts.push(pts[i]);
      }
    }
    fastPts.push(pts[pts.length - 1]);

    const routeRoadSet = new Set(polyline.allRoadNumbers || []);
    const matched = [];

    for (const feat of features) {
      const coords = extractFeatureCoords(feat.geometry);
      if (!coords.length) continue;

      // Bounding box reject
      let inBbox = false;
      for (const [lon, lat] of coords) {
        if (lat >= minLat - padLat && lat <= maxLat + padLat && lon >= minLon - padLon && lon <= maxLon + padLon) {
          inBbox = true;
          break;
        }
      }
      if (!inBbox) continue;

      const props = feat.properties || {};
      const ann = (props.announcements || []).find(a => a.language === 'FI') || (props.announcements || [])[0];
      if (!ann) continue;

      const roadNum = ann.locationDetails?.roadAddressLocation?.primaryPoint?.roadAddress?.road ?? null;
      const roadMatches = roadNum != null && routeRoadSet.has(roadNum);

      // Sample coordinates of long MultiLineStrings to stay super fast
      const stepIdx = Math.max(1, Math.floor(coords.length / 25));
      let bestDist = Infinity;
      let bestRouteDist = 0;
      let bestRouteDur = 0;
      let bestCoord = coords[0];

      for (let c = 0; c < coords.length; c += stepIdx) {
        const [lon, lat] = coords[c];
        for (let i = 0; i < fastPts.length - 1; i++) {
          const a = fastPts[i];
          const b = fastPts[i + 1];
          // Quick segment bbox check
          if (lat < Math.min(a.lat, b.lat) - 0.012 || lat > Math.max(a.lat, b.lat) + 0.012) continue;
          if (lon < Math.min(a.lon, b.lon) - 0.025 || lon > Math.max(a.lon, b.lon) + 0.025) continue;
          const { dist, t } = pointToSegmentMeters(lat, lon, a.lat, a.lon, b.lat, b.lon);
          if (dist < bestDist) {
            bestDist = dist;
            bestRouteDist = a.cumDist + (b.cumDist - a.cumDist) * t;
            bestRouteDur = a.cumDur + (b.cumDur - a.cumDur) * t;
            bestCoord = [lon, lat];
          }
        }
      }

      // Match threshold: 300 m directly on route, or 750 m if same road number as route
      const threshold = roadMatches ? 750 : 300;
      if (bestDist > threshold) continue;

      // Build readable Finnish description from features, roadWorkPhases, location, comment
      const details = [];
      if (ann.location?.description) details.push(ann.location.description.trim());
      if (ann.features?.length) {
        const featText = ann.features.map(f => f.name).filter(Boolean).join('. ');
        if (featText) details.push(featText);
      }
      if (ann.roadWorkPhases?.length) {
        const workTypes = ann.roadWorkPhases
          .flatMap(ph => (ph.workTypes || []).map(w => w.description))
          .filter(Boolean);
        const restrictions = ann.roadWorkPhases
          .flatMap(ph => (ph.restrictions || []).map(r => r.restriction?.name))
          .filter(Boolean);
        const workParts = [...new Set([...workTypes, ...restrictions])];
        if (workParts.length) details.push(workParts.join(', '));
      }
      if (ann.comment) details.push(ann.comment.trim());

      const midCoord = coords[Math.floor(coords.length / 2)] || bestCoord;
      const startTime = ann.timeAndDuration?.startTime || null;
      const endTime = ann.timeAndDuration?.endTime || null;

      matched.push({
        id: props.situationId || `${bestCoord[0]}_${bestCoord[1]}`,
        situationType: props.situationType || 'TRAFFIC_ANNOUNCEMENT',
        title: (ann.title || 'Liikennetiedote').trim(),
        description: details.join('\n'),
        roadNum,
        startTime,
        endTime,
        lat: midCoord[1],
        lon: midCoord[0],
        geometry: feat.geometry,
        routeDistMeters: bestRouteDist,
        routeEta: new Date(departureDate.getTime() + bestRouteDur * 1000)
      });
    }

    matched.sort((a, b) => a.routeDistMeters - b.routeDistMeters);
    return matched;
  }

  // ==================== Overpass API: Fuel / Service Stations Along Route ====================
  async function fetchFuelStationsAlongRoute(polyline, departureDate) {
    const pts = polyline.points;
    if (pts.length < 2) return [];

    // Split route into up to 10 tight bounding boxes so Overpass spatial index responds in <1s
    const chunkCount = Math.min(10, Math.max(1, Math.ceil(polyline.totalDist / 60000)));
    const chunkSize = Math.max(1, Math.floor(pts.length / chunkCount));
    const clauses = [];
    for (let i = 0; i < pts.length; i += chunkSize) {
      const end = Math.min(pts.length, i + chunkSize + 1);
      let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
      for (let j = i; j < end; j++) {
        const p = pts[j];
        if (p.lat < s) s = p.lat;
        if (p.lat > n) n = p.lat;
        if (p.lon < w) w = p.lon;
        if (p.lon > e) e = p.lon;
      }
      s -= 0.02; n += 0.02; w -= 0.04; e += 0.04;
      clauses.push(
        `node["amenity"="fuel"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});` +
        `way["amenity"="fuel"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});`
      );
    }

    const query = `[out:json][timeout:15];(${clauses.join('')});out center tags;`;
    const endpoints = [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter'
    ];

    let elements = null;
    for (const ep of endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch(ep, {
          method: 'POST',
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: 'data=' + encodeURIComponent(query),
          signal: controller.signal
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          elements = data.elements || [];
          break;
        }
      } catch (_) {
        clearTimeout(timer);
      }
    }
    if (!elements || !elements.length) return [];

    // Downsample polyline for fast exact distance checks
    const fastPts = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      if (pts[i].cumDist - fastPts[fastPts.length - 1].cumDist >= 120) {
        fastPts.push(pts[i]);
      }
    }
    fastPts.push(pts[pts.length - 1]);

    const rawStations = [];
    for (const item of elements) {
      const lat = item.lat ?? item.center?.lat;
      const lon = item.lon ?? item.center?.lon;
      if (lat == null || lon == null) continue;

      let bestDist = Infinity;
      let bestRouteDist = 0;
      let bestRouteDur = 0;
      for (let i = 0; i < fastPts.length - 1; i++) {
        const a = fastPts[i];
        const b = fastPts[i + 1];
        if (lat < Math.min(a.lat, b.lat) - 0.015 || lat > Math.max(a.lat, b.lat) + 0.015) continue;
        if (lon < Math.min(a.lon, b.lon) - 0.03 || lon > Math.max(a.lon, b.lon) + 0.03) continue;
        const { dist, t } = pointToSegmentMeters(lat, lon, a.lat, a.lon, b.lat, b.lon);
        if (dist < bestDist) {
          bestDist = dist;
          bestRouteDist = a.cumDist + (b.cumDist - a.cumDist) * t;
          bestRouteDur = a.cumDur + (b.cumDur - a.cumDur) * t;
        }
      }

      // Keep stations within 1200 m of the route
      if (bestDist > 1200) continue;

      const tags = item.tags || {};
      const name = tags.name || tags.brand || tags.operator || 'Huoltoasema';
      const brand = tags.brand || tags.operator || '';
      const street = tags['addr:street']
        ? (tags['addr:housenumber'] ? `${tags['addr:street']} ${tags['addr:housenumber']}` : tags['addr:street'])
        : '';
      const address = [street, tags['addr:city'] || ''].filter(Boolean).join(', ');
      const facilities = [];
      if (tags.shop && tags.shop !== 'no') facilities.push('Kauppa');
      if (tags.restaurant === 'yes' || tags.cafe === 'yes' || tags.fast_food === 'yes') facilities.push('Kahvila/ruoka');
      if (tags.toilets === 'yes') facilities.push('WC');
      if (tags['fuel:electricity'] === 'yes') facilities.push('Sähkölataus');
      if (tags.car_wash === 'yes') facilities.push('Autopesu');
      if (tags.compressed_air === 'yes') facilities.push('Ilmapiste');

      rawStations.push({
        id: `${item.type}_${item.id}`,
        lat,
        lon,
        name,
        brand,
        openingHours: tags.opening_hours || '',
        address,
        facilities,
        tagCount: Object.keys(tags).length,
        distFromRouteMeters: bestDist,
        routeDistMeters: bestRouteDist,
        routeEta: new Date(departureDate.getTime() + bestRouteDur * 1000)
      });
    }

    // Deduplicate overlapping node/way pairs within 65 m (keep richer tags)
    rawStations.sort((a, b) => b.tagCount - a.tagCount);
    const deduped = [];
    for (const st of rawStations) {
      const dup = deduped.some(existing => haversineMeters(existing.lat, existing.lon, st.lat, st.lon) < 65);
      if (!dup) deduped.push(st);
    }

    deduped.sort((a, b) => a.routeDistMeters - b.routeDistMeters);
    return deduped;
  }

  // ==================== Main Orchestration ====================
  async function runRouteSearch(forceRefresh = false) {
    if (state.isLoading) return;

    // Resolve typed addresses if user didn't click a dropdown item
    if (!state.origin && el.originInput.value.trim()) {
      const res = await geocodeSearch(el.originInput.value.trim());
      if (res.length) setPoint('origin', res[0], { pan: false });
    }
    for (const via of state.vias) {
      if (via.lat == null && via.inputVal && via.inputVal.trim()) {
        const res = await geocodeSearch(via.inputVal.trim());
        if (res.length) setViaPoint(via.id, res[0], { pan: false });
      }
    }
    if (!state.dest && el.destInput.value.trim()) {
      const res = await geocodeSearch(el.destInput.value.trim());
      if (res.length) setPoint('dest', res[0], { pan: false });
    }

    if (!state.origin || !state.dest) {
      setStatus('Valitse ensin lähtöpiste ja kohde (osoite, oma sijainti tai kartalta).', 'warn');
      return;
    }

    const activeVias = state.vias.filter(v => v.lat != null && v.lon != null);
    const routeStops = [state.origin, ...activeVias, state.dest];

    state.isLoading = true;
    state.refreshNonce = Date.now();
    el.searchRouteBtn.disabled = true;
    el.refreshBtn.disabled = true;
    el.refreshBtn.classList.add('spinning');
    setPickMode(null);

    try {
      const departureDate = getDepartureDate();
      setStatus('Lasketaan reittiä OpenStreetMap-tietojen avulla...', 'info');

      const [route, camStations, trafficMessages] = await Promise.all([
        fetchOsrmRoute(routeStops),
        getWeathercamStations(forceRefresh).catch(err => {
          console.warn('Kelikameroiden haku epäonnistui:', err);
          return [];
        }),
        getTrafficMessages(forceRefresh).catch(err => {
          console.warn('Liikennetiedotteiden haku epäonnistui:', err);
          return [];
        })
      ]);

      // Compute exact arrival distance & ETA for each active via-point from OSRM legs
      let legDistAcc = 0;
      let legDurAcc = 0;
      state.vias.forEach(v => { v.etaText = ''; });
      for (let i = 0; i < activeVias.length; i++) {
        const leg = route.legs?.[i];
        if (!leg) break;
        legDistAcc += leg.distance || 0;
        legDurAcc += leg.duration || 0;
        const viaEta = new Date(departureDate.getTime() + legDurAcc * 1000);
        activeVias[i].etaText = `${Math.round(legDistAcc / 1000)} km · n. klo ${formatTimeFi(viaEta)}`;
        const hint = document.getElementById(`via-coords-${activeVias[i].id}`);
        if (hint) {
          hint.textContent = `${activeVias[i].lat.toFixed(4)}, ${activeVias[i].lon.toFixed(4)} · ${activeVias[i].etaText}`;
        }
      }
      syncViaMarkers();

      const polyline = buildDetailedPolyline(route);
      const waypoints = sampleRouteWaypoints(polyline, departureDate, state.origin.label, state.dest.label);
      const disruptions = matchDisruptionsOnRoute(trafficMessages, polyline, departureDate);

      // Match best camera for each waypoint (prefer same road!)
      const uniqueCamIds = new Set();
      for (const wp of waypoints) {
        const match = matchBestCameraForWaypoint(wp, camStations, polyline);
        if (match) {
          wp.cameraMatch = match;
          uniqueCamIds.add(match.st.id);
        }
      }

      setStatus(`Haetaan Ilmatieteen laitoksen ennusteita (${waypoints.length} pistettä) ja kelikameroiden tietoja...`, 'info');

      // Fetch FMI forecasts, camera details & route fuel stations in parallel
      const fmiPromise = mapPool(waypoints, 5, async wp => {
        try {
          wp.weather = await fetchFmiForecastForWaypoint(wp);
        } catch (err) {
          console.warn('FMI virhe pisteellä', wp.index, err);
          wp.weather = { unavailable: true, reason: 'FMI-ennusteen haku epäonnistui' };
        }
      });

      const camIdsArr = [...uniqueCamIds];
      const camPromise = mapPool(camIdsArr, 6, async id => {
        try {
          await fetchCameraDetailAndData(id, forceRefresh);
        } catch (err) {
          console.warn('Kameratietojen haku epäonnistui:', id, err);
        }
      });

      const fuelPromise = fetchFuelStationsAlongRoute(polyline, departureDate).catch(err => {
        console.warn('Huoltoasemien haku epäonnistui:', err);
        return [];
      });

      const [, , fuelStations] = await Promise.all([fmiPromise, camPromise, fuelPromise]);

      // Attach hydrated camera details and enrich intermediate waypoint place names
      for (const wp of waypoints) {
        if (!wp.cameraMatch) continue;
        const { st, distWp, distRoute, matchType } = wp.cameraMatch;
        const bundle = state.caches.camDetails.get(st.id);
        const detProps = bundle?.detail?.properties || {};
        const dataPresets = new Map((bundle?.data?.presets || []).map(p => [p.id, p.measuredTime]));

        const officialRoadNum = detProps.roadAddress?.roadNumber ?? st.roadNum;
        const wpRoadSet = new Set(wp.nearbyRoadNums || []);
        if (wp.roadNum) wpRoadSet.add(wp.roadNum);
        const isConfirmedSameRoad = officialRoadNum != null && wpRoadSet.has(officialRoadNum);

        const presets = (detProps.presets || st.presets || [])
          .filter(p => p.inCollection !== false)
          .map(p => ({
            id: p.id,
            name: p.presentationName || p.id,
            imageUrl: p.imageUrl || `https://weathercam.digitraffic.fi/${p.id}.jpg`,
            measuredTime: dataPresets.get(p.id) || bundle?.data?.dataUpdatedTime || detProps.dataUpdatedTime || null
          }));

        wp.camera = {
          id: st.id,
          lat: st.lat,
          lon: st.lon,
          title: detProps.names?.fi || st.name.replace(/_/g, ' '),
          municipality: detProps.municipality || '',
          roadNum: officialRoadNum,
          sameRoad: isConfirmedSameRoad || matchType === 'same-road',
          distKm: distWp / 1000,
          distRouteKm: distRoute / 1000,
          presets,
          activePresetIdx: 0
        };

        // Improve intermediate waypoint label with municipality when close enough
        if (!wp.isStart && !wp.isEnd) {
          const roadPart = wp.roadNum ? formatRoadBadge(wp.roadNum) : (wp.roadLabel || '');
          if (wp.camera.municipality && wp.camera.distKm <= 18) {
            wp.placeLabel = roadPart ? `${wp.camera.municipality} (${roadPart})` : wp.camera.municipality;
          } else if (roadPart) {
            wp.placeLabel = `${roadPart} · ${Math.round(wp.distMeters / 1000)} km`;
          }
        }
      }

      state.routeData = {
        polyline,
        totalDist: polyline.totalDist,
        totalDur: polyline.totalDur,
        departureDate,
        arrivalDate: new Date(departureDate.getTime() + polyline.totalDur * 1000),
        waypoints,
        disruptions,
        fuelStations,
        roadNumbers: polyline.allRoadNumbers
      };

      renderAll();
      setStatus('');

      const nowStr = new Date().toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      el.lastUpdated.textContent = `Päivitetty klo ${nowStr}`;
      el.refreshBtn.disabled = false;
      el.fitRouteBtn.hidden = false;
    } catch (err) {
      console.error(err);
      setStatus(`Virhe: ${err.message || 'Reitin tai säätietojen haku epäonnistui.'}`, 'error');
    } finally {
      state.isLoading = false;
      el.searchRouteBtn.disabled = false;
      el.refreshBtn.classList.remove('spinning');
      if (state.routeData) el.refreshBtn.disabled = false;
    }
  }

  // ==================== Rendering (Sidebar + Map) ====================
  function renderAll() {
    const rd = state.routeData;
    if (!rd) return;

    renderSummary(rd);
    renderDisruptionsList(rd.disruptions);
    renderWaypointsList(rd.waypoints);
    renderMap(rd);
    applyActiveTab();
  }

  function renderSummary(rd) {
    el.routeSummary.hidden = false;
    el.viewTabs.hidden = false;

    el.sumDistance.textContent = `${Math.round(rd.totalDist / 1000)} km`;
    el.sumDuration.textContent = formatDurationFi(rd.totalDur);
    el.sumArrival.textContent = `${formatTimeFi(rd.arrivalDate)}`;
    el.sumDisruptions.textContent = String(rd.disruptions.length);
    el.sumDisruptions.classList.toggle('has-alerts', rd.disruptions.length > 0);

    el.tabWeatherCount.textContent = String(rd.waypoints.length);
    el.tabDisruptionCount.textContent = String(rd.disruptions.length);

    const majorRoads = rd.roadNumbers.filter(n => n <= 999).slice(0, 8);
    if (majorRoads.length) {
      el.summaryRoads.innerHTML = `<span>Tiet:</span>` +
        majorRoads.map(n => `<span class="road-badge">${escapeHtml(formatRoadBadge(n))}</span>`).join('');
    } else {
      el.summaryRoads.innerHTML = '';
    }
  }

  function renderDisruptionsList(disruptions) {
    el.disruptionsBadge.textContent = String(disruptions.length);
    if (!disruptions.length) {
      el.disruptionsList.innerHTML = `<div class="empty-ok">✓ Ei ilmoitettuja tietöitä tai liikennehäiriöitä tällä reitillä.</div>`;
      return;
    }

    el.disruptionsList.innerHTML = disruptions.map((d, idx) => {
      const meta = SITUATION_META[d.situationType] || { label: 'Häiriö' };
      const kmStr = `${Math.round(d.routeDistMeters / 1000)} km · n. klo ${formatTimeFi(d.routeEta)}`;
      const timeRange = [
        d.startTime ? `Alkaa ${formatIsoLocalFi(d.startTime)}` : '',
        d.endTime ? `Päättyy ${formatIsoLocalFi(d.endTime)}` : ''
      ].filter(Boolean).join(' – ');

      return `
        <article class="disruption-card type-${escapeHtml(d.situationType)}" data-disruption-idx="${idx}">
          <div class="disruption-top">
            <span class="disruption-type">! ${escapeHtml(meta.label)}</span>
            <span class="disruption-km">${escapeHtml(kmStr)}</span>
          </div>
          <div class="disruption-title">${escapeHtml(d.title)}</div>
          ${d.description ? `<p class="disruption-desc">${escapeHtml(d.description)}</p>` : ''}
          ${timeRange ? `<div class="disruption-time">🕒 ${escapeHtml(timeRange)}</div>` : ''}
        </article>
      `;
    }).join('');
  }

  function renderWaypointsList(waypoints) {
    el.waypointsBadge.textContent = String(waypoints.length);
    el.waypointsList.innerHTML = waypoints.map((wp, idx) => {
      const idxLabel = wp.isStart ? 'A' : wp.isEnd ? 'B' : String(idx);
      const idxClass = wp.isStart ? 'is-start' : wp.isEnd ? 'is-end' : '';
      const kmLabel = wp.isStart ? 'Lähtö · 0 km' : wp.isEnd ? `Perillä · ${Math.round(wp.distMeters / 1000)} km` : `${Math.round(wp.distMeters / 1000)} km · +${formatDurationFi(wp.durSeconds)}`;

      let weatherHtml = '';
      if (wp.weather && !wp.weather.unavailable) {
        const w = wp.weather;
        const tempNum = w.temp;
        const tempStr = tempNum != null ? `${tempNum > 0 ? '+' : ''}${tempNum.toFixed(1)}°C` : '--';
        const tempClass = tempNum == null ? '' : tempNum <= 0 ? 'freezing' : tempNum < 10 ? 'cold' : 'warm';
        const windStr = w.windSpeed != null
          ? `${w.windSpeed.toFixed(0)}${w.windGust != null ? ` (${w.windGust.toFixed(0)})` : ''} m/s ${windDirToText(w.windDir)}`
          : '--';
        const rainStr = w.precip1h > 0 ? `💧 ${w.precip1h.toFixed(1)} mm/h` : '💧 0 mm';

        weatherHtml = `
          <div class="wp-weather">
            <div class="weather-main">
              <span class="weather-icon" aria-hidden="true">${w.icon}</span>
              <div>
                <div class="weather-temp ${tempClass}">${escapeHtml(tempStr)}</div>
                <div class="weather-desc">${escapeHtml(w.description)}</div>
              </div>
            </div>
            <div class="weather-metrics">
              <span class="${w.precip1h > 0 ? 'metric-rain' : 'metric-dim'}">${escapeHtml(rainStr)}</span>
              <span class="metric-wind">💨 ${escapeHtml(windStr)}</span>
              ${w.clouds != null ? `<span class="metric-dim">☁️ ${Math.round(w.clouds)} %</span>` : '<span></span>'}
              ${w.humidity != null ? `<span class="metric-dim">RH ${Math.round(w.humidity)} %</span>` : '<span></span>'}
            </div>
          </div>
        `;
      } else {
        weatherHtml = `<div class="wp-weather"><span class="metric-dim">${escapeHtml(wp.weather?.reason || 'Säätieto ei saatavilla')}</span></div>`;
      }

      let cameraHtml = '';
      if (wp.camera && wp.camera.presets.length) {
        const cam = wp.camera;
        const preset = cam.presets[cam.activePresetIdx] || cam.presets[0];
        const imgUrl = `${preset.imageUrl}?t=${state.refreshNonce}`;
        const badgeClass = cam.sameRoad ? 'same-road' : 'nearby-road';
        const badgeText = cam.sameRoad
          ? `Sama tie${cam.roadNum ? ` (${formatRoadBadge(cam.roadNum)})` : ''}`
          : `Lähin kamera${cam.roadNum ? ` (${formatRoadBadge(cam.roadNum)})` : ''}`;
        const timeText = preset.measuredTime ? `Kuva ${formatIsoLocalFi(preset.measuredTime)}` : '';

        const presetButtons = cam.presets.length > 1
          ? `<div class="preset-pills">${cam.presets.map((p, pIdx) => `
              <button type="button" class="preset-pill ${pIdx === cam.activePresetIdx ? 'active' : ''}" data-wp="${idx}" data-preset="${pIdx}">
                ${escapeHtml(p.name)}
              </button>
            `).join('')}</div>`
          : '';

        cameraHtml = `
          <div class="wp-camera">
            <div class="cam-header">
              <span class="cam-title">📷 ${escapeHtml(cam.title)} (${cam.distKm.toFixed(1)} km)</span>
              <div class="cam-meta">
                <span class="road-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
                ${timeText ? `<span class="cam-time">${escapeHtml(timeText)}</span>` : ''}
              </div>
            </div>
            ${presetButtons}
            <button type="button" class="cam-img-btn" data-lightbox-wp="${idx}" title="Avaa kelikamerakuva suurempana">
              <img src="${escapeHtml(imgUrl)}" alt="Kelikamera: ${escapeHtml(cam.title)} – ${escapeHtml(preset.name)}" loading="lazy">
              <span class="cam-zoom-hint">🔍 Suurenna</span>
            </button>
          </div>
        `;
      } else {
        cameraHtml = `<div class="wp-camera"><span class="cam-empty">📷 Ei aktiivista kelikameraa 30 km säteellä.</span></div>`;
      }

      return `
        <article class="wp-card" id="wp-card-${idx}" data-wp-idx="${idx}">
          <div class="wp-header" data-focus-wp="${idx}">
            <div class="wp-title-row">
              <span class="wp-index ${idxClass}">${idxLabel}</span>
              <div>
                <div class="wp-place">${escapeHtml(wp.placeLabel)}</div>
                <div class="wp-sub">${escapeHtml(kmLabel)}</div>
              </div>
            </div>
            <div class="wp-eta">
              <div class="wp-eta-time">${formatTimeFi(wp.eta)}</div>
              <div class="wp-eta-date">${formatDateShortFi(wp.eta)}</div>
            </div>
          </div>
          ${weatherHtml}
          ${cameraHtml}
        </article>
      `;
    }).join('');
  }

  function renderMap(rd) {
    layers.route.clearLayers();
    layers.weather.clearLayers();
    layers.cameras.clearLayers();
    layers.fuel.clearLayers();
    layers.disruptions.clearLayers();

    // Draw main route polyline
    const latLngs = rd.polyline.points.map(p => [p.lat, p.lon]);
    const routeHalo = L.polyline(latLngs, { color: '#0f172a', weight: 8, opacity: 0.7 }).addTo(layers.route);
    const routeLine = L.polyline(latLngs, { color: '#38bdf8', weight: 4.5, opacity: 0.95 }).addTo(layers.route);

    // Draw waypoint weather pills
    rd.waypoints.forEach((wp, idx) => {
      const w = wp.weather;
      const tempText = w && !w.unavailable && w.temp != null
        ? `${w.temp > 0 ? '+' : ''}${w.temp.toFixed(0)}°`
        : '?';
      const iconChar = w && !w.unavailable ? w.icon : '•';

      const marker = L.marker([wp.lat, wp.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="marker-weather"><span>${iconChar}</span><span>${escapeHtml(tempText)}</span></div>`,
          iconSize: [58, 26],
          iconAnchor: (wp.isStart || wp.isEnd) ? [29, 44] : [29, 13]
        }),
        zIndexOffset: 500
      }).addTo(layers.weather);

      const desc = w && !w.unavailable
        ? `${w.icon} <strong>${w.temp?.toFixed(1)} °C</strong> · ${escapeHtml(w.description)}<br>💨 ${w.windSpeed?.toFixed(0) ?? '-'} (${w.windGust?.toFixed(0) ?? '-'}) m/s · 💧 ${(w.precip1h ?? 0).toFixed(1)} mm/h`
        : 'Ennuste ei saatavilla';

      marker.bindPopup(`
        <div class="popup-box">
          <h4>${escapeHtml(wp.placeLabel)}</h4>
          <p>${Math.round(wp.distMeters / 1000)} km · Arvioitu aika <strong>${formatTimeFi(wp.eta)}</strong> (${formatDateShortFi(wp.eta)})</p>
          <p>${desc}</p>
        </div>
      `);

      marker.on('click', () => highlightWaypointCard(idx));
    });

    // Draw matched weather cameras (deduplicated by station id)
    const seenCams = new Set();
    rd.waypoints.forEach((wp, idx) => {
      const cam = wp.camera;
      if (!cam || seenCams.has(cam.id)) return;
      seenCams.add(cam.id);

      // Subtle dashed connector if camera is offset from waypoint
      if (cam.distKm > 0.4) {
        L.polyline([[wp.lat, wp.lon], [cam.lat, cam.lon]], {
          color: cam.sameRoad ? '#10b981' : '#94a3b8',
          weight: 1.5,
          dashArray: '4 5',
          opacity: 0.7
        }).addTo(layers.cameras);
      }

      const camMarker = L.marker([cam.lat, cam.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="marker-cam ${cam.sameRoad ? 'same-road' : ''}" title="${escapeHtml(cam.title)}">📷</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        }),
        zIndexOffset: 400
      }).addTo(layers.cameras);

      const preset = cam.presets[cam.activePresetIdx] || cam.presets[0];
      const imgUrl = preset ? `${preset.imageUrl}?t=${state.refreshNonce}` : '';
      camMarker.bindPopup(`
        <div class="popup-box">
          <h4>📷 ${escapeHtml(cam.title)}</h4>
          <p>${cam.sameRoad ? 'Sama tie' : 'Lähin kamera'} (${cam.distKm.toFixed(1)} km pisteestä)</p>
          ${imgUrl ? `<img src="${escapeHtml(imgUrl)}" style="width:240px;border-radius:6px;margin-top:4px;cursor:pointer;" onclick="window.__openMatkasaaLightbox(${idx})">` : ''}
        </div>
      `);
    });

    // Draw EVERY disruption on route with bold '!' marker & affected geometry highlight
    rd.disruptions.forEach((d, idx) => {
      const meta = SITUATION_META[d.situationType] || { label: 'Häiriö', color: '#f59e0b' };

      // Highlight roadwork / restriction line geometry on the map if available
      if (d.geometry && (d.geometry.type === 'LineString' || d.geometry.type === 'MultiLineString')) {
        L.geoJSON(d.geometry, {
          style: { color: meta.color, weight: 6, opacity: 0.85 }
        }).addTo(layers.disruptions);
      }

      const marker = L.marker([d.lat, d.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="marker-excl type-${escapeHtml(d.situationType)}" title="${escapeHtml(d.title)}">!</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        }),
        zIndexOffset: 800
      }).addTo(layers.disruptions);

      const timeStr = [
        d.startTime ? `Alkaa: ${formatIsoLocalFi(d.startTime)}` : '',
        d.endTime ? `Päättyy: ${formatIsoLocalFi(d.endTime)}` : ''
      ].filter(Boolean).join('<br>');

      marker.bindPopup(`
        <div class="popup-box">
          <h4>! ${escapeHtml(meta.label)} (${Math.round(d.routeDistMeters / 1000)} km)</h4>
          <p><strong>${escapeHtml(d.title)}</strong></p>
          ${d.description ? `<p style="white-space:pre-line;">${escapeHtml(d.description)}</p>` : ''}
          ${timeStr ? `<p style="color:#93c5fd;font-size:12px;">${timeStr}</p>` : ''}
        </div>
      `);

      d._marker = marker;
    });

    // Draw fuel / service stations along the route
    (rd.fuelStations || []).forEach(st => {
      const marker = L.marker([st.lat, st.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="marker-fuel" title="${escapeHtml(st.name)}">⛽</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        }),
        zIndexOffset: 360
      }).addTo(layers.fuel);

      const distOffText = st.distFromRouteMeters < 1000
        ? `${Math.round(st.distFromRouteMeters)} m reitiltä`
        : `${(st.distFromRouteMeters / 1000).toFixed(1)} km reitiltä`;
      const brandNote = st.brand && !st.name.toLowerCase().includes(st.brand.toLowerCase()) ? ` (${st.brand})` : '';

      const popEl = document.createElement('div');
      popEl.className = 'popup-box';
      popEl.innerHTML = `
        <h4>⛽ ${escapeHtml(st.name)}${escapeHtml(brandNote)}</h4>
        <p>${Math.round(st.routeDistMeters / 1000)} km · n. klo <strong>${formatTimeFi(st.routeEta)}</strong> (${escapeHtml(distOffText)})</p>
        ${st.openingHours ? `<p>🕒 ${escapeHtml(st.openingHours)}</p>` : ''}
        ${st.address ? `<p>📍 ${escapeHtml(st.address)}</p>` : ''}
        ${st.facilities.length ? `<p style="color:#5eead4;font-size:12px;">${escapeHtml(st.facilities.join(' · '))}</p>` : ''}
        <div class="popup-actions">
          <button type="button" class="popup-btn via" data-add-fuel-via="1">+ Lisää välietapiksi</button>
        </div>
      `;
      popEl.querySelector('[data-add-fuel-via]').addEventListener('click', () => {
        map.closePopup();
        addViaPoint({ lat: st.lat, lon: st.lon, label: st.name }, { focus: false, autoRoute: true });
      });
      marker.bindPopup(popEl);
    });

    syncMapLayerVisibility();
    map.fitBounds(routeLine.getBounds().pad(0.12));
  }

  function syncMapLayerVisibility() {
    const sync = (checkbox, group) => {
      if (checkbox.checked) {
        if (!map.hasLayer(group)) map.addLayer(group);
      } else if (map.hasLayer(group)) {
        map.removeLayer(group);
      }
    };
    sync(el.toggleWeather, layers.weather);
    sync(el.toggleCameras, layers.cameras);
    sync(el.toggleDisruptions, layers.disruptions);
    sync(el.toggleFuel, layers.fuel);
  }

  function highlightWaypointCard(idx) {
    document.querySelectorAll('.wp-card.highlighted').forEach(c => c.classList.remove('highlighted'));
    const card = document.getElementById(`wp-card-${idx}`);
    if (card) {
      if (state.activeTab === 'disruptions') {
        state.activeTab = 'all';
        applyActiveTab();
      }
      card.classList.add('highlighted');
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function applyActiveTab() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      const isAct = btn.dataset.tab === state.activeTab;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    if (!state.routeData) return;
    el.disruptionsSection.hidden = state.activeTab === 'weather';
    el.waypointsSection.hidden = state.activeTab === 'disruptions';
  }

  // ==================== Lightbox ====================
  function openLightbox(wpIdx) {
    const wp = state.routeData?.waypoints?.[wpIdx];
    if (!wp || !wp.camera || !wp.camera.presets.length) return;
    const cam = wp.camera;

    const renderLightboxPreset = pIdx => {
      cam.activePresetIdx = pIdx;
      const preset = cam.presets[pIdx] || cam.presets[0];
      el.lightboxTitle.textContent = `📷 ${cam.title} — ${preset.name}`;
      el.lightboxMeta.textContent = [
        cam.sameRoad ? `Sama tie${cam.roadNum ? ` (${formatRoadBadge(cam.roadNum)})` : ''}` : `Lähin kamera`,
        `${cam.distKm.toFixed(1)} km pisteestä`,
        preset.measuredTime ? `Kuva: ${formatIsoLocalFi(preset.measuredTime)}` : ''
      ].filter(Boolean).join(' · ');

      el.lightboxImg.src = `${preset.imageUrl}?t=${state.refreshNonce}`;
      el.lightboxPresets.innerHTML = cam.presets.map((p, i) => `
        <button type="button" class="preset-pill ${i === pIdx ? 'active' : ''}" data-lb-preset="${i}">
          ${escapeHtml(p.name)}
        </button>
      `).join('');

      el.lightboxPresets.querySelectorAll('[data-lb-preset]').forEach(btn => {
        btn.addEventListener('click', () => renderLightboxPreset(Number(btn.dataset.lbPreset)));
      });
    };

    renderLightboxPreset(cam.activePresetIdx);
    el.lightbox.hidden = false;
  }

  window.__openMatkasaaLightbox = openLightbox;

  // ==================== Persistence ====================
  function saveLastPoints() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        origin: state.origin,
        vias: state.vias.filter(v => v.lat != null && v.lon != null).map(v => ({
          lat: v.lat, lon: v.lon, label: v.label
        })),
        dest: state.dest
      }));
    } catch (_) { /* ignore */ }
  }

  function restoreLastPoints() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.origin?.lat && saved.origin?.lon) setPoint('origin', saved.origin, { pan: false });
      if (Array.isArray(saved.vias)) {
        for (const v of saved.vias) {
          if (v?.lat != null && v?.lon != null) {
            addViaPoint(v, { focus: false, autoRoute: false });
          }
        }
      }
      if (saved.dest?.lat && saved.dest?.lon) setPoint('dest', saved.dest, { pan: false });
      const boundsPts = [];
      if (saved.origin?.lat != null) boundsPts.push([saved.origin.lat, saved.origin.lon]);
      state.vias.forEach(v => { if (v.lat != null) boundsPts.push([v.lat, v.lon]); });
      if (saved.dest?.lat != null) boundsPts.push([saved.dest.lat, saved.dest.lon]);
      if (boundsPts.length >= 2) {
        map.fitBounds(boundsPts, { padding: [50, 50] });
      }
    } catch (_) { /* ignore */ }
  }

  // ==================== Event Bindings ====================
  setupAutocomplete('origin', el.originInput, el.originSuggestions);
  setupAutocomplete('dest', el.destInput, el.destSuggestions);

  el.originGpsBtn.addEventListener('click', () => useGpsFor('origin'));
  el.destGpsBtn.addEventListener('click', () => useGpsFor('dest'));

  el.originMapBtn.addEventListener('click', () => setPickMode(state.pickMode === 'origin' ? null : 'origin'));
  el.destMapBtn.addEventListener('click', () => setPickMode(state.pickMode === 'dest' ? null : 'dest'));
  el.cancelMapPickBtn.addEventListener('click', () => setPickMode(null));

  el.addViaBtn.addEventListener('click', () => addViaPoint(null, { focus: true }));

  el.viaPointsList.addEventListener('click', ev => {
    const remBtn = ev.target.closest('[data-via-remove]');
    if (remBtn) {
      removeViaPoint(remBtn.dataset.viaRemove);
      return;
    }
    const moveBtn = ev.target.closest('[data-via-move]');
    if (moveBtn) {
      moveViaPoint(moveBtn.dataset.viaId, moveBtn.dataset.viaMove);
      return;
    }
    const gpsBtn = ev.target.closest('[data-via-gps]');
    if (gpsBtn) {
      useGpsForVia(gpsBtn.dataset.viaGps);
      return;
    }
    const mapBtn = ev.target.closest('[data-via-map]');
    if (mapBtn) {
      const mode = `via:${mapBtn.dataset.viaMap}`;
      setPickMode(state.pickMode === mode ? null : mode);
    }
  });

  el.swapBtn.addEventListener('click', () => {
    const prevO = state.origin;
    const prevD = state.dest;
    const prevOVal = el.originInput.value;
    const prevDVal = el.destInput.value;

    state.origin = null;
    state.dest = null;
    if (originMarker) { layers.endpoints.removeLayer(originMarker); originMarker = null; }
    if (destMarker) { layers.endpoints.removeLayer(destMarker); destMarker = null; }

    if (prevD) setPoint('origin', prevD, { pan: false });
    else { el.originInput.value = prevDVal; el.originCoords.textContent = ''; }

    if (prevO) setPoint('dest', prevO, { pan: false });
    else { el.destInput.value = prevOVal; el.destCoords.textContent = ''; }

    if (state.vias.length > 0) {
      state.vias.reverse();
      state.vias.forEach(v => { v.etaText = ''; });
      renderViaPointsList();
      syncViaMarkers();
      saveLastPoints();
    }

    if (state.origin && state.dest && state.routeData) runRouteSearch(false);
  });

  // Departure time presets
  document.querySelectorAll('.time-presets [data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const now = new Date();
      const p = btn.dataset.preset;
      if (p === 'plus1h') now.setHours(now.getHours() + 1);
      else if (p === 'plus3h') now.setHours(now.getHours() + 3);
      else if (p === 'tomorrow8') {
        now.setDate(now.getDate() + 1);
        now.setHours(8, 0, 0, 0);
      }
      el.departureInput.value = toDatetimeLocalValue(now);
      if (state.routeData) runRouteSearch(false);
    });
  });

  // Quick example routes
  document.querySelectorAll('#quickRoutes [data-quick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const qr = QUICK_ROUTES[btn.dataset.quick];
      if (!qr) return;
      clearAllVias();
      setPoint('origin', qr.origin, { pan: false });
      setPoint('dest', qr.dest, { pan: false });
      runRouteSearch(false);
    });
  });

  el.searchRouteBtn.addEventListener('click', () => runRouteSearch(false));
  el.refreshBtn.addEventListener('click', () => runRouteSearch(true));

  // View tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      applyActiveTab();
    });
  });

  // Map click: either fulfill pickMode or offer quick A / Via (C,D...) / B popup
  map.on('click', async ev => {
    const { lat, lng } = ev.latlng;
    if (state.pickMode) {
      const mode = state.pickMode;
      setPickMode(null);
      const fallbackLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      if (mode.startsWith('via:')) {
        const vid = mode.slice(4);
        setViaPoint(vid, { lat, lon: lng, label: fallbackLabel }, { pan: false });
        const label = await reverseGeocodeLabel(lat, lng);
        setViaPoint(vid, { lat, lon: lng, label }, { pan: false });
        if (state.origin && state.dest && state.routeData) runRouteSearch(false);
      } else {
        setPoint(mode, { lat, lon: lng, label: fallbackLabel }, { pan: false });
        const label = await reverseGeocodeLabel(lat, lng);
        setPoint(mode, { lat, lon: lng, label }, { pan: false });
        if (state.origin && state.dest && state.routeData) runRouteSearch(false);
      }
      return;
    }

    const nextL = viaLetter(state.vias.length);
    const popupEl = document.createElement('div');
    popupEl.className = 'popup-box';
    popupEl.innerHTML = `
      <h4>Valitse karttapiste</h4>
      <p>${lat.toFixed(4)}, ${lng.toFixed(4)}</p>
      <div class="popup-actions">
        <button type="button" class="popup-btn origin" data-act="origin">Lähtö (A)</button>
        <button type="button" class="popup-btn via" data-act="via">Etappi (${escapeHtml(nextL)})</button>
        <button type="button" class="popup-btn secondary" data-act="dest">Kohde (B)</button>
      </div>
    `;
    const popup = L.popup().setLatLng(ev.latlng).setContent(popupEl).openOn(map);
    popupEl.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', async () => {
        const which = btn.dataset.act;
        map.closePopup(popup);
        const fallbackLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        if (which === 'via') {
          const via = addViaPoint({ lat, lon: lng, label: fallbackLabel }, { focus: false, autoRoute: false });
          const label = await reverseGeocodeLabel(lat, lng);
          setViaPoint(via.id, { lat, lon: lng, label }, { pan: false });
          if (state.origin && state.dest && state.routeData) runRouteSearch(false);
        } else {
          setPoint(which, { lat, lon: lng, label: fallbackLabel }, { pan: false });
          const label = await reverseGeocodeLabel(lat, lng);
          setPoint(which, { lat, lon: lng, label }, { pan: false });
          if (state.origin && state.dest && state.routeData) runRouteSearch(false);
        }
      });
    });
  });

  // Waypoint list interactions (preset switch, focus on map, lightbox)
  el.waypointsList.addEventListener('click', ev => {
    const presetBtn = ev.target.closest('.preset-pill[data-wp]');
    if (presetBtn) {
      const wpIdx = Number(presetBtn.dataset.wp);
      const pIdx = Number(presetBtn.dataset.preset);
      const wp = state.routeData?.waypoints?.[wpIdx];
      if (!wp || !wp.camera) return;
      wp.camera.activePresetIdx = pIdx;
      const preset = wp.camera.presets[pIdx];
      const card = document.getElementById(`wp-card-${wpIdx}`);
      if (card && preset) {
        card.querySelectorAll('.preset-pill').forEach((b, i) => b.classList.toggle('active', i === pIdx));
        const img = card.querySelector('.cam-img-btn img');
        if (img) img.src = `${preset.imageUrl}?t=${state.refreshNonce}`;
        const timeEl = card.querySelector('.cam-time');
        if (timeEl && preset.measuredTime) timeEl.textContent = `Kuva ${formatIsoLocalFi(preset.measuredTime)}`;
      }
      return;
    }

    const lbBtn = ev.target.closest('[data-lightbox-wp]');
    if (lbBtn) {
      openLightbox(Number(lbBtn.dataset.lightboxWp));
      return;
    }

    const focusHdr = ev.target.closest('[data-focus-wp]');
    if (focusHdr) {
      const wp = state.routeData?.waypoints?.[Number(focusHdr.dataset.focusWp)];
      if (wp) map.setView([wp.lat, wp.lon], Math.max(map.getZoom(), 10));
    }
  });

  // Disruption list click -> zoom to disruption on map and open popup
  el.disruptionsList.addEventListener('click', ev => {
    const card = ev.target.closest('[data-disruption-idx]');
    if (!card) return;
    const d = state.routeData?.disruptions?.[Number(card.dataset.disruptionIdx)];
    if (!d) return;
    if (!el.toggleDisruptions.checked) {
      el.toggleDisruptions.checked = true;
      syncMapLayerVisibility();
    }
    map.setView([d.lat, d.lon], Math.max(map.getZoom(), 11));
    if (d._marker) d._marker.openPopup();
  });

  // Map toolbar toggles
  el.toggleWeather.addEventListener('change', syncMapLayerVisibility);
  el.toggleCameras.addEventListener('change', syncMapLayerVisibility);
  el.toggleDisruptions.addEventListener('change', syncMapLayerVisibility);
  el.toggleFuel.addEventListener('change', syncMapLayerVisibility);
  el.locateMeBtn.addEventListener('click', () => updateMyLocation({ pan: true, silent: false }));
  el.fitRouteBtn.addEventListener('click', () => {
    if (!state.routeData) return;
    const latLngs = state.routeData.polyline.points.map(p => [p.lat, p.lon]);
    map.fitBounds(L.latLngBounds(latLngs).pad(0.12));
  });

  // Hide / show bottom menu (mobile) or sidebar (desktop)
  function setPanelHidden(hidden) {
    el.appLayout.classList.toggle('panel-hidden', hidden);
    el.togglePanelBtn.setAttribute('aria-expanded', String(!hidden));
    const labelEl = el.togglePanelBtn.querySelector('.panel-toggle-label');
    if (labelEl) labelEl.textContent = hidden ? 'Näytä valikko' : 'Piilota valikko';
    if (hidden) window.scrollTo({ top: 0, behavior: 'instant' });
    requestAnimationFrame(() => map.invalidateSize());
    setTimeout(() => map.invalidateSize(), 150);
  }

  el.togglePanelBtn.addEventListener('click', () => {
    const isHidden = el.appLayout.classList.contains('panel-hidden');
    setPanelHidden(!isHidden);
  });

  // Lightbox close & Escape key
  el.lightboxClose.addEventListener('click', () => { el.lightbox.hidden = true; });
  el.lightbox.addEventListener('click', ev => {
    if (ev.target === el.lightbox) el.lightbox.hidden = true;
  });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      if (!el.lightbox.hidden) el.lightbox.hidden = true;
      if (state.pickMode) setPickMode(null);
    }
  });

  // ==================== Init ====================
  el.departureInput.value = toDatetimeLocalValue(new Date());
  restoreLastPoints();
  // Silently show own location on map if permission was already granted
  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: 'geolocation' }).then(res => {
      if (res.state === 'granted') updateMyLocation({ pan: false, silent: true });
    }).catch(() => {});
  }
})();
