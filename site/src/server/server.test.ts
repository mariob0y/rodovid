/**
 * Обидва сервери – dev (vite.config.ts) і робочий (server.ts) – на вигаданій родині у тимчасовій папці:
 * хто що може зробити через HTTP, незалежно від того, які кнопки показує сторінка.
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer, get, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSiteServer } from '../../server'
import { readMetrics } from '../metrics'
import { hashPassword, writeUsers } from './auth'
import { byteRange } from './family'

const site = fileURLToPath(new URL('../../', import.meta.url))

/** Тимчасова папка даних: вигадана родина й три акаунти. */
async function dataDir() {
  const dir = await mkdtemp(join(tmpdir(), 'rodovid-server-'))
  await mkdir(join(dir, 'media'))
  await copyFile(join(site, 'public', 'family-demo.ged'), join(dir, 'family.ged'))
  await writeUsers(join(dir, 'users.json'), [
    { name: 'admin', role: 'admin', hash: await hashPassword('admin-test-pass') },
    { name: 'user', role: 'user', hash: await hashPassword('user-test-pass') },
    { name: 'full', role: 'full', hash: await hashPassword('full-test-pass'), focus: 'I3' },
  ])
  return dir
}

/** Найменший JPEG потрібного розміру: лише заголовок, який перевіряє сервер. */
const tinyJpeg = (w: number, h: number) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xd9])

const listen = async (server: Server) => {
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

interface Running { base: string; dir: string; close: () => Promise<void> }

const login = async (base: string, name: string, password: string, headers: Record<string, string> = {}) =>
  fetch(base + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'login', ...headers },
    body: JSON.stringify({ name, password }),
  })

