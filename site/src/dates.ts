import type { DateOrRange } from 'topola/model';

type DateValue = NonNullable<DateOrRange['date']>;

const APPROX = new Set(['abt', 'cal', 'est']);
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WORDS = { uk: { about: 'бл.', before: 'до', after: 'після' }, en: { about: 'c.', before: 'before', after: 'after' } };

/** Повна дата: 21.02.1870 українською, 21 Feb 1870 англійською (без плутанини день/місяць). */
function one(d: DateValue, full: boolean, lang: 'uk' | 'en'): string {
  const year = d.year === undefined ? '?' : String(d.year);
  const text = !full || !d.month ? year
    : lang === 'en' ? [d.day, MONTHS_EN[d.month - 1], year].filter(Boolean).join(' ')
    : [d.day && String(d.day).padStart(2, '0'), String(d.month).padStart(2, '0'), year].filter(Boolean).join('.');
  return APPROX.has((d.qualifier ?? '').toLowerCase()) ? `${WORDS[lang].about} ${text}` : text;
}

/**
 * Дата українською чи англійською. full=false лишає тільки рік: так показуємо роки життя
 * під іменем і на картках дерева. Дата, записана своїми словами, лишається як є.
 */
export function formatDate(e: DateOrRange | undefined, full = false, lang: 'uk' | 'en' = 'uk'): string {
  if (e?.date) return e.date.year === undefined && e.date.text ? e.date.text : one(e.date, full, lang);
  const { from, to } = e?.dateRange ?? {};
  if (from && to) return `${one(from, full, lang)}–${one(to, full, lang)}`;
  if (to) return `${WORDS[lang].before} ${one(to, full, lang)}`;
  if (from) return `${WORDS[lang].after} ${one(from, full, lang)}`;
  return '';
}

/** Рядок років життя для картки: «1892 – 1964», «* 1980», «* бл. 1835 † 1901». */
export function lifespan(birth?: DateOrRange, death?: DateOrRange, lang: 'uk' | 'en' = 'uk'): string {
  const b = formatDate(birth, false, lang), d = formatDate(death, false, lang);
  if (/^\d+$/.test(b) && /^\d+$/.test(d)) return `${b} – ${d}`;
  return [b && `* ${b}`, d && `† ${d}`].filter(Boolean).join(' ');
}

/** Коли збережено копію родоводу на телефоні: «17.12.2026, 14:05» / «17 Dec 2026, 14:05». Невідомо коли – порожньо. */
export function formatSavedAt(d: Date, lang: 'uk' | 'en' = 'uk'): string {
  if (!d.getTime()) return '';
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = lang === 'en'
    ? `${d.getDate()} ${MONTHS_EN[d.getMonth()]} ${d.getFullYear()}`
    : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  return `${day}, ${time}`;
}
