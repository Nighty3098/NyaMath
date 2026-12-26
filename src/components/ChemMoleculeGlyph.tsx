/**
 * ChemMoleculeGlyph — переиспользуемая 2D-отрисовка модели молекулы/решётки
 * в системе координат родительского SVG (основная сцена или мини-превью в
 * карточке реакции). Чистый SVG без DOM-измерений: всё считается из габаритов.
 */
import { memo } from 'react';
import { contrastText, elementColor, elementRadius } from '../lib/chem/elements';
import { modelBounds, type MoleculeAtom, type MoleculeBond } from '../lib/chem/molecules';
import type { ChemColorScheme } from '../lib/chem/types';
import { formatCharge } from '../lib/chem/particles';

export interface GlyphArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Props {
  atoms: MoleculeAtom[];
  bonds: MoleculeBond[];
  scheme: ChemColorScheme;
  atomScale: number;
  showLabels: boolean;
  showCharges: boolean;
  showBonds: boolean;
  area: GlyphArea;
  mini?: boolean;
  selectedId?: string;
  onSelect?: (id: string) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface ScreenAtom {
  x: number;
  y: number;
  r: number;
  atom: MoleculeAtom;
  index: number;
  color: string;
}

function ChemMoleculeGlyphImpl({
  atoms,
  bonds,
  scheme,
  atomScale,
  showLabels,
  showCharges,
  showBonds,
  area,
  mini = false,
  selectedId,
  onSelect,
}: Props) {
  if (!atoms.length) return null;
  const b = modelBounds(atoms);
  const maxCov = atoms.reduce((m, a) => Math.max(m, Math.min(elementRadius(a.el), 1.1)), 0.4);
  const pad = maxCov * 0.72 + 0.15;
  const extentX = Math.max(0.45, b.spanX / 2 + pad);
  const extentY = Math.max(0.45, b.spanY / 2 + pad);
  const maxScale = mini ? 72 : 330;
  const scale = Math.min(area.w / (2 * extentX), area.h / (2 * extentY), maxScale);
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2;
  const rMin = mini ? 2.8 : 5;
  const rMax = mini ? 11 : 66;

  const pts: ScreenAtom[] = atoms.map((atom, index) => {
    const color = elementColor(atom.el, scheme);
    const r = clamp(Math.min(elementRadius(atom.el), 1.1) * scale * 0.58 * atomScale, rMin, rMax);
    return {
      x: cx + (atom.x - b.cx) * scale,
      y: cy - (atom.y - b.cy) * scale,
      r: mini ? Math.max(3, r * 0.86) : r,
      atom,
      index,
      color,
    };
  });

  const bw = mini ? clamp(scale * 0.07, 1.4, 2.8) : clamp(scale * 0.04, 2.2, 6);
  const bondLines: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    o: number;
    dash?: string;
  }[] = [];
  if (showBonds) {
    for (const bond of bonds) {
      const pa = pts[bond.a];
      const pb = pts[bond.b];
      if (!pa || !pb) continue;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const offs = bond.aromatic
        ? [0, 1]
        : bond.order === 2
          ? [-1, 1]
          : bond.order === 3
            ? [-1, 0, 1]
            : [0];
      const step = bond.order >= 2 ? bw * 0.95 + (mini ? 1 : 2.2) : bw * 0.95 + (mini ? 1 : 2.4);
      for (const k of offs) {
        const d = k * step;
        bondLines.push({
          x1: pa.x + nx * d,
          y1: pa.y + ny * d,
          x2: pb.x + nx * d,
          y2: pb.y + ny * d,
          w: bond.aromatic && k === 1 ? Math.max(1, bw * 0.55) : bw,
          o: bond.aromatic && k === 1 ? 0.55 : bond.aromatic ? 0.8 : 0.82,
          ...(bond.aromatic && k === 1 ? { dash: mini ? '2 2' : '5 4' } : {}),
        });
      }
    }
  }

  return (
    <g>
      {bondLines.map((l, k) => (
        <line
          key={`b${k}`}
          x1={l.x1}
          y1={l.y1}
          x2={l.x2}
          y2={l.y2}
          stroke="var(--ink-soft)"
          strokeWidth={l.w}
          strokeLinecap="round"
          opacity={l.o}
          strokeDasharray={l.dash}
        />
      ))}
      {pts.map((p) => {
        const sel = !mini && selectedId === `a:${p.index}`;
        const canClick = !mini && !!onSelect;
        const txt = contrastText(p.color);
        const symFont = mini ? clamp(p.r * 0.95, 6.5, 10) : clamp(p.r * 1.08, 12, 26);
        const showSym = showLabels && (mini ? p.r >= 6.2 : true);
        return (
          <g
            key={p.index}
            style={canClick ? { cursor: 'pointer' } : undefined}
            onClick={
              canClick
                ? (e) => {
                    e.stopPropagation();
                    onSelect?.(`a:${p.index}`);
                  }
                : undefined
            }
          >
            <title>
              {p.atom.el}
              {p.atom.charge ? ` (${formatCharge(p.atom.charge)})` : ''} · #{p.index + 1}
            </title>
            {sel && (
              <circle
                cx={p.x}
                cy={p.y}
                r={p.r + 6}
                fill="none"
                stroke="var(--accent-line)"
                strokeWidth={3}
                opacity={0.95}
              />
            )}
            <circle
              cx={p.x}
              cy={p.y}
              r={p.r}
              fill={p.color}
              stroke={sel ? 'var(--accent-line)' : 'rgba(0,0,0,0.32)'}
              strokeWidth={mini ? 0.8 : 1.2}
            />
            {!mini && (
              <ellipse
                cx={p.x - p.r * 0.3}
                cy={p.y - p.r * 0.34}
                rx={p.r * 0.3}
                ry={p.r * 0.18}
                fill="#ffffff"
                opacity={0.16}
                pointerEvents="none"
              />
            )}
            {showSym && (
              <text
                x={p.x}
                y={p.y}
                dy="0.35em"
                textAnchor="middle"
                fontSize={symFont}
                fontWeight={700}
                fill={txt}
                pointerEvents="none"
                style={{ userSelect: 'none' }}
              >
                {p.atom.el}
              </text>
            )}
            {showCharges &&
              p.atom.charge !== undefined &&
              p.atom.charge !== 0 &&
              p.r >= (mini ? 7.5 : 0) && (
                <g pointerEvents="none">
                  <circle
                    cx={p.x + p.r * 0.72}
                    cy={p.y - p.r * 0.72}
                    r={mini ? 4.6 : clamp(p.r * 0.36, 8, 13)}
                    fill="var(--accent-line)"
                    stroke="var(--sheet)"
                    strokeWidth={1}
                  />
                  <text
                    x={p.x + p.r * 0.72}
                    y={p.y - p.r * 0.72}
                    dy="0.35em"
                    textAnchor="middle"
                    fontSize={mini ? 5.8 : clamp(p.r * 0.5, 8, 11)}
                    fontWeight={700}
                    fill="var(--on-accent)"
                  >
                    {p.atom.charge > 0 ? `+${p.atom.charge}` : `−${Math.abs(p.atom.charge)}`}
                  </text>
                </g>
              )}
          </g>
        );
      })}
    </g>
  );
}

export default memo(ChemMoleculeGlyphImpl);
