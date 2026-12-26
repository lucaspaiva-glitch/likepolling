create table public.user_complaints (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('Website bug', 'Pocket Bot', 'Billing', 'Other')),
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  reply_email text,
  page_url text,
  locale text,
  viewport text,
  user_agent text,
  status text not null default 'new',
  created_at timestamptz not null default now()
);

alter table public.user_complaints enable row level security;
revoke all on public.user_complaints from public, anon, authenticated;
grant select, insert on public.user_complaints to service_role;

create table public.complaint_rate_limits (
  ip_key text primary key,
  expires_at timestamptz not null,
  request_count integer not null
);

create index complaint_rate_limits_expiry_idx on public.complaint_rate_limits (expires_at);
alter table public.complaint_rate_limits enable row level security;
revoke all on public.complaint_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.complaint_rate_limits to service_role;

create function public.take_complaint_slot(p_ip_key text) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  request_time timestamptz := now();
  accepted boolean;
begin
  insert into public.complaint_rate_limits as limits (ip_key, expires_at, request_count)
  values (p_ip_key, request_time + interval '1 hour', 1)
  on conflict (ip_key) do update
    set expires_at = case when limits.expires_at <= request_time then excluded.expires_at else limits.expires_at end,
        request_count = case when limits.expires_at <= request_time then 1 else limits.request_count + 1 end
    where limits.expires_at <= request_time or limits.request_count < 5;
  accepted := found;

  delete from public.complaint_rate_limits
  where ip_key in (
    select ip_key from public.complaint_rate_limits
    where expires_at <= request_time
    order by expires_at
    limit 100 for update skip locked
  );
  return accepted;
end;
$$;

revoke all on function public.take_complaint_slot(text) from public, anon, authenticated;
grant execute on function public.take_complaint_slot(text) to service_role;
