import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { supabase } from './supabase'
import { remember, useTable } from './useTable'
import { upsert } from './live'
import { deleteRows, insertRow, readCache, updateRow, writeCache } from './offline'
import { fold, fullMoment, shortMoment } from './text'
import { slug } from './route'
import { SuggestInput } from './SuggestInput'
import { ListItemSheet, type ItemChanges } from './ListItemSheet'
import { DragHandle, useDragToGroup } from './drag'
import { useSwipe } from './swipe'
import { DEFAULT_AISLES, aisleOf, guessAisle, type Aisle } from './aisles'
import { ListSheet } from './ListSheet'
import { EyeIcon, PencilIcon, PlusIcon, TagIcon } from './icons'
import { type Ingredient, type ListItem, type Location, type Member, type ShoppingList } from './types'

type SortBy = 'date' | 'name'
type Sort = { by: SortBy; dir: 'asc' | 'desc' }

function readSort(): Sort {
  const [by, dir] = (remember('sort') ?? '').split('-')
  return by === 'name' || by === 'date' ? { by, dir: dir === 'desc' ? 'desc' : 'asc' } : { by: 'date', dir: 'desc' }
}

const byName = new Intl.Collator('fr', { sensitivity: 'base', numeric: true })

function compare(sort: Sort) {
  return (a: ListItem, b: ListItem) => {
    const c = sort.by === 'name' ? byName.compare(a.label, b.label) : Date.parse(a.updated_at) - Date.parse(b.updated_at) || a.id - b.id
    return sort.dir === 'asc' ? c : -c
  }
}

interface Props {
  /** List named in the URL ("#/listes/marche"). */
  listSlug?: string
  /** Show another list: a history step, or `replace` to only fix the URL. */
  onList: (slug: string, replace?: boolean) => void
  /** Open the categories (name, icon, colour, order). */
  onCategories: () => void
}

