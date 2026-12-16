import type { gedcomToModel } from 'topola/gedcom';

type Person = ReturnType<typeof gedcomToModel>['indis'][number];

/** Кольори за статтю задає CSS (.sex-m, .sex-f, .sex-u), щоб їх міняла тема. */
export const sexClass = (sex?: string) => (sex === 'M' ? 'sex-m' : sex === 'F' ? 'sex-f' : 'sex-u');

/** Повне ім'я в називному відмінку: «Андрій Тарасович Ткачук». */
export const fullName = (p?: Person, unknown = 'Ім\'я невідоме') => [p?.firstName, p?.lastName].filter(Boolean).join(' ') || unknown;

/** Чоловіча чи жіноча форма слова за статтю; для невідомої – третя. */
export const bySex = (sex: string | undefined, m: string, f: string, other: string) =>
  sex === 'M' ? m : sex === 'F' ? f : other;
