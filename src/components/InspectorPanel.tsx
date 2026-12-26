/**
 * InspectorPanel — отдельная панель свойств выбранного блока (MATLAB-style).
 *
 * Показывает всё о регионе: тип, позицию/размер, видимость, отключение,
 * комментарий, исходное выражение, результат, зависимости и поля конкретного
 * типа (plot/3D/contour, slider, sim, program). Редактирование идёт через те
 * же действия стора, что и на холсте, поэтому undo/пересчёт работают обычно.
 */
import type { ReactNode } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import type { BlockVisibility, MathBlockData } from '../engine/dependencies';
import { t } from '../i18n';
import { ICheck, IComment, IX } from './Icon';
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
import { prettyFormula } from '../lib/chem/elements';
import { SUBSTANCES, resolveSubstance } from '../lib/chem/molecules';
import { REACTIONS } from '../lib/chem/reactions';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-b border-[var(--chrome-line)] px-3 py-2.5 last:border-b-0">
      <div className="text-[10px] uppercase tracking-wider text-[var(--faint)]">{title}</div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[12px] text-[var(--chrome-soft)]">
      <span className="w-[92px] shrink-0 truncate" title={label}>
        {label}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1">{children}</span>
    </label>
  );
}

const inputCls =
  'min-w-0 flex-1 min-h-[26px] rounded-md border border-[var(--input-border)] bg-[var(--input-bg)] px-1.5 text-[12px] text-[var(--chrome-ink)] outline-none focus:border-[var(--accent-line)] select-text';

/** Число с фиксацией по blur/Enter: не двигает блок на каждый символ. */
function NumField({
  label,
  value,
  onCommit,
  placeholder,
  step = 1,
}: {
  label: string;
  value: number | null | undefined;
  onCommit: (v: number) => void;
  placeholder?: string;
  step?: number;
}) {
  return (
    <Row label={label}>
      <input
        key={String(value)}
        type="number"
        step={step}
        defaultValue={value ?? ''}
        placeholder={placeholder}
        className={inputCls}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          e.stopPropagation();
        }}
        onBlur={(e) => {
          const v = Number(e.currentTarget.value);
          if (e.currentTarget.value.trim() !== '' && Number.isFinite(v)) onCommit(v);
        }}
      />
    </Row>
  );
}

function TextCommit({
  label,
  value,
  onCommit,
  rows = 1,
  placeholder,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  const cls = `${inputCls} py-1 font-mono`;
  return (
    <div className="flex flex-col gap-1 text-[12px] text-[var(--chrome-soft)]">
      <span className="truncate" title={label}>
        {label}
      </span>
      {rows > 1 ? (
        <textarea
          key={value}
          rows={rows}
          defaultValue={value}
          placeholder={placeholder}
          className={cls}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.blur();
            e.stopPropagation();
          }}
          onBlur={(e) => onCommit(e.currentTarget.value)}
        />
      ) : (
        <input
          key={value}
          defaultValue={value}
          placeholder={placeholder}
          className={cls}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            e.stopPropagation();
          }}
          onBlur={(e) => onCommit(e.currentTarget.value)}
        />
      )}
    </div>
  );
}

function VisibilitySelect({
  value,
  onChange,
}: {
  value: BlockVisibility;
  onChange: (v: BlockVisibility) => void;
}) {
  return (
    <select
      className={inputCls}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value as BlockVisibility)}
    >
      <option value="show">{t('m.visShow')}</option>
      <option value="hide">{t('m.visHide')}</option>
      <option value="input">{t('m.visInput')}</option>
      <option value="result">{t('m.visResult')}</option>
    </select>
  );
}

