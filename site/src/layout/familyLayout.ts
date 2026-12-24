// Розкладка «родина навколо однієї людини»: нащадки обох пар дідів і баб,
// кожне покоління в одному ряду.
//
// Ідея: рід батька ліворуч, рід матері праворуч, а посередині пара батьків.
// Якщо тимчасово прибрати дідів і баб, лишається звичайне дерево:
//   [брати й сестри батька] [батько + мати] [брати й сестри матері]
// Його розкладає d3-flextree, а діди й баби додаються зверху над дітьми.
// Вище за дідів і баб – лише пряма лінія предків: пара батьків над кожним, без їхніх інших дітей.
//
// kin: 'all' – уся кровна рідня: до цієї ж схеми додаються нащадки всіх предків. Пряма лінія стоїть там само,
// а брати й сестри кожного предка зі своїми нащадками – збоку від усього, що вже є в їхніх рядах.
import { flextree } from 'd3-flextree';
import { placeRows } from './laneRows';

export interface Indi { id: string; famc?: string; fams?: string[] }
export interface Fam { id: string; husb?: string; wife?: string; children?: string[] }
export interface FamilyData { indis: Indi[]; fams: Fam[] }

export interface PlacedPerson {
  key: string; id: string; x: number; y: number; generation: number;
  /** true, якщо людина вже є в іншому місці схеми (шлюб між родичами) */
  duplicate: boolean;
}
export interface PlacedLink { famId: string; childId: string; points: [number, number][] }
/** Точка шлюбу під партнерами: від неї йдуть лінії до дітей. */
export interface PlacedUnion {
  famId: string; x: number; y: number;
  /** центри карток партнерів, які стоять у цьому ж блоці (один або два) */
  partners: number[];
}
export interface FamilyLayout {
  people: PlacedPerson[]; links: PlacedLink[]; unions: PlacedUnion[]; width: number; height: number;
}
/** Кого показувати: near – нащадків дідів і баб та пряму лінію предків, all – нащадків усіх предків. */
export type KinScope = 'near' | 'all';
export interface LayoutOptions { cardW: number; cardH: number; gapX: number; gapY: number; kin?: KinScope }

/** Людина з партнерами поруч; fams – шлюби, дітей яких малюємо під блоком. */
interface Block { members: string[]; fams: Fam[]; children: Block[]; anchor: string }

/**
 * Пара предків над своєю дитиною. Відстані – від лінії, що спускається до дитини: left – до лівого краю блоку,
 * dx – до лінії від батьків кожного з ids (самої пари), rows[k] – від і до в ряду k над парою (0 – сама пара).
 * members і fams ширші за саму пару лише для всієї кровної рідні: з іншими шлюбами кожного.
 */
interface Anc {
  fam: Fam; ids: string[]; members: string[]; fams: Fam[];
  up: (Anc | undefined)[]; left: number; dx: number[]; rows: [number, number][];
}
/** З якого боку схеми ставити рідню предка; both – обабіч (інших ліній предків там немає). */
type Side = 'left' | 'right' | 'both';

const DEFAULTS: LayoutOptions = { cardW: 120, cardH: 64, gapX: 20, gapY: 56 };

