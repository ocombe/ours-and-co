-- Menus: only "midi" and "soir" (and the girls' part); no more weekend lunches apart.
-- Weekend lunches become lunches, their count joins the lunches to cover.

update public.menu_items set kind = 'midi' where kind = 'weekend';
update public.menus set need_midi = need_midi + need_weekend, need_weekend = 0;

-- Kept for phones still on the previous version until they update (they send it),
-- but always 0 now.
alter table public.menus alter column need_weekend set default 0;

-- A phone still on the previous version may send kind 'weekend': store it as 'midi'.
create function private.menu_item_no_weekend()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'weekend' then
    new.kind := 'midi';
  end if;
  return new;
end;
$$;

create trigger menu_items_no_weekend before insert or update of kind on public.menu_items
  for each row execute function private.menu_item_no_weekend();

alter table public.menu_items drop constraint menu_items_kind_check;
alter table public.menu_items add constraint menu_items_kind_check check (kind in ('midi', 'soir', 'kids'));

-- From a chat: no more 'weekend'; a dish covers the same number of meals whatever the kind.
create or replace function claude.add_to_menu(p_dish text, p_kind text default null)
returns public.menu_items
language plpgsql
set search_path = ''
as $$
declare
  d public.dishes;
  m public.menus;
  k text;
  it public.menu_items;
begin
  d := claude.dish_by_name(p_dish);
  select * into m from public.menus order by starts_on desc limit 1;
  if m.id is null then
    raise exception 'Aucun menu : crée d''abord la semaine dans l''appli';
  end if;
  k := coalesce(p_kind, case when d.kids_only then 'kids' when d.usual_moment = 'midi' then 'midi' else 'soir' end);
  if k = 'weekend' then
    k := 'midi';
  end if;
  insert into public.menu_items (menu_id, dish_id, label, kind, meals, source)
  values (m.id, d.id, d.name, k, d.meals_covered, 'manual')
  returning * into it;
  return it;
end;
$$;

revoke all on function claude.add_to_menu(text, text) from public, anon, authenticated;

-- Eating a part: always 2 people (no more weekend lunches for 4).
create or replace function public.eat_part(p_item bigint, p_on date)
returns public.menu_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  it public.menu_items;
  usual text;
begin
  update public.menu_items set eaten = eaten + 1
  where id = p_item and eaten < meals
  returning * into it;
  if it.id is null then
    raise exception 'Toutes les parts sont déjà mangées';
  end if;
  select usual_moment into usual from public.dishes where id = it.dish_id;
  insert into public.history (dish_id, label, eaten_on, moment, people, menu_item_id)
  values (
    it.dish_id, it.label, p_on,
    case when it.kind = 'soir' or (it.kind = 'kids' and usual is distinct from 'midi') then 'soir' else 'midi' end,
    2,
    it.id);
  return it;
end;
$$;
