-- Phones not yet updated send category names that were renamed: translate them.
create or replace function private.normalize_aisle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.aisle is not null and not exists (select 1 from public.aisles where name = new.aisle) then
    new.aisle := case new.aisle
      when 'Crèmerie & fromages' then 'Frais'
      when 'Boucherie & volaille' then 'Viande'
      when 'Fruits & légumes' then 'Fruits & Légumes'
      when 'Maison & bricolage' then 'Maison & Jardin'
      else null end;
    -- Only if that category still exists (it may have been renamed in the app since).
    if new.aisle is not null and not exists (select 1 from public.aisles where name = new.aisle) then
      new.aisle := null;
    end if;
  end if;
  return new;
end;
$$;
