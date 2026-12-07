create table public.marketing_news (
  source text not null,
  link text not null check (link like 'https://%' and length(link) <= 2000),
  title text not null,
  published_at timestamptz not null,
  primary key (source, link)
);

create function public.replace_marketing_news(stories jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.marketing_news t
   where t.source in (select e->>'source' from jsonb_array_elements(stories) e);
  insert into public.marketing_news (source, link, title, published_at)
  select r.source, r.link, r.title, r.published_at
    from jsonb_to_recordset(stories) as r(source text, link text, title text, published_at timestamptz);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.replace_marketing_news(jsonb) from public, anon, authenticated;
grant execute on function public.replace_marketing_news(jsonb) to service_role;

alter table public.marketing_news enable row level security;
create policy "Public read access" on public.marketing_news for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.marketing_news from anon, authenticated;
grant select on public.marketing_news to anon, authenticated;
grant select, insert, delete on public.marketing_news to service_role;
