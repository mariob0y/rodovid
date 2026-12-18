import { useEffect, useRef, useState } from 'react';
import { drawParams, edgeColor, hasEmptyEdges, MAX_ZOOM, minZoom, moveBy, START_VIEW, turnRight, zoomAt, type CropView } from './photoCrop';
import { decodeHeif, isHeif, looksLikeHeif } from './heic';
import { MAX_PHOTO_BYTES, MAX_SOURCE_BYTES, PHOTO_SIZE } from './photoEdit';

/** Більші фото одразу зменшуємо: рамка рухається плавно, а для 512×512 цього з запасом. */
const WORK_SIZE = 4096;
const WHITE = '#ffffff';
const mb = (bytes: number) => (bytes / 1024 / 1024).toLocaleString('uk-UA', { maximumFractionDigits: 1 });

/**
 * Форма фото людини: обрати файл, підігнати під круглу рамку, зберегти.
 * Фото обрізається й стискається тут, у браузері, до JPEG PHOTO_SIZE×PHOTO_SIZE;
 * на сервер іде лише результат (зазвичай 40–150 КБ), а не сам файл з телефона.
 */
export function PhotoEditor({ name, hasPhoto, onSave, onClose }: {
  name: string; hasPhoto: boolean;
  onSave: (photo: Blob) => Promise<void>;
  /** saved – фото збережено, а не скасовано. */
  onClose: (saved: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [pic, setPic] = useState<ImageBitmap | null>(null);
  const [view, setView] = useState<CropView>(START_VIEW);
  /** Колір країв фото – ним заливаємо порожнє місце, коли фото менше за рамку. */
  const [edge, setEdge] = useState(WHITE);
  const [fillMode, setFillMode] = useState<'edge' | 'white'>('edge');
  const fill = fillMode === 'edge' ? edge : WHITE;
  const [frame, setFrame] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Фото відкривається (HEIC розкодовується кілька секунд). */
  const [opening, setOpening] = useState(false);
  const w = pic?.width ?? 1;
  const h = pic?.height ?? 1;

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  useEffect(() => () => pic?.close(), [pic]);

  // Розмір рамки на екрані (на телефоні вона менша).
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setFrame(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [pic]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !pic || !frame) return;
    const px = Math.round(frame * devicePixelRatio);
    if (el.width !== px) { el.width = px; el.height = px; }
    const ctx = el.getContext('2d');
    if (ctx) draw(ctx, pic, view, px, fill);
  }, [pic, view, frame, fill]);

  // Коліщатко миші: наближає до точки під курсором і не гортає сторінку.
  useEffect(() => {
    const el = frameRef.current;
    if (!el || !pic) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = at(el, e);
      setView(v => zoomAt(v, pic.width, pic.height, Math.exp(-e.deltaY * 0.0015), p.x, p.y));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [pic]);

  const choose = async (file?: File) => {
    if (!file || busy || opening) return;
    setError('');
    if (file.type && !file.type.startsWith('image/') && !looksLikeHeif(file)) {
      return setError('Це не фото. Оберіть файл JPG, PNG, WebP або HEIC.');
    }
    if (file.size > MAX_SOURCE_BYTES) {
      return setError(`Файл завеликий: ${mb(file.size)} МБ. Оберіть фото до ${mb(MAX_SOURCE_BYTES)} МБ.`);
    }
    setOpening(true);
    try {
      const next = await loadPicture(file);
      setPic(next);
      setEdge(pictureEdgeColor(next));
      setView(START_VIEW);
    } catch {
      setError('Не вдалося відкрити це фото. Спробуйте JPG або PNG.');
    } finally {
      setOpening(false);
    }
  };

  const close = () => {
    if (busy) return;
    dialog.current?.close(); // повертає фокус на кнопку, що відкрила форму
    onClose(false);
  };

  const save = async () => {
    if (!pic || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSave(await encode(pic, view, fill));
      dialog.current?.close();
      onClose(true);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Не вдалося зберегти фото.');
      setBusy(false);
    }
  };

  const zoomBy = (factor: number) => setView(v => zoomAt(v, w, h, factor));

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const all = pointers.current;
    const prev = all.get(e.pointerId);
    if (!prev || !frame) return;
    const cur = { x: e.clientX, y: e.clientY };
    all.set(e.pointerId, cur);
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1];
    if (!other) {
      setView(v => moveBy(v, w, h, (cur.x - prev.x) / frame, (cur.y - prev.y) / frame));
      return;
    }
    // Два пальці: розвести – наблизити довкола точки між ними; рухати разом – посунути.
    const d0 = Math.hypot(prev.x - other.x, prev.y - other.y);
    const d1 = Math.hypot(cur.x - other.x, cur.y - other.y);
    const mid = at(e.currentTarget, { clientX: (cur.x + other.x) / 2, clientY: (cur.y + other.y) / 2 });
    setView(v => moveBy(zoomAt(v, w, h, d0 > 0 ? d1 / d0 : 1, mid.x, mid.y), w, h,
      (cur.x - prev.x) / 2 / frame, (cur.y - prev.y) / 2 / frame));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => { pointers.current.delete(e.pointerId); };

  const onFrameKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    if (moves[e.key]) setView(v => moveBy(v, w, h, ...moves[e.key]));
    else if (e.key === '+' || e.key === '=') zoomBy(1.1);
    else if (e.key === '-' || e.key === '_') zoomBy(1 / 1.1);
    else return;
    e.preventDefault();
  };

  return (
    <dialog ref={dialog} className="photo-editor" aria-labelledby="photo-editor-title"
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel={e => { e.preventDefault(); close(); }}
      onDragOver={e => e.preventDefault()}
      onDrop={e => { e.preventDefault(); void choose(e.dataTransfer.files[0]); }}>
      <h2 id="photo-editor-title">{hasPhoto ? 'Замінити фото' : 'Додати фото'}</h2>
      <p className="photo-editor-name">{name}</p>
      <input ref={input} type="file" accept="image/*,.heic,.heif" hidden
        onChange={e => { void choose(e.target.files?.[0]); e.target.value = ''; }} />

      {opening ? (
        <div className="loading loading-now photo-opening" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>Відкриваю фото…</span>
        </div>
      ) : pic ? (
        <>
          <div ref={frameRef} className="crop-frame" tabIndex={0} role="group"
            aria-label="Рамка фото. Стрілки посувають фото, плюс і мінус наближають."
            onPointerDown={onPointerDown} onPointerMove={onPointerMove}
            onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onFrameKey}>
            <canvas ref={canvas} aria-hidden="true" />
            <div className="crop-mask" aria-hidden="true" />
          </div>
          <div className="crop-zoom">
            <button type="button" className="round-button" aria-label="Віддалити" onClick={() => zoomBy(1 / 1.25)}>−</button>
            <input type="range" aria-label="Масштаб" min={Math.log(minZoom(w, h))} max={Math.log(MAX_ZOOM)} step={0.01}
              value={Math.log(view.zoom)} aria-valuetext={`${Math.round(view.zoom * 100)}%`}
              onChange={e => { const z = Math.exp(Number(e.target.value)); setView(v => zoomAt(v, w, h, z / v.zoom)); }} />
            <button type="button" className="round-button" aria-label="Наблизити" onClick={() => zoomBy(1.25)}>+</button>
          </div>
          <p className="photo-editor-help">
            Посуньте фото пальцем чи мишею, щоб обличчя було в колі. Наблизити чи віддалити можна повзунком, коліщатком миші або двома пальцями.
            Якщо віддалити більше, ніж дозволяє фото, краї заповнить фон.
          </p>
          {hasEmptyEdges(view, w, h) && (
            <div className="crop-fill" role="group" aria-label="Фон довкола фото">
              <span>Фон:</span>
              <button type="button" className="round-button" aria-pressed={fillMode === 'edge'} onClick={() => setFillMode('edge')}>
                <span className="crop-swatch" style={{ background: edge }} aria-hidden="true" />Як краї фото
              </button>
              <button type="button" className="round-button" aria-pressed={fillMode === 'white'} onClick={() => setFillMode('white')}>
                <span className="crop-swatch" style={{ background: WHITE }} aria-hidden="true" />Білий
              </button>
            </div>
          )}
          <div className="crop-tools">
            <button type="button" className="round-button" onClick={() => setView(v => turnRight(v, w, h))}>Повернути</button>
            <button type="button" className="round-button" onClick={() => setView(START_VIEW)}>Як було</button>
            <button type="button" className="round-button" onClick={() => input.current?.click()}>Інше фото</button>
          </div>
        </>
      ) : (
        <div className="crop-empty">
          <button type="button" className="round-button" onClick={() => input.current?.click()}>Обрати фото</button>
          <p>Або перетягніть файл сюди. JPG, PNG, WebP чи HEIC, до {mb(MAX_SOURCE_BYTES)} МБ.</p>
          <p>Сайт сам зменшить фото до {PHOTO_SIZE}×{PHOTO_SIZE} точок.</p>
        </div>
      )}

      {error && <p className="photo-editor-error" role="alert">{error}</p>}
      <div className="photo-editor-actions">
        <button type="button" className="round-button" onClick={close} disabled={busy}>Скасувати</button>
        <button type="button" className="round-button primary-button" onClick={save} disabled={!pic || busy || opening}>
          {busy ? 'Зберігаю…' : 'Зберегти'}
        </button>
      </div>
    </dialog>
  );
}

