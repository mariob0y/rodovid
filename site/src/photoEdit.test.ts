import { describe, expect, it } from 'vitest';
import { clampView, drawParams, edgeColor, hasEmptyEdges, minZoom, shownSize, START_VIEW, turnRight, zoomAt } from './photoCrop';
import { currentPhotoFile, jpegSize, photoFileName, setPhoto, timeStamp } from './photoEdit';

/** Найменший JPEG-заголовок: SOI, APP0, SOF0 з розміром, EOI. */
function jpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x01, 0x01, 0x11, 0x00,
    0xff, 0xd9,
  ]);
}

describe('jpegSize', () => {
  it('читає розмір із заголовка', () => {
    expect(jpegSize(jpeg(512, 512))).toEqual({ width: 512, height: 512 });
    expect(jpegSize(jpeg(4000, 3000))).toEqual({ width: 4000, height: 3000 });
  });
  it('не приймає інше', () => {
    expect(jpegSize(new TextEncoder().encode('<svg></svg>'))).toBeNull();
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegSize(jpeg(512, 512).slice(0, 12))).toBeNull(); // обрізаний файл
    expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]))).toBeNull();
  });
});

describe('timeStamp', () => {
  it('дата й час для назв копій', () => {
    expect(timeStamp(new Date(2026, 0, 5, 9, 3, 7))).toBe('20260105-090307');
  });
});

const GED = [
  '0 HEAD', '1 GEDC', '2 VERS 5.5.1',
  '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 OBJE', '2 FILE old.jpg', '3 FORM jpg', '2 TITL Старе', '1 FAMS @F1@',
  '0 @I2@ INDI', '1 NAME Марія /Вигадана/', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Петро /Вигаданий/', '1 OBJE @O1@', '1 FAMC @F1@',
  '0 @I22@ INDI', '1 NAME Ганна /Вигадана/',
  '0 @O1@ OBJE', '1 FILE shared.jpg',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@',
  '0 TRLR', '',
].join('\n');

describe('назва фото: одне на людину', () => {
  it('нове фото лягає під назвою старого', () => {
    expect(currentPhotoFile(GED, 'I1')).toBe('old.jpg');
    expect(photoFileName(GED, 'I1')).toBe('old.jpg');
    // Повторна заміна нічого не дописує в родовід.
    const once = setPhoto(GED, 'I1', 'old.jpg')!;
    expect(setPhoto(once, 'I1', photoFileName(once, 'I1'))).toBe(once);
  });
  it('фото не було – назва за людиною, і далі вона ж', () => {
    expect(currentPhotoFile(GED, 'I2')).toBeUndefined();
    expect(photoFileName(GED, 'I2')).toBe('I2.jpg');
    const after = setPhoto(GED, 'I2', 'I2.jpg')!;
    expect(photoFileName(after, 'I2')).toBe('I2.jpg');
  });
  it('спільний запис фото не перезаписуємо', () => {
    expect(currentPhotoFile(GED, 'I3')).toBeUndefined();
    expect(photoFileName(GED, 'I3')).toBe('I3.jpg');
  });
  it('чужий файл, не JPEG чи шлях з іншого комп\'ютера', () => {
    const shared = GED.replace('0 @I22@ INDI\n1 NAME Ганна /Вигадана/', '0 @I22@ INDI\n1 NAME Ганна /Вигадана/\n1 OBJE\n2 FILE old.jpg');
    expect(photoFileName(shared, 'I1')).toBe('I1.jpg'); // old.jpg тепер і в Ганни
    expect(photoFileName(GED.replace('2 FILE old.jpg', '2 FILE old.png'), 'I1')).toBe('I1.jpg');
    expect(photoFileName(GED.replace('2 FILE old.jpg', '2 FILE C:\\Gramps\\media\\Іван.jpg'), 'I1')).toBe('Іван.jpg');
    expect(photoFileName(GED.replace('2 FILE old.jpg', '2 FILE https://example.com/a.jpg'), 'I1')).toBe('I1.jpg');
  });
});

