begin;

lock table public.pocket_bot_devices in share row exclusive mode;

create table if not exists public.pocket_bot_serial_counters (
  edition text primary key check (edition in ('lucas', 'walt', 'arnold', 'alan', 'carlos')),
  last_copy_number integer not null default 0 check (last_copy_number >= 0)
);

create table if not exists public.pocket_bot_licenses (
  edition text not null references public.pocket_bot_serial_counters (edition),
  license_key_hash text not null,
  copy_number integer not null check (copy_number > 0),
  first_activated_at timestamptz not null,
  primary key (edition, license_key_hash),
  unique (edition, copy_number)
);

alter table public.pocket_bot_serial_counters enable row level security;
alter table public.pocket_bot_licenses enable row level security;
revoke all on public.pocket_bot_serial_counters, public.pocket_bot_licenses from public, anon, authenticated;
grant select, update on public.pocket_bot_serial_counters to service_role;
grant select, insert on public.pocket_bot_licenses to service_role;

insert into public.pocket_bot_serial_counters (edition)
values ('lucas'), ('walt'), ('arnold'), ('alan'), ('carlos')
on conflict (edition) do nothing;

with missing as (
  select devices.edition, devices.license_key_hash, min(devices.first_activated_at) as first_activated_at
  from public.pocket_bot_devices as devices
  where not exists (
    select 1 from public.pocket_bot_licenses as licenses
    where licenses.edition = devices.edition and licenses.license_key_hash = devices.license_key_hash
  )
  group by devices.edition, devices.license_key_hash
)
insert into public.pocket_bot_licenses (edition, license_key_hash, copy_number, first_activated_at)
select missing.edition, license_key_hash,
  counters.last_copy_number + row_number() over (
    partition by missing.edition order by first_activated_at, license_key_hash
  ),
  first_activated_at
from missing join public.pocket_bot_serial_counters as counters using (edition);

update public.pocket_bot_serial_counters as counters
set last_copy_number = totals.last_copy_number
from (select edition, max(copy_number) as last_copy_number from public.pocket_bot_licenses group by edition) as totals
where counters.edition = totals.edition and counters.last_copy_number < totals.last_copy_number;

drop function if exists public.claim_pocket_bot_device(text, text, text, text);
create function public.claim_pocket_bot_device(
  p_license_key_hash text, p_edition text, p_platform text, p_device_id_hash text
) returns table (claimed boolean, first_activated_at timestamptz, last_seen_at timestamptz, copy_number integer)
language plpgsql
set search_path = ''
as $$
begin
  insert into public.pocket_bot_devices as devices (license_key_hash, edition, platform, device_id_hash)
  values (p_license_key_hash, p_edition, p_platform, p_device_id_hash)
  on conflict (license_key_hash, platform) do update
    set last_seen_at = now()
    where devices.device_id_hash = excluded.device_id_hash
  returning devices.first_activated_at, devices.last_seen_at into first_activated_at, last_seen_at;

  if not found then
    return query select false, null::timestamptz, null::timestamptz, null::integer;
    return;
  end if;

  select licenses.copy_number into copy_number
  from public.pocket_bot_licenses as licenses
  where licenses.edition = p_edition and licenses.license_key_hash = p_license_key_hash;

  if not found then
    perform 1 from public.pocket_bot_serial_counters as counters
    where counters.edition = p_edition for update;

    select licenses.copy_number into copy_number
    from public.pocket_bot_licenses as licenses
    where licenses.edition = p_edition and licenses.license_key_hash = p_license_key_hash;

    if not found then
      update public.pocket_bot_serial_counters as counters
      set last_copy_number = counters.last_copy_number + 1
      where counters.edition = p_edition
      returning counters.last_copy_number into copy_number;

      insert into public.pocket_bot_licenses (edition, license_key_hash, copy_number, first_activated_at)
      values (p_edition, p_license_key_hash, copy_number, first_activated_at);
    end if;
  end if;

  claimed := true;
  return next;
end;
$$;

revoke all on function public.claim_pocket_bot_device(text, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_pocket_bot_device(text, text, text, text) to service_role;

commit;
