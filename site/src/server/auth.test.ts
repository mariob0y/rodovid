import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  clearCookie, findUser, hashPassword, nameProblem, parseUsers, passwordProblem, readCookie, readUsers,
  serializeUsers, sessionCookie, Sessions, Throttle, verifyPassword, writeAccess, writeUsers, type User,
} from './auth'

const dirs: string[] = []
const tempDir = async () => { const d = await mkdtemp(join(tmpdir(), 'rodovid-auth-')); dirs.push(d); return d }
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }) })

describe('passwords', () => {
  it('verifies the right password only', async () => {
    const hash = await hashPassword('довга фраза з пробілами')
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/)
    expect(hash).not.toContain('довга')
    expect(await verifyPassword('довга фраза з пробілами', hash)).toBe(true)
    expect(await verifyPassword('довга фраза з пробілам', hash)).toBe(false)
    expect(await verifyPassword('', hash)).toBe(false)
  })

  it('salts each hash', async () => {
    expect(await hashPassword('однаковий пароль')).not.toBe(await hashPassword('однаковий пароль'))
  })

  it('rejects malformed hashes', async () => {
    expect(await verifyPassword('x', 'plain-text')).toBe(false)
    expect(await verifyPassword('x', 'scrypt$1$1$1$$')).toBe(false)
  })

  it('wants at least 8 characters', () => {
    expect(passwordProblem('1234567')).toBeTruthy()
    expect(passwordProblem('12345678')).toBeUndefined()
  })
})

describe('users', () => {
  const users: User[] = [
    { name: 'Андрій', role: 'admin', hash: 'scrypt$a' },
    { name: 'Оля', role: 'user', hash: 'scrypt$b' },
  ]

  it('finds users ignoring case and spaces', () => {
    expect(findUser(users, '  оля ')?.role).toBe('user')
    expect(findUser(users, 'АНДРІЙ')?.role).toBe('admin')
    expect(findUser(users, 'Олег')).toBeUndefined()
  })

  it('round-trips and validates users.json', () => {
    expect(parseUsers(serializeUsers(users))).toEqual(users)
    expect(() => parseUsers('{"users":[{"name":"Оля","role":"owner","hash":"scrypt$x"}]}')).toThrow(/роль/)
    expect(() => parseUsers('{"users":[{"name":"Оля","role":"user"}]}')).toThrow(/гешу/)
    expect(() => parseUsers('{}')).toThrow()
  })

  it('keeps the centre person and ignores a bad one instead of locking everybody out', () => {
    const olia: User = { ...users[1], focus: 'I7' }
    expect(parseUsers(serializeUsers([olia]))).toEqual([olia])
    expect(parseUsers('{"users":[{"name":"Оля","role":"user","hash":"scrypt$b","focus":"<b>"}]}')).toEqual([users[1]])
  })

  it('checks login names', () => {
    expect(nameProblem('Марія-Олена')).toBeUndefined()
    expect(nameProblem("Мар'яна")).toBeUndefined()
    expect(nameProblem(' ')).toBeTruthy()
    expect(nameProblem('<script>')).toBeTruthy()
  })

  it('reads a missing file as no users', async () => {
    const d = await tempDir()
    expect(await readUsers(join(d, 'users.json'))).toEqual([])
    await writeUsers(join(d, 'users.json'), users)
    expect(await readUsers(join(d, 'users.json'))).toEqual(users)
  })
})

