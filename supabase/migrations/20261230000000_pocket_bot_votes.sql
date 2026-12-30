-- Community vote for the next Pocket Bot: one row per vote, no login or personal data.
create table if not exists pocket_bot_votes (
  id bigint generated always as identity primary key,
  choice text not null check (char_length(choice) between 1 and 60),
  created_at timestamptz not null default now()
);

alter table pocket_bot_votes enable row level security;

create policy "anyone can read votes" on pocket_bot_votes
  for select to anon using (true);

create policy "anyone can vote" on pocket_bot_votes
  for insert to anon with check (true);
