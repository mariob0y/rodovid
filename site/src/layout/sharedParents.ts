import type { Fam, PlacedLink, PlacedUnion } from './familyLayout';

/** Пунктир між точками двох шлюбів однієї людини: діти цих шлюбів – брати й сестри лише через неї. */
export interface SharedParentLine { parentId: string; famIds: [string, string]; x1: number; x2: number; y: number }

/**
 * Кого з'єднати пунктиром: сусідні шлюби спільного з батьків, у яких на схемі є діти.
 * Шлюб без дітей пропускаємо. Обидва шлюби мають стояти під тією самою карткою: якщо людина
 * є на схемі двічі, далекі одна від одної картки не з'єднуємо.
 */
export function sharedParentLines(unions: PlacedUnion[], links: PlacedLink[], fams: Fam[]): SharedParentLine[] {
  const famById = new Map(fams.map(f => [f.id, f]));
  const withChildren = new Set(links.map(l => l.famId));
  const byParent = new Map<string, PlacedUnion[]>();
  for (const u of unions) {
    const f = famById.get(u.famId);
    if (!f || !withChildren.has(u.famId)) continue;
    for (const p of [f.husb, f.wife]) if (p) byParent.set(p, [...(byParent.get(p) ?? []), u]);
  }
  const out: SharedParentLine[] = [];
  for (const [parentId, list] of byParent) {
    const row = [...list].sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1], b = row[i];
      const sameCard = a.y === b.y && a.partners.some(x => b.partners.some(z => Math.abs(x - z) < 0.5));
      if (sameCard) out.push({ parentId, famIds: [a.famId, b.famId], x1: a.x, x2: b.x, y: a.y });
    }
  }
  return out;
}
