import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { mediaFiles, NoGedcomError, packGedcom, unpackGedcom, zipName } from './gedPackage';

const GED = [
  '0 HEAD', '1 CHAR UTF-8',
  '0 @I1@ INDI', '1 NAME Іван /Петренко/', '1 OBJE', '2 FILE I1.jpg', '3 FORM jpg',
  '0 @I2@ INDI', '1 NAME Марія /Бондар/', '1 OBJE', '2 FILE media/Бондар/I2.jpg',
  '0 @I3@ INDI', '1 OBJE', '2 FILE https://example.com/x.jpg',
  '0 @I4@ INDI', '1 OBJE', '2 FILE I1.jpg',
  '0 TRLR', '',
].join('\n');
const jpeg = (n: number) => new Uint8Array([0xff, 0xd8, n, 0xff, 0xd9]);

describe('mediaFiles', () => {
  it('lists local photos once, without media/ and external links', () => {
    expect(mediaFiles(GED)).toEqual(['I1.jpg', 'Бондар/I2.jpg']);
  });
  it('skips PDF documents of sources, by extension or by FORM, also with CRLF', () => {
    const ged = [
      '0 @S1@ SOUR', '1 TITL Справа', '1 OBJE', '2 FILE docs/sprava.pdf', '3 FORM pdf',
      '1 OBJE', '2 FILE docs/bez-rozshyrennia', '3 FORM PDF', '1 OBJE', '2 FILE docs/obkladynka.PDF',
      '0 @O1@ OBJE', '1 FILE docs/foto.jpg', '2 FORM jpg',
    ];
    expect(mediaFiles(ged.join('\n'))).toEqual(['docs/foto.jpg']);
    expect(mediaFiles(ged.join('\r\n'))).toEqual(['docs/foto.jpg']);
  });
});

describe('packGedcom / unpackGedcom', () => {
  it('round-trips the text and the photos', () => {
    const media = new Map([['I1.jpg', jpeg(1)], ['Бондар/I2.jpg', jpeg(2)]]);
    const zip = packGedcom(GED, 'family.ged', media);
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(['family.ged', 'media/I1.jpg', 'media/Бондар/I2.jpg']);
    const back = unpackGedcom(zip);
    expect(back.ged).toBe(GED);
    expect(back.name).toBe('family.ged');
    expect([...back.media.keys()].sort()).toEqual(['I1.jpg', 'Бондар/I2.jpg']);
    expect(back.media.get('Бондар/I2.jpg')).toEqual(jpeg(2));
  });

  it('finds the GEDCOM in a subfolder and photos next to it', () => {
    const zip = zipSync({
      'Родовід/rodyna.ged': strToU8(GED),
      'Родовід/media/I1.jpg': jpeg(1),
      'Родовід/I5.png': jpeg(5),
      'other/I9.jpg': jpeg(9),
    });
    const back = unpackGedcom(zip);
    expect(back.name).toBe('rodyna.ged');
    expect([...back.media.keys()].sort()).toEqual(['I1.jpg', 'I5.png']);
  });

  it('skips unsafe paths and non-images', () => {
    const zip = zipSync({
      'family.ged': strToU8(GED),
      '../evil.jpg': jpeg(1),
      'media/../../evil2.jpg': jpeg(2),
      'media/script.js': strToU8('alert(1)'),
      'media/ok.jpg': jpeg(3),
    });
    expect([...unpackGedcom(zip).media.keys()]).toEqual(['ok.jpg']);
  });

  it('prefers the GEDCOM closest to the root', () => {
    const zip = zipSync({ 'a/b/deep.ged': strToU8('0 HEAD'), 'top.ged': strToU8(GED) });
    expect(unpackGedcom(zip).name).toBe('top.ged');
  });

  it('fails clearly without a GEDCOM', () => {
    expect(() => unpackGedcom(zipSync({ 'media/I1.jpg': jpeg(1) }))).toThrow(NoGedcomError);
  });
});

describe('zipName', () => {
  it('replaces .ged with .zip', () => {
    expect(zipName('family.ged')).toBe('family.zip');
    expect(zipName('Моя родина.GED')).toBe('Моя родина.zip');
  });
});
