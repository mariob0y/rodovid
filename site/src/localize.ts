import type { gedcomToModel } from 'topola/gedcom';
import type { PersonExtras } from './gedcomExtras';
import { translit } from './translit';

type Model = ReturnType<typeof gedcomToModel>;
type Event = Model['indis'][number]['birth'];

const place = <E extends Event>(e: E): E => (e?.place ? { ...e, place: translit(e.place) } : e);

/**
 * Родовід для англійської: імена, прізвища (і після шлюбу) та місця латиницею.
 * Примітки, професії й назви джерел лишаються так, як записано.
 */
export function latinFamily(model: Model, extras: Map<string, PersonExtras>): { model: Model; extras: Map<string, PersonExtras> } {
  return {
    model: {
      ...model,
      indis: model.indis.map(i => ({
        ...i,
        firstName: i.firstName && translit(i.firstName),
        lastName: i.lastName && translit(i.lastName),
        birth: place(i.birth),
        death: place(i.death),
      })),
      fams: model.fams.map(f => ({ ...f, marriage: place(f.marriage) })),
    },
    extras: new Map([...extras].map(([id, e]) => [id, { ...e, marriedNames: e.marriedNames.map(translit), branch: e.branch && translit(e.branch) }])),
  };
}
