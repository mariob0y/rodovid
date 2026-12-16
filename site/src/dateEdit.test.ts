import { describe, expect, it } from 'vitest';
import { buildGedDate, isEditableGedDate, parseGedDate, previewDate, setEventDate, type DateForm } from './dateEdit';

const TODAY = new Date(2026, 11, 15);
const form = (f: Partial<DateForm>): DateForm => ({ mode: 'exact', day: '', month: '', year: '', text: '', ...f });
const build = (f: Partial<DateForm>) => buildGedDate(form(f), TODAY);

describe('дата: форма ↔ GEDCOM', () => {
  it('усе, що ми пишемо, читається назад тим самим', () => {
    for (const v of ['9 SEP 2023', 'MAY 1996', '1965', 'ABT 1857', 'CAL 1867', 'EST 1900', 'BEF 10 AUG 1895',
      'AFT 1944', '(31.12.????)', '(1850-ті)', '(19??)', ''])
      expect(isEditableGedDate(v, TODAY), v).toBe(true);
  });
  it('розбирає дату з файлу на поля', () => {
    expect(parseGedDate('28 MAY 1996')).toMatchObject({ mode: 'exact', day: '28', month: '5', year: '1996' });
    expect(parseGedDate('CAL 1867')).toMatchObject({ mode: 'about', year: '1867', qualifier: 'CAL' });
    expect(parseGedDate('BEF 10 AUG 1895')).toMatchObject({ mode: 'before', day: '10', month: '8', year: '1895' });
    expect(parseGedDate('(31.12.????)')).toMatchObject({ mode: 'exact', day: '31', month: '12', year: '' });
    expect(parseGedDate('(1850-ті)')).toMatchObject({ mode: 'text', text: '1850-ті' });
    expect(parseGedDate(undefined)).toMatchObject({ mode: 'unknown' });
    // Незрозуміле не губиться: стає текстом, який видно у формі.
    expect(parseGedDate('BET 1850 AND 1855')).toMatchObject({ mode: 'text', text: 'BET 1850 AND 1855' });
  });
  it('збирає дату з полів', () => {
    expect(build({ day: '9', month: '9', year: '2023' })).toEqual({ value: '9 SEP 2023' });
    expect(build({ mode: 'about', year: '1857' })).toEqual({ value: 'ABT 1857' });
    expect(build({ mode: 'about', year: '1868', qualifier: 'CAL' })).toEqual({ value: 'CAL 1868' });
    expect(build({ mode: 'before', day: '10', month: '8', year: '1895' })).toEqual({ value: 'BEF 10 AUG 1895' });
    expect(build({ mode: 'after', month: '3', year: '1944' })).toEqual({ value: 'AFT MAR 1944' });
    expect(build({ day: '31', month: '12' })).toEqual({ value: '(31.12.????)' });
    expect(build({ mode: 'text', text: ' 1850-ті (приблизно) ' })).toEqual({ value: '(1850-ті приблизно)' });
    expect(build({ mode: 'unknown', year: '1990' })).toEqual({ value: '' });
  });
  it('пояснює, що не так', () => {
    expect(build({ day: '30', month: '2', year: '1990' })).toEqual({ error: 'У лютому 1990 року немає 30-го числа.' });
    expect(build({ day: '29', month: '2', year: '1991' })).toHaveProperty('error');
    expect(build({ day: '29', month: '2', year: '1992' })).toEqual({ value: '29 FEB 1992' });
    expect(build({ day: '5', year: '1990' })).toEqual({ error: 'Якщо відомий день, вкажіть і місяць.' });
    expect(build({ year: '96' })).toHaveProperty('error');
    expect(build({ year: '2027' })).toHaveProperty('error');
    expect(build({ day: '16', month: '12', year: '2026' })).toEqual({ error: 'Ця дата ще не настала.' });
    expect(build({ mode: 'about', month: '5' })).toHaveProperty('error');
    expect(build({ mode: 'text', text: '  ' })).toHaveProperty('error');
    expect(isEditableGedDate('1990\n0 @X@ INDI', TODAY)).toBe(false);
    expect(isEditableGedDate('BET 1850 AND 1855', TODAY)).toBe(false);
  });
  it('показує, як буде на сайті', () => {
    expect(previewDate(form({ day: '9', month: '9', year: '2023' }))).toBe('09.09.2023');
    expect(previewDate(form({ mode: 'about', year: '1857' }))).toBe('бл. 1857');
    expect(previewDate(form({ mode: 'before', month: '8', year: '1895' }))).toBe('до 08.1895');
    expect(previewDate(form({ day: '31', month: '12' }))).toBe('31.12.????');
    expect(previewDate(form({ mode: 'unknown' }))).toBe('невідомо');
  });
});

