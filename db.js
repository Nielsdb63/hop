/* Hop — Supabase client and data access.
 * Every row is owned by the logged-in user and protected by Row Level Security (supabase/schema.sql).
 * Loaded after config.js and before map.js / app.js. */

const sb = (typeof supabase !== "undefined" && typeof SUPABASE_URL !== "undefined")
  ? supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

const unwrap = ({ data, error }) => { if (error) throw error; return data; };

const db = {
  ready: !!sb,

  // auth
  signIn: (email, password) => sb.auth.signInWithPassword({ email, password }).then(r => { if (r.error) throw r.error; }),
  signOut: () => sb.auth.signOut(),
  onAuth: cb => sb.auth.onAuthStateChange(cb),

  // read everything (a personal match log is tiny)
  async load() {
    const [stadiums, matches] = await Promise.all([
      sb.from("stadiums").select("*").order("name"),
      sb.from("matches").select("*").order("match_date", { ascending: false }).order("created_at", { ascending: false })
    ]);
    return { stadiums: unwrap(stadiums), matches: unwrap(matches) };
  },

  // write (user_id is filled in by the database from the login)
  insertStadium: row => sb.from("stadiums").insert(row).select().single().then(unwrap),
  updateStadium: (id, patch) => sb.from("stadiums").update(patch).eq("id", id).select().single().then(unwrap),
  deleteStadium: id => sb.from("stadiums").delete().eq("id", id).then(unwrap),
  insertMatch: row => sb.from("matches").insert(row).select().single().then(unwrap)
};
