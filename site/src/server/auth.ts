/**
 * Вхід на сайт: акаунти, паролі, сеанси. Лише для сервера (Node), у браузер не потрапляє.
 *
 * data/users.json – акаунти: ім'я, роль (admin – змінює родовід, user – лише дивиться й експортує,
 * full – те саме, що user, але бачить і закриту лінію, privacy.ts)
 * і пароль у вигляді гешу scrypt (сам пароль ніде не зберігається). Додає й змінює їх
 * `npm run user` (scripts/user.ts).
 * data/sessions.json – хто зараз увійшов: геш токена з cookie, ім'я і строк. Самого токена
 * на диску немає, тож копія файлу не дає увійти. Там же – з якого пристрою й адреси востаннє заходили
 * (лише останнє, без історії; зникає разом із сеансом). Бачить це тільки адмін: GET /auth/sessions. Перезапуск сервера сеанси не скидає.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export const ROLES = ['admin', 'user', 'full'] as const
export type Role = typeof ROLES[number]
export const isRole = (v: unknown): v is Role => ROLES.includes(v as Role)
/** Хто бачить закриті лінії (privacy.ts). Нова роль їх не бачить, поки її не додано сюди. */
export const seesPrivateLines = (role: Role) => role === 'admin' || role === 'full'
/** focus – ID людини, яка в цього акаунта в центрі дерева після відкриття; немає – як у всіх. */
export type User = { name: string; role: Role; hash: string; focus?: string }
/** Хто увійшов: це бачить сторінка. */
export type Account = { name: string; role: Role; focus?: string }
export const accountOf = ({ name, role, focus }: User): Account => ({ name, role, ...(focus && { focus }) })
export const isPersonId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v)

// ── Паролі ──

/** Параметри scrypt: ~50 мс на перевірку – непомітно для людини, дорого для перебору. */
const N = 2 ** 15, R = 8, P = 1, KEY_LEN = 32
const MAX_MEM = 64 * 1024 * 1024

function derive(password: string, salt: Buffer, n: number, r: number, p: number, len: number): Promise<Buffer> {
  return new Promise((ok, fail) =>
    scrypt(password.normalize('NFC'), salt, len, { N: n, r, p, maxmem: MAX_MEM }, (e, key) => (e ? fail(e) : ok(key))))
}

/** Геш пароля для users.json: scrypt$N$r$p$сіль$ключ (base64url). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, N, R, P, KEY_LEN)
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split('$')
  if (kind !== 'scrypt' || !salt || !key) return false
  const expected = Buffer.from(key, 'base64url')
  const got = await derive(password, Buffer.from(salt, 'base64url'), Number(n), Number(r), Number(p), expected.length)
  return got.length === expected.length && timingSafeEqual(got, expected)
}

/** Пароль: щонайменше 8 знаків (довгу фразу запам'ятати легше, ніж складний набір знаків). */
export const MIN_PASSWORD = 8
export function passwordProblem(password: string): string | undefined {
  if (password.length < MIN_PASSWORD) return `Пароль має бути щонайменше з ${MIN_PASSWORD} знаків.`
  if (password.length > 200) return 'Пароль задовгий.'
  return undefined
}

// ── Акаунти ──

/** Імена порівнюємо без різниці у великих літерах і пробілах довкола: «Оля» = «оля ». */
export const nameKey = (name: string) => name.normalize('NFC').trim().toLocaleLowerCase('uk')

/** Ім'я для входу: літери, цифри, пробіл, дефіс, апостроф, крапка; до 40 знаків. */
export function nameProblem(name: string): string | undefined {
  const n = name.normalize('NFC').trim()
  if (!n) return 'Ім\'я не може бути порожнім.'
  if (n.length > 40) return 'Ім\'я задовге (до 40 знаків).'
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .'’ʼ-]*$/u.test(n)) return 'В імені можуть бути лише літери, цифри, пробіл, дефіс, апостроф і крапка.'
  return undefined
}

export function parseUsers(json: string): User[] {
  const data = JSON.parse(json) as { users?: unknown }
  if (!Array.isArray(data.users)) throw new Error('У users.json немає списку users.')
  return data.users.map((u, i) => {
    const { name, role, hash, focus } = (u ?? {}) as Record<string, unknown>
    if (typeof name !== 'string' || nameProblem(name)) throw new Error(`users.json, запис ${i + 1}: погане ім'я.`)
    if (!isRole(role)) throw new Error(`users.json, ${name}: роль має бути admin, user або full.`)
    if (typeof hash !== 'string' || !hash.startsWith('scrypt$')) throw new Error(`users.json, ${name}: немає гешу пароля.`)
    // Погана focus – не привід нікого не пускати: просто відкриємо як у всіх.
    return { name: name.normalize('NFC').trim(), role, hash, ...(isPersonId(focus) && { focus }) }
  })
}

