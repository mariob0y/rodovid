/**
 * Дата народження чи смерті: поля форми ↔ значення DATE у GEDCOM 5.5.1.
 * Спільне для браузера (форма) і dev-сервера (перевірка й запис), тож без DOM і Node.
 */

export type DateMode = 'exact' | 'about' | 'before' | 'after' | 'text' | 'unknown';

export interface DateForm {
  mode: DateMode;
  /** Як рядки: так їх і вводять у поля, порожнє – невідомо. */
  day: string; month: string; year: string;
  /** Для mode = 'text': дата своїми словами, «1850-ті», «19??». */
  text: string;
  /** Яке саме «приблизно» було у файлі (ABT, CAL, EST), щоб не міняти його без потреби. */
  qualifier?: string;
}

export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const MONTH_NAMES = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const MONTHS_IN = ['січні', 'лютому', 'березні', 'квітні', 'травні', 'червні',
  'липні', 'серпні', 'вересні', 'жовтні', 'листопаді', 'грудні'];

const EMPTY: DateForm = { mode: 'unknown', day: '', month: '', year: '', text: '' };
const CORE = /^(?:(\d{1,2})\s+)?(?:(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+)?(\d{3,4})$/;
/** Без року, як ми пишемо в родовід: (31.12.????). */
const NO_YEAR = /^\((\d{1,2})\.(\d{1,2})\.\?{4}\)$/;

/** Значення DATE з файлу → поля форми. Незрозуміле стає «своїми словами», нічого не губиться. */
export function parseGedDate(raw?: string): DateForm {
  const v = (raw ?? '').trim();
  if (!v) return { ...EMPTY };
  const noYear = NO_YEAR.exec(v);
  if (noYear) return { ...EMPTY, mode: 'exact', day: String(+noYear[1]), month: String(+noYear[2]) };
  const phrase = /^\((.*)\)$/s.exec(v);
  if (phrase) return { ...EMPTY, mode: 'text', text: phrase[1].trim() };
  const q = /^(ABT|CAL|EST|BEF|AFT)\s+(.+)$/i.exec(v);
  const core = CORE.exec((q ? q[2] : v).toUpperCase());
  if (!core) return { ...EMPTY, mode: 'text', text: v };
  const qual = q?.[1].toUpperCase();
  const mode: DateMode = !qual ? 'exact' : qual === 'BEF' ? 'before' : qual === 'AFT' ? 'after' : 'about';
  return {
    ...EMPTY, mode,
    day: core[1] ? String(+core[1]) : '',
    month: core[2] ? String(MONTHS.indexOf(core[2]) + 1) : '',
    year: String(+core[3]),
    ...(mode === 'about' ? { qualifier: qual } : {}),
  };
}

const num = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);

/**
 * Поля форми → значення DATE ('' – дата невідома) або пояснення, що не так.
 * today – щоб не приймати дат із майбутнього.
 */
