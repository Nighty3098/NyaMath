/**
 * PageOverlay — режим страниц A4 поверх бесконечного холста.
 *
 * Рисуется внутри трансформированного слоя (мировые координаты), поэтому
 * листы двигаются и масштабируются вместе с блоками. Содержимое не
 * переливается: это ориентир для печати/отчёта и раскладки регионов.
 * Только видимые листы попадают в DOM (виртуализация как у блоков).
 */
import { useMemo } from 'react';
import type { MathBlockData } from '../engine/dependencies';
import {
  A4_PAGE_HEIGHT,
  A4_PAGE_WIDTH,
  PAGE_MARGIN,
  contentBounds,
  pagesForBounds,
  visiblePages,
} from '../lib/pages';
import { estBlockHeight, viewportRect } from '../lib/viewport';

interface Props {
  blocks: MathBlockData[];
  view: { x: number; y: number; k: number };
  size: { w: number; h: number };
}

export default function PageOverlay({ blocks, view, size }: Props) {
  const pages = useMemo(
    () =>
      pagesForBounds(
        contentBounds(
          blocks.map((b) => ({
            x: b.x,
            y: b.y,
            w: b.w,
            h: b.h ?? estBlockHeight(b),
          })),
        ),
      ).pages,
    [blocks],
  );

  const visible = useMemo(() => {
    const r = viewportRect(view, size, 0);
    return visiblePages(pages, { x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 }, 240);
  }, [pages, view, size]);

  return (
    <div
      className="absolute left-0 top-0 pointer-events-none print:hidden"
      aria-hidden="true"
      data-testid="page-overlay"
    >
      {visible.map((p) => (
        <div
          key={p.index}
          className="absolute"
          style={{
            left: p.x,
            top: p.y,
            width: p.w,
            height: p.h,
            background: 'var(--sheet)',
            outline: '1px solid var(--chrome-line)',
            boxShadow: '0 1px 2px rgba(0,0,0,0.08), 0 12px 32px rgba(0,0,0,0.10)',
          }}
          data-page={p.number}
          data-page-width={A4_PAGE_WIDTH}
          data-page-height={A4_PAGE_HEIGHT}
        >
          <div
            className="absolute"
            style={{
              left: PAGE_MARGIN,
              top: PAGE_MARGIN,
              right: PAGE_MARGIN,
              bottom: PAGE_MARGIN,
              border: '1px dashed var(--grid-dk)',
            }}
          />
          <div
            className="absolute math-input tabular-nums"
            style={{
              left: 0,
              right: 0,
              bottom: 18,
              textAlign: 'center',
              fontSize: 11,
              letterSpacing: '0.08em',
              color: 'var(--ink-soft)',
              opacity: 0.6,
            }}
          >
            {p.number}
          </div>
        </div>
      ))}
    </div>
  );
}
