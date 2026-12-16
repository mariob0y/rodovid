import { describe, expect, it } from 'vitest';
import { lineHops, roundedPath } from './roundedPath';

describe('roundedPath', () => {
  it('пряма лінія лишається прямою', () => {
    expect(roundedPath([[10, 0], [10, 20], [10, 20], [10, 50]], 12)).toBe('M10,0 L10,50');
  });
  it('заокруглює кути ламаної, не виходячи за половину відрізка', () => {
    expect(roundedPath([[0, 0], [0, 10], [40, 10], [40, 30]], 12))
      .toBe('M0,0 L0,5 Q0,10 5,10 L30,10 Q40,10 40,20 L40,30');
  });
});

describe('містки на перетинах ліній різних сімей', () => {
  // Шина сім'ї G від точки над x=0 до дитини під x=200; пряма лінія сім'ї M униз через x=100.
  const bus: [number, number][] = [[0, 0], [0, 20], [200, 20], [200, 40]];
  const straight: [number, number][] = [[100, 0], [100, 20], [100, 20], [100, 40]];

  it('знаходить перетин і кладе місток на горизонтальну лінію', () => {
    expect(lineHops([{ group: 'G', points: bus }, { group: 'M', points: straight }], 18)).toEqual([[[100, 20]], []]);
  });
  it('лінії однієї сім\'ї, дотик кінцем і перетин біля кута – не місток', () => {
    expect(lineHops([{ group: 'G', points: bus }, { group: 'G', points: straight }], 18)).toEqual([[], []]);
    expect(lineHops([{ group: 'G', points: bus }, { group: 'M', points: [[100, 0], [100, 20]] }], 18)).toEqual([[], []]);
    expect(lineHops([{ group: 'G', points: bus }, { group: 'M', points: [[10, 0], [10, 40]] }], 18)).toEqual([[], []]);
  });
  it('дужка вгору в обидва боки', () => {
    expect(roundedPath(bus, 12, [[100, 20]])).toBe('M0,0 L0,10 Q0,20 10,20 L94,20 A6,6 0 0 1 106,20 L190,20 Q200,20 200,30 L200,40');
    const back: [number, number][] = [[200, 0], [200, 20], [0, 20], [0, 40]];
    expect(roundedPath(back, 12, [[100, 20]])).toContain('L106,20 A6,6 0 0 0 94,20 L10,20');
  });
});
