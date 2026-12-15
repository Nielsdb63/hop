(window.HOP_FILES = window.HOP_FILES || {})["facts.js"] = "11"; // build stamp: the page warns if files are out of sync
/* Hop — fun facts. Pure calculations over `state` (see app.js); only shows what the data supports.
 * Loaded before app.js; everything here runs at call time. */

const fmtInt = n => Number(n).toLocaleString("en-GB");
const topN = (rows, n) => rows.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, n);
const plural = (n, one, many) => `${fmtInt(n)} ${n === 1 ? one : many}`;
const vs = m => `${m.home_team} v ${m.away_team}`;

function computeFacts() {
  const { matches, goals, appearances } = state;
  const playerName = new Map(state.players.map(p => [p.id, p.name]));
  const cards = [], lists = [];
  const addList = (title, rows) => { if (rows.length) lists.push({ title, rows }); };

  /* ---- scores ---- */
  const scored = matches.filter(m => m.home_score != null && m.away_score != null);
  if (scored.length) {
    const total = scored.reduce((n, m) => n + m.home_score + m.away_score, 0);
    cards.push({ label: "Goals seen", value: fmtInt(total), sub: `in ${plural(scored.length, "match", "matches")} with a score` });
    cards.push({ label: "Goals per match", value: (total / scored.length).toFixed(2), sub: "Your average" });
    const hi = scored.reduce((a, m) => (m.home_score + m.away_score > a.home_score + a.away_score ? m : a));
    const win = scored.reduce((a, m) => (Math.abs(m.home_score - m.away_score) > Math.abs(a.home_score - a.away_score) ? m : a));
    const notable = [{ label: "Highest-scoring", value: `${hi.home_score}–${hi.away_score}`, sub: vs(hi) }];
    if (win.home_score !== win.away_score) notable.push({ label: "Biggest win", value: `${win.home_score}–${win.away_score}`, sub: vs(win) });
    addList("Notable matches", notable);
  }

  /* ---- crowds & stadiums ---- */
  const withCrowd = matches.filter(m => m.attendance != null);
  if (withCrowd.length) {
    const big = withCrowd.reduce((a, m) => (m.attendance > a.attendance ? m : a));
    cards.push({ label: "Biggest crowd", value: fmtInt(big.attendance), sub: vs(big) });
    cards.push({ label: "Average crowd", value: fmtInt(Math.round(withCrowd.reduce((n, m) => n + m.attendance, 0) / withCrowd.length)), sub: `over ${plural(withCrowd.length, "match", "matches")}` });
    addList("Biggest crowds", withCrowd.map(m => ({ label: vs(m), sub: (stadiumById(m.stadium_id) || {}).name || "", n: m.attendance, value: fmtInt(m.attendance) })).sort((a, b) => b.n - a.n).slice(0, 5));
    addList("Fullest stadiums", withCrowd.flatMap(m => {
      const s = stadiumById(m.stadium_id);
      return s && s.capacity ? [{ label: vs(m), sub: s.name, n: m.attendance / s.capacity, value: Math.round(100 * m.attendance / s.capacity) + "%" }] : [];
    }).sort((a, b) => b.n - a.n).slice(0, 5));
  }

  const visitedIds = new Set(matches.map(m => m.stadium_id));
  const visited = state.stadiums.filter(s => visitedIds.has(s.id));
  addList("Biggest stadiums visited", visited.filter(s => s.capacity).map(s => ({ label: s.name, sub: placeText(s), n: s.capacity, value: fmtInt(s.capacity) })).sort((a, b) => b.n - a.n).slice(0, 5));
  const perGround = new Map();
  matches.forEach(m => perGround.set(m.stadium_id, (perGround.get(m.stadium_id) || 0) + 1));
  addList("Most visited grounds", topN([...perGround].flatMap(([id, n]) => { const s = stadiumById(id); return s ? [{ label: s.name, sub: placeText(s), n, value: plural(n, "visit", "visits") }] : []; }), 5).filter(r => r.n > 1));

  /* ---- goals & players ---- */
  const real = goals.filter(g => g.kind !== "own_goal");
  const scorers = new Map();
  real.forEach(g => scorers.set(g.player_id, (scorers.get(g.player_id) || 0) + 1));
  addList("Top scorers you’ve seen", topN([...scorers].map(([id, n]) => ({ label: playerName.get(id) || "?", n, value: plural(n, "goal", "goals") })), 10));
  if (goals.length) {
    const pens = goals.filter(g => g.kind === "penalty").length, ogs = goals.filter(g => g.kind === "own_goal").length;
    if (pens) cards.push({ label: "Penalties scored", value: fmtInt(pens), sub: "In matches, shoot-outs not counted" });
    if (ogs) cards.push({ label: "Own goals", value: fmtInt(ogs), sub: "Oops" });
  }
  const seenCount = new Map();
  appearances.forEach(a => seenCount.set(a.player_id, (seenCount.get(a.player_id) || 0) + 1));
  addList("Players you’ve seen most", topN([...seenCount].map(([id, n]) => ({ label: playerName.get(id) || "?", n, value: plural(n, "match", "matches") })), 10).filter(r => r.n > 1 || seenCount.size <= 10));
  if (seenCount.size) cards.push({ label: "Different players seen", value: fmtInt(seenCount.size), sub: "Across your line-ups" });

  /* ---- cards ---- */
  const shown = state.cards;
  if (shown.length) {
    const yellows = shown.filter(c => c.kind !== "red").length;        // a second yellow is also a yellow shown
    const straight = shown.filter(c => c.kind === "red").length, second = shown.filter(c => c.kind === "yellow_red").length;
    if (yellows) cards.push({ label: "Yellow cards", value: fmtInt(yellows), sub: `${(yellows / matches.length).toFixed(1)} per match you attended` });
    if (straight + second) cards.push({ label: "Red cards", value: fmtInt(straight + second), sub: [straight && `${straight} straight red`, second && `${second} second yellow`].filter(Boolean).join(" · ") });
    const perPlayer = kinds => {
      const t = new Map();
      shown.filter(c => kinds.includes(c.kind)).forEach(c => t.set(c.player_id, (t.get(c.player_id) || 0) + 1));
      return [...t].map(([id, n]) => ({ label: playerName.get(id) || "?", n }));
    };
    addList("Most booked players", topN(perPlayer(["yellow", "yellow_red"]).map(r => ({ ...r, value: plural(r.n, "yellow", "yellows") })), 5));
    addList("Players you saw sent off", topN(perPlayer(["yellow_red", "red"]).map(r => ({ ...r, value: plural(r.n, "red card", "red cards") })), 5));
    const perMatch = new Map();
    shown.forEach(c => perMatch.set(c.match_id, (perMatch.get(c.match_id) || 0) + 1));
    const [mostId, mostN] = [...perMatch].reduce((a, b) => (b[1] > a[1] ? b : a));
    const mostMatch = matches.find(m => m.id === mostId);
    if (mostMatch) {
      const row = { label: "Most cards", value: plural(mostN, "card", "cards"), sub: vs(mostMatch) };
      const nb = lists.find(l => l.title === "Notable matches");
      if (nb) nb.rows.push(row); else addList("Notable matches", [row]);
    }
  }

  /* ---- penalty shoot-outs ---- */
  const shootouts = matches.filter(m => m.shootout_home != null);
  if (shootouts.length) {
    const kicks = state.shootoutKicks;
    cards.push({ label: "Penalty shoot-outs", value: fmtInt(shootouts.length), sub: kicks.length ? `${plural(kicks.length, "kick", "kicks")} you saw taken` : "Nerves of steel" });
    const longest = shootouts.reduce((a, m) => (m.shootout_home + m.shootout_away > a.shootout_home + a.shootout_away ? m : a));
    const nb = lists.find(l => l.title === "Notable matches");
    const row = { label: "Longest shoot-out", value: `${longest.shootout_home}–${longest.shootout_away}`, sub: vs(longest) };
    if (nb) nb.rows.push(row); else addList("Notable matches", [row]);
    const tally = result => {
      const t = new Map();
      kicks.filter(k => result === "scored" ? k.result === "scored" : k.result !== "scored").forEach(k => t.set(k.player_id, (t.get(k.player_id) || 0) + 1));
      return topN([...t].map(([id, n]) => ({ label: playerName.get(id) || "?", n, value: plural(n, "kick", "kicks") })), 5);
    };
    addList("Shoot-out heroes (scored)", tally("scored"));
    addList("Shoot-out misses (saved or missed)", tally("missed"));
  }

  /* ---- men's and women's matches ---- */
  const womens = matches.filter(m => m.gender === "women").length;
  if (womens) cards.push({ label: "Women’s matches", value: fmtInt(womens), sub: `${Math.round(100 * womens / matches.length)}% of your ${plural(matches.length, "match", "matches")}` });

  /* ---- extra time ---- */
  const et = matches.filter(m => m.extra_time);
  if (et.length) {
    const decided = et.filter(m => m.shootout_home == null && m.home_score != null && m.home_score !== m.away_score).length;
    const onPens = et.filter(m => m.shootout_home != null).length;
    const parts = [decided && `${decided} decided in extra time`, onPens && `${onPens} on penalties`].filter(Boolean);
    cards.push({ label: "Extra-time matches", value: fmtInt(et.length), sub: parts.join(" · ") || "You got the full 120 minutes" });
    const etIds = new Set(et.map(m => m.id));
    const etGoals = goals.filter(g => etIds.has(g.match_id) && g.minute != null && g.minute >= 91 && g.minute <= 120).length;
    if (etGoals) cards.push({ label: "Goals in extra time", value: fmtInt(etGoals), sub: "After the 90 minutes" });
  }

  /* ---- substitutions ---- */
  const subs = state.substitutions;
  if (subs.length) {
    const timed = subs.filter(x => x.minute != null);
    cards.push({ label: "Substitutions seen", value: fmtInt(subs.length), sub: timed.length ? `on average in minute ${Math.round(timed.reduce((n, x) => n + x.minute, 0) / timed.length)}` : "across your matches" });
    const cameOn = new Set(subs.map(x => x.match_id + "|" + x.player_on_id));
    const superSubs = new Map();
    real.forEach(g => { if (cameOn.has(g.match_id + "|" + g.player_id)) superSubs.set(g.player_id, (superSubs.get(g.player_id) || 0) + 1); });
    addList("Super subs: goals off the bench", topN([...superSubs].map(([id, n]) => ({ label: playerName.get(id) || "?", n, value: plural(n, "goal", "goals") })), 5));
  }

  /* ---- managers ---- */
  const managers = new Map();
  matches.forEach(m => [m.home_manager, m.away_manager].filter(Boolean).forEach(name => {
    const k = name.trim().toLowerCase(), t = managers.get(k) || { label: name, n: 0 };
    t.n++; managers.set(k, t);
  }));
  addList("Managers you’ve seen most", topN([...managers.values()].map(t => ({ label: t.label, n: t.n, value: plural(t.n, "match", "matches") })), 10).filter(r => r.n > 1 || managers.size <= 10));

  /* ---- teams & ties ---- */
  const teams = new Map();
  // A club's women's team is a different team: "Barcelona" and "Barcelona (women)" are counted apart.
  const bump = (name, women) => { const k = name.trim().toLowerCase() + (women ? "|w" : ""); const t = teams.get(k) || { label: women ? `${name} (women)` : name, n: 0 }; t.n++; teams.set(k, t); };
  matches.forEach(m => { const w = m.gender === "women"; bump(m.home_team, w); bump(m.away_team, w); });
  addList("Teams you’ve seen most", topN([...teams.values()].map(t => ({ label: t.label, n: t.n, value: plural(t.n, "match", "matches") })), 10).filter(r => r.n > 1));
  const legs = matches.filter(m => m.leg).length;
  if (legs) cards.push({ label: "Two-legged ties", value: fmtInt(legs), sub: `${matches.filter(m => m.leg === 1).length} first legs · ${matches.filter(m => m.leg === 2).length} second legs` });

  return { cards, lists };
}

function renderFacts() {
  const { cards, lists } = computeFacts();
  const root = $("#facts-body");
  if (!cards.length && !lists.length) {
    root.innerHTML = '<div class="match-list empty-state">Log matches with a score, crowd, goals and players, and your fun facts will appear here.</div>';
    return;
  }
  const card = c => `<article class="stat-card"><span>${escapeHtml(c.label)}</span><strong>${escapeHtml(c.value)}</strong><small>${escapeHtml(c.sub || "")}</small></article>`;
  const list = l => `<section class="rank-card"><h3>${escapeHtml(l.title)}</h3><ol>${l.rows.map((r, i) =>
    `<li><span class="rank-n">${i + 1}</span><span class="rank-label">${escapeHtml(r.label)}${r.sub ? `<small>${escapeHtml(r.sub)}</small>` : ""}</span><b>${escapeHtml(r.value)}</b></li>`).join("")}</ol></section>`;
  root.innerHTML = (cards.length ? `<div class="stats-grid">${cards.map(card).join("")}</div>` : "") + (lists.length ? `<div class="facts-lists">${lists.map(list).join("")}</div>` : "");
}
