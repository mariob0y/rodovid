// Висота рядів для схеми «Уся кровна рідня»: коли в одному проміжку між поколіннями горизонтальні
// лінії кількох сімей ідуть одна над одною, кожна отримує свою висоту, а проміжок стає вищим.
import type { PlacedLink, PlacedPerson, PlacedUnion } from './familyLayout';

/** Лінія однієї сім'ї в проміжку над рядом дітей: звідки спускається (stem) і над ким зупиняється (kids). */
interface Bar { links: PlacedLink[]; stem: number; kids: number[]; x0: number; x1: number; level: number }

export interface RowSizes {
  cardH: number; gapY: number; rowH: number;
  /** найменша відстань між кінцями двох ліній на одній висоті */
  gapX: number;
}

/** Скільки перетинів буде, якщо лінія a пройде вище за b. Спуск точно по чужому спуску – найгірше: їх не розрізнити. */
function crossings(a: Bar, b: Bar): number {
  const inside = (x: number, r: Bar) => x > r.x0 + 0.5 && x < r.x1 - 0.5;
  return a.kids.filter(x => inside(x, b)).length + (inside(b.stem, a) ? 1 : 0)
    + (a.kids.some(x => Math.abs(x - b.stem) < 1) ? 100 : 0);
}

/** Розводить лінії одного проміжку по висоті: level 0 – звичайна висота, далі щораз вище. Повертає найвищий рівень. */
function setLevels(bars: Bar[], gapX: number): number {
  const meet = (a: Bar, b: Bar) => a.x0 < b.x1 + gapX && b.x0 < a.x1 + gapX;
  const wide = bars.filter(b => b.x1 - b.x0 > 0.5);
  let rest = wide.filter(b => wide.some(c => c !== b && meet(b, c)));
  const below: Bar[] = [];
  while (rest.length) {
    // Найнижче з решти ставимо ту лінію, від якої внизу найменше перетинів.
    const cost = (b: Bar) => rest.reduce((n, c) => (c !== b && meet(b, c) ? n + crossings(c, b) - crossings(b, c) : n), 0);
    const next = rest.reduce((best, b) => (cost(b) < cost(best) ? b : best));
    next.level = below.reduce((n, c) => (meet(next, c) ? Math.max(n, c.level + 1) : n), 0);
    below.push(next);
    rest = rest.filter(b => b !== next);
  }
  return below.reduce((n, b) => Math.max(n, b.level), 0);
}

/**
 * Ставить ряди на остаточні місця (змінює people, links і unions). На вході всі ряди через rowH,
 * нумерація може починатися з від'ємного; на виході найвищий ряд – нульовий.
 */
export function placeRows(people: PlacedPerson[], links: PlacedLink[], unions: PlacedUnion[], o: RowSizes): void {
  const unionRow = (u: PlacedUnion) => Math.round((u.y - o.cardH) / o.rowH);
  const childRow = (l: PlacedLink) => Math.round(l.points[3][1] / o.rowH);
  const rows = [...people.map(p => p.generation), ...unions.map(unionRow)];
  const first = Math.min(...rows), last = Math.max(...rows);

  const byRow = new Map<number, Map<string, Bar>>();
  for (const l of links) {
    const row = childRow(l), bars = byRow.get(row) ?? new Map<string, Bar>();
    byRow.set(row, bars);
    const stem = l.points[0][0], kid = l.points[3][0];
    const bar = bars.get(l.famId) ?? { links: [], stem, kids: [], x0: stem, x1: stem, level: 0 };
    bars.set(l.famId, bar);
    bar.links.push(l);
    bar.kids.push(kid);
    bar.x0 = Math.min(bar.x0, kid);
    bar.x1 = Math.max(bar.x1, kid);
  }

  const step = o.gapY / 4;
  const top = new Map<number, number>();
  // Найвищий ряд без жодної картки (лише точки невідомих батьків) місця не займає.
  top.set(first, people.some(p => p.generation === first) ? 0 : -o.cardH);
  for (let row = first + 1; row <= last; row++) {
    const most = setLevels([...(byRow.get(row)?.values() ?? [])], o.gapX);
    top.set(row, top.get(row - 1)! + o.rowH + most * step);
  }

  for (const [row, bars] of byRow) for (const bar of bars.values()) for (const l of bar.links) {
    const y0 = top.get(row - 1)! + o.cardH, y1 = top.get(row)!, mid = y1 - o.gapY / 2 - bar.level * step;
    l.points = [[l.points[0][0], y0], [l.points[1][0], mid], [l.points[2][0], mid], [l.points[3][0], y1]];
  }
  for (const u of unions) u.y = top.get(unionRow(u))! + o.cardH;
  for (const p of people) { p.y = top.get(p.generation)!; p.generation -= first; }
}
