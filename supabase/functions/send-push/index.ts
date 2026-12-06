// Sends the notifications that are due: shopping-list additions ("Olivier a ajouté 3 produits
// à Marché") and task reminders ("Racheter du pain", with the buttons "Fait" and "Dans 1 h").
// Called every minute by pg_cron (private.push_flush) when a group of additions has been
// quiet for a minute or a reminder is due. Public on purpose (no JWT): calling it only sends
// what is already due. The data, the subscriptions and the VAPID key come from
// public.push_take_batch and public.task_take_reminders, which only the service role may call.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import webpush from 'npm:web-push@3.6.7'

interface Subscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

interface Due {
  list: string
  list_slug: string
  list_id: number
  author: string
  labels: string[]
  subscriptions: Subscription[]
}

interface Batch {
  notifications: Due[]
  vapid: { public: string; private: string | null; subject: string }
}

interface Reminder {
  task_id: number
  token: string
  title: string
  body: string
  subscriptions: Subscription[]
}

const APP_URL = '/ours-and-co/'

function message(n: Due) {
  const count = n.labels.length
  const shown = n.labels.slice(0, 4).join(', ') + (count > 4 ? '…' : '')
  return {
    title: n.list,
    body: `${n.author} a ajouté ${count > 1 ? `${count} produits` : 'un produit'} : ${shown}`,
    url: `${APP_URL}#/listes/${n.list_slug}`,
    // One notification per list on the phone: a newer one replaces the older.
    tag: `list-${n.list_id}`,
  }
}

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data, error } = await db.rpc('push_take_batch')
  if (error) return new Response(error.message, { status: 500 })
  const batch = data as Batch
  if (!batch.vapid.private) return new Response('VAPID private key missing in Vault', { status: 500 })
  webpush.setVapidDetails(batch.vapid.subject, batch.vapid.public, batch.vapid.private)

  const reminders = await db.rpc('task_take_reminders')
  if (reminders.error) console.error('reminders failed', reminders.error.message)
  const tasks = (reminders.data ?? []) as Reminder[]

  const gone: string[] = []
  let sent = 0
  async function send(subscriptions: Subscription[], content: object, urgency: 'normal' | 'high') {
    const payload = JSON.stringify(content)
    await Promise.all(
      subscriptions.map(async (s) => {
        try {
          await webpush.sendNotification(s, payload, { TTL: 12 * 3600, urgency })
          sent++
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode
          // 404 / 410: the phone unsubscribed or the browser data was cleared.
          if (status === 404 || status === 410) gone.push(s.endpoint)
          else console.error('push failed', status, (e as Error).message)
        }
      }),
    )
  }

  for (const n of batch.notifications) await send(n.subscriptions, message(n), 'normal')
  for (const t of tasks) {
    await send(t.subscriptions, {
      title: t.title,
      body: t.body,
      url: `${APP_URL}#/taches`,
      tag: `task-${t.task_id}`,
      // The notification's buttons act without opening the app, with this one-time token.
      task: { id: t.task_id, token: t.token },
    }, 'high')
  }
  if (gone.length) await db.rpc('push_forget', { p_endpoints: gone })

  return Response.json({ groups: batch.notifications.length, reminders: tasks.length, sent, forgotten: gone.length })
})
