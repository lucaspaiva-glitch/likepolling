import { NextResponse } from "next/server";
import { fraudReviewKey, merchantTrustKey } from "@/lib/cfo-flags";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/db/server";

const json = (error: string, status: number) => NextResponse.json({ error }, { status });
const validKey = (key: unknown): key is string =>
  typeof key === "string" && !!key.trim() && key.length <= 512;
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
const isList = (values: unknown, valid: (value: unknown) => value is string): values is string[] =>
  Array.isArray(values) && values.length > 0 && values.every(valid);
const cardFields = "id, external_id, payee, descriptor:raw_data->>name, pending_id:raw_data->>pending_transaction_id";

function batches(values: string[]) {
  const chunks: string[][] = [];
  let size = 0;
  for (const value of Array.from(new Set(values))) {
    const length = new URLSearchParams([["", value]]).toString().length + 6;
    if (!chunks.length || size + length > 4_000) {
      chunks.push([]);
      size = 0;
    }
    chunks[chunks.length - 1].push(value);
    size += length;
  }
  return chunks;
}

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
    if (kind === "mine" && "keys" in body) {
      if (!isList(body.keys, validKey)) return json("Invalid review keys.", 400);
      for (const keys of batches(body.keys)) {
        const { error } = await db.from("fraud_reviews").delete().eq("kind", kind).in("review_key", keys);
        if (error) return json("Could not finish undoing the reviews. Try again.", 500);
      }
      return NextResponse.json({ ok: true });
    }
    if (!validKey(body.key)) return json("Invalid review key.", 400);
    const { error } = await db.from("fraud_reviews").delete().eq("kind", kind).eq("review_key", body.key);
    return error ? json("Could not undo the review.", 500) : NextResponse.json({ ok: true });
  }

  if (kind === "mine" && "ids" in body) {
    if (!isList(body.ids, validId)) return json("Invalid transaction IDs.", 400);
    const keys = new Set<string>();
    for (const ids of batches(body.ids)) {
      const { data, error } = await db.from("transactions").select(cardFields).in("id", ids).lt("amount", 0);
      if (error) return json("Could not load the transactions.", 500);
      if (data.length !== ids.length) return json("A transaction changed. Refresh Vault and try again.", 404);
      for (const row of data) keys.add(fraudReviewKey(row));
    }
    const { data, error } = await db.from("fraud_reviews")
      .upsert(Array.from(keys, (review_key) => ({ kind, review_key })), {
        onConflict: "kind,review_key", ignoreDuplicates: true,
      }).select("review_key");
    return error ? json("Could not save the reviews.", 500)
      : NextResponse.json({ keys: (data ?? []).map((row) => row.review_key) });
  }

  if (!validId(body.id)) {
    return json("Invalid transaction ID.", 400);
  }
  const { data, error: lookupError } = await db.from("transactions")
    .select(cardFields)
    .eq("id", body.id).lt("amount", 0).maybeSingle();
  if (lookupError) return json("Could not load the transaction.", 500);
  if (!data) return json("Transaction changed. Refresh Vault and try again.", 404);

  const key = kind === "mine" ? fraudReviewKey(data) : merchantTrustKey(data.payee, data.descriptor) || data.payee;
  if (!validKey(key)) return json("No merchant name to trust.", 400);
  const { error } = await db.from("fraud_reviews").upsert({ kind, review_key: key });
  return error ? json("Could not save the review.", 500) : NextResponse.json({ ok: true });
}
