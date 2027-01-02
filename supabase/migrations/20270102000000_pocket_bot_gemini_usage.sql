-- Daily per-key / video-fallback / global Gemini caps and anonymous daily usage telemetry for Pocket Bot.
-- Zero PII, zero raw license keys, zero message text.

-- 1. Extend pocket_bot_chat_rate_limits scope check to allow daily UTC cap scopes.
alter table public.pocket_bot_chat_rate_limits
  drop constraint if exists pocket_bot_chat_rate_limits_scope_check;

alter table public.pocket_bot_chat_rate_limits
  add constraint pocket_bot_chat_rate_limits_scope_check
  check (scope in ('license', 'ip', 'daily_license', 'daily_video', 'daily_global'));

-- 2. Anonymous daily aggregate usage per UTC day and model.
create table if not exists public.pocket_bot_gemini_usage_daily (
  day date not null,
  model text not null,
  calls integer not null default 0 check (calls >= 0),
  cap_hits integer not null default 0 check (cap_hits >= 0),
  video_calls integer not null default 0 check (video_calls >= 0),
  prompt_tokens bigint not null default 0 check (prompt_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  estimated_cost_usd numeric(12, 6) not null default 0 check (estimated_cost_usd >= 0),
  updated_at timestamptz not null default now(),
  primary key (day, model)
);

alter table public.pocket_bot_gemini_usage_daily enable row level security;
revoke all on public.pocket_bot_gemini_usage_daily from public, anon, authenticated;
grant all on public.pocket_bot_gemini_usage_daily to service_role;

-- 3. Hashed-key daily counter for unique active-buyer counts and cost per active buyer (no raw keys, no PII).
create table if not exists public.pocket_bot_gemini_usage_keys_daily (
  day date not null,
  key_hash text not null,
  calls integer not null default 0 check (calls >= 0),
  cap_hits integer not null default 0 check (cap_hits >= 0),
  video_calls integer not null default 0 check (video_calls >= 0),
  prompt_tokens bigint not null default 0 check (prompt_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  estimated_cost_usd numeric(12, 6) not null default 0 check (estimated_cost_usd >= 0),
  updated_at timestamptz not null default now(),
  primary key (day, key_hash)
);

create index if not exists pocket_bot_gemini_usage_keys_daily_day_idx
  on public.pocket_bot_gemini_usage_keys_daily (day);

alter table public.pocket_bot_gemini_usage_keys_daily enable row level security;
revoke all on public.pocket_bot_gemini_usage_keys_daily from public, anon, authenticated;
grant all on public.pocket_bot_gemini_usage_keys_daily to service_role;

-- 4. Idempotent RPC helper to atomically increment daily model and hashed-key counters.
create or replace function public.record_pocket_bot_gemini_usage(
  p_day date,
  p_model text,
  p_key_hash text default null,
  p_calls integer default 0,
  p_cap_hits integer default 0,
  p_video_calls integer default 0,
  p_prompt_tokens bigint default 0,
  p_output_tokens bigint default 0,
  p_estimated_cost_usd numeric default 0
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_model text := coalesce(nullif(trim(p_model), ''), 'unknown');
  v_calls integer := greatest(0, coalesce(p_calls, 0));
  v_cap_hits integer := greatest(0, coalesce(p_cap_hits, 0));
  v_video_calls integer := greatest(0, coalesce(p_video_calls, 0));
  v_prompt_tokens bigint := greatest(0, coalesce(p_prompt_tokens, 0));
  v_output_tokens bigint := greatest(0, coalesce(p_output_tokens, 0));
  v_cost numeric(12, 6) := greatest(0, coalesce(p_estimated_cost_usd, 0));
begin
  insert into public.pocket_bot_gemini_usage_daily (
    day, model, calls, cap_hits, video_calls, prompt_tokens, output_tokens, estimated_cost_usd, updated_at
  )
  values (
    p_day, v_model, v_calls, v_cap_hits, v_video_calls, v_prompt_tokens, v_output_tokens, v_cost, now()
  )
  on conflict (day, model) do update
  set calls = public.pocket_bot_gemini_usage_daily.calls + excluded.calls,
      cap_hits = public.pocket_bot_gemini_usage_daily.cap_hits + excluded.cap_hits,
      video_calls = public.pocket_bot_gemini_usage_daily.video_calls + excluded.video_calls,
      prompt_tokens = public.pocket_bot_gemini_usage_daily.prompt_tokens + excluded.prompt_tokens,
      output_tokens = public.pocket_bot_gemini_usage_daily.output_tokens + excluded.output_tokens,
      estimated_cost_usd = public.pocket_bot_gemini_usage_daily.estimated_cost_usd + excluded.estimated_cost_usd,
      updated_at = now();

  if p_key_hash is not null and length(trim(p_key_hash)) > 0 then
    insert into public.pocket_bot_gemini_usage_keys_daily (
      day, key_hash, calls, cap_hits, video_calls, prompt_tokens, output_tokens, estimated_cost_usd, updated_at
    )
    values (
      p_day, trim(p_key_hash), v_calls, v_cap_hits, v_video_calls, v_prompt_tokens, v_output_tokens, v_cost, now()
    )
    on conflict (day, key_hash) do update
    set calls = public.pocket_bot_gemini_usage_keys_daily.calls + excluded.calls,
        cap_hits = public.pocket_bot_gemini_usage_keys_daily.cap_hits + excluded.cap_hits,
        video_calls = public.pocket_bot_gemini_usage_keys_daily.video_calls + excluded.video_calls,
        prompt_tokens = public.pocket_bot_gemini_usage_keys_daily.prompt_tokens + excluded.prompt_tokens,
        output_tokens = public.pocket_bot_gemini_usage_keys_daily.output_tokens + excluded.output_tokens,
        estimated_cost_usd = public.pocket_bot_gemini_usage_keys_daily.estimated_cost_usd + excluded.estimated_cost_usd,
        updated_at = now();
  end if;
end;
$$;

revoke all on function public.record_pocket_bot_gemini_usage(date, text, text, integer, integer, integer, bigint, bigint, numeric) from public, anon, authenticated;
grant execute on function public.record_pocket_bot_gemini_usage(date, text, text, integer, integer, integer, bigint, bigint, numeric) to service_role;
