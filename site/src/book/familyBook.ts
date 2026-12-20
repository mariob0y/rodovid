import { gedcomToModel } from 'topola/gedcom';
import { MONTH_NAMES } from '../dateEdit';
import { formatDate, lifespan } from '../dates';
import { readExtras, type PersonExtras } from '../gedcomExtras';
import { noteText, readNoteNames } from '../noteRefs';
import { bySex } from '../personText';

/**
 * Родовід як книга для вичитки: на телефоні (PDF вузькими сторінками) і на папері (A4).
 *
 * Дерево ділимо на сім'ї з номерами: подружжя, під ним діти. Кожна людина розписана повністю
 * один раз – там, де вона чоловік чи дружина (або дитиною, якщо своєї сім'ї немає), а деінде
 * стоїть коротким рядком із номером сім'ї, де шукати. Номери йдуть гілками: діти після батьків.
 * Чиста функція: текст GEDCOM → HTML. Друкує в PDF scripts/book.mjs.
 */

type Model = ReturnType<typeof gedcomToModel>;
type Person = Model['indis'][number];
type Fam = Model['fams'][number];
type Event = Person['birth'];

export interface BookEntry {
  fam: Fam;
  no: number;
  /** Глибина в гілці: 0 – найстарша сім'я гілки. */
  depth: number;
  /** Номери сімей від початку гілки до батьківської. */
  path: number[];
}
export interface BookPlan {
  entries: BookEntry[];
  /** famId → номер сім'ї. */
  no: Map<string, number>;
  /** Люди без жодної сім'ї в родоводі. */
  loners: Person[];
  /** personId → номер сім'ї, де людина розписана повністю (0 – серед людей без сім'ї). */
  home: Map<string, number>;
}

/** Порядок сімей: гілка за гілкою, діти одразу після батьків. */
export function planBook(model: Model): BookPlan {
  const people = new Map(model.indis.map(i => [i.id, i]));
  const fams = new Map(model.fams.map(f => [f.id, f]));
  const famc = (pid?: string) => {
    const c = pid ? people.get(pid)?.famc : undefined;
    return c && fams.has(c) ? c : undefined;
  };
  /** Батьківська сім'я в гілці: чоловіка, а якщо його батьки невідомі – дружини. */
  const up = (f: Fam) => {
    const p = famc(f.husb) ?? famc(f.wife);
    return p === f.id ? undefined : p;
  };
  const childOf = (f: Fam, parent: string) => (famc(f.husb) === parent ? f.husb : f.wife) ?? '';
  const below = new Map<string, Fam[]>();
  for (const f of model.fams) {
    const p = up(f);
    if (p) below.set(p, [...below.get(p) ?? [], f]);
  }
  for (const [p, list] of below) {
    const parent = fams.get(p)!;
    const rank = (f: Fam) => {
      const child = childOf(f, p);
      const k = parent.children?.indexOf(child) ?? -1;
      return (k < 0 ? 999 : k) * 100 + Math.max(0, people.get(child)?.fams?.indexOf(f.id) ?? 0);
    };
    list.sort((a, b) => rank(a) - rank(b));
  }

  const rootOf = (id: string) => {
    const seen = new Set<string>();
    let f = fams.get(id)!;
    for (let p = up(f); p && !seen.has(p); p = up(f)) { seen.add(f.id); f = fams.get(p)!; }
    return f.id;
  };
  const size = (id: string, seen = new Set<string>()): number =>
    seen.has(id) ? 0 : (seen.add(id), 1 + (below.get(id) ?? []).reduce((s, f) => s + size(f.id, seen), 0));
  const year = (f: Fam) => Math.min(...[f.husb, f.wife].map(p => people.get(p ?? '')?.birth?.date?.year ?? Infinity));
  const roots = model.fams.filter(f => !up(f)).map(f => f.id)
    .sort((a, b) => size(b) - size(a) || year(fams.get(a)!) - year(fams.get(b)!));

  const entries: BookEntry[] = [];
  const no = new Map<string, number>();
  const listed = new Set<string>();
  const queue: string[] = [];
  const visit = (f: Fam, depth: number, path: number[]) => {
    if (no.has(f.id)) return;
    no.set(f.id, entries.length + 1);
    entries.push({ fam: f, no: entries.length + 1, depth, path });
    // Рідня дружини (чи чоловіка) з іншої гілки йде в книзі наступною – у тому порядку, як трапляється.
    for (const s of [f.husb, f.wife]) {
      const pf = famc(s);
      if (pf && !no.has(pf)) {
        const r = rootOf(pf);
        if (!listed.has(r)) { listed.add(r); queue.push(r); }
      }
    }
    for (const c of below.get(f.id) ?? []) visit(c, depth + 1, [...path, no.get(f.id)!]);
  };
  for (;;) {
    if (!queue.length) {
      const next = roots.find(r => !listed.has(r)) ?? model.fams.find(f => !no.has(f.id))?.id;
      if (!next) break;
      listed.add(next);
      queue.push(next);
    }
    visit(fams.get(queue.shift()!)!, 0, []);
  }

  const home = new Map<string, number>();
  const loners: Person[] = [];
  for (const p of model.indis) {
    const own = (p.fams ?? []).map(f => no.get(f)).filter((n): n is number => !!n);
    const parents = p.famc ? no.get(p.famc) : undefined;
    if (own.length) home.set(p.id, Math.min(...own));
    else if (parents) home.set(p.id, parents);
    else { home.set(p.id, 0); loners.push(p); }
  }
  return { entries, no, loners, home };
}

