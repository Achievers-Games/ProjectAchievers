/**
 * Liste courte et choisie à la main : les listes publiques masquent trop de mots ordinaires
 * (« con » veut dire « avec » en espagnol, « bite » existe en anglais, 奶 signifie « lait »).
 * Un astérisque final accepte toutes les terminaisons. Ces mots-là n'ont de sens innocent
 * dans aucune des langues du site : ils sont masqués partout.
 */
// prettier-ignore
const WORDS = [
  // Français : « nique* » toucherait « niquel ». « Nike » s'écrit comme la marque, mais se lit « nique ».
  'bâtard*', 'bougnoule*', 'conard*', 'conasse*', 'connard*', 'connasse*', 'conne', 'couille*',
  'encul*', 'enfoiré*', 'fdp', 'merde*', 'nègre*', 'nik', 'nike', 'niker', 'nikez', 'nique', 'niqué', 'niquer',
  'niquent', 'niques', 'niquez', 'ntm', 'pédé',
  'pédés', 'pétasse*', 'pouffiasse*', 'putain*', 'pute', 'putes', 'salaud*', 'salope*', 'ta gueule',
  'tepu*', 'youpin*', 'zboub*', 'zgeg*',
  // Anglais : « retard » est un mot ordinaire en français.
  'asshole*', 'bastard*', 'bitch*', 'bullshit*', 'cock', 'cunt*', 'dickhead*', 'fag', 'faggot*',
  'fuck*', 'kys', 'motherf*', 'nigga*', 'nigger*', 'pussy', 'shit', 'shitty', 'slut*', 'wanker*',
  'whore*',
  // Allemand
  'arschloch*', 'fick', 'ficken', 'ficker', 'fickt', 'fotze*', 'hurensohn*', 'missgeburt*',
  'scheiß*', 'scheiss*', 'schlampe*', 'wichser*',
  // Espagnol : sans accent, « coño* » toucherait « conocer », « puto* » toucherait « putois ».
  'cabrón*', 'cabrones', 'gilipollas', 'hijueputa', 'joder', 'jodido*', 'maricón*', 'mierda*',
  'pendejo*', 'puta', 'putas', 'puto', 'putos', 'verga', 'vergas',
  // Portugais
  'arrombado*', 'babaca*', 'buceta*', 'caralho*', 'cuzão*', 'foda*', 'merda*', 'porra*', 'viado*',
  // Russe
  'бляд*', 'блять', 'ебан*', 'ебат*', 'ебло', 'гандон*', 'залуп*', 'мудак*', 'пидор*', 'пизд*',
  'сука', 'суки', 'хуе*', 'хуй*', 'хуя*',
];

/** Le japonais et le chinois n'ont pas d'espaces entre les mots : pas de limite à chercher. */
// prettier-ignore
const JOINED = [
  'キチガイ', 'ガイジ', 'クソ', 'ちんこ', 'まんこ', 'ファック', 'ビッチ', '死ね',
  '傻逼', '操你', '他妈的', '妈的', '草泥马', '婊子', '贱人', '王八蛋', '狗屎', '卧槽',
];

/** Grossiers dans une langue, ordinaires dans une autre : comptés seulement dans la leur. */
// prettier-ignore
const LOCAL: Record<string, string[]> = {
  fr: ['bite', 'bites', 'con', 'cons', 'cul', 'culs', 'nichon*', 'salopard*', 'teub*'],
  en: ['ass', 'asses', 'crap', 'dick', 'dicks', 'retard', 'retarded', 'retards', 'tits'],
  de: ['arsch', 'hure*', 'kacke', 'nutte*', 'schwanz', 'wixer'],
  es: ['coño', 'coños', 'culero*', 'culo', 'marica*', 'polla*', 'zorra*'],
  'pt-BR': ['bicha*', 'corno*', 'cu', 'pau', 'vadia*'],
  ru: ['говно', 'дерьмо', 'жопа', 'срать'],
  ja: ['バカ', 'ブス'],
  'zh-CN': ['混蛋', '奶子', '去死'],
};
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Des morceaux qui ne se cachent dans aucun mot courant : recherchés aussi à l'intérieur des noms. */
// prettier-ignore
const ROOTS = [
  'arschloch', 'bitch', 'caralho', 'connard', 'encule', 'faggot', 'fotze', 'fuck', 'hurensohn',
  'nigga', 'nigger', 'pussy', 'putain', 'salope', 'zboub', 'zgeg', 'пизд', 'хуи',
];

