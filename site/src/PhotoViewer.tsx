import { useEffect, useRef, useState } from 'react';
import { useText } from './i18n';

/** Фото людини на весь розмір. Під ним – «Змінити фото», якщо родовід можна змінювати. */
export function PhotoViewer({ url, name, onEdit, onClose }: {
  url: string; name: string;
  /** Немає – родовід лише для перегляду. */
  onEdit?: () => void;
  onClose: () => void;
}) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const finish = (then: () => void) => {
    dialog.current?.close();
    then();
  };

  return (
    <dialog ref={dialog} className="photo-viewer" aria-label={t.photoOf(name)}
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel={e => { e.preventDefault(); finish(onClose); }}
      // Натиск на затемнення поза вікном закриває його.
      onClick={e => { if (e.target === e.currentTarget) finish(onClose); }}>
      <div className="photo-viewer-body">
        {failed
          ? <p className="photo-viewer-missing">{t.photoMissing}</p>
          : <img src={url} alt={name} onError={() => setFailed(true)} />}
        <p className="photo-viewer-name">{name}</p>
        <div className="photo-viewer-actions">
          {onEdit && <button type="button" className="round-button" onClick={() => finish(onEdit)}>{t.changePhoto}</button>}
          <button type="button" className="round-button" onClick={() => finish(onClose)}>{t.close}</button>
        </div>
      </div>
    </dialog>
  );
}
