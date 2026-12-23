(window.HOP_FILES = window.HOP_FILES || {})["app.js"] = "18"; // build stamp: the page warns if files are out of sync
/* Hop — app shell, login, forms and rendering.
 * Data lives in Supabase (db.js); the map lives in map.js; fun facts in facts.js.
 * Nothing is stored in the browser except the login session. */

const $ = s => document.querySelector(s);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const emptyState = () => ({ stadiums: [], matches: [], players: [], appearances: [], goals: [], substitutions: [], shootoutKicks: [], cards: [] });
let state = emptyState();
let currentUserId;   // undefined until the first auth event, then a user id or null
let editingId = null; // id of the match being edited, or null when logging a new one

/* ---------- helpers ---------- */

const normName = s => String(s ?? "").trim().replace(/\s+/g, " ");
// Names are compared without accents or capitals: "Marcos López", "marcos lopez" and "Brøndby"/"Brondby" match.
const FOLD_LETTERS = { "ø": "o", "æ": "ae", "œ": "oe", "ß": "ss", "đ": "d", "ð": "d", "þ": "th", "ł": "l", "ı": "i", "ħ": "h" };
const foldKey = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[øæœßđðþłıħ]/g, c => FOLD_LETTERS[c]);
const keyOf = s => foldKey(normName(s));
const errMsg = err => (err && err.message) || String(err);
// A "missing column/table" error means the database hasn't had all the SQL updates yet.
const errHint = err => /schema cache|could not find the|does not exist/i.test(errMsg(err))
  ? " — your database is missing an update. Run supabase/catch_up_all.sql in the Supabase SQL Editor, then reload." : "";
const stadiumById = id => state.stadiums.find(s => s.id === id);
const findStadiumByName = name => state.stadiums.find(s => keyOf(s.name) === keyOf(name));
const placeText = s => [s && s.city, s && s.country].filter(Boolean).join(", ");
const scoreText = m => (m.home_score == null || m.away_score == null) ? "" : `${m.home_score}–${m.away_score}`;
const fmtNum = n => Number(n).toLocaleString("en-GB"); // (own copy, so match cards never depend on facts.js)
const timeText = t => t ? String(t).slice(0, 5) : "";
const legText = leg => leg === 1 ? "1st leg" : leg === 2 ? "2nd leg" : "";
const opposite = side => side === "home" ? "away" : "home";
function fmtDate(d) {
  const t = new Date(d + "T00:00:00");
  return isNaN(t) ? String(d) : t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function sortState() {
  state.matches.sort((a, b) => b.match_date.localeCompare(a.match_date) || (b.kickoff_time || "").localeCompare(a.kickoff_time || "") || b.created_at.localeCompare(a.created_at));
  state.stadiums.sort((a, b) => a.name.localeCompare(b.name));
}
let toastTimer;
function showError(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

/* ---------- navigation ---------- */

function showView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === name));
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  $("#page-title").textContent = ({dashboard:"Your overview",matches:"My matches",stadiums:"Stadium map",facts:"Fun facts",wishlist:"Your wishlist"})[name];
  if (name === "stadiums") onStadiumViewShown();
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => showView(b.dataset.go)));

/* ---------- the match dialog ---------- */

const dialog = $("#match-dialog");
const form = $("#match-form");

function goalRowHtml(g = {}) {
  const sel = (v, cur) => (v === cur ? " selected" : "");
  return `<div class="goal-row">
    <select name="g_side" aria-label="Team the goal counts for"><option value="home"${sel("home", g.side)}>Home</option><option value="away"${sel("away", g.side)}>Away</option></select>
    <input name="g_player" list="player-list" placeholder="Scorer" value="${escapeHtml(g.player || "")}" aria-label="Scorer" autocomplete="off">
    <input name="g_minute" placeholder="Min" value="${escapeHtml(g.minute || "")}" aria-label="Minute, e.g. 67 or 45+2" autocomplete="off">
    <select name="g_kind" aria-label="Type"><option value="goal"${sel("goal", g.kind)}>Goal</option><option value="penalty"${sel("penalty", g.kind)}>Penalty</option><option value="own_goal"${sel("own_goal", g.kind)}>Own goal</option></select>
    <button type="button" class="remove-btn" data-remove-goal aria-label="Remove this goal">×</button>
  </div>`;
}

function subRowHtml(x = {}) {
  const sel = (v, cur) => (v === cur ? " selected" : "");
  return `<div class="sub-row">
    <select name="s_side" aria-label="Team making the change"><option value="home"${sel("home", x.side)}>Home</option><option value="away"${sel("away", x.side)}>Away</option></select>
    <input name="s_off" list="player-list" placeholder="Player off" value="${escapeHtml(x.off || "")}" aria-label="Player coming off" autocomplete="off">
    <input name="s_on" list="player-list" placeholder="Player on" value="${escapeHtml(x.on || "")}" aria-label="Player coming on" autocomplete="off">
    <input name="s_minute" placeholder="Min" value="${escapeHtml(x.minute || "")}" aria-label="Minute, e.g. 67 or 45+2" autocomplete="off">
    <button type="button" class="remove-btn" data-remove-sub aria-label="Remove this substitution">×</button>
  </div>`;
}

const CARD_ICON = { yellow: "🟨", yellow_red: "🟨🟥", red: "🟥" };
function cardRowHtml(c = {}) {
  const sel = (v, cur) => (v === cur ? " selected" : "");
  return `<div class="card-row">
    <select name="c_side" aria-label="Player's team"><option value="home"${sel("home", c.side)}>Home</option><option value="away"${sel("away", c.side)}>Away</option></select>
    <input name="c_player" list="player-list" placeholder="Player" value="${escapeHtml(c.player || "")}" aria-label="Player" autocomplete="off">
    <input name="c_minute" placeholder="Min" value="${escapeHtml(c.minute || "")}" aria-label="Minute, e.g. 67 or 45+2" autocomplete="off">
    <select name="c_kind" aria-label="Card"><option value="yellow"${sel("yellow", c.kind)}>🟨 Yellow</option><option value="yellow_red"${sel("yellow_red", c.kind)}>🟨🟥 Second yellow</option><option value="red"${sel("red", c.kind)}>🟥 Red</option></select>
    <button type="button" class="remove-btn" data-remove-card aria-label="Remove this card">×</button>
  </div>`;
}

const KICK_ICON = { scored: "✓", saved: "🧤", missed: "✗" };
function kickRowHtml(k = {}) {
  const sel = (v, cur) => (v === cur ? " selected" : "");
  return `<div class="kick-row">
    <select name="k_side" aria-label="Taker's team"><option value="home"${sel("home", k.side)}>Home</option><option value="away"${sel("away", k.side)}>Away</option></select>
    <input name="k_player" list="player-list" placeholder="Taker" value="${escapeHtml(k.player || "")}" aria-label="Penalty taker" autocomplete="off">
    <select name="k_result" aria-label="Result"><option value="scored"${sel("scored", k.result)}>Scored</option><option value="saved"${sel("saved", k.result)}>Saved</option><option value="missed"${sel("missed", k.result)}>Missed</option></select>
    <button type="button" class="remove-btn" data-remove-kick aria-label="Remove this kick">×</button>
  </div>`;
}

