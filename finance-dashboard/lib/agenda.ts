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
    id: "seed-pocket-bot-focus",
    label: "Dec 16–20: Like Polling + Pocket Bot focus",
    plan: "Wednesday, Dec 16 through Sunday, Dec 20, pause the other agenda jobs and focus only on Like Polling + Pocket Bot.",
    who: "Walt and Arnold; Lucas decides priorities.",
    approval: "Anything that spends money, goes live, or is posted publicly.",
    recurring: false,
    createdAt: "2026-12-16T06:00:00Z",
    doneAt: null,
  },
  {
    id: "seed-security",
    label: "From Dec 21: security and Shorts",
    plan: "Restart Monday, Dec 21. Add security headers and rate limits, run one Devin Security scan, and prepare daily YouTube and TikTok Shorts. The free red-team test comes last.",
    who: "Walt leads; Lucas starts the free test.",
    approval: "Any spend, security fixes, and the screenshots or sample videos before launch or public posting.",
    recurring: false,
    createdAt: "2026-12-16T06:01:00Z",
    doneAt: null,
  },
  {
    id: "seed-paid-reports",
    label: "Jan 1 and Jan 15: check paid reports",
    plan: "Next checks: Friday, Jan 1 and Friday, Jan 15, 2027. Then keep checking every 1st and 15th: downloads, data freshness, and how well past projections matched actual results.",
    who: "Arnold checks; Walt reviews.",
    approval: "Any changes to paid reports.",
    recurring: true,
    createdAt: "2026-12-11T12:03:00Z",
    doneAt: null,
  },
  {
    id: "seed-tax-pack",
    label: "Jan–Apr 1: prepare the tax pack",
    plan: "Ask for missing Merrill statements in January 2027 and tax forms in February–March 2027. Have the pack ready for Lucas by Thursday, April 1, 2027.",
    who: "Arnold prepares it; Lucas provides documents and shares the pack. The accountant files.",
    approval: null,
    recurring: true,
    createdAt: "2026-12-11T12:04:00Z",
    doneAt: null,
  },
  {
    id: "seed-weekly",
    label: "Dec 21: weekly report restarts",
    plan: "Next report: Monday, Dec 21, 2026, after Arnold’s 08:00 report. Then send Lucas the weekly update every Monday with one Vault improvement idea.",
    who: "Walt reports; Arnold helps choose the Vault idea.",
    approval: "Lucas decides whether to go ahead with the proposal.",
    recurring: true,
    createdAt: "2026-12-11T12:05:00Z",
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
    doneAt: "2026-12-11T16:57:00Z",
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
