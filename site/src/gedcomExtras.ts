// Те, чого не передає розбір Topola: прізвища після шлюбу, джерела і тип зв'язку з батьками.
// Читаємо лише стандартні поля GEDCOM 5.5.1 (NAME + TYPE married, FAMC + PEDI, NOTE джерела) і поширені _MARNM, WWW.

export interface SourceLink {
  url: string;
  /** Копія в веб-архіві (Wayback Machine та подібні), а не саме джерело. */
  archive: boolean;
}
export interface SourceInfo {
  title: string;
  /** Інтернет-адреси з приміток джерела (NOTE) чи поля WWW. */
  links: SourceLink[];
}

export interface PersonExtras {
  /** Прізвища після шлюбу, у порядку запису; без повторів. */
  marriedNames: string[];
  /** Джерела, на які посилається людина чи її події. */
  sources: SourceInfo[];
  /** Тип зв'язку з батьками, якщо він не «birth»: famId → adopted | foster | … (FAMC + PEDI). */
  pedigree: Record<string, string>;
  /** Дати народження й смерті так, як вони записані у файлі (для форми дат). */
  dates: { BIRT?: string; DEAT?: string };
  /** Чи є запис про смерть (зокрема `1 DEAT Y` без дати). */
  died: boolean;
}

const LINE = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?: (.*))?$/;
const surname = (name: string) => name.match(/\/([^/]*)\//)?.[1].trim() ?? '';
const URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)»]/g;
const ARCHIVES = /^https?:\/\/(web\.archive\.org|archive\.(org|today|ph|is|li|md|vn|fo))\//i;

export function readExtras(text: string): Map<string, PersonExtras> {
  const titles = new Map<string, string>();
  const links = new Map<string, SourceLink[]>();
  type Raw = {
    married: string[]; sourceIds: string[]; pedigree: Record<string, string>;
    dates: { BIRT?: string; DEAT?: string }; died: boolean;
  };
  const people = new Map<string, Raw>();
  let indi: Raw | undefined;
  let famc: string | undefined; // FAMC рівня 1, під яким ми зараз
  let source: string | undefined;
  let inSourceNote = false;
  let name: string | undefined; // NAME рівня 1, під яким ми зараз
  let event: 'BIRT' | 'DEAT' | undefined; // перша подія такого типу, під якою ми зараз

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const level = Number(m[1]), xref = m[2], tag = m[3].toUpperCase(), value = (m[4] ?? '').trim();
    if (level === 0) {
      indi = undefined; source = undefined; name = undefined; famc = undefined;
      if (tag === 'INDI' && xref) people.set(xref.slice(1, -1), (indi = { married: [], sourceIds: [], pedigree: {}, dates: {}, died: false }));
      if (tag === 'SOUR' && xref) source = xref;
      continue;
    }
    if (source && level === 1 && tag === 'TITL') titles.set(source, value);
    // Адреси шукаємо в NOTE/WWW джерела, разом із продовженнями (CONT – новий рядок; CONC – той самий рядок, і
    // переносу всередині адреси не розпізнаємо, тож адреса має бути в одному рядку).
    if (source && level === 1) inSourceNote = tag === 'NOTE' || tag === 'WWW';
    if (source && inSourceNote && (level === 1 || (level === 2 && (tag === 'CONT' || tag === 'CONC')))) {
      const list = links.get(source) ?? [];
      for (const url of value.match(URL_RE) ?? [])
        if (!list.some(l => l.url === url)) list.push({ url, archive: ARCHIVES.test(url) });
      links.set(source, list);
    }
    if (!indi) continue;
    if (level === 1) {
      name = tag === 'NAME' ? value : undefined;
      famc = tag === 'FAMC' && /^@[^@]+@$/.test(value) ? value.slice(1, -1) : undefined;
      if (tag === 'DEAT') indi.died = true;
      event = (tag === 'BIRT' || tag === 'DEAT') && !(tag in indi.dates) ? tag : undefined;
      if (event) indi.dates[event] = '';
    }
    if (event && level === 2 && tag === 'DATE' && !indi.dates[event]) indi.dates[event] = value;
    if (famc && level === 2 && tag === 'PEDI' && value.toLowerCase() !== 'birth') indi.pedigree[famc] = value.toLowerCase();
    if (name !== undefined && level === 2 && tag === 'TYPE' && value.toLowerCase() === 'married') indi.married.push(surname(name));
    if (name !== undefined && level === 2 && tag === '_MARNM') indi.married.push(value.replace(/\//g, '').trim());
    if (tag === 'SOUR' && /^@[^@]+@$/.test(value)) indi.sourceIds.push(value);
  }

  const result = new Map<string, PersonExtras>();
  for (const [id, p] of people) {
    result.set(id, {
      marriedNames: [...new Set(p.married.filter(Boolean))],
      sources: [...new Set(p.sourceIds)].flatMap(s => {
        const title = titles.get(s);
        return title ? [{ title, links: links.get(s) ?? [] }] : [];
      }),
      pedigree: p.pedigree,
      dates: p.dates,
      died: p.died,
    });
  }
  return result;
}
