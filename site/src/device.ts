/**
 * Назва пристрою для сторінки «Користувачі та входи»: «iPhone · Safari».
 * Лише те, що браузер сам каже про себе (User-Agent). Модель телефону браузери здебільшого приховують.
 */
const BROWSERS: [RegExp, string][] = [
  // Порядок важливий: майже кожен браузер називає себе ще й Chrome або Safari.
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/OPR\/|Opera/, 'Opera'],
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Version\/.*Safari\//, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android.*Mobile/, 'Android'],
  [/Android/, 'Android (планшет)'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'Chromebook'],
  // iPad у Safari теж називає себе Mac, відрізнити їх на сервері не можна.
  [/Macintosh.*Version\/.*Safari\//, 'Mac / iPad'],
  [/Macintosh/, 'Mac'],
  [/Linux/, 'Linux'],
];
const first = (list: [RegExp, string][], agent: string) => list.find(([re]) => re.test(agent))?.[1];

/** Порожньо – пристрій невідомий. */
export function deviceName(agent: string | undefined, tablet = 'планшет'): string {
  if (!agent) return '';
  return [first(SYSTEMS, agent)?.replace('планшет', tablet), first(BROWSERS, agent)].filter(Boolean).join(' · ');
}
