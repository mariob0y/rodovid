import { useEffect, useMemo, useRef, useState } from 'react';
import type { gedcomToModel } from 'topola/gedcom';
import {
  CASE_FILTERS, collectCases, ECHELON_FILTERS, filterPeople, type CaseFilter, type CaseGroup, type CaseStatus, type CaseSummary, type EchelonFilter, type EchelonGroup,
} from './cases';
import { DocumentViewer } from './DocumentViewer';
import { documentFileName, documentUrl, hostOf, pdfPageOf } from './documents';
import type { DocumentInfo, PersonExtras } from './gedcomExtras';
import { useText } from './i18n';
import { Relative } from './PersonPanel';

type Model = ReturnType<typeof gedcomToModel>;

/**
 * «Справи репресованих»: які архівні справи вже є, які знайдено в архіві, а яких бракує, хто в них записаний і хто яким ешелоном їхав.
 * Пункт меню бачить лише адмін.
 */
export function CasesPage({ model, extras, online, onPick, onClose }: {
  model: Model; extras: Map<string, PersonExtras>;
  /** Скани відкриваються лише з інтернетом. */
  online: boolean;
  onPick: (id: string) => void; onClose: () => void;
}) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<'cases' | 'echelons' | 'people'>('cases');
  const [byCase, setByCase] = useState<CaseFilter>('all');
  const [byEchelon, setByEchelon] = useState<EchelonFilter>('all');
  const [doc, setDoc] = useState<{ info: DocumentInfo; page?: number } | null>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    heading.current?.focus();
  }, []);

  const people = useMemo(() => new Map(model.indis.map(i => [i.id, i])), [model]);
  const summary = useMemo((): CaseSummary => {
    const s = collectCases(extras);
    const name = (id: string) => { const p = people.get(id); return `${p?.lastName ?? ''} ${p?.firstName ?? ''}`.trim(); };
    const byName = (ids: string[]) => [...ids].sort((a, b) => name(a).localeCompare(name(b), 'uk'));
    const sorted = <G extends { people: string[] }>(list: G[]) => list.map(g => ({ ...g, people: byName(g.people) }));
    return {
      have: sorted(s.have), found: sorted(s.found), missing: sorted(s.missing), unknown: byName(s.unknown),
      echelons: sorted(s.echelons), noEchelon: byName(s.noEchelon), people: byName(s.people),
    };
  }, [extras, people]);
  const { have, found, missing, unknown, echelons, noEchelon } = summary;
  const totalCases = have.length + found.length + missing.length;
  const shownPeople = filterPeople(summary, byCase, byEchelon);
  const casesOf = (id: string) => [...found, ...missing, ...have].filter(g => g.people.includes(id));

  const close = () => { dialog.current?.close(); onClose(); };
  const person = (id: string, extra?: string) => {
    const p = people.get(id);
    const married = (extras.get(id)?.marriedNames ?? []).filter(n => n !== p?.lastName);
    const note = [married.length ? t.marriedNote(married.join(', ')) : '', extra].filter(Boolean).join(' · ');
    return <Relative key={id} person={p} note={note} onSelect={i => { close(); onPick(i); }} />;
  };
  const badgeText: Record<CaseStatus, string> = { have: t.caseHave, found: t.caseFound, missing: t.caseMissing };
  const badge = (g: CaseGroup | EchelonGroup) => {
    const status: CaseStatus = 'status' in g ? g.status : g.documents.length ? 'have' : 'missing';
    return <span className={`case-badge case-${status}`}>{badgeText[status]}</span>;
  };
  const openPageButton = (g: EchelonGroup, page: string | undefined, label?: string) => {
    const no = pdfPageOf(page);
    const pdf = g.documents[0] && documentUrl(g.documents[0].file) ? g.documents[0] : undefined;
    if (!pdf || !no) return label ? <span className="case-page-ref">{label}</span> : null;
    return (
      <button type="button" className="echelon-page-open" disabled={!online}
        onClick={() => setDoc({ info: pdf, page: no })}
        aria-label={t.openAtPage(pdf.title, no)} title={t.goToPage(no)}>
        {label ?? t.shortPage(no)}
      </button>
    );
  };
  const card = (g: CaseGroup | EchelonGroup) => (
    <li key={`${g.number}|${g.archive}`} className="case-card">
      <div className="case-head">
        <h4>{'year' in g ? <>№ {g.number}{g.year && <small>{g.year}</small>}</> : g.number}</h4>{badge(g)}
      </div>
      {g.archive && <p className="case-archive">{g.archive}</p>}
      {'pages' in g ? g.people.map(id => (
        <div key={id} className="echelon-person">
          {person(id, g.pages[id])}
          {openPageButton(g, g.pages[id])}
        </div>
      )) : g.people.map(id => person(id))}
      {'links' in g && g.links.length > 0 && (
        <div className="case-links">
          {g.links.map(url => (
            // Посилання відкривається лише з натиску людини, у новій вкладці; сайт сам нічого не завантажує.
            <a key={url} className="source-link" href={url} target="_blank" rel="noopener noreferrer">
              {t.openArchive} <span className="source-host">{hostOf(url)}</span>
            </a>
          ))}
        </div>
      )}
      {g.documents.length > 0 && (
        <ul className="panel-documents">
          {g.documents.map(d => documentUrl(d.file) && (
            <li key={d.file}>
              <button type="button" className="doc-open" disabled={!online} onClick={() => setDoc({ info: d })} aria-label={t.documentOf(d.title)}>
                <span>{d.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
  const group = (title: string, list: (CaseGroup | EchelonGroup)[]) => list.length > 0 && (
    <section className="cases-group">
      <h3>{title} <span className="cases-count">{list.length}</span></h3>
      <ul className="cases-grid">{list.map(card)}</ul>
    </section>
  );
  const without = (title: string, ids: string[], note?: string) => ids.length > 0 && (
    <section className="cases-group">
      <h3>{title} <span className="cases-count">{ids.length}</span></h3>
      {note && <p className="cases-note">{note}</p>}
      <div className="case-card cases-names">{ids.map(id => person(id))}</div>
    </section>
  );
  /** Ряд кнопок фільтра; число – скільки лишиться, якщо натиснути. */
  const filter = <F extends string>(label: string, values: readonly F[], names: Record<F, string>, now: F, set: (f: F) => void, count: (f: F) => number) => (
    <div className="cases-filter" role="group" aria-label={label}>
      <span aria-hidden="true">{label}:</span>
      {values.map(f => (
        <button key={f} type="button" className="case-chip" aria-pressed={now === f} onClick={() => set(f)}>
          {names[f]} <span className="cases-count">{count(f)}</span>
        </button>
      ))}
    </div>
  );
  const caseCounts = { all: totalCases, have: have.length, found: found.length, missing: missing.length, unknown: unknown.length };
  const echelonCounts = { all: summary.people.length, known: summary.people.length - noEchelon.length, unknown: noEchelon.length };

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
            {([[t.repressedCount, summary.people.length], [t.caseCount, totalCases], [t.echelonCount, echelons.length]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <div className="cases-views" role="group" aria-label={t.cases}>
            {(['cases', 'echelons', 'people'] as const).map(v => (
              <button key={v} type="button" className="round-button" aria-pressed={view === v} onClick={() => setView(v)}>{t.casesViews[v]}</button>
            ))}
          </div>
          <div className="cases-filters">
            {view !== 'echelons' && filter(t.caseFilter, CASE_FILTERS, t.caseFilters, byCase, setByCase,
              f => view === 'cases' ? caseCounts[f] : filterPeople(summary, f, byEchelon).length)}
            {view !== 'cases' && filter(t.echelonFilter, ECHELON_FILTERS, t.echelonFilters, byEchelon, setByEchelon,
              f => view === 'echelons' ? echelonCounts[f] : filterPeople(summary, byCase, f).length)}
          </div>
          {!online && <p className="panel-empty">{t.documentsOffline}</p>}
          {view === 'cases' ? (
            (byCase === 'have' && !have.length) || (byCase === 'found' && !found.length) || (byCase === 'missing' && !missing.length) || (byCase === 'unknown' && !unknown.length) || (!totalCases && !unknown.length)
              ? <p className="panel-empty">{t.casesNothing}</p>
              : <>
                {(byCase === 'all' || byCase === 'found') && group(t.casesFound, found)}
                {(byCase === 'all' || byCase === 'missing') && group(t.casesMissing, missing)}
                {(byCase === 'all' || byCase === 'have') && group(t.casesHave, have)}
                {(byCase === 'all' || byCase === 'unknown') && without(t.casesUnknown, unknown)}
              </>
          ) : view === 'echelons' ? (
            (byEchelon === 'known' && !echelons.length) || (byEchelon === 'unknown' && !noEchelon.length) || (!echelons.length && !noEchelon.length)
              ? <p className="panel-empty">{t.casesNothing}</p>
              : <>
                {byEchelon !== 'unknown' && group(t.echelonsKnown, echelons)}
                {byEchelon !== 'known' && without(t.echelonsUnknown, noEchelon, t.echelonsUnknownNote)}
              </>
          ) : !shownPeople.length ? <p className="panel-empty">{t.casesNothing}</p> : (
            <ul className="cases-people">
              {shownPeople.map(id => (
                <li key={id}>
                  {person(id)}
                  <div className="cases-of">
                    {casesOf(id).map(g => <span key={g.number + g.archive} className="case-of"><strong>{g.number}</strong> {badge(g)}</span>)}
                    {!casesOf(id).length && <span className="case-badge">{t.casesUnknown}</span>}
                    {echelons.filter(g => g.people.includes(id)).map(g => (
                      <span key={g.number} className="case-of">
                        <strong>{t.echelonNumber(g.number)}</strong>
                        {g.pages[id] && openPageButton(g, g.pages[id], g.pages[id])}
                      </span>
                    ))}
                    {noEchelon.includes(id) && <span className="case-badge">{t.echelonsUnknown}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
      {doc && documentUrl(doc.info.file) && (
        <DocumentViewer url={documentUrl(doc.info.file)!} title={doc.info.title} fileName={documentFileName(doc.info.file)}
          initialPage={doc.page} onClose={() => setDoc(null)} />
      )}
    </>
  );
}
