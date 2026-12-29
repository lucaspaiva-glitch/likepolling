begin;

set local role anon;
do $$
begin
  begin
    perform public.submit_pocket_bot_issue_report('lucas', '0.1.0', 'android', 'en-US', 'other', '');
    raise exception 'Anonymous role unexpectedly submitted a report';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.pocket_bot_issue_reports;
    raise exception 'Anonymous role unexpectedly read reports';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

set local role service_role;
do $$
declare
  i integer;
begin
  for i in 1..20 loop
    if public.submit_pocket_bot_issue_report('lucas', '0.1.0', 'android', 'en-US', 'other', 'Test') is distinct from true then
      raise exception 'Submission % should be accepted', i;
    end if;
  end loop;
  if public.submit_pocket_bot_issue_report('lucas', '0.1.0', 'ios_pwa', 'pt-PT', 'other', '') is distinct from false then
    raise exception 'Submission 21 should be rate limited regardless of platform or language';
  end if;
  if public.submit_pocket_bot_issue_report('walt', '0.1.0', 'ios_pwa', 'pt-PT', 'other', '') is distinct from true then
    raise exception 'Each edition should have a separate quota';
  end if;
  if (select count(*) from public.pocket_bot_issue_reports) <> 21 then
    raise exception 'Only accepted reports should be saved';
  end if;
end;
$$;

rollback;
