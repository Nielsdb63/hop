# Hop — football ground tracker

Hop keeps a private log of the football matches you have been to, with a map of the stadiums.

## Run it
Open `index.html` in a modern browser, or visit the GitHub Pages site. No build tools are required. Setup of the database: see `SUPABASE_SETUP.md`.

## Included
- Responsive dashboard
- Add and browse attended matches
- Basic match/stadium/country counters
- Interactive stadium map (Leaflet + OpenStreetMap). Stadiums are located automatically via Nominatim when you log a match; pins can be dragged or placed by hand if the lookup is wrong
- Stadium wishlist
- Per match: men's or women's match, score, kick-off time, attendance, 1st/2nd leg, managers, goals (scorer, minute, penalty/own goal), yellow and red cards (player, minute, second yellow), substitutions (off, on, minute), extra time, penalty shoot-outs (score and every kick), line-ups; per stadium: capacity. Matches can be edited and deleted
- Fun facts page: goals seen, crowds, top scorers, players and teams seen most, fullest and biggest stadiums, and more
- Private login (Supabase) and online storage, so your data is the same on every device

## How it works
- Matches, stadiums, wishlist and map coordinates are stored in Supabase (Postgres). The tables and the Row Level Security rules are in `supabase/schema.sql`: every row can only be read or changed by the logged-in owner.
- New project: run the SQL files in `supabase/` in order. Existing project that misses an update: run `supabase/catch_up_all.sql` (safe to repeat). Files in order (`schema.sql`, `002_match_details.sql`, then `003_managers_substitutions.sql`, `004_shootouts.sql`, `005_extra_time.sql`, `006_gender.sql`, then `007_cards.sql`).
- `config.js` holds the Supabase URL and the *publishable* key. That key is meant to be public; the security comes from the login and the RLS rules.
- Sign-ups are switched off in Supabase, so only your own account exists.
- Free Supabase projects pause after 7 days without activity; opening the site counts as activity.

## Next development steps
1. More fun facts (distances travelled, per-season and per-competition stats, ...).
2. Connect `hop.nielsdenbesten.nl`.

Never commit passwords, API secret keys, or service-role keys to this public repository.

## Updating the site
Upload **all** site files together: `index.html`, `styles.css`, `config.js`, `db.js`, `map.js`, `facts.js` and `app.js`
(plus the `supabase/` folder when it changed). Each file carries a build stamp; if one is missing or older than the rest,
the page shows a red banner naming it. After uploading, reload with Ctrl+Shift+R (Cmd+Shift+R on a Mac).
