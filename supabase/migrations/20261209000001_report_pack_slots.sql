create table public.report_pack_slots (
  license_digest text not null check (license_digest ~ '^[a-f0-9]{64}$'),
  slot smallint not null check (slot between 1 and 3),
  report_type text not null check (report_type in ('country', 'artist', 'company')),
  selection jsonb not null,
  primary key (license_digest, slot)
);

alter table public.report_pack_slots enable row level security;
revoke all on public.report_pack_slots from anon, authenticated, public;
grant select, insert on public.report_pack_slots to service_role;