export function layoutFamily(data: FamilyData, focusId: string, options: Partial<LayoutOptions> = {}): FamilyLayout {
  const o = { ...DEFAULTS, ...options };
  const indi = new Map(data.indis.map(i => [i.id, i]));
  const fam = new Map(data.fams.map(f => [f.id, f]));
  const focus = indi.get(focusId);
  if (!focus) throw new Error(`Немає людини ${focusId}`);

  const famsOf = (id?: string) => (id ? indi.get(id)?.fams ?? [] : []).flatMap(f => fam.get(f) ?? []);
  const partner = (f: Fam, id: string) => (f.husb === id ? f.wife : f.husb);
  const parentsFam = (id?: string) => (id ? fam.get(indi.get(id)?.famc ?? '') : undefined);
  /** Чи відомий хоч один із батьків. Сім'я лише з дітьми – брати й сестри з невідомими батьками. */
  const hasParents = (f?: Fam) => !!f && !!(f.husb || f.wife);

  const all = o.kin === 'all';

  const drawnFams = new Set<string>();
  const take = (fams: Fam[]) => fams.filter(f => !drawnFams.has(f.id) && drawnFams.add(f.id));

  // Для всієї рідні: сім'ї прямої лінії. Коли в прямій лінії обидва шлюби однієї людини (нащадки одружилися
  // між собою), другий не ставимо поруч із першим: він має своє місце над своєю дитиною, разом зі своїми предками.
  const direct = new Set<string>();
  const markDirect = (id?: string) => {
    const f = parentsFam(id);
    if (!f || direct.has(f.id)) return;
    direct.add(f.id);
    markDirect(f.husb);
    markDirect(f.wife);
  };
  if (all) markDirect(focusId);

  // Блок однієї людини: [перший партнер, людина, другий, третій…] при кількох шлюбах.
  const blockOf = (id: string): Block => {
    const fams = take(famsOf(id));
    const partners = fams.flatMap(f => partner(f, id) ?? []);
    const members = partners.length > 1 ? [partners[0], id, ...partners.slice(1)] : [id, ...partners];
    return { members, fams, anchor: id, children: fams.flatMap(f => (f.children ?? []).map(blockOf)) };
  };

  // Пара з усіма іншими шлюбами кожного. Порядок шлюбів – як у FAMS (так їх упорядковує Gramps),
  // і він не залежить від того, хто в центрі: перший партнер ліворуч від людини, наступні праворуч,
  // як у blockOf. Інші шлюби другого з пари стоять поруч із ним, з дальшого боку.
  // Виняток – mateRight для батьків людини в центрі, коли над ними є діди й баби: тоді мати
  // праворуч від батька, з боку своєї рідні, а інші дружини батька – ліворуч від нього.
  // Інакше лінія від батькових батьків ішла б над матір'ю й перетинала лінію від її батьків,
  // і мати виглядала б сестрою власного чоловіка.
  const coupleOf = (main: Fam, mateRight = false): { members: string[]; fams: Fam[] } => {
    const pivot = (main.husb ?? main.wife)!;
    const mate = partner(main, pivot);
    const pivotOthers = new Set(take(famsOf(pivot).filter(f => f.id !== main.id && !direct.has(f.id))).map(f => f.id));
    const mateOthers = mate ? take(famsOf(mate).filter(f => f.id !== main.id && !direct.has(f.id))) : [];
    drawnFams.add(main.id);

    type Slot = { id?: string; fam?: Fam };
    const own: Slot[] = famsOf(pivot)
      .filter(f => f.id === main.id || pivotOthers.has(f.id))
      .map(f => ({ id: partner(f, pivot), fam: f }));
    let row: Slot[] = own.length > 1 ? [own[0], { id: pivot }, ...own.slice(1)] : [{ id: pivot }, ...own];
    if (mateRight && row.findIndex(s => s.fam === main) < row.findIndex(s => !s.fam)) {
      const others = own.filter(s => s.fam !== main).reverse();
      row = [...others, { id: pivot }, own.find(s => s.fam === main)!];
    }
    const at = row.findIndex(s => s.fam === main), self = row.findIndex(s => !s.fam);
    const extra: Slot[] = mateOthers.map(f => ({ id: partner(f, mate!), fam: f }));
    row = at > self
      ? [...row.slice(0, at + 1), ...extra, ...row.slice(at + 1)]
      : [...row.slice(0, at), ...extra.reverse(), ...row.slice(at)];
    return { members: row.flatMap(s => s.id ?? []), fams: row.flatMap(s => s.fam ?? []) };
  };

  const blockW = (n: number) => n * o.cardW;

  // Предки над дідами й бабами. Пара батьків стоїть над дитиною; якщо предки двох людей
  // не вміщаються в ряду, їх розсуваємо в боки (лінія до дитини йде уступом).
  const ancestry = (id: string): Anc | undefined => {
    const f = parentsFam(id);
    if (!f || drawnFams.has(f.id)) return undefined;
    // Батьки невідомі: показуємо лише точку, від якої йдуть лінії до братів і сестер, якщо вони є.
    if (!hasParents(f) && !(all && (f.children ?? []).length > 1)) return undefined;
    drawnFams.add(f.id);
    const ids = [f.husb, f.wife].filter((p): p is string => !!p);
    const { members, fams } = all && ids.length ? coupleOf(f) : { members: ids, fams: [f] };
    const up = ids.map(ancestry);
    const width = blockW(Math.max(1, members.length));
    const inBlock = ids.map(p => (members.indexOf(p) + 0.5) * o.cardW);
    const stem = !ids.length ? width / 2
      : Math.abs(inBlock[0] - inBlock[inBlock.length - 1]) > o.cardW + 1 ? Math.max(...inBlock) - o.cardW / 2
      : inBlock.reduce((a, b) => a + b, 0) / inBlock.length;
    const left = -stem;
    const dx = inBlock.map(x => x - stem);
    if (up[0] && up[1]) {
      let over = -Infinity;
      for (let k = 0; k < Math.min(up[0].rows.length, up[1].rows.length); k++)
        over = Math.max(over, up[0].rows[k][1] + dx[0] + o.gapX - (up[1].rows[k][0] + dx[1]));
      if (over > 0) { dx[0] -= over / 2; dx[1] += over / 2; }
    }
    const rows: [number, number][] = [[left, left + width]];
    up.forEach((u, i) => u?.rows.forEach(([a, b], k) => {
      const r = rows[k + 1] ?? [Infinity, -Infinity];
      rows[k + 1] = [Math.min(r[0], a + dx[i]), Math.max(r[1], b + dx[i])];
    }));
    return { fam: f, ids, members, fams, up, left, dx, rows };
  };

  const ownParents = parentsFam(focusId);
  const parents = hasParents(ownParents) ? ownParents : undefined;
  const paternal = parentsFam(parents?.husb);
  const maternal = parentsFam(parents?.wife);

  // Верхня пара. Якщо батьки невідомі, карток немає: лишається точка, від якої йдуть лінії до дітей.
  const top = (f?: Fam) => {
    if (!f) return undefined;
    if (hasParents(f)) return coupleOf(f);
    drawnFams.add(f.id);
    return { members: [] as string[], fams: [f] };
  };
  // Спершу позначаємо шлюби предків, щоб їх не намалювало двічі.
  const tops = [paternal, maternal].map(top);
  // Предки кожного з дідів і баб. Для всієї рідні – ще до нащадків: шлюб предка має стояти в прямій лінії,
  // навіть якщо до нього можна дійти й через бічну гілку (шлюб між родичами).
  const ancestorsOf = () => [paternal, maternal].map((f, i) => (tops[i]?.members.length && f
    ? [f.husb, f.wife].map(id => (id ? { id, a: ancestry(id) } : undefined))
    : []));
  const early = all ? ancestorsOf() : undefined;
  // Брати й сестри самої людини, чиїх батьків не знаємо: точка над ними, людина серед них.
  const unknownTop = parents ? undefined : top(ownParents);
  // Без відомих батьків посередині стоїть сама людина з партнером; беремо всю пару, щоб
  // не загубити інші шлюби партнера (дітей від іншої дружини чи чоловіка).
  const ownFirst = famsOf(focusId)[0];
  const middleCouple = parents ? coupleOf(parents, tops.some(Boolean)) : ownFirst ? coupleOf(ownFirst) : undefined;

  const middle: Block = middleCouple
    ? {
        members: middleCouple.members, fams: middleCouple.fams, anchor: middleCouple.members[0],
        children: middleCouple.fams.flatMap(f => (f.children ?? []).map(blockOf)),
      }
    : blockOf(focusId);
  const siblings = (top: ReturnType<typeof coupleOf> | undefined, except?: string) =>
    (top?.fams ?? []).flatMap(f => f.children ?? []).filter(c => c !== except).map(blockOf);

  const withUnknown = () => {
    const kids = unknownTop!.fams[0].children ?? [];
    const row = kids.map(c => (c === focusId ? middle : blockOf(c)));
    return kids.includes(focusId) ? row : [...row, middle];
  };
  const root: Block = {
    members: [], fams: [], anchor: '',
    children: unknownTop ? withUnknown() : [...siblings(tops[0], parents?.husb), middle, ...siblings(tops[1], parents?.wife)],
  };

  const rowH = o.cardH + o.gapY;
  const layout = flextree<Block>({
    nodeSize: n => [blockW(Math.max(1, n.data.members.length)), rowH],
    spacing: () => o.gapX,
  });
  const tree = layout.hierarchy(root, b => b.children);
  layout(tree);

  const hasTop = tops.some(Boolean);
  const firstGen = (parents && hasTop) || unknownTop ? 1 : 0;
  const people: PlacedPerson[] = [];
  const links: PlacedLink[] = [];
  const unions: PlacedUnion[] = [];
  const seen = new Set<string>();
  const bloodX = new Map<string, number>(); // центр картки людини як дитини
  const place = (members: string[], center: number, generation: number) => {
    const left = center - blockW(members.length) / 2;
    members.forEach((id, i) => {
      people.push({ key: `${id}:${people.length}`, id, x: left + i * o.cardW, y: generation * rowH, generation, duplicate: seen.has(id) });
      seen.add(id);
    });
    return (id: string) => left + members.indexOf(id) * o.cardW + o.cardW / 2;
  };
  // Точка, з якої виходять лінії до дітей: між партнерами або під одним із батьків.
  const unionX = (f: Fam, at: (id: string) => number, members: string[]) => {
    const xs = [f.husb, f.wife].flatMap(p => (p && members.includes(p) ? [at(p)] : []));
    if (!xs.length) { // батьків на схемі немає: над серединою дітей
      const cs = (f.children ?? []).flatMap(c => bloodX.get(c) ?? []);
      return cs.length ? (Math.min(...cs) + Math.max(...cs)) / 2 : 0;
    }
    return xs.length === 2 && Math.abs(xs[0] - xs[1]) > o.cardW + 1
      ? Math.max(...xs) - o.cardW / 2 // партнери не сусідні: лінія від дальшого
      : xs.reduce((a, b) => a + b, 0) / xs.length;
  };
  const connect = (f: Fam, at: (id: string) => number, members: string[], generation: number, x = unionX(f, at, members)) => {
    const partners = [f.husb, f.wife].flatMap(p => (p && members.includes(p) ? [at(p)] : []));
    unions.push({ famId: f.id, x, y: generation * rowH + o.cardH, partners });
    for (const c of f.children ?? []) {
      const cx = bloodX.get(c);
      if (cx === undefined) continue;
      const y0 = generation * rowH + o.cardH, y1 = (generation + 1) * rowH, mid = y0 + o.gapY / 2;
      links.push({ famId: f.id, childId: c, points: [[x, y0], [x, mid], [cx, mid], [cx, y1]] });
    }
  };

  const placed: { block: Block; at: (id: string) => number; generation: number }[] = [];
  tree.each(n => {
    if (!n.parent) return;
    const generation = n.depth - 1 + firstGen;
    const at = place(n.data.members, n.x, generation);
    if (n.data === middle && parents) {
      for (const p of [parents.husb, parents.wife]) if (p) bloodX.set(p, at(p));
    } else {
      // Посередині без відомих батьків може стояти пара, де перший – партнер людини.
      const self = n.data === middle && n.data.members.includes(focusId) ? focusId : n.data.anchor;
      bloodX.set(self, at(self));
    }
    placed.push({ block: n.data, at, generation });
  });
  for (const { block, at, generation } of placed)
    for (const f of block.fams) connect(f, at, block.members, generation);

  // Діди й баби: над серединою своїх дітей, але без накладання двох пар.
  const centers = tops.map(t => {
    const xs = (t?.fams ?? []).flatMap(f => f.children ?? []).flatMap(c => bloodX.get(c) ?? []);
    return xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  });
  if (tops[0] && tops[1]) {
    const need = (blockW(tops[0].members.length) + blockW(tops[1].members.length)) / 2 + 2 * o.gapX;
    const lack = need - (centers[1] - centers[0]);
    if (lack > 0) { centers[0] -= lack / 2; centers[1] += lack / 2; }
  }
  const topAt: ((id: string) => number)[] = [];
  tops.forEach((t, i) => {
    if (!t) return;
    const at = place(t.members, centers[i], 0);
    topAt[i] = at;
    for (const f of t.fams) connect(f, at, t.members, 0);
  });
  if (unknownTop) connect(unknownTop.fams[0], () => 0, [], 0);

  /** Пари предків, над чиїми дітьми вже стоїть картка: для всієї рідні далі додаємо їхніх інших дітей. */
  const spine: { a: Anc; at: (id: string) => number; center: number; generation: number; childId: string; childX: number; side: Side }[] = [];
  const placeAncestry = (a: Anc, center: number, generation: number, childId: string, childX: number, side: Side) => {
    const at = place(a.members, center + (a.left + blockW(a.members.length) / 2), generation);
    if (all) {
      spine.push({ a, at, center, generation, childId, childX, side });
    } else {
      const y0 = generation * rowH + o.cardH, y1 = (generation + 1) * rowH, mid = y0 + o.gapY / 2;
      unions.push({ famId: a.fam.id, x: center, y: y0, partners: a.ids.map(at) });
      links.push({ famId: a.fam.id, childId, points: [[center, y0], [center, mid], [childX, mid], [childX, y1]] });
    }
    a.up.forEach((u, i) => u && placeAncestry(u, center + a.dx[i], generation - 1, a.ids[i], at(a.ids[i]), sideOf(side, a.up, i)));
  };
  /** Рідня чоловіка ліворуч, дружини праворуч – доки обидва боки вільні; далі лінія лишається на своєму боці. */
  const sideOf = (side: Side, pair: (Anc | undefined)[], i: number): Side =>
    (side === 'both' && pair[0] && pair[1] ? (i ? 'right' : 'left') : side);
  // Предки всіх дідів і баб – зліва направо; кожне дерево предків правіше за попередні.
  const lines = (early ?? ancestorsOf()).flatMap((pair, i) => {
    const side: Side = tops[1 - i] ? (i ? 'right' : 'left') : 'both';
    return pair.flatMap((p, k) => (p?.a ? [{ id: p.id, x: topAt[i](p.id), a: p.a, side: sideOf(side, pair.map(q => q?.a), k) }] : []));
  });
  lines.sort((p, q) => p.x - q.x);
  const used: [number, number][] = [];
  const shifts = lines.map(l => {
    let shift = 0;
    l.a.rows.forEach(([a], k) => { if (used[k]) shift = Math.max(shift, used[k][1] + o.gapX - (a + l.x)); });
    l.a.rows.forEach(([a, b], k) => {
      const r = used[k] ?? [Infinity, -Infinity];
      used[k] = [Math.min(r[0], a + l.x + shift), Math.max(r[1], b + l.x + shift)];
    });
    return shift;
  });
  const mean = shifts.length ? shifts.reduce((a, b) => a + b, 0) / shifts.length : 0;
  lines.forEach((l, j) => placeAncestry(l.a, l.x + shifts[j] - mean, -1, l.id, l.x, l.side));

  if (all) {
    // Зайняте в кожному ряду: від найлівішої до найправішої картки. Гілку ставимо впритул зовні, тож накладань немає.
    const taken = new Map<number, [number, number]>();
    const occupy = (row: number, x0: number, x1: number) => {
      const r = taken.get(row) ?? [Infinity, -Infinity];
      taken.set(row, [Math.min(r[0], x0), Math.max(r[1], x1)]);
    };
    for (const p of people) occupy(p.generation, p.x, p.x + o.cardW);
    for (const s of spine) if (!s.a.members.length) occupy(s.generation, s.center - o.cardW / 2, s.center + o.cardW / 2);

    const placeBranch = (block: Block, row: number, right: boolean) => {
      const branch = layout.hierarchy(block, b => b.children);
      layout(branch);
      const extent = new Map<number, [number, number]>();
      branch.each(n => {
        const half = blockW(n.data.members.length) / 2, r = extent.get(row + n.depth) ?? [Infinity, -Infinity];
        extent.set(row + n.depth, [Math.min(r[0], n.x - half), Math.max(r[1], n.x + half)]);
      });
      const shifts = [...extent].flatMap(([k, [x0, x1]]) => {
        const r = taken.get(k);
        return r ? [right ? r[1] + o.gapX - x0 : r[0] - o.gapX - x1] : [];
      });
      const shift = right ? Math.max(...shifts) : Math.min(...shifts);
      for (const [k, [x0, x1]] of extent) occupy(k, x0 + shift, x1 + shift);
      const nodes: { block: Block; at: (id: string) => number; generation: number }[] = [];
      branch.each(n => {
        const at = place(n.data.members, n.x + shift, row + n.depth);
        bloodX.set(n.data.anchor, at(n.data.anchor));
        nodes.push({ block: n.data, at, generation: row + n.depth });
      });
      for (const n of nodes) for (const f of n.block.fams) connect(f, n.at, n.block.members, n.generation);
    };

    // Від найближчих предків до найдальших: дальша рідня стоїть далі від середини, і лінії не заходять у чужі гілки.
    // В одному поколінні першим іде той, хто ближче до свого краю схеми.
    spine.sort((p, q) => q.generation - p.generation || (p.side === 'right' ? q.childX - p.childX : p.childX - q.childX));
    for (const s of spine) {
      const kids = s.a.fams.flatMap(f => f.children ?? []), self = kids.indexOf(s.childId);
      // Обабіч – у порядку народження: старші ліворуч, молодші праворуч. З одного боку – той самий порядок зліва направо.
      const isLeft = (i: number) => (s.side === 'both' ? i < self : s.side === 'left');
      const siblings = kids.map((id, i) => ({ id, left: isLeft(i) })).filter(k => k.id !== s.childId);
      const row = s.generation + 1;
      const blocks = siblings.map(k => ({ block: blockOf(k.id), left: k.left }));
      for (const b of blocks.filter(b => b.left).reverse()) placeBranch(b.block, row, false);
      for (const b of blocks.filter(b => !b.left)) placeBranch(b.block, row, true);
      bloodX.set(s.childId, s.childX);
      for (const f of s.a.fams) connect(f, s.at, s.a.members, s.generation, f === s.a.fam ? s.center : undefined);
    }
  }

  const minX = Math.min(...people.map(p => p.x));
  for (const p of people) p.x -= minX;
  for (const l of links) for (const pt of l.points) pt[0] -= minX;
  for (const u of unions) { u.x -= minX; u.partners = u.partners.map(x => x - minX); }
  if (all) {
    placeRows(people, links, unions, { cardH: o.cardH, gapY: o.gapY, gapX: o.gapX, rowH });
    return sized(people, links, unions, o);
  }
  // Предки стоять у рядах -1, -2…: зсуваємо все так, щоб верхній ряд став нульовим.
  const minGen = Math.min(...people.map(p => p.generation));
  if (minGen < 0) {
    const dy = -minGen * rowH;
    for (const p of people) { p.generation -= minGen; p.y += dy; }
    for (const l of links) for (const pt of l.points) pt[1] += dy;
    for (const u of unions) u.y += dy;
  }
  // Верхній ряд без жодної картки (лише точки невідомих батьків): прибираємо порожнє місце.
  if (firstGen && !people.some(p => p.generation === 0)) {
    for (const p of people) p.y -= o.cardH;
    for (const l of links) for (const pt of l.points) pt[1] -= o.cardH;
    for (const u of unions) u.y -= o.cardH;
  }
  return sized(people, links, unions, o);
}

const sized = (people: PlacedPerson[], links: PlacedLink[], unions: PlacedUnion[], o: LayoutOptions): FamilyLayout => ({
  people, links, unions,
  width: Math.max(...people.map(p => p.x)) + o.cardW,
  height: Math.max(...people.map(p => p.y)) + o.cardH,
});

/**
 * Кого поставити в центр, щоб на схемі було видно якомога більше людей з ids
 * (наприклад, ланцюжок «Ким доводиться»). Серед рівних – перший у списку.
 */
export function bestFocus(data: FamilyData, ids: string[]): string {
  const want = new Set(ids);
  let best = ids[0], most = -1;
  for (const id of ids) {
    if (!data.indis.some(i => i.id === id)) continue;
    const shown = new Set(layoutFamily(data, id).people.map(p => p.id));
    const n = [...want].filter(x => shown.has(x)).length;
    if (n > most) { best = id; most = n; }
  }
  return best;
}
