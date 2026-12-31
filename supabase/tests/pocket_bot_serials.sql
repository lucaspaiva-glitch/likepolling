begin;
set local role service_role;

do $$
declare
  result record;
  platform text;
begin
  foreach platform in array array['windows', 'macos', 'android', 'ios_pwa', 'windows'] loop
    select * into strict result from public.claim_pocket_bot_device('buyer-one', 'walt', platform, 'device-' || platform);
    if result.claimed is distinct from true or result.copy_number is distinct from 1 then
      raise exception 'Buyer did not retain Walt #0001 on %', platform;
    end if;
  end loop;

  select * into strict result from public.claim_pocket_bot_device('buyer-one', 'walt', 'windows', 'different-device');
  if result.claimed is distinct from false or result.copy_number is not null then
    raise exception 'Device limit unexpectedly returned an activation or serial';
  end if;

  select * into strict result from public.claim_pocket_bot_device('buyer-two', 'walt', 'windows', 'device-windows');
  if result.claimed is distinct from true or result.copy_number is distinct from 2 then
    raise exception 'Next Walt buyer did not receive #0002';
  end if;

  select * into strict result from public.claim_pocket_bot_device('buyer-two', 'alan', 'android', 'device-android');
  if result.claimed is distinct from false then
    raise exception 'An already verified key claimed another edition';
  end if;

  select * into strict result from public.claim_pocket_bot_device('buyer-three', 'alan', 'android', 'device-android');
  if result.claimed is distinct from true or result.copy_number is distinct from 1 then
    raise exception 'Alan did not start at #0001';
  end if;
end;
$$;

insert into public.pocket_bot_edition_bindings (license_key_hash, edition) values
  ('historical-wrong', 'carlos'), ('historical-mixed', null);
insert into public.pocket_bot_devices (license_key_hash, edition, platform, device_id_hash) values
  ('historical-wrong', 'carlos', 'windows', 'old-windows'),
  ('historical-mixed', 'carlos', 'windows', 'old-windows'),
  ('historical-mixed', 'alan', 'android', 'old-android'),
  ('historical-no-binding', 'alan', 'windows', 'old-windows');

do $$
declare
  result record;
  buyer text;
begin
  foreach buyer in array array['historical-wrong', 'historical-mixed', 'historical-no-binding'] loop
    select * into strict result from public.claim_pocket_bot_device(buyer, 'arnold', 'ios_pwa', 'new-iphone');
    if result.claimed is distinct from true or result.copy_number is null then
      raise exception 'Verified Arnold purchase did not reconcile %', buyer;
    end if;
    if not exists (select 1 from public.pocket_bot_edition_bindings
                   where license_key_hash = buyer and edition = 'arnold' and edition_verified)
       or exists (select 1 from public.pocket_bot_devices where license_key_hash = buyer and edition <> 'arnold') then
      raise exception 'Binding and device metadata did not reconcile for %', buyer;
    end if;
    select * into strict result from public.claim_pocket_bot_device(buyer, 'arnold', 'windows', 'replacement');
    if result.claimed is distinct from false then
      raise exception 'Reconciliation transferred an occupied platform for %', buyer;
    end if;
    select * into strict result from public.claim_pocket_bot_device(buyer, 'arnold', 'windows', 'old-windows');
    if result.claimed is distinct from true then
      raise exception 'Reconciliation locked out the original device for %', buyer;
    end if;
    select * into strict result from public.claim_pocket_bot_device(buyer, 'carlos', 'macos', 'other-edition');
    if result.claimed is distinct from false then
      raise exception 'Verified binding was overwritten for %', buyer;
    end if;
  end loop;
end;
$$;

rollback;
