import { parseGedcomDate, type gedcomToModel } from 'topola/gedcom';
import { formatDate } from '../dates';
import type { Fact, PersonExtras } from '../gedcomExtras';

/**
 * Нащадки однієї людини для друку – як звичні родичам роздруківки:
 * нумерований список «1. Андрій Ткачук, *1861 – †1909, господар» і схема з тими самими номерами
 * (чоловіки в квадратах, жінки в колах, покоління рядами з римськими цифрами).
 *
 * Номери йдуть поколіннями: спершу сама людина й подружжя, далі їхні діти, і кожен одразу
 * зі своїм подружжям, далі онуки в порядку батьків і так донизу. Якщо в сім'ї з дітьми
 * другий з батьків невідомий, у нього номер без тексту (як у паперових родоводах), а не вигадане ім'я.
 * Чисті функції: дані → план → HTML. Друкує браузер (src/print/printHtml.ts).
 */

type Model = ReturnType<typeof gedcomToModel>;
type Person = Model['indis'][number];
type Event = Person['birth'];

export interface DescFamily {
  famId: string;
  /** Подружжя; null – невідомий другий з батьків (лише коли в сім'ї є діти). */
  spouse: string | null;
  children: DescNode[];
}
export interface DescNode {
  id: string;
  gen: number;
  families: DescFamily[];
  /** Людина вже трапилася раніше (напр. нащадки двох гілок одружилися): тут лише номер, без гілки. */
  repeat: boolean;
  /** У копії гілки, обрізаної для схеми: вузол повного дерева. */
  origin?: DescNode;
}
/** famId – у подружжя: сім'я, з якою воно тут стоїть (для дати шлюбу). */
export interface Entry { no: number; id: string | null; gen: number; famId?: string }
export interface DescPlan {
  root: DescNode;
  /** Усі номери по порядку; id = null – невідомий з подружжя. */
  entries: Entry[];
  /** personId → номер. */
  no: Map<string, number>;
  /** Номер невідомого з подружжя: famId → номер. */
  unknownNo: Map<string, number>;
  generations: number;
}

export function planDescendants(model: Model, rootId: string): DescPlan | null {
  const people = new Map(model.indis.map(i => [i.id, i]));
  const fams = new Map(model.fams.map(f => [f.id, f]));
  if (!people.has(rootId)) return null;
  const seen = new Set<string>();
  const build = (id: string, gen: number): DescNode => {
    if (seen.has(id)) return { id, gen, families: [], repeat: true };
    seen.add(id);
    const families: DescFamily[] = [];
    for (const famId of people.get(id)?.fams ?? []) {
      const f = fams.get(famId);
      if (!f) continue;
      const other = f.husb === id ? f.wife : f.husb;
      const kids = (f.children ?? []).filter(c => people.has(c));
      const spouse = other && people.has(other) ? other : null;
      if (!spouse && !kids.length) continue;
      // Подружжя, яке саме є нащадком (родичі одружилися), у своїй гілці стоїть лише номером.
      if (spouse) seen.add(spouse);
      families.push({ famId, spouse, children: kids.map(c => build(c, gen + 1)) });
    }
    return { id, gen, families, repeat: false };
  };
  const root = build(rootId, 1);

  const entries: Entry[] = [];
  const no = new Map<string, number>();
  const unknownNo = new Map<string, number>();
  const give = (id: string, gen: number, famId?: string) => {
    if (no.has(id)) return;
    no.set(id, entries.length + 1);
    entries.push({ no: entries.length + 1, id, gen, ...famId && { famId } });
  };
  let level = [root];
  let generations = 0;
  while (level.length) {
    generations++;
    const next: DescNode[] = [];
    for (const n of level) {
      give(n.id, n.gen);
      if (n.repeat) continue;
      for (const f of n.families) {
        if (f.spouse) give(f.spouse, n.gen, f.famId);
        else { unknownNo.set(f.famId, entries.length + 1); entries.push({ no: entries.length + 1, id: null, gen: n.gen, famId: f.famId }); }
        next.push(...f.children);
      }
    }
    level = next;
  }
  return { root, entries, no, unknownNo, generations };
}

// ── Текст рядка ──