function fillPlayerList() {
  $("#player-list").innerHTML = state.players.map(p => `<option value="${escapeHtml(p.name)}"></option>`).join("");
  const managers = [...new Set(state.matches.flatMap(m => [m.home_manager, m.away_manager]).filter(Boolean))].sort();
  $("#manager-list").innerHTML = managers.map(n => `<option value="${escapeHtml(n)}"></option>`).join("");
  const referees = [...new Set(state.matches.map(m => m.referee).filter(Boolean))].sort();
  $("#referee-list").innerHTML = referees.map(n => `<option value="${escapeHtml(n)}"></option>`).join("");
  const teamNames = [...new Map(state.matches.flatMap(m => [m.home_team, m.away_team]).map(n => [keyOf(n), n])).values()].sort();
  $("#team-list").innerHTML = teamNames.map(n => `<option value="${escapeHtml(n)}"></option>`).join("");
  const comps = [...new Map(state.matches.filter(m => m.competition).map(m => [keyOf(m.competition), m.competition])).values()].sort();
  $("#competition-list").innerHTML = comps.map(n => `<option value="${escapeHtml(n)}"></option>`).join("");
}

// Typing a competition you've logged before fills in the tier you gave it last time.
form.elements.competition.addEventListener("change", () => {
  if (form.elements.tier.value) return;
  const prev = state.matches.filter(x => (x.tier != null || x.cup) && x.competition && keyOf(x.competition) === keyOf(form.elements.competition.value))
    .sort((a, b) => b.match_date.localeCompare(a.match_date))[0];
  if (prev) form.elements.tier.value = prev.cup || prev.tier;
});

// The other leg is shown the way it was played: today's away team was at home then.
function syncOtherLeg() {
  const leg = form.elements.leg.value;
  $("#other-leg").hidden = !leg;
  $("#other-leg-title").textContent = `Score of the ${leg === "1" ? "2nd" : "1st"} leg`;
  for (const [field, team] of [["other_away", normName(form.elements.away.value) || "Away team"], ["other_home", normName(form.elements.home.value) || "Home team"]]) {
    form.elements[field].placeholder = team;
    form.elements[field].setAttribute("aria-label", team + " goals in the other leg");
  }
}
["home", "away", "leg"].forEach(n => form.elements[n].addEventListener("input", syncOtherLeg));

// Tap an earlier companion to add them.
const splitNames = text => [...new Map(String(text || "").split(",").map(normName).filter(Boolean).map(n => [keyOf(n), n])).values()];
function syncCompanionChips() {
  const chosen = new Set(splitNames(form.elements.companions.value).map(keyOf));
  const known = splitNames(state.matches.flatMap(m => m.companions || []).join(",")).filter(n => !chosen.has(keyOf(n))).sort();
  $("#companion-chips").innerHTML = known.map(n => `<button type="button" class="secondary-btn sm" data-companion="${escapeHtml(n)}">＋ ${escapeHtml(n)}</button>`).join("");
}
form.elements.companions.addEventListener("input", syncCompanionChips);
$("#companion-chips").addEventListener("click", e => {
  const b = e.target.closest("[data-companion]");
  if (!b) return;
  form.elements.companions.value = [...splitNames(form.elements.companions.value), b.dataset.companion].join(", ");
  syncCompanionChips();
});

// The "I supported" options show the real team names.
function syncSupportedLabels() {
  const sel = form.elements.supported, home = normName(form.elements.home.value), away = normName(form.elements.away.value);
  sel.options[1].textContent = home ? `${home} (home)` : "Home team";
  sel.options[2].textContent = away ? `${away} (away)` : "Away team";
}
form.elements.home.addEventListener("input", syncSupportedLabels);
form.elements.away.addEventListener("input", syncSupportedLabels);

const lastCurrency = () => {
  const m = state.matches.filter(x => x.ticket_currency).sort((a, b) => b.match_date.localeCompare(a.match_date))[0];
  return m ? m.ticket_currency : "";
};

/* ---- weather lookup (Open-Meteo historical archive: free, no key) ---- */
const WEATHER_ICON = { clear: "☀️", cloudy: "☁️", fog: "🌫️", rain: "🌧️", snow: "❄️", storm: "⛈️" };
function weatherFromCode(code) { // WMO weather codes
  if (code === 0 || code === 1) return "clear";
  if (code === 2 || code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95 && code <= 99) return "storm";
  return null;
}
const LIGHT_ICON = { daylight: "☀️", dusk: "🌆", dark: "🌙" };
const MATCH_WINDOW_MIN = 110; // kick-off to full-time, roughly

// The wall-clock date and time in a time zone at a moment (seconds since 1970).
function wallClock(epochSec, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(epochSec * 1000)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hh: Number(p.hour), mm: Number(p.minute) };
}

// The moment (seconds since 1970) when the wall clock in a time zone shows `date` hh:mm. Handles summer and winter time.
function zonedEpoch(date, hh, mm, tz) {
  const [y, mo, d] = date.split("-").map(Number), want = Date.UTC(y, mo - 1, d, hh, mm);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const w = wallClock(guess / 1000, tz), [wy, wmo, wd] = w.date.split("-").map(Number);
    guess -= Date.UTC(wy, wmo - 1, wd, w.hh, w.mm) - want;
  }
  return guess / 1000;
}

// daylight = all of the match between sunrise and sunset; dark = none of it; dusk = daylight fades during the match.
function lightFromSun(kick, rise, set, minutes = MATCH_WINDOW_MIN) {
  const end = kick + minutes * 60;
  if (end <= rise || kick >= set) return "dark";
  if (kick >= rise && end <= set) return "daylight";
  return "dusk";
}

const shiftDay = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

