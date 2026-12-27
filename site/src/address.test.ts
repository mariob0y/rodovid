import { describe, expect, it } from 'vitest';
import { CASES, entryOf, KIN, personPath, placeAt, stepTo, TREE, type Entry } from './address';

const A = personPath('I1'), B = personPath('I2');

describe('placeAt', () => {
  it('reads the person and the cases page', () => {
    expect(placeAt('/person/I0007')).toEqual({ kind: 'person', id: 'I0007' });
    expect(placeAt('/person/I7/')).toEqual({ kind: 'person', id: 'I7' });
    expect(placeAt('/cases')).toEqual({ kind: 'cases' });
    expect(placeAt('/users')).toEqual({ kind: 'users' });
  });
  it('anything else is the tree', () => {
    for (const p of ['/', '', '/person', '/person/', '/person/I1/x', '/person/%E0%A4%A', '/casesx', '/index.html'])
      expect(placeAt(p)).toEqual({ kind: 'tree' });
  });
  it('round-trips an unusual id', () => {
    expect(placeAt(personPath('I 1/ж'))).toEqual({ kind: 'person', id: 'I 1/ж' });
  });
});

describe('stepTo', () => {
  /** Історія браузера: список записів, з якого «Назад» нічого не стирає, а push стирає все, що попереду. */
  const browser = (first: string) => {
    let list: Entry[] = [entryOf(null, first)], at = 0;
    return {
      go(to: string) {
        const s = stepTo(list[at], to);
        if (s.kind === 'back') at -= s.steps;
        else if (s.kind === 'push') { list = [...list.slice(0, at + 1), s.entry]; at++; }
        else if (s.kind === 'replace') list[at] = s.entry;
        expect(list[at].key).toBe(to);
        return this;
      },
      back() { at--; return at < 0 ? 'left the site' : list[at].key; },
    };
  };

  it('stays when nothing changed', () => expect(stepTo({ key: A, trail: [] }, A)).toEqual({ kind: 'stay' }));
  it('Back closes the card, then returns through earlier cards', () => {
    const b = browser(TREE).go(A).go(B);
    expect(b.back()).toBe(A);
    expect(b.back()).toBe(TREE);
    expect(b.back()).toBe('left the site');
  });
  it('a closed card does not come back', () => {
    expect(browser(TREE).go(A).go(B).go(TREE).back()).toBe('left the site');
  });
  it('a card opened by a link: closing leaves the tree in its place', () => {
    expect(browser(A).go(TREE).back()).toBe('left the site');
  });
  it('kinship opens over the card and closes back to it', () => {
    expect(browser(TREE).go(A).go(KIN).back()).toBe(A);
    expect(browser(TREE).go(A).go(KIN).go(A).back()).toBe(TREE);
  });
  it('kinship is not left in history when another person is opened', () => {
    expect(browser(TREE).go(A).go(KIN).go(B).back()).toBe(A);
  });
  it('from a person found on the cases page Back returns to the cases', () => {
    const b = browser(TREE).go(CASES).go(A);
    expect(b.back()).toBe(CASES);
    expect(b.back()).toBe(TREE);
  });
  it('cases opened over a card close back to the card', () => {
    expect(browser(TREE).go(A).go(CASES).go(A).back()).toBe(TREE);
  });
});

describe('entryOf', () => {
  it('ignores a foreign state', () => {
    for (const s of [null, undefined, 5, {}, { rodovid: {} }, { rodovid: { key: A } }])
      expect(entryOf(s, B)).toEqual({ key: B, trail: [] });
  });
});
