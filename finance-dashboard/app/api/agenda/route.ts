import { NextResponse } from "next/server";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/db/server";
import { AGENDA_COLUMNS, loadAgenda, toItem } from "@/lib/agenda-store";

export const dynamic = "force-dynamic";

// Walt and Arnold call this (behind Vault's Basic Auth) when they create or finish a job:
//   POST  {label, plan, who, approval?, recurring?}  adds a job
//   PATCH {id | label, done: true | false}           crosses a job off (or reopens it)
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null);

export async function GET() {
  return NextResponse.json(await loadAgenda());
}

export async function POST(req: Request) {
  if (!isSupabaseConfigured()) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const label = text(body.label, 120);
  const plan = text(body.plan, 600);
  const who = text(body.who, 200);
  if (!label || !plan || !who) return NextResponse.json({ error: "label, plan and who are required" }, { status: 400 });
  const approval = body.approval == null ? null : text(body.approval, 400);
  if (body.approval != null && !approval) return NextResponse.json({ error: "approval must be text up to 400 characters" }, { status: 400 });

  const { data, error } = await getServerSupabase()
    .from("agenda_items")
    .insert({ label, plan, who, approval, recurring: body.recurring === true })
    .select(AGENDA_COLUMNS)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: error.code === "23505" ? 409 : 500 });
  return NextResponse.json(toItem(data), { status: 201 });
}

export async function PATCH(req: Request) {
  if (!isSupabaseConfigured()) return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = text(body.id, 64);
  const label = text(body.label, 120);
  if ((!id && !label) || typeof body.done !== "boolean") {
    return NextResponse.json({ error: "id or label, and done (true or false), are required" }, { status: 400 });
  }
  const db = getServerSupabase();
  let target = id;
  if (!target) {
    // A label can repeat across finished jobs: finish the open one, or reopen the latest finished one.
    const pick = db.from("agenda_items").select("id").eq("label", label!);
    const { data: row, error } = await (body.done
      ? pick.is("done_at", null)
      : pick.not("done_at", "is", null).order("done_at", { ascending: false })
    ).limit(1).maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    target = row?.id ?? null;
  }
  if (!target) return NextResponse.json({ error: "No agenda item with that id or label" }, { status: 404 });
  const { data, error } = await db
    .from("agenda_items")
    .update({ done_at: body.done ? new Date().toISOString() : null })
    .eq("id", target)
    .select(AGENDA_COLUMNS)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: error.code === "23505" ? 409 : 500 });
  if (!data) return NextResponse.json({ error: "No agenda item with that id or label" }, { status: 404 });
  return NextResponse.json(toItem(data));
}
