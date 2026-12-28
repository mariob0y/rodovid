import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { layoutFamily, type FamilyData } from './layout/familyLayout';
import { describeHidden, hiddenCount, hiddenRelatives, relativesOf } from './relatives';

const demo = gedcomToModel(readFileSync('public/family-demo.ged', 'utf8'));

describe('relativesOf', () => {
  it('Олекса (I11): два шлюби по черзі, у кожному свої діти', () => {
    const r = relativesOf(demo, 'I11');
    expect(r.marriages.map(m => [m.partnerId, m.no, m.total, m.children])).toEqual([
      ['I12', 1, 2, ['I14']],
      ['I13', 2, 2, ['I15']],
    ]);
  });
  it('діти без відомого другого з батьків і без запису про шлюб: сім\'ї, а не шлюби', () => {
    const ged = (marr: string) => gedcomToModel(`0 HEAD
0 @I1@ INDI
1 NAME Мати
1 FAMS @F1@
1 FAMS @F2@
0 @I2@ INDI
1 NAME Чоловік
1 FAMS @F2@
0 @I3@ INDI
1 NAME Син
1 FAMC @F1@
0 @F1@ FAM
1 WIFE @I1@
1 CHIL @I3@${marr}
0 @F2@ FAM
1 HUSB @I2@
1 WIFE @I1@
0 TRLR`);
    expect(relativesOf(ged(''), 'I1').marriages.map(m => m.married)).toEqual([false, false]);
    expect(relativesOf(ged('\n1 MARR\n2 DATE 1820'), 'I1').marriages.map(m => m.married)).toEqual([true, true]);
    expect(relativesOf(demo, 'I11').marriages.every(m => m.married)).toBe(true);
  });
  it('Юрій (I14) і Дарія (I15) – брат і сестра по батькові', () => {
    const r = relativesOf(demo, 'I14');
    expect(r.father).toBe('I11');
    expect(r.mother).toBe('I12');
    expect(r.siblings).toContainEqual({ id: 'I15', half: 'father' });
  });
  it('рідні брати й сестри без позначки, саму людину не включає', () => {
    const r = relativesOf(demo, 'I7');
    expect(r.siblings.some(s => s.id === 'I7')).toBe(false);
    expect(r.siblings.every(s => !s.half)).toBe(true);
  });
  it('невідома людина не ламає функцію', () => {
    expect(relativesOf(demo, 'NOPE')).toEqual({ father: undefined, mother: undefined, marriages: [], siblings: [] });
  });
});

describe('hiddenRelatives', () => {
  const shownFrom = (focus: string) => new Set(layoutFamily(demo as unknown as FamilyData, focus).people.map(p => p.id));

  it('усі родичі на схемі – нічого не приховано', () => {
    expect(hiddenRelatives(demo, 'I14', new Set(demo.indis.map(i => i.id))))
      .toEqual({ parents: [], siblings: [], partners: [], children: [] });
  });
  it('кожен прихований родич – рівно в одній групі, видимих немає', () => {
    const shown = shownFrom('I23');
    for (const id of shown) {
      const h = hiddenRelatives(demo, id, shown);
      const all = [...h.parents, ...h.siblings, ...h.partners, ...h.children];
      expect(new Set(all).size, id).toBe(all.length);
      expect(all.some(x => shown.has(x) || x === id), id).toBe(false);
    }
  });
  it('після переходу до людини в центр усі її близькі родичі на схемі', () => {
    const shown = shownFrom('I23');
    const withHidden = [...shown].filter(id => {
      const h = hiddenRelatives(demo, id, shown);
      return hiddenCount(h) > 0;
    });
    expect(withHidden.length).toBeGreaterThan(0);
    for (const id of withHidden) {
      expect(hiddenRelatives(demo, id, shownFrom(id)), id).toEqual({ parents: [], siblings: [], partners: [], children: [] });
    }
  });
  it('підказка називає лише непорожні групи', () => {
    expect(describeHidden({ parents: ['a', 'b'], siblings: [], partners: [], children: ['c'] })).toBe('батьки: 2, діти: 1');
    expect(describeHidden({ parents: [], siblings: [], partners: [], children: [] })).toBe('');
  });
});
