import type { Metadata } from "next";
import type { ReactNode } from "react";
import TrendsLine from "@/components/TrendsLine";
import VaultNav from "@/components/VaultNav";
import type { computeTrends } from "@/lib/trends";
import { loadTrends } from "@/lib/trends-store";

export const metadata: Metadata = { title: "Trends | Vault" };
export const dynamic = "force-dynamic";

type Trends = ReturnType<typeof computeTrends>;
const regions = new Intl.DisplayNames(["en"], { type: "region" });
const months = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" });
const coverage = "GDELT via Like Polling";
const share = (value: number) => `${value.toFixed(4)}%`;
const signed = (value: number, digits: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}`;
const percentChange = (value: number) => `${signed(value, 2)}%`;
const dollars = (value: number) => `$${(value / 1e12).toFixed(4)}T`;
const region = (code: string) => regions.of(code) ?? code;
const seriesName = (kind: "brand" | "country", name: string) => kind === "country" ? region(name) : name;

function Panel({ title, source, children }: { title: string; source: string; children: ReactNode }) {
  return (
    <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm text-slate-600">{source}</p>
      {children}
    </article>
  );
}

function Shift({ title, shift, kind }: {
  title: string; shift: NonNullable<Trends["spain"]>; kind: "brand" | "country";
}) {
  return (
    <Panel title={title} source={`${coverage} · Jan–Nov, 2017–19 vs 2024–26`}>
      <p className="mt-3 font-semibold text-slate-900">{seriesName(kind, shift.name)}</p>
      <p className="mt-1 text-slate-700">
        {share(shift.before)} to {share(shift.after)} of articles
      </p>
      <p className="mt-1 text-sm text-slate-600">
        {signed(shift.difference, 4)} percentage points{shift.change === null ? "" : ` (${percentChange(shift.change)} relative)`}
      </p>
    </Panel>
  );
}

function Rival({ flip }: { flip: Trends["flips"][number] }) {
  const first = flip.points[0];
  const latest = flip.points[flip.points.length - 1];
  const turn = flip.points.find(({ lead, rival }) => rival > lead)!;
  return (
    <Panel title={`When did ${flip.after} pass ${flip.before}?`} source={`${coverage} · Jan–Nov of each year, ${first.year}–${latest.year}`}>
      <p className="mt-3 text-slate-700">
        {flip.before} led in {first.year}–{turn.year - 1}. {flip.after} led in {turn.year}–{latest.year}, reaching {share(latest.rival)} vs {share(latest.lead)} in {latest.year}.
      </p>
      <div className="mt-4 flex flex-wrap gap-4 text-sm font-medium">
        <span className="text-sky-800">● {flip.before}</span>
        <span className="text-emerald-800">● {flip.after}</span>
      </div>
      <TrendsLine before={flip.before} after={flip.after} points={flip.points} />
      <details className="mt-2 text-sm text-slate-700">
        <summary className="cursor-pointer py-2 font-medium text-sky-800">Year-by-year news shares</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <thead><tr><th scope="col">Year</th><th scope="col">{flip.before}</th><th scope="col">{flip.after}</th></tr></thead>
          <tbody>
            {flip.points.map(({ year, lead, rival }) => (
              <tr key={year} className="border-t border-slate-100">
                <th scope="row" className="py-1 font-medium">{year}</th><td>{share(lead)}</td><td>{share(rival)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Panel>
  );
}

function GdpGap({ history }: { history: Trends["gdp"] }) {
  const recent = history.slice(-2);
  const latest = recent[recent.length - 1];
  const first = history[0];
  const ukNewsLeads = history.filter(({ coverageGap }) => coverageGap > 0).length;
  return (
    <Panel title="Did the UK and India get similar news coverage for economies of similar size?"
      source={`World Bank GDP (current US dollars) and ${coverage} · full years, ${first.year}–${latest.year}`}>
      <p className="mt-3 text-slate-700">
        In {latest.year}, {latest.gdpGap === 0 ? "their GDP was equal" : `${latest.gdpGap > 0 ? "the UK" : "India"} had the larger GDP by $${(Math.abs(latest.gdpGap) / 1e9).toFixed(2)} billion`}.
        {" "}{latest.coverageGap === 0 ? "Their news shares were equal." : `${latest.coverageGap > 0 ? "The UK" : "India"} led in news share by ${Math.abs(latest.coverageGap).toFixed(4)} percentage points.`}
      </p>
      <p className="mt-2 text-sm text-slate-600">The UK had the larger news share in {ukNewsLeads} of {history.length} years with both measures.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {recent.map(({ year, ukGdp, indiaGdp, ukShare, indiaShare }) => (
          <div key={year} className="rounded-lg bg-slate-50 p-3">
            <h4 className="font-semibold text-slate-900">{year}</h4>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-sm tabular-nums text-slate-700">
              <div><dt className="font-medium">United Kingdom</dt><dd>{dollars(ukGdp)} GDP</dd><dd>{share(ukShare)} news</dd></div>
              <div><dt className="font-medium">India</dt><dd>{dollars(indiaGdp)} GDP</dd><dd>{share(indiaShare)} news</dd></div>
            </dl>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate-600">GDP is economic output, not a benchmark for how much coverage a country should get.</p>
    </Panel>
  );
}

function Season({ pattern }: { pattern: Trends["featured"][number] }) {
  const name = seriesName(pattern.kind, pattern.name);
  const month = months.format(new Date(Date.UTC(2020, pattern.month - 1, 1)));
  const first = pattern.changes[0].year;
  const last = pattern.changes[pattern.changes.length - 1].year;
  const hits = pattern[pattern.direction];
  const total = pattern.changes.length;
  const rate = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 2 }).format(hits / total);
  return (
    <Panel title={`Did coverage of ${name} go ${pattern.direction} in ${month}?`}
      source={`${coverage} · ${month} ${first === last ? first : `${first}–${last}`}`}>
      <p className="mt-3 text-xl font-semibold tabular-nums text-slate-900">{hits} of {total} years ({rate})</p>
      <p className="mt-1 text-sm text-slate-700">{percentChange(pattern.average)} average vs the prior month</p>
      {pattern.flat > 0 && <p className="mt-1 text-sm text-slate-600">{pattern.flat} unchanged</p>}
      <details className="mt-2 text-sm text-slate-700">
        <summary className="cursor-pointer py-2 font-medium text-sky-800">Changes by year</summary>
        <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums">
          {pattern.changes.map(({ year, change }) => (
            <div key={year} className="flex flex-wrap justify-between gap-x-1 border-t border-slate-100 py-1">
              <dt>{year}</dt><dd>{percentChange(change)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </Panel>
  );
}

export default async function TrendsPage() {
  const result = await loadTrends();
  const data = result.status === "ready" ? result.data : null;
  const hasResults = data && (data.flips.length || data.brandDrop || data.brandRise || data.countryDrop || data.countryRise
    || data.spain || data.gdp.length || data.featured.length || data.perfect.length);
  return (
    <main className="mx-auto max-w-6xl px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-6">
      <VaultNav current="/trends" />
      <header className="my-6 space-y-2">
        <p className="text-sm font-medium text-emerald-800">Like Polling</p>
        <h1 className="text-3xl font-semibold text-slate-900">Trends</h1>
        <p className="max-w-2xl text-slate-700">Who gained or lost news attention, and which months repeat?</p>
        <p className="text-sm text-slate-600">Coverage window: Jan 2017–Nov 2026 · Read from Like Polling’s Supabase.</p>
      </header>
      {!data ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">Couldn’t load Trends from Like Polling. Try again later.</p>
      ) : !hasResults ? (
        <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-slate-700">Not enough saved data to show trends in this window.</p>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="long-term" className="space-y-4">
            <div>
              <h2 id="long-term" className="text-xl font-semibold text-slate-900">Long-term shifts</h2>
              <p className="mt-1 text-sm text-slate-600">January–November is used for each coverage year so 2026 can be compared fairly. The biggest gains and drops are ranked by percentage points.</p>
            </div>
            {data.flips.map((flip) => <Rival key={JSON.stringify([flip.before, flip.after])} flip={flip} />)}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.brandDrop && <Shift title="Which tracked fashion brand fell most?" shift={data.brandDrop} kind="brand" />}
              {data.brandRise && <Shift title="Which tracked fashion brand gained most?" shift={data.brandRise} kind="brand" />}
              {data.spain && data.spain.name !== data.countryRise?.name && data.spain.name !== data.countryDrop?.name
                && <Shift title="How did Spain’s news share change?" shift={data.spain} kind="country" />}
              {data.countryRise && <Shift title="Which tracked country gained most?" shift={data.countryRise} kind="country" />}
              {data.countryDrop && <Shift title="Which tracked country fell most?" shift={data.countryDrop} kind="country" />}
            </div>
            {data.gdp.length > 0 && <GdpGap history={data.gdp} />}
          </section>
          {(data.featured.length > 0 || data.perfect.length > 0) && (
            <section aria-labelledby="seasons" className="space-y-4">
              <div>
                <h2 id="seasons" className="text-xl font-semibold text-slate-900">Seasonal months</h2>
                <p className="mt-1 text-sm text-slate-600">2017–2025 · Each month is compared with the month before it. Averages include all comparable years, even when the direction reversed.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[...data.featured, ...data.perfect].map((pattern) => <Season key={JSON.stringify([pattern.kind, pattern.name, pattern.month])} pattern={pattern} />)}
              </div>
            </section>
          )}
        </div>
      )}
      <footer className="mt-8 border-t border-slate-200 pt-4 text-sm leading-relaxed text-slate-600">
        News share is the percentage of articles tracked by GDELT that mention the subject. It does not measure what people feel, and these comparisons do not say why coverage changed or what will happen next. No title framing was scored; no Gemini calls are made.
      </footer>
    </main>
  );
}