/** The lists: shopping by category, and plain lists (a trip, gift ideas…). */
export function ListsScreen({ listSlug, onList, onCategories }: Props) {
  const lists = useTable<ShoppingList>('lists', 'position')
  const items = useTable<ListItem>('list_items', 'id')
  const ingredients = useTable<Ingredient>('ingredients', 'name')
  const aisleRows = useTable<Aisle>('aisles', 'position')
  const aisles = aisleRows.rows?.length ? aisleRows.rows : DEFAULT_AISLES
  const [hideDone, setHideDone] = useState(() => remember('hide-done') === '1')
  const [listSheet, setListSheet] = useState<ShoppingList | 'new' | null>(null)
  const [label, setLabel] = useState('')
  const [quantity, setQuantity] = useState('')
  const [detail, setDetail] = useState<number | null>(null) // item whose sheet is open
  const [error, setError] = useState('')
  const { members, me, since } = useVisit()
  const [sort, setSortState] = useState<Sort>(readSort)

  /** Click on a column: same column flips the order, the other one starts A→Z / newest first. */
  function sortBy(by: SortBy) {
    const next: Sort = sort.by === by ? { by, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { by, dir: by === 'name' ? 'asc' : 'desc' }
    setSortState(next)
    remember('sort', `${next.by}-${next.dir}`)
  }

  // The list in the URL, else the last one used, else the first.
  const current =
    lists.rows?.find((l) => slug(l.name) === listSlug) ??
    lists.rows?.find((l) => l.id === Number(remember('list'))) ??
    lists.rows?.[0]

  useEffect(() => {
    if (!current) return
    remember('list', String(current.id))
    if (slug(current.name) !== listSlug) onList(slug(current.name), true)
  }, [current, listSlug, onList])

  function toggleHideDone() {
    setHideDone(!hideDone)
    remember('hide-done', hideDone ? '0' : '1')
  }

  // Drag an item onto another category.
  const drag = useDragToGroup<string>((id, aisle) => {
    const item = items.rows?.find((i) => i.id === id)
    if (item) saveItem(item, { label: item.label, quantity: item.quantity, note: item.note, aisle, list_id: item.list_id })
  })

  // Slide an item left or right (phone) to tick or untick it.
  const swipe = useSwipe((id) => {
    const item = items.rows?.find((i) => i.id === id)
    if (item) toggleDone(item)
  })

  /**
   * Show a change at once and send it. Offline it waits in the outbox (offline.ts) and is
   * sent when the network comes back; if the server refuses it, get its state back.
   */
  async function optimistic(local: (rows: ListItem[]) => ListItem[], request: PromiseLike<{ error: { message: string } | null }>) {
    items.mutate(local)
    const { error } = await request
    setError(error ? error.message : '')
    if (error) items.reload()
  }

  /** Local copy of an item with some changes, marked as modified now. */
  const changed = (id: number, changes: Partial<ListItem>) => (rows: ListItem[]) =>
    rows.map((r) => (r.id === id ? { ...r, ...changes, updated_at: new Date().toISOString() } : r))

  if (!lists.rows || !items.rows) {
    return (
      <main className="screen">
        <h1>Listes</h1>
        <p className={lists.error || items.error ? 'error' : 'muted'}>{lists.error || items.error || 'Chargement…'}</p>
      </main>
    )
  }

  const mine = items.rows.filter((i) => i.list_id === current?.id).sort(compare(sort))
  const todo = mine.filter((i) => !i.done)
  const done = mine.filter((i) => i.done)
  const openCount = (id: number) => items.rows!.filter((i) => i.list_id === id && !i.done).length
  /** Added by someone else (the other one, or Claude) since my last visit. */
  const isNew = (i: ListItem) => !!since && !i.done && i.added_by !== me && Date.parse(i.created_at) > since
  const hasNew = (id: number) => items.rows!.some((i) => i.list_id === id && isNew(i))
  const findIngredient = (name: string) => ingredients.rows?.find((i) => fold(i.name) === fold(name))

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!current || !label.trim()) return
    const ing = findIngredient(label.trim())
    // The new row comes back with the insert (or, offline, a local copy): shown at once.
    const r = await insertRow<ListItem>(
      'list_items',
      {
        list_id: current.id,
        label: label.trim(),
        quantity: quantity.trim() || null,
        ingredient_id: ing?.id ?? null,
        aisle: current.by_aisle ? (ing?.aisle ?? guessAisle(label, aisles)) : null,
      },
      { done: false, note: null, menu_id: null, added_by: me },
    )
    setError(r.error ? r.error.message : '')
    if (r.data) items.mutate((rows) => upsert(rows, r.data as ListItem))
    setLabel('')
    setQuantity('')
  }

  /**
   * Remember the aisle on the product, for next time (in the background: the item itself
   * is saved without waiting). A product seen for the first time is created, and linked
   * to the item once the server gave its id.
   */
  function rememberAisle(item: ListItem, aisle: string) {
    const id = item.ingredient_id ?? findIngredient(item.label)?.id ?? null
    if (id) {
      updateRow('ingredients', id, { aisle })
      return id
    }
    insertRow('ingredients', { name: item.label, aisle }).then((r) => {
      if (!r.queued && r.data && item.id > 0) updateRow('list_items', item.id, { ingredient_id: r.data.id })
    })
    return null
  }

  /** Save an item's details (from its sheet, or a drag to another aisle). */
  async function saveItem(item: ListItem, c: ItemChanges) {
    const ingredientId = c.aisle !== aisleOf(item, aisles).name ? (rememberAisle(item, c.aisle) ?? item.ingredient_id) : item.ingredient_id
    const changes = { label: c.label, quantity: c.quantity, note: c.note, aisle: c.aisle, list_id: c.list_id, ingredient_id: ingredientId }
    await optimistic(changed(item.id, changes), updateRow('list_items', item.id, changes))
    return true
  }

  async function toReserve(item: ListItem, location: Location) {
    setDetail(null)
    const r = await insertRow('reserve_items', {
      label: item.label,
      quantity: item.quantity,
      location,
      ingredient_id: item.ingredient_id && item.ingredient_id > 0 ? item.ingredient_id : null,
    })
    if (r.error) return setError(r.error.message)
    await remove(item)
  }

  function toggleDone(item: ListItem) {
    optimistic(changed(item.id, { done: !item.done }), updateRow('list_items', item.id, { done: !item.done }))
  }

  async function remove(item: ListItem) {
    setDetail(null)
    await optimistic((rows) => rows.filter((r) => r.id !== item.id), deleteRows('list_items', [item.id]))
  }

  function row(it: ListItem) {
    return (
      <li key={it.id} className={'list-row' + (it.done ? ' is-done' : '') + (drag.dragging === it.id ? ' is-dragging' : '')}>
        <div className="list-row-main" {...swipe(it.id)}>
          {!it.done && current?.by_aisle && <DragHandle {...drag.handleProps(it.id, it.label)} />}
          {/* Only the box ticks; the name opens the details. */}
          <label className="tick">
            <input
              type="checkbox"
              aria-label={`${it.done ? 'Décocher' : 'Cocher'} ${it.label}`}
              checked={it.done}
              onChange={() => toggleDone(it)}
            />
          </label>
          <button className="item-open" onClick={() => setDetail(it.id)}>
            <span className="item-label">{it.label}</span>
            {it.quantity && <span className="muted"> {it.quantity}</span>}
            {isNew(it) && <span className="tag new">nouveau</span>}
            {it.note && <span className="item-note">{it.note}</span>}
          </button>
          <AddedBy member={members.find((m) => m.user_id === it.added_by)} />
          <time className="added-at muted" dateTime={it.updated_at} title={`Modifié le ${fullMoment(it.updated_at)}`}>
            {shortMoment(it.updated_at)}
          </time>
        </div>
      </li>
    )
  }

  // Only the categories that have items, also while dragging (an item goes to another
  // category through its sheet).
  const byAisle = current?.by_aisle
    ? aisles.map((a) => ({ aisle: a, items: todo.filter((i) => aisleOf(i, aisles).id === a.id) })).filter((g) => g.items.length)
    : []
  const opened = items.rows.find((i) => i.id === detail)

  return (
    <main className="screen">
      <div className="screen-head">
        <h1>Listes</h1>
        <button className="btn ghost small with-icon" onClick={onCategories}>
          <TagIcon />
          Catégories
        </button>
      </div>

      <div className="search-bar">
        <div className="chips" role="tablist" aria-label="Listes">
          {lists.rows.map((l) => (
            <button
              key={l.id}
              role="tab"
              aria-selected={l.id === current?.id}
              className={'chip' + (l.id === current?.id ? ' on' : '')}
              onClick={() => onList(slug(l.name))}
            >
              {l.name}
              {openCount(l.id) > 0 && (
                <span className={'count' + (hasNew(l.id) ? ' new' : '')} title={hasNew(l.id) ? 'Nouveaux articles' : undefined}>
                  {openCount(l.id)}
                </span>
              )}
            </button>
          ))}
          <button className="chip with-icon" onClick={() => setListSheet('new')} aria-label="Nouvelle liste" title="Nouvelle liste">
            <PlusIcon />
          </button>
        </div>
      </div>

      <form className="add-row" onSubmit={add}>
        <SuggestInput
          aria-label={`Ajouter à ${current?.name}`}
          placeholder={`Ajouter à ${current?.name}…`}
          value={label}
          onChange={setLabel}
          options={ingredients.rows?.map((i) => i.name) ?? []}
        />
        <input className="qty" aria-label="Quantité" placeholder="Qté" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        <button className="btn honey">Ajouter</button>
      </form>

      {error && <p className="error">{error}</p>}

      <div className="list-tools">
        {current && (
          <button className="btn ghost small with-icon" onClick={() => setListSheet(current)}>
            <PencilIcon />
            {current.name}
          </button>
        )}
        <button className={'btn ghost small with-icon' + (hideDone ? ' on' : '')} aria-pressed={hideDone} onClick={toggleHideDone}>
          <EyeIcon off={hideDone} />
          {hideDone ? 'Afficher les cochés' : 'Masquer les cochés'}
        </button>
      </div>

      {todo.length === 0 && done.length === 0 ? (
        <p className="muted">La liste est vide.</p>
      ) : (
        <div className="sort-head" role="group" aria-label="Trier">
          <SortButton label="Article" by="name" sort={sort} onClick={sortBy} />
          <SortButton label="Modifié" by="date" sort={sort} onClick={sortBy} />
        </div>
      )}

      {current?.by_aisle ? (
        byAisle.map((g) => (
          <section
            key={g.aisle.id}
            data-drop={g.aisle.name}
            className={'group aisle' + (drag.isOver(g.aisle.name) ? ' drop-target' : '')}
            style={{ '--aisle': g.aisle.color } as CSSProperties}
          >
            <h2 className="aisle-head">
              <span className="aisle-icon" aria-hidden="true">
                {g.aisle.icon}
              </span>
              {g.aisle.name}
            </h2>
            <ul className="dish-list">{g.items.map(row)}</ul>
          </section>
        ))
      ) : (
        todo.length > 0 && <ul className="dish-list plain-list">{todo.map(row)}</ul>
      )}
      {drag.ghost}

      {done.length > 0 && hideDone && (
        <p className="muted small">
          {done.length} article{done.length > 1 ? 's' : ''} coché{done.length > 1 ? 's' : ''} masqué{done.length > 1 ? 's' : ''}.
        </p>
      )}

      {done.length > 0 && !hideDone && (
        <section className="group">
          <div className="row-between">
            <h2>Dans le panier</h2>
            <button
              className="btn ghost small"
              onClick={() => {
                const ids = done.map((d) => d.id)
                optimistic((rows) => rows.filter((r) => !ids.includes(r.id)), deleteRows('list_items', ids))
              }}
            >
              Retirer les {done.length} articles cochés
            </button>
          </div>
          <ul className="dish-list">{done.map(row)}</ul>
        </section>
      )}

      {opened && (
        <ListItemSheet
          key={opened.id}
          item={opened}
          lists={lists.rows}
          aisles={aisles}
          addedBy={members.find((m) => m.user_id === opened.added_by)?.display_name}
          onClose={() => setDetail(null)}
          onSave={async (c) => {
            setDetail(null)
            return saveItem(opened, c)
          }}
          onReserve={(loc) => toReserve(opened, loc)}
          onDelete={() => remove(opened)}
        />
      )}

      {listSheet && (
        <ListSheet
          list={listSheet === 'new' ? null : listSheet}
          lists={lists.rows}
          count={listSheet === 'new' ? 0 : items.rows.filter((i) => i.list_id === listSheet.id).length}
          onClose={() => setListSheet(null)}
          onSaved={(l) => {
            lists.mutate((rows) => upsert(rows, l))
            setListSheet(null)
            onList(slug(l.name))
          }}
          onDeleted={(id) => {
            lists.mutate((rows) => rows.filter((r) => r.id !== id))
            items.mutate((rows) => rows.filter((r) => r.list_id !== id))
            setListSheet(null)
            const other = lists.rows!.find((r) => r.id !== id)
            if (other) onList(slug(other.name), true)
          }}
        />
      )}
    </main>
  )
}

