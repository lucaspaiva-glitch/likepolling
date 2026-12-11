import type { Metadata } from "next";
import VaultNav from "@/components/VaultNav";
import { agenda } from "@/lib/agenda";

export const metadata: Metadata = { title: "Agenda | Vault" };

export default function AgendaPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-6">
      <VaultNav current="/agenda" />
      <header className="my-6 space-y-1">
        <p className="text-sm text-emerald-800">Like Polling</p>
        <h1 className="text-3xl font-semibold text-slate-900">Agenda</h1>
        <p className="text-base text-slate-600">What’s next, who’s doing it, and what Lucas needs to approve.</p>
      </header>
      <ol className="list-decimal space-y-4 pl-7 marker:text-emerald-700">
        {agenda.map(({ label, plan, who, approval }) => (
          <li key={label} className="rounded-xl border border-emerald-100 bg-white px-4 py-4 sm:px-5">
            <h2 className="text-base font-bold text-slate-900">{label}</h2>
            <p className="mt-1 leading-relaxed text-slate-700">{plan}</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">Who: {who}</p>
            {approval && (
              <p className="mt-2 rounded-md bg-sky-50 px-3 py-2 text-sm leading-relaxed text-sky-900">
                Needs Lucas’s approval: {approval}
              </p>
            )}
          </li>
        ))}
      </ol>
    </main>
  );
}
