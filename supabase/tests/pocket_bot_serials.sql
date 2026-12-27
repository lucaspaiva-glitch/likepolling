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
  if result.claimed is distinct from true or result.copy_number is distinct from 1 then
    raise exception 'Alan did not start at #0001';
  end if;
end;
$$;

rollback;