export const serializeUsers = (users: User[]) => JSON.stringify({ users }, null, 2) + '\n'

export const findUser = (users: User[], name: string) => users.find(u => nameKey(u.name) === nameKey(name))

/** Читає users.json; немає файлу – немає й акаунтів. Зіпсований файл – помилка, а не «пускаємо всіх». */
export async function readUsers(file: string): Promise<User[]> {
  let text: string
  try { text = await readFile(file, 'utf8') } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  return parseUsers(text)
}

export async function writeUsers(file: string, users: User[]) {
  await writeAtomic(file, serializeUsers(users))
}

// ── Сеанси ──

/** Скільки діє вхід: старшим родичам незручно часто вводити пароль. */
export const SESSION_DAYS = 30
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000

/** Звідки прийшов запит: адреса, браузер (User-Agent) і часовий пояс, який назвала сторінка. */
export type Visit = { ip?: string; agent?: string; zone?: string }
/** seen – коли був останній запит. У сеансів, старших за цей облік, seen і Visit немає до першого запиту. */
type Session = { name: string; stamp: string; expires: number; seen?: number } & Visit
/** Сеанс для сторінки адміна: без токена й без його гешу. current – це сеанс самого адміна, що питає. */
export type SessionInfo = Visit & { created: number; seen?: number; current?: true }
export type UserSessions = { name: string; role: Role; sessions: SessionInfo[] }

/** Час останнього запиту пишемо на диск не частіше: сайт робить десятки запитів за одне відкриття. */
const SEEN_SAVE_MS = 60 * 1000
const MAX_AGENT = 400
/** Назва часового поясу, як-от Europe/Kyiv. Її каже браузер, тож беремо лише те, що на неї схоже. */
export const isZone = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_+/-]{0,49}$/.test(v)

/** Відбиток пароля: зміна пароля скасовує всі старі входи цієї людини. */
export const passwordStamp = (user: User) => createHash('sha256').update(user.hash).digest('base64url').slice(0, 16)
const tokenKey = (token: string) => createHash('sha256').update(token).digest('base64url')

export class Sessions {
  private map = new Map<string, Session>()
  private saving: Promise<unknown> = Promise.resolve()
  /** Який seen уже на диску. */
  private saved = new Map<string, number>()
  private file: string | undefined
  private now: () => number

  constructor(file?: string, now = () => Date.now()) {
    this.file = file
    this.now = now
  }

  async load() {
    if (!this.file) return
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8')) as Record<string, Session>
      for (const [k, s] of Object.entries(data)) {
        if (s && typeof s.name === 'string' && typeof s.stamp === 'string' && s.expires > this.now()) this.map.set(k, s)
      }
    } catch { /* немає файлу чи зіпсований – просто ніхто не увійшов */ }
  }

  /** Новий вхід: повертає токен для cookie. */
  async create(user: User): Promise<string> {
    const token = randomBytes(32).toString('base64url')
    this.map.set(tokenKey(token), { name: user.name, stamp: passwordStamp(user), expires: this.now() + SESSION_MS })
    await this.save()
    return token
  }

  async remove(token: string) {
    if (this.map.delete(tokenKey(token))) await this.save()
  }

  /** Хто за цим токеном: лише якщо акаунт ще є, пароль не змінено і строк не минув. */
  account(token: string | undefined, users: User[]): Account | null {
    if (!token) return null
    const s = this.map.get(tokenKey(token))
    const user = s && this.owner(s, users)
    return user ? accountOf(user) : null
  }

  private owner(s: Session, users: User[]): User | undefined {
    const user = findUser(users, s.name)
    return user && s.expires > this.now() && passwordStamp(user) === s.stamp ? user : undefined
  }

  /** Записати, що цим сеансом щойно користувалися. Строку входу не продовжує. */
  async touch(token: string, visit: Visit) {
    const key = tokenKey(token)
    const s = this.map.get(key)
    if (!s) return
    const now = this.now()
    const next = { ...s, seen: now }
    if (visit.ip) next.ip = visit.ip
    if (visit.agent) next.agent = visit.agent.slice(0, MAX_AGENT)
    if (isZone(visit.zone)) next.zone = visit.zone
    this.map.set(key, next)
    const moved = next.ip !== s.ip || next.agent !== s.agent || next.zone !== s.zone
    if (!moved && now - (this.saved.get(key) ?? 0) < SEEN_SAVE_MS) return
    this.saved.set(key, now)
    await this.save()
  }

  /** Усі акаунти з їхніми чинними сеансами: спершу ті, якими користувалися нещодавно. */
  overview(users: User[], currentToken?: string): UserSessions[] {
    const current = currentToken && tokenKey(currentToken)
    const live = [...this.map].flatMap(([key, s]) => {
      const user = this.owner(s, users)
      return user ? [{ user, info: {
        created: s.expires - SESSION_MS, seen: s.seen, ip: s.ip, agent: s.agent, zone: s.zone, ...(key === current && { current: true as const }),
      } satisfies SessionInfo }] : []
    })
    return users.map(user => ({
      name: user.name, role: user.role,
      sessions: live.filter(l => l.user === user).map(l => l.info).sort((a, b) => (b.seen ?? b.created) - (a.seen ?? a.created)),
    }))
  }

  private save() {
    const file = this.file
    if (!file) return Promise.resolve()
    const now = this.now()
    for (const [k, s] of this.map) if (s.expires <= now) { this.map.delete(k); this.saved.delete(k) }
    const text = JSON.stringify(Object.fromEntries(this.map))
    const job = this.saving.then(() => writeAtomic(file, text))
    this.saving = job.catch(() => {})
    return job
  }
}

