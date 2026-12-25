begin;
create table if not exists public.kn_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version integer not null check(version > 0),
  payload jsonb not null check (jsonb_typeof(payload->'items')='array' and octet_length(payload::text) < 3000000)
);
create table if not exists public.kn_actions (
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid not null,
  fingerprint text not null,
  started_at timestamptz not null default now(),
  receipt text,
  primary key (user_id, action_id)
);
create table if not exists public.kn_reminders (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null,
  due date not null,
  primary key (user_id,item_id,due)
);
alter table public.kn_workspaces enable row level security;
alter table public.kn_actions enable row level security;
alter table public.kn_reminders enable row level security;
revoke all on public.kn_workspaces, public.kn_actions, public.kn_reminders from public, anon, authenticated;
grant select, insert, update on public.kn_workspaces to service_role;
grant select, insert, update, delete on public.kn_actions to service_role;
grant select on public.kn_reminders to service_role;

-- Generate reminders from current tasks only. Never contact recipients.
create or replace function public.kn_queue_reviews() returns void language sql
security invoker set search_path='' as $$
  delete from public.kn_reminders r where not exists (
    select 1 from public.kn_workspaces w,
      lateral jsonb_array_elements(w.payload->'items') i
    where w.user_id=r.user_id and i->>'id'=r.item_id::text
      and i->>'due'=to_char(r.due,'YYYY-MM-DD') and i->>'status' in ('open','sent','waiting')
  );
  insert into public.kn_reminders(user_id,item_id,due)
  select w.user_id, (i->>'id')::uuid, (i->>'due')::date
  from public.kn_workspaces w, lateral jsonb_array_elements(w.payload->'items') i
  where i->>'status' in ('open','sent','waiting')
    and i->>'due' between '2000-01-01' and to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD')
  on conflict do nothing;
$$;
revoke all on function public.kn_queue_reviews() from public,anon,authenticated;
commit;