/** Ті самі перевірки доступу для будь-якого з двох серверів. */
function accessSuite(title: string, start: () => Promise<Running>) {
  describe(title, () => {
    let run: Running
    const cookies: Record<string, string> = {}
    beforeAll(async () => {
      run = await start()
      for (const [name, password] of [['admin', 'admin-test-pass'], ['user', 'user-test-pass'], ['full', 'full-test-pass']]) {
        const r = await login(run.base, name, password)
        expect(r.status).toBe(200)
        cookies[name] = r.headers.get('set-cookie')!.split(';')[0]
      }
    }, 30_000)
    afterAll(async () => {
      await run?.close()
      if (run) await rm(run.dir, { recursive: true, force: true })
    })
    const call = (method: string, path: string, who?: 'admin' | 'user' | 'full', init: RequestInit = {}) =>
      fetch(run.base + path, {
        ...init, method,
        headers: { ...(who ? { Cookie: cookies[who] } : {}), ...(init.headers as Record<string, string>) },
      })

    it('tells the page who is in the centre for this account, and never the password hash', async () => {
      const me = async (who: 'user' | 'full') => (await (await call('GET', '/auth/me', who)).json()).account
      expect(await me('full')).toEqual({ name: 'full', role: 'full', focus: 'I3' })
      expect(await me('user')).toEqual({ name: 'user', role: 'user' })
      expect((await (await login(run.base, 'full', 'full-test-pass')).json()).account).toEqual(await me('full'))
    })

    it('shows accounts and sessions only to the admin, without password hashes and tokens', async () => {
      expect((await call('GET', '/auth/sessions')).status).toBe(401)
      for (const who of ['user', 'full'] as const) {
        for (const path of ['/auth/sessions', '/auth/sessions?x=1']) {
          const r = await call('GET', path, who)
          expect(r.status, `${path} (${who})`).toBe(403)
          expect(await r.json()).not.toHaveProperty('users')
        }
      }
      await call('GET', '/auth/me', 'user', { headers: { 'User-Agent': 'Test phone', 'X-Rodovid-Zone': 'Europe/Kyiv' } })
      const text = await (await call('GET', '/auth/sessions', 'admin')).text()
      expect(text).not.toMatch(/scrypt|hash|stamp/)
      for (const cookie of Object.values(cookies)) expect(text).not.toContain(cookie.split('=')[1])
      const { users } = JSON.parse(text) as { users: { name: string; sessions: Record<string, unknown>[] }[] }
      expect(users.map(u => u.name)).toEqual(['admin', 'user', 'full'])
      expect(users[0].sessions.filter(s => s.current)).toHaveLength(1)
      expect(users[1].sessions[0]).toMatchObject({ agent: 'Test phone', zone: 'Europe/Kyiv', ip: '127.0.0.1' })
      expect(Date.now() - (users[1].sessions[0].seen as number)).toBeLessThan(60_000)
    })

    it('shows the family only after signing in', async () => {
      expect((await call('GET', '/family.ged')).status).toBe(401)
      expect((await call('GET', '/family.ged', 'user')).status).toBe(200)
      expect((await call('GET', '/family.ged', 'admin')).status).toBe(200)
      expect((await call('GET', '/media/I1.jpg')).status).toBe(401)
    })

    it('refuses every change from a user and from nobody, also on addresses that do not exist yet', async () => {
      const dates = { headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'dates' }, body: '{"BIRT":""}' }
      const before = await readFile(join(run.dir, 'family.ged'), 'utf8')
      for (const [method, path] of [
        ['PUT', '/local/dates/I1'], ['PUT', '/local/photo/I1'], ['PUT', '/local/metrics/I1'], ['POST', '/local/dates/I1'],
        ['DELETE', '/family.ged'], ['PATCH', '/local/new-feature'], ['POST', '/anything'], ['PUT', '/media/I1.jpg'],
      ]) {
        expect((await call(method, path, 'user', dates)).status, `${method} ${path} (user)`).toBe(403)
        expect((await call(method, path, 'full', dates)).status, `${method} ${path} (full)`).toBe(403)
        expect((await call(method, path, undefined, dates)).status, `${method} ${path} (nobody)`).toBe(401)
      }
      expect(await readFile(join(run.dir, 'family.ged'), 'utf8')).toBe(before)
    })

    it('shows a private line, its photos and documents only to the admin and to a full account', async () => {
      const file = join(run.dir, 'family.ged')
      const before = await readFile(file, 'utf8')
      await writeFile(file, before
        .replace(/0 @I20@ INDI\r?\n/, '$&1 RESN privacy\n1 FAMC @F90@\n1 OBJE\n2 FILE I20.jpg\n')
        .replace('0 TRLR', `0 @I90@ INDI
1 NAME Гнат /Закритий/
1 OBJE
2 FILE I90.jpg
1 FAMS @F90@
1 SOUR @S90@
0 @F90@ FAM
1 HUSB @I90@
1 CHIL @I20@
0 @S90@ SOUR
1 TITL Закрита книга
1 OBJE
2 FILE docs/closed.pdf
0 TRLR`))
      await mkdir(join(run.dir, 'media', 'docs'), { recursive: true })
      for (const name of ['I20.jpg', 'I90.jpg', 'stray.jpg', 'docs/closed.pdf']) await writeFile(join(run.dir, 'media', name), 'x')
      for (const who of ['admin', 'full'] as const) {
        expect(await (await call('GET', '/family.ged', who)).text()).toContain('Гнат /Закритий/')
        for (const path of ['/media/I20.jpg', '/media/I90.jpg', '/media/docs/closed.pdf']) {
          expect((await call('GET', path, who)).status, `${path} (${who})`).toBe(200)
        }
      }
      const open = await (await call('GET', '/family.ged', 'user')).text()
      expect(open).toContain('0 @I20@ INDI')
      expect(open).not.toMatch(/Закрит|I90|F90|S90|RESN/)
      expect((await call('GET', '/media/I20.jpg', 'user')).status).toBe(200)
      for (const path of [
        '/media/I90.jpg', '/media/i90.JPG', '/media/docs/../I90.jpg', '/media/docs%2F..%2FI90.jpg', '/media//I90.jpg', '/media/docs/closed.pdf',
        '/media/docs%5Cclosed.pdf', '/media/stray.jpg', '/media/I90.jpg?v=1',
      ]) {
        expect((await call('GET', path, 'user')).status, path).toBe(404)
        expect((await call('HEAD', path, 'user')).status, path).toBe(404)
      }
      expect((await call('GET', '/family.ged')).status).toBe(401)
      expect((await call('GET', '/media/I90.jpg')).status).toBe(401)
      // Позначку знято – файл змінився, і користувач знову бачить усе.
      await writeFile(file, before)
      expect(await (await call('GET', '/family.ged', 'user')).text()).toBe(before)
    })

    it('lets the admin change dates', async () => {
      const r = await call('PUT', '/local/dates/I1', 'admin', {
        headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'dates' }, body: '{}',
      })
      expect(r.status).toBe(200)
    })

    it('lets only the admin add, change and remove a parish register record', async () => {
      const file = join(run.dir, 'family.ged')
      const before = await readFile(file, 'utf8')
      const put = (body: unknown, who: 'admin' | 'user' = 'admin', kind = 'metrics', id = 'I1') => call('PUT', '/local/metrics/' + id, who, {
        headers: { 'Content-Type': 'application/json', 'X-Rodovid': kind }, body: JSON.stringify(body),
      })
      const fresh = { kind: 'birth', ref: 'Вигаданий архів,\n0 TRLR', url: 'https://example.org/1', image: '' }
      const scan = Buffer.from(tinyJpeg(1200, 300)).toString('base64')
      expect((await put({ was: null, next: fresh, scan }, 'user')).status).toBe(403)
      expect((await put({ was: null, next: fresh, scan }, 'admin', 'dates')).status).toBe(403)
      for (const [next, picture] of [
        [{ ...fresh, url: 'javascript:alert(1)' }, scan], [{ ...fresh, url: '' }, null], [{ ...fresh, image: 'I2.jpg' }, null],
        [fresh, Buffer.from('not a picture').toString('base64')], [fresh, Buffer.from(tinyJpeg(9000, 300)).toString('base64')],
      ]) expect((await put({ was: null, next, scan: picture })).status).toBe(422)
      expect((await put({ was: null, next: { ...fresh, kind: 'toString' } })).status).toBe(400)
      expect((await put({ was: null, next: null })).status).toBe(400)
      expect((await put({ was: null, next: fresh, scan }, 'admin', 'metrics', 'I999')).status).toBe(404)
      expect(await readFile(file, 'utf8')).toBe(before)

      expect((await put({ was: null, next: fresh, scan })).status).toBe(200)
      const [saved] = readMetrics(await readFile(file, 'utf8')).get('I1')!
      expect(saved).toMatchObject({ kind: 'birth', ref: 'Вигаданий архів, 0 TRLR', url: 'https://example.org/1' })
      expect(saved.image).toMatch(/^metrics\/I1-\d{8}-\d{6}\.jpg$/)
      expect((await call('GET', '/media/' + saved.image)).status).toBe(401)
      expect((await call('GET', '/media/' + saved.image, 'user')).headers.get('content-type')).toBe('image/jpeg')

      // Новий скріншот у ту саму секунду не затирає старого; старий переїздить у копію.
      expect((await put({ was: saved, next: saved, scan })).status).toBe(200)
      const [changed] = readMetrics(await readFile(file, 'utf8')).get('I1')!
      expect(changed.image).not.toBe(saved.image)
      expect((await call('GET', '/media/' + saved.image, 'admin')).status).toBe(404)
      expect((await readFile(join(run.dir, 'backup', 'media', saved.image))).length).toBeGreaterThan(0)
      expect((await put({ was: saved, next: null })).status).toBe(409)
      expect((await put({ was: changed, next: null })).status).toBe(200)
      expect(await readFile(file, 'utf8')).toBe(before)
    })

    it('serves PDF documents only after signing in, in parts when asked', async () => {
      const bytes = new TextEncoder().encode('%PDF-1.4 вигадана справа %%EOF')
      await mkdir(join(run.dir, 'media', 'docs'), { recursive: true })
      await writeFile(join(run.dir, 'media', 'docs', 'Справа 1.pdf'), bytes)
      await writeFile(join(run.dir, 'media', 'docs', 'notes.txt'), 'не документ')
      const path = '/media/docs/' + encodeURIComponent('Справа 1.pdf')
      expect((await call('GET', path)).status).toBe(401)
      expect((await call('PUT', path, 'user', { body: 'x' })).status).toBe(403)
      expect((await call('GET', '/media/docs/notes.txt', 'user')).status).toBe(404)
      expect((await call('GET', '/media/docs/none.pdf', 'user')).status).toBe(404)

      const whole = await call('GET', path, 'user')
      expect(whole.status).toBe(200)
      expect(whole.headers.get('content-type')).toBe('application/pdf')
      expect(whole.headers.get('accept-ranges')).toBe('bytes')
      expect(whole.headers.get('content-disposition')).toBe(`inline; filename*=UTF-8''${encodeURIComponent('Справа 1.pdf')}`)
      expect(new Uint8Array(await whole.arrayBuffer())).toEqual(bytes)

      const part = await call('GET', path, 'user', { headers: { Range: 'bytes=1-3' } })
      expect(part.status).toBe(206)
      expect(part.headers.get('content-range')).toBe(`bytes 1-3/${bytes.length}`)
      expect(new TextDecoder().decode(await part.arrayBuffer())).toBe('PDF')
      const tail = await call('GET', path, 'admin', { headers: { Range: 'bytes=-5' } })
      expect(new TextDecoder().decode(await tail.arrayBuffer())).toBe('%%EOF')
      const beyond = await call('GET', path, 'user', { headers: { Range: `bytes=${bytes.length}-` } })
      expect(beyond.status).toBe(416)
      expect(beyond.headers.get('content-range')).toBe(`bytes */${bytes.length}`)
      const head = await call('HEAD', path, 'user')
      expect(head.status).toBe(200)
      expect(head.headers.get('content-length')).toBe(String(bytes.length))
    })

    it('does not crash on a malformed address', async () => {
      expect((await call('GET', '/media/%E0%A4%A', 'user')).status).toBe(404)
      expect((await call('GET', '/family.ged', 'user')).status).toBe(200)
    })
  })
}

