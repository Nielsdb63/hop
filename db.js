(window.HOP_FILES = window.HOP_FILES || {})["db.js"] = "18"; // build stamp: the page warns if files are out of sync
/* Hop — Supabase client and data access.
 * Every row is owned by the logged-in user and protected by Row Level Security (supabase/*.sql).
 * Loaded after config.js and before map.js / facts.js / app.js. */

const sb = (typeof supabase !== "undefined" && typeof SUPABASE_URL !== "undefined")
  ? supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

const unwrap = ({ data, error }) => { if (error) throw error; return data; };

// Supabase returns at most 1000 rows per request, so read big tables page by page.
async function fetchAll(table) {
  const size = 1000, out = [];
  for (let from = 0; ; from += size) {
    const rows = unwrap(await sb.from(table).select("*").order("id").range(from, from + size - 1));
    out.push(...rows);
    if (rows.length < size) return out;
  }
}

const db = {
  ready: !!sb,

  // auth
  signIn: (email, password) => sb.auth.signInWithPassword({ email, password }).then(r => { if (r.error) throw r.error; }),
  signOut: () => sb.auth.signOut(),
  onAuth: cb => sb.auth.onAuthStateChange(cb),

  // read everything (a personal match log is small)
  async load() {
    const [stadiums, matches, players, appearances, goals, substitutions, shootoutKicks, cards] = await Promise.all(
      ["stadiums", "matches", "players", "appearances", "goals", "substitutions", "shootout_kicks", "cards"].map(fetchAll));
    return { stadiums, matches, players, appearances, goals, substitutions, shootoutKicks, cards };
  },
  loadPlayers: () => fetchAll("players"),
  loadStadiums: () => fetchAll("stadiums"),

  // stadiums
  insertStadium: row => sb.from("stadiums").insert(row).select().single().then(unwrap),
  updateStadium: (id, patch) => sb.from("stadiums").update(patch).eq("id", id).select().single().then(unwrap),
  deleteStadium: id => sb.from("stadiums").delete().eq("id", id).then(unwrap),

  // matches (deleting a match also deletes its goals and appearances in the database)
  insertMatch: row => sb.from("matches").insert(row).select().single().then(unwrap),
  updateMatch: (id, patch) => sb.from("matches").update(patch).eq("id", id).select().single().then(unwrap),
  deleteMatch: id => sb.from("matches").delete().eq("id", id).then(unwrap),

  // players
  insertPlayers: rows => sb.from("players").insert(rows).select().then(unwrap),

  // replace a match's line-ups, goals and substitutions (when editing) or add them (new match)
  async saveMatchChildren(matchId, { appearances, goals, substitutions, shootoutKicks, cards }, replace) {
    if (replace) {
      unwrap(await sb.from("appearances").delete().eq("match_id", matchId));
      unwrap(await sb.from("goals").delete().eq("match_id", matchId));
      unwrap(await sb.from("substitutions").delete().eq("match_id", matchId));
      unwrap(await sb.from("shootout_kicks").delete().eq("match_id", matchId));
      unwrap(await sb.from("cards").delete().eq("match_id", matchId));
    }
    const add = async (table, rows) => rows.length ? unwrap(await sb.from(table).insert(rows).select()) : [];
    return {
      appearances: await add("appearances", appearances),
      goals: await add("goals", goals),
      substitutions: await add("substitutions", substitutions),
      shootoutKicks: await add("shootout_kicks", shootoutKicks),
      cards: await add("cards", cards)
    };
  }
};
