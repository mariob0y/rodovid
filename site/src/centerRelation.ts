import type { gedcomToModel } from 'topola/gedcom';
import type { Lang, Text } from './i18n';
import { kinship } from './kinship';
import { genitiveName } from './nameCase';

type Model = ReturnType<typeof gedcomToModel>;

/**
 * Ким людина id доводиться людині в центрі: «сестра Андрія Ткачука», «дід дружини Андрія Ткачука»,
 * англійською «Andrii Tkachuk's sister». Порожньо – це сама людина в центрі.
 */
export function relationToCenter(model: Model, centerId: string, id: string, t: Text, lang: Lang): string {
  if (id === centerId) return '';
  const k = kinship(model, centerId, id, { lang })[0];
  const center = model.indis.find(i => i.id === centerId);
  const person = model.indis.find(i => i.id === id);
  if (!k || !center || k.kind === 'none') return t.noLinkToCenter;
  if (lang === 'en') {
    // Як і українською: ім'я й прізвище, без по батькові.
    const owner = [center.firstName?.trim().split(/\s+/)[0], center.lastName].filter(Boolean).join(' ') || t.unknownName;
    if (k.kind === 'chain') return `${t.notBlood(person?.sex)} ${owner}`;
    return `${owner}'s ${k.parts ? `${k.parts[1]}'s ${k.parts[0]}` : k.name}`;
  }
  const of = genitiveName(center.firstName, center.lastName, center.sex) ?? t.centerPerson;
  const what = k.kind === 'chain' ? t.notBlood(person?.sex) : k.parts ? k.parts.join(' ') : k.name;
  return `${what} ${of}`;
}
