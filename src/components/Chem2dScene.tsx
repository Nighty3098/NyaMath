/**
 * Chem2dScene — 2D SVG-сцены визуализатора: вещества/кристаллы, реакции и
 * граф частиц Стандартной модели. Компонент чистый (без Three.js), получает
 * конфигурацию и колбэк выбора; клики сохраняются в ChemConfig.selectedId.
 */
import { memo } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { t, type StrKey } from '../i18n';
import {
  contrastText,
  elementColor,
  elementName,
  parseFormula,
  prettyFormula,
} from '../lib/chem/elements';
import { formulaModel, type ResolvedSubstance } from '../lib/chem/molecules';
import type { ReactionEntry, ReactionSpecies, ReactionType } from '../lib/chem/reactions';
import {
  filterParticles,
  formatCharge,
  layoutParticles2d,
  visibleParticleLinks,
  type ForceKind,
  type ParticleGroup,
  type ParticleLink,
} from '../lib/chem/particles';
import type { ChemColorScheme, ChemConfig } from '../lib/chem/types';
import ChemMoleculeGlyph from './ChemMoleculeGlyph';

interface Props {
  cfg: ChemConfig;
  sub: ResolvedSubstance;
  reaction: ReactionEntry;
  onSelect: (id: string) => void;
}

const FORCE_COLOR: Record<ForceKind, string> = {
  strong: '#ff6b6b',
  electromagnetic: '#ffd43b',
  weak: '#4dabf7',
  higgs: '#c77dff',
};

const FORCE_LABEL: Record<ForceKind, StrKey> = {
  strong: 'chem.force.strong',
  electromagnetic: 'chem.force.electromagnetic',
  weak: 'chem.force.weak',
  higgs: 'chem.force.higgs',
};

const GROUP_COLOR: Record<ChemColorScheme, Record<ParticleGroup, string>> = {
  cpk: { quark: '#ff6b6b', lepton: '#4dabf7', boson: '#ffd43b', composite: '#69db7c' },
  pastel: { quark: '#ffb3c1', lepton: '#a5d8ff', boson: '#ffe08a', composite: '#b2f2bb' },
  mono: { quark: '#9aa4b2', lepton: '#c2cad6', boson: '#7e8896', composite: '#aeb7c4' },
};

const GROUP_LABEL: Record<ParticleGroup, StrKey> = {
  quark: 'chem.group.quark',
  lepton: 'chem.group.lepton',
  boson: 'chem.group.boson',
  composite: 'chem.group.composite',
};

const FORCES: readonly ForceKind[] = ['strong', 'electromagnetic', 'weak', 'higgs'];

const REACTION_TYPE: Record<ReactionType, StrKey> = {
  combustion: 'chem.type.combustion',
  synthesis: 'chem.type.synthesis',
  decomposition: 'chem.type.decomposition',
  exchange: 'chem.type.exchange',
  redox: 'chem.type.redox',
  electrolysis: 'chem.type.electrolysis',
  biological: 'chem.type.biological',
  reversible: 'chem.type.reversible',
  custom: 'chem.type.custom',
};

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s;
}

/** Перенос длинной строки условий по словам/запятым (для стрелки реакции). */
function wrapText(s: string, maxChars: number): string[] {
  const parts = s
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(,\s*)/);
  const lines: string[] = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + p).length > maxChars && cur.trim()) {
      lines.push(cur.replace(/[,\s]+$/, ''));
      cur = p.trimStart();
    } else cur += p;
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines.length ? lines : [''];
}

function fmtDeltaH(v: number | null, lang: 'ru' | 'en'): string {
  if (v === null) return 'ΔH ?';
  const nf = new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 1 });
  const abs = nf.format(Math.abs(v));
  const sign = v < 0 ? '−' : v > 0 ? '+' : '';
  return `ΔH = ${sign}${abs} ${t('chem.energyUnit')}`;
}

/* ------------------------------ Вещества ------------------------------ */

