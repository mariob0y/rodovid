/**
 * Service worker: сайт відкривається й без інтернету, з останньою копією родоводу й фото.
 * Збирається окремо від сайту у /sw.js (vite.config.ts, serviceWorker()), список файлів збірки
 * й версію підставляє збірка в self.__RODOVID_BUILD__. Правила – у cacheRules.ts.
 *
 * Зміни на сервері (фото, дати) сюди не потрапляють: вони йдуть лише через мережу й лише від адміна.
 */
import {
  APP_CACHE_PREFIX, decide, FAMILY_CACHE, familyKey, isDocument, NETWORK_WAIT_MS, OFFLINE_HEADER, routeOf, SAVED_HEADER,
} from './cacheRules';

// Типи середовища service worker. У tsconfig сайту бібліотека DOM, тож потрібне описуємо тут.
interface ExtendableEvent extends Event { waitUntil(p: Promise<unknown>): void }
interface FetchEvent extends ExtendableEvent { request: Request; respondWith(r: Promise<Response>): void }
interface ExtendableMessageEvent extends ExtendableEvent { data: unknown }
interface WorkerScope {
  __RODOVID_BUILD__: { version: string; files: string[] };
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', fn: (e: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', fn: (e: FetchEvent) => void): void;
  addEventListener(type: 'message', fn: (e: ExtendableMessageEvent) => void): void;
}

const sw = self as unknown as WorkerScope;
const { version, files } = sw.__RODOVID_BUILD__;
const APP_CACHE = APP_CACHE_PREFIX + version;
const appFiles = new Set(files);

sw.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    // reload: беремо із сервера, а не з кешу браузера, щоб не зберегти старий index.html.
    await cache.addAll(files.map(f => new Request(f, { cache: 'reload' })));
    await sw.skipWaiting();
  })());
});

sw.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(APP_CACHE_PREFIX) && name !== APP_CACHE) await caches.delete(name);
    }
    await sw.clients.claim();
  })());
});

sw.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const route = routeOf(e.request.method, url, sw.location.origin, e.request.mode, appFiles);
  if (route === 'page') e.respondWith(page(e.request));
  else if (route === 'app') e.respondWith(appFile(e.request));
  else if (route === 'family') e.respondWith(family(e.request, url));
  else if (route === 'login') e.respondWith(login(e.request));
});

/** Вхід іде лише через мережу. Вдалий вхід відповідає тим самим { account }, що й /auth/me: зберігаємо його як /auth/me. */
async function login(req: Request): Promise<Response> {
  const r = await fetch(req);
  if (r.ok) {
    await caches.delete(FAMILY_CACHE).catch(() => false); // нова людина – без чужої старої копії
    await remember('/auth/me', r).catch(() => {});
  }
  return r;
}

// Сторінка сама просить зберегти фото родини, щоб без інтернету були всі, а не лише переглянуті.
sw.addEventListener('message', e => {
  const data = e.data as { type?: string; urls?: unknown } | null;
  if (data?.type !== 'keep-photos' || !Array.isArray(data.urls)) return;
  e.waitUntil(keepPhotos(data.urls.filter((u): u is string => typeof u === 'string')));
});

/** Сторінка – одразу з кешу (швидко, і коли сервер спить). Нова збірка встановить новий кеш, і вже наступне відкриття покаже її. */
async function page(req: Request): Promise<Response> {
  const cached = await caches.match('/index.html', { cacheName: APP_CACHE });
  return cached ?? fetch(req);
}

async function appFile(req: Request): Promise<Response> {
  const cache = await caches.open(APP_CACHE);
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  const r = await fetch(req);
  if (r.ok) await cache.put(req, r.clone());
  return r;
}

/** Дані родини: спершу сервер; якщо його немає (чи він мовчить довше NETWORK_WAIT_MS) – збережена копія з позначкою. */
async function family(req: Request, url: URL): Promise<Response> {
  const key = familyKey(url);
  const saved = await (await caches.open(FAMILY_CACHE)).match(key);
  // Не вдалося зберегти (місце на телефоні скінчилося) – сторінка однаково отримує відповідь сервера.
  const net = fetch(req).then(async r => { await remember(key, r).catch(() => {}); return r; });
  if (!saved) return net;
  try {
    return await Promise.race([net, timeout(NETWORK_WAIT_MS)]);
  } catch {
    net.catch(() => {}); // запит ще може дійти: тоді копію просто оновимо
    return offline(saved);
  }
}

async function remember(key: string, r: Response) {
  let account: boolean | undefined;
  if (key === '/auth/me' && r.status === 200) {
    account = await r.clone().json().then(b => !!(b as { account?: unknown }).account, () => false);
  }
  const verdict = decide(key, r.status, account);
  if (verdict === 'forget') { await caches.delete(FAMILY_CACHE); return; }
  if (verdict !== 'keep') return;
  const cache = await caches.open(FAMILY_CACHE);
  // Родину й фото зберігаємо лише поки збережено, хто увійшов: після «Вийти» запит, що запізнився, не поверне копію.
  if (key !== '/auth/me' && !(await cache.match('/auth/me'))) return;
  const headers = new Headers(r.headers);
  headers.set(SAVED_HEADER, new Date().toISOString());
  await cache.put(key, new Response(await r.clone().blob(), { status: r.status, statusText: r.statusText, headers }));
}

function offline(saved: Response): Response {
  const headers = new Headers(saved.headers);
  headers.set(OFFLINE_HEADER, saved.headers.get(SAVED_HEADER) ?? '');
  return new Response(saved.body, { status: saved.status, statusText: saved.statusText, headers });
}

async function keepPhotos(urls: string[]) {
  const cache = await caches.open(FAMILY_CACHE);
  for (const u of urls) {
    const url = new URL(u, sw.location.origin);
    if (url.origin !== sw.location.origin || !url.pathname.startsWith('/media/') || isDocument(url.pathname)) continue;
    const key = familyKey(url);
    if (await cache.match(key)) continue;
    try { await remember(key, await fetch(url, { credentials: 'same-origin' })); } catch { return; } // немає мережі – наступного разу
  }
}

const timeout = (ms: number) => new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
