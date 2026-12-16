type Point = [number, number];

/** Без повторних точок і без точок посеред прямої. */
function simplify(points: Point[]): Point[] {
  const pts = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  return pts.filter((p, i) => {
    if (i === 0 || i === pts.length - 1) return true;
    const [a, c] = [pts[i - 1], pts[i + 1]];
    return (p[0] - a[0]) * (c[1] - p[1]) !== (p[1] - a[1]) * (c[0] - p[0]);
  });
}

/** Радіус «містка», яким горизонтальна лінія переступає через чужу вертикальну. */
export const HOP_R = 6;

/**
 * Ламана з заокругленими кутами. Повторні точки й точки на одній прямій пропускає.
 * hops – точки на горизонтальних відрізках, де лінія переступає через чужу (див. lineHops):
 * там малюємо дужку вгору, щоб було видно, що лінії не з'єднані.
 */
export function roundedPath(points: Point[], radius: number, hops: Point[] = []): string {
  const keep = simplify(points);
  let d = `M${keep[0][0]},${keep[0][1]}`;
  /** Пряма до точки to; на горизонтальному відрізку – з містками. */
  const lineTo = (from: number[], to: number[]) => {
    if (from[1] === to[1] && from[0] !== to[0]) {
      const dir = Math.sign(to[0] - from[0]);
      const on = hops
        .filter(h => h[1] === to[1] && (h[0] - from[0]) * dir > HOP_R && (to[0] - h[0]) * dir > HOP_R)
        .map(h => h[0])
        .sort((a, b) => (a - b) * dir);
      // Дужка завжди вгору: ліворуч-праворуч це за годинниковою стрілкою, навпаки – проти.
      for (const x of on) d += ` L${x - dir * HOP_R},${to[1]} A${HOP_R},${HOP_R} 0 0 ${dir > 0 ? 1 : 0} ${x + dir * HOP_R},${to[1]}`;
    }
    d += ` L${to[0]},${to[1]}`;
  };
  let at: number[] = keep[0];
  for (let i = 1; i < keep.length - 1; i++) {
    const [a, p, c] = [keep[i - 1], keep[i], keep[i + 1]];
    const lin = Math.hypot(p[0] - a[0], p[1] - a[1]), lout = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const r = Math.min(radius, lin / 2, lout / 2);
    const b = [p[0] - (p[0] - a[0]) / lin * r, p[1] - (p[1] - a[1]) / lin * r];
    const e = [p[0] + (c[0] - p[0]) / lout * r, p[1] + (c[1] - p[1]) / lout * r];
    lineTo(at, b);
    d += ` Q${p[0]},${p[1]} ${e[0]},${e[1]}`;
    at = e;
  }
  if (keep.length > 1) lineTo(at, keep[keep.length - 1]);
  return d;
}

/**
 * Де лінії різних сімей перетинаються: горизонтальний відрізок однієї лінії
 * перетинає вертикальний відрізок лінії з іншої групи (group – сім'я).
 * Повертає для кожної лінії точки містків на її горизонтальних відрізках.
 * Лінії однієї сім'ї сходяться навмисно – їх не чіпаємо; дотик кінцем теж не перетин.
 * margin – скільки лишити від кінців горизонталі (місце на заокруглений кут і сам місток).
 */
export function lineHops(lines: { group: string; points: Point[] }[], margin: number): Point[][] {
  const segs = lines.map(l => {
    const p = simplify(l.points);
    return p.slice(1).map((b, i) => [p[i], b] as [Point, Point]);
  });
  const verticals = segs.flatMap((ss, k) => ss
    .filter(([a, b]) => a[0] === b[0])
    .map(([a, b]) => ({ group: lines[k].group, x: a[0], y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) })));
  return segs.map((ss, k) => {
    const hops = new Map<number, Point>();
    for (const [a, b] of ss) {
      if (a[1] !== b[1]) continue;
      const y = a[1], x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
      for (const v of verticals) {
        if (v.group === lines[k].group) continue;
        if (v.x > x0 + margin && v.x < x1 - margin && y > v.y0 + 1 && y < v.y1 - 1) hops.set(v.x, [v.x, y]);
      }
    }
    return [...hops.values()];
  });
}