function ChemTypeProps({ b }: { b: MathBlockData }) {
  const updatePlot = useCanvasStore((s) => s.updatePlot);
  const lang = useCanvasStore((s) => s.lang);
  const cfg = normalizeChemConfig(b.chem);
  const patch = (p: Partial<ChemConfig>) =>
    updatePlot(b.id, { chem: normalizeChemConfig({ ...cfg, ...p }) });
  const sub = resolveSubstance(cfg.substanceId, cfg.customFormula);
  const subValue =
    cfg.substanceId === 'custom'
      ? 'custom'
      : (SUBSTANCES.find((m) => m.id === cfg.substanceId)?.id ?? sub.entry?.id ?? cfg.substanceId);
  const selCls = `${inputCls} cursor-pointer`;
  return (
    <>
      <Section title={t('insp.chem')}>
        <div className="text-[11px] leading-4 text-[var(--faint)]">{t('insp.chemHint')}</div>
        <Row label={t('chem.scene')}>
          <select
            className={selCls}
            value={cfg.scene}
            onChange={(e) => patch({ scene: e.currentTarget.value as ChemScene, selectedId: '' })}
          >
            {CHEM_SCENES.map((sc) => (
              <option key={sc} value={sc}>
                {t(`chem.scene.${sc}` as 'chem.scene.substance')}
              </option>
            ))}
          </select>
        </Row>
        <Row label={t('chem.mode.2d') + ' / ' + t('chem.mode.3d')}>
          <select
            className={selCls}
            value={cfg.mode}
            onChange={(e) => patch({ mode: e.currentTarget.value as ChemMode })}
          >
            {CHEM_MODES.map((m) => (
              <option key={m} value={m}>
                {t(m === '2d' ? 'chem.mode.2d' : 'chem.mode.3d')}
              </option>
            ))}
          </select>
        </Row>
        {cfg.scene === 'substance' && (
          <>
            <Row label={t('chem.substance')}>
              <select
                className={selCls}
                value={subValue}
                onChange={(e) =>
                  patch({
                    substanceId: e.currentTarget.value,
                    selectedId: '',
                  })
                }
              >
                <option value="custom">{t('chem.custom')}</option>
                {SUBSTANCES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {prettyFormula(m.formula)} — {lang === 'ru' ? m.nameRu : m.nameEn}
                  </option>
                ))}
              </select>
            </Row>
            {cfg.substanceId === 'custom' && (
              <TextCommit
                label={t('chem.formula')}
                value={cfg.customFormula}
                placeholder={t('chem.formulaPh')}
                onCommit={(v) =>
                  patch({
                    substanceId: 'custom',
                    customFormula: v.trim().slice(0, 64),
                    selectedId: '',
                  })
                }
              />
            )}
          </>
        )}
        {cfg.scene === 'reaction' && (
          <Row label={t('chem.reaction')}>
            <select
              className={selCls}
              value={cfg.reactionId}
              onChange={(e) => patch({ reactionId: e.currentTarget.value, selectedId: '' })}
            >
              {REACTIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {lang === 'ru' ? r.titleRu : r.titleEn}
                </option>
              ))}
            </select>
          </Row>
        )}
        {cfg.scene === 'particles' && (
          <>
            <Row label={t('chem.group')}>
              <select
                className={selCls}
                value={cfg.particleGroup}
                onChange={(e) =>
                  patch({
                    particleGroup: e.currentTarget.value as ParticleGroupFilter,
                    selectedId: '',
                  })
                }
              >
                {PARTICLE_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {t(
                      (
                        {
                          all: 'chem.group.all',
                          quark: 'chem.group.quark',
                          lepton: 'chem.group.lepton',
                          boson: 'chem.group.boson',
                          composite: 'chem.group.composite',
                        } as const
                      )[g],
                    )}
                  </option>
                ))}
              </select>
            </Row>
            <div className="flex flex-col gap-1 text-[12px] text-[var(--chrome-soft)]">
              <span>{t('chem.forces')}</span>
              <div className="grid grid-cols-2 gap-1">
                {CHEM_FORCES.map((f) => (
                  <label key={f} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent-line)]"
                      checked={cfg.activeForces.includes(f)}
                      onChange={(e) =>
                        patch({
                          activeForces: e.currentTarget.checked
                            ? [...cfg.activeForces, f]
                            : cfg.activeForces.filter((x) => x !== f),
                        })
                      }
                    />
                    {t(
                      (
                        {
                          strong: 'chem.force.strong',
                          electromagnetic: 'chem.force.electromagnetic',
                          weak: 'chem.force.weak',
                          higgs: 'chem.force.higgs',
                        } as const
                      )[f as ChemForce],
                    )}
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-[12px] text-[var(--chrome-soft)]">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--accent-line)]"
                checked={cfg.showAntiparticles}
                onChange={(e) =>
                  patch({ showAntiparticles: e.currentTarget.checked, selectedId: '' })
                }
              />
              {t('chem.antiparticles')}
            </label>
          </>
        )}
        <Row label={t('chem.scheme')}>
          <select
            className={selCls}
            value={cfg.colorScheme}
            onChange={(e) => patch({ colorScheme: e.currentTarget.value as ChemColorScheme })}
          >
            {CHEM_COLOR_SCHEMES.map((sc) => (
              <option key={sc} value={sc}>
                {t(
                  (
                    {
                      cpk: 'chem.scheme.cpk',
                      pastel: 'chem.scheme.pastel',
                      mono: 'chem.scheme.mono',
                    } as const
                  )[sc],
                )}
              </option>
            ))}
          </select>
        </Row>
        <Row label={t('chem.scale')}>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.05}
            value={cfg.atomScale}
            className="flex-1 min-w-0 accent-[var(--accent-line)]"
            onChange={(e) => patch({ atomScale: Number(e.currentTarget.value) })}
          />
          <span className="w-9 text-right tabular-nums text-[11px] text-[var(--chrome-soft)]">
            {cfg.atomScale.toFixed(2)}×
          </span>
        </Row>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-[var(--chrome-soft)]">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--accent-line)]"
              checked={cfg.showLabels}
              onChange={(e) => patch({ showLabels: e.currentTarget.checked })}
            />
            {t('chem.labels')}
          </label>
          {cfg.scene !== 'particles' && (
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--accent-line)]"
                checked={cfg.showBonds}
                onChange={(e) => patch({ showBonds: e.currentTarget.checked })}
              />
              {t('chem.bonds')}
            </label>
          )}
          {cfg.scene !== 'reaction' && (
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--accent-line)]"
                checked={cfg.showCharges}
                onChange={(e) => patch({ showCharges: e.currentTarget.checked })}
              />
              {t('chem.charges')}
            </label>
          )}
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--accent-line)]"
              checked={cfg.showLegend}
              onChange={(e) => patch({ showLegend: e.currentTarget.checked })}
            />
            {t('chem.legend')}
          </label>
          {cfg.mode === '3d' && (
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--accent-line)]"
                checked={cfg.autoRotate}
                onChange={(e) => patch({ autoRotate: e.currentTarget.checked })}
              />
              {t('chem.autorotate')}
            </label>
          )}
        </div>
      </Section>
    </>
  );
}

