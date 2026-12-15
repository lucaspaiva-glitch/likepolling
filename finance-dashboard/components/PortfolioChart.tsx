"use client";

import { useState } from "react";
import { AreaChart, Card, Tab, TabGroup, TabList } from "@tremor/react";
import { fmtDate, fmtMillions, fmtSignedPct, monthLabel } from "@/lib/format";
import type { PortfolioMonthSlice, PortfolioPoint, SelectedMonthMeta } from "@/lib/data";

export default function PortfolioChart({
  data,
  monthSlice,
  month,
  ready,
}: {
  data: PortfolioPoint[];
  monthSlice: PortfolioMonthSlice;
  month: SelectedMonthMeta;
  ready: boolean;
}) {
  const [scope, setScope] = useState(0); // 0 = selected month, 1 = all months
  const activePoints = scope === 0 ? monthSlice.points : data;
  const mLabel = monthLabel(month.selected);

  return (
    <Card className="h-full p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-tremor-content-strong">Portfolio value</h3>
          <p className="text-[11px] text-tremor-content">
            {scope === 0 ? (
              <>
                {mLabel}
                {month.frozen ? " (frozen)" : ""}
                {monthSlice.changePct != null ? ` · ${fmtSignedPct(monthSlice.changePct)} in month` : ""}
              </>
            ) : (
              <>Investment accounts · {data[0] ? `since ${fmtDate(data[0].date, true)}` : "no history yet"}</>
            )}
          </p>
        </div>
        <TabGroup index={scope} onIndexChange={setScope} className="w-auto">
          <TabList variant="solid" className="text-xs">
            <Tab className="px-2 py-0.5 text-[11px]">{mLabel}</Tab>
            <Tab className="px-2 py-0.5 text-[11px]">All</Tab>
          </TabList>
        </TabGroup>
      </div>
      {!ready ? (
        <p className="py-16 text-center text-xs text-amber-700">
          Run <code>supabase/migrations/0002_balance_snapshots.sql</code> in the Supabase SQL Editor to start tracking.
        </p>
      ) : activePoints.length < 2 ? (
        <p className="py-16 text-center text-xs text-tremor-content-subtle">
          {scope === 0
            ? `No balance changes recorded in ${mLabel} yet. Switch to All to see full history.`
            : `Tracking started${data[0] ? ` ${fmtDate(data[0].date, true)}` : ""}. The chart fills in each time the balance changes.`}
        </p>
      ) : (
        <AreaChart
          className="mt-3 h-56"
          data={activePoints.map((p) => ({ ...p, date: fmtDate(p.date) }))}
          index="date"
          categories={["Value"]}
          colors={["emerald"]}
          valueFormatter={fmtMillions}
          yAxisWidth={60}
          autoMinValue
          showLegend={false}
          showAnimation={false}
        />
      )}
    </Card>
  );
}