// Temperature, weather and light for a match, from Open-Meteo. Times are requested as absolute moments and converted
// with the stadium's own time zone, because the API's local times ignore summer/winter time for past dates.
async function loadSky(stadium, date, kickoff) {
  const lastSafe = shiftDay(new Date().toISOString().slice(0, 10), -6);       // the archive trails real time by about 5 days
  const end = shiftDay(date, 1) <= lastSafe ? shiftDay(date, 1) : date;
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${stadium.lat}&longitude=${stadium.lng}&start_date=${shiftDay(date, -1)}&end_date=${end}&hourly=temperature_2m,weather_code&daily=sunrise,sunset&timezone=auto&timeformat=unixtime`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const j = await res.json(), tz = j.timezone || "UTC";
  const [hh, mm] = (kickoff || "19:00").split(":").map(Number);
  const kick = zonedEpoch(date, hh, mm, tz);
  const out = { temperature: null, weather: null, light: null };

  const hrs = j.hourly || {}, times = hrs.time || [], target = kick + 3600;     // the hour after kick-off, roughly mid-match
  let best = -1;
  times.forEach((t, i) => { if (best < 0 || Math.abs(t - target) < Math.abs(times[best] - target)) best = i; });
  if (best >= 0 && Math.abs(times[best] - target) <= 1800 && (hrs.temperature_2m || [])[best] != null) {
    out.temperature = Math.round(hrs.temperature_2m[best]);
    out.weather = weatherFromCode((hrs.weather_code || [])[best]);
  }
  if (kickoff) {
    const dly = j.daily || {}, k = (dly.time || []).findIndex((_, n) => dly.sunrise[n] != null && dly.sunset[n] != null && wallClock(dly.sunrise[n], tz).date === date);
    if (k >= 0) out.light = lightFromSun(kick, dly.sunrise[k], dly.sunset[k]);
  }
  return out;
}

async function fetchWeather() {
  const status = $("#weather-status"), date = form.elements.date.value;
  const stadium = findStadiumByName(form.elements.stadium.value);
  if (!date) { status.textContent = "Pick the date first."; return; }
  if (!stadium || stadium.lat == null) { status.textContent = "This stadium isn’t on your map yet. Save the match, wait for its pin, then edit the match and try again."; return; }
  const kickoff = form.elements.kickoff.value;
  status.textContent = "Looking up…";
  try {
    const sky = await loadSky(stadium, date, kickoff);
    if (sky.temperature == null && !sky.light) { status.textContent = "No weather data for that moment (very recent matches can take a few days)."; return; }
    if (sky.temperature != null) { form.elements.temperature.value = sky.temperature; form.elements.weather.value = sky.weather || ""; }
    if (sky.light) form.elements.light.value = sky.light;
    status.textContent = "Filled in from Open-Meteo, approximate (a ~25 km grid, the hour after kick-off). " +
      (kickoff ? "The light follows sunrise and sunset at the stadium." : "Add the kick-off time to get the light too (the weather assumed 19:00).");
  } catch (err) {
    status.textContent = "Couldn’t fetch the weather: " + errMsg(err);
  }
}
$("#fetch-weather").addEventListener("click", fetchWeather);

// Fill in weather and light for existing matches that miss them. Never overwrites what you entered.
async function backfillSky() {
  const btn = $("#backfill"), status = $("#backfill-status");
  const todo = state.matches.filter(m => m.weather == null || m.temperature_c == null || m.light == null);
  if (!todo.length) { status.textContent = "Nothing to fill in: every match already has weather and light."; return; }
  let filled = 0, noPin = 0, noKickoff = 0, noData = 0, failed = 0;
  btn.disabled = true;
  for (const [i, m] of todo.entries()) {
    status.textContent = `Looking up match ${i + 1} of ${todo.length}…`;
    const st = stadiumById(m.stadium_id);
    if (!st || st.lat == null) { noPin++; continue; }
    if (!m.kickoff_time) { noKickoff++; continue; }
    try {
      const sky = await loadSky(st, m.match_date, timeText(m.kickoff_time));
      const patch = {};
      if (m.weather == null && sky.weather) patch.weather = sky.weather;
      if (m.temperature_c == null && sky.temperature != null) patch.temperature_c = sky.temperature;
      if (m.light == null && sky.light) patch.light = sky.light;
      if (Object.keys(patch).length) { Object.assign(m, await db.updateMatch(m.id, patch)); filled++; } else noData++;
    } catch (err) {
      console.warn("Hop: weather lookup failed for", m.match_date, err);
      failed++;
    }
    await sleep(300); // gentle on the free service
  }
  btn.disabled = false;
  render();
  const skipped = [noPin && `${noPin} without a map pin`, noKickoff && `${noKickoff} without a kick-off time`, noData && `${noData} with no data available`, failed && `${failed} failed`].filter(Boolean);
  status.textContent = `Updated ${plural(filled, "match", "matches")}.` + (skipped.length ? ` Skipped: ${skipped.join(", ")}.` : "");
}
$("#backfill").addEventListener("click", () => backfillSky().catch(err => showError("Auto-fill stopped: " + errMsg(err))));

function populateForm(m) {
  const s = stadiumById(m.stadium_id) || {};
  const pn = new Map(state.players.map(p => [p.id, p.name]));
  const set = (name, v) => { form.elements[name].value = v ?? ""; };
  set("home", m.home_team); set("away", m.away_team);
  set("stadium", s.name); set("city", s.city); set("country", s.country); set("capacity", s.capacity);
  set("competition", m.competition); set("tier", m.cup || m.tier); set("date", m.match_date); set("gender", m.gender === "women" ? "women" : "men");
  set("home_score", m.home_score); set("away_score", m.away_score);
  set("kickoff", timeText(m.kickoff_time)); set("leg", m.leg); set("attendance", m.attendance);
  set("notes", m.notes);
  set("companions", (m.companions || []).join(", "));
  set("other_home", m.other_leg_home); set("other_away", m.other_leg_away);
  set("light", m.light); set("supported", m.supported_side); set("referee", m.referee); set("weather", m.weather); set("temperature", m.temperature_c);
  set("ticket_price", m.ticket_price); set("ticket_currency", m.ticket_currency);
  set("home_manager", m.home_manager); set("away_manager", m.away_manager);
  set("so_home", m.shootout_home); set("so_away", m.shootout_away);
  form.elements.extra_time.checked = !!m.extra_time;
  const names = side => state.appearances.filter(a => a.match_id === m.id && a.side === side).map(a => pn.get(a.player_id)).filter(Boolean).join("\n");
  set("home_players", names("home")); set("away_players", names("away"));
  const gs = state.goals.filter(g => g.match_id === m.id).sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999) || (a.stoppage || 0) - (b.stoppage || 0));
  const ss = state.substitutions.filter(x => x.match_id === m.id).sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999) || (a.stoppage || 0) - (b.stoppage || 0));
  $("#sub-rows").innerHTML = ss.map(x => subRowHtml({ side: x.side, off: pn.get(x.player_off_id) || "", on: pn.get(x.player_on_id) || "", minute: x.minute == null ? "" : x.minute + (x.stoppage ? "+" + x.stoppage : "") })).join("");
  const cs = state.cards.filter(x => x.match_id === m.id).sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999) || (a.stoppage || 0) - (b.stoppage || 0));
  $("#card-rows").innerHTML = cs.map(x => cardRowHtml({ side: x.side, player: pn.get(x.player_id) || "", minute: x.minute == null ? "" : x.minute + (x.stoppage ? "+" + x.stoppage : ""), kind: x.kind })).join("");
  const ks = state.shootoutKicks.filter(k => k.match_id === m.id).sort((a, b) => a.kick_no - b.kick_no);
  $("#kick-rows").innerHTML = ks.map(k => kickRowHtml({ side: k.side, player: pn.get(k.player_id) || "", result: k.result })).join("");
  $("#goal-rows").innerHTML = gs.map(g => goalRowHtml({ side: g.side, player: pn.get(g.player_id) || "", minute: g.minute == null ? "" : g.minute + (g.stoppage ? "+" + g.stoppage : ""), kind: g.kind })).join("");
}

function openDialog(match) {
  editingId = match ? match.id : null;
  form.reset();
  $("#goal-rows").innerHTML = "";
  $("#sub-rows").innerHTML = "";
  $("#kick-rows").innerHTML = "";
  $("#card-rows").innerHTML = "";
  $("#form-error").hidden = true;
  $("#dialog-title").textContent = match ? "Edit match" : "Log a match";
  $("#save-match").textContent = match ? "Save changes" : "Save match";
  fillPlayerList();
  $("#weather-status").textContent = "";
  if (match) populateForm(match); else form.elements.ticket_currency.value = lastCurrency();
  syncSupportedLabels();
  syncOtherLeg();
  syncCompanionChips();
  // open the optional sections only when they hold something
  const filled = (...names) => names.some(n => String(form.elements[n].value).trim() !== "");
  $("#more-details").open = filled("kickoff", "leg", "attendance", "capacity", "home_manager", "away_manager", "referee", "ticket_price", "weather", "temperature", "light") || form.elements.extra_time.checked;
  $("#more-goals").open = !!$("#goal-rows").children.length;
  $("#more-subs").open = !!$("#sub-rows").children.length;
  $("#more-cards").open = !!$("#card-rows").children.length;
  $("#more-shootout").open = filled("so_home", "so_away") || !!$("#kick-rows").children.length;
  $("#more-players").open = filled("home_players", "away_players");
  dialog.showModal();
}
$("#quick-add").addEventListener("click", () => openDialog());
$("#matches-add").addEventListener("click", () => openDialog());
$("#close-dialog").addEventListener("click", () => dialog.close());
$("#cancel-dialog").addEventListener("click", () => dialog.close());
$("#add-goal").addEventListener("click", () => {
  $("#goal-rows").insertAdjacentHTML("beforeend", goalRowHtml());
  $("#goal-rows").lastElementChild.querySelector("[name=g_player]").focus();
});
$("#goal-rows").addEventListener("click", e => { const b = e.target.closest("[data-remove-goal]"); if (b) b.closest(".goal-row").remove(); });
$("#add-sub").addEventListener("click", () => {
  $("#sub-rows").insertAdjacentHTML("beforeend", subRowHtml());
  $("#sub-rows").lastElementChild.querySelector("[name=s_off]").focus();
});
$("#add-card").addEventListener("click", () => {
  $("#card-rows").insertAdjacentHTML("beforeend", cardRowHtml());
  $("#card-rows").lastElementChild.querySelector("[name=c_player]").focus();
});
$("#card-rows").addEventListener("click", e => { const b = e.target.closest("[data-remove-card]"); if (b) b.closest(".card-row").remove(); });
$("#add-kick").addEventListener("click", () => {
  $("#kick-rows").insertAdjacentHTML("beforeend", kickRowHtml());
  $("#kick-rows").lastElementChild.querySelector("[name=k_player]").focus();
});
$("#kick-rows").addEventListener("click", e => { const b = e.target.closest("[data-remove-kick]"); if (b) b.closest(".kick-row").remove(); });
$("#sub-rows").addEventListener("click", e => { const b = e.target.closest("[data-remove-sub]"); if (b) b.closest(".sub-row").remove(); });

// Typing a stadium we already know fills in its city, country and capacity.
form.elements.stadium.addEventListener("change", () => {
  const s = findStadiumByName(form.elements.stadium.value);
  if (!s) return;
  if (!form.elements.city.value) form.elements.city.value = s.city || "";
  if (!form.elements.country.value) form.elements.country.value = s.country || "";
  if (!form.elements.capacity.value && s.capacity) form.elements.capacity.value = s.capacity;
});

/* ---------- reading & checking the form ---------- */

function parseMinute(raw) {
  if (!raw) return { minute: null, stoppage: null };
  const m = /^(\d{1,3})(?:\s*\+\s*(\d{1,2}))?$/.exec(raw);
  if (!m || Number(m[1]) > 150 || (m[2] && Number(m[2]) > 30)) return null;
  return { minute: Number(m[1]), stoppage: m[2] && Number(m[2]) > 0 ? Number(m[2]) : null };
}

function readForm() {
  const f = Object.fromEntries(new FormData(form));
  const int = (v, min, max) => {
    if (v === "" || v == null) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
  };
  const hs = int(f.home_score, 0, 99), as = int(f.away_score, 0, 99);
  if (Number.isNaN(hs) || Number.isNaN(as) || (hs === null) !== (as === null)) return { error: "Enter both scores as whole numbers, or leave both empty." };
  const attendance = int(f.attendance, 0, 1000000);
  if (Number.isNaN(attendance)) return { error: "Attendance must be a whole number." };
  const capacity = int(f.capacity, 1, 1000000);
  if (Number.isNaN(capacity)) return { error: "Stadium capacity must be a whole number." };

  const temperature = int(f.temperature, -60, 60);
  if (Number.isNaN(temperature)) return { error: "Temperature must be a whole number of degrees between -60 and 60." };
  let price = null, currency = null;
  if (String(f.ticket_price).trim() !== "") {
    price = Number(f.ticket_price);
    if (!Number.isFinite(price) || price < 0 || price > 9999999) return { error: "Ticket price must be a number, 0 or more." };
    price = Math.round(price * 100) / 100;
    currency = normName(f.ticket_currency).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) return { error: "Add the ticket currency as three letters, for example DKK or EUR." };
  }

  const goals = [];
  for (const row of form.querySelectorAll(".goal-row")) {
    const player = normName(row.querySelector("[name=g_player]").value);
    const minuteRaw = row.querySelector("[name=g_minute]").value.trim();
    if (!player && !minuteRaw) continue; // ignore empty rows
    if (!player) return { error: "Each goal needs a scorer." };
    const mm = parseMinute(minuteRaw);
    if (!mm) return { error: `“${minuteRaw}” isn’t a valid minute. Use e.g. 67 or 45+2.` };
    goals.push({ side: row.querySelector("[name=g_side]").value, player, ...mm, kind: row.querySelector("[name=g_kind]").value });
  }
  if (goals.length && hs === null) return { error: "You entered goals but no score. Add the final score too." };
  if (hs !== null) {
    const h = goals.filter(g => g.side === "home").length, a = goals.filter(g => g.side === "away").length;
    if (h > hs || a > as) return { error: `You entered ${h}–${a} in goals, but the score is ${hs}–${as}.` };
  }

  const subs = [];
  for (const row of form.querySelectorAll(".sub-row")) {
    const off = normName(row.querySelector("[name=s_off]").value), on = normName(row.querySelector("[name=s_on]").value);
    const minuteRaw = row.querySelector("[name=s_minute]").value.trim();
    if (!off && !on && !minuteRaw) continue; // ignore empty rows
    if (!off || !on) return { error: "Each substitution needs the player coming off and the player coming on." };
    if (keyOf(off) === keyOf(on)) return { error: "The players coming off and on must be different people." };
    const mm = parseMinute(minuteRaw);
    if (!mm) return { error: `“${minuteRaw}” isn’t a valid minute. Use e.g. 67 or 45+2.` };
    subs.push({ side: row.querySelector("[name=s_side]").value, off, on, ...mm });
  }

  const soHome = int(f.so_home, 0, 30), soAway = int(f.so_away, 0, 30);
  if (Number.isNaN(soHome) || Number.isNaN(soAway)) return { error: "Shoot-out scores must be whole numbers." };
  if ((soHome === null) !== (soAway === null)) return { error: "Enter both shoot-out scores, or leave both empty." };
  // the other leg only counts when this match is part of a two-legged tie
  const otherHome = f.leg ? int(f.other_home, 0, 99) : null, otherAway = f.leg ? int(f.other_away, 0, 99) : null;
  if (Number.isNaN(otherHome) || Number.isNaN(otherAway)) return { error: "The other leg’s score must be whole numbers." };
  if ((otherHome === null) !== (otherAway === null)) return { error: "Enter both scores of the other leg, or leave both empty." };
  if (soHome !== null) {
    const onAggregate = f.leg === "2" && otherHome !== null;
    if (hs === null || (onAggregate ? hs + otherHome !== as + otherAway : hs !== as)) return { error: onAggregate
      ? "A shoot-out follows a level aggregate score. Check both legs."
      : "A shoot-out follows a level match score. Check the score above (after extra time, without the shoot-out)." };
    if (soHome === soAway) return { error: "A shoot-out can’t end level." };
  }
  const kicks = [];
  for (const row of form.querySelectorAll(".kick-row")) {
    const player = normName(row.querySelector("[name=k_player]").value);
    if (!player) continue; // ignore empty rows
    kicks.push({ side: row.querySelector("[name=k_side]").value, player, result: row.querySelector("[name=k_result]").value, kick_no: kicks.length + 1 });
  }
  if (kicks.length && soHome === null) return { error: "You entered kicks but no shoot-out score. Add the shoot-out score too." };
  if (soHome !== null) {
    const h = kicks.filter(k => k.side === "home" && k.result === "scored").length, a = kicks.filter(k => k.side === "away" && k.result === "scored").length;
    if (h > soHome || a > soAway) return { error: `You entered ${h}–${a} scored kicks, but the shoot-out score is ${soHome}–${soAway}.` };
  }

  const cards = [];
  for (const row of form.querySelectorAll(".card-row")) {
    const player = normName(row.querySelector("[name=c_player]").value);
    const minuteRaw = row.querySelector("[name=c_minute]").value.trim();
    if (!player && !minuteRaw) continue; // ignore empty rows
    if (!player) return { error: "Each card needs a player." };
    const mm = parseMinute(minuteRaw);
    if (!mm) return { error: `“${minuteRaw}” isn’t a valid minute. Use e.g. 67 or 45+2.` };
    cards.push({ side: row.querySelector("[name=c_side]").value, player, ...mm, kind: row.querySelector("[name=c_kind]").value });
  }
  const tally = new Map();
  for (const c of cards) {
    const t = tally.get(keyOf(c.player)) || { name: c.player, yellow: 0, off: 0 };
    if (c.kind === "yellow") t.yellow++; else t.off++;
    tally.set(keyOf(c.player), t);
  }
  for (const t of tally.values()) {
    if (t.yellow > 1) return { error: `${t.name} has two yellow cards. A second yellow is a red: choose “Second yellow” for it.` };
    if (t.off > 1) return { error: `${t.name} can only be sent off once in a match.` };
  }

  // Line-ups: the typed lists first, then substitutes, then any scorer who isn't listed yet.
  const lines = t => String(t || "").split("\n").map(normName).filter(Boolean);
  const seen = new Map();
  lines(f.home_players).forEach(n => { if (!seen.has(keyOf(n))) seen.set(keyOf(n), { name: n, side: "home" }); });
  lines(f.away_players).forEach(n => { if (!seen.has(keyOf(n))) seen.set(keyOf(n), { name: n, side: "away" }); });
  subs.forEach(x => [x.off, x.on].forEach(n => { if (!seen.has(keyOf(n))) seen.set(keyOf(n), { name: n, side: x.side }); }));
  cards.forEach(c => { if (!seen.has(keyOf(c.player))) seen.set(keyOf(c.player), { name: c.player, side: c.side }); });
  kicks.forEach(k => { if (!seen.has(keyOf(k.player))) seen.set(keyOf(k.player), { name: k.player, side: k.side }); });
  goals.forEach(g => { if (!seen.has(keyOf(g.player))) seen.set(keyOf(g.player), { name: g.player, side: g.kind === "own_goal" ? opposite(g.side) : g.side }); });

  return {
    stadium: { name: f.stadium, city: normName(f.city), country: normName(f.country), capacity },
    match: {
      match_date: f.date,
      home_team: normName(f.home),
      away_team: normName(f.away),
      home_score: hs,
      away_score: as,
      competition: normName(f.competition) || null,
      kickoff_time: f.kickoff || null,
      attendance,
      leg: f.leg ? Number(f.leg) : null,
      home_manager: normName(f.home_manager) || null,
      away_manager: normName(f.away_manager) || null,
      tier: Number(f.tier) || null,
      cup: f.tier === "national" || f.tier === "european" ? f.tier : null,
      companions: splitNames(f.companions),
      other_leg_home: otherHome,
      other_leg_away: otherAway,
      gender: f.gender === "women" ? "women" : "men",
      extra_time: form.elements.extra_time.checked,
      shootout_home: soHome,
      shootout_away: soAway,
      supported_side: f.supported === "home" || f.supported === "away" ? f.supported : null,
      referee: normName(f.referee) || null,
      weather: f.weather || null,
      light: f.light || null,
      temperature_c: temperature,
      ticket_price: price,
      ticket_currency: currency,
      notes: f.notes.trim() || null
    },
    goals,
    subs,
    kicks,
    cards,
    appearances: [...seen.values()]
  };
}

/* ---------- saving ---------- */

// Find the stadium by name (case-insensitive) or create it. Keeps one row per ground.
async function ensureStadium({ name, city, country, capacity }) {
  let s = findStadiumByName(name);
  if (s) {
    const patch = {};
    if (!s.city && city) patch.city = city;
    if (!s.country && country) patch.country = country;
    if (capacity != null && s.capacity !== capacity) patch.capacity = capacity;
    if (s.wishlisted) patch.wishlisted = false; // visited now, so no longer a wish
    if (Object.keys(patch).length) Object.assign(s, await db.updateStadium(s.id, patch));
    return s;
  }
  try {
    s = await db.insertStadium({ name: normName(name), city: city || null, country: country || null, capacity, wishlisted: false });
  } catch (err) {
    if (err.code === "23505") { // created meanwhile (e.g. on another device): reload and reuse it
      state.stadiums = await db.loadStadiums();
      s = findStadiumByName(name);
      if (s) return s;
    }
    throw err;
  }
  state.stadiums.push(s);
  return s;
}

// Make sure every name has a player row; returns a Map of lower-case name -> player.
// Names that differ only in case or spacing ("salah" / "Salah") are one player; the first spelling wins.
async function ensurePlayers(names) {
  const wanted = new Map();
  names.forEach(n => { if (!wanted.has(keyOf(n))) wanted.set(keyOf(n), normName(n)); });
  const index = () => new Map(state.players.map(p => [keyOf(p.name), p]));
  const missing = () => [...wanted].filter(([k]) => !index().has(k)).map(([, n]) => n);
  if (missing().length) {
    try {
      state.players.push(...await db.insertPlayers(missing().map(name => ({ name }))));
    } catch (err) {
      if (err.code !== "23505") throw err;
      state.players = await db.loadPlayers(); // someone added one meanwhile: reload, add what's left
      if (missing().length) state.players.push(...await db.insertPlayers(missing().map(name => ({ name }))));
    }
  }
  return index();
}

// A ground with no matches and not on the wishlist has no reason to exist.
async function cleanupStadiums() {
  const used = new Set(state.matches.map(m => m.stadium_id));
  for (const s of state.stadiums.filter(x => !used.has(x.id) && !x.wishlisted)) {
    try { await db.deleteStadium(s.id); state.stadiums = state.stadiums.filter(x => x.id !== s.id); }
    catch (err) { console.warn("Hop: couldn't remove unused stadium", s.name, err); }
  }
}

form.addEventListener("submit", async e => {
  e.preventDefault();
  const errBox = $("#form-error"), btn = $("#save-match");
  errBox.hidden = true;
  const parsed = readForm();
  if (parsed.error) { errBox.textContent = parsed.error; errBox.hidden = false; return; }

  btn.disabled = true; btn.textContent = "Saving…";
  try {
    const st = await ensureStadium(parsed.stadium);
    const matchRow = { ...parsed.match, stadium_id: st.id };
    const row = editingId ? await db.updateMatch(editingId, matchRow) : await db.insertMatch(matchRow);

    const names = [...parsed.appearances.map(a => a.name), ...parsed.goals.map(g => g.player), ...parsed.subs.flatMap(x => [x.off, x.on]), ...parsed.kicks.map(k => k.player), ...parsed.cards.map(c => c.player)];
    const players = names.length ? await ensurePlayers(names) : new Map();
    const pid = n => players.get(keyOf(n)).id;
    const kids = await db.saveMatchChildren(row.id, {
      appearances: parsed.appearances.map(a => ({ match_id: row.id, player_id: pid(a.name), side: a.side })),
      goals: parsed.goals.map(g => ({ match_id: row.id, player_id: pid(g.player), side: g.side, minute: g.minute, stoppage: g.stoppage, kind: g.kind })),
      substitutions: parsed.subs.map(x => ({ match_id: row.id, side: x.side, player_off_id: pid(x.off), player_on_id: pid(x.on), minute: x.minute, stoppage: x.stoppage })),
      shootoutKicks: parsed.kicks.map(k => ({ match_id: row.id, side: k.side, player_id: pid(k.player), kick_no: k.kick_no, result: k.result })),
      cards: parsed.cards.map(c => ({ match_id: row.id, side: c.side, player_id: pid(c.player), minute: c.minute, stoppage: c.stoppage, kind: c.kind }))
    }, !!editingId);

    state.matches = state.matches.filter(m => m.id !== row.id).concat(row);
    state.appearances = state.appearances.filter(a => a.match_id !== row.id).concat(kids.appearances);
    state.goals = state.goals.filter(g => g.match_id !== row.id).concat(kids.goals);
    state.substitutions = state.substitutions.filter(x => x.match_id !== row.id).concat(kids.substitutions);
    state.shootoutKicks = state.shootoutKicks.filter(k => k.match_id !== row.id).concat(kids.shootoutKicks);
    state.cards = state.cards.filter(x => x.match_id !== row.id).concat(kids.cards);
    await cleanupStadiums(); // e.g. the old ground after changing a match's stadium
    sortState();
    render();
    dialog.close();
    showView("matches");
  } catch (err) {
    errBox.textContent = "Couldn’t save: " + errMsg(err) + errHint(err);
    errBox.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = editingId ? "Save changes" : "Save match";
  }
});

async function deleteMatch(id) {
  const m = state.matches.find(x => x.id === id);
  if (!m || !confirm(`Delete ${m.home_team} v ${m.away_team} (${fmtDate(m.match_date)})? This can’t be undone.`)) return;
  try {
    await db.deleteMatch(id); // its goals and line-ups go with it
    state.matches = state.matches.filter(x => x.id !== id);
    state.goals = state.goals.filter(g => g.match_id !== id);
    state.appearances = state.appearances.filter(a => a.match_id !== id);
    state.substitutions = state.substitutions.filter(x => x.match_id !== id);
    state.shootoutKicks = state.shootoutKicks.filter(k => k.match_id !== id);
    state.cards = state.cards.filter(x => x.match_id !== id);
    await cleanupStadiums();
    render();
  } catch (err) {
    showError("Couldn’t delete the match: " + errMsg(err));
  }
}

document.addEventListener("click", e => {
  const ed = e.target.closest("[data-edit]"), del = e.target.closest("[data-delete]");
  if (ed) { const m = state.matches.find(x => x.id === ed.dataset.edit); if (m) openDialog(m); }
  else if (del) deleteMatch(del.dataset.delete);
});

/* ---------- wishlist ---------- */

$("#wishlist-form").addEventListener("submit", async e => {
  e.preventDefault();
  const wform = e.currentTarget;
  const name = normName($("#wish-name").value);
  if (!name) return;
  const city = normName($("#wish-city").value), country = normName($("#wish-country").value);
  try {
    const existing = findStadiumByName(name);
    if (existing) {
      if (state.matches.some(m => m.stadium_id === existing.id)) { showError(`You’ve already been to ${existing.name}. It’s on your map.`); return; }
      if (existing.wishlisted) { showError(`${existing.name} is already on your wishlist.`); return; }
      Object.assign(existing, await db.updateStadium(existing.id, { wishlisted: true }));
    } else {
      state.stadiums.push(await db.insertStadium({ name, city: city || null, country: country || null, wishlisted: true }));
    }
    sortState();
    wform.reset();
    render();
  } catch (err) {
    showError("Couldn’t save the stadium: " + errMsg(err));
  }
});

async function removeWish(id) {
  try {
    await db.deleteStadium(id);
    state.stadiums = state.stadiums.filter(s => s.id !== id);
    render();
  } catch (err) {
    showError("Couldn’t remove it: " + errMsg(err));
    render();
  }
}

/* ---------- rendering ---------- */

const goalSuffix = g => g.kind === "penalty" ? " (pen)" : g.kind === "own_goal" ? " (og)" : "";
const minuteText = g => g.minute == null ? "" : `${g.minute}${g.stoppage ? "+" + g.stoppage : ""}'`;

function goalsHtml(m) {
  const pn = new Map(state.players.map(p => [p.id, p.name]));
  const gs = state.goals.filter(g => g.match_id === m.id).sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999) || (a.stoppage || 0) - (b.stoppage || 0));
  return ["home", "away"].map(side => {
    const list = gs.filter(g => g.side === side);
    if (!list.length) return "";
    const team = side === "home" ? m.home_team : m.away_team;
    return `<div class="goal-line">⚽ <b>${escapeHtml(team)}</b> ${list.map(g => escapeHtml(`${minuteText(g)} ${pn.get(g.player_id) || "?"}${goalSuffix(g)}`.trim())).join(", ")}</div>`;
  }).join("");
}

