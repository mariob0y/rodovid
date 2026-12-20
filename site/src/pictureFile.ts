/** Відкрити файл зображення з комп'ютера чи телефона: спільне для форми фото й форми метричного запису. */
import { decodeHeif, isHeif } from './heic';

/** Зображення з урахуванням повороту з камери (EXIF), не більше maxSide по довшому боці. */
export async function loadPicture(file: Blob, maxSide: number): Promise<ImageBitmap> {
  const full = await openImage(file);
  const longest = Math.max(full.width, full.height);
  if (longest <= maxSide) return full;
  const k = maxSide / longest;
  const small = await createImageBitmap(full, {
    resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high',
  });
  full.close();
  return small;
}

/** Спершу браузер сам (Safari вміє й HEIC); не вийшло, а файл – HEIC, то розкодовуємо його тут (heic.ts). */
async function openImage(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isHeif(bytes.subarray(0, 64))) throw e;
    // Поворот уже зроблено в decodeHeif; EXIF вдруге не застосовуємо.
    return createImageBitmap(await decodeHeif(bytes), { imageOrientation: 'none' });
  }
}
