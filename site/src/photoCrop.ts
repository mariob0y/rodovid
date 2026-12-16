/**
 * Як фото лежить у квадратній рамці. Чиста математика: без DOM, щоб її можна було перевірити тестами.
 *
 * Зсув x, y – положення центру фото відносно центру рамки, у частках її ширини
 * (0.1 – на десяту частину рамки праворуч чи донизу). Тому вигляд не ламається,
 * коли рамка на телефоні менша, ніж на комп'ютері.
 * zoom = 1 – фото якраз закриває рамку меншою стороною; більше – ближче.
 * Менше за 1 – фото менше за рамку, порожнє місце заливається фоном (див. edgeColor);
 * найменше – коли фото цілком уміщається в кругову аватарку (minZoom).
 */
export interface CropView { zoom: number; x: number; y: number; /** Поворот за годинниковою стрілкою. */ turn: 0 | 90 | 180 | 270 }

export const MAX_ZOOM = 8;
export const START_VIEW: CropView = { zoom: 1, x: 0, y: 0, turn: 0 };

/** Розмір фото в рамці (у частках рамки) з урахуванням повороту. */
export function shownSize(w: number, h: number, v: CropView) {
  const [rw, rh] = v.turn % 180 ? [h, w] : [w, h];
  const k = v.zoom / Math.min(rw, rh);
  return { width: rw * k, height: rh * k };
}

/**
 * Найменший масштаб: діагональ фото дорівнює рамці, тож фото цілком у колі аватарки.
 * Від повороту не залежить. Для квадратного фото ≈ 0.71, для портрета 3×4 – 0.6.
 */
export function minZoom(w: number, h: number): number {
  return w > 0 && h > 0 ? Math.min(w, h) / Math.hypot(w, h) : 1;
}

/**
 * Тримає фото в межах: більше за рамку – без порожніх країв, менше за рамку – не виходить за неї.
 */
export function clampView(v: CropView, w: number, h: number): CropView {
  const zoom = Math.min(MAX_ZOOM, Math.max(minZoom(w, h), Number.isFinite(v.zoom) ? v.zoom : 1));
  const s = shownSize(w, h, { ...v, zoom });
  const limit = (value: number, size: number) => {
    const m = Math.abs(size - 1) / 2;
    return Math.min(m, Math.max(-m, Number.isFinite(value) ? value : 0));
  };
  return { zoom, x: limit(v.x, s.width), y: limit(v.y, s.height), turn: v.turn };
}

/** Наближення так, щоб точка (px, py) під пальцем чи курсором лишалася на місці. */
export function zoomAt(v: CropView, w: number, h: number, factor: number, px = 0, py = 0): CropView {
  const zoom = Math.min(MAX_ZOOM, Math.max(minZoom(w, h), v.zoom * factor));
  const k = zoom / v.zoom;
  return clampView({ ...v, zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, w, h);
}

export const moveBy = (v: CropView, w: number, h: number, dx: number, dy: number) =>
  clampView({ ...v, x: v.x + dx, y: v.y + dy }, w, h);

/** Поворот на чверть за годинниковою стрілкою разом із зсувом. */
export function turnRight(v: CropView, w: number, h: number): CropView {
  const turn = ((v.turn + 90) % 360) as CropView['turn'];
  return clampView({ ...v, turn, x: -v.y, y: v.x }, w, h);
}

/**
 * Як намалювати фото w×h у квадрат size×size: перенести початок у (cx, cy),
 * повернути на angle, збільшити в scale разів і малювати з (-w/2, -h/2).
 * Однаково для рамки на екрані й для файлу, тож збережене фото таке, як у рамці.
 */
export function drawParams(v: CropView, w: number, h: number, size: number) {
  const [rw, rh] = v.turn % 180 ? [h, w] : [w, h];
  return {
    cx: size / 2 + v.x * size,
    cy: size / 2 + v.y * size,
    angle: (v.turn * Math.PI) / 180,
    scale: (v.zoom * size) / Math.min(rw, rh),
  };
}

/** Чи видно в рамці порожні краї, які заливає фон. */
export function hasEmptyEdges(v: CropView, w: number, h: number): boolean {
  const s = shownSize(w, h, v);
  return s.width < 1 - 1e-6 || s.height < 1 - 1e-6;
}

/**
 * Колір фону для порожніх країв: медіана кожного каналу по смузі вздовж країв фото
 * (поглядаємо на ширину 'band' пікселів). Прозоре вважаємо білим, як і в рамці.
 * Медіана, а не середнє: темний кут чи рамка не перефарбовують світле тло.
 * data – RGBA, як з getImageData.
 */
export function edgeColor(data: ArrayLike<number>, w: number, h: number, band = Math.max(1, Math.round(Math.min(w, h) * 0.04))): string {
  const ch: number[][] = [[], [], []];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      const i = (y * w + x) * 4;
      const a = data[i + 3] / 255;
      for (let c = 0; c < 3; c++) ch[c].push(data[i + c] * a + 255 * (1 - a));
    }
  }
  if (!ch[0].length) return '#ffffff';
  const median = (xs: number[]) => {
    xs.sort((p, q) => p - q);
    const m = xs.length >> 1;
    return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
  };
  return '#' + ch.map(xs => Math.round(median(xs)).toString(16).padStart(2, '0')).join('');
}