accessSuite('dev server access', async () => {
  const dir = await dataDir()
  process.env.RODOVID_DATA = dir
  const vite = await createServer({
    root: site, configFile: join(site, 'vite.config.ts'), logLevel: 'silent',
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] },
  })
  delete process.env.RODOVID_DATA
  const http = createHttpServer(vite.middlewares)
  const base = await listen(http)
  return { base, dir, close: async () => { await new Promise(ok => http.close(ok)); await vite.close() } }
})

/** Маленька «збірка» замість npm run build: сторінка, файл з assets/ і демородина. */
async function fakeDist() {
  const dist = await mkdtemp(join(tmpdir(), 'rodovid-dist-'))
  await mkdir(join(dist, 'assets'))
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Родовід</title>')
  await writeFile(join(dist, 'assets', 'index-abc123.js'), 'console.log(1)')
  await writeFile(join(dist, 'assets', 'pdf.worker.min-abc123.mjs'), 'self.x = 1')
  await writeFile(join(dist, 'sw.js'), 'self.x = 1')
  await writeFile(join(dist, 'manifest.webmanifest'), '{"name":"Родовід"}')
  await writeFile(join(dist, '.secret'), 'hidden')
  return dist
}

async function startProd(trustProxy: boolean, clientIpHeader?: string): Promise<Running & { dist: string }> {
  const dir = await dataDir()
  const dist = await fakeDist()
  const server = createSiteServer({ dataDir: dir, distDir: dist, trustProxy, clientIpHeader })
  const base = await listen(server)
  return {
    base, dir, dist,
    close: async () => { await new Promise(ok => server.close(ok)); await rm(dist, { recursive: true, force: true }) },
  }
}

