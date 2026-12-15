(window.HOP_FILES = window.HOP_FILES || {})["map.js"] = "11"; // build stamp: the page warns if files are out of sync
/* Hop — stadium map
 * Leaflet + OpenStreetMap tiles; Nominatim (OpenStreetMap) finds a stadium's coordinates once,
 * and they are then stored on the stadium row in Supabase (lat / lng).
 * Loaded BEFORE app.js: only call-time use of app.js globals (state, $, escapeHtml, render, ...);
 * the wiring at the bottom runs at load time, so it uses `document` directly. */

const sleep = ms => new Promise(r => setTimeout(r, ms));

let map = null, visitedLayer = null, wishLayer = null;
let pinPoints = [];            // points to frame when fitting the view
let pinCount = 0, fitNeeded = true, showWishlist = true, pickTarget = null;
const markers = new Map();     // stadium id -> Leaflet marker
const geoPending = new Set();  // being looked up / queued
const geoFailed = new Set();   // Nominatim found nothing (this session)
const geoErrored = new Set();  // network error / rate limit (this session)
let geoQueue = Promise.resolve();

/* ---------- data ---------- */

// A ground with at least one match is "visited"; a wishlisted ground without matches is "wish".
function collectGrounds() {
  const byStadium = new Map();
  for (const m of state.matches) {
    if (!byStadium.has(m.stadium_id)) byStadium.set(m.stadium_id, []);
    byStadium.get(m.stadium_id).push(m);
  }
  const visited = [], wish = [];
  for (const s of state.stadiums) {
    const matches = byStadium.get(s.id) || [];
    const g = { key: s.id, id: s.id, name: s.name, location: placeText(s), lat: s.lat, lng: s.lng, matches };
    if (matches.length) visited.push(g);
    else if (s.wishlisted) wish.push(g);
  }
  return { visited, wish };
}

function applyCoords(id, c) {
  const s = stadiumById(id);
  if (s) { s.lat = c.lat; s.lng = c.lng; }
}

/* ---------- geocoding (Nominatim: max 1 request/second) ---------- */

async function nominatim(q) {
  const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en&q=" + encodeURIComponent(q);
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("Nominatim HTTP " + res.status);
  const hits = await res.json();
  return hits[0] ? { lat: Number(hits[0].lat), lng: Number(hits[0].lon) } : null;
}

function queueGeocode(g) {
  if (geoPending.has(g.key)) return;
  geoPending.add(g.key);
  geoQueue = geoQueue.then(async () => {
    try {
      let hit = await nominatim([g.name, g.location].filter(Boolean).join(", "));
      if (!hit && g.location) { await sleep(1100); hit = await nominatim(g.name); }
      if (hit) {
        const row = await db.updateStadium(g.id, { lat: hit.lat, lng: hit.lng });
        applyCoords(g.id, row);
      } else {
        geoFailed.add(g.key);
      }
    } catch (err) {
      console.warn("Hop: geocoding failed for", g.name, err);
      geoErrored.add(g.key);
    }
    geoPending.delete(g.key);
    render();
    await sleep(1100);
  });
}

function ensurePlaces(grounds) {
  for (const g of grounds) {
    if (g.lat == null && !geoFailed.has(g.key) && !geoErrored.has(g.key)) queueGeocode(g);
  }
}

/* ---------- manual placement ---------- */

function setManual(key, latlng) {
  const ll = latlng.wrap(); // keep longitude within ±180 (the database enforces it)
  db.updateStadium(key, { lat: Number(ll.lat.toFixed(6)), lng: Number(ll.lng.toFixed(6)) })
    .then(row => { applyCoords(key, row); geoFailed.delete(key); geoErrored.delete(key); })
    .catch(err => showError("Couldn't save the pin position: " + (err.message || err)))
    .finally(render);
}

function startPick(key) {
  const { visited, wish } = collectGrounds();
  const g = [...visited, ...wish].find(x => x.key === key);
  if (!g || !initMap()) return;
  pickTarget = key;
  $("#pick-text").textContent = `Click the map to place “${g.name}”`;
  $("#pick-banner").hidden = false;
  $("#map").classList.add("picking");
  $("#map").scrollIntoView({ behavior: "smooth", block: "center" });
}

function stopPick() {
  pickTarget = null;
  $("#pick-banner").hidden = true;
  $("#map").classList.remove("picking");
}

/* ---------- map ---------- */

function pinIcon(kind) {
  return L.divIcon({ className: "", html: `<span class="hop-pin ${kind}"></span>`, iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -13] });
}

function initMap() {
  if (map) return true;
  if (typeof L === "undefined") {
    $("#map").innerHTML = '<p class="map-error">The map library couldn’t load. Check your connection and reload the page.</p>';
    return false;
  }
  map = L.map("map", { worldCopyJump: true }).setView([50, 10], 4);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  visitedLayer = L.layerGroup().addTo(map);
  wishLayer = L.layerGroup().addTo(map);
  map.on("click", e => {
    if (!pickTarget) return;
    setManual(pickTarget, e.latlng);
    stopPick();
  });
  return true;
}

