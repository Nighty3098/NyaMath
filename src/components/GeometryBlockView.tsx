/**
 * GeometryBlockView — геометрия на холсте: точки, отрезки, окружности.
 *
 * Точки перетаскиваются мышью/пальцем, координаты локальные (в пикселях
 * блока), поэтому блок можно двигать по холсту, не трогая фигуры.
 * Во время drag рисуем локальное состояние, в стор пишем на отпускании.
 */
import { useRef, useState } from 'react';
import type { MathBlockData } from '../engine/dependencies';
import { useCanvasStore } from '../store/canvasStore';
import {
  addCircle,
  addPoint,
  addSegment,
  emptyGeometry,
  movePoint,
  removePoints,
  type GeometryData,
} from '../lib/geometry';
import { useRegionDrag, useRegionResize } from './useRegionDrag';
import { IGrip } from './Icon';
import { t } from '../i18n';

interface Props {
  block: MathBlockData;
  scale: number;
}

const DEFAULT_W = 460;
const DEFAULT_H = 320;

export default function GeometryBlockView({ block, scale }: Props) {
  const updatePlot = useCanvasStore((s) => s.updatePlot);
  const select = useCanvasStore((s) => s.select);
  const toggleSelect = useCanvasStore((s) => s.toggleSelect);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number; latest: GeometryData } | null>(null);
  const [drag, setDrag] = useState<GeometryData | null>(null);
  const [sel, setSel] = useState<string[]>([]);

  const { onGripDown, onGripMove, onGripUp } = useRegionDrag(block.id, scale, false);
  const { onResizeDown, onResizeMove, onResizeUp } = useRegionResize(block.id, scale, boxRef, {
    height: true,
    minW: 280,
    maxW: 1200,
    minH: 200,
    maxH: 1200,
  });

  const pw = block.w ?? DEFAULT_W;
  const ph = block.h ?? DEFAULT_H;
  const geo = block.geometry ?? emptyGeometry();
  const shown = drag ?? geo;
  const selected = selectedIds.includes(block.id);

  const localXY = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - r.left) / Math.max(1, r.width)) * pw,
      y: ((e.clientY - r.top) / Math.max(1, r.height)) * ph,
    };
  };

  const commit = (next: GeometryData): void => {
    updatePlot(block.id, { geometry: next });
  };

  const byId = (id: string) => shown.points.find((p) => p.id === id);

  return (
    <div
      className="nya-region absolute z-10"
      style={{ left: block.x, top: block.y }}
      data-visibility={block.visibility ?? 'show'}
    >
      <div
        ref={boxRef}
        data-block-id={block.id}
        className={`nya-block relative rounded-xl bg-[var(--sheet)] p-2 group ${
          selected
            ? 'outline outline-2 outline-[var(--accent-line)]'
            : 'hover:outline hover:outline-1 hover:outline-[var(--hover-line)]'
        }`}
        style={{ width: pw }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.shiftKey) toggleSelect(block.id);
          else select(block.id);
        }}
      >
        <span
          className="absolute -left-7 top-2 p-1.5 text-[var(--faint)] cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 select-none"
          style={{ opacity: selected ? 1 : undefined }}
          title={t('ui.dragGrip')}
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
          onPointerCancel={onGripUp}
        >
          <IGrip />
        </span>
        <span
          className="absolute -right-3 -bottom-3 h-7 w-7 cursor-nwse-resize touch-none select-none"
          title={t('ui.resizeW')}
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        />

        <div className="flex flex-wrap items-center gap-1 pb-1.5">
          <button
            type="button"
            className="nya-tbtn h-7 px-2 text-[11px]"
            onClick={() => commit(addPoint(geo, pw / 2, ph / 2))}
          >
            + {t('geo.point')}
          </button>
          <button
            type="button"
            className="nya-tbtn h-7 px-2 text-[11px]"
            disabled={sel.length < 2}
            onClick={() => {
              commit(addSegment(geo, sel[0] as string, sel[1] as string));
              setSel([]);
            }}
          >
            {t('geo.segment')}
          </button>
          <button
            type="button"
            className="nya-tbtn h-7 px-2 text-[11px]"
            disabled={sel.length < 1}
            onClick={() => {
              commit(addCircle(geo, sel[0] as string, 70));
              setSel([]);
            }}
          >
            {t('geo.circle')}
          </button>
          <button
            type="button"
            className="nya-tbtn h-7 px-2 text-[11px] text-[var(--danger)]"
            disabled={sel.length < 1}
            onClick={() => {
              commit(removePoints(geo, sel));
              setSel([]);
            }}
          >
            {t('ui.delete')}
          </button>
          <span className="ml-auto text-[10px] text-[var(--faint)]">
            {shown.points.length} · {shown.segments.length} · {shown.circles.length}
          </span>
        </div>

        <svg
          ref={svgRef}
          width={pw - 16}
          height={ph}
          className="rounded-lg border border-[var(--line)] bg-[var(--input-bg)] touch-none"
          role="img"
          aria-label={t('geo.aria')}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            const p = localXY(e);
            commit(addPoint(geo, p.x, p.y));
          }}
        >
          {shown.circles.map((c, k) => {
            const p = byId(c.center);
            if (!p) return null;
            return (
              <circle
                key={`c${k}`}
                cx={p.x}
                cy={p.y}
                r={c.r}
                fill="none"
                stroke="var(--accent-line)"
                strokeOpacity={0.55}
                strokeWidth={1.5}
              />
            );
          })}
          {shown.segments.map((s, k) => {
            const a = byId(s.a);
            const b = byId(s.b);
            if (!a || !b) return null;
            return (
              <line
                key={`s${k}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="var(--accent-line)"
                strokeWidth={1.6}
              />
            );
          })}
          {shown.points.map((p) => {
            const on = sel.includes(p.id);
            return (
              <g key={p.id}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={on ? 7 : 5.5}
                  fill={on ? 'var(--accent-line)' : 'var(--ink)'}
                  stroke="var(--sheet)"
                  strokeWidth={1.5}
                  className="cursor-grab active:cursor-grabbing"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    (e.currentTarget as Element).setPointerCapture(e.pointerId);
                    const q = localXY(e);
                    dragRef.current = {
                      id: p.id,
                      dx: q.x - p.x,
                      dy: q.y - p.y,
                      latest: shown,
                    };
                    setSel([p.id]);
                  }}
                  onPointerMove={(e) => {
                    const d = dragRef.current;
                    if (!d || d.id !== p.id) return;
                    const q = localXY(e);
                    d.latest = movePoint(
                      d.latest,
                      d.id,
                      Math.max(0, Math.min(pw, q.x - d.dx)),
                      Math.max(0, Math.min(ph, q.y - d.dy)),
                    );
                    setDrag(d.latest);
                  }}
                  onPointerUp={(e) => {
                    const d = dragRef.current;
                    if (!d) return;
                    dragRef.current = null;
                    setDrag(null);
                    (e.currentTarget as Element).releasePointerCapture(e.pointerId);
                    commit(d.latest);
                  }}
                  onPointerCancel={() => {
                    dragRef.current = null;
                    setDrag(null);
                  }}
                />
                <text
                  x={p.x + 9}
                  y={p.y - 7}
                  fontSize={11}
                  fill="var(--ink-soft)"
                  pointerEvents="none"
                >
                  {p.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