const LEET: Record<string, string> = {
  0: 'o',
  1: 'i',
  3: 'e',
  4: 'a',
  5: 's',
  7: 't',
  '@': 'a',
  $: 's',
};

/** Les caractères déjà vus : un texte russe ou japonais en répète quelques centaines. */
const plainChars = new Map<string, string>();

function plainChar(char: string) {
  const known = plainChars.get(char);
  if (known !== undefined) return known;
  const folded = char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const plain = folded.length === char.length ? folded : char;
  if (plainChars.size >= 4_096) plainChars.clear();
  plainChars.set(char, plain);
  return plain;
}

/** Retire accents et majuscules sans changer les positions : `censor` masque le texte d'origine. */
const fold = (text: string) =>
  text.replace(/[A-Z]+/g, (run) => run.toLowerCase()).replace(/[^\p{ASCII}]/gu, plainChar);

/** Ce qui peut remplacer une lettre : chiffres et symboles, ou la lettre cyrillique identique. */
const LOOKALIKE: Record<string, string> = {
  a: 'a4@а',
  c: 'cс',
  e: 'e3е',
  i: 'i1!',
  o: 'o0о',
  p: 'pр',
  s: 's5$',
  t: 't7',
};

/** « c.o.n.n.a.r.d » : la ponctuation entre deux lettres ne cache rien. */
const BETWEEN = '[._*\\-]*';

/** Chaque lettre peut être répétée à volonté : « connnnard ». */
const letters = (part: string) =>
  [...part].map((char) => `[${LOOKALIKE[char] ?? char}]+`).join(BETWEEN);

const word = (entry: string) => {
  const stem = fold(entry.replace(/\*$/, '')).split(' ').map(letters).join('\\s+');
  return entry.endsWith('*') ? `${stem}[\\p{L}\\p{N}]*` : stem;
};

/** « c o n n a r d » : des lettres isolées, à recoller avant de juger. */
const SPELLED = /(?<![\p{L}\p{N}])[\p{L}\p{N}](?: +[\p{L}\p{N}]){2,}(?![\p{L}\p{N}])/gu;

/** La lettre que chaque caractère peut remplacer : « @ » vaut « a ». */
const LETTER_OF = new Map(
  Object.entries(LOOKALIKE).flatMap(([letter, chars]) =>
    [...chars].map((char) => [char, letter] as const),
  ),
);
const SEPARATORS = new Set('._*-');

interface Entry {
  rank: number;
  source: string;
  /** Compilée au premier texte qui s'en approche : la plupart ne servent jamais. */
  pattern?: RegExp;
}

/** Les mots du filtre rangés lettre par lettre, sans les répétitions : « connard » suit « conard ». */
interface Node {
  next: Map<string, Node>;
  entries: Entry[];
}

interface Filter {
  root: Node;
  joined: string[];
  /** Les débuts possibles : un seul caractère à regarder pour presque tout le texte. */
  starts: Set<string>;
}

const node = (): Node => ({ next: new Map(), entries: [] });
const filters = new Map<string, Filter>();

function filterFor(locale?: string | null): Filter {
  const key = locale ?? '';
  const known = filters.get(key);
  if (known) return known;
  const local = LOCAL[key] ?? [];
  const root = node();
  const starts = new Set<string>();
  [...WORDS, ...local.filter((entry) => !UNSPACED.test(entry))].forEach((entry, rank) => {
    // Une expression en plusieurs mots se range à son premier mot.
    const [first = ''] = fold(entry.replace(/\*$/, '')).split(' ');
    let at = root;
    let last = '';
    for (const char of first) {
      const letter = LETTER_OF.get(char) ?? char;
      if (letter === last) continue;
      last = letter;
      const next = at.next.get(letter) ?? node();
      at.next.set(letter, next);
      at = next;
    }
    at.entries.push({ rank, source: word(entry) });
    for (const char of LOOKALIKE[first[0]!] ?? first[0]!) starts.add(char);
  });
  const joined = [...JOINED, ...local.filter((entry) => UNSPACED.test(entry))].map(fold);
  for (const entry of joined) starts.add(entry[0]!);
  const filter = { root, joined, starts };
  filters.set(key, filter);
  return filter;
}

