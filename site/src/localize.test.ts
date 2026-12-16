import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { expect, it } from 'vitest';
import { readExtras } from './gedcomExtras';
import { latinFamily } from './localize';

it('імена, прізвища після шлюбу й місця – латиницею, примітки – як записано', () => {
  const text = readFileSync('public/family-demo.ged', 'utf8');
  const model = gedcomToModel(text), extras = readExtras(text);
  const latin = latinFamily(model, extras);
  const cyr = /[а-яґєії]/i;
  for (const i of latin.model.indis) {
    expect(`${i.firstName ?? ''} ${i.lastName ?? ''} ${i.birth?.place ?? ''} ${i.death?.place ?? ''}`).not.toMatch(cyr);
    const before = model.indis.find(x => x.id === i.id)!;
    expect(i.notes).toEqual(before.notes);
    expect(i.famc).toBe(before.famc);
  }
  for (const e of latin.extras.values()) expect(e.marriedNames.join(' ')).not.toMatch(cyr);
  expect(latin.model.indis.find(i => i.id === 'I2')?.lastName).toBe('Berezhna');
  // Оригінал не змінено.
  expect(model.indis.find(i => i.id === 'I2')?.lastName).toBe('Бережна');
});
