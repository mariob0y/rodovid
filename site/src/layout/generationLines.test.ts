import { describe, expect, it } from 'vitest';
import { generationLines } from './generationLines';
import { layoutFamily } from './familyLayout';

describe('generationLines', () => {
  it('ставить лінію над кожним рядом, крім найвищого, по одній на ряд', () => {
    expect(generationLines([218, 0, 218, 436, 0], 60)).toEqual([203, 421]);
  });

  it('один ряд – ліній немає', () => {
    expect(generationLines([0, 0], 60)).toEqual([]);
    expect(generationLines([], 60)).toEqual([]);
  });

  it('лінія між карткою батька й дитини і не збігається з лінією до дитини', () => {
    const data = {
      indis: [{ id: 'P', fams: ['F'] }, { id: 'C', famc: 'F' }],
      fams: [{ id: 'F', husb: 'P', children: ['C'] }],
    };
    const cardH = 158, gapY = 60;
    const l = layoutFamily(data, 'C', { cardW: 150, cardH, gapX: 20, gapY });
    const [line] = generationLines(l.people.map(p => p.y), gapY);
    const parent = l.people.find(p => p.id === 'P')!, child = l.people.find(p => p.id === 'C')!;
    expect(line).toBeGreaterThan(parent.y + cardH);
    expect(line).toBeLessThan(child.y);
    const barYs = l.links.flatMap(k => k.points.slice(1, 3).map(pt => pt[1]));
    for (const y of barYs) expect(Math.abs(y - line)).toBeGreaterThanOrEqual(gapY / 4);
  });
});