/** По батькові в кінці імені прибираємо: у роздруківках лише ім'я й прізвище. */
const PATRONYMIC = /(ович|евич|йович|івна|ївна|овна|евна|ічна)$/i;
export function shortName(p: Person): string {
  const words = (p.firstName ?? '').split(/\s+/).filter(Boolean);
  if (words.length > 1 && PATRONYMIC.test(words[words.length - 1])) words.pop();
  return [words.join(' '), p.lastName].filter(Boolean).join(' ') || 'Ім\'я невідоме';
}

/** Роки життя для заголовка: «*1861 – †1909». */
export function years(p: Person, extras?: PersonExtras): string {
  const b = formatDate(p.birth), d = formatDate(p.death);
  return [b && `*${b}`, (p.death || extras?.died) && `†${d}`.trimEnd()].filter(Boolean).join(' – ');
}

/** Дата повністю й місце в дужках: «12.03.1861 (Вигадане)». */
const at = (e: Event) => [formatDate(e, true), e?.place && `(${e.place})`].filter(Boolean).join(' ');

const FACT_LABELS: Record<string, string> = {
  RESI: 'Проживання', EDUC: 'Освіта', RELI: 'Віросповідання', TITL: 'Титул', NATI: 'Національність', PROP: 'Майно',
};
/** Період «FROM 1940 TO 1946» як проміжок, який розуміє розбір дат: «1940–1946», «після 1940», «до 1946». */
const period = (d: string) => d.trim()
  .replace(/^FROM\s+(.+?)\s+TO\s+(.+)$/i, 'BET $1 AND $2').replace(/^FROM\s+/i, 'AFT ').replace(/^TO\s+/i, 'BEF ');
/** Один запис: «Прикладів, вул. Вигадана (1930)». «Y» (лише позначка, що запис є) не пишемо. */
const factText = (f: Fact) => {
  const value = f.value === 'Y' ? '' : f.value;
  const date = f.date ? formatDate(parseGedcomDate(period(f.date)), true) || f.date : '';
  const text = [value, f.place].filter(Boolean).join(', ');
  return [text, date && `(${date})`].filter(Boolean).join(' ');
};

/**
 * «Андрій Ткачук, *12.03.1861 (Вигадане) – †1909 (Прикладів), господар. Проживання: Вигадане. Шлюб: 1910.»
 * Невідоме не пишемо, неточне лишається неточним («бл. 1867»).
 * marriage – шлюб з тим нащадком, поруч з яким людина стоїть у списку.
 */
export function entryText(p: Person, extras?: PersonExtras, marriage?: Event): string {
  const married = (extras?.marriedNames ?? []).filter(n => n !== p.lastName);
  const name = shortName(p) + (married.length ? ` (у шлюбі ${married.join(', ')})` : '');
  const birth = at(p.birth), death = at(p.death);
  const dates = [birth && `*${birth}`, (p.death || extras?.died) && `†${death}`.trimEnd()].filter(Boolean).join(' – ');
  const facts = extras?.facts ?? [];
  const jobs = facts.some(f => f.tag === 'OCCU')
    ? facts.filter(f => f.tag === 'OCCU').map(factText).filter(Boolean)
    : p.occupations ?? [];
  const head = [name, dates, jobs.join(', ')].filter(Boolean).join(', ');

  const groups = new Map<string, string[]>();
  for (const f of facts) {
    if (f.tag === 'OCCU') continue;
    const label = FACT_LABELS[f.tag] ?? (f.type || 'Подія');
    const text = factText(f);
    if (text) groups.set(label, [...groups.get(label) ?? [], text]);
  }
  const wed = at(marriage);
  if (wed) groups.set('Шлюб', [wed]);
  const more = [...groups].map(([label, list]) => `${label}: ${list.join('; ')}.`);
  return more.length ? `${head}. ${more.join(' ')}` : head;
}

const URL = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)»]/g;
/** Рядки-посилання (на сайті вони кнопки), на папері не потрібні. */
const LINK_LINE = /^\s*(Посилання|Архівна копія|Прочитано)(?![а-яіїєґ])/i;
/** Примітка для паперу: без адрес і рядків-посилань, в один абзац. */
export function cleanNote(note: string): string {
  return note.split(/\r?\n/).filter(l => !LINK_LINE.test(l)).join(' ')
    .replace(URL, '').replace(/\(\s*\)/g, '').replace(/\s+([.,;:])/g, '$1').replace(/\s+/g, ' ').trim();
}

