-- Tasks: things to do, for one member, the other or both, with an optional due date,
-- an optional reminder (a push notification at a set time) and an optional repetition.
--   "Étendre la lessive aujourd'hui à 11 h" (for Olivier, reminder at 11:00)
--   "Faire les devoirs des fiches" (both, every Saturday at 14:00)
--   "Finir la liste de cadeaux" (both, due on 15 December, no reminder)

-- ---------------------------------------------------------------- categories
create table public.task_categories (
  id          bigint generated always as identity primary key,
  name        text not null unique check (length(trim(name)) > 0),
  icon        text not null default '🏷️',
  color       text not null default '#9e9e9e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position    integer not null default 50,
  created_at  timestamptz not null default now()
);

insert into public.task_categories (name, icon, color, position) values
  ('Maison',   '🏠', '#43a047', 1),
  ('Enfants',  '👧', '#f06292', 2),
  ('École',    '🎒', '#5e35b1', 3),
  ('Courses',  '🛒', '#d4a72c', 4),
  ('Papiers',  '📄', '#607d8b', 5),
  ('Santé',    '🩺', '#ef5350', 6),
  ('Voiture',  '🚗', '#2e86c1', 7),
  ('Cadeaux',  '🎁', '#ad1457', 8);

-- ---------------------------------------------------------------- tasks
create table public.tasks (
  id             bigint generated always as identity primary key,
  title          text not null check (length(trim(title)) > 0),
  note           text,
  category_id    bigint references public.task_categories (id) on delete set null,
  -- Members it is for (auth user ids); several = for each of them.
  assignees      uuid[] not null default '{}',
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  -- Due date; with a time unless due_all_day.
  due_at         timestamptz,
  due_all_day    boolean not null default true,
  -- Next reminder (push notification to the assignees).
  remind_at      timestamptz,
  -- The reminder time already notified (so it is sent once), and the secret that lets
  -- the notification's buttons ("Fait", "Dans 1 h") act without signing in.
  reminded_for   timestamptz,
  action_token   uuid,
  -- Repetition: every N days / weeks / months, from the planned date (every Saturday)
  -- or from when it was done (3 weeks after the last time).
  repeat_every   integer check (repeat_every is null or repeat_every between 1 and 365),
  repeat_unit    text check (repeat_unit in ('day', 'week', 'month')),
  repeat_from    text not null default 'schedule' check (repeat_from in ('schedule', 'done')),
  done           boolean not null default false,
  done_at        timestamptz,
  done_by        uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((repeat_every is null) = (repeat_unit is null))
);

create index tasks_category_idx on public.tasks (category_id);
create index tasks_remind_idx on public.tasks (remind_at) where not done;

create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

-- A new reminder time is notified again.
create function private.task_reset_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.remind_at is distinct from old.remind_at then
    new.reminded_for := null;
    new.action_token := null;
  end if;
  return new;
end;
$$;

create trigger tasks_reset_reminder before update of remind_at on public.tasks
  for each row execute function private.task_reset_reminder();

alter table public.tasks enable row level security;
alter table public.task_categories enable row level security;
create policy household_all on public.tasks
  for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
create policy household_all on public.task_categories
  for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
revoke all on public.tasks, public.task_categories from anon;
grant select, insert, update, delete on public.tasks, public.task_categories to authenticated;

alter publication supabase_realtime add table public.tasks, public.task_categories;

-- ---------------------------------------------------------------- done / snooze
-- One step of a repetition, keeping the wall-clock time in Paris (14:00 stays 14:00
-- across daylight saving changes).
create function private.task_step(p_at timestamptz, p_every integer, p_unit text)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select ((p_at at time zone 'Europe/Paris') + case p_unit
      when 'day' then make_interval(days => p_every)
      when 'week' then make_interval(weeks => p_every)
      else make_interval(months => p_every) end) at time zone 'Europe/Paris';
$$;

-- Mark a task done: a one-off task is done; a repeated one moves to its next date.
create function private.task_complete(p_task bigint, p_by uuid)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  anchor timestamptz;
  next_at timestamptz;
  shift interval;
