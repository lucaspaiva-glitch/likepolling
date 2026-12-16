export interface AgendaItem {
  id: string;
  label: string;
  plan: string;
  who: string;
  approval: string | null;
  recurring: boolean;
  createdAt: string;
  doneAt: string | null;
}

// Shown until the agenda_items table exists (supabase/migrations/0003_agenda.sql plus later migrations seed the same rows).
export const seedAgenda: AgendaItem[] = [
  {
    id: "seed-pocket-bot-windows",
    label: "Dec 16–20: Pocket Bot Windows prototype",
    plan: "Wednesday, Dec 16 through Sunday, Dec 20, focus on Like Polling + Pocket Bot. Test the glassy Death Star orb Prototype 3 on Lucas’s Windows laptop, polish voice, file drop and the 20 sections, and prepare the TikTok/YouTube demo.",
    who: "Walt coordinates; Alan tests on Windows; Arnold supports Like Polling; Lucas decides priorities.",
    approval: "Anything that spends money, goes live, is posted publicly, or changes Lucas’s files.",
    recurring: false,
    createdAt: "2026-12-16T06:00:00Z",
    doneAt: null,
  },
  {
    id: "seed-pocket-bot-android",
    label: "From Dec 21: Pocket Bot Android + €5 Gumroad prep",
    plan: "After the Windows prototype passes, build the Pocket Bot Android version and prepare the €5 Gumroad launch.",
    who: "Walt leads; Arnold prepares the sales and money side; Lucas tests and approves.",
    approval: "Pricing, the Gumroad listing, launch, public posts, and any spend.",
    recurring: false,
    createdAt: "2026-12-16T06:01:00Z",
    doneAt: null,
  },
  {
    id: "seed-resume-likepolling",
    label: "Dec 21: resume Like Polling jobs + CEO report",
    plan: "Monday, Dec 21, resume Arnold’s daily health/CFO check, two UX improvements per week, and Walt’s Monday CEO report with one Vault improvement idea.",
    who: "Walt reports and coordinates; Arnold runs the health, CFO and UX work.",
    approval: "Lucas decides Vault improvements, launches, posts, and spend.",
    recurring: true,
    createdAt: "2026-12-16T06:02:00Z",
    doneAt: null,
  },
  {
    id: "seed-paid-reports",
    label: "Jan 1 and Jan 15: check paid reports",
    plan: "Next checks: Friday, Jan 1 and Friday, Jan 15, 2027. Then keep checking every 1st and 15th: downloads, data freshness, and how well past projections matched actual results.",
    who: "Arnold checks; Walt reviews.",
    approval: "Any changes to paid reports.",
    recurring: true,
    createdAt: "2026-12-16T06:03:00Z",
    doneAt: null,
  },
  {
    id: "seed-tax-pack",
    label: "Jan–Apr 1: prepare the 2026 tax pack",
    plan: "Ask for missing Merrill statements in January 2027 and tax forms in February–March 2027. Have the 2026 Brazil tax pack ready for Lucas by Thursday, April 1, 2027.",
    who: "Arnold prepares it; Lucas provides documents and shares the pack. The accountant files.",
    approval: null,
    recurring: true,
    createdAt: "2026-12-16T06:04:00Z",
    doneAt: null,
  },
  {
    id: "seed-walt",
    label: "Day 1, set up Walt",
    plan: "Set up Walt as CEO and update Arnold’s and Alan’s Instructions.",
    who: "Walt",
    approval: "Walt’s name and icon, and the exact Instructions edits.",
    recurring: false,
    createdAt: "2026-12-11T12:00:00Z",
    doneAt: "2026-12-11T12:00:00Z",
  },
  {
    id: "seed-share-bars",
    label: "Week 1, project 1 — share bars",
    plan: "Replace the YouTube ticker with three share bars per country: music by genre, videos by category, and stocks by industry.",
    who: "Walt and Arnold",
    approval: "Up to three top stock indexes per country before building; phone and desktop screenshots before launch.",
    recurring: false,
    createdAt: "2026-12-11T12:01:00Z",
    doneAt: "2026-12-13T12:00:00Z",
  },
  {
    id: "seed-security-archive",
    label: "Week 2, project 2 — security and Shorts",
    plan: "Once the share bars are live, add security headers and rate limits, run one Devin Security scan, and prepare daily YouTube and TikTok Shorts. The free red-team test comes last.",
    who: "Walt leads; Lucas starts the free test.",
    approval: "Any spend, security fixes, and the screenshots or sample videos before launch or public posting.",
    recurring: false,
    createdAt: "2026-12-11T12:02:00Z",
    doneAt: "2026-12-16T09:20:00Z",
  },
  {
    id: "seed-paid-reports-archive",
    label: "Every 1st and 15th, check paid reports",
    plan: "Start on December 15, 2026. Check downloads and data freshness, and test how well past projections matched actual results.",
    who: "Arnold checks; Walt reviews.",
    approval: "Any changes to paid reports.",
    recurring: true,
    createdAt: "2026-12-11T12:03:00Z",
    doneAt: "2026-12-16T09:20:00Z",
  },
  {
    id: "seed-tax-pack-archive",
    label: "Every year, prepare the tax pack",
    plan: "Ask for missing Merrill statements in January and tax forms in February–March. Have the pack ready for Lucas by April 1.",
    who: "Arnold prepares it; Lucas provides documents and shares the pack. The accountant files.",
    approval: null,
    recurring: true,
    createdAt: "2026-12-11T12:04:00Z",
    doneAt: "2026-12-16T09:20:00Z",
  },
  {
    id: "seed-weekly-archive",
    label: "Every Monday, send the weekly report",
    plan: "After Arnold’s 08:00 report, send Lucas the weekly update with one Vault improvement idea.",
    who: "Walt reports; Arnold helps choose the Vault idea.",
    approval: "Lucas decides whether to go ahead with the proposal.",
    recurring: true,
    createdAt: "2026-12-11T12:05:00Z",
    doneAt: "2026-12-16T09:20:00Z",
  },
];

// Open jobs first (one-off before recurring, oldest first), then finished jobs, newest finished first.
export function sortAgenda(items: AgendaItem[]): AgendaItem[] {
  return [...items].sort((a, b) => {
    if (!!a.doneAt !== !!b.doneAt) return a.doneAt ? 1 : -1;
    if (a.doneAt && b.doneAt) return b.doneAt.localeCompare(a.doneAt);
    if (a.recurring !== b.recurring) return a.recurring ? 1 : -1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}