function subsHtml(m) {
  const pn = new Map(state.players.map(p => [p.id, p.name]));
  const ss = state.substitutions.filter(x => x.match_id === m.id).sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999) || (a.stoppage || 0) - (b.stoppage || 0));
  return ["home", "away"].map(side => {
    const list = ss.filter(x => x.side === side);
    if (!list.length) return "";
    const team = side === "home" ? m.home_team : m.away_team;
    return `<div class="goal-line">🔁 <b>${escapeHtml(team)}</b> ${list.map(x => escapeHtml(`${minuteText(x)} ${pn.get(x.player_off_id) || "?"} → ${pn.get(x.player_on_id) || "?"}`.trim())).join(", ")}</div>`;
  }).join("");
}

function cardsHtml(m) {
  const pn = new Map(state.players.map(p => [p.id, p.name]));
  const cs = state.cards.filter(x => x.match_id === m.id).sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999) || (a.stoppage || 0) - (b.stoppage || 0));
  return ["home", "away"].map(side => {
    const list = cs.filter(x => x.side === side);
    if (!list.length) return "";
    const team = side === "home" ? m.home_team : m.away_team;
    return `<div class="goal-line"><b>${escapeHtml(team)}</b> ${list.map(x => escapeHtml(`${CARD_ICON[x.kind] || "?"} ${minuteText(x)} ${pn.get(x.player_id) || "?"}`.replace("  ", " "))).join(", ")}</div>`;
  }).join("");
}

