/**
 * ChemBlockView — интерактивный химико-физический визуализатор на холсте.
 *
 * Блок не участвует в расчётах: вся конфигурация хранится в block.chem
 * (ChemConfig) и обновляется через updatePlot без пересчёта листа.
 * 2D-сцена — чистый SVG (Chem2dScene), 3D — лениво подгружаемый Three.js
 * (Chem3dScene). Панель на блоке и инспектор дают полную настройку сцены:
 * вещество/кристалл/своя формула, реакция, семейство частиц, взаимодействия,
 * подписи, связи, заряды, легенда, цвета, масштаб, античастицы и автовращение.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { MathBlockData } from '../engine/dependencies';
import { useCanvasStore } from '../store/canvasStore';
import { t, type StrKey } from '../i18n';
import {
  CHEM_COLOR_SCHEMES,
  CHEM_FORCES,
  CHEM_MODES,
  CHEM_SCENES,
  PARTICLE_GROUPS,
  normalizeChemConfig,
  type ChemColorScheme,
  type ChemConfig,
  type ChemForce,
  type ChemMode,
  type ChemScene,
  type ParticleGroupFilter,
} from '../lib/chem/types';
import {
  contrastText,
  elementColor,
  elementName,
  elementWeight,
  prettyFormula,
  tryParseFormula,
} from '../lib/chem/elements';
import {
  SUBSTANCES,
  findMoleculeByFormula,
  resolveSubstance,
  type MoleculeCategory,
  type ResolvedSubstance,
} from '../lib/chem/molecules';
import {
  REACTIONS,
  balanceReactionEquation,
  findReaction,
  type ReactionBalanceError,
  type ReactionEntry,
  type SpeciesState,
} from '../lib/chem/reactions';
import {
  filterParticles,
  findParticle,
  formatCharge,
  formatParticleMass,
  formatSpin,
  particleConnections,
  type ForceKind,
  type ParticleEntry,
  type ParticleGroup,
} from '../lib/chem/particles';
import { useRegionDrag, useRegionResize } from './useRegionDrag';
import { ICopy, IField, IGrip, IX } from './Icon';
import Chem2dScene from './Chem2dScene';

const Chem3dScene = lazy(() => import('./Chem3dScene'));

const DEFAULT_W = 640;
const DEFAULT_H = 680;
const MIN_SCENE_H = 220;

const SCENE_KEY: Record<ChemScene, StrKey> = {
  substance: 'chem.scene.substance',
  reaction: 'chem.scene.reaction',
  particles: 'chem.scene.particles',
};
const MODE_KEY: Record<ChemMode, StrKey> = {
  '2d': 'chem.mode.2d',
  '3d': 'chem.mode.3d',
};
const SCHEME_KEY: Record<ChemColorScheme, StrKey> = {
  cpk: 'chem.scheme.cpk',
  pastel: 'chem.scheme.pastel',
  mono: 'chem.scheme.mono',
};
const GROUP_KEY: Record<ParticleGroupFilter, StrKey> = {
  all: 'chem.group.all',
  quark: 'chem.group.quark',
  lepton: 'chem.group.lepton',
  boson: 'chem.group.boson',
  composite: 'chem.group.composite',
};
const FORCE_KEY: Record<ChemForce, StrKey> = {
  strong: 'chem.force.strong',
  electromagnetic: 'chem.force.electromagnetic',
  weak: 'chem.force.weak',
  higgs: 'chem.force.higgs',
};
const FORCE_COLOR: Record<ChemForce, string> = {
  strong: '#ff6b6b',
  electromagnetic: '#ffd43b',
  weak: '#4dabf7',
  higgs: '#c77dff',
};
const FORCE_ORDER: readonly ForceKind[] = ['strong', 'electromagnetic', 'weak', 'higgs'];
const PKIND_KEY: Record<ParticleEntry['kind'], StrKey> = {
  fermion: 'chem.pkind.fermion',
  boson: 'chem.pkind.boson',
  meson: 'chem.pkind.meson',
  baryon: 'chem.pkind.baryon',
};
const STATE_KEY: Record<SpeciesState, StrKey> = {
  g: 'chem.state.g',
  l: 'chem.state.l',
  s: 'chem.state.s',
  aq: 'chem.state.aq',
};
const REACTION_ERROR_KEY: Record<ReactionBalanceError, StrKey> = {
  arrow: 'chem.reaction.error.arrow',
  species: 'chem.reaction.error.species',
  formula: 'chem.reaction.error.formula',
  unbalanceable: 'chem.reaction.error.unbalanceable',
  ambiguous: 'chem.reaction.error.ambiguous',
  coefficient: 'chem.reaction.error.coefficient',
};
const EMPTY_CUSTOM_REACTION: ReactionEntry = {
  id: 'custom',
  type: 'custom',
  titleRu: 'Пользовательская реакция',
  titleEn: 'Custom reaction',
  descriptionRu: 'Введите и сбалансируйте уравнение реакции.',
  descriptionEn: 'Enter and balance a reaction equation.',
  left: [],
  right: [],
  conditionsRu: 'Условия реакции не заданы.',
  conditionsEn: 'Reaction conditions not specified.',
  deltaH: null,
  reversible: false,
};
const CAT_KEY: Record<MoleculeCategory, StrKey> = {
  inorganic: 'chem.cat.inorganic',
  organic: 'chem.cat.organic',
  biomolecule: 'chem.cat.biomolecule',
  crystal: 'chem.cat.crystal',
  ion: 'chem.cat.ion',
};
const CATEGORY_ORDER: readonly MoleculeCategory[] = [
  'inorganic',
  'organic',
  'biomolecule',
  'crystal',
  'ion',
];
const SUBSTANCE_GROUPS = CATEGORY_ORDER.map((category) => ({
  category,
  items: SUBSTANCES.filter((m) => m.category === category),
})).filter((g) => g.items.length > 0);
const GROUP_COLORS: Record<ChemColorScheme, Record<ParticleGroup, string>> = {
  cpk: { quark: '#ff6b6b', lepton: '#4dabf7', boson: '#ffd43b', composite: '#69db7c' },
  pastel: { quark: '#ffb3c1', lepton: '#a5d8ff', boson: '#ffe08a', composite: '#b2f2bb' },
  mono: { quark: '#9aa4b2', lepton: '#c2cad6', boson: '#7e8896', composite: '#aeb7c4' },
};

const selectCls =
  'min-h-[30px] max-w-[230px] min-w-0 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg px-1.5 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--accent-line)] cursor-pointer';
const inputCls =
  'min-h-[30px] min-w-0 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--accent-line)] select-text';
const segBtn = (active: boolean) =>
  `inline-flex items-center justify-center min-h-[26px] px-2 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
    active
      ? 'bg-[var(--accent-line)] text-[var(--on-accent)]'
      : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'
  }`;
const iconBtnCls =
  'inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--line)] bg-[var(--input-bg)] text-[var(--ink-soft)] hover:border-[var(--accent-line)] hover:text-[var(--ink)] cursor-pointer';

function fmtNum(v: number, lang: 'ru' | 'en', digits = 3): string {
  return v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: digits });
}

function formatBaryon(v: number): string {
  if (Math.abs(v - 1 / 3) < 1e-6) return '1/3';
  if (Math.abs(v - 2 / 3) < 1e-6) return '2/3';
  return String(v);
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-[var(--ink-soft)] cursor-pointer select-none">
      <input
        type="checkbox"
        className="h-3.5 w-3.5 accent-[var(--accent-line)] cursor-pointer"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      {label}
    </label>
  );
}

/* ------------------------------ Карточка выбранного ------------------------------ */

