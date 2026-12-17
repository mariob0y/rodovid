/**
 * Робочий сервер родоводу для родичів: зібраний сайт (dist/) і все, що потребує входу
 * (src/server/family.ts – те саме, що й у dev-сервері). Без залежностей: потрібен лише Node 22.18+.
 *
 *   npm run build      – зібрати сайт у dist/
 *   npm start          – запустити (node server.ts)
 *
 * Налаштування – змінними середовища:
 *   RODOVID_DATA         папка з family.ged, media/, users.json (типово ../data)
 *   PORT, HOST           де слухати (типово 127.0.0.1:8080 – лише для проксі на тій самій машині)
 *   RODOVID_TRUST_PROXY  1 – сайт за проксі (Caddy, Fly.io): адреса відвідувача й HTTPS з його заголовків
 *   RODOVID_CLIENT_IP_HEADER  заголовок з адресою відвідувача замість X-Forwarded-For (Fly.io: Fly-Client-IP)
 *
 * Сервер не робить HTTPS сам: попереду стоїть проксі (на Fly.io – сам Fly, див. DEPLOY.md).
 */
import { readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { familyServer } from './src/server/family.ts'
import { readUsers } from './src/server/auth.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.ged': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff',
}

/**
 * Заголовки безпеки на кожну відповідь. Сайт бере все лише зі свого домену (правило 4 CLAUDE.md),
 * тож CSP суворий: фото з blob: (zip із фото) і data:, стилі в атрибутах (React) – inline.
 */
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
    "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

export interface SiteServerOptions {
  dataDir: string
  /** Зібраний сайт (npm run build). */
  distDir: string
  trustProxy?: boolean
  clientIpHeader?: string
}

export function createSiteServer({ dataDir, distDir, trustProxy = false, clientIpHeader }: SiteServerOptions): Server {
  const family = familyServer({ dataDir, trustProxy, clientIpHeader })

  /** Файл зі збірки; адреси без розширення (і корінь) – index.html. */
  const serveStatic = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405
      res.setHeader('Allow', 'GET, HEAD')
      return res.end()
    }
    let path: string
    try {
      path = decodeURIComponent((req.url ?? '/').split('?')[0])
    } catch {
      res.statusCode = 400
      return res.end()
    }
    if (path.endsWith('/') || !extname(path)) path = '/index.html'
    const target = resolve(distDir, '.' + path)
    const rel = relative(distDir, target)
    // Лише файли всередині dist/, без прихованих (.щось).
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split(/[\\/]/).some(p => p.startsWith('.'))) {
      res.statusCode = 404
      return res.end()
    }
    try {
      if (!(await stat(target)).isFile()) throw new Error('not a file')
      const bytes = await readFile(target)
      res.setHeader('Content-Type', TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream')
      // Файли з assets/ мають у назві хеш вмісту – їх можна тримати в кеші довго; решту щоразу перевіряти.
      res.setHeader('Cache-Control', rel.startsWith('assets') ? 'public, max-age=31536000, immutable' : 'no-cache')
      res.setHeader('Content-Length', bytes.length)
      res.end(req.method === 'HEAD' ? undefined : bytes)
    } catch {
      res.statusCode = 404
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end('Не знайдено.')
    }
  }

  return createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v)
    void family(req, res, () => {
      serveStatic(req, res).catch(e => {
        console.error('[rodovid]', e)
        if (!res.headersSent) res.statusCode = 500
        res.end()
      })
    })
  })
}

// Запуск: node server.ts
if (import.meta.main) {
  const site = fileURLToPath(new URL('.', import.meta.url))
  const dataDir = resolve(process.env.RODOVID_DATA ?? join(site, '..', 'data'))
  const distDir = join(site, 'dist')
  const port = Number(process.env.PORT ?? 8080)
  const host = process.env.HOST ?? '127.0.0.1'
  const trustProxy = process.env.RODOVID_TRUST_PROXY === '1'
  const clientIpHeader = process.env.RODOVID_CLIENT_IP_HEADER || undefined
  try {
    await stat(join(distDir, 'index.html'))
  } catch {
    console.error(`Немає зібраного сайту в ${distDir}. Спершу: npm run build`)
    process.exit(1)
  }
  // Без родоводу сервер усе одно працює (сторінка покаже вигадану демородину):
  // так на новому сервері можна спершу увійти й перевірити, а дані завантажити потім.
  try {
    await stat(join(dataDir, 'family.ged'))
  } catch {
    console.warn(`Немає родоводу ${join(dataDir, 'family.ged')}: поки що сайт покаже демородину.`)
  }
  if (!(await readUsers(join(dataDir, 'users.json'))).length) {
    console.warn('Акаунтів ще немає: увійти не зможе ніхто. Додайте: node scripts/user.ts add "Ім\'я" --admin')
  }
  const server = createSiteServer({ dataDir, distDir, trustProxy, clientIpHeader })
  server.listen(port, host, () => {
    console.log(`Родовід: http://${host}:${port} (дані: ${dataDir}${trustProxy ? ', за проксі' : ''})`)
  })
  // systemd зупиняє сервіс сигналом SIGTERM: доробляємо поточні запити й виходимо.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => server.close(() => process.exit(0)))
  }
}
