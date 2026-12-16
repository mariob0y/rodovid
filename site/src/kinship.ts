// «Ким доводиться»: назва зв'язку другої людини (B) для першої (A).
//
// Кровний зв'язок: шукаємо найближчих спільних предків. a – поколінь від A до предка,
// b – від B. Назва залежить від a, b і статі B (таблиця в PLAN.md, етап 2).
// Слова: брат батька – стрий, брат матері – вуйко, їхні дружини – стрийна й вуйна; бабця, шваґро, шваґерка
// (так вирішила родина), племінник.
// Якщо крові немає – через один шлюб (свояки), а якщо й так ні – лише ланцюжок.
// Сім'я, де записано лише дітей, означає братів і сестер із невідомими батьками: такі
// невідомі батьки рахуються спільним предком без імені (UNKNOWN + id сім'ї).
import type { gedcomToModel } from 'topola/gedcom';

type Model = ReturnType<typeof gedcomToModel>;
const UNKNOWN = 'unknown-parents:';
type Sex = 'M' | 'F' | undefined;

export type Step = 'self' | 'parent' | 'child' | 'spouse' | 'sibling';
export interface Kinship {
  kind: 'blood' | 'spouse' | 'in-law' | 'chain' | 'none';
  /** Ким B доводиться A, наприклад «двоюрідний дід». */
  name: string;
  /**
   * Для складених назв – дві частини, між якими стає «його/її»:
   * ['дід', 'дружини'] → «дід його дружини». Для простих – немає.
   */
  parts?: [string, string];
  /** Спільний лише один із пари предків (брат по батькові, двоюрідний через одного діда…). */
  half?: boolean;
  /** Уточнення: «спільний лише один предок», «Віра Гайова: удочерена». */
  notes: string[];
  /** Від A до B; step – ким кожна людина є для попередньої. */
  chain: { id: string; step: Step }[];
  /** Найближчі спільні предки (для кровного зв'язку). */
  common?: string[];
  a?: number; b?: number;
}
export interface KinshipOptions {
  /** Тип зв'язку дитини з батьками (adopted, foster…) – з gedcomExtras. */
  pedigree?: (childId: string, famId: string) => string | undefined;
  /** Мова назв; усталено українська. */
  lang?: 'uk' | 'en';
}

// ---------- слова ----------

const DEGREE = ['', '', 'двоюрідн', 'троюрідн', 'чотириюрідн', "п'ятиюрідн", 'шестиюрідн', 'семиюрідн',
  'восьмиюрідн', "дев'ятиюрідн", 'десятиюрідн'];

/** Слово в називному й родовому відмінку. */
interface Word { nom: string; gen: string }
const w = (nom: string, gen: string): Word => ({ nom, gen });
/** Чоловіча, жіноча форма; для невідомої статі – обидві через «чи». */
const bySex = (sex: Sex, m: Word, f: Word): Word =>
  sex === 'M' ? m : sex === 'F' ? f : w(`${m.nom} чи ${f.nom}`, `${m.gen} чи ${f.gen}`);
const withDegree = (d: number, sex: Sex, noun: Word): Word => {
  if (d <= 1) return noun;
  const stem = DEGREE[d] ?? `${d}-юрідн`;
  const adj = bySex(sex, w(stem + 'ий', stem + 'ого'), w(stem + 'а', stem + 'ої'));
  return w(`${adj.nom} ${noun.nom}`, `${adj.gen} ${noun.gen}`);
};
const pra = (n: number) => 'пра'.repeat(Math.max(0, n));

const ancestorWord = (n: number, sex: Sex) => n === 1
  ? bySex(sex, w('батько', 'батька'), w('мати', 'матері'))
  : bySex(sex, w(pra(n - 2) + 'дід', pra(n - 2) + 'діда'), w(pra(n - 2) + 'бабця', pra(n - 2) + 'бабці'));