function KindProps({ b }: { b: MathBlockData }) {
  const updatePlot = useCanvasStore((s) => s.updatePlot);
  const updateSlider = useCanvasStore((s) => s.updateSlider);
  const setSliderValue = useCanvasStore((s) => s.setSliderValue);
  const updateSim = useCanvasStore((s) => s.updateSim);
  const setExportName = useCanvasStore((s) => s.setExportName);
  const patch = (p: Partial<MathBlockData>) => updatePlot(b.id, p);

  if (b.kind === 'chem') {
    return <ChemTypeProps b={b} />;
  }

  if (b.kind === 'plot' || b.kind === 'plot3d' || b.kind === 'contour') {
    return (
      <Section title={t('insp.typeProps')}>
        <TextCommit
          label={t('insp.expr')}
          value={b.plotFn ?? ''}
          onCommit={(v) => patch({ plotFn: v })}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <NumField
            label={t('insp.xmin')}
            value={b.plotXmin}
            onCommit={(v) => patch({ plotXmin: v })}
          />
          <NumField
            label={t('insp.xmax')}
            value={b.plotXmax}
            onCommit={(v) => patch({ plotXmax: v })}
          />
          {b.kind !== 'plot' && (
            <>
              <NumField
                label={t('insp.ymin')}
                value={b.plotYmin}
                onCommit={(v) => patch({ plotYmin: v })}
              />
              <NumField
                label={t('insp.ymax')}
                value={b.plotYmax}
                onCommit={(v) => patch({ plotYmax: v })}
              />
            </>
          )}
        </div>
        {b.kind !== 'plot3d' && (
          <NumField
            label={t('insp.resolution')}
            value={b.plotResolution}
            onCommit={(v) => patch({ plotResolution: v })}
          />
        )}
        {b.kind === 'plot3d' && (
          <Row label={t('insp.mode')}>
            <select
              className={inputCls}
              value={b.plotMode ?? 'auto'}
              onChange={(e) =>
                patch({ plotMode: e.currentTarget.value as MathBlockData['plotMode'] })
              }
            >
              {['auto', 'surface', 'points', 'matrix'].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Row>
        )}
        {b.kind === 'plot' && (
          <>
            <TextCommit
              label={t('insp.plotTitle')}
              value={b.plotTitle ?? ''}
              onCommit={(v) => patch({ plotTitle: v })}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <TextCommit
                label={t('insp.xLabel')}
                value={b.plotXLabel ?? ''}
                onCommit={(v) => patch({ plotXLabel: v })}
              />
              <TextCommit
                label={t('insp.yLabel')}
                value={b.plotYLabel ?? ''}
                onCommit={(v) => patch({ plotYLabel: v })}
              />
              <TextCommit
                label={t('insp.xUnit')}
                value={b.plotXUnit ?? ''}
                onCommit={(v) => patch({ plotXUnit: v })}
              />
              <TextCommit
                label={t('insp.yUnit')}
                value={b.plotYUnit ?? ''}
                onCommit={(v) => patch({ plotYUnit: v })}
              />
            </div>
            <div className="flex flex-wrap gap-3 text-[12px] text-[var(--chrome-soft)]">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent-line)]"
                  checked={b.plotGrid ?? true}
                  onChange={(e) => patch({ plotGrid: e.currentTarget.checked })}
                />
                {t('insp.grid')}
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent-line)]"
                  checked={b.plotLegend ?? true}
                  onChange={(e) => patch({ plotLegend: e.currentTarget.checked })}
                />
                {t('insp.legend')}
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent-line)]"
                  checked={b.plotPaper === true}
                  onChange={(e) => patch({ plotPaper: e.currentTarget.checked })}
                />
                {t('insp.paper')}
              </label>
            </div>
            <Row label={t('insp.maxPoints')}>
              <input
                type="number"
                min={0}
                className={inputCls}
                value={b.plotMaxPoints ?? ''}
                placeholder="2000"
                onChange={(e) =>
                  patch({
                    plotMaxPoints:
                      e.currentTarget.value === ''
                        ? undefined
                        : Math.max(0, Math.round(Number(e.currentTarget.value))),
                  })
                }
              />
            </Row>
          </>
        )}
      </Section>
    );
  }
  if (b.kind === 'slider') {
    return (
      <Section title={t('insp.typeProps')}>
        <TextCommit
          label={t('insp.var')}
          value={b.sliderVar ?? ''}
          onCommit={(v) => updateSlider(b.id, { sliderVar: v.trim() })}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <NumField
            label={t('insp.min')}
            value={b.sliderMin}
            onCommit={(v) => updateSlider(b.id, { sliderMin: v })}
          />
          <NumField
            label={t('insp.max')}
            value={b.sliderMax}
            onCommit={(v) => updateSlider(b.id, { sliderMax: v })}
          />
          <NumField
            label={t('insp.step')}
            value={b.sliderStep}
            onCommit={(v) => updateSlider(b.id, { sliderStep: v })}
          />
          <NumField
            label={t('insp.value')}
            value={b.sliderVal}
            onCommit={(v) => setSliderValue(b.id, v)}
          />
        </div>
      </Section>
    );
  }
  if (b.kind === 'sim') {
    return (
      <Section title={t('insp.typeProps')}>
        <TextCommit
          label={t('insp.states')}
          value={b.simStates ?? ''}
          onCommit={(v) => updateSim(b.id, { simStates: v })}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <NumField label="t0" value={b.simT0} onCommit={(v) => updateSim(b.id, { simT0: v })} />
          <NumField label="t1" value={b.simT1} onCommit={(v) => updateSim(b.id, { simT1: v })} />
          <NumField
            label="dt"
            value={b.simDt}
            onCommit={(v) => updateSim(b.id, { simDt: v })}
            step={0.001}
          />
        </div>
      </Section>
    );
  }
  if (b.kind === 'program') {
    return (
      <Section title={t('insp.typeProps')}>
        <TextCommit
          label={t('insp.exportName')}
          value={b.exportName ?? ''}
          onCommit={(v) => setExportName(b.id, v.replace(/[^A-Za-z0-9_]/g, ''))}
        />
        {b.programParams && b.programParams.length > 0 && (
          <div className="text-[11px] text-[var(--faint)]">
            {t('insp.params')}: {b.programParams.join(', ')}
          </div>
        )}
      </Section>
    );
  }
  return null;
}

