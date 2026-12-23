-- LeafScroll core schema. Card and book ids are deterministic content hashes made on the client,
-- so the same idea has the same id on every device.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[A-Za-z0-9_]{3,30}$'),
  display_name text,
  preferred_theme text default 'linear-violet',
  created_at timestamptz default now()
);

create table public.books (
  id uuid primary key default gen_random_uuid(),
  fingerprint_hash text unique not null, -- sha256(normalize(title) || '::' || normalize(author))
  title text not null check (char_length(title) <= 500),
  author text not null check (char_length(author) <= 300),
  pillar text not null check (pillar in ('phil','psych','hist','sci','econ','lit','strat','tech')),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz default now()
);

create table public.user_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  status text default 'ready' check (status in ('processing','ready','failed')),
  uploaded_at timestamptz default now(),
  unique (user_id, book_id)
);

create table public.idea_cards (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  pillar text not null check (pillar in ('phil','psych','hist','sci','econ','lit','strat','tech')),
  title text not null check (char_length(title) <= 120),
  -- Length limits keep the pool to short ideas, never book passages.
  core_idea text not null check (char_length(core_idea) <= 500),
  mechanism text check (char_length(mechanism) <= 700),
  example text check (char_length(example) <= 700),
  tags text[] default '{}',
  micro_quiz jsonb check (pg_column_size(micro_quiz) < 4000),
  chapter_index int,
  created_at timestamptz default now()
);
create index on public.idea_cards (book_id, chapter_index);

create table public.user_tree_nodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  card_id uuid not null references public.idea_cards(id) on delete cascade,
  planted_at timestamptz default now(),
  next_review_at timestamptz,
  recall_stage int default 0 check (recall_stage between 0 and 3), -- 0: 3-day review next, 1: 7d, 2: 21d, 3: rooted
  unique (user_id, card_id)
);
create index on public.user_tree_nodes (card_id);

create table public.counter_takes (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.idea_cards(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  tag text not null check (tag in ('contradiction', 'nuance', 'book-link', 'example')),
  body text not null check (char_length(body) between 1 and 600),
  helpful_score int not null default 0,
  created_at timestamptz default now()
);
create index on public.counter_takes (card_id, helpful_score desc);

-- One vote per person. The score is derived, so clients can never write it.
create table public.counter_take_votes (
  take_id uuid not null references public.counter_takes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (take_id, user_id)
);

create function public.count_vote() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.counter_takes set helpful_score = helpful_score + (case when tg_op = 'INSERT' then 1 else -1 end)
  where id = coalesce(new.take_id, old.take_id);
  return null;
end $$;
create trigger on_vote after insert or delete on public.counter_take_votes for each row execute function public.count_vote();

create function public.new_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username) values (new.id, 'reader_' || right(replace(new.id::text, '-', ''), 16));
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.new_profile();

alter table public.profiles enable row level security;
alter table public.books enable row level security;
alter table public.user_uploads enable row level security;
alter table public.idea_cards enable row level security;
alter table public.user_tree_nodes enable row level security;
alter table public.counter_takes enable row level security;
alter table public.counter_take_votes enable row level security;

-- Public by design: names, shared ideas, trees (for Compare Trees) and counter-takes.
create policy read_all on public.profiles for select using (true);
create policy read_all on public.books for select using (true);
create policy read_all on public.idea_cards for select using (true);
create policy read_all on public.user_tree_nodes for select using (true);
create policy read_all on public.counter_takes for select using (true);

create policy edit_own on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy add_own on public.books for insert to authenticated with check (created_by = (select auth.uid()));
create policy drop_own on public.books for delete to authenticated using (
  created_by = (select auth.uid())
  and not exists (select 1 from public.user_uploads u where u.book_id = books.id)
);
-- Only the person who contributed a book can add its cards.
create policy add_own on public.idea_cards for insert to authenticated with check (
  exists (select 1 from public.books b where b.id = book_id and b.created_by = (select auth.uid()))
);

create policy own on public.user_uploads for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy add_own on public.user_tree_nodes for insert to authenticated with check (user_id = (select auth.uid()));
create policy edit_own on public.user_tree_nodes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy drop_own on public.user_tree_nodes for delete to authenticated using (user_id = (select auth.uid()));

create policy add_own on public.counter_takes for insert to authenticated with check (user_id = (select auth.uid()) and helpful_score = 0);
create policy drop_own on public.counter_takes for delete to authenticated using (user_id = (select auth.uid()));
create policy own on public.counter_take_votes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