const recordOf = (ged: string, id: string) => {
  const lines = ged.split(/\r?\n/);
  const start = lines.indexOf(`0 @${id}@ INDI`);
  const end = lines.findIndex((l, k) => k > start && l.startsWith('0 '));
  return lines.slice(start, end);
};

describe('setPhoto', () => {
  it('замінює перше фото цілим блоком, решту файлу не чіпає', () => {
    const out = setPhoto(GED, 'I1', 'I1-new.jpg')!;
    expect(recordOf(out, 'I1')).toEqual(['0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 OBJE', '2 FILE I1-new.jpg', '3 FORM jpg', '1 FAMS @F1@']);
    expect(out.replace(['1 OBJE', '2 FILE I1-new.jpg', '3 FORM jpg'].join('\n'), ''))
      .toBe(GED.replace(['1 OBJE', '2 FILE old.jpg', '3 FORM jpg', '2 TITL Старе'].join('\n'), ''));
  });
  it('додає фото людині без фото', () => {
    const out = setPhoto(GED, 'I2', 'I2-new.jpg')!;
    expect(recordOf(out, 'I2')).toEqual(['0 @I2@ INDI', '1 NAME Марія /Вигадана/', '1 FAMS @F1@', '1 OBJE', '2 FILE I2-new.jpg', '3 FORM jpg']);
  });
  it('спільний запис фото лишає, нове ставить перед ним', () => {
    const out = setPhoto(GED, 'I3', 'I3-new.jpg')!;
    expect(recordOf(out, 'I3').slice(2, 6)).toEqual(['1 OBJE', '2 FILE I3-new.jpg', '3 FORM jpg', '1 OBJE @O1@']);
    expect(out).toContain('0 @O1@ OBJE\n1 FILE shared.jpg');
  });
  it('I2 не плутає з I22 і зберігає переноси рядків Windows', () => {
    const out = setPhoto(GED.replace(/\n/g, '\r\n'), 'I22', 'x.jpg')!;
    expect(out).not.toMatch(/[^\r]\n/);
    expect(recordOf(out, 'I22')).toEqual(['0 @I22@ INDI', '1 NAME Ганна /Вигадана/', '1 OBJE', '2 FILE x.jpg', '3 FORM jpg']);
    expect(recordOf(out, 'I2')).toEqual(recordOf(GED, 'I2'));
  });
  it('нема людини чи дивний ідентифікатор – нічого не пише', () => {
    expect(setPhoto(GED, 'I9', 'x.jpg')).toBeNull();
    expect(setPhoto(GED, 'O1', 'x.jpg')).toBeNull();
    expect(setPhoto(GED, '../I1', 'x.jpg')).toBeNull();
  });
});

