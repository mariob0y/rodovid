import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { canvasSize, parsePageInput, ZOOM_STEPS } from './documents';
import { useText } from './i18n';

/**
 * pdf.js (Mozilla) – лише коли людина відкриває документ: він великий, а потрібен не щоразу.
 * Збірка legacy – щоб працювало й на старших телефонах. Усе своє, з нашого сайту (правило 4 CLAUDE.md).
 */
async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

/** Найширша сторінка на великому екрані: ширше читати незручно, далі – кнопка «Збільшити». */
const MAX_FIT_WIDTH = 960;
/** Відступ навколо сторінок. */
const PAD = 12;
/** Ширина прев'ю сторінки праворуч: на великому екрані й на телефоні. */
const THUMB_WIDTH = 116;
const THUMB_WIDTH_NARROW = 84;
/** Вужче за це – телефон: прев'ю ховаються за кнопкою й лягають поверх сторінок. */
const NARROW = '(max-width: 799px)';

function useMedia(query: string): boolean {
  const [hit, setHit] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setHit(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return hit;
}

/**
 * Документ PDF на весь екран: сторінки одна під одною, «Збільшити»/«Зменшити», перехід до сторінки за номером,
 * прев'ю сторінок праворуч і «Завантажити». Фон – напівпрозоре скло: під ним розмито видно родовід.
 * Сторінки беремо із сервера частинами й малюємо лише ті, що поруч із видимими: справа на сотню аркушів
 * не займає ні всього трафіку, ні всієї пам'яті телефона. Прев'ю – так само, лише ті, що видно в смузі.
 */
export function DocumentViewer({ url, title, fileName, initialPage, onClose }: {
  url: string; title: string;
  /** Назва файлу для «Завантажити». */
  fileName: string;
  /** Номер сторінки, на якій одразу відкрити документ (з 1). */
  initialPage?: number;
  onClose: () => void;
}) {
  const t = useText();
  const narrow = useMedia(NARROW);
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  /** Те саме вікно гортання – для сторінок: вони стежать, чи видно їх у ньому. */
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const thumbs = useRef<HTMLElement | null>(null);
  const [thumbsRoot, setThumbsRoot] = useState<HTMLElement | null>(null);
  /** Прев'ю: на великому екрані відкриті одразу, на телефоні – за кнопкою. */
  const [thumbsOpen, setThumbsOpen] = useState(() => !window.matchMedia(NARROW).matches);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  /** Висота до ширини першої сторінки: такими малюємо сторінки, доки їх ще не прочитано. */
  const [ratio, setRatio] = useState(Math.SQRT2);
  const [zoomAt, setZoomAt] = useState(0);
  /** Ширина сторінки при масштабі 1: на всю ширину вікна. */
  const [fitWidth, setFitWidth] = useState(0);
  const [current, setCurrent] = useState(1);
  /** Що людина зараз пише в полі номера сторінки; null – поле показує поточну сторінку. */
  const [typed, setTyped] = useState<string | null>(null);
  /** Те саме для обробників, що спрацьовують в одному кадрі (Enter, потім втрата фокуса). */
  const typedNow = useRef<string | null>(null);
  const type = (value: string | null) => { typedNow.current = value; setTyped(value); };
  /** Точка, яка після зміни масштабу має лишитися там само (частки ширини й висоти вмісту). */
  const anchor = useRef<{ x: number; y: number } | null>(null);
  /** Запам'ятати, яка точка документа зараз посередині вікна. Вікно, а не стан React: рахуємо до зміни розмірів. */
  function keepPlace() {
    const el = scroller.current;
    if (!el || !el.scrollHeight || anchor.current) return;
    anchor.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    };
  }

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  useEffect(() => {
    let task: PDFDocumentLoadingTask | undefined;
    let stop = false;
    loadPdfjs()
      .then(pdfjs => {
        if (stop) return null;
        task = pdfjs.getDocument({
          url,
          // Частинами по 512 КБ і лише те, що треба показати: без фонового завантаження всієї справи
          // (disableStream – інакше перший запит тягне весь файл, хоч сервер і вміє частинами).
          rangeChunkSize: 512 * 1024,
          disableAutoFetch: true,
          disableStream: true,
          // Більшість сканів – звичайні JPEG, але літери бувають окремим шаром CCITT, JBIG2 чи JPEG 2000. Без розкодувальника
          // pdf.js мовчки пропускає такий шар. WebAssembly потребує дозволу в CSP, тому беремо варіант на JavaScript
          // (pdfDecoders у vite.config.ts).
          useWasm: false,
          wasmUrl: new URL(`/assets/pdf-${pdfjs.version}/`, location.href).href,
        });
        return task.promise;
      })
      .then(async d => {
        if (!d || stop) return;
        const first = (await d.getPage(1)).getViewport({ scale: 1 });
        if (stop) return;
        setRatio(first.height / first.width);
        setDoc(d);
      })
      .catch(e => {
        if (stop) return;
        console.error('[rodovid] документ не відкрився:', e);
        setFailed(true);
      });
    return () => {
      stop = true;
      void task?.destroy();
    };
  }, [url]);

  // Ширина вікна змінюється (поворот телефона, відкрили прев'ю) – сторінки знову на всю ширину.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const fit = () => {
      const next = Math.max(0, Math.min(MAX_FIT_WIDTH, el.clientWidth - 2 * PAD));
      setFitWidth(prev => {
        if (prev !== next && prev > 0) keepPlace();
        return next;
      });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoom = ZOOM_STEPS[zoomAt];
  const pageWidth = Math.round(fitWidth * zoom);

  const changeZoom = (step: number) => {
    const next = Math.max(0, Math.min(ZOOM_STEPS.length - 1, zoomAt + step));
    if (next === zoomAt) return;
    keepPlace();
    setZoomAt(next);
  };
  // Після зміни масштабу чи ширини вікна (поворот телефона) та сама точка документа – посередині вікна.
  useLayoutEffect(() => {
    const el = scroller.current, a = anchor.current;
    if (!el || !a) return;
    anchor.current = null;
    el.scrollLeft = a.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = a.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoomAt, fitWidth]);

  /** Номер сторінки, що займає верхню третину вікна. */
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const line = el.getBoundingClientRect().top + el.clientHeight / 3;
    const pages = el.querySelectorAll<HTMLElement>('.doc-page');
    for (let k = 0; k < pages.length; k++) {
      if (pages[k].getBoundingClientRect().bottom > line) { setCurrent(k + 1); return; }
    }
  };

  /** Стрибнути до сторінки: її верх – під панеллю. Одразу, без плавного гортання: інакше малювалися б усі сторінки дорогою. */
  const goTo = (no: number) => {
    const el = scroller.current;
    const page = el?.querySelectorAll<HTMLElement>('.doc-page')[no - 1];
    if (!el || !page) return;
    el.scrollTop = page.offsetTop - PAD;
    setCurrent(no);
  };

  /** Відкриваємо одразу на потрібній сторінці (наприклад, на сторінці родича в ешелонному списку). */
  const jumpedFor = useRef<PDFDocumentProxy | null>(null);
  useLayoutEffect(() => {
    if (!doc || !pageWidth || jumpedFor.current === doc) return;
    jumpedFor.current = doc;
    const no = initialPage && initialPage > 1 ? Math.min(doc.numPages, initialPage) : 1;
    if (no > 1) goTo(no);
  }, [doc, pageWidth, initialPage]);

  const commitTyped = () => {
    const value = typedNow.current;
    type(null);
    if (value === null || !doc) return;
    const no = parsePageInput(value, doc.numPages);
    if (no !== null) goTo(no);
  };

  // Поточна сторінка завжди видна серед прев'ю: якщо вийшла за край смуги – смуга підкручується до неї.
  useEffect(() => {
    const strip = thumbs.current;
    const item = strip?.querySelectorAll<HTMLElement>('.doc-thumb')[current - 1];
    if (!strip || !item) return;
    const top = item.offsetTop, bottom = top + item.offsetHeight;
    if (top < strip.scrollTop || bottom > strip.scrollTop + strip.clientHeight) {
      strip.scrollTop = top - (strip.clientHeight - item.offsetHeight) / 2;
    }
  }, [current, thumbsOpen, doc]);

  const finish = () => {
    dialog.current?.close();
    onClose();
  };

  const thumbWidth = narrow ? THUMB_WIDTH_NARROW : THUMB_WIDTH;

  return (
    <dialog ref={dialog} className="doc-viewer" aria-label={t.documentOf(title)}
      onKeyDown={e => {
        if (e.key === 'Escape') e.stopPropagation();
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === '+' || e.key === '=') { e.preventDefault(); changeZoom(1); }
        if (e.key === '-') { e.preventDefault(); changeZoom(-1); }
      }}
      onCancel={e => { e.preventDefault(); finish(); }}>
      <div className="doc-bar">
        <p className="doc-title">{title}</p>
        <div className="doc-tools">
          <button type="button" className="round-button doc-zoom" onClick={() => changeZoom(-1)} disabled={!doc || zoomAt === 0}
            aria-label={t.zoomOut} title={t.zoomOut}>−</button>
          <button type="button" className="round-button doc-zoom" onClick={() => changeZoom(1)} disabled={!doc || zoomAt === ZOOM_STEPS.length - 1}
            aria-label={t.zoomIn} title={t.zoomIn}>+</button>
          {doc && (
            <form className="doc-page-no" onSubmit={e => {
              e.preventDefault();
              commitTyped();
              // Ховає клавіатуру телефона: сторінку вже видно.
              e.currentTarget.querySelector('input')?.blur();
            }}>
              <input className="doc-page-input" type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="go"
                autoComplete="off" aria-label={t.pageNumber(doc.numPages)} title={t.pageNumber(doc.numPages)}
                size={Math.max(2, String(doc.numPages).length)}
                value={typed ?? String(current)}
                onFocus={e => { type(String(current)); e.currentTarget.select(); }}
                onChange={e => type(e.currentTarget.value.replace(/\D/g, ''))}
                onBlur={commitTyped}
                onKeyDown={e => {
                  // Escape – передумали: поле знову показує поточну сторінку, переглядач лишається відкритим.
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); type(null); e.currentTarget.blur(); }
                }} />
              <span aria-hidden="true">{t.pageTotal(doc.numPages)}</span>
            </form>
          )}
          <a className="round-button doc-download" href={url} download={fileName} aria-label={t.downloadOf(title)} title={t.download}>
            <DownloadIcon /> <span className="doc-download-text">{t.download}</span>
          </a>
        </div>
        <button type="button" className="round-button doc-thumbs-toggle" onClick={() => setThumbsOpen(v => !v)}
          disabled={!doc} aria-pressed={thumbsOpen} aria-label={t.pagePreviews} title={t.pagePreviews}>
          <PagesIcon />
        </button>
        <button type="button" className="round-button doc-close" onClick={finish} aria-label={t.close} title={t.close}>×</button>
      </div>
      <div className="doc-body">
        <div ref={el => { scroller.current = el; setScrollRoot(el); }} className="doc-pages" onScroll={onScroll} style={{ padding: PAD }}>
          {failed ? (
            <p className="doc-message">{t.documentFailed}</p>
          ) : !doc ? (
            <p className="doc-message" role="status">{t.documentLoading}</p>
          ) : pageWidth > 0 && Array.from({ length: doc.numPages }, (_, k) => (
            <PageView key={k} doc={doc} no={k + 1} width={pageWidth} ratio={ratio} root={scrollRoot} label={t.pageLabel(k + 1)} />
          ))}
        </div>
        {doc && thumbsOpen && (
          <nav ref={el => { thumbs.current = el; setThumbsRoot(el); }} className="doc-thumbs" aria-label={t.pagePreviews}>
            {Array.from({ length: doc.numPages }, (_, k) => (
              <button key={k} type="button" className="doc-thumb" aria-current={current === k + 1 ? 'page' : undefined}
                aria-label={t.goToPage(k + 1)}
                onClick={() => { goTo(k + 1); if (narrow) setThumbsOpen(false); }}>
                <PageView doc={doc} no={k + 1} width={thumbWidth} ratio={ratio} root={thumbsRoot} margin="50% 0px" className="doc-thumb-page" />
                <span className="doc-thumb-no">{k + 1}</span>
              </button>
            ))}
          </nav>
        )}
      </div>
    </dialog>
  );
}