accessSuite('production server access', () => startProd(false))

describe('production server', () => {
  let run: Awaited<ReturnType<typeof startProd>>
  beforeAll(async () => { run = await startProd(false) }, 30_000)
  afterAll(async () => {
    await run?.close()
    if (run) await rm(run.dir, { recursive: true, force: true })
  })

  it('serves the built site with long caching only for hashed assets', async () => {
    const page = await fetch(run.base + '/')
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(page.headers.get('cache-control')).toBe('no-cache')
    expect(await page.text()).toContain('Родовід')
    const js = await fetch(run.base + '/assets/index-abc123.js')
    expect(js.headers.get('content-type')).toContain('text/javascript')
    expect(js.headers.get('cache-control')).toContain('immutable')
    // Робочий потік переглядача PDF – модуль .mjs: з іншим типом браузер його не запустить.
    const worker = await fetch(run.base + '/assets/pdf.worker.min-abc123.mjs')
    expect(worker.headers.get('content-type')).toContain('text/javascript')
    expect((await fetch(run.base + '/some/page')).status).toBe(200) // адреса без розширення – сторінка сайту
    expect((await fetch(run.base + '/missing.js')).status).toBe(404)
  })

  it('serves the service worker and the manifest so that the site can be installed and updated', async () => {
    // Service worker не з assets/: браузер мусить щоразу бачити нову версію, інакше оновлення сайту не дійде до телефонів.
    const sw = await fetch(run.base + '/sw.js')
    expect(sw.status).toBe(200)
    expect(sw.headers.get('content-type')).toContain('text/javascript')
    expect(sw.headers.get('cache-control')).toBe('no-cache')
    const manifest = await fetch(run.base + '/manifest.webmanifest')
    expect(manifest.headers.get('content-type')).toBe('application/manifest+json')
    // CSP пропускає власний service worker і маніфест (worker-src і manifest-src беруться з default-src/script-src 'self').
    const csp = sw.headers.get('content-security-policy') ?? ''
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self'")
    expect(csp).not.toMatch(/worker-src|manifest-src/)
  })

  it('sends security headers', async () => {
    const r = await fetch(run.base + '/')
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(r.headers.get('x-frame-options')).toBe('DENY')
    expect(r.headers.get('x-content-type-options')).toBe('nosniff')
    expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect((await fetch(run.base + '/family.ged')).headers.get('x-frame-options')).toBe('DENY')
  })

  it('never serves files outside the build, hidden files or the data folder', async () => {
    for (const path of ['/.secret', '/assets/.secret', '/%2e%2e/family.ged', '/..%2Ffamily.ged', '/assets/..%2F..%2Fusers.json', '/users.json', '/sessions.json', '/media/../users.json']) {
      const r = await fetch(run.base + path)
      const text = await r.text()
      // Відмова (404, 401 без входу) або звичайна сторінка сайту – але ніколи вміст прихованого файлу чи даних.
      expect(r.status !== 200 || text.includes('<title>Родовід</title>'), path).toBe(true)
      for (const secret of ['hidden', '0 HEAD', '"hash"', 'scrypt']) expect(text, path).not.toContain(secret)
    }
  })

  it('refuses raw ../ paths that a browser would never send', async () => {
    // fetch сам прибирає ../ з адреси, тому шлемо як є через node:http.
    const raw = (path: string) => new Promise<{ status: number; text: string }>((ok, fail) => {
      get(run.base + '/', { path }, res => {
        let text = ''
        res.setEncoding('utf8').on('data', c => { text += c }).on('end', () => ok({ status: res.statusCode!, text }))
      }).on('error', fail)
    })
    for (const path of ['/../users.json', '/assets/../../users.json', '/../family.ged', '/..\\users.json', '/media/../users.json']) {
      const { status, text } = await raw(path)
      expect(status !== 200 || text.includes('<title>Родовід</title>'), path).toBe(true)
      expect(text, path).not.toContain('"hash"')
      expect(text, path).not.toContain('0 HEAD')
    }
  })

  it('ignores proxy headers unless told to trust them', async () => {
    const r = await login(run.base, 'user', 'user-test-pass', { 'X-Forwarded-Proto': 'https' })
    expect(r.headers.get('set-cookie')).not.toContain('Secure')
  })
})

