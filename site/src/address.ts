/**
 * Адреси сайту: /person/I7 – картка людини, /cases – «Справи репресованих», /users – «Користувачі та входи», / – саме дерево.
 * В адресі лише номер людини, без імені: посилання лишаються в месенджерах та історії браузера.
 * Чисті функції без DOM; з історією браузера їх з'єднує useAddress.ts.
 */

export type Place = { kind: 'tree' } | { kind: 'person'; id: string } | { kind: 'cases' } | { kind: 'users' };

export const TREE = '/';
export const CASES = '/cases';
export const USERS = '/users';
/** «Ким доводиться»: своєї адреси не має (лишається адреса картки), але «Назад» його закриває. */
export const KIN = 'kin';

export const personPath = (id: string) => `/person/${encodeURIComponent(id)}`;

/** Невідома адреса – просто дерево. */
export function placeAt(pathname: string): Place {
  const path = pathname.replace(/\/+$/, '');
  if (path === CASES) return { kind: 'cases' };
  if (path === USERS) return { kind: 'users' };
  const id = /^\/person\/([^/]+)$/.exec(path)?.[1];
  if (id) {
    try { return { kind: 'person', id: decodeURIComponent(id) }; } catch { /* зіпсована адреса */ }
  }
  return { kind: 'tree' };
}

/** Запис в історії браузера: що відкрито (адреса або KIN) і що було відкрито до нього на сайті. */
export type Entry = { key: string; trail: string[] };

export type Step =
  | { kind: 'stay' }
  | { kind: 'back'; steps: number }
  | { kind: 'push' | 'replace'; entry: Entry };

const MAX_TRAIL = 100;

/**
 * Як перейти від запису історії now до того, що відкрито тепер (to).
 * Закрити картку – це повернутися до дерева, а не додати ще одну сторінку: інакше «Назад» знову відкривало б закрите.
 * Дерева в історії немає (картку відкрито за посиланням) – дерево стає на місце картки.
 */
export function stepTo(now: Entry, to: string): Step {
  if (to === now.key) return { kind: 'stay' };
  const { trail } = now;
  const overlay = now.key === KIN || now.key === CASES || now.key === USERS;
  if (to === TREE || (overlay && trail.at(-1) === to)) {
    const at = trail.lastIndexOf(to);
    return at < 0 ? { kind: 'replace', entry: { key: to, trail } } : { kind: 'back', steps: trail.length - at };
  }
  // До «Ким доводиться» повернутися не можна (вибраних людей в адресі немає), тож в історії його не лишаємо.
  if (now.key === KIN) return { kind: 'replace', entry: { key: to, trail } };
  return { kind: 'push', entry: { key: to, trail: [...trail, now.key].slice(-MAX_TRAIL) } };
}

/** Запис із history.state; чужий або порожній – щойно відкрита сторінка. */
export function entryOf(state: unknown, pathname: string): Entry {
  const e = (state as { rodovid?: Partial<Entry> } | null)?.rodovid;
  if (typeof e?.key === 'string' && Array.isArray(e.trail)) return { key: e.key, trail: e.trail };
  return { key: pathname, trail: [] };
}
