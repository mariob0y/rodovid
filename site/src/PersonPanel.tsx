import { useEffect, useRef, useState } from 'react';
import type { gedcomToModel } from 'topola/gedcom';
import { formatDate, lifespan } from './dates';
import type { DocumentInfo, PersonExtras } from './gedcomExtras';
import { documentFileName, documentUrl, hostOf, pdfPageOf } from './documents';
import { DocumentViewer } from './DocumentViewer';
import { useLang, useText } from './i18n';
import { photoUrl } from './photo';
import { DatesEditor } from './DatesEditor';
import { relationToCenter } from './centerRelation';
import type { EventTag } from './dateEdit';
import { MetricEditor } from './MetricEditor';
import { MetricRecords } from './MetricRecords';
import type { MetricRecord } from './metrics';
import { noteParts, type NoteNames } from './noteRefs';
import { PhotoEditor } from './PhotoEditor';
import { PhotoViewer } from './PhotoViewer';
import { fullName as nameOf, sexClass } from './personText';
import { ShareButton } from './ShareButton';
import { describeHidden, hiddenRelatives, relativesOf } from './relatives';

type Model = ReturnType<typeof gedcomToModel>;
type Person = Model['indis'][number];
type Event = Person['birth'];

/** Картка людини: збоку на комп'ютері, знизу на телефоні (див. index.css). */
export function PersonPanel({ model, extras, id, centerId, shown, noteNames, onSelect, onFocus, onCompare, shareUrl, onSavePhoto, onSaveDates, onSaveMetric, documents = 'none', onClose }: {
  model: Model; extras?: PersonExtras; id: string;
  /** Людина в центрі дерева: під іменем пишемо, ким їй доводиться ця людина. */
  centerId: string;
  /** Хто зараз на схемі. */
  shown: Set<string>;
  /** Що показувати в примітках замість номерів записів (noteRefs.ts). */
  noteNames: NoteNames;
  onSelect: (id: string) => void; onFocus: (id: string) => void;
  /** Відкрити «Ким доводиться» від цієї людини. */
  onCompare: (id: string) => void;
  /** Посилання на цю картку; немає – свій файл чи демо, ділитися нічим. */
  shareUrl?: string;
  /** Зберегти нове фото; немає – родовід лише для перегляду, кнопки фото не показуємо. */
  onSavePhoto?: (id: string, photo: Blob) => Promise<void>;
  /** Зберегти дати народження й смерті; немає – кнопки «Змінити дати» не показуємо. */
  onSaveDates?: (id: string, dates: Partial<Record<EventTag, string>>) => Promise<void>;
  /** Додати, змінити чи прибрати запис із метричної книги; немає – лише перегляд. */
  onSaveMetric?: (id: string, was: MetricRecord | null, next: MetricRecord | null, scan: Blob | null) => Promise<void>;
  /**
   * Документи PDF (справи з джерел) лежать лише на сервері: online – можна відкрити, offline – родовід
   * з копії на телефоні, документів немає; none – свій файл чи демо, розділу не показуємо.
   */
  documents?: 'online' | 'offline' | 'none';
  onClose: () => void;
}) {
  const lang = useLang(), t = useText();
  const fullName = (p?: Person) => nameOf(p, t.unknownName);
  const people = new Map(model.indis.map(i => [i.id, i]));
  const i = people.get(id);
  const heading = useRef<HTMLHeadingElement>(null);
  /** Фото на весь розмір (view) чи форма фото (edit); back – після форми повернутися до перегляду. */
  const [photo, setPhoto] = useState<{ id: string; mode: 'view' | 'edit'; back?: boolean } | null>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  /** Для кого відкрита форма дат. */
  const [datesFor, setDatesFor] = useState<string | null>(null);
  /** Відкрита форма метричного запису: чия картка і який запис (null – новий). */
  const [metric, setMetric] = useState<{ id: string; record: MetricRecord | null } | null>(null);
  /** Відкритий документ (і чия це картка: інша людина – документ закривається). */
  const [doc, setDoc] = useState<{ id: string; info: DocumentInfo } | null>(null);
  /** Джерело, на яке щойно натиснули в примітці: його рядок у «Джерелах» коротко підсвічено. */
  const [lit, setLit] = useState<string | null>(null);
  useEffect(() => {
    if (!lit) return;
    const timer = setTimeout(() => setLit(null), 2500);
    return () => clearTimeout(timer);
  }, [lit]);
  // Нова людина: читач екрана й клавіатура починають з її імені, а панель – згори.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('aside')?.scrollTo({ top: 0 });
  }, [id]);
  if (!i) return null;
  const isFocus = id === centerId;

  const [given = '', ...rest] = (i.firstName ?? '').trim().split(/\s+/);
  const rel = relativesOf(model, id);
  // Повні дати для всіх, і живих теж (рішення Андрія 15.12.2026). Скорочено – лише роки під іменем і на схемі.
  const place = (e: Event) => [formatDate(e, true, lang), e?.place].filter(Boolean).join(', ');
  const married = (extras?.marriedNames ?? []).filter(n => n !== i.lastName);
  const off = describeHidden(hiddenRelatives(model, id, shown), lang);
  const url = photoUrl(i.images?.[0]?.url);
  /** Позначка в рядку родича, якого немає на схемі (натиск на рядок поставить його в центр). */
  const rel1 = (p: Person | undefined, note: string, key?: string) =>
    <Relative key={key} person={p} note={note} onSelect={onSelect} off={!!p && !shown.has(p.id)} />;

  const facts: [string, React.ReactNode][] = [];
  // Коли дати можна змінювати, рядок народження є завжди: видно, що саме міняє кнопка нижче.
  if (i.birth || onSaveDates) facts.push([t.birth, place(i.birth) || t.dateUnknown]);
  if (i.death) facts.push([t.death, place(i.death) || t.dateUnknown]);
  if (married.length) facts.push([t.marriedName, married.join(', ')]);
  if (i.occupations?.length) facts.push([t.occupation, i.occupations.join(', ')]);
  if (extras?.repression) {
    facts.push([t.repressed, t.yes]);
    if (extras.repression.cases.length) facts.push([t.caseFile, extras.repression.cases.map(c => c.ref).join('; ')]);
  }
  const years = lifespan(i.birth, i.death, lang);
  // Родинні речі записані так само, як метричні записи, але стоять окремим розділом.
  const registers = (extras?.metrics ?? []).filter(m => m.kind !== 'keepsake');
  const keepsakes = (extras?.metrics ?? []).filter(m => m.kind === 'keepsake');
  const sourceOf = (sid: string) => extras?.sources.find(s => s.id === sid);
  /** Натиск на джерело в примітці: є скан PDF – відкрити його, інакше показати джерело в «Джерелах» (там і посилання). */
  const openSource = (sid: string) => {
    const pdf = sourceOf(sid)?.documents.find(d => documentUrl(d.file));
    if (pdf && documents === 'online') { setDoc({ id, info: pdf }); return; }
    const row = document.getElementById(`source-${sid}`);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row?.focus({ preventScroll: true });
    setLit(sid);
  };

  return (
    <aside className="person-panel" aria-label={t.personCard}>
      <div className="panel-top">
        <button type="button" className="round-button panel-close" onClick={onClose} aria-label={t.closeCard}>×</button>
      </div>
      <div className={`panel-head ${sexClass(i.sex)}`}>
        {/* Натиск на кружечок: є фото – відкрити його, немає – додати (якщо родовід можна змінювати). */}
        {url ? (
          <button ref={avatarButton} type="button" className="avatar-button"
            aria-label={t.openPhoto(fullName(i))} onClick={() => setPhoto({ id, mode: 'view' })}>
            <Avatar person={i} size={112} />
          </button>
        ) : onSavePhoto ? (
          <button ref={avatarButton} type="button" className="avatar-button avatar-button-add"
            aria-label={t.addPhoto(fullName(i))} title={t.addPhotoTitle} onClick={() => setPhoto({ id, mode: 'edit' })}>
            <Avatar person={i} size={112} />
            <span className="avatar-add" aria-hidden="true">+</span>
          </button>
        ) : <Avatar person={i} size={112} />}
        <div>
          <h2 ref={heading} tabIndex={-1}>
            <span className="panel-given">{[given, ...rest].join(' ')}</span>
            {i.lastName && <span className="panel-surname">{i.lastName}</span>}
          </h2>
          {years && <p className="panel-years">{years}</p>}
          <p className={`panel-relation${isFocus ? ' panel-relation-center' : ''}`}>
            {isFocus ? t.isCenter : relationToCenter(model, centerId, id, t, lang)}
          </p>
        </div>
      </div>

      {off && !isFocus && (
        <p className="panel-hint">{t.hiddenHint(off)}</p>
      )}
      {/* Кнопка завжди на тому самому місці: у центрі видно всіх найближчих родичів людини. */}
      <div className="panel-actions">
        <button type="button" className="round-button" onClick={() => onCompare(id)}>{t.kinshipButton}</button>
        {!isFocus && (
          <button type="button" className="round-button" onClick={() => onFocus(id)}>{t.putInCenter}</button>
        )}
        {shareUrl && <ShareButton key={id} url={shareUrl} />}
      </div>
      {url && photo?.id === id && photo.mode === 'view' && (
        <PhotoViewer url={url} name={fullName(i)}
          onEdit={onSavePhoto && (() => setPhoto({ id, mode: 'edit', back: true }))}
          onClose={() => { setPhoto(null); avatarButton.current?.focus(); }} />
      )}
      {onSavePhoto && photo?.id === id && photo.mode === 'edit' && (
        <PhotoEditor name={fullName(i)} hasPhoto={!!url}
          onSave={p => onSavePhoto(id, p)}
          // Після збереження чи скасування заміни видно фото, яке тепер у людини.
          onClose={saved => setPhoto(saved || photo.back ? { id, mode: 'view' } : null)} />
      )}

      {facts.length > 0 && (
        <dl className="panel-facts">
          {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      {onSaveDates && (
        <button type="button" className="round-button panel-dates-button" onClick={() => setDatesFor(id)}>{t.changeDates}</button>
      )}
      {onSaveDates && datesFor === id && (
        <DatesEditor name={fullName(i)} dates={extras?.dates ?? {}} died={extras?.died ?? !!i.death}
          onSave={d => onSaveDates(id, d)} onClose={() => setDatesFor(null)} />
      )}

      {(rel.father || rel.mother) && (
        <Fold key={`parents:${id}`} title={t.parents}>
          {rel.father && rel1(people.get(rel.father), t.father)}
          {rel.mother && rel1(people.get(rel.mother), t.mother)}
        </Fold>
      )}

      {rel.marriages.map(m => {
        const p = m.partnerId ? people.get(m.partnerId) : undefined;
        const when = m.marriage ? place(m.marriage) : '';
        const title = m.total > 1 ? (m.married ? t.marriageOf : t.familyOf)(m.no, m.total) : t.family;
        return (
          <Fold key={`${m.famId}:${id}`} title={title}>
            {p
              ? rel1(p, [t.spouse(p.sex), when && t.marriedOn(when)].filter(Boolean).join(' · '))
              : <p className="panel-empty">{t.partnerUnknown}</p>}
            {m.children.map(c => {
              const ch = people.get(c);
              return rel1(ch, t.child(ch?.sex), c);
            })}
          </Fold>
        );
      })}

      {rel.siblings.length > 0 && (
        <Fold key={`siblings:${id}`} title={t.siblings}>
          {rel.siblings.map(s => {
            const p = people.get(s.id);
            return rel1(p, t.sibling(p?.sex, s.half), s.id);
          })}
        </Fold>
      )}

      {(onSaveMetric || registers.length > 0) && (
        <Section title={t.metrics}>
          <MetricRecords key={id} records={registers} onEdit={onSaveMetric && (record => setMetric({ id, record }))} />
          {onSaveMetric && (
            <button type="button" className="round-button metric-add" onClick={() => setMetric({ id, record: null })}>{t.addMetric}</button>
          )}
        </Section>
      )}

      {keepsakes.length > 0 && (
        <Section title={t.keepsakes}>
          <MetricRecords key={id} records={keepsakes} onEdit={onSaveMetric && (record => setMetric({ id, record }))} />
        </Section>
      )}
      {onSaveMetric && metric?.id === id && (
        <MetricEditor name={fullName(i)} record={metric.record}
          onSave={(next, scan) => onSaveMetric(id, metric.record, next, scan)} onClose={() => setMetric(null)} />
      )}

      {documents !== 'none' && !!extras?.documents.length && (
        <Section title={t.documents}>
          {documents === 'offline' && <p className="panel-empty">{t.documentsOffline}</p>}
          <ul className="panel-documents">
            {extras.documents.map(d => documentUrl(d.file) && (
              <li key={d.file}>
                <button type="button" className="doc-open" disabled={documents === 'offline'}
                  onClick={() => setDoc({ id, info: d })} aria-label={t.documentOf(d.title)}>
                  <DocumentIcon />
                  <span className="doc-open-text">
                    <span>{d.title}</span>
                    {d.page && <span className="doc-open-page">{d.page}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {doc?.id === id && documents === 'online' && documentUrl(doc.info.file) && (
        <DocumentViewer url={documentUrl(doc.info.file)!} title={doc.info.title} fileName={documentFileName(doc.info.file)}
          initialPage={pdfPageOf(doc.info.page)} onClose={() => setDoc(null)} />
      )}

      {!!i.notes?.length && (
        <Section title={t.notes}>
          {i.notes.map((n, k) => (
            <p key={k} className="panel-note">
              {noteParts(n, noteNames).map((p, j) => (typeof p === 'string' ? p
                : 'source' in p
                  ? sourceOf(p.source)
                    ? <button key={j} type="button" className="note-link" onClick={() => openSource(p.source)}>{p.text}</button>
                    : p.text
                  : p.person === id ? p.text
                    : <button key={j} type="button" className="note-link" onClick={() => onSelect(p.person)}>{p.text}</button>))}
            </p>
          ))}
        </Section>
      )}
      {!!extras?.sources.length && (
        <Section title={t.sources}>
          <ul className="panel-sources">
            {extras.sources.map(s => (
              <li key={s.id} id={`source-${s.id}`} tabIndex={-1} className={lit === s.id ? 'source-lit' : undefined}>
                {s.title}
                {s.links.map(l => (
                  // Посилання відкривається лише з натиску людини, у новій вкладці; сайт сам нічого не завантажує.
                  <a key={l.url} className="source-link" href={l.url} target="_blank" rel="noopener noreferrer">
                    {l.archive ? t.archiveCopy : t.openLink} <span className="source-host">{hostOf(l.url)}</span>
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </aside>
  );
}

function DocumentIcon() {
  return (
    <svg className="doc-icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      <path d="M6 2.5h8.5L19 7v14.5H6z" />
      <path d="M14 2.5V7.5h5M9 12h7M9 15.5h7M9 19h4.5" />
    </svg>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="panel-section"><h3>{title}</h3>{children}</section>;
}

/** Розділ, згорнутий до натиску. Для кожної людини починається згорнутим (key з її id). */
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="panel-section panel-fold">
      <summary>
        <h3>{title}</h3>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      {children}
    </details>
  );
}

export function Relative({ person: p, note, onSelect, off }: {
  person?: Person; note: string; onSelect?: (id: string) => void;
  /** Цієї людини немає на поточній схемі. */
  off?: boolean;
}) {
  const lang = useLang(), t = useText();
  if (!p) return null;
  const name = nameOf(p, t.unknownName);
  const years = lifespan(p.birth, p.death, lang);
  const Tag = onSelect ? 'button' : 'div';
  return (
    <Tag type={onSelect ? 'button' : undefined} className={`relative ${sexClass(p.sex)}`} onClick={onSelect && (() => onSelect(p.id))}>
      <Avatar person={p} size={44} />
      <span className="relative-text">
        <span className="relative-name">{name}</span>
        <span className="relative-note">
          {[note, years].filter(Boolean).join(' · ')}
          {off && <> · <span className="relative-off">{t.notOnTree}</span></>}
        </span>
      </span>
    </Tag>
  );
}

export function Avatar({ person, size }: { person: Person; size: number }) {
  const url = photoUrl(person.images?.[0]?.url);
  const [failed, setFailed] = useState<string>();
  if (url && failed !== url) {
    return <img className="avatar" src={url} alt="" width={size} height={size} onError={() => setFailed(url)} />;
  }
  return (
    <svg className="avatar" viewBox="0 0 52 52" width={size} height={size} aria-hidden="true">
      <circle className="avatar-bg" cx="26" cy="26" r="26" />
      <circle className="avatar-figure" cx="26" cy="20" r="9" />
      <path className="avatar-figure" d="M10,45 a16,13 0 0 1 32,0 Z" />
    </svg>
  );
}
