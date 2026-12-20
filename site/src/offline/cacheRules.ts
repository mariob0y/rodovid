/**
 * Правила офлайн-кешу: що service worker (sw.ts) бере з мережі, що зберігає на телефоні й коли стирає.
 * Чисті функції без DOM, щоб їх можна було перевірити тестами.
 *
 * Два кеші:
 * - сам сайт (index.html, assets/, значки) – `rodovid-app-<версія>`, новий з кожною збіркою;
 * - родина того, хто увійшов (/auth/me, /family.ged, /media/…) – `rodovid-family`.
 *   Справжні дані потрапляють туди лише на телефоні після входу, ніколи не в збірку (правило 1 CLAUDE.md),
 *   і стираються, щойно сервер каже «не увійшов» або людина натискає «Вийти».
 */

export const APP_CACHE_PREFIX = 'rodovid-app-';
export const FAMILY_CACHE = 'rodovid-family';
/** Заголовок відповіді з кешу, коли мережі немає: коли збережено цю копію (ISO). */
export const OFFLINE_HEADER = 'X-Rodovid-Offline';
/** Заголовок у збереженій копії: коли її отримано із сервера (ISO). */
export const SAVED_HEADER = 'X-Rodovid-Saved';
/** Скільки чекати сервер, якщо є збережена копія. Сервер, що спить, прокидається за ~4 с. */
export const NETWORK_WAIT_MS = 8000;

export type Route =
  /** Відкриття сторінки: index.html із кешу сайту. */
  | 'page'
  /** Файли збірки й значки: спершу кеш. */
  | 'app'
  /** Дані родини: спершу мережа, без неї – збережена копія. */
  | 'family'
  /** Вхід: лише мережа, але після вдалого входу запам'ятовуємо, хто увійшов (як /auth/me). */
  | 'login'
  /** Решта (вихід, зміни, чужі адреси) – лише мережа, нічого не зберігаємо. */
  | 'pass';

export function routeOf(method: string, url: URL, origin: string, mode: string, appFiles: ReadonlySet<string>): Route {
  if (url.origin !== origin) return 'pass';
  if (method === 'POST' && url.pathname === '/auth/login') return 'login';
  if (method !== 'GET') return 'pass';
  // Документи (архівні справи) – великі й беруться частинами (Range): лише мережа, на телефоні не зберігаємо.
  if (isDocument(url.pathname)) return 'pass';
  if (url.pathname === '/auth/me' || url.pathname === '/family.ged' || url.pathname.startsWith('/media/')) return 'family';
  if (mode === 'navigate') return 'page';
  if (appFiles.has(url.pathname)) return 'app';
  return 'pass';
}

/** Документ PDF у media/: його service worker не зберігає. */
export const isDocument = (path: string) => path.startsWith('/media/') && /\.pdf$/i.test(path);

/** Ключ у кеші родини: лише шлях. Фото після заміни мають ?v=…, але збережена копія – одна. */
export const familyKey = (url: URL) => url.pathname;

/**
 * Що зробити з відповіддю сервера на адресу родини:
 * keep – зберегти копію, forget – стерти все збережене (вхід закінчився чи людина не увійшла), ignore – нічого.
 * account – для /auth/me: чи сервер назвав, хто увійшов.
 */
export function decide(path: string, status: number, account?: boolean): 'keep' | 'forget' | 'ignore' {
  if (status === 401) return 'forget';
  if (path === '/auth/me') return status === 200 ? (account ? 'keep' : 'forget') : 'ignore';
  return status === 200 ? 'keep' : 'ignore';
}

/**
 * Список файлів сайту для кешу: шляхи від кореня, без карт коду й без демородини (вона потрібна лише без сервера).
 * Без переглядача PDF (assets/pdf…, ~1,8 МБ): документи без інтернету однаково не відкриваються,
 * тож телефон не качає його заздалегідь – лише коли людина відкриє документ.
 * Так само без розкодовувача HEIC (assets/libheif…, ~3 МБ): він потрібен лише адміну у формі фото, а вона працює лише з інтернетом.
 * І без запасних шрифтів .woff: усі браузери, які вміють працювати без інтернету, беруть .woff2.
 */
export function appFileList(names: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const name of names) {
    const path = '/' + name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (path.endsWith('.map') || path === '/sw.js' || path === '/family-demo.ged' || path.startsWith('/assets/pdf') || path.startsWith('/assets/libheif') || path.endsWith('.woff')) continue;
    out.add(path);
  }
  return [...out].sort();
}
