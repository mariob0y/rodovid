import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { readExtras, readNotes } from '../gedcomExtras';
import { chartPages, MAX_ROWS, pageChart, cleanNote, descendantsHtml, entryNotes, entryText, layoutChart, planDescendants, roman, shortName, years } from './descendants';

// Вигадана родина: Андрій + Ганна → Микола (дружина невідома, син Іван), Марія + Петро → Ольга;
// Ольга вийшла за Івана (онуки одружилися між собою – Іван трапляється двічі).
const GED = [
  '0 HEAD', '1 CHAR UTF-8',
  '0 @I1@ INDI', '1 NAME Андрій Тарасович /Ткачук/', '1 SEX M', '1 BIRT', '2 DATE 1861', '1 DEAT', '2 DATE 1909', '1 OCCU господар', '1 FAMS @F1@',
  '0 @I2@ INDI', '1 NAME Ганна /Москаль/', '1 SEX F', '1 BIRT', '2 DATE ABT 1867', '1 DEAT Y', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Микола /Ткачук/', '1 SEX M', '1 BIRT', '2 DATE 1883', '1 FAMC @F1@', '1 FAMS @F2@',
  '0 @I4@ INDI', '1 NAME Марія /Ткачук/', '1 SEX F', '1 BIRT', '2 DATE 1889', '1 FAMC @F1@', '1 FAMS @F3@',
  '0 @I5@ INDI', '1 NAME Петро /Зелех/', '1 SEX M', '1 FAMS @F3@',
  '0 @I6@ INDI', '1 NAME Іван /Ткачук/', '1 SEX M', '1 FAMC @F2@', '1 FAMS @F4@',
  '0 @I7@ INDI', '1 NAME Ольга /Зелех/', '1 SEX F', '1 FAMC @F3@', '1 FAMS @F4@',
  '0 @I8@ INDI', '1 NAME Леся /Ткачук/', '1 SEX F', '1 FAMC @F4@',
  '0 @I9@ INDI', '1 NAME Чужий /Сусід/', '1 SEX M',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 CHIL @I4@',
  '0 @F2@ FAM', '1 HUSB @I3@', '1 CHIL @I6@',
  '0 @F3@ FAM', '1 HUSB @I5@', '1 WIFE @I4@', '1 CHIL @I7@',
  '0 @F4@ FAM', '1 HUSB @I6@', '1 WIFE @I7@', '1 CHIL @I8@',
  '0 TRLR', '',
].join('\n');
const model = gedcomToModel(GED);
const person = (id: string) => model.indis.find(i => i.id === id)!;

describe('planDescendants', () => {
  const plan = planDescendants(model, 'I1')!;

  it('numbers generation by generation, each person followed by their spouse', () => {
    expect(plan.entries.map(e => [e.no, e.id, e.gen])).toEqual([
      [1, 'I1', 1], [2, 'I2', 1],
      [3, 'I3', 2], [4, null, 2], [5, 'I4', 2], [6, 'I5', 2],
      [7, 'I6', 3], [8, 'I7', 3],
      [9, 'I8', 4],
    ]);
    expect(plan.generations).toBe(4);
  });

  it('gives a person who appears twice a single number', () => {
    expect(plan.entries.filter(e => e.id === 'I7')).toHaveLength(1);
    expect(plan.no.get('I7')).toBe(8);
  });

  it('leaves out people who are not descendants or their spouses', () => {
    expect(plan.no.has('I9')).toBe(false);
  });

  it('starts from any person', () => {
    expect(planDescendants(model, 'I4')!.entries.map(e => e.id)).toEqual(['I4', 'I5', 'I7', 'I6', 'I8']);
    expect(planDescendants(model, 'nobody')).toBeNull();
  });
});

