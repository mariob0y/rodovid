// Те, чого не передає розбір Topola: прізвища після шлюбу, джерела, документи джерел і тип зв'язку з батьками.
// Читаємо лише стандартні поля GEDCOM 5.5.1 (NAME + TYPE married, FAMC + PEDI, NOTE і OBJE джерела) і поширені _MARNM, WWW.
import { isMetricType, readMetrics, type MetricRecord } from './metrics';
import { mediaPath } from './photo';

export interface SourceLink {
  url: string;
  /** Копія в веб-архіві (Wayback Machine та подібні), а не саме джерело. */
  archive: boolean;
}
export interface SourceInfo {
  /** Номер запису джерела без @ (S1): на нього посилаються примітки. */
  id: string;
  title: string;
  /** Інтернет-адреси з приміток джерела (NOTE) чи поля WWW. */
  links: SourceLink[];
  /** PDF цього джерела (з аркушем для цієї людини, якщо вказано). */
  documents: DocumentInfo[];
}

/**
 * Документ PDF (відсканована архівна справа), прикріплений до джерела:
 * `0 @S1@ SOUR` → `1 OBJE` → `2 FILE docs/справа.pdf` → `3 FORM pdf` (і `3 TITL` – назва документа),
 * або `1 OBJE @O1@` – посилання на окремий запис `0 @O1@ OBJE` (так зберігає Gramps).
 * Людина бачить документ, коли посилається на це джерело. До самої людини PDF не чіпляємо:
 * її `1 OBJE` – це фото.
 */
export interface DocumentInfo {
  /** Шлях усередині media/ (docs/справа.pdf). */
  file: string;
  /** Назва документа, а без неї – назва джерела. */
  title: string;
  /** Аркуш чи сторінка для цієї людини (з `PAGE` під `SOUR`), якщо вказано. */
  page?: string;
}

/** Архівна справа репресованої людини. */
export interface CaseFile {
  /** Номер і архів так, як записано: «П-100, Вигаданий архів». */
  ref: string;
  /** Скани PDF: документи джерел, на які посилається цей запис (`2 SOUR` під FACT). Порожньо – справи ще немає. */
  documents: DocumentInfo[];
  /**
   * Справу знайдено в архіві (каталозі), але скану ще немає:
   * є посилання (`2 NOTE`/`2 WWW`) або позначка в примітці (`2 NOTE Знайдено…` / `Не оцифровано` / `Потрібен скан` / `Є в архіві`).
   */
  found: boolean;
  /** Посилання на картку справи в електронному каталозі архіву (з `2 NOTE` чи `2 WWW` під FACT). */
  links: string[];
}

/** Справа, яку варто запросити в архіві: вона не про саму людину, але може розповісти про неї. */
export interface CaseRequest {
  /** Номер і архів так, як записано: «№ 100, Вигаданий архів». */
  ref: string;
  /** Що це за справа і навіщо вона, абзацами (`2 NOTE`). */
  notes: string[];
}

