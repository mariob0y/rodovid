import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberKinScope, storedKinScope } from './kinScope';

describe('яку рідню показує дерево', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('спершу – близька', () => expect(storedKinScope()).toBe('near'));
  it('пам\'ятає останній вибір', () => {
    rememberKinScope('all');
    expect(storedKinScope()).toBe('all');
    rememberKinScope('near');
    expect(storedKinScope()).toBe('near');
  });
  it('незнайоме значення – близька', () => {
    rememberKinScope('all');
    for (const k of store.keys()) store.set(k, 'щось інше');
    expect(storedKinScope()).toBe('near');
  });
  it('без сховища працює, лише не пам\'ятає', () => {
    const fail = () => { throw new Error('заборонено'); };
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail });
    expect(() => rememberKinScope('all')).not.toThrow();
    expect(storedKinScope()).toBe('near');
  });
});
