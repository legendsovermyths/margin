-- How many game summaries each person has asked for today (supabase/functions/summary).
-- Lives outside the public schema, so only the function's service role can reach it.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table private.summary_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  count integer not null default 0,
  primary key (user_id, day)
);
revoke all on private.summary_usage from public, anon, authenticated;

-- Counts one request; false once the day's limit is reached. Older days go as people come back.
create or replace function public.summary_consume_quota(p_user uuid, p_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  n integer;
begin
  delete from private.summary_usage where user_id = p_user and day < today;
  insert into private.summary_usage as u (user_id, day, count) values (p_user, today, 1)
    on conflict (user_id, day) do update set count = u.count + 1 where u.count < p_limit
    returning count into n;
  return n is not null and n <= p_limit;
end $$;
revoke all on function public.summary_consume_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.summary_consume_quota(uuid, integer) to service_role;