function kicksHtml(m) {
  const pn = new Map(state.players.map(p => [p.id, p.name]));
  const ks = state.shootoutKicks.filter(k => k.match_id === m.id).sort((a, b) => a.kick_no - b.kick_no);
  return ["home", "away"].map(side => {
    const list = ks.filter(k => k.side === side);
    if (!list.length) return "";
    const team = side === "home" ? m.home_team : m.away_team;
    return `<div class="goal-line">🥅 <b>${escapeHtml(team)}</b> ${list.map(k => escapeHtml(`${KICK_ICON[k.result]} ${pn.get(k.player_id) || "?"}`)).join(", ")}</div>`;
  }).join("");
}

function managersHtml(m) {
  if (!m.home_manager && !m.away_manager) return "";
  return `<div class="goal-line">🧥 Managers <b>${escapeHtml(m.home_manager || "?")}</b> v <b>${escapeHtml(m.away_manager || "?")}</b></div>`;
}

// e.g. "1st leg: Away 2–1 Home · 3–3 on aggregate"
function otherLegText(m) {
  if (m.other_leg_home == null) return "";
  const agg = m.home_score == null ? "" : ` · ${m.home_score + m.other_leg_home}–${m.away_score + m.other_leg_away} on aggregate${m.leg === 1 ? " after both legs" : ""}`;
  return `${m.leg === 1 ? "2nd" : "1st"} leg: ${m.away_team} ${m.other_leg_away}–${m.other_leg_home} ${m.home_team}${agg}`;
}