export function buildGedDate(f: DateForm, today: Date): { value: string } | { error: string } {
  if (f.mode === 'unknown') return { value: '' };
  if (f.mode === 'text') {
    const t = f.text.replace(/[()\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return { error: 'Напишіть дату своїми словами або оберіть «Невідомо».' };
    if (t.length > 60) return { error: 'Задовгий текст дати: не більше 60 знаків.' };
    return { value: `(${t})` };
  }
  const has = (s: string) => s.trim() !== '';
  const day = has(f.day) ? num(f.day) : undefined;
  const month = has(f.month) ? num(f.month) : undefined;
  const year = has(f.year) ? num(f.year) : undefined;
  if (day !== undefined && !(day >= 1 && day <= 31)) return { error: 'День – число від 1 до 31.' };
  if (month !== undefined && !(month >= 1 && month <= 12)) return { error: 'Оберіть місяць зі списку.' };
  if (year !== undefined && !(year >= 1000 && year <= today.getFullYear())) {
    return { error: `Рік – чотири цифри, не пізніше ${today.getFullYear()}.` };
  }
  if (day !== undefined && month === undefined) return { error: 'Якщо відомий день, вкажіть і місяць.' };
  // День має бути в цьому місяці (29 лютого – лише у високосний рік; без року дозволяємо).
  if (day !== undefined && month !== undefined && day > new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate()) {
    return { error: `У ${MONTHS_IN[month - 1]}${year === undefined ? '' : ` ${year} року`} немає ${day}-го числа.` };
  }
  if (year === undefined) {
    if (f.mode === 'exact' && day !== undefined && month !== undefined) {
      return { value: `(${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.????)` };
    }
    return { error: 'Вкажіть рік. Без року можна лише точний день і місяць.' };
  }
  const when = new Date(year, (month ?? 1) - 1, day ?? 1);
  if (when > today) return { error: 'Ця дата ще не настала.' };
  const core = [day, month && MONTHS[month - 1], year].filter(x => x !== undefined && x !== '').join(' ');
  const prefix = { exact: '', about: `${f.qualifier ?? 'ABT'} `, before: 'BEF ', after: 'AFT ' }[f.mode];
  return { value: prefix + core };
}

/** Чи це значення ми самі вміємо записати: так сервер не пускає у файл нічого іншого. */
export function isEditableGedDate(value: string, today: Date): boolean {
  if (value.length > 80 || /[\r\n]/.test(value)) return false;
  const built = buildGedDate(parseGedDate(value), today);
  return 'value' in built && built.value === value;
}

/** Як дату буде показано на сайті (те саме, що dates.ts робить із файлу). */
export function previewDate(f: DateForm): string {
  if (f.mode === 'unknown') return 'невідомо';
  if (f.mode === 'text') return f.text.trim();
  const p = (s: string) => s.trim().padStart(2, '0');
  const year = f.year.trim() || '????';
  const core = f.month.trim() ? [f.day.trim() && p(f.day), p(f.month), year].filter(Boolean).join('.') : year;
  return { exact: '', about: 'бл. ', before: 'до ', after: 'після ' }[f.mode] + core;
}

export type EventTag = 'BIRT' | 'DEAT';

/**
 * Ставить дату події людини (BIRT чи DEAT) у файлі, решту не чіпає.
 * - Подія є: міняємо рядок DATE (примітки під ним лишаються); '' прибирає DATE разом із ними.
 * - Події немає: дописуємо після імені й статі (DEAT – після народження).
 * - Смерть без дати – `1 DEAT Y`: людина померла, коли – невідомо. Народження без нічого – прибираємо.
 * Повертає null, якщо такої людини немає.
 */
export function setEventDate(ged: string, id: string, tag: EventTag, value: string): string | null {
  const eol = ged.includes('\r\n') ? '\r\n' : '\n';
  const lines = ged.split(/\r?\n/);
  const start = lines.findIndex(l => l.replace(/^﻿/, '').trimEnd() === `0 @${id}@ INDI`);
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !/^\s*0\s/.test(lines[end])) end++;
  const level = (l: string) => Number(/^\s*(\d+)\s/.exec(l)?.[1] ?? 99);
  const tagOf = (l: string) => /^\s*\d+\s+(\S+)/.exec(l)?.[1].toUpperCase();
  const blockEnd = (at: number) => { let k = at + 1; while (k < end && level(lines[k]) > 1) k++; return k; };

  const ev = lines.findIndex((l, k) => k > start && k < end && level(l) === 1 && tagOf(l) === tag);
  if (ev < 0) {
    if (!value && tag === 'BIRT') return ged;
    // Після останнього з NAME, SEX (і BIRT для смерті) – там, де події зазвичай і стоять.
    const after = tag === 'DEAT' ? ['NAME', 'SEX', 'BIRT'] : ['NAME', 'SEX'];
    let at = start + 1;
    for (let k = start + 1; k < end; k++) if (level(lines[k]) === 1 && after.includes(tagOf(lines[k]) ?? '')) at = blockEnd(k);
    lines.splice(at, 0, ...(value ? [`1 ${tag}`, `2 DATE ${value}`] : [`1 ${tag} Y`]));
    return lines.join(eol);
  }
  const stop = blockEnd(ev);
  const date = lines.findIndex((l, k) => k > ev && k < stop && level(l) === 2 && tagOf(l) === 'DATE');
  if (date >= 0 && value) {
    lines[date] = lines[date].replace(/^(\s*2\s+DATE)\b.*$/, `$1 ${value}`);
  } else if (date >= 0) {
    let k = date + 1;
    while (k < stop && level(lines[k]) > 2) k++;
    lines.splice(date, k - date);
  } else if (value) {
    lines.splice(ev + 1, 0, `2 DATE ${value}`);
  }
  // Подія без жодного рядка під нею: смерть – «Y» (померла, дата невідома), народження – прибрати.
  const nowStop = blockEnd(ev);
  if (nowStop === ev + 1) {
    if (tag === 'DEAT') lines[ev] = '1 DEAT Y';
    else lines.splice(ev, 1);
  } else if (/^\s*1\s+DEAT\s+Y\s*$/i.test(lines[ev])) {
    lines[ev] = '1 DEAT';
  }
  return lines.join(eol);
}
