/**
 * Фото HEIC/HEIF (так знімають iPhone і деякі Android, зокрема Samsung).
 * Safari відкриває їх сам, Chrome і Samsung Internet – ні, тому там розкодовуємо в браузері
 * бібліотекою libheif-js. Беремо її чисто JavaScript-версію: WebAssembly заборонений нашою CSP
 * (server.ts), а дозволяти його заради форми фото не варто. Бібліотека велика (~3 МБ),
 * тож вантажиться лише тоді, коли адмін обрав таке фото, і не зберігається для офлайну
 * (offline/cacheRules.ts, appFileList).
 */

/** Марки контейнера HEIF у ftyp. AVIF теж HEIF, але його браузери відкривають самі. */
const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1']);

/** Чи це HEIF за першими байтами файлу (ISO BMFF: розмір, 'ftyp', головна марка, версія, сумісні марки). */
export function isHeif(head: Uint8Array): boolean {
  if (head.length < 12 || ascii(head, 4, 8) !== 'ftyp') return false;
  const size = Math.min(head.length, new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0));
  if (HEIF_BRANDS.has(ascii(head, 8, 12))) return true;
  for (let i = 16; i + 4 <= size; i += 4) if (HEIF_BRANDS.has(ascii(head, i, i + 4))) return true;
  return false;
}

/** Схоже на HEIC за назвою чи типом: на Windows браузер часто не знає типу такого файлу. */
export const looksLikeHeif = (file: { name: string; type: string }) =>
  /^image\/hei[cf](-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

interface HeifImage {
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  display(target: ImageData, done: (result: ImageData | null) => void): void;
  free(): void;
}
interface Libheif {
  HeifDecoder: new () => { decoder: unknown; decode(bytes: Uint8Array): HeifImage[] };
  heif_context_free(context: unknown): void;
}

let lib: Promise<Libheif> | null = null;
const loadLib = () => (lib ??= import('libheif-js/libheif/libheif.js')
  .then(m => (m.default as unknown as () => Libheif)())
  .catch(e => { lib = null; throw e; }));

/** Головне зображення з файлу HEIF, поворот з камери вже враховано (libheif робить це сам). */
export async function decodeHeif(bytes: Uint8Array): Promise<ImageData> {
  const heif = await loadLib();
  const decoder = new heif.HeifDecoder();
  const images = decoder.decode(bytes);
  try {
    const image = images.find(i => i.is_primary()) ?? images[0];
    if (!image) throw new Error('У файлі HEIC немає зображення.');
    const target = new ImageData(image.get_width(), image.get_height());
    const result = await new Promise<ImageData | null>(done => image.display(target, done));
    if (!result) throw new Error('Не вдалося розкодувати HEIC.');
    return result;
  } finally {
    for (const i of images) i.free();
    if (decoder.decoder) heif.heif_context_free(decoder.decoder);
  }
}
