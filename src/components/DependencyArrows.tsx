/**
 * DependencyArrows — SVG-слой связей «определение → использование».
 *
 * Рисуется внутри трансформированного слоя холста (мировые координаты),
 * ниже блоков: линии видны в промежутках и не мешают кликам. Показывается
 * при наведении на переменную и при выделении одного блока с определением.
 * Ширина/высота берутся из реального DOM-блока (offsetWidth/Height не
 * зависят от CSS-transform холста), иначе стрелка начиналась бы у края
 * воображаемой 640-пиксельной рамки.
 */
import { memo, useMemo } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { arrowPath, depArrows } from '../lib/depArrows';

const DependencyArrowsSvg = memo(function DependencyArrowsSvg({ varName }: { varName: string }) {
  const blocks = useCanvasStore((s) => s.blocks);

  /**
   * Реальные размеры регионов на холсте (мировые px, без масштаба вьюпорта).
   * Читаем offsetWidth/Height при рендере: блоки к этому моменту уже в DOM,
   * а состояние хранить не нужно (иначе лишний каскадный рендер из эффекта).
   */
  const sized = useMemo(() => {
    if (typeof document === 'undefined') return blocks;
    // Один запрос по DOM вместо querySelector на каждый блок (было O(n²)).
    const els = new Map<string, HTMLElement>();
    document.querySelectorAll<HTMLElement>('[data-block-id]').forEach((el) => {
      const id = el.dataset.blockId;
      if (id) els.set(id, el);
    });
    const out: typeof blocks = {};
    for (const [id, b] of Object.entries(blocks)) {
      const el = els.get(id);
      out[id] =
        el && el.offsetWidth > 0 && el.offsetHeight > 0
          ? { ...b, w: el.offsetWidth, h: el.offsetHeight }
          : b;
    }
    return out;
  }, [blocks]);

  const arrows = useMemo(() => depArrows(sized, varName), [sized, varName]);
  if (!arrows.length) return null;

  return (
    <svg
      className="absolute left-0 top-0 overflow-visible pointer-events-none print:hidden"
      width={1}
      height={1}
      style={{ zIndex: 4 }}
      aria-hidden="true"
      data-testid="dep-arrows"
    >
      <defs>
        <marker
          id="dep-arrow-head"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0,0 L8,4 L0,8 Z" fill="var(--accent-line)" />
        </marker>
      </defs>
      {arrows.map((a) => {
        const p = arrowPath(a.from, a.to);
        return (
          <g key={a.id} opacity={0.62}>
            <path
              d={p.d}
              fill="none"
              stroke="var(--accent-line)"
              strokeWidth={1.5}
              strokeDasharray="6 4"
              markerEnd="url(#dep-arrow-head)"
            />
            {arrows.length <= 6 && (
              <text
                x={p.labelX}
                y={p.labelY - 4}
                fontSize={10}
                fill="var(--accent-line)"
                textAnchor="middle"
              >
                {a.varName}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
});

/**
 * Внешняя оболочка подписана только на имя активной переменной (примитив):
 * без наведения/выделения блока с определением правки листа не перерисовывают
 * слой стрелок и не сканируют DOM.
 */
export default memo(function DependencyArrows() {
  const hoveredVar = useCanvasStore((s) => s.hoveredVar);
  const selectedVar = useCanvasStore((s) => {
    if (s.selectedIds.length !== 1) return null;
    return s.blocks[s.selectedIds[0] as string]?.definedVar ?? null;
  });
  const varName = hoveredVar ?? selectedVar;
  if (!varName) return null;
  return <DependencyArrowsSvg varName={varName} />;
});
