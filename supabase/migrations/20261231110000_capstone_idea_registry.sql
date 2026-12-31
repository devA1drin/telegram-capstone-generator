-- Global registry of generated capstone ideas for uniqueness checks.
-- Server-side only (service_role or dedicated capstone_bot role).

create extension if not exists vector with schema extensions;

create table if not exists public.capstone_ideas (
  id bigint generated always as identity primary key,
  user_id bigint not null,
  title text not null,
  title_key text not null,
  concept_summary text not null,
  industry text,
  project_type text,
  tech_stack text,
  embedding extensions.vector(768),
  embedding_model text,
  created_at timestamptz not null default now()
);

create index if not exists capstone_ideas_user_created_idx
  on public.capstone_ideas (user_id, created_at desc);

create index if not exists capstone_ideas_created_idx
  on public.capstone_ideas (created_at desc);

create index if not exists capstone_ideas_title_key_idx
  on public.capstone_ideas (title_key);

create table if not exists public.capstone_duplicate_log (
  id bigint generated always as identity primary key,
  user_id bigint not null,
  candidate_title text not null,
  matched_title text,
  matched_idea_id bigint,
  similarity real,
  reason text not null,
  attempt integer not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists capstone_duplicate_log_created_idx
  on public.capstone_duplicate_log (created_at desc);

alter table public.capstone_ideas enable row level security;
alter table public.capstone_duplicate_log enable row level security;

revoke all on table public.capstone_ideas from anon, authenticated;
revoke all on table public.capstone_duplicate_log from anon, authenticated;

grant select, insert, update, delete on table public.capstone_ideas to service_role;
grant select, insert, update, delete on table public.capstone_duplicate_log to service_role;
grant usage, select on sequence public.capstone_ideas_id_seq to service_role;
grant usage, select on sequence public.capstone_duplicate_log_id_seq to service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'capstone_bot') then
    grant usage on schema extensions to capstone_bot;
    grant select, insert, update, delete on table public.capstone_ideas to capstone_bot;
    grant select, insert, update, delete on table public.capstone_duplicate_log to capstone_bot;
    grant usage, select on sequence public.capstone_ideas_id_seq to capstone_bot;
    grant usage, select on sequence public.capstone_duplicate_log_id_seq to capstone_bot;

    drop policy if exists capstone_bot_ideas on public.capstone_ideas;
    drop policy if exists capstone_bot_duplicate_log on public.capstone_duplicate_log;
    create policy capstone_bot_ideas on public.capstone_ideas
      for all to capstone_bot using (true) with check (true);
    create policy capstone_bot_duplicate_log on public.capstone_duplicate_log
      for all to capstone_bot using (true) with check (true);
  end if;
end $$;
