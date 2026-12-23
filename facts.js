(window.HOP_FILES = window.HOP_FILES || {})["facts.js"] = "18"; // build stamp: the page warns if files are out of sync
/* Hop — fun facts. Pure calculations over `state` (see app.js); only shows what the data supports.
 * Loaded before app.js; everything here runs at call time. */

const fmtInt = n => Number(n).toLocaleString("en-GB");
const fmtMoney = n => Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 });
const ranked = rows => rows.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
const plural = (n, one, many) => `${fmtInt(n)} ${n === 1 ? one : many}`;
const vs = m => `${m.home_team} v ${m.away_team}`;
const minuteLabel = e => e.minute == null ? "" : `${e.minute}${e.stoppage ? "+" + e.stoppage : ""}'`;
const WEATHER_LABEL = { clear: "Clear", cloudy: "Cloudy", fog: "Fog", rain: "Rain", snow: "Snow", storm: "Thunderstorm" };
const CARD_WORD = { yellow: "yellow", yellow_red: "second yellow", red: "red" };

/* ---------- team logos ----------
 * A logo is just a PNG in the logos/ folder, named after the team: "FC København" -> logos/fc-kobenhavn.png.
 * No database changes; a team without a file simply shows no logo. */
const logoFile = team => keyOf(team).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") + ".png";
const logoImg = team => `<img class="team-logo" src="logos/${encodeURIComponent(logoFile(team))}" alt="${escapeHtml(team)}" title="${escapeHtml(team)}" onerror="this.remove()">`;
const logos = teams => (teams || []).map(logoImg).join("");

/* ---------- match clock ----------
 * Elapsed match time including stoppage time. Stoppage time is not recorded, so it is inferred:
 * at each half boundary (45, 90, and 105/120 in extra time) it is the largest "+x" logged on a goal,
 * card or substitution there, plus one minute. No "+x" logged means no stoppage time assumed. */
function matchClock(m) {
  const evs = [...state.goals, ...state.cards, ...state.substitutions].filter(e => e.match_id === m.id);
  const stop = boundary => {
    const xs = evs.filter(e => e.minute === boundary && e.stoppage).map(e => e.stoppage);
    return xs.length ? Math.max(...xs) + 1 : 0;
  };
  const et = !!m.extra_time || evs.some(e => e.minute != null && e.minute > 90);
  const S1 = stop(45), S2 = stop(90), S3 = et ? stop(105) : 0, S4 = et ? stop(120) : 0;
  const t = (minute, stoppage) => {
    if (minute == null) return null;
    let x = minute + (stoppage || 0);
    if (minute > 45) x += S1;
    if (minute > 90) x += S2;
    if (minute > 105) x += S3;
    return x;
  };
  return { t, end: et ? 120 + S1 + S2 + S3 + S4 : 90 + S1 + S2, et, S1, S2, S3, S4 };
}

// Minutes each player was on the pitch. Starters = listed players who never came on; a substitute plays from
// coming on; a player leaves when substituted off or sent off. Substitutions without a minute are skipped.
function matchMinutes(m) {
  const clock = matchClock(m);
  const on = new Map(), off = new Map(), unknown = new Set();
  let skipped = 0;
  state.substitutions.filter(s => s.match_id === m.id).forEach(s => {
    const T = clock.t(s.minute, s.stoppage);
    if (T == null) { unknown.add(s.player_on_id); unknown.add(s.player_off_id); skipped++; }
    else { on.set(s.player_on_id, T); off.set(s.player_off_id, T); }
  });
  const sentOff = new Map();
  state.cards.filter(c => c.match_id === m.id && c.kind !== "yellow").forEach(c => sentOff.set(c.player_id, clock.t(c.minute, c.stoppage)));
  const minutes = new Map();
  state.appearances.filter(a => a.match_id === m.id).forEach(a => {
    if (unknown.has(a.player_id)) return;
    const start = on.has(a.player_id) ? on.get(a.player_id) : 0;
    let end = off.has(a.player_id) ? off.get(a.player_id) : clock.end;
    const r = sentOff.get(a.player_id);
    if (r != null && r < end) end = r;
    minutes.set(a.player_id, Math.max(0, end - start));
  });
  return { minutes, length: clock.end, skipped };
}

