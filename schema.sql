-- Hop — database schema for Supabase (Postgres)
-- Run once: Supabase dashboard -> SQL Editor -> New query -> paste this -> Run.
-- Safe to extend later with `alter table ... add column ...`.

-- ---------------------------------------------------------------
-- Stadiums: one row per ground. Holds the map coordinates (replaces
-- the browser-side cache) and whether it is on your wishlist.
-- A ground with matches is "visited"; one with none is wishlist-only.
-- ---------------------------------------------------------------
create table public.stadiums (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  city        text,
  country     text,
  lat         double precision check (lat between -90 and 90),
  lng         double precision check (lng between -180 and 180),
  wishlisted  boolean not null default false,
  created_at  timestamptz not null default now()
);

-- One ground per name per user (case-insensitive), as the site already assumes.
create unique index stadiums_user_name_uq on public.stadiums (user_id, lower(trim(name)));

-- ---------------------------------------------------------------
-- Matches: one row per game you attended.
-- Scores are numbers (not "2–1" text) so we can compute goals seen,
-- biggest win, draws, etc.
-- ---------------------------------------------------------------
create table public.matches (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stadium_id  uuid not null references public.stadiums(id) on delete restrict,
  match_date  date not null,
  home_team   text not null check (length(trim(home_team)) > 0),
  away_team   text not null check (length(trim(away_team)) > 0),
  home_score  smallint check (home_score >= 0),
  away_score  smallint check (away_score >= 0),
  competition text,
  rating      smallint check (rating between 1 and 5),
  notes       text,
  created_at  timestamptz not null default now(),
  -- both scores or neither
  check ((home_score is null) = (away_score is null))
);

create index matches_user_date_idx on public.matches (user_id, match_date desc);
create index matches_stadium_idx   on public.matches (stadium_id);

-- ---------------------------------------------------------------
-- Security: Row Level Security. Every row is only visible/editable
-- by the logged-in user who owns it. The public (anon) key can do nothing.
-- ---------------------------------------------------------------
alter table public.stadiums enable row level security;
alter table public.matches  enable row level security;

revoke all on public.stadiums, public.matches from anon;
grant select, insert, update, delete on public.stadiums, public.matches to authenticated;

create policy "own stadiums" on public.stadiums
  for all to authenticated
  using      (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- A match may only point at a stadium that belongs to the same user.
create policy "own matches" on public.matches
  for all to authenticated
  using      (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.stadiums s
                where s.id = stadium_id and s.user_id = (select auth.uid()))
  );
