import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { blockDefs, blockDeps, type MathBlockData } from '../engine/dependencies';
import { focusBlock } from '../lib/focusBlock';
import { filterCommands, varScore, type CmdId, type RankedCmd } from '../lib/cmdPalette';
import { t, type StrKey } from '../i18n';
import {
  IChip,
  IContour,
  IDemo,
  IField,
  IFormula,
  IGrid,
  IMoon,
  ISun,
  IPlot,
  IPlot3d,
  IPrint,
  IProgram,
  IRecalc,
  ISignal,
  ISim,
  ITable,
  ITune,
  IX,
  IZap,
} from './Icon';
import { useDialogFocus } from './useDialogFocus';

interface NavBlock {
  id: string;
  kind: MathBlockData['kind'];
  snippet: string;
  value: string | null;
}

interface NavEntry {
  name: string;
  defs: NavBlock[];
  uses: NavBlock[];
}

const KIND_LABEL: Record<MathBlockData['kind'], StrKey> = {
  math: 'nv.kind.math',
  plot: 'nv.kind.plot',
  plot3d: 'nv.kind.plot3d',
  contour: 'nv.kind.contour',
  program: 'nv.kind.program',
  sim: 'nv.kind.sim',
  slider: 'nv.kind.slider',
  text: 'nv.kind.text',
  geometry: 'nv.kind.geometry',
  chem: 'nv.kind.chem',
};

const KIND_ICON: Record<MathBlockData['kind'], () => React.JSX.Element> = {
  math: IFormula,
  plot: IPlot,
  plot3d: IPlot3d,
  contour: IContour,
  program: IProgram,
  sim: ISim,
  slider: ISignal,
  text: IChip,
  geometry: IContour,
  chem: IField,
};

const CMD_ICON: Record<CmdId, () => React.JSX.Element> = {
  'ins-math': IFormula,
  'ins-text': IChip,
  'ins-toc': IChip,
  'ins-plot': IPlot,
  'ins-contour': IContour,
  'ins-3d': IPlot3d,
  'ins-prog': IProgram,
  'ins-sim': ISim,
  'ins-slider': ISignal,
  'ins-geometry': IContour,
  'ins-chem': IField,
  recalc: IRecalc,
  'calc-now': IZap,
  'scope-mon': ISignal,
  quickstart: ISignal,
  ex20: IZap,
  'ex-advanced': IDemo,
  theme: IMoon,
  grid: IGrid,
  pages: IGrid,
  inspector: ITune,
  reference: IFormula,
  'origin-0': IGrid,
  'origin-1': IGrid,
  animation: ISim,
  projector: ISun,
  subst: IFormula,
  'code-export': IProgram,
  'formula-solver': IFormula,
  'input-form': ITable,
  'report-preview': IPrint,
};

/** Выполнить команду палитры: вставка — в точку прицела, как из меню. */
function runCmd(id: CmdId): void {
  const st = useCanvasStore.getState();
  const atCross = (): { x: number; y: number } => {
    const p = { x: st.cross.x, y: st.cross.y };
    st.nudgeCross(0, 140);
    return p;
  };
  const put = (fn: (x: number, y: number) => void) => {
    const p = atCross();
    fn(p.x, p.y);
  };
  switch (id) {
    case 'ins-math':
      put((x, y) => st.addBlock(x, y));
      break;
    case 'ins-text':
      put((x, y) => st.addTextBlock(x, y));
      break;
    case 'ins-toc':
      put((x, y) => st.addTocBlock(x, y));
      break;
    case 'ins-plot':
      put((x, y) => st.addPlotBlock(x, y));
      break;
    case 'ins-contour':
      put((x, y) => st.addContourBlock(x, y));
      break;
    case 'ins-3d':
      put((x, y) => st.addPlot3dBlock(x, y));
      break;
    case 'ins-prog':
      put((x, y) => st.addProgramBlock(x, y));
      break;
    case 'ins-sim':
      put((x, y) => st.addSimBlock(x, y));
      break;
    case 'ins-slider':
      put((x, y) => st.addSliderBlock(x, y));
      break;
    case 'ins-geometry':
      put((x, y) => st.addGeometryBlock(x, y));
      break;
    case 'ins-chem':
      put((x, y) => st.addChemBlock(x, y));
      break;
    case 'recalc':
      st.recalc();
      break;
    case 'calc-now':
      st.recalcNow();
      break;
    case 'scope-mon':
      st.toggleScopeMon();
      break;
    case 'quickstart':
      st.loadQuickstart();
      break;
    case 'ex20':
      st.loadTestScenario();
      break;
    case 'ex-advanced':
      st.loadAdvancedDemo();
      break;
    case 'theme':
      st.toggleTheme();
      break;
    case 'grid':
      st.toggleGrid();
      break;
    case 'pages':
      st.togglePageMode();
      break;
    case 'inspector':
      st.toggleInspector();
      break;
    case 'reference':
      st.toggleReference();
      break;
    case 'origin-0':
      st.setOrigin(0);
      break;
    case 'origin-1':
      st.setOrigin(1);
      break;
    case 'animation':
      st.setAnimOpen(!st.animOpen);
      break;
    case 'projector':
      st.setProjectorMode(!st.projectorMode);
      break;
    case 'subst':
      st.setShowSubst(!st.showSubst);
      break;
    case 'code-export':
      st.setCodeExportOpen(true);
      break;
    case 'formula-solver':
      st.setFormulaSolverOpen(true);
      break;
    case 'input-form':
      st.setInputFormOpen(true);
      break;
    case 'report-preview':
      st.setReportPreview(!st.reportPreview);
      break;
  }
}

