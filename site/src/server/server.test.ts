/**
 * Справжній dev-сервер (vite.config.ts) на вигаданій родині у тимчасовій папці:
 * хто що може зробити через HTTP, незалежно від того, які кнопки показує сторінка.
 */
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashPassword, writeUsers } from './auth'

const site = fileURLToPath(new URL('../../', import.meta.url))
let dir: string, vite: ViteDevServer, http: Server, base: string
const cookies: Record<string, string> = {}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rodovid-server-'))
  await mkdir(join(dir, 'media'))
  await copyFile(join(site, 'public', 'family-demo.ged'), join(dir, 'family.ged'))
  await writeUsers(join(dir, 'users.json'), [
    { name: 'admin', role: 'admin', hash: await hashPassword('admin-test-pass') },
    { name: 'user', role: 'user', hash: await hashPassword('user-test-pass') },
  ])
  process.env.RODOVID_DATA = dir
  vite = await createServer({
    root: site, configFile: join(site, 'vite.config.ts'), logLevel: 'silent',
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] },
  })
  http = createHttpServer(vite.middlewares)
  await new Promise<void>(ok => http.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
  for (const [name, password] of [['admin', 'admin-test-pass'], ['user', 'user-test-pass']]) {
    const r = await fetch(base + '/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'login' },
      body: JSON.stringify({ name, password }),
    })
    expect(r.status).toBe(200)
    cookies[name] = r.headers.get('set-cookie')!.split(';')[0]
  }
}, 30_000)

afterAll(async () => {
  await new Promise(ok => http?.close(ok))
  await vite?.close()
  delete process.env.RODOVID_DATA
  if (dir) await rm(dir, { recursive: true, force: true })
})

const call = (method: string, path: string, who?: 'admin' | 'user', init: RequestInit = {}) =>
  fetch(base + path, {
    ...init, method,
    headers: { ...(who ? { Cookie: cookies[who] } : {}), ...(init.headers as Record<string, string>) },
  })

describe('dev server access', () => {
  it('shows the family only after signing in', async () => {
    expect((await call('GET', '/family.ged')).status).toBe(401)
    expect((await call('GET', '/family.ged', 'user')).status).toBe(200)
    expect((await call('GET', '/family.ged', 'admin')).status).toBe(200)
  })

  it('refuses every change from a user and from nobody, also on addresses that do not exist yet', async () => {
    const dates = { headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'dates' }, body: '{"BIRT":""}' }
    const before = await readFile(join(dir, 'family.ged'), 'utf8')
    for (const [method, path] of [
      ['PUT', '/local/dates/I1'], ['PUT', '/local/photo/I1'], ['POST', '/local/dates/I1'],
      ['DELETE', '/family.ged'], ['PATCH', '/local/new-feature'], ['POST', '/anything'], ['PUT', '/media/I1.jpg'],
    ]) {
      expect((await call(method, path, 'user', dates)).status, `${method} ${path} (user)`).toBe(403)
      expect((await call(method, path, undefined, dates)).status, `${method} ${path} (nobody)`).toBe(401)
    }
    expect(await readFile(join(dir, 'family.ged'), 'utf8')).toBe(before)
  })

  it('lets the admin change dates', async () => {
    const r = await call('PUT', '/local/dates/I1', 'admin', {
      headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'dates' }, body: '{}',
    })
    expect(r.status).toBe(200)
  })
})
