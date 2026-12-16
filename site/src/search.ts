import type { gedcomToModel } from 'topola/gedcom';
import type { PersonExtras } from './gedcomExtras';

type Person = ReturnType<typeof gedcomToModel>['indis'][number];

/** Для порівняння: малі літери, один вид апострофа, без зайвих пробілів. */
const norm = (s: string) => s.toLowerCase().replace(/[’ʼ`´]/g, "'").replace(/\s+/g, ' ').trim();

/**
 * Пошук людей за ім'ям: кожне слово запиту має бути в імені, по батькові чи прізвищі
 * (і дівочому, і після шлюбу), у будь-якому порядку й з будь-якого місця слова.
 * Вище ті, в кого слова запиту – початки імені чи прізвища при народженні, далі – початки
 * будь-яких слів (по батькові, прізвище після шлюбу), потім за прізвищем і ім'ям.
 */
export function searchPeople(people: Person[], extras: Map<string, PersonExtras>, query: string, limit = 30): Person[] {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const collator = new Intl.Collator('uk');
  const found = people.flatMap(p => {
    const names = norm([p.firstName, p.lastName, ...(extras.get(p.id)?.marriedNames ?? [])].filter(Boolean).join(' ')).split(' ');
    if (!words.every(w => names.some(n => n.includes(w)))) return [];
    const starts = words.filter(w => names.some(n => n.startsWith(w))).length;
    const main = norm([p.firstName?.split(' ')[0], p.lastName].filter(Boolean).join(' ')).split(' ');
    const exact = words.filter(w => main.some(n => n.startsWith(w))).length;
    return [{ p, starts, exact, key: `${p.lastName ?? ''} ${p.firstName ?? ''}` }];
  });
  found.sort((a, b) => b.starts - a.starts || b.exact - a.exact || collator.compare(a.key, b.key));
  return found.slice(0, limit).map(f => f.p);
}
