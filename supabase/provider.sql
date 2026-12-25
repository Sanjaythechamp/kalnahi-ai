-- The app server checks the signed-in owner or a request-specific provider link.
-- Browsers cannot read the request table, even with an authenticated session.
begin;
create table if not exists public.kn_requests (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_digest text not null,
  owner_digest text not null,
  info jsonb not null,
  version integer generated always as ((info->>'version')::integer) stored not null,
  expires_ms bigint generated always as ((info->>'expires')::bigint) stored not null,
  check (info->>'id' is not null and id = (info->>'id')::uuid),
  check (version > 0),
  check (owner_digest <> provider_digest)
);
create index if not exists kn_requests_user_idx on public.kn_requests (user_id);
alter table public.kn_requests enable row level security;
revoke all on public.kn_requests from public, anon, authenticated, service_role;
grant select, insert, update (info) on public.kn_requests to service_role;
commit;