const descendantWord = (n: number, sex: Sex) => n === 1
  ? bySex(sex, w('син', 'сина'), w('донька', 'доньки'))
  : n === 2
    ? bySex(sex, w('онук', 'онука'), w('онука', 'онуки'))
    : bySex(sex, w(pra(n - 2) + 'внук', pra(n - 2) + 'внука'), w(pra(n - 2) + 'внучка', pra(n - 2) + 'внучки'));

/**
 * Назва кровного зв'язку. viaParent – стать того з батьків A, через кого йде зв'язок
 * (для стрия й вуйка); halfVia – стать спільного предка, якщо він лише один (для братів і сестер).
 */
export function bloodWord(a: number, b: number, sex: Sex, viaParent?: Sex, halfVia?: Sex): Word {
  if (b === 0) return ancestorWord(a, sex);
  if (a === 0) return descendantWord(b, sex);
  if (a === b) {
    const sib = bySex(sex, w('брат', 'брата'), w('сестра', 'сестри'));
    const half = a === 1 && halfVia ? (halfVia === 'M' ? ' по батькові' : halfVia === 'F' ? ' по матері' : '') : '';
    return a === 1 ? w(sib.nom + half, sib.gen + half) : withDegree(a, sex, sib);
  }
  if (a - b === 1) {
    const male = viaParent === 'M' ? w('стрий', 'стрия') : viaParent === 'F' ? w('вуйко', 'вуйка') : w('дядько', 'дядька');
    return withDegree(b, sex, bySex(sex, male, w('тітка', 'тітки')));
  }
  if (a > b) return withDegree(b + 1, sex, ancestorWord(a - b, sex));
  if (b - a === 1) return withDegree(a, sex, bySex(sex, w('племінник', 'племінника'), w('племінниця', 'племінниці')));
  return withDegree(a + 1, sex, descendantWord(b - a, sex));
}

// ---------- англійською ----------
// Прийнята в англомовній генеалогії система: дядьки й тітки з «great-», а для бокових
// ліній однакової глибини – cousins із номером і «removed» (різниця поколінь).

const ORDINAL = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const either = (sex: Sex, m: string, f: string) => (sex === 'M' ? m : sex === 'F' ? f : `${m} or ${f}`);
/** great-, great-great-, great-great-great-, далі «4× great-». */
const greats = (n: number) => (n <= 0 ? '' : n <= 3 ? 'great-'.repeat(n) : `${n}× great-`);
const withGreats = (n: number, sex: Sex, m: string, f: string) => either(sex, greats(n) + m, greats(n) + f);
const removed = (n: number) => (n === 1 ? ' once removed' : n === 2 ? ' twice removed' : n > 2 ? ` ${n} times removed` : '');

/** Назва кровного зв'язку англійською; аргументи – як у bloodWord, half – спільний лише один предок. */
export function bloodWordEn(a: number, b: number, sex: Sex, viaParent?: Sex, half = false, halfVia?: Sex): string {
  if (b === 0) return a === 1 ? either(sex, 'father', 'mother') : withGreats(a - 2, sex, 'grandfather', 'grandmother');
  if (a === 0) return b === 1 ? either(sex, 'son', 'daughter') : withGreats(b - 2, sex, 'grandson', 'granddaughter');
  if (a === 1 && b === 1) {
    const side = !half ? '' : halfVia === 'M' ? 'paternal half-' : halfVia === 'F' ? 'maternal half-' : 'half-';
    return either(sex, side + 'brother', side + 'sister');
  }
  if (b === 1) {
    const uncle = a === 2 && viaParent === 'M' ? 'paternal uncle' : a === 2 && viaParent === 'F' ? 'maternal uncle' : 'uncle';
    return a === 2 ? either(sex, uncle, 'aunt') : withGreats(a - 2, sex, 'uncle', 'aunt');
  }
  if (a === 1) return withGreats(b - 2, sex, 'nephew', 'niece');
  const d = Math.min(a, b) - 1;
  return `${ORDINAL[d] ?? `${d}th`} cousin${removed(Math.abs(a - b))}`;
}

