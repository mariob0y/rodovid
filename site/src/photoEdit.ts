/**
 * Збереження фото людини: спільне для браузера й dev-сервера (vite.config.ts).
 *
 * Браузер обрізає фото під рамку й стискає до квадрата PHOTO_SIZE (див. photoCrop.ts).
 * Сервер не вірить браузеру: приймає лише JPEG рівно цього розміру й не більший за MAX_PHOTO_BYTES.
 * Тут немає DOM і Node: лише байти й текст GEDCOM.
 */
import { mediaPath } from './photo.ts';

/** Бік квадратного фото, яке зберігаємо. Аватарка найбільша в картці людини: 112 точок. */
export const PHOTO_SIZE = 512;
/** Скільки сервер приймає. Стиснене фото 512×512 важить зазвичай 40–150 КБ. */
export const MAX_PHOTO_BYTES = 1024 * 1024;
/** Який файл форма взагалі погоджується відкрити (фото з телефона – 2–15 МБ). */
export const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
/** Ідентифікатор людини в GEDCOM без @: I4, I208. */
export const PERSON_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Ширина й висота JPEG з його заголовка; null, якщо це не JPEG. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const n = bytes.length;
  if (n < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  if (bytes[n - 2] !== 0xff || bytes[n - 1] !== 0xd9) return null;
  let i = 2;
  while (i + 3 < n) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xda || marker === 0xd9) return null; // дані почалися, а розміру не було
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) return null;
    const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (sof) {
      if (i + 8 >= n) return null;
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      return width && height ? { width, height } : null;
    }
    i += 2 + len;
  }
  return null;
}

/** Мітка часу для назв копій: 20261215-143005. */
export function timeStamp(now: Date): string {
  const p = (v: number) => String(v).padStart(2, '0');
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

/** Рядки запису людини: [перший, після останнього]; null, якщо людини немає. */
export function recordOf(lines: string[], id: string): [number, number] | null {
  const start = lines.findIndex(l => l.replace(/^\uFEFF/, '').trimEnd() === `0 @${id}@ INDI`);
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !/^\s*0\s/.test(lines[end])) end++;
  return [start, end];
}

/** FILE першого фото, записаного прямо в людині (не посиланням на спільний запис). */
export function currentPhotoFile(ged: string, id: string): string | undefined {
  if (!PERSON_ID.test(id)) return undefined;
  const lines = ged.split(/\r?\n/);
  const rec = recordOf(lines, id);
  if (!rec) return undefined;
  const at = lines.slice(rec[0] + 1, rec[1]).findIndex(l => /^\s*1\s+OBJE\b/.test(l)) + rec[0] + 1;
  if (at <= rec[0] || /^\s*1\s+OBJE\s+@/.test(lines[at])) return undefined;
  for (let k = at + 1; k < rec[1] && !/^\s*1\s/.test(lines[k]); k++) {
    const m = /^\s*2\s+FILE\s+(.+?)\s*$/.exec(lines[k]);
    if (m) return m[1];
  }
  return undefined;
}

/**
 * Назва файлу фото в media/. У людини одне фото, і нове заміняє старе під тією ж назвою.
 * Беремо назву теперішнього фото, якщо це JPEG і ним не користується ще хтось;
 * інакше – I4.jpg за ідентифікатором людини.
 */
export function photoFileName(ged: string, id: string): string {
  const current = currentPhotoFile(ged, id);
  const path = current ? mediaPath(current) : undefined;
  if (path && /\.jpe?g$/i.test(path)) {
    const users = ged.split(/\r?\n/).filter(l => {
      const m = /^\s*\d+\s+FILE\s+(.+?)\s*$/.exec(l);
      return m && mediaPath(m[1]) === path;
    });
    if (users.length === 1) return path;
  }
  return `${id}.jpg`;
}

/**
 * Ставить фото людині першим, тобто аватаркою.
 *
 * - Перше фото записане прямо в людині (`1 OBJE` / `2 FILE`) – замінюємо його цілим блоком.
 * - Перше фото – посилання на спільний запис (`1 OBJE @O1@`) – його не чіпаємо,
 *   бо ним можуть користуватися інші; нове фото стає перед ним.
 * - Фото немає – дописуємо в кінець запису людини.
 *
 * Решту файлу лишаємо байт у байт, разом із переносами рядків.
 * Повертає null, якщо такої людини у файлі немає.
 */
export function setPhoto(ged: string, id: string, file: string): string | null {
  if (!PERSON_ID.test(id)) return null;
  const eol = ged.includes('\r\n') ? '\r\n' : '\n';
  const lines = ged.split(/\r?\n/);
  const rec = recordOf(lines, id);
  if (!rec) return null;
  const [start, end] = rec;

  const block = ['1 OBJE', `2 FILE ${file}`, '3 FORM jpg'];
  const level = (l: string) => Number(/^\s*(\d+)\s/.exec(l)?.[1] ?? 99);
  const first = lines.slice(start + 1, end).findIndex(l => /^\s*1\s+OBJE\b/.test(l));
  if (first < 0) {
    // Порожні рядки в кінці запису лишаються після фото.
    let at = end;
    while (at > start + 1 && lines[at - 1].trim() === '') at--;
    lines.splice(at, 0, ...block);
  } else {
    const at = start + 1 + first;
    if (/^\s*1\s+OBJE\s+@/.test(lines[at])) {
      lines.splice(at, 0, ...block);
    } else {
      let stop = at + 1;
      while (stop < end && level(lines[stop]) > 1) stop++;
      lines.splice(at, stop - at, ...block);
    }
  }
  return lines.join(eol);
}
