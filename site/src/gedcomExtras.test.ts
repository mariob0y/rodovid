import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readExtras, readNotes } from './gedcomExtras';

describe('readExtras', () => {
  it('читає прізвище після шлюбу й назву джерела з демонстраційної родини', () => {
    const extras = readExtras(readFileSync('public/family-demo.ged', 'utf8'));
    expect(extras.get('I2')).toMatchObject({ marriedNames: ['Калинчук'], sources: [{ title: 'Вигадана родинна роздруківка', links: [] }], pedigree: {} });
    expect(extras.get('I2')?.dates.BIRT).toBe('ABT 1840');
    expect(extras.get('I27')?.pedigree).toEqual({ F9: 'adopted' });
    expect(extras.get('I1')?.marriedNames).toEqual([]);
  });
  it('репресовані: позначка й архівні справи з FACT + TYPE', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 FACT Так', '2 TYPE Репресовано', '2 SOUR @S1@',
      '1 FACT П-100, Вигаданий архів', '2 TYPE Архівна справа',
      '1 FACT Р-200, Другий ар', '2 CONC хів', '2 TYPE Архівна справа',
      '0 @I2@ INDI', '1 NAME Ганна /Вигадана/', '1 FACT Так', '2 TYPE Репресовано',
      '0 @I3@ INDI', '1 NAME Петро /Вигаданий/', '1 FACT Ні', '2 TYPE Репресовано',
      '0 @I4@ INDI', '1 NAME Олена /Вигадана/', '1 FACT П-300', '2 TYPE Архівна справа',
      '0 TRLR',
    ].join('\n');
    const extras = readExtras(ged);
    expect(extras.get('I1')?.repression).toEqual({
      about: [],
      cases: [
        { ref: 'П-100, Вигаданий архів', documents: [], found: false, links: [] },
        { ref: 'Р-200, Другий архів', documents: [], found: false, links: [] },
      ],
      echelons: [],
    });
    expect(extras.get('I2')?.repression).toEqual({ cases: [], echelons: [], about: [] });
    expect(extras.get('I3')?.repression).toBeUndefined();
    expect(extras.get('I4')?.repression).toBeUndefined();
  });
  it('справа знайдена в архіві: посилання в NOTE/WWW або позначка, а службові примітки не потрапляють у readNotes', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 NOTE Звичайна примітка.',
      '1 FACT Так', '2 TYPE Репресовано',
      '1 FACT П-101, Вигаданий архів', '2 TYPE Архівна справа',
      '2 NOTE Посилання: https://example.org/files/101/', '3 CONT Ще: https://example.org/files/101/copy.',
      '1 FACT П-102, Вигаданий архів', '2 TYPE Архівна справа', '2 WWW https://example.org/files/102/',
      '1 FACT П-103, Вигаданий архів', '2 TYPE Архівна справа', '2 NOTE Знайдено в архіві, не оцифровано.',
      '1 FACT П-104, Вигаданий архів', '2 TYPE Архівна справа', '2 NOTE За книгою справу знищено.',
      '1 FACT Жив у селі', '2 TYPE Переїзд', '2 NOTE Примітка до звичайного факту.',
      '0 TRLR',
    ].join('\n');
    expect(readExtras(ged).get('I1')?.repression?.cases).toEqual([
      { ref: 'П-101, Вигаданий архів', documents: [], found: true, links: ['https://example.org/files/101/', 'https://example.org/files/101/copy'] },
      { ref: 'П-102, Вигаданий архів', documents: [], found: true, links: ['https://example.org/files/102/'] },
      { ref: 'П-103, Вигаданий архів', documents: [], found: true, links: [] },
      { ref: 'П-104, Вигаданий архів', documents: [], found: false, links: [] },
    ]);
    expect(readNotes(ged).get('I1')).toEqual(['Звичайна примітка.', 'Примітка до звичайного факту.']);
  });
  it('ешелон – лише з ешелонного списку під «Репресовано», і зі сторінкою з PAGE', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 FACT Так', '2 TYPE Репресовано', '2 SOUR @S1@', '2 SOUR @S2@',
      '1 SOUR @S2@', '2 PAGE Арк. 47, № 153 (с. 20 у PDF)',
      '0 @I2@ INDI', '1 NAME Ганна /Вигадана/', '1 SOUR @S2@', '1 FACT Так', '2 TYPE Репресовано', '2 SOUR @S1@',
      '0 @S1@ SOUR', '1 TITL Книга про ешелони № 5',
      '0 @S2@ SOUR', '1 TITL Ешелонний список № 12345 (1950): вигадані', '1 PUBL Вигаданий архів, спр. 7',
      '1 OBJE', '2 FILE docs/ешелон.pdf', '3 FORM pdf', '0 TRLR',
    ].join('\n');
    const extras = readExtras(ged);
    expect(extras.get('I1')?.repression?.echelons).toEqual([{
      number: '12345', year: '1950', archive: 'Вигаданий архів, спр. 7',
      page: 'Арк. 47, № 153 (с. 20 у PDF)',
      documents: [{ file: 'docs/ешелон.pdf', title: 'Ешелонний список № 12345 (1950): вигадані' }],
    }]);
    expect(extras.get('I1')?.documents).toEqual([{
      file: 'docs/ешелон.pdf', title: 'Ешелонний список № 12345 (1950): вигадані', page: 'Арк. 47, № 153 (с. 20 у PDF)',
    }]);
    expect(extras.get('I2')?.repression?.echelons).toEqual([]);
  });
  it('розуміє _MARNM, CRLF і не плутає TYPE інших записів', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Ольга /Гнатюк/', '2 _MARNM Шевченко', '1 EVEN', '2 TYPE married',
      '1 BIRT', '2 SOUR @S9@', '0 @S9@ SOUR', '1 TITL Метрична книга', '0 TRLR',
    ].join('\r\n');
    expect(readExtras(ged).get('I1')).toEqual({
      marriedNames: ['Шевченко'], sources: [{ id: 'S9', title: 'Метрична книга', links: [], documents: [] }], documents: [], pedigree: {},
      dates: { BIRT: '' }, died: false, facts: [], metrics: [],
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
      id: 'S1', title: 'Вигадана стаття', documents: [],
      links: [
        { url: 'https://example.org/stattia/?a=1', archive: false },
        { url: 'https://web.archive.org/web/20260101000000/https://example.org/stattia/?a=1', archive: true },
        { url: 'https://example.com/kopiia', archive: false },
        { url: 'https://example.net/ne-z-pershoho-riadka', archive: false },
      ],
    }]);
  });
  it('документи PDF з джерел: прямо в джерелі й окремим записом OBJE, без повторів і чужих адрес', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 OBJE', '2 FILE I1.jpg', '3 FORM jpg',
      '1 SOUR @S2@', '1 BIRT', '2 SOUR @S1@', '1 SOUR @S1@', '1 SOUR @S3@',
      '0 @I2@ INDI', '1 NAME Ганна /Вигадана/', '1 SOUR @S1@',
      '0 @S1@ SOUR', '1 TITL Особова справа Івана Вигаданого', '2 CONT (продовження назви не чіпаємо)',
      '1 OBJE', '2 FILE docs/sprava.pdf', '3 FORM pdf', '3 TITL Справа, 16 аркушів',
      '1 OBJE', '2 FILE media/docs/obkladynka.PDF',
      '1 OBJE', '2 FILE docs/foto.jpg', '3 FORM jpg',
      '1 OBJE', '2 FILE https://example.org/zovnishnia.pdf', '3 FORM pdf',
      '1 OBJE', '2 FILE ../poza-mezhamy.pdf', '3 FORM pdf',
      '1 NOTE Без адрес.',
      '0 @S2@ SOUR', '1 TITL Метрична книга', '1 OBJE @O1@', '1 OBJE @O2@',
      '0 @S3@ SOUR', '1 TITL Ще одна копія', '1 OBJE', '2 FILE docs/sprava.pdf', '2 FORM PDF',
      '0 @O1@ OBJE', '1 FILE C:\\Gramps\\metryka.pdf', '2 FORM pdf', '2 TITL Метрика 1890 р.',
      '0 @O2@ OBJE', '1 FILE docs/bez-nazvy', '2 FORM pdf',
      '0 TRLR',
    ].join('\n');
    const e = readExtras(ged);
    expect(e.get('I1')?.documents).toEqual([
      { file: 'metryka.pdf', title: 'Метрика 1890 р.' },
      { file: 'docs/bez-nazvy', title: 'Метрична книга' },
      { file: 'docs/sprava.pdf', title: 'Справа, 16 аркушів' },
      { file: 'docs/obkladynka.PDF', title: 'Особова справа Івана Вигаданого' },
    ]);
    expect(e.get('I2')?.documents.map(d => d.file)).toEqual(['docs/sprava.pdf', 'docs/obkladynka.PDF']);
    expect(e.get('I1')?.sources.map(s => s.title)).toEqual(['Метрична книга', 'Особова справа Івана Вигаданого', 'Ще одна копія']);
    // Примітка може відкрити скан джерела: у списку джерел є його PDF (з аркушем цієї людини).
    expect(e.get('I1')?.sources.map(s => s.documents.map(d => d.file))).toEqual([['metryka.pdf', 'docs/bez-nazvy'], ['docs/sprava.pdf', 'docs/obkladynka.PDF'], ['docs/sprava.pdf']]);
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

describe('репресовані: опис і назва гілки', () => {
  const e = readExtras(['0 @I1@ INDI', '1 NAME Хтось /Вигаданий/', '1 OCCU коваль',
    '1 FACT Так', '2 TYPE Репресовано', '2 NOTE Заарештований 19', '3 CONC 30 року.', '2 SOUR @S1@',
    '1 FACT Вигадане', '2 TYPE Гілка родоводу', '0 TRLR'].join('\n')).get('I1')!;
  it('`2 NOTE` під «Репресовано» – опис разом із продовженням', () => {
    expect(e.repression).toEqual({ cases: [], echelons: [], about: ['Заарештований 1930 року.'] });
  });
  it('назва гілки – окремо, серед записів про людину її немає', () => {
    expect(e.branch).toBe('Вигадане');
    expect(e.facts.map(f => f.value)).toEqual(['коваль', 'Так']);
  });
});
