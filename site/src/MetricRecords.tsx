import { useEffect, useRef, useState } from 'react';
import { hostOf, ZOOM_STEPS } from './documents';
import { useText } from './i18n';
import type { MetricRecord } from './metrics';
import { photoUrl } from './photo';

/** Записи з метричних книг у картці людини: про що, де лежить, скріншот і посилання. */
export function MetricRecords({ records, onEdit }: {
  records: MetricRecord[];
  /** Немає – родовід лише для перегляду. */
  onEdit?: (record: MetricRecord) => void;
}) {
  const t = useText();
  const [open, setOpen] = useState<MetricRecord | null>(null);
  return (
    <>
      <ul className="metric-list">
        {records.map((r, k) => {
          const image = photoUrl(r.image || undefined);
          return (
            <li key={k} className="metric-card">
              {/* У розділі «Родинні речі» назва розділу вже каже, що це. */}
              {r.kind !== 'keepsake' && <p className="metric-kind">{t.metricKinds[r.kind]}</p>}
              {r.ref && <p className="metric-ref">{r.ref}</p>}
              {image && <ScanButton url={image} label={r.kind === 'keepsake' ? t.openKeepsake : t.openMetricScan(t.metricKinds[r.kind])} onOpen={() => setOpen(r)} />}
              {r.url && (
                // Посилання відкривається лише з натиску людини, у новій вкладці; сайт сам нічого не завантажує.
                <a className="source-link" href={r.url} target="_blank" rel="noopener noreferrer">
                  {t.openMetric} <span className="source-host">{hostOf(r.url)}</span>
                </a>
              )}
              {onEdit && <button type="button" className="round-button" onClick={() => onEdit(r)}>{t.changeMetric}</button>}
            </li>
          );
        })}
      </ul>
      {open && (
        <ScanViewer url={photoUrl(open.image)!} title={[t.metricKinds[open.kind], open.ref].filter(Boolean).join('. ')}
          onClose={() => setOpen(null)} />
      )}
    </>
  );
}

function ScanButton({ url, label, onOpen }: { url: string; label: string; onOpen: () => void }) {
  const t = useText();
  const [failed, setFailed] = useState<string>();
  if (failed === url) return <p className="panel-empty">{t.metricScanMissing}</p>;
  return (
    <button type="button" className="metric-scan" onClick={onOpen} aria-label={label} title={label}>
      <img src={url} alt="" loading="lazy" onError={() => setFailed(url)} />
    </button>
  );
}

/** Скріншот на весь екран: спершу на всю ширину, далі можна збільшувати – рукопис буває дрібний. */
function ScanViewer({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [zoomAt, setZoomAt] = useState(0);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const finish = () => {
    dialog.current?.close();
    onClose();
  };
  const changeZoom = (by: number) => {
    const next = Math.max(0, Math.min(ZOOM_STEPS.length - 1, zoomAt + by));
    if (next === zoomAt) return;
    const el = body.current;
    const k = ZOOM_STEPS[next] / ZOOM_STEPS[zoomAt];
    // Те, що було посередині екрана, посередині й лишається.
    const x = el ? (el.scrollLeft + el.clientWidth / 2) * k : 0, y = el ? (el.scrollTop + el.clientHeight / 2) * k : 0;
    setZoomAt(next);
    requestAnimationFrame(() => el?.scrollTo(x - el.clientWidth / 2, y - el.clientHeight / 2));
  };

  return (
    <dialog ref={dialog} className="doc-viewer" aria-label={title}
      onKeyDown={e => {
        if (e.key === 'Escape') e.stopPropagation();
        if (e.key === '+' || e.key === '=') { e.preventDefault(); changeZoom(1); }
        if (e.key === '-') { e.preventDefault(); changeZoom(-1); }
      }}
      onCancel={e => { e.preventDefault(); finish(); }}>
      <div className="doc-bar">
        <p className="doc-title">{title}</p>
        <div className="doc-tools">
          <button type="button" className="round-button doc-zoom" onClick={() => changeZoom(-1)} disabled={zoomAt === 0}
            aria-label={t.zoomOut} title={t.zoomOut}>−</button>
          <button type="button" className="round-button doc-zoom" onClick={() => changeZoom(1)} disabled={zoomAt === ZOOM_STEPS.length - 1}
            aria-label={t.zoomIn} title={t.zoomIn}>+</button>
        </div>
        <button type="button" className="round-button doc-close" onClick={finish} aria-label={t.close} title={t.close}>×</button>
      </div>
      <div ref={body} className="doc-pages metric-scroll" tabIndex={0} role="group" aria-label={title}>
        <img src={url} alt={title} style={{ width: `${ZOOM_STEPS[zoomAt] * 100}%` }} />
      </div>
    </dialog>
  );
}