/**
 * Примітки до рядка (notes – з readNotes): про людину та її події; у подружжя ще про шлюб і сім'ю
 * (у сім'ї з невідомим другим з батьків – біля номера без тексту).
 */
export function entryNotes(notes: Map<string, string[]>, personId?: string, famId?: string): string[] {
  const all = [...personId ? notes.get(personId) ?? [] : [], ...famId ? notes.get(famId) ?? [] : []];
  return [...new Set(all.map(cleanNote).filter(Boolean))];
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
export const roman = (n: number) => ROMAN[n - 1] ?? String(n);

// ── Схема ──

/** Розміри схеми в міліметрах. */
const SLOT = 11, ROW = 24, BOX = 8, GAP = 2;
/** Місце під схему на альбомному A4 (поля 10 мм, заголовок, римські цифри ліворуч). */
const PAGE_W = 277 - 14, PAGE_H = 172;
/** Скільки поколінь уміщається на одній схемі. */
export const MAX_ROWS = Math.floor(PAGE_H / ROW);

export interface Box { no: number; x: number; y: number; sex: string; node?: DescNode }
export interface Line { x1: number; y1: number; x2: number; y2: number }
export interface Chart { boxes: Box[]; lines: Line[]; width: number; height: number }

const kidsOf = (n: DescNode) => (n.repeat ? [] : n.families.flatMap(f => f.children));
const blockOf = (n: DescNode) => 1 + (n.repeat ? 0 : n.families.length);

/**
 * Гілка, обрізана до rows поколінь (людина – перше покоління); у верхньої людини – лише діти зі списку only.
 * Подружжя лишаються всі: вони в тому самому ряду.
 */
function cut(n: DescNode, rows: number, only?: DescNode[]): DescNode {
  if (n.repeat) return n;
  return {
    ...n,
    origin: n.origin ?? n,
    families: n.families.map(f => ({
      ...f,
      children: rows <= 1 ? [] : f.children.filter(c => !only || only.includes(c)).map(c => cut(c, rows - 1)),
    })),
  };
}

/** Ширина гілки в слотах, якщо показати rows поколінь. */
function widthOf(n: DescNode, rows: number): number {
  const kids = rows > 1 ? kidsOf(n) : [];
  const below = kids.reduce((s, c) => s + widthOf(c, rows - 1), 0) + Math.max(0, kids.length - 1) * (GAP / SLOT);
  return Math.max(blockOf(n), below);
}

/** Розкладка схеми: кілька (вже обрізаних) гілок поруч; ряд 0 – покоління firstGen. */
export function layoutChart(trees: DescNode[], firstGen: number, plan: DescPlan, model: Model): Chart {
  const sex = new Map(model.indis.map(i => [i.id, i.sex ?? 'U']));
  const widths = new Map<DescNode, number>();
  const width = (n: DescNode): number => {
    const kids = kidsOf(n);
    const below = kids.reduce((s, c) => s + width(c), 0) + Math.max(0, kids.length - 1) * (GAP / SLOT);
    const w = Math.max(blockOf(n), below);
    widths.set(n, w);
    return w;
  };
  const boxes: Box[] = [];
  const lines: Line[] = [];
  let rows = 1;
  const y = (gen: number) => (gen - firstGen) * ROW + BOX / 2 + 2;
  const box = (no: number, slot: number, gen: number, s: string, node?: DescNode) => {
    rows = Math.max(rows, gen - firstGen + 1);
    boxes.push({ no, x: slot * SLOT, y: y(gen), sex: s, ...node && { node } });
  };

  /** Ставить гілку починаючи зі слота left; повертає центр людини (у слотах). */
  const place = (n: DescNode, left: number): number => {
    const w = widths.get(n)!;
    const kids = kidsOf(n);
    const below = kids.reduce((s, c) => s + widths.get(c)!, 0) + Math.max(0, kids.length - 1) * (GAP / SLOT);
    let x = left + (w - below) / 2;
    const centers: number[] = [];
    for (const c of kids) {
      centers.push(place(c, x));
      x += widths.get(c)! + GAP / SLOT;
    }
    const block = blockOf(n);
    const mid = centers.length ? (centers[0] + centers[centers.length - 1]) / 2 : left + w / 2;
    const start = Math.min(Math.max(mid - block / 2, left), left + w - block);
    const me = start + 0.5;
    box(plan.no.get(n.id)!, me, n.gen, sex.get(n.id)!, n.origin ?? n);
    let k = 0, ci = 0;
    for (const f of n.repeat ? [] : n.families) {
      k++;
      const at = start + k + 0.5;
      const no = f.spouse ? plan.no.get(f.spouse)! : plan.unknownNo.get(f.famId)!;
      box(no, at, n.gen, f.spouse ? sex.get(f.spouse)! : 'U');
      // Лінія шлюбу від людини до подружжя, над проміжними подружжями – трохи вище.
      const yy = y(n.gen) - (k > 1 ? BOX / 2 + 1.5 : 0);
      lines.push({ x1: me * SLOT, y1: yy, x2: at * SLOT, y2: yy });
      if (k > 1) {
        lines.push({ x1: me * SLOT, y1: y(n.gen) - BOX / 2, x2: me * SLOT, y2: yy });
        lines.push({ x1: at * SLOT, y1: y(n.gen) - BOX / 2, x2: at * SLOT, y2: yy });
      }
      const mine = centers.slice(ci, ci + f.children.length);
      ci += f.children.length;
      if (!mine.length) continue;
      // Діти першого шлюбу – від середини лінії шлюбу, наступних – з-під того з подружжя,
      // щоб не здавалося, що вони від першого. Далі планка над дітьми й лінія до кожної дитини.
      const drop = (k > 1 ? at : (me + at) / 2) * SLOT;
      const bar = y(n.gen + 1) - BOX / 2 - 5 - (n.families.length > 1 ? (k - 1) * 1.5 : 0);
      lines.push({ x1: drop, y1: k > 1 ? y(n.gen) + BOX / 2 : yy, x2: drop, y2: bar });
      const xs = [...mine.map(c => c * SLOT), drop];
      lines.push({ x1: Math.min(...xs), y1: bar, x2: Math.max(...xs), y2: bar });
      for (const c of mine) lines.push({ x1: c * SLOT, y1: bar, x2: c * SLOT, y2: y(n.gen + 1) - BOX / 2 });
    }
    return me;
  };
  let left = 0;
  trees.forEach((t, i) => {
    if (i) left += TREE_GAP;
    width(t);
    place(t, left);
    left += widths.get(t)!;
  });
  return { boxes, lines, width: left * SLOT, height: rows * ROW };
}

/** Проміжок між сусідніми гілками на одній схемі, у слотах. */
const TREE_GAP = 1.5;

/** Одна схема: смуга поколінь firstGen…firstGen+rows-1 і гілки в ній (обрізані копії). */
export interface ChartPage {
  firstGen: number;
  rows: number;
  trees: DescNode[];
}

/**
 * Ділить нащадків на схеми розміром з аркуш. Покоління йдуть смугами по maxRows рядів; нижній ряд
 * смуги повторюється верхнім рядом наступної, і там продовжуються ті, у кого є діти (позначки «→ 5»
 * і «← 2»). У смузі гілки стоять поруч, скільки вміщається в ширину аркуша. Гілку, ширшу за аркуш,
 * ділимо між її дітьми: кожна частина повторює над собою шлях від верху смуги, щоб було видно, чия це гілка.
 */
export function chartPages(root: DescNode, maxRows = MAX_ROWS, limit = PAGE_W / SLOT): ChartPage[] {
  const pages: ChartPage[] = [];
  let tops = [root];
  let firstGen = root.gen;
  while (tops.length) {
    const lastGen = firstGen + maxRows - 1;
    const rowsFrom = (n: DescNode) => lastGen - n.gen + 1;
    /** Копія шляху chain (від верху смуги до x) з дітьми x лише зі списку kids. */
    const piece = (chain: DescNode[], kids: DescNode[]) => {
      const x = chain[chain.length - 1];
      let copy = cut(x, rowsFrom(x), kids);
      for (let i = chain.length - 2; i >= 0; i--) {
        const a = chain[i], child = copy;
        copy = { ...a, origin: a.origin ?? a, families: a.families.map(f => ({ ...f, children: f.children.includes(chain[i + 1]) ? [child] : [] })) };
      }
      return copy;
    };
    const pieces: DescNode[] = [];
    const split = (chain: DescNode[]) => {
      const x = chain[chain.length - 1];
      if (widthOf(x, rowsFrom(x)) <= limit) { pieces.push(piece(chain, kidsOf(x))); return; }
      let group: DescNode[] = [], used = 0;
      const flush = () => { if (group.length) pieces.push(piece(chain, group)); group = []; used = 0; };
      for (const k of kidsOf(x)) {
        const w = widthOf(k, rowsFrom(k));
        if (w > limit) { flush(); split([...chain, k]); continue; }
        if (group.length && used + GAP / SLOT + w > limit) flush();
        used += (group.length ? GAP / SLOT : 0) + w;
        group.push(k);
      }
      flush();
    };
    tops.forEach(t => split([t]));
    // Пакуємо частини на аркуші по порядку.
    let trees: DescNode[] = [], used = 0;
    const page = () => { if (trees.length) pages.push({ firstGen, rows: maxRows, trees }); trees = []; used = 0; };
    for (const p of pieces) {
      const w = widthOf(p, maxRows);
      if (trees.length && used + TREE_GAP + w > limit) page();
      used += (trees.length ? TREE_GAP : 0) + w;
      trees.push(p);
    }
    page();
    // Наступна смуга: люди з нижнього ряду, у яких є діти.
    const next: DescNode[] = [];
    const walk = (n: DescNode) => {
      if (n.gen === lastGen) { if (kidsOf(n).length) next.push(n); return; }
      kidsOf(n).forEach(walk);
    };
    tops.forEach(walk);
    tops = next;
    firstGen = lastGen;
  }
  return pages;
}

/** Схема для сторінки. */
export const pageChart = (page: ChartPage, plan: DescPlan, model: Model) =>
  layoutChart(page.trees, page.firstGen, plan, model);

// ── HTML ──

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** «4» або «4–6»: схеми, на яких продовжується гілка. */
const range = (list: number[]) => (list.length > 1 ? `${list[0]}–${list[list.length - 1]}` : String(list[0]));

/**
 * links: людина → [схеми, де вона в нижньому ряду, схеми, де вона продовжується вгорі].
 * Під людиною в нижньому ряду – «→ 5», над верхньою людиною продовження – «← 2».
 */
function pageSvg(chart: Chart, page: ChartPage, links: Map<DescNode, { below: number[]; above: number[] }>): string {
  const label = 12;
  const vbX = -label, vbW = chart.width + label + 2, vbH = chart.height + 2;
  const scale = Math.min(1, (PAGE_W + label) / vbW, PAGE_H / vbH);
  const out: string[] = [];
  const rows = Math.round(chart.height / ROW);
  for (let r = 0; r < rows; r++) {
    const top = r * ROW;
    if (r > 0) out.push(`<line class="sep" x1="${vbX}" y1="${top - 3}" x2="${chart.width + 2}" y2="${top - 3}"/>`);
    out.push(`<text class="gen" x="${vbX + 1}" y="${top + BOX / 2 + 3.5}">${roman(page.firstGen + r)}</text>`);
  }
  for (const l of chart.lines) out.push(`<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}"/>`);
  const bottom = page.firstGen + page.rows - 1;
  for (const b of chart.boxes) {
    const r = BOX / 2;
    out.push(b.sex === 'F'
      ? `<circle cx="${b.x}" cy="${b.y}" r="${r}"/>`
      : `<rect x="${b.x - r}" y="${b.y - r}" width="${BOX}" height="${BOX}"${b.sex === 'M' ? '' : ' rx="2.5"'}/>`);
    out.push(`<text x="${b.x}" y="${b.y + 1.2}">${b.no}</text>`);
    const link = b.node && links.get(b.node);
    if (!link) continue;
    if (b.node!.gen === bottom && link.above.length) out.push(`<text class="more" x="${b.x}" y="${b.y + r + 3.2}">→ ${range(link.above)}</text>`);
    if (b.node!.gen === page.firstGen && page.firstGen > 1 && link.below.length) out.push(`<text class="more" x="${b.x}" y="${b.y - r - 1}">← ${range(link.below)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} -4 ${vbW} ${vbH + 3}" `
    + `width="${(vbW * scale).toFixed(1)}mm" height="${((vbH + 3) * scale).toFixed(1)}mm">${out.join('')}</svg>`;
}

/** Готова сторінка для друку на альбомних A4: список двома стовпчиками, далі схема. */
export function descendantsHtml(model: Model, extras: Map<string, PersonExtras>, rootId: string, notes = new Map<string, string[]>()): string | null {
  const plan = planDescendants(model, rootId);
  if (!plan) return null;
  const people = new Map(model.indis.map(i => [i.id, i]));
  const root = people.get(rootId)!;
  const fams = new Map(model.fams.map(f => [f.id, f]));
  const title = [shortName(root), years(root, extras.get(rootId))].filter(Boolean).join(' ');
  const items: string[] = [];
  let gen = 0;
  for (const e of plan.entries) {
    if (e.gen !== gen) {
      gen = e.gen;
      items.push(`<li class="gen-head">${roman(gen)} покоління</li>`);
    }
    const p = e.id ? people.get(e.id) : undefined;
    const fam = e.famId ? fams.get(e.famId) : undefined;
    const text = p ? esc(entryText(p, extras.get(p.id), fam?.marriage)) : '';
    const more = entryNotes(notes, p?.id, e.famId).map(n => `<span class="note">${esc(n)}</span>`).join('');
    items.push(`<li><span class="no">${e.no}.</span><span>${text}${more}</span></li>`);
  }
  const pages = chartPages(plan.root);
  const charts = pages.map(p => pageChart(p, plan, model));
  /** Де людина в нижньому ряду смуги (below) і де вона вгорі наступної (above). */
  const links = new Map<DescNode, { below: number[]; above: number[] }>();
  const link = (n: DescNode) => links.get(n) ?? (links.set(n, { below: [], above: [] }), links.get(n)!);
  charts.forEach((c, i) => {
    const page = pages[i];
    for (const b of c.boxes) {
      if (!b.node || !kidsOf(b.node).length) continue;
      const list = b.node.gen === page.firstGen + page.rows - 1 ? link(b.node).below
        : b.node.gen === page.firstGen && page.firstGen > plan.root.gen ? link(b.node).above : null;
      if (list && !list.includes(i + 1)) list.push(i + 1);
    }
  });
  const sheets = pages.map((page, i) => {
    const gens = `покоління ${roman(page.firstGen)}–${roman(page.firstGen + Math.round(charts[i].height / ROW) - 1)}`;
    return `<section class="chart"><h2><span class="sheet">Схема ${i + 1} з ${pages.length}.</span> ${esc(title)}`
      + ` <span class="part">(${gens})</span></h2>` + pageSvg(charts[i], page, links) + `</section>`;
  }).join('');
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>Нащадки – ${esc(title)}</title>`
    + `<style>${CSS}</style></head><body>`
    + `<section class="list"><h1>Нащадки: ${esc(title)}</h1><ol>${items.join('')}</ol></section>`
    + sheets + `</body></html>`;
}

const CSS = `
@page { size: A4 landscape; margin: 10mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #000; background: #fff; font: 13pt/1.35 "Times New Roman", Times, serif; }
h1 { font-size: 17pt; margin: 0 0 5mm; }
/* Список двома стовпчиками з лінією між ними; покоління й рядки не розриваються посередині. */
.list ol { columns: 2; column-gap: 12mm; column-rule: 0.3pt solid #999; }
h2 { font-size: 14pt; margin: 0 0 4mm; font-weight: normal; }
.part { font-size: 11pt; color: #444; }
.sheet { font-weight: bold; }
ol { list-style: none; margin: 0; padding: 0; }
li { display: flex; gap: 0.5em; margin: 0 0 2.5pt; break-inside: avoid; }
.no { flex: none; min-width: 2.8em; text-align: right; }
.note { display: block; font-size: 12pt; line-height: 1.3; margin-top: 1pt; color: #222; }
.gen-head { display: block; font-weight: bold; margin: 7pt 0 3pt; break-after: avoid; }
.chart { break-before: page; }
svg { display: block; }
svg line { stroke: #000; stroke-width: 0.3; }
svg line.sep { stroke-dasharray: 1.5 1.2; stroke-width: 0.25; }
svg rect, svg circle { fill: #fff; stroke: #000; stroke-width: 0.3; }
svg text { font: 3.3px Arial, Helvetica, sans-serif; text-anchor: middle; }
svg text.more { font: 2.8px Arial, Helvetica, sans-serif; text-anchor: middle; font-weight: bold; }
svg text.gen { font: 4.5px "Times New Roman", serif; text-anchor: start; }
`;
