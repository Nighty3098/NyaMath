/**
 * PageOverlay — режим страниц A4 поверх бесконечного холста.
 *
 * Рисуется внутри трансформированного слоя (мировые координаты), поэтому
 * листы двигаются и масштабируются вместе с блоками. Это именно сетка A4:
 * она покрывает видимую область в любую сторону панорамы и не зависит от
 * содержимого листа. Включается/выключается в меню «Вид» → «Страницы A4».
 */
import { useMemo } from 'react';
import { A4_PAGE_HEIGHT, A4_PAGE_WIDTH, pagesInView } from '../lib/pages';
import { viewportRect } from '../lib/viewport';

interface Props {
  view: { x: number; y: number; k: number };
  size: { w: number; h: number };
}

export default function PageOverlay({ view, size }: Props) {
  const pages = useMemo(() => {
    const r = viewportRect(view, size, 0);
    return pagesInView({ x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 }, 1, 240);
  }, [view, size]);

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
          data-page-col={p.col}
          data-page-row={p.row}
          data-page-width={A4_PAGE_WIDTH}
          data-page-height={A4_PAGE_HEIGHT}
        />
      ))}
    </div>
  );
}
