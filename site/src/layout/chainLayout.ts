import type { gedcomToModel } from 'topola/gedcom';
import { bestFocus, layoutFamily, type FamilyData, type FamilyLayout, type LayoutOptions, type PlacedLink, type PlacedPerson, type PlacedUnion } from './familyLayout';

type Model = ReturnType<typeof gedcomToModel>;
type Fam = Model['fams'][number];

/**
 * Родовід, у якому лишився тільки ланцюжок «Ким доводиться» (ids – по порядку, від A до B).
 * На вершині ланцюжка (спільні предки) лишаємо обох із пари: так видно, від яких батьків
 * іде рідня. Решта людей і сімей зникає.
 */
export function chainModel(model: Model, ids: string[]): Model {
  const indi = new Map(model.indis.map(i => [i.id, i]));
  const fam = new Map(model.fams.map(f => [f.id, f]));
  const keep = new Set(ids.filter(id => indi.has(id)));
  /** famId → хто з цієї сім'ї лишається: батьки й діти. */
  const fams = new Map<string, { parents: Set<string>; children: Set<string> }>();
  const unionOf = (f: Fam) => {
    if (!fams.has(f.id)) fams.set(f.id, { parents: new Set(), children: new Set() });
    return fams.get(f.id)!;
  };
  const isParent = (f: Fam, id: string) => f.husb === id || f.wife === id;

  for (let k = 1; k < ids.length; k++) {
    const a = indi.get(ids[k - 1]), b = indi.get(ids[k]);
    if (!a || !b) continue;
    // Батько чи мати й дитина: сім'я, де дитина записана дитиною.
    for (const [parent, child] of [[a, b], [b, a]]) {
      const f = child.famc ? fam.get(child.famc) : undefined;
      if (f && isParent(f, parent.id)) {
        const u = unionOf(f);
        u.parents.add(parent.id);
        u.children.add(child.id);
        // Вершина: перед нею крок угору, після – униз. Другий із пари – спільний предок.
        const before = indi.get(ids[k - 2] ?? ''), after = indi.get(ids[k + 1] ?? '');
        const peak = parent === b ? after?.famc === f.id : before?.famc === f.id;
        const other = f.husb === parent.id ? f.wife : f.husb;
        if (peak && other && indi.has(other)) { u.parents.add(other); keep.add(other); }
      }
    }
    // Подружжя.
    for (const f of (a.fams ?? []).map(id => fam.get(id))) {
      if (f && isParent(f, a.id) && isParent(f, b.id)) { unionOf(f).parents.add(a.id); unionOf(f).parents.add(b.id); }
    }
    // Брат і сестра з невідомими батьками: діти однієї сім'ї.
    if (a.famc && a.famc === b.famc) {
      const u = unionOf(fam.get(a.famc)!);
      u.children.add(a.id);
      u.children.add(b.id);
    }
  }

  const fams2: Fam[] = [...fams].map(([id, u]) => {
    const f = fam.get(id)!;
    return {
      ...f,
      husb: f.husb && u.parents.has(f.husb) ? f.husb : undefined,
      wife: f.wife && u.parents.has(f.wife) ? f.wife : undefined,
      children: (f.children ?? []).filter(c => u.children.has(c)),
    };
  });
  const famc = new Map(fams2.flatMap(f => (f.children ?? []).map(c => [c, f.id] as const)));
  const famsOf = (id: string) => fams2.filter(f => f.husb === id || f.wife === id).map(f => f.id);
  const indis = [...keep].map(id => {
    const p = indi.get(id)!;
    // Порядок шлюбів як у файлі – від нього залежить, хто з партнерів ліворуч.
    const own = new Set(famsOf(id));
    return { ...p, famc: famc.get(id), fams: (p.fams ?? []).filter(f => own.has(f)) };
  });
  return { ...model, indis, fams: fams2 };
}

const DEFAULTS: LayoutOptions = { cardW: 120, cardH: 64, gapX: 20, gapY: 56 };

/**
 * Стисла схема ланцюжка: лише його люди, кожне покоління у своєму ряду, як на великій схемі.
 * Поки ланцюжок іде вгору (до батьків) чи вниз (до дітей), він лишається в одному стовпчику;
 * на кожному повороті й на шлюбі переходить у наступний. Тож двоюрідні стоять у двох
 * сусідніх стовпчиках під спільними предками, хоч би скільки дітей було в тих поколіннях.
 * Повертає те саме, що layoutFamily, – його малює той самий FamilyTree.
 */
