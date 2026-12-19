import { NextResponse } from "next/server";
import { fraudReviewKey } from "@/lib/cfo-flags";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/db/server";

const json = (error: string, status: number) => NextResponse.json({ error }, { status });
const validKey = (key: unknown): key is string =>
  typeof key === "string" && !!key.trim() && key.length <= 512;

export async function POST(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return json("Expected JSON.", 415);
  }
  if (!isSupabaseConfigured()) return json("Reviews are unavailable.", 503);
  const body = await req.json().catch(() => null);
  const kind = body?.kind;
  if (kind !== "mine" && kind !== "merchant") return json("Invalid review type.", 400);

  const db = getServerSupabase();
  if (body.undo === true) {
    if (!validKey(body.key)) return json("Invalid review key.", 400);
    const { error } = await db.from("fraud_reviews").delete().eq("kind", kind).eq("review_key", body.key);
    return error ? json("Could not undo the review.", 500) : NextResponse.json({ ok: true });
  }

  if (typeof body.id !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(body.id)) {
    return json("Invalid transaction ID.", 400);
  }
  const { data, error: lookupError } = await db.from("transactions")
    .select("id, external_id, payee, pending_id:raw_data->>pending_transaction_id")
    .eq("id", body.id).lt("amount", 0).maybeSingle();
  if (lookupError) return json("Could not load the transaction.", 500);
  if (!data) return json("Transaction changed. Refresh Vault and try again.", 404);

  const key = kind === "mine" ? fraudReviewKey(data) : data.payee;
  if (!validKey(key)) return json("No merchant name to trust.", 400);
  const { error } = await db.from("fraud_reviews").upsert({ kind, review_key: key });
  return error ? json("Could not save the review.", 500) : NextResponse.json({ ok: true });
}