describe('entry text', () => {
  const extras = readExtras(GED);
  it('writes name without patronymic, dates and occupation', () => {
    expect(shortName(person('I1'))).toBe('Андрій Ткачук');
    expect(entryText(person('I1'), extras.get('I1'))).toBe('Андрій Ткачук, *1861 – †1909, господар');
  });
  it('keeps uncertain dates uncertain and does not invent unknown ones', () => {
    expect(entryText(person('I2'), extras.get('I2'))).toBe('Ганна Москаль, *бл. 1867 – †');
    expect(entryText(person('I5'), extras.get('I5'))).toBe('Петро Зелех');
  });
  it('adds places, married name, residence, education, other facts and the marriage', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Марія Петрівна /Бондар/', '2 TYPE birth', '1 NAME Марія Петрівна /Гнатюк/', '2 TYPE married', '1 SEX F',
      '1 BIRT', '2 DATE 12 MAR 1861', '2 PLAC Вигадане', '1 DEAT', '2 PLAC Прикладів',
      '1 OCCU вчителька', '2 PLAC Нетутешнє', '1 OCCU господиня',
      '1 RESI', '2 PLAC Прикладів', '2 DATE 1930', '1 RESI', '2 ADDR Київ', '1 EDUC гімназія', '2 PLAC Задалеків',
      '1 RELI православна', '1 EVEN Далекий Схід', '2 TYPE Переїзд', '2 DATE FROM 1940 TO 1946',
      '1 EVEN', '2 TYPE married', '1 FAMS @F1@',
      '0 @I2@ INDI', '1 NAME Іван /Гнатюк/', '1 SEX M', '1 FAMS @F1@',
      '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I1@', '1 MARR', '2 DATE 1910', '2 PLAC Вигадане', '0 TRLR',
    ].join('\n');
    const m = gedcomToModel(ged), ext = readExtras(ged);
    const p = m.indis.find(i => i.id === 'I1')!;
    expect(entryText(p, ext.get('I1'), m.fams[0].marriage)).toBe(
      'Марія Бондар (у шлюбі Гнатюк), *12.03.1861 (Вигадане) – †(Прикладів), вчителька, Нетутешнє, господиня. '
      + 'Проживання: Прикладів (1930); Київ. Освіта: гімназія, Задалеків. Віросповідання: православна. '
      + 'Переїзд: Далекий Схід (1940–1946). Шлюб: 1910 (Вигадане).');
    expect(years(p, ext.get('I1'))).toBe('*1861 – †');
    expect(descendantsHtml(m, ext, 'I2')).toContain('Шлюб: 1910 (Вигадане).');
  });
  it('adds notes without links, with family notes next to the spouse', () => {
    expect(cleanNote('Збудував хату в 1939 р.\nПосилання: https://example.org/a\nАрхівна копія (Wayback Machine, 16.12.2026): https://web.archive.org/x'))
      .toBe('Збудував хату в 1939 р.');
    expect(cleanNote('Див. статтю (https://example.org/b) – перевірити.')).toBe('Див. статтю – перевірити.');
    const ged = [
      '0 @I1@ INDI', '1 NAME Іван /Гнатюк/', '1 SEX M', '1 NOTE Сільський вчитель,', '2 CONT засновник читальні.', '1 DEAT', '2 NOTE Помер у старості.',
      '1 SOUR @S1@', '2 NOTE Не з цього джерела.', '1 FAMS @F1@',
      '0 @I2@ INDI', '1 NAME Анна /Гнатюк/', '1 SEX F', '1 NOTE @N1@', '1 FAMS @F1@',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 NOTE Вінчання в сільській церкві.', '1 NOTE Мали ще двох дітей, імена невідомі.',
      '0 @N1@ NOTE Господиня,', '1 CONC  тітка вчителя.', '0 TRLR',
    ].join('\n');
    const m = gedcomToModel(ged), notes = readNotes(ged);
    expect(entryNotes(notes, 'I1')).toEqual(['Сільський вчитель, засновник читальні.', 'Помер у старості.']);
    expect(entryNotes(notes, 'I2', 'F1')).toEqual(['Господиня, тітка вчителя.', 'Вінчання в сільській церкві.', 'Мали ще двох дітей, імена невідомі.']);
    const html = descendantsHtml(m, readExtras(ged), 'I1', notes)!;
    expect(html).toContain('<span class="note">Сільський вчитель, засновник читальні.</span><span class="note">Помер у старості.</span>');
    expect(html).not.toContain('Не з цього джерела');
  });
  it('uses Roman numerals for generations', () => {
    expect([1, 4, 9].map(roman)).toEqual(['I', 'IV', 'IX']);
  });
});

