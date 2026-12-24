import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { layoutFamily, type Fam, type FamilyData, type FamilyLayout, type Indi } from './familyLayout';

const demo = gedcomToModel(readFileSync('public/family-demo.ged', 'utf8')) as unknown as FamilyData;
const all = (d: FamilyData, focus: string) => layoutFamily(d, focus, { kin: 'all' });
const ids = (l: FamilyLayout) => new Set(l.people.map(p => p.id));

/** Усі предки людини (і вона сама), усі їхні нащадки й подружжя цих нащадків. */
function bloodKin(d: FamilyData, focus: string): Set<string> {
  const indi = new Map(d.indis.map(i => [i.id, i])), fam = new Map(d.fams.map(f => [f.id, f]));
  const roots: string[] = [], seen = new Set<string>(), out = new Set<string>();
  const up = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id); roots.push(id);
    const f = fam.get(indi.get(id)?.famc ?? '');
    for (const p of [f?.husb, f?.wife]) if (p) up(p);
    if (f && !f.husb && !f.wife) roots.push(...(f.children ?? []));
  };
  up(focus);
  const down = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    for (const f of (indi.get(id)?.fams ?? []).map(k => fam.get(k)!)) f.children?.forEach(down);
  };
  roots.forEach(down);
  for (const id of [...out]) for (const k of indi.get(id)?.fams ?? [])
    for (const p of [fam.get(k)!.husb, fam.get(k)!.wife]) if (p) out.add(p);
  return out;
}

/** Правила, які має витримати будь-яка схема. */
function expectSound(l: FamilyLayout, cardW = 120) {
  const rows = new Map<number, number[]>();
  for (const p of l.people) rows.set(p.y, [...(rows.get(p.y) ?? []), p.x]);
  for (const xs of rows.values()) {
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(cardW - 0.01);
  }
  // Кожне покоління – один ряд.
  const rowOf = new Map<number, number>();
  for (const p of l.people) expect(rowOf.get(p.generation) ?? p.y).toBe((rowOf.set(p.generation, rowOf.get(p.generation) ?? p.y), p.y));
  // Лінія йде від точки шлюбу вниз до верху картки дитини.
  for (const k of l.links) {
    const u = l.unions.find(x => x.famId === k.famId)!;
    expect(k.points[0]).toEqual([u.x, u.y]);
    const [, , , [x, y]] = k.points;
    expect(l.people.some(p => p.id === k.childId && Math.abs(p.x + cardW / 2 - x) < 0.01 && Math.abs(p.y - y) < 0.01), k.childId).toBe(true);
    expect(k.points[1][1]).toBeGreaterThan(k.points[0][1]);
    expect(k.points[2][1]).toBeLessThan(y);
  }
  // Горизонтальні лінії різних сімей не лежать одна на одній.
  const bars = new Map<string, { y: number; x0: number; x1: number }>();
  for (const k of l.links) {
    const [, [a, y], [b]] = k.points, r = bars.get(k.famId) ?? { y, x0: a, x1: a };
    bars.set(k.famId, { y, x0: Math.min(r.x0, a, b), x1: Math.max(r.x1, a, b) });
  }
  const list = [...bars.values()].filter(b => b.x1 - b.x0 > 0.5).sort((a, b) => a.y - b.y || a.x0 - b.x0);
  for (let i = 1; i < list.length; i++)
    if (Math.abs(list[i].y - list[i - 1].y) < 0.01) expect(list[i].x0).toBeGreaterThan(list[i - 1].x1);
  for (const n of [...l.people.flatMap(p => [p.x, p.y]), l.width, l.height]) expect(Number.isFinite(n) && n >= -0.01).toBe(true);
}

/** Проста родина: 'F1: H + W > A, B'; '?' – невідомий. */
function family(...lines: string[]): FamilyData {
  const indis = new Map<string, Indi & { fams: string[] }>();
  const person = (id: string) => indis.get(id) ?? (indis.set(id, { id, fams: [] }), indis.get(id)!);
  const fams: Fam[] = lines.map(line => {
    const [, id, h, w, kids] = /^(\w+): (\S+) \+ (\S+) >(.*)$/.exec(line)!;
    const parent = (p: string) => { if (p === '?') return undefined; person(p).fams.push(id); return p; };
    const children = kids.split(',').map(k => k.trim()).filter(Boolean);
    for (const c of children) person(c).famc = id;
    return { id, husb: parent(h), wife: parent(w), children };
  });
  return { indis: [...indis.values()], fams };
}

/** Випадкова родина (завжди та сама для того самого seed): кілька поколінь, повторні шлюби, шлюби між родичами. */
function randomFamily(seed: number): FamilyData {
  let s = seed * 7919 + 1;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const indis: (Indi & { fams: string[] })[] = [], fams: Fam[] = [];
  const person = (famc?: string) => { const i = { id: `P${indis.length}`, famc, fams: [] as string[] }; indis.push(i); return i; };
  const parentsOf = (i: Indi) => { const f = fams.find(k => k.id === i.famc); return f ? [f.husb ?? f.id, f.wife ?? f.id] : []; };
  let men = Array.from({ length: 5 }, () => person()), women = Array.from({ length: 5 }, () => person());
  for (let g = 0; g < 5; g++) {
    const nextMen: typeof men = [], nextWomen: typeof men = [];
    const marry = (h?: typeof men[number], w?: typeof men[number]) => {
      const f: Fam = { id: `F${fams.length}`, husb: h?.id, wife: w?.id, children: [] };
      fams.push(f); h?.fams.push(f.id); w?.fams.push(f.id);
      for (let n = Math.floor(rnd() * 4); n > 0; n--) {
        const c = person(f.id);
        f.children!.push(c.id);
        (rnd() < 0.5 ? nextMen : nextWomen).push(c);
      }
    };
    for (const m of men) {
      if (rnd() < 0.15) continue;
      // Дружина – чужа або родичка (двоюрідна й далі, не сестра).
      const free = women.filter(w => !w.famc || !parentsOf(w).some(p => parentsOf(m).includes(p)));
      marry(m, rnd() < 0.15 ? undefined : rnd() < 0.5 && free.length ? free[Math.floor(rnd() * free.length)] : person());
      if (rnd() < 0.15) marry(m, person());
    }
    if (rnd() < 0.4) marry(); // брати й сестри з невідомими батьками
    men = nextMen; women = nextWomen;
  }
  return { indis, fams };
}

