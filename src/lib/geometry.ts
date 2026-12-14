/**
 * lib/geometry — модель геометрического блока (точки, отрезки, окружности).
 *
 * Чистые функции без DOM: нормализация из файла, добавление/перемещение/
 * удаление. Координаты локальные (в пикселях блока), поэтому блок можно
 * двигать по холсту, не трогая фигуры. Компонент только рисует и ловит drag.
 */
import { v4 as uuid } from 'uuid';

export interface GeoPoint {
  id: string;
  x: number;
  y: number;
  label: string;
}

export interface GeoSegment {
  a: string;
  b: string;
}

export interface GeoCircle {
  center: string;
  r: number;
}

export interface GeometryData {
  points: GeoPoint[];
  segments: GeoSegment[];
  circles: GeoCircle[];
}

const LABEL = (n: number): string => String.fromCharCode(65 + (n % 26));

export function emptyGeometry(): GeometryData {
  return { points: [], segments: [], circles: [] };
}

/** Привести сырые данные к валидной модели: конечные координаты, живые ссылки. */
export function normalizeGeometry(raw: unknown): GeometryData {
  const g = (raw ?? {}) as Partial<GeometryData>;
  const pts: GeoPoint[] = [];
  const ids = new Set<string>();
  for (const p of Array.isArray(g.points) ? g.points : []) {
    if (
      !p ||
      typeof p.x !== 'number' ||
      typeof p.y !== 'number' ||
      !isFinite(p.x) ||
      !isFinite(p.y)
    ) {
      continue;
    }
    const id = typeof p.id === 'string' && p.id ? p.id : uuid();
    if (ids.has(id)) continue;
    ids.add(id);
    pts.push({
      id,
      x: p.x,
      y: p.y,
      label: typeof p.label === 'string' && p.label ? p.label : LABEL(pts.length),
    });
  }
  const segments = (Array.isArray(g.segments) ? g.segments : [])
    .filter((s): s is GeoSegment => !!s && ids.has(s.a) && ids.has(s.b) && s.a !== s.b)
    .map((s) => ({ a: s.a, b: s.b }));
  const circles = (Array.isArray(g.circles) ? g.circles : [])
    .filter(
      (c): c is GeoCircle =>
        !!c && ids.has(c.center) && typeof c.r === 'number' && isFinite(c.r) && c.r > 0,
    )
    .map((c) => ({ center: c.center, r: c.r }));
  return { points: pts, segments, circles };
}

export function addPoint(g: GeometryData, x: number, y: number): GeometryData {
  const label = LABEL(g.points.length);
  return { ...g, points: [...g.points, { id: uuid(), x, y, label }] };
}

export function movePoint(g: GeometryData, id: string, x: number, y: number): GeometryData {
  return { ...g, points: g.points.map((p) => (p.id === id ? { ...p, x, y } : p)) };
}

export function addSegment(g: GeometryData, a: string, b: string): GeometryData {
  if (a === b) return g;
  if (g.segments.some((s) => (s.a === a && s.b === b) || (s.a === b && s.b === a))) return g;
  return { ...g, segments: [...g.segments, { a, b }] };
}

export function addCircle(g: GeometryData, center: string, r: number): GeometryData {
  if (!(r > 0)) return g;
  return { ...g, circles: [...g.circles, { center, r }] };
}

/** Удалить точки и всё, что на них ссылается. */
export function removePoints(g: GeometryData, ids: string[]): GeometryData {
  const set = new Set(ids);
  return {
    points: g.points.filter((p) => !set.has(p.id)),
    segments: g.segments.filter((s) => !set.has(s.a) && !set.has(s.b)),
    circles: g.circles.filter((c) => !set.has(c.center)),
  };
}
