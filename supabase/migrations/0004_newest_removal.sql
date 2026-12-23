-- Two corrections to 0003: a removal that arrives late no longer replaces a newer one, and none is dated in the future.
create or replace function public.apply_uproot() returns trigger language plpgsql security definer set search_path = '' as $$
declare planted timestamptz;
begin
  select n.planted_at into planted from public.user_tree_nodes n where n.user_id = new.user_id and n.card_id = new.card_id;
  -- A device with a fast clock can have planted the leaf "tomorrow". Its removal may then carry that same time, or the leaf could never go.
  new.at := least(new.at, greatest(now(), planted));
  if planted > new.at then return null; end if;
  delete from public.user_tree_nodes n where n.user_id = new.user_id and n.card_id = new.card_id;
  if found then
    -- The delete has already written this row through remember_uproot, so only the time is left to set.
    update public.uprooted u set at = new.at where u.user_id = new.user_id and u.card_id = new.card_id;
    return null;
  end if;
  if exists (select 1 from public.uprooted u where u.user_id = new.user_id and u.card_id = new.card_id and u.at >= new.at) then return null; end if;
  return new;
end $$;
