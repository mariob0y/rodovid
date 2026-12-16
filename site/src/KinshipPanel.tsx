import { useEffect, useMemo, useRef, useState } from 'react';
import type { gedcomToModel } from 'topola/gedcom';
import type { PersonExtras } from './gedcomExtras';
import { useLang, useText, type Lang, type Text } from './i18n';
import { kinship, type Kinship } from './kinship';
import { Relative } from './PersonPanel';
import { fullName as nameOf } from './personText';
import { searchPeople } from './search';
import { translit } from './translit';

type Model = ReturnType<typeof gedcomToModel>;
type Person = Model['indis'][number];

/**
 * «його двоюрідний дід», а для складених назв – «дід його дружини».
 * Англійською: «his great-uncle», «his wife's grandfather».
 */
const phrase = (k: Kinship, owner: Person | undefined, t: Text, lang: Lang) => {
  const his = t.his(owner?.sex);
  if (lang === 'en') return [his, k.parts ? `${k.parts[1]}'s ${k.parts[0]}` : k.name].join(' ');
  return (k.parts ? [k.parts[0], his, k.parts[1]] : [his, k.name]).filter(Boolean).join(' ');
};
/**
 * «А навпаки» – ким перша людина доводиться другій (k – зв'язок від to до from):
 * «Тарас – його син Андрій.» / «Conversely, Andrii is Taras's son.»
 */
const reverseSentence = (k: Kinship, to: string, from: string, owner: Person | undefined, t: Text, lang: Lang) =>
  lang === 'en'
    ? `Conversely, ${from} is ${to}'s ${k.parts ? `${k.parts[1]}'s ${k.parts[0]}` : k.name}.`
    : `А навпаки: ${to} – ${phrase(k, owner, t, lang)} ${from}.`;

/**
 * «Ким доводиться»: від людини fromId до людини toId. Другу людину обирають пошуком
 * або кліком на схемі (це робить App, поки панель відкрита).
 */
export function KinshipPanel({ model, extras, fromId, toId, onPick, onSwap, onShow, onClose }: {
  model: Model; extras: Map<string, PersonExtras>; fromId: string; toId: string | null;
  onPick: (id: string | null) => void; onSwap: () => void;
  /** Показати ланцюжок на схемі. */
  onShow: (chain: string[]) => void;
  onClose: () => void;
}) {
  const lang = useLang(), t = useText();
  const people = useMemo(() => new Map(model.indis.map(i => [i.id, i])), [model]);
  const pedigree = (child: string, fam: string) => extras.get(child)?.pedigree[fam];
  const from = people.get(fromId), to = toId ? people.get(toId) : undefined;
  const results = useMemo(() => (toId ? kinship(model, fromId, toId, { pedigree, lang }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pedigree залежить лише від extras
    [model, extras, fromId, toId, lang]);
  const reverse = useMemo(() => (toId ? kinship(model, toId, fromId, { pedigree, lang })[0] : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, extras, fromId, toId, lang]);

  return (
    <aside className="person-panel kin-panel" aria-label={t.kinship}>
      <div className="panel-top">
        <button type="button" className="round-button panel-close" onClick={onClose} aria-label={t.close}>×</button>
      </div>
      <h2 className="kin-title">{t.kinship}</h2>

      <Relative person={from} note={t.countFrom} />
      {to ? (
        <>
          <Relative person={to} note={t.lookingFor} />
          <div className="panel-actions">
            <button type="button" className="round-button" onClick={onSwap}>{t.swap}</button>
            <button type="button" className="round-button" onClick={() => onPick(null)}>{t.otherPerson}</button>
          </div>
        </>
      ) : (
        <Picker people={model.indis} extras={extras} exclude={fromId} onPick={onPick} />
      )}

      {to && results.map((k, n) => (
        <Answer key={n} k={k} from={from} to={to} reverse={n === 0 ? reverse : undefined}
          people={people} multiple={results.length > 1} onShow={onShow} />
      ))}
    </aside>
  );
}

function Answer({ k, from, to, reverse, people, multiple, onShow }: {
  k: Kinship; from?: Person; to?: Person; reverse?: Kinship; people: Map<string, Person>;
  multiple: boolean; onShow: (chain: string[]) => void;
}) {
  const lang = useLang(), t = useText();
  const fullName = (p?: Person) => nameOf(p, t.unknownName);
  const related = k.kind !== 'chain' && k.kind !== 'none';
  return (
    <section className="panel-section kin-answer">
      {multiple && <h3>{k.kind === 'spouse' ? t.marriage : t.anotherLink}</h3>}
      {related ? (
        <p className="kin-sentence">
          <span>{fullName(from)}:</span>{' '}
          <strong>{phrase(k, from, t, lang)}</strong>{' '}
          <span>– {fullName(to)}</span>
        </p>
      ) : (
        <p className="kin-sentence"><strong>{k.name[0].toUpperCase() + k.name.slice(1)}</strong></p>
      )}
      {reverse && related && reverse.kind !== 'chain' && reverse.kind !== 'none' && (
        <p className="kin-reverse">{reverseSentence(reverse, fullName(to), fullName(from), to, t, lang)}</p>
      )}
      {k.notes.map(n => <p key={n} className="kin-note">{n}</p>)}
      {k.common && k.common.length > 0 && k.kind === 'blood' && k.a! > 0 && k.b! > 0 && (
        <p className="kin-note">
          {k.common.length > 1 ? t.commonAncestors : k.half ? t.commonOnlyOne : t.commonAncestor}
          {k.common.map(id => fullName(people.get(id))).join(t.and)}
        </p>
      )}
      {k.chain.length > 1 && (
        <>
          <h3>{t.chain}</h3>
          <button type="button" className="round-button panel-action" onClick={() => onShow(k.chain.map(s => s.id))}>
            {t.showOnTree}
          </button>
          <ol className="kin-chain">
            {k.chain.map((s, i) => {
              const p = people.get(s.id), prev = i ? people.get(k.chain[i - 1].id) : undefined;
              const note = s.step === 'self' ? t.countFrom : [t.his(prev?.sex), t.step[s.step](p?.sex)].filter(Boolean).join(' ');
              return <li key={s.id + i}><Relative person={p} note={note} /></li>;
            })}
          </ol>
        </>
      )}
    </section>
  );
}

function Picker({ people, extras, exclude, onPick }: {
  people: Person[]; extras: Map<string, PersonExtras>; exclude: string; onPick: (id: string) => void;
}) {
  const lang = useLang(), t = useText();
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  const q = query.trim();
  // Той самий пошук, що й у вікні «Пошук»: слова в будь-якому порядку, кирилиця й англійською.
  const found = searchPeople(people.filter(p => p.id !== exclude), extras, lang === 'en' ? translit(q) : q, 8);
  return (
    <div className="kin-picker">
      <label>
        <span>{t.pickerLabel}</span>
        <input ref={input} type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t.pickerPlaceholder} autoComplete="off" />
      </label>
      <p className="kin-hint">{t.pickerHint}</p>
      {q && !found.length && <p className="panel-empty">{t.nobodyFound}</p>}
      {found.map(p => <Relative key={p.id} person={p} note="" onSelect={onPick} />)}
    </div>
  );
}
