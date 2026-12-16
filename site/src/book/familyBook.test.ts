import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { familyBook, planBook } from './familyBook';

const demoGed = readFileSync('public/family-demo.ged', 'utf8');
const demo = gedcomToModel(demoGed);
const today = new Date(2026, 11, 15);
const ids = (html: string) => [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);

describe('planBook', () => {
  const plan = planBook(demo);
  it('кожна сім\'я має один номер, номери йдуть підряд', () => {
    expect(plan.entries.map(e => e.no)).toEqual(demo.fams.map((_, k) => k + 1));
    expect(new Set(plan.entries.map(e => e.fam.id)).size).toBe(demo.fams.length);
  });
  it('сім\'я дитини стоїть після батьківської, а гілка веде від батьків', () => {
    const famOf = new Map(demo.indis.map(i => [i.id, i.famc]));
    for (const e of plan.entries) {
      const parent = famOf.get(e.fam.husb ?? '') ?? famOf.get(e.fam.wife ?? '');
      if (!e.path.length) continue;
      expect(e.path.at(-1)).toBe(plan.no.get(parent!));
      expect(e.path.every(n => n < e.no)).toBe(true);
    }
  });
  it('людину розписано у своїй сім\'ї, а без своєї – серед дітей батьків', () => {
    for (const p of demo.indis) {
      const h = plan.home.get(p.id);
      if (p.fams?.length) expect(p.fams.map(f => plan.no.get(f))).toContain(h);
      else if (p.famc) expect(h).toBe(plan.no.get(p.famc));
      else expect(h).toBe(0);
    }
  });
});

describe('familyBook', () => {
  for (const format of ['phone', 'print'] as const) {
    it(`${format}: кожну людину розписано рівно раз, і всі посилання ведуть на місце`, () => {
      const html = familyBook(demoGed, { format, today });
      const all = ids(html);
      for (const p of demo.indis) expect(all.filter(x => x === `p-${p.id}`)).toHaveLength(1);
      expect(new Set(all).size).toBe(all.length);
      const targets = new Set(all);
      for (const [, t] of html.matchAll(/href="#([^"]+)"/g)) expect(targets).toContain(t);
    });
  }
  it('усиновлення, прізвище після шлюбу й дата видання', () => {
    const html = familyBook(demoGed, { format: 'print', today });
    expect(html).toMatch(/2\. Донька \(удочерена\)/);
    expect(html).toContain('<b>Калинчук</b> Текля</a> <span class="ix-other">(дівоче Бережна)');
    expect(html).toContain('Станом на 15 грудня 2026 року');
  });
  it('екранує текст із файлу й показує невідомого батька та людину без сім\'ї', () => {
    const ged = [
      '0 HEAD', '0 @I1@ INDI', '1 NAME Ганна <b>x</b> /Вигадана/', '1 SEX F', '1 FAMS @F1@', '1 NOTE a & <script>',
      '0 @I2@ INDI', '1 NAME Сам /Окремий/', '1 SEX M',
      '0 @I3@ INDI', '1 NAME Дитя /Вигадане/', '1 FAMC @F1@',
      '0 @F1@ FAM', '1 WIFE @I1@', '1 CHIL @I3@', '0 TRLR',
    ].join('\n');
    const html = familyBook(ged, { format: 'phone', today, photoSrc: () => undefined });
    expect(html).not.toContain('<script>');
    expect(html).toContain('a &amp; &lt;script&gt;');
    expect(html).toContain('<div class="name unknown">невідомий</div>');
    expect(html).toContain('Люди без відомої сім\'ї');
    expect(html).toContain('id="p-I2"');
    expect(html).toContain('1. Дитина');
  });
});
