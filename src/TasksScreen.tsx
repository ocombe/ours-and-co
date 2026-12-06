import { useState, type CSSProperties, type FormEvent } from 'react'
import { remember, useTable } from './useTable'
import { upsert } from './live'
import { deleteRows, insertRow, updateRow } from './offline'
import { useSwipe } from './swipe'
import { Avatar, useMembers } from './members'
import { TaskSheet } from './TaskSheet'
import { BinIcon, EyeIcon, PlusIcon, TagIcon } from './icons'
import {
  WHEN_LABEL,
  completion,
  dateOf,
  dueWords,
  isLate,
  remindWords,
  repeatWords,
  useNow,
  whenOf,
  type When,
} from './tasks'
import type { Member, Task, TaskCategory } from './types'

type Group = 'date' | 'category' | 'person'
const GROUP_LABEL: Record<Group, string> = { date: 'Par date', category: 'Par catégorie', person: 'Par personne' }
const WHEN_ORDER: When[] = ['late', 'today', 'tomorrow', 'later', 'none']

interface Section {
  key: string
  title: string
  icon?: string
  color?: string
  late?: boolean
  tasks: Task[]
}

/** Soonest first; without a date last; then by title. */
function byDate(a: Task, b: Task) {
  const x = dateOf(a)
  const y = dateOf(b)
  if (x !== y) {
    if (!x) return 1
    if (!y) return -1
    return Date.parse(x) - Date.parse(y)
  }
  return a.title.localeCompare(b.title, 'fr')
}

interface Props {
  tasks: ReturnType<typeof useTable<Task>>
  me: string | null
  onCategories: () => void
}