function matchCard(m) {
  const s = stadiumById(m.stadium_id);
  const where = s ? escapeHtml(s.name) + (placeText(s) ? " · " + escapeHtml(placeText(s)) : "") : "";
  const score = scoreText(m);
  const meta = [fmtDate(m.match_date), timeText(m.kickoff_time) && "kick-off " + timeText(m.kickoff_time), m.gender === "women" && "women’s match", m.competition, m.tier && "tier " + m.tier, m.cup && m.cup + " cup", legText(m.leg), otherLegText(m), m.extra_time && "after extra time",
    m.attendance != null && fmtNum(m.attendance) + " fans",
    (m.companions || []).length && "with " + m.companions.join(", "),
    m.supported_side && "supported " + (m.supported_side === "home" ? m.home_team : m.away_team), m.referee && "ref. " + m.referee,
    (m.weather || m.temperature_c != null) && [WEATHER_ICON[m.weather], m.temperature_c != null && m.temperature_c + "°C"].filter(Boolean).join(" "),
    m.light && `${LIGHT_ICON[m.light]} ${m.light}`,
    m.ticket_price != null && `ticket ${fmtNum(m.ticket_price)} ${m.ticket_currency}`].filter(Boolean).map(escapeHtml).join(" · ");
  return `<article class="match-card"><div class="match-main"><strong>${escapeHtml(m.home_team)} <span style="color:#9aa5b2">vs</span> ${escapeHtml(m.away_team)}</strong><p>${where}</p><div class="match-meta">${meta}</div>${managersHtml(m)}${goalsHtml(m)}${cardsHtml(m)}${subsHtml(m)}${kicksHtml(m)}<div class="match-actions"><button type="button" class="text-btn sm" data-edit="${escapeHtml(m.id)}">Edit</button><button type="button" class="text-btn sm danger" data-delete="${escapeHtml(m.id)}">Delete</button></div></div>${score ? `<div class="match-score">${escapeHtml(score)}${m.shootout_home != null ? `<small>${escapeHtml(m.shootout_home + "–" + m.shootout_away)} on pens</small>` : ""}</div>` : ""}</article>`;
}

