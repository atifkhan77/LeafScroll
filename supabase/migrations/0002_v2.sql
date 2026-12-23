-- Notes and vines: private to their owner. They live outside user_tree_nodes, which anyone can read for Compare Trees.
-- An empty body or name marks a removal. The row stays so another device learns of it instead of uploading its old copy.

-- Everyday situations an idea helps with, for Ask your tree. Written with the card, never by its readers.
alter table public.idea_cards add column situations text[] check (cardinality(situations) <= 10 and char_length(array_to_string(situations, ' ')) <= 700);

create table public.leaf_notes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  card_id uuid not null references public.idea_cards(id) on delete cascade,
  body text not null check (char_length(body) <= 140),
  updated_at timestamptz not null default now(),
  primary key (user_id, card_id)
);
create index on public.leaf_notes (card_id);

create table public.vines (
  user_id uuid not null references public.profiles(id) on delete cascade,
  id uuid not null, -- hash of the two cards, so readers who join the same pair share it
  card_a uuid not null references public.idea_cards(id) on delete cascade,
  card_b uuid not null references public.idea_cards(id) on delete cascade,
  tag text not null check (char_length(tag) <= 100),
  name text not null check (char_length(name) <= 60),
  created_at timestamptz not null default now(), -- when it was last named or cut
  primary key (user_id, id),
  check (card_a <> card_b)
);
create index on public.vines (card_a);
create index on public.vines (card_b);

-- The latest edit wins, whatever order devices connect in. A stale write is skipped without an error.
-- Stamps come from the device, so a fast clock is held to the present and cannot block later edits.
create function public.keep_newest_note() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := least(new.updated_at, now());
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then return null; end if;
  return new;
end $$;
create trigger keep_newest before insert or update on public.leaf_notes for each row execute function public.keep_newest_note();

create function public.keep_newest_vine() returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_at := least(new.created_at, now());
  if tg_op = 'UPDATE' and new.created_at < old.created_at then return null; end if;
  return new;
end $$;
create trigger keep_newest before insert or update on public.vines for each row execute function public.keep_newest_vine();

-- Uprooting a leaf erases its note and vine names. The stamps stay, so a note written after replanting is always newer.
create function public.clear_uprooted() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.leaf_notes set body = '' where user_id = old.user_id and card_id = old.card_id and body <> '';
  update public.vines set name = '' where user_id = old.user_id and old.card_id in (card_a, card_b) and name <> '';
  return null;
end $$;
create trigger on_uproot after delete on public.user_tree_nodes for each row execute function public.clear_uprooted();

alter table public.leaf_notes enable row level security;
alter table public.vines enable row level security;
revoke all on public.leaf_notes, public.vines from anon;
grant select, insert, update, delete on public.leaf_notes, public.vines to authenticated;
create policy own on public.leaf_notes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.vines for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
