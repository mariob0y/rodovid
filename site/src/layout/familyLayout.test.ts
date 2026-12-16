import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { bestFocus, layoutFamily, type FamilyData, type FamilyLayout } from './familyLayout';

const demo = gedcomToModel(readFileSync('public/family-demo.ged', 'utf8')) as unknown as FamilyData;

function expectNoOverlap(l: FamilyLayout, cardW = 120) {
  const rows = new Map<number, number[]>();
  for (const p of l.people) rows.set(p.y, [...(rows.get(p.y) ?? []), p.x]);
  for (const xs of rows.values()) {
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(cardW - 0.01);
  }
}

/** Велика вигадана родина: n дітей у кожній парі, 4 покоління. */
function bigFamily(kids: number): FamilyData {
  const d: FamilyData = { indis: [], fams: [] };
  const person = (famc?: string) => { const i = { id: `P${d.indis.length}`, famc, fams: [] as string[] }; d.indis.push(i); return i; };
  const marry = (a: { id: string; fams: string[] }, b = person()) => {
    const f = { id: `F${d.fams.length}`, husb: a.id, wife: b.id, children: [] as string[] };
    d.fams.push(f); a.fams.push(f.id); b.fams.push(f.id); return f;
  };
  const child = (f: { id: string; children: string[] }) => { const c = person(f.id); f.children.push(c.id); return c; };
  const grow = (p: { id: string; fams: string[] }, depth: number) => {
    if (!depth) return; const f = marry(p); for (let i = 0; i < kids; i++) grow(child(f), depth - 1);
  };
  const a = marry(person()), b = marry(person());
  const father = child(a), mother = child(b), parents = marry(father, mother);
  const focus = child(parents); grow(child(parents), 3);
  for (let i = 0; i < 3; i++) { grow(child(a), 3); grow(child(b), 3); }
  d.indis.find(i => i.id === focus.id)!.id = 'FOCUS';
  parents.children[0] = 'FOCUS';
  return d;
}

