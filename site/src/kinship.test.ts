import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { readExtras } from './gedcomExtras';
import { bloodWord, bloodWordEn, kinship } from './kinship';

const text = readFileSync('public/family-demo.ged', 'utf8');
const demo = gedcomToModel(text);
const extras = readExtras(text);
const pedigree = (child: string, fam: string) => extras.get(child)?.pedigree[fam];
const kin = (a: string, b: string) => kinship(demo, a, b, { pedigree });
const names = (a: string, b: string) => kin(a, b).map(k => k.name);

describe('kinship: контрольні приклади з PLAN.md (етап 2)', () => {
  it.each([
    ['I23', 'I7', 4, 1, 'двоюрідний прадід'],
    ['I7', 'I23', 1, 4, 'двоюрідний правнук'],
    ['I7', 'I14', 2, 2, 'двоюрідний брат'],
    ['I7', 'I11', 2, 1, 'стрий'], // брат батька; у плані було «дядько»
    ['I7', 'I24', 2, 3, 'двоюрідний племінник'],
    ['I19', 'I14', 3, 2, 'двоюрідний вуйко'], // через матір Ганну; у плані було «двоюрідний дядько»
    ['I23', 'I24', 5, 3, 'чотириюрідний дід'],
    ['I23', 'I26', 5, 5, "п'ятиюрідний брат"],
    ['I14', 'I15', 1, 1, 'сестра по батькові'],
  ])('%s → %s: a=%i, b=%i, «%s»', (from, to, a, b, name) => {
    const [k] = kin(from as string, to as string);
    expect([k.kind, k.a, k.b, k.name]).toEqual(['blood', a, b, name]);
    expect(k.chain[0].id).toBe(from);
    expect(k.chain.at(-1)!.id).toBe(to);
  });

  it('Леся → Віра: сестра, удочерена', () => {
    const [k] = kin('I21', 'I27');
    expect(k.name).toBe('сестра');
    expect(k.notes).toContain('Віра Гайова: удочерена');
  });
  it('Тарас → Софія: дружина двоюрідного прадіда', () => {
    const [k] = kin('I23', 'I8');
    expect(k.name).toBe('дружина двоюрідного прадіда');
    expect(k.parts).toEqual(['дружина', 'двоюрідного прадіда']); // «дружина його двоюрідного прадіда»
  });
  it('Юрій → Катерина: кровного зв\'язку немає, але є ланцюжок через шлюб', () => {
    const [k] = kin('I14', 'I18');
    expect(k.kind).toBe('chain');
    expect(k.chain[0].id).toBe('I14');
    expect(k.chain.at(-1)!.id).toBe('I18');
    expect(k.chain.some(s => s.step === 'spouse')).toBe(true);
  });
});

describe('kinship: інші випадки', () => {
  it('рідні брат і сестра мають двох спільних предків і одну відповідь', () => {
    const k = kin('I7', 'I9');
    expect(k).toHaveLength(1);
    expect(k[0].name).toBe('сестра');
    expect(k[0].common?.sort()).toEqual(['I5', 'I6']);
    expect(k[0].half).toBe(false);
    expect(kin('I14', 'I15')[0].half).toBe(true);
  });
  it('пряма лінія: прабабця, син, батько', () => {
    expect(names('I23', 'I9')).toEqual(['прабабця']);
    expect(names('I5', 'I7')).toEqual(['син']);
    expect(names('I5', 'I9')).toEqual(['донька']);
    expect(names('I7', 'I5')).toEqual(['батько']);
  });
  it('свояки через один шлюб', () => {
    expect(names('I8', 'I9')).toEqual(['шваґерка']); // сестра чоловіка
    expect(names('I9', 'I8')).toEqual(['шваґерка']); // дружина брата
    expect(names('I7', 'I10')).toEqual(['шваґро']); // чоловік сестри
    expect(names('I10', 'I7')).toEqual(['шваґро']); // брат дружини
    expect(names('I10', 'I5')).toEqual(['тесть']);
    expect(names('I10', 'I6')).toEqual(['теща']);
    expect(names('I8', 'I5')).toEqual(['свекор']);
    expect(names('I8', 'I6')).toEqual(['свекруха']);
    expect(names('I14', 'I13')).toEqual(['мачуха']); // друга дружина батька
    expect(names('I7', 'I12')).toEqual(['стрийна']); // дружина стрия
    expect(kin('I8', 'I9')[0].parts).toBeUndefined();
  });
  it('подружжя', () => {
    expect(names('I7', 'I8')).toEqual(['дружина']);
    expect(names('I8', 'I7')).toEqual(['чоловік']);
  });
  it('та сама людина й невідомі id', () => {
    expect(names('I7', 'I7')).toEqual(['та сама людина']);
    expect(kin('I7', 'NOPE')).toEqual([]);
  });
});

