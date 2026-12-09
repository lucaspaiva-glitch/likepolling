alter table public.interest_daily drop constraint interest_daily_kind_check;
alter table public.interest_daily add constraint interest_daily_kind_check
  check (kind in ('visit', 'buy', 'preview', 'download', 'checkout'));
