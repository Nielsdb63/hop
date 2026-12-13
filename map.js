/* Hop — stadium map
 * Leaflet + CARTO/OpenStreetMap tiles, Nominatim (OpenStreetMap) for geocoding.
 * Loaded BEFORE app.js. Relies on app.js globals (data, save, $, escapeHtml) only at call time.
 *
 * data.places[key] = { lat, lng, source: "auto" | "manual" }  -> a located stadium
 *                  | { failed: true }                         -> Nominatim found nothing
 * key = normalised stadium name, so the same ground is always one pin.
 */

const normKey = s => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const sleep = ms => new Promise(r => setTimeout(r, ms));

let map = null, visitedLayer = null, wishLayer = null;
let pinPoints = [];            // points to frame when fitting the view
let pinCount = 0, fitNeeded = true, showWishlist = true, pickTarget = null;
const markers = new Map();     // key -> Leaflet marker
const geoPending = new Set();  // keys currently queued / being looked up
const geoErrored = new Set();  // keys that hit a network error this session (not cached)
let geoQueue = Promise.resolve();

/* ---------- data ---------- */

function collectGrounds() {
  const visited = new Map();
  for (const m of data.matches) {
    const key = normKey(m.stadium);
    if (!key) continue;
    if (!visited.has(key)) visited.set(key, { key, name: m.stadium.trim(), location: (m.location || "").trim(), matches: [] });
    const g = visited.get(key);
    g.matches.push(m);
    const loc = (m.location || "").trim();
    if (loc.length > g.location.length) g.location = loc; // best geocoding hint = the most detailed location logged
  }
  const wish = new Map();
  for (const w of data.wishlist) {
    const key = normKey(w.name);
    if (!key || visited.has(key) || wish.has(key)) continue; // once visited, it's no longer "wishlist"
    wish.set(key, { key, name: w.name.trim(), location: (w.city || "").trim(), matches: [] });
  }
  return { visited: [...visited.values()], wish: [...wish.values()] };
}

/* ---------- geocoding (Nominatim: max 1 request/second, results cached in data.places) ---------- */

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
      data.places[g.key] = hit ? { ...hit, source: "auto" } : { failed: true };
    } catch (err) {
      console.warn("Hop: geocoding failed for", g.name, err);
      geoErrored.add(g.key); // offline / rate limited: don't cache, offer a retry button
    }
    geoPending.delete(g.key);
    save();
    await sleep(1100);
  });
}

function ensurePlaces(grounds) {
  for (const g of grounds) if (!data.places[g.key] && !geoErrored.has(g.key)) queueGeocode(g);
}

/* ---------- manual placement ---------- */

function setManual(key, latlng) {
  data.places[key] = { lat: latlng.lat, lng: latlng.lng, source: "manual" };
  save();
}

function startPick(key) {
  const g = [...collectGrounds().visited, ...collectGrounds().wish].find(x => x.key === key);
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
  L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
    maxZoom: 19,
    subdomains: "abcd",
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors © <a href="https://carto.com/attributions">CARTO</a>'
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
    `<li><span>${escapeHtml(m.date)}</span> ${escapeHtml(m.home)} ${m.score ? escapeHtml(m.score) : "vs"} ${escapeHtml(m.away)}</li>`).join("");
  const more = g.matches.length > 5 ? `<li class="more">+ ${g.matches.length - 5} more</li>` : "";
  const n = g.matches.length;
  return `<div class="pop"><b>${escapeHtml(g.name)}</b><small>${escapeHtml(g.location)}${g.location ? " · " : ""}${n} match${n === 1 ? "" : "es"}</small><ul>${shown}${more}</ul>${tip}</div>`;
}

function groundRow(g, kind) {
  const p = data.places[g.key];
  const placed = p && !p.failed;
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
  const visitedPts = [], allPts = [];
  const add = (g, kind) => {
    const p = data.places[g.key];
    if (!p || p.failed) return;
    const mk = L.marker([p.lat, p.lng], { icon: pinIcon(kind), draggable: true, title: g.name });
    mk.bindPopup(popupHtml(g, kind));
    mk.on("dragend", () => setManual(g.key, mk.getLatLng()));
    mk.addTo(kind === "wish" ? wishLayer : visitedLayer);
    markers.set(g.key, mk);
    (kind === "wish" ? allPts : visitedPts).push([p.lat, p.lng]);
  };
  visited.forEach(g => add(g, "visited"));
  if (showWishlist) wish.forEach(g => add(g, "wish"));
  pinPoints = visitedPts.length ? visitedPts : allPts; // frame visited grounds; wishlist only if nothing visited
  const count = visitedPts.length + allPts.length;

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

/* ---------- UI wiring (script sits at the end of <body>, so the elements exist) ---------- */

// These run at load time, before app.js defines `$`, so use document directly here.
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
    delete data.places[retry.dataset.retry];
    geoErrored.delete(retry.dataset.retry);
    save();
  }
});
