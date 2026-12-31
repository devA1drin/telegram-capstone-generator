-- Analytics and user profile tracking for the /admin dashboard.
-- Access is server-side only (service_role or dedicated capstone_bot role).

create table if not exists public.capstone_profiles (
  user_id bigint primary key,
  first_name text,
  username text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists public.capstone_events (
  id bigint generated always as identity primary key,
  user_id bigint not null,
  feature text not null,
  status text not null check (status in ('ok', 'error')),
  title text,
  industry text,
  project_type text,
  tech_stack text,
  error_kind text,
  error_message text,
  duration_ms integer,
  created_at timestamptz not null default now()
);

create index if not exists capstone_profiles_last_seen_idx
  on public.capstone_profiles (last_seen_at desc);

create index if not exists capstone_events_created_at_idx
  on public.capstone_events (created_at desc);

create index if not exists capstone_events_feature_status_idx
  on public.capstone_events (feature, status, created_at desc);

create index if not exists capstone_events_user_created_idx
  on public.capstone_events (user_id, created_at desc);

alter table public.capstone_profiles enable row level security;
alter table public.capstone_events enable row level security;

revoke all on table public.capstone_profiles from anon, authenticated;
revoke all on table public.capstone_events from anon, authenticated;

grant select, insert, update, delete on table public.capstone_profiles to service_role;
grant select, insert, update, delete on table public.capstone_events to service_role;
grant usage, select on sequence public.capstone_events_id_seq to service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'capstone_bot') then
    grant select, insert, update, delete on table public.capstone_profiles to capstone_bot;
    grant select, insert, update, delete on table public.capstone_events to capstone_bot;
    grant usage, select on sequence public.capstone_events_id_seq to capstone_bot;

    drop policy if exists capstone_bot_profiles on public.capstone_profiles;
    drop policy if exists capstone_bot_events on public.capstone_events;
    create policy capstone_bot_profiles on public.capstone_profiles
      for all to capstone_bot using (true) with check (true);
    create policy capstone_bot_events on public.capstone_events
      for all to capstone_bot using (true) with check (true);
  end if;
end $$;