function computeFacts() {
  const { matches, goals, appearances } = state;
  const cards = [], lists = [];
  const addList = (title, rows, note, plain) => { if (rows.length) lists.push({ title, rows, note, plain }); };
  const card = (label, value, sub) => cards.push({ label, value, sub: sub || "" });
  const notable = row => { const nb = lists.find(l => l.title === "Notable matches"); if (nb) nb.rows.push(row); else addList("Notable matches", [row]); };

  // players: one person per name, ignoring accents and capitals (the spelling with accents is shown)
  const pKey = new Map(state.players.map(p => [p.id, keyOf(p.name)]));
  const pName = new Map();
  state.players.forEach(p => { const k = keyOf(p.name), cur = pName.get(k); if (!cur || (!/[^\u0000-\u007f]/.test(cur) && /[^\u0000-\u007f]/.test(p.name))) pName.set(k, p.name); });
  const keyOfPlayer = id => pKey.get(id) || "?" + id;
  const nameOf = id => pName.get(pKey.get(id)) || "?";

  const matchById = new Map(matches.map(m => [m.id, m]));
  const clocks = new Map(matches.map(m => [m.id, matchClock(m)]));
  const timeOf = e => { const c = clocks.get(e.match_id); return c ? c.t(e.minute, e.stoppage) : null; };
  const teamOf = (m, side) => {
    const name = side === "home" ? m.home_team : m.away_team, w = m.gender === "women";
    return { key: keyOf(name) + (w ? "|w" : ""), label: w ? `${name} (women)` : name };
  };
  const scoreLine = m => `${m.home_score}–${m.away_score}`;

  // The team a player played for in a match. A goal's side is the team it counts for, so flip own goals.
  const sideTeam = (m, side) => m && side ? [side === "home" ? m.home_team : m.away_team] : [];
  const ownSide = g => g.kind === "own_goal" ? (g.side === "home" ? "away" : "home") : g.side;
  const eventTeam = e => sideTeam(matchById.get(e.match_id), ownSide(e));
  // every team you saw a player turn out for, oldest first
  const teamsSeen = new Map();
  [...appearances, ...goals.map(g => ({ ...g, side: ownSide(g) })), ...state.cards, ...state.shootoutKicks,
    ...state.substitutions.flatMap(x => [{ ...x, player_id: x.player_on_id }, { ...x, player_id: x.player_off_id }])]
    .map(e => ({ e, m: matchById.get(e.match_id) })).filter(x => x.m)
    .sort((a, b) => a.m.match_date.localeCompare(b.m.match_date))
    .forEach(({ e, m }) => {
      const k = keyOfPlayer(e.player_id), team = sideTeam(m, e.side)[0];
      if (!team) return;
      if (!teamsSeen.has(k)) teamsSeen.set(k, new Map());
      teamsSeen.get(k).set(keyOf(team), team);
    });
  const teamsOf = id => [...(teamsSeen.get(keyOfPlayer(id)) || new Map()).values()];

  /* ---- scores ---- */
  const scored = matches.filter(m => m.home_score != null && m.away_score != null);
  if (scored.length) {
    const total = scored.reduce((n, m) => n + m.home_score + m.away_score, 0);
    card("Goals seen", fmtInt(total), `in ${plural(scored.length, "match", "matches")} with a score`);
    card("Goals per match", (total / scored.length).toFixed(2), "Your average");
    const hi = scored.reduce((a, m) => (m.home_score + m.away_score > a.home_score + a.away_score ? m : a));
    const win = scored.reduce((a, m) => (Math.abs(m.home_score - m.away_score) > Math.abs(a.home_score - a.away_score) ? m : a));
    notable({ label: "Highest-scoring", value: scoreLine(hi), sub: vs(hi) });
    if (win.home_score !== win.away_score) notable({ label: "Biggest win", value: scoreLine(win), sub: vs(win) });

    // home v away, league style: 3 points for a win, 1 each for a draw (a shoot-out result is still a draw)
    let hw = 0, dr = 0, aw = 0, hg = 0, ag = 0;
    scored.forEach(m => {
      hg += m.home_score; ag += m.away_score;
      if (m.home_score > m.away_score) hw++; else if (m.home_score < m.away_score) aw++; else dr++;
    });
    const hp = 3 * hw + dr, ap = 3 * aw + dr;
    card("Home v away", `${hp}–${ap}`, "points: home sides first, 3 for a win, 1 for a draw");
    addList("Home v away", [
      { label: "Points", sub: "3 for a win, 1 each for a draw", value: `${hp} – ${ap}`, split: [hp, ap] },
      { label: "Wins", value: `${hw} – ${aw}`, split: [hw, aw] },
      { label: "Draws", sub: "also when decided on penalties", value: String(dr), x: dr },
      { label: "Goals", value: `${fmtInt(hg)} – ${fmtInt(ag)}`, split: [hg, ag] }
    ], "Home sides first, then away sides.", true);
  }

  /* ---- winning goals, late goals ---- */
  const goalsInOrder = m => state.goals.filter(g => g.match_id === m.id).sort((a, b) => (timeOf(a) ?? 9999) - (timeOf(b) ?? 9999));
  const cameOn = new Map(); // "matchId|playerKey" -> substitution + its clock time
  state.substitutions.forEach(s => cameOn.set(s.match_id + "|" + keyOfPlayer(s.player_on_id), { s, T: clocks.get(s.match_id) ? clocks.get(s.match_id).t(s.minute, s.stoppage) : null }));
  const onFor = g => cameOn.get(g.match_id + "|" + keyOfPlayer(g.player_id));

  const wins = [];
  scored.forEach(m => {
    if (m.home_score === m.away_score) return;
    const side = m.home_score > m.away_score ? "home" : "away", need = (side === "home" ? m.away_score : m.home_score) + 1;
    const mine = goalsInOrder(m).filter(g => g.side === side);
    if (mine.length >= need) wins.push({ m, g: mine[need - 1] });
  });
  if (wins.length) {
    const bySub = wins.filter(w => { const o = onFor(w.g); return o && o.T != null && timeOf(w.g) >= o.T && w.g.kind !== "own_goal"; });
    const lateWins = wins.filter(w => w.g.minute != null && w.g.minute >= 80 && w.g.minute <= 90);
    if (lateWins.length) card("Late winners", fmtInt(lateWins.length), "match-winning goals from the 80th minute on");
    if (bySub.length) card("Winners off the bench", fmtInt(bySub.length), "match-winning goals by a substitute");
    addList("Winning goals", wins.sort((a, b) => (timeOf(b.g) ?? -1) - (timeOf(a.g) ?? -1)).map(w => {
      const o = onFor(w.g), sub = o && o.T != null && timeOf(w.g) >= o.T ? ` · came on in the ${minuteLabel(o.s)}` : "";
      return { label: `${w.g.kind === "own_goal" ? "Own goal, " : ""}${nameOf(w.g.player_id)} ${minuteLabel(w.g)}${w.g.kind === "penalty" ? " (pen)" : ""}`, sub: `${vs(w.m)}${sub}`, value: scoreLine(w.m), x: timeOf(w.g), teams: eventTeam(w.g) };
    }), "The goal that put the eventual winner out of reach, latest first. Draws and shoot-outs have none.");
  }

  const regulation = goals.filter(g => g.minute != null && g.minute <= 90);
  const late = regulation.filter(g => g.minute >= 80);
  if (late.length) card("Late goals", fmtInt(late.length), `from the 80th minute on · ${Math.round(100 * late.length / goals.length)}% of your goals`);
  const stoppage = goals.filter(g => g.stoppage);
  if (stoppage.length) card("Stoppage-time goals", fmtInt(stoppage.length), "scored in 45+ or 90+ minutes");
  let lateEq = 0;
  scored.forEach(m => {
    let h = 0, a = 0;
    goalsInOrder(m).forEach(g => {
      const before = g.side === "home" ? h - a : a - h;
      if (g.side === "home") h++; else a++;
      if (before < 0 && h === a && g.minute != null && g.minute >= 80 && g.minute <= 90) lateEq++;
    });
  });
  if (lateEq) card("Late equalisers", fmtInt(lateEq), "goals from the 80th minute that levelled the score");
  addList("Latest goals", regulation.slice().sort((a, b) => (timeOf(b) ?? 0) - (timeOf(a) ?? 0)).map(g => {
    const m = matchById.get(g.match_id);
    return { label: `${nameOf(g.player_id)}${g.kind === "penalty" ? " (pen)" : g.kind === "own_goal" ? " (og)" : ""}`, sub: m ? vs(m) : "", value: minuteLabel(g), x: timeOf(g), teams: eventTeam(g) };
  }), "In normal time, stoppage time included.");

  /* ---- crowds, stadiums ---- */
  const withCrowd = matches.filter(m => m.attendance != null);
  if (withCrowd.length) {
    const big = withCrowd.reduce((a, m) => (m.attendance > a.attendance ? m : a));
    card("Fans in the stands", fmtInt(withCrowd.reduce((n, m) => n + m.attendance, 0)), `total attendance across ${plural(withCrowd.length, "match", "matches")}`);
    card("Biggest crowd", fmtInt(big.attendance), vs(big));
    card("Average crowd", fmtInt(Math.round(withCrowd.reduce((n, m) => n + m.attendance, 0) / withCrowd.length)), `over ${plural(withCrowd.length, "match", "matches")}`);
    addList("Biggest crowds", withCrowd.map(m => ({ label: vs(m), sub: (stadiumById(m.stadium_id) || {}).name || "", n: m.attendance, value: fmtInt(m.attendance) })).sort((a, b) => b.n - a.n));
    addList("Fullest stadiums", withCrowd.flatMap(m => {
      const s = stadiumById(m.stadium_id);
      return s && s.capacity ? [{ label: vs(m), sub: s.name, n: m.attendance / s.capacity, value: Math.round(100 * m.attendance / s.capacity) + "%" }] : [];
    }).sort((a, b) => b.n - a.n));
  }
  const visitedIds = new Set(matches.map(m => m.stadium_id));
  const visited = state.stadiums.filter(s => visitedIds.has(s.id));
  const withCap = visited.filter(s => s.capacity);
  if (withCap.length) card("Combined stadium capacity", fmtInt(withCap.reduce((n, s) => n + s.capacity, 0)), `seats in ${plural(withCap.length, "stadium", "stadiums")} you’ve visited`);
  addList("Biggest stadiums visited", withCap.map(s => ({ label: s.name, sub: placeText(s), n: s.capacity, value: fmtInt(s.capacity) })).sort((a, b) => b.n - a.n));
  const perGround = new Map();
  matches.forEach(m => perGround.set(m.stadium_id, (perGround.get(m.stadium_id) || 0) + 1));
  addList("Most visited grounds", ranked([...perGround].flatMap(([id, n]) => { const s = stadiumById(id); return s ? [{ label: s.name, sub: placeText(s), n, value: plural(n, "visit", "visits") }] : []; })));

  /* ---- goals & players ---- */
  const real = goals.filter(g => g.kind !== "own_goal");
  const scorers = new Map();
  real.forEach(g => scorers.set(keyOfPlayer(g.player_id), { id: g.player_id, n: ((scorers.get(keyOfPlayer(g.player_id)) || {}).n || 0) + 1 }));
  addList("Top scorers you’ve seen", ranked([...scorers.values()].map(v => ({ label: nameOf(v.id), teams: teamsOf(v.id), n: v.n, value: plural(v.n, "goal", "goals") }))));
  if (goals.length) {
    const pens = goals.filter(g => g.kind === "penalty").length, ogs = goals.filter(g => g.kind === "own_goal").length;
    if (pens) card("Penalties scored", fmtInt(pens), "In matches, shoot-outs not counted");
    if (ogs) card("Own goals", fmtInt(ogs), "Oops");
  }
  const seenCount = new Map();
  appearances.forEach(a => seenCount.set(keyOfPlayer(a.player_id), { id: a.player_id, n: ((seenCount.get(keyOfPlayer(a.player_id)) || {}).n || 0) + 1 }));
  addList("Players you’ve seen most", ranked([...seenCount.values()].map(v => ({ label: nameOf(v.id), teams: teamsOf(v.id), n: v.n, value: plural(v.n, "match", "matches") }))));
  if (seenCount.size) card("Different players seen", fmtInt(seenCount.size), "Across your line-ups");

  /* ---- players seen for different teams ---- */
  if (appearances.length) {
    const ym = d => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
    const trail = new Map();
    appearances.forEach(a => {
      const m = matchById.get(a.match_id); if (!m) return;
      const team = a.side === "home" ? m.home_team : m.away_team, k = keyOfPlayer(a.player_id);
      if (!trail.has(k)) trail.set(k, { id: a.player_id, stops: [] });
      trail.get(k).stops.push({ team, tkey: keyOf(team), date: m.match_date });
    });
    const movers = [];
    trail.forEach(v => {
      v.stops.sort((a, b) => a.date.localeCompare(b.date));
      const journey = [];
      v.stops.forEach(s => {
        const last = journey[journey.length - 1];
        if (last && last.tkey === s.tkey) last.to = s.date; else journey.push({ team: s.team, tkey: s.tkey, from: s.date, to: s.date });
      });
      const distinct = new Set(journey.map(j => j.tkey)).size;
      if (distinct > 1) movers.push({ id: v.id, journey, distinct });
    });
    card("Players seen for different teams", fmtInt(movers.length), `of ${plural(trail.size, "player", "players")} you’ve seen${movers.length ? "" : " so far"}`);
    addList("Players seen for different teams", ranked(movers.map(v => ({
      label: nameOf(v.id), n: v.distinct, value: plural(v.distinct, "team", "teams"),
      sub: " ", subHtml: v.journey.map(j => `${logos([j.team])}${escapeHtml(`${j.team} (${ym(j.from)}${ym(j.to) !== ym(j.from) ? " – " + ym(j.to) : ""})`)}`).join(" → ")
    })), 10), "Players and teams are matched by name, so keep names spelled the same. Two different players with the same name count as one.");
  }

  /* ---- minutes watched ---- */
  if (matches.length) {
    let length = 0, skipped = 0;
    const watched = new Map();
    matches.forEach(m => {
      const r = matchMinutes(m);
      length += r.length; skipped += r.skipped;
      const sideOf = new Map(state.appearances.filter(a => a.match_id === m.id).map(a => [a.player_id, a.side]));
      r.minutes.forEach((min, id) => {
        const k = keyOfPlayer(id), w = watched.get(k) || { id, min: 0, matches: 0, team: teamOf(m, sideOf.get(id)).label };
        w.min += min; w.matches++; watched.set(k, w);
      });
    });
    card("Minutes of football", fmtInt(length), `≈ ${(length / 60).toFixed(1)} hours in ${plural(matches.length, "match", "matches")}`);
    addList("Most minutes you’ve watched", [...watched.values()].map(w => ({ label: nameOf(w.id), teams: teamsOf(w.id), sub: `${w.team} · ${plural(w.matches, "match", "matches")}`, n: w.min, value: `${fmtInt(w.min)} min` })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
      "Assumes 90 minutes (120 with extra time) plus stoppage time inferred from goals, cards and substitutions logged at 45+ or 90+ (largest +x, plus one minute). Starters are listed players who never came on. A red card ends a player’s match." + (skipped ? ` ${plural(skipped, "substitution", "substitutions")} without a minute left out.` : ""));
  }

  /* ---- cards ---- */
  const shown = state.cards;
  if (shown.length) {
    const yellows = shown.filter(c => c.kind !== "red").length;        // a second yellow is also a yellow shown
    const straight = shown.filter(c => c.kind === "red").length, second = shown.filter(c => c.kind === "yellow_red").length;
    if (yellows) card("Yellow cards", fmtInt(yellows), `${(yellows / matches.length).toFixed(1)} per match you attended`);
    if (straight + second) card("Red cards", fmtInt(straight + second), [straight && `${straight} straight red`, second && `${second} second yellow`].filter(Boolean).join(" · "));
    const timed = shown.filter(c => c.minute != null);
    const lateCards = timed.filter(c => c.minute >= 75 && c.minute <= 90).length;
    if (timed.length) card("Late cards", `${Math.round(100 * lateCards / timed.length)}%`, `of cards came after the 75th minute (${lateCards} of ${timed.length})`);
    const half1 = timed.filter(c => c.minute <= 45).length, half2 = timed.filter(c => c.minute > 45 && c.minute <= 90).length, extra = timed.filter(c => c.minute > 90).length;
    addList("Cards by period", [
      { label: "First half", x: half1, value: `${half1} (${Math.round(100 * half1 / timed.length)}%)` },
      { label: "Second half", x: half2, value: `${half2} (${Math.round(100 * half2 / timed.length)}%)` },
      ...(extra ? [{ label: "Extra time", x: extra, value: `${extra} (${Math.round(100 * extra / timed.length)}%)` }] : [])
    ].filter(() => timed.length), "Including stoppage time.", true);
    const perPlayer = kinds => {
      const t = new Map();
      shown.filter(c => kinds.includes(c.kind)).forEach(c => { const k = keyOfPlayer(c.player_id); t.set(k, { id: c.player_id, n: ((t.get(k) || {}).n || 0) + 1 }); });
      return [...t.values()].map(v => ({ label: nameOf(v.id), teams: teamsOf(v.id), n: v.n }));
    };
    addList("Most booked players", ranked(perPlayer(["yellow", "yellow_red"]).map(r => ({ ...r, value: plural(r.n, "yellow", "yellows") }))));
    addList("Players you saw sent off", ranked(perPlayer(["yellow_red", "red"]).map(r => ({ ...r, value: plural(r.n, "red card", "red cards") }))));
    const perTeam = new Map();
    shown.forEach(c => {
      const m = matchById.get(c.match_id); if (!m) return;
      const t = teamOf(m, c.side), v = perTeam.get(t.key) || { label: t.label, n: 0, red: 0 };
      v.n++; if (c.kind !== "yellow") v.red++; perTeam.set(t.key, v);
    });
    addList("Most booked teams", ranked([...perTeam.values()].map(v => ({ label: v.label, n: v.n, sub: v.red ? `${v.red} sent off` : "", value: plural(v.n, "card", "cards") }))));
    const perMatch = new Map();
    shown.forEach(c => perMatch.set(c.match_id, (perMatch.get(c.match_id) || 0) + 1));
    const [mostId, mostN] = [...perMatch].reduce((a, b) => (b[1] > a[1] ? b : a));
    const mostMatch = matchById.get(mostId);
    if (mostMatch) notable({ label: "Most cards", value: plural(mostN, "card", "cards"), sub: vs(mostMatch) });
    if (timed.length) {
      const quick = timed.reduce((a, c) => (c.minute < a.minute || (c.minute === a.minute && (c.stoppage || 0) < (a.stoppage || 0)) ? c : a));
      const slow = timed.reduce((a, c) => ((timeOf(c) ?? 0) > (timeOf(a) ?? 0) ? c : a));
      const qm = matchById.get(quick.match_id), sm = matchById.get(slow.match_id);
      if (qm) notable({ label: "Fastest card", value: minuteLabel(quick), sub: `${nameOf(quick.player_id)} · ${vs(qm)}`, subHtml: `${logos(sideTeam(qm, quick.side))}${escapeHtml(nameOf(quick.player_id))} · ${escapeHtml(vs(qm))}` });
      if (sm) notable({ label: "Latest card", value: minuteLabel(slow), sub: `${nameOf(slow.player_id)} · ${vs(sm)}`, subHtml: `${logos(sideTeam(sm, slow.side))}${escapeHtml(nameOf(slow.player_id))} · ${escapeHtml(vs(sm))}` });
    }
  }

  /* ---- substitutes: super subs and dumb subs ---- */
  const subs = state.substitutions;
  if (subs.length) {
    const timedSubs = subs.filter(x => x.minute != null);
    card("Substitutions seen", fmtInt(subs.length), timedSubs.length ? `on average in minute ${Math.round(timedSubs.reduce((n, x) => n + x.minute, 0) / timedSubs.length)}` : "across your matches");

    const supers = [];
    real.forEach(g => {
      const o = onFor(g), tg = timeOf(g);
      if (o && o.T != null && tg != null && tg >= o.T) supers.push({ g, o, gap: tg - o.T });
    });
    if (supers.length) {
      card("Goals by substitutes", fmtInt(supers.length), `${Math.round(100 * supers.length / goals.length)}% of your goals`);
      addList("Super subs: goals off the bench", supers.sort((a, b) => a.gap - b.gap).map(x => {
        const m = matchById.get(x.g.match_id);
        return { label: `${nameOf(x.g.player_id)} ${minuteLabel(x.g)}`, sub: `came on in the ${minuteLabel(x.o.s)} · ${m ? vs(m) : ""}`, value: x.gap === 0 ? "at once" : `${x.gap} min later`, x: x.gap, teams: eventTeam(x.g) };
      }), "Quickest impact first.");
    }

    const dumbs = [];
    state.cards.forEach(c => {
      const o = cameOn.get(c.match_id + "|" + keyOfPlayer(c.player_id)), tc = timeOf(c);
      if (o && o.T != null && tc != null && tc >= o.T) dumbs.push({ c, o, gap: tc - o.T });
    });
    if (dumbs.length) {
      const reds = dumbs.filter(x => x.c.kind !== "yellow").length;
      card("Booked off the bench", fmtInt(dumbs.length), reds ? `substitutes who got a card · ${reds} sent off` : "substitutes who got a card");
      addList("Dumb subs: carded after coming on", dumbs.sort((a, b) => a.gap - b.gap).map(x => {
        const m = matchById.get(x.c.match_id);
        return { label: `${nameOf(x.c.player_id)} (${CARD_WORD[x.c.kind]} ${minuteLabel(x.c)})`, sub: `came on in the ${minuteLabel(x.o.s)} · ${m ? vs(m) : ""}`, value: x.gap === 0 ? "at once" : `${x.gap} min later`, x: x.gap, teams: sideTeam(m, x.c.side) };
      }), "Shortest time after coming on first.");
    }
  }

  /* ---- penalty shoot-outs ---- */
  const shootouts = matches.filter(m => m.shootout_home != null);
  if (shootouts.length) {
    const kicks = state.shootoutKicks;
    card("Penalty shoot-outs", fmtInt(shootouts.length), kicks.length ? `${plural(kicks.length, "kick", "kicks")} you saw taken` : "Nerves of steel");
    const longest = shootouts.reduce((a, m) => (m.shootout_home + m.shootout_away > a.shootout_home + a.shootout_away ? m : a));
    notable({ label: "Longest shoot-out", value: `${longest.shootout_home}–${longest.shootout_away}`, sub: vs(longest) });
    const tally = scoredKicks => {
      const t = new Map();
      kicks.filter(k => scoredKicks ? k.result === "scored" : k.result !== "scored").forEach(k => { const key = keyOfPlayer(k.player_id); t.set(key, { id: k.player_id, n: ((t.get(key) || {}).n || 0) + 1 }); });
      return ranked([...t.values()].map(v => ({ label: nameOf(v.id), teams: teamsOf(v.id), n: v.n, value: plural(v.n, "kick", "kicks") })));
    };
    addList("Shoot-out heroes (scored)", tally(true));
    addList("Shoot-out misses (saved or missed)", tally(false));
  }

  /* ---- extra time ---- */
  const et = matches.filter(m => m.extra_time);
  if (et.length) {
    const decided = et.filter(m => m.shootout_home == null && m.home_score != null && m.home_score !== m.away_score).length;
    const onPens = et.filter(m => m.shootout_home != null).length;
    const parts = [decided && `${decided} decided in extra time`, onPens && `${onPens} on penalties`].filter(Boolean);
    card("Extra-time matches", fmtInt(et.length), parts.join(" · ") || "You got the full 120 minutes");
    const etIds = new Set(et.map(m => m.id));
    const etGoals = goals.filter(g => etIds.has(g.match_id) && g.minute != null && g.minute >= 91 && g.minute <= 120).length;
    if (etGoals) card("Goals in extra time", fmtInt(etGoals), "After the 90 minutes");
  }

  /* ---- men's and women's matches ---- */
  const womens = matches.filter(m => m.gender === "women").length;
  if (womens) card("Women’s matches", fmtInt(womens), `${Math.round(100 * womens / matches.length)}% of your ${plural(matches.length, "match", "matches")}`);

  /* ---- the team you supported ---- */
  const sup = matches.filter(m => m.supported_side && m.home_score != null && m.away_score != null).map(m => {
    const gf = m.supported_side === "home" ? m.home_score : m.away_score, ga = m.supported_side === "home" ? m.away_score : m.home_score;
    const pens = m.shootout_home != null ? (m.supported_side === "home" ? m.shootout_home > m.shootout_away : m.shootout_away > m.shootout_home) : null;
    return { m, gf, ga, res: gf > ga ? "W" : gf < ga ? "L" : "D", pens, team: teamOf(m, m.supported_side) };
  });
  if (sup.length) {
    const rec = list => ({ w: list.filter(x => x.res === "W").length, d: list.filter(x => x.res === "D").length, l: list.filter(x => x.res === "L").length });
    const all = rec(sup), pts = 3 * all.w + all.d;
    card("Your team’s record", `${all.w}-${all.d}-${all.l}`, `${pts} points · ${(pts / sup.length).toFixed(2)} per match (W-D-L)`);
    const home = rec(sup.filter(x => x.m.supported_side === "home")), away = rec(sup.filter(x => x.m.supported_side === "away"));
    const so = sup.filter(x => x.pens !== null);
    addList("Your team’s record", [
      { label: "Matches supported", value: String(sup.length) },
      { label: "Won – drawn – lost", value: `${all.w} – ${all.d} – ${all.l}`, split: [all.w, all.d, all.l] },
      { label: "Goals for – against", value: `${sup.reduce((n, x) => n + x.gf, 0)} – ${sup.reduce((n, x) => n + x.ga, 0)}`, split: [sup.reduce((n, x) => n + x.gf, 0), sup.reduce((n, x) => n + x.ga, 0)] },
      { label: "At home (W-D-L)", value: `${home.w}-${home.d}-${home.l}`, split: [home.w, home.d, home.l] },
      { label: "Away (W-D-L)", value: `${away.w}-${away.d}-${away.l}`, split: [away.w, away.d, away.l] },
      ...(so.length ? [{ label: "Shoot-outs (won – lost)", value: `${so.filter(x => x.pens).length} – ${so.filter(x => !x.pens).length}` }] : [])
    ], "Only matches where you picked a side.", true);
    const byTeam = new Map();
    sup.forEach(x => { const v = byTeam.get(x.team.key) || { label: x.team.label, list: [] }; v.list.push(x); byTeam.set(x.team.key, v); });
    addList("Teams you’ve supported", ranked([...byTeam.values()].map(v => { const r = rec(v.list); return { label: v.label, n: v.list.length, sub: `${v.list.reduce((n, x) => n + x.gf, 0)}–${v.list.reduce((n, x) => n + x.ga, 0)} in goals`, value: `${r.w}W ${r.d}D ${r.l}L` }; })));
    const bw = sup.filter(x => x.res === "W").sort((a, b) => (b.gf - b.ga) - (a.gf - a.ga))[0], bl = sup.filter(x => x.res === "L").sort((a, b) => (a.gf - a.ga) - (b.gf - b.ga))[0];
    if (bw) notable({ label: "Your team’s biggest win", value: `${bw.gf}–${bw.ga}`, sub: `${bw.team.label} · ${vs(bw.m)}` });
    if (bl) notable({ label: "Your team’s heaviest defeat", value: `${bl.gf}–${bl.ga}`, sub: `${bl.team.label} · ${vs(bl.m)}` });
  }

  /* ---- referees ---- */
  const refs = new Map();
  const cardsIn = new Map(), pensIn = new Map();
  state.cards.forEach(c => cardsIn.set(c.match_id, (cardsIn.get(c.match_id) || 0) + 1));
  goals.filter(g => g.kind === "penalty").forEach(g => pensIn.set(g.match_id, (pensIn.get(g.match_id) || 0) + 1));
  matches.filter(m => m.referee).forEach(m => {
    const k = keyOf(m.referee), r = refs.get(k) || { name: m.referee, n: 0, cards: 0, pens: 0 };
    r.n++; r.cards += cardsIn.get(m.id) || 0; r.pens += pensIn.get(m.id) || 0; refs.set(k, r);
  });
  if (refs.size) {
    card("Different referees", fmtInt(refs.size), `in ${plural([...refs.values()].reduce((n, r) => n + r.n, 0), "match", "matches")} with a referee logged`);
    addList("Referees you’ve seen most", ranked([...refs.values()].map(r => ({ label: r.name, n: r.n, sub: `${(r.cards / r.n).toFixed(1)} cards per match${r.pens ? ` · ${plural(r.pens, "penalty", "penalties")}` : ""}`, value: plural(r.n, "match", "matches") }))));
    if (refs.size > 1) addList("Strictest referees (cards per match)", [...refs.values()].map(r => ({ label: r.name, n: r.cards / r.n, sub: plural(r.n, "match", "matches"), value: (r.cards / r.n).toFixed(1) })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)));
  }

  /* ---- tiers (1 = highest level of the competition) ---- */
  const tiered = matches.filter(m => m.tier != null);
  if (tiered.length) {
    const byTier = new Map();
    tiered.forEach(m => {
      const v = byTier.get(m.tier) || { tier: m.tier, n: 0, goals: 0, scored: 0, crowd: 0, crowded: 0, cards: 0 };
      v.n++; v.cards += cardsIn.get(m.id) || 0;
      if (m.home_score != null && m.away_score != null) { v.goals += m.home_score + m.away_score; v.scored++; }
      if (m.attendance != null) { v.crowd += m.attendance; v.crowded++; }
      byTier.set(m.tier, v);
    });
    addList("Matches by tier", [...byTier.values()].sort((a, b) => a.tier - b.tier).map(v => ({
      label: `Tier ${v.tier}`, n: v.n,
      sub: [v.scored && `${(v.goals / v.scored).toFixed(1)} goals per match`, v.crowded && `average crowd ${fmtInt(Math.round(v.crowd / v.crowded))}`, state.cards.length && `${(v.cards / v.n).toFixed(1)} cards per match`].filter(Boolean).join(" · "),
      value: plural(v.n, "match", "matches")
    })), "1 = the highest level, as you set it on each match.", true);
    const top = tiered.filter(m => m.tier === 1).length;
    if (top) card("Top-tier matches", fmtInt(top), `${Math.round(100 * top / tiered.length)}% of your ${plural(tiered.length, "match", "matches")} with a tier`);
    const low = tiered.reduce((a, m) => (m.tier > a.tier ? m : a));
    if (low.tier > 1) card("Lowest tier seen", `Tier ${low.tier}`, `${vs(low)}${low.competition ? " · " + low.competition : ""}`);
  }

  /* ---- cups ---- */
  const cupRows = [["national", "National cup"], ["european", "European cup"]].flatMap(([kind, label]) => {
    const ms = matches.filter(m => m.cup === kind);
    if (!ms.length) return [];
    card(`${label} matches`, fmtInt(ms.length), `${Math.round(100 * ms.length / matches.length)}% of your matches`);
    const sc = ms.filter(m => m.home_score != null && m.away_score != null), cr = ms.filter(m => m.attendance != null);
    return [{ label, n: ms.length, value: plural(ms.length, "match", "matches"), sub: [sc.length && `${(sc.reduce((n, m) => n + m.home_score + m.away_score, 0) / sc.length).toFixed(1)} goals per match`, cr.length && `average crowd ${fmtInt(Math.round(cr.reduce((n, m) => n + m.attendance, 0) / cr.length))}`].filter(Boolean).join(" · ") }];
  });
  addList("Cup matches", cupRows, "", true);

  /* ---- company ---- */
  const company = new Map();
  matches.forEach(m => (m.companions || []).forEach(name => {
    const v = company.get(keyOf(name)) || { label: name, n: 0, grounds: new Set() };
    v.n++; v.grounds.add(m.stadium_id); company.set(keyOf(name), v);
  }));
  addList("Who you go with", ranked([...company.values()].map(v => ({ label: v.label, n: v.n, sub: plural(v.grounds.size, "stadium", "stadiums"), value: plural(v.n, "match", "matches") }))));

  /* ---- weather ---- */
  const temps = matches.filter(m => m.temperature_c != null);
  if (temps.length) {
    const cold = temps.reduce((a, m) => (m.temperature_c < a.temperature_c ? m : a)), warm = temps.reduce((a, m) => (m.temperature_c > a.temperature_c ? m : a));
    card("Coldest match", `${cold.temperature_c}°C`, vs(cold));
    if (warm !== cold) card("Warmest match", `${warm.temperature_c}°C`, vs(warm));
  }
  const wx = new Map();
  matches.filter(m => m.weather).forEach(m => wx.set(m.weather, (wx.get(m.weather) || 0) + 1));
  addList("Weather you’ve seen", [...wx].map(([k, n]) => ({ label: WEATHER_LABEL[k] || k, n, value: plural(n, "match", "matches") })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)));

  /* ---- daylight or dark ---- */
  const lit = matches.filter(m => m.light);
  if (lit.length) {
    const by = { daylight: [], dusk: [], dark: [] };
    lit.forEach(m => { if (by[m.light]) by[m.light].push(m); });
    const name = { daylight: "☀️ Daylight", dusk: "🌆 Dusk", dark: "🌙 Dark (floodlights)" };
    const avg = (arr, fn) => arr.length ? arr.reduce((n, m) => n + fn(m), 0) / arr.length : null;
    addList("Daylight v dark", Object.entries(by).filter(([, l]) => l.length).map(([k, l]) => {
      const sc = l.filter(m => m.home_score != null && m.away_score != null), cr = l.filter(m => m.attendance != null);
      return {
        label: name[k], n: l.length, value: plural(l.length, "match", "matches"),
        sub: [sc.length && `${avg(sc, m => m.home_score + m.away_score).toFixed(1)} goals per match`, state.cards.length && `${avg(l, m => cardsIn.get(m.id) || 0).toFixed(1)} cards per match`, cr.length && `average crowd ${fmtInt(Math.round(avg(cr, m => m.attendance)))}`].filter(Boolean).join(" · ")
      };
    }), "Dusk means the match started in daylight and ended in the dark.", true);
    card("Played in the dark", fmtInt(by.dark.length), `${by.dusk.length ? `plus ${by.dusk.length} at dusk · ` : ""}${by.daylight.length} in daylight`);
  }

  /* ---- tickets ---- */
  const byCur = new Map();
  matches.filter(m => m.ticket_price != null).forEach(m => {
    const p = Number(m.ticket_price), c = byCur.get(m.ticket_currency) || { n: 0, total: 0, max: 0 };
    c.n++; c.total += p; c.max = Math.max(c.max, p); byCur.set(m.ticket_currency, c);
  });
  if (byCur.size === 1) { const [cur, c] = [...byCur][0]; card("Spent on tickets", `${fmtMoney(c.total)} ${cur}`, `${fmtMoney(c.total / c.n)} on average per match`); }
  addList("Ticket prices", [...byCur].map(([cur, c]) => ({ label: cur, sub: `${plural(c.n, "ticket", "tickets")} · avg ${fmtMoney(c.total / c.n)} · max ${fmtMoney(c.max)}`, value: fmtMoney(c.total) })), "Totals per currency, nothing is converted between currencies.", true);

  /* ---- managers ---- */
  const managers = new Map();
  matches.forEach(m => [m.home_manager, m.away_manager].filter(Boolean).forEach(name => {
    const k = keyOf(name), t = managers.get(k) || { label: name, n: 0 };
    t.n++; managers.set(k, t);
  }));
  addList("Managers you’ve seen most", ranked([...managers.values()].map(t => ({ label: t.label, n: t.n, value: plural(t.n, "match", "matches") }))));

  /* ---- teams & ties ---- */
  const teams = new Map();
  matches.forEach(m => ["home", "away"].forEach(side => { const t = teamOf(m, side), v = teams.get(t.key) || { label: t.label, n: 0 }; v.n++; teams.set(t.key, v); }));
  addList("Teams you’ve seen most", ranked([...teams.values()].map(t => ({ label: t.label, n: t.n, value: plural(t.n, "match", "matches") }))));
  const legs = matches.filter(m => m.leg).length;
  if (legs) card("Two-legged ties", fmtInt(legs), `${matches.filter(m => m.leg === 1).length} first legs · ${matches.filter(m => m.leg === 2).length} second legs`);

  return { cards, lists };
}

