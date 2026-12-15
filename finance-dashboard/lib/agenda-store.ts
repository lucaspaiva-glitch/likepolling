import "server-only";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/db/server";
import { seedAgenda, sortAgenda, type AgendaItem } from "@/lib/agenda";

const COLUMNS = "id, label, plan, who, approval, recurring, created_at, done_at";

interface AgendaRow {
  id: string;
  label: string;
  plan: string;
  who: string;
  approval: string | null;
  recurring: boolean;
  created_at: string;
  done_at: string | null;
}

export const toItem = (r: AgendaRow): AgendaItem => ({
  id: r.id,
  label: r.label,
  plan: r.plan,
  who: r.who,
  approval: r.approval,
  recurring: r.recurring,
  createdAt: r.created_at,
  doneAt: r.done_at,
});

export { COLUMNS as AGENDA_COLUMNS };

// Live agenda from Supabase; the built-in list until the agenda_items table is created.
export async function loadAgenda(): Promise<{ items: AgendaItem[]; live: boolean }> {
  if (isSupabaseConfigured()) {
    const { data, error } = await getServerSupabase().from("agenda_items").select(COLUMNS);
    if (!error && data) return { items: sortAgenda((data as AgendaRow[]).map(toItem)), live: true };
  }
  return { items: sortAgenda(seedAgenda), live: false };
}