describe('рамка фото', () => {
  it('фото завжди закриває рамку', () => {
    // Альбомне 4000×3000: висота якраз у рамку, ширина на третину більша.
    expect(shownSize(4000, 3000, START_VIEW)).toEqual({ width: 4 / 3, height: 1 });
    const edge = clampView({ ...START_VIEW, x: 1, y: 1 }, 4000, 3000);
    expect(edge.x).toBeCloseTo(1 / 6);
    expect(edge.y).toBe(0);
    expect(clampView({ ...START_VIEW, zoom: 100 }, 4000, 3000).zoom).toBe(8);
    expect(clampView({ zoom: NaN, x: NaN, y: 0, turn: 0 }, 10, 10)).toEqual(START_VIEW);
    expect(hasEmptyEdges(START_VIEW, 4000, 3000)).toBe(false);
  });
  it('віддалити можна, доки фото цілком у колі аватарки', () => {
    // 3000×4000: діагональ 5000, тож найменший масштаб 3000 / 5000.
    expect(minZoom(3000, 4000)).toBeCloseTo(0.6);
    expect(minZoom(1000, 1000)).toBeCloseTo(Math.SQRT1_2);
    const far = clampView({ ...START_VIEW, zoom: 0.2 }, 3000, 4000);
    expect(far.zoom).toBeCloseTo(0.6);
    const s = shownSize(3000, 4000, far);
    expect(Math.hypot(s.width, s.height)).toBeCloseTo(1); // діагональ = рамка = коло
    expect(hasEmptyEdges(far, 3000, 4000)).toBe(true);
    expect(zoomAt(START_VIEW, 3000, 4000, 0.01).zoom).toBeCloseTo(0.6);
  });
  it('зменшене фото посувається, але не виходить за рамку', () => {
    const v = { zoom: 0.6, x: 0, y: 0, turn: 0 as const }; // 3000×4000 → 0.6 × 0.8 рамки
    const moved = clampView({ ...v, x: 1, y: -1 }, 3000, 4000);
    expect(moved.x).toBeCloseTo(0.2); // (1 - 0.6) / 2
    expect(moved.y).toBeCloseTo(-0.1); // (1 - 0.8) / 2
    // Ширина вже закриває рамку, висота ще ні: ліворуч-праворуч без порожнечі, вгору-вниз у межах рамки.
    const wide = clampView({ zoom: 0.9, x: 1, y: 1, turn: 0 }, 4000, 3000);
    expect(wide.x).toBeCloseTo(0.1); // ширина 1.2
    expect(wide.y).toBeCloseTo(0.05); // висота 0.9
  });
  it('колір фону – як краї фото', () => {
    // 10×10: світло-сіра рамка, темний центр; один чорний кутовий піксель не має збити колір.
    const w = 10, h = 10, data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inner = x > 1 && x < 8 && y > 1 && y < 8;
      data.set(inner ? [20, 20, 20, 255] : [240, 238, 236, 255], i);
    }
    data.set([0, 0, 0, 255], 0);
    expect(edgeColor(data, w, h, 2)).toBe('#f0eeec');
    // Прозорі краї PNG – як біле тло.
    const clear = new Uint8ClampedArray(4 * 4 * 4); // усе прозоре
    expect(edgeColor(clear, 4, 4)).toBe('#ffffff');
    expect(edgeColor(new Uint8ClampedArray(0), 0, 0)).toBe('#ffffff');
  });
  it('наближення тримає точку під пальцем', () => {
    const v = zoomAt(START_VIEW, 1000, 1000, 2, 0.25, -0.25);
    expect(v.zoom).toBe(2);
    // Точка 0.25 рамки праворуч була на фото в (0.25 - 0) / 1; після наближення там та сама точка фото.
    expect((0.25 - v.x) / v.zoom).toBeCloseTo(0.25);
    expect((-0.25 - v.y) / v.zoom).toBeCloseTo(-0.25);
  });
  it('поворот міняє сторони місцями', () => {
    const v = turnRight({ zoom: 1, x: 1 / 6, y: 0, turn: 0 }, 4000, 3000);
    expect(v.turn).toBe(90);
    expect(v.x).toBe(-0);
    expect(v.y).toBeCloseTo(1 / 6);
    expect(turnRight(turnRight(turnRight(v, 4000, 3000), 4000, 3000), 4000, 3000).turn).toBe(0);
  });
  it('у файлі те саме, що в рамці, лише більше', () => {
    const v = { zoom: 2, x: 0.1, y: -0.2, turn: 90 as const };
    const screen = drawParams(v, 4000, 3000, 300);
    const file = drawParams(v, 4000, 3000, 512);
    expect(file.scale / screen.scale).toBeCloseTo(512 / 300);
    expect(file.cx / screen.cx).toBeCloseTo(512 / 300);
    expect(screen.angle).toBeCloseTo(Math.PI / 2);
    // Менша сторона фото (3000) після наближення 2 займає дві рамки.
    expect(3000 * file.scale).toBeCloseTo(1024);
  });
});
