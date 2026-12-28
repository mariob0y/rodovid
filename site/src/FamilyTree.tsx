import { useEffect, useMemo, useRef } from 'react';
import { select } from 'd3-selection';
import 'd3-transition';
import { zoom as d3zoom, zoomIdentity, zoomTransform, type ZoomBehavior } from 'd3-zoom';
import type { gedcomToModel } from 'topola/gedcom';
import { lifespan } from './dates';
import { useLang, useText } from './i18n';
import { keepInView } from './panLimit';
import { photoUrl } from './photo';
import { sexClass } from './personText';
import { areMarriages, describeHidden, hiddenCount, hiddenRelatives } from './relatives';
import { HOP_R, lineHops, roundedPath } from './roundedPath';
import { layoutChain } from './layout/chainLayout';
import { layoutFamily, type FamilyData, type KinScope } from './layout/familyLayout';
import { generationLines } from './layout/generationLines';
import { sharedParentLines } from './layout/sharedParents';

/** Лінії поколінь тягнемо далеко за край схеми, щоб при прокручуванні вони не обривалися. */
const GEN_LINE_REACH = 100000;

type Model = ReturnType<typeof gedcomToModel>;
type Person = Model['indis'][number];

/** Місце під одну картку в розкладці; сама картка трохи вужча, щоб між партнерами був проміжок. */
const SLOT_W = 150, CARD_W = 138, CARD_H = 158, GAP_Y = 60;
/** Точка шлюбу нижче карток партнерів. */
const UNION_DY = 16;
/** Радіус заокруглення кутів ліній до дітей. */
const LINK_R = 12;
const AVATAR_R = 26;
const MIN_ZOOM = 0.12;
/** Дуга до точки шлюбу починається не з середини картки, а ближче до партнера:
 *  тоді в людини з двома шлюбами видно дві окремі дуги. */
const ARC_FROM = 30;
/** Колючий дріт завдовжки 49,5: дві скручені дротини й шипи в місцях, де вони перехрещуються. */
// Скріпка на верхньому краю картки (y = 0). Одна петля спереду, друга – за карткою, тому її не видно:
// над краєм дріт перегинається й іде вниз позаду.
const CLIP_FRONT = 'M13,1 V22 a4.5,4.5 0 0 1 -9,0 V3';
const CLIP_OVER = 'M0,-0.6 V-4 a6.5,6.5 0 0 1 13,0 V1';
const CLIP_SHINE = 'M12.5,-4 V21 M3.5,5 V21';
const WIRE_STRANDS = [-3, 3].map(a => `M0,0 Q4.125,${a} 8.25,0 T16.5,0 T24.75,0 T33,0 T41.25,0 T49.5,0`).join(' ');
const WIRE_BARBS = [8.25, 24.75, 41.25].map(x => `M${x - 2.6},-5 L${x + 2.6},5 M${x + 2.6},-5 L${x - 2.6},5`).join(' ');


/**
 * Дерево навколо людини focusId. Клік на картку лише вибирає людину (onSelect);
 * хто стоїть у центрі, вирішує батьківський компонент.
 */
