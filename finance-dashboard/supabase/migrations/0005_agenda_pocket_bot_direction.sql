-- December 16, 2026 direction change: Pocket Bot Windows prototype first,
-- then Android + Gumroad preparation; paused Like Polling jobs resume Dec 21.
-- The live rows were applied directly on Dec 16; this migration makes fresh or
-- earlier environments converge to the same agenda. done_at is the archive mechanism.

update public.agenda_items
set done_at = coalesce(done_at, '2026-12-16T09:20:00Z')
where label in (
  'Day 1, set up Walt',
  'Week 1, project 1 — share bars',
  'Week 2, project 2 — security and Shorts',
  'Every 1st and 15th, check paid reports',
  'Every year, prepare the tax pack',
  'Jan–Apr 1: prepare the tax pack',
  'Every Monday, send the weekly report',
  'Dec 16–20: Like Polling + Pocket Bot focus',
  'From Dec 21: security and Shorts',
  'Dec 21: weekly report restarts'
);

insert into public.agenda_items (label, plan, who, approval, recurring, created_at, done_at)
select *
from (
  values
    (
      'Dec 16–20: Pocket Bot Windows prototype',
      'Wednesday, Dec 16 through Sunday, Dec 20, focus on Like Polling + Pocket Bot. Test the glassy Death Star orb Prototype 3 on Lucas’s Windows laptop, polish voice, file drop and the 20 sections, and prepare the TikTok/YouTube demo.',
      'Walt coordinates; Alan tests on Windows; Arnold supports Like Polling; Lucas decides priorities.',
      'Anything that spends money, goes live, is posted publicly, or changes Lucas’s files.',
      false,
      '2026-12-16T06:00:00Z'::timestamptz,
      null::timestamptz
    ),
    (
      'From Dec 21: Pocket Bot Android + €5 Gumroad prep',
      'After the Windows prototype passes, build the Pocket Bot Android version and prepare the €5 Gumroad launch.',
      'Walt leads; Arnold prepares the sales and money side; Lucas tests and approves.',
      'Pricing, the Gumroad listing, launch, public posts, and any spend.',
      false,
      '2026-12-16T06:01:00Z'::timestamptz,
      null::timestamptz
    ),
    (
      'Dec 21: resume Like Polling jobs + CEO report',
      'Monday, Dec 21, resume Arnold’s daily health/CFO check, two UX improvements per week, and Walt’s Monday CEO report with one Vault improvement idea.',
      'Walt reports and coordinates; Arnold runs the health, CFO and UX work.',
      'Lucas decides Vault improvements, launches, posts, and spend.',
      true,
      '2026-12-16T06:02:00Z'::timestamptz,
      null::timestamptz
    ),
    (
      'Jan 1 and Jan 15: check paid reports',
      'Next checks: Friday, Jan 1 and Friday, Jan 15, 2027. Then keep checking every 1st and 15th: downloads, data freshness, and how well past projections matched actual results.',
      'Arnold checks; Walt reviews.',
      'Any changes to paid reports.',
      true,
      '2026-12-16T06:03:00Z'::timestamptz,
      null::timestamptz
    ),
    (
      'Jan–Apr 1: prepare the 2026 tax pack',
      'Ask for missing Merrill statements in January 2027 and tax forms in February–March 2027. Have the 2026 Brazil tax pack ready for Lucas by Thursday, April 1, 2027.',
      'Arnold prepares it; Lucas provides documents and shares the pack. The accountant files.',
      null,
      true,
      '2026-12-16T06:04:00Z'::timestamptz,
      null::timestamptz
    )
) as items(label, plan, who, approval, recurring, created_at, done_at)
where not exists (
  select 1 from public.agenda_items
  where agenda_items.label = items.label
    and agenda_items.done_at is null
)
and (
  items.recurring
  or not exists (
    select 1 from public.agenda_items
    where agenda_items.label = items.label
  )
);

-- If an earlier migration had already renamed an open recurring row to one of
-- these labels, bring that row to the same canonical wording instead of duplicating it.
update public.agenda_items
set
  plan = 'Wednesday, Dec 16 through Sunday, Dec 20, focus on Like Polling + Pocket Bot. Test the glassy Death Star orb Prototype 3 on Lucas’s Windows laptop, polish voice, file drop and the 20 sections, and prepare the TikTok/YouTube demo.',
  who = 'Walt coordinates; Alan tests on Windows; Arnold supports Like Polling; Lucas decides priorities.',
  approval = 'Anything that spends money, goes live, is posted publicly, or changes Lucas’s files.',
  recurring = false,
  created_at = '2026-12-16T06:00:00Z'
where label = 'Dec 16–20: Pocket Bot Windows prototype'
  and done_at is null;

update public.agenda_items
set
  plan = 'After the Windows prototype passes, build the Pocket Bot Android version and prepare the €5 Gumroad launch.',
  who = 'Walt leads; Arnold prepares the sales and money side; Lucas tests and approves.',
  approval = 'Pricing, the Gumroad listing, launch, public posts, and any spend.',
  recurring = false,
  created_at = '2026-12-16T06:01:00Z'
where label = 'From Dec 21: Pocket Bot Android + €5 Gumroad prep'
  and done_at is null;

update public.agenda_items
set
  plan = 'Monday, Dec 21, resume Arnold’s daily health/CFO check, two UX improvements per week, and Walt’s Monday CEO report with one Vault improvement idea.',
  who = 'Walt reports and coordinates; Arnold runs the health, CFO and UX work.',
  approval = 'Lucas decides Vault improvements, launches, posts, and spend.',
  recurring = true,
  created_at = '2026-12-16T06:02:00Z'
where label = 'Dec 21: resume Like Polling jobs + CEO report'
  and done_at is null;

update public.agenda_items
set
  plan = 'Next checks: Friday, Jan 1 and Friday, Jan 15, 2027. Then keep checking every 1st and 15th: downloads, data freshness, and how well past projections matched actual results.',
  who = 'Arnold checks; Walt reviews.',
  approval = 'Any changes to paid reports.',
  recurring = true,
  created_at = '2026-12-16T06:03:00Z'
where label = 'Jan 1 and Jan 15: check paid reports'
  and done_at is null;

update public.agenda_items
set
  plan = 'Ask for missing Merrill statements in January 2027 and tax forms in February–March 2027. Have the 2026 Brazil tax pack ready for Lucas by Thursday, April 1, 2027.',
  who = 'Arnold prepares it; Lucas provides documents and shares the pack. The accountant files.',
  approval = null,
  recurring = true,
  created_at = '2026-12-16T06:04:00Z'
where label = 'Jan–Apr 1: prepare the 2026 tax pack'
  and done_at is null;
