# Ours & Co

Family PWA for meals, shopping lists, pantry/freezer stock and tasks with reminders. UI and data are in French.

- App: Vite + React + TypeScript, PWA (vite-plugin-pwa), deployed to GitHub Pages
  (`https://ocombe.github.io/ours-and-co/`) by `.github/workflows/deploy.yml` on push to `main`.
- Data: Supabase project `ours-and-co` (ref `xeobqdfkjbtclosrfhmi`, eu-west-3).
  Schema changes live in `supabase/migrations/`; apply them with the Supabase MCP `apply_migration`.
- Local spec and raw data (`SPEC.md`, `data/`) are git-ignored on purpose: the repo is public.
- Offline: screens start from a copy kept in localStorage; shopping, reserve and eaten-part changes
  made offline wait in an outbox (`src/offline.ts`) and are sent in order when the network comes back.

## Reading and changing data from a chat

Use the Supabase connector (`execute_sql`) on project `xeobqdfkjbtclosrfhmi`.
Prefer the helper functions in the `claude` schema over raw writes:

```sql
-- Search dishes by name, old FamilyWall spellings or ingredient (fuzzy: typos and accents forgiven, best first)
select id, name, category, usual_moment, meals_covered from claude.find_dishes('courge');

-- Add a wish for the next menu (dish name, accent/case-insensitive; must match one dish)
select * from claude.add_wish('Raclette', 'envie de fromage');

-- Add a dish to the current (latest) menu; kind = 'midi' | 'soir' | 'kids' (default from the dish)
select * from claude.add_to_menu('Poulet rôti', 'midi');

-- Add to a list by its name (Marché, Carrefour, Picard, Courses, Pharmacie, Vrac, Bricolage, Ikea, or any list made in the app); quantity and note optional
select * from claude.add_to_list('Marché', 'Poireaux', '3', 'pour la soupe');

-- Add to the reserve (location: congélateur, frigo or placard)
select * from claude.add_to_reserve('Magrets de canard', '2', 'congélateur');

-- Add a dish (fails if the name already exists)
select * from claude.add_dish(
  p_name => 'Curry de potimarron', p_category => 'végétarien',
  p_usual_moment => 'soir', p_meals_covered => 2, p_kids_ok => null,
  p_season => 'winter', p_notes => 'Recette : …', p_link => null);
```

Tables (all in `public`, protected by RLS for household members; Claude runs as `postgres`):

| Table | What |
|---|---|
| `dishes` | the catalogue. `usual_moment`: midi / soir / both / dessert (a preference, not a rule). `meals_covered`: how many meals one batch covers for 2 people. `effort`: quick / normal / long. `kids_ok`: null = unknown. `kids_only`: only for the girls (e.g. cordons bleus), not counted in the week's meals. `to_review`: imported guess, to check. `aliases`: old FamilyWall names. |
| `ingredients`, `dish_ingredients` | products with preferred `store` (a list name) and `aisle`; dish quantities are for 2 people |
| `history` | meals eaten. FamilyWall imports have `eaten_on` null and `legacy_rank` (higher = more recent) |
| `menus` | one per week, `starts_on` = Saturday; `need_midi` / `need_soir` = meals to cover (`need_weekend` is no longer used, always 0) |
| `menu_items` | dishes of a menu: `kind` midi/soir/kids (kids = for the girls, not counted in the needs), `meals` covered, `eaten` parts; `source` generated/manual/wish/leftover |
| `wishes` | dishes to put first in the next menu |
| `aisles` | categories of the lists (rayons): `name`, `icon` (emoji), `color`, `position`; built-in ones have a `key` used by the automatic guess (`src/aisles.ts`). Items and products refer to them by name (renames cascade). |
| `lists`, `list_items` | lists (`by_aisle`: grouped by category, off for plain lists like a trip or gift ideas) and their items (`aisle` = category name, `menu_id` set when filled from a menu, `note` = free note, `added_by` = member who added it, null when added by Claude, `updated_at` = last change, shown in the app) |
| `reserve_items` | what we already have (freezer, fridge, pantry); kept off shopping lists, favoured by the generator |
| `tasks` | things to do (tab Tâches): `assignees` = member ids (empty = everyone), `due_at` (+ `due_all_day`: midnight Paris, no time), `remind_at` = next push reminder, `repeat_every` + `repeat_unit` (day/week/month) + `repeat_from` (`schedule` = fixed dates, `done` = N after the last time). A repeated task is never `done`: completing it moves `due_at`/`remind_at` to the next time (`private.task_complete`, same rule in `src/tasks.ts`). `reminded_for` / `action_token` are managed by the reminders, don't set them |
| `task_categories` | categories of the tasks (`name`, `icon`, `color`, `position`), separate from the lists' `aisles` |
| `push_subscriptions` | phones that turned notifications on (one row per browser) |
| `members` | household accounts allowed to use the app (`avatar_url` = Google photo, `lists_seen_at` = last visit to the lists, for the "nouveau" badges) |

## Push notifications

Adding a shopping item notifies the other members' phones ("Olivier a ajouté 3 produits à Marché"),
even with the app closed. A trigger queues the item in `private.push_queue`; every minute pg_cron
(`private.push_flush`) calls the Edge Function `send-push` (`supabase/functions/send-push`, deploy it
with the Supabase MCP `deploy_edge_function`, `verify_jwt: false`) for groups quiet for a minute.
The function gets them from `public.push_take_batch()` (service role only) and sends Web Push;
the VAPID private key is in Vault (`vapid_private_key`), the public key in `src/push.ts`. The phone
shows it with `public/push-sw.js`. Items Claude adds (`added_by` null) notify everyone.

Task reminders go the same way: `private.push_flush` also calls `send-push` when a task's `remind_at`
is reached, and the function takes them from `public.task_take_reminders()` (service role only), to
the assignees' devices (everyone's when there are none). Each reminder gets a one-time `action_token`:
the notification's buttons "✓ Fait" and "Dans 1 h" call `public.task_action(task, token, 'done' | 'snooze')`
with the public key, without signing in.

## Household rules (for suggestions and menus)

- 2 people per meal. The menu only knows lunches (midi) and dinners (soir); weekend lunches are not apart.
- Some dishes are only for the girls (`kids_only`): they go to the "Pour les filles" part and do not count.
- Meat dishes are usually lunch; quiches, salmon dishes, croque monsieur, caillettes, saucisson brioché are usually dinner.
- One dish can cover several meals (quiche = 2 dinners, roast chicken = 3 lunches).
- Long dishes (couscous, paella…) are rare: at most one per week.
- Generated menus have at most one dish per meat or fish (volaille, porc, boeuf, veau/agneau, poisson): no two chicken or fish dishes. Pasta, soup… may repeat. Dishes added by hand are never refused.
- Shopping: market on Saturday morning, Carrefour on Wednesday morning.
- "Fushis" = home-made "faux sushis" (raw salmon on rice), not fusilli.
- Steaks and steaks hachés are different dishes.

Before adding a dish, search for it first to avoid duplicates. Confirm with the user before deleting anything.
