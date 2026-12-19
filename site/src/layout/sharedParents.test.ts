import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { layoutFamily, type FamilyData } from './familyLayout';
import { sharedParentLines } from './sharedParents';

const demo = gedcomToModel(readFileSync('public/family-demo.ged', 'utf8')) as unknown as FamilyData;
const linesOf = (d: FamilyData, focus: string) => {
  const l = layoutFamily(d, focus);
  return { l, lines: sharedParentLines(l.unions, l.links, d.fams) };
};

/** Людина P з кількома шлюбами; kids[i] – скільки дітей у шлюбі i. */
function marriages(kids: number[], side: 'husb' | 'wife' = 'husb'): FamilyData {
  const d: FamilyData = { indis: [{ id: 'P', fams: kids.map((_, i) => `F${i}`) }], fams: [] };
  kids.forEach((n, i) => {
    const children = Array.from({ length: n }, (_, k) => `C${i}${k}`);
    d.indis.push({ id: `S${i}`, fams: [`F${i}`] }, ...children.map(id => ({ id, famc: `F${i}` })));
    d.fams.push({ id: `F${i}`, husb: side === 'husb' ? 'P' : `S${i}`, wife: side === 'wife' ? 'P' : `S${i}`, children });
  });
  return d;
}

describe('sharedParentLines', () => {
  it('з\'єднує два шлюби спільного батька, хто б не стояв у центрі', () => {
    for (const focus of ['I7', 'I14', 'I15', 'I11']) {
      const { l, lines } = linesOf(demo, focus);
      expect(lines).toHaveLength(1);
      expect(lines[0].parentId).toBe('I11');
      expect([...lines[0].famIds].sort()).toEqual(['F6', 'F7']);
      const xs = ['F6', 'F7'].map(id => l.unions.find(u => u.famId === id)!.x).sort((a, b) => a - b);
      expect([lines[0].x1, lines[0].x2]).toEqual(xs);
    }
  });

  it('працює і для спільної матері', () => {
    const { lines } = linesOf(marriages([1, 2], 'wife'), 'C00');
    expect(lines.map(k => k.parentId)).toEqual(['P']);
  });

  it('три шлюби – від точки до точки', () => {
    const { lines } = linesOf(marriages([1, 1, 1]), 'C00');
    expect(lines.map(k => k.famIds)).toEqual([['F0', 'F1'], ['F1', 'F2']]);
  });

  it('шлюб без дітей пропускає', () => {
    expect(linesOf(marriages([1, 0]), 'C00').lines).toEqual([]);
    expect(linesOf(marriages([1, 0, 1]), 'C00').lines.map(k => k.famIds)).toEqual([['F0', 'F2']]);
  });

  it('не з\'єднує дві різні картки тієї самої людини', () => {
    const fams = [{ id: 'A', husb: 'P', children: ['X'] }, { id: 'B', husb: 'P', children: ['Y'] }];
    const links = [{ famId: 'A', childId: 'X', points: [] }, { famId: 'B', childId: 'Y', points: [] }];
    const unions = [{ famId: 'A', x: 0, y: 64, partners: [0] }, { famId: 'B', x: 900, y: 64, partners: [900] }];
    expect(sharedParentLines(unions, links, fams)).toEqual([]);
  });
});
