-- Persistent storage for the Telegram Capstone Generator.
-- Access is server-side only, through the service role key.

create table if not exists public.capstone_users (
  user_id bigint primary key,
  data jsonb not null,
  version integer not null default 1,
  updated_at bigint not null
);

create table if not exists public.capstone_updates (
  update_id bigint primary key,
  created_at bigint not null
);

create index if not exists capstone_users_updated_at_idx
  on public.capstone_users (updated_at);

create index if not exists capstone_updates_created_at_idx
  on public.capstone_updates (created_at);

alter table public.capstone_users enable row level security;
alter table public.capstone_updates enable row level security;

-- No policies are created, so anon and authenticated roles cannot read or write rows.
revoke all on table public.capstone_users from anon, authenticated;
revoke all on table public.capstone_updates from anon, authenticated;

grant select, insert, update, delete on table public.capstone_users to service_role;
grant select, insert, update, delete on table public.capstone_updates to service_role;

-- Optional dedicated login role for servers that connect through the Supabase
-- pooler instead of the service role key. Create the role and its password
-- outside version control, then grant it access:
--
--   create role capstone_bot login password '<password>';
--   grant usage on schema public to capstone_bot;
--   grant select, insert, update, delete on table public.capstone_users to capstone_bot;
--   grant select, insert, update, delete on table public.capstone_updates to capstone_bot;
--   create policy capstone_bot_users on public.capstone_users
--     for all to capstone_bot using (true) with check (true);
--   create policy capstone_bot_updates on public.capstone_updates
--     for all to capstone_bot using (true) with check (true);