describe('chart', () => {
  const plan = planDescendants(model, 'I1')!;
  const chart = layoutChart([plan.root], 1, plan, model);

  it('draws one box per appearance with the list numbers', () => {
    expect(chart.boxes.map(b => b.no).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 8, 9]);
    expect(chart.boxes.find(b => b.no === 1)!.sex).toBe('M');
    expect(chart.boxes.find(b => b.no === 2)!.sex).toBe('F');
    expect(chart.boxes.find(b => b.no === 4)!.sex).toBe('U');
  });

  it('keeps each generation in one row, children below parents', () => {
    const y = (no: number) => chart.boxes.find(b => b.no === no)!.y;
    expect(y(1)).toBe(y(2));
    expect(y(3)).toBe(y(5));
    expect(y(3)).toBeGreaterThan(y(1));
    expect(y(9)).toBeGreaterThan(y(7));
  });

  it('does not overlap boxes in a row', () => {
    const rows = new Map<number, number[]>();
    for (const b of chart.boxes) rows.set(b.y, [...rows.get(b.y) ?? [], b.x]);
    for (const xs of rows.values()) {
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(10);
    }
  });

  it('puts a small tree on one sheet', () => {
    expect(chartPages(plan.root)).toHaveLength(1);
  });

  it('puts several branches side by side when they fit', () => {
    // Смуги по два покоління: I–II, далі II–III (Микола й Марія поруч), III–IV.
    const pages = chartPages(plan.root, 2);
    expect(pages.map(p => [p.firstGen, p.trees.map(t => (t.origin ?? t).id)])).toEqual([
      [1, ['I1']], [2, ['I3', 'I4']], [3, ['I6']],
    ]);
  });
});

