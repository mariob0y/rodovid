import type { gedcomToModel } from 'topola/gedcom';

type Model = ReturnType<typeof gedcomToModel>;
type Fam = Model['fams'][number];

export interface Marriage {
  famId: string;
  /** Партнер; порожньо, якщо невідомий. */
  partnerId?: string;
  /** Номер шлюбу людини (порядок у FAMS) і скільки їх усього. */
  no: number; total: number;
  /** Лічити як шлюби; false – як сім'ї, бо не про кожну відомо, що це шлюб. */
  married: boolean;
  marriage?: Fam['marriage'];
  children: string[];
}
export interface Relatives {
  father?: string; mother?: string;
  marriages: Marriage[];
  /** half: спільний лише батько або лише мати. */
  siblings: { id: string; half?: 'father' | 'mother' }[];
}

/** Партнер невідомий і запису про шлюб немає: чи був шлюб, дані не кажуть. */
const marriageUnknown = (f: Fam) => !(f.husb && f.wife) && !f.marriage;

/** Чи можна рахувати сім'ї людини як шлюби. Ні, якщо хоч про одну не відомо, чи був шлюб (наприклад, діти поза шлюбом). */
export const areMarriages = (fams: Fam[]) => !fams.some(marriageUnknown);

/** Найближчі родичі людини з даних, без жодних здогадів. */
export function relativesOf(model: Model, id: string): Relatives {
  const indi = new Map(model.indis.map(i => [i.id, i]));
  const fam = new Map(model.fams.map(f => [f.id, f]));
  const me = indi.get(id);
  const fams = (pid?: string) => (pid ? indi.get(pid)?.fams ?? [] : []).flatMap(f => fam.get(f) ?? []);
  const parents = me?.famc ? fam.get(me.famc) : undefined;

  const own = fams(id);
  const married = areMarriages(own);
  const marriages = own.map((f, i) => ({
    famId: f.id, partnerId: f.husb === id ? f.wife : f.husb, no: i + 1, total: own.length, married,
    marriage: f.marriage, children: f.children ?? [],
  }));

  const siblings: Relatives['siblings'] = [];
  const seen = new Set([id]);
  const add = (ids: string[] | undefined, half?: 'father' | 'mother') => {
    for (const s of ids ?? []) if (!seen.has(s)) { seen.add(s); siblings.push(half ? { id: s, half } : { id: s }); }
  };
  add(parents?.children);
  for (const f of fams(parents?.husb)) if (f.id !== parents?.id) add(f.children, 'father');
  for (const f of fams(parents?.wife)) if (f.id !== parents?.id) add(f.children, 'mother');

  return { father: parents?.husb, mother: parents?.wife, marriages, siblings };
}

export interface HiddenRelatives {
  parents: string[];
  siblings: string[];
  partners: string[];
  children: string[];
}

/** Найближчі родичі людини, яких немає серед shown (наприклад, на поточній схемі). */
export function hiddenRelatives(model: Model, id: string, shown: Set<string>): HiddenRelatives {
  const r = relativesOf(model, id);
  const seen = new Set<string>([id]);
  const pick = (ids: (string | undefined)[]) =>
    ids.filter((x): x is string => !!x && !shown.has(x) && !seen.has(x) && !!seen.add(x));
  return {
    parents: pick([r.father, r.mother]),
    siblings: pick(r.siblings.map(s => s.id)),
    partners: pick(r.marriages.map(m => m.partnerId)),
    children: pick(r.marriages.flatMap(m => m.children)),
  };
}

/** Скільки всього прихованих родичів. */
export const hiddenCount = (h: HiddenRelatives) => h.parents.length + h.siblings.length + h.partners.length + h.children.length;

const HIDDEN_WORDS = {
  uk: { parents: 'батьки', siblings: 'брати й сестри', partners: 'чоловік або дружина', children: 'діти' },
  en: { parents: 'parents', siblings: 'brothers and sisters', partners: 'husband or wife', children: 'children' },
};

/** «батьки: 2, діти: 3» – для підказки на картці й у панелі. */
export function describeHidden(h: HiddenRelatives, lang: 'uk' | 'en' = 'uk'): string {
  const words = HIDDEN_WORDS[lang];
  return (['parents', 'siblings', 'partners', 'children'] as const)
    .filter(k => h[k].length).map(k => `${words[k]}: ${h[k].length}`).join(', ');
}