export function layoutChain(model: Model, ids: string[], options: Partial<LayoutOptions> = {}): FamilyLayout {
  const o = { ...DEFAULTS, ...options };
  const rowH = o.cardH + o.gapY;
  const m = chainModel(model, ids);
  const indi = new Map(m.indis.map(i => [i.id, i]));
  const fam = new Map(m.fams.map(f => [f.id, f]));
  const chain = ids.filter(id => indi.has(id));
  const parentOf = (child: string, parent: string) => {
    const f = fam.get(indi.get(child)?.famc ?? '');
    return !!f && (f.husb === parent || f.wife === parent);
  };

  // Покоління й стовпчик кожного з ланцюжка; на повороті людина стає посередині між стовпчиками.
  const gen: number[] = [0], col: number[] = [0], dirs: number[] = [0];
  for (let k = 1; k < chain.length; k++) {
    const a = chain[k - 1], b = chain[k];
    const dir = parentOf(a, b) ? -1 : parentOf(b, a) ? 1 : 0;
    const prev = dirs[k - 1];
    gen.push(gen[k - 1] + dir);
    col.push(col[k - 1] + (dir === 0 || (prev !== 0 && prev !== dir) ? 1 : 0));
    dirs.push(dir);
  }
  const x = col.map((c, k) => {
    const turn = k > 0 && k < chain.length - 1 && dirs[k] !== 0 && dirs[k + 1] !== 0 && dirs[k] !== dirs[k + 1];
    return turn ? c + 0.5 : c;
  });
  const at = new Map(chain.map((id, k) => [id, { x: x[k], g: gen[k] }]));
  // Другий із пари спільних предків – поруч: чоловік ліворуч, дружина праворуч.
  for (const f of m.fams) {
    const [h, w] = [f.husb, f.wife];
    if (!h || !w || (at.has(h) && at.has(w))) continue;
    const p = at.get(at.has(h) ? h : w);
    if (!p) continue;
    const husbX = p.x - 0.5;
    at.set(h, { x: husbX, g: p.g });
    at.set(w, { x: husbX + 1, g: p.g });
  }

  const minX = Math.min(...[...at.values()].map(p => p.x)), minG = Math.min(...[...at.values()].map(p => p.g));
  const left = (id: string) => (at.get(id)!.x - minX) * o.cardW;
  const center = (id: string) => left(id) + o.cardW / 2;
  const top = (id: string) => (at.get(id)!.g - minG) * rowH;
  const people: PlacedPerson[] = [...at].map(([id, p]) => ({
    key: id, id, x: (p.x - minX) * o.cardW, y: (p.g - minG) * rowH, generation: p.g - minG, duplicate: false,
  }));
  const unions: PlacedUnion[] = [];
  const links: PlacedLink[] = [];
  for (const f of m.fams) {
    const partners = [f.husb, f.wife].filter((p): p is string => !!p && at.has(p));
    const kids = (f.children ?? []).filter(c => at.has(c));
    let ux: number, uy: number;
    if (partners.length) {
      const xs = partners.map(center);
      ux = xs.length === 2 && Math.abs(xs[0] - xs[1]) > o.cardW + 1 ? Math.max(...xs) - o.cardW / 2 : xs.reduce((s, v) => s + v, 0) / xs.length;
      uy = top(partners[0]) + o.cardH;
    } else {
      // Батьки невідомі: точка над братами й сестрами.
      const xs = kids.map(center);
      ux = (Math.min(...xs) + Math.max(...xs)) / 2;
      uy = top(kids[0]) - o.gapY + 4;
    }
    unions.push({ famId: f.id, x: ux, y: uy, partners: partners.map(center) });
    for (const c of kids) {
      const y1 = top(c), mid = partners.length ? uy + o.gapY / 2 : y1 - o.gapY / 2;
      links.push({ famId: f.id, childId: c, points: [[ux, uy], [ux, mid], [center(c), mid], [center(c), y1]] });
    }
  }
  return {
    people, links, unions,
    width: Math.max(...people.map(p => p.x)) + o.cardW,
    height: Math.max(...people.map(p => p.y)) + o.cardH,
  };
}

/**
 * Усе дерево, але брати й сестри на шляху ланцюжка переставлені так, щоб ланцюжок ішов якомога
 * ближче. Гілка від A (поки ланцюжок іде вгору) – дитина з ланцюжка остання серед братів і сестер,
 * гілка до B (униз) – перша, а на вершині дві дитини з ланцюжка стоять поруч. Тоді гілки
 * сходяться внутрішніми краями, а не стоять через усіх братів і сестер між ними.
 * Людей і сімей не додає й не прибирає – міняє лише порядок дітей (і того, як їх розкладе layoutFamily).
 */
