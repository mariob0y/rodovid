import { useEffect, useRef, useState } from 'react';
import { signIn, SignInFailed, type Account, type SignInError } from './auth';
import { useText } from './i18n';
import { hideSamsungHint, samsungHintWanted } from './samsungHint';

/** Сторінка входу: ім'я і пароль. Великі поля й кнопка – сайтом користуються й старші люди. */
export function LoginPage({ onSignedIn }: { onSignedIn: (account: Account) => void }) {
  const t = useText();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SignInError | null>(null);
  const [samsungHint, setSamsungHint] = useState(() => samsungHintWanted());
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { nameInput.current?.focus(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await signIn(name, password));
    } catch (err) {
      setError(err instanceof SignInFailed ? err.reason : 'loginFailed');
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit} aria-labelledby="login-title">
        <img className="login-emblem" src="/icon-192.png" alt="" width="64" height="64" />
        <h2 id="login-title">{t.appTitle}</h2>
        <p className="login-intro">{t.loginIntro}</p>
        <label className="login-field">
          <span>{t.loginName}</span>
          <input ref={nameInput} name="username" autoComplete="username" spellCheck={false} required
            autoCapitalize="none" autoCorrect="off"
            value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label className="login-field">
          <span>{t.loginPassword}</span>
          <input name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required
            autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        <label className="login-show">
          <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />
          <span>{t.showPassword}</span>
        </label>
        {error && <p role="alert" className="login-error">{t.loginErrors[error]}</p>}
        <button type="submit" className="round-button login-submit" disabled={busy}>
          {busy ? t.loginBusy : t.loginSubmit}
        </button>
      </form>
      {samsungHint && (
        <section className="login-hint" aria-labelledby="samsung-hint-title">
          <h3 id="samsung-hint-title">{t.samsungHintTitle}</h3>
          <p>{t.samsungHintText}</p>
          <button type="button" className="round-button" onClick={() => { hideSamsungHint(); setSamsungHint(false); }}>
            {t.samsungHintClose}
          </button>
        </section>
      )}
    </div>
  );
}
