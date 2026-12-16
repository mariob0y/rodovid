// Транслітерація з української латиницею за офіційними правилами
// (постанова Кабміну № 55 від 27.01.2010, таблиця «паспортна»).
// На початку слова Є, Ї, Й, Ю, Я пишуться як Ye, Yi, Y, Yu, Ya, в інших позиціях – ie, i, i, iu, ia.
// «зг» – zgh (щоб не плутати з «ж»). Апостроф і м'який знак не передаються.
// Російські літери, які трапляються в старих записах, – за тим самим принципом.

const BASE: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i',
  й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh',
  ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia',
  ё: 'io', ъ: '', ы: 'y', э: 'e',
};
const INITIAL: Record<string, string> = { є: 'ye', ї: 'yi', й: 'y', ю: 'yu', я: 'ya', ё: 'yo' };
const APOSTROPHES = /['’ʼ`´]/;
const isLetter = (c?: string) => !!c && /\p{L}/u.test(c);
const isUpper = (c?: string) => !!c && c !== c.toLowerCase();

/** Текст латиницею; усе, що не кирилиця (цифри, розділові знаки, латиниця), лишається як є. */
export function translit(text: string): string {
  const chars = [...text];
  let out = '';
  chars.forEach((c, k) => {
    const low = c.toLowerCase();
    if (APOSTROPHES.test(c) && isLetter(chars[k - 1]) && isLetter(chars[k + 1])) return; // Знам'янка → Znamianka
    if (!(low in BASE)) { out += c; return; }
    const prev = chars[k - 1];
    // Початок слова: перед літерою немає іншої літери (апостроф усередині слова початком не є).
    const initial = !isLetter(prev) && !(APOSTROPHES.test(prev ?? '') && isLetter(chars[k - 2]));
    let lat = (initial && INITIAL[low]) || BASE[low];
    if (low === 'г' && prev?.toLowerCase() === 'з') lat = 'gh';
    if (!lat || !isUpper(c)) { out += lat; return; }
    // Велика літера: усе слово великими (ЩУКА → SHCHUKA) чи лише перша (Щука → Shchuka).
    const wordUpper = isUpper(chars[k + 1]) || (isUpper(prev) && !isLetter(chars[k + 1]));
    out += wordUpper ? lat.toUpperCase() : lat[0].toUpperCase() + lat.slice(1);
  });
  return out;
}