export function orderForChain(model: Model, ids: string[], mirror = false): Model {
  const indi = new Map(model.indis.map(i => [i.id, i]));
  const fam = new Map(model.fams.map(f => [f.id, f]));
  /** famId → діти з ланцюжка в порядку ланцюжка і куди їх ставити. */
  const want = new Map<string, { kids: string[]; side: 'last' | 'first' | 'peak'; parent?: string }>();
  for (let k = 1; k < ids.length; k++) {
    const a = indi.get(ids[k - 1]), b = indi.get(ids[k]);
    if (!a || !b) continue;
    const up = a.famc && [fam.get(a.famc)?.husb, fam.get(a.famc)?.wife].includes(b.id) ? a.famc : undefined;
    const down = b.famc && [fam.get(b.famc)?.husb, fam.get(b.famc)?.wife].includes(a.id) ? b.famc : undefined;
    const sib = !up && !down && a.famc && a.famc === b.famc ? a.famc : undefined;
    const f = up ?? down ?? sib;
    if (!f) continue;
    const child = up ? a.id : down ? b.id : undefined;
    const w = want.get(f);
    if (sib) want.set(f, { kids: mirror ? [b.id, a.id] : [a.id, b.id], side: 'peak' });
    else if (!w) want.set(f, { kids: [child!], side: (up ? !mirror : mirror) ? 'last' : 'first', parent: up ? b.id : a.id });
    else if (!w.kids.includes(child!)) want.set(f, { kids: mirror ? [child!, ...w.kids] : [...w.kids, child!], side: 'peak' });
  }
  // Людина з кількома шлюбами: шлюб, яким іде ланцюжок, – з того самого боку, що й дитина
  // (у розкладці перший шлюб ліворуч від людини, решта праворуч).
  const famsOrder = new Map<string, string[]>();
  for (const [f, w] of want) {
    const own = w.parent ? indi.get(w.parent)?.fams : undefined;
    if (!own || own.length < 2 || w.side === 'peak') continue;
    const rest = own.filter(x => x !== f);
    famsOrder.set(w.parent!, w.side === 'last' ? [...rest, f] : [f, ...rest]);
  }
  if (!want.size) return model;
  const fams = model.fams.map(f => {
    const w = want.get(f.id);
    if (!w || !f.children) return f;
    const rest = f.children.filter(c => !w.kids.includes(c));
    if (w.side === 'last') return { ...f, children: [...rest, ...w.kids] };
    if (w.side === 'first') return { ...f, children: [...w.kids, ...rest] };
    // Вершина: обидві дитини поруч, на місці першої з них; решта – з боків у своєму порядку.
    const at = Math.min(...w.kids.map(c => f.children!.indexOf(c)));
    const before = f.children.slice(0, at).filter(c => !w.kids.includes(c));
    return { ...f, children: [...before, ...w.kids, ...rest.filter(c => !before.includes(c))] };
  });
  const indis = famsOrder.size ? model.indis.map(i => (famsOrder.has(i.id) ? { ...i, fams: famsOrder.get(i.id) } : i)) : model.indis;
  return { ...model, indis, fams };
}

/**
 * Найкоротший ланцюжок у всьому дереві: порівнюємо дерево як є, переставлене так, щоб гілка A
 * сходилася зліва, і дзеркально (бо котра гілка опиниться ліворуч, вирішує розкладка), і беремо
 * те, де ланцюжок займає найменше місця вшир. Ніколи не гірше, ніж було.
 */
export function closestChainTree(model: Model, ids: string[], options: Partial<LayoutOptions> = {}): { model: Model; focus: string } {
  const span = (m: Model, focus: string) => {
    const people = layoutFamily(m as unknown as FamilyData, focus, options).people.filter(p => !p.duplicate);
    const x = new Map(people.map(p => [p.id, p.x]));
    const xs = ids.filter(id => x.has(id)).map(id => x.get(id)!);
    // Скільки місця ланцюжок займає вшир: стільки екрана треба, щоб побачити його цілим.
    return { model: m, focus, shown: xs.length, len: Math.max(...xs) - Math.min(...xs) };
  };
  // Хто в центрі, теж міняє розкладку, тож пробуємо кожного з ланцюжка. Перший – як було.
  const known = new Set(model.indis.map(i => i.id));
  const focuses = [bestFocus(model as unknown as FamilyData, ids), ...ids].filter((id, k, all) => known.has(id) && all.indexOf(id) === k);
  const tries = [model, orderForChain(model, ids), orderForChain(model, ids, true)]
    .flatMap(m => focuses.map(f => span(m, f)));
  const best = tries.reduce((a, b) => (b.shown > a.shown || (b.shown === a.shown && b.len < a.len) ? b : a));
  return { model: best.model, focus: best.focus };
}
