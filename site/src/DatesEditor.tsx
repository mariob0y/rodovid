import { useEffect, useRef, useState } from 'react';
import { buildGedDate, MONTH_NAMES, parseGedDate, previewDate, type DateForm, type DateMode, type EventTag } from './dateEdit';

const MODES: [DateMode, string][] = [
  ['exact', 'Точна дата'],
  ['about', 'Приблизно (бл.)'],
  ['before', 'Не пізніше (до)'],
  ['after', 'Не раніше (після)'],
  ['text', 'Своїми словами'],
  ['unknown', 'Невідомо'],
];

/**
 * Форма дат народження й смерті. Значення у файлі – GEDCOM (9 SEP 2023, ABT 1857, (31.12.????));
 * тут їх вводять звичайними полями, а внизу видно, як дату буде показано на сайті.
 * Надсилаємо лише те, що змінили: незмінене у файлі лишається байт у байт.
 */
export function DatesEditor({ name, dates, died, onSave, onClose }: {
  name: string;
  /** Як записано у файлі. */
  dates: { BIRT?: string; DEAT?: string };
  /** Чи є запис про смерть. Якщо ні, смерть додають позначкою «Людина померла». */
  died: boolean;
  onSave: (dates: Partial<Record<EventTag, string>>) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initial] = useState(() => ({ BIRT: parseGedDate(dates.BIRT), DEAT: parseGedDate(dates.DEAT) }));
  const [forms, setForms] = useState(initial);
  const [dead, setDead] = useState(died);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const close = () => {
    if (busy) return;
    dialog.current?.close();
    onClose();
  };

  const save = async () => {
    if (busy) return;
    const today = new Date();
    const changes: Partial<Record<EventTag, string>> = {};
    const values: Partial<Record<EventTag, string>> = {};
    for (const tag of ['BIRT', 'DEAT'] as const) {
      if (tag === 'DEAT' && !dead) continue;
      const built = buildGedDate(forms[tag], today);
      if ('error' in built) return setError(`${tag === 'BIRT' ? 'Народження' : 'Смерть'}: ${built.error}`);
      values[tag] = built.value;
      const changed = JSON.stringify(forms[tag]) !== JSON.stringify(initial[tag]) || (tag === 'DEAT' && !died);
      if (changed) changes[tag] = built.value;
    }
    const [b, d] = [forms.BIRT.year, forms.DEAT.year].map(y => Number(y) || undefined);
    if (dead && b && d && d < b) return setError('Рік смерті раніший за рік народження.');
    if (!Object.keys(changes).length) return close();
    setBusy(true);
    setError('');
    try {
      await onSave(changes);
      dialog.current?.close();
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Не вдалося зберегти дати.');
      setBusy(false);
    }
  };

  const set = (tag: EventTag) => (patch: Partial<DateForm>) => {
    setError('');
    setForms(f => ({ ...f, [tag]: { ...f[tag], ...patch } }));
  };

  return (
    <dialog ref={dialog} className="photo-editor dates-editor" aria-labelledby="dates-editor-title"
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel={e => { e.preventDefault(); close(); }}>
      <h2 id="dates-editor-title">Дати життя</h2>
      <p className="photo-editor-name">{name}</p>

      <DateFields tag="BIRT" title="Народження" form={forms.BIRT} onChange={set('BIRT')} />
      {died ? (
        <DateFields tag="DEAT" title="Смерть" form={forms.DEAT} onChange={set('DEAT')} />
      ) : (
        <fieldset className="date-event">
          <legend>Смерть</legend>
          <label className="date-check">
            <input type="checkbox" checked={dead} onChange={e => { setDead(e.target.checked); setError(''); }} />
            Людина померла
          </label>
          {dead && <DateFields tag="DEAT" form={forms.DEAT} onChange={set('DEAT')} />}
        </fieldset>
      )}

      {error && <p className="photo-editor-error" role="alert">{error}</p>}
      <div className="photo-editor-actions">
        <button type="button" className="round-button" onClick={close} disabled={busy}>Скасувати</button>
        <button type="button" className="round-button primary-button" onClick={save} disabled={busy}>
          {busy ? 'Зберігаю…' : 'Зберегти'}
        </button>
      </div>
    </dialog>
  );
}

/** Поля однієї дати. Без title – усередині чужого fieldset (смерть після позначки). */
function DateFields({ tag, title, form, onChange }: {
  tag: EventTag; title?: string; form: DateForm; onChange: (patch: Partial<DateForm>) => void;
}) {
  const id = (k: string) => `date-${tag}-${k}`;
  const parts = form.mode !== 'text' && form.mode !== 'unknown';
  const body = (
    <>
      <label className="date-label" htmlFor={id('mode')}>Точність</label>
      <select id={id('mode')} className="date-input" value={form.mode}
        onChange={e => onChange({ mode: e.target.value as DateMode })}>
        {MODES.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
      </select>
      {parts && (
        <div className="date-parts">
          <label className="date-label" htmlFor={id('day')}>День</label>
          <label className="date-label" htmlFor={id('month')}>Місяць</label>
          <label className="date-label" htmlFor={id('year')}>Рік</label>
          <input id={id('day')} className="date-input" inputMode="numeric" maxLength={2} autoComplete="off"
            value={form.day} onChange={e => onChange({ day: e.target.value.replace(/\D/g, '') })} />
          <select id={id('month')} className="date-input" value={form.month} onChange={e => onChange({ month: e.target.value })}>
            <option value="">—</option>
            {MONTH_NAMES.map((m, k) => <option key={m} value={String(k + 1)}>{m}</option>)}
          </select>
          <input id={id('year')} className="date-input" inputMode="numeric" maxLength={4} autoComplete="off"
            value={form.year} onChange={e => onChange({ year: e.target.value.replace(/\D/g, '') })} />
        </div>
      )}
      {form.mode === 'text' && (
        <>
          <label className="date-label" htmlFor={id('text')}>Як записати</label>
          <input id={id('text')} className="date-input" maxLength={60} autoComplete="off" placeholder="напр. 1850-ті"
            value={form.text} onChange={e => onChange({ text: e.target.value })} />
        </>
      )}
      <p className="date-preview">На сайті: <strong>{previewDate(form)}</strong></p>
    </>
  );
  return title ? <fieldset className="date-event"><legend>{title}</legend>{body}</fieldset> : body;
}
