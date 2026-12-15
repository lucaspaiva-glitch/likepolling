import "server-only";
import { lp, requestCost } from "@/lib/gemini-credit";
import { isMonthFrozen, monthBounds, nextMonthKey, prevMonthKey } from "@/lib/monthly";
import { VISITS_SINCE } from "@/lib/visits";

// Like Polling's anonymous counters (per visitor country per day) and Gemini usage, scoped by calendar month.
export interface CountryInterest {
  country: string;
  visits: number;
  searches: number;
  buyClicks: number;
}
export interface PrevMonthInsights {
  month: string;
  visits: number | null;
  avgVisits: number | null;
  cost: number | null;
  avgCost: number | null;
}
export interface CompanyInsights {
  configured: boolean;
  error: string | null;
  month: string;
  frozen: boolean;
  days: number;
  countries: CountryInterest[]; // sorted by visits + searches, highest first
  buyClicks: Array<{ product: string; clicks: number }>;
  geminiBySource: Array<{ source: string; cost: number; requests: number }>;
  daily: Array<{ date: string; visits: number; cost: number }>; // one row per day in the selected month, oldest first
  prevMonth: PrevMonthInsights | null;
  visitorsByMonth: Record<string, number>;
}

export const DAYS = 30;
export const emptyInsights = (configured = false, error: string | null = null, month = ""): CompanyInsights => ({
  configured,
  error,
  month,
  frozen: false,
  days: 0,
  countries: [],
  buyClicks: [],
  geminiBySource: [],
  daily: [],
  prevMonth: null,
  visitorsByMonth: {},
});