export interface BookOptions {
  format: 'phone' | 'print';
  /** Дата, станом на яку книга. */
  today: Date;
  /** Адреса фото для сторінки; немає – книга без фото. */
  photoSrc?: (file: string) => string | undefined;
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function familyBook(ged: string, options: BookOptions): string {
  const model = gedcomToModel(ged);
  const extras = readExtras(ged);
  const noteNames = readNoteNames(ged);
  const plan = planBook(model);
  const people = new Map(model.indis.map(i => [i.id, i]));
  const ext = (id: string): PersonExtras | undefined => extras.get(id);
  const person = (id?: string) => (id ? people.get(id) : undefined);
  const phone = options.format === 'phone';

  const famLink = (n: number) => `<a href="#f${n}">${n}</a>`;
  const sexClass = (p?: Person) => (p?.sex === 'M' ? 'm' : p?.sex === 'F' ? 'f' : 'u');
  const given = (p: Person) => (p.firstName ?? '').trim();
  const nameHtml = (p: Person) => {
    const g = given(p), s = (p.lastName ?? '').trim();
    if (!g && !s) return '<span class="unknown">Ім\'я невідоме</span>';
    return [g && esc(g), s && `<b>${esc(s)}</b>`].filter(Boolean).join(' ');
  };
  const shortName = (p?: Person) => (p ? [given(p).split(/\s+/)[0], p.lastName].filter(Boolean).join(' ') || 'Ім\'я невідоме' : '');
  const married = (p: Person) => (ext(p.id)?.marriedNames ?? []).filter(n => n !== p.lastName);
  const when = (e: Event) => [formatDate(e, true), e?.place].filter(Boolean).map(s => esc(s!)).join(', ');
  const unknown = '<span class="unknown">невідомо</span>';
  const pedigreeWord = (p: Person, famId: string) => {
    const kind = ext(p.id)?.pedigree[famId];
    if (!kind) return '';
    if (kind === 'adopted') return bySex(p.sex, 'усиновлений', 'удочерена', 'усиновлена дитина');
    if (kind === 'foster') return 'прийомна дитина';
    return esc(kind);
  };
  const photo = (p: Person) => {
    const file = p.images?.[0]?.url;
    const src = file && options.photoSrc?.(file);
    return src ? `<img class="photo" src="${esc(src)}" alt="">` : '';
  };

  /** Повна картка: ім'я, дати, місця, примітки, де батьки й інші шлюби. */
  const fullCard = (p: Person, role: string, here: number) => {
    const rows: [string, string][] = [];
    rows.push(['Народження', when(p.birth) || unknown]);
    if (p.death || ext(p.id)?.died) rows.push(['Смерть', when(p.death) || '<span class="unknown">дата невідома</span>']);
    const m = married(p);
    if (m.length) rows.push(['Прізвище після шлюбу', esc(m.join(', '))]);
    if (p.occupations?.length) rows.push(['Професія', esc(p.occupations.join(', '))]);
    const parents = p.famc ? plan.no.get(p.famc) : undefined;
    if (parents !== here) rows.push(['Батьки', parents ? `сім'я ${famLink(parents)}` : unknown]);
    const others = (p.fams ?? []).map(f => plan.no.get(f)).filter((n): n is number => !!n && n !== here);
    if (others.length) rows.push([others.length > 1 ? 'Інші шлюби' : 'Інший шлюб', `сім'я ${others.map(famLink).join(', ')}`]);
    const notes = [...p.notes ?? [], ...p.birth?.notes ?? [], ...p.death?.notes ?? []];
    return `<article class="person ${sexClass(p)}" id="p-${esc(p.id)}">
<div class="person-head">${photo(p)}<div><div class="role">${role}</div><div class="name">${nameHtml(p)}</div></div></div>
<dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
${notes.length ? `<div class="notes">${notes.map(n => `<p>${esc(noteText(n, noteNames))}</p>`).join('')}</div>` : ''}
</article>`;
  };
  /** Короткий рядок: людина розписана в іншій сім'ї. */
  const shortCard = (p: Person, role: string, where: string) => `<div class="person short ${sexClass(p)}">
<div class="role">${role}</div><div class="name">${nameHtml(p)}</div>
<div class="years">${esc(lifespan(p.birth, p.death))}</div><div class="go">${where}</div></div>`;

  const couple = (f: Fam) => [person(f.husb), person(f.wife)].filter((p): p is Person => !!p);
  const title = (f: Fam) => couple(f).map(shortName).map(esc).join(' і ') || 'Батьки невідомі';
  const famYear = (f: Fam) => formatDate(f.marriage);

  const familyHtml = ({ fam: f, no, path }: BookEntry) => {
    const spouses = couple(f).map(p => {
      const role = p.id === f.husb ? bySex(p.sex, 'Чоловік', 'Дружина', 'Чоловік') : bySex(p.sex, 'Чоловік', 'Дружина', 'Дружина');
      return plan.home.get(p.id) === no ? fullCard(p, role, no)
        : shortCard(p, role, `докладно – <a href="#p-${esc(p.id)}">сім'я ${plan.home.get(p.id)}</a>`);
    });
    if (!f.husb) spouses.unshift('<div class="person short u"><div class="role">Чоловік</div><div class="name unknown">невідомий</div></div>');
    if (!f.wife) spouses.push('<div class="person short u"><div class="role">Дружина</div><div class="name unknown">невідома</div></div>');
    const marriage = when(f.marriage);
    const kids = (f.children ?? []).map(person).filter((p): p is Person => !!p);
    const items = kids.map((c, k) => {
      const mark = pedigreeWord(c, f.id);
      const role = `${k + 1}. ${bySex(c.sex, 'Син', 'Донька', 'Дитина')}${mark ? ` (${mark})` : ''}`;
      const own = plan.home.get(c.id)!;
      if (own === no) return `<li>${fullCard(c, role, no)}</li>`;
      const nos = (c.fams ?? []).map(x => plan.no.get(x)).filter((n): n is number => !!n);
      return `<li>${shortCard(c, role, `<a href="#p-${esc(c.id)}">${nos.length > 1 ? 'свої сім\'ї' : 'своя сім\'я'} ${nos.join(', ')}</a>`)}</li>`;
    });
    // Заголовок «Діти» не лишається сам унизу сторінки: він нерозривно з першою дитиною.
    const children = `<div class="children"><div class="keep"><div class="kids-title">Сім'я ${no} – діти: ${kids.length}</div><ol>${items[0]}</ol></div>`
      + (items.length > 1 ? `<ol>${items.slice(1).join('')}</ol>` : '') + '</div>';
    const crumbs = path.length ? `<p class="path">Гілка: ${path.map(famLink).join(' › ')} › ${no}</p>` : '';
    return `<section class="family" id="f${no}">
<div class="keep"><header class="fam-head"><div class="fam-no">Сім'я ${no}</div><h3>${title(f)}</h3>${crumbs}</header>
<div class="couple">${spouses[0]}${phone ? '' : spouses[1] ?? ''}</div></div>
${phone && spouses[1] ? `<div class="couple">${spouses[1]}</div>` : ''}
${marriage ? `<p class="marriage">Шлюб: ${marriage}</p>` : ''}
${(f.notes ?? []).map(n => `<p class="fam-note">${esc(noteText(n, noteNames))}</p>`).join('')}
${kids.length ? children : '<p class="no-children">Дітей у родоводі не записано.</p>'}
</section>`;
  };

  const outline = plan.entries.map(e => `<li class="d${Math.min(e.depth, 9)}${e.depth ? '' : ' root'}"><a href="#f${e.no}"><span class="no">${e.no}</span><span>${title(e.fam)}${famYear(e.fam) ? ` <span class="toc-year">${esc(famYear(e.fam))}</span>` : ''}</span></a></li>`).join('');

  // Покажчик: кожне прізвище людини (дівоче й після шлюбу) – окремий рядок.
  const collator = new Intl.Collator('uk');
  const index = model.indis.flatMap(p => {
    const names = [p.lastName ?? '', ...married(p)];
    return [...new Set(names)].map(s => ({ p, s, key: `${s || '￿'} ${given(p)}` }));
  }).sort((a, b) => collator.compare(a.key, b.key));
  let letter = '';
  const indexHtml = index.map(({ p, s }) => {
    const first = (s[0] ?? '?').toUpperCase();
    const head = first !== letter ? `<h3 class="letter">${esc((letter = first))}</h3>` : '';
    const other = s === p.lastName ? married(p) : [p.lastName ?? ''].filter(Boolean);
    const otherText = other.length ? ` <span class="ix-other">(${s === p.lastName ? 'після шлюбу' : 'дівоче'} ${esc(other.join(', '))})</span>` : '';
    const h = plan.home.get(p.id)!;
    const also = [p.famc, ...p.fams ?? []].map(f => (f ? plan.no.get(f) : undefined)).filter((n): n is number => !!n && n !== h);
    return `${head}<p class="ix"><a href="#p-${esc(p.id)}"><b>${esc(s || 'Прізвище невідоме')}</b> ${esc(given(p))}</a>${otherText}`
      + `<span class="ix-years">${esc(lifespan(p.birth, p.death))}</span>`
      + `<span class="ix-where"><a href="#p-${esc(p.id)}">${h ? `сім'я ${h}` : 'окремо'}</a>${also.length ? `, також ${also.map(famLink).join(', ')}` : ''}</span></p>`;
  }).join('');

  const d = options.today;
  const asOf = `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()} року`;
  const loners = plan.loners.length
    ? `<section class="family" id="f0"><header class="fam-head"><h3>Люди без відомої сім'ї</h3></header>${plan.loners.map(p => fullCard(p, '', -1)).join('')}</section>`
    : '';

  return `<!doctype html>
<html lang="uk"><head><meta charset="utf-8"><title>Родовід – для вичитки</title>
<style>${CSS}${phone ? PHONE_CSS : PRINT_CSS}</style></head>
<body class="${options.format}">
<section class="cover">
<h1>Родовід</h1>
<p class="sub">Для вичитки родиною</p>
<p class="stats">Станом на ${asOf}<br>${model.indis.length} ${plural(model.indis.length, 'людина', 'людини', 'людей')}, ${plan.entries.length} ${plural(plan.entries.length, 'сім\'я', 'сім\'ї', 'сімей')}</p>
<h2>Як читати</h2>
<p>Родовід поділено на <b>сім'ї</b>. Кожна має свій номер: спершу чоловік і дружина, під ними – їхні діти.</p>
<p>Біля людини написано, де шукати її рідню: <b>«Батьки: сім'я 5»</b> – батьки цієї людини в сім'ї 5. <b>«Своя сім'я 20»</b> – там її чоловік чи дружина й діти.</p>
<p>Сім'ї йдуть гілками: спершу батьки, за ними сім'ї їхніх дітей. Рядок <b>«Гілка: 1 › 4 › 12»</b> показує, від якої сім'ї ця гілка йде.</p>
${phone ? '<p>Номери сімей і рядки змісту можна натискати – відкриється потрібна сторінка.</p>' : '<p>Номери сімей ідуть по порядку, як сторінки: сім\'ю 47 шукайте після 46.</p>'}
<p>Наприкінці – <b>покажчик</b>: усі люди за прізвищами (і дівочими, і після шлюбу) з номером сім'ї.</p>
<p class="legend"><b>бл.</b> – приблизно. <b>до 1900</b> – не пізніше 1900 року. <b>31.12.????</b> – рік невідомий.</p>
<h2>Прохання</h2>
<p>Якщо бачите помилку або знаєте більше, скажіть <b>номер сім'ї, ім'я людини і що виправити</b>. Особливо цінне те, що позначено <span class="unknown">невідомо</span>: дати, місця, імена батьків.</p>
</section>
<div class="page-break"></div><section class="toc"><h2>Гілки родоводу</h2><ol class="outline">${outline}</ol></section>
<div class="page-break"></div><section class="families"><h2 class="part">Сім'ї</h2>${plan.entries.map(familyHtml).join('')}${loners}</section>
<div class="page-break"></div><section class="index"><h2>Покажчик імен</h2>${indexHtml}</section>
</body></html>`;
}

const plural = (n: number, one: string, few: string, many: string) => {
  const t = n % 10, h = n % 100;
  return t === 1 && h !== 11 ? one : t >= 2 && t <= 4 && (h < 12 || h > 14) ? few : many;
};

const CSS = `
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; color: #22262e; line-height: 1.35; }
a { color: #1f4f9a; text-decoration: none; }
b { font-weight: 650; }
h1, h2, h3, h4 { margin: 0; } /* line-height тут дублює заголовки в змісті PDF (Chrome) */
p { margin: 0 0 .5em; }
.unknown { color: #8a6d2f; font-style: italic; }
.cover h1 { font-size: 2.4em; margin-top: .6em; }
.cover .sub { font-size: 1.25em; color: #4a505a; }
.cover .stats { color: #4a505a; margin-bottom: 1.2em; }
.cover h2 { font-size: 1.2em; margin: 1em 0 .4em; }
.legend { color: #4a505a; }
.page-break { break-before: page; height: 0; }
.keep { break-inside: avoid; }
.couple + .couple { margin-top: .5em; }
.toc h2, .index > h2, .families > h2 { font-size: 1.5em; margin-bottom: .6em; }
.outline { list-style: none; margin: 0; padding: 0; }
.outline li { break-inside: avoid; }
.outline a { display: flex; gap: .5em; color: inherit; padding: .12em 0; }
.outline .no { flex: none; min-width: 2.2em; text-align: right; color: #1f4f9a; font-weight: 650; }
.outline .root { margin-top: .5em; font-weight: 650; }
.toc-year { color: #6b717c; font-weight: 400; }
${Array.from({ length: 10 }, (_, k) => `.outline .d${k} { padding-left: ${k * 0.9}em; }`).join('\n')}
.family { margin-bottom: 1.6em; }
.fam-head { break-after: avoid; border-bottom: 2px solid #c08a2d; padding-bottom: .3em; margin-bottom: .6em; }
.fam-no { display: inline-block; background: #8a5a12; color: #fff; font-weight: 700; border-radius: .4em; padding: .05em .5em; }
.fam-head h3 { font-size: 1.2em; margin-top: .25em; }
.path { color: #4a505a; margin: .2em 0 0; }
.couple { display: grid; gap: .5em; }
.person { border: 1px solid #dcd8cf; border-left: 5px solid #9aa0a8; border-radius: .5em; padding: .45em .6em; break-inside: avoid; background: #fff; }
.person.m { border-left-color: #5c7fb3; }
.person.f { border-left-color: #b8697f; }
.person-head { display: flex; gap: .6em; align-items: center; }
.photo { width: 3.6em; height: 3.6em; border-radius: 50%; object-fit: cover; flex: none; }
.role { color: #6b717c; font-size: .85em; }
.name { font-size: 1.1em; }
.person dl { margin: .3em 0 0; }
.person dl div { display: flex; flex-wrap: wrap; column-gap: .4em; }
.person dt { color: #6b717c; }
.person dt::after { content: ":"; }
.person dd { margin: 0; }
.notes { margin-top: .35em; padding-top: .3em; border-top: 1px dashed #dcd8cf; color: #4a505a; font-size: .9em; }
.notes p:last-child { margin: 0; }
.short .years { color: #4a505a; }
.short .go { margin-top: .1em; }
.marriage { margin: .5em 0 0; }
.fam-note { color: #4a505a; font-size: .9em; }
.kids-title { font-weight: 650; margin: .7em 0 .4em; }
.children ol { margin: 0; list-style: none; padding: 0 0 0 .9em; border-left: 2px solid #a5acb6; }
.children li { position: relative; margin-bottom: .45em; }
.children li::before { content: ""; position: absolute; left: -.9em; top: 1.1em; width: .75em; border-top: 2px solid #a5acb6; }
.no-children { color: #6b717c; margin-top: .6em; break-before: avoid; }
.letter { font-size: 1.25em; margin: .8em 0 .3em; color: #8a5a12; break-after: avoid; }
.ix { margin: 0 0 .35em; break-inside: avoid; }
.ix > a { color: inherit; }
.ix-other, .ix-years { color: #4a505a; }
.ix-years::before { content: " · "; }
.ix-years:empty::before { content: ""; }
.ix-where { display: block; }
`;

/** Вузька сторінка під телефон: її ширина ≈ ширина екрана, текст не дрібніший за 16 пікселів. */
const PHONE_CSS = `
@page { size: 100mm 178mm; margin: 6mm 5mm 9mm; @bottom-center { content: counter(page); font: 13px "Segoe UI", sans-serif; color: #6b717c; } }
body { font-size: 18px; }
.role, .notes, .fam-note { font-size: 16px; }
.family { break-before: page; margin: 0; }
.families > h2 + .family { break-before: auto; }
/* Довгі примітки не вміщаються на вузьку сторінку: картка може продовжитися на наступній, але голова картки й дати – разом. */
.person:not(.short) { break-inside: auto; }
.person-head, .person dl { break-inside: avoid; }
.fam-head { break-after: avoid; }
`;

/** A4: подружжя поруч, сім'ї йдуть одна за одною, але картка людини не розривається між сторінками. */
const PRINT_CSS = `
@page { size: A4; margin: 16mm 15mm 16mm; @bottom-center { content: counter(page); font: 10pt "Segoe UI", sans-serif; color: #6b717c; } }
body { font-size: 12pt; }
.couple { grid-template-columns: 1fr 1fr; }
.family { break-inside: auto; padding-top: .3em; }
.cover h1 { margin-top: 3em; }
.index { columns: 2; column-gap: 8mm; }
.index > h2 { column-span: all; }
.outline { columns: 2; column-gap: 8mm; }
`;