/** Ешелон, яким вивезли репресовану людину: з ешелонного списку, на який посилається запис «Репресовано». */
export interface Echelon {
  number: string;
  /** Рік у дужках з назви джерела; порожньо, якщо його там немає. */
  year: string;
  /** Де зберігається список (`1 PUBL` джерела); порожньо, якщо не вказано. */
  archive: string;
  /** Де в списку записана людина (аркуш, №, сторінка PDF – з `PAGE` під `SOUR`), якщо вказано. */
  page?: string;
  /** Скани PDF списку. */
  documents: DocumentInfo[];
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
/**
 * Репресовані: два звичайні записи FACT зі своєю назвою в TYPE, щоб їх розуміли й інші програми (Gramps):
 * `1 FACT Так` → `2 TYPE Репресовано` і `1 FACT П-100, Вигаданий архів` → `2 TYPE Архівна справа` (їх може бути кілька;
 * `2 SOUR` на джерело зі сканом PDF – справа в нас є; `2 NOTE` із посиланням чи «Знайдено…» / `2 WWW` – знайдено в архіві).
 * Ешелон – `2 SOUR` під «Репресовано» на джерело, чия назва починається з «Ешелонний список № 12345 (1950)».
 */
const REPRESSED = /^(репресован|repressed)/i;
const CASE_FILE = /^(архівна справа|archival file)$/i;
const CASE_FOUND = /^(?:статус\s*:\s*)?(знайдено|є в архіві|не оцифровано|потрібен скан|found|in archive|needs? scan)(?![а-яіїєґa-z])/i;
const ECHELON = /^(?:ешелон\S*(?:\s+список)?|echelon(?:\s+list)?)\s*(?:№|no\.?|#)?\s*(\d+)/i;
/**
 * Назва гілки родоводу: `1 FACT Вигадане` → `2 TYPE Гілка родоводу` в однієї людини з цієї гілки. Так називається вкладка
 * на сторінці «Справи репресованих» (cases.ts); у картці й друку цього запису немає, бо він не про людину.
 */
const BRANCH = /^(гілка родоводу|family branch)$/i;
/**
 * Справа, яку варто запросити: `1 FACT № 100, Вигаданий архів` → `2 TYPE Справа для запиту`, `2 NOTE` – опис. Записана в родича,
 * якого може стосуватися, хоч сам він у ній не фігурант. Видно лише на сторінці «Справи репресованих», не в картці й не в друку.
 */
const CASE_REQUEST = /^(справа для запиту|file to request)$/i;
const NO = /^(ні|no|n|false|0)$/i;
const FACT_TAGS = new Set(['OCCU', 'RESI', 'EDUC', 'RELI', 'TITL', 'NATI', 'PROP', 'FACT', 'EVEN']);

export interface PersonExtras {
  /** Прізвища після шлюбу, у порядку запису; без повторів. */
  marriedNames: string[];
  /** Джерела, на які посилається людина чи її події. */
  sources: SourceInfo[];
  /** Документи PDF цих джерел, у тому самому порядку; без повторів. */
  documents: DocumentInfo[];
  /** Тип зв'язку з батьками, якщо він не «birth»: famId → adopted | foster | … (FAMC + PEDI). */
  pedigree: Record<string, string>;
  /** Дати народження й смерті так, як вони записані у файлі (для форми дат). */
  dates: { BIRT?: string; DEAT?: string };
  /** Чи є запис про смерть (зокрема `1 DEAT Y` без дати). */
  died: boolean;
  /** Людина репресована: справи – номер і архів; ешелони. Порожньо, якщо справа чи ешелон невідомі. */
  repression?: {
    cases: CaseFile[]; echelons: Echelon[];
    /** Що сталося, словами: `2 NOTE` під «Репресовано». */
    about: string[];
  };
  /** Назва гілки родоводу, якщо вона записана в цієї людини. */
  branch?: string;
  /** Справи, які варто запросити, бо вони можуть розповісти про цю людину. */
  requests?: CaseRequest[];
  /** Професія, проживання, освіта та інші записи, у порядку файлу (без метричних: вони окремо, у metrics). */
  facts: Fact[];
  /** Записи з метричних книг (metrics.ts), у порядку файлу. */
  metrics: MetricRecord[];
}

const LINE = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?: (.*))?$/;
const surname = (name: string) => name.match(/\/([^/]*)\//)?.[1].trim() ?? '';
const URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)»]/g;
const ARCHIVES = /^https?:\/\/(web\.archive\.org|archive\.(org|today|ph|is|li|md|vn|fo))\//i;