async function all<T>(query: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = await lp<T[]>(`${query}&offset=${from}&limit=1000`);
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function loadCompanyInsights(today: Date, selectedMonth?: string): Promise<CompanyInsights> {
  const todayIso = today.toISOString().slice(0, 10);
  const month = selectedMonth ?? todayIso.slice(0, 7);
  if (!process.env.LP_SUPABASE_URL || !process.env.LP_SUPABASE_KEY) return emptyInsights(false, null, month);

  const frozen = isMonthFrozen(month, todayIso);
  const { start: monthStart, end: monthEnd, daysInMonth } = monthBounds(month);
  const prev = prevMonthKey(month);
  const { start: prevStart, end: prevEnd } = monthBounds(prev);
  const nextStart = `${nextMonthKey(month)}-01`;
  // For the current month, build daily slots through today (the card drops partial today); for a past month, all days.
  const endDay = frozen ? monthEnd : todayIso;
  const slotCount = Math.max(0, Math.round((Date.parse(endDay) - Date.parse(monthStart)) / 864e5) + 1);

  try {
    const [interest, searches, usage] = await Promise.all([
      all<{ day: string; country_code: string; kind: string; item: string; n: number }>(
        `interest_daily?select=day,country_code,kind,item,n&day=gte.${VISITS_SINCE}&order=day.asc`,
      ),
      all<{ country_code: string; searches: number }>(
        `search_counts_daily?select=country_code,searches&day=gte.${monthStart}&day=lte.${monthEnd}&order=day.asc`,
      ),
      all<{ at: string; source: string; model: string; input_tokens: number; output_tokens: number }>(
        `gemini_usage?select=at,source,model,input_tokens,output_tokens&status=eq.ok&at=gte.${prevStart}T00:00:00Z&at=lt.${nextStart}T00:00:00Z&order=id.asc`,
      ),
    ]);

    const byCountry = new Map<string, CountryInterest>();
    const row = (c: string) => {
      let r = byCountry.get(c);
      if (!r) byCountry.set(c, (r = { country: c, visits: 0, searches: 0, buyClicks: 0 }));
      return r;
    };
    const daily = new Map<string, { visits: number; cost: number }>();
    for (let i = 0; i < slotCount; i++) {
      daily.set(new Date(Date.parse(monthStart) + i * 864e5).toISOString().slice(0, 10), { visits: 0, cost: 0 });
    }
    const buys = new Map<string, number>();
    const visitorsByMonthMap = new Map<string, number>();
    const prevVisitDays = new Set<string>();
    let prevVisits = 0;

    for (const r of interest) {
      const day = r.day.slice(0, 10);
      if (day < VISITS_SINCE) continue;
      // Exclude partial today from monthly visitor totals so the current month matches the card's completed days.
      const m = day.slice(0, 7);
      if (r.kind === "visit" && day < todayIso) {
        visitorsByMonthMap.set(m, (visitorsByMonthMap.get(m) ?? 0) + r.n);
      }
      if (day >= prevStart && day <= prevEnd && r.kind === "visit") {
        prevVisits += r.n;
        prevVisitDays.add(day);
      }
      if (day < monthStart || day > monthEnd) continue;
      if (r.kind === "visit") {
        row(r.country_code).visits += r.n;
        const d = daily.get(day);
        if (d) d.visits += r.n;
      } else if (r.kind === "buy") {
        row(r.country_code).buyClicks += r.n;
        buys.set(r.item, (buys.get(r.item) ?? 0) + r.n);
      }
    }
    for (const r of searches) row(r.country_code).searches += r.searches;

    const gemini = new Map<string, { cost: number; requests: number }>();
    const prevCostDays = new Set<string>();
    let prevCost = 0;
    for (const r of usage) {
      const day = r.at.slice(0, 10);
      const c = requestCost(r);
      if (day >= prevStart && day <= prevEnd) {
        prevCost += c;
        prevCostDays.add(day);
      }
      if (day < monthStart || day > monthEnd) continue;
      const g = gemini.get(r.source) ?? { cost: 0, requests: 0 };
      g.cost += c;
      g.requests += 1;
      gemini.set(r.source, g);
      const d = daily.get(day);
      if (d) d.cost += c;
    }

    const hasPrevVisits = prevVisitDays.size > 0;
    const hasPrevCost = prevCostDays.size > 0;
    const prevAllDays = Array.from(new Set([...Array.from(prevVisitDays), ...Array.from(prevCostDays)])).sort();
    const prevFirstDay = prevAllDays[0] ?? null;
    const inclusiveDays = (from: string, to: string) => {
      if (from > to) return 0;
      const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
      const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
      return Math.round((b - a) / 86_400_000) + 1;
    };
    const prevTrackedCostDays = prevFirstDay ? inclusiveDays(prevFirstDay, prevEnd) : 0;
    const prevVisitStart = prevFirstDay ? (prevFirstDay > VISITS_SINCE ? prevFirstDay : VISITS_SINCE) : null;
    const prevTrackedVisitDays = prevVisitStart ? inclusiveDays(prevVisitStart, prevEnd) : 0;
    const prevMonth: PrevMonthInsights | null =
      hasPrevVisits || hasPrevCost
        ? {
            month: prev,
            visits: hasPrevVisits ? prevVisits : null,
            avgVisits: hasPrevVisits && prevTrackedVisitDays > 0 ? prevVisits / prevTrackedVisitDays : null,
            cost: hasPrevCost ? prevCost : null,
            avgCost: hasPrevCost && prevTrackedCostDays > 0 ? prevCost / prevTrackedCostDays : null,
          }
        : null;

    return {
      configured: true,
      error: null,
      month,
      frozen,
      days: frozen ? daysInMonth : Math.max(0, slotCount - 1),
      countries: Array.from(byCountry.values()).sort((a, b) => b.visits + b.searches - (a.visits + a.searches) || b.buyClicks - a.buyClicks),
      buyClicks: Array.from(buys).map(([product, clicks]) => ({ product, clicks })).sort((a, b) => b.clicks - a.clicks),
      daily: Array.from(daily).map(([date, d]) => ({ date, ...d })),
      geminiBySource: Array.from(gemini).map(([source, g]) => ({ source, ...g })).sort((a, b) => b.cost - a.cost),
      prevMonth,
      visitorsByMonth: Object.fromEntries(visitorsByMonthMap),
    };
  } catch (err) {
    return emptyInsights(true, err instanceof Error ? err.message : String(err), month);
  }
}
