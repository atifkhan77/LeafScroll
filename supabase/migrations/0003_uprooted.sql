-- Remembers removed leaves, so a device that still holds one drops it instead of uploading it again.
create table public.uprooted (
  user_id uuid not null references public.profiles(id) on delete cascade,
  card_id uuid not null references public.idea_cards(id) on delete cascade,
  at timestamptz not null default now(), -- when it was removed, by the device's clock
  primary key (user_id, card_id)
);
create index on public.uprooted (card_id);

-- Recording a removal removes the leaf, unless it was planted again since.
create function public.apply_uproot() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_tree_nodes n where n.user_id = new.user_id and n.card_id = new.card_id and n.planted_at > new.at) then
    return null;
  end if;
  delete from public.user_tree_nodes n where n.user_id = new.user_id and n.card_id = new.card_id;
  if not found then return new; end if;
  -- The delete has already written this row through remember_uproot, so only the time is left to set.
  update public.uprooted u set at = new.at where u.user_id = new.user_id and u.card_id = new.card_id;
  return null;
end $$;
create trigger apply_uproot before insert on public.uprooted for each row execute function public.apply_uproot();

-- Devices on an older version delete the leaf without recording it. The guards let accounts and books be deleted.
create function public.remember_uproot() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles p where p.id = old.user_id) and exists (select 1 from public.idea_cards c where c.id = old.card_id) then
    insert into public.uprooted (user_id, card_id, at) values (old.user_id, old.card_id, greatest(old.planted_at, now())) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger remember_uproot after delete on public.user_tree_nodes for each row execute function public.remember_uproot();

-- A copy planted before the removal is stale and is skipped without an error. One planted later clears the record.
create function public.refuse_uprooted() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.uprooted u where u.user_id = new.user_id and u.card_id = new.card_id and u.at >= new.planted_at) then return null; end if;
  delete from public.uprooted u where u.user_id = new.user_id and u.card_id = new.card_id;
  return new;
end $$;
create trigger refuse_uprooted before insert on public.user_tree_nodes for each row execute function public.refuse_uprooted();

alter table public.uprooted enable row level security;
revoke all on public.uprooted from anon;
grant select, insert, update, delete on public.uprooted to authenticated;
create policy own on public.uprooted for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
