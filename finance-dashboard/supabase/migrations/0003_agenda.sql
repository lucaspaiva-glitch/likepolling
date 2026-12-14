-- Company agenda: Walt and Arnold add a row when they create a job and set done_at when it is finished.
create table if not exists public.agenda_items (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  plan text not null,
  who text not null,
  approval text,
  recurring boolean not null default false,
  created_at timestamptz not null default now(),
  done_at timestamptz
);

alter table public.agenda_items enable row level security;
revoke all on public.agenda_items from anon, authenticated;
grant select, insert, update, delete on public.agenda_items to service_role;

-- Only one open job per label, so a finished job's label can be reused (e.g. the next weekly report).
create unique index if not exists agenda_items_open_label on public.agenda_items (label) where done_at is null;

do $$ begin
if not exists (select 1 from public.agenda_items) then
insert into public.agenda_items (label, plan, who, approval, recurring, created_at, done_at) values
  ('Day 1, set up Walt', 'Set up Walt as CEO and update Arnold’s and Alan’s Instructions.', 'Walt', 'Walt’s name and icon, and the exact Instructions edits.', false, '2026-12-11T12:00:00Z', '2026-12-11T12:00:00Z'),
  ('Week 1, project 1 — share bars', 'Replace the YouTube ticker with three share bars per country: music by genre, videos by category, and stocks by industry.', 'Walt and Arnold', 'Up to three top stock indexes per country before building; phone and desktop screenshots before launch.', false, '2026-12-11T12:01:00Z', '2026-12-13T12:00:00Z'),
  ('Week 2, project 2 — security and Shorts', 'Once the share bars are live, add security headers and rate limits, run one Devin Security scan, and prepare daily YouTube and TikTok Shorts. The free red-team test comes last.', 'Walt leads; Lucas starts the free test.', 'Any spend, security fixes, and the screenshots or sample videos before launch or public posting.', false, '2026-12-11T12:02:00Z', null),
  ('Every 1st and 15th, check paid reports', 'Start on December 15, 2026. Check downloads and data freshness, and test how well past projections matched actual results.', 'Arnold checks; Walt reviews.', 'Any changes to paid reports.', true, '2026-12-11T12:03:00Z', null),
  ('Every year, prepare the tax pack', 'Ask for missing Merrill statements in January and tax forms in February–March. Have the pack ready for Lucas by April 1.', 'Arnold prepares it; Lucas provides documents and shares the pack. The accountant files.', null, true, '2026-12-11T12:04:00Z', null),
  ('Every Monday, send the weekly report', 'After Arnold’s 08:00 report, send Lucas the weekly update with one Vault improvement idea.', 'Walt reports; Arnold helps choose the Vault idea.', 'Lucas decides whether to go ahead with the proposal.', true, '2026-12-11T12:05:00Z', null);
end if;
end $$;