/**
 * Одна сторінка: поки далеко від екрана – порожня рамка потрібного розміру, поруч – намальована.
 * Те саме і для прев'ю, лише менше й без власної назви (її має кнопка навколо).
 */
function PageView({ doc, no, width, ratio, root, label, margin = '150% 0px', className = 'doc-page' }: {
  doc: PDFDocumentProxy; no: number; width: number; ratio: number; root: HTMLElement | null;
  label?: string;
  /** Наскільки заздалегідь малювати, поза видимим. */
  margin?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  /** Справжня висота до ширини цієї сторінки, щойно її прочитано. */
  const [own, setOwn] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || !root) return;
    // Сторінки малюємо заздалегідь на півтора екрана вгору й униз, щоб під час гортання вони вже були.
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root, rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [root, margin]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (!near) {
      // Далеко від екрана – звільняємо пам'ять полотна (iPhone інакше зупиняє малювання).
      for (const c of el.querySelectorAll('canvas')) { c.width = 0; c.height = 0; }
      el.replaceChildren();
      return;
    }
    let task: RenderTask | undefined;
    let stop = false;
    doc.getPage(no).then(page => {
      if (stop) return;
      const base = page.getViewport({ scale: 1 });
      const r = base.height / base.width;
      setOwn(r);
      const size = canvasSize(width, r, window.devicePixelRatio || 1);
      // Нове полотно поверх старого лише тоді, коли воно готове: під час зміни масштабу сторінка не блимає.
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      task = page.render({ canvas, viewport: page.getViewport({ scale: size.width / base.width }) });
      return task.promise.then(() => {
        if (stop) return;
        for (const c of el.querySelectorAll('canvas')) { c.width = 0; c.height = 0; }
        el.replaceChildren(canvas);
      });
    }).catch(e => {
      if (!stop && (e as { name?: string })?.name !== 'RenderingCancelledException') console.error('[rodovid] сторінка не намалювалася:', e);
    });
    return () => {
      stop = true;
      task?.cancel();
    };
  }, [near, width, doc, no]);

  return (
    <div ref={box} className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ width, height: Math.round(width * (own ?? ratio)) }} />
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
    </svg>
  );
}

/** Стовпчик аркушів – «прев'ю сторінок». */
function PagesIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="4" y="3" width="7" height="8" rx="1.2" />
      <rect x="4" y="13" width="7" height="8" rx="1.2" />
      <path d="M14 5h6M14 8h4M14 15h6M14 18h4" strokeLinecap="round" />
    </svg>
  );
}
