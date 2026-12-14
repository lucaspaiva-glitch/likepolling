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

// Shown until the agenda_items table exists (supabase/migrations/0003_agenda.sql seeds the same rows).
export const seedAgenda: AgendaItem[] = [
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
  {
    id: "seed-security",
    label: "Week 2, project 2 — security and Shorts",
    plan: "Once the share bars are live, add security headers and rate limits, run one Devin Security scan, and prepare daily YouTube and TikTok Shorts. The free red-team test comes last.",
    who: "Walt leads; Lucas starts the free test.",
    approval: "Any spend, security fixes, and the screenshots or sample videos before launch or public posting.",
    recurring: false,
    createdAt: "2026-12-11T12:02:00Z",
    doneAt: null,
  },
  {
    id: "seed-paid-reports",
    label: "Every 1st and 15th, check paid reports",
    plan: "Start on December 15, 2026. Check downloads and data freshness, and test how well past projections matched actual results.",
    who: "Arnold checks; Walt reviews.",
    approval: "Any changes to paid reports.",
    recurring: true,
    createdAt: "2026-12-11T12:03:00Z",
    doneAt: null,
  },
  {
    id: "seed-tax-pack",
    label: "Every year, prepare the tax pack",
    plan: "Ask for missing Merrill statements in January and tax forms in February–March. Have the pack ready for Lucas by April 1.",
    who: "Arnold prepares it; Lucas provides documents and shares the pack. The accountant files.",
    approval: null,
    recurring: true,
    createdAt: "2026-12-11T12:04:00Z",
    doneAt: null,
  },
  {
    id: "seed-weekly",
    label: "Every Monday, send the weekly report",
    plan: "After Arnold’s 08:00 report, send Lucas the weekly update with one Vault improvement idea.",
    who: "Walt reports; Arnold helps choose the Vault idea.",
    approval: "Lucas decides whether to go ahead with the proposal.",
    recurring: true,
    createdAt: "2026-12-11T12:05:00Z",
    doneAt: null,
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
