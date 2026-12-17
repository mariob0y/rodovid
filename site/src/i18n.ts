// Мова інтерфейсу: українська (усталено) чи англійська.
// В англійській імена, прізвища й місця транслітеровано (translit.ts), примітки й джерела – як записано.
// Інструменти редагування (дати, фото) працюють лише локально в Андрія й лишаються українською.
import { createContext, useContext, useEffect, useState } from 'react';
import { bySex } from './personText';

export type Lang = 'uk' | 'en';
const KEY = 'rodovid-lang';
type Sex = string | undefined;

const uk = {
  appTitle: 'Родовід',
  search: 'Пошук',
  home: 'Додому: на початок дерева',
  menu: 'Меню',
  openGedcom: 'Завантажити GEDCOM або .zip з фото',
  exportGedcom: 'Експортувати GEDCOM',
  exportWithPhotos: 'Експортувати з фото (.zip)',
  photosMissing: (n: number) => `Не знайдено фото: ${n}. Архів збережено без них.`,
  noGedInZip: 'В архіві немає файлу .ged.',
  badFile: 'Не вдалося відкрити цей файл.',
  loginIntro: 'Сайт родини закритий. Увійдіть, щоб побачити родовід.',
  loginName: "Ім'я",
  loginPassword: 'Пароль',
  showPassword: 'Показати пароль',
  loginSubmit: 'Увійти',
  loginBusy: 'Входимо…',
  samsungHintTitle: 'Дивні кольори?',
  samsungHintText: 'Samsung Internet сам перефарбовує сайти, коли на телефоні темна тема. Щоб побачити справжні кольори: меню\u00a0≡ → Налаштування → Перегляд вебсторінок і прокручування → Темний режим, і вимкніть примусовий темний режим для вебвмісту.',
  samsungHintClose: 'Зрозуміло',
  loginErrors: {
    badLogin: "Неправильне ім'я або пароль.",
    tooManyTries: 'Забагато невдалих спроб. Зачекайте до 15 хвилин і спробуйте знову.',
    noConnection: "Немає зв'язку із сайтом. Перевірте інтернет.",
    loginFailed: 'Не вдалося увійти. Спробуйте ще раз.',
  },
  signedInAs: 'Ви увійшли як',
  roles: { admin: 'адміністратор', user: 'перегляд' },
  logout: 'Вийти',
  installApp: 'Встановити як додаток',
  installAppHint: 'Іконка на екрані телефона, працює й без інтернету',
  installIosHelp: 'Унизу екрана натисніть «Поділитися» (квадрат зі стрілкою вгору; у новому Safari він у меню «…»), прокрутіть і виберіть «На початковий екран», далі «Додати».',
  offlineCopy: (when: string) => `Без інтернету: показано копію з цього пристрою${when ? ` від ${when}` : ''}.`,
  offlineNoEdits: 'Змінювати можна, коли буде інтернет.',
  dayTheme: 'Денна тема',
  nightTheme: 'Нічна тема',
  /** Кнопка перемикання – назва іншої мови. */
  switchLang: { full: 'English', short: 'EN', lang: 'en' },
  noPeople: 'У цьому файлі немає людей.',
  demoFailed: 'Не вдалося відкрити демонстраційну родину.',
  pathBar: 'Ланцюжок на схемі',
  pathViews: { tree: 'Як є', near: 'Ближче', chain: 'Лише ланцюжок' },
  hide: 'Сховати',

  tree: 'Родовідне дерево',
  zoomOut: 'Зменшити',
  zoomIn: 'Збільшити',
  wholeTree: 'Усе дерево',
  toCenter: 'До центру',
  inCenter: 'У центрі',
  marriageNo: (who: string, n: number, total: number) => `${who}: шлюб ${n} із ${total}`,
  parentsUnknown: 'Батьки невідомі',
  notShownMore: (count: number, text: string) => `. Не на схемі ще ${count}: ${text}`,
  notShownTitle: (text: string) => `Не на схемі: ${text}. Натисніть, щоб поставити в центр.`,

  unknownName: 'Ім\'я невідоме',
  personCard: 'Картка людини',
  closeCard: 'Закрити картку',
  openPhoto: (name: string) => `Відкрити фото: ${name}`,
  addPhoto: (name: string) => `Додати фото: ${name}`,
  addPhotoTitle: 'Додати фото',
  birth: 'Народження',
  death: 'Смерть',
  dateUnknown: 'дата невідома',
  marriedName: 'Прізвище після шлюбу',
  occupation: 'Професія',
  hiddenHint: (off: string) => `На схемі не видно частини родичів – ${off}. Поставте людину в центр дерева, щоб побачити всіх.`,
  kinshipButton: 'Ким доводиться…',
  printDescendants: 'Друкувати нащадків',
  putInCenter: 'Поставити в центр дерева',
  changeDates: 'Змінити дати',
  parents: 'Батьки',
  father: 'батько',
  mother: 'мати',
  marriageOf: (n: number, total: number) => `Шлюб ${n} із ${total}`,
  family: 'Сім\'я',
  spouse: (sex: Sex) => bySex(sex, 'чоловік', 'дружина', 'партнер'),
  marriedOn: (when: string) => `шлюб ${when}`,
  partnerUnknown: 'Партнер невідомий',
  child: (sex: Sex) => bySex(sex, 'син', 'донька', 'дитина'),
  siblings: 'Брати й сестри',
  sibling: (sex: Sex, half?: 'father' | 'mother') =>
    bySex(sex, 'брат', 'сестра', 'брат чи сестра') + (half === 'father' ? ' по батькові' : half === 'mother' ? ' по матері' : ''),
  notes: 'Примітки',
  sources: 'Джерела',
  archiveCopy: 'Архівна копія',
  openLink: 'Відкрити',
  notOnTree: 'не на схемі',
  photoOf: (name: string) => `Фото: ${name}`,
  photoMissing: 'Файл фото не знайдено.',
  changePhoto: 'Змінити фото',
  close: 'Закрити',

  findPerson: 'Знайти людину',
  closeSearch: 'Закрити пошук',
  searchPlaceholder: 'Ім\'я, по батькові чи прізвище',
  searchHint: 'Натисніть на людину – вона стане в центр дерева.',
  nobodyFound: 'Нікого не знайдено.',
  marriedNote: (names: string) => `після шлюбу ${names}`,

  kinship: 'Ким доводиться',
  isCenter: 'У центрі дерева',
  notBlood: (sex: Sex) => bySex(sex, 'не кровний родич', 'не кровна родичка', 'не кровний родич'),
  noLinkToCenter: 'Зв\'язку з людиною в центрі в даних немає',
  /** Хто в центрі, коли ім'я не вдалося поставити в родовий відмінок. */
  centerPerson: 'людини в центрі дерева',
  countFrom: 'від кого рахуємо',
  lookingFor: 'кого шукаємо',
  swap: 'Поміняти місцями',
  otherPerson: 'Інша людина',
  marriage: 'Шлюб',
  anotherLink: 'Ще один зв\'язок',
  commonAncestors: 'Спільні предки: ',
  commonOnlyOne: 'Спільний лише один предок: ',
  commonAncestor: 'Спільний предок: ',
  and: ' і ',
  chain: 'Ланцюжок',
  showOnTree: 'Показати на схемі',
  pickerLabel: 'Кого шукаємо',
  pickerPlaceholder: 'Ім\'я або прізвище',
  pickerHint: '…або клікніть людину на схемі.',
  /** «його» / «її»; для невідомої статі присвійного слова немає. */
  his: (sex: Sex) => bySex(sex, 'його', 'її', ''),
  step: {
    parent: (sex: Sex) => bySex(sex, 'батько', 'мати', 'батько чи мати'),
    child: (sex: Sex) => bySex(sex, 'син', 'донька', 'дитина'),
    spouse: (sex: Sex) => bySex(sex, 'чоловік', 'дружина', 'чоловік чи дружина'),
    sibling: (sex: Sex) => bySex(sex, 'брат', 'сестра', 'брат чи сестра'),
  } as Record<string, (sex: Sex) => string>,
};

