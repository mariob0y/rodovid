import { useEffect, useMemo, useRef, useState } from 'react';
import { gedcomToModel } from 'topola/gedcom';
import { CASES, KIN, personPath, placeAt, TREE, USERS } from './address';
import { AppMenu } from './AppMenu';
import { caseBranches } from './cases';
import { CasesPage } from './CasesPage';
import { downloadFile } from './download';
import { descendantsHtml } from './print/descendants';
import { printHtml } from './print/printHtml';
import { checkAuth, signOut, type Account, type AuthState } from './auth';
import { formatSavedAt } from './dates';
import { mediaFiles, NoGedcomError, packGedcom, unpackGedcom, zipName } from './gedPackage';
import { FamilyTree } from './FamilyTree';
import { readExtras, readNotes, type PersonExtras } from './gedcomExtras';
import { noteText, readNoteNames } from './noteRefs';
import { LangContext, TEXT, useLangState } from './i18n';
import { rememberKinScope, storedKinScope } from './kinScope';
import { KinshipPanel } from './KinshipPanel';
import { Loading } from './Loading';
import { LoginPage } from './LoginPage';
import { latinFamily } from './localize';
import { closestChainTree } from './layout/chainLayout';
import { bestFocus, layoutFamily, type FamilyData, type KinScope } from './layout/familyLayout';
import { PersonPanel } from './PersonPanel';
import { closedPeople } from './privacy';
import { SearchDialog } from './SearchDialog';
import { fullName as nameOf } from './personText';
import { photoChanged, photoUrl, setPackagedMedia } from './photo';
import { uploadDates, uploadMetric, uploadPhoto } from './photoUpload';
import {
  forgetSavedFamily, keepPhotos, logoutPending, markLogoutPending, offlineSince, onFirstControl, warmFamily,
} from './offline/register';
import { useTheme } from './theme';
import { useAddress } from './useAddress';
import { UsersPage } from './UsersPage';

type Model = ReturnType<typeof gedcomToModel>;

/**
 * Хто в центрі одразу після відкриття: VITE_FAMILY_FOCUS із site/.env.local (ID людини, напр. I4;
 * файл лише на своєму комп'ютері, у git не йде). Те саме і для свого .ged чи .zip: експорт цієї ж родини відкривається
 * так само. Якщо такої людини у файлі немає – перша людина файлу.
 */
const DEFAULT_FOCUS: string | undefined = import.meta.env.VITE_FAMILY_FOCUS;

