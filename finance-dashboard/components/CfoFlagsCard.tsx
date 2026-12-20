"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CfoFlag, CfoFlagReport, FlagTransaction } from "@/lib/cfo-flags";
import { fmtDate, fmtUsd2 } from "@/lib/format";

const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const merchant = (charge: FlagTransaction) => charge.payee?.trim() || charge.vendor || "Unknown merchant";
const chargeText = (charge: FlagTransaction) => [fmtUsd2(charge.spend), fmtDate(charge.date), charge.accountName].filter(Boolean).join(" · ");
const button = "min-h-[44px] rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";

type Reason = CfoFlag["charges"][number]["reasons"][number];
const reasonOrder: Reason["kind"][] = ["canceled", "burst", "repeat", "large", "new", "median"];

function alertReasons({ charges }: CfoFlag) {
  const reasons = charges.flatMap(({ reasons }) => reasons);
  return reasonOrder.flatMap((kind) => {
    const match = reasons.find((reason) => kind === "new" && reason.kind === "new" && reason.probe)
      ?? reasons.find((reason) => reason.kind === kind);
    return match ? [match] : [];
  });
}

function reasonText(reason: Reason) {
  switch (reason.kind) {
    case "canceled": return `${reason.vendor} charged after cancellation on ${fmtDate(reason.since)}`;
    case "repeat": return `${reason.count} matching charges close together`;
    case "burst": return `${reason.count} charges in one day`;
    case "new": {
      const history = reason.fullHistory ? "No charge in the prior 6 months" : "No earlier charge in available history";
      return reason.probe ? `Possible card test — ${history.toLowerCase()}` : history;
    }
    case "large": return "Single charge over $300";
    case "median": return `Much higher than usual (typically ${fmtUsd2(reason.amount)})`;
  }
}

function Health({ health }: { health: NonNullable<CfoFlagReport["health"]> }) {
  const bank = health.bofaDays === null ? "BofA sync unavailable"
    : health.bofaDays > 3 ? `BofA sync overdue (${Math.floor(health.bofaDays)}d ago)`
    : "BofA sync up to date";
  const gemini = health.geminiOut ? "Gemini out of credit"
    : health.geminiEur === null ? "Gemini credit unavailable"
    : health.geminiEur < 5 ? `Gemini credit low (${euro.format(health.geminiEur)})`
    : "Gemini credit OK";
  return <p className="mt-2 text-xs text-slate-600">Radar health: {bank} · {gemini}</p>;
}

type Action = ({ kind: "mine" | "merchant" } & ({ id: string } | { undo: true; key: string }))
  | { kind: "mine"; ids: string[] } | { kind: "mine"; undo: true; keys: string[] };

