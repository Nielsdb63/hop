# Supabase setup (one time, ~10 minutes, free)

1. **Create the project.** Go to supabase.com, sign up (free), click *New project*.
   Pick a region close to you (e.g. Frankfurt / EU Central), choose a database password and
   store it in a password manager. The website never needs that password.
2. **Create the tables.** In the dashboard open *SQL Editor* → *New query*, paste the whole of
   `supabase/schema.sql`, press *Run*. Then do the same with `supabase/002_match_details.sql`
   (match details, players, goals) `supabase/003_managers_substitutions.sql` (managers, substitutions) `supabase/004_shootouts.sql` (penalty shoot-outs) `supabase/005_extra_time.sql` (extra time) `supabase/006_gender.sql` (men's / women's matches) `supabase/007_cards.sql` (yellow and red cards), `supabase/008_more_match_info.sql` (supported team, referee, weather, ticket) `supabase/009_tier.sql` (tier) and `supabase/010_light.sql` (daylight or dark). Each should say "Success". Run them in this order. If you already
   ran `schema.sql` earlier, do **not** run it again (it will say "relation already exists"); only run 002 to 010.
3. **Create your account.** *Authentication* → *Users* → *Add user* → *Create new user*.
   Enter your email and a strong password, and tick *Auto Confirm User* if offered.
4. **Close registration.** *Authentication* → *Sign In / Providers* (called *Settings* in some
   versions) → turn **off** "Allow new users to sign up". Only the account from step 3 will exist.
5. **Site URL.** *Authentication* → *URL Configuration* → set *Site URL* to
   `https://nielsdb63.github.io/hop/`.
6. **Copy two values** from *Project Settings* → *API* (or the *Connect* button):
   - **Project URL** (looks like `https://abcdxyz.supabase.co`)
   - **anon / publishable key** (a long string). This one is designed to be public.

> Never share or commit the **service_role / secret** key. It bypasses all security.

Free projects pause after 7 days without activity. Opening the site counts as activity, and a
paused project can be resumed from the dashboard with its data intact.

## Updating an existing database (or fixing "Could not find the '…' column")

If the site says a column or table can't be found, your database is missing one of the updates.
Open the Supabase *SQL Editor*, paste **all** of `supabase/catch_up_all.sql`, and run it. It applies
every update that is missing (002–010), skips what already exists, and is safe to run twice.
The result table at the end lists every required column/table: all rows should say `present = true`.
Never run `schema.sql` again on a database that already has data.

## Merging players saved twice
If the same player exists twice because of accents or capitals ("Marcos López" and "Marcos Lopez"), run
`supabase/cleanup_duplicate_players.sql` once in the SQL Editor. The result table lists what was merged
(empty = nothing to merge). The website itself no longer creates such duplicates.