// Run one part of the screen; if it fails, say so but keep the other parts working.
function safely(label, fn) {
  try { fn(); }
  catch (err) { console.error("Hop: couldn't show " + label, err); showError(`Couldn’t show ${label}: ${errMsg(err)}`); }
}

function safeCard(m) {
  try { return matchCard(m); }
  catch (err) {
    console.error("Hop: couldn't show a match", m, err);
    return `<article class="match-card"><div class="match-main"><strong>${escapeHtml(m.home_team)} vs ${escapeHtml(m.away_team)}</strong><p>This match couldn’t be displayed: ${escapeHtml(errMsg(err))}</p></div></article>`;
  }
}

function render() {
  const visitedIds = new Set(state.matches.map(m => m.stadium_id));
  const visitedStadiums = state.stadiums.filter(s => visitedIds.has(s.id));
  const countries = new Set(visitedStadiums.map(s => keyOf(s.country)).filter(Boolean));
  const wishes = state.stadiums.filter(s => s.wishlisted && !visitedIds.has(s.id));

  safely("your numbers", () => {
    $("#stat-matches").textContent = state.matches.length;
    $("#stat-stadiums").textContent = visitedStadiums.length;
    $("#stat-countries").textContent = countries.size;
    $("#stat-wishlist").textContent = wishes.length;
    const n = visitedStadiums.length, c = countries.size;
    $("#stadium-summary").textContent = n ? `${n} unique stadium${n === 1 ? "" : "s"} logged · ${c} countr${c === 1 ? "y" : "ies"} represented` : "No stadiums logged yet.";
  });

  safely("your matches", () => {
    const recent = state.matches.slice(0, 4);
    $("#recent-matches").classList.toggle("empty-state", recent.length === 0);
    $("#recent-matches").innerHTML = recent.length ? recent.map(safeCard).join("") : "Your first match is waiting to be added.";
    $("#all-matches").classList.toggle("empty-state", state.matches.length === 0);
    $("#all-matches").innerHTML = state.matches.length ? state.matches.map(safeCard).join("") : "No matches yet. Add the first one!";
  });

  safely("your wishlist", () => {
    $("#wishlist-items").classList.toggle("empty-state", wishes.length === 0);
    $("#wishlist-items").innerHTML = wishes.length
      ? wishes.map(w => `<article class="wish-card"><div><b>${escapeHtml(w.name)}</b><small>${escapeHtml(placeText(w) || "Location not added")}</small></div><button class="remove-btn" data-remove="${escapeHtml(w.id)}" aria-label="Remove ${escapeHtml(w.name)}">Remove</button></article>`).join("")
      : "Your dream grounds will live here.";
    document.querySelectorAll("[data-remove]").forEach(b => b.addEventListener("click", () => { b.disabled = true; removeWish(b.dataset.remove); }));
  });

  safely("the fun facts", () => renderFacts());
  safely("the map", () => refreshMap());
}

