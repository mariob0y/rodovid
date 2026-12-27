/** Вхід з боку сторінки. Сам вхід і права перевіряє сервер (src/server/auth.ts), тут лише запити до нього. */
import { offlineSince, servedOffline } from './offline/register';

/** full – як user, але бачить і закриту лінію (privacy.ts); що кому віддати, вирішує сервер. */
export type Role = 'admin' | 'user' | 'full';
/** focus – хто в цього акаунта в центрі після відкриття (`npm run user -- focus`). */
export type Account = { name: string; role: Role; focus?: string };

/** Часовий пояс пристрою («Europe/Kyiv»): адмін бачить його в списку входів. Місця точніше ми не питаємо. */
const zoneHeader = (): Record<string, string> => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone ? { 'X-Rodovid-Zone': zone } : {};
};

/** Чинний вхід, як його бачить адмін (src/server/auth.ts, SessionInfo). Часи – мілісекунди. */
export type SessionInfo = { created: number; seen?: number; ip?: string; agent?: string; zone?: string; current?: true };
export type UserSessions = { name: string; role: Role; sessions: SessionInfo[] };

/** Усі акаунти й чинні входи; сервер відповідає лише адміну. */
export async function loadUsers(): Promise<UserSessions[]> {
  const r = await fetch('/auth/sessions', { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json() as { users: UserSessions[] }).users;
}

export type AuthState =
  /** Сервера входу немає: зібраний сайт чи файл без сервера. Як і раніше – демо й свій файл. */
  | { kind: 'none' }
  | { kind: 'signedOut' }
  /** offline – сервер недоступний, показуємо копію, збережену на телефоні тоді (src/offline/). */
  | { kind: 'signedIn'; account: Account; offline?: Date };

export async function checkAuth(): Promise<AuthState> {
  let r: Response;
  try {
    r = await fetch('/auth/me', { cache: 'no-store', headers: zoneHeader() });
  } catch {
    // Немає мережі й немає збереженої копії. Якщо сторінку відкрив наш service worker, сервер родини є –
    // показуємо вхід (він скаже, що немає зв'язку), а не демородину.
    return servedOffline() ? { kind: 'signedOut' } : { kind: 'none' };
  }
  // Без нашого сервера на цю адресу відповідає звичайна сторінка (HTML) чи 404.
  if (!r.headers.get('content-type')?.includes('application/json')) return { kind: 'none' };
  const body = await r.json().catch(() => ({})) as { account?: Account | null };
  if (r.ok && body.account) return { kind: 'signedIn', account: body.account, offline: offlineSince(r) };
  return { kind: 'signedOut' };
}

export type SignInError = 'badLogin' | 'tooManyTries' | 'noConnection' | 'loginFailed';

export class SignInFailed extends Error {
  reason: SignInError;
  constructor(reason: SignInError) { super(reason); this.reason = reason; }
}

export async function signIn(name: string, password: string): Promise<Account> {
  let r: Response;
  try {
    r = await fetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'login', ...zoneHeader() },
      body: JSON.stringify({ name, password }),
    });
  } catch {
    throw new SignInFailed('noConnection');
  }
  const body = await r.json().catch(() => ({})) as { account?: Account };
  if (r.ok && body.account) return body.account;
  throw new SignInFailed(r.status === 401 ? 'badLogin' : r.status === 429 ? 'tooManyTries' : 'loginFailed');
}

/** Вихід на сервері. false – сервер зараз недоступний (тоді вихід доведеться повторити, див. App.tsx). */
export async function signOut(): Promise<boolean> {
  const r = await fetch('/auth/logout', { method: 'POST', headers: { 'X-Rodovid': 'logout' } }).catch(() => null);
  return !!r?.ok;
}
