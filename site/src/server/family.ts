/**
 * Сервер родоводу: вхід, видача родини й фото, збереження правок. Спільний для dev-сервера
 * (vite.config.ts) і робочого сервера (server.ts), тож поводяться вони однаково.
 *
 * Справжня родина лежить у dataDir (поза git):
 * /family.ged – dataDir/family.ged, /media/… – фото й документи PDF (архівні справи) з dataDir/media/,
 * PUT /local/photo/<id> – нове фото людини (форма в картці людини),
 * PUT /local/dates/<id> – дати народження й смерті ({"BIRT": "9 SEP 2023", "DEAT": ""}),
 * PUT /local/metrics/<id> – запис із метричної книги: додати, змінити чи прибрати (metrics.ts).
 * Закриту лінію (privacy.ts) і її фото й документи бачать лише адмін і роль full.
 * Усе це – лише після входу (auth.ts): без входу сервер не віддає ні імені, ні фото,
 * а змінювати родовід може тільки адмін. Вхід: POST /auth/login, вихід: POST /auth/logout,
 * хто увійшов: GET /auth/me, усі акаунти й чинні сеанси: GET /auth/sessions (лише адмін). Акаунти – dataDir/users.json (npm run user), сеанси – dataDir/sessions.json.
 * Чистий Node без залежностей: робочий сервер запускається просто `node server.ts`.
 */
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { TLSSocket } from 'node:tls'
import { isEditableGedDate, setEventDate, type EventTag } from '../dateEdit.ts'
import {
  cleanRef, isMetricUrl, MAX_REF, MAX_SCAN_BYTES, MAX_SCAN_SIDE, METRIC_TYPES, readMetrics, setMetric, type MetricKind, type MetricRecord,
} from '../metrics.ts'
import { mediaOf, publicGedcom } from '../privacy.ts'
import { jpegSize, MAX_PHOTO_BYTES, PERSON_ID, PHOTO_SIZE, photoFileName, setPhoto, timeStamp } from '../photoEdit.ts'
import {
  accountOf, clearCookie, findUser, hashPassword, nameKey, readCookie, readUsers, seesPrivateLines, sessionCookie, Sessions, Throttle, verifyPassword, writeAccess,
  type Account,
} from './auth.ts'

const IMAGE_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
}
const DOCUMENT_TYPES: Record<string, string> = { '.pdf': 'application/pdf' }

/**
 * Частина файлу з заголовка Range (`bytes=0-1023`, `bytes=1024-`, `bytes=-500`).
 * null – віддати весь файл (Range немає або кілька частин, яких ми не віддаємо); 'bad' – такої частини немає (416).
 */
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | null | 'bad' {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m) return null
  if (!m[1] && !m[2]) return 'bad'
  let start: number, end: number
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  }
  return start > end || start >= size ? 'bad' : { start, end }
}

export interface FamilyServerOptions {
  /** Папка з family.ged, media/, users.json, sessions.json. */
  dataDir: string
  /**
   * Сайт стоїть за власним проксі (Caddy): адресу відвідувача беремо з X-Forwarded-For,
   * а HTTPS – з X-Forwarded-Proto. Вмикати лише тоді, коли напряму до сервера ніхто не дістанеться
   * (він слухає 127.0.0.1), інакше ці заголовки може підробити будь-хто.
   */
  trustProxy?: boolean
  /**
   * Заголовок, у якому проксі передає адресу відвідувача, якщо не X-Forwarded-For
   * (Fly.io: Fly-Client-IP – його ставить сам Fly, підробити не можна). Лише разом із trustProxy.
   */
  clientIpHeader?: string
}

export type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<unknown>

