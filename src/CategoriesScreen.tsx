import { useState, type CSSProperties } from 'react'
import { useTable } from './useTable'
import { upsert } from './live'
import { deleteRows, insertRow, updateRow } from './offline'
import { Sheet } from './Sheet'
import { DEFAULT_AISLES } from './aisles'
import { BackIcon, BinIcon, DownIcon, PlusIcon, UpIcon } from './icons'

const ICONS = [
  '🥕', '🍎', '🥦', '🍞', '🥐', '🥩', '🍗', '🐟', '🦐', '🥛', '🧀', '🥚', '🌾', '🍝', '🍚', '🧂', '🫒', '🥫', '🍪', '🍫',
  '🍯', '☕', '🥜', '🍿', '🧊', '🍦', '🥤', '🍷', '🍺', '🧴', '🪥', '🧻', '🧼', '🧽', '🐾', '🔨', '💡', '🔋', '💊', '🩹',
  '👶', '🎁', '🧳', '👕', '📚', '🌱', '🕯️', '🏷️',
]

const TASK_ICONS = [
  '🏠', '🧺', '🧹', '🍳', '🛒', '👧', '🎒', '📚', '✏️', '🎨', '⚽', '🎹', '🩺', '💊', '🦷', '📄', '💶', '🏦', '📮', '📞',
  '💻', '🚗', '⛽', '🔧', '🔨', '🪴', '🐶', '🎁', '🎂', '🎄', '✈️', '🧳', '📅', '⭐', '❤️', '🏷️',
]

const COLORS = [
  '#43a047', '#7cb342', '#c68a3c', '#d4a72c', '#d2691e', '#a0522d', '#c0392b', '#ef5350', '#e91e63', '#8e44ad',
  '#5e35b1', '#2e86c1', '#5dade2', '#26c6da', '#26a69a', '#795548', '#607d8b', '#9e9e9e',
]

/** A category of the lists (aisle) or of the tasks. */
interface Category {
  id: number
  name: string
  icon: string
  color: string
  position: number
  /** Built-in aisles (used by the automatic guess). */
  key?: string | null
}

interface Kind {
  table: 'aisles' | 'task_categories'
  back: string
  intro: string
  /** Shown before the first load (and offline without a copy). */
  defaults: Category[]
  icons: string[]
  /** What happens to the things of a deleted category. */
  deleteNote: string
}

const KINDS: Record<'lists' | 'tasks', Kind> = {
  lists: {
    table: 'aisles',
    back: 'Listes',
    intro:
      'Dans l’ordre où vous parcourez le magasin. Les produits sont rangés automatiquement ; une catégorie choisie pour un produit est retenue pour la fois suivante.',
    defaults: DEFAULT_AISLES,
    icons: ICONS,
    deleteNote: 'Les articles de cette catégorie seront rangés automatiquement ailleurs.',
  },
  tasks: {
    table: 'task_categories',
    back: 'Tâches',
    intro: 'Pour ranger les tâches. Dans l’ordre où elles s’affichent quand les tâches sont groupées par catégorie.',
    defaults: [],
    icons: TASK_ICONS,
    deleteNote: 'Les tâches de cette catégorie restent, sans catégorie.',
  },
}

/** The categories of the lists or of the tasks: order, name, icon and colour; new ones; deleting one. */
export function CategoriesScreen({ kind: kindName, onBack }: { kind: 'lists' | 'tasks'; onBack: () => void }) {
  const kind = KINDS[kindName]
  const table = useTable<Category>(kind.table, 'position')
  const aisles = table.rows?.length || !kind.defaults.length ? (table.rows ?? []) : kind.defaults
  const [editing, setEditing] = useState<Category | 'new' | null>(null)
  const [error, setError] = useState('')

  /** Move a category up or down: every position is rewritten 1, 2, 3… */
  async function move(index: number, by: -1 | 1) {
    const order = [...aisles]
    const [a] = order.splice(index, 1)
    order.splice(index + by, 0, a)
    const changes = order.map((x, i) => ({ id: x.id, position: i + 1 })).filter((c, i) => order[i].position !== c.position)
    table.mutate((rows) => rows.map((r) => ({ ...r, position: changes.find((c) => c.id === r.id)?.position ?? r.position })))
    for (const c of changes) {
      const r = await updateRow(kind.table, c.id, { position: c.position })
      if (r.error) return setError(r.error.message)
    }
  }

  return (
    <main className="screen">
      <div className="recipe-bar">
        <button className="btn ghost small with-icon" onClick={onBack}>
          <BackIcon />
          {kind.back}
        </button>
        <button className="btn honey small with-icon" onClick={() => setEditing('new')}>
          <PlusIcon />
          Nouvelle catégorie
        </button>
      </div>
      <h1>Catégories</h1>
      <p className="muted small">{kind.intro}</p>
      {error && <p className="error">{error}</p>}

      {table.rows && aisles.length === 0 && <p className="muted">Pas encore de catégorie.</p>}
      <ul className="dish-list categories">
        {aisles.map((a, i) => (
          <li key={a.id} className="category-row" style={{ '--aisle': a.color } as CSSProperties}>
            <button className="category-open" onClick={() => setEditing(a)} disabled={a.id < 0}>
              <span className="aisle-icon" aria-hidden="true">
                {a.icon}
              </span>
              <span>{a.name}</span>
            </button>
            <button className="icon-btn" aria-label={`Monter ${a.name}`} disabled={i === 0 || a.id < 0} onClick={() => move(i, -1)}>
              <UpIcon />
            </button>
            <button
              className="icon-btn"
              aria-label={`Descendre ${a.name}`}
              disabled={i === aisles.length - 1 || a.id < 0}
              onClick={() => move(i, 1)}
            >
              <DownIcon />
            </button>
          </li>
        ))}
      </ul>

      {editing && (
        <CategorySheet
          kind={kind}
          aisle={editing === 'new' ? null : editing}
          aisles={aisles}
          onClose={() => setEditing(null)}
          onSaved={(a) => {
            table.mutate((rows) => upsert(rows, a))
            setEditing(null)
          }}
          onDeleted={(id) => {
            table.mutate((rows) => rows.filter((r) => r.id !== id))
            setEditing(null)
          }}
        />
      )}
    </main>
  )
}

