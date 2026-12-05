import { useState } from 'react'
import { Sheet } from './Sheet'
import { deleteRows, insertRow, updateRow } from './offline'
import { BinIcon } from './icons'
import type { ShoppingList } from './types'

interface Props {
  /** The list to edit, or null for a new one. */
  list: ShoppingList | null
  lists: ShoppingList[]
  /** Items in the list (said before deleting it). */
  count: number
  onClose: () => void
  onSaved: (list: ShoppingList) => void
  onDeleted: (id: number) => void
}

/** Create a list, or rename one, choose whether it is sorted by category, delete it. */
export function ListSheet({ list, lists, count, onClose, onSaved, onDeleted }: Props) {
  const [name, setName] = useState(list?.name ?? '')
  const [byAisle, setByAisle] = useState(list?.by_aisle ?? true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const dirty = name.trim() !== (list?.name ?? '') || byAisle !== (list?.by_aisle ?? true)

  async function save() {
    const n = name.trim()
    if (!n) {
      setError('Donne un nom à la liste.')
      return false
    }
    if (lists.some((l) => l.id !== list?.id && l.name.toLowerCase() === n.toLowerCase())) {
      setError(`Il y a déjà une liste « ${n} ».`)
      return false
    }
    if (list) {
      const r = await updateRow('lists', list.id, { name: n, by_aisle: byAisle })
      if (r.error) return setError(r.error.message), false
      onSaved({ ...list, name: n, by_aisle: byAisle })
    } else {
      const position = Math.max(0, ...lists.map((l) => l.position)) + 1
      const r = await insertRow<ShoppingList>('lists', { name: n, by_aisle: byAisle, position })
      if (r.error || !r.data) return setError(r.error?.message ?? 'Création impossible'), false
      onSaved(r.data)
    }
    return true
  }

  async function remove() {
    if (!list) return
    const r = await deleteRows('lists', [list.id])
    if (r.error) return setError(r.error.message)
    onDeleted(list.id)
  }

  return (
    <Sheet title={list ? 'Modifier la liste' : 'Nouvelle liste'} onClose={onClose} dirty={dirty} onSave={save}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          await save()
        }}
      >
        <label className="field">
          <span>Nom</span>
          <input required autoFocus={!list} placeholder="Voyage, Idées cadeaux, Pharmacie…" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={byAisle} onChange={(e) => setByAisle(e.target.checked)} />
          Classer par catégories (rayons du magasin)
        </label>
        <p className="muted small">Pour une liste de courses. Une liste de voyage ou d’idées cadeaux reste une simple liste.</p>

        {confirmDelete && (
          <p className="small">
            La liste {count > 0 ? `et ses ${count} article${count > 1 ? 's' : ''} seront supprimés` : 'sera supprimée'} définitivement.
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="sheet-actions">
          {list &&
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
                Supprimer la liste
              </button>
            ))}
          <button className="btn honey">{list ? 'Enregistrer' : 'Créer la liste'}</button>
        </div>
      </form>
    </Sheet>
  )
}
