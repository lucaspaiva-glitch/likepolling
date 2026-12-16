import type { Metadata } from "next";
import VaultNav from "@/components/VaultNav";
import { loadAgenda } from "@/lib/agenda-store";
import type { AgendaItem } from "@/lib/agenda";

export const metadata: Metadata = { title: "Agenda | Vault" };
export const dynamic = "force-dynamic";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Europe/Lisbon" });

function AgendaCard({ item }: { item: AgendaItem }) {
  const { id, label, plan, who, approval, recurring, doneAt } = item;
  return (
    <li
      key={id}
      className={`rounded-xl border px-4 py-4 sm:px-5 ${doneAt ? "border-slate-200 bg-slate-50" : "border-emerald-100 bg-white"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h2 className={`text-base font-bold ${doneAt ? "text-slate-500 line-through decoration-slate-400" : "text-slate-900"}`}>
          {label}
        </h2>
        {doneAt ? (
          <span className="whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
            Done {day(doneAt)}
          </span>
        ) : recurring ? (
          <span className="whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">Repeats</span>
        ) : null}
      </div>
      <p className={`mt-1 leading-relaxed ${doneAt ? "text-slate-500 line-through decoration-slate-300" : "text-slate-700"}`}>{plan}</p>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">Who: {who}</p>
      {approval && !doneAt && (
        <p className="mt-2 rounded-md bg-sky-50 px-3 py-2 text-sm leading-relaxed text-sky-900">
          Needs Lucas’s approval: {approval}
        </p>
      )}
    </li>
  );
}

export default async function AgendaPage() {
  const { items } = await loadAgenda();
  const openItems = items.filter((i) => !i.doneAt);
  const doneItems = items.filter((i) => i.doneAt);

  return (
    <main className="mx-auto max-w-3xl px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-6">
      <VaultNav current="/agenda" />
      <header className="my-6 space-y-1">
        <p className="text-sm text-emerald-800">Like Polling</p>
        <h1 className="text-3xl font-semibold text-slate-900">Agenda</h1>
        <p className="text-base text-slate-600">What’s next, who’s doing it, and what Lucas needs to approve.</p>
        <p className="text-sm text-slate-500">
          {openItems.length} open · finished jobs are tucked into the archive below.
        </p>
      </header>
      <ol className="space-y-4">
        {openItems.map((item) => (
          <AgendaCard key={item.id} item={item} />
        ))}
      </ol>
      {doneItems.length > 0 && (
        <details className="mt-8 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-600">Archive · {doneItems.length} finished</summary>
          <ol className="mt-4 space-y-4">
            {doneItems.map((item) => (
              <AgendaCard key={item.id} item={item} />
            ))}
          </ol>
        </details>
      )}
    </main>
  );
}