export function FamilyTree({ model, focusId, centerId = focusId, selectedId, marked, path, chainOnly, kin = 'near', withDocuments, repressed, onSelect, onFocus, homeKey = 0 }: {
  model: Model; focusId: string; selectedId?: string;
  /** Людина в центрі дерева, яку позначаємо завжди («Ближче» ставить у середину схеми іншу). */
  centerId?: string;
  /** Виділені картки замість selectedId (наприклад, обидві людини в «Ким доводиться»). */
  marked?: string[];
  /** Ланцюжок людей: його картки й лінії між сусідами підсвічуються, решта блідне. */
  path?: string[];
  /** Показати лише ланцюжок path, стисло (layoutChain), а не все дерево навколо focusId. */
  chainOnly?: boolean;
  /** Близька рідня (усталено) чи вся кровна рідня людини focusId. */
  kin?: KinScope;
  /** У кого є документи (PDF справ): на картці – скріпка. */
  withDocuments?: ReadonlySet<string>;
  /** Репресовані: у правому нижньому куті картки – колючий дріт. */
  repressed?: ReadonlySet<string>;
  onSelect: (id: string) => void;
  /** Вибрана людина не потрапила в поточну схему: поставити її в центр. */
  onFocus: (id: string) => void;
  /** Змінився – кнопка «додому»: показати дерево так, як одразу після відкриття файлу. */
  homeKey?: number;
}) {
  const lang = useLang(), t = useText();
  const people = useMemo(() => new Map(model.indis.map(i => [i.id, i])), [model]);
  const famById = useMemo(() => new Map(model.fams.map(f => [f.id, f])), [model]);
  // Пари сусідів у ланцюжку: лінія підсвічується, лише якщо по ній іде ланцюжок.
  const onPath = useMemo(() => {
    const pairs = new Set<string>();
    path?.forEach((id, k) => { if (k) { pairs.add(`${path[k - 1]}>${id}`); pairs.add(`${id}>${path[k - 1]}`); } });
    // Стислий ланцюжок: на схемі лише він (і другий зі спільних предків), тож світиться все.
    const all = !!chainOnly && !!path && path.length > 1;
    return (x?: string, y?: string) => !!x && !!y && (all || pairs.has(`${x}>${y}`));
  }, [path, chainOnly]);
  // Номер шлюбу для людей, у яких їх кілька. Порядок – як у FAMS; якщо кілька шлюбів
  // в обох партнерів, рахуємо за чоловіком.
  const marriageNo = useMemo(() => {
    const no = new Map<string, { n: number; total: number; who: string; married: boolean }>();
    for (const f of model.fams) {
      for (const id of [f.husb, f.wife]) {
        const fams = (id && people.get(id)?.fams) || [];
        if (fams.length < 2 || no.has(f.id)) continue;
        no.set(f.id, { n: fams.indexOf(f.id) + 1, total: fams.length, who: people.get(id!)?.firstName?.split(' ')[0] ?? '',
          married: areMarriages(fams.flatMap(x => famById.get(x) ?? [])) });
      }
    }
    return no;
  }, [model, people, famById]);
  const chain = chainOnly && path && path.length > 1 ? path : undefined;
  const layout = useMemo(
    () => chain
      ? layoutChain(model, chain, { cardW: SLOT_W, cardH: CARD_H, gapY: GAP_Y })
      : layoutFamily(model as unknown as FamilyData, focusId, { cardW: SLOT_W, cardH: CARD_H, gapY: GAP_Y, kin }),
    [model, focusId, chain, kin],
  );

  // Людина в центрі завжди стоїть у точці (0, 0). Тоді після кліку картки самі
  // пливуть на нові місця, а камера лишається на місці. У стислому ланцюжку центр – його початок.
  const origin = useMemo(() => {
    const at = chain ? chain[0] : focusId;
    const f = layout.people.find(p => p.id === at && !p.duplicate) ?? layout.people[0];
    return { x: f.x + SLOT_W / 2, y: f.y + CARD_H / 2 };
  }, [layout, focusId, chain]);
  const X = (x: number) => x - origin.x, Y = (y: number) => y - origin.y;
  // Лінії до дітей на екрані. Де лінія однієї сім'ї перетинає лінію іншої, малюємо місток:
  // це не родичі, просто на схемі ліній не розвести.
  const linkPaths = useMemo(() => {
    const lines = layout.links.map(l => ({
      group: l.famId,
      points: l.points.map(([x, y], i) => [x - origin.x, y - origin.y + (i === 0 ? UNION_DY : 0)] as [number, number]),
    }));
    const hops = lineHops(lines, LINK_R + HOP_R);
    return lines.map((l, i) => roundedPath(l.points, LINK_R, hops[i]));
  }, [layout, origin]);

  // Межі поколінь на фоні. Ряди стоять на кратних відстанях від людини в центрі (крім усієї кровної рідні, де
  // проміжки бувають вищі), тож ключ – це положення лінії: коли міняється центр, лінії лишаються на місці,
  // з'являються чи зникають лише крайні.
  const genLines = useMemo(() => generationLines(layout.people.map(p => p.y), GAP_Y).map(y => y - origin.y), [layout, origin]);

  // Діти різних шлюбів: пунктир між точками шлюбів спільного батька чи матері. У стислому ланцюжку зайвий.
  const halfLines = useMemo(
    () => (chain ? [] : sharedParentLines(layout.unions, layout.links, (model as unknown as FamilyData).fams)),
    [layout, chain, model],
  );

  // Стабільні ключі: та сама людина лишається тим самим елементом і може анімуватися.
  const cards = useMemo(() => {
    const count = new Map<string, number>();
    return layout.people.map(p => {
      const n = count.get(p.id) ?? 0;
      count.set(p.id, n + 1);
      return { ...p, key: `${p.id}#${n}` };
    });
  }, [layout]);

  // Скільки близьких родичів кожної людини не потрапило на схему (позначка «+N» на картці).
  const hidden = useMemo(() => {
    if (chain) return new Map<string, { count: number; text: string }>(); // у стислому ланцюжку «+N» лише заважає
    const shown = new Set(layout.people.map(p => p.id));
    const out = new Map<string, { count: number; text: string }>();
    for (const id of shown) {
      const h = hiddenRelatives(model, id, shown);
      const count = hiddenCount(h);
      if (count) out.set(id, { count, text: describeHidden(h, lang) });
    }
    return out;
  }, [model, layout, chain, lang]);

  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const boundsRef = useRef({ x0: 0, y0: 0, x1: 0, y1: 0 });
  useEffect(() => {
    boundsRef.current = {
      x0: -origin.x, y0: -origin.y, x1: layout.width - origin.x, y1: layout.height - origin.y,
    };
  }, [layout, origin]);

  const size = () => {
    const r = svgRef.current!.getBoundingClientRect();
    return { w: r.width, h: r.height };
  };
  const fitTransform = () => {
    // Знизу лишаємо місце під кнопки масштабу, а на вузькому екрані й зверху – під перемикач «Уся кровна рідня».
    const { w, h } = size(), b = boundsRef.current, pad = 16, top = w < 800 ? 76 : pad, bottom = 76;
    const k = Math.min(1.2, (w - 2 * pad) / (b.x1 - b.x0), (h - top - bottom) / (b.y1 - b.y0));
    const cy = top + (h - top - bottom) / 2;
    return zoomIdentity.translate(w / 2 - k * (b.x0 + b.x1) / 2, cy - k * (b.y0 + b.y1) / 2).scale(k);
  };
  // Дуже широку схему можна зменшити сильніше, ніж звичайно, – щоб уся вмістилася.
  useEffect(() => {
    zoomRef.current?.scaleExtent([Math.min(MIN_ZOOM, fitTransform().k), 3]);
  }, [layout, origin]);
  const centerTransform = (k = 1) => {
    const { w, h } = size();
    return zoomIdentity.translate(w / 2, h / 2).scale(k);
  };
  const go = (t: ReturnType<typeof fitTransform>, ms = 450) => {
    const svg = select(svgRef.current!), z = zoomRef.current!;
    if (ms) svg.transition().duration(ms).call(z.transform, t);
    else svg.call(z.transform, t);
  };
  const zoomBy = (factor: number) =>
    select(svgRef.current!).transition().duration(250).call(zoomRef.current!.scaleBy, factor);

  useEffect(() => {
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([MIN_ZOOM, 3])
      .clickDistance(6)
      .constrain((t, [[x0, y0], [x1, y1]]) => keepInView(t, x1 - x0, y1 - y0, boundsRef.current))
      .on('zoom', e => viewRef.current?.setAttribute('transform', e.transform.toString()));
    const svg = select(svgRef.current!);
    svg.call(z).on('dblclick.zoom', null);
    zoomRef.current = z;
    return () => { svg.on('.zoom', null); };
  }, []);

  // Схема стала меншою (наприклад, вимкнули «Уся кровна рідня»), а екран лишився за її краєм: повертаємо.
  // Стоїть перед іншими ефектами камери: якщо котрийсь із них теж рухає екран, він головніший.
  useEffect(() => {
    const { w, h } = size(), t = zoomTransform(svgRef.current!);
    const back = keepInView(t, w, h, boundsRef.current);
    if (back !== t) go(back);
  }, [layout, origin]);

  // Новий файл: показати все дерево, якщо воно читабельне, інакше людину в центрі.
  useEffect(() => {
    const fit = fitTransform();
    go(fit.k >= 0.7 ? fit : centerTransform(), 0);
  }, [model]);

  // «Додому»: як для нового файлу, але плавно. Центр уже враховано тут, тож наступний ефект його пропускає.
  const lastFocus = useRef(focusId);
  useEffect(() => {
    if (!homeKey) return;
    lastFocus.current = focusId;
    const fit = fitTransform();
    go(fit.k >= 0.7 ? fit : centerTransform());
  }, [homeKey]);

  // Новий центр: картки пливуть самі, камера лише повертається до точки (0, 0), якщо її відсунули.
  useEffect(() => {
    if (lastFocus.current === focusId) return;
    lastFocus.current = focusId;
    select(svgRef.current!).transition().duration(500).call(zoomRef.current!.translateTo, 0, 0);
  }, [focusId]);

  // Новий ланцюжок: вписати всі його картки в екран (не більше звичайного масштабу).
  useEffect(() => {
    if (!path?.length) return;
    const shown = cards.filter(c => path.includes(c.id) && !c.duplicate);
    if (!shown.length) return;
    const { w, h } = size(), pad = 32, bottom = 76;
    const x0 = Math.min(...shown.map(c => c.x)) - origin.x, x1 = Math.max(...shown.map(c => c.x)) - origin.x + SLOT_W;
    const y0 = Math.min(...shown.map(c => c.y)) - origin.y, y1 = Math.max(...shown.map(c => c.y)) - origin.y + CARD_H;
    let k = Math.min(1, (w - 2 * pad) / (x1 - x0), (h - pad - bottom) / (y1 - y0));
    let ty = pad + (h - pad - bottom) / 2 - k * (y0 + y1) / 2;
    // Довгий стислий ланцюжок дрібно не зменшуємо, щоб імена читалися: показуємо від спільних
    // предків згори, далі – прогорнути вниз. Телефон – у звичайному розмірі, вписано по ширині.
    if (chain && k < 0.75) {
      k = w < 800 ? Math.min(1, (w - 2 * pad) / (x1 - x0)) : 0.75;
      ty = 72 - k * y0;
    }
    const t = zoomIdentity.translate(w / 2 - k * (x0 + x1) / 2, ty).scale(k);
    select(svgRef.current!).transition().duration(600).call(zoomRef.current!.transform, t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- лише коли з'являється новий ланцюжок чи інший вигляд
  }, [path, chainOnly, model]);

  // Вибрана людина має бути на екрані: якщо картку не видно (або її закрила панель), підсуваємо.
  useEffect(() => {
    if (!selectedId) return;
    const card = cards.find(c => c.id === selectedId && !c.duplicate);
    if (card && path) return; // камерою керує показ ланцюжка
    if (!card) { onFocus(selectedId); return; }
    const svg = svgRef.current!, { w, h } = size(), t = zoomTransform(svg);
    const wx = card.x - origin.x + SLOT_W / 2, wy = card.y - origin.y + CARD_H / 2;
    const [sx, sy] = t.apply([wx, wy]), hw = (CARD_W / 2) * t.k, hh = (CARD_H / 2) * t.k, m = 12;
    const visible = sx - hw >= m && sx + hw <= w - m && sy - hh >= m && sy + hh <= h - m;
    if (!visible) select(svg).transition().duration(450).call(zoomRef.current!.translateTo, wx, wy);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- реагуємо лише на вибір і нову схему
  }, [selectedId, cards]);

  return (
    <div className="tree-view">
      <svg ref={svgRef} className={`tree-svg${path ? ' has-path' : ''}`} role="group" aria-label={t.tree}>
        <g ref={viewRef}>
          <g className="generation-lines" aria-hidden="true">
            {genLines.map(y => (
              <line key={Math.round(y)} x1={-GEN_LINE_REACH} x2={GEN_LINE_REACH} y1={y} y2={y} vectorEffect="non-scaling-stroke" />
            ))}
          </g>
          <g key={`links:${focusId}:${kin}`} className="tree-links">
            {layout.unions.map(u => {
              const ux = X(u.x), uy = Y(u.y), dy = uy + UNION_DY;
              const f = famById.get(u.famId);
              // Порядок u.partners – чоловік, потім дружина (як у розкладці).
              const ids = [f?.husb, f?.wife].filter((p): p is string => !!p);
              const lit = (p?: string) => (f?.children ?? []).some(c => onPath(p, c)) || ids.some(q => onPath(p, q));
              const cls = (p?: string) => (lit(p) ? 'link-path' : undefined);
              return (
                <g key={u.famId}>
                  {u.partners.length === 2
                    ? u.partners.map((px, k) => {
                        const sx = X(px) + Math.sign(u.x - px) * Math.min(ARC_FROM, Math.abs(u.x - px) / 2);
                        return <path key={px} className={cls(ids[k])} d={`M${sx},${uy} Q${sx},${dy} ${ux},${dy}`} />;
                      })
                    : u.partners.length === 1 && <path className={cls(ids[0])} d={`M${ux},${uy} V${dy}`} />}
                </g>
              );
            })}
            {layout.links.map((l, i) => {
              const f = famById.get(l.famId);
              // Без відомих батьків ланцюжок іде від брата до сестри через точку над ними.
              const lit = onPath(l.childId, f?.husb) || onPath(l.childId, f?.wife)
                || (!f?.husb && !f?.wife && (f?.children ?? []).some(s => onPath(l.childId, s)));
              return <path key={l.famId + l.childId} className={lit ? 'link-path' : undefined} d={linkPaths[i]} />;
            })}
            {halfLines.map(h => {
              const p = people.get(h.parentId), y = Y(h.y) + UNION_DY;
              const lit = h.famIds.every(id => famById.get(id)?.children?.some(c => onPath(h.parentId, c)));
              return (
                <path key={`half:${h.parentId}:${h.famIds.join()}`} className={`half-link ${sexClass(p?.sex)}${lit ? ' link-path' : ''}`}
                  d={`M${X(h.x1)},${y} H${X(h.x2)}`}>
                  <title>{t.sharedParent(p?.sex, p?.firstName?.split(' ')[0] ?? '', areMarriages(h.famIds.flatMap(id => famById.get(id) ?? [])))}</title>
                </path>
              );
            })}
            {/* Точки шлюбу – поверх ліній до дітей, щоб номер не перекреслювався. */}
            {layout.unions.map(u => {
              const no = marriageNo.get(u.famId);
              // Без партнерів на схемі – батьки невідомі: точка, з якої йдуть лінії до братів і сестер.
              const unknown = !u.partners.length;
              if (u.partners.length === 1 && !no) return null;
              const ux = X(u.x), dy = Y(u.y) + UNION_DY;
              return (
                <g key={`dot:${u.famId}`}>
                  {no && <title>{(no.married ? t.marriageNo : t.familyNo)(no.who, no.n, no.total)}</title>}
                  {unknown && <title>{t.parentsUnknown}</title>}
                  <circle className="union-dot" cx={ux} cy={dy} r={no ? 9 : 4.5} />
                  {no && <text className="union-no" x={ux} y={dy}>{no.n}</text>}
                </g>
              );
            })}
          </g>
          {cards.map(c => (
            <Card key={c.key} person={people.get(c.id)!} x={X(c.x)} y={Y(c.y)}
              active={marked ? marked.includes(c.id) : c.id === (selectedId ?? focusId)}
              inPath={!!chain || !!path?.includes(c.id)} duplicate={c.duplicate} onSelect={onSelect}
              center={c.id === centerId && !c.duplicate} documents={!!withDocuments?.has(c.id)} repressed={!!repressed?.has(c.id)}
              more={c.duplicate || c.id === focusId ? undefined : hidden.get(c.id)} onFocus={onFocus} />
          ))}
        </g>
      </svg>
      <div className="tree-controls">
        <button type="button" className="round-button" onClick={() => zoomBy(1 / 1.3)} aria-label={t.zoomOut}>−</button>
        <button type="button" className="round-button" onClick={() => zoomBy(1.3)} aria-label={t.zoomIn}>+</button>
        <button type="button" className="round-button" onClick={() => go(fitTransform())}>{t.wholeTree}</button>
        <button type="button" className="round-button" onClick={() => go(centerTransform())}>{t.toCenter}</button>
      </div>
    </div>
  );
}

function Card({ person: i, x, y, active, inPath, duplicate, center, documents, repressed, onSelect, more, onFocus }: {
  person: Person; x: number; y: number; active: boolean; inPath: boolean; duplicate: boolean; center: boolean;
  /** Є документи: скріпка в лівому верхньому куті. */
  documents: boolean;
  /** Репресована людина: колючий дріт у правому нижньому куті. */
  repressed: boolean;
  onSelect: (id: string) => void;
  /** Родичі, яких немає на схемі: позначка «+N», натиск ставить людину в центр. */
  more?: { count: number; text: string }; onFocus: (id: string) => void;
}) {
  const [given = '', ...rest] = (i.firstName ?? '').trim().split(/\s+/);
  const patronymic = rest.join(' ');
  const t = useText();
  const years = lifespan(i.birth, i.death, useLang());
  const photo = photoUrl(i.images?.[0]?.url);
  const cx = SLOT_W / 2, left = (SLOT_W - CARD_W) / 2, ay = 14 + AVATAR_R;
  const clip = `avatar-${i.id}-${Math.round(x)}-${Math.round(y)}`;
  const label = [given, patronymic, i.lastName, years].filter(Boolean).join(' ') + (center ? `. ${t.inCenter}` : '')
    + (documents ? `. ${t.hasDocuments}` : '') + (repressed ? `. ${t.repressed}` : '') + (more ? t.notShownMore(more.count, more.text) : '');
  const moreW = more && more.count > 9 ? 44 : 36, moreX = left + CARD_W - moreW / 2 - 6;

  return (
    <g className={`card ${sexClass(i.sex)}${active ? ' card-active' : ''}${inPath ? ' card-path' : ''}${duplicate ? ' card-duplicate' : ''}${center ? ' card-center' : ''}`}
      style={{ transform: `translate(${x}px, ${y}px)` }}
      role="button" tabIndex={0} aria-label={label} aria-current={active || undefined}
      onClick={() => onSelect(i.id)}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(i.id))}>
      <rect className="card-shadow" x={left} y={3} width={CARD_W} height={CARD_H} rx={14} />
      <rect className="card-bg" x={left} y={0} width={CARD_W} height={CARD_H} rx={14} />
      <rect className="card-accent" x={cx - 22} y={0} width={44} height={4} rx={2} />
      {photo ? (
        <>
          <circle className="avatar-bg" cx={cx} cy={ay} r={AVATAR_R} />
          <clipPath id={clip}><circle cx={cx} cy={ay} r={AVATAR_R} /></clipPath>
          <image href={photo} x={cx - AVATAR_R} y={ay - AVATAR_R} width={2 * AVATAR_R} height={2 * AVATAR_R}
            preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} />
        </>
      ) : (
        <g>
          <circle className="avatar-bg" cx={cx} cy={ay} r={AVATAR_R} />
          <circle className="avatar-figure" cx={cx} cy={ay - 6} r={9} />
          <path d={`M${cx - 16},${ay + 19} a16,13 0 0 1 32,0 Z`} className="avatar-figure" />
        </g>
      )}
      <circle className="avatar-ring" cx={cx} cy={ay} r={AVATAR_R} />
      <text className="card-given" x={cx} y={ay + AVATAR_R + 22}>{given}</text>
      <text className="card-patronymic" x={cx} y={ay + AVATAR_R + 39}>{patronymic}</text>
      <text className="card-surname" x={cx} y={ay + AVATAR_R + 57}>{i.lastName}</text>
      <text className="card-years" x={cx} y={ay + AVATAR_R + 77}>{years}</text>
      {documents && (
        // Скріпка, зачеплена за верхній край: у картці людини є розділ «Документи».
        <g className="card-clip" aria-hidden="true" transform={`translate(${left + 10}, 0) rotate(-7)`}>
          <title>{t.hasDocuments}</title>
          <path className="card-clip-shadow" d={CLIP_FRONT} transform="translate(1.6, 2)" />
          <path className="card-clip-wire" d={CLIP_OVER} />
          <path className="card-clip-wire" d={CLIP_FRONT} />
          <path className="card-clip-shine" d={CLIP_SHINE} />
        </g>
      )}
      {repressed && (
        // Дріт навскіс від нижнього краю картки до правого.
        <g className="card-wire" aria-hidden="true" transform={`translate(${left + CARD_W - 32}, ${CARD_H}) rotate(-43.4) scale(0.89)`}>
          <title>{t.repressed}</title>
          <path className="card-wire-strand" d={WIRE_STRANDS} />
          <path className="card-wire-barb" d={WIRE_BARBS} />
        </g>
      )}
      {center && (
        <g aria-hidden="true">
          <rect className="card-center-bg" x={cx - 42} y={-12} width={84} height={24} rx={12} />
          <text className="card-center-text" x={cx} y={0}>{t.inCenter}</text>
        </g>
      )}
      {more && (
        // Мишею чи пальцем – одразу в центр; з клавіатури той самий перехід є в картці людини.
        <g className="card-more" aria-hidden="true"
          onClick={e => { e.stopPropagation(); onFocus(i.id); }}>
          <title>{t.notShownTitle(more.text)}</title>
          <rect className="card-more-hit" x={moreX - 22} y={-22} width={44} height={44} />
          <rect className="card-more-bg" x={moreX - moreW / 2} y={-12} width={moreW} height={24} rx={12} />
          <text className="card-more-text" x={moreX} y={0}>+{more.count}</text>
        </g>
      )}
    </g>
  );
}
