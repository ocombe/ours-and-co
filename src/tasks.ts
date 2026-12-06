import { useEffect, useState } from 'react'
import type { Member, RepeatUnit, Task } from './types'

/**
 * Tasks: when they are (late, today, later…), the next date of a repeated one, and the
 * words shown for dates, reminders and repetitions. Dates are in the device's time
 * (the household's: Paris), like the database's repetition (private.task_step).
 */

const DAY = 86400000

/** Midnight of a day. */
export function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Whole days from today to that date's day (0 = today, -1 = yesterday). */
export function daysFrom(iso: string, now: Date) {
  return Math.round((startOfDay(new Date(iso)).getTime() - startOfDay(now).getTime()) / DAY)
}

export type When = 'late' | 'today' | 'tomorrow' | 'later' | 'none'

export const WHEN_LABEL: Record<When, string> = {
  late: 'En retard',
  today: 'Aujourd’hui',
  tomorrow: 'Demain',
  later: 'Plus tard',
  none: 'Sans date',
}

/** Past its due date (an all-day task only from the next day). */
export function isLate(t: Task, now: Date) {
  if (t.done || !t.due_at) return false
  return t.due_all_day ? daysFrom(t.due_at, now) < 0 : Date.parse(t.due_at) < now.getTime()
}

/** The date that places a task: its due date, else its reminder. */
export function dateOf(t: Task) {
  return t.due_at ?? t.remind_at
}

export function whenOf(t: Task, now: Date): When {
  if (isLate(t, now)) return 'late'
  const at = dateOf(t)
  if (!at) return 'none'
  const days = daysFrom(at, now)
  // A reminder already past, with no due date: to do now.
  if (days <= 0) return 'today'
  return days === 1 ? 'tomorrow' : 'later'
}

/** For me: given to me, or to everyone. */
export function isMine(t: Task, me: string | null) {
  return t.assignees.length === 0 || (!!me && t.assignees.includes(me))
}

/** The tab's counter: my tasks late or for today. */
export function dueCount(tasks: Task[] | null, me: string | null, now: Date) {
  return (tasks ?? []).filter((t) => !t.done && isMine(t, me) && ['late', 'today'].includes(whenOf(t, now))).length
}

/** The current time, updated every minute (a task becomes late, or today's, on its own). */
export function useNow(every = 60000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), every)
    const onVisible = () => document.visibilityState === 'visible' && setNow(new Date())
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [every])
  return now
}

// ------------------------------------------------------------------ repetition

/** One step of a repetition, keeping the time of day; 31 January + 1 month = 28 February. */
export function step(d: Date, every: number, unit: RepeatUnit) {
  const x = new Date(d)
  if (unit === 'day') x.setDate(x.getDate() + every)
  else if (unit === 'week') x.setDate(x.getDate() + 7 * every)
  else {
    const day = x.getDate()
    x.setDate(1)
    x.setMonth(x.getMonth() + every)
    const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()
    x.setDate(Math.min(day, last))
  }
  return x
}

/**
 * The changes that mark a task done. A one-off task is done; a repeated one moves its due
 * date and reminder to the next time (after now; or N days/weeks/months after today when
 * it repeats from when it was done) and stays to do. Same rule as private.task_complete.
 */
export function completion(t: Task, by: string | null, now = new Date()): Partial<Task> {
  const done = { done_at: now.toISOString(), done_by: by }
  if (!t.repeat_every || !t.repeat_unit) return { ...done, done: true }
  const anchorIso = t.remind_at ?? t.due_at
  if (!anchorIso) return done
  const anchor = new Date(anchorIso)
  let next: Date
  if (t.repeat_from === 'done') {
    const today = new Date(now)
    today.setHours(anchor.getHours(), anchor.getMinutes(), 0, 0)
    next = step(today, t.repeat_every, t.repeat_unit)
  } else {
    next = step(anchor, t.repeat_every, t.repeat_unit)
    while (next <= now) next = step(next, t.repeat_every, t.repeat_unit)
  }
  const shift = next.getTime() - anchor.getTime()
  const moved = (iso: string | null) => (iso ? new Date(Date.parse(iso) + shift).toISOString() : null)
  return { ...done, done: false, remind_at: moved(t.remind_at), due_at: moved(t.due_at) }
}

// ------------------------------------------------------------------ words

const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const weekdayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' })
const shortFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
const yearFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

/** "14:00" -> "14 h", "09:30" -> "9 h 30". */
export function hour(d: Date) {
  const [h, m] = timeFmt.format(d).split(':')
  return `${Number(h)} h${m === '00' ? '' : ' ' + m}`
}

/** "aujourd'hui", "demain", "hier", "samedi" (this week), "sam. 12 déc.", "12 déc. 2027". */
export function dayWords(iso: string, now: Date) {
  const d = new Date(iso)
  const days = daysFrom(iso, now)
  if (days === 0) return 'aujourd’hui'
  if (days === 1) return 'demain'
  if (days === -1) return 'hier'
  if (days > 1 && days < 7) return weekdayFmt.format(d)
  return d.getFullYear() === now.getFullYear() ? shortFmt.format(d) : yearFmt.format(d)
}

/** "aujourd'hui à 11 h", "15 déc." (all day). */
export function dueWords(t: Task, now: Date) {
  if (!t.due_at) return ''
  const day = dayWords(t.due_at, now)
  return t.due_all_day ? day : `${day} à ${hour(new Date(t.due_at))}`
}

export function remindWords(iso: string, now: Date) {
  return `${dayWords(iso, now)} à ${hour(new Date(iso))}`
}

const UNIT: Record<RepeatUnit, [string, string]> = { day: ['jour', 'jours'], week: ['semaine', 'semaines'], month: ['mois', 'mois'] }

/** "chaque semaine", "tous les 3 jours", "3 semaines après la dernière fois". */
export function repeatWords(t: Pick<Task, 'repeat_every' | 'repeat_unit' | 'repeat_from'>) {
  if (!t.repeat_every || !t.repeat_unit) return ''
  const [one, many] = UNIT[t.repeat_unit]
  if (t.repeat_from === 'done') return `${t.repeat_every} ${t.repeat_every > 1 ? many : one} après la dernière fois`
  if (t.repeat_every === 1) return t.repeat_unit === 'week' ? 'chaque semaine' : `chaque ${one}`
  return `tous les ${t.repeat_every} ${many}`
}

/** "Olivier", "Olivier et Claire", "tout le monde". */
export function forWhom(t: Task, members: Member[]) {
  if (t.assignees.length === 0) return 'tout le monde'
  const names = members.filter((m) => t.assignees.includes(m.user_id)).map((m) => m.display_name)
  return names.length ? names.join(' et ') : 'tout le monde'
}

// ------------------------------------------------------------------ form values

const pad = (n: number) => String(n).padStart(2, '0')

/** For <input type="date">: "2026-12-15" (local). */
export function dateInput(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** For <input type="time">: "14:00" (local). */
export function timeInput(d: Date) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Local date ("2026-12-15") and optional time ("14:00") to an ISO moment. */
export function fromInputs(date: string, time = '') {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time ? time.split(':').map(Number) : [0, 0]
  return new Date(y, m - 1, d, h, min).toISOString()
}
