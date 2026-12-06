import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { Login } from './Login'
import { DishesScreen } from './DishesScreen'
import { MenuScreen } from './MenuScreen'
import { ListsScreen } from './ListsScreen'
import { CategoriesScreen } from './CategoriesScreen'
import { ReserveScreen } from './ReserveScreen'
import { TasksScreen } from './TasksScreen'
import { remember, useTable } from './useTable'
import { dueCount, useNow } from './tasks'
import type { Task } from './types'
import { useHashPath } from './route'
import { NotifySheet } from './NotifySheet'
import { OfflineBanner } from './OfflineBanner'
import { clearOfflineData, isNetworkError, readCache, writeCache } from './offline'

const TABS = [
  { id: 'menu', label: 'Menu' },
  { id: 'listes', label: 'Listes' },
  { id: 'taches', label: 'Tâches' },
  { id: 'plats', label: 'Plats' },
] as const
type Tab = (typeof TABS)[number]['id']

/** Pages without a tab of their own, and the tab they belong to. */
const PAGES: Record<string, Tab> = { reserve: 'menu', categories: 'listes', 'categories-taches': 'taches' }

function initialTab(): Tab {
  const saved = remember('tab')
  return TABS.find((t) => t.id === saved)?.id ?? 'menu'
}

type Membership = 'checking' | 'member' | 'outsider'

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [membership, setMembership] = useState<Membership>('checking')
  const { path, go } = useHashPath()

  // A tapped notification asks the open app to show its list.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'open' && typeof e.data.url === 'string') location.assign(e.data.url)
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [])
  // The URL says which tab; without one (first visit), the last tab used.
  const page = path?.[0] && path[0] in PAGES ? path[0] : null
  const tab: Tab = page ? PAGES[page] : (TABS.find((t) => t.id === path?.[0])?.id ?? initialTab())

  // Former addresses ("#/courses/marche", in notifications and bookmarks): now "#/listes/…".
  useEffect(() => {
    if (path?.[0] === 'courses') go(['listes', ...path.slice(1)], true)
  }, [path, go])

  useEffect(() => {
    remember('tab', tab)
    // Write the tab in the URL, without adding a history step (not over the sign-in callback).
    if (!path && !location.hash) go([tab], true)
  }, [tab, path, go])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) return
    setMembership('checking')
    // RLS only lets household members see the member list.
    supabase
      .from('members')
      .select('user_id')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        // Offline: trust the last answer for this account.
        if (error && isNetworkError(error)) {
          setMembership(readCache<string>('member') === session.user.id ? 'member' : 'outsider')
          return
        }
        setMembership(data ? 'member' : 'outsider')
        if (data) writeCache('member', session.user.id)
      })
  }, [session])

  // Nothing of this account stays on the device (copies, waiting changes).
  function signOut() {
    clearOfflineData()
    supabase.auth.signOut()
  }

  if (session === undefined) return null
  if (!session) return <Login />

  if (membership === 'checking') return null
  if (membership === 'outsider') {
    return (
      <main className="center-card">
        <h1 className="brand">Ours &amp; Co</h1>
        <p>
          Tu es connecté avec <strong>{session.user.email}</strong>, mais ce compte ne fait pas encore
          partie de la famille. Demande à Olivier de l’ajouter, puis recharge la page.
        </p>
        <button className="btn ghost" onClick={signOut}>
          Se déconnecter
        </button>
      </main>
    )
  }

  return <Household userId={session.user.id} path={path} go={go} page={page} tab={tab} onSignOut={signOut} />
}

interface HouseholdProps {
  userId: string
  path: string[] | null
  go: (segments: string[], replace?: boolean) => void
  page: string | null
  tab: Tab
  onSignOut: () => void
}

/** The app itself, for a household member. */
function Household({ userId, path, go, page, tab, onSignOut }: HouseholdProps) {
  const [notify, setNotify] = useState(false)
  // Loaded here for the tab's counter (my tasks late or for today), and shown by the tab.
  const tasks = useTable<Task>('tasks', 'id')
  const now = useNow()
  const due = dueCount(tasks.rows, userId, now)

  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand with-bear">
          <img src={import.meta.env.BASE_URL + 'icons/bear-head-128.png'} alt="" width="36" height="36" />
          Ours &amp; Co
        </span>
        <div className="topbar-actions">
          <button className="icon-btn bell" aria-label="Notifications" title="Notifications" onClick={() => setNotify(true)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.5A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.5L18 12.6V9a6 6 0 0 0-6-6Zm0 19a3 3 0 0 0 2.8-2H9.2A3 3 0 0 0 12 22Z" />
            </svg>
          </button>
          <button className="btn ghost small" onClick={onSignOut}>
            Se déconnecter
          </button>
        </div>
      </header>
      <OfflineBanner />
      {notify && <NotifySheet onClose={() => setNotify(false)} />}
      {page === 'reserve' && <ReserveScreen onBack={() => go(['menu'])} />}
      {page === 'categories' && <CategoriesScreen kind="lists" onBack={() => go(['listes'])} />}
      {page === 'categories-taches' && <CategoriesScreen kind="tasks" onBack={() => go(['taches'])} />}
      {!page && tab === 'taches' && <TasksScreen tasks={tasks} me={userId} onCategories={() => go(['categories-taches'])} />}
      {!page && tab === 'menu' && <MenuScreen onReserve={() => go(['reserve'])} />}
      {!page && tab === 'plats' && <DishesScreen />}
      {!page && tab === 'listes' && (
        <ListsScreen
          listSlug={path?.[1]}
          onList={(s, replace) => go(['listes', s], replace)}
          onCategories={() => go(['categories'])}
        />
      )}
      <nav className="tabbar" aria-label="Sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={'tab' + (tab === t.id ? ' active' : '')}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => go([t.id])}
          >
            <span className="tab-label">
              {t.label}
              {t.id === 'taches' && due > 0 && (
                <span className="tab-count" aria-label={`, ${due} à faire aujourd’hui`}>
                  {due}
                </span>
              )}
            </span>
          </button>
        ))}
      </nav>
    </div>
  )
}
