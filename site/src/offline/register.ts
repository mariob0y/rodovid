/**
 * Сторінка й service worker (sw.ts): реєстрація, збереження фото на телефоні, стирання копії при виході.
 * Під час розробки (`npm run dev`) service worker не реєструється: інакше Vite віддавав би старі файли з кешу.
 */
import { FAMILY_CACHE, OFFLINE_HEADER } from './cacheRules';

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('/sw.js').catch(() => { /* без service worker сайт просто працює лише з мережею */ });
}

/** Чи сторінку відкрито через service worker нашого сайту (тобто в мережі є сервер родини, хай навіть зараз недоступний). */
export const servedOffline = () => !!navigator.serviceWorker?.controller;

/** Коли збережено копію, яку повернув service worker без мережі; undefined – відповідь прийшла із сервера. */
export function offlineSince(r: Response): Date | undefined {
  const v = r.headers.get(OFFLINE_HEADER);
  if (v === null) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}

/**
 * Service worker щойно взяв сторінку під себе (перше відкриття після оновлення сайту): те, що вже завантажено,
 * пройшло повз нього. Запитуємо ще раз, щоб копія на телефоні з'явилася вже зараз, а не при наступному відкритті.
 */
export function onFirstControl(warm: () => void) {
  const sw = navigator.serviceWorker;
  if (!sw || sw.controller) return () => {};
  const handler = () => warm();
  sw.addEventListener('controllerchange', handler, { once: true });
  return () => sw.removeEventListener('controllerchange', handler);
}

/** Зберегти на телефоні, хто увійшов, і родовід (відповіді ті самі, що щойно прийшли, тож показане не змінюється). */
export async function warmFamily(): Promise<boolean> {
  const me = await fetch('/auth/me', { cache: 'no-store' }).catch(() => null);
  if (!me?.ok) return false;
  return !!(await fetch('/family.ged').catch(() => null))?.ok;
}

/** Попросити service worker зберегти всі фото родини (ті, яких ще немає), щоб без інтернету було видно кожне. */
export function keepPhotos(urls: string[]) {
  if (!urls.length) return;
  navigator.serviceWorker?.ready.then(reg => reg.active?.postMessage({ type: 'keep-photos', urls })).catch(() => {});
}

const PENDING_LOGOUT = 'rodovid-logout-pending';

/** «Вийти»: стерти збережену родину й фото з телефона. Якщо сервер зараз недоступний, вихід на сервері – при наступному відкритті. */
export async function forgetSavedFamily() {
  await globalThis.caches?.delete(FAMILY_CACHE).catch(() => false);
}
export function markLogoutPending(pending: boolean) {
  try {
    if (pending) localStorage.setItem(PENDING_LOGOUT, '1'); else localStorage.removeItem(PENDING_LOGOUT);
  } catch { /* сховище заборонене */ }
}
export function logoutPending(): boolean {
  try { return localStorage.getItem(PENDING_LOGOUT) === '1'; } catch { return false; }
}
