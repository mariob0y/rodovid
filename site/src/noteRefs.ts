/**
 * Посилання в тексті приміток. У файлі родича чи джерело позначено номером запису в дужках: «Батько Ганни (I12)»,
 * «народився 5.03.1803 (S4, арк. 6)» – так номер не застаріє, коли змінять ім'я чи назву. На екрані й у друку номерів
 * немає: ім'я перед номером стає посиланням на картку, а замість джерела стоїть його коротка назва (`1 ABBR`).
 * Чисті функції: без React і DOM.
 */
export interface NoteNames {
  /** S1 → коротка назва: ABBR, а якщо її немає – початок TITL. */
  sources: Map<string, string>;
  /** I1 → усі імена людини (за народженням, після шлюбу…), без скісних рисок. */
  people: Map<string, string[]>;
}
/** Шматок примітки: звичайний текст або ім'я родича, на яке можна натиснути. */
export type NotePart = string | { person: string; text: string };

const LINE = /^\s*(\d+)\s+(?:@([^@]+)@\s+)?(\S+)(?: (.*))?$/;

export function readNoteNames(ged: string): NoteNames {
  const people = new Map<string, string[]>(), short = new Map<string, string>(), titles = new Map<string, string>();
  let id = '', record = '';
  for (const line of ged.split(/\r\n|\r|\n/)) {
    const m = LINE.exec(line);
    if (!m) continue;
    const tag = m[3].toUpperCase(), value = (m[4] ?? '').trim();
    if (m[1] === '0') { id = m[2] ?? ''; record = tag; continue; }
    if (m[1] !== '1' || !id || !value) continue;
    if (record === 'INDI' && tag === 'NAME') people.set(id, [...people.get(id) ?? [], value.replace(/\//g, ' ').replace(/\s+/g, ' ').trim()]);
    if (record === 'SOUR' && tag === 'ABBR') short.set(id, value);
    // «Метрична книга с. Вигадане (1801–1830): народження» → «Метрична книга с. Вигадане»
    if (record === 'SOUR' && tag === 'TITL') titles.set(id, value.split(/\s*[:(]|\s+–\s/)[0].trim() || value);
  }
  return { people, sources: new Map([...titles, ...short]) };
}

const WORD = /[\p{L}\d'’ʼ-]+/gu;
const common = (a: string, b: string) => {
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  return k;
};
/** Те саме слово в іншому відмінку: Ганна – Ганни, книга – книзі. Числа й короткі слова – лише точно. */
function sameWord(x: string, y: string): boolean {
  const a = x.toLowerCase(), b = y.toLowerCase();
  if (a === b) return true;
  if (/\d/.test(a + b)) return false;
  const k = common(a, b);
  return k >= 3 && k >= Math.max(a.length, b.length) - 4 && k >= Math.min(a.length, b.length) * 0.6;
}

/** Де в кінці тексту починається ім'я цієї людини; -1 – його там немає. */
function nameStart(text: string, names: string[]): number {
  const own = names.flatMap(n => n.match(WORD) ?? []);
  let start = -1, end = text.length;
  for (const m of [...text.matchAll(WORD)].reverse()) {
    // Слова імені стоять поспіль, лише через пробіл.
    if (text.slice(m.index + m[0].length, end).trim() || !/^\p{Lu}/u.test(m[0])) break;
    // Ім'я в примітці може бути й латиницею (як у закордонних записах), а в дереві – кирилицею.
    if (!/^[\p{Script=Latin}'’-]+$/u.test(m[0]) && !own.some(w => sameWord(w, m[0]))) break;
    start = end = m.index;
  }
  return start;
}
/** Чи назву джерела щойно сказано словами (в самій примітці, не підставлено нами): «за вступом до родоводу (S2)». */
function alreadyNamed(text: string, title: string): boolean {
  const near = text.slice(-100).match(WORD) ?? [];
  return (title.match(WORD) ?? []).every(w => near.some(n => sameWord(w, n)));
}

const depth = (text: string) => [...text].reduce((d, c) => (c === '(' ? d + 1 : c === ')' ? Math.max(0, d - 1) : d), 0);

export function noteParts(text: string, names: NoteNames): NotePart[] {
  const out: NotePart[] = [];
  let before = ''; // текст після останнього посилання
  let at = 0;
  for (const m of text.matchAll(/(?<![\p{L}\d/@№-])[A-Z]\d+(?![\p{L}\d-])/gu)) {
    const id = m[0], person = names.people.get(id), source = names.sources.get(id);
    // Номер – лише в дужках: поза ними «S7» чи «I1» може бути чим завгодно.
    if ((!person && source === undefined) || !depth(text.slice(0, m.index))) continue;
    before += text.slice(at, m.index);
    at = m.index + id.length;
    // «Ганни (» чи «(Ганни, » – розділювач, який зникне разом із номером.
    const gap = /(\s*\(|,\s*)$/.exec(before)?.[0] ?? '';
    const head = before.slice(0, before.length - gap.length);
    /** Прибрати номер: сам у дужках – разом із дужками, перед уточненням («S4, арк. 5») – лишити дужки. */
    const drop = () => {
      if (!gap.includes('(')) return head;
      if (text[at] === ')') { at++; return head; }
      at += /^[,;]?\s*/.exec(text.slice(at))![0].length;
      return before;
    };
    if (person) {
      const start = gap ? nameStart(head, person) : -1;
      const rest = start < 0 ? before : drop();
      const name = start < 0 ? person[0] : head.slice(start);
      if (start < 0) { out.push(before, { person: id, text: name }); before = ''; }
      else { out.push(head.slice(0, start), { person: id, text: name }); before = rest.slice(head.length); }
    } else if (gap.includes('(') && alreadyNamed(text.slice(0, m.index), source!)) before = drop();
    else before += source!;
  }
  out.push(before + text.slice(at));
  return out.filter(p => p !== '');
}

/** Та сама примітка без посилань – для друку й книги. */
export const noteText = (text: string, names: NoteNames) =>
  noteParts(text, names).map(p => (typeof p === 'string' ? p : p.text)).join('');
