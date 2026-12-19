-- Margin cloud sync, schema 1. See docs/SYNC.md for the record formats.
--
-- Every synced table has the same shape:
--   user_id            the owner (auth.users); rows are only visible to their owner
--   id                 the record's key within the user's data
--   data               the record as JSON (null for tombstones)
--   blob               optional base64 gzip payload (game reviews)
--   client_updated_at  when the client changed it (ms since epoch); an older write never replaces a newer one
--   deleted            tombstone, so deletions reach other devices
--   updated_at         set by the server on every write; clients pull rows changed since their last pull

create or replace function public.margin_touch() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.client_updated_at < old.client_updated_at then
    -- Keep the newer row.
    return null;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['settings', 'games', 'game_reviews', 'studies', 'puzzle_attempts', 'puzzle_review', 'own_puzzle_lines'] loop
    execute format($f$
      create table public.%1$I (
        user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
        id text not null check (length(id) between 1 and 200),
        data jsonb,
        blob text check (blob is null or length(blob) < 4000000),
        client_updated_at bigint not null default 0,
        deleted boolean not null default false,
        updated_at timestamptz not null default clock_timestamp(),
        primary key (user_id, id)
      );
      create index %1$s_pull on public.%1$I (user_id, updated_at);
      alter table public.%1$I enable row level security;
      create policy "own rows" on public.%1$I for all to authenticated
        using (user_id = (select auth.uid()))
        with check (user_id = (select auth.uid()));
      create trigger touch before insert or update on public.%1$I
        for each row execute function public.margin_touch();
      revoke all on public.%1$I from anon;
      grant select, insert, update, delete on public.%1$I to authenticated;
      grant all on public.%1$I to service_role;
    $f$, t);
  end loop;
end $$;

-- Delete the signed-in user and, through the foreign keys, all of their data.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