describe('layoutFamily, kin: all', () => {
  it('у демо-родині з будь-кого в центрі видно всю кровну рідню', () => {
    for (const i of demo.indis) {
      const l = all(demo, i.id);
      for (const id of bloodKin(demo, i.id)) expect(ids(l), `${i.id} → ${id}`).toContain(id);
      for (const id of ids(layoutFamily(demo, i.id))) expect(ids(l)).toContain(id);
      expectSound(l);
    }
  });

  it('одна відома лінія: брати й сестри кожного предка з нащадками – обабіч, у порядку народження', () => {
    // Лінія G5 → G4 → G3 → G2 → M → X, батько D без роду.
    const d = family(
      'F5: G5 + ? > U1, G4', 'F6: U1 + ? > V1', 'F7: V1 + ? > V2',
      'F4: G4 + ? > G3', 'F3: G3 + W3 > S1, G2, S2, S3', 'F8: S1 + ? > S11, S12', 'F2: G2 + W2 > M', 'F1: D + M > X',
    );
    const near = ids(layoutFamily(d, 'X')), l = all(d, 'X');
    for (const id of ['S1', 'S2', 'S11', 'U1', 'V2']) expect(near).not.toContain(id);
    expect(ids(l)).toEqual(new Set(d.indis.map(i => i.id)));
    const x = (id: string) => l.people.find(p => p.id === id)!.x, y = (id: string) => l.people.find(p => p.id === id)!.y;
    expect([x('S1'), x('G2'), x('S2'), x('S3')]).toEqual([x('S1'), x('G2'), x('S2'), x('S3')].sort((a, b) => a - b));
    expect(x('U1')).toBeLessThan(x('G4'));
    // Троюрідні й решта – у ряду свого покоління.
    expect(y('S11')).toBe(y('M'));
    expect(y('V2')).toBe(y('G2'));
    // Рідня в батька невідома, тому жодна лінія нічого не перетинає і проміжки звичайні.
    const tops = [...new Set(l.people.map(p => p.y))].sort((a, b) => a - b);
    for (let i = 1; i < tops.length; i++) expect(tops[i] - tops[i - 1]).toBe(120);
    expectSound(l);
  });

  it('рід батька ліворуч, рід матері праворуч; лінії різних сімей на різній висоті', () => {
    const d = family(
      'A1: a1 + a2 > as, GF', 'A2: b1 + b2 > GM, bs', 'A3: c1 + c2 > cs, MF', 'A4: e1 + e2 > MM, es',
      'B1: GF + GM > FS, F', 'B2: MF + MM > M, MS', 'C: F + M > X',
      'K1: as + ? > as1', 'K2: bs + ? > bs1', 'K3: cs + ? > cs1', 'K4: es + ? > es1',
    );
    const l = all(d, 'X'), x = (id: string) => l.people.find(p => p.id === id)!.x;
    expect(ids(l)).toEqual(new Set(d.indis.map(i => i.id)));
    for (const id of ['as', 'as1', 'bs', 'bs1']) expect(x(id), id).toBeLessThan(x('F'));
    for (const id of ['cs', 'cs1', 'es', 'es1']) expect(x(id), id).toBeGreaterThan(x('M'));
    expectSound(l);
  });

  it('діти предка від іншого шлюбу теж на схемі, поруч зі своєю матір\'ю', () => {
    const d = family('F1: G + W1 > H1', 'F2: G + W2 > GF', 'F3: GF + GM > F', 'F4: F + M > X', 'F5: H1 + ? > H2');
    const l = all(d, 'X');
    expect(ids(l)).toEqual(new Set(d.indis.map(i => i.id)));
    expect(l.links.some(k => k.famId === 'F1' && k.childId === 'H1')).toBe(true);
    expectSound(l);
  });

  it('невідомі батьки прадіда: точка над ним і його братом', () => {
    const d = family('U: ? + ? > GG, B', 'F1: GG + ? > GF', 'F2: GF + ? > F', 'F3: F + ? > X', 'F4: B + ? > B1');
    const l = all(d, 'X');
    expect(ids(l)).toEqual(new Set(d.indis.map(i => i.id)));
    expect(l.unions.find(u => u.famId === 'U')!.partners).toEqual([]);
    expect(Math.min(...l.people.map(p => p.y))).toBe(l.people.find(p => p.id === 'GG')!.y);
    expectSound(l);
  });

  it('витримує випадкові родини: повторні шлюби, шлюби між родичами, невідомі батьки', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const d = randomFamily(seed);
      for (const i of d.indis.filter((_, k) => k % 5 === seed % 5)) {
        const l = all(d, i.id);
        for (const id of bloodKin(d, i.id)) expect(ids(l), `${seed}: ${i.id} → ${id}`).toContain(id);
        expectSound(l);
      }
    }
  });
});
