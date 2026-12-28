import { useEffect, useRef, useState } from 'react';
import { looksLikeHeif } from './heic';
import { isMetricUrl, MAX_REF, MAX_SCAN_BYTES, MAX_SCAN_SIDE, type MetricKind, type MetricRecord } from './metrics';
import { MAX_SOURCE_BYTES } from './photoEdit';
import { photoUrl } from './photo';
import { loadPicture } from './pictureFile';

const KINDS: [MetricKind, string][] = [['birth', 'Народження (хрещення)'], ['marriage', 'Шлюб'], ['death', 'Смерть'], ['other', 'Інше'], ['keepsake', 'Родинна річ']];
const EMPTY: MetricRecord = { kind: 'birth', ref: '', url: '', image: '' };

/**
 * Форма запису з метричної книги: про що він, де лежить, посилання на сторінку й скріншот.
 * Скріншот можна обрати, перетягнути або вставити з буфера (Ctrl+V). На сервер іде JPEG до MAX_SCAN_SIDE точок.
 */
export function MetricEditor({ name, record, onSave, onClose }: {
  name: string;
  /** Запис, який змінюємо; null – новий. */
  record: MetricRecord | null;
  /** next = null – прибрати запис; scan – новий скріншот. */
  onSave: (next: MetricRecord | null, scan: Blob | null) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(record ?? EMPTY);
  const [scan, setScan] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  /** «Прибрати запис» питає ще раз: випадковий натиск нічого не стирає. */
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  useEffect(() => () => { if (scan) URL.revokeObjectURL(scan.url); }, [scan]);

  const set = (patch: Partial<MetricRecord>) => { setError(''); setForm(f => ({ ...f, ...patch })); };
  const close = () => {
    if (busy) return;
    dialog.current?.close();
    onClose();
  };

  const choose = async (file?: File | null) => {
    if (!file || busy || opening) return;
    setError('');
    if (file.type && !file.type.startsWith('image/') && !looksLikeHeif(file)) return setError('Це не зображення. Оберіть JPG, PNG, WebP або HEIC.');
    if (file.size > MAX_SOURCE_BYTES) return setError(`Файл завеликий. Оберіть зображення до ${MAX_SOURCE_BYTES / 1024 / 1024} МБ.`);
    setOpening(true);
    try {
      const blob = await encodeScan(file);
      setScan({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setError('Не вдалося відкрити це зображення. Спробуйте JPG або PNG.');
    } finally {
      setOpening(false);
    }
  };

  const send = async (next: MetricRecord | null) => {
    if (busy || opening) return;
    setBusy(true);
    setError('');
    try {
      await onSave(next, next && scan ? scan.blob : null);
      dialog.current?.close();
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Не вдалося зберегти запис.');
      setBusy(false);
    }
  };
  const save = () => {
    const next = { ...form, ref: form.ref.trim(), url: form.url.trim() };
    if (next.url && !isMetricUrl(next.url)) return setError('Посилання має починатися з https:// або http:// і бути без пробілів.');
    if (!next.url && !next.image && !scan) return setError('Додайте посилання або скріншот запису.');
    void send(next);
  };
  const thing = form.kind === 'keepsake';
  const picture = scan?.url ?? photoUrl(form.image || undefined);

  return (
    <dialog ref={dialog} className="photo-editor metric-editor" aria-labelledby="metric-editor-title"
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel={e => { e.preventDefault(); close(); }}
      onPaste={e => {
        const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
        if (file) { e.preventDefault(); void choose(file); }
      }}
      onDragOver={e => e.preventDefault()}
      // stopPropagation: інакше вікно сайту спробує відкрити файл як родовід.
      onDrop={e => { e.preventDefault(); e.stopPropagation(); void choose(e.dataTransfer.files[0]); }}>
      <h2 id="metric-editor-title">{thing ? 'Родинна річ' : record ? 'Змінити метричний запис' : 'Додати метричний запис'}</h2>
      <p className="photo-editor-name">{name}</p>
      <input ref={input} type="file" accept="image/*,.heic,.heif" hidden
        onChange={e => { void choose(e.target.files?.[0]); e.target.value = ''; }} />

      <label className="date-label" htmlFor="metric-kind">Про що запис</label>
      <select id="metric-kind" className="date-input" value={form.kind} onChange={e => set({ kind: e.target.value as MetricKind })}>
        {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      <label className="date-label" htmlFor="metric-ref">{thing ? 'Що це за річ' : 'Архів, справа, аркуш, номер запису'}</label>
      <input id="metric-ref" className="date-input" maxLength={MAX_REF} autoComplete="off"
        placeholder={thing ? 'напр. Дідів годинник' : 'напр. ЦДІАЛ, ф. 201, оп. 4а, спр. 1, арк. 2'} value={form.ref} onChange={e => set({ ref: e.target.value })} />
      <label className="date-label" htmlFor="metric-url">Посилання на запис</label>
      <input id="metric-url" className="date-input" type="url" inputMode="url" autoComplete="off" placeholder="https://"
        value={form.url} onChange={e => set({ url: e.target.value })} />

      <p className="date-label">{thing ? 'Фото' : 'Скріншот запису'}</p>
      {opening ? (
        <div className="loading loading-now photo-opening" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>Відкриваю зображення…</span>
        </div>
      ) : picture ? (
        <>
          <img className="metric-preview" src={picture} alt="Скріншот запису" />
          <div className="crop-tools">
            <button type="button" className="round-button" onClick={() => input.current?.click()}>Інший скріншот</button>
            <button type="button" className="round-button" onClick={() => { setScan(null); set({ image: '' }); }}>Без скріншота</button>
          </div>
        </>
      ) : (
        <div className="crop-empty">
          <button type="button" className="round-button" onClick={() => input.current?.click()}>Обрати скріншот</button>
          <p>Або вставте його з буфера (Ctrl+V) чи перетягніть сюди.</p>
        </div>
      )}

      {error && <p className="photo-editor-error" role="alert">{error}</p>}
      {removing ? (
        <div role="group" aria-label="Прибрати цей запис?">
          <p>Прибрати цей запис із картки?</p>
          <div className="photo-editor-actions">
            <button type="button" className="round-button" onClick={() => setRemoving(false)} disabled={busy}>Ні, лишити</button>
            <button type="button" className="round-button primary-button" onClick={() => void send(null)} disabled={busy}>
              {busy ? 'Прибираю…' : 'Так, прибрати'}
            </button>
          </div>
        </div>
      ) : (
        <div className="photo-editor-actions">
          {record && <button type="button" className="round-button" onClick={() => setRemoving(true)} disabled={busy}>Прибрати запис</button>}
          <button type="button" className="round-button" onClick={close} disabled={busy}>Скасувати</button>
          <button type="button" className="round-button primary-button" onClick={save} disabled={busy || opening}>
            {busy ? 'Зберігаю…' : 'Зберегти'}
          </button>
        </div>
      )}
    </dialog>
  );
}

/** JPEG без обрізання: рукопис має лишитися читабельним, тож стискаємо сильніше лише тоді, коли файл завеликий. */
async function encodeScan(file: Blob): Promise<Blob> {
  const pic = await loadPicture(file, MAX_SCAN_SIDE);
  const c = document.createElement('canvas');
  c.width = pic.width;
  c.height = pic.height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#ffffff'; // прозоре в PNG стане білим, а не чорним
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(pic, 0, 0);
  pic.close();
  for (const quality of [0.88, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_SCAN_BYTES) return blob;
  }
  throw new Error('too big');
}