const SHORT = (s: string, n = 46) => {
  const line = s.split('\n')[0]?.trim() ?? '';
  return line.length > n ? line.slice(0, n - 1) + '…' : line || '…';
};

const snippetOf = (b: MathBlockData): string => {
  switch (b.kind) {
    case 'plot':
    case 'plot3d':
    case 'contour':
      return b.plotFn ?? '';
    case 'program':
      return b.exportName ? `${b.exportName} := program` : SHORT(b.rawInput);
    case 'sim':
      return (b.simMode ?? 'ode') === 'fdtd' ? 'FDTD' : (b.simStates ?? 'x') + ': ODE';
    case 'slider':
      return `${b.sliderVar ?? '?'} = ${b.sliderVal ?? ''}`;
    case 'text':
      return SHORT(b.rawInput);
    default:
      return SHORT(b.rawInput);
  }
};

const valueOf = (b: MathBlockData, name: string): string | null => {
  if (b.error || b.definedVar !== name || b.resultValue == null) return null;
  const v = b.resultValue;
  if (typeof v === 'number' && isFinite(v)) return b.resultStr;
  if (typeof v === 'string' && v.length < 24) return v;
  if (typeof v === 'boolean') return String(v);
  return null;
};

interface Props {
  onClose: () => void;
}