describe('bloodWord', () => {
  it('ступені й родовий відмінок', () => {
    expect(bloodWord(3, 3, 'F')).toEqual({ nom: 'троюрідна сестра', gen: 'троюрідної сестри' });
    expect(bloodWord(6, 1, 'M')).toEqual({ nom: 'двоюрідний прапрапрадід', gen: 'двоюрідного прапрапрадіда' });
    expect(bloodWord(0, 3, 'F').nom).toBe('правнучка');
    expect(bloodWord(2, 1, 'M', 'F').nom).toBe('вуйко');
    expect(bloodWord(2, 1, 'F', 'M').nom).toBe('тітка');
    expect(bloodWord(1, 1, undefined).nom).toBe('брат чи сестра');
  });
});

describe('kinship: брати й сестри з невідомими батьками', () => {
  // Сім'я @U@ лише з дітьми: Петро й Ганна, їхні батьки невідомі.
  // Петро + Олена → Іван; Іван + Ліда → Юрко; Ганна + Степан → Марта.
  const ged = `0 HEAD
0 @P@ INDI
1 NAME Петро /Вигаданий/
1 SEX M
1 FAMC @U@
1 FAMS @F1@
0 @G@ INDI
1 NAME Ганна /Вигадана/
1 SEX F
1 FAMC @U@
1 FAMS @F2@
0 @O@ INDI
1 NAME Олена /Вигадана/
1 SEX F
1 FAMS @F1@
0 @S@ INDI
1 NAME Степан /Інший/
1 SEX M
1 FAMS @F2@
0 @I@ INDI
1 NAME Іван /Вигаданий/
1 SEX M
1 FAMC @F1@
1 FAMS @F3@
0 @L@ INDI
1 NAME Ліда /Вигадана/
1 SEX F
1 FAMS @F3@
0 @Y@ INDI
1 NAME Юрко /Вигаданий/
1 SEX M
1 FAMC @F3@
0 @M@ INDI
1 NAME Марта /Інша/
1 SEX F
1 FAMC @F2@
0 @U@ FAM
1 CHIL @P@
1 CHIL @G@
0 @F1@ FAM
1 HUSB @P@
1 WIFE @O@
1 CHIL @I@
0 @F2@ FAM
1 HUSB @S@
1 WIFE @G@
1 CHIL @M@
0 @F3@ FAM
1 HUSB @I@
1 WIFE @L@
1 CHIL @Y@
0 TRLR`;
  const m = gedcomToModel(ged);
  const k = (a: string, b: string) => kinship(m, a, b);

  it('діти однієї сім\'ї – брат і сестра, хоч батьки невідомі', () => {
    const [r] = k('P', 'G');
    expect(r.name).toBe('сестра');
    expect(r.half).toBe(false);
    expect(r.common).toEqual([]);
    expect(r.chain).toEqual([{ id: 'P', step: 'self' }, { id: 'G', step: 'sibling' }]);
    expect(r.notes[0]).toMatch(/батьки невідомі/);
  });

  it('далі рахує як звичайно: тітка, племінник, двоюрідні', () => {
    expect(k('I', 'G').map(r => r.name)).toEqual(['тітка']);
    expect(k('I', 'G')[0].chain.map(s => s.step)).toEqual(['self', 'parent', 'sibling']);
    expect(k('G', 'I').map(r => r.name)).toEqual(['племінник']);
    expect(k('I', 'M').map(r => r.name)).toEqual(['двоюрідна сестра']);
    expect(k('Y', 'G').map(r => r.name)).toEqual(['двоюрідна бабця']);
    expect(k('O', 'G').map(r => r.name)).toEqual(['шваґерка']);
  });

  it('ланцюжок без крові проходить через брата й сестру', () => {
    const [r] = k('O', 'S');
    expect(r.kind).toBe('chain');
    expect(r.chain.map(s => s.id)).toEqual(['O', 'P', 'G', 'S']);
    expect(r.chain.map(s => s.step)).toEqual(['self', 'spouse', 'sibling', 'spouse']);
  });
});

