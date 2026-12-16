import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { expect, it } from 'vitest';
import { relationToCenter } from './centerRelation';
import { TEXT } from './i18n';
import { latinFamily } from './localize';

const demo = gedcomToModel(readFileSync('public/family-demo.ged', 'utf8'));
const uk = (center: string, id: string) => relationToCenter(demo, center, id, TEXT.uk, 'uk');

it('ким людина доводиться тій, що в центрі: назва й ім\'я в родовому відмінку', () => {
  expect(uk('I7', 'I7')).toBe('');
  expect(uk('I7', 'I5')).toMatch(/^батько \S+ \S+$/);
  expect(uk('I7', 'I11')).toMatch(/^стрий /);
  expect(uk('I14', 'I18')).toMatch(/^не кровн/);
});
it('англійською – присвійний відмінок', () => {
  const latin = latinFamily(demo, new Map()).model;
  expect(relationToCenter(latin, 'I7', 'I11', TEXT.en, 'en')).toMatch(/^\S+ \S+'s paternal uncle$/);
});