export function readExtras(text: string): Map<string, PersonExtras> {
  const titles = new Map<string, string>();
  const places = new Map<string, string>(); // PUBL джерела: архів, фонд, справа
  const links = new Map<string, SourceLink[]>();
  type Media = { file?: string; form?: string; title?: string };
  /** Файли, прикріплені до джерел: прямо (`1 OBJE` + FILE) чи посиланням `1 OBJE @O1@`. */
  const sourceMedia = new Map<string, (Media | string)[]>();
  const mediaRecords = new Map<string, Media>();
  let media: Media | undefined; // OBJE, під яким ми зараз (у джерелі – рівень 1, окремий запис – рівень 0)
  let mediaLevel = 0;
  type Raw = {
    married: string[]; sourceIds: string[]; sourcePages: Map<string, string[]>; pedigree: Record<string, string>;
    dates: { BIRT?: string; DEAT?: string }; died: boolean; facts: Fact[];
  };
  const people = new Map<string, Raw>();
  let indi: Raw | undefined;
  let famc: string | undefined; // FAMC рівня 1, під яким ми зараз
  let source: string | undefined;
  let citing: { source: string; level: number } | undefined; // SOUR усередині INDI, під яким читаємо PAGE
  let inSourceNote = false;
  let name: string | undefined; // NAME рівня 1, під яким ми зараз
  let event: 'BIRT' | 'DEAT' | undefined; // перша подія такого типу, під якою ми зараз
  const factSources = new Map<Fact, string[]>(); // джерела (`2 SOUR`) під записами
  const factNotes = new Map<Fact, string[]>(); // примітки (`2 NOTE`) під записами
  const factLinks = new Map<Fact, string[]>(); // посилання (`2 NOTE`/`2 WWW`) під записами
  let fact: Fact | undefined; // запис рівня 1 (професія, проживання…), під яким ми зараз
  let factNote: { list: string[]; at: number } | undefined; // `2 NOTE` під поточним FACT
  let inFactLink = false; // `2 NOTE` чи `2 WWW` під поточним FACT (для `3 CONT`/`3 CONC`)
  const addFactLinks = (f: Fact, text: string) => {
    const found = text.match(URL_RE);
    if (!found) return;
    const list = factLinks.get(f) ?? [];
    for (const url of found) if (!list.includes(url)) list.push(url);
    factLinks.set(f, list);
  };

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const level = Number(m[1]), xref = m[2], tag = m[3].toUpperCase(), value = (m[4] ?? '').trim();
    if (level === 0) {
      indi = undefined; source = undefined; citing = undefined; name = undefined; famc = undefined; fact = undefined; factNote = undefined; inFactLink = false; media = undefined;
      if (tag === 'INDI' && xref) people.set(xref.slice(1, -1), (indi = { married: [], sourceIds: [], sourcePages: new Map(), pedigree: {}, dates: {}, died: false, facts: [] }));
      if (tag === 'SOUR' && xref) source = xref;
      if (tag === 'OBJE' && xref) { mediaRecords.set(xref, (media = {})); mediaLevel = 0; }
      continue;
    }
    if (media && level <= mediaLevel) media = undefined;
    if (source && level === 1 && tag === 'OBJE') {
      const list = sourceMedia.get(source) ?? [];
      if (/^@[^@]+@$/.test(value)) list.push(value);
      else { list.push((media = {})); mediaLevel = 1; }
      sourceMedia.set(source, list);
    }
    // FILE – одразу під OBJE; FORM і TITL – під FILE (5.5.1) чи під OBJE (5.5).
    if (media && level === mediaLevel + 1 && tag === 'FILE' && !media.file) media.file = value;
    if (media && level > mediaLevel && level <= mediaLevel + 2 && tag === 'FORM' && !media.form) media.form = value;
    if (media && level > mediaLevel && level <= mediaLevel + 2 && tag === 'TITL' && !media.title) media.title = value;
    if (source && level === 1 && tag === 'TITL') titles.set(source, value);
    if (source && level === 1 && tag === 'PUBL') places.set(source, value);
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
    if (citing && level <= citing.level) citing = undefined;
    if (citing && level === citing.level + 1 && tag === 'PAGE' && value) {
      const list = indi.sourcePages.get(citing.source) ?? [];
      if (!list.includes(value)) list.push(value);
      indi.sourcePages.set(citing.source, list);
    }
    if (level === 1) {
      name = tag === 'NAME' ? value : undefined;
      famc = tag === 'FAMC' && /^@[^@]+@$/.test(value) ? value.slice(1, -1) : undefined;
      if (tag === 'DEAT') indi.died = true;
      event = (tag === 'BIRT' || tag === 'DEAT') && !(tag in indi.dates) ? tag : undefined;
      if (event) indi.dates[event] = '';
      fact = FACT_TAGS.has(tag) ? { tag, value } : undefined;
      factNote = undefined;
      inFactLink = false;
      if (fact) indi.facts.push(fact);
    }
    if (fact && level === 2) {
      factNote = undefined;
      inFactLink = tag === 'NOTE' || tag === 'WWW';
      if (tag === 'TYPE') fact.type = value;
      if (tag === 'DATE') fact.date = value;
      if (tag === 'PLAC') fact.place = value;
      if (tag === 'SOUR' && /^@[^@]+@$/.test(value)) factSources.set(fact, [...(factSources.get(fact) ?? []), value]);
      if (tag === 'NOTE') {
        const list = factNotes.get(fact) ?? [];
        list.push(value);
        factNotes.set(fact, list);
        factNote = { list, at: list.length - 1 };
        addFactLinks(fact, value);
      }
      if (tag === 'WWW') addFactLinks(fact, value);
      // Адреса – лише коли місця не вказано: ADDR чи її місто.
      if ((tag === 'ADDR' || tag === 'CITY') && !fact.place && value) fact.place = value;
      if ((tag === 'CONT' || tag === 'CONC') && value) fact.value += (tag === 'CONT' ? ' ' : '') + value;
    }
    if (fact && level === 3) {
      if (tag === 'CITY' && !fact.place) fact.place = value;
      if (factNote && (tag === 'CONT' || tag === 'CONC')) factNote.list[factNote.at] += (tag === 'CONT' ? '\n' : '') + value;
      if (inFactLink && (tag === 'CONT' || tag === 'CONC')) addFactLinks(fact, value);
    }
    if (event && level === 2 && tag === 'DATE' && !indi.dates[event]) indi.dates[event] = value;
    if (famc && level === 2 && tag === 'PEDI' && value.toLowerCase() !== 'birth') indi.pedigree[famc] = value.toLowerCase();
    if (name !== undefined && level === 2 && tag === 'TYPE' && value.toLowerCase() === 'married') indi.married.push(surname(name));
    if (name !== undefined && level === 2 && tag === '_MARNM') indi.married.push(value.replace(/\//g, '').trim());
    if (tag === 'SOUR' && /^@[^@]+@$/.test(value)) {
      indi.sourceIds.push(value);
      citing = { source: value, level };
    }
  }

  /** PDF джерела: лише файли всередині media/ (зовнішніх адрес сайт не відкриває). */
  const documentsOf = (s: string): DocumentInfo[] => (sourceMedia.get(s) ?? []).flatMap(m => {
    const obj = typeof m === 'string' ? mediaRecords.get(m) : m;
    const file = obj?.file && mediaPath(obj.file);
    if (!obj || !file || !(/^pdf$/i.test(obj.form?.trim() ?? '') || /\.pdf$/i.test(file))) return [];
    const title = obj.title?.trim() || titles.get(s) || file.split('/').pop()!;
    return [{ file, title }];
  });

  const pageOf = (p: Raw, s: string) => (p.sourcePages.get(s) ?? []).join('; ');

  const repressionOf = (p: Raw): PersonExtras['repression'] => {
    const marks = p.facts.filter(f => REPRESSED.test(f.type ?? '') && !NO.test(f.value));
    if (!marks.length) return undefined;
    return {
      cases: p.facts.filter(f => CASE_FILE.test(f.type ?? '') && f.value).map(f => {
        const caseLinks = factLinks.get(f) ?? [];
        const notes = factNotes.get(f) ?? [];
        return {
          ref: f.value,
          documents: [...new Set(factSources.get(f))].flatMap(documentsOf),
          found: caseLinks.length > 0 || notes.some(n => CASE_FOUND.test(n.trim())),
          links: caseLinks,
        };
      }),
      echelons: [...new Set(marks.flatMap(f => factSources.get(f) ?? []))].flatMap(s => {
        const title = titles.get(s) ?? '', number = ECHELON.exec(title)?.[1];
        const page = pageOf(p, s);
        return number
          ? [{ number, year: title.match(/\((\d{4})\)/)?.[1] ?? '', archive: places.get(s) ?? '', ...(page ? { page } : {}), documents: documentsOf(s) }]
          : [];
      }),
      about: marks.flatMap(f => factNotes.get(f) ?? []).filter(Boolean),
    };
  };

  const requestsOf = (p: Raw): PersonExtras['requests'] => {
    const list = p.facts.filter(f => CASE_REQUEST.test(f.type ?? '') && f.value)
      .map(f => ({ ref: f.value, notes: (factNotes.get(f) ?? []).filter(Boolean) }));
    return list.length ? list : undefined;
  };

  const metrics = readMetrics(text);
  const result = new Map<string, PersonExtras>();
  for (const [id, p] of people) {
    const sourceIds = [...new Set(p.sourceIds)];
    const documents = new Map<string, DocumentInfo>();
    for (const s of sourceIds) {
      const page = pageOf(p, s);
      for (const d of documentsOf(s)) {
        const prev = documents.get(d.file);
        if (!prev) documents.set(d.file, page ? { ...d, page } : d);
        else if (page && !prev.page) prev.page = page;
      }
    }
    result.set(id, {
      marriedNames: [...new Set(p.married.filter(Boolean))],
      sources: sourceIds.flatMap(s => {
        const title = titles.get(s), page = pageOf(p, s);
        return title ? [{
          id: s.slice(1, -1), title, links: links.get(s) ?? [],
          documents: documentsOf(s).map(d => documents.get(d.file) ?? (page ? { ...d, page } : d)),
        }] : [];
      }),
      documents: [...documents.values()],
      pedigree: p.pedigree,
      dates: p.dates,
      died: p.died,
      repression: repressionOf(p),
      branch: p.facts.find(f => BRANCH.test(f.type ?? '') && f.value)?.value,
      requests: requestsOf(p),
      facts: p.facts.filter(f => (f.value || f.place || f.date) && !isMetricType(f.type) && !BRANCH.test(f.type ?? '') && !CASE_REQUEST.test(f.type ?? '')),
      metrics: metrics.get(id) ?? [],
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
  let factType = '';
  let pending: string[] | undefined; // примітки під FACT: відкидаємо для службових записів (архівна справа, справа для запиту, метрика)
  const flushFact = () => {
    if (pending && owner && !CASE_FILE.test(factType) && !CASE_REQUEST.test(factType) && !isMetricType(factType)) owner.push(...pending);
    pending = undefined;
    factType = '';
  };
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const level = Number(m[1]), xref = m[2], tag = m[3].toUpperCase(), value = m[4] ?? '';
    if (level === 0) {
      flushFact();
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
    if (level === 1) {
      flushFact();
      parent = tag;
      if (tag === 'FACT') pending = [];
    }
    if (level === 2 && parent === 'FACT' && tag === 'TYPE') factType = value.trim();
    // Примітки до джерела й фото – про запис у джерелі, не про людину.
    if (tag === 'NOTE' && (level === 1 || (level === 2 && parent !== 'SOUR' && parent !== 'OBJE'))) {
      const target = level === 2 && pending ? pending : owner;
      target.push(value);
      current = { list: target, at: target.length - 1, level };
    }
  }
  flushFact();
  const result = new Map<string, string[]>();
  for (const [id, list] of refs) {
    const notes = list.map(n => (/^@[^@]+@$/.test(n.trim()) ? shared.get(n.trim()) ?? '' : n)).filter(n => n.trim());
    if (notes.length) result.set(id, notes);
  }
  return result;
}