interface DetailsProps {
  cfg: ChemConfig;
  sub: ResolvedSubstance;
  reaction: ReactionEntry;
  lang: 'ru' | 'en';
  onSelect: (id: string) => void;
}

function ChemDetails({ cfg, sub, reaction, lang, onSelect }: DetailsProps): ReactNode {
  let body: ReactNode = null;

  if (cfg.scene === 'substance') {
    const m = /^a:(\d+)$/.exec(cfg.selectedId);
    const idx = m ? Number(m[1]) : -1;
    const atom = idx >= 0 ? sub.atoms[idx] : undefined;
    if (!atom || sub.error) return null;
    const color = elementColor(atom.el, cfg.colorScheme);
    const weight = elementWeight(atom.el);
    const sameCount = sub.atoms.filter((a) => a.el === atom.el).length;
    const desc = lang === 'ru' ? sub.descriptionRu : sub.descriptionEn;
    body = (
      <>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-[12px] font-bold"
            style={{ background: color, color: contrastText(color) }}
          >
            {atom.el}
          </span>
          <span className="text-[12px] font-semibold text-[var(--ink)]">
            {lang === 'ru' ? `${elementName(atom.el)} (${atom.el})` : atom.el}
            {sameCount > 1 ? ` ×${sameCount}` : ''}
          </span>
          <span className="text-[10.5px] text-[var(--faint)]">#{idx + 1}</span>
          {atom.charge !== undefined && atom.charge !== 0 && (
            <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-line)]">
              {t('chem.charge')}: {formatCharge(atom.charge).replace('−', '-')}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10.5px] text-[var(--ink-soft)]">
          {weight !== undefined && <span>Aᵣ = {fmtNum(weight, lang, 3)}</span>}
          <span>{t('chem.atomsCount', { n: sub.atoms.length })}</span>
          <span>{t('chem.bondsCount', { n: sub.bonds.length })}</span>
          {sub.approximate && <span className="text-[var(--faint)]">{t('chem.approx')}</span>}
        </div>
        {desc && (
          <div className="truncate text-[10.5px] leading-4 text-[var(--faint)]" title={desc}>
            {desc}
          </div>
        )}
      </>
    );
  } else if (cfg.scene === 'reaction') {
    const m = /^sp:(L|R):(\d+)$/.exec(cfg.selectedId);
    if (!m) return null;
    const side = m[1] === 'L' ? reaction.left : reaction.right;
    const sp = side[Number(m[2])];
    if (!sp) return null;
    const parsed = tryParseFormula(sp.formula);
    const name = lang === 'ru' ? sp.nameRu : sp.nameEn;
    const desc = lang === 'ru' ? reaction.descriptionRu : reaction.descriptionEn;
    body = (
      <>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--accent-line)]">
            {prettyFormula(sp.formula)}
          </span>
          <span
            className="min-w-0 max-w-full truncate text-[12px] font-semibold text-[var(--ink)]"
            title={name}
          >
            {name}
          </span>
          <span className="text-[10px] text-[var(--faint)]">×{sp.coefficient}</span>
          <span className="rounded-md border border-[var(--line)] bg-[var(--sheet)] px-1.5 py-0.5 text-[10px] text-[var(--ink-soft)]">
            {t(STATE_KEY[sp.state])}
          </span>
        </div>
        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10.5px] text-[var(--ink-soft)]">
          <span>
            {t('chem.molarMass')}:{' '}
            {parsed ? `${fmtNum(parsed.molarMass, lang, 3)} ${t('chem.gPerMol')}` : '—'}
          </span>
          {parsed && (
            <span>
              {t('chem.atomsCount', { n: parsed.totalAtoms })} · {Object.keys(parsed.atoms).length}{' '}
              el.
            </span>
          )}
        </div>
        {desc && (
          <div className="truncate text-[10.5px] leading-4 text-[var(--faint)]" title={desc}>
            {desc}
          </div>
        )}
      </>
    );
  } else {
    const p = findParticle(cfg.selectedId);
    if (!p) return null;
    const visible = filterParticles(cfg.particleGroup, cfg.showAntiparticles).some(
      (x) => x.id === p.id,
    );
    if (!visible) return null;
    const conn = particleConnections(p.id);
    const color = GROUP_COLORS[cfg.colorScheme][p.group];
    const name = lang === 'ru' ? p.nameRu : p.nameEn;
    const desc = lang === 'ru' ? p.descriptionRu : p.descriptionEn;
    const byForce = new Map<ForceKind, { syms: string[]; total: number }>();
    for (const it of conn.interactions) {
      const other = findParticle(it.other)?.symbol ?? it.other;
      let g = byForce.get(it.force);
      if (!g) {
        g = { syms: [], total: 0 };
        byForce.set(it.force, g);
      }
      g.total++;
      if (!g.syms.includes(other) && g.syms.length < 8) g.syms.push(other);
    }
    body = (
      <>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-[11px] font-bold"
            style={{
              background: color,
              color: contrastText(color),
              border: p.antiparticle ? '1.5px dashed rgba(0,0,0,0.38)' : undefined,
              opacity: p.antiparticle ? 0.82 : 1,
            }}
          >
            {p.symbol}
          </span>
          <span className="text-[12px] font-semibold text-[var(--ink)]">{name}</span>
          <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-line)]">
            {t(GROUP_KEY[p.group])} · {t(PKIND_KEY[p.kind])}
          </span>
          <span className="text-[10.5px] text-[var(--ink-soft)]">
            {t('chem.charge')}: {formatCharge(p.charge).replace('−', '-')}
          </span>
          <span className="text-[10.5px] text-[var(--ink-soft)]">
            {t('chem.spin')}: {formatSpin(p.spin)}
          </span>
          <span className="text-[10.5px] text-[var(--ink-soft)]">
            {t('chem.massShort')}: {formatParticleMass(p, lang)}
          </span>
          {p.generation && (
            <span className="text-[10.5px] text-[var(--ink-soft)]">
              {t('chem.generation')}: {p.generation}
            </span>
          )}
          {p.baryon !== 0 && (
            <span className="text-[10.5px] text-[var(--ink-soft)]">
              B = {formatBaryon(p.baryon)}
            </span>
          )}
          {p.lepton !== 0 && (
            <span className="text-[10.5px] text-[var(--ink-soft)]">L = {p.lepton}</span>
          )}
        </div>
        {desc && (
          <div className="truncate text-[10.5px] leading-4 text-[var(--faint)]" title={desc}>
            {desc}
          </div>
        )}
        {byForce.size > 0 && (
          <div className="flex flex-col gap-0.5 text-[10.5px] text-[var(--ink-soft)]">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--faint)]">
              {t('chem.interactions')}
            </span>
            {FORCE_ORDER.map((f) => {
              const g = byForce.get(f);
              if (!g) return null;
              const title = `${t(FORCE_KEY[f])}: ${g.syms.join(' ')}${g.total > g.syms.length ? ` +${g.total - g.syms.length}` : ''}`;
              return (
                <div key={f} className="flex min-w-0 items-center gap-1.5" title={title}>
                  <span
                    className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: FORCE_COLOR[f] }}
                  />
                  <span className="shrink-0 text-[var(--faint)]">{t(FORCE_KEY[f])}:</span>
                  <span className="truncate font-mono">
                    {g.syms.join(' ')}
                    {g.total > g.syms.length ? ` +${g.total - g.syms.length}` : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {conn.constituents.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-1.5 text-[10.5px] text-[var(--ink-soft)]">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--faint)]">
              {t('chem.constituents')}:
            </span>
            <span className="font-mono">
              {conn.constituents
                .map((c) => `${c.count}×${findParticle(c.id)?.symbol ?? c.id}`)
                .join(' + ')}
            </span>
          </div>
        )}
        {conn.decays.length > 0 && (
          <div className="flex flex-col gap-0.5 text-[10.5px] text-[var(--ink-soft)]">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--faint)]">
              {t('chem.decays')}
            </span>
            {conn.decays.slice(0, 4).map((d, i) => {
              const to = d.to.map((id) => findParticle(id)?.symbol ?? id).join(' + ');
              const note = lang === 'ru' ? d.noteRu : d.noteEn;
              const title = `${p.symbol} → ${to}${note ? ` · ${note}` : ''}`;
              return (
                <div key={i} className="truncate" title={title}>
                  <span className="font-mono">
                    {p.symbol} → {to}
                  </span>
                  {note && <span className="text-[var(--faint)]"> · {note}</span>}
                </div>
              );
            })}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--line)] bg-[var(--input-bg)] px-2 py-1.5">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">{body}</div>
        <button
          type="button"
          className="shrink-0 rounded-md p-1 text-[var(--faint)] hover:text-[var(--ink)] cursor-pointer"
          title={t('ui.close')}
          aria-label={t('ui.close')}
          onClick={(e) => {
            e.stopPropagation();
            onSelect('');
          }}
        >
          <IX />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------ Блок ------------------------------ */

