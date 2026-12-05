-- Categories: FamilyWall's list and order (from the household's FamilyWall app), plus the
-- three Ours & Co added (Épicerie sucrée, Apéritif, Pharmacie) and "Non classé" last.
-- Renames follow on items and products (ON UPDATE CASCADE).

update public.aisles set name = 'Fruits & Légumes', icon = '🍎' where key = 'fruits';
update public.aisles set name = 'Viande', icon = '🍖' where key = 'boucherie';
update public.aisles set icon = '❄️' where key = 'surgeles';
update public.aisles set icon = '🧃' where key = 'boissons';
update public.aisles set icon = '🥜' where key = 'epicerie-salee';
update public.aisles set icon = '🐶' where key = 'animaux';
update public.aisles set name = 'Maison & Jardin', icon = '🏡' where key = 'maison';

insert into public.aisles (key, name, icon, color) values
  ('conserves',      'Conserves',           '🥫', '#e65100'),
  ('plats-cuisines', 'Plats cuisinés',      '🍛', '#f4511e'),
  ('sauces',         'Sauces & Condiments', '🧂', '#8d6e63'),
  ('petit-dejeuner', 'Petit-déjeuner',      '🥐', '#f9a825'),
  ('biscuits',       'Biscuits & Gâteaux',  '🍪', '#bf8040'),
  ('confiserie',     'Confiserie',          '🍫', '#6d4c41'),
  ('dessert',        'Dessert',             '🍦', '#f06292'),
  ('bebe',           'Bébé',                '🍼', '#90caf9'),
  ('charcuterie',    'Charcuterie',         '🥓', '#ad1457'),
  ('papeterie',      'Papeterie',           '📝', '#5e35b1');

update public.aisles a set position = o.position
from (values
  ('fruits', 1), ('boucherie', 2), ('poissonnerie', 3), ('boulangerie', 4), ('frais', 5), ('surgeles', 6),
  ('boissons', 7), ('feculents', 8), ('epicerie-salee', 9), ('epicerie-sucree', 10), ('aperitif', 11),
  ('conserves', 12), ('plats-cuisines', 13), ('sauces', 14), ('petit-dejeuner', 15), ('biscuits', 16),
  ('confiserie', 17), ('dessert', 18), ('beaute', 19), ('pharmacie', 20), ('bebe', 21), ('entretien', 22),
  ('animaux', 23), ('maison', 24), ('charcuterie', 25), ('papeterie', 26), ('non-classe', 99)
) as o(key, position)
where a.key = o.key;

-- Ham and bacon now have their own category.
update public.list_items set aisle = 'Charcuterie' where aisle = 'Viande' and label in ('Jambon', 'Talon de jambon');
update public.ingredients set aisle = 'Charcuterie' where name = 'Lardons';
