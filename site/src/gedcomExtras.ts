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

/** Запис про людину зі стандартних тегів GEDCOM: професія, проживання, освіта тощо (для друку). */
export interface Fact {
  /** OCCU, RESI, EDUC, RELI, TITL, NATI, PROP, FACT, EVEN. */
  tag: string;
  value: string;
  /** TYPE під FACT/EVEN: назва запису своїми словами. */
  type?: string;
  /** Дата так, як записана у файлі. */
  date?: string;
  place?: string;
}
const FACT_TAGS = new Set(['OCCU', 'RESI', 'EDUC', 'RELI', 'TITL', 'NATI', 'PROP', 'FACT', 'EVEN']);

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
  /** Професія, проживання, освіта та інші записи, у порядку файлу. */
  facts: Fact[];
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
    dates: { BIRT?: string; DEAT?: string }; died: boolean; facts: Fact[];
  };
  const people = new Map<string, Raw>();
  let indi: Raw | undefined;
  let famc: string | undefined; // FAMC рівня 1, під яким ми зараз
  let source: string | undefined;
  let inSourceNote = false;
  let name: string | undefined; // NAME рівня 1, під яким ми зараз
  let event: 'BIRT' | 'DEAT' | undefined; // перша подія такого типу, під якою ми зараз
  let fact: Fact | undefined; // запис рівня 1 (професія, проживання…), під яким ми зараз

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const level = Number(m[1]), xref = m[2], tag = m[3].toUpperCase(), value = (m[4] ?? '').trim();
    if (level === 0) {
      indi = undefined; source = undefined; name = undefined; famc = undefined; fact = undefined;
      if (tag === 'INDI' && xref) people.set(xref.slice(1, -1), (indi = { married: [], sourceIds: [], pedigree: {}, dates: {}, died: false, facts: [] }));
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
      fact = FACT_TAGS.has(tag) ? { tag, value } : undefined;
      if (fact) indi.facts.push(fact);
    }
    if (fact && level === 2) {
      if (tag === 'TYPE') fact.type = value;
      if (tag === 'DATE') fact.date = value;
      if (tag === 'PLAC') fact.place = value;
      // Адреса – лише коли місця не вказано: ADDR чи її місто.
      if ((tag === 'ADDR' || tag === 'CITY') && !fact.place && value) fact.place = value;
      if ((tag === 'CONT' || tag === 'CONC') && value) fact.value += (tag === 'CONT' ? ' ' : '') + value;
    }
    if (fact && level === 3 && tag === 'CITY' && !fact.place) fact.place = value;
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
      facts: p.facts.filter(f => f.value || f.place || f.date),
    });
  }
  return result;
}

/**
 * Усі примітки людини чи сім'ї з файлу, у порядку запису: власні (`1 NOTE`) і до подій (`2 NOTE`
 * під BIRT, DEAT, MARR, RESI…), з продовженнями CONT/CONC. Посилання `NOTE @N1@` на окремий
 * запис примітки розгортаються. Читаємо самі, бо topola не бачить приміток до подій без дати й місця.
 */
export function readNotes(text: string): Map<string, string[]> {
  const shared = new Map<string, string>();
  const refs = new Map<string, string[]>(); // xref → примітки й посилання @N@ по порядку
  let owner: string[] | undefined; // список, куди пишемо
  let current: { list: string[]; at: number; level: number } | undefined; // примітка, яку зараз продовжуємо
  let sharedId: string | undefined;
  let parent = ''; // тег рівня 1, під яким ми зараз
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const level = Number(m[1]), xref = m[2], tag = m[3].toUpperCase(), value = m[4] ?? '';
    if (level === 0) {
      owner = undefined; current = undefined; sharedId = undefined;
      if ((tag === 'INDI' || tag === 'FAM') && xref) refs.set(xref.slice(1, -1), (owner = []));
      if (tag === 'NOTE' && xref) { sharedId = xref; shared.set(xref, value); }
      continue;
    }
    if (sharedId) {
      if (level === 1 && (tag === 'CONT' || tag === 'CONC')) shared.set(sharedId, shared.get(sharedId)! + (tag === 'CONT' ? '\n' : '') + value);
      continue;
    }
    if (!owner) continue;
    if (current && level === current.level + 1 && (tag === 'CONT' || tag === 'CONC')) {
      current.list[current.at] += (tag === 'CONT' ? '\n' : '') + value;
      continue;
    }
    current = undefined;
    if (level === 1) parent = tag;
    // Примітки до джерела й фото – про запис у джерелі, не про людину.
    if (tag === 'NOTE' && (level === 1 || (level === 2 && parent !== 'SOUR' && parent !== 'OBJE'))) {
      owner.push(value);
      current = { list: owner, at: owner.length - 1, level };
    }
  }
  const result = new Map<string, string[]>();
  for (const [id, list] of refs) {
    const notes = list.map(n => (/^@[^@]+@$/.test(n.trim()) ? shared.get(n.trim()) ?? '' : n)).filter(n => n.trim());
    if (notes.length) result.set(id, notes);
  }
  return result;
}
