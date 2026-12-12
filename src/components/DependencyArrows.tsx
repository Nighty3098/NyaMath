/**
 * DependencyArrows — SVG-слой связей «определение → использование».
 *
 * Рисуется внутри трансформированного слоя холста (мировые координаты),
 * ниже блоков: линии видны в промежутках и не мешают кликам. Показывается
 * при наведении на переменную и при выделении одного блока с определением.
 */
import { useMemo } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { arrowPath, depArrows } from '../lib/depArrows';

export default function DependencyArrows() {
  const blocks = useCanvasStore((s) => s.blocks);
  const hoveredVar = useCanvasStore((s) => s.hoveredVar);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const selectedVar =
    selectedIds.length === 1 ? (blocks[selectedIds[0] as string]?.definedVar ?? null) : null;
  const varName = hoveredVar ?? selectedVar;

  const arrows = useMemo(() => depArrows(blocks, varName), [blocks, varName]);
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
}
