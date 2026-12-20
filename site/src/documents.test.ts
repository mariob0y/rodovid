import { describe, expect, it } from 'vitest';
import { canvasSize, documentFileName, documentUrl, parsePageInput, pdfPageOf } from './documents';

describe('documentUrl', () => {
  it('points into /media/ with every part of the path encoded', () => {
    expect(documentUrl('docs/Справа 1.pdf')).toBe('/media/docs/%D0%A1%D0%BF%D1%80%D0%B0%D0%B2%D0%B0%201.pdf');
    expect(documentUrl('media/docs/a#b.pdf')).toBe('/media/docs/a%23b.pdf');
  });
  it('refuses external addresses and paths outside media/', () => {
    expect(documentUrl('https://example.org/a.pdf')).toBeUndefined();
    expect(documentUrl('../users.json')).toBeUndefined();
  });
});

describe('documentFileName', () => {
  it('keeps only the last part of the path', () => {
    expect(documentFileName('docs/Справа.pdf')).toBe('Справа.pdf');
    expect(documentFileName('C:\\Gramps\\a.pdf')).toBe('a.pdf');
  });
});

describe('canvasSize', () => {
  it('draws as many pixels as the screen has', () => {
    expect(canvasSize(390, 1.4, 3)).toEqual({ width: 1170, height: 1638 });
  });
  it('stays within the pixel budget when zoomed in a lot', () => {
    const { width, height } = canvasSize(390 * 4, 1.4, 3);
    expect(width * height).toBeLessThanOrEqual(6_000_000);
    expect(height / width).toBeCloseTo(1.4, 2);
  });
});

describe('parsePageInput', () => {
  it('reads the typed page number', () => {
    expect(parsePageInput('7', 16)).toBe(7);
    expect(parsePageInput(' 12 ', 232)).toBe(12);
  });
  it('keeps the number inside the document', () => {
    expect(parsePageInput('0', 16)).toBe(1);
    expect(parsePageInput('99', 16)).toBe(16);
  });
  it('ignores what is not a number', () => {
    expect(parsePageInput('', 16)).toBeNull();
    expect(parsePageInput('abc', 16)).toBeNull();
    expect(parsePageInput('1', 0)).toBeNull();
  });
});

describe('pdfPageOf', () => {
  it('reads the PDF page number from archival PAGE notes', () => {
    expect(pdfPageOf('Арк. 47, № 153 (с. 20 у PDF)')).toBe(20);
    expect(pdfPageOf('С. 65 у PDF')).toBe(65);
    expect(pdfPageOf('С. 4–5, 13 у PDF')).toBe(4);
    expect(pdfPageOf('Fol. 10 (p. 12 in PDF)')).toBe(12);
  });
  it('ignores non-PDF folio or book page numbers', () => {
    expect(pdfPageOf('Арк. 47, № 153')).toBeUndefined();
    expect(pdfPageOf('с. 419')).toBeUndefined();
    expect(pdfPageOf('С. 0 у PDF')).toBeUndefined();
    expect(pdfPageOf(undefined)).toBeUndefined();
  });
});

