// Акаунти сайту в data/users.json. Пароль вводиться тут, у терміналі, і не показується на екрані.
//
//   npm run user -- list
//   npm run user -- add "Оля" --user        (лише дивиться й експортує)
//   npm run user -- add "Леся" --full       (як --user, але бачить і закриту лінію, src/privacy.ts)
//   npm run user -- add "Андрій" --admin    (змінює фото й дати)
//   npm run user -- password "Оля"          (новий пароль; старі входи Олі закриваються)
//   npm run user -- role "Оля" admin
//   npm run user -- focus "Оля" I7       (хто в неї в центрі дерева; без ID – як у всіх)
//   npm run user -- remove "Оля"
//
// RODOVID_DATA=<папка> – інша папка з даними (як і для npm run dev).
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  findUser, hashPassword, isPersonId, isRole, nameKey, nameProblem, passwordProblem, readUsers, ROLES, writeUsers, type Role,
} from '../src/server/auth.ts'

const dataDir = process.env.RODOVID_DATA
  ? resolve(process.env.RODOVID_DATA)
  : fileURLToPath(new URL('../../data/', import.meta.url))
const file = resolve(dataDir, 'users.json')
const ROLE_TEXT: Record<Role, string> = {
  admin: 'адмін (змінює родовід)',
  user: 'користувач (лише дивиться й експортує, без закритої лінії)',
  full: 'повний перегляд (лише дивиться й експортує, бачить і закриту лінію)',
}

const [command, name, ...rest] = process.argv.slice(2)

try {
  const users = await readUsers(file)
  switch (command) {
    case 'list': {
      if (!users.length) console.log('Акаунтів ще немає. Додайте адміна: npm run user -- add "Ім\'я" --admin')
      for (const u of users) console.log(`${u.name} – ${ROLE_TEXT[u.role]}${u.focus ? `, у центрі ${u.focus}` : ''}`)
      break
    }
    case 'add': {
      need(name)
      const problem = nameProblem(name)
      if (problem) fail(problem)
      if (findUser(users, name)) fail(`Акаунт «${name.trim()}» уже є. Новий пароль: npm run user -- password "${name.trim()}"`)
      const role = roleFlag(rest)
      const hash = await hashPassword(await askPassword())
      users.push({ name: name.normalize('NFC').trim(), role, hash })
      await writeUsers(file, users)
      console.log(`Додано: ${name.trim()} – ${ROLE_TEXT[role]}.`)
      break
    }
    case 'password': {
      const user = existing(users, name)
      user.hash = await hashPassword(await askPassword())
      await writeUsers(file, users)
      console.log(`Пароль для ${user.name} змінено. Усі попередні входи цього акаунта закрито.`)
      break
    }
    case 'role': {
      const user = existing(users, name)
      const role = rest[0]
      if (!isRole(role)) fail('Роль: admin, user або full.')
      if (user.role === 'admin' && role !== 'admin' && users.filter(u => u.role === 'admin').length === 1) {
        fail('Це останній адмін: спершу додайте іншого.')
      }
      user.role = role
      await writeUsers(file, users)
      console.log(`${user.name} тепер ${ROLE_TEXT[user.role]}.`)
      break
    }
    case 'focus': {
      const user = existing(users, name)
      const id = rest[0]
      if (id !== undefined && !isPersonId(id)) fail('Вкажіть ID людини, наприклад I7.')
      if (id) user.focus = id
      else delete user.focus
      await writeUsers(file, users)
      console.log(id ? `${user.name}: у центрі дерева ${id}.` : `${user.name}: у центрі та сама людина, що й у всіх.`)
      break
    }
    case 'remove': {
      const user = existing(users, name)
      if (user.role === 'admin' && users.filter(u => u.role === 'admin').length === 1) fail('Це останній адмін: спершу додайте іншого.')
      await writeUsers(file, users.filter(u => u !== user))
      console.log(`Акаунт ${user.name} видалено, його входи закрито.`)
      break
    }
    default:
      console.log([
        'Акаунти сайту (data/users.json):',
        '  npm run user -- list',
        '  npm run user -- add "Ім\'я" --user     лише дивиться й експортує',
        '  npm run user -- add "Ім\'я" --full     те саме, але бачить і закриту лінію',
        '  npm run user -- add "Ім\'я" --admin    змінює фото й дати',
        '  npm run user -- password "Ім\'я"',
        '  npm run user -- role "Ім\'я" admin|user|full',
        '  npm run user -- focus "Ім\'я" I7       хто в центрі дерева (без ID – як у всіх)',
        '  npm run user -- remove "Ім\'я"',
      ].join('\n'))
      if (command) process.exitCode = 1
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}

function need(value: string | undefined): asserts value is string {
  if (!value?.trim()) fail('Вкажіть ім\'я, наприклад: npm run user -- add "Оля" --user')
}

function existing(users: Awaited<ReturnType<typeof readUsers>>, value: string | undefined) {
  need(value)
  const user = users.find(u => nameKey(u.name) === nameKey(value))
  if (!user) fail(`Акаунта «${value.trim()}» немає. Перелік: npm run user -- list`)
  return user
}

function roleFlag(args: string[]): Role {
  const picked = ROLES.filter(r => args.includes('--' + r))
  if (picked.length !== 1) fail('Додайте одне з трьох: --admin, --user або --full.')
  return picked[0]
}

function fail(message: string): never {
  throw new Error(message)
}

async function askPassword(): Promise<string> {
  const first = await ask('Пароль (щонайменше 8 знаків): ')
  const problem = passwordProblem(first)
  if (problem) fail(problem)
  if ((await ask('Ще раз: ')) !== first) fail('Паролі не збігаються.')
  return first
}

/** Рядок із термінала; на екрані замість знаків нічого не з'являється. */
function ask(prompt: string): Promise<string> {
  const input = process.stdin
  process.stdout.write(prompt)
  if (!input.isTTY) {
    // Без термінала (напр. перенаправлення) читаємо по рядку.
    return new Promise(ok => {
      let buf = ''
      const onData = (d: Buffer) => {
        buf += d.toString('utf8')
        const i = buf.indexOf('\n')
        if (i < 0) return
        input.off('data', onData)
        input.pause()
        input.unshift(Buffer.from(buf.slice(i + 1)))
        process.stdout.write('\n')
        ok(buf.slice(0, i).replace(/\r$/, ''))
      }
      input.on('data', onData)
      input.resume()
    })
  }
  return new Promise((ok, no) => {
    let value = ''
    input.setRawMode(true)
    input.setEncoding('utf8')
    input.resume()
    const done = () => { input.setRawMode(false); input.pause(); input.off('data', onData); process.stdout.write('\n') }
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { done(); ok(value); return }
        if (ch === '\u0003') { done(); no(new Error('Скасовано.')); return }
        if (ch === '\u007f' || ch === '\b') value = [...value].slice(0, -1).join('')
        else if (ch >= ' ') value += ch
      }
    }
    input.on('data', onData)
  })
}
