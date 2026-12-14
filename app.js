/* Hop — app shell, login and rendering.
 * Data lives in Supabase (db.js); the map lives in map.js. Nothing is stored in the browser except the login session. */

const $ = s => document.querySelector(s);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let state = { stadiums: [], matches: [] };
let currentUserId; // undefined until the first auth event, then a user id or null

/* ---------- helpers ---------- */

const normName = s => String(s ?? "").trim().replace(/\s+/g, " ");
const keyOf = s => normName(s).toLowerCase();
const errMsg = err => (err && err.message) || String(err);
const stadiumById = id => state.stadiums.find(s => s.id === id);
const findStadiumByName = name => state.stadiums.find(s => keyOf(s.name) === keyOf(name));
const placeText = s => [s && s.city, s && s.country].filter(Boolean).join(", ");
const scoreText = m => (m.home_score == null || m.away_score == null) ? "" : `${m.home_score}–${m.away_score}`;
const stars = n => n ? "★".repeat(n) + "☆".repeat(5 - n) : "";
function fmtDate(d) {
  const t = new Date(d + "T00:00:00");
  return isNaN(t) ? String(d) : t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function sortState() {
  state.matches.sort((a, b) => b.match_date.localeCompare(a.match_date) || b.created_at.localeCompare(a.created_at));
  state.stadiums.sort((a, b) => a.name.localeCompare(b.name));
}
let toastTimer;
function showError(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

/* ---------- navigation & dialog ---------- */

function showView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === name));
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  $("#page-title").textContent = ({dashboard:"Your overview",matches:"My matches",stadiums:"Stadium map",wishlist:"Your wishlist"})[name];
  if (name === "stadiums") onStadiumViewShown();
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => showView(b.dataset.go)));

const dialog = $("#match-dialog");
function openDialog() {
  $("#match-form").reset();
  $("#form-error").hidden = true;
  dialog.showModal();
}
$("#quick-add").addEventListener("click", openDialog);
$("#matches-add").addEventListener("click", openDialog);
$("#close-dialog").addEventListener("click", () => dialog.close());
$("#cancel-dialog").addEventListener("click", () => dialog.close());

/* ---------- saving ---------- */

// Find the stadium by name (case-insensitive) or create it. Keeps one row per ground.
async function ensureStadium({ name, city, country }) {
  let s = findStadiumByName(name);
  if (s) {
    const patch = {};
    if (!s.city && city) patch.city = city;
    if (!s.country && country) patch.country = country;
    if (s.wishlisted) patch.wishlisted = false; // visited now, so no longer a wish
    if (Object.keys(patch).length) Object.assign(s, await db.updateStadium(s.id, patch));
    return s;
  }
  try {
    s = await db.insertStadium({ name: normName(name), city: city || null, country: country || null, wishlisted: false });
  } catch (err) {
    if (err.code === "23505") { // created meanwhile (e.g. on another device): reload and reuse it
      state.stadiums = (await db.load()).stadiums;
      s = findStadiumByName(name);
      if (s) return s;
    }
    throw err;
  }
  state.stadiums.push(s);
  return s;
}

$("#match-form").addEventListener("submit", async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.currentTarget));
  const errBox = $("#form-error"), btn = $("#save-match");
  errBox.hidden = true;

  const hs = f.home_score === "" ? null : Number(f.home_score);
  const as = f.away_score === "" ? null : Number(f.away_score);
  if ((hs === null) !== (as === null) || [hs, as].some(v => v !== null && (!Number.isInteger(v) || v < 0))) {
    errBox.textContent = "Enter both scores as whole numbers, or leave both empty.";
    errBox.hidden = false;
    return;
  }

  btn.disabled = true; btn.textContent = "Saving…";
  try {
    const st = await ensureStadium({ name: f.stadium, city: normName(f.city), country: normName(f.country) });
    const row = await db.insertMatch({
      stadium_id: st.id,
      match_date: f.date,
      home_team: normName(f.home),
      away_team: normName(f.away),
      home_score: hs,
      away_score: as,
      competition: normName(f.competition) || null,
      rating: f.rating ? Number(f.rating) : null,
      notes: f.notes.trim() || null
    });
    state.matches.push(row);
    sortState();
    render();
    dialog.close();
    showView("matches");
  } catch (err) {
    errBox.textContent = "Couldn’t save: " + errMsg(err);
    errBox.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = "Save match";
  }
});

$("#wishlist-form").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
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
    form.reset();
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

function matchCard(m) {
  const s = stadiumById(m.stadium_id);
  const where = s ? escapeHtml(s.name) + (placeText(s) ? " · " + escapeHtml(placeText(s)) : "") : "";
  const score = scoreText(m);
  return `<article class="match-card"><div class="match-main"><strong>${escapeHtml(m.home_team)} <span style="color:#9aa5b2">vs</span> ${escapeHtml(m.away_team)}</strong><p>${where}</p><div class="match-meta">${escapeHtml(fmtDate(m.match_date))}${m.competition ? " · " + escapeHtml(m.competition) : ""}${m.rating ? " · " + stars(m.rating) : ""}</div></div>${score ? `<div class="match-score">${escapeHtml(score)}</div>` : ""}</article>`;
}

function render() {
  const visitedIds = new Set(state.matches.map(m => m.stadium_id));
  const visitedStadiums = state.stadiums.filter(s => visitedIds.has(s.id));
  const countries = new Set(visitedStadiums.map(s => keyOf(s.country)).filter(Boolean));
  const wishes = state.stadiums.filter(s => s.wishlisted && !visitedIds.has(s.id));

  $("#stat-matches").textContent = state.matches.length;
  $("#stat-stadiums").textContent = visitedStadiums.length;
  $("#stat-countries").textContent = countries.size;
  $("#stat-wishlist").textContent = wishes.length;

  const recent = state.matches.slice(0, 4);
  $("#recent-matches").classList.toggle("empty-state", recent.length === 0);
  $("#recent-matches").innerHTML = recent.length ? recent.map(matchCard).join("") : "Your first match is waiting to be added.";
  $("#all-matches").classList.toggle("empty-state", state.matches.length === 0);
  $("#all-matches").innerHTML = state.matches.length ? state.matches.map(matchCard).join("") : "No matches yet. Add the first one!";

  const n = visitedStadiums.length, c = countries.size;
  $("#stadium-summary").textContent = n ? `${n} unique stadium${n === 1 ? "" : "s"} logged · ${c} countr${c === 1 ? "y" : "ies"} represented` : "No stadiums logged yet.";

  $("#wishlist-items").classList.toggle("empty-state", wishes.length === 0);
  $("#wishlist-items").innerHTML = wishes.length
    ? wishes.map(w => `<article class="wish-card"><div><b>${escapeHtml(w.name)}</b><small>${escapeHtml(placeText(w) || "Location not added")}</small></div><button class="remove-btn" data-remove="${escapeHtml(w.id)}" aria-label="Remove ${escapeHtml(w.name)}">Remove</button></article>`).join("")
    : "Your dream grounds will live here.";
  document.querySelectorAll("[data-remove]").forEach(b => b.addEventListener("click", () => { b.disabled = true; removeWish(b.dataset.remove); }));

  refreshMap();
}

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
    state = await db.load();
    sortState();
  } catch (err) {
    showError("Couldn’t load your data: " + errMsg(err));
  }
  render();
}

function leave() {
  state = { stadiums: [], matches: [] };
  document.body.dataset.auth = "out";
  $("#user-email").textContent = "";
  $("#login-form").reset();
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
