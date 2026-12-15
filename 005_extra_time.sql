-- Hop — migration 005: extra time flag.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.
-- Needs schema.sql and 002-004 to have been run before. Safe to re-run this file.

-- true = the match went to extra time. Existing matches become false.
alter table public.matches add column if not exists extra_time boolean not null default false;

notify pgrst, 'reload schema';
