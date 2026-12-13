# Hop — football ground tracker

This is the first visual prototype for Hop.

## Run it
Open `index.html` in a modern browser. No build tools are required.

## Included
- Responsive dashboard
- Add and browse attended matches
- Basic match/stadium/country counters
- Interactive stadium map (Leaflet + OpenStreetMap). Stadiums are located automatically via Nominatim when you log a match; pins can be dragged or placed by hand if the lookup is wrong
- Stadium wishlist
- Browser-local saving using `localStorage`

## Important prototype limitation
This version does **not** have user accounts, cloud sync, or private online storage. Data is saved only in the current browser on the current device. Do not use it for sensitive information. Stadium coordinates are cached in the same browser storage.

## Next development steps
1. Connect Supabase authentication and database with row-level security so each user can access only their own records.
2. Deploy the site and connect `hop.nielsdenbesten.nl`.

Never commit passwords, API secret keys, or service-role keys to this public repository.
