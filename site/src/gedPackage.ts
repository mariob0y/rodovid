/**
 * Родовід разом із фото одним файлом .zip: усередині <назва>.ged і папка media/ з фото,
 * як у data/ (family.ged + media/). Розпакований архів – готова папка для RODOVID_DATA.
 * Пакуємо й розпаковуємо в браузері, нікуди нічого не надсилаємо.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { mediaPath } from './photo.ts';

/**
 * Які файли фото згадано в родоводі (поля FILE), без повторів; зовнішні адреси пропускаємо.
 * Документи PDF (архівні справи джерел) – не фото: вони великі, тож ні в архів, ні в копію на телефоні не йдуть.
 */
export function mediaFiles(ged: string): string[] {
  const out = new Set<string>();
  for (const m of ged.matchAll(/^\s*\d+\s+FILE\s+(.+?)\s*$(?:\r?\n\s*\d+\s+FORM\s+(\S+))?/gm)) {
    const path = mediaPath(m[1]);
    if (path && !/\.pdf$/i.test(path) && !/^pdf$/i.test(m[2] ?? '')) out.add(path);
  }
  return [...out];
}

/** Архів: GEDCOM у корені, фото в media/<шлях з FILE>. */
export function packGedcom(ged: string, gedName: string, media: Map<string, Uint8Array>): Uint8Array {
  const files: Zippable = { [baseName(gedName)]: [strToU8(ged), { level: 6 }] };
  for (const [path, bytes] of media) {
    const safe = mediaPath(path);
    // Фото вже стиснуті (JPEG), тож кладемо як є: швидше, а розмір той самий.
    if (safe) files[`media/${safe}`] = [bytes, { level: 0 }];
  }
  return zipSync(files);
}

export type Unpacked = { ged: string; name: string; media: Map<string, Uint8Array> };

/** Найбільший файл, який беремо з архіву: фото на сайті до 1 МБ, тож 20 МБ – із запасом. */
const MAX_ENTRY = 20 * 1024 * 1024;
const IMAGE = /\.(jpe?g|png|gif|webp)$/i;

/**
 * Розпакувати архів з родоводом. GEDCOM – файл .ged (якщо їх кілька – найближчий до кореня).
 * Фото – зображення поруч із ним; шлях рахуємо від папки GEDCOM, media/ на початку відкидаємо,
 * як і для FILE. Шляхи з «..» і завеликі файли пропускаємо.
 */
export function unpackGedcom(zip: Uint8Array): Unpacked {
  const entries = unzipSync(zip, {
    filter: f => f.originalSize <= MAX_ENTRY && (/\.ged$/i.test(f.name) || IMAGE.test(f.name)),
  });
  const geds = Object.keys(entries).filter(n => /\.ged$/i.test(n) && !n.endsWith('/'))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  if (!geds.length) throw new NoGedcomError();
  const gedPath = geds[0];
  const dir = gedPath.includes('/') ? gedPath.slice(0, gedPath.lastIndexOf('/') + 1) : '';
  const media = new Map<string, Uint8Array>();
  for (const [name, bytes] of Object.entries(entries)) {
    if (!IMAGE.test(name) || !name.startsWith(dir)) continue;
    const path = mediaPath(name.slice(dir.length));
    if (path) media.set(path, bytes);
  }
  return { ged: strFromU8(entries[gedPath]), name: baseName(gedPath), media };
}

export class NoGedcomError extends Error {
  constructor() { super('У архіві немає файлу .ged'); }
}

/** Назва архіву для родоводу: family.ged → family.zip. */
export function zipName(gedName: string): string {
  return baseName(gedName).replace(/\.ged$/i, '') + '.zip';
}

const baseName = (name: string) => name.replace(/\\/g, '/').split('/').pop() || 'family.ged';