function popupHtml(g, kind) {
  const tip = '<small class="pop-tip">Wrong spot? Drag the pin to fix it.</small>';
  if (kind === "wish") {
    return `<div class="pop"><b>${escapeHtml(g.name)}</b><small>${escapeHtml(g.location || "On your wishlist")}</small><span class="chip">Wishlist</span>${tip}</div>`;
  }
  const shown = g.matches.slice(0, 5).map(m =>
    `<li><span>${escapeHtml(fmtDate(m.match_date))}</span> ${escapeHtml(m.home_team)} ${escapeHtml(scoreText(m) || "vs")} ${escapeHtml(m.away_team)}</li>`).join("");
  const more = g.matches.length > 5 ? `<li class="more">+ ${g.matches.length - 5} more</li>` : "";
  const n = g.matches.length;
  return `<div class="pop"><b>${escapeHtml(g.name)}</b><small>${escapeHtml(g.location)}${g.location ? " · " : ""}${n} match${n === 1 ? "" : "es"}</small><ul>${shown}${more}</ul>${tip}</div>`;
}

function groundRow(g, kind) {
  const placed = g.lat != null;
  const sub = [g.location, kind === "visited" ? `${g.matches.length} match${g.matches.length === 1 ? "" : "es"}` : "Wishlist"].filter(Boolean).join(" · ");
  const key = escapeHtml(g.key);
  let right = "";
  if (!placed) {
    right = geoPending.has(g.key)
      ? '<span class="chip">Locating…</span>'
      : `<span class="chip warn">Not found</span><button type="button" class="secondary-btn sm" data-place="${key}">Place on map</button><button type="button" class="secondary-btn sm" data-retry="${key}">Retry</button>`;
  }
  return `<div class="ground-row"><button type="button" class="ground-main" data-focus="${key}" ${placed ? "" : "disabled"}><span class="dot ${kind}"></span><span><b>${escapeHtml(g.name)}</b><small>${escapeHtml(sub)}</small></span></button>${right}</div>`;
}

function renderGroundList(visited, wish) {
  const parts = [];
  if (visited.length) parts.push(`<span class="eyebrow">VISITED</span>${visited.map(g => groundRow(g, "visited")).join("")}`);
  if (showWishlist && wish.length) parts.push(`<span class="eyebrow">WISHLIST</span>${wish.map(g => groundRow(g, "wish")).join("")}`);
  $("#ground-list").innerHTML = parts.join("");
}

function fitPins() {
  if (!pinPoints.length) return;
  if (pinPoints.length === 1) map.setView(pinPoints[0], 14);
  else map.fitBounds(L.latLngBounds(pinPoints), { padding: [50, 50], maxZoom: 14 });
  fitNeeded = false;
}

function refreshMap() {
  const { visited, wish } = collectGrounds();
  ensurePlaces([...visited, ...wish]);
  renderGroundList(visited, wish);
  $("#map-empty").hidden = visited.length + wish.length > 0;
  if (!map) return;

  visitedLayer.clearLayers();
  wishLayer.clearLayers();
  markers.clear();
  const visitedPts = [], wishPts = [];
  const add = (g, kind) => {
    if (g.lat == null) return;
    const mk = L.marker([g.lat, g.lng], { icon: pinIcon(kind), draggable: true, title: g.name });
    mk.bindPopup(popupHtml(g, kind));
    mk.on("dragend", () => setManual(g.key, mk.getLatLng()));
    mk.addTo(kind === "wish" ? wishLayer : visitedLayer);
    markers.set(g.key, mk);
    (kind === "wish" ? wishPts : visitedPts).push([g.lat, g.lng]);
  };
  visited.forEach(g => add(g, "visited"));
  if (showWishlist) wish.forEach(g => add(g, "wish"));
  pinPoints = visitedPts.length ? visitedPts : wishPts; // frame visited grounds; wishlist only if nothing visited
  const count = visitedPts.length + wishPts.length;

  // Only (re)frame when the map is on screen; a hidden map has no size to fit into.
  if ($("#stadiums").classList.contains("active")) {
    if (fitNeeded || count > pinCount) fitPins();
  } else if (count > pinCount) {
    fitNeeded = true;
  }
  pinCount = count;
}

function onStadiumViewShown() {
  if (!initMap()) return;
  map.invalidateSize();
  refreshMap();
  if (fitNeeded) fitPins();
}

// Called on sign-out so the next session starts clean.
function resetMap() {
  stopPick();
  geoFailed.clear();
  geoErrored.clear();
  fitNeeded = true;
  pinCount = 0;
}

/* ---------- UI wiring (runs at load, before app.js: use `document` directly) ---------- */

document.getElementById("toggle-wishlist").addEventListener("change", e => { showWishlist = e.target.checked; refreshMap(); });
document.getElementById("pick-cancel").addEventListener("click", stopPick);
document.getElementById("ground-list").addEventListener("click", e => {
  const focus = e.target.closest("[data-focus]"), place = e.target.closest("[data-place]"), retry = e.target.closest("[data-retry]");
  if (focus) {
    const mk = markers.get(focus.dataset.focus);
    if (!mk || !map) return;
    $("#map").scrollIntoView({ behavior: "smooth", block: "center" });
    map.flyTo(mk.getLatLng(), Math.max(map.getZoom(), 14));
    mk.openPopup();
  } else if (place) {
    startPick(place.dataset.place);
  } else if (retry) {
    geoFailed.delete(retry.dataset.retry);
    geoErrored.delete(retry.dataset.retry);
    render();
  }
});
