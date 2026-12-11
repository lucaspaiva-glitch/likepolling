alter table public.youtube_music_chart add column if not exists genre text;
alter table public.youtube_music_chart_history add column if not exists genre text;

create or replace function public.replace_youtube_music_chart(payload jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.youtube_music_chart t
   where t.country_code in (select distinct e->>'country_code' from jsonb_array_elements(payload) e)
      or t.country_code not in (select country_code from public.youtube_active_users);

  insert into public.youtube_music_chart (country_code, rank, video_id, title, channel_id, channel_title,
                                          category_id, thumbnail_url, view_count, like_count, comment_count,
                                          published_at, fetched_at, genre)
  select r.country_code, r.rank, r.video_id, r.title, r.channel_id, r.channel_title,
         r.category_id, r.thumbnail_url, r.view_count, r.like_count, r.comment_count,
         r.published_at, now(), r.genre
    from jsonb_to_recordset(payload) as r(country_code char(2), rank smallint, video_id text, title text,
                                          channel_id text, channel_title text, category_id text,
                                          thumbnail_url text, view_count bigint, like_count bigint,
                                          comment_count bigint, published_at timestamptz, genre text);
  get diagnostics n = row_count;
  return n;
end;
$$;
