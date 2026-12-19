import "server-only";
import { getServerSupabase } from "@/lib/db/server";
import type { FraudReviews } from "@/lib/cfo-flags";

export async function loadFraudReviews(): Promise<FraudReviews | null> {
  const db = getServerSupabase();
  const mine = new Set<string>();
  const merchants = new Set<string>();
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await db.from("fraud_reviews").select("kind, review_key")
      .order("kind").order("review_key").range(from, from + page - 1);
    if (error) return null;
    for (const row of data ?? []) {
      (row.kind === "mine" ? mine : merchants).add(row.review_key);
    }
    if (!data || data.length < page) return { mine, merchants };
  }
}