describe('chart pages for a big tree', () => {
  // Вигадане велике дерево: один син, у нього 30 дітей по двоє онуків, і ще довга лінія на 14 поколінь.
  const lines = ['0 HEAD', '1 CHAR UTF-8'];
  let id = 0, fam = 0;
  const person = (sex: string, famc?: string) => {
    const me = `I${++id}`;
    lines.push(`0 @${me}@ INDI`, `1 NAME Особа${id} /Тест/`, `1 SEX ${sex}`);
    if (famc) lines.push(`1 FAMC @${famc}@`);
    return me;
  };
  const family = (parent: string, kids: number, sex = 'M') => {
    const f = `F${++fam}`;
    lines.push(`0 @${f}@ FAM`, `1 HUSB @${parent}@`);
    const ids = Array.from({ length: kids }, () => person(sex, f));
    // FAMS дописуємо в кінці, порядок записів GEDCOM не важливий.
    fams.push([parent, f]);
    ids.forEach(c => lines.push(`0 @${f}@ FAM`, `1 CHIL @${c}@`));
    return ids;
  };
  const fams: [string, string][] = [];
  const root = person('M');
  const [son] = family(root, 1);
  const kids = family(son, 30);
  kids.forEach(k => family(k, 2));
  let line = kids[0];
  for (let g = 0; g < 10; g++) [line] = family(line, 1);
  const famsByPerson = new Map<string, string[]>();
  for (const [p, f] of fams) famsByPerson.set(p, [...famsByPerson.get(p) ?? [], f]);
  // Збираємо файл: кожен запис FAM один раз, з HUSB і всіма CHIL; людям – FAMS.
  const text = (() => {
    const recs = new Map<string, string[]>();
    let cur = '';
    for (const l of lines) {
      const m = /^0 @(\S+)@ (INDI|FAM)$/.exec(l);
      if (m) { cur = m[1]; if (!recs.has(cur)) recs.set(cur, [l]); continue; }
      if (cur) recs.get(cur)!.push(l);
    }
    for (const [p, fs] of famsByPerson) fs.forEach(f => recs.get(p)!.push(`1 FAMS @${f}@`));
    return ['0 HEAD', '1 CHAR UTF-8', ...[...recs.values()].flat(), '0 TRLR', ''].join('\n');
  })();
  const big = gedcomToModel(text);
  const plan = planDescendants(big, root)!;
  const pages = chartPages(plan.root);
  const charts = pages.map(p => pageChart(p, plan, big));

  it('splits the tree into several sheets that fit the page', () => {
    expect(plan.generations).toBe(13);
    expect(pages.length).toBeGreaterThan(2);
    for (const c of charts) {
      expect(c.width).toBeLessThanOrEqual(263);
      expect(c.height / 24).toBeLessThanOrEqual(MAX_ROWS);
    }
  });

  it('shows every person on some sheet', () => {
    const shown = new Set(charts.flatMap(c => c.boxes.map(b => b.no)));
    for (const e of plan.entries) expect(shown.has(e.no)).toBe(true);
  });

  it('goes in bands of generations, each continuing the bottom row of the band above', () => {
    expect(pages[0].firstGen).toBe(1);
    pages.forEach((p, i) => {
      if (p.firstGen === 1) return;
      expect(p.firstGen - 1).toBe((MAX_ROWS - 1) * Math.round((p.firstGen - 1) / (MAX_ROWS - 1)));
      for (const t of p.trees) {
        const top = t.origin ?? t;
        expect(top.gen).toBe(p.firstGen);
        // Ця людина є в нижньому ряду якоїсь попередньої схеми.
        const earlier = charts.slice(0, i).some((c, j) => pages[j].firstGen + MAX_ROWS - 1 === p.firstGen
          && c.boxes.some(b => b.node === top));
        expect(earlier).toBe(true);
      }
    });
  });

  it('repeats the path from the top of the band over each part of a wide branch', () => {
    const first = pages.filter(p => p.firstGen === 1);
    expect(first.length).toBeGreaterThan(1);
    for (const p of pages.filter(p => p.firstGen === 1)) expect(pageChart(p, plan, big).boxes.some(b => b.no === 1)).toBe(true);
    expect(pages.length).toBeLessThan(15);
  });

  it('marks continuations in the printout', () => {
    const html = descendantsHtml(big, readExtras(text), root)!;
    expect(html).toContain('Схема 1 з ' + pages.length);
    expect(html).toMatch(/class="more"[^>]*>→ \d/);
    expect(html).toMatch(/class="more"[^>]*>← \d/);
    expect(html).toContain('(покоління I–VII)');
  });
});

describe('descendantsHtml', () => {
  it('prints list and chart', () => {
    const html = descendantsHtml(model, readExtras(GED), 'I1')!;
    expect(html).toContain('<h1>Нащадки: Андрій Ткачук *1861 – †1909</h1>');
    expect(html).toContain('<span class="no">4.</span><span></span>');
    expect(html).toContain('IV покоління');
    expect(html).toContain('@page { size: A4 landscape');
    expect(html).toContain('columns: 2');
    expect(html).not.toContain('Тарасович');
  });

  it('works on the demo family', () => {
    const ged = readFileSync(new URL('../../public/family-demo.ged', import.meta.url), 'utf8');
    const demo = gedcomToModel(ged);
    const oldest = demo.indis.find(i => !i.famc)!;
    const html = descendantsHtml(demo, readExtras(ged), oldest.id)!;
    expect(html).toContain('<svg');
  });
});
