/**
 * Адреса фото з поля FILE у GEDCOM.
 *
 * Фото лежать у власній папці media/ (під час розробки це data/media, див. vite.config.ts).
 * Зовнішні адреси не завантажуємо: сайт не звертається до чужих серверів.
 * Абсолютний шлях з іншого комп'ютера (C:\Gramps\media\x.jpg) зводимо до імені файлу.
 */
export function photoUrl(file?: string): string | undefined {
  if (!file) return undefined;
  if (/^data:image\//i.test(file)) return file;
  const path = mediaPath(file);
  if (!path) return undefined;
  const own = packaged.get(path);
  if (own) return own;
  const v = versions.get(path);
  return '/media/' + path.split('/').map(encodeURIComponent).join('/') + (v ? `?v=${v}` : '');
}

/** Шлях фото всередині media/ (I4.jpg, Петренко/I4.jpg); undefined – зовнішня адреса чи вихід за межі папки. */
export function mediaPath(file: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(file.trim()) && !/^[a-z]:[\\/]/i.test(file.trim())) return undefined;
  if (file.trim().startsWith('//')) return undefined;
  let path = file.trim().replace(/\\/g, '/');
  if (/^[a-z]:\//i.test(path) || path.startsWith('/')) path = path.split('/').pop() ?? '';
  path = path.replace(/^(\.\/)+/, '').replace(/^media\//, '');
  const parts = path.split('/');
  if (!path || parts.some(p => p === '' || p === '.' || p === '..')) return undefined;
  return path;
}

/**
 * Фото, замінені під час роботи сайту. Назва файлу та сама, тож до адреси
 * додаємо ?v=…, щоб браузер узяв нове фото, а не збережене раніше.
 */
const versions = new Map<string, number>();
export function photoChanged(file: string) {
  const path = mediaPath(file);
  if (path) versions.set(path, Date.now());
}

/**
 * Фото з відкритого архіву .zip: шлях у media/ → адреса blob: у пам'яті браузера.
 * Порожньо – фото беремо з /media/, як завжди. Нове відкриття заміняє попередні й звільняє пам'ять.
 */
const packaged = new Map<string, string>();
export function setPackagedMedia(media: Map<string, Uint8Array> | null) {
  for (const url of packaged.values()) URL.revokeObjectURL(url);
  packaged.clear();
  for (const [path, bytes] of media ?? []) {
    const p = mediaPath(path);
    if (p) packaged.set(p, URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: imageType(p) })));
  }
}
const imageType = (p: string) =>
  /\.png$/i.test(p) ? 'image/png' : /\.gif$/i.test(p) ? 'image/gif' : /\.webp$/i.test(p) ? 'image/webp' : 'image/jpeg';
