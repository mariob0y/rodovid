import { describe, expect, it } from 'vitest';
import { installWay, isIos } from './install';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-F956B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';

describe('isIos', () => {
  it('recognises iPhone and iPad, also an iPad that calls itself a Mac', () => {
    expect(isIos(IPHONE, 5)).toBe(true);
    expect(isIos(IPAD, 5)).toBe(true);
    expect(isIos(IPAD, 0)).toBe(false); // справжній Mac
    expect(isIos(ANDROID, 5)).toBe(false);
  });
});

describe('installWay', () => {
  const base = { canPrompt: false, ios: false, standalone: false, installed: false };
  it('uses the browser install window when there is one', () => {
    expect(installWay({ ...base, canPrompt: true })).toBe('prompt');
  });
  it('explains the Share menu on iPhone', () => {
    expect(installWay({ ...base, ios: true })).toBe('ios');
  });
  it('offers nothing once installed or where the browser cannot install', () => {
    expect(installWay({ ...base, canPrompt: true, standalone: true })).toBe(null);
    expect(installWay({ ...base, ios: true, standalone: true })).toBe(null);
    expect(installWay({ ...base, canPrompt: true, installed: true })).toBe(null);
    expect(installWay(base)).toBe(null);
  });
});
