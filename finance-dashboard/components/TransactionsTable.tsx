"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Card,
  MultiSelect,
  MultiSelectItem,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TextInput,
} from "@tremor/react";
import { DEFAULT_CATEGORIES } from "@/lib/categorize";
import { fmtDate, fmtUsd2, monthLabel } from "@/lib/format";
import type { SelectedMonthMeta } from "@/lib/data";
import type { Account, Transaction } from "@/lib/types";

const PAGE = 150;

function CategoryCell({ tx, onSaved }: { tx: Transaction; onSaved: (c: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(tx.category ?? "");
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");

  async function save() {
    setEditing(false);
    const next = value.trim();
    if (!next || next === tx.category) {
      setValue(tx.category ?? "");
      return;
    }
    setState("saving");
    onSaved(next);
    const res = await fetch(`/api/transactions/${tx.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: next }),
    });
    if (!res.ok) {
      setState("error");
      onSaved(tx.category ?? "");
      setValue(tx.category ?? "");
      return;
    }
    setState("idle");
  }

  if (editing) {
    return (
      <input
        autoFocus
        list="category-options"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setValue(tx.category ?? "");
            setEditing(false);
          }
        }}
        className="w-full rounded border-tremor-border bg-tremor-background px-1.5 py-0.5 text-xs text-tremor-content-strong focus:border-blue-500 focus:ring-0"
        aria-label="Edit category"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      title="Click to edit category"
      className={`w-full rounded px-1.5 py-0.5 text-left text-xs hover:bg-tremor-background-subtle ${
        state === "error" ? "text-rose-600" : state === "saving" ? "text-tremor-content-subtle" : "text-tremor-content-emphasis"
      }`}
    >
      {tx.category || "Uncategorized"}
      {state === "error" && " · save failed"}
    </button>
  );
}

export default function TransactionsTable({
  transactions,
  accounts,
  month,
}: {
  transactions: Transaction[];
  accounts: Account[];
  month: SelectedMonthMeta;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(transactions);
  const [query, setQuery] = useState("");
  const [cats, setCats] = useState<string[]>([]);
  const [type, setType] = useState("all");
  const [accountId, setAccountId] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const [dirty, setDirty] = useState(false);

  const [prev, setPrev] = useState(transactions);
  if (prev !== transactions) {
    setPrev(transactions);
    setRows(transactions);
  }

  const accountName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const categoryOptions = useMemo(() => {
    const s = new Set(DEFAULT_CATEGORIES);
    rows.forEach((r) => r.category && s.add(r.category));
    return Array.from(s).sort();
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!q || (r.payee ?? "").toLowerCase().includes(q) || (r.category ?? "").toLowerCase().includes(q) || String(r.amount).includes(q)) &&
        (cats.length === 0 || cats.includes(r.category || "Uncategorized")) &&
        (type === "all" || r.type === type) &&
        (accountId === "all" || r.account_id === accountId),
    );
  }, [rows, query, cats, type, accountId]);

  const sum = filtered.reduce((s, r) => s + r.amount, 0);

  return (
    <Card className="flex h-full flex-col p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto w-full sm:w-auto">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-medium text-tremor-content-strong">Transactions · {monthLabel(month.selected)}</h3>
            {month.frozen && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Frozen</span>
            )}
          </div>
          <p className="text-[11px] text-tremor-content">
            {filtered.length.toLocaleString()} of {rows.length.toLocaleString()} in {month.fullLabel} · net {fmtUsd2(sum)} · click a category to edit
          </p>
        </div>
        {dirty && (
          <button
            type="button"
            onClick={() => {
              setDirty(false);
              router.refresh();
            }}
            className="rounded border border-blue-300 px-2 py-1 text-xs text-blue-600 hover:bg-blue-500/10"
          >
            Refresh charts
          </button>
        )}
        <TextInput className="w-full sm:w-56" placeholder="Search payee, category, amount" value={query} onValueChange={setQuery} />
        <MultiSelect className="w-full sm:w-48" placeholder="All categories" value={cats} onValueChange={setCats}>
          {categoryOptions.concat("Uncategorized").filter((c, i, a) => a.indexOf(c) === i).map((c) => (
            <MultiSelectItem key={c} value={c}>
              {c}
            </MultiSelectItem>
          ))}
        </MultiSelect>
        <Select className="min-w-0 flex-1 sm:w-32 sm:flex-none" value={type} onValueChange={setType} enableClear={false}>
          <SelectItem value="all">All types</SelectItem>
          <SelectItem value="income">Income</SelectItem>
          <SelectItem value="expense">Expense</SelectItem>
        </Select>
        <Select className="min-w-0 flex-1 sm:w-44 sm:flex-none" value={accountId} onValueChange={setAccountId} enableClear={false}>
          {[
            <SelectItem key="all" value="all">
              All accounts
            </SelectItem>,
            ...accounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            )),
          ]}
        </Select>
      </div>

      <datalist id="category-options">
        {categoryOptions.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <Table className="mt-2 max-h-[560px] overflow-auto lg:max-h-none lg:min-h-0 lg:flex-1">
        <TableHead className="sticky top-0 z-10 bg-tremor-background">
          <TableRow>
            <TableHeaderCell className="px-1.5 sm:px-4 w-20 py-1.5 text-xs sm:w-24">Date</TableHeaderCell>
            <TableHeaderCell className="px-1.5 sm:px-4 py-1.5 text-xs">Payee</TableHeaderCell>
            <TableHeaderCell className="px-1.5 sm:px-4 hidden w-44 py-1.5 text-xs md:table-cell">Account</TableHeaderCell>
            <TableHeaderCell className="px-1.5 sm:px-4 hidden w-48 py-1.5 text-xs sm:table-cell">Category</TableHeaderCell>
            <TableHeaderCell className="px-1.5 sm:px-4 hidden w-20 py-1.5 text-xs md:table-cell">Type</TableHeaderCell>
            <TableHeaderCell className="px-1.5 sm:px-4 w-24 py-1.5 text-right text-xs sm:w-28">Amount</TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {filtered.slice(0, limit).map((t) => (
            <TableRow key={t.id} className="hover:bg-tremor-background-subtle/40">
              <TableCell className="whitespace-nowrap px-1.5 sm:px-4 py-1 text-xs tabular-nums"><span className="sm:hidden">{fmtDate(t.date)}</span><span className="hidden sm:inline">{fmtDate(t.date, true)}</span></TableCell>
              <TableCell className="px-1.5 sm:px-4 max-w-0 truncate py-1 text-xs text-tremor-content-emphasis" title={t.payee ?? ""}>
                <span className="block truncate">
                  {t.payee}
                  {t.pending && <span className="text-amber-600 md:hidden"> · pending</span>}
                </span>
                <span className="block truncate text-[11px] text-tremor-content-subtle sm:hidden">{t.category ?? "Uncategorized"}</span>
              </TableCell>
              <TableCell className="px-1.5 sm:px-4 hidden truncate py-1 text-xs md:table-cell">{(t.account_id && accountName.get(t.account_id)) || "—"}</TableCell>
              <TableCell className="px-1.5 sm:px-4 hidden py-0.5 sm:table-cell">
                <CategoryCell
                  tx={t}
                  onSaved={(c) => {
                    setRows((rs) => rs.map((r) => (r.id === t.id ? { ...r, category: c } : r)));
                    setDirty(true);
                  }}
                />
              </TableCell>
              <TableCell className="px-1.5 sm:px-4 hidden py-1 text-xs md:table-cell">{t.pending ? <span className="text-amber-600">pending</span> : t.type}</TableCell>
              <TableCell className={`px-1.5 sm:px-4 py-1 text-right text-xs tabular-nums ${t.amount >= 0 ? "text-emerald-600" : "text-tremor-content-strong"}`}>
                {fmtUsd2(t.amount)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {filtered.length === 0 && <p className="py-8 text-center text-xs text-tremor-content-subtle">No transactions</p>}
      {filtered.length > limit && (
        <button
          type="button"
          onClick={() => setLimit((l) => l + PAGE)}
          className="mt-2 w-full rounded border border-tremor-border py-1 text-xs text-tremor-content hover:bg-tremor-background-subtle"
        >
          Show {Math.min(PAGE, filtered.length - limit)} more
        </button>
      )}
    </Card>
  );
}
