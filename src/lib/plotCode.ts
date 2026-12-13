/**
 * Show Code для 2D-графика (MATLAB-паттерн «покрутил мышью → получил код»):
 * текущие настройки plot-блока — копируемым текстом + дублирование блока.
 * Чистые функции поверх MathBlockData — тестируются без DOM.
 */
import type { MathBlockData } from '../engine/dependencies';

/** Настройки plot-блока текстом: вставить в новый plot-блок — получишь тот же график. */
export function plotBlockToCode(b: MathBlockData, lang: 'ru' | 'en' = 'ru'): string {
  const L = lang === 'ru';
  const fn = (b.plotFn ?? 'sin(x)').trim() || 'sin(x)';
  const xmin = b.plotXmin ?? -10;
  const xmax = b.plotXmax ?? 10;
  const lines = [
    L
      ? '// NyaMath plot: вставь выражение в новый plot-блок, выставь диапазон'
      : '// NyaMath plot: paste into a new plot block, set the range',
    `expression: ${fn}`,
    `x: [${xmin}, ${xmax}]`,
    ...(traceOf(b) === 'field' ? [`y: [${b.plotYmin ?? -5}, ${b.plotYmax ?? 5}]`] : []),
    `projection: ${b.plotProj === 'polar' ? 'polar' : 'xy'} | trace: ${traceOf(b)} | logx: ${b.plotLogx === true ? 'on' : 'off'}`,
    `grid: ${(b.plotGrid ?? true) ? 'on' : 'off'} | legend: ${(b.plotLegend ?? true) ? 'on' : 'off'}`,
  ];
  const title = (b.plotTitle ?? '').trim();
  if (title) lines.push(`title: ${title}`);
  const xl = axisLabel(b.plotXLabel, b.plotXUnit);
  const yl = axisLabel(b.plotYLabel, b.plotYUnit);
  if (xl) lines.push(`xlabel: ${xl}`);
  if (yl) lines.push(`ylabel: ${yl}`);
  const err = (b.plotErr ?? '').trim();
  if (err) lines.push(`${L ? 'погрешности' : 'error bars'}: ${err}`);
  const y2 = (b.plotY2Fn ?? '').trim();
  if (y2) {
    const y2l = (b.plotY2Label ?? '').trim();
    lines.push(`y2: ${y2}${y2l ? ` (${y2l})` : ''}`);
  }
  if (b.plotPaper === true) lines.push(L ? 'стиль: для статьи (paper)' : 'style: paper');
  lines.push(
    `${L ? 'точек' : 'points'}: ${b.plotMaxPoints === 0 ? 'all' : (b.plotMaxPoints ?? 'auto')}`,
  );
  return lines.join('\n') + '\n';
}

/**
 * Show Code для 3D-блока: параметры поверхности/точек текстом.
 * Вставил в новый 3D-блок (или использовал как чек-лист) — получил ту же сцену.
 */
export function plot3dBlockToCode(b: MathBlockData, lang: 'ru' | 'en' = 'ru'): string {
  const L = lang === 'ru';
  const fn = (b.plotFn ?? 'sin(sqrt(x^2+y^2))').trim() || 'sin(sqrt(x^2+y^2))';
  return (
    [
      L
        ? '// NyaMath plot3d: вставь выражение в новый 3D-блок и выставь диапазоны'
        : '// NyaMath plot3d: paste into a new 3D block and set the ranges',
      `expression: ${fn}`,
      `x: [${b.plotXmin ?? -5}, ${b.plotXmax ?? 5}]`,
      `y: [${b.plotYmin ?? -5}, ${b.plotYmax ?? 5}]`,
      `mode: ${b.plotMode ?? 'auto'} | resolution: ${b.plotResolution ?? 48} | wireframe: ${b.plotWireframe === true ? 'on' : 'off'}`,
      `size: ${b.w ?? 560}×${b.h ?? 560}`,
    ].join('\n') + '\n'
  );
}

