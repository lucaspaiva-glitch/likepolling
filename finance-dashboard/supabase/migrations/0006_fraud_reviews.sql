begin;

create table if not exists public.fraud_reviews (
  kind text not null check (kind in ('mine', 'merchant')),
  review_key text not null check (length(btrim(review_key)) between 1 and 512),
  primary key (kind, review_key)
);

alter table public.fraud_reviews enable row level security;
revoke all on public.fraud_reviews from public, anon, authenticated;
grant select, insert, update, delete on public.fraud_reviews to service_role;

commit;
