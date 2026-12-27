import type { Role } from './auth';
import type { DocumentInfo, PersonExtras } from './gedcomExtras';

export type CaseStatus = 'have' | 'found' | 'missing';

/** Одна архівна справа й усі родичі, які в ній записані: родину часто вивозили за однією справою. */
export interface CaseGroup {
  /** Номер справи: «П-100». */
  number: string;
  /** Де зберігається; порожньо, якщо не вказано. */
  archive: string;
  people: string[];
  /** Скани PDF цієї справи. Порожньо – справи в нас ще немає. */
  documents: DocumentInfo[];
  /** Посилання на картку справи в електронному каталозі архіву. */
  links: string[];
  /** Є скан у нас, знайдено в архіві без скану, чи ще немає. */
  status: CaseStatus;
}

/** Справа, яку варто запросити, і родичі, про яких вона може розповісти. */
export interface RequestGroup {
  number: string;
  /** Де зберігається; порожньо, якщо не вказано. */
  archive: string;
  people: string[];
  /** Опис, абзацами. */
  notes: string[];
  /** Запит уже надіслано: абзац опису починається словами «Запит надіслано». */
  sent: boolean;
}

const REQUEST_SENT = /^(запит надіслано|request sent)/i;

/** Один ешелон і всі родичі, яких ним вивезли. */
export interface EchelonGroup {
  number: string;
  /** Рік з назви списку; порожньо, якщо не вказано. */
  year: string;
  /** Де зберігається список; порожньо, якщо не вказано. */
  archive: string;
  people: string[];
  /** Де в ешелонному списку записана кожна людина (id → поле `PAGE`: аркуш, №, сторінка PDF). */
  pages: Record<string, string>;
  /** Скани PDF ешелонного списку. */
  documents: DocumentInfo[];
}

export interface CaseSummary {
  have: CaseGroup[];
  found: CaseGroup[];
  missing: CaseGroup[];
  /** Справи, які варто запросити; до решти справ не зараховані. */
  requests: RequestGroup[];
  /** Репресовані, чия справа невідома. */
  unknown: string[];
  echelons: EchelonGroup[];
  /** Репресовані, чий ешелон невідомий (зокрема й ті, кого ешелоном не вивозили: у файлі цього не розрізнено). */
  noEchelon: string[];
  /** Усі репресовані. */
  people: string[];
}

/** Вкладка сторінки: родичі однієї гілки. main – видима всім, closed – закрита лінія (privacy.ts). */
export interface CaseBranch {
  id: 'main' | 'closed';
  /** Назва з файлу («Гілка родоводу»); порожньо, якщо не записана. */
  name: string;
  extras: Map<string, PersonExtras>;
}

/**
 * Чиї справи показати: адмінові – обидві гілки, кожна у своїй вкладці; акаунту «повний перегляд» (full) – лише закриту
 * лінію, бо це його рід; решті – нічого. closed – люди закритих ліній (`closedPeople`).
 */
export function caseBranches(extras: Map<string, PersonExtras>, closed: ReadonlySet<string>, role: Role | undefined): CaseBranch[] {
  if (role !== 'admin' && role !== 'full') return [];
  const branch = (id: CaseBranch['id'], isIn: (person: string) => boolean): CaseBranch => {
    const own = new Map([...extras].filter(([person]) => isIn(person)));
    return { id, name: [...own.values()].find(e => e.branch)?.branch ?? '', extras: own };
  };
  return [
    ...(role === 'admin' ? [branch('main', id => !closed.has(id))] : []),
    ...(closed.size ? [branch('closed', id => closed.has(id))] : []),
  ];
}

export const CASE_FILTERS = ['all', 'have', 'found', 'missing', 'unknown'] as const;
export type CaseFilter = typeof CASE_FILTERS[number];
export const ECHELON_FILTERS = ['all', 'known', 'unknown'] as const;
export type EchelonFilter = typeof ECHELON_FILTERS[number];

const addDocuments = (to: DocumentInfo[], from: DocumentInfo[]) => {
  for (const d of from) if (!to.some(x => x.file === d.file)) to.push({ file: d.file, title: d.title });
};

