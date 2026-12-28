/**
 * Записи з метричних книг у картці людини: про що запис (народження, шлюб, смерть), де він лежить
 * (архів, фонд, справа, аркуш), посилання на сторінку книги й скріншот самого запису.
 *
 * У файлі це звичайні поля GEDCOM 5.5.1 у записі людини, тож їх розуміють і інші програми (Gramps):
 *   1 FACT Вигаданий архів, ф. 1, спр. 2, арк. 3 зв., № 4
 *   2 TYPE Метричний запис про народження
 *   2 NOTE Посилання: https://example.org/files/1/
 *   2 OBJE
 *   3 FILE metrics/I4-20261220-101500.jpg
 *   4 FORM jpg
 * Тут немає DOM і Node: лише текст GEDCOM. Спільне для браузера й сервера (server/family.ts).
 */
import { mediaPath } from './photo.ts';
import { PERSON_ID, recordOf } from './photoEdit.ts';

/** keepsake – родинна річ (фото й опис): той самий вигляд запису, але окремий розділ картки. */
export type MetricKind = 'birth' | 'marriage' | 'death' | 'other' | 'keepsake';
export interface MetricRecord {
  kind: MetricKind;
  /** Архів, фонд, справа, аркуш, номер запису – своїми словами; порожньо, якщо не вказано. */
  ref: string;
  /** Адреса сторінки в інтернеті; порожньо, якщо немає. */
  url: string;
  /** Скріншот: шлях усередині media/; порожньо, якщо немає. */
  image: string;
}

/** TYPE, за яким запис упізнаємо. Порядок – як у формі. */
export const METRIC_TYPES: Record<MetricKind, string> = {
  birth: 'Метричний запис про народження',
  marriage: 'Метричний запис про шлюб',
  death: 'Метричний запис про смерть',
  other: 'Метричний запис',
  keepsake: 'Родинна річ',
};
export const isMetricType = (type = '') => /^(метричний запис|родинна річ)/i.test(type.trim());
const kindOf = (type: string): MetricKind =>
  /^\s*родинна річ/i.test(type) ? 'keepsake' : /народж|хрещ/i.test(type) ? 'birth' : /шлюб|вінчан/i.test(type) ? 'marriage' : /смерт|похов/i.test(type) ? 'death' : 'other';

export const MAX_REF = 200;
export const MAX_URL = 2000;
/** Скріншот: більший бік у точках і розмір файлу, які приймає сервер. Рукопис має лишитися читабельним. */
export const MAX_SCAN_SIDE = 3000;
export const MAX_SCAN_BYTES = 4 * 1024 * 1024;

