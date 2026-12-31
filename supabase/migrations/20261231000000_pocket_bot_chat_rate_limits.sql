create table public.pocket_bot_chat_rate_limits (
  scope text not null check (scope in ('license', 'ip')),
  key_hash text not null,
  bucket bigint not null,
  hits integer not null,
  primary key (scope, key_hash)
);

alter table public.pocket_bot_chat_rate_limits enable row level security;
revoke all on public.pocket_bot_chat_rate_limits from public, anon, authenticated;

create function public.consume_pocket_bot_chat_quota(
  p_scope text, p_key_hash text, p_limit integer, p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_bucket bigint := floor(extract(epoch from clock_timestamp()) / p_window_seconds);
  affected integer;
begin
  insert into public.pocket_bot_chat_rate_limits as quota (scope, key_hash, bucket, hits)
  values (p_scope, p_key_hash, current_bucket, 1)
  on conflict (scope, key_hash) do update
  set bucket = excluded.bucket,
      hits = case when quota.bucket = excluded.bucket then quota.hits + 1 else 1 end
  where quota.bucket < excluded.bucket
     or (quota.bucket = excluded.bucket and quota.hits < p_limit);
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

revoke all on function public.consume_pocket_bot_chat_quota(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_pocket_bot_chat_quota(text, text, integer, integer) to service_role;