function renderFacts() {
  const { cards, lists } = computeFacts();
  const root = $("#facts-body");
  shownLists = lists;
  if (!root.dataset.wired) { root.dataset.wired = "1"; root.addEventListener("click", onListClick); }
  if (!cards.length && !lists.length) {
    root.innerHTML = '<div class="match-list empty-state">Log matches with a score, crowd, goals and players, and your fun facts will appear here.</div>';
    return;
  }
  const card = c => `<article class="stat-card"><span>${escapeHtml(c.label)}</span><strong>${escapeHtml(c.value)}</strong><small>${escapeHtml(c.sub || "")}</small></article>`;
  root.innerHTML = (cards.length ? `<div class="stats-grid">${cards.map(card).join("")}</div>` : "") + (lists.length ? `<div class="facts-lists">${lists.map(listHtml).join("")}</div>` : "") + logoChecklist();
}

/* ---------- the lists: pages, show all, graph ---------- */
const PAGE = 10;
let shownLists = [];
const listView = new Map(); // title -> { page, all, chart }, kept while the page is open
const viewOf = title => { if (!listView.has(title)) listView.set(title, { page: 0, all: false, chart: false }); return listView.get(title); };
const rowNumber = r => r.x ?? r.n;
const rowTotal = r => r.split ? r.split.reduce((a, b) => a + b, 0) : rowNumber(r);

