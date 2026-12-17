import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readExtras } from './gedcomExtras';

describe('readExtras', () => {
  it('читає прізвище після шлюбу й назву джерела з демонстраційної родини', () => {
    const extras = readExtras(readFileSync('public/family-demo.ged', 'utf8'));
    expect(extras.get('I2')).toMatchObject({ marriedNames: ['Калинчук'], sources: [{ title: 'Вигадана родинна роздруківка', links: [] }], pedigree: {} });
    expect(extras.get('I2')?.dates.BIRT).toBe('ABT 1840');
    expect(extras.get('I27')?.pedigree).toEqual({ F9: 'adopted' });
    expect(extras.get('I1')?.marriedNames).toEqual([]);
  });
  it('розуміє _MARNM, CRLF і не плутає TYPE інших записів', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Ольга /Гнатюк/', '2 _MARNM Шевченко', '1 EVEN', '2 TYPE married',
      '1 BIRT', '2 SOUR @S9@', '0 @S9@ SOUR', '1 TITL Метрична книга', '0 TRLR',
    ].join('\r\n');
    expect(readExtras(ged).get('I1')).toEqual({
      marriedNames: ['Шевченко'], sources: [{ title: 'Метрична книга', links: [] }], pedigree: {},
      dates: { BIRT: '' }, died: false, facts: [],
    });
  });
  it('бере інтернет-адреси з приміток джерела й WWW, архівні копії позначає окремо', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 SOUR @S1@', '2 PAGE арк. 5', '1 SOUR @S1@',
      '0 @S1@ SOUR', '1 TITL Вигадана стаття',
      '1 NOTE Посилання: https://example.org/stattia/?a=1.',
      '1 NOTE Архівна копія (Wayback Machine): https://web.archive.org/web/20260101000000/https://example.org/stattia/?a=1',
      '1 NOTE Ще раз: https://example.org/stattia/?a=1',
      '1 WWW https://example.com/kopiia',
      '1 NOTE Без адрес.', '2 CONT https://example.net/ne-z-pershoho-riadka',
      '0 TRLR',
    ].join('\n');
    expect(readExtras(ged).get('I1')?.sources).toEqual([{
      title: 'Вигадана стаття',
      links: [
        { url: 'https://example.org/stattia/?a=1', archive: false },
        { url: 'https://web.archive.org/web/20260101000000/https://example.org/stattia/?a=1', archive: true },
        { url: 'https://example.com/kopiia', archive: false },
        { url: 'https://example.net/ne-z-pershoho-riadka', archive: false },
      ],
    }]);
  });
  it('дати народження й смерті як у файлі: перша подія, і смерть без дати', () => {
    const ged = [
      '0 @I1@ INDI', '1 BIRT', '2 PLAC Київ', '2 DATE CAL 1867', '1 BIRT', '2 DATE 1868', '1 DEAT Y',
      '0 @I2@ INDI', '1 NAME Ганна /Вигадана/', '1 DEAT', '2 DATE (19??)', '3 NOTE Дата? Ні.',
      '0 TRLR',
    ].join('\n');
    const e = readExtras(ged);
    expect(e.get('I1')).toMatchObject({ dates: { BIRT: 'CAL 1867', DEAT: '' }, died: true });
    expect(e.get('I2')).toMatchObject({ dates: { DEAT: '(19??)' }, died: true });
  });
});