begin
  select * into t from public.tasks where id = p_task for update;
  if t.id is null then
    raise exception 'Tâche introuvable';
  end if;
  if t.repeat_every is null then
    update public.tasks set done = true, done_at = now(), done_by = p_by where id = p_task returning * into t;
    return t;
  end if;

  anchor := coalesce(t.remind_at, t.due_at);
  if anchor is null then
    -- Repeated without any date: nothing to move, it stays to do.
    update public.tasks set done_at = now(), done_by = p_by where id = p_task returning * into t;
    return t;
  end if;
  if t.repeat_from = 'done' then
    -- Same time of day, N days / weeks / months after today.
    next_at := private.task_step(
      ((now() at time zone 'Europe/Paris')::date + (anchor at time zone 'Europe/Paris')::time) at time zone 'Europe/Paris',
      t.repeat_every, t.repeat_unit);
  else
    next_at := private.task_step(anchor, t.repeat_every, t.repeat_unit);
    while next_at <= now() loop
      next_at := private.task_step(next_at, t.repeat_every, t.repeat_unit);
    end loop;
  end if;
  shift := next_at - anchor;
  update public.tasks
  set remind_at = remind_at + shift,
      due_at = due_at + shift,
      done = false,
      done_at = now(),
      done_by = p_by
  where id = p_task
  returning * into t;
  return t;
end;
$$;

revoke execute on function private.task_complete(bigint, uuid) from public, anon;
-- Called by public.complete_task, which runs as the member (the private schema is not exposed by the API).
grant execute on function private.task_complete(bigint, uuid) to authenticated;

-- From the app: mark done (members only, through RLS of the read below).
create function public.complete_task(p_task bigint)
returns public.tasks
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from public.tasks where id = p_task) then
    raise exception 'Tâche introuvable';
  end if;
  return private.task_complete(p_task, (select auth.uid()));
end;
$$;

revoke execute on function public.complete_task(bigint) from public, anon;
grant execute on function public.complete_task(bigint) to authenticated;

-- From a notification's buttons, without signing in: the reminder's secret token is the
-- proof. 'done' marks it done, 'snooze' reminds again in an hour. The token is used once.
create function public.task_action(p_task bigint, p_token uuid, p_action text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
begin
  select * into t from public.tasks where id = p_task and action_token = p_token and p_token is not null;
  if t.id is null then
    return false;
  end if;
  if p_action = 'done' then
    perform private.task_complete(p_task, t.assignees[1]);
  elsif p_action = 'snooze' then
    update public.tasks set remind_at = now() + interval '1 hour' where id = p_task;
  else
    return false;
  end if;
  update public.tasks set action_token = null where id = p_task;
  return true;
end;
$$;

revoke execute on function public.task_action(bigint, uuid, text) from public;
grant execute on function public.task_action(bigint, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------- reminders
-- The reminders due now, for the Edge Function send-push (service role only): one
-- notification per task, to the assignees' phones (everyone's when none is set).
create function public.task_take_reminders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  with due as (
    update public.tasks
    set reminded_for = remind_at, action_token = gen_random_uuid()
    where not done and remind_at is not null and remind_at <= now() + interval '30 seconds'
      and reminded_for is distinct from remind_at
    returning *
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'task_id', d.id,
    'token', d.action_token,
    'title', d.title,
    'body', concat_ws(' · ',
      nullif(d.note, ''),
      case when d.due_at is not null and d.due_at < now() then 'en retard' end,
      'pour ' || coalesce((
        select string_agg(m.display_name, ' et ' order by m.display_name)
        from public.members m where m.user_id = any (d.assignees)), 'tout le monde')),
    'subscriptions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'endpoint', s.endpoint, 'keys', jsonb_build_object('p256dh', s.p256dh, 'auth', s.auth))), '[]'::jsonb)
      from public.push_subscriptions s
      where cardinality(d.assignees) = 0 or s.user_id = any (d.assignees))
  )), '[]'::jsonb)
  into result
  from due d;
  return result;
end;
$$;

revoke execute on function public.task_take_reminders() from public, anon, authenticated;
grant execute on function public.task_take_reminders() to service_role;

-- Every minute (pg_cron, already scheduled): call send-push when a shopping group or a
-- reminder is due.
create or replace function private.push_flush()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from private.push_queue
    group by list_id, added_by
    having max(created_at) < now() - interval '50 seconds'
  ) or exists (
    select 1 from public.tasks
    where not done and remind_at is not null and remind_at <= now() + interval '30 seconds'
      and reminded_for is distinct from remind_at
  ) then
    perform net.http_post(
      url := 'https://xeobqdfkjbtclosrfhmi.supabase.co/functions/v1/send-push',
      body := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb);
  end if;
end;
$$;
