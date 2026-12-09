alter table public.interest_daily drop constraint interest_daily_item_check;
alter table public.interest_daily add constraint interest_daily_item_check
  check (item ~ '^[a-z]{2,12}$' or item in ('report-pack', 'country-csv', 'brand-csv', 'dataset-pack'));