/** Точка відносно центру рамки, у частках її ширини. */
function at(el: Element, e: { clientX: number; clientY: number }) {
  const r = el.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 };
}

/** fill – тло під фото: видно там, де фото менше за рамку. */
function draw(ctx: CanvasRenderingContext2D, pic: ImageBitmap, view: CropView, size: number, fill: string) {
  const p = drawParams(view, pic.width, pic.height, size);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = WHITE; // прозоре в PNG стане білим, а не чорним
  ctx.fillRect(0, 0, size, size);
  if (fill !== WHITE && hasEmptyEdges(view, pic.width, pic.height)) {
    // Тло лише довкола фото: під самим фото лишається біле, щоб прозорі місця PNG не змінили колір.
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.translate(p.cx, p.cy);
    ctx.rotate(p.angle);
    ctx.scale(p.scale, p.scale);
    ctx.fillStyle = WHITE;
    ctx.fillRect(-pic.width / 2, -pic.height / 2, pic.width, pic.height);
    ctx.restore();
  }
  ctx.translate(p.cx, p.cy);
  ctx.rotate(p.angle);
  ctx.scale(p.scale, p.scale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic, -pic.width / 2, -pic.height / 2);
}

/** Фото з урахуванням повороту з камери (EXIF), не більше WORK_SIZE по довшому боці. */
async function loadPicture(file: File): Promise<ImageBitmap> {
  const full = await openImage(file);
  const longest = Math.max(full.width, full.height);
  if (longest <= WORK_SIZE) return full;
  const k = WORK_SIZE / longest;
  const small = await createImageBitmap(full, {
    resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high',
  });
  full.close();
  return small;
}

/** Спершу браузер сам (Safari вміє й HEIC); не вийшло, а файл – HEIC, то розкодовуємо його тут (heic.ts). */
async function openImage(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isHeif(bytes.subarray(0, 64))) throw e;
    // Поворот уже зроблено в decodeHeif; EXIF вдруге не застосовуємо.
    return createImageBitmap(await decodeHeif(bytes), { imageOrientation: 'none' });
  }
}

/** Колір країв фото за зменшеною копією (досить кількох тисяч точок). */
function pictureEdgeColor(pic: ImageBitmap): string {
  const k = Math.min(1, 96 / Math.max(pic.width, pic.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(pic.width * k));
  c.height = Math.max(1, Math.round(pic.height * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return WHITE;
  ctx.drawImage(pic, 0, 0, c.width, c.height);
  return edgeColor(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}

async function encode(pic: ImageBitmap, view: CropView, fill: string): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = c.height = PHOTO_SIZE;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Браузер не зміг підготувати фото.');
  draw(ctx, pic, view, PHOTO_SIZE, fill);
  for (const quality of [0.86, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
  }
  throw new Error('Не вдалося стиснути фото.');
}