export default function App() {
  const [model, setModel] = useState<Model | null>(null);
  const [extras, setExtras] = useState(new Map<string, PersonExtras>());
  /**
   * Відкритий файл як є – його й експортуємо (англійською теж оригінал, без транслітерації).
   * media – фото з архіву .zip; без нього фото беремо з /media/.
   */
  const [source, setSource] = useState<{ text: string; name: string; media?: Map<string, Uint8Array> } | null>(null);
  const [focusId, setFocusId] = useState('I7');
  /** Хто був у центрі одразу після відкриття файлу: до нього повертає кнопка «додому». */
  const [homeId, setHomeId] = useState('I7');
  /** Лічильник натискань «додому»: дерево показує себе так, як після відкриття. */
  const [homeKey, setHomeKey] = useState(0);
  /** Людина, чия картка відкрита; null – панель закрита. */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Відкрите вікно «Знайти людину». */
  const [searching, setSearching] = useState(false);
  /** «Ким доводиться»: від кого й до кого (to = null – ще обираємо). */
  const [kin, setKin] = useState<{ from: string; to: string | null } | null>(null);
  /** Ланцюжок, підсвічений на схемі. */
  const [path, setPath] = useState<string[] | null>(null);
  /**
   * Як показати ланцюжок: у дереві як є (спершу), у дереві з братами й сестрами, переставленими
   * так, щоб ланцюжок ішов найкоротше («Ближче»), чи лише сам ланцюжок, стисло.
   */
  const [pathView, setPathView] = useState<'tree' | 'near' | 'chain'>('tree');
  /** Кого показує дерево: близьку рідню чи всю кровну рідню людини в центрі. Останній вибір пам'ятає пристрій. */
  const [kinScope, setKinScope] = useState(storedKinScope);
  const [lang, toggleLang] = useLangState();
  const t = TEXT[lang];
  /** Те, що бачить людина: англійською імена й місця латиницею. Зв'язки ті самі, змінюється лише текст. */
  const view = useMemo(
    () => (model && lang === 'en' ? latinFamily(model, extras) : { model, extras }),
    [model, extras, lang],
  );
  /** Назви джерел та імена родичів, які стають у примітках замість номерів. */
  const noteNames = useMemo(() => readNoteNames(source?.text ?? ''), [source]);
  const near = useMemo(
    () => (view.model && path && pathView === 'near' ? closestChainTree(view.model, path) : undefined),
    [view, path, pathView],
  );
  const setKinTo = (to: string | null) => { if (kin) { setKin({ ...kin, to }); setPath(null); } };
  const closeKin = () => { setKin(null); setPath(null); };
  // Хто зараз на схемі: картка людини позначає родичів, яких там немає.
  const shown = useMemo(
    () => new Set(model ? layoutFamily(model as unknown as FamilyData, focusId, { kin: kinScope }).people.map(p => p.id) : []),
    [model, focusId, kinScope],
  );
  /** Відкрита картка людини, якої в новому вигляді немає, закривається: інакше дерево поставило б цю людину в центр. */
  const changeScope = (scope: KinScope) => {
    if (selectedId && model && !layoutFamily(model as unknown as FamilyData, focusId, { kin: scope }).people.some(p => p.id === selectedId))
      setSelectedId(null);
    setKinScope(scope);
    rememberKinScope(scope);
  };
  const [error, setError] = useState<'' | 'noPeople' | 'demoFailed' | 'noGedInZip' | 'badFile'>('');
  /** Повідомлення після експорту (скільки фото не знайшлося). */
  const [notice, setNotice] = useState('');
  /** Людини з посилання немає; зникає, щойно відкрито будь-яку картку. */
  const [linkMissing, setLinkMissing] = useState(false);
  if (linkMissing && selectedId) setLinkMissing(false);
  const [theme, toggleTheme] = useTheme();
  /** Родина з data/ через dev-сервер: лише її можна змінювати (фото, дати), і лише адміну. Файл з диска й демо – тільки для перегляду. */
  const [editable, setEditable] = useState(false);
  /**
   * Вхід. checking – ще питаємо сервер; none – сервера входу немає (зібраний сайт), тоді демо й свій файл, як раніше.
   * Користувач (user) лише дивиться й експортує: ні змін, ні свого файлу.
   */
  const [auth, setAuth] = useState<AuthState | { kind: 'checking' }>({ kind: 'checking' });
  /**
   * Без інтернету: родовід – копія, збережена на телефоні (src/offline/), із часом, коли її збережено.
   * Тоді нічого не змінюємо: зміни йдуть лише через сервер.
   */
  const [offline, setOffline] = useState<Date | null>(null);
  const canImport = auth.kind === 'none' || (auth.kind === 'signedIn' && auth.account.role === 'admin');
  const canImportRef = useRef(canImport);
  useEffect(() => { canImportRef.current = canImport; }, [canImport]);
  /** Відкрито родовід із сервера (не свій файл і не демо): лише його перечитуємо, коли додаток знову відкривають. */
  const fromServer = useRef(false);
  /** Те саме для показу: документи (PDF справ) відкриваються лише з сервера. */
  const [serverFamily, setServerFamily] = useState(false);
  const setFromServer = (v: boolean) => { fromServer.current = v; setServerFamily(v); };
  /** У кого є документи: скріпка на картці дерева. Лише для родоводу із сервера – там документи й лежать. */
  const withDocuments = useMemo(
    () => new Set(serverFamily ? [...(extras ?? [])].filter(([, e]) => e.documents.length).map(([id]) => id) : []),
    [extras, serverFamily],
  );
  /**
   * Відкрита сторінка поверх дерева: «Справи репресованих» (хто яку гілку бачить – `caseBranches`)
   * чи «Користувачі та входи» (лише адмін). Обидві – лише для родоводу із сервера.
   */
  const [page, setPage] = useState<'cases' | 'users' | null>(null);
  const casesRole = serverFamily && auth.kind === 'signedIn' ? auth.account.role : undefined;
  const branches = useMemo(
    () => (casesRole === 'admin' || casesRole === 'full' ? caseBranches(view.extras, closedPeople(source?.text ?? ''), casesRole) : []),
    [casesRole, view, source],
  );
  /**
   * Адреса того, що відкрито (address.ts). Свій файл і демо адрес не мають: в іншої людини такого файлу немає.
   * Без доступу до сторінки її адреса просто відкриває дерево.
   */
  const casesShown = page === 'cases' && branches.length > 0;
  const usersShown = page === 'users' && casesRole === 'admin';
  useAddress(
    !model ? null : !serverFamily ? TREE : casesShown ? CASES : usersShown ? USERS : kin ? KIN : selectedId ? personPath(selectedId) : TREE,
    (place, onKin, under) => {
      if (!fromServer.current || !model) return;
      setSearching(false);
      const over = place.kind === 'cases' || place.kind === 'users';
      setPage(over ? place.kind : null);
      if (!onKin) closeKin();
      // Під сторінкою – те, що було відкрито до них, а не картка, з якої щойно повернулися.
      const card = over ? under : place;
      setSelectedId(card.kind === 'person' && model.indis.some(i => i.id === card.id) ? card.id : null);
    },
  );
  /** Репресовані: колючий дріт у куті картки дерева. */
  const repressed = useMemo(
    () => new Set([...(extras ?? [])].filter(([, e]) => e.repression).map(([id]) => id)),
    [extras],
  );
  const sourceRef = useRef(source);
  useEffect(() => { sourceRef.current = source; }, [source]);
  const offlineRef = useRef(offline);
  useEffect(() => { offlineRef.current = offline; }, [offline]);

  /** Після зміни перечитуємо файл, а людина в центрі й відкрита картка лишаються. */
  const reload = async () => {
    const r = await fetch('/family.ged');
    if (r.status === 401) { signedOut(); throw new Error('Вхід закінчився. Увійдіть знову.'); }
    if (!r.ok) throw new Error('Зміни збережено, але родовід не перечитався. Оновіть сторінку.');
    const text = await r.text();
    setSource({ text, name: 'family.ged' });
    setModel(gedcomToModel(text));
    setExtras(readExtras(text));
    savedFor(r, text);
    setFromServer(true);
  };
  /** Родовід прийшов: із сервера – зберегти на телефоні і фото; з копії на телефоні – позначити, що без інтернету. */
  const savedFor = (r: Response, text: string) => {
    const since = offlineSince(r);
    setOffline(since ?? null);
    if (!since) keepPhotos(familyPhotos(text));
  };
  const familyPhotos = (text: string) => mediaFiles(text).map(f => photoUrl(f)).filter((u): u is string => !!u?.startsWith('/media/'));
  const savePhoto = async (id: string, photo: Blob) => {
    photoChanged(await uploadPhoto(id, photo));
    await reload();
  };
  const saveDates = async (id: string, dates: Parameters<typeof uploadDates>[1]) => {
    await uploadDates(id, dates);
    await reload();
  };
  const saveMetric = async (...args: Parameters<typeof uploadMetric>) => {
    await uploadMetric(...args);
    await reload();
  };

  /** focus – кого поставити в центр; перший із тих, хто є у файлі. */
  const open = (text: string, name: string, focus: (string | undefined)[], media?: Map<string, Uint8Array>) => {
    const m = gedcomToModel(text);
    if (!m.indis.length) return setError('noPeople');
    setFromServer(false);
    setError('');
    setNotice('');
    setLinkMissing(false);
    setPackagedMedia(media ?? null);
    setSource({ text, name, media });
    setModel(m);
    setExtras(readExtras(text));
    setSelectedId(null);
    closeKin();
    const start = focus.find(id => m.indis.some(i => i.id === id)) ?? m.indis[0].id;
    setHomeId(start);
    setFocusId(start);
  };
  /** «Додому»: як після оновлення сторінки – стартова людина в центрі, картки й ланцюжки закриті. */
  const goHome = () => {
    if (!model) return;
    const has = (id?: string) => !!id && model.indis.some(i => i.id === id);
    setSelectedId(null);
    closeKin();
    setFocusId(has(homeId) ? homeId : has(DEFAULT_FOCUS) ? DEFAULT_FOCUS! : model.indis[0].id);
    setHomeKey(k => k + 1);
  };
  /** Свій файл: .ged або .zip з родоводом і фото. Лише для перегляду; читається в браузері й нікуди не надсилається. */
  const openFile = async (f: File) => {
    try {
      if (/\.zip$/i.test(f.name)) {
        const p = unpackGedcom(new Uint8Array(await f.arrayBuffer()));
        open(p.ged, p.name, [DEFAULT_FOCUS], p.media);
      } else {
        open(await f.text(), f.name, [DEFAULT_FOCUS]);
      }
      setEditable(false);
    } catch (e) {
      setError(e instanceof NoGedcomError ? 'noGedInZip' : 'badFile');
    }
  };
  /** Архів .zip: GEDCOM і всі фото, на які він посилається (з архіву або з /media/). */
  const exportWithPhotos = async () => {
    if (!source) return;
    const media = new Map<string, Uint8Array>();
    let missing = 0;
    for (const path of mediaFiles(source.text)) {
      let bytes = source.media?.get(path);
      if (!bytes) {
        const url = photoUrl(path);
        const r = url ? await fetch(url).catch(() => null) : null;
        if (r?.ok && r.headers.get('content-type')?.startsWith('image/')) bytes = new Uint8Array(await r.arrayBuffer());
      }
      if (bytes) media.set(path, bytes); else missing++;
    }
    downloadFile(packGedcom(source.text, source.name, media) as BlobPart, zipName(source.name), 'application/zip');
    setNotice(missing ? t.photosMissing(missing) : '');
  };
  const demo = () => fetch('/family-demo.ged').then(r => r.text()).then(t => open(t, 'family-demo.ged', ['I7']))
    .catch(() => setError('demoFailed'));
  /** Справжня родина з data/family.ged (див. vite.config.ts) – після входу. Змінювати її може лише адмін. */
  const loadFamily = (account: Account) => {
    setAuth({ kind: 'signedIn', account });
    fetch('/family.ged').then(async r => (r.ok ? { r, text: await r.text() } : Promise.reject(r.status)))
      .then(({ r, text }) => {
        open(text, 'family.ged', [account.focus, DEFAULT_FOCUS]);
        setFromServer(true);
        openPlace(text);
        savedFor(r, text);
        setEditable(account.role === 'admin' && !offlineSince(r));
      })
      .catch(status => (status === 401 ? signedOut() : demo()));
  };
  /** Сайт відкрито за посиланням: людина стає в центр із відкритою карткою. Після входу – так само. */
  const openPlace = (text: string) => {
    const place = placeAt(location.pathname);
    setPage(place.kind === 'cases' || place.kind === 'users' ? place.kind : null);
    if (place.kind !== 'person') return;
    // Людини немає або її не видно цьому акаунту – кажемо те саме: сервер таких людей узагалі не надсилає.
    if (!gedcomToModel(text).indis.some(i => i.id === place.id)) return setLinkMissing(true);
    setFocusId(place.id);
    setSelectedId(place.id);
  };
  /** Вихід (або вхід закінчився): ховаємо все, що бачили, і показуємо сторінку входу. */
  const signedOut = () => {
    setModel(null);
    setSource(null);
    setExtras(new Map());
    setPackagedMedia(null);
    setSelectedId(null);
    closeKin();
    setSearching(false);
    setPage(null);
    setEditable(false);
    setError('');
    setNotice('');
    setLinkMissing(false);
    setOffline(null);
    setFromServer(false);
    setAuth({ kind: 'signedOut' });
  };
  /** «Вийти»: сховати родовід, стерти копію з телефона й вийти на сервері; без мережі – вийти при наступному відкритті. */
  const logout = async () => {
    signedOut();
    // Хто ввійде наступним, починає з дерева, а не з чужої картки. (Коли вхід просто закінчився, адреса лишається.)
    history.replaceState(null, '', TREE);
    await forgetSavedFamily();
    markLogoutPending(!(await signOut()));
  };
  useEffect(() => {
    (async () => {
      // Минулого разу «Вийти» натиснули без інтернету: спершу завершуємо вихід на сервері.
      if (logoutPending()) {
        await forgetSavedFamily();
        if (!(await signOut())) return setAuth({ kind: 'signedOut' });
        markLogoutPending(false);
      }
      const state = await checkAuth();
      if (state.kind === 'signedIn') loadFamily(state.account);
      else { setAuth(state); if (state.kind === 'none') demo(); }
    })();
  }, []);

  // Перше відкриття після встановлення service worker: зберегти родину на телефоні вже зараз.
  const sourceText = auth.kind === 'signedIn' && !offline ? source?.text : undefined;
  useEffect(() => {
    if (!sourceText) return;
    return onFirstControl(() => { warmFamily().then(ok => { if (ok) keepPhotos(familyPhotos(sourceText)); }); });
  }, [sourceText]);

  // Інтернет повернувся: перечитуємо родовід із сервера (людина в центрі лишається), знову можна змінювати.
  useEffect(() => {
    if (!offline) return;
    const back = async () => {
      const state = await checkAuth();
      if (state.kind === 'signedOut') return signedOut();
      if (state.kind !== 'signedIn' || state.offline) return;
      setAuth(state);
      await reload().catch(() => {});
      setEditable(state.account.role === 'admin');
    };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [offline]);

  // Додаток (чи вкладку) знову відкрили: родовід на сервері міг змінитися. Перечитуємо тихо; дерево
  // перемальовуємо лише тоді, коли файл справді інший. Людина в центрі й відкрита картка лишаються, якщо вони є.
  // Без інтернету нічого не робимо: про повернення мережі дбає подія online вище.
  useEffect(() => {
    if (auth.kind !== 'signedIn') return;
    let busy = false, last = 0;
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || !fromServer.current || offlineRef.current) return;
      if (busy || Date.now() - last < 5000) return;
      busy = true;
      last = Date.now();
      try {
        const r = await fetch('/family.ged').catch(() => null);
        if (!r) return;
        if (r.status === 401) return signedOut();
        if (!r.ok || offlineSince(r)) return;
        const text = await r.text();
        if (!fromServer.current || text === sourceRef.current?.text) return;
        const m = gedcomToModel(text);
        if (!m.indis.length) return;
        const has = (id: string | null) => !!id && m.indis.some(i => i.id === id);
        setSource({ text, name: 'family.ged' });
        setModel(m);
        setExtras(readExtras(text));
        setFocusId(f => (has(f) ? f : has(DEFAULT_FOCUS ?? null) ? DEFAULT_FOCUS! : m.indis[0].id));
        setSelectedId(s => (has(s) ? s : null));
        setKin(k => (k && has(k.from) && (k.to === null || has(k.to)) ? k : null));
        setPath(p => (p && p.every(id => has(id)) ? p : null));
        keepPhotos(familyPhotos(text));
      } finally {
        busy = false;
      }
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [auth.kind]);

  // Свій .ged можна й перетягнути у вікно. Файл читається в браузері й нікуди не надсилається.
  useEffect(() => {
    const isFile = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const over = (e: DragEvent) => { if (isFile(e)) e.preventDefault(); };
    const drop = async (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      const f = e.dataTransfer?.files[0];
      if (f && canImportRef.current && /\.(ged|zip)$/i.test(f.name)) await openFile(f);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);

  useEffect(() => {
    if (!selectedId && !kin) return;
    // Escape закриває спершу «Ким доводиться», потім картку людини.
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (kin) closeKin(); else setSelectedId(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [selectedId, kin]);

  return (
    <LangContext.Provider value={lang}>
    <main>
      <header>
        {/* Назва сайту – лише для читалок екрана; на екрані її видно у вкладці браузера. */}
        <h1 className="visually-hidden">{t.appTitle}</h1>
        {/* Меню ліворуч, окремо від інших кнопок, щоб не натиснути випадково. */}
        {auth.kind !== 'signedOut' && auth.kind !== 'checking' && <AppMenu
          account={auth.kind === 'signedIn' ? auth.account : undefined}
          onOpenFile={canImport ? openFile : undefined}
          onExport={source ? () => downloadFile(source.text, source.name, 'text/plain;charset=utf-8') : undefined}
          onExportWithPhotos={source ? exportWithPhotos : undefined}
          // Друк нащадків людини в центрі. Українською, як звичні паперові родоводи: з початкового файлу, не з англійського вигляду.
          // Примітки читаємо з тексту файлу лише в момент друку.
          onPrint={model && source ? () => {
            const html = descendantsHtml(model, extras, focusId,
              new Map([...readNotes(source.text)].map(([id, list]) => [id, list.map(n => noteText(n, noteNames))])));
            if (html) printHtml(html);
          } : undefined}
          printName={view?.model ? nameOf(view.model.indis.find(i => i.id === focusId), t.unknownName) : undefined}
          onCases={model && branches.length ? () => setPage('cases') : undefined}
          onUsers={model && casesRole === 'admin' ? () => setPage('users') : undefined}
          onLogout={auth.kind === 'signedIn' ? () => { void logout(); } : undefined} />}
        <div className="header-actions">
          {model && (
            <button type="button" className="round-button icon-button" onClick={goHome}
              aria-label={t.home} title={t.home}>
              <HomeIcon />
            </button>
          )}
          {model && (
            <button type="button" className="round-button icon-button" onClick={() => setSearching(true)}
              aria-label={t.search} title={t.search}>
              <SearchIcon />
            </button>
          )}
          {/* Назва іншої мови – тією мовою: її впізнає той, кому вона потрібна. */}
          <button type="button" className="round-button lang-toggle" onClick={toggleLang}
            lang={t.switchLang.lang} aria-label={t.switchLang.full}>
            <span className="lang-full">{t.switchLang.full}</span>
            <span className="lang-short" aria-hidden="true">{t.switchLang.short}</span>
          </button>
          <button type="button" className="round-button theme-toggle" onClick={toggleTheme}
            aria-label={theme === 'dark' ? t.dayTheme : t.nightTheme}>
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            <span className="theme-label">{theme === 'dark' ? t.dayTheme : t.nightTheme}</span>
          </button>
        </div>
      </header>
      {auth.kind === 'signedOut' && <LoginPage onSignedIn={loadFamily} />}
      {view.model && searching && (
        // Знайдена людина стає в центр, її картка відкрита; ланцюжок «Ким доводиться» закриваємо.
        <SearchDialog model={view.model} extras={view.extras} onClose={() => setSearching(false)}
          onPick={id => { setSearching(false); closeKin(); setFocusId(id); setSelectedId(id); }} />
      )}
      {view.model && casesShown && (
        <CasesPage model={view.model} branches={branches} noteNames={noteNames} online={!offline} onClose={() => setPage(null)}
          onPick={id => { closeKin(); setFocusId(id); setSelectedId(id); }} />
      )}
      {usersShown && <UsersPage onClose={() => setPage(null)} />}
      {error && <p role="alert">{t[error]}</p>}
      {offline && (
        <p role="status" className="notice offline-notice">
          {t.offlineCopy(formatSavedAt(offline, lang))}
          {auth.kind === 'signedIn' && auth.account.role === 'admin' && <> {t.offlineNoEdits}</>}
        </p>
      )}
      {notice && <p role="status" className="notice">{notice}</p>}
      {linkMissing && <p role="status" className="notice">{t.linkNotFound}</p>}
      {/* Перевіряємо вхід або вантажимо родовід: замість порожнього фону – кружечок. */}
      {!view.model && !error && auth.kind !== 'signedOut' && <Loading />}
      {view.model && (
        <div className={`workspace${path && pathView === 'chain' ? ' workspace-chain' : ''}`}>
          <div className="tree">
            {/* Поки відкрито «Ким доводиться», клік на схемі обирає другу людину. */}
            <FamilyTree model={near?.model ?? view.model} focusId={near?.focus ?? focusId} centerId={focusId}
              selectedId={(kin ? kin.to ?? kin.from : selectedId) ?? undefined}
              marked={kin ? [kin.from, kin.to].filter((id): id is string => !!id) : undefined}
              path={path ?? undefined} chainOnly={pathView === 'chain'}
              kin={near ? 'near' : kinScope}
              onSelect={id => (kin ? id !== kin.from && setKinTo(id) : setSelectedId(id))}
              withDocuments={withDocuments} repressed={repressed} onFocus={setFocusId} homeKey={homeKey} />
            {/* Поки відкрито «Ким доводиться», над схемою лише його кнопки. */}
            {!kin && (
              <div className="path-bar">
                <button type="button" role="switch" className="round-button scope-switch" aria-checked={kinScope === 'all'}
                  title={t.allKinHint} onClick={() => changeScope(kinScope === 'all' ? 'near' : 'all')}>
                  <span className="switch-track" aria-hidden="true" />{t.allKin}
                </button>
              </div>
            )}
            {path && (
              <div className="path-bar" role="group" aria-label={t.pathBar}>
                {(['tree', 'near', 'chain'] as const).map(v => (
                  <button key={v} type="button" className="round-button path-view" aria-pressed={pathView === v}
                    onClick={() => setPathView(v)}>{t.pathViews[v]}</button>
                ))}
                <button type="button" className="round-button" onClick={() => setPath(null)}>{t.hide}</button>
              </div>
            )}
          </div>
          {kin ? (
            <KinshipPanel model={view.model} extras={view.extras} fromId={kin.from} toId={kin.to}
              onPick={setKinTo} onClose={closeKin}
              onSwap={() => { if (kin.to) { setKin({ from: kin.to, to: kin.from }); setPath(null); } }}
              onShow={chain => { setPath(chain); setPathView('tree'); setFocusId(bestFocus(view.model as unknown as FamilyData, chain)); }} />
          ) : selectedId && (
            <PersonPanel model={view.model} extras={view.extras.get(selectedId)} id={selectedId} centerId={focusId} shown={shown} noteNames={noteNames}
              onSelect={setSelectedId} onFocus={setFocusId} onClose={() => setSelectedId(null)}
              onCompare={id => setKin({ from: id, to: null })}
              shareUrl={serverFamily ? location.origin + personPath(selectedId) : undefined}
              onSavePhoto={editable ? savePhoto : undefined}
              onSaveDates={editable ? saveDates : undefined}
              onSaveMetric={editable ? saveMetric : undefined}
              documents={serverFamily && auth.kind === 'signedIn' ? (offline ? 'offline' : 'online') : 'none'} />
          )}
        </div>
      )}
    </main>
    </LangContext.Provider>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 11 12 4l8.5 7" strokeLinejoin="round" />
      <path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5" strokeLinejoin="round" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
    </svg>
  );
}