describe('production server behind a proxy', () => {
  let run: Awaited<ReturnType<typeof startProd>>
  beforeAll(async () => { run = await startProd(true) }, 30_000)
  afterAll(async () => {
    await run?.close()
    if (run) await rm(run.dir, { recursive: true, force: true })
  })

  it('marks the session cookie Secure when the proxy says HTTPS', async () => {
    const r = await login(run.base, 'user', 'user-test-pass', { 'X-Forwarded-Proto': 'https' })
    expect(r.status).toBe(200)
    expect(r.headers.get('set-cookie')).toContain('Secure')
  })

  it('limits attempts per visitor address from X-Forwarded-For, not per proxy', async () => {
    // 20 невдалих спроб з однієї адреси (різні імена, щоб не спрацювало обмеження на ім'я).
    const from = (ip: string) => ({ 'X-Forwarded-For': `203.0.113.9, ${ip}` })
    for (let i = 0; i < 20; i++) expect((await login(run.base, `nobody${i}`, 'wrong', from('198.51.100.1'))).status).toBe(401)
    expect((await login(run.base, 'user', 'user-test-pass', from('198.51.100.1'))).status).toBe(429)
    // Інший родич (інша адреса) за тим самим проксі входить спокійно.
    expect((await login(run.base, 'user', 'user-test-pass', from('198.51.100.2'))).status).toBe(200)
  }, 60_000)
})

