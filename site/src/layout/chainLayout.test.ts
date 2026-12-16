import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { kinship } from '../kinship';
import { chainModel, closestChainTree, layoutChain, orderForChain } from './chainLayout';
import { bestFocus, layoutFamily, type FamilyData } from './familyLayout';

const demo = gedcomToModel(readFileSync('public/family-demo.ged', 'utf8'));
const W = 150, H = 158, GAP = 60;
const opts = { cardW: W, cardH: H, gapY: GAP };
const overlaps = (ps: { x: number; y: number }[]) =>
  ps.some((a, i) => ps.some((b, j) => j > i && Math.abs(a.x - b.x) < W && Math.abs(a.y - b.y) < H));
const allChains = demo.indis.flatMap(a => demo.indis.flatMap(b => (a.id < b.id ? kinship(demo, a.id, b.id) : [])))
  .filter(k => k.chain.length > 1);

describe('layoutChain', () => {
  it('будь-який ланцюжок демо-родини стоїть увесь, по разу, без накладань і з лініями до кожного кроку', () => {
    expect(allChains.length).toBeGreaterThan(200);
    for (const k of allChains) {
      const ids = k.chain.map(s => s.id);
      const layout = layoutChain(demo, ids, opts);
      const placed = layout.people.map(p => p.id);
      expect(new Set(placed).size).toBe(placed.length);
      for (const id of ids) expect(placed).toContain(id);
      // Зайві – лише другий із пари спільних предків.
      const m = chainModel(demo, ids);
      for (const id of placed.filter(x => !ids.includes(x)))
        expect(m.fams.some(f => (f.husb === id && ids.includes(f.wife!)) || (f.wife === id && ids.includes(f.husb!)))).toBe(true);
      expect(overlaps(layout.people)).toBe(false);
      // Кожна дитина з ланцюжка має лінію від батьків, і лінія закінчується на верху її картки.
      for (const l of layout.links) {
        const c = layout.people.find(p => p.id === l.childId)!;
        expect(l.points.at(-1)).toEqual([c.x + W / 2, c.y]);
      }
      // Покоління – ряди: батьки на ряд вище за дітей.
      for (const s of k.chain.slice(1)) {
        const i = k.chain.indexOf(s), prev = layout.people.find(p => p.id === k.chain[i - 1].id)!;
        const me = layout.people.find(p => p.id === s.id)!;
        const dy = { parent: -1, child: 1, spouse: 0, sibling: 0, self: 0 }[s.step];
        expect(me.generation - prev.generation).toBe(dy);
      }
    }
  });
  it('двоюрідні: два стовпчики під парою спільних предків', () => {
    const k = allChains.find(x => x.kind === 'blood' && x.a === 2 && x.b === 2)!;
    const ids = k.chain.map(s => s.id);
    const layout = layoutChain(demo, ids, opts);
    expect(layout.people).toHaveLength(ids.length + 1);
    expect(layout.width).toBe(2 * W);
    expect(layout.height).toBe(3 * H + 2 * GAP);
    const top = layout.people.filter(p => p.generation === 0).map(p => p.id);
    expect(new Set(top)).toEqual(new Set(k.common));
  });
  it('у стислій моделі немає чужих людей і дітей', () => {
    for (const k of allChains.slice(0, 50)) {
      const m = chainModel(demo, k.chain.map(s => s.id));
      const kept = new Set(m.indis.map(i => i.id));
      for (const f of m.fams) for (const id of [f.husb, f.wife, ...f.children ?? []]) if (id) expect(kept).toContain(id);
    }
  });
});

describe('orderForChain', () => {
  it('ті самі люди й сім\'ї, змінено лише порядок дітей', () => {
    for (const k of allChains.slice(0, 80)) {
      const m = orderForChain(demo, k.chain.map(s => s.id));
      expect(m.indis.map(i => i.id)).toEqual(demo.indis.map(i => i.id));
      m.indis.forEach((p, i) => expect([...p.fams ?? []].sort()).toEqual([...demo.indis[i].fams ?? []].sort()));
      expect(m.fams.map(f => f.id)).toEqual(demo.fams.map(f => f.id));
      m.fams.forEach((f, i) => expect([...f.children ?? []].sort()).toEqual([...demo.fams[i].children ?? []].sort()));
    }
  });
  it('найвужчий варіант: ланцюжок не ширший, ніж у дереві як є, а часто вужчий', () => {
    const len = (m: typeof demo, focus: string, ids: string[]) => {
      const ps = layoutFamily(m as unknown as FamilyData, focus, opts).people.filter(p => !p.duplicate);
      const x = new Map(ps.map(p => [p.id, p.x]));
      const shown = ids.filter(id => x.has(id));
      const xs = shown.map(id => x.get(id)!);
      return { shown: shown.length, len: Math.max(...xs) - Math.min(...xs) };
    };
    let closer = 0;
    for (const k of allChains) {
      const ids = k.chain.map(s => s.id);
      const before = len(demo, bestFocus(demo as unknown as FamilyData, ids), ids);
      const best = closestChainTree(demo, ids, opts);
      const after = len(best.model, best.focus, ids);
      expect(after.shown).toBeGreaterThanOrEqual(before.shown);
      if (after.shown === before.shown) expect(after.len).toBeLessThanOrEqual(before.len);
      if (after.shown === before.shown && after.len < before.len) closer++;
    }
    expect(closer).toBeGreaterThan(10);
  });
});
