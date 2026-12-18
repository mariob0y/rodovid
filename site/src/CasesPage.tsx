import { useEffect, useMemo, useRef, useState } from 'react';
import type { gedcomToModel } from 'topola/gedcom';
import { collectCases, type CaseGroup } from './cases';
import { DocumentViewer } from './DocumentViewer';
import { documentFileName, documentUrl } from './documents';
import type { DocumentInfo, PersonExtras } from './gedcomExtras';
import { useText } from './i18n';
import { Relative } from './PersonPanel';

type Model = ReturnType<typeof gedcomToModel>;

/** «Справи репресованих»: які архівні справи вже є, а яких бракує, і хто в них записаний. Пункт меню бачить лише адмін. */
export function CasesPage({ model, extras, online, onPick, onClose }: {
  model: Model; extras: Map<string, PersonExtras>;
  /** Скани відкриваються лише з інтернетом. */
  online: boolean;
  onPick: (id: string) => void; onClose: () => void;
}) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<'cases' | 'people'>('cases');
  const [doc, setDoc] = useState<DocumentInfo | null>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    heading.current?.focus();
  }, []);

  const people = useMemo(() => new Map(model.indis.map(i => [i.id, i])), [model]);
  const { have, missing, unknown, all } = useMemo(() => {
    const s = collectCases(extras);
    const name = (id: string) => { const p = people.get(id); return `${p?.lastName ?? ''} ${p?.firstName ?? ''}`.trim(); };
    const byName = (ids: string[]) => [...ids].sort((a, b) => name(a).localeCompare(name(b), 'uk'));
    const sorted = (list: CaseGroup[]) => list.map(g => ({ ...g, people: byName(g.people) }));
    return { have: sorted(s.have), missing: sorted(s.missing), unknown: byName(s.unknown), all: byName(s.people) };
  }, [extras, people]);
  const casesOf = (id: string) => [...missing, ...have].filter(g => g.people.includes(id));

  const close = () => { dialog.current?.close(); onClose(); };
  const person = (id: string) => {
    const p = people.get(id);
    const married = (extras.get(id)?.marriedNames ?? []).filter(n => n !== p?.lastName);
    return <Relative key={id} person={p} note={married.length ? t.marriedNote(married.join(', ')) : ''} onSelect={i => { close(); onPick(i); }} />;
  };
  const badge = (g: CaseGroup) => (
    <span className={`case-badge ${g.documents.length ? 'case-have' : 'case-missing'}`}>{g.documents.length ? t.caseHave : t.caseMissing}</span>
  );
  const card = (g: CaseGroup) => (
    <li key={`${g.number}|${g.archive}`} className="case-card">
      <div className="case-head"><h4>{g.number}</h4>{badge(g)}</div>
      {g.archive && <p className="case-archive">{g.archive}</p>}
      {g.people.map(person)}
      {g.documents.length > 0 && (
        <ul className="panel-documents">
          {g.documents.map(d => documentUrl(d.file) && (
            <li key={d.file}>
              <button type="button" className="doc-open" disabled={!online} onClick={() => setDoc(d)} aria-label={t.documentOf(d.title)}>
                <span>{d.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
  const group = (title: string, list: CaseGroup[]) => list.length > 0 && (
    <section className="cases-group">
      <h3>{title} <span className="cases-count">{list.length}</span></h3>
      <ul className="cases-grid">{list.map(card)}</ul>
    </section>
  );

  return (
    <>
      <dialog ref={dialog} className="cases-page" aria-labelledby="cases-title"
        onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
        onCancel={e => { e.preventDefault(); close(); }}>
        <div className="cases-bar">
          <h2 id="cases-title" ref={heading} tabIndex={-1}>{t.cases}</h2>
          <button type="button" className="round-button search-close" onClick={close} aria-label={t.close}>×</button>
        </div>
        <div className="cases-body">
          <dl className="cases-stats">
            {([[t.repressedCount, all.length], [t.caseCount, have.length + missing.length], [t.casesHave, have.length],
              [t.casesMissing, missing.length], [t.casesUnknown, unknown.length]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <div className="cases-views" role="group" aria-label={t.cases}>
            {(['cases', 'people'] as const).map(v => (
              <button key={v} type="button" className="round-button" aria-pressed={view === v} onClick={() => setView(v)}>{t.casesViews[v]}</button>
            ))}
          </div>
          {!online && <p className="panel-empty">{t.documentsOffline}</p>}
          {view === 'cases' ? (
            <>
              {group(t.casesMissing, missing)}
              {group(t.casesHave, have)}
              {unknown.length > 0 && (
                <section className="cases-group">
                  <h3>{t.casesUnknown} <span className="cases-count">{unknown.length}</span></h3>
                  <div className="case-card">{unknown.map(person)}</div>
                </section>
              )}
            </>
          ) : (
            <ul className="cases-people">
              {all.map(id => (
                <li key={id}>
                  {person(id)}
                  <div className="cases-of">
                    {casesOf(id).map(g => <span key={g.number + g.archive} className="case-of"><strong>{g.number}</strong> {badge(g)}</span>)}
                    {!casesOf(id).length && <span className="case-badge">{t.casesUnknown}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
      {doc && documentUrl(doc.file) && (
        <DocumentViewer url={documentUrl(doc.file)!} title={doc.title} fileName={documentFileName(doc.file)} onClose={() => setDoc(null)} />
      )}
    </>
  );
}
