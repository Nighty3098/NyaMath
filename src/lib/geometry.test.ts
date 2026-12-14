import { describe, expect, it } from 'vitest';
import {
  addCircle,
  addPoint,
  addSegment,
  emptyGeometry,
  movePoint,
  normalizeGeometry,
  removePoints,
} from './geometry';

describe('geometry: модель', () => {
  it('нормализация чистит битые точки и ссылки', () => {
    const g = normalizeGeometry({
      points: [
        { id: 'a', x: 10, y: 20 },
        { id: 'b', x: NaN, y: 0 },
        { id: 'a', x: 1, y: 1 },
      ],
      segments: [
        { a: 'a', b: 'b' },
        { a: 'a', b: 'a' },
      ],
      circles: [
        { center: 'a', r: 30 },
        { center: 'zzz', r: 10 },
        { center: 'a', r: 0 },
      ],
    });
    expect(g.points.map((p) => p.id)).toEqual(['a']);
    expect(g.points[0]!.label).toBe('A');
    expect(g.segments).toEqual([]);
    expect(g.circles).toEqual([{ center: 'a', r: 30 }]);
  });

  it('точки: добавление, перемещение, удаление вместе с фигурами', () => {
    let g = emptyGeometry();
    g = addPoint(g, 10, 10);
    g = addPoint(g, 40, 40);
    const [a, b] = g.points;
    g = addSegment(g, a!.id, b!.id);
    g = addCircle(g, a!.id, 25);
    expect(g.segments).toHaveLength(1);
    expect(g.circles).toHaveLength(1);
    g = movePoint(g, a!.id, 99, 98);
    expect(g.points.find((p) => p.id === a!.id)).toMatchObject({ x: 99, y: 98 });
    g = removePoints(g, [a!.id]);
    expect(g.points).toHaveLength(1);
    expect(g.segments).toEqual([]);
    expect(g.circles).toEqual([]);
  });

  it('дубли отрезков и самоссылки не добавляются', () => {
    let g = emptyGeometry();
    g = addPoint(g, 0, 0);
    g = addPoint(g, 1, 1);
    const [a, b] = g.points;
    g = addSegment(g, a!.id, b!.id);
    g = addSegment(g, b!.id, a!.id);
    g = addSegment(g, a!.id, a!.id);
    expect(g.segments).toHaveLength(1);
  });
});
