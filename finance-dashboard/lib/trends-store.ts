import "server-only";

import { lp } from "@/lib/gemini-credit";
import {
  computeTrends, COVERAGE_END, COVERAGE_START, GDP_INDICATOR,
  type BrandRow, type CountryRow, type GdpRow,
} from "@/lib/trends";

async function readRows<T>(query: string) {
  const size = 500;
  const all: T[] = [];
  for (let offset = 0; ; offset += size) {
    const rows = await lp<T[]>(`${query}&limit=${size}&offset=${offset}`);
    all.push(...rows);
    if (rows.length < size) return all;
  }
}

export async function loadTrends() {
  if (!process.env.LP_SUPABASE_URL?.trim() || !process.env.LP_SUPABASE_KEY?.trim()) return { status: "unavailable" } as const;
  const window = `month=gte.${COVERAGE_START}&month=lte.${COVERAGE_END}`;
  try {
    const [news, brands, gdp] = await Promise.all([
      readRows<CountryRow>(`news_coverage_monthly?select=country_code,month,share&${window}&order=country_code.asc,month.asc`),
      readRows<BrandRow>(`brand_coverage_monthly?select=brand,month,share&${window}&order=brand.asc,month.asc`),
      readRows<GdpRow>(`country_indicators?select=country_code,year,value&country_code=in.(GB,IN)&indicator=eq.${GDP_INDICATOR}&year=gte.2017&year=lte.2026&order=country_code.asc,year.asc`),
    ]);
    return { status: "ready", data: computeTrends(news, brands, gdp) } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
