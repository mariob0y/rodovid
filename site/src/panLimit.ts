import type { ZoomTransform } from 'd3-zoom';

export interface Bounds { x0: number; y0: number; x1: number; y1: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Не дає відсунути дерево в порожнечу: середина екрана завжди лишається в межах схеми.
 * Тож будь-яку картку, навіть крайню, можна поставити посередині, але не далі.
 */
export function keepInView(t: ZoomTransform, w: number, h: number, b: Bounds): ZoomTransform {
  const [cx, cy] = t.invert([w / 2, h / 2]);
  const dx = cx - clamp(cx, b.x0, b.x1), dy = cy - clamp(cy, b.y0, b.y1);
  return dx || dy ? t.translate(dx, dy) : t;
}