/* ---------- export (download everything as one readable file) ---------- */

// Everything in one structure with names instead of ids, and without any account details.
function buildExport() {
  const pn = new Map(state.players.map(p => [p.id, p.name]));
  const name = id => pn.get(id) || null;
  const group = list => { const g = new Map(); list.forEach(x => { if (!g.has(x.match_id)) g.set(x.match_id, []); g.get(x.match_id).push(x); }); return g; };
  const goals = group(state.goals), cards = group(state.cards), subs = group(state.substitutions), kicks = group(state.shootoutKicks), apps = group(state.appearances);
  const byTime = (a, b) => (a.minute ?? 999) - (b.minute ?? 999) || (a.stoppage || 0) - (b.stoppage || 0);
  const at = x => ({ minute: x.minute, stoppage: x.stoppage });
  const matches = [...state.matches]
    .sort((a, b) => a.match_date.localeCompare(b.match_date) || (a.kickoff_time || "").localeCompare(b.kickoff_time || ""))
    .map(m => {
      const st = stadiumById(m.stadium_id) || {};
      const side = x => (apps.get(m.id) || []).filter(a => a.side === x).map(a => name(a.player_id)).filter(Boolean).sort();
      return {
        date: m.match_date, kickoff_time: timeText(m.kickoff_time) || null,
        home_team: m.home_team, away_team: m.away_team, home_score: m.home_score, away_score: m.away_score,
        competition: m.competition, tier: m.tier, cup: m.cup, companions: m.companions || [],
        other_leg: m.other_leg_home == null ? null : { home_team_goals: m.other_leg_home, away_team_goals: m.other_leg_away }, gender: m.gender, extra_time: !!m.extra_time, leg: m.leg, attendance: m.attendance,
        home_manager: m.home_manager, away_manager: m.away_manager,
        shootout: m.shootout_home == null ? null : { home: m.shootout_home, away: m.shootout_away },
        supported: m.supported_side ? (m.supported_side === "home" ? m.home_team : m.away_team) : null,
        referee: m.referee, weather: m.weather, temperature_c: m.temperature_c, light: m.light,
        ticket: m.ticket_price == null ? null : { price: Number(m.ticket_price), currency: m.ticket_currency },
        notes: m.notes,
        stadium: { name: st.name, city: st.city, country: st.country, capacity: st.capacity, lat: st.lat, lng: st.lng },
        goals: (goals.get(m.id) || []).sort(byTime).map(g => ({ side: g.side, player: name(g.player_id), ...at(g), kind: g.kind })),
        cards: (cards.get(m.id) || []).sort(byTime).map(c => ({ side: c.side, player: name(c.player_id), ...at(c), kind: c.kind })),
        substitutions: (subs.get(m.id) || []).sort(byTime).map(x => ({ side: x.side, player_off: name(x.player_off_id), player_on: name(x.player_on_id), ...at(x) })),
        shootout_kicks: (kicks.get(m.id) || []).sort((a, b) => a.kick_no - b.kick_no).map(k => ({ kick_no: k.kick_no, side: k.side, player: name(k.player_id), result: k.result })),
        players: { home: side("home"), away: side("away") }
      };
    });
  const used = new Set(state.matches.map(m => m.stadium_id));
  const wishlist = state.stadiums.filter(x => x.wishlisted && !used.has(x.id)).map(x => ({ name: x.name, city: x.city, country: x.country, capacity: x.capacity, lat: x.lat, lng: x.lng }));
  return {
    app: "hop", exported_at: new Date().toISOString(),
    counts: { matches: matches.length, stadiums_visited: used.size, wishlist: wishlist.length, players: state.players.length, goals: state.goals.length, cards: state.cards.length, substitutions: state.substitutions.length, shootout_kicks: state.shootoutKicks.length },
    matches, wishlist
  };
}

function downloadExport() {
  const blob = new Blob([JSON.stringify(buildExport(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: `hop-data-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.querySelectorAll("[data-export]").forEach(b => b.addEventListener("click", () => safely("the download", downloadExport)));

/* ---------- login ---------- */

$("#login-form").addEventListener("submit", async e => {
  e.preventDefault();
  const errBox = $("#login-error"), btn = $("#login-btn");
  errBox.textContent = "";
  btn.disabled = true; btn.textContent = "Signing in…";
  try {
    await db.signIn($("#login-email").value.trim(), $("#login-password").value);
  } catch (err) {
    errBox.textContent = /invalid login/i.test(errMsg(err)) ? "Email or password is wrong." : errMsg(err);
  } finally {
    btn.disabled = false; btn.textContent = "Sign in";
  }
});
document.querySelectorAll("[data-signout]").forEach(b => b.addEventListener("click", () => db.signOut()));

async function enter(user) {
  document.body.dataset.auth = "in";
  $("#user-email").textContent = user.email || "";
  try {
    state = { ...emptyState(), ...(await db.load()) }; // any list the loader doesn't return stays an empty list
    sortState();
  } catch (err) {
    showError("Couldn’t load your data: " + errMsg(err) + errHint(err));
  }
  render();
}

function leave() {
  state = emptyState();
  document.body.dataset.auth = "out";
  $("#user-email").textContent = "";
  $("#login-form").reset();
  if (dialog.open) dialog.close();
  resetMap();
  showView("dashboard");
  render();
}

if (!db.ready) {
  document.body.dataset.auth = "out";
  $("#login-error").textContent = "Couldn’t load the login library. Check your connection and reload the page.";
  $("#login-btn").disabled = true;
} else {
  // Fires once at startup (INITIAL_SESSION) and on every login/logout/token refresh.
  // Only react when the user actually changes, and defer: don't call Supabase from inside this callback.
  db.onAuth((event, session) => {
    const uid = session && session.user ? session.user.id : null;
    if (uid === currentUserId) return;
    currentUserId = uid;
    setTimeout(() => (uid ? enter(session.user) : leave()), 0);
  });
}
