import { fold } from './text'

/**
 * Categories of the lists (aisles of a shop), stored in `public.aisles`: name, icon, colour
 * and order can be changed in the app. The built-in ones have a `key` the automatic guess
 * below relies on, so renaming a category does not break it; categories made in the app
 * have no key (no automatic guess).
 */
export interface Aisle {
  id: number
  key: string | null
  name: string
  icon: string
  color: string
  position: number
}

/** The categories as created in the database (FamilyWall's, in its order): shown until the real ones are loaded. */
export const DEFAULT_AISLES: Aisle[] = [
  ['fruits', 'Fruits & Légumes', '🍎', '#43a047'],
  ['boucherie', 'Viande', '🍖', '#c0392b'],
  ['poissonnerie', 'Poissonnerie', '🐟', '#2e86c1'],
  ['boulangerie', 'Boulangerie', '🍞', '#c68a3c'],
  ['frais', 'Frais', '🥛', '#5dade2'],
  ['surgeles', 'Surgelés', '❄️', '#26c6da'],
  ['boissons', 'Boissons', '🧃', '#8e44ad'],
  ['feculents', 'Pâtes, Riz, Féculents', '🌾', '#d4a72c'],
  ['epicerie-salee', 'Épicerie salée', '🥜', '#a0522d'],
  ['epicerie-sucree', 'Épicerie sucrée', '🍪', '#d2691e'],
  ['aperitif', 'Apéritif', '🥜', '#b8860b'],
  ['conserves', 'Conserves', '🥫', '#e65100'],
  ['plats-cuisines', 'Plats cuisinés', '🍛', '#f4511e'],
  ['sauces', 'Sauces & Condiments', '🧂', '#8d6e63'],
  ['petit-dejeuner', 'Petit-déjeuner', '🥐', '#f9a825'],
  ['biscuits', 'Biscuits & Gâteaux', '🍪', '#bf8040'],
  ['confiserie', 'Confiserie', '🍫', '#6d4c41'],
  ['dessert', 'Dessert', '🍦', '#f06292'],
  ['beaute', 'Beauté & Hygiène', '🧴', '#e91e63'],
  ['pharmacie', 'Pharmacie', '💊', '#ef5350'],
  ['bebe', 'Bébé', '🍼', '#90caf9'],
  ['entretien', 'Entretien', '🧼', '#26a69a'],
  ['animaux', 'Animaux', '🐶', '#795548'],
  ['maison', 'Maison & Jardin', '🏡', '#607d8b'],
  ['charcuterie', 'Charcuterie', '🥓', '#ad1457'],
  ['papeterie', 'Papeterie', '📝', '#5e35b1'],
  ['non-classe', 'Non classé', '🏷️', '#9e9e9e'],
].map(([key, name, icon, color], i) => ({ id: -1 - i, key, name, icon, color, position: key === 'non-classe' ? 99 : i + 1 }))

const UNSORTED = 'non-classe'

/**
 * Keywords per category key (lowercase, no accents). A keyword can be several words
 * ("pomme de terre"); plurals in s / x are matched too. A leading "=" means the exact
 * word only, no plural ("=pate" is pâté, not pâtes).
 */
