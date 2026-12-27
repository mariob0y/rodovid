import { describe, expect, it } from 'vitest';
import { caseBranches, collectCases, filterPeople } from './cases';
import { readExtras, readNotes } from './gedcomExtras';
import { closedPeople } from './privacy';

const person = (id: string, ...cases: string[]) => [`0 @${id}@ INDI`, '1 NAME Хтось /Вигаданий/', '1 FACT Так', '2 TYPE Репресовано', ...cases];
const file = (ref: string, ...sources: string[]) => [`1 FACT ${ref}`, '2 TYPE Архівна справа', ...sources.map(s => `2 SOUR @${s}@`)];
const pdf = (id: string, name: string) => [`0 @${id}@ SOUR`, `1 TITL ${name}`, '1 OBJE', `2 FILE docs/${name}.pdf`, '3 FORM pdf'];

describe('зведення справ репресованих', () => {
  const summary = collectCases(readExtras([
    ...person('I1', ...file('Р-200, Вигаданий архів', 'S1'), '2 NOTE Посилання: https://example.org/files/200/'),
    ...person('I2', ...file('р-200,  Вигаданий  архів', 'S2', 'S1')),
    ...person('I3',
      ...file('Р-1000, Вигаданий архів', 'S3'),
      ...file('Р-300, Вигаданий архів'),
      ...file('П-500, Вигаданий архів', 'S3'), '2 NOTE Посилання: https://example.org/files/500/',
    ),
    ...person('I4'),
    ...person('I6', ...file('П-500, Вигаданий архів', 'S3'), ...file('П-600, Вигаданий архів'), '2 NOTE Знайдено в архіві, не оцифровано'),
    '0 @I5@ INDI', '1 NAME Інша /Вигадана/', ...file('Р-999, Вигаданий архів'), '1 SOUR @S1@',
    ...pdf('S1', 'одна'), ...pdf('S2', 'друга'), '0 @S3@ SOUR', '1 TITL Книга без скану', '0 TRLR',
  ].join('\n')));

  it('спільна справа кількох родичів – одна, зі сканами й посиланнями всіх; скан сильніший за «знайдено»', () => {
    expect(summary.have).toEqual([{
      number: 'Р-200', archive: 'Вигаданий архів', people: ['I1', 'I2'],
      documents: [{ file: 'docs/одна.pdf', title: 'одна' }, { file: 'docs/друга.pdf', title: 'друга' }],
      links: ['https://example.org/files/200/'],
      status: 'have',
    }]);
  });
  it('знайдені в архіві без скану – окремо, об’єднуються для родичів спільної справи', () => {
    expect(summary.found).toEqual([
      {
        number: 'П-500', archive: 'Вигаданий архів', people: ['I3', 'I6'],
        documents: [], links: ['https://example.org/files/500/'], status: 'found',
      },
      {
        number: 'П-600', archive: 'Вигаданий архів', people: ['I6'],
        documents: [], links: [], status: 'found',
      },
    ]);
  });
  it('справи без скану і без знахідки – за номером, як число', () => {
    expect(summary.missing.map(c => [c.number, c.people, c.status])).toEqual([['Р-300', ['I3'], 'missing'], ['Р-1000', ['I3'], 'missing']]);
  });
  it('без номера справи – окремо; нерепресовані не входять', () => {
    expect(summary.unknown).toEqual(['I4']);
    expect(summary.people).toEqual(['I1', 'I2', 'I3', 'I4', 'I6']);
  });
});

describe('справи, які варто запросити', () => {
  const text = [
    ...person('I1', '1 FACT № 7, Вигаданий архів', '2 TYPE Справа для запиту', '2 NOTE Перший аб', '3 CONC зац.', '2 NOTE Другий.', '1 NOTE Про людину.'),
    '0 @I2@ INDI', '1 NAME Інша /Вигадана/', '1 FACT №7, Вигаданий архів', '2 TYPE Справа для запиту', '2 NOTE Другий.', '0 TRLR',
  ].join('\n');
  const extras = readExtras(text);

  it('одна на всіх родичів, з описом, і не рахується серед їхніх справ', () => {
    const summary = collectCases(extras);
    expect(summary.requests).toEqual([
      { number: '№ 7', archive: 'Вигаданий архів', people: ['I1', 'I2'], notes: ['Перший абзац.', 'Другий.'], sent: false },
    ]);
    expect([...summary.have, ...summary.found, ...summary.missing]).toEqual([]);
    expect(summary.people).toEqual(['I1']);
  });
  it('«Запит надіслано…» в описі – запит уже подано', () => {
    const sent = readExtras(['0 HEAD', '0 @I1@ INDI', '1 NAME Одна /Вигадана/', '1 FACT № 8, Вигаданий архів', '2 TYPE Справа для запиту', '2 NOTE Опис.', '2 NOTE Запит надіслано 01.02.2020.', '0 TRLR'].join('\n'));
    expect(collectCases(sent).requests.map(r => r.sent)).toEqual([true]);
  });
  it('у картці людини її немає', () => {
    expect(extras.get('I2')!.facts).toEqual([]);
    expect(readNotes(text).get('I1')).toEqual(['Про людину.']);
    expect(readNotes(text).get('I2')).toBeUndefined();
  });
});