function listHtml(l, index) {
  const v = viewOf(l.title), pages = Math.ceil(l.rows.length / PAGE);
  v.page = Math.min(v.page, pages - 1);
  const from = v.all ? 0 : v.page * PAGE, rows = v.all ? l.rows : l.rows.slice(from, from + PAGE);
  const canChart = l.rows.length > 1 && l.rows.some(r => r.split || Number.isFinite(rowNumber(r)));
  const chart = canChart && v.chart;
  const max = Math.max(0, ...l.rows.filter(r => !r.split).map(rowNumber).filter(Number.isFinite));
  const bar = r => {
    if (r.split) { const t = rowTotal(r); return `<span class="bar">${r.split.map((n, i) => `<i class="part${i}" style="width:${t ? 100 * n / t : 0}%"></i>`).join("")}</span>`; }
    return Number.isFinite(rowNumber(r)) ? `<span class="bar"><i style="width:${max ? 100 * rowNumber(r) / max : 0}%"></i></span>` : "";
  };
  const btn = (act, text, label, off) => `<button type="button" class="secondary-btn sm" data-list="${index}" data-act="${act}"${label ? ` aria-label="${label}"` : ""}${off ? " disabled" : ""}>${text}</button>`;
  const items = rows.map((r, i) => `<li>${l.plain ? "" : `<span class="rank-n">${from + i + 1}</span>`}<span class="rank-label">${escapeHtml(r.label)}${logos(r.teams)}${r.sub && !chart ? `<small>${r.subHtml || escapeHtml(r.sub)}</small>` : ""}${chart ? bar(r) : ""}</span><b>${escapeHtml(r.value)}</b></li>`).join("");
  const pager = pages > 1 ? `<div class="list-pager">${v.all ? "" : `${btn("prev", "‹", "Previous page", v.page === 0)}<span>${from + 1}–${from + rows.length} of ${l.rows.length}</span>${btn("next", "›", "Next page", v.page === pages - 1)}`}${btn("all", v.all ? "Show less" : "Show all")}</div>` : "";
  return `<section class="rank-card${l.plain ? " plain" : ""}"><div class="list-head"><h3>${escapeHtml(l.title)}</h3>${canChart ? btn("chart", chart ? "List" : "Graph") : ""}</div><ol>${items}</ol>${pager}${l.note ? `<p class="rank-note">${escapeHtml(l.note)}</p>` : ""}</section>`;
}

// Redraw only the list that was clicked.
function onListClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const index = Number(b.dataset.list), l = shownLists[index], v = viewOf(l.title), act = b.dataset.act;
  if (act === "prev") v.page--;
  if (act === "next") v.page++;
  if (act === "all") v.all = !v.all;
  if (act === "chart") v.chart = !v.chart;
  b.closest(".rank-card").outerHTML = listHtml(l, index);
}

// Shows which file name each team needs, and which logos are already there.
function logoChecklist() {
  const teams = [...new Map(state.matches.flatMap(m => [m.home_team, m.away_team]).map(n => [logoFile(n), n])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));
  if (!teams.length) return "";
  return `<details class="rank-card logo-list"><summary>Team logos: file names</summary>
    <p class="rank-note">Upload PNGs with these names to the <code>logos/</code> folder.</p>
    <ul>${teams.map(([file, team]) => `<li><img class="team-logo" src="logos/${encodeURIComponent(file)}" alt="" onerror="this.replaceWith('✗')"><span>${escapeHtml(team)}</span><code>${escapeHtml(file)}</code></li>`).join("")}</ul></details>`;
}
