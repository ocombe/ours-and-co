-- Categories of the lists ("rayons"), editable in the app: name, icon, colour, order.
-- The built-in ones have a key, used by the automatic guess (src/aisles.ts), so they can be
-- renamed freely. Items and products keep the category's name (renames follow, ON UPDATE CASCADE).

create table public.aisles (
  id          bigint generated always as identity primary key,
  key         text unique,
  name        text not null unique check (length(trim(name)) > 0),
  icon        text not null default '🏷️',
  color       text not null default '#9e9e9e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position    integer not null default 50,
  created_at  timestamptz not null default now()
);

insert into public.aisles (key, name, icon, color, position) values
  ('fruits',          'Fruits & légumes',      '🥕', '#43a047', 1),
  ('boulangerie',     'Boulangerie',           '🍞', '#c68a3c', 2),
  ('boucherie',       'Boucherie & volaille',  '🥩', '#c0392b', 3),
  ('poissonnerie',    'Poissonnerie',          '🐟', '#2e86c1', 4),
  ('frais',           'Frais',                 '🥛', '#5dade2', 5),
  ('feculents',       'Pâtes, Riz, Féculents', '🌾', '#d4a72c', 6),
  ('epicerie-salee',  'Épicerie salée',        '🧂', '#a0522d', 7),
  ('epicerie-sucree', 'Épicerie sucrée',       '🍪', '#d2691e', 8),
  ('aperitif',        'Apéritif',              '🥜', '#b8860b', 9),
  ('surgeles',        'Surgelés',              '🧊', '#26c6da', 10),
  ('boissons',        'Boissons',              '🥤', '#8e44ad', 11),
  ('beaute',          'Beauté & Hygiène',      '🧴', '#e91e63', 12),
  ('entretien',       'Entretien',             '🧼', '#26a69a', 13),
  ('animaux',         'Animaux',               '🐾', '#795548', 14),
  ('maison',          'Maison & bricolage',    '🔨', '#607d8b', 15),
  ('pharmacie',       'Pharmacie',             '💊', '#ef5350', 16),
  ('non-classe',      'Non classé',            '🏷️', '#9e9e9e', 99);

-- Former categories: renamed, or split (re-classified one by one).
update public.list_items set aisle = 'Frais' where aisle = 'Crèmerie & fromages';
update public.ingredients set aisle = 'Frais' where aisle = 'Crèmerie & fromages';
update public.list_items set aisle = case
    when label in ('Torsades', 'Raviolis frais') then 'Pâtes, Riz, Féculents'
    when label = 'Fond de veau' then 'Épicerie salée'
    when label = 'Farine' then 'Épicerie sucrée'
    when label in ('Pâte brisée', 'Pâte feuilletée', 'Feuille de brick') then 'Frais'
    when label in ('Papier toilette', 'Pastilles lave vaisselle', 'Sac poubelle 30L', 'Sac poubelle 20L') then 'Entretien'
    else 'Non classé' end
  where aisle in ('Épicerie', 'Hygiène & maison', 'Autre');
update public.ingredients set aisle = case
    when name = 'Torsades' then 'Pâtes, Riz, Féculents'
    when name = 'Fond de veau' then 'Épicerie salée'
    else 'Épicerie salée' end
  where aisle in ('Épicerie', 'Hygiène & maison', 'Autre');
-- Anything else unknown: back to the automatic guess.
update public.list_items set aisle = null where aisle is not null and aisle not in (select name from public.aisles);
update public.ingredients set aisle = null where aisle is not null and aisle not in (select name from public.aisles);

alter table public.list_items
  add constraint list_items_aisle_fkey foreign key (aisle) references public.aisles (name) on update cascade on delete set null;
alter table public.ingredients
  add constraint ingredients_aisle_fkey foreign key (aisle) references public.aisles (name) on update cascade on delete set null;
create index list_items_aisle_idx on public.list_items (aisle);
create index ingredients_aisle_idx on public.ingredients (aisle);

alter table public.aisles enable row level security;
create policy household_all on public.aisles
  for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
revoke all on public.aisles from anon;
grant select, insert, update, delete on public.aisles to authenticated;

alter publication supabase_realtime add table public.aisles;

-- Lists: shopping lists are sorted by category; other lists (trip, gift ideas…) need not be.
alter table public.lists add column by_aisle boolean not null default true;

-- Phones still on the previous version send the former names: translate them, or leave
-- the category to the automatic guess, rather than refusing the item.
create function private.normalize_aisle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.aisle is not null and not exists (select 1 from public.aisles where name = new.aisle) then
    new.aisle := case new.aisle when 'Crèmerie & fromages' then 'Frais' else null end;
  end if;
  return new;
end;
$$;

create trigger list_items_normalize_aisle before insert or update of aisle on public.list_items
  for each row execute function private.normalize_aisle();
create trigger ingredients_normalize_aisle before insert or update of aisle on public.ingredients
  for each row execute function private.normalize_aisle();