/** Things to do, with a due date, a reminder and a repetition, for one of us or both. */
export function TasksScreen({ tasks, me, onCategories }: Props) {
  const categoryRows = useTable<TaskCategory>('task_categories', 'position')
  const categories = categoryRows.rows ?? []
  const members = useMembers()
  const now = useNow()
  const [group, setGroupState] = useState<Group>(() => (remember('tasks-group') as Group) || 'date')
  const [hideDone, setHideDone] = useState(() => remember('tasks-hide-done') !== '0')
  const [title, setTitle] = useState('')
  const [opened, setOpened] = useState<Task | 'new' | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [info, setInfo] = useState('')
  const [error, setError] = useState('')

  const swipe = useSwipe((id) => {
    const t = tasks.rows?.find((r) => r.id === id)
    if (t) toggle(t)
  })

  function setGroup(g: Group) {
    setGroupState(g)
    remember('tasks-group', g)
  }

  function toggleHideDone() {
    setHideDone(!hideDone)
    remember('tasks-hide-done', hideDone ? '0' : '1')
  }

  if (!tasks.rows) {
    return (
      <main className="screen">
        <h1>Tâches</h1>
        <p className={tasks.error ? 'error' : 'muted'}>{tasks.error || 'Chargement…'}</p>
      </main>
    )
  }

  const todo = tasks.rows.filter((t) => !t.done).sort(byDate)
  const done = tasks.rows.filter((t) => t.done).sort((a, b) => Date.parse(b.done_at ?? b.updated_at) - Date.parse(a.done_at ?? a.updated_at))
  const category = (t: Task) => categories.find((c) => c.id === t.category_id)

  /** Show a change at once and send it (offline it waits in the outbox). */
  async function change(t: Task, changes: Partial<Task>) {
    tasks.mutate((rows) => rows.map((r) => (r.id === t.id ? { ...r, ...changes, updated_at: new Date().toISOString() } : r)))
    const r = await updateRow('tasks', t.id, changes)
    setError(r.error ? r.error.message : '')
    if (r.error) tasks.reload()
  }

  function toggle(t: Task) {
    if (t.done) {
      setInfo('')
      return change(t, { done: false, done_at: null, done_by: null })
    }
    const changes = completion(t, me)
    // A repeated task stays: say when it comes back.
    const next = changes.done === false ? (changes.due_at ?? changes.remind_at) : null
    setInfo(next ? `« ${t.title} » revient ${dueWords({ ...t, ...changes } as Task, new Date()) || remindWords(next, new Date())}.` : '')
    return change(t, changes)
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    const values = { title: text, assignees: me ? [me] : [] }
    const r = await insertRow<Task>('tasks', values, {
      note: null,
      category_id: null,
      created_by: me,
      due_at: null,
      due_all_day: true,
      remind_at: null,
      repeat_every: null,
      repeat_unit: null,
      repeat_from: 'schedule',
      done: false,
      done_at: null,
      done_by: null,
    })
    setError(r.error ? r.error.message : '')
    if (r.data) tasks.mutate((rows) => upsert(rows, r.data as Task))
    setTitle('')
  }

  async function clearDone() {
    const ids = done.map((d) => d.id)
    setConfirmClear(false)
    tasks.mutate((rows) => rows.filter((r) => !ids.includes(r.id)))
    const r = await deleteRows('tasks', ids)
    if (r.error) {
      setError(r.error.message)
      tasks.reload()
    }
  }

  // ---------------------------------------------------------------- sections
  let sections: Section[]
  if (group === 'date') {
    sections = WHEN_ORDER.map((w) => ({ key: w, title: WHEN_LABEL[w], late: w === 'late', tasks: todo.filter((t) => whenOf(t, now) === w) }))
  } else if (group === 'category') {
    sections = [
      ...categories.map((c) => ({ key: `c${c.id}`, title: c.name, icon: c.icon, color: c.color, tasks: todo.filter((t) => t.category_id === c.id) })),
      { key: 'none', title: 'Sans catégorie', tasks: todo.filter((t) => !category(t)) },
    ]
  } else {
    // A task for both is under each of them.
    sections = [
      ...members.map((m) => ({
        key: m.user_id,
        title: m.user_id === me ? `${m.display_name} (moi)` : m.display_name,
        tasks: todo.filter((t) => t.assignees.includes(m.user_id)),
      })),
      { key: 'all', title: members.length === 2 ? 'Tous les deux' : 'Tout le monde', tasks: todo.filter((t) => t.assignees.length === 0) },
    ]
  }
  sections = sections.filter((s) => s.tasks.length)

  function row(t: Task, key: string) {
    const c = category(t)
    const late = isLate(t, now)
    const remindAtDue = !t.done && !!t.remind_at && !!t.due_at && Date.parse(t.remind_at) === Date.parse(t.due_at)
    const who = t.assignees.map((id) => members.find((m) => m.user_id === id)).filter(Boolean) as Member[]
    return (
      <li key={key} className={'list-row task-row' + (t.done ? ' is-done' : '')}>
        <div className="list-row-main" {...swipe(t.id)}>
          <label className="tick">
            <input
              type="checkbox"
              aria-label={`${t.done ? 'Remettre à faire' : 'Fait :'} ${t.title}`}
              checked={t.done}
              onChange={() => toggle(t)}
            />
          </label>
          <button className="item-open" onClick={() => setOpened(t)}>
            <span className="item-label">{t.title}</span>
            <span className="task-meta">
              {t.due_at && (
                <span className={late ? 'late' : ''}>
                  {late ? 'En retard · ' : ''}
                  {dueWords(t, now)}
                  {remindAtDue && (
                    <span title="Rappel à cette heure" aria-label=", avec rappel">
                      {' '}
                      🔔
                    </span>
                  )}
                </span>
              )}
              {t.remind_at && !t.done && !remindAtDue && (
                <span title="Rappel">
                  <span aria-hidden="true">🔔</span> {remindWords(t.remind_at, now)}
                </span>
              )}
              {t.repeat_every && (
                <span>
                  <span aria-hidden="true">🔁</span> {repeatWords(t)}
                </span>
              )}
            </span>
            {t.note && <span className="item-note">{t.note}</span>}
          </button>
          {c && group !== 'category' && (
            <span className="aisle-icon" title={c.name} aria-label={c.name} style={{ '--aisle': c.color } as CSSProperties}>
              {c.icon}
            </span>
          )}
          {group !== 'person' && (
            <span className="task-who">
              {who.length ? who.map((m) => <Avatar key={m.user_id} member={m} label={`Pour ${m.display_name}`} />) : <span className="muted small">tous</span>}
            </span>
          )}
        </div>
      </li>
    )
  }

  return (
    <main className="screen">
      <div className="screen-head">
        <h1>Tâches</h1>
        <button className="btn ghost small with-icon" onClick={onCategories}>
          <TagIcon />
          Catégories
        </button>
      </div>

      <form className="add-row" onSubmit={add}>
        <input aria-label="Nouvelle tâche" placeholder="Nouvelle tâche…" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button
          type="button"
          className="btn ghost icon-only"
          aria-label="Nouvelle tâche avec date, rappel…"
          title="Avec date, rappel, répétition…"
          onClick={() => {
            setNewTitle(title.trim())
            setTitle('')
            setOpened('new')
          }}
        >
          <PlusIcon />
        </button>
        <button className="btn honey">Ajouter</button>
      </form>

      {error && <p className="error">{error}</p>}
      {info && (
        <p className="notice-text" role="status">
          {info}
        </p>
      )}

      <div className="list-tools">
        <div className="segmented" role="radiogroup" aria-label="Grouper">
          {(Object.keys(GROUP_LABEL) as Group[]).map((g) => (
            <label key={g} className={group === g ? 'on' : ''}>
              <input type="radio" name="group" checked={group === g} onChange={() => setGroup(g)} />
              {GROUP_LABEL[g]}
            </label>
          ))}
        </div>
        <button className={'btn ghost small with-icon' + (hideDone ? ' on' : '')} aria-pressed={hideDone} onClick={toggleHideDone}>
          <EyeIcon off={hideDone} />
          {hideDone ? 'Afficher les faites' : 'Masquer les faites'}
        </button>
      </div>

      {todo.length === 0 && <p className="muted">Rien à faire. 🎉</p>}

      {sections.map((s) => (
        <section
          key={s.key}
          className={'group' + (s.color ? ' aisle' : '') + (s.late ? ' late' : '')}
          style={s.color ? ({ '--aisle': s.color } as CSSProperties) : undefined}
        >
          <h2 className="aisle-head">
            {s.icon && (
              <span className="aisle-icon" aria-hidden="true">
                {s.icon}
              </span>
            )}
            {s.title}
            <span className="muted small">{s.tasks.length}</span>
          </h2>
          <ul className="dish-list">{s.tasks.map((t) => row(t, `${s.key}-${t.id}`))}</ul>
        </section>
      ))}

      {done.length > 0 && hideDone && (
        <p className="muted small">
          {done.length} tâche{done.length > 1 ? 's' : ''} faite{done.length > 1 ? 's' : ''} masquée{done.length > 1 ? 's' : ''}.
        </p>
      )}

      {done.length > 0 && !hideDone && (
        <section className="group">
          <div className="row-between">
            <h2>Faites</h2>
            {confirmClear ? (
              <div className="btn-group">
                <button className="btn danger small with-icon" onClick={clearDone}>
                  <BinIcon />
                  {done.length > 1 ? `Oui, supprimer les ${done.length}` : 'Oui, supprimer'}
                </button>
                <button className="btn ghost small" onClick={() => setConfirmClear(false)}>
                  Annuler
                </button>
              </div>
            ) : (
              <button className="btn ghost small danger-outline with-icon" onClick={() => setConfirmClear(true)}>
                <BinIcon />
                {done.length > 1 ? `Supprimer les ${done.length} faites` : 'Supprimer la tâche faite'}
              </button>
            )}
          </div>
          <ul className="dish-list">{done.map((t) => row(t, `done-${t.id}`))}</ul>
        </section>
      )}

      {opened && (
        <TaskSheet
          key={opened === 'new' ? 'new' : opened.id}
          task={opened === 'new' ? null : opened}
          initialTitle={newTitle}
          categories={categories}
          members={members}
          me={me}
          onClose={() => setOpened(null)}
          onSaved={(t) => {
            tasks.mutate((rows) => upsert(rows, t))
            setOpened(null)
          }}
          onDeleted={(id) => {
            tasks.mutate((rows) => rows.filter((r) => r.id !== id))
            setOpened(null)
          }}
        />
      )}
    </main>
  )
}