describe('layoutFamily', () => {
  const l = layoutFamily(demo, 'I7');
  const at = (id: string) => l.people.find(p => p.id === id)!;

  it('показує всіх 28 людей і кожну рівно один раз', () => {
    expect(l.people).toHaveLength(28);
    expect(new Set(l.people.map(p => p.id)).size).toBe(28);
  });
  it('тримає одне покоління в одному ряду', () => {
    for (const row of [['I1', 'I2', 'I3', 'I4'], ['I5', 'I6', 'I11', 'I12', 'I13', 'I16', 'I17'],
      ['I7', 'I8', 'I9', 'I10', 'I14', 'I15', 'I18'], ['I19', 'I20', 'I24', 'I28'],
      ['I21', 'I22', 'I25', 'I27'], ['I23', 'I26']])
      expect(new Set(row.map(id => at(id).y)).size).toBe(1);
  });
  it('малює лінію до кожної дитини', () => {
    expect(l.links).toHaveLength(demo.fams.flatMap(f => f.children ?? []).length);
  });
  it('не накладає картки', () => expectNoOverlap(l));
  it('ставить точку шлюбу між партнерами, і лінії до дітей виходять із неї', () => {
    expect(l.unions.map(u => u.famId).sort()).toEqual(demo.fams.map(f => f.id).sort());
    for (const u of l.unions) {
      expect(u.partners.length).toBeGreaterThan(0);
      expect(u.x).toBeGreaterThanOrEqual(Math.min(...u.partners) - 0.01);
      expect(u.x).toBeLessThanOrEqual(Math.max(...u.partners) + 0.01);
      for (const link of l.links.filter(k => k.famId === u.famId)) {
        expect(link.points[0]).toEqual([u.x, u.y]);
      }
    }
  });
  it('працює, коли в центрі будь-яка інша людина', () => {
    for (const i of demo.indis) {
      const r = layoutFamily(demo, i.id);
      expect(r.people.some(p => p.id === i.id)).toBe(true);
      expectNoOverlap(r);
    }
  });
  it('ставить першу дружину Олекси ліворуч, другу праворуч, хоч би хто був у центрі', () => {
    // Виняток: у центрі дитина від першого шлюбу – тоді її мати праворуч від Олекси, з боку своєї рідні.
    const firstMarriage = demo.fams.find(f => f.husb === 'I11' && f.wife === 'I12')!;
    for (const i of demo.indis) {
      const r = layoutFamily(demo, i.id);
      const x = (id: string) => r.people.find(p => p.id === id && !p.duplicate)?.x;
      const [first, olexa, second] = [x('I12'), x('I11'), x('I13')];
      if (first === undefined || olexa === undefined || second === undefined) continue;
      if (i.famc === firstMarriage.id) {
        expect(second, i.id).toBeLessThan(olexa);
        expect(olexa, i.id).toBeLessThan(first);
      } else {
        expect(first, i.id).toBeLessThan(olexa);
        expect(olexa, i.id).toBeLessThan(second);
      }
    }
  });

  it('мати стоїть з боку своєї рідні, і лінії від двох пар дідів не перетинаються', () => {
    // Батьки A: GF + GM (ще син S). Батьки W1: MF + MM. A: перша дружина W1 (дитина C), друга W2 (дитина C2).
    const d: FamilyData = {
      indis: [
        { id: 'GF', fams: ['G'] }, { id: 'GM', fams: ['G'] }, { id: 'S', famc: 'G' },
        { id: 'MF', fams: ['M'] }, { id: 'MM', fams: ['M'] },
        { id: 'A', famc: 'G', fams: ['F1', 'F2'] }, { id: 'W1', famc: 'M', fams: ['F1'] }, { id: 'W2', fams: ['F2'] },
        { id: 'C', famc: 'F1' }, { id: 'C2', famc: 'F2' },
      ],
      fams: [
        { id: 'G', husb: 'GF', wife: 'GM', children: ['S', 'A'] },
        { id: 'M', husb: 'MF', wife: 'MM', children: ['W1'] },
        { id: 'F1', husb: 'A', wife: 'W1', children: ['C'] },
        { id: 'F2', husb: 'A', wife: 'W2', children: ['C2'] },
      ],
    };
    const r = layoutFamily(d, 'C');
    const x = (id: string) => r.people.find(p => p.id === id)!.x;
    expect(x('S')).toBeLessThan(x('A'));
    expect(x('A')).toBeLessThan(x('W1'));
    // Обидва шлюби A – із сусідами: точка шлюбу не тягнеться під чужою карткою.
    for (const u of r.unions.filter(u => u.famId === 'F1' || u.famId === 'F2'))
      expect(Math.abs(u.partners[0] - u.partners[1]), u.famId).toBeCloseTo(120);
    // Діти під своїми шлюбами: від другої дружини ліворуч, від першої праворуч.
    expect(x('C2')).toBeLessThan(x('C'));
    const span = (f: string) => r.links.filter(l => l.famId === f).flatMap(l => l.points.map(p => p[0]));
    expect(Math.max(...span('G'))).toBeLessThan(Math.min(...span('M')));
    expectNoOverlap(r);
  });
  it('витримує великий родовід', () => {
    const big = bigFamily(3);
    const r = layoutFamily(big, 'FOCUS');
    expect(new Set(r.people.map(p => p.id)).size).toBe(big.indis.length);
    expectNoOverlap(r);
  });

  it('не залежить від центру: батько з двома шлюбами, діти від різних матерів', () => {
    // A: перша дружина W1 (дитина C1), друга W2 (дитина C2); C2 + H → G.
    const d: FamilyData = {
      indis: [
        { id: 'A', fams: ['F1', 'F2'] }, { id: 'W1', fams: ['F1'] }, { id: 'W2', fams: ['F2'] },
        { id: 'C1', famc: 'F1' }, { id: 'C2', famc: 'F2', fams: ['F3'] }, { id: 'H', fams: ['F3'] },
        { id: 'G', famc: 'F3' },
      ],
      fams: [
        { id: 'F1', husb: 'A', wife: 'W1', children: ['C1'] },
        { id: 'F2', husb: 'A', wife: 'W2', children: ['C2'] },
        { id: 'F3', husb: 'H', wife: 'C2', children: ['G'] },
      ],
    };
    for (const focus of ['C1', 'G', 'A', 'W2']) {
      const r = layoutFamily(d, focus);
      const x = (id: string) => r.people.find(p => p.id === id)!.x;
      expect(x('W1'), focus).toBeLessThan(x('A'));
      expect(x('A'), focus).toBeLessThan(x('W2'));
      const union = (f: string) => r.unions.find(u => u.famId === f)!;
      expect(union('F1').x, focus).toBeLessThan(union('F2').x);
      expectNoOverlap(r);
    }
  });

  it('брати й сестри з невідомими батьками: точка над ними, без порожнього ряду', () => {
    // U – сім'я лише з дітьми A і S (батьки невідомі). A + W → C, S + T → D.
    const d: FamilyData = {
      indis: [
        { id: 'A', famc: 'U', fams: ['F1'] }, { id: 'S', famc: 'U', fams: ['F2'] },
        { id: 'W', fams: ['F1'] }, { id: 'T', fams: ['F2'] },
        { id: 'C', famc: 'F1' }, { id: 'D', famc: 'F2' },
      ],
      fams: [
        { id: 'U', children: ['A', 'S'] },
        { id: 'F1', husb: 'A', wife: 'W', children: ['C'] },
        { id: 'F2', husb: 'S', wife: 'T', children: ['D'] },
      ],
    };
    for (const focus of ['A', 'S', 'C']) {
      const r = layoutFamily(d, focus);
      const numbers = [...r.people.flatMap(p => [p.x, p.y]), ...r.unions.flatMap(u => [u.x, u.y, ...u.partners]),
        ...r.links.flatMap(l => l.points.flat())];
      expect(numbers.every(Number.isFinite), focus).toBe(true);
      expect(new Set(r.people.map(p => p.id)), focus).toEqual(new Set(['A', 'S', 'W', 'T', 'C', 'D']));
      const at = (id: string) => r.people.find(p => p.id === id)!;
      const u = r.unions.find(x => x.famId === 'U')!;
      expect(u.partners, focus).toEqual([]);
      expect(at('A').y, focus).toBe(at('S').y);
      const centers = [at('A').x + 60, at('S').x + 60];
      expect(u.x, focus).toBeCloseTo((Math.min(...centers) + Math.max(...centers)) / 2);
      // Точка над рядом A і S, а над нею порожнього ряду немає.
      expect(u.y, focus).toBe(0);
      expect(Math.min(...r.people.map(p => p.y)), focus).toBe(at('A').y);
      expect(at('A').y, focus).toBeGreaterThan(u.y);
      expect(r.links.filter(l => l.famId === 'U').map(l => l.childId).sort(), focus).toEqual(['A', 'S']);
      expectNoOverlap(r);
    }
    // Дружина S сама не має батьків: як і раніше, видно лише її сім'ю, і нічого не ламається.
    expect(new Set(layoutFamily(d, 'T').people.map(p => p.id))).toEqual(new Set(['S', 'T', 'D']));
  });

  it('над дідами – пряма лінія предків до самого верху, без накладань', () => {
    // Вигадана глибока лінія: у кожного з пари свої батьки, 6 поколінь угору (64 предки нагорі).
    const d: FamilyData = { indis: [], fams: [] };
    const person = (famc?: string) => { const i = { id: `A${d.indis.length}`, famc, fams: [] as string[] }; d.indis.push(i); return i; };
    const parentsOf = (child: { id: string; famc?: string }, depth: number) => {
      if (!depth) return;
      const f = { id: `G${d.fams.length}`, husb: '', wife: '', children: [child.id] };
      d.fams.push(f); child.famc = f.id;
      const h = person(), w = person();
      f.husb = h.id; f.wife = w.id; h.fams.push(f.id); w.fams.push(f.id);
      parentsOf(h, depth - 1); parentsOf(w, depth - 1);
    };
    const focus = person();
    parentsOf(focus, 7);
    const l = layoutFamily(d, focus.id);
    expect(l.people.filter(p => !p.duplicate)).toHaveLength(d.indis.length);
    expectNoOverlap(l);
    const at = new Map(l.people.map(p => [p.id, p]));
    for (const f of d.fams) for (const parent of [f.husb!, f.wife!])
      expect(at.get(parent)!.generation).toBe(at.get(f.children![0])!.generation - 1);
    // Кожна дитина має лінію від своєї пари.
    for (const f of d.fams) expect(l.links.some(k => k.famId === f.id && k.childId === f.children![0])).toBe(true);
    // Партнери стоять поруч, точка шлюбу – між ними.
    for (const u of l.unions.filter(u => u.partners.length === 2)) {
      expect(Math.abs(u.partners[0] - u.partners[1])).toBe(120);
      expect(u.x).toBe((u.partners[0] + u.partners[1]) / 2);
    }
  });
  it('у демо-родині з будь-кого в центрі видно всіх його предків', () => {
    const indi = new Map(demo.indis.map(i => [i.id, i]));
    const fam = new Map(demo.fams.map(f => [f.id, f]));
    for (const focus of demo.indis) {
      const shown = new Set(layoutFamily(demo, focus.id).people.map(p => p.id));
      const stack = [focus.id];
      while (stack.length) {
        const f = fam.get(indi.get(stack.pop()!)?.famc ?? '');
        for (const p of [f?.husb, f?.wife]) if (p) { expect(shown).toContain(p); stack.push(p); }
      }
      expectNoOverlap(layoutFamily(demo, focus.id));
    }
  });
  it('bestFocus обирає центр, з якого видно весь ланцюжок', () => {
    // Тарас (I23) → Андрій (I7): з Тараса Андрія не видно, а з Ганни (I9) видно обох.
    const chain = ['I23', 'I21', 'I19', 'I9', 'I5', 'I7'];
    expect(layoutFamily(demo, 'I23').people.some(p => p.id === 'I7')).toBe(false);
    const shown = new Set(layoutFamily(demo, bestFocus(demo, chain)).people.map(p => p.id));
    expect(chain.every(id => shown.has(id))).toBe(true);
  });
});
