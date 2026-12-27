begin;
create table if not exists public.kn_profiles (
  user_id uuid primary key references auth.users on delete cascade,
  email text not null,
  name text not null,
  phone text not null default '',
  state text not null check (state in ('pending','active','disabled')),
  daily_limit_paise integer not null default 2500 check (daily_limit_paise between 0 and 100000),
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  app_version text
);
-- Sizes and costs only: never request text, transcripts, audio, documents or replies.
create table if not exists public.kn_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null default now(),
  op text not null,
  ok boolean not null,
  status integer,
  units integer not null default 0,
  cost_paise integer not null default 0
);
create index if not exists kn_usage_user_at on public.kn_usage (user_id, at);
alter table public.kn_profiles enable row level security;
alter table public.kn_usage enable row level security;
revoke all on public.kn_profiles, public.kn_usage from public, anon, authenticated, service_role;
grant select, insert, update on public.kn_profiles to service_role;
grant select, insert on public.kn_usage to service_role;

create or replace function public.kn_trim_usage() returns void language sql
security invoker set search_path='' as $$
  delete from public.kn_usage where at < now() - interval '90 days';
$$;
revoke all on function public.kn_trim_usage() from public,anon,authenticated;
commit;
