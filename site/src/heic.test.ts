import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeHeif, isHeif, looksLikeHeif } from './heic';

/** Вигадане фото 64×48 HEIC (pillow-heif): синє, згори червона смуга 12 рядків. */
const TINY_HEIC = 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAJgAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAAKBtZGF0AAAAlCgBrwY48Je9xvX6l6Hk1cRmVZ2V59x3EwijDgG/riBqJ60bLOhu8mLud91P3wfpB7K8v+3/Jf7r+gA9Izm2fnqhuHToNG3U+m3s1JqlFgkYGhohG3DEGSKI0k4DuOm/G6RBygZv/BY3zQX5t3uuOq2Zt/H31zeLSqydfeGch37bBD0YmQNnzSuPWdCKEgCutmF3Qx8=';
const tiny = () => new Uint8Array(Buffer.from(TINY_HEIC, 'base64'));

/** Початок файлу ISO BMFF: розмір коробки ftyp, 'ftyp', головна марка, версія, сумісні марки. */
function ftyp(major: string, ...compatible: string[]): Uint8Array {
  const text = 'ftyp' + major + '\0\0\0\0' + compatible.join('');
  const out = new Uint8Array(4 + text.length);
  new DataView(out.buffer).setUint32(0, out.length);
  for (let i = 0; i < text.length; i++) out[4 + i] = text.charCodeAt(i);
  return out;
}

describe('isHeif', () => {
  it('knows HEIC from iPhone and Samsung by the main brand', () => {
    expect(isHeif(ftyp('heic', 'mif1', 'heic'))).toBe(true);
    expect(isHeif(ftyp('heix'))).toBe(true);
    expect(isHeif(tiny())).toBe(true);
  });
  it('knows HEIF by a compatible brand when the main one is something else', () => {
    expect(isHeif(ftyp('MiHE', 'mif1', 'MiHE'))).toBe(true);
  });
  it('does not take AVIF, video, JPEG or a short file for HEIC', () => {
    expect(isHeif(ftyp('avif', 'avif', 'miaf'))).toBe(false);
    expect(isHeif(ftyp('isom', 'isom', 'mp41'))).toBe(false);
    expect(isHeif(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]))).toBe(false);
    expect(isHeif(new Uint8Array([0, 0, 0, 8, 102, 116]))).toBe(false);
  });
  it('reads compatible brands only inside the ftyp box', () => {
    const head = ftyp('isom');
    const longer = new Uint8Array(head.length + 4);
    longer.set(head);
    longer.set([104, 101, 105, 99], head.length); // 'heic' уже за межами ftyp
    expect(isHeif(longer)).toBe(false);
  });
});

describe('looksLikeHeif', () => {
  it('goes by the type or, when the browser does not know it, by the name', () => {
    expect(looksLikeHeif({ name: 'IMG_0001.HEIC', type: '' })).toBe(true);
    expect(looksLikeHeif({ name: 'photo', type: 'image/heif' })).toBe(true);
    expect(looksLikeHeif({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
  });
});

describe('decodeHeif', () => {
  // У Node немає ImageData; для розкодування досить простого замінника.
  const had = 'ImageData' in globalThis;
  beforeAll(() => {
    if (!had) {
      (globalThis as Record<string, unknown>).ImageData = class {
        data: Uint8ClampedArray;
        width: number;
        height: number;
        constructor(width: number, height: number) {
          this.width = width;
          this.height = height;
          this.data = new Uint8ClampedArray(width * height * 4);
        }
      };
    }
  });
  afterAll(() => { if (!had) delete (globalThis as Record<string, unknown>).ImageData; });

  it('gives the picture the right way up with its colours', async () => {
    const img = await decodeHeif(tiny());
    expect([img.width, img.height]).toEqual([64, 48]);
    const px = (x: number, y: number) => [...img.data.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 4)];
    const near = (got: number[], want: number[]) => got.every((v, i) => Math.abs(v - want[i]) <= 12);
    expect(near(px(32, 3), [200, 40, 40, 255])).toBe(true); // червона смуга згори
    expect(near(px(32, 40), [40, 90, 140, 255])).toBe(true);
  });
  it('fails on a file that is not HEIC', async () => {
    await expect(decodeHeif(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]))).rejects.toThrow();
  });
});
