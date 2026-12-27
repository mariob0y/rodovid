import { useEffect, useRef, useState } from 'react';
import { entryOf, KIN, placeAt, stepTo, TREE, type Entry, type Place } from './address';

/**
 * Тримає адресу сторінки в парі з тим, що відкрито.
 * current – адреса відкритого зараз або KIN; null – родоводу ще немає (вхід, завантаження), адресу не чіпаємо.
 * onMove – людина натиснула «Назад» чи «Вперед»: показати place (kin – це запис «Ким доводиться», under – що було відкрито до нього).
 */
export function useAddress(current: string | null, onMove: (place: Place, kin: boolean, under: Place) => void) {
  /** Наш власний history.go ще не завершився: він асинхронний. */
  const returning = useRef(false);
  /** Історія змінилася без нас – звірити адресу ще раз. */
  const [moves, setMoves] = useState(0);
  const latest = useRef({ current, onMove });
  useEffect(() => { latest.current = { current, onMove }; });

  useEffect(() => {
    const moved = () => {
      if (returning.current) returning.current = false;
      else if (latest.current.current !== null) {
        const { key, trail } = entryOf(history.state, location.pathname);
        latest.current.onMove(placeAt(location.pathname), key === KIN, placeAt(trail.at(-1) ?? TREE));
      }
      setMoves(n => n + 1);
    };
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, []);

  useEffect(() => {
    if (current === null || returning.current) return;
    const step = stepTo(entryOf(history.state, location.pathname), current);
    if (step.kind === 'stay') return;
    if (step.kind === 'back') {
      returning.current = true;
      history.go(-step.steps);
      return;
    }
    const state: { rodovid: Entry } = { rodovid: step.entry };
    const url = step.entry.key === KIN ? location.pathname : step.entry.key;
    if (step.kind === 'push') history.pushState(state, '', url); else history.replaceState(state, '', url);
  }, [current, moves]);
}