/** Ctrl+K: Command Palette — команды + переменные листа с fuzzy-поиском. */
export default function VariableNavigator({ onClose }: Props) {
  const blocks = useCanvasStore((s) => s.blocks);
  const lang = useCanvasStore((s) => s.lang);

  const entries = useMemo<NavEntry[]>(() => {
    const map = new Map<string, NavEntry>();
    const push = (name: string, kind: keyof NavEntry, b: MathBlockData) => {
      let e = map.get(name);
      if (!e) {
        e = { name, defs: [], uses: [] };
        map.set(name, e);
      }
      (e[kind] as NavBlock[]).push({
        id: b.id,
        kind: b.kind,
        snippet: snippetOf(b),
        value: kind === 'defs' ? valueOf(b, name) : null,
      });
    };
    for (const b of Object.values(blocks)) {
      for (const n of blockDefs(b)) push(n, 'defs', b);
      for (const n of blockDeps(b)) push(n, 'uses', b);
    }
    return [...map.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }, [blocks]);

  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useDialogFocus(cardRef, onClose, true, 'input');

  // команды — fuzzy по подписи + синонимам (DESIGN.md: direct-match — провал)
  const cmds = useMemo<RankedCmd[]>(() => filterCommands(q, lang), [q, lang]);

  const filtered = useMemo(() => {
    const nq = q.trim().toLowerCase();
    if (!nq) return entries;
    return entries
      .map((e) => {
        let best = 0;
        for (const d of e.defs) {
          const s = varScore(nq, e.name, d.snippet);
          if (s > best) best = s;
        }
        if (best <= 0) {
          for (const u of e.uses) {
            const s = varScore(nq, e.name, u.snippet);
            if (s > best) best = s;
          }
        }
        return { e, best };
      })
      .filter((r) => r.best > 0)
      .sort((a, b) => b.best - a.best || (a.e.name < b.e.name ? -1 : 1))
      .map((r) => r.e);
  }, [entries, q]);

  type Row = { t: 'cmd'; cmd: RankedCmd } | { t: 'var'; entry: NavEntry };
  const rows = useMemo<Row[]>(
    () => [
      ...cmds.map((cmd): Row => ({ t: 'cmd', cmd })),
      ...filtered.map((entry): Row => ({ t: 'var', entry })),
    ],
    [cmds, filtered],
  );
  const safeSel = rows.length ? Math.min(sel, rows.length - 1) : -1;

  const scrollToSel = useCallback((i: number) => {
    const el = listRef.current;
    if (!el || i < 0) return;
    el.querySelector<HTMLElement>(`[data-nav-row="${i}"]`)?.scrollIntoView({ block: 'nearest' });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSel((v) => (v + 1) % Math.max(1, rows.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSel((v) => (v - 1 + rows.length) % Math.max(1, rows.length));
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const hit = safeSel >= 0 ? rows[safeSel] : undefined;
        if (!hit) return;
        if (hit.t === 'cmd') {
          runCmd(hit.cmd.spec.id);
          onClose();
        } else if (hit.entry.defs[0]) {
          focusBlock(hit.entry.defs[0].id);
          onClose();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [rows, safeSel, onClose]);

  useEffect(() => {
    scrollToSel(safeSel);
  }, [safeSel, scrollToSel]);

  const cur = safeSel >= 0 ? rows[safeSel] : undefined;
  const curVar = cur?.t === 'var' ? cur.entry : undefined;

  const rowActive = (i: number) => i === safeSel;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('nv.title')}
    >
      <div className="absolute inset-0 bg-black/30" onClick={onClose} aria-hidden="true" />
      <div
        ref={cardRef}
        tabIndex={-1}
        className="relative w-[640px] max-w-full max-h-[70vh] flex flex-col rounded-xl bg-[var(--sheet)] border border-[var(--line)] overflow-hidden shadow-2xl outline-none"
      >
        {/* шапка: поиск + количество */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-[var(--line)]">
          <span className="text-[var(--faint)] inline-flex" aria-hidden="true">
            <IX />
          </span>
          <input
            autoFocus
            className="math-input flex-1 min-h-[34px] bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg px-2 text-[13px] text-[var(--ink)] outline-none focus:border-[var(--accent-line)]"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            placeholder={t('nv.search')}
            spellCheck={false}
            aria-label={t('nv.search')}
            aria-controls="nv-rows"
            aria-activedescendant={safeSel >= 0 ? `nv-row-${safeSel}` : undefined}
          />
          <span className="text-[11px] text-[var(--faint)] whitespace-nowrap">{rows.length}</span>
        </div>
        {entries.length === 0 && cmds.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[var(--faint)] px-6 text-center">
            {t('nv.none')}
          </div>
        ) : (
          <div className="h-[380px] max-h-[60vh] min-h-0 flex flex-row">
            {/* список: команды + переменные */}
            <div
              ref={listRef}
              id="nv-rows"
              role="listbox"
              aria-label={t('nv.variables')}
              className="w-[240px] border-r border-[var(--line)] overflow-y-auto py-1"
            >
              {rows.length === 0 ? (
                <div className="px-3 py-4 text-[12px] text-[var(--faint)]">{t('nv.empty')}</div>
              ) : (
                <>
                  {cmds.length > 0 && (
                    <div className="px-3 pt-1 pb-0.5 text-[10px] uppercase tracking-wider text-[var(--faint)]">
                      {t('nv.commands')}
                    </div>
                  )}
                  {cmds.map((c, i) => {
                    const Icon = CMD_ICON[c.spec.id];
                    const active = rowActive(i);
                    return (
                      <button
                        key={c.spec.id}
                        id={`nv-row-${i}`}
                        data-nav-row={i}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`group w-full text-left px-3 py-1.5 flex items-center gap-2 cursor-pointer ${
                          active ? 'bg-[var(--accent-line)]/15' : 'hover:bg-[var(--accent-line)]/10'
                        }`}
                        onClick={() => {
                          runCmd(c.spec.id);
                          onClose();
                        }}
                        onMouseEnter={() => setSel(i)}
                      >
                        <span className="text-[var(--faint)] inline-flex shrink-0">
                          <Icon />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[13px] text-[var(--ink)] font-medium truncate">
                            {c.label}
                          </span>
                        </span>
                        <span
                          className="text-[11px] text-[var(--accent-line)] opacity-0 group-hover:opacity-100 shrink-0"
                          style={{ opacity: active ? 1 : undefined }}
                        >
                          ⏎
                        </span>
                      </button>
                    );
                  })}
                  {filtered.length > 0 && (
                    <div className="px-3 pt-1.5 pb-0.5 text-[10px] uppercase tracking-wider text-[var(--faint)]">
                      {t('nv.variables')}
                    </div>
                  )}
                  {filtered.map((e, j) => {
                    const i = cmds.length + j;
                    const Icon = KIND_ICON[e.defs[0]?.kind ?? 'math'];
                    const active = i === safeSel;
                    return (
                      <button
                        key={e.name}
                        id={`nv-row-${i}`}
                        data-nav-row={i}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`w-full text-left px-3 py-1.5 flex items-center gap-2 cursor-pointer ${
                          active ? 'bg-[var(--accent-line)]/15' : 'hover:bg-[var(--accent-line)]/10'
                        }`}
                        onClick={() => setSel(i)}
                        onMouseEnter={() => setSel(i)}
                      >
                        <span className="text-[var(--faint)] inline-flex shrink-0">
                          <Icon />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[13px] text-[var(--ink)] font-medium truncate">
                            {e.name}
                          </span>
                          <span className="block text-[10px] text-[var(--faint)] truncate">
                            {e.uses.length > 0 ? t('nv.usedIn', { n: e.uses.length }) : '—'}
                          </span>
                        </span>
                        {e.defs[0]?.value != null && (
                          <span
                            className="text-[11px] text-[var(--faint)] font-mono truncate max-w-[72px]"
                            title={e.defs[0].value}
                          >
                            {e.defs[0].value}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
            {/* детали: команда или определения/использования */}
            <div className="flex-1 min-w-0 overflow-y-auto p-3">
              {!cur ? (
                <div className="text-[13px] text-[var(--faint)]">{t('nv.empty')}</div>
              ) : cur.t === 'cmd' ? (
                <>
                  <div className="text-[15px] font-semibold text-[var(--ink)] mb-2 break-all">
                    {cur.cmd.label}
                  </div>
                  <button
                    type="button"
                    className="text-[12px] px-3 min-h-[34px] rounded-lg border border-[var(--accent-line)]/50 bg-[var(--accent-line)]/10 text-[var(--ink)] hover:bg-[var(--accent-line)]/20 cursor-pointer"
                    onClick={() => {
                      runCmd(cur.cmd.spec.id);
                      onClose();
                    }}
                  >
                    {t('nv.run')}
                  </button>
                </>
              ) : curVar ? (
                <>
                  <div className="text-[15px] font-semibold text-[var(--ink)] mb-2 break-all">
                    {curVar.name}
                  </div>
                  <div className="text-[11px] uppercase tracking-wider text-[var(--faint)] mb-1">
                    {t('nv.defs')}
                  </div>
                  {curVar.defs.length === 0 ? (
                    <div className="text-[12px] text-[var(--faint)] mb-3">—</div>
                  ) : (
                    <ul className="space-y-1 mb-3">
                      {curVar.defs.map((d, i) => (
                        <BlockRow
                          key={d.id}
                          b={d}
                          label={t(KIND_LABEL[d.kind])}
                          onGo={() => focusBlock(d.id)}
                          emphasize={i === curVar.defs.length - 1}
                        />
                      ))}
                    </ul>
                  )}
                  <div className="text-[11px] uppercase tracking-wider text-[var(--faint)] mb-1">
                    {t('nv.uses')}
                  </div>
                  {curVar.uses.length === 0 ? (
                    <div className="text-[12px] text-[var(--faint)]">—</div>
                  ) : (
                    <ul className="space-y-1">
                      {curVar.uses.map((u) => (
                        <BlockRow
                          key={u.id}
                          b={u}
                          label={t(KIND_LABEL[u.kind])}
                          onGo={() => focusBlock(u.id)}
                        />
                      ))}
                    </ul>
                  )}
                </>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function BlockRow({
  b,
  label,
  onGo,
  emphasize,
}: {
  b: NavBlock;
  label: string;
  onGo: () => void;
  emphasize?: boolean;
}) {
  return (
    <li
      className={`flex items-center gap-2 rounded-lg px-2 py-1.5 border cursor-pointer group ${
        emphasize
          ? 'border-[var(--accent-line)]/50 bg-[var(--accent-line)]/10'
          : 'border-[var(--line)]/60 hover:border-[var(--accent-line)]/50'
      }`}
      onClick={onGo}
    >
      <span className="text-[10px] uppercase tracking-wider text-[var(--accent-ink)] shrink-0">
        {label}
      </span>
      <span className="text-[12px] text-[var(--ink)] truncate flex-1 font-mono">{b.snippet}</span>
      {b.value != null && (
        <span className="text-[11px] text-[var(--faint)] font-mono truncate max-w-[90px]">
          {' '}
          = {b.value}
        </span>
      )}
      <span className="text-[11px] text-[var(--accent-line)] opacity-0 group-hover:opacity-100 shrink-0">
        {t('nv.goto')}
      </span>
    </li>
  );
}
