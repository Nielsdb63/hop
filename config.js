(window.HOP_FILES = window.HOP_FILES || {})["config.js"] = "18"; // build stamp: the page warns if files are out of sync
// Supabase connection. The publishable key is meant to be public: what it can do is
// limited by the Row Level Security rules in supabase/schema.sql (nothing without logging in).
// NEVER put the secret / service_role key in this repo.
const SUPABASE_URL = "https://fbppnvtippgpcdakhzcu.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_41Rl6G3geoBhpGeVsNjJ0w_kMzA9Nkj";
