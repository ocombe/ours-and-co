import { useState, type CSSProperties } from 'react'
import { Sheet } from './Sheet'
import { deleteRows, insertRow, updateRow } from './offline'
import { BinIcon } from './icons'
import { fullMoment } from './text'
import { dateInput, fromInputs, repeatWords, timeInput } from './tasks'
import type { Member, RepeatUnit, Task, TaskCategory } from './types'

type RemindMode = 'none' | 'due' | 'eve' | 'morning' | 'custom'

const REMIND_LABEL: Record<RemindMode, string> = {
  none: 'Aucun',
  due: 'À l’heure',
  eve: 'La veille à 18 h',
  morning: 'Le jour même à 9 h',
  custom: 'Choisir…',
}

const UNITS: { value: RepeatUnit | ''; label: string }[] = [
  { value: '', label: 'Non' },
  { value: 'day', label: 'Jours' },
  { value: 'week', label: 'Semaines' },
  { value: 'month', label: 'Mois' },
]

/** The reminder of a preset, from the due date ("2026-12-15") and time ("14:00" or ""). */
function presetAt(mode: RemindMode, dueDate: string, dueTime: string) {
  if (!dueDate) return null
  if (mode === 'due') return dueTime ? fromInputs(dueDate, dueTime) : null
  if (mode === 'morning') return fromInputs(dueDate, '09:00')
  if (mode === 'eve') {
    const d = new Date(fromInputs(dueDate))
    d.setDate(d.getDate() - 1)
    return fromInputs(dateInput(d), '18:00')
  }
  return null
}

/** The next round hour: the default time of a new reminder. */
function nextHour() {
  const d = new Date()
  d.setHours(d.getHours() + 1, 0, 0, 0)
  return d
}

interface Props {
  task: Task | null
  /** Title typed in the quick-add field (new task). */
  initialTitle?: string
  categories: TaskCategory[]
  members: Member[]
  me: string | null
  onClose: () => void
  onSaved: (t: Task) => void
  onDeleted: (id: number) => void
}

