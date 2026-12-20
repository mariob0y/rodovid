/**
 * Документи PDF – відскановані архівні справи, прикріплені до джерел родоводу (gedcomExtras.ts, DocumentInfo).
 * Лежать поруч із фото: data/media/docs/… → /media/docs/…, віддає їх лише сервер і лише після входу.
 * На сайті – стиснені копії (scripts/compress-pdf.py), оригінали – в Андрія.
 */
import { mediaPath } from './photo';

/** Адреса документа на сервері; undefined – зовнішня адреса чи шлях поза media/. */
export function documentUrl(file: string): string | undefined {
  const path = mediaPath(file);
  return path ? '/media/' + path.split('/').map(encodeURIComponent).join('/') : undefined;
}

/** Назва файлу для «Завантажити»: остання частина шляху. */
export function documentFileName(file: string): string {
  return file.replace(/\\/g, '/').split('/').pop() || 'document.pdf';
}

/**
 * Скільки пікселів малювати на сторінку: ширина на екрані × щільність екрана,
 * але не більше maxPixels усього (телефони, особливо iPhone, мають межу пам'яті на полотна).
 */
export function canvasSize(cssWidth: number, ratio: number, dpr: number, maxPixels = 6_000_000): { width: number; height: number } {
  let width = Math.max(1, Math.round(cssWidth * dpr));
  let height = Math.max(1, Math.round(width * ratio));
  if (width * height > maxPixels) {
    const k = Math.sqrt(maxPixels / (width * height));
    width = Math.max(1, Math.floor(width * k));
    height = Math.max(1, Math.floor(height * k));
  }
  return { width, height };
}

/** Кроки масштабу переглядача: 1 – сторінка на всю ширину вікна. */
export const ZOOM_STEPS = [1, 1.5, 2, 3, 4];

/**
 * Номер сторінки, який людина ввела в переглядачі: лише цифри, за межами документа – до першої чи останньої.
 * null – нічого не введено, лишаємося, де були.
 */
export function parsePageInput(text: string, total: number): number | null {
  const digits = text.replace(/\D/g, '');
  if (!digits || total < 1) return null;
  return Math.max(1, Math.min(total, Number(digits)));
}

const PDF_PAGE = /(?:с\.|стор\.|p\.|pp\.)\s*(\d+)[^()]*?\bpdf\b/i;

/**
 * Номер сторінки PDF із поля `PAGE` джерела, наприклад «Арк. 47, № 153 (с. 20 у PDF)» → 20
 * або «С. 4–5, 13 у PDF» → 4. Ігнорує номери аркушів чи сторінок паперової книги без згадки PDF.
 */
export function pdfPageOf(page?: string): number | undefined {
  if (!page) return undefined;
  const n = Number(PDF_PAGE.exec(page)?.[1]);
  return n >= 1 ? n : undefined;
}

/** Для підпису посилання: «localhistory.org.ua», «web.archive.org». */
export function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}
