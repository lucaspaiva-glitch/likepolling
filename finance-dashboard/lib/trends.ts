export const COVERAGE_START = "2017-01-01";
export const COVERAGE_END = "2026-11-01";
export const GDP_INDICATOR = "NY.GDP.MKTP.CD";

const years = Array.from({ length: 10 }, (_, index) => 2017 + index);
const fashionBrands = ["Burberry", "Chanel", "Dior", "Gucci", "Hermès", "Louis Vuitton", "Nike", "Prada", "Uniqlo", "Versace", "Zara"];

export type CountryRow = { country_code: string; month: string; share: number };
export type BrandRow = { brand: string; month: string; share: number };
export type GdpRow = { country_code: string; year: number; value: number };
type Monthly = Map<string, number>;
type Series = Map<string, Monthly>;
type Annual = Map<string, Map<number, number>>;
type Kind = "country" | "brand";

function monthKey(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

function group<T extends { month: string; share: number }>(rows: T[], name: (row: T) => string): Series {
  const result: Series = new Map();
  for (const row of rows) {
    if (row.month < COVERAGE_START || row.month > COVERAGE_END || !Number.isFinite(row.share) || row.share < 0) continue;
    const key = name(row);
    if (!result.has(key)) result.set(key, new Map());
    result.get(key)!.set(row.month, row.share);
  }
  return result;
}

const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
const relativeChange = (before: number, after: number) => 100 * (after - before) / before;

function annualAverage(months: Monthly, year: number, count: number) {
  const values: number[] = [];
  for (let month = 1; month <= count; month++) {
    const value = months.get(monthKey(year, month));
    if (value === undefined) return null;
    values.push(value);
  }
  return mean(values);
}

function annualCoverage(series: Series): Annual {
  return new Map(Array.from(series, ([name, monthly]) => {
    const annual = new Map<number, number>();
    for (const year of years) {
      const value = annualAverage(monthly, year, 11);
      if (value !== null) annual.set(year, value);
    }
    return [name, annual];
  }));
}

function rivalFlips(annual: Annual) {
  const flips = [];
  for (const before of fashionBrands) {
    for (const after of fashionBrands) {
      if (before === after) continue;
      const points = years.flatMap((year) => {
        const lead = annual.get(before)?.get(year);
        const rival = annual.get(after)?.get(year);
        return lead === undefined || rival === undefined ? [] : [{ year, lead, rival }];
      });
      if (points.length !== years.length || !points.every(({ year, lead, rival }) => year <= 2024 ? lead > rival : rival > lead)) continue;
      flips.push({ before, after, points });
    }
  }
  return flips.sort((a, b) => {
    const gain = ({ points }: typeof a) => mean(points.slice(-2).map(({ lead, rival }) => rival - lead))
      - mean(points.slice(0, -2).map(({ lead, rival }) => rival - lead));
    return gain(b) - gain(a);
  });
}

function structuralShifts(annual: Annual, names: string[]) {
  const shifts = names.flatMap((name) => {
    const series = annual.get(name);
    if (!series || series.size !== years.length) return [];
    const values = years.map((year) => series.get(year)!);
    const before = mean(values.slice(0, 3));
    const after = mean(values.slice(-3));
    return [{ name, before, after, difference: after - before, change: before > 0 ? relativeChange(before, after) : null }];
  });
  return shifts.sort((a, b) => a.difference - b.difference || a.name.localeCompare(b.name));
}

function gdpComparison(news: Series, indicators: GdpRow[]) {
  const ukNews = news.get("GB");
  const indiaNews = news.get("IN");
  if (!ukNews || !indiaNews) return [];
  const gdp = new Map(indicators.filter(({ value }) => Number.isFinite(value) && value > 0)
    .map(({ country_code, year, value }) => [`${country_code}-${year}`, value]));
  return years.flatMap((year) => {
    const ukGdp = gdp.get(`GB-${year}`);
    const indiaGdp = gdp.get(`IN-${year}`);
    const ukShare = annualAverage(ukNews, year, 12);
    const indiaShare = annualAverage(indiaNews, year, 12);
    if (ukGdp === undefined || indiaGdp === undefined || ukShare === null || indiaShare === null) return [];
    return [{ year, ukGdp, indiaGdp, ukShare, indiaShare, gdpGap: ukGdp - indiaGdp, coverageGap: ukShare - indiaShare }];
  });
}

const featuredSeasons = [
  { kind: "country", name: "ES", month: 12, direction: "down" },
  { kind: "brand", name: "Dior", month: 8, direction: "down" },
  { kind: "brand", name: "Burberry", month: 6, direction: "down" },
  { kind: "country", name: "PT", month: 6, direction: "up" },
] as const;

function seasonalPatterns(series: Series, kind: Kind) {
  const patterns = [];
  for (const [name, values] of Array.from(series)) {
    for (let month = 1; month <= 12; month++) {
      const changes = years.slice(0, -1).flatMap((year) => {
        const current = values.get(monthKey(year, month));
        const previous = values.get(month === 1 ? monthKey(year - 1, 12) : monthKey(year, month - 1));
        if (current === undefined || previous === undefined || previous === 0) return [];
        return [{ year, change: relativeChange(previous, current) }];
      });
      if (!changes.length) continue;
      const up = changes.filter(({ change }) => change > 0).length;
      const down = changes.filter(({ change }) => change < 0).length;
      patterns.push({ kind, name, month, changes, up, down, flat: changes.length - up - down,
        average: mean(changes.map(({ change }) => change)) });
    }
  }
  return patterns;
}

export function computeTrends(news: CountryRow[], brands: BrandRow[], gdp: GdpRow[]) {
  const countrySeries = group(news, (row) => row.country_code);
  const brandSeries = group(brands, (row) => row.brand);
  const countryAnnual = annualCoverage(countrySeries);
  const brandAnnual = annualCoverage(brandSeries);
  const countryShifts = structuralShifts(countryAnnual, Array.from(countrySeries.keys()));
  const brandShifts = structuralShifts(brandAnnual, fashionBrands);
  const patterns = [...seasonalPatterns(countrySeries, "country"), ...seasonalPatterns(brandSeries, "brand")];
  const matches = (a: (typeof patterns)[number], b: (typeof featuredSeasons)[number]) =>
    a.kind === b.kind && a.name === b.name && a.month === b.month;
  const featured = featuredSeasons.flatMap((pick) => {
    const pattern = patterns.find((entry) => matches(entry, pick));
    return pattern ? [{ ...pattern, direction: pick.direction }] : [];
  });
  const perfect = patterns.filter((pattern) => !featuredSeasons.some((pick) => matches(pattern, pick))
    && pattern.changes.length === 9 && (pattern.up === 9 || pattern.down === 9))
    .map((pattern) => ({ ...pattern, direction: pattern.up === 9 ? "up" as const : "down" as const }))
    .sort((a, b) => Math.abs(b.average) - Math.abs(a.average) || a.name.localeCompare(b.name) || a.month - b.month);
  return {
    flips: rivalFlips(brandAnnual),
    brandDrop: brandShifts.find((shift) => shift.difference < 0),
    brandRise: brandShifts.findLast((shift) => shift.difference > 0),
    countryDrop: countryShifts.find((shift) => shift.difference < 0),
    countryRise: countryShifts.findLast((shift) => shift.difference > 0),
    spain: countryShifts.find((shift) => shift.name === "ES"),
    gdp: gdpComparison(countrySeries, gdp),
    featured,
    perfect,
  };
}
