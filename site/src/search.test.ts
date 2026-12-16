import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { readExtras } from './gedcomExtras';
import { searchPeople } from './search';

const text = readFileSync('public/family-demo.ged', 'utf8');
const demo = gedcomToModel(text);
const extras = readExtras(text);
const ids = (q: string) => searchPeople(demo.indis, extras, q).map(p => p.id);

describe('searchPeople', () => {
  it('порожній запит – нікого', () => expect(ids('  ')).toEqual([]));
  it('за прізвищем, без різниці великих літер', () => {
    const r = searchPeople(demo.indis, extras, 'КАЛИНЧУК');
    expect(r.length).toBeGreaterThan(3);
    expect(r.every(p => p.lastName === 'Калинчук' || extras.get(p.id)?.marriedNames.includes('Калинчук'))).toBe(true);
  });
  it('слова в будь-якому порядку, і прізвище після шлюбу теж знаходить', () => {
    expect(ids('Текля Бережна')).toEqual(['I2']);
    expect(ids('бережна текля')).toEqual(['I2']);
    expect(ids('текля калинчук')).toEqual(['I2']);
  });
  it('частина слова; хто починається з запиту – вище', () => {
    const r = ids('калин');
    expect(r).toContain('I2');
    expect(ids('ля')[0]).not.toBe(undefined);
  });
  it('ім\'я й прізвище важать більше, ніж по батькові чи прізвище після шлюбу', () => {
    const ged = ['0 @I1@ INDI', '1 NAME Ганна Андріївна /Вигадана/', '1 NAME /Петренко/', '2 TYPE married',
      '0 @I2@ INDI', '1 NAME Андрій /Петренко/', '0 TRLR'].join('\n');
    expect(searchPeople(gedcomToModel(ged).indis, readExtras(ged), 'петренко анд').map(p => p.id)).toEqual(['I2', 'I1']);
  });
  it('апостроф будь-якого виду', () => {
    const ged = ['0 @I1@ INDI', "1 NAME Мар'яна /Вигадана/", '0 TRLR'].join('\n');
    const m = gedcomToModel(ged);
    expect(searchPeople(m.indis, readExtras(ged), 'мар’яна').map(p => p.id)).toEqual(['I1']);
  });
});