export default function InspectorPanel() {
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const blocks = useCanvasStore((s) => s.blocks);
  const setInspectorOpen = useCanvasStore((s) => s.setInspectorOpen);
  const updateInput = useCanvasStore((s) => s.updateInput);
  const moveBlock = useCanvasStore((s) => s.moveBlock);
  const sizeTo = useCanvasStore((s) => s.sizeTo);
  const commitDrag = useCanvasStore((s) => s.commitDrag);
  const setBlockVisibility = useCanvasStore((s) => s.setBlockVisibility);
  const setSelectedVisibility = useCanvasStore((s) => s.setSelectedVisibility);
  const toggleBlockDisabled = useCanvasStore((s) => s.toggleBlockDisabled);
  const toggleSelectedDisabled = useCanvasStore((s) => s.toggleSelectedDisabled);
  const setBlockComment = useCanvasStore((s) => s.setBlockComment);
  const removeSelected = useCanvasStore((s) => s.removeSelected);
  useCanvasStore((s) => s.lang);

  const selected = selectedIds.map((id) => blocks[id]).filter((b): b is MathBlockData => !!b);
  const one = selected.length === 1 ? selected[0] : null;

  return (
    <aside
      className="shrink-0 flex flex-col border-l border-[var(--chrome-line)] bg-[var(--chrome)] text-[var(--chrome-ink)] w-[300px] max-md:fixed max-md:right-2 max-md:top-14 max-md:bottom-12 max-md:z-30 max-md:w-[min(320px,calc(100vw-16px))] max-md:rounded-xl max-md:border max-md:shadow-2xl"
      style={{ order: 3 }}
      aria-label={t('insp.title')}
      data-testid="inspector"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--chrome-line)] px-3 min-h-[34px]">
        <span className="text-[12px] uppercase tracking-wider text-[var(--faint)]">
          {t('insp.title')}
        </span>
        {selected.length > 1 && (
          <span className="text-[11px] text-[var(--faint)]">· {selected.length}</span>
        )}
        <button
          type="button"
          className="nya-tbtn ml-auto h-7 w-7"
          onClick={() => setInspectorOpen(false)}
          aria-label={t('prob.close')}
          title={t('prob.close')}
        >
          <IX />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {!one && selected.length === 0 && (
          <div className="px-3 py-3 text-[12px] leading-5 text-[var(--faint)]">
            {t('insp.empty')}
          </div>
        )}

        {!one && selected.length > 1 && (
          <Section title={t('insp.multi', { n: selected.length })}>
            <div className="flex flex-wrap gap-1">
              {(['show', 'hide', 'input', 'result'] as BlockVisibility[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  className="nya-tbtn h-7 px-2 text-[11px]"
                  onClick={() => setSelectedVisibility(v)}
                >
                  {v === 'show'
                    ? t('m.visShow')
                    : v === 'hide'
                      ? t('m.visHide')
                      : v === 'input'
                        ? t('m.visInput')
                        : t('m.visResult')}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                className="nya-tbtn h-7 px-2 text-[11px]"
                onClick={() => toggleSelectedDisabled()}
              >
                {t('insp.toggleCalc')}
              </button>
              <button
                type="button"
                className="nya-tbtn h-7 px-2 text-[11px] text-[var(--danger)]"
                onClick={() => removeSelected()}
              >
                {t('ui.delete')}
              </button>
            </div>
          </Section>
        )}

        {one && (
          <>
            <Section title={t('insp.block')}>
              <div className="flex items-center gap-2 text-[12px]">
                <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[var(--accent-line)]">
                  {one.kind}
                </span>
                <span className="truncate font-mono text-[10px] text-[var(--faint)]" title={one.id}>
                  {one.id.slice(0, 8)}
                </span>
              </div>
              {one.definedVar && (
                <div className="text-[11px] text-[var(--faint)]">
                  {t('insp.definedVar')}: <span className="font-mono">{one.definedVar}</span>
                </div>
              )}
              <Row label={t('insp.visibility')}>
                <VisibilitySelect
                  value={one.visibility ?? 'show'}
                  onChange={(v) => setBlockVisibility(one.id, v)}
                />
              </Row>
              <label className="flex items-center gap-2 text-[12px] text-[var(--chrome-soft)]">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent-line)]"
                  checked={one.disabled === true}
                  onChange={() => toggleBlockDisabled(one.id)}
                />
                {t('insp.disabled')}
              </label>
            </Section>

            <Section title={t('insp.geometry')}>
              <div className="grid grid-cols-2 gap-1.5">
                <NumField label="x" value={one.x} onCommit={(v) => moveBlock(one.id, v, one.y)} />
                <NumField label="y" value={one.y} onCommit={(v) => moveBlock(one.id, one.x, v)} />
                <NumField
                  label="w"
                  value={one.w ?? null}
                  placeholder={t('insp.auto')}
                  onCommit={(v) => {
                    sizeTo(one.id, v);
                    commitDrag();
                  }}
                />
                <NumField
                  label="h"
                  value={one.h ?? null}
                  placeholder={t('insp.auto')}
                  onCommit={(v) => {
                    sizeTo(one.id, one.w ?? null, v);
                    commitDrag();
                  }}
                />
              </div>
            </Section>

            {one.kind !== 'chem' && (
              <Section title={t('insp.content')}>
                <TextCommit
                  label={t('insp.rawInput')}
                  value={one.rawInput}
                  rows={4}
                  onCommit={(v) => updateInput(one.id, v)}
                />
                <div className="flex flex-col gap-1 text-[12px] text-[var(--chrome-soft)]">
                  <span className="flex items-center gap-1">
                    <IComment /> {t('insp.comment')}
                  </span>
                  <textarea
                    key={`${one.id}:${one.comment ?? ''}`}
                    rows={2}
                    defaultValue={one.comment ?? ''}
                    placeholder={t('m.notePh')}
                    className={`${inputCls} py-1`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.blur();
                      e.stopPropagation();
                    }}
                    onBlur={(e) => setBlockComment(one.id, e.currentTarget.value)}
                  />
                </div>
              </Section>
            )}

            <KindProps b={one} />

            <Section title={t('insp.result')}>
              <div className="max-h-[120px] overflow-auto whitespace-pre-wrap break-words rounded-md border border-[var(--line)] bg-[var(--input-bg)] px-2 py-1 font-mono text-[12px] text-[var(--chrome-ink)]">
                {one.resultStr || '—'}
              </div>
              {one.error && (
                <div className="text-[12px] leading-5 text-[var(--danger)]" role="alert">
                  {one.error}
                </div>
              )}
            </Section>

            <Section title={t('insp.deps')}>
              {one.dependencies.length === 0 ? (
                <span className="text-[11px] text-[var(--faint)]">—</span>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {one.dependencies.map((d) => (
                    <span
                      key={d}
                      className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--accent-line)]"
                    >
                      {d}
                    </span>
                  ))}
                </div>
              )}
              {one.isOutput && (
                <div className="flex items-center gap-1 text-[11px] text-[var(--faint)]">
                  <ICheck /> {t('insp.isOutput')}
                </div>
              )}
            </Section>
          </>
        )}
      </div>
    </aside>
  );
}