/**
 * Household members (for their photos), who I am, and my previous visit to the lists:
 * opening the screen, or coming back to the app on it, counts as a visit.
 */
function useVisit() {
  const [members, setMembers] = useState<Member[]>(() => readCache<Member[]>('members') ?? [])
  const [me, setMe] = useState<string | null>(null)
  const [since, setSince] = useState<number | null>(null)

  useEffect(() => {
    supabase
      .from('members')
      .select('user_id, display_name, avatar_url')
      .then(({ data }) => {
        // Offline: keep the copy on the device.
        if (!data) return
        setMembers(data as Member[])
        writeCache('members', data)
      })
    supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id ?? null))

    async function visit() {
      const { data } = await supabase.rpc('mark_lists_seen')
      setSince(data ? Date.parse(data as string) : null)
    }
    visit()
    const onVisible = () => document.visibilityState === 'visible' && visit()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  return { members, me, since }
}

/** Photo of who added an item (or their initial if there is no photo). */
function AddedBy({ member }: { member?: Member }) {
  if (!member) return null
  const label = `Ajouté par ${member.display_name}`
  return member.avatar_url ? (
    <img className="avatar" src={member.avatar_url} alt={label} title={label} width={24} height={24} referrerPolicy="no-referrer" />
  ) : (
    <span className="avatar initial" title={label} aria-label={label}>
      {member.display_name.slice(0, 1)}
    </span>
  )
}

function SortButton({ label, by, sort, onClick }: { label: string; by: SortBy; sort: Sort; onClick: (by: SortBy) => void }) {
  const active = sort.by === by
  const order =
    by === 'name' ? (sort.dir === 'asc' ? 'de A à Z' : 'de Z à A') : sort.dir === 'asc' ? 'du plus ancien' : 'du plus récent'
  return (
    <button
      type="button"
      className={'sort-btn' + (active ? ' on' : '')}
      aria-pressed={active}
      title={active ? `Trié ${order}, toucher pour inverser` : `Trier par ${label.toLowerCase()}`}
      onClick={() => onClick(by)}
    >
      {label}
      <span aria-hidden="true">{active ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</span>
      {active && <span className="visually-hidden">, trié {order}</span>}
    </button>
  )
}
