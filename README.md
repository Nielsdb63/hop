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
- Per match: tier (level of the competition, 1 = highest), men's or women's match, the side you supported, referee, ticket price, weather and whether it was played in daylight, at dusk or in the dark (both can be fetched automatically), score, kick-off time, attendance, 1st/2nd leg, managers, goals (scorer, minute, penalty/own goal), yellow and red cards (player, minute, second yellow), substitutions (off, on, minute), extra time, penalty shoot-outs (score and every kick), line-ups; per stadium: capacity. Matches can be edited and deleted
- Fun facts page: goals seen, crowds, top scorers, players and teams seen most, fullest and biggest stadiums, and more
- Private login (Supabase) and online storage, so your data is the same on every device

## How it works
- Matches, stadiums, wishlist and map coordinates are stored in Supabase (Postgres). The tables and the Row Level Security rules are in `supabase/schema.sql`: every row can only be read or changed by the logged-in owner.
- New project: run the SQL files in `supabase/` in order. Existing project that misses an update: run `supabase/catch_up_all.sql` (safe to repeat). Files in order (`schema.sql`, `002_match_details.sql`, then `003_managers_substitutions.sql`, `004_shootouts.sql`, `005_extra_time.sql`, `006_gender.sql`, `007_cards.sql`, `008_more_match_info.sql`, `009_tier.sql`, then `010_light.sql`).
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

## Team logos
Put PNG files (square, transparent background, about 64×64 px or larger) in a `logos/` folder next to `index.html`.
The file name is the team name in lowercase without accents, with dashes: "FC København" → `fc-kobenhavn.png`.
The bottom of the Fun facts page lists the name each of your teams needs. No database changes are needed.

## Exporting your data
The **Download my data** link (sidebar, and the page footer on phones) saves everything as one readable JSON file:
matches with stadium, goals, cards, substitutions, shoot-out kicks, line-ups and managers, plus the wishlist.
It contains names instead of ids and no account details, so it also works as a backup.
Without the site: run `supabase/export_for_analysis.sql` in the Supabase SQL Editor and copy the single result cell.

## Fun facts: how some numbers are worked out
- **Minutes played:** 90 minutes (120 with extra time) plus stoppage time inferred from what you logged: at 45, 90 (and 105/120) it is the largest "+x" on a goal, card or substitution, plus one minute. Starters are listed players who never came on; a substitute plays from coming on; a red card or second yellow ends a player's match. Substitutions without a minute are left out.
- **Home v away:** 3 points for a win, 1 each for a draw (a match decided on penalties counts as a draw).
- **Late goals:** from the 80th minute to the end of normal time, stoppage time included. **Winning goal:** the goal that put the eventual winner out of reach.
- **Weather and light:** the "Fetch weather & light" button uses Open-Meteo's free historical archive (about 25 km grid, the hour after kick-off), so treat the weather as approximate. It needs the stadium to be on your map. *Daylight* = the whole match (kick-off plus 110 minutes) between sunrise and sunset, *dark* = none of it, *dusk* = daylight fades during the match. Times are converted with the stadium's own time zone, so summer and winter time are handled per date. On the My matches page, "Auto-fill weather & light" does this for all existing matches that miss them (one request each, never overwriting what you entered).
- **Players seen for different teams:** players and teams are matched by name (ignoring accents), so keep team names spelled the same; the team fields suggest names you used before. Two different players with the same name count as one.
- **Names** are compared without accents or capitals ("Marcos López" = "marcos lopez").

## One-off cleanup
`supabase/cleanup_duplicate_players.sql` merges players that were saved twice because of accents or capitals (it keeps the spelling with accents). Safe to run again.
