import { useEffect, useRef, useState } from 'react';
import { loadUsers, type UserSessions } from './auth';
import { formatSavedAt } from './dates';
import { deviceName } from './device';
import { useLang, useText } from './i18n';

/** Браузери досі називають київський пояс по-старому. */
const zoneName = (zone: string) => zone.replace('Europe/Kiev', 'Europe/Kyiv');

/**
 * «Користувачі та входи» – лише для адміна: хто має акаунт, з яких пристроїв зараз увійшли, коли востаннє
 * заходили й звідки. Лише перегляд. Дані щоразу бере із сервера, на телефоні вони не зберігаються.
 */
export function UsersPage({ onClose }: { onClose: () => void }) {
  const lang = useLang(), t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [users, setUsers] = useState<UserSessions[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => loadUsers().then(u => { setUsers(u); setFailed(false); }, () => setFailed(true));
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    heading.current?.focus();
    void load();
  }, []);
  const close = () => { dialog.current?.close(); onClose(); };
  const when = (ms: number) => <time dateTime={new Date(ms).toISOString()}>{formatSavedAt(new Date(ms), lang)}</time>;

  return (
    <dialog ref={dialog} className="cases-page" aria-labelledby="users-title"
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel={e => { e.preventDefault(); close(); }}>
      <div className="cases-bar">
        <h2 id="users-title" ref={heading} tabIndex={-1}>{t.users}</h2>
        <button type="button" className="round-button search-close" onClick={close} aria-label={t.close}>×</button>
      </div>
      <div className="cases-body">
        {failed && <p role="alert">{t.usersFailed}</p>}
        {!users && !failed && <p className="panel-empty">{t.loading}</p>}
        {(users || failed) && <button type="button" className="round-button" onClick={() => { void load(); }}>{t.refresh}</button>}
        {users && (
          <>
            {users.map(u => (
              <section key={u.name} className="cases-group">
                <h3>{u.name} <span className="cases-count">{t.roles[u.role]}</span></h3>
                {!u.sessions.length && <p className="panel-empty">{t.noSessions}</p>}
                <ul className="cases-grid">
                  {u.sessions.map((s, n) => (
                    <li key={n} className="case-card">
                      <div className="case-head">
                        <h4>{deviceName(s.agent, t.tablet) || t.unknownDevice}</h4>
                        {s.current && <span className="case-badge case-have">{t.thisDevice}</span>}
                      </div>
                      <dl className="session-facts">
                        <div><dt>{t.lastSeen}</dt><dd>{s.seen ? when(s.seen) : t.notRecorded}</dd></div>
                        <div><dt>{t.timeZone}</dt><dd>{s.zone ? zoneName(s.zone) : t.notRecorded}</dd></div>
                        <div><dt>{t.ipAddress}</dt><dd>{s.ip ?? t.notRecorded}</dd></div>
                        <div><dt>{t.signedInOn}</dt><dd>{when(s.created)}</dd></div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <p className="cases-note users-note">{t.usersNote}</p>
          </>
        )}
      </div>
    </dialog>
  );
}