/** Обробник запитів; що не його – передає далі (next). */
export function familyServer({ dataDir, trustProxy = false, clientIpHeader }: FamilyServerOptions): Handler {
  const file = join(dataDir, 'family.ged')
  const mediaDir = join(dataDir, 'media')
  const backupDir = join(dataDir, 'backup')
  // Записи по одному: два збереження поспіль не затирають одне одного.
  let queue: Promise<unknown> = Promise.resolve()
  // У людини одне фото: нове лягає на місце старого під тією ж назвою (I4.jpg),
  // а попереднє – в backup/media/ (лише одне, останнє), щоб заміну можна було відкотити.
  const savePhoto = async (id: string, bytes: Uint8Array) => {
    const ged = await readFile(file, 'utf8')
    const name = photoFileName(ged, id)
    const next = setPhoto(ged, id, name)
    if (next === null) throw new HttpError(404, 'Такої людини у файлі немає.')
    const target = resolve(mediaDir, name)
    const rel = relative(mediaDir, target)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new HttpError(400, 'Дивна назва файлу фото.')
    await mkdir(dirname(target), { recursive: true })
    const old = join(backupDir, 'media', rel)
    await mkdir(dirname(old), { recursive: true })
    await copyFile(target, old).catch(e => { if (e.code !== 'ENOENT') throw e })
    await writeFile(target + '.tmp', bytes)
    // Windows не дає перейменувати поверх файлу, який саме читають: тоді пишемо прямо.
    await rename(target + '.tmp', target).catch(async () => {
      await writeFile(target, bytes)
      await unlink(target + '.tmp')
    })
    // Родовід змінюється, лише коли фото в людини раніше не було або воно звалося інакше.
    if (next !== ged) {
      await mkdir(backupDir, { recursive: true })
      await copyFile(file, join(backupDir, `family-${timeStamp(new Date())}-before-photo-${id}.ged`))
      await writeFile(file + '.tmp', next, 'utf8')
      await rename(file + '.tmp', file)
    }
    return name
  }
  // Дати народження й смерті. Пишемо лише те, що форма сама вміє зібрати (isEditableGedDate).
  const saveDates = async (id: string, dates: Partial<Record<EventTag, string>>) => {
    const ged = await readFile(file, 'utf8')
    let next = ged
    for (const tag of ['BIRT', 'DEAT'] as const) {
      if (dates[tag] === undefined) continue
      const out = setEventDate(next, id, tag, dates[tag]!)
      if (out === null) throw new HttpError(404, 'Такої людини у файлі немає.')
      next = out
    }
    if (next === ged) return false
    await mkdir(backupDir, { recursive: true })
    await copyFile(file, join(backupDir, `family-${timeStamp(new Date())}-before-dates-${id}.ged`))
    await writeFile(file + '.tmp', next, 'utf8')
    await rename(file + '.tmp', file)
    return true
  }
  /**
   * Запис із метричної книги. Порядок такий, щоб збій посередині не лишив у родоводі посилання на файл, якого немає:
   * спершу новий скріншот, потім family.ged, і лише тоді старий скріншот переїздить у backup/media/.
   */
  const saveMetric = async (id: string, was: MetricRecord | null, next: MetricRecord | null, scan: Uint8Array | null) => {
    const ged = await readFile(file, 'utf8')
    const stamp = timeStamp(new Date())
    if (next && scan) next = { ...next, image: await freeName(`metrics/${id}-${stamp}`) }
    const out = setMetric(ged, id, was, next)
    if (out === null) throw new HttpError(404, 'Такої людини у файлі немає.')
    if (out === 'changed') throw new HttpError(409, 'Цей запис тим часом змінився. Оновіть сторінку й спробуйте ще раз.')
    if (out === ged) return
    if (next && scan) {
      await mkdir(join(mediaDir, 'metrics'), { recursive: true })
      await writeFile(join(mediaDir, next.image), scan, { flag: 'wx' })
    }
    await mkdir(backupDir, { recursive: true })
    await copyFile(file, join(backupDir, `family-${stamp}-before-metrics-${id}.ged`))
    await writeFile(file + '.tmp', out, 'utf8')
    await rename(file + '.tmp', file)
    // Старий скріншот більше нікому не потрібен – прибираємо в копії. Чужих файлів (не з metrics/) не чіпаємо.
    const old = was?.image
    if (old?.startsWith('metrics/') && ![...readMetrics(out).values()].flat().some(m => m.image === old)) {
      await mkdir(dirname(join(backupDir, 'media', old)), { recursive: true })
      await rename(join(mediaDir, old), join(backupDir, 'media', old)).catch(e => {
        if (e.code !== 'ENOENT') console.error('[rodovid] старий скріншот лишився на місці:', e)
      })
    }
  }
  /** Вільна назва для скріншота: два записи за одну секунду не затирають один одного. */
  const freeName = async (base: string) => {
    for (let n = 1; ; n++) {
      const name = `${base}${n > 1 ? `-${n}` : ''}.jpg`
      if (!(await stat(join(mediaDir, name)).catch(() => null))) return name
    }
  }
  /**
   * Те, що бачить звичайний користувач: родовід без закритих ліній і файли, на які він посилається.
   * media: null – закритих ліній немає, файли без обмежень. Перечитуємо, лише коли файл змінився.
   */
  let openView: { key: string; text: Promise<{ ged: string; media: Set<string> | null }> } | undefined
  const publicView = async () => {
    const { mtimeMs, size } = await stat(file)
    const key = `${mtimeMs}:${size}`
    if (openView?.key !== key) {
      const text = readFile(file, 'utf8').then(ged => {
        const open = publicGedcom(ged)
        return open === null ? { ged, media: null } : { ged: open, media: mediaOf(open) }
      })
      openView = { key, text }
      text.catch(() => { openView = undefined })
    }
    return openView!.text
  }
  const usersFile = join(dataDir, 'users.json')
  const sessions = new Sessions(join(dataDir, 'sessions.json'))
  const sessionsLoaded = sessions.load()
  // Паролі одного акаунта: 5 спроб за 15 хв. З однієї адреси – 20: уся родина вдома може мати одну адресу.
  const byName = new Throttle(5)
  const byAddress = new Throttle(20)
  // Для невідомого імені все одно рахуємо scrypt: за часом відповіді не видно, чи є такий акаунт.
  let dummyHash: Promise<string> | undefined
  /** Чи прийшов запит через HTTPS (за проксі – як каже проксі). */
  const secure = (req: IncomingMessage) => trustProxy
    ? String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https'
    : !!(req.socket as TLSSocket).encrypted
  /** Адреса відвідувача: за проксі – остання в X-Forwarded-For (її дописав сам проксі). */
  const clientAddress = (req: IncomingMessage) => {
    const own = trustProxy && clientIpHeader ? String(req.headers[clientIpHeader.toLowerCase()] ?? '').trim() : ''
    if (own) return own
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').map(s => s.trim()).filter(Boolean) : []
    return forwarded[forwarded.length - 1] ?? req.socket.remoteAddress ?? ''
  }
  const account = async (req: IncomingMessage): Promise<Account | null> => {
    await sessionsLoaded
    const token = readCookie(req.headers.cookie)
    const who = sessions.account(token, await readUsers(usersFile))
    if (who) seen(token!, req)
    return who
  }
  /** Облік для сторінки адміна. Не вдалося записати – запит однаково виконуємо. */
  const seen = (token: string, req: IncomingMessage) => {
    const zone = req.headers['x-rodovid-zone']
    sessions.touch(token, {
      ip: clientAddress(req).replace(/^::ffff:/, ''), agent: req.headers['user-agent'], zone: typeof zone === 'string' ? zone : undefined,
    }).catch(e => console.error('[rodovid] сеанс не записано:', e))
  }
  /** Хто робить запит; без входу – 401, а зміни – лише для адміна (403). */
  const signedIn = async (req: IncomingMessage, admin = false) => {
    const who = await account(req)
    if (!who) throw new HttpError(401, 'Увійдіть знову: вхід закінчився.')
    if (admin && who.role !== 'admin') throw new HttpError(403, 'Змінювати родовід може лише адміністратор.')
    return who
  }
  const login = async (req: IncomingMessage, res: ServerResponse) => {
    ownPage(req, 'login')
    let body: { name?: unknown; password?: unknown }
    try { body = JSON.parse(new TextDecoder().decode(await readBody(req, 4096))) } catch (e) {
      throw e instanceof HttpError ? e : new HttpError(400, 'Незрозумілий запит.')
    }
    const name = typeof body?.name === 'string' ? body.name : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!name.trim() || !password) throw new HttpError(400, 'Введіть ім\'я і пароль.')
    const limits: [Throttle, string][] = [[byAddress, clientAddress(req)], [byName, nameKey(name)]]
    const wait = Math.max(...limits.map(([t, k]) => t.wait(k)))
    if (wait > 0) throw new HttpError(429, `Забагато невдалих спроб. Спробуйте за ${Math.ceil(wait / 60000)} хв.`)
    // Без акаунтів відповідь та сама, що й на неправильний пароль: зовні не видно, що їх немає.
    const user = findUser(await readUsers(usersFile), name)
    const ok = user
      ? await verifyPassword(password, user.hash)
      : (await verifyPassword(password, await (dummyHash ??= hashPassword('немає такого акаунта'))), false)
    if (!user || !ok) {
      for (const [t, k] of limits) t.fail(k)
      throw new HttpError(401, 'Неправильне ім\'я або пароль.')
    }
    for (const [t, k] of limits) t.reset(k)
    await sessionsLoaded
    const token = await sessions.create(user)
    seen(token, req)
    res.setHeader('Set-Cookie', sessionCookie(token, secure(req)))
    sendJson(res, 200, { account: accountOf(user) })
  }
  /** Чи запит із нашої сторінки: чужий сайт не може надіслати такий запит без дозволу браузера. */
  const ownPage = (req: IncomingMessage, kind: string) => {
    const origin = req.headers.origin
    if (req.headers['x-rodovid'] !== kind || (origin && new URL(origin).host !== req.headers.host)) {
      throw new HttpError(403, 'Запит не з цього сайту.')
    }
  }
  const auth = async (req: IncomingMessage, res: ServerResponse, path: string) => {
    try {
      if (path === '/me' && req.method === 'GET') {
        const who = await account(req)
        if (who) return sendJson(res, 200, { account: who })
        // 200, а не 401: «не увійшов» – звичайна відповідь, а не помилка в консолі браузера.
        // Чи є акаунти взагалі, сторінка не дізнається: це нікому, крім адміна, знати не треба.
        return sendJson(res, 200, { account: null })
      }
      if (path === '/sessions' && req.method === 'GET') {
        const who = await signedIn(req)
        if (who.role !== 'admin') throw new HttpError(403, 'Це бачить лише адміністратор.')
        return sendJson(res, 200, { users: sessions.overview(await readUsers(usersFile), readCookie(req.headers.cookie)) })
      }
      if (path === '/login' && req.method === 'POST') return await login(req, res)
      if (path === '/logout' && req.method === 'POST') {
        ownPage(req, 'logout')
        const token = readCookie(req.headers.cookie)
        if (token) { await sessionsLoaded; await sessions.remove(token) }
        res.setHeader('Set-Cookie', clearCookie(secure(req)))
        return sendJson(res, 200, {})
      }
      throw new HttpError(404, 'Немає такої адреси.')
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500
      if (status === 500) console.error('[rodovid] вхід:', e)
      sendJson(res, status, { error: e instanceof HttpError ? e.message : 'Помилка на сервері. Подивіться журнал сервера.' })
    }
  }
  const family = async (req: IncomingMessage, res: ServerResponse) => {
    let who: Account
    try {
      who = await signedIn(req)
    } catch (e) {
      if (!(e instanceof HttpError)) console.error('[rodovid] вхід:', e)
      return sendJson(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : 'Помилка на сервері.' })
    }
    try {
      const text = seesPrivateLines(who.role) ? await readFile(file) : (await publicView()).ged
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(text)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[rodovid] родовід:', e)
      res.statusCode = 404
      res.end()
    }
  }
  const photo = async (req: IncomingMessage, res: ServerResponse, rest: string) => {
    try {
      if (req.method !== 'PUT') throw new HttpError(405, 'Фото надсилають методом PUT.')
      ownPage(req, 'photo')
      await signedIn(req, true)
      if (req.headers['content-type'] !== 'image/jpeg') throw new HttpError(415, 'Потрібне фото JPEG.')
      const id = decodeURIComponent(rest.replace(/^\//, ''))
      if (!PERSON_ID.test(id)) throw new HttpError(400, 'Незрозуміло, чиє це фото.')
      const bytes = await readBody(req, MAX_PHOTO_BYTES)
      const size = jpegSize(bytes)
      if (!size || size.width !== PHOTO_SIZE || size.height !== PHOTO_SIZE) {
        throw new HttpError(422, `Фото має бути JPEG ${PHOTO_SIZE}×${PHOTO_SIZE}.`)
      }
      const job = queue.then(() => savePhoto(id, bytes))
      queue = job.catch(() => {})
      sendJson(res, 200, { file: await job })
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500
      if (status === 500) console.error('[rodovid] фото не збережено:', e)
      sendJson(res, status, { error: e instanceof HttpError ? e.message : 'Не вдалося зберегти фото на диск.' })
    }
  }
  const dates = async (req: IncomingMessage, res: ServerResponse, rest: string) => {
    try {
      if (req.method !== 'PUT') throw new HttpError(405, 'Дати надсилають методом PUT.')
      ownPage(req, 'dates')
      await signedIn(req, true)
      if (!String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Потрібен JSON.')
      const id = decodeURIComponent(rest.replace(/^\//, ''))
      if (!PERSON_ID.test(id)) throw new HttpError(400, 'Незрозуміло, чиї це дати.')
      let body: unknown
      try { body = JSON.parse(new TextDecoder().decode(await readBody(req, 4096))) } catch (e) {
        throw e instanceof HttpError ? e : new HttpError(400, 'Незрозумілий запит.')
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Незрозумілий запит.')
      const dates: Partial<Record<EventTag, string>> = {}
      for (const [k, v] of Object.entries(body)) {
        if (k !== 'BIRT' && k !== 'DEAT') throw new HttpError(400, `Невідоме поле ${k}.`)
        if (typeof v !== 'string' || !isEditableGedDate(v, new Date())) throw new HttpError(422, `Неправильна дата: ${String(v)}.`)
        dates[k] = v
      }
      const job = queue.then(() => saveDates(id, dates))
      queue = job.catch(() => {})
      sendJson(res, 200, { changed: await job })
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500
      if (status === 500) console.error('[rodovid] дати не збережено:', e)
      sendJson(res, status, { error: e instanceof HttpError ? e.message : 'Не вдалося зберегти дати на диск.' })
    }
  }
  const metrics = async (req: IncomingMessage, res: ServerResponse, rest: string) => {
    try {
      if (req.method !== 'PUT') throw new HttpError(405, 'Метричні записи надсилають методом PUT.')
      ownPage(req, 'metrics')
      await signedIn(req, true)
      if (!String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Потрібен JSON.')
      const id = decodeURIComponent(rest.replace(/^\//, ''))
      if (!PERSON_ID.test(id)) throw new HttpError(400, 'Незрозуміло, чий це запис.')
      let body: { was?: unknown; next?: unknown; scan?: unknown } | null
      try { body = JSON.parse(new TextDecoder().decode(await readBody(req, MAX_METRIC_BODY))) } catch (e) {
        throw e instanceof HttpError ? e : new HttpError(400, 'Незрозумілий запит.')
      }
      const was = metricFrom(body?.was), next = metricFrom(body?.next)
      if (!was && !next) throw new HttpError(400, 'Незрозумілий запит.')
      let scan: Uint8Array | null = null
      if (next) {
        next.ref = cleanRef(next.ref)
        if (next.ref.length > MAX_REF) throw new HttpError(422, `Опис задовгий: до ${MAX_REF} знаків.`)
        if (next.url && !isMetricUrl(next.url)) throw new HttpError(422, 'Посилання має починатися з https:// або http://.')
        // Назву файлу обирає сервер: сторінка може лише лишити той скріншот, що вже є в цього запису.
        if (next.image && next.image !== was?.image) throw new HttpError(422, 'Незрозуміло, який це скріншот.')
        if (body?.scan !== undefined && body.scan !== null) {
          if (typeof body.scan !== 'string') throw new HttpError(400, 'Незрозумілий запит.')
          scan = new Uint8Array(Buffer.from(body.scan, 'base64'))
          const size = jpegSize(scan)
          if (!size || size.width > MAX_SCAN_SIDE || size.height > MAX_SCAN_SIDE || scan.length > MAX_SCAN_BYTES) {
            throw new HttpError(422, `Скріншот має бути JPEG до ${MAX_SCAN_SIDE} точок і ${MAX_SCAN_BYTES / 1024 / 1024} МБ.`)
          }
        }
        if (!next.url && !next.image && !scan) throw new HttpError(422, 'Додайте посилання або скріншот запису.')
      }
      const job = queue.then(() => saveMetric(id, was, next, scan))
      queue = job.catch(() => {})
      await job
      sendJson(res, 200, {})
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500
      if (status === 500) console.error('[rodovid] метричний запис не збережено:', e)
      sendJson(res, status, { error: e instanceof HttpError ? e.message : 'Не вдалося зберегти запис на диск.' })
    }
  }
  const media = async (req: IncomingMessage, res: ServerResponse, rest: string) => {
    const who = await account(req).catch(() => null)
    if (!who) {
      res.statusCode = 401
      return res.end()
    }
    let path: string, type: string | undefined, document: boolean
    try {
      path = resolve(mediaDir, '.' + decodeURIComponent(rest))
      const ext = extname(path).toLowerCase()
      type = IMAGE_TYPES[ext] ?? DOCUMENT_TYPES[ext]
      document = !!DOCUMENT_TYPES[ext]
      const rel = relative(mediaDir, path)
      if (!type || !rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('not an image or document in data/media')
      // Файл закритої лінії – така сама відповідь, як на файл, якого немає.
      if (!seesPrivateLines(who.role)) {
        const { media } = await publicView()
        if (media && !media.has(rel.replace(/\\/g, '/'))) throw new Error('not in the tree this account sees')
      }
    } catch {
      res.statusCode = 404
      return res.end()
    }
    if (!document) {
      try {
        const bytes = await readFile(path)
        res.setHeader('Content-Type', type)
        res.setHeader('Cache-Control', 'no-store')
        res.end(bytes)
      } catch {
        res.statusCode = 404
        res.end()
      }
      return
    }
    // Документ – частинами (Range): переглядач бере лише ті сторінки, які людина гортає,
    // а з диска читаємо потоком, не тримаючи всю справу в пам'яті.
    let size: number
    try {
      const info = await stat(path)
      if (!info.isFile()) throw new Error('not a file')
      size = info.size
    } catch {
      res.statusCode = 404
      return res.end()
    }
    const range = byteRange(typeof req.headers.range === 'string' ? req.headers.range : undefined, size)
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Cache-Control', 'no-store')
    if (range === 'bad') {
      res.statusCode = 416
      res.setHeader('Content-Range', `bytes */${size}`)
      return res.end()
    }
    const { start, end } = range ?? { start: 0, end: size - 1 }
    res.statusCode = range ? 206 : 200
    res.setHeader('Content-Type', type)
    res.setHeader('Content-Length', size ? end - start + 1 : 0)
    if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
    // Завантажений файл зветься так само, як на сервері.
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(path.split(/[\\/]/).pop()!)}`)
    if (req.method === 'HEAD' || !size) return res.end()
    await new Promise<void>(done => {
      const stream = createReadStream(path, { start, end })
      stream.on('error', e => {
        console.error('[rodovid] документ:', e)
        res.destroy()
        done()
      })
      res.on('close', () => { stream.destroy(); done() })
      stream.pipe(res)
    })
  }

  const handle: Handler = async (req, res, next) => {
    // Головне правило доступу – першим, перед усіма адресами (зокрема й тими, що з'являться пізніше):
    // будь-який запит, що може щось змінити, проходить лише від адміна (writeAccess, auth.ts).
    // Окремі перевірки нижче лишаються як другий рубіж.
    const verdict = await writeAccess(req.method, req.url, () => account(req))
    if (verdict !== 'allow') {
      return sendJson(res, verdict, {
        error: verdict === 401 ? 'Увійдіть знову: вхід закінчився.' : 'Змінювати родовід може лише адміністратор.',
      })
    }
    const path = (req.url ?? '').split('?')[0]
    const under = (prefix: string) => (path === prefix || path.startsWith(prefix + '/') ? path.slice(prefix.length) : null)
    let rest: string | null
    if ((rest = under('/auth')) !== null) return auth(req, res, rest)
    if (path === '/family.ged') return family(req, res)
    if ((rest = under('/local/photo')) !== null) return photo(req, res, rest)
    if ((rest = under('/local/dates')) !== null) return dates(req, res, rest)
    if ((rest = under('/local/metrics')) !== null) return metrics(req, res, rest)
    if ((rest = under('/media')) !== null) return media(req, res, rest)
    next()
  }
  // Будь-яка непередбачена помилка – 500 у відповідь, а не падіння сервера.
  return async (req, res, next) => {
    try {
      await handle(req, res, next)
    } catch (e) {
      console.error('[rodovid]', e)
      if (!res.headersSent) sendJson(res, 500, { error: 'Помилка на сервері.' })
      else res.end()
    }
  }
}

/** Скріншот у base64 (на третину довший за сам файл) і решта полів. */
const MAX_METRIC_BODY = Math.ceil(MAX_SCAN_BYTES * 4 / 3) + 16 * 1024

/** Метричний запис із запиту; null – його немає. Зайвих полів не беремо. */
function metricFrom(v: unknown): MetricRecord | null {
  if (v === null || v === undefined) return null
  const m = v as Record<string, unknown>
  const ok = typeof v === 'object' && typeof m.kind === 'string' && Object.hasOwn(METRIC_TYPES, m.kind)
    && [m.ref, m.url, m.image].every(s => typeof s === 'string')
  if (!ok) throw new HttpError(400, 'Незрозумілий запит.')
  return { kind: m.kind as MetricKind, ref: m.ref as string, url: m.url as string, image: m.image as string }
}

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

/** Тіло запиту, але не більше limit байтів: завелике дочитуємо вхолосту й відмовляємо. */
function readBody(req: IncomingMessage, limit: number): Promise<Uint8Array> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= limit) chunks.push(chunk)
    })
    req.on('end', () => size > limit
      ? fail(new HttpError(413, `Файл завеликий: сервер приймає до ${Math.round(limit / 1024)} КБ.`))
      : ok(new Uint8Array(Buffer.concat(chunks))))
    req.on('error', fail)
  })
}