interface Props {
  block: MathBlockData;
  scale: number;
}

function ChemBlockView({ block, scale }: Props) {
  const removeBlock = useCanvasStore((s) => s.removeBlock);
  const duplicateBlock = useCanvasStore((s) => s.duplicateBlock);
  const updatePlot = useCanvasStore((s) => s.updatePlot);
  const select = useCanvasStore((s) => s.select);
  const toggleSelect = useCanvasStore((s) => s.toggleSelect);
  const selected = useCanvasStore((s) => s.selectedIds.includes(block.id));
  const lang = useCanvasStore((s) => s.lang);

  const boxRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const formulaRef = useRef<HTMLInputElement>(null);
  const formulaFocusedRef = useRef(false);
  const formulaSkipBlurRef = useRef(false);
  const formulaTimerRef = useRef<number | null>(null);

  const cfg = useMemo(() => normalizeChemConfig(block.chem), [block.chem]);
  const sub = useMemo(
    () => resolveSubstance(cfg.substanceId, cfg.customFormula),
    [cfg.substanceId, cfg.customFormula],
  );
  const balancedCustomReaction = useMemo(
    () => (cfg.customReaction ? balanceReactionEquation(cfg.customReaction) : null),
    [cfg.customReaction],
  );
  const reaction = useMemo(() => {
    if (cfg.reactionId !== 'custom') return findReaction(cfg.reactionId);
    if (!balancedCustomReaction?.ok) return EMPTY_CUSTOM_REACTION;
    const withNames = (species: ReactionEntry['left']) =>
      species.map((sp) => {
        const molecule = findMoleculeByFormula(sp.formula);
        return {
          ...sp,
          nameRu: molecule?.nameRu ?? sp.formula,
          nameEn: molecule?.nameEn ?? sp.formula,
          ...(molecule ? { catalogId: molecule.id } : {}),
        };
      });
    return {
      ...balancedCustomReaction.reaction,
      left: withNames(balancedCustomReaction.reaction.left),
      right: withNames(balancedCustomReaction.reaction.right),
    };
  }, [cfg.reactionId, balancedCustomReaction]);

  const pw = block.w ?? DEFAULT_W;
  const [chromeH, setChromeH] = useState(176);
  const [scaleDraft, setScaleDraft] = useState<number | null>(null);
  const [formulaDraft, setFormulaDraft] = useState(cfg.customFormula);
  const formulaDraftRef = useRef(formulaDraft);
  const [reactionDraftOverride, setReactionDraftOverride] = useState<string | null>(null);
  const reactionDraft = reactionDraftOverride ?? cfg.customReaction;
  const [reactionError, setReactionError] = useState<ReactionBalanceError | null>(null);

  const { onGripDown, onGripMove, onGripUp } = useRegionDrag(block.id, scale, false);
  const { onResizeDown, onResizeMove, onResizeUp } = useRegionResize(block.id, scale, boxRef, {
    height: true,
    minW: 360,
    maxW: 1200,
    minH: 380,
    maxH: 1600,
  });

  // Замер реальной высоты хрома: сцена занимает остаток высоты блока.
  useEffect(() => {
    const measure = () => {
      const h =
        (headRef.current?.offsetHeight ?? 0) +
        (detailRef.current?.offsetHeight ?? 0) +
        (footRef.current?.offsetHeight ?? 0) +
        18;
      setChromeH((prev) => (Math.abs(prev - h) > 0.5 ? h : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (headRef.current) ro.observe(headRef.current);
    if (detailRef.current) ro.observe(detailRef.current);
    if (footRef.current) ro.observe(footRef.current);
    return () => {
      ro.disconnect();
      if (formulaTimerRef.current !== null) {
        window.clearTimeout(formulaTimerRef.current);
        formulaTimerRef.current = null;
      }
    };
  }, []);

  // Черновик формулы синхронизируем с конфигом, пока поле не в фокусе.
  useEffect(() => {
    if (formulaFocusedRef.current) return;
    formulaDraftRef.current = cfg.customFormula;
    setFormulaDraft(cfg.customFormula);
  }, [cfg.customFormula]);

  // Уход из сцены «вещества»/режима «своя формула» сбрасывает фокус черновика.
  useEffect(() => {
    if (cfg.scene !== 'substance' || cfg.substanceId !== 'custom') {
      formulaFocusedRef.current = false;
    }
  }, [cfg.scene, cfg.substanceId]);

  const patchCfg = useCallback(
    (patch: Partial<ChemConfig>) => {
      const cur = normalizeChemConfig(useCanvasStore.getState().blocks[block.id]?.chem);
      const next = normalizeChemConfig({ ...cur, ...patch });
      updatePlot(block.id, { chem: next });
    },
    [block.id, updatePlot],
  );

  const applyFormula = useCallback(
    (raw: string) => {
      const cur = normalizeChemConfig(useCanvasStore.getState().blocks[block.id]?.chem);
      const value = raw.trim().slice(0, 64);
      if (cur.substanceId === 'custom' && cur.customFormula === value) return;
      const next = normalizeChemConfig({
        ...cur,
        substanceId: 'custom',
        customFormula: value,
        selectedId: '',
      });
      updatePlot(block.id, { chem: next });
    },
    [block.id, updatePlot],
  );

  const flushFormula = (raw?: string) => {
    if (formulaTimerRef.current !== null) {
      window.clearTimeout(formulaTimerRef.current);
      formulaTimerRef.current = null;
    }
    applyFormula(raw ?? formulaDraftRef.current);
  };

  const applyReaction = () => {
    const result = balanceReactionEquation(reactionDraft);
    if (!result.ok) {
      setReactionError(result.error);
      return;
    }
    patchCfg({
      reactionId: 'custom',
      customReaction: result.equation,
      selectedId: '',
    });
    setReactionError(null);
    setReactionDraftOverride(null);
  };

  const handleSelect = useCallback(
    (selectedId: string) => {
      const cur = normalizeChemConfig(useCanvasStore.getState().blocks[block.id]?.chem);
      if (cur.selectedId === selectedId) return;
      updatePlot(block.id, {
        chem: normalizeChemConfig({ ...cur, selectedId }),
      });
    },
    [block.id, updatePlot],
  );

  const commitScale = (raw?: number) => {
    const v = raw ?? scaleDraft;
    setScaleDraft(null);
    if (v == null || !Number.isFinite(v)) return;
    const cur = normalizeChemConfig(useCanvasStore.getState().blocks[block.id]?.chem);
    const nextV = Math.min(2, Math.max(0.5, Math.round(v * 20) / 20));
    if (cur.atomScale === nextV) return;
    patchCfg({ atomScale: nextV });
  };

  const toggleForce = (f: ChemForce) => {
    const cur = normalizeChemConfig(useCanvasStore.getState().blocks[block.id]?.chem);
    const activeForces = cur.activeForces.includes(f)
      ? cur.activeForces.filter((x) => x !== f)
      : [...cur.activeForces, f];
    patchCfg({ activeForces });
  };

  const displayScale = scaleDraft ?? cfg.atomScale;
  const sceneH = Math.max(MIN_SCENE_H, (block.h ?? DEFAULT_H) - chromeH);
  const hint = t(
    cfg.scene === 'substance'
      ? 'chem.hint.substance'
      : cfg.scene === 'reaction'
        ? 'chem.hint.reaction'
        : 'chem.hint.particles',
  );

  return (
    <div
      className="nya-region absolute z-10"
      style={{ left: block.x, top: block.y }}
      data-visibility={block.visibility ?? 'show'}
    >
      <div
        ref={boxRef}
        data-block-id={block.id}
        className={`nya-block relative flex w-full flex-col rounded-xl bg-[var(--sheet)] px-3 py-2 group ${
          selected
            ? 'outline outline-2 outline-[var(--accent-line)]'
            : 'hover:outline hover:outline-1 hover:outline-[var(--hover-line)]'
        }`}
        style={{ width: pw, height: sceneH + chromeH }}
        onClick={(e) => {
          const el = e.target as HTMLElement | null;
          if (el?.closest?.('button, select, input, textarea, label, option')) return;
          e.stopPropagation();
          if (e.shiftKey) toggleSelect(block.id);
          else select(block.id);
        }}
      >
        <div
          ref={headRef}
          className="flex flex-col gap-1.5 pb-1.5"
          onKeyDown={(e) => e.stopPropagation()}
        >
          {/* Шапка: ручка перетаскивания, режим, сцены, действия */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span
              className="inline-flex shrink-0 touch-none text-[var(--faint)] cursor-grab active:cursor-grabbing"
              title={t('ui.dragGrip')}
              onPointerDown={onGripDown}
              onPointerMove={onGripMove}
              onPointerUp={onGripUp}
              onPointerCancel={onGripUp}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <IGrip />
            </span>
            <span className="inline-flex text-[var(--accent-ink)]" aria-hidden="true">
              <IField />
            </span>
            <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-ink)]">
              {t('nv.kind.chem')}
            </span>
            <div
              role="group"
              aria-label={`${t('chem.mode.2d')} / ${t('chem.mode.3d')}`}
              className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--input-bg)] p-0.5"
            >
              {CHEM_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={segBtn(cfg.mode === m)}
                  aria-pressed={cfg.mode === m}
                  onClick={() => patchCfg({ mode: m })}
                >
                  {t(MODE_KEY[m])}
                </button>
              ))}
            </div>
            <div
              role="tablist"
              aria-label={t('chem.scene')}
              className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--input-bg)] p-0.5"
            >
              {CHEM_SCENES.map((sc) => (
                <button
                  key={sc}
                  type="button"
                  role="tab"
                  aria-selected={cfg.scene === sc}
                  className={segBtn(cfg.scene === sc)}
                  onClick={() => patchCfg({ scene: sc, selectedId: '' })}
                >
                  {t(SCENE_KEY[sc])}
                </button>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                className={iconBtnCls}
                title={t('chem.duplicate')}
                aria-label={t('chem.duplicate')}
                onClick={(e) => {
                  e.stopPropagation();
                  duplicateBlock(block.id);
                }}
              >
                <ICopy />
              </button>
              <button
                type="button"
                className={`${iconBtnCls} hover:!text-[var(--danger)]`}
                title={t('chem.delete')}
                aria-label={t('chem.delete')}
                onClick={(e) => {
                  e.stopPropagation();
                  removeBlock(block.id);
                }}
              >
                <IX />
              </button>
            </div>
          </div>

          {/* Контекст сцены: вещество/реакция/семейство + цвета + масштаб */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-soft)]">
            {cfg.scene === 'substance' && (
              <>
                <label className="inline-flex min-w-0 items-center gap-1.5">
                  <span className="shrink-0">{t('chem.substance')}</span>
                  <select
                    aria-label={t('chem.substance')}
                    className={selectCls}
                    value={
                      cfg.substanceId === 'custom' ? 'custom' : (sub.entry?.id ?? cfg.substanceId)
                    }
                    onChange={(e) => {
                      const v = e.currentTarget.value;
                      formulaFocusedRef.current = false;
                      if (v === 'custom') {
                        formulaDraftRef.current = cfg.customFormula;
                        setFormulaDraft(cfg.customFormula);
                      }
                      patchCfg({ substanceId: v, selectedId: '' });
                      if (v === 'custom') {
                        window.setTimeout(() => {
                          formulaRef.current?.focus();
                          formulaRef.current?.select();
                        }, 0);
                      }
                    }}
                  >
                    <option value="custom">{t('chem.custom')}</option>
                    {SUBSTANCE_GROUPS.map((g) => (
                      <optgroup key={g.category} label={t(CAT_KEY[g.category])}>
                        {g.items.map((m) => (
                          <option key={m.id} value={m.id}>
                            {prettyFormula(m.formula)} — {lang === 'ru' ? m.nameRu : m.nameEn}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {cfg.substanceId === 'custom' && (
                  <label className="inline-flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0">{t('chem.formula')}</span>
                    <input
                      ref={formulaRef}
                      className={`${inputCls} w-[190px] max-w-full font-mono`}
                      value={formulaDraft}
                      aria-label={t('chem.formula')}
                      placeholder={t('chem.formulaPh')}
                      spellCheck={false}
                      autoComplete="off"
                      onFocus={() => {
                        formulaFocusedRef.current = true;
                      }}
                      onChange={(e) => {
                        const v = e.currentTarget.value;
                        formulaDraftRef.current = v;
                        setFormulaDraft(v);
                        if (formulaTimerRef.current !== null) {
                          window.clearTimeout(formulaTimerRef.current);
                        }
                        formulaTimerRef.current = window.setTimeout(() => {
                          formulaTimerRef.current = null;
                          applyFormula(formulaDraftRef.current);
                        }, 250);
                      }}
                      onBlur={(e) => {
                        formulaFocusedRef.current = false;
                        if (formulaSkipBlurRef.current) {
                          formulaSkipBlurRef.current = false;
                          return;
                        }
                        flushFormula(e.currentTarget.value);
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          if (formulaTimerRef.current !== null) {
                            window.clearTimeout(formulaTimerRef.current);
                            formulaTimerRef.current = null;
                          }
                          formulaSkipBlurRef.current = true;
                          formulaDraftRef.current = cfg.customFormula;
                          setFormulaDraft(cfg.customFormula);
                          e.currentTarget.blur();
                        }
                      }}
                    />
                  </label>
                )}
              </>
            )}

            {cfg.scene === 'reaction' && (
              <label className="inline-flex min-w-0 items-center gap-1.5">
                <span className="shrink-0">{t('chem.reaction')}</span>
                <select
                  aria-label={t('chem.reaction')}
                  className={selectCls}
                  value={cfg.reactionId === 'custom' ? 'custom' : reaction.id}
                  onChange={(e) => {
                    setReactionError(null);
                    setReactionDraftOverride(null);
                    patchCfg({ reactionId: e.currentTarget.value, selectedId: '' });
                  }}
                >
                  <option value="custom">{t('chem.reaction.custom')}</option>
                  {REACTIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {lang === 'ru' ? r.titleRu : r.titleEn} ({r.reversible ? '⇄' : '→'})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {cfg.scene === 'particles' && (
              <label className="inline-flex min-w-0 items-center gap-1.5">
                <span className="shrink-0">{t('chem.group')}</span>
                <select
                  aria-label={t('chem.group')}
                  className={selectCls}
                  value={cfg.particleGroup}
                  onChange={(e) =>
                    patchCfg({
                      particleGroup: e.currentTarget.value as ParticleGroupFilter,
                      selectedId: '',
                    })
                  }
                >
                  {PARTICLE_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {t(GROUP_KEY[g])}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="inline-flex items-center gap-1.5">
              <span>{t('chem.scheme')}</span>
              <select
                aria-label={t('chem.scheme')}
                className={selectCls}
                value={cfg.colorScheme}
                onChange={(e) =>
                  patchCfg({ colorScheme: e.currentTarget.value as ChemColorScheme })
                }
              >
                {CHEM_COLOR_SCHEMES.map((sc) => (
                  <option key={sc} value={sc}>
                    {t(SCHEME_KEY[sc])}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5" title={t('chem.scale')}>
              <span>{t('chem.scale')}</span>
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                value={displayScale}
                aria-label={t('chem.scale')}
                className="w-[76px] cursor-pointer accent-[var(--accent-line)]"
                onChange={(e) => setScaleDraft(Number(e.currentTarget.value))}
                onPointerUp={(e) => commitScale(Number(e.currentTarget.value))}
                onPointerCancel={(e) => commitScale(Number(e.currentTarget.value))}
                onKeyUp={(e) => commitScale(Number(e.currentTarget.value))}
                onBlur={(e) => commitScale(Number(e.currentTarget.value))}
              />
              <span className="w-9 tabular-nums text-[10.5px] text-[var(--faint)]">
                {displayScale.toFixed(2)}×
              </span>
            </label>
          </div>

          {cfg.scene === 'reaction' && cfg.reactionId === 'custom' && (
            <div className="flex flex-col gap-1 text-[10.5px] text-[var(--ink-soft)]">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  className={`${inputCls} w-[min(430px,100%)] font-mono`}
                  value={reactionDraft}
                  maxLength={512}
                  aria-label={t('chem.reaction.custom')}
                  placeholder={t('chem.reaction.equationPh')}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => {
                    setReactionDraftOverride(e.currentTarget.value);
                    setReactionError(null);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyReaction();
                    }
                  }}
                />
                <button
                  type="button"
                  className={segBtn(true)}
                  aria-label={t('chem.reaction.balance')}
                  onClick={applyReaction}
                >
                  {t('chem.reaction.balance')}
                </button>
              </div>
              <div>{t('chem.reaction.help')}</div>
              {reactionError && (
                <div className="text-[var(--danger)]" role="alert">
                  {t(REACTION_ERROR_KEY[reactionError])}
                </div>
              )}
            </div>
          )}

          {/* Пользовательские переключатели и фильтры взаимодействий */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Toggle
              label={t('chem.labels')}
              checked={cfg.showLabels}
              onChange={(v) => patchCfg({ showLabels: v })}
            />
            {cfg.scene !== 'particles' && (
              <Toggle
                label={t('chem.bonds')}
                checked={cfg.showBonds}
                onChange={(v) => patchCfg({ showBonds: v })}
              />
            )}
            {cfg.scene !== 'reaction' && (
              <Toggle
                label={t('chem.charges')}
                checked={cfg.showCharges}
                onChange={(v) => patchCfg({ showCharges: v })}
              />
            )}
            <Toggle
              label={t('chem.legend')}
              checked={cfg.showLegend}
              onChange={(v) => patchCfg({ showLegend: v })}
            />
            {cfg.scene === 'particles' && (
              <Toggle
                label={t('chem.antiparticles')}
                checked={cfg.showAntiparticles}
                onChange={(v) => patchCfg({ showAntiparticles: v, selectedId: '' })}
              />
            )}
            {cfg.mode === '3d' && (
              <Toggle
                label={t('chem.autorotate')}
                checked={cfg.autoRotate}
                onChange={(v) => patchCfg({ autoRotate: v })}
              />
            )}
            {cfg.scene === 'particles' && (
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label={t('chem.forces')}
              >
                <span className="mr-0.5 text-[11px] text-[var(--ink-soft)]">
                  {t('chem.forces')}:
                </span>
                {CHEM_FORCES.map((f) => {
                  const active = cfg.activeForces.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={active}
                      title={t(FORCE_KEY[f])}
                      className={`inline-flex min-h-[26px] cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[10.5px] font-medium transition-colors ${
                        active ? 'text-[var(--ink)]' : 'text-[var(--faint)] opacity-60'
                      }`}
                      style={{
                        borderColor: active ? FORCE_COLOR[f] : 'var(--line)',
                        background: active
                          ? `color-mix(in srgb, ${FORCE_COLOR[f]} 16%, transparent)`
                          : 'var(--input-bg)',
                      }}
                      onClick={() => toggleForce(f)}
                    >
                      <span
                        className="inline-block h-1.5 w-1.5 rounded-full"
                        style={{ background: FORCE_COLOR[f] }}
                      />
                      {t(FORCE_KEY[f])}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Карточка выбранного объекта (атом / вид реакции / частица) */}
        <div ref={detailRef} className="pb-1.5 empty:hidden">
          <ChemDetails
            cfg={cfg}
            sub={sub}
            reaction={reaction}
            lang={lang}
            onSelect={handleSelect}
          />
        </div>

        {/* Сцена */}
        <div
          className="relative w-full overflow-hidden rounded-lg"
          style={{ height: sceneH }}
          onClickCapture={() => {
            if (!selected) select(block.id);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {cfg.mode === '2d' ? (
            <Chem2dScene cfg={cfg} sub={sub} reaction={reaction} onSelect={handleSelect} />
          ) : (
            <Suspense
              fallback={
                <div
                  className="flex h-full w-full animate-pulse items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--input-bg)] text-[12px] text-[var(--faint)]"
                  aria-label={t('chem.mode.3d')}
                >
                  {t('chem.mode.3d')}…
                </div>
              }
            >
              <Chem3dScene cfg={cfg} sub={sub} reaction={reaction} onSelect={handleSelect} />
            </Suspense>
          )}
        </div>

        {/* Подсказка */}
        <div
          ref={footRef}
          className="truncate pt-1 text-[11px] leading-4 text-[var(--faint)]"
          title={hint}
        >
          {hint}
        </div>

        {/* Угловая ручка ресайза */}
        <span
          className="absolute -bottom-3 -right-3 h-7 w-7 cursor-nwse-resize touch-none select-none"
          title={t('ui.resizeW')}
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    </div>
  );
}

export default ChemBlockView;