/** «П-100, Вигаданий архів» → ключ (без огляду на регістр, пробіли й дефіси), номер і архів. */
const parseRef = (ref: string) => {
  const at = ref.indexOf(',');
  return {
    key: ref.toLowerCase().replace(/[\s\-–—]/g, ''),
    number: (at < 0 ? ref : ref.slice(0, at)).trim(),
    archive: at < 0 ? '' : ref.slice(at + 1).trim(),
  };
};

/**
 * Зведення справ і ешелонів репресованих. Справу впізнаємо за записом «номер, архів» (без огляду на регістр, пробіли
 * й дефіси), тож та сама справа в кількох родичів тут одна. Справа «є», коли хоч в одного з них запис «Архівна справа»
 * посилається на джерело зі сканом PDF; «знайдено» – коли скану ще немає, але справа позначена посиланням чи приміткою
 * про наявність в архіві. Ешелон – за номером.
 */
export function collectCases(extras: Map<string, PersonExtras>): CaseSummary {
  const groups = new Map<string, CaseGroup>();
  const foundKeys = new Set<string>();
  const trains = new Map<string, EchelonGroup>();
  const requests = new Map<string, RequestGroup>();
  const unknown: string[] = [], noEchelon: string[] = [], people: string[] = [];
  for (const [id, e] of extras) {
    for (const { ref, notes } of e.requests ?? []) {
      const { key, ...named } = parseRef(ref);
      let g = requests.get(key);
      if (!g) requests.set(key, (g = { ...named, people: [], notes: [], sent: false }));
      if (!g.people.includes(id)) g.people.push(id);
      for (const n of notes) if (!g.notes.includes(n)) g.notes.push(n);
      g.sent ||= notes.some(n => REQUEST_SENT.test(n));
    }
    if (!e.repression) continue;
    people.push(id);
    if (!e.repression.cases.length) unknown.push(id);
    if (!e.repression.echelons.length) noEchelon.push(id);
    for (const c of e.repression.cases) {
      const { key, ...named } = parseRef(c.ref);
      let g = groups.get(key);
      if (!g) {
        g = { ...named, people: [], documents: [], links: [], status: 'missing' };
        groups.set(key, g);
      }
      if (!g.people.includes(id)) g.people.push(id);
      addDocuments(g.documents, c.documents);
      for (const url of c.links) if (!g.links.includes(url)) g.links.push(url);
      if (c.found) foundKeys.add(key);
    }
    for (const { documents, page, ...train } of e.repression.echelons) {
      let g = trains.get(train.number);
      if (!g) trains.set(train.number, (g = { ...train, people: [], pages: {}, documents: [] }));
      if (!g.people.includes(id)) g.people.push(id);
      if (page && !g.pages[id]) g.pages[id] = page;
      addDocuments(g.documents, documents);
    }
  }
  for (const [key, g] of groups) {
    g.status = g.documents.length ? 'have' : foundKeys.has(key) ? 'found' : 'missing';
  }
  const all = [...groups.values()].sort((a, b) =>
    a.archive.localeCompare(b.archive, 'uk') || a.number.localeCompare(b.number, 'uk', { numeric: true }));
  const echelons = [...trains.values()].sort((a, b) =>
    a.year.localeCompare(b.year) || a.number.localeCompare(b.number, 'uk', { numeric: true }));
  return {
    have: all.filter(g => g.status === 'have'),
    found: all.filter(g => g.status === 'found'),
    missing: all.filter(g => g.status === 'missing'),
    requests: [...requests.values()], unknown, echelons, noEchelon, people,
  };
}

/**
 * Репресовані, які проходять обидва фільтри, у порядку `summary.people`. Хто записаний у двох справах із різним
 * статусом, потрапляє у фільтр кожної з них.
 */
export function filterPeople(summary: CaseSummary, byCase: CaseFilter, byEchelon: EchelonFilter): string[] {
  const inCases = (list: CaseGroup[]) => new Set(list.flatMap(g => g.people));
  const none = new Set(summary.noEchelon);
  const allowed = byCase === 'all' ? undefined : byCase === 'unknown' ? new Set(summary.unknown) : inCases(summary[byCase]);
  return summary.people.filter(id =>
    (!allowed || allowed.has(id)) && (byEchelon === 'all' || none.has(id) === (byEchelon === 'unknown')));
}
