-- A task due "on 15 December" (all day) is late from the 16th, not from midnight on the 15th:
-- the reminder's "en retard" compares days, in Paris time.
create or replace function public.task_take_reminders()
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
      case
        when d.due_at is null then null
        when d.due_all_day and (d.due_at at time zone 'Europe/Paris')::date < (now() at time zone 'Europe/Paris')::date then 'en retard'
        when not d.due_all_day and d.due_at < now() then 'en retard'
      end,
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
