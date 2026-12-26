-- Moves marked "This looks wrong", so they can be looked into from any device.
-- Same shape and rules as every other synced table (see the first migration and docs/SYNC.md).

create table public.reports (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 200),
  data jsonb,
  blob text check (blob is null or length(blob) < 4000000),
  client_updated_at bigint not null default 0,
  deleted boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index reports_pull on public.reports (user_id, updated_at);
alter table public.reports enable row level security;
create policy "own rows" on public.reports for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create trigger touch before insert or update on public.reports
  for each row execute function public.margin_touch();
revoke all on public.reports from anon;
grant select, insert, update, delete on public.reports to authenticated;
grant all on public.reports to service_role;
