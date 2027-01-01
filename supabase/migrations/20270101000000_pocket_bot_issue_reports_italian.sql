alter table public.pocket_bot_issue_reports
  drop constraint pocket_bot_issue_reports_locale_check,
  add constraint pocket_bot_issue_reports_locale_check
    check (locale in ('en-US', 'en-GB', 'pt-BR', 'pt-PT', 'es-ES', 'fr', 'de', 'it', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja'));
