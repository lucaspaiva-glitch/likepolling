begin;

create table public.pocket_bot_issue_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  bot_edition text not null check (bot_edition in ('lucas', 'walt', 'arnold', 'alan', 'carlos')),
  app_version text not null check (char_length(app_version) <= 64 and app_version ~ '^[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.-]+){0,2}$'),
  platform text not null check (platform in ('windows', 'macos', 'linux', 'android', 'ios_pwa', 'web')),
  locale text not null check (locale in ('en-US', 'en-GB', 'pt-BR', 'pt-PT', 'es-ES', 'fr', 'de', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja')),
  category text not null check (category in ('confusing', 'broken_button', 'wrong_language', 'too_slow', 'other')),
  note text not null default '' check (char_length(note) <= 500 and note !~ '[[:cntrl:]]')
);

create index pocket_bot_issue_reports_edition_time_idx
  on public.pocket_bot_issue_reports (bot_edition, created_at desc);

alter table public.pocket_bot_issue_reports enable row level security;
revoke all on public.pocket_bot_issue_reports from public, anon, authenticated;
grant select, insert on public.pocket_bot_issue_reports to service_role;

create function public.submit_pocket_bot_issue_report(
  p_bot_edition text, p_app_version text, p_platform text,
  p_locale text, p_category text, p_note text
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  submitted_at timestamptz;
begin
  -- Serialize each edition's quota across serverless instances without storing client identifiers.
  perform pg_catalog.pg_advisory_xact_lock(39452, pg_catalog.hashtext(p_bot_edition));
  submitted_at := pg_catalog.clock_timestamp();
  if (
    select count(*) from (
      select 1 from public.pocket_bot_issue_reports
      where bot_edition = p_bot_edition and created_at > submitted_at - interval '1 minute'
      limit 20
    ) as recent
  ) >= 20 then
    return false;
  end if;

  insert into public.pocket_bot_issue_reports (created_at, bot_edition, app_version, platform, locale, category, note)
    values (submitted_at, p_bot_edition, p_app_version, p_platform, p_locale, p_category, p_note);
  return true;
end;
$$;

revoke all on function public.submit_pocket_bot_issue_report(text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_pocket_bot_issue_report(text, text, text, text, text, text)
  to service_role;

commit;