/** Show Code для контурного графика: выражение, диапазоны, разрешение, оформление. */
export function contourBlockToCode(b: MathBlockData, lang: 'ru' | 'en' = 'ru'): string {
  const L = lang === 'ru';
  const fn = (b.plotFn ?? 'sin(sqrt(x^2+y^2))').trim() || 'sin(sqrt(x^2+y^2))';
  const lines = [
    L
      ? '// NyaMath contour: вставь выражение в новый contour-блок'
      : '// NyaMath contour: paste into a new contour block',
    `expression: ${fn}`,
    `x: [${b.plotXmin ?? -5}, ${b.plotXmax ?? 5}]`,
    `y: [${b.plotYmin ?? -5}, ${b.plotYmax ?? 5}]`,
    `resolution: ${b.plotResolution ?? 48} | grid: ${(b.plotGrid ?? true) ? 'on' : 'off'}`,
  ];
  const title = (b.plotTitle ?? '').trim();
  if (title) lines.push(`title: ${title}`);
  lines.push(`size: ${b.w ?? 460}×${b.h ?? 300}`);
  return lines.join('\n') + '\n';
}

/** Show Code для program-блока: сигнатура экспорта, исходник и результат. */
export function programBlockToCode(b: MathBlockData, lang: 'ru' | 'en' = 'ru'): string {
  const L = lang === 'ru';
  const params = (b.programParams ?? []).join(', ');
  const head = b.exportName
    ? `${b.exportName}(${params}) :=`
    : L
      ? '// exportName не задан: результат остаётся локальным'
      : '// no exportName: the result stays local';
  const lines = [
    L
      ? '// NyaMath program: вставь в новый program-блок'
      : '// NyaMath program: paste into a new program block',
    head,
    b.rawInput.trim(),
  ];
  if ((b.resultStr ?? '').trim()) {
    lines.push(`// ${L ? 'результат' : 'result'}: ${b.resultStr.trim()}`);
  }
  return lines.join('\n') + '\n';
}

function traceOf(b: MathBlockData): string {
  return b.plotTrace === 'bar' ||
    b.plotTrace === 'stem' ||
    b.plotTrace === 'arrow' ||
    b.plotTrace === 'field'
    ? b.plotTrace
    : 'line';
}

function axisLabel(label: string | undefined, unit: string | undefined): string {
  const l = (label ?? '').trim();
  const u = (unit ?? '').trim();
  if (l && u) return `${l} [${u}]`;
  return l || u;
}

/** Поля plot-блока для дублирования (всё кроме id/позиции/результатов). */
export function plotBlockPatch(b: MathBlockData): Partial<MathBlockData> {
  const patch: Partial<MathBlockData> = {
    rawInput: 'plot',
    kind: 'plot',
    plotFn: b.plotFn,
    plotXmin: b.plotXmin,
    plotXmax: b.plotXmax,
    plotYmin: b.plotYmin,
    plotYmax: b.plotYmax,
    plotProj: b.plotProj,
    plotTrace: b.plotTrace,
    plotErr: b.plotErr,
    plotLogx: b.plotLogx,
    plotXUnit: b.plotXUnit,
    plotYUnit: b.plotYUnit,
    plotTitle: b.plotTitle,
    plotXLabel: b.plotXLabel,
    plotYLabel: b.plotYLabel,
    plotGrid: b.plotGrid,
    plotLegend: b.plotLegend,
    plotY2Fn: b.plotY2Fn,
    plotY2Label: b.plotY2Label,
    plotPaper: b.plotPaper,
    plotMaxPoints: b.plotMaxPoints,
    w: b.w ?? null,
    h: b.h ?? null,
  };
  // undefined и null не тащим — addPlotBlock зальёт дефолты
  for (const k of Object.keys(patch) as (keyof typeof patch)[]) {
    if (patch[k] === undefined || patch[k] === null) delete patch[k];
  }
  return patch;
}