/** Адреса, яку можна зберегти й відкрити: лише http(s), без пробілів і переносів. */
export function isMetricUrl(url: string): boolean {
  if (url.length > MAX_URL || !/^https?:\/\/[^\s<>"]+$/i.test(url)) return false;
  try { return !!new URL(url).hostname; } catch { return false; }
}
/** Опис в один рядок: переноси й керівні символи зіпсували б файл GEDCOM. */
export const cleanRef = (ref: string) => ref.replace(/[\s\p{Cc}]+/gu, ' ').trim();

const LINE = /^\s*(\d+)\s+(\S+)(?: (.*))?$/;
const parse = (line: string) => {
  const m = LINE.exec(line);
  return m ? { level: Number(m[1]), tag: m[2].toUpperCase(), value: (m[3] ?? '').trim() } : { level: 99, tag: '', value: '' };
};
const LINK = /https?:\/\/[^\s<>"]+/i;

interface Block { start: number; end: number; record: MetricRecord }

/** Метричні записи між рядками [from, to) одного запису людини. */
function blocks(lines: string[], from: number, to: number): Block[] {
  const out: Block[] = [];
  for (let k = from; k < to; k++) {
    const head = parse(lines[k]);
    if (head.level !== 1 || head.tag !== 'FACT') continue;
    let end = k + 1;
    while (end < to && parse(lines[end]).level > 1) end++;
    let type = '', parent = '';
    const record: MetricRecord = { kind: 'other', ref: head.value, url: '', image: '' };
    for (const line of lines.slice(k + 1, end)) {
      const { level, tag, value } = parse(line);
      if (level === 2) parent = tag;
      if (level === 2 && tag === 'TYPE') type = value;
      if (level === 2 && (tag === 'CONT' || tag === 'CONC')) record.ref += (tag === 'CONT' ? ' ' : '') + value;
      if (level === 2 && tag === 'NOTE' && !record.url) record.url = value.match(LINK)?.[0] ?? '';
      if (level === 3 && parent === 'OBJE' && tag === 'FILE' && !record.image) record.image = mediaPath(value) ?? '';
    }
    if (isMetricType(type)) out.push({ start: k, end, record: { ...record, kind: kindOf(type) } });
    k = end - 1;
  }
  return out;
}

/** Метричні записи всіх людей, у порядку файлу: id → записи. */
export function readMetrics(ged: string): Map<string, MetricRecord[]> {
  const out = new Map<string, MetricRecord[]>();
  const lines = ged.split(/\r\n|\r|\n/);
  for (let k = 0; k < lines.length; k++) {
    const id = /^\uFEFF?\s*0\s+@([^@]+)@\s+INDI\b/.exec(lines[k])?.[1];
    if (!id) continue;
    let end = k + 1;
    while (end < lines.length && !/^\s*0\s/.test(lines[end])) end++;
    const found = blocks(lines, k + 1, end);
    if (found.length) out.set(id, found.map(b => b.record));
    k = end - 1;
  }
  return out;
}

export const sameMetric = (a: MetricRecord, b: MetricRecord) =>
  a.kind === b.kind && a.ref === b.ref && a.url === b.url && a.image === b.image;

/**
 * Додати (was = null), змінити чи прибрати (next = null) метричний запис людини.
 * was – запис, який людина бачила: якщо його у файлі вже немає, повертаємо 'changed', щоб не зачепити інший.
 * Під час зміни лишаємо те, чого форма не знає (SOUR, DATE, інші примітки). Решта файлу – байт у байт.
 * null – такої людини немає.
 */
export function setMetric(ged: string, id: string, was: MetricRecord | null, next: MetricRecord | null): string | null | 'changed' {
  if (!PERSON_ID.test(id)) return null;
  const eol = ged.includes('\r\n') ? '\r\n' : '\n';
  const lines = ged.split(/\r?\n/);
  const rec = recordOf(lines, id);
  if (!rec) return null;
  const old = was && blocks(lines, rec[0] + 1, rec[1]).find(b => sameMetric(b.record, was));
  if (was && !old) return 'changed';

  const block: string[] = [];
  if (next) {
    const ref = cleanRef(next.ref);
    block.push(ref ? `1 FACT ${ref}` : '1 FACT', `2 TYPE ${METRIC_TYPES[next.kind]}`);
    if (next.url) block.push(`2 NOTE Посилання: ${next.url}`);
    if (next.image) block.push('2 OBJE', `3 FILE ${next.image}`, `4 FORM ${/\.([a-z]+)$/i.exec(next.image)?.[1].toLowerCase() ?? 'jpg'}`);
    if (old) block.push(...unknownLines(lines.slice(old.start + 1, old.end)));
  }
  let at = old ? old.start : rec[1];
  // Порожні рядки в кінці запису лишаються після нового.
  if (!old) while (at > rec[0] + 1 && lines[at - 1].trim() === '') at--;
  lines.splice(at, old ? old.end - old.start : 0, ...block);
  return lines.join(eol);
}

/** Рядки запису, яких форма не показує: усе, крім назви, першого посилання й першого скріншота. */
function unknownLines(lines: string[]): string[] {
  const out: string[] = [];
  let drop = false, link = false, image = false;
  for (const line of lines) {
    const { level, tag, value } = parse(line);
    if (level === 2) {
      drop = tag === 'TYPE' || tag === 'CONT' || tag === 'CONC';
      if (tag === 'NOTE' && !link && LINK.test(value)) drop = link = true;
      if (tag === 'OBJE' && !image) drop = image = true;
    }
    if (!drop) out.push(line);
  }
  return out;
}
