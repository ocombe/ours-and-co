export type Moment = 'midi' | 'soir' | 'both' | 'dessert'
export type Season = 'all' | 'winter' | 'summer'
export type Effort = 'quick' | 'normal' | 'long'

export interface Dish {
  id: number
  name: string
  category: string
  usual_moment: Moment
  meals_covered: number
  kids_ok: boolean | null
  /** Only for the girls: not counted in the meals to cover. */
  kids_only: boolean
  season: Season
  effort: Effort | null
  favorite: boolean
  to_review: boolean
  notes: string | null
  link: string | null
  aliases: string[]
  familywall_box: string[]
}

/** Dish plus how often and how recently it was eaten (from history). */
export interface DishWithStats extends Dish {
  times: number
  /** Weeks since it was last eaten; null if never. Estimated for FamilyWall imports. */
  weeksAgo: number | null
}

/** Which meals a menu item covers. `kids`: the girls only, not counted in the needs. */
export type Kind = 'midi' | 'soir' | 'kids'

export const KIND_LABEL: Record<Kind, string> = {
  midi: 'Midis',
  soir: 'Soirs',
  kids: 'Pour les filles',
}

export interface Menu {
  id: number
  starts_on: string
  need_midi: number
  need_soir: number
}

export interface MenuItem {
  id: number
  menu_id: number
  dish_id: number | null
  label: string
  kind: Kind
  meals: number
  eaten: number
  source: 'generated' | 'manual' | 'wish' | 'leftover'
  day: string | null
}

export interface Wish {
  id: number
  dish_id: number
  note: string | null
}

export const CATEGORIES = [
  'volaille',
  'porc',
  'boeuf',
  'veau/agneau',
  'poisson',
  'végétarien',
  'mixte',
  'salade',
  'soupe',
  'sucré',
] as const

export const MOMENT_LABEL: Record<Moment, string> = {
  midi: 'Midi',
  soir: 'Soir',
  both: 'Midi ou soir',
  dessert: 'Dessert',
}

export const SEASON_LABEL: Record<Season, string> = {
  all: 'Toute l’année',
  winter: 'Hiver',
  summer: 'Été',
}

export const EFFORT_LABEL: Record<Effort, string> = {
  quick: 'Rapide',
  normal: 'Normal',
  long: 'Long à faire',
}

export interface ShoppingList {
  id: number
  name: string
  position: number
  /** Items grouped by category (shopping); off for a trip, gift ideas… */
  by_aisle: boolean
}

export interface ListItem {
  id: number
  list_id: number
  label: string
  quantity: string | null
  /** Free note: "bio", "pour la quiche", a brand… */
  note: string | null
  done: boolean
  ingredient_id: number | null
  menu_id: number | null
  aisle: string | null
  /** Member who added it; null when added by Claude or imported. */
  added_by: string | null
  created_at: string
  /** Last change: added, renamed, quantity, aisle, ticked… */
  updated_at: string
}

export interface Member {
  user_id: string
  display_name: string
  avatar_url: string | null
}

export type Location = 'congélateur' | 'frigo' | 'placard'
export const LOCATIONS: Location[] = ['congélateur', 'frigo', 'placard']

export interface ReserveItem {
  id: number
  label: string
  quantity: string | null
  location: Location
  ingredient_id: number | null
}

export interface Ingredient {
  id: number
  name: string
  store: string | null
  aisle?: string | null
}

export interface TaskCategory {
  id: number
  name: string
  icon: string
  color: string
  position: number
}

export type RepeatUnit = 'day' | 'week' | 'month'

export interface Task {
  id: number
  title: string
  note: string | null
  category_id: number | null
  /** Members it is for; empty = everyone. */
  assignees: string[]
  created_by: string | null
  /** Due date; at midnight (local) when due_all_day. */
  due_at: string | null
  due_all_day: boolean
  /** Next reminder (push notification). */
  remind_at: string | null
  repeat_every: number | null
  repeat_unit: RepeatUnit | null
  /** Next date from the planned one (every Saturday) or from when it was done. */
  repeat_from: 'schedule' | 'done'
  done: boolean
  /** Last time it was done (also for a repeated task, which stays to do). */
  done_at: string | null
  done_by: string | null
  created_at: string
  updated_at: string
}
