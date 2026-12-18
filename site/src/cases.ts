import type { DocumentInfo, PersonExtras } from './gedcomExtras';

/** Одна архівна справа й усі родичі, які в ній записані: родину часто вивозили за однією справою. */
export interface CaseGroup {
  /** Номер справи: «П-100». */
  number: string;
  /** Де зберігається; порожньо, якщо не вказано. */
  archive: string;
  people: string[];
  /** Скани PDF цієї справи. Порожньо – справи в нас ще немає. */
  documents: DocumentInfo[];
}

export interface CaseSummary {
  have: CaseGroup[];
  missing: CaseGroup[];
  /** Репресовані, чия справа невідома. */
  unknown: string[];
  /** Усі репресовані. */
  people: string[];
}

/**
 * Зведення справ репресованих. Справу впізнаємо за записом «номер, архів» (без огляду на регістр, пробіли й дефіси),
 * тож та сама справа в кількох родичів тут одна. Справа «є», коли хоч в одного з них запис «Архівна справа»
 * посилається на джерело зі сканом PDF.
 */
export function collectCases(extras: Map<string, PersonExtras>): CaseSummary {
  const groups = new Map<string, CaseGroup>();
  const unknown: string[] = [], people: string[] = [];
  for (const [id, e] of extras) {
    if (!e.repression) continue;
    people.push(id);
    if (!e.repression.cases.length) unknown.push(id);
    for (const c of e.repression.cases) {
      const key = c.ref.toLowerCase().replace(/[\s\-–—]/g, '');
      const at = c.ref.indexOf(',');
      let g = groups.get(key);
      if (!g) {
        g = { number: (at < 0 ? c.ref : c.ref.slice(0, at)).trim(), archive: at < 0 ? '' : c.ref.slice(at + 1).trim(), people: [], documents: [] };
        groups.set(key, g);
      }
      if (!g.people.includes(id)) g.people.push(id);
      for (const d of c.documents) if (!g.documents.some(x => x.file === d.file)) g.documents.push(d);
    }
  }
  const all = [...groups.values()].sort((a, b) =>
    a.archive.localeCompare(b.archive, 'uk') || a.number.localeCompare(b.number, 'uk', { numeric: true }));
  return { have: all.filter(g => g.documents.length), missing: all.filter(g => !g.documents.length), unknown, people };
}
