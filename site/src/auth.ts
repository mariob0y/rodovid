/** Вхід з боку сторінки. Сам вхід і права перевіряє сервер (src/server/auth.ts), тут лише запити до нього. */

export type Role = 'admin' | 'user';
export type Account = { name: string; role: Role };

export type AuthState =
  /** Сервера входу немає: зібраний сайт чи файл без сервера. Як і раніше – демо й свій файл. */
  | { kind: 'none' }
  | { kind: 'signedOut' }
  | { kind: 'signedIn'; account: Account };

export async function checkAuth(): Promise<AuthState> {
  let r: Response;
  try {
    r = await fetch('/auth/me', { cache: 'no-store' });
  } catch {
    return { kind: 'none' };
  }
  // Без нашого сервера на цю адресу відповідає звичайна сторінка (HTML) чи 404.
  if (!r.headers.get('content-type')?.includes('application/json')) return { kind: 'none' };
  const body = await r.json().catch(() => ({})) as { account?: Account | null };
  if (r.ok && body.account) return { kind: 'signedIn', account: body.account };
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
      headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'login' },
      body: JSON.stringify({ name, password }),
    });
  } catch {
    throw new SignInFailed('noConnection');
  }
  const body = await r.json().catch(() => ({})) as { account?: Account };
  if (r.ok && body.account) return body.account;
  throw new SignInFailed(r.status === 401 ? 'badLogin' : r.status === 429 ? 'tooManyTries' : 'loginFailed');
}

export async function signOut(): Promise<void> {
  await fetch('/auth/logout', { method: 'POST', headers: { 'X-Rodovid': 'logout' } }).catch(() => {});
}