function CategorySheet({
  kind,
  aisle,
  aisles,
  onClose,
  onSaved,
  onDeleted,
}: {
  kind: Kind
  aisle: Category | null
  aisles: Category[]
  onClose: () => void
  onSaved: (a: Category) => void
  onDeleted: (id: number) => void
}) {
  const [name, setName] = useState(aisle?.name ?? '')
  const [icon, setIcon] = useState(aisle?.icon ?? '🏷️')
  const [color, setColor] = useState(aisle?.color ?? '#9e9e9e')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const dirty = name.trim() !== (aisle?.name ?? '') || icon !== (aisle?.icon ?? '🏷️') || color !== (aisle?.color ?? '#9e9e9e')
  // "Non classé" is where items go when their category is deleted: it stays.
  const deletable = aisle && aisle.key !== 'non-classe'

  async function save() {
    const n = name.trim()
    if (!n) return setError('Donne un nom à la catégorie.'), false
    if (aisles.some((a) => a.id !== aisle?.id && a.name.toLowerCase() === n.toLowerCase())) {
      return setError(`Il y a déjà une catégorie « ${n} ».`), false
    }
    const values = { name: n, icon: icon.trim() || '🏷️', color }
    if (aisle) {
      // Renaming also renames it on every item and product (ON UPDATE CASCADE in the database).
      const r = await updateRow(kind.table, aisle.id, values)
      if (r.error) return setError(r.error.message), false
      onSaved({ ...aisle, ...values })
    } else {
      const position = Math.max(0, ...aisles.filter((a) => a.key !== 'non-classe').map((a) => a.position)) + 1
      const r = await insertRow<Category>(kind.table, { ...values, position })
      if (r.error || !r.data) return setError(r.error?.message ?? 'Création impossible'), false
      onSaved(r.data)
    }
    return true
  }

  async function remove() {
    if (!aisle) return
    const r = await deleteRows(kind.table, [aisle.id])
    if (r.error) return setError(r.error.message)
    onDeleted(aisle.id)
  }

  return (
    <Sheet title={aisle ? 'Modifier la catégorie' : 'Nouvelle catégorie'} onClose={onClose} dirty={dirty} onSave={save}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          await save()
        }}
      >
        <div className="category-preview" style={{ '--aisle': color } as CSSProperties}>
          <span className="aisle-icon" aria-hidden="true">
            {icon}
          </span>
          <strong>{name.trim() || 'Nouvelle catégorie'}</strong>
        </div>

        <label className="field">
          <span>Nom</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} />
        </label>

        <div className="field">
          <span>Icône</span>
          <div className="emoji-grid" role="radiogroup" aria-label="Icône">
            {kind.icons.map((e) => (
              <button
                key={e}
                type="button"
                role="radio"
                aria-checked={icon === e}
                className={'emoji' + (icon === e ? ' on' : '')}
                onClick={() => setIcon(e)}
              >
                {e}
              </button>
            ))}
          </div>
          <input className="emoji-input" aria-label="Autre icône (un emoji)" placeholder="ou un autre emoji" maxLength={8} value={kind.icons.includes(icon) ? '' : icon} onChange={(e) => e.target.value && setIcon(e.target.value)} />
        </div>

        <div className="field">
          <span>Couleur</span>
          <div className="swatches" role="radiogroup" aria-label="Couleur">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                className={'swatch' + (color === c ? ' on' : '')}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
            <input type="color" aria-label="Autre couleur" value={color} onChange={(e) => setColor(e.target.value)} />
          </div>
        </div>

        {confirmDelete && <p className="small">{kind.deleteNote}</p>}
        {error && <p className="error">{error}</p>}
        <div className="sheet-actions">
          {deletable &&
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
          <button className="btn honey">{aisle ? 'Enregistrer' : 'Créer'}</button>
        </div>
      </form>
    </Sheet>
  )
}
