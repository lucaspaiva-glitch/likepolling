begin;

lock table public.pocket_bot_devices in share row exclusive mode;

create table public.pocket_bot_edition_bindings (
  license_key_hash text primary key,
  edition text check (edition in ('carlos', 'arnold', 'alan')),
  edition_verified boolean not null default false
);
alter table public.pocket_bot_edition_bindings enable row level security;
revoke all on public.pocket_bot_edition_bindings from public, anon, authenticated;
grant select, insert, update on public.pocket_bot_edition_bindings to service_role;

update public.pocket_bot_devices
set edition = case edition when 'lucas' then 'carlos' when 'walt' then 'arnold' end
where edition in ('lucas', 'walt');

insert into public.pocket_bot_edition_bindings (license_key_hash, edition)
select license_key_hash, case when count(distinct edition) = 1 then min(edition) end
from public.pocket_bot_devices group by license_key_hash;

alter table public.pocket_bot_licenses drop constraint pocket_bot_licenses_edition_fkey;
delete from public.pocket_bot_serial_counters where edition in ('lucas', 'walt');
alter table public.pocket_bot_licenses add constraint pocket_bot_licenses_edition_fkey
  foreign key (edition) references public.pocket_bot_serial_counters (edition) not valid;

create or replace function public.claim_pocket_bot_device(
  p_license_key_hash text, p_edition text, p_platform text, p_device_id_hash text
) returns table (claimed boolean, first_activated_at timestamptz, last_seen_at timestamptz, copy_number integer)
language plpgsql
set search_path = ''
as $$
declare
  bound_edition text;
begin
  p_edition := case p_edition when 'lucas' then 'carlos' when 'walt' then 'arnold' else p_edition end;
  insert into public.pocket_bot_edition_bindings as binding (license_key_hash, edition, edition_verified)
  values (p_license_key_hash, p_edition, true)
  on conflict (license_key_hash) do update
    set edition = excluded.edition, edition_verified = true
    where not binding.edition_verified or binding.edition is null
  returning binding.edition into bound_edition;

  if found then
    update public.pocket_bot_devices as devices
    set edition = p_edition
    where devices.license_key_hash = p_license_key_hash and devices.edition <> p_edition;
  else
    select binding.edition into bound_edition
    from public.pocket_bot_edition_bindings as binding
    where binding.license_key_hash = p_license_key_hash;

    if bound_edition is distinct from p_edition then
      return query select false, null::timestamptz, null::timestamptz, null::integer;
      return;
    end if;
  end if;

  insert into public.pocket_bot_devices as devices (license_key_hash, edition, platform, device_id_hash)
  values (p_license_key_hash, p_edition, p_platform, p_device_id_hash)
  on conflict (license_key_hash, platform) do update
    set last_seen_at = now()
    where devices.device_id_hash = excluded.device_id_hash
      and devices.edition = excluded.edition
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

commit;
