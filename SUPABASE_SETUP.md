# Supabase setup (one time, ~10 minutes, free)

1. **Create the project.** Go to supabase.com, sign up (free), click *New project*.
   Pick a region close to you (e.g. Frankfurt / EU Central), choose a database password and
   store it in a password manager. The website never needs that password.
2. **Create the tables.** In the dashboard open *SQL Editor* → *New query*, paste the whole of
   `supabase/schema.sql`, press *Run*. It should say "Success".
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