const KEYWORDS: Record<string, string[]> = {
  fruits: [
    'salade', 'laitue', 'mache', 'roquette', 'carotte', 'tomate', 'courge', 'butternut', 'potimarron', 'potiron',
    'citrouille', 'courgette', 'aubergine', 'poivron', 'oignon', 'ail', 'echalote', 'poireau', 'endive', 'epinard',
    'chou', 'chou fleur', 'brocoli', 'haricot', 'haricot vert', 'betterave', 'champignon', 'pomme de terre', 'patate',
    'avocat', 'banane', 'pomme', 'poire', 'clementine', 'mandarine', 'orange', 'citron', 'pamplemousse', 'kiwi',
    'fraise', 'framboise', 'myrtille', 'cerise', 'raisin', 'melon', 'pasteque', 'peche', 'nectarine', 'abricot', 'prune',
    'mangue', 'ananas', 'figue', 'cresson', 'blette', 'navet', 'radis', 'concombre', 'celeri', 'fenouil', 'artichaut',
    'asperge', 'petit pois', 'panais', 'topinambour', 'gingembre', 'chayote', 'herbe', 'persil', 'basilic', 'coriandre',
    'ciboulette', 'menthe', 'thym', 'romarin', 'aneth', 'legume', 'fruit',
  ],
  boulangerie: ['pain', 'baguette', 'ficelle', 'brioche', 'viennoiserie', 'croissant', 'chocolatine', 'fougasse'],
  boucherie: [
    'viande', 'poulet', 'dinde', 'pintade', 'boeuf', 'steak', 'veau', 'porc', 'agneau', 'gigot', 'roti', 'saucisse',
    'chipolata', 'merguez', 'cordon bleu', 'caillette', 'magret', 'canard', 'lapin', 'filet mignon', 'escalope', 'cote',
    'cotelette', 'entrecote', 'bavette', 'onglet', 'rumsteck', 'faux filet', 'paupiette', 'cuisse', 'aiguillette',
    'blanc de poulet', 'hache', 'quenelle',
  ],
  charcuterie: ['charcuterie', 'jambon', 'lardon', 'saucisson', 'chorizo', 'rillette', '=pate', 'terrine', 'bacon', 'coppa', 'salami', 'rosette', 'knack'],
  poissonnerie: [
    'poisson', 'saumon', 'cabillaud', 'lieu', 'dorade', 'daurade', 'sole', 'merlu', 'colin', 'bar', 'truite', 'sardine',
    'maquereau', 'eglefin', 'haddock', 'thon', 'crevette', 'gambas', 'moule', 'saint jacques', 'calamar', 'encornet',
    'crabe', 'huitre', 'surimi', 'fruit de mer',
  ],
  frais: [
    'oeuf', 'lait', 'beurre', 'creme', 'yaourt', 'skyr', 'fromage', 'fromage blanc', 'faisselle', 'petit suisse', 'comte',
    'chevre', 'emmental', 'gruyere', 'parmesan', 'mozzarella', 'burrata', 'ricotta', 'mascarpone', 'feta', 'kiri',
    'raclette', 'reblochon', 'tomme', 'morbier', 'camembert', 'brie', 'coulommiers', 'roquefort', 'cheddar',
    'cancoillotte', 'pate brisee', 'pate feuilletee', 'pate sablee', 'pate a pizza', 'feuille de brick',
  ],
  feculents: [
    'pates', 'riz', 'semoule', 'quinoa', 'boulgour', 'lentille', 'pois chiche', 'nouille', 'tagliatelle', 'penne',
    'macaroni', 'spaghetti', 'coquillette', 'fusilli', 'torsade', 'lasagne', 'gnocchi', 'ravioli', 'puree', 'flocon',
  ],
  'epicerie-salee': ['bouillon', 'fond de veau', 'fond de volaille', 'soupe', 'lait de coco', 'olive', 'farine de ble noir'],
  'epicerie-sucree': [
    'sucre', 'farine', 'levure', 'creme de marron', 'raisin sec', 'fruit sec', 'abricot sec', 'beurre de cacahuete',
    'chocolat patissier', 'chocolat noir patissier', 'vanille', 'amande en poudre', 'poudre d amande',
  ],
  aperitif: ['chips', 'cacahuete', 'noix', 'noisette', 'amande', 'pistache', 'cracker', 'tapenade', 'apero', 'aperitif'],
  conserves: ['conserve', 'mais', 'concentre de tomate', 'tomates pelees', 'pois en boite', 'sardines a l huile'],
  'plats-cuisines': ['plat cuisine', 'pizza', 'cassoulet', 'choucroute', 'taboule', 'hachis parmentier', 'lasagnes cuisinees', 'paella'],
  sauces: [
    'sauce', 'coulis', 'moutarde', 'mayonnaise', 'ketchup', 'vinaigre', 'huile', 'epice', 'sel', 'poivre', 'cornichon',
    'pesto', 'vinaigrette', 'harissa', 'curry', 'paprika', 'cumin', 'muscade', 'herbes de provence', 'sauce soja',
  ],
  'petit-dejeuner': [
    'cafe', 'the', 'tisane', 'infusion', 'cereale', 'muesli', 'granola', 'flocon d avoine', 'confiture', 'miel',
    'pate a tartiner', 'nutella', 'chocolat en poudre', 'cacao', 'biscotte',
  ],
  biscuits: ['biscuit', 'gateau', 'madeleine', 'cookie', 'petit beurre', 'galette', 'quatre quarts', 'brownie', 'gaufre'],
  confiserie: ['bonbon', 'chocolat', 'sucette', 'chewing gum', 'caramel', 'guimauve', 'reglisse', 'nougat'],
  dessert: ['dessert', 'creme dessert', 'compote', 'flan', 'mousse au chocolat', 'liegeois', 'riz au lait', 'ile flottante'],
  surgeles: ['surgele', 'glace', 'sorbet', 'esquimau', 'frite', 'picard'],
  boissons: ['eau', 'jus', 'vin', 'biere', 'cidre', 'champagne', 'sirop', 'soda', 'limonade', 'coca', 'rhum', 'whisky'],
  beaute: [
    'savon', 'shampoing', 'apres shampoing', 'gel douche', 'dentifrice', 'brosse a dent', 'deodorant', 'rasoir', 'coton',
    'maquillage', 'creme solaire', 'creme hydratante', 'lingette', 'mouchoir', 'serviette hygienique', 'tampon',
  ],
  bebe: ['bebe', 'couche', 'petit pot', 'lait infantile', 'lait de croissance', 'biberon', 'lingette bebe'],
  entretien: [
    'javel', 'lessive', 'adoucissant', 'liquide vaisselle', 'lave vaisselle', 'eponge', 'sac poubelle', 'sopalin',
    'essuie tout', 'papier', 'papier toilette', 'aluminium', 'film alimentaire', 'nettoyant', 'desinfectant',
    'vinaigre blanc',
  ],
  animaux: ['croquette', 'patee', 'litiere'],
  maison: [
    'ampoule', 'pile', 'abat jour', 'cartouche', 'vis', 'clou', 'peinture', 'bricolage', 'bougie', 'terreau', 'plante',
    'graine', 'engrais', 'jardin', 'fleur',
  ],
  papeterie: ['stylo', 'cahier', 'crayon', 'feutre', 'colle', 'scotch', 'enveloppe', 'ramette', 'papier imprimante', 'classeur', 'agenda'],
  pharmacie: ['doliprane', 'paracetamol', 'ibuprofene', 'medicament', 'pansement', 'vitamine', 'thermometre', 'serum physiologique'],
}