describe('production server on Fly.io', () => {
  let run: Awaited<ReturnType<typeof startProd>>
  beforeAll(async () => { run = await startProd(true, 'Fly-Client-IP') }, 30_000)
  afterAll(async () => {
    await run?.close()
    if (run) await rm(run.dir, { recursive: true, force: true })
  })

  it('limits attempts per Fly-Client-IP, whatever X-Forwarded-For says', async () => {
    const from = (ip: string) => ({ 'Fly-Client-IP': ip, 'X-Forwarded-For': `10.0.0.${Math.floor(Math.random() * 200)}` })
    for (let i = 0; i < 20; i++) expect((await login(run.base, `nobody${i}`, 'wrong', from('198.51.100.7'))).status).toBe(401)
    expect((await login(run.base, 'user', 'user-test-pass', from('198.51.100.7'))).status).toBe(429)
    expect((await login(run.base, 'user', 'user-test-pass', from('198.51.100.8'))).status).toBe(200)
  }, 60_000)
})

describe('byteRange', () => {
  it('reads the single byte ranges a PDF viewer asks for', () => {
    expect(byteRange(undefined, 100)).toBeNull()
    expect(byteRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 })
    expect(byteRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 })
    expect(byteRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 })
    expect(byteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(byteRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 })
    expect(byteRange('bytes=0-9,20-29', 100)).toBeNull()
    expect(byteRange('items=0-9', 100)).toBeNull()
    expect(byteRange('bytes=100-', 100)).toBe('bad')
    expect(byteRange('bytes=9-5', 100)).toBe('bad')
    expect(byteRange('bytes=-', 100)).toBe('bad')
  })
})
