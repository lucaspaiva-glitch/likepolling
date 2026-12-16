-- December 16, 2026 agenda cleanup: pause non-Pocket-Bot work for Dec 16-20,
-- restart the paused jobs on Monday, Dec 21, and archive finished setup work.

insert into public.agenda_items (label, plan, who, approval, recurring, created_at, done_at)
select
  'Dec 16–20: Like Polling + Pocket Bot focus',
  'Wednesday, Dec 16 through Sunday, Dec 20, pause the other agenda jobs and focus only on Like Polling + Pocket Bot.',
  'Walt and Arnold; Lucas decides priorities.',
  'Anything that spends money, goes live, or is posted publicly.',
  false,
  '2026-12-16T06:00:00Z',
  null
where not exists (
  select 1 from public.agenda_items where label = 'Dec 16–20: Like Polling + Pocket Bot focus'
);

update public.agenda_items
set
  label = 'From Dec 21: security and Shorts',
  plan = 'Restart Monday, Dec 21. Add security headers and rate limits, run one Devin Security scan, and prepare daily YouTube and TikTok Shorts. The free red-team test comes last.',
  created_at = '2026-12-16T06:01:00Z'
where label in ('Week 2, project 2 — security and Shorts', 'From Dec 21: security and Shorts');

update public.agenda_items
set
  label = 'Jan 1 and Jan 15: check paid reports',
  plan = 'Next checks: Friday, Jan 1 and Friday, Jan 15, 2027. Then keep checking every 1st and 15th: downloads, data freshness, and how well past projections matched actual results.'
where label in ('Every 1st and 15th, check paid reports', 'Jan 1 and Jan 15: check paid reports');

update public.agenda_items
set
  label = 'Jan–Apr 1: prepare the tax pack',
  plan = 'Ask for missing Merrill statements in January 2027 and tax forms in February–March 2027. Have the pack ready for Lucas by Thursday, April 1, 2027.'
where label in ('Every year, prepare the tax pack', 'Jan–Apr 1: prepare the tax pack');

update public.agenda_items
set
  label = 'Dec 21: weekly report restarts',
  plan = 'Next report: Monday, Dec 21, 2026, after Arnold’s 08:00 report. Then send Lucas the weekly update every Monday with one Vault improvement idea.'
where label in ('Every Monday, send the weekly report', 'Dec 21: weekly report restarts');

update public.agenda_items
set done_at = coalesce(done_at, '2026-12-13T12:00:00Z')
where label in ('Day 1, set up Walt', 'Week 1, project 1 — share bars');