function Substance2d({ cfg, sub, onSelect, lang }: Props & { lang: 'ru' | 'en' }) {
  if (sub.error || !sub.atoms.length) {
    const msg =
      sub.error === 'unknown-element'
        ? t('chem.err.unknown-element', { el: sub.errorToken ?? '?' })
        : sub.error === 'empty'
          ? t('chem.err.empty')
          : t('chem.err.syntax');
    return (
      <g>
        <rect
          x={20}
          y={20}
          width={960}
          height={580}
          rx={18}
          fill="var(--input-bg)"
          opacity={0.55}
        />
        <text
          x={500}
          y={284}
          textAnchor="middle"
          fontSize={36}
          fill="var(--danger)"
          fontWeight={700}
        >
          ⚠
        </text>
        <text x={500} y={326} textAnchor="middle" fontSize={19} fill="var(--ink)" fontWeight={600}>
          {msg}
        </text>
        <text x={500} y={356} textAnchor="middle" fontSize={13} fill="var(--faint)">
          {t('chem.formulaPh')}
        </text>
      </g>
    );
  }
  // Уникальные элементы для легенды (в порядке появления в модели)
  const counts = new Map<string, number>();
  for (const a of sub.atoms) counts.set(a.el, (counts.get(a.el) ?? 0) + 1);
  const legend = [...counts.entries()];
  const legendH = 42 + legend.length * 25;
  const showLegend = cfg.showLegend;
  const area = showLegend ? { x: 198, y: 16, w: 786, h: 590 } : { x: 24, y: 16, w: 952, h: 590 };

  return (
    <g>
      <rect x={0} y={0} width={1000} height={620} fill="transparent" onClick={() => onSelect('')} />
      <ChemMoleculeGlyph
        atoms={sub.atoms}
        bonds={sub.bonds}
        scheme={cfg.colorScheme}
        atomScale={cfg.atomScale}
        showLabels={cfg.showLabels}
        showCharges={cfg.showCharges}
        showBonds={cfg.showBonds}
        area={area}
        selectedId={cfg.selectedId}
        onSelect={onSelect}
      />
      {cfg.showLabels && (
        <g pointerEvents="none">
          <text
            x={984}
            y={34}
            textAnchor="end"
            fontSize={20}
            fontWeight={700}
            fill="var(--ink)"
            style={{ userSelect: 'none' }}
          >
            {prettyFormula(sub.formula)}
            {sub.approximate ? ' ≈' : ''}
          </text>
          <text
            x={984}
            y={52}
            textAnchor="end"
            fontSize={18}
            fill="var(--faint)"
            style={{ userSelect: 'none' }}
          >
            {lang === 'ru' ? sub.nameRu : sub.nameEn}
          </text>
        </g>
      )}
      {showLegend && (
        <g pointerEvents="none">
          <rect
            x={14}
            y={606 - legendH}
            width={170}
            height={legendH}
            rx={10}
            fill="var(--sheet)"
            opacity={0.92}
            stroke="var(--line)"
          />
          <text x={24} y={606 - legendH + 21} fontSize={15} fontWeight={700} fill="var(--faint)">
            {t('chem.legend.atoms').toUpperCase()}
          </text>
          {legend.map(([el, n], k) => {
            const y = 606 - legendH + 43 + k * 25;
            return (
              <g key={el}>
                <circle
                  cx={27}
                  cy={y - 3.5}
                  r={7}
                  fill={elementColor(el, cfg.colorScheme)}
                  stroke="rgba(0,0,0,0.3)"
                />
                <text x={42} y={y} fontSize={17} fill="var(--ink)">
                  {el} · {truncate(elementName(el), 12)}
                  {n > 1 ? ` ×${n}` : ''}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
}

/* ------------------------------ Реакции ------------------------------ */

function ReactionCard({
  species,
  side,
  index,
  x,
  y,
  w,
  h,
  cfg,
  lang,
  selected,
  onSelect,
}: {
  species: ReactionSpecies;
  side: 'L' | 'R';
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  cfg: ChemConfig;
  lang: 'ru' | 'en';
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const box = h >= 200 ? 152 : h - 16;
  const bx = x + 10;
  const by = y + (h - box) / 2;
  const tx = bx + box + 12;
  const model = formulaModel(species.formula);
  const catalog = model?.catalog ?? null;
  const name = lang === 'ru' ? species.nameRu : species.nameEn;
  const formulaPretty = prettyFormula(species.formula);
  const textW = Math.max(70, x + w - tx - 8);
  const maxChars = Math.max(8, Math.floor(textW / 7.4));
  const charge =
    model?.parsed?.molarMass != null ? Math.round(model.parsed.molarMass * 1000) / 1000 : null;
  return (
    <g
      style={{ cursor: 'pointer' }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(`sp:${side}:${index}`);
      }}
    >
      <title>
        {name} ({formulaPretty}) · {t('chem.molarMass')}: {charge ?? '?'} {t('chem.gPerMol')}
      </title>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={15}
        fill="var(--sheet)"
        opacity={0.78}
        stroke={selected ? 'var(--accent-line)' : 'var(--line)'}
        strokeWidth={selected ? 2.6 : 1.2}
      />
      <rect x={bx} y={by} width={box} height={box} rx={11} fill="var(--input-bg)" opacity={0.78} />
      {catalog ? (
        <ChemMoleculeGlyph
          atoms={catalog.atoms}
          bonds={catalog.bonds}
          scheme={cfg.colorScheme}
          atomScale={Math.min(1.05, cfg.atomScale)}
          showLabels={cfg.showLabels}
          showCharges={false}
          showBonds={cfg.showBonds}
          area={{ x: bx + 4, y: by + 4, w: box - 8, h: box - 8 }}
          mini
        />
      ) : (
        <text
          x={bx + box / 2}
          y={by + box / 2}
          dy="0.35em"
          textAnchor="middle"
          fontSize={formulaPretty.length > 7 ? 14 : 19}
          fontWeight={700}
          fill="var(--accent-line)"
          style={{ userSelect: 'none' }}
        >
          {formulaPretty}
        </text>
      )}
      <circle
        cx={bx + 2}
        cy={by + 2}
        r={13}
        fill="var(--accent-line)"
        stroke="var(--sheet)"
        strokeWidth={2}
      />
      <text
        x={bx + 2}
        y={by + 2}
        dy="0.35em"
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
        fill="var(--on-accent)"
        style={{ userSelect: 'none' }}
      >
        ×{species.coefficient}
      </text>
      <text
        x={tx}
        y={y + h / 2 - 18}
        fontSize={h >= 200 ? 21 : 18}
        fontWeight={700}
        fill="var(--ink)"
        style={{ userSelect: 'none' }}
      >
        {formulaPretty}
      </text>
      <text
        x={tx}
        y={y + h / 2 + 3}
        fontSize={11.5}
        fill="var(--ink-soft)"
        style={{ userSelect: 'none' }}
      >
        <title>{name}</title>
        {truncate(name, maxChars)}
      </text>
      <g>
        <rect
          x={tx}
          y={y + h / 2 + 13}
          width={t(`chem.state.${species.state}`).length * 6.2 + 14}
          height={18}
          rx={9}
          fill="var(--accent-soft)"
        />
        <text
          x={tx + 7}
          y={y + h / 2 + 25.5}
          fontSize={10.5}
          fill="var(--accent-line)"
          style={{ userSelect: 'none' }}
        >
          {t(`chem.state.${species.state}`)}
        </text>
      </g>
    </g>
  );
}

function Reaction2d({ cfg, reaction, onSelect, lang }: Props & { lang: 'ru' | 'en' }) {
  const maxSide = Math.max(reaction.left.length, reaction.right.length, 1);
  const top = 26;
  const bottom = 520;
  const gap = 16;
  const cardH = Math.min(230, (bottom - top - gap * (maxSide - 1)) / maxSide);
  const cardW = 310;
  const leftX = 20;
  const rightX = 670;
  const stackH = (n: number) => n * cardH + Math.max(0, n - 1) * gap;
  const leftY0 = top + (bottom - top - stackH(reaction.left.length)) / 2;
  const rightY0 = top + (bottom - top - stackH(reaction.right.length)) / 2;
  const yArrow = (top + bottom) / 2;
  const delta = reaction.deltaH;
  const energyColor = delta === null ? 'var(--ink-soft)' : delta < 0 ? '#ff9f0a' : '#4dabf7';
  const energyText = fmtDeltaH(delta, lang);
  const kindText =
    delta === null
      ? t(REACTION_TYPE[reaction.type])
      : `${t(REACTION_TYPE[reaction.type])} · ${t(delta < 0 ? 'chem.exo' : delta > 0 ? 'chem.endo' : 'chem.noSelection')}`;
  const condLines = wrapText(lang === 'ru' ? reaction.conditionsRu : reaction.conditionsEn, 22);
  const arrowColor = 'var(--accent-line)';
  const ax1 = leftX + cardW + 22;
  const ax2 = rightX - 22;

  // Легенда элементов внизу (если включена)
  const els: string[] = [];
  const addEls = (list: ReactionSpecies[]) => {
    for (const s of list) {
      try {
        for (const el of parseFormula(s.formula).order) if (!els.includes(el)) els.push(el);
      } catch {
        /* ignore */
      }
    }
  };
  addEls(reaction.left);
  addEls(reaction.right);

  return (
    <g>
      <rect x={0} y={0} width={1000} height={620} fill="transparent" onClick={() => onSelect('')} />
      {reaction.left.map((s, i) => (
        <ReactionCard
          key={`L${i}`}
          species={s}
          side="L"
          index={i}
          x={leftX}
          y={leftY0 + i * (cardH + gap)}
          w={cardW}
          h={cardH}
          cfg={cfg}
          lang={lang}
          selected={cfg.selectedId === `sp:L:${i}`}
          onSelect={onSelect}
        />
      ))}
      {reaction.right.map((s, i) => (
        <ReactionCard
          key={`R${i}`}
          species={s}
          side="R"
          index={i}
          x={rightX}
          y={rightY0 + i * (cardH + gap)}
          w={cardW}
          h={cardH}
          cfg={cfg}
          lang={lang}
          selected={cfg.selectedId === `sp:R:${i}`}
          onSelect={onSelect}
        />
      ))}
      {/* Стрелка реакции (для обратимых — две встречные) */}
      {reaction.reversible ? (
        <>
          <line
            x1={ax1}
            y1={yArrow - 9}
            x2={ax2 - 12}
            y2={yArrow - 9}
            stroke={arrowColor}
            strokeWidth={5}
            strokeLinecap="round"
          />
          <polygon
            points={`${ax2},${yArrow - 9} ${ax2 - 16},${yArrow - 17} ${ax2 - 16},${yArrow - 1}`}
            fill={arrowColor}
          />
          <line
            x1={ax2}
            y1={yArrow + 9}
            x2={ax1 + 12}
            y2={yArrow + 9}
            stroke={arrowColor}
            strokeWidth={5}
            strokeLinecap="round"
          />
          <polygon
            points={`${ax1},${yArrow + 9} ${ax1 + 16},${yArrow + 1} ${ax1 + 16},${yArrow + 17}`}
            fill={arrowColor}
          />
        </>
      ) : (
        <>
          <line
            x1={ax1}
            y1={yArrow}
            x2={ax2 - 12}
            y2={yArrow}
            stroke={arrowColor}
            strokeWidth={6}
            strokeLinecap="round"
          />
          <polygon
            points={`${ax2},${yArrow} ${ax2 - 18},${yArrow - 10} ${ax2 - 18},${yArrow + 10}`}
            fill={arrowColor}
          />
        </>
      )}
      {condLines.map((ln, k) => (
        <text
          key={k}
          x={(ax1 + ax2) / 2}
          y={yArrow - 34 - (condLines.length - 1 - k) * 16}
          textAnchor="middle"
          fontSize={12}
          fill="var(--ink-soft)"
          style={{ userSelect: 'none' }}
        >
          {ln}
        </text>
      ))}
      <text
        x={(ax1 + ax2) / 2}
        y={yArrow + (reaction.reversible ? 42 : 38)}
        textAnchor="middle"
        fontSize={15}
        fontWeight={700}
        fill={energyColor}
        style={{ userSelect: 'none' }}
      >
        {energyText}
      </text>
      <text
        x={(ax1 + ax2) / 2}
        y={yArrow + (reaction.reversible ? 61 : 57)}
        textAnchor="middle"
        fontSize={11.5}
        fill="var(--ink-soft)"
        style={{ userSelect: 'none' }}
      >
        {kindText}
      </text>
      <text
        x={(ax1 + ax2) / 2}
        y={yArrow + (reaction.reversible ? 80 : 76)}
        textAnchor="middle"
        fontSize={10.5}
        fill="var(--faint)"
        style={{ userSelect: 'none' }}
      >
        {reaction.reversible ? '⇄' : '→'} {lang === 'ru' ? reaction.titleRu : reaction.titleEn}
      </text>
      {cfg.showLegend && els.length > 0 && (
        <g pointerEvents="none">
          <rect
            x={14}
            y={584}
            width={972}
            height={30}
            rx={10}
            fill="var(--sheet)"
            opacity={0.9}
            stroke="var(--line)"
          />
          <text x={26} y={603} fontSize={10.5} fontWeight={700} fill="var(--faint)">
            {t('chem.legend.atoms').toUpperCase()}
          </text>
          {(() => {
            let x = 118;
            return els.slice(0, 14).map((el) => {
              const cx = x;
              x += 16 + el.length * 7.2 + 10;
              return (
                <g key={el}>
                  <circle
                    cx={cx}
                    cy={599}
                    r={5}
                    fill={elementColor(el, cfg.colorScheme)}
                    stroke="rgba(0,0,0,0.3)"
                  />
                  <text x={cx + 9} y={603} fontSize={11} fill="var(--ink)">
                    {el}
                  </text>
                </g>
              );
            });
          })()}
        </g>
      )}
    </g>
  );
}

/* ------------------------------ Частицы ------------------------------ */

const PARTICLE_VB = { w: 1000, h: 712 };

function Particles2d({ cfg, onSelect, lang }: Props & { lang: 'ru' | 'en' }) {
  const visible = filterParticles(cfg.particleGroup, cfg.showAntiparticles);
  const layout = layoutParticles2d(visible);
  const visibleIds = new Set(visible.map((p) => p.id));
  const links = visibleParticleLinks(visibleIds, cfg.activeForces);
  const selected = layout.has(cfg.selectedId) ? cfg.selectedId : '';
  const selLinks = selected ? links.filter((l) => l.from === selected || l.to === selected) : [];
  const selLinkSet = new Set(selLinks.map((l) => l.id));
  const r0 = (g: ParticleGroup) => (g === 'composite' ? 16 : 14);
  const scheme = GROUP_COLOR[cfg.colorScheme];

  const edgeOpacity = (l: ParticleLink): number => {
    if (selected) return selLinkSet.has(l.id) ? 0.95 : 0.07;
    return l.relation === 'composition' ? 0.32 : l.relation === 'decay' ? 0.2 : 0.17;
  };
  const edgeDash = (l: ParticleLink): string | undefined =>
    l.relation === 'composition' ? '7 5' : l.relation === 'decay' ? '1.5 5' : undefined;

  return (
    <g>
      <rect
        x={0}
        y={0}
        width={PARTICLE_VB.w}
        height={PARTICLE_VB.h}
        fill="transparent"
        onClick={() => onSelect('')}
      />
      {/* Рёбра */}
      <g pointerEvents="none">
        {links.map((l) => {
          const a = layout.get(l.from);
          const b = layout.get(l.to);
          if (!a || !b || !l.force) return null;
          const color = FORCE_COLOR[l.force];
          const hl = selected && selLinkSet.has(l.id);
          return (
            <line
              key={l.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={color}
              strokeWidth={hl ? 2.6 : 1.2}
              strokeOpacity={edgeOpacity(l)}
              strokeDasharray={edgeDash(l)}
              strokeLinecap={l.relation === 'decay' ? 'round' : 'butt'}
            />
          );
        })}
      </g>
      {/* Узлы */}
      {visible.map((p) => {
        const pos = layout.get(p.id);
        if (!pos) return null;
        const r = r0(p.group);
        const color = scheme[p.group];
        const isSel = selected === p.id;
        const name = lang === 'ru' ? p.nameRu : p.nameEn;
        const badgeFont = 8.5;
        return (
          <g
            key={p.id}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(p.id);
            }}
          >
            <title>
              {name} ({p.symbol}) · {t('chem.charge')}: {formatCharge(p.charge)} · {t('chem.spin')}:{' '}
              {p.spin}
            </title>
            {isSel && (
              <circle
                cx={pos.x}
                cy={pos.y}
                r={r + 9}
                fill="none"
                stroke="var(--accent-line)"
                strokeWidth={4}
                opacity={0.25}
              />
            )}
            {isSel && (
              <circle
                cx={pos.x}
                cy={pos.y}
                r={r + 5}
                fill="none"
                stroke="var(--accent-line)"
                strokeWidth={2.6}
              />
            )}
            <circle
              cx={pos.x}
              cy={pos.y}
              r={r}
              fill={color}
              fillOpacity={p.antiparticle ? 0.32 : 0.95}
              stroke={p.antiparticle ? color : 'rgba(0,0,0,0.35)'}
              strokeWidth={p.antiparticle ? 2 : 1.2}
              strokeDasharray={p.antiparticle ? '4 2.5' : undefined}
            />
            <text
              x={pos.x}
              y={pos.y}
              dy="0.36em"
              textAnchor="middle"
              fontSize={p.symbol.length > 2 ? 9.5 : p.symbol.length === 2 ? 11 : 12.5}
              fontWeight={700}
              fill={p.antiparticle ? 'var(--ink)' : contrastText(color)}
              pointerEvents="none"
              style={{ userSelect: 'none' }}
            >
              {p.symbol}
            </text>
            {cfg.showLabels && (
              <text
                x={pos.x}
                y={pos.y + r + 14}
                textAnchor="middle"
                fontSize={10}
                fill={isSel ? 'var(--ink)' : 'var(--ink-soft)'}
                pointerEvents="none"
                style={{ userSelect: 'none' }}
              >
                {truncate(name, 15)}
              </text>
            )}
            {cfg.showCharges && p.charge !== 0 && (
              <g pointerEvents="none">
                <circle
                  cx={pos.x + r * 0.78}
                  cy={pos.y - r * 0.78}
                  r={9}
                  fill="var(--sheet)"
                  stroke={FORCE_COLOR.electromagnetic}
                  strokeWidth={1.2}
                />
                <text
                  x={pos.x + r * 0.78}
                  y={pos.y - r * 0.78}
                  dy="0.35em"
                  textAnchor="middle"
                  fontSize={badgeFont}
                  fontWeight={700}
                  fill="var(--ink)"
                  style={{ userSelect: 'none' }}
                >
                  {formatCharge(p.charge).replace('−', '-')}
                </text>
              </g>
            )}
          </g>
        );
      })}
      {/* Легенда */}
      {cfg.showLegend && (
        <g pointerEvents="none">
          <rect
            x={12}
            y={646}
            width={976}
            height={56}
            rx={11}
            fill="var(--sheet)"
            opacity={0.92}
            stroke="var(--line)"
          />
          <text x={24} y={665} fontSize={10} fontWeight={700} fill="var(--faint)">
            {t('chem.legend.forces').toUpperCase()}
          </text>
          {(() => {
            let x = 148;
            return FORCES.map((f) => {
              const active = cfg.activeForces.includes(f);
              const el = (
                <g key={f} opacity={active ? 1 : 0.35}>
                  <line
                    x1={x}
                    y1={661.5}
                    x2={x + 22}
                    y2={661.5}
                    stroke={FORCE_COLOR[f]}
                    strokeWidth={2.6}
                    strokeLinecap="round"
                  />
                  <text x={x + 28} y={665} fontSize={10.5} fill="var(--ink)">
                    {t(FORCE_LABEL[f])}
                  </text>
                </g>
              );
              x += 34 + t(FORCE_LABEL[f]).length * 5.4 + 12;
              return el;
            });
          })()}
          <text x={24} y={687} fontSize={10} fontWeight={700} fill="var(--faint)">
            {t('chem.legend.groups').toUpperCase()}
          </text>
          {(() => {
            let x = 104;
            return (['quark', 'lepton', 'boson', 'composite'] as ParticleGroup[]).map((g) => {
              const el = (
                <g key={g}>
                  <circle cx={x} cy={683.5} r={6} fill={scheme[g]} stroke="rgba(0,0,0,0.3)" />
                  <text x={x + 11} y={687} fontSize={10.5} fill="var(--ink)">
                    {t(GROUP_LABEL[g])}
                  </text>
                </g>
              );
              x += 24 + t(GROUP_LABEL[g]).length * 5.6 + 8;
              return el;
            });
          })()}
          {(() => {
            const items: { style: string; dash?: string; label: StrKey }[] = [
              { style: 'solid', label: 'chem.legend.solid' },
              { style: 'dash', dash: '6 4', label: 'chem.legend.dashed' },
              { style: 'dot', dash: '1.5 4', label: 'chem.legend.dotted' },
            ];
            let x = 520;
            return items.map((it) => {
              const el = (
                <g key={it.label}>
                  <line
                    x1={x}
                    y1={683.5}
                    x2={x + 24}
                    y2={683.5}
                    stroke="var(--ink-soft)"
                    strokeWidth={2}
                    strokeDasharray={it.dash}
                    strokeLinecap={it.style === 'dot' ? 'round' : 'butt'}
                  />
                  <text x={x + 30} y={687} fontSize={10.5} fill="var(--ink-soft)">
                    {t(it.label)}
                  </text>
                </g>
              );
              x += 38 + t(it.label).length * 5.4 + 14;
              return el;
            });
          })()}
        </g>
      )}
      {visible.length === 0 && (
        <text x={500} y={320} textAnchor="middle" fontSize={16} fill="var(--faint)">
          {t('chem.particles.empty')}
        </text>
      )}
    </g>
  );
}

/* ------------------------------ Экспорт ------------------------------ */

function Chem2dSceneImpl({ cfg, sub, reaction, onSelect }: Props) {
  const lang = useCanvasStore((s) => s.lang);
  const vb = {
    w: cfg.scene === 'particles' ? PARTICLE_VB.w : 1000,
    h: cfg.scene === 'particles' ? PARTICLE_VB.h : 620,
  };
  return (
    <svg
      viewBox={`0 0 ${vb.w} ${vb.h}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={t('chem.aria')}
      className="block rounded-lg border border-[var(--line)] select-none"
      style={{ background: 'var(--input-bg)' }}
      onClick={(e) => e.stopPropagation()}
    >
      {cfg.scene === 'substance' ? (
        <Substance2d cfg={cfg} sub={sub} reaction={reaction} onSelect={onSelect} lang={lang} />
      ) : cfg.scene === 'reaction' ? (
        <Reaction2d cfg={cfg} sub={sub} reaction={reaction} onSelect={onSelect} lang={lang} />
      ) : (
        <Particles2d cfg={cfg} sub={sub} reaction={reaction} onSelect={onSelect} lang={lang} />
      )}
    </svg>
  );
}

export default memo(Chem2dSceneImpl);