describe('kinship англійською', () => {
  const en = (a: string, b: string) => kinship(demo, a, b, { pedigree, lang: 'en' });
  it.each([
    ['I23', 'I7', 'great-great-uncle'], // двоюрідний прадід: брат прадіда
    ['I7', 'I23', 'great-great-nephew'],
    ['I7', 'I14', 'first cousin'],
    ['I7', 'I11', 'paternal uncle'], // стрий
    ['I7', 'I24', 'first cousin once removed'],
    ['I19', 'I14', 'first cousin once removed'],
    ['I23', 'I24', 'second cousin twice removed'],
    ['I23', 'I26', 'fourth cousin'],
    ['I14', 'I15', 'paternal half-sister'],
  ])('%s → %s: «%s»', (from, to, name) => expect(en(from, to)[0].name).toBe(name));
  it('ті самі ланцюжки й відстані, що й українською', () => {
    for (const [a, b] of [['I23', 'I7'], ['I14', 'I18'], ['I23', 'I8']]) {
      const [u, e] = [kin(a, b)[0], en(a, b)[0]];
      expect([e.kind, e.a, e.b, e.chain]).toEqual([u.kind, u.a, u.b, u.chain]);
    }
  });
  it('складені назви: частини ті самі, назва – з присвійним', () => {
    const [k] = en('I23', 'I8');
    expect(k.parts).toEqual(['wife', 'great-great-uncle']);
    expect(k.name).toBe("great-great-uncle's wife");
  });
  it('усиновлення в примітці', () => expect(en('I21', 'I27')[0].notes).toContain('Віра Гайова: adopted'));
});

describe('bloodWordEn', () => {
  it.each([
    [1, 0, 'M', 'father'], [2, 0, 'F', 'grandmother'], [3, 0, 'M', 'great-grandfather'],
    [5, 0, 'M', 'great-great-great-grandfather'], [6, 0, 'F', '4× great-grandmother'],
    [0, 1, 'F', 'daughter'], [0, 2, 'M', 'grandson'], [0, 4, undefined, 'great-great-grandson or great-great-granddaughter'],
    [1, 1, 'M', 'brother'], [2, 1, 'F', 'aunt'], [2, 1, 'M', 'uncle'], [4, 1, 'M', 'great-great-uncle'],
    [1, 2, 'F', 'niece'], [1, 3, 'M', 'great-nephew'],
    [2, 2, 'F', 'first cousin'], [3, 3, 'M', 'second cousin'], [3, 2, 'M', 'first cousin once removed'],
    [2, 5, 'M', 'first cousin 3 times removed'],
  ] as const)('a=%i, b=%i, %s → %s', (a, b, sex, name) => expect(bloodWordEn(a, b, sex)).toBe(name));
});

describe('свояки: шваґерка, вуйна', () => {
  // Вигадана родина: Степан і Ольга – батьки Петра й Галини; Галина заміжня за Іваном,
  // у них донька Леся; Петро одружений з Марією. Сестра Марії – Ірина.
  const ged = `0 HEAD
0 @S@ INDI
1 NAME Степан /Вигаданий/
1 SEX M
1 FAMS @F1@
0 @O@ INDI
1 NAME Ольга /Вигадана/
1 SEX F
1 FAMS @F1@
0 @P@ INDI
1 NAME Петро /Вигаданий/
1 SEX M
1 FAMC @F1@
1 FAMS @F2@
0 @G@ INDI
1 NAME Галина /Вигадана/
1 SEX F
1 FAMC @F1@
1 FAMS @F3@
0 @N@ INDI
1 NAME Назар /Вигаданий/
1 SEX M
1 FAMC @F1@
0 @I@ INDI
1 NAME Іван /Інший/
1 SEX M
1 FAMS @F3@
0 @L@ INDI
1 NAME Леся /Інша/
1 SEX F
1 FAMC @F3@
0 @M@ INDI
1 NAME Марія /Третя/
1 SEX F
1 FAMC @F4@
1 FAMS @F2@
0 @R@ INDI
1 NAME Ірина /Третя/
1 SEX F
1 FAMC @F4@
0 @F1@ FAM
1 HUSB @S@
1 WIFE @O@
1 CHIL @P@
1 CHIL @G@
1 CHIL @N@
0 @F2@ FAM
1 HUSB @P@
1 WIFE @M@
0 @F3@ FAM
1 HUSB @I@
1 WIFE @G@
1 CHIL @L@
0 @F4@ FAM
1 CHIL @M@
1 CHIL @R@
0 TRLR`;
  const m = gedcomToModel(ged);
  const name = (a: string, b: string) => kinship(m, a, b)[0].name;
  it('сестра дружини – шваґерка', () => expect(name('P', 'R')).toBe('шваґерка'));
  it('чоловік сестри – шваґро, дружина брата – шваґерка', () => {
    expect(name('P', 'I')).toBe('шваґро');
    expect(name('G', 'M')).toBe('шваґерка');
  });
  it('брат і сестра чоловіка – теж шваґро й шваґерка', () => {
    expect(name('M', 'N')).toBe('шваґро');
    expect(name('M', 'G')).toBe('шваґерка');
  });
  it('дружина вуйка – вуйна', () => expect(name('L', 'M')).toBe('вуйна'));
  it('англійською – як і було', () => {
    expect(kinship(m, 'P', 'R', { lang: 'en' })[0].name).toBe('sister-in-law');
    expect(kinship(m, 'L', 'M', { lang: 'en' })[0].name).toBe("maternal uncle's wife");
  });
});