describe('Sessions', () => {
  const olia: User = { name: 'Оля', role: 'user', hash: 'scrypt$old' }

  it('knows who is signed in until logout', async () => {
    const s = new Sessions()
    const token = await s.create(olia)
    expect(s.account(token, [olia])).toEqual({ name: 'Оля', role: 'user' })
    expect(s.account(token, [{ ...olia, focus: 'I7' }])).toEqual({ name: 'Оля', role: 'user', focus: 'I7' })
    expect(s.account('інший', [olia])).toBeNull()
    expect(s.account(undefined, [olia])).toBeNull()
    await s.remove(token)
    expect(s.account(token, [olia])).toBeNull()
  })

  it('follows role changes and ends on password change or removal', async () => {
    const s = new Sessions()
    const token = await s.create(olia)
    expect(s.account(token, [{ ...olia, role: 'admin' }])?.role).toBe('admin')
    expect(s.account(token, [{ ...olia, hash: 'scrypt$new' }])).toBeNull()
    expect(s.account(token, [])).toBeNull()
  })

  it('expires after 30 days', async () => {
    let now = 0
    const s = new Sessions(undefined, () => now)
    const token = await s.create(olia)
    now = 29 * 864e5
    expect(s.account(token, [olia])).not.toBeNull()
    now = 31 * 864e5
    expect(s.account(token, [olia])).toBeNull()
  })

  it('survives a restart without storing the token itself', async () => {
    const file = join(await tempDir(), 'sessions.json')
    const token = await new Sessions(file).create(olia)
    expect(await readFile(file, 'utf8')).not.toContain(token)
    const again = new Sessions(file)
    await again.load()
    expect(again.account(token, [olia])?.name).toBe('Оля')
  })

  it('lists live sessions of every account with the last visit, and no tokens or hashes', async () => {
    let now = 1000
    const s = new Sessions(undefined, () => now)
    const petro: User = { name: 'Петро', role: 'admin', hash: 'scrypt$p' }
    const phone = await s.create(olia)
    now = 2000
    const laptop = await s.create(olia)
    now = 5000
    await s.touch(phone, { ip: '198.51.100.1', agent: 'Phone', zone: 'Europe/Kyiv' })
    await s.touch('чужий', { ip: '198.51.100.9' })
    const list = s.overview([olia, petro], laptop)
    expect(list).toEqual([
      { name: 'Оля', role: 'user', sessions: [
        { created: 1000, seen: 5000, ip: '198.51.100.1', agent: 'Phone', zone: 'Europe/Kyiv' },
        { created: 2000, current: true },
      ] },
      { name: 'Петро', role: 'admin', sessions: [] },
    ])
    expect(JSON.stringify(list)).not.toMatch(/scrypt|stamp/)
    // Пароль змінено або строк минув – сеанс уже не чинний.
    expect(s.overview([{ ...olia, hash: 'scrypt$new' }])[0].sessions).toEqual([])
    now += 31 * 864e5
    expect(s.overview([olia])[0].sessions).toEqual([])
  })

  it('keeps the last visit after a restart, writing at most once a minute, and does not prolong the session', async () => {
    const file = join(await tempDir(), 'sessions.json')
    let now = 1e6
    const s = new Sessions(file, () => now)
    const token = await s.create(olia)
    const onDisk = async () => Object.values(JSON.parse(await readFile(file, 'utf8')) as Record<string, { seen: number; expires: number }>)[0]
    const { expires } = await onDisk()
    await s.touch(token, { ip: 'a' })
    now += 30_000
    await s.touch(token, { ip: 'a' })
    expect((await onDisk()).seen).toBe(1e6)
    expect(s.overview([olia])[0].sessions[0].seen).toBe(now)
    await s.touch(token, { ip: 'b' }) // інша адреса – пишемо одразу
    expect((await onDisk()).seen).toBe(now)
    now += 61_000
    await s.touch(token, { ip: 'b' })
    expect(await onDisk()).toMatchObject({ seen: now, expires })
  })

  it('ignores a strange time zone and cuts an endless browser name', async () => {
    const s = new Sessions()
    const token = await s.create(olia)
    await s.touch(token, { zone: '<b>Kyiv</b>', agent: 'x'.repeat(5000) })
    const [info] = s.overview([olia])[0].sessions
    expect(info.zone).toBeUndefined()
    expect(info.agent).toHaveLength(400)
  })
})

describe('Throttle', () => {
  it('pauses after 5 failures and forgets after the window', () => {
    let now = 0
    const t = new Throttle(5, 1000, () => now)
    for (let i = 0; i < 4; i++) t.fail('ip')
    expect(t.wait('ip')).toBe(0)
    t.fail('ip')
    expect(t.wait('ip')).toBe(1000)
    expect(t.wait('other')).toBe(0)
    now = 1001
    expect(t.wait('ip')).toBe(0)
  })

  it('resets after a successful login', () => {
    const t = new Throttle(2, 1000)
    t.fail('name'); t.fail('name')
    expect(t.wait('name')).toBeGreaterThan(0)
    t.reset('name')
    expect(t.wait('name')).toBe(0)
  })
})

describe('cookies', () => {
  it('reads our cookie among others', () => {
    expect(readCookie('a=1; rodovid_session=abc; b=2')).toBe('abc')
    expect(readCookie('rodovid_session=')).toBeUndefined()
    expect(readCookie(undefined)).toBeUndefined()
  })

  it('is HttpOnly and SameSite=Strict', () => {
    expect(sessionCookie('t', false)).toMatch(/HttpOnly; SameSite=Strict; Max-Age=2592000$/)
    expect(sessionCookie('t', true)).toMatch(/; Secure$/)
    expect(clearCookie(false)).toContain('Max-Age=0')
  })
})

describe('writeAccess (any change is admin-only)', () => {
  const admin = async () => ({ name: 'Андрій', role: 'admin' as const })
  const user = async () => ({ name: 'Оля', role: 'user' as const })
  const nobody = async () => null

  it('lets everyone read', async () => {
    for (const m of ['GET', 'HEAD', 'OPTIONS', 'get']) expect(await writeAccess(m, '/family.ged', nobody)).toBe('allow')
  })

  it('lets anyone sign in and out, by the exact path only', async () => {
    expect(await writeAccess('POST', '/auth/login', nobody)).toBe('allow')
    expect(await writeAccess('POST', '/auth/logout?x=1', nobody)).toBe('allow')
    expect(await writeAccess('POST', '/auth/login/', nobody)).toBe(401)
    expect(await writeAccess('PUT', '/auth/login', nobody)).toBe(401)
  })

  it('blocks every other change for users and anonymous visitors, even on unknown paths', async () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE', 'PROPFIND', '', undefined]) {
      for (const path of ['/local/dates/I1', '/local/photo/I1', '/local/new-feature', '/anything', '//auth/login']) {
        expect(await writeAccess(m, path, user)).toBe(403)
        expect(await writeAccess(m, path, nobody)).toBe(401)
      }
    }
  })

  it('lets the admin change things', async () => {
    expect(await writeAccess('PUT', '/local/dates/I1', admin)).toBe('allow')
    expect(await writeAccess('DELETE', '/local/new-feature', admin)).toBe('allow')
  })

  it('treats a broken account lookup as not signed in', async () => {
    expect(await writeAccess('PUT', '/local/dates/I1', () => Promise.reject(new Error('bad users.json')))).toBe(401)
  })
})
