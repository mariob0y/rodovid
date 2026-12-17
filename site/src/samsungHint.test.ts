import { afterEach, describe, expect, it, vi } from 'vitest';
import { hideSamsungHint, isSamsungInternet, samsungHintWanted } from './samsungHint';

const SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-F956B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-F956B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const SAFARI_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const CHROME_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

function fakeStorage() {
  const map = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  });
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('isSamsungInternet', () => {
  it('recognises Samsung Internet only', () => {
    expect(isSamsungInternet(SAMSUNG)).toBe(true);
    expect(isSamsungInternet(CHROME_ANDROID)).toBe(false);
    expect(isSamsungInternet(SAFARI_IOS)).toBe(false);
    expect(isSamsungInternet(CHROME_DESKTOP)).toBe(false);
    expect(isSamsungInternet('')).toBe(false);
  });
});

describe('samsungHintWanted', () => {
  it('is never shown outside Samsung Internet', () => {
    fakeStorage();
    expect(samsungHintWanted(CHROME_ANDROID)).toBe(false);
    expect(samsungHintWanted(SAFARI_IOS)).toBe(false);
  });

  it('is shown in Samsung Internet until dismissed, then stays hidden', () => {
    fakeStorage();
    expect(samsungHintWanted(SAMSUNG)).toBe(true);
    hideSamsungHint();
    expect(samsungHintWanted(SAMSUNG)).toBe(false);
  });

  it('is still shown when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(() => hideSamsungHint()).not.toThrow();
    expect(samsungHintWanted(SAMSUNG)).toBe(true);
  });
});