describe('ешелони репресованих і фільтри', () => {
  const riding = (id: string, source: string, ...cases: string[]) =>
    [`0 @${id}@ INDI`, '1 NAME Хтось /Вигаданий/', '1 FACT Так', '2 TYPE Репресовано', `2 SOUR @${source}@`, ...cases];
  const list = (id: string, number: string, year: string) =>
    [`0 @${id}@ SOUR`, `1 TITL Ешелонний список № ${number} (${year})`, '1 PUBL Вигаданий архів'];
  const summary = collectCases(readExtras([
    ...riding('I1', 'S1', `1 SOUR @S1@`, '2 PAGE Арк. 10, № 1 (с. 4 у PDF)', ...file('Р-1, Архів', 'S9'), ...file('Р-2, Архів')),
    ...riding('I2', 'S2', ...file('Р-2, Архів'), ...file('П-3, Архів'), '2 NOTE Посилання: https://example.org/files/3/'),
    ...riding('I3', 'S1', `1 SOUR @S1@`, '2 PAGE Арк. 10, № 2 (с. 4 у PDF)'),
    ...person('I4', ...file('Р-1, Архів', 'S9')),
    ...person('I5'),
    ...person('I6', ...file('П-4, Архів'), '2 NOTE Знайдено в каталозі'),
    ...list('S1', '900', '1950'), ...list('S2', '1000', '1949'), ...pdf('S9', 'справа'), '0 TRLR',
  ].join('\n')));

  it('ешелони за роком і номером, з родичами й сторінками', () => {
    expect(summary.echelons).toEqual([
      { number: '1000', year: '1949', archive: 'Вигаданий архів', people: ['I2'], pages: {}, documents: [] },
      {
        number: '900', year: '1950', archive: 'Вигаданий архів', people: ['I1', 'I3'],
        pages: { I1: 'Арк. 10, № 1 (с. 4 у PDF)', I3: 'Арк. 10, № 2 (с. 4 у PDF)' }, documents: [],
      },
    ]);
    expect(summary.noEchelon).toEqual(['I4', 'I5', 'I6']);
  });
  it('фільтр людей: за справою (включно зі знайденими), за ешелоном і разом', () => {
    expect(filterPeople(summary, 'all', 'all')).toEqual(['I1', 'I2', 'I3', 'I4', 'I5', 'I6']);
    expect(filterPeople(summary, 'have', 'all')).toEqual(['I1', 'I4']);
    expect(filterPeople(summary, 'found', 'all')).toEqual(['I2', 'I6']);
    expect(filterPeople(summary, 'missing', 'all')).toEqual(['I1', 'I2']); // I1 і I2 мають справи з різними статусами
    expect(filterPeople(summary, 'unknown', 'all')).toEqual(['I3', 'I5']);
    expect(filterPeople(summary, 'all', 'known')).toEqual(['I1', 'I2', 'I3']);
    expect(filterPeople(summary, 'have', 'unknown')).toEqual(['I4']);
    expect(filterPeople(summary, 'found', 'known')).toEqual(['I2']);
    expect(filterPeople(summary, 'found', 'unknown')).toEqual(['I6']);
    expect(filterPeople(summary, 'unknown', 'unknown')).toEqual(['I5']);
  });
});

describe('гілки: хто чиї справи бачить', () => {
  const ged = [
    // Подружжя I1 і I2; рід I2 (батько I3, брат I4) – закрита лінія.
    ...person('I1', ...file('Р-1, Вигаданий архів')), '1 FACT Вигадане', '2 TYPE Гілка родоводу', '1 FAMS @F1@',
    ...person('I2'), '1 RESN privacy', '1 FAMS @F1@', '1 FAMC @F2@',
    ...person('I3', ...file('П-2, Вигаданий архів')), '1 FACT Придумане', '2 TYPE Гілка родоводу', '1 FAMS @F2@',
    ...person('I4'), '1 FAMC @F2@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '0 @F2@ FAM', '1 HUSB @I3@', '1 CHIL @I2@', '1 CHIL @I4@', '0 TRLR',
  ].join('\n');
  const extras = readExtras(ged), closed = closedPeople(ged);
  const shown = (...args: Parameters<typeof caseBranches>) =>
    caseBranches(...args).map(b => [b.id, b.name, collectCases(b.extras).people]);

  it('адмін – обидві гілки, кожна зі своїми людьми й назвою', () => {
    expect(shown(extras, closed, 'admin')).toEqual([['main', 'Вигадане', ['I1', 'I2']], ['closed', 'Придумане', ['I3', 'I4']]]);
  });
  it('повний перегляд – лише закрита лінія, без жодної справи з основної', () => {
    expect(shown(extras, closed, 'full')).toEqual([['closed', 'Придумане', ['I3', 'I4']]]);
    const seen = caseBranches(extras, closed, 'full').flatMap(b => collectCases(b.extras).missing.map(c => c.number));
    expect(seen).toEqual(['П-2']);
  });
  it('звичайний акаунт і без входу – нічого', () => {
    expect(caseBranches(extras, closed, 'user')).toEqual([]);
    expect(caseBranches(extras, closed, undefined)).toEqual([]);
  });
  it('закритих ліній немає: адмін бачить усіх в одній гілці, повний перегляд – нічого', () => {
    expect(shown(extras, new Set(), 'admin')).toEqual([['main', 'Вигадане', ['I1', 'I2', 'I3', 'I4']]]);
    expect(caseBranches(extras, new Set(), 'full')).toEqual([]);
  });
});