/** Le texte est déjà en minuscules : les lettres simples se reconnaissent sans expression. */
function followsWord(text: string, index: number) {
  if (index === 0) return false;
  const code = text.charCodeAt(index - 1);
  if (code < 128) return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
  const paired = code >= 0xdc00 && code <= 0xdfff && index > 1;
  return /^[\p{L}\p{N}]/u.test(text.slice(index - (paired ? 2 : 1), index));
}

/** Le mot du filtre qui commence exactement ici, s'il y en a un. */
function wordAt(text: string, start: number, root: Node) {
  if (followsWord(text, start)) return undefined;
  const near: Entry[] = [];
  let at = root;
  let last = '';
  for (let index = start; index < text.length; index++) {
    const char = text[index]!;
    if (SEPARATORS.has(char)) continue;
    const letter = LETTER_OF.get(char) ?? char;
    if (letter === last) continue;
    const next = at.next.get(letter);
    if (!next) break;
    last = letter;
    at = next;
    near.push(...at.entries);
  }
  // L'ordre de la liste départage deux mots qui commencent au même endroit.
  for (const entry of near.sort((a, b) => a.rank - b.rank)) {
    entry.pattern ??= new RegExp(`${entry.source}(?![\\p{L}\\p{N}])`, 'uy');
    entry.pattern.lastIndex = start;
    const match = entry.pattern.exec(text);
    if (match) return match[0];
  }
  return undefined;
}

/**
 * Les grossièretés d'un texte déjà passé par `fold`, de gauche à droite. Une seule expression pour
 * toute la liste se lisait mieux, mais la compiler et la dérouler sur un guide prenait près d'une
 * seconde au processeur du NAS, et tout le site attendait.
 */
function* matches(text: string, { root, joined, starts }: Filter) {
  let index = 0;
  while (index < text.length) {
    const found = starts.has(text[index]!)
      ? (wordAt(text, index, root) ?? joined.find((entry) => text.startsWith(entry, index)))
      : undefined;
    if (found) yield { index, text: found };
    index += found?.length ?? 1;
  }
}

const hasMatch = (text: string, filter: Filter) => !matches(text, filter).next().done;

const FOLDED_ROOTS = ROOTS.map(fold);

/**
 * Remplace chaque grossièreté par autant d'astérisques que de caractères.
 * `locale` est la langue de l'auteur : un texte ancien sans langue reçoit le filtre commun.
 */
export function censor(text: string, locale?: string | null) {
  const filter = filterFor(locale);
  let shown = '';
  let position = 0;
  for (const match of matches(fold(text), filter)) {
    // « 455 » ressemble à « ass » : un nombre seul n'insulte personne.
    if (!/\p{L}/u.test(match.text)) continue;
    shown += text.slice(position, match.index) + '*'.repeat([...match.text].length);
    position = match.index + match.text.length;
  }
  return (shown + text.slice(position)).replace(SPELLED, (run) =>
    hasMatch(fold(run).replace(/ /g, ''), filter) ? '*'.repeat([...run].length) : run,
  );
}

/** Ce que voit le lecteur : le texte brut s'il a accepté les grossièretés, censuré sinon. */
export const displayText = (
  text: string,
  allowProfanity: boolean | undefined,
  locale?: string | null,
) => (allowProfanity ? text : censor(text, locale));

/** Pour un nom, plus strict qu'un message : « sh1t » ou « f.u.c.k » ne passent pas. */
export function isProfane(name: string, locale?: string | null) {
  const filter = filterFor(locale);
  const plain = fold(name).replace(/[013457@$]/g, (char) => LEET[char] ?? char);
  const joined = plain.replace(/[^\p{L}\p{N}]/gu, '');
  return (
    hasMatch(plain, filter) ||
    hasMatch(joined, filter) ||
    FOLDED_ROOTS.some((root) => joined.includes(root))
  );
}
