import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { closedPeople, mediaOf, publicGedcom } from './privacy';

const demo = readFileSync('public/family-demo.ged', 'utf8').replace(/\r\n/g, '\n');

/** Вигадана закрита лінія дружини I20: батьки, брат із родиною, дід, свої джерела й фото. */
const withPrivateLine = (ged: string) => ged
  .replace(/(0 @I20@ INDI\n)/, '$11 RESN privacy\n1 FAMC @F90@\n1 NOTE Донька Гната (I90).\n1 NOTE Видима примітка.\n')
  .replace('0 TRLR', `0 @I90@ INDI
1 NAME Гнат /Закритий/
1 SEX M
1 OBJE
2 FILE I90.jpg
1 FACT Архів, арк. 1
2 TYPE Метричний запис про народження
2 OBJE
3 FILE metrics/I90.jpg
2 SOUR @S90@
1 SOUR @S1@
1 FAMC @F92@
1 FAMS @F90@
0 @I91@ INDI
1 NAME Брат /Закритий/
1 FAMC @F90@
1 FAMS @F91@
0 @I92@ INDI
1 NAME Братова /Закрита/
1 FAMS @F91@
0 @I93@ INDI
1 NAME Дід /Закритий/
1 FAMS @F92@
0 @F90@ FAM
1 HUSB @I90@
1 CHIL @I20@
1 CHIL @I91@
0 @F91@ FAM
1 HUSB @I91@
1 WIFE @I92@
0 @F92@ FAM
1 HUSB @I93@
1 CHIL @I90@
0 @S90@ SOUR
1 TITL Закрита книга
1 OBJE
2 FILE docs/Закрита.pdf
0 TRLR`);

describe('publicGedcom', () => {
  it('returns null when nothing is private', () => {
    expect(publicGedcom(demo)).toBeNull();
    expect(publicGedcom(demo.replace('0 @I20@ INDI\n', '0 @I20@ INDI\n1 RESN locked\n'))).toBeNull();
  });

  it('removes the whole line and leaves the rest of the tree exactly as it was', () => {
    const open = publicGedcom(withPrivateLine(demo))!;
    expect(open).toBe(demo.replace('0 @I20@ INDI\n', '0 @I20@ INDI\n1 NOTE Видима примітка.\n'));
    expect(open).not.toMatch(/Закрит|I9\d|F9\d|S90|RESN/);
  });

  it('keeps Windows line endings', () => {
    const open = publicGedcom(withPrivateLine(demo).replace(/\n/g, '\r\n'))!;
    expect(open.replace(/\r\n/g, '')).not.toContain('\n');
    expect(open).not.toContain('Закрит');
  });

  it('hides a new relative even if the link is written on one side only', () => {
    const ged = withPrivateLine(demo).replace('0 TRLR', '0 @I94@ INDI\n1 NAME Прадід /Закритий/\n1 FAMS @F93@\n0 @F93@ FAM\n1 CHIL @I93@\n0 TRLR');
    expect(publicGedcom(ged)).not.toMatch(/Закритий|F93/);
    const oneSided = withPrivateLine(demo).replace('1 RESN privacy\n1 FAMC @F90@\n', '1 RESN privacy\n');
    expect(publicGedcom(oneSided)).not.toContain('Закрит');
  });

  it('removes a note that mentions a hidden relative in its continuation, not only in the first line', () => {
    const ged = withPrivateLine(demo).replace('1 NOTE Видима примітка.', '1 NOTE Довга примітка\n2 CONT про Гната Закритого (I90)\n1 NOTE Інша, I900.');
    const open = publicGedcom(ged)!;
    expect(open).not.toMatch(/Довга|Закрит/);
    expect(open).toContain('1 NOTE Інша, I900.');
  });

  it('shows less rather than more when the private line joins the tree elsewhere', () => {
    const ged = withPrivateLine(demo).replace('1 HUSB @I91@\n', '1 HUSB @I91@\n1 CHIL @I1@\n');
    expect(publicGedcom(ged)).not.toMatch(/Закрит|Калинчук/);
  });
});

describe('mediaOf', () => {
  it('lists the files the tree refers to', () => {
    const all = withPrivateLine(demo).replace('1 NOTE Видима примітка.', '1 OBJE\n2 FILE I20.jpg');
    expect([...mediaOf(all)].sort()).toEqual(['I20.jpg', 'I90.jpg', 'docs/Закрита.pdf', 'metrics/I90.jpg']);
    expect([...mediaOf(publicGedcom(all)!)]).toEqual(['I20.jpg']);
  });
});

describe('closedPeople', () => {
  it('lists the hidden relatives, but not the person who carries the mark, and nobody without a mark', () => {
    expect([...closedPeople(withPrivateLine(demo))].sort()).toEqual(['I90', 'I91', 'I92', 'I93']);
    expect(closedPeople(demo).size).toBe(0);
  });
});
