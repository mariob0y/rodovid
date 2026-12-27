import { zoomIdentity } from 'd3-zoom';
import { describe, expect, it } from 'vitest';
import { keepInView } from './panLimit';

const b = { x0: -500, y0: -200, x1: 300, y1: 400 };
const centre = (t: typeof zoomIdentity) => t.invert([200, 400]);

describe('keepInView', () => {
  it('у межах схеми нічого не змінює', () => {
    const t = zoomIdentity.translate(200, 400).scale(2);
    expect(keepInView(t, 400, 800, b)).toBe(t);
  });

  it.each([0.12, 1, 3])('за межами зупиняє середину екрана на краю схеми (масштаб %s)', k => {
    const far = keepInView(zoomIdentity.translate(1e6, 1e6).scale(k), 400, 800, b);
    expect(far.k).toBe(k);
    expect(centre(far)[0]).toBeCloseTo(b.x0);
    expect(centre(far)[1]).toBeCloseTo(b.y0);
    const other = keepInView(zoomIdentity.translate(-1e6, -1e6).scale(k), 400, 800, b);
    expect(centre(other)[0]).toBeCloseTo(b.x1);
    expect(centre(other)[1]).toBeCloseTo(b.y1);
  });

  it('обмежує лише той напрямок, у якому вийшли за край', () => {
    const t = keepInView(zoomIdentity.translate(1e6, 350), 400, 800, b);
    expect(centre(t)[0]).toBeCloseTo(b.x0);
    expect(t.y).toBe(350);
  });
});
