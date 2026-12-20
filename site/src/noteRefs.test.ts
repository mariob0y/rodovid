import { describe, expect, it } from 'vitest';
import { noteParts, noteText, readNoteNames } from './noteRefs';

const names = readNoteNames([
  '0 HEAD', '1 SOUR rodovid',
  '0 @I1@ INDI', '1 NAME Ганна Захарівна /Ткачук/', '2 TYPE birth', '1 NAME Ганна Захарівна /Гнатюк/', '2 TYPE married',
  '0 @I2@ INDI', '1 NAME Емілі /Ткачук/',
  '0 @S1@ SOUR', '1 TITL Метрична книга с. Вигадане (1801–1830): народження', '1 ABBR Метрична книга 1801–1830',
  '0 @S2@ SOUR', '1 TITL Вступ до родоводу', '0 @S3@ SOUR', '1 TITL Ешелонний список № 100 (1950): виселені', '0 TRLR',
].join('\n'));
const text = (n: string) => noteText(n, names);

describe('note references', () => {
  it('reads short source names, falling back to the start of the title', () => {
    expect([...names.sources]).toEqual([['S1', 'Метрична книга 1801–1830'], ['S2', 'Вступ до родоводу'], ['S3', 'Ешелонний список № 100']]);
    expect(names.people.get('I1')).toEqual(['Ганна Захарівна Ткачук', 'Ганна Захарівна Гнатюк']);
  });
  it('turns the name before the id into a link', () => {
    expect(noteParts('Батько Ганни Гнатюк (I1) і ще двох.', names)).toEqual(['Батько ', { person: 'I1', text: 'Ганни Гнатюк' }, ' і ще двох.']);
    expect(noteParts('Мати – Emily Tkachuk (Емілі, I2). Далі.', names)).toEqual(['Мати – Emily Tkachuk (', { person: 'I2', text: 'Емілі' }, '). Далі.']);
    expect(noteParts('Вийшла за Emily Tkachuk (I2).', names)).toEqual(['Вийшла за ', { person: 'I2', text: 'Emily Tkachuk' }, '.']);
  });
  it('shows the full name when the text does not name the person', () => {
    expect(noteParts('Її сестра (I1) теж.', names)).toEqual(['Її сестра (', { person: 'I1', text: 'Ганна Захарівна Ткачук' }, ') теж.']);
  });
  it('shows source names instead of ids', () => {
    expect(text('Нар. 1.02.1803 (S1, арк. 5).')).toBe('Нар. 1.02.1803 (Метрична книга 1801–1830, арк. 5).');
    expect(text('Так сказано двічі (S1, с. 2; S3, с. 4) і (S1, S2).'))
      .toBe('Так сказано двічі (Метрична книга 1801–1830, с. 2; Ешелонний список № 100, с. 4) і (Метрична книга 1801–1830, Вступ до родоводу).');
    expect(text('(донька (перша) Івана; S1, арк. 7)')).toBe('(донька (перша) Івана; Метрична книга 1801–1830, арк. 7)');
  });
  it('does not repeat a source that the sentence already names', () => {
    expect(text('За вступом до родоводу (S2): учитель.')).toBe('За вступом до родоводу: учитель.');
    expect(text('В ешелонному списку № 100 (S3) записана.')).toBe('В ешелонному списку № 100 записана.');
    expect(text('В ешелонному списку № 100 (S3, арк. 4) записана.')).toBe('В ешелонному списку № 100 (арк. 4) записана.');
    expect(text('В ешелонному списку № 200 (S3) записана.')).toBe('В ешелонному списку № 200 (Ешелонний список № 100) записана.');
  });
  it('turns source names into links', () => {
    expect(noteParts('Нар. 1.02.1803 (S1, арк. 5).', names))
      .toEqual(['Нар. 1.02.1803 (', { source: 'S1', text: 'Метрична книга 1801–1830' }, ', арк. 5).']);
    expect(noteParts('Так (S1, S2).', names))
      .toEqual(['Так (', { source: 'S1', text: 'Метрична книга 1801–1830' }, ', ', { source: 'S2', text: 'Вступ до родоводу' }, ').']);
    expect(noteParts('За вступом до родоводу (S2): учитель.', names))
      .toEqual(['За ', { source: 'S2', text: 'вступом до родоводу' }, ': учитель.']);
    expect(noteParts('В ешелонному списку № 100 (S3, арк. 4) записана.', names))
      .toEqual(['В ', { source: 'S3', text: 'ешелонному списку № 100' }, ' (арк. 4) записана.']);
    expect(noteParts('Сестра Ганни Гнатюк (I1) за вступом до родоводу (S2).', names))
      .toEqual(['Сестра ', { person: 'I1', text: 'Ганни Гнатюк' }, ' за ', { source: 'S2', text: 'вступом до родоводу' }, '.']);
    // Джерело названо іменем людини, а ім'я вже посилання: номер джерела просто зникає.
    expect(noteParts('Зі слів Ганни Ткачук (I2, S2): так.', readNoteNames('0 @I2@ INDI\n1 NAME Ганна /Ткачук/\n0 @S2@ SOUR\n1 TITL Ганна Ткачук')))
      .toEqual(['Зі слів ', { person: 'I2', text: 'Ганни Ткачук' }, ': так.']);
  });
  it('leaves everything else alone', () => {
    for (const n of ['Двигун S1 і том I1.', 'Невідомі (S99, I99).', 'Справа (П-1, № S1-5, XI.1939).', 'Без номерів (арк. 5).', ''])
      expect(text(n)).toBe(n);
  });
});
