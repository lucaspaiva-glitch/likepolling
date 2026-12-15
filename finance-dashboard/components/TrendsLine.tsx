"use client";

import { LineChart } from "@tremor/react";

type Props = {
  before: string;
  after: string;
  points: Array<{ year: number; lead: number; rival: number }>;
};

export default function TrendsLine({ before, after, points }: Props) {
  return (
    <div aria-hidden="true">
      <LineChart
        className="mt-4 h-56"
        data={points.map(({ year, lead, rival }) => ({ year: String(year), [before]: lead, [after]: rival }))}
        index="year"
        categories={[before, after]}
        colors={["sky", "emerald"]}
        valueFormatter={(value) => `${value.toFixed(3)}%`}
        yAxisWidth={57}
        startEndOnly
        showLegend={false}
        showAnimation={false}
      />
    </div>
  );
}