/** A task: what, for whom, when (due date, reminder, repetition), category, note. */
export function TaskSheet({ task, initialTitle = '', categories, members, me, onClose, onSaved, onDeleted }: Props) {
  const due = task?.due_at ? new Date(task.due_at) : null
  const remind = task?.remind_at ? new Date(task.remind_at) : null
  const initialDueDate = due ? dateInput(due) : ''
  const initialDueTime = due && !task?.due_all_day ? timeInput(due) : ''
  const initialMode: RemindMode = !task?.remind_at
    ? 'none'
    : ((['due', 'morning', 'eve'] as RemindMode[]).find((m) => Date.parse(presetAt(m, initialDueDate, initialDueTime) ?? '') === Date.parse(task.remind_at!)) ?? 'custom')

  const [title, setTitle] = useState(task?.title ?? initialTitle)
  const [note, setNote] = useState(task?.note ?? '')
  const [categoryId, setCategoryId] = useState<number | null>(task?.category_id ?? null)
  // A new task is for me, unless chosen otherwise.
  const [assignees, setAssignees] = useState<string[]>(task ? task.assignees : me ? [me] : [])
  const [dueDate, setDueDate] = useState(initialDueDate)
  const [dueTime, setDueTime] = useState(initialDueTime)
  const [mode, setMode] = useState<RemindMode>(initialMode)
  const [remindDate, setRemindDate] = useState(remind ? dateInput(remind) : '')
  const [remindTime, setRemindTime] = useState(remind ? timeInput(remind) : '')
  const [unit, setUnit] = useState<RepeatUnit | ''>(task?.repeat_unit ?? '')
  const [every, setEvery] = useState(task?.repeat_every ?? 1)
  const [from, setFrom] = useState<Task['repeat_from']>(task?.repeat_from ?? 'schedule')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')

  // Presets need a due date (and "À l'heure" a time); without, the reminder is chosen by hand.
  const modes: RemindMode[] = ['none', ...(dueDate && dueTime ? ['due' as const] : []), ...(dueDate ? ['eve' as const, 'morning' as const] : []), 'custom']
  const shownMode: RemindMode = modes.includes(mode) ? mode : 'custom'
  const remindAt =
    shownMode === 'none'
      ? null
      : shownMode === 'custom'
        ? remindDate
          ? fromInputs(remindDate, remindTime || '09:00')
          : null
        : presetAt(shownMode, dueDate, dueTime)

  function chooseMode(m: RemindMode) {
    if (m === 'custom' && !remindDate) {
      // Start from the preset that was shown, else the due date, else in an hour.
      const base = remindAt ? new Date(remindAt) : dueDate ? new Date(fromInputs(dueDate, dueTime || '09:00')) : nextHour()
      setRemindDate(dateInput(base))
      setRemindTime(timeInput(base))
    }
    setMode(m)
  }

  const values = {
    title: title.trim(),
    note: note.trim() || null,
    category_id: categoryId,
    // Everyone chosen = everyone (also for members added later).
    assignees: assignees.length >= members.length && members.length > 0 ? [] : assignees,
    due_at: dueDate ? fromInputs(dueDate, dueTime) : null,
    due_all_day: !dueTime,
    remind_at: remindAt,
    repeat_every: unit ? Math.max(1, Math.min(365, Math.round(every) || 1)) : null,
    repeat_unit: unit || null,
    repeat_from: from,
  }
  // Moments as the app writes them ("…T08:00:00.000Z", the server says "…T08:00:00+00:00").
  const iso = (s: string | null) => (s ? new Date(s).toISOString() : null)
  const before = task
    ? {
        title: task.title,
        note: task.note,
        category_id: task.category_id,
        assignees: task.assignees,
        due_at: iso(task.due_at),
        due_all_day: task.due_all_day,
        remind_at: iso(task.remind_at),
        repeat_every: task.repeat_every,
        repeat_unit: task.repeat_unit,
        repeat_from: task.repeat_from,
      }
    : null
  const dirty = before ? JSON.stringify(values) !== JSON.stringify(before) : values.title !== '' || !!values.due_at || !!values.remind_at

  function toggleMember(id: string) {
    // Each member is a box to tick; "everyone" is all of them ticked (none ticked too).
    const current = values.assignees.length ? values.assignees : members.map((m) => m.user_id)
    const next = current.includes(id) ? current.filter((a) => a !== id) : [...current, id]
    setAssignees(next)
  }

  async function save() {
    if (!values.title) return setError('Donne un titre à la tâche.'), false
    if (task) {
      const r = await updateRow('tasks', task.id, values)
      if (r.error) return setError(r.error.message), false
      onSaved({ ...task, ...values, updated_at: new Date().toISOString() })
    } else {
      const r = await insertRow<Task>('tasks', values, { done: false, done_at: null, done_by: null, created_by: me })
      if (r.error || !r.data) return setError(r.error?.message ?? 'Création impossible'), false
      onSaved(r.data)
    }
    return true
  }

  async function remove() {
    if (!task) return
    const r = await deleteRows('tasks', [task.id])
    if (r.error) return setError(r.error.message)
    onDeleted(task.id)
  }

  const name = (id: string | null) => members.find((m) => m.user_id === id)?.display_name
  const everyone = values.assignees.length === 0

  return (
    <Sheet title={task ? 'Modifier la tâche' : 'Nouvelle tâche'} onClose={onClose} dirty={dirty} onSave={save}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          await save()
        }}
      >
        <label className="field">
          <span>Tâche</span>
          <input required autoFocus={!task} placeholder="Racheter du pain…" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>

        <div className="field">
          <span>Pour</span>
          <div className="chips wrap" role="group" aria-label="Pour qui">
            {members.map((m) => {
              const on = everyone || values.assignees.includes(m.user_id)
              return (
                <button key={m.user_id} type="button" aria-pressed={on} className={'chip' + (on ? ' on' : '')} onClick={() => toggleMember(m.user_id)}>
                  {m.user_id === me ? `Moi (${m.display_name})` : m.display_name}
                </button>
              )
            })}
            <button type="button" aria-pressed={everyone} className={'chip' + (everyone ? ' on' : '')} onClick={() => setAssignees([])}>
              {members.length === 2 ? 'Tous les deux' : 'Tout le monde'}
            </button>
          </div>
        </div>

        <div className="field">
          <span>Échéance</span>
          <div className="task-when">
            <input type="date" aria-label="Date d’échéance" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            <input type="time" aria-label="Heure (facultative)" value={dueTime} disabled={!dueDate} onChange={(e) => setDueTime(e.target.value)} />
            {dueDate && (
              <button
                type="button"
                className="btn ghost small"
                onClick={() => {
                  setDueDate('')
                  setDueTime('')
                }}
              >
                Aucune
              </button>
            )}
          </div>
          {dueDate && !dueTime && <small className="muted">Toute la journée (une heure est facultative).</small>}
        </div>

        <div className="field">
          <span>Rappel</span>
          <div className="segmented" role="radiogroup" aria-label="Rappel">
            {modes.map((m) => (
              <label key={m} className={shownMode === m ? 'on' : ''}>
                <input type="radio" name="remind" checked={shownMode === m} onChange={() => chooseMode(m)} />
                {REMIND_LABEL[m]}
              </label>
            ))}
          </div>
          {shownMode === 'custom' && (
            <div className="task-when">
              <input type="date" aria-label="Date du rappel" value={remindDate} onChange={(e) => setRemindDate(e.target.value)} />
              <input type="time" aria-label="Heure du rappel" value={remindTime} onChange={(e) => setRemindTime(e.target.value)} />
            </div>
          )}
          {remindAt && (
            <small className="muted">
              Notification le {fullMoment(remindAt)}, {everyone ? 'à tout le monde' : `à ${values.assignees.map(name).filter(Boolean).join(' et ')}`}, sur les appareils où les
              notifications sont activées (la cloche en haut).
            </small>
          )}
        </div>

        <div className="field">
          <span>Répéter</span>
          <div className="segmented" role="radiogroup" aria-label="Répéter">
            {UNITS.map((u) => (
              <label key={u.value} className={unit === u.value ? 'on' : ''}>
                <input type="radio" name="repeat" checked={unit === u.value} onChange={() => setUnit(u.value)} />
                {u.label}
              </label>
            ))}
          </div>
          {unit && (
            <>
              <div className="task-when">
                <label className="inline">
                  Tous les
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={365}
                    className="every"
                    value={every}
                    onChange={(e) => setEvery(Number(e.target.value))}
                  />
                  {UNITS.find((u) => u.value === unit)!.label.toLowerCase()}
                </label>
              </div>
              <div className="segmented" role="radiogroup" aria-label="À partir de">
                <label className={from === 'schedule' ? 'on' : ''}>
                  <input type="radio" name="from" checked={from === 'schedule'} onChange={() => setFrom('schedule')} />
                  À date fixe
                </label>
                <label className={from === 'done' ? 'on' : ''}>
                  <input type="radio" name="from" checked={from === 'done'} onChange={() => setFrom('done')} />
                  Après la dernière fois
                </label>
              </div>
              <small className="muted">
                {values.due_at || values.remind_at
                  ? `Répétée ${repeatWords(values)} : une fois faite, elle revient avec la date suivante.`
                  : 'Choisis une échéance ou un rappel : la répétition part de cette date.'}
              </small>
            </>
          )}
        </div>

        {categories.length > 0 && (
          <div className="field">
            <span>Catégorie</span>
            <div className="chips wrap" role="radiogroup" aria-label="Catégorie">
              <button type="button" role="radio" aria-checked={categoryId === null} className={'chip' + (categoryId === null ? ' on' : '')} onClick={() => setCategoryId(null)}>
                Aucune
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={categoryId === c.id}
                  className={'chip task-cat' + (categoryId === c.id ? ' on' : '')}
                  style={{ '--aisle': c.color } as CSSProperties}
                  onClick={() => setCategoryId(c.id)}
                >
                  <span aria-hidden="true">{c.icon}</span> {c.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="field">
          <span>Note</span>
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {task && (
          <p className="muted small">
            Créée le {fullMoment(task.created_at)}
            {name(task.created_by) && ` par ${name(task.created_by)}`}
            {task.done_at && ` · faite ${task.repeat_every ? 'la dernière fois ' : ''}le ${fullMoment(task.done_at)}`}
            {task.done_at && name(task.done_by) && ` par ${name(task.done_by)}`}
          </p>
        )}

        {error && <p className="error">{error}</p>}
        <div className="sheet-actions">
          {task &&
            (confirmDelete ? (
              <div className="btn-group">
                <button type="button" className="btn danger with-icon" onClick={remove}>
                  <BinIcon />
                  Oui, supprimer
                </button>
                <button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>
                  Annuler
                </button>
              </div>
            ) : (
              <button type="button" className="btn ghost danger-outline with-icon" onClick={() => setConfirmDelete(true)}>
                <BinIcon />
                Supprimer
              </button>
            ))}
          <button className="btn honey">{task ? 'Enregistrer' : 'Créer'}</button>
        </div>
      </form>
    </Sheet>
  )
}
