create table public.marketing_videos (
  country_code     text        not null check (country_code ~ '^[A-Z]{2}$'),
  rank             smallint    not null check (rank between 1 and 50),
  video_id         text        not null,
  title            text        not null,
  channel_id       text        not null,
  channel_title    text        not null,
  channel_country  text        check (channel_country ~ '^[A-Z]{2}$'),
  thumbnail_url    text,
  view_count       bigint,
  like_count       bigint,
  published_at     timestamptz,
  views_per_hour   bigint,
  fetched_at       timestamptz not null default now(),
  primary key (country_code, rank)
);

create function public.replace_marketing_videos(markets text[], videos jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.marketing_videos where country_code = any(markets);
  insert into public.marketing_videos (country_code, rank, video_id, title, channel_id, channel_title, channel_country,
                                      thumbnail_url, view_count, like_count, published_at, views_per_hour)
  select r.country_code, r.rank, r.video_id, r.title, r.channel_id, r.channel_title, r.channel_country,
         r.thumbnail_url, r.view_count, r.like_count, r.published_at, r.views_per_hour
    from jsonb_to_recordset(videos) as r(country_code text, rank smallint, video_id text, title text, channel_id text,
                                         channel_title text, channel_country text, thumbnail_url text, view_count bigint,
                                         like_count bigint, published_at timestamptz, views_per_hour bigint)
    where r.country_code = any(markets);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.replace_marketing_videos(text[], jsonb) from public, anon, authenticated;
grant execute on function public.replace_marketing_videos(text[], jsonb) to service_role;

alter table public.marketing_videos enable row level security;
create policy "Public read access" on public.marketing_videos for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.marketing_videos from anon, authenticated;
grant select on public.marketing_videos to anon, authenticated;
grant select, insert, update, delete on public.marketing_videos to service_role;
