/**
 * PageOverlay — режим страниц A4 поверх бесконечного холста.
 *
 * Рисуется внутри трансформированного слоя (мировые координаты), поэтому
 * листы двигаются и масштабируются вместе с блоками. Это именно сетка A4:
 * она покрывает видимую область в любую сторону панорамы и не зависит от
 * содержимого листа. Включается/выключается в меню «Вид» → «Страницы A4».
 */
import { useMemo } from 'react';
import type { MathBlockData } from '../engine/dependencies';
import {
  A4_PAGE_HEIGHT,
  A4_PAGE_WIDTH,
  contentBounds,
  pagesForBounds,
  pagesInView,
} from '../lib/pages';
import { estBlockHeight, viewportRect } from '../lib/viewport';

interface Props {
  blocks: MathBlockData[];
  view: { x: number; y: number; k: number };
  size: { w: number; h: number };
}

export default function PageOverlay({ blocks, view, size }: Props) {
  const pages = useMemo(() => {
    const r = viewportRect(view, size, 0);
    // Ширина нумерации берётся из габаритов документа, чтобы номер страницы
    // не прыгал при панораме; сама сетка при этом бесконечная.
    const docGrid = pagesForBounds(
      contentBounds(
        blocks.map((b) => ({
          x: b.x,
          y: b.y,
          w: b.w,
          h: b.h ?? estBlockHeight(b),
        })),
      ),
    );
    return pagesInView({ x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 }, docGrid.cols, 240);
  }, [blocks, view, size]);

  return (
    <div
      className="absolute left-0 top-0 pointer-events-none print:hidden"
      aria-hidden="true"
      data-testid="page-overlay"
    >
      {pages.map((p) => (
        <div
          key={`${p.row}:${p.col}`}
          className="absolute"
          style={{
            left: p.x,
            top: p.y,
            width: p.w,
            height: p.h,
            background: 'var(--sheet)',
            outline: '1px solid var(--chrome-line)',
          }}
          data-page={p.number || undefined}
          data-page-col={p.col}
          data-page-row={p.row}
          data-page-width={A4_PAGE_WIDTH}
          data-page-height={A4_PAGE_HEIGHT}
        >
          {p.number > 0 && (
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
          )}
        </div>
      ))}
    </div>
  );
}