export default function CfoFlagsCard({ report, monthLabel }: { report: CfoFlagReport | null; monthLabel: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [undoKeys, setUndoKeys] = useState<string[]>([]);
  const busy = saving || refreshing;
  const flags = report?.flags ?? [];
  const cleared = report?.cleared;
  const clearedCount = (cleared?.mine.length ?? 0) + (cleared?.merchants.length ?? 0);

  async function review(action: Action) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/fraud-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      if (!res.ok) {
        const result = await res.json().catch(() => null);
        setError(result?.error ?? "Could not save the review. Try again.");
        return;
      }
      if ("ids" in action) {
        const { keys } = await res.json() as { keys: string[] };
        if (keys.length) setUndoKeys(keys);
        setNotice(keys.length ? "" : "These charges were already marked as yours.");
      } else if ("undo" in action) {
        if ("keys" in action) setUndoKeys([]);
        else if (action.kind === "mine") setUndoKeys((keys) => keys.filter((key) => key !== action.key));
        setNotice("Review undone.");
      } else {
        setNotice(action.kind === "mine" ? "Charge marked as yours." : "Merchant trusted.");
      }
      startTransition(() => router.refresh());
    } catch {
      setError("Could not reach Vault. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="cfo-flags-title" className="rounded-tremor-default bg-white p-3 shadow-tremor-card ring-1 ring-tremor-ring">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="cfo-flags-title" className="text-sm font-semibold text-tremor-content-strong">Card fraud radar</h2>
        {flags.length > 0 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">{flags.length} to review</span>}
      </div>
      <p className="mt-0.5 text-xs text-slate-600">Pending and posted card charges for {monthLabel}.</p>
      {report?.health && <Health health={report.health} />}
      <p role="status" className="sr-only">{notice}</p>
      {error && <p role="alert" className="mt-2 text-xs text-rose-800">{error}</p>}
      {undoKeys.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-700">
          <p role="status">{undoKeys.length} {undoKeys.length === 1 ? "charge" : "charges"} marked as yours.</p>
          <button type="button" className={button} disabled={busy}
            onClick={() => review({ kind: "mine", undo: true, keys: undoKeys })}>Undo</button>
        </div>
      )}
      {!report?.cardsAvailable && <p className="mt-2 text-xs text-slate-700">Card data is unavailable.</p>}
      {report && !report.reviewsAvailable && <p className="mt-2 text-xs text-slate-700">Saved reviews are unavailable. Try again later.</p>}
      {report?.cardsAvailable && report.reviewsAvailable && flags.length === 0 && (
        <div className="mt-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
          <p className="text-sm font-semibold">All clear</p>
          <p className="text-xs">No unreviewed flags for this month.</p>
        </div>
      )}
      {flags.length > 0 && (
        <>
          {report?.reviewsAvailable && (
            <button type="button" className={`mt-2 ${button}`} disabled={busy}
              onClick={() => review({ kind: "mine", ids: flags.flatMap(({ charges }) => charges.map(({ charge }) => charge.id)) })}>
              Mark all as mine
            </button>
          )}
          <ul className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {flags.map((flag) => {
              const { merchant: name, charges, severity } = flag;
              const { charge } = charges[0];
              const grouped = charges.length > 1;
              const total = grouped ? charges.reduce((sum, entry) => sum + Math.round(entry.charge.spend * 100), 0) / 100 : charge.spend;
              const reasons = alertReasons(flag).filter((reason) => reason.kind !== "burst" || reason.count !== charges.length);
              return (
                <li key={charge.id} className="min-w-0 break-words rounded border border-slate-200 p-2.5 text-slate-800">
                  <p className={`text-xs font-semibold ${severity === "high" ? "text-rose-800" : "text-amber-800"}`}>
                    {severity === "high" ? "Check first" : "Take a look"}{!grouped && charge.pending ? " · Pending" : ""}
                  </p>
                  <p className="mt-1 text-sm font-semibold">{name}</p>
                  <p className="text-xs">{grouped ? `${charges.length} charges · ${fmtUsd2(total)} total · ${fmtDate(charge.date)}` : chargeText(charge)}</p>
                  {reasons.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-xs">
                      {reasons.map((reason) => <li key={reason.kind}>{reasonText(reason)}</li>)}
                    </ul>
                  )}
                  {grouped && (
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer font-medium">See charges</summary>
                      <ul className="mt-1 divide-y divide-slate-200">
                        {charges.map(({ charge, reasons }) => (
                          <li key={charge.id} className="py-1">
                            <p>{chargeText(charge)}{charge.pending ? " · Pending" : ""}</p>
                            {merchant(charge) !== name && <p>{merchant(charge)}</p>}
                            <ul className="mt-1 space-y-0.5">
                              {reasons.map((reason) => <li key={reason.kind}>{reasonText(reason)}</li>)}
                            </ul>
                            {report?.reviewsAvailable && (
                              <div className="mt-1 flex flex-wrap gap-2">
                                <button type="button" className={button} disabled={busy}
                                  onClick={() => review({ kind: "mine", id: charge.id })}>Mine</button>
                                {!!charge.payee?.trim() && (
                                  <button type="button" className={button} disabled={busy}
                                    title="Always trust this exact merchant name"
                                    onClick={() => review({ kind: "merchant", id: charge.id })}>Trust merchant</button>
                                )}
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {report?.reviewsAvailable && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={button} disabled={busy} onClick={() => review(grouped
                        ? { kind: "mine", ids: charges.map(({ charge }) => charge.id) }
                        : { kind: "mine", id: charge.id })}>{grouped ? "These are mine" : "Mine"}</button>
                      {!grouped && !!charge.payee?.trim() && (
                        <button type="button" className={button} disabled={busy}
                          title="Always trust this exact merchant name"
                          onClick={() => review({ kind: "merchant", id: charge.id })}>Trust merchant</button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {cleared && clearedCount > 0 && (
        <details className="mt-2 rounded border border-slate-200 px-2.5 text-xs text-slate-700">
          <summary className="cursor-pointer py-2 font-semibold">Cleared ({clearedCount})</summary>
          <ul className="divide-y divide-slate-200">
            {cleared.mine.map((charge) => (
              <li key={charge.id} className="flex items-center justify-between gap-2 py-1">
                <div className="min-w-0 break-words">
                  <p className="font-medium">{merchant(charge)} · Mine</p>
                  <p>{chargeText(charge)}{charge.pending ? " · Pending" : ""}</p>
                </div>
                <button type="button" className={button} disabled={busy} aria-label={`Undo Mine for ${merchant(charge)}, ${chargeText(charge)}`}
                  onClick={() => review({ kind: "mine", undo: true, key: charge.reviewKey })}>Undo</button>
              </li>
            ))}
            {cleared.merchants.map((name) => (
              <li key={name} className="flex items-center justify-between gap-2 py-1">
                <div className="min-w-0 break-words">
                  <p className="font-medium">{name}</p>
                  <p>Trusted merchant · all months</p>
                </div>
                <button type="button" className={button} disabled={busy} aria-label={`Undo trust for ${name}`}
                  onClick={() => review({ kind: "merchant", undo: true, key: name })}>Undo</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