// ── Обмеження спроб ──

/**
 * Після limit невдалих спроб за вікно – пауза до кінця вікна. Рахуємо окремо за адресою
 * й за ім'ям, щоб не можна було ні перебирати паролі одного акаунта, ні обходити всі по черзі.
 */
export class Throttle {
  private fails = new Map<string, number[]>()
  private limit: number
  private windowMs: number
  private now: () => number

  constructor(limit = 5, windowMs = 15 * 60 * 1000, now = () => Date.now()) {
    this.limit = limit
    this.windowMs = windowMs
    this.now = now
  }

  /** Скільки мілісекунд ще чекати; 0 – можна пробувати. */
  wait(key: string): number {
    const recent = this.recent(key)
    return recent.length >= this.limit ? recent[0] + this.windowMs - this.now() : 0
  }

  fail(key: string) { this.fails.set(key, [...this.recent(key), this.now()]) }
  reset(key: string) { this.fails.delete(key) }

  private recent(key: string) {
    const from = this.now() - this.windowMs
    const list = (this.fails.get(key) ?? []).filter(t => t > from)
    if (list.length) this.fails.set(key, list); else this.fails.delete(key)
    return list
  }
}

// ── Головне правило доступу ──

/** Методи, які лише читають. Усе інше (POST, PUT, PATCH, DELETE і будь-що нове) вважаємо зміною. */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
/** Єдині зміни, дозволені без ролі адміна: увійти й вийти. Точний шлях, без варіантів. */
const OPEN_WRITES = new Set(['POST /auth/login', 'POST /auth/logout'])

/**
 * Чи можна виконати запит. Зміни – лише адміну, і це правило стоїть перед усіма адресами сервера:
 * нова адреса, яку забули захистити окремо, однаково закрита для користувача й для анонімів.
 * Невідомий метод чи дивний шлях – теж зміна, тобто заборонено.
 * 'allow' – пропустити далі; 401 – треба увійти; 403 – увійшов, але це не адмін.
 * who питаємо лише для змін: звичайні сторінки й скрипти не читають users.json на кожен запит.
 */
export async function writeAccess(
  method: string | undefined, url: string | undefined, who: () => Promise<Account | null>,
): Promise<'allow' | 401 | 403> {
  const m = (method ?? '').toUpperCase()
  if (READ_METHODS.has(m)) return 'allow'
  const path = (url ?? '').split('?')[0]
  if (OPEN_WRITES.has(`${m} ${path}`)) return 'allow'
  const account = await who().catch(() => null)
  if (!account) return 401
  return account.role === 'admin' ? 'allow' : 403
}

// ── Cookie ──

export const COOKIE = 'rodovid_session'

export function readCookie(header: string | undefined, name = COOKIE): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || undefined
  }
  return undefined
}

/** HttpOnly – скрипти сторінки його не бачать; SameSite=Strict – чужий сайт не надішле запит від вашого імені. */
export function sessionCookie(token: string, secure: boolean): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${secure ? '; Secure' : ''}`
}
export function clearCookie(secure: boolean): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`
}

async function writeAtomic(file: string, text: string) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file + '.tmp', text, 'utf8')
  await rename(file + '.tmp', file)
}
