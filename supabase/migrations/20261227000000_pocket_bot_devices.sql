create table public.pocket_bot_devices (
  license_key_hash text not null,
  edition text not null check (edition in ('lucas', 'walt', 'arnold', 'alan', 'carlos')),
  platform text not null check (platform in ('windows', 'macos', 'android', 'ios_pwa')),
  device_id_hash text not null,
  first_activated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (license_key_hash, platform)
);

alter table public.pocket_bot_devices enable row level security;
revoke all on public.pocket_bot_devices from public, anon, authenticated;
grant select, insert, update on public.pocket_bot_devices to service_role;

create function public.claim_pocket_bot_device(
  p_license_key_hash text, p_edition text, p_platform text, p_device_id_hash text
) returns table (claimed boolean, first_activated_at timestamptz, last_seen_at timestamptz)
language plpgsql
set search_path = ''
as $$
begin
  return query
    insert into public.pocket_bot_devices as devices (license_key_hash, edition, platform, device_id_hash)
    values (p_license_key_hash, p_edition, p_platform, p_device_id_hash)
    on conflict (license_key_hash, platform) do update
      set last_seen_at = now()
      where devices.device_id_hash = excluded.device_id_hash
    returning true, devices.first_activated_at, devices.last_seen_at;

  if not found then
    return query select false, null::timestamptz, null::timestamptz;
  end if;
end;
$$;

revoke all on function public.claim_pocket_bot_device(text, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_pocket_bot_device(text, text, text, text) to service_role;
