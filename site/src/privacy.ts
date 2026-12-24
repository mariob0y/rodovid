/**
 * Закрита лінія: родичі, яких бачать лише адмін і акаунт «повний перегляд» (роль full, server/auth.ts).
 *
 * У файлі це одна стандартна позначка GEDCOM 5.5.1 у записі людини:
 *   0 @I20@ INDI
 *   1 RESN privacy
 * Вона означає: сама людина видима, а рід, з якого вона походить, – ні. Закрите все, до чого можна дійти
 * через її батьків, не проходячи через неї саму: предки, брати й сестри, їхні родини. Нових родичів цієї лінії
 * окремо позначати не треба, вони закриті одразу.
 *
 * Якщо закрита лінія ще десь сходиться з рештою родоводу (не через цю людину), закритою стане й решта:
 * краще показати замало, ніж забагато.
 *
 * Вирізає сервер: до звичайного користувача закриті імена, фото й джерела не доходять узагалі.
 * Чистий текст GEDCOM, без DOM і Node.
 */
import { mediaPath } from './photo.ts';

interface Node { line: string; level: number; tag: string; value: string; children: Node[] }
interface Rec extends Node { id: string }

const LINE = /^\s*(\d+)\s+(?:@([^@]+)@\s+)?(\S+)(?: (.*))?$/;
const POINTER = /^@([^@]+)@$/;

/** Записи верхнього рівня з вкладеними рядками. Незрозумілий рядок лишається при попередньому. */
function parse(ged: string): Rec[] {
  const out: Rec[] = [];
  let stack: Node[] = [];
  for (const line of ged.split(/\r\n|\r|\n/)) {
    if (!line.trim()) continue;
    const m = LINE.exec(line);
    const parentLevel = stack.at(-1)?.level ?? 0;
    const node = {
      line, level: m ? Number(m[1]) : parentLevel + 1, tag: m ? m[3].toUpperCase() : '', value: (m ? m[4] ?? '' : line).trim(), children: [],
    };
    if (node.level === 0) {
      const rec: Rec = { ...node, id: m?.[2] ?? '' };
      out.push(rec);
      stack = [rec];
      continue;
    }
    while (stack.length > 1 && stack.at(-1)!.level >= node.level) stack.pop();
    stack.at(-1)?.children.push(node);
    stack.push(node);
  }
  return out;
}

const pointers = (rec: Rec, ...tags: string[]) =>
  rec.children.filter(n => tags.includes(n.tag)).map(n => POINTER.exec(n.value)?.[1]).filter((id): id is string => !!id);

const isPrivate = (rec: Rec) =>
  rec.tag === 'INDI' && rec.children.some(n => n.tag === 'RESN' && n.value.toLowerCase() === 'privacy');

/** Люди й родини закритих ліній. */
function closedIds(records: Rec[]): Set<string> {
  const byId = new Map(records.filter(r => r.id).map(r => [r.id, r]));
  // Зв'язки в обидва боки: вистачить і того, що записаний лише один.
  const links = new Map<string, Set<string>>();
  const link = (a: string, b: string) => links.set(a, (links.get(a) ?? new Set()).add(b));
  for (const r of records) {
    const to = r.tag === 'INDI' ? pointers(r, 'FAMC', 'FAMS') : r.tag === 'FAM' ? pointers(r, 'HUSB', 'WIFE', 'CHIL') : [];
    for (const id of to) { link(r.id, id); link(id, r.id); }
  }
  const closed = new Set<string>();
  for (const person of records.filter(isPrivate)) {
    const seen = new Set<string>([person.id]);
    const queue = [...links.get(person.id) ?? []].filter(f =>
      pointers(person, 'FAMC').includes(f) || (byId.has(f) && pointers(byId.get(f)!, 'CHIL').includes(person.id)));
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      closed.add(id);
      queue.push(...links.get(id) ?? []);
    }
  }
  return closed;
}

/** ID людей закритих ліній (без тих, на кому стоїть позначка: вони видимі всім). Порожньо – закритих ліній немає. */
export function closedPeople(ged: string): Set<string> {
  const records = parse(ged);
  const closed = closedIds(records);
  return new Set(records.filter(r => r.tag === 'INDI' && closed.has(r.id)).map(r => r.id));
}

/** Чи згадано в полі (разом із продовженнями CONT і CONC) щось закрите: посилання @I5@ чи номер у тексті «(I5)». */
function mentions(node: Node, ids: ReadonlySet<string>): boolean {
  const text = [node, ...node.children.filter(n => n.tag === 'CONT' || n.tag === 'CONC')].map(n => n.value).join(' ');
  return (text.match(/[\p{L}\p{N}_-]+/gu) ?? []).some(word => ids.has(word));
}

const without = (nodes: Node[], drop: (n: Node) => boolean): Node[] =>
  nodes.filter(n => !drop(n)).map(n => ({ ...n, children: without(n.children, drop) }));

const referenced = (nodes: Node[]): string[] =>
  nodes.flatMap(n => [POINTER.exec(n.value)?.[1] ?? [], referenced(n.children)].flat());

const print = (nodes: Node[]): string[] => nodes.flatMap(n => [n.line, ...print(n.children)]);

/** Родовід без закритих ліній. null – закритих ліній у файлі немає, показувати можна все. */
export function publicGedcom(ged: string): string | null {
  const records = parse(ged);
  if (!records.some(isPrivate)) return null;
  const closed = closedIds(records);

  const isPerson = (r: Rec) => r.tag === 'INDI' || r.tag === 'FAM';
  const isFrame = (r: Rec) => r.tag === 'HEAD' || r.tag === 'SUBM' || r.tag === 'TRLR';
  const clean = (ids: ReadonlySet<string>) => (r: Rec): Rec =>
    ({ ...r, children: without(r.children, n => n.tag === 'RESN' || mentions(n, ids)) });

  // Джерела й інші спільні записи лишаються, тільки якщо на них спирається хтось видимий.
  const kept = records.filter(r => isPerson(r) && !closed.has(r.id)).map(clean(closed));
  const byId = new Map(records.filter(r => r.id && !isPerson(r)).map(r => [r.id, r]));
  const used = new Set<string>();
  const queue = referenced(kept);
  while (queue.length) {
    const id = queue.pop()!;
    if (used.has(id) || !byId.has(id)) continue;
    used.add(id);
    queue.push(...referenced(clean(closed)(byId.get(id)!).children));
  }
  const removed = new Set([...closed, ...[...byId.keys()].filter(id => !used.has(id) && !isFrame(byId.get(id)!))]);

  const eol = ged.includes('\r\n') ? '\r\n' : '\n';
  return print(records.filter(r => !removed.has(r.id)).map(r => (isFrame(r) ? r : clean(removed)(r)))).join(eol) + eol;
}

/** Файли з media/, на які посилається родовід: лише їх можна віддавати тому, хто бачить цей родовід. */
export function mediaOf(ged: string): Set<string> {
  const out = new Set<string>();
  for (const [, file] of ged.matchAll(/^\s*\d+\s+FILE (.+?)\s*$/gm)) {
    const path = mediaPath(file);
    if (path) out.add(path);
  }
  return out;
}
