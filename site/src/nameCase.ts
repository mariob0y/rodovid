// Ім'я й прізвище в родовому відмінку: «сестра Андрія Ткачука», «син Ганни Соколової».
// Правила – звичайні українські; на незвичне ім'я відповідаємо undefined, а не вгадуємо.

const VOWEL_OR_APOS = /[аеєиіїоуюяь'’ʼ]$/i;
/** Відмінок останнього слова в подвійному (Петро-Іван): відмінюємо кожну частину. */
const each = (word: string, f: (w: string) => string | undefined) => {
  const parts = word.split('-').map(f);
  return parts.every(p => p !== undefined) ? parts.join('-') : undefined;
};
/** -а → -и (Ольга → Ольги), після ж, ч, ш, щ – -і (Маша → Маші). */
const aToI = (w: string) => w.slice(0, -1) + (/[жчшщ]а$/i.test(w) ? 'і' : 'и');
/** -я → -ї після голосного чи апострофа (Марія → Марії), інакше -і (Наталя → Наталі). */
const yaToI = (w: string) => w.slice(0, -1) + (VOWEL_OR_APOS.test(w.slice(0, -1)) ? 'ї' : 'і');

function maleGiven(w: string): string | undefined {
  if (/ій$|ей$|ай$/i.test(w)) return w.slice(0, -1) + 'я'; // Андрій → Андрія
  if (/о$/i.test(w)) return w.slice(0, -1) + 'а'; // Петро → Петра
  if (/а$/i.test(w)) return aToI(w); // Микола → Миколи
  if (/я$/i.test(w)) return yaToI(w); // Ілля → Іллі
  if (/ь$/i.test(w)) return w.slice(0, -1) + 'я'; // Василь → Василя
  if (/^ігор$/i.test(w)) return w + 'я';
  if (/ір$/i.test(w)) return w.slice(0, -2) + 'ора'; // Федір → Федора, Сидір → Сидора
  if (/[бвгґджзклмнпрстфхцчшщ]$/i.test(w)) return w + 'а'; // Іван → Івана
  return undefined;
}
function femaleGiven(w: string): string | undefined {
  if (/а$/i.test(w)) return aToI(w); // Анна → Анни
  if (/я$/i.test(w)) return yaToI(w); // Марія → Марії, Наталя → Наталі
  if (/ов$/i.test(w)) return w + 'і'; // Любов → Любові
  return undefined;
}
function maleSurname(w: string): string | undefined {
  if (/[сцз]ький$|[^і]ий$/i.test(w)) return w.slice(0, -2) + 'ого'; // Пасічинський → Пасічинського
  if (/ій$/i.test(w)) return w.slice(0, -1) + 'я';
  if (/о$/i.test(w)) return w.slice(0, -1) + 'а'; // Бондаренко → Бондаренка
  if (/а$/i.test(w)) return aToI(w);
  if (/я$/i.test(w)) return yaToI(w);
  if (/ець$/i.test(w)) return w.slice(0, -3) + 'ця'; // Кравець → Кравця
  if (/ів$/i.test(w)) return w.slice(0, -2) + 'ова'; // Данилів → Данилова
  if (/ь$|й$/i.test(w)) return w.slice(0, -1) + 'я'; // Москаль → Москаля
  if (/[бвгґджзклмнпрстфхцчшщ]$/i.test(w)) return w + 'а'; // Ткачук → Ткачука
  return undefined;
}
function femaleSurname(w: string): string | undefined {
  // Прикметникові: Пасічинська, Сєрова, Іванова, Пушкіна, Хрипла → -ої.
  if (/(ськ|цьк|зьк|ов|ев|єв|ін|їн|пл)а$/i.test(w)) return w.slice(0, -1) + 'ої';
  if (/а$/i.test(w)) return aToI(w); // Сорока → Сороки
  if (/я$/i.test(w)) return yaToI(w);
  return w; // Ткачук, Бондаренко, Гнатишин – не відмінюються
}

/**
 * «Андрія Ткачука» для людини з ім'ям «Андрій Тарасович» і прізвищем «Ткачук» (по батькові
 * пропускаємо). undefined – стать невідома, ім'я незвичне чи записане не кирилицею.
 */
export function genitiveName(firstName: string | undefined, lastName: string | undefined, sex: string | undefined): string | undefined {
  const given = (firstName ?? '').trim().split(/\s+/)[0];
  const male = sex === 'M';
  if (!given || (sex !== 'M' && sex !== 'F') || !/^[а-яґєіїʼ'’-]+$/i.test(given)) return undefined;
  const g = each(given, male ? maleGiven : femaleGiven);
  const surname = (lastName ?? '').trim();
  if (!surname) return g;
  if (!/^[а-яґєіїʼ'’ -]+$/i.test(surname)) return undefined;
  const s = surname.split(' ').map(w => each(w, male ? maleSurname : femaleSurname));
  return g && s.every(Boolean) ? `${g} ${s.join(' ')}` : undefined;
}
