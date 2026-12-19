import AccountsTable from "@/components/AccountsTable";
import AllocationChart from "@/components/AllocationChart";
import CategoryBreakdown from "@/components/CategoryBreakdown";
import CfoFlagsCard from "@/components/CfoFlagsCard";
import CsvDropzone from "@/components/CsvDropzone";
import KpiStrip from "@/components/KpiStrip";
import CompanyInsightsCard from "@/components/CompanyInsightsCard";
import LikePollingCard from "@/components/LikePollingCard";
import MonthBar from "@/components/MonthBar";
import MonthlyComparisonCard from "@/components/MonthlyComparisonCard";
import PlaidConnect from "@/components/PlaidConnect";
import PortfolioChart from "@/components/PortfolioChart";
import TransactionsTable from "@/components/TransactionsTable";
import VaultNav from "@/components/VaultNav";
import { getDashboardData } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams?: { month?: string } }) {
  const data = await getDashboardData(searchParams?.month);

  return (
    <main className="mx-auto max-w-[1680px] space-y-2 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold text-tremor-content-strong sm:text-base">Vault</h1>
          <span className="text-[11px] text-tremor-content-subtle">
            {data.lastUpdated ? `Balances as of ${new Date(data.lastUpdated).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Europe/Lisbon" })}` : "No data yet"}
          </span>
        </div>
        <PlaidConnect />
      </header>
      <VaultNav current="/" />
      <MonthBar month={data.month} />

      {!data.configured && (
        <div className="rounded border border-amber-300 bg-amber-500/10 px-3 py-2 text-xs text-amber-700">
          Supabase is not configured. Fill in <code>.env.local</code> (see <code>.env.local.example</code>), run{" "}
          <code>supabase/migrations/0001_init.sql</code> in the Supabase SQL Editor, then restart <code>npm run dev</code>.
        </div>
      )}
      {data.error && (
        <div className="rounded border border-rose-300 bg-rose-500/10 px-3 py-2 text-xs text-rose-700">
          Supabase error: {data.error}. Has the migration <code>supabase/migrations/0001_init.sql</code> been run?
        </div>
      )}

      <KpiStrip kpis={data.kpis} month={data.month} />
      <CfoFlagsCard report={data.cfoFlags} monthLabel={data.month.fullLabel} isCurrent={!data.month.frozen} />

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        <div className="order-3 lg:order-1 lg:col-span-3">
          <AllocationChart data={data.allocation} netWorth={data.kpis.netWorth} />
        </div>
        <div className="order-2 lg:col-span-6">
          <PortfolioChart
            data={data.portfolioSeries}
            monthSlice={data.portfolioMonth}
            month={data.month}
            ready={data.snapshotsReady}
          />
        </div>
        <div className="order-1 lg:order-3 lg:col-span-3">
          <AccountsTable accounts={data.accounts} />
        </div>
      </div>

      <MonthlyComparisonCard
        rows={data.monthlyComparison}
        selectedMonth={data.month.selected}
        currentMonth={data.month.current}
      />

      {/* Side cards span all three rows on desktop so the left column fills beside them. */}
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12 lg:grid-rows-[auto_1fr_auto]">
        <div className="lg:col-span-9 lg:col-start-1 lg:row-start-1">
          <CategoryBreakdown categories={data.categories} month={data.month} />
        </div>
        <div className="flex flex-col gap-2 lg:col-span-3 lg:col-start-10 lg:row-span-3 lg:row-start-1">
          <LikePollingCard data={data.likePolling} gemini={data.geminiCredit} currentMonth={data.month.current} />
          <CompanyInsightsCard data={data.insights} />
        </div>
        <div className="min-w-0 lg:relative lg:col-span-9 lg:col-start-1 lg:row-start-2 lg:min-h-[680px]">
          <div className="lg:absolute lg:inset-0">
            <TransactionsTable transactions={data.transactions} accounts={data.accounts} month={data.month} />
          </div>
        </div>
        <div className="lg:col-span-9 lg:col-start-1 lg:row-start-3">
          <CsvDropzone accounts={data.accounts} />
        </div>
      </div>
    </main>
  );
}
