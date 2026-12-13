const STORE = "hop-prototype-v1";
let data = JSON.parse(localStorage.getItem(STORE) || '{"matches":[],"wishlist":[]}');
data.matches ||= []; data.wishlist ||= []; data.places ||= {}; // places = cached stadium coordinates (see map.js)
const $ = s => document.querySelector(s);
const save = () => { localStorage.setItem(STORE, JSON.stringify(data)); render(); };
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function showView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === name));
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  $("#page-title").textContent = ({dashboard:"Your overview",matches:"My matches",stadiums:"Stadium map",wishlist:"Your wishlist"})[name];
  if (name === "stadiums") onStadiumViewShown();
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => showView(b.dataset.go)));
const dialog = $("#match-dialog");
function openDialog(){ $("#match-form").reset(); dialog.showModal(); }
$("#quick-add").addEventListener("click", openDialog);
$("#matches-add").addEventListener("click", openDialog);
$("#close-dialog").addEventListener("click", () => dialog.close());
$("#cancel-dialog").addEventListener("click", () => dialog.close());
$("#match-form").addEventListener("submit", e => {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  data.matches.unshift(Object.fromEntries(f.entries()));
  save(); dialog.close(); showView("matches");
});
$("#wishlist-form").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("#wish-name").value.trim();
  if (!name) return;
  data.wishlist.push({name, city:$("#wish-city").value.trim()});
  e.currentTarget.reset(); save();
});
function matchCard(m) {
  return `<article class="match-card"><div class="match-main"><strong>${escapeHtml(m.home)} <span style="color:#9aa5b2">vs</span> ${escapeHtml(m.away)}</strong><p>${escapeHtml(m.stadium)}${m.location ? " · "+escapeHtml(m.location):""}</p><div class="match-meta">${escapeHtml(m.date)}${m.competition ? " · "+escapeHtml(m.competition):""}${m.rating ? " · "+escapeHtml(m.rating):""}</div></div>${m.score ? `<div class="match-score">${escapeHtml(m.score)}</div>`:""}</article>`;
}
function render() {
  const stadiums = [...new Set(data.matches.map(m => m.stadium.trim().toLowerCase()).filter(Boolean))];
  const countries = [...new Set(data.matches.map(m => (m.location.split(",").pop() || "").trim().toLowerCase()).filter(Boolean))];
  $("#stat-matches").textContent = data.matches.length;
  $("#stat-stadiums").textContent = stadiums.length;
  $("#stat-countries").textContent = countries.length;
  $("#stat-wishlist").textContent = data.wishlist.length;
  const recent = data.matches.slice(0,4);
  $("#recent-matches").classList.toggle("empty-state", recent.length === 0);
  $("#recent-matches").innerHTML = recent.length ? recent.map(matchCard).join("") : "Your first match is waiting to be added.";
  $("#all-matches").classList.toggle("empty-state", data.matches.length === 0);
  $("#all-matches").innerHTML = data.matches.length ? data.matches.map(matchCard).join("") : "No matches yet. Add the first one!";
  $("#stadium-summary").textContent = stadiums.length ? `${stadiums.length} unique stadium${stadiums.length===1?"":"s"} logged · ${countries.length} location${countries.length===1?"":"s"} represented` : "No stadiums logged yet.";
  $("#wishlist-items").classList.toggle("empty-state", data.wishlist.length === 0);
  $("#wishlist-items").innerHTML = data.wishlist.length ? data.wishlist.map((w,i)=>`<article class="wish-card"><div><b>${escapeHtml(w.name)}</b><small>${escapeHtml(w.city || "Location not added")}</small></div><button class="remove-btn" data-remove="${i}" aria-label="Remove ${escapeHtml(w.name)}">Remove</button></article>`).join("") : "Your dream grounds will live here.";
  document.querySelectorAll("[data-remove]").forEach(b => b.addEventListener("click",()=>{data.wishlist.splice(Number(b.dataset.remove),1);save();}));
  refreshMap();
}
render();