/** Words that decide the category wherever they are: "haricots verts surgelés", "thon en boîte". */
const OVERRIDES: [string, string[]][] = [
  ['surgeles', ['surgele']],
  ['conserves', ['en boite', 'en conserve']],
]

const ALL = Object.entries(KEYWORDS).flatMap(([key, list]) => list.map((k) => ({ key, words: k.split(' ') })))

function words(label: string) {
  return fold(label).split(/[^a-z0-9=]+/).filter(Boolean)
}

/** A word of the name is this keyword word (or its plural). */
function sameWord(word: string, key: string) {
  if (key.startsWith('=')) return word === key.slice(1)
  return word === key || word === key + 's' || word === key + 'x'
}

/** Position where the keyword's words appear in a row in the name, or -1. */
function wholeWordsAt(name: string[], key: string[]) {
  for (let i = 0; i + key.length <= name.length; i++) {
    if (key.every((k, j) => sameWord(name[i + j], k))) return i
  }
  return -1
}

/** Earliest match wins (the product is named first: "jus d'orange"), then the longest keyword. */
function best(matches: { key: string; at: number; length: number }[]): string | null {
  matches.sort((a, b) => a.at - b.at || b.length - a.length)
  return matches[0]?.key ?? null
}

/**
 * Key of the likely category of a product, in two steps:
 * 1. whole words (with plurals): "laitue" is not "lait", "veau" is not "eau";
 * 2. if nothing matched, parts of words, for keywords of 4 letters or more
 *    ("chouxfleur"); shorter ones would match almost anything.
 */
export function guessKey(label: string): string {
  const name = words(label)
  for (const [key, keys] of OVERRIDES) {
    if (keys.some((k) => wholeWordsAt(name, k.split(' ')) >= 0)) return key
  }
  const whole = ALL.map((k) => ({ key: k.key, at: wholeWordsAt(name, k.words), length: k.words.join(' ').length }))
  const byWord = best(whole.filter((m) => m.at >= 0))
  if (byWord) return byWord
  const text = name.join(' ')
  const partial = ALL.map((k) => ({ key: k.key, text: k.words.join(' ').replace(/^=/, '') }))
    .filter((k) => k.text.length >= 4)
    .map((k) => ({ key: k.key, at: text.indexOf(k.text), length: k.text.length }))
  return best(partial.filter((m) => m.at >= 0)) ?? UNSORTED
}

/** Name of the likely category of a product, among the current categories. */
export function guessAisle(label: string, aisles: Aisle[]): string {
  const key = guessKey(label)
  return (aisles.find((a) => a.key === key) ?? aisles.find((a) => a.key === UNSORTED) ?? aisles[aisles.length - 1]).name
}

/** Category to show an item in: the one set (by hand or when added), else a guess. */
export function aisleOf(item: { aisle: string | null; label: string }, aisles: Aisle[]): Aisle {
  return aisles.find((a) => a.name === item.aisle) ?? aisles.find((a) => a.name === guessAisle(item.label, aisles))!
}