export type Text = typeof uk;

const en: Text = {
  appTitle: 'Family Tree',
  search: 'Search',
  home: 'Home: back to the start of the tree',
  menu: 'Menu',
  openGedcom: 'Open GEDCOM or .zip with photos',
  exportGedcom: 'Export GEDCOM',
  exportWithPhotos: 'Export with photos (.zip)',
  photosMissing: (n: number) => `${n} photo(s) not found; the archive was saved without them.`,
  noGedInZip: 'There is no .ged file in this archive.',
  badFile: 'Could not open this file.',
  loginIntro: 'This family site is private. Sign in to see the family tree.',
  loginName: 'Name',
  loginPassword: 'Password',
  showPassword: 'Show password',
  loginSubmit: 'Sign in',
  loginBusy: 'Signing in…',
  samsungHintTitle: 'Colours look odd?',
  samsungHintText: 'Samsung Internet recolours websites when the phone uses a dark theme. To see the real colours: menu\u00a0≡ → Settings → Webpage view and scrolling → Dark mode, and turn off forced dark mode for web content.',
  samsungHintClose: 'Got it',
  loginErrors: {
    badLogin: 'Wrong name or password.',
    tooManyTries: 'Too many failed attempts. Wait up to 15 minutes and try again.',
    noConnection: 'Cannot reach the site. Check your internet connection.',
    loginFailed: 'Could not sign in. Please try again.',
  },
  signedInAs: 'Signed in as',
  roles: { admin: 'administrator', user: 'view only' },
  logout: 'Sign out',
  installApp: 'Install as an app',
  installAppHint: 'An icon on your phone screen, works offline too',
  installIosHelp: 'Tap Share at the bottom of the screen (a square with an arrow up; in the new Safari it is in the “…” menu), scroll down and choose “Add to Home Screen”, then “Add”.',
  offlineCopy: (when: string) => `Offline: showing the copy saved on this device${when ? ` on ${when}` : ''}.`,
  offlineNoEdits: 'Changes are possible once you are back online.',
  dayTheme: 'Light theme',
  nightTheme: 'Dark theme',
  switchLang: { full: 'Українська', short: 'УКР', lang: 'uk' },
  noPeople: 'There are no people in this file.',
  demoFailed: 'Could not open the demo family.',
  pathBar: 'Chain on the tree',
  pathViews: { tree: 'As is', near: 'Closer', chain: 'Chain only' },
  hide: 'Hide',

  tree: 'Family tree',
  zoomOut: 'Zoom out',
  zoomIn: 'Zoom in',
  wholeTree: 'Whole tree',
  toCenter: 'To centre',
  inCenter: 'Centre',
  marriageNo: (who, n, total) => `${who}: marriage ${n} of ${total}`,
  parentsUnknown: 'Parents unknown',
  notShownMore: (count, text) => `. ${count} more not on the tree: ${text}`,
  notShownTitle: text => `Not on the tree: ${text}. Click to put this person in the centre.`,

  unknownName: 'Name unknown',
  personCard: 'Person',
  closeCard: 'Close',
  openPhoto: name => `Open photo: ${name}`,
  addPhoto: name => `Add photo: ${name}`,
  addPhotoTitle: 'Add photo',
  birth: 'Born',
  death: 'Died',
  dateUnknown: 'date unknown',
  marriedName: 'Married name',
  occupation: 'Occupation',
  hiddenHint: off => `Some relatives are not on the tree – ${off}. Put this person in the centre of the tree to see them all.`,
  kinshipButton: 'How are they related…',
  printDescendants: 'Print descendants',
  putInCenter: 'Put in the centre of the tree',
  changeDates: 'Змінити дати',
  parents: 'Parents',
  father: 'father',
  mother: 'mother',
  marriageOf: (n, total) => `Marriage ${n} of ${total}`,
  family: 'Family',
  spouse: sex => bySex(sex, 'husband', 'wife', 'partner'),
  marriedOn: when => `married ${when}`,
  partnerUnknown: 'Partner unknown',
  child: sex => bySex(sex, 'son', 'daughter', 'child'),
  siblings: 'Brothers and sisters',
  sibling: (sex, half) => (half === 'father' ? 'paternal half-' : half === 'mother' ? 'maternal half-' : '')
    + bySex(sex, 'brother', 'sister', 'brother or sister'),
  notes: 'Notes',
  sources: 'Sources',
  archiveCopy: 'Archived copy',
  openLink: 'Open',
  notOnTree: 'not on the tree',
  photoOf: name => `Photo: ${name}`,
  photoMissing: 'Photo file not found.',
  changePhoto: 'Змінити фото',
  close: 'Close',

  findPerson: 'Find a person',
  closeSearch: 'Close search',
  searchPlaceholder: 'First name, patronymic or surname',
  searchHint: 'Tap a person to put them in the centre of the tree. Cyrillic works too.',
  nobodyFound: 'Nobody found.',
  marriedNote: names => `married name ${names}`,

  kinship: 'How are they related',
  isCenter: 'In the centre of the tree',
  notBlood: () => 'not a blood relative of',
  noLinkToCenter: 'No connection to the person in the centre found in the data',
  centerPerson: 'the person in the centre',
  countFrom: 'counting from',
  lookingFor: 'looking for',
  swap: 'Swap',
  otherPerson: 'Another person',
  marriage: 'Marriage',
  anotherLink: 'Another connection',
  commonAncestors: 'Common ancestors: ',
  commonOnlyOne: 'Only one common ancestor: ',
  commonAncestor: 'Common ancestor: ',
  and: ' and ',
  chain: 'Chain',
  showOnTree: 'Show on the tree',
  pickerLabel: 'Looking for',
  pickerPlaceholder: 'Name or surname',
  pickerHint: '…or click a person on the tree.',
  his: sex => bySex(sex, 'his', 'her', 'their'),
  step: {
    parent: sex => bySex(sex, 'father', 'mother', 'father or mother'),
    child: sex => bySex(sex, 'son', 'daughter', 'child'),
    spouse: sex => bySex(sex, 'husband', 'wife', 'husband or wife'),
    sibling: sex => bySex(sex, 'brother', 'sister', 'brother or sister'),
  },
};

export const TEXT: Record<Lang, Text> = { uk, en };

export const LangContext = createContext<Lang>('uk');
export const useLang = () => useContext(LangContext);
export const useText = () => TEXT[useLang()];

function storedLang(): Lang {
  try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'uk'; } catch { return 'uk'; }
}

/** Мова, яку людина обрала (запам'ятовується); спершу українська. */
export function useLangState(): [Lang, () => void] {
  const [lang, setLang] = useState(storedLang);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = TEXT[lang].appTitle;
  }, [lang]);
  const toggle = () => setLang(l => {
    const next: Lang = l === 'uk' ? 'en' : 'uk';
    try { localStorage.setItem(KEY, next); } catch { /* не запам'ятаємо, але перемкнемо */ }
    return next;
  });
  return [lang, toggle];
}
