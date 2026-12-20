import { describe, expect, it } from 'vitest';
import { appFileList, decide, familyKey, routeOf } from './cacheRules';

const ORIGIN = 'https://rodovid.example';
const files = new Set(['/index.html', '/assets/index-abc.js', '/icon-192.png']);
const route = (path: string, mode = 'cors', method = 'GET', origin = ORIGIN) =>
  routeOf(method, new URL(path, origin), ORIGIN, mode, files);

describe('routeOf', () => {
  it('serves page opens and build files from the site cache', () => {
    expect(route('/', 'navigate')).toBe('page');
    expect(route('/some/page', 'navigate')).toBe('page');
    expect(route('/assets/index-abc.js')).toBe('app');
    expect(route('/icon-192.png', 'no-cors')).toBe('app');
  });

  it('keeps a copy only of what the signed-in person sees: account, family file and photos', () => {
    expect(route('/auth/me')).toBe('family');
    expect(route('/family.ged')).toBe('family');
    expect(route('/media/I4.jpg?v=17')).toBe('family');
    expect(route('/family.ged', 'navigate')).toBe('family');
  });

  it('never caches sign-in, changes, unknown files or other sites', () => {
    expect(route('/auth/login', 'cors', 'POST')).toBe('login'); // лише запам'ятати, хто увійшов
    expect(route('/auth/login')).toBe('pass');
    expect(route('/auth/login', 'cors', 'POST', 'https://other.example')).toBe('pass');
    expect(route('/auth/logout', 'cors', 'POST')).toBe('pass');
    expect(route('/local/photo/I4', 'cors', 'PUT')).toBe('pass');
    expect(route('/family-demo.ged')).toBe('pass');
    expect(route('/assets/index-old.js')).toBe('pass');
    expect(route('/media/I4.jpg', 'cors', 'GET', 'https://other.example')).toBe('pass');
    expect(route('/mediaX/I4.jpg')).toBe('pass');
  });

  it('never keeps PDF documents on the phone: they are large and come in parts', () => {
    expect(route('/media/docs/%D0%A1%D0%BF%D1%80%D0%B0%D0%B2%D0%B0.pdf')).toBe('pass');
    expect(route('/media/docs/sprava.PDF', 'navigate')).toBe('pass');
    expect(route('/media/docs/sprava.jpg')).toBe('family');
  });
});

describe('familyKey', () => {
  it('keeps one copy of a photo whatever its ?v= version', () => {
    expect(familyKey(new URL('/media/I4.jpg?v=1', ORIGIN))).toBe('/media/I4.jpg');
    expect(familyKey(new URL('/media/I4.jpg', ORIGIN))).toBe('/media/I4.jpg');
  });
});

describe('decide', () => {
  it('saves the family and photos only when the server sends them', () => {
    expect(decide('/family.ged', 200)).toBe('keep');
    expect(decide('/media/I4.jpg', 200)).toBe('keep');
    expect(decide('/media/I4.jpg', 404)).toBe('ignore');
    expect(decide('/family.ged', 500)).toBe('ignore');
  });

  it('wipes the saved copy as soon as the server says nobody is signed in', () => {
    expect(decide('/family.ged', 401)).toBe('forget');
    expect(decide('/media/I4.jpg', 401)).toBe('forget');
    expect(decide('/auth/me', 200, false)).toBe('forget');
    expect(decide('/auth/me', 200, true)).toBe('keep');
    expect(decide('/auth/me', 500)).toBe('ignore');
  });
});

describe('appFileList', () => {
  it('lists build files from the root, without source maps, the worker itself or the demo family', () => {
    expect(appFileList(['index.html', 'assets\\index-abc.js', 'assets/index-abc.js.map', 'sw.js', 'family-demo.ged', 'icon-192.png']))
      .toEqual(['/assets/index-abc.js', '/icon-192.png', '/index.html']);
  });
  it('leaves out the PDF viewer: it is large and only needed online', () => {
    expect(appFileList(['index.html', 'assets/pdf-Dih.js', 'assets/pdf-6.5.438/jbig2_nowasm_fallback.js', 'assets/pdf.worker.min-B5Y.mjs', 'assets/pdf.worker.min-B7U.js', 'assets/index-abc.js']))
      .toEqual(['/assets/index-abc.js', '/index.html']);
  });
  it('leaves out the HEIC decoder: only the admin photo form needs it, and only online', () => {
    expect(appFileList(['index.html', 'assets/libheif-C3x.js', 'assets/index-abc.js']))
      .toEqual(['/assets/index-abc.js', '/index.html']);
    expect(appFileList(['assets/pt-serif-cyrillic-400-normal-B.woff2', 'assets/pt-serif-cyrillic-400-normal-C.woff']))
      .toEqual(['/assets/pt-serif-cyrillic-400-normal-B.woff2']);
  });
});
