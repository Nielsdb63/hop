# Hop — football ground tracker

This is the first visual prototype for Hop.

## Run it
Open `index.html` in a modern browser. No build tools are required.

## Included
- Responsive dashboard
- Add and browse attended matches
- Basic match/stadium/country counters
- Stadium wishlist
- Browser-local saving using `localStorage`

## Important prototype limitation
This version does **not** have user accounts, cloud sync, or private online storage. Data is saved only in the current browser on the current device. Do not use it for sensitive information. The stadium map is currently a placeholder; map pins and location lookup will be added in a later step.

## Next development steps
1. Add a real interactive stadium map.
2. Connect Supabase authentication and database with row-level security so each user can access only their own records.
3. Deploy the site and connect `hop.nielsdenbesten.nl`.

Never commit passwords, API secret keys, or service-role keys to this public repository.
