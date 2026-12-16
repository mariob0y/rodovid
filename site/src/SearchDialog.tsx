import { useEffect, useRef, useState } from 'react';
import type { gedcomToModel } from 'topola/gedcom';
import type { PersonExtras } from './gedcomExtras';
import { useLang, useText } from './i18n';
import { Relative } from './PersonPanel';
import { searchPeople } from './search';
import { translit } from './translit';

type Model = ReturnType<typeof gedcomToModel>;

/** «Знайти людину»: ввести ім'я, натиснути на людину – вона стане в центр дерева. */
export function SearchDialog({ model, extras, onPick, onClose }: {
  model: Model; extras: Map<string, PersonExtras>;
  onPick: (id: string) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lang = useLang(), t = useText();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    input.current?.focus(); // одразу можна друкувати
  }, []);
  // Англійською імена латиницею, тож і запит кирилицею переводимо в латиницю: «Петренко» знайде Petrenko.
  const found = searchPeople(model.indis, extras, lang === 'en' ? translit(query) : query);
  // Закриваємо самі, не чекаючи події close: вона приходить не в кожному браузері.
  const close = () => { dialog.current?.close(); onClose(); };
  const note = (id: string, lastName?: string) => {
    const married = (extras.get(id)?.marriedNames ?? []).filter(n => n !== lastName);
    return married.length ? t.marriedNote(married.join(', ')) : '';
  };

  return (
    <dialog ref={dialog} className="search-dialog" aria-labelledby="search-title"
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      onCancel={e => { e.preventDefault(); close(); }}
      onClick={e => { if (e.target === dialog.current) close(); }}>
      <div className="search-body">
        <div className="search-head">
          <h2 id="search-title">{t.findPerson}</h2>
          <button type="button" className="round-button search-close" onClick={close} aria-label={t.closeSearch}>×</button>
        </div>
        <input ref={input} className="search-input" type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder}
          autoComplete="off" />
        <div className="search-results" aria-live="polite">
          {query.trim() && !found.length && <p className="panel-empty">{t.nobodyFound}</p>}
          {found.map(p => (
            <Relative key={p.id} person={p} note={note(p.id, p.lastName)}
              onSelect={id => { onPick(id); close(); }} />
          ))}
          {!query.trim() && <p className="search-hint">{t.searchHint}</p>}
        </div>
      </div>
    </dialog>
  );
}