// ---------- граф ----------

export function kinship(model: Model, aId: string, bId: string, options: KinshipOptions = {}): Kinship[] {
  const indi = new Map(model.indis.map(i => [i.id, i]));
  const fam = new Map(model.fams.map(f => [f.id, f]));
  const sexOf = (id?: string): Sex => { const s = id && indi.get(id)?.sex; return s === 'M' || s === 'F' ? s : undefined; };
  const nameOf = (id: string) => { const i = indi.get(id); return [i?.firstName, i?.lastName].filter(Boolean).join(' ') || id; };
  const parentsOf = (id: string) => {
    const f = fam.get(indi.get(id)?.famc ?? '');
    if (!f) return [];
    const known = [f.husb, f.wife].filter((p): p is string => !!p);
    return known.length ? known : [UNKNOWN + f.id];
  };
  /** Брати й сестри через сім'ю без відомих батьків (для ланцюжка). */
  const unknownSiblingsOf = (id: string) => {
    const f = fam.get(indi.get(id)?.famc ?? '');
    return f && !f.husb && !f.wife ? (f.children ?? []).filter(c => c !== id) : [];
  };
  const famsOf = (id: string) => (indi.get(id)?.fams ?? []).flatMap(f => fam.get(f) ?? []);
  const spousesOf = (id: string) => famsOf(id).flatMap(f => (f.husb === id ? f.wife : f.husb) ?? []);
  const childrenOf = (id: string) => famsOf(id).flatMap(f => f.children ?? []);

  const en = options.lang === 'en';
  /** Слово без відмінків (англійською родовий збігається з називним). */
  const plain = (s: string): Word => w(s, s);
  const enOr = (sex: Sex, uk: [Word, Word], enM: string, enF: string) => (en ? plain(either(sex, enM, enF)) : bySex(sex, ...uk));

  if (!indi.has(aId) || !indi.has(bId)) return [];
  if (aId === bId) return [{ kind: 'blood', name: en ? 'the same person' : 'та сама людина', notes: [], chain: [{ id: aId, step: 'self' }], a: 0, b: 0 }];

  /** Предки з відстанню й шляхом [людина, …, предок]; сама людина – на відстані 0. */
  const up = (id: string) => {
    const seen = new Map<string, string[]>([[id, [id]]]);
    for (let queue = [id]; queue.length;) {
      const next: string[] = [];
      for (const p of queue) for (const q of parentsOf(p)) {
        if (seen.has(q)) continue;
        seen.set(q, [...seen.get(p)!, q]);
        next.push(q);
      }
      queue = next;
    }
    return seen;
  };

  const adoptionNotes = (chain: Kinship['chain']) => {
    const notes: string[] = [];
    for (let k = 1; k < chain.length; k++) {
      const [x, y] = [chain[k - 1], chain[k]];
      const child = y.step === 'parent' ? x.id : y.step === 'child' ? y.id : undefined;
      const famc = child && indi.get(child)?.famc;
      const kind = child && famc ? options.pedigree?.(child, famc) : undefined;
      if (!child || !kind) continue;
      const word = en ? (kind === 'adopted' ? 'adopted' : kind === 'foster' ? 'foster child' : kind)
        : kind === 'adopted' ? (sexOf(child) === 'F' ? 'удочерена' : sexOf(child) === 'M' ? 'усиновлений' : 'усиновлена дитина')
        : kind === 'foster' ? 'прийомна дитина' : kind;
      const note = `${nameOf(child)}: ${word}`;
      if (!notes.includes(note)) notes.push(note);
    }
    return notes;
  };

  /** Кровні зв'язки A → B: по одному на кожну групу найближчих спільних предків. */
  const blood = (from: string, to: string): (Kinship & { word: Word })[] => {
    const ua = up(from), ub = up(to);
    const common = [...ua.keys()].filter(x => ub.has(x));
    // Найближчі: ті, що не є предками іншого спільного предка.
    const higher = new Set(common.flatMap(y => [...up(y).keys()].filter(x => x !== y)));
    const lowest = common.filter(x => !higher.has(x));

    const groups = new Map<string, string[]>();
    for (const x of lowest) {
      const pa = ua.get(x)!, pb = ub.get(x)!;
      const famA = pa.length > 1 ? indi.get(pa[pa.length - 2])?.famc : 'self';
      const famB = pb.length > 1 ? indi.get(pb[pb.length - 2])?.famc : 'self';
      const key = [famA, famB, pa.length, pb.length].join('|');
      groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    return [...groups.values()].map(ancestors => {
      const x = ancestors[0], pa = ua.get(x)!, pb = ub.get(x)!;
      const a = pa.length - 1, b = pb.length - 1;
      const famA = a ? indi.get(pa[a - 1])?.famc : undefined, famB = b ? indi.get(pb[b - 1])?.famc : undefined;
      const half = a > 0 && b > 0 && famA !== famB;
      const word = en
        ? plain(bloodWordEn(a, b, sexOf(to), sexOf(pa[1]), half, half ? sexOf(x) : undefined))
        : bloodWord(a, b, sexOf(to), sexOf(pa[1]), half ? sexOf(x) : undefined);
      const unknown = x.startsWith(UNKNOWN);
      // Невідомих батьків у ланцюжку не показуємо: крок між їхніми дітьми – «брат/сестра».
      const chain: Kinship['chain'] = unknown
        ? [
            ...pa.slice(0, -1).map((id, k) => ({ id, step: (k ? 'parent' : 'self') as Step })),
            ...pb.slice(0, -1).reverse().map((id, k) => ({ id, step: (k ? 'child' : 'sibling') as Step })),
          ]
        : [
            ...pa.map((id, k) => ({ id, step: (k ? 'parent' : 'self') as Step })),
            ...pb.slice(0, -1).reverse().map(id => ({ id, step: 'child' as Step })),
          ];
      const notes = adoptionNotes(chain);
      if (unknown) notes.unshift(en
        ? `${nameOf(pa[a - 1])} and ${nameOf(pb[b - 1])} are recorded as children of one family; their parents are unknown.`
        : `${nameOf(pa[a - 1])} і ${nameOf(pb[b - 1])} записані дітьми однієї сім'ї; їхні батьки невідомі.`);
      return { kind: 'blood' as const, name: word.nom, word, notes, chain, common: unknown ? [] : ancestors, a, b, half };
    }).sort((p, q) => p.a! + p.b! - (q.a! + q.b!));
  };

  // word (з родовим відмінком) потрібне лише всередині, назовні віддаємо Kinship.
  const results: Kinship[] = blood(aId, bId).map(k => { const { word, ...rest } = k; void word; return rest; });

  // Подружжя (може бути водночас і кровним зв'язком – тоді показуємо обидва).
  if (spousesOf(aId).includes(bId)) {
    results.push({
      kind: 'spouse', name: enOr(sexOf(bId), [w('чоловік', ''), w('дружина', '')], 'husband', 'wife').nom,
      notes: [], chain: [{ id: aId, step: 'self' }, { id: bId, step: 'spouse' }],
    });
  }
  if (results.length) return results;

  // Свояки через один шлюб.
  const inLaw: Kinship[] = [];
  // B – кровний родич подружжя S людини A.
  for (const s of spousesOf(aId)) {
    for (const k of blood(s, bId)) {
      const sSex = sexOf(s), bSex = sexOf(bId), husband = sSex === 'M';
      let parts: [string, string] | undefined = [k.word.nom, en
        ? either(sSex, 'husband', 'wife')
        : husband ? 'чоловіка' : sSex === 'F' ? 'дружини' : 'чоловіка чи дружини'];
      let name = en ? `${parts[1]}'s ${parts[0]}` : parts.join(' ');
      if (k.a === 1 && k.b === 0 && sSex) {
        name = enOr(bSex, [w(husband ? 'свекор' : 'тесть', ''), w(husband ? 'свекруха' : 'теща', '')], 'father-in-law', 'mother-in-law').nom;
        parts = undefined;
      }
      if (k.a === 1 && k.b === 1 && sSex) {
        name = enOr(bSex, [w('шваґро', ''), w('шваґерка', '')], 'brother-in-law', 'sister-in-law').nom;
        parts = undefined;
      }
      inLaw.push({
        kind: 'in-law', name, parts, notes: k.notes, a: k.a, b: k.b,
        chain: [{ id: aId, step: 'self' }, { id: s, step: 'spouse' }, ...k.chain.slice(1)],
      });
    }
  }
  // B – подружжя кровного родича R людини A.
  for (const r of spousesOf(bId)) {
    for (const k of blood(aId, r)) {
      const bSex = sexOf(bId);
      const spouse = enOr(bSex, [w('чоловік', ''), w('дружина', '')], 'husband', 'wife').nom;
      let parts: [string, string] | undefined = [spouse, k.word.gen];
      let name = en ? `${parts[1]}'s ${parts[0]}` : parts.join(' ');
      if (k.a === 0 && k.b === 1) { name = enOr(bSex, [w('зять', ''), w('невістка', '')], 'son-in-law', 'daughter-in-law').nom; parts = undefined; }
      if (k.a === 1 && k.b === 1) { name = enOr(bSex, [w('шваґро', ''), w('шваґерка', '')], 'brother-in-law', 'sister-in-law').nom; parts = undefined; }
      // Дружина стрия – стрийна, дружина вуйка – вуйна (так у родині).
      if (!en && k.a === 2 && k.b === 1 && bSex === 'F' && (k.name === 'стрий' || k.name === 'вуйко')) {
        name = k.name === 'стрий' ? 'стрийна' : 'вуйна'; parts = undefined;
      }
      if (k.a === 1 && k.b === 0) { name = enOr(bSex, [w('вітчим', ''), w('мачуха', '')], 'stepfather', 'stepmother').nom; parts = undefined; }
      inLaw.push({ kind: 'in-law', name, parts, notes: k.notes, a: k.a, b: k.b, chain: [...k.chain, { id: bId, step: 'spouse' }] });
    }
  }
  if (inLaw.length) {
    const best = Math.min(...inLaw.map(k => k.a! + k.b!));
    return inLaw.filter(k => k.a! + k.b! === best);
  }

  // Далі – лише найкоротший ланцюжок через батьків, дітей і шлюби.
  const prev = new Map<string, { from: string; step: Step }>([[aId, { from: '', step: 'self' }]]);
  for (let queue = [aId]; queue.length && !prev.has(bId);) {
    const next: string[] = [];
    for (const p of queue) {
      const edges: [string, Step][] = [
        ...parentsOf(p).filter(q => !q.startsWith(UNKNOWN)).map(q => [q, 'parent'] as [string, Step]),
        ...childrenOf(p).map(q => [q, 'child'] as [string, Step]),
        ...spousesOf(p).map(q => [q, 'spouse'] as [string, Step]),
        ...unknownSiblingsOf(p).map(q => [q, 'sibling'] as [string, Step]),
      ];
      for (const [q, step] of edges) if (!prev.has(q)) { prev.set(q, { from: p, step }); next.push(q); }
    }
    queue = next;
  }
  if (!prev.has(bId)) return [{ kind: 'none', name: en ? 'no connection found in the data' : "зв'язку в даних не знайдено", notes: [], chain: [] }];
  const chain: Kinship['chain'] = [];
  for (let id = bId; id; id = prev.get(id)!.from) chain.unshift({ id, step: prev.get(id)!.step });
  return [{ kind: 'chain', name: en ? 'no blood relation' : 'кровного зв\'язку немає', notes: adoptionNotes(chain), chain }];
}