const GED = [
  '0 HEAD',
  '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 SEX M', '1 BIRT', '2 DATE 1960', '3 NOTE Рік – зі схеми.', '2 PLAC Київ',
  '1 FAMS @F1@',
  '0 @I2@ INDI', '1 NAME Марія /Вигадана/', '1 SEX F', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Петро /Вигаданий/', '1 BIRT', '2 DATE 1900', '1 DEAT Y', '1 FAMC @F1@',
  '0 TRLR', '',
].join('\n');
const rec = (ged: string, id: string) => {
  const l = ged.split('\n'); const s = l.indexOf(`0 @${id}@ INDI`);
  return l.slice(s + 1, l.findIndex((x, k) => k > s && x.startsWith('0 ')));
};

describe('setEventDate', () => {
  it('міняє лише дату, примітка й місце лишаються', () => {
    const out = setEventDate(GED, 'I1', 'BIRT', '5 NOV 1960')!;
    expect(rec(out, 'I1')).toEqual(['1 NAME Іван /Вигаданий/', '1 SEX M', '1 BIRT', '2 DATE 5 NOV 1960', '3 NOTE Рік – зі схеми.', '2 PLAC Київ', '1 FAMS @F1@']);
    expect(out.replace('5 NOV 1960', '1960')).toBe(GED);
  });
  it('невідома дата прибирає DATE з її приміткою, подія з місцем лишається', () => {
    expect(rec(setEventDate(GED, 'I1', 'BIRT', '')!, 'I1')).toEqual(['1 NAME Іван /Вигаданий/', '1 SEX M', '1 BIRT', '2 PLAC Київ', '1 FAMS @F1@']);
  });
  it('додає події, яких не було: народження після статі, смерть після народження', () => {
    const born = setEventDate(GED, 'I2', 'BIRT', '1962')!;
    expect(rec(born, 'I2')).toEqual(['1 NAME Марія /Вигадана/', '1 SEX F', '1 BIRT', '2 DATE 1962', '1 FAMS @F1@']);
    const died = setEventDate(born, 'I2', 'DEAT', 'ABT 2020')!;
    expect(rec(died, 'I2')).toEqual(['1 NAME Марія /Вигадана/', '1 SEX F', '1 BIRT', '2 DATE 1962', '1 DEAT', '2 DATE ABT 2020', '1 FAMS @F1@']);
    expect(rec(setEventDate(GED, 'I2', 'DEAT', '')!, 'I2')).toContain('1 DEAT Y');
    expect(setEventDate(GED, 'I2', 'BIRT', '')).toBe(GED);
  });
  it('смерть: Y стає датою і навпаки; порожнє народження зникає', () => {
    const dated = setEventDate(GED, 'I3', 'DEAT', '1950')!;
    expect(rec(dated, 'I3')).toEqual(['1 NAME Петро /Вигаданий/', '1 BIRT', '2 DATE 1900', '1 DEAT', '2 DATE 1950', '1 FAMC @F1@']);
    expect(setEventDate(dated, 'I3', 'DEAT', '')).toBe(GED);
    expect(rec(setEventDate(GED, 'I3', 'BIRT', '')!, 'I3')).toEqual(['1 NAME Петро /Вигаданий/', '1 DEAT Y', '1 FAMC @F1@']);
  });
  it('немає людини – null; переноси рядків Windows лишаються', () => {
    expect(setEventDate(GED, 'I9', 'BIRT', '1990')).toBeNull();
    const win = setEventDate(GED.replace(/\n/g, '\r\n'), 'I2', 'BIRT', '1962')!;
    expect(win).not.toMatch(/[^\r]\n/);
  });
});
