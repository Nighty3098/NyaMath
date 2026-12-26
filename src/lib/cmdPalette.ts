import type { Lang } from '../i18n';
import { fuzzyScore } from './assistant';

/**
 * Ctrl+K Command Palette (DESIGN.md §5 п.6): команды + переменные в одном
 * месте с fuzzy-поиском. Урок Jupyter: только direct-match — провал,
 * поэтому ранжируем через fuzzyScore (префикс > подстрока > подпосл.).
 */

export type CmdId =
  | 'ins-math'
  | 'ins-text'
  | 'ins-toc'
  | 'ins-plot'
  | 'ins-contour'
  | 'ins-3d'
  | 'ins-prog'
  | 'ins-sim'
  | 'ins-slider'
  | 'ins-geometry'
  | 'ins-chem'
  | 'recalc'
  | 'calc-now'
  | 'scope-mon'
  | 'quickstart'
  | 'ex20'
  | 'ex-advanced'
  | 'theme'
  | 'grid'
  | 'pages'
  | 'inspector'
  | 'reference'
  | 'origin-0'
  | 'origin-1'
  | 'animation'
  | 'projector'
  | 'subst'
  | 'code-export'
  | 'formula-solver'
  | 'input-form'
  | 'report-preview';

export interface CmdSpec {
  id: CmdId;
  ru: string;
  en: string;
  /** дополнительные ключи для fuzzy (синонимы, англ. транслит) */
  keywords: string[];
}

export const COMMANDS: CmdSpec[] = [
  {
    id: 'ins-math',
    ru: 'Новый мат-блок',
    en: 'New math block',
    keywords: ['math', 'formula', 'мат', 'формула', ':='],
  },
  {
    id: 'ins-text',
    ru: 'Новый текстовый блок',
    en: 'New text block',
    keywords: ['text', 'текст', 'заголовок', 'heading'],
  },
  {
    id: 'ins-toc',
    ru: 'Оглавление',
    en: 'Table of contents',
    keywords: ['toc', 'contents', 'оглавление', 'содержание', 'раздел'],
  },
  {
    id: 'ins-plot',
    ru: 'Новый 2D-график',
    en: 'New 2D plot',
    keywords: ['plot', 'graph', 'график', 'plt'],
  },
  {
    id: 'ins-contour',
    ru: 'Новый контурный график',
    en: 'New contour plot',
    keywords: ['contour', 'контур'],
  },
  {
    id: 'ins-3d',
    ru: 'Новый 3D-график',
    en: 'New 3D plot',
    keywords: ['3d', 'surface', 'поверхность'],
  },
  {
    id: 'ins-prog',
    ru: 'Новый program-блок',
    en: 'New program block',
    keywords: ['program', 'code', 'программа', 'код', 'if', 'for'],
  },
  {
    id: 'ins-sim',
    ru: 'Новая симуляция',
    en: 'New simulation',
    keywords: ['sim', 'ode', 'симуляция', 'модель'],
  },
  {
    id: 'ins-slider',
    ru: 'Новый слайдер',
    en: 'New slider',
    keywords: ['slider', 'слайдер', 'manipulate', 'bind'],
  },
  {
    id: 'ins-geometry',
    ru: 'Новая геометрия',
    en: 'New geometry',
    keywords: [
      'geometry',
      'геометрия',
      'точка',
      'отрезок',
      'окружность',
      'point',
      'segment',
      'circle',
    ],
  },
  {
    id: 'ins-chem',
    ru: 'Химия и частицы (2D/3D)',
    en: 'Chemistry & particles (2D/3D)',
    keywords: [
      'chem',
      'chemistry',
      'molecule',
      'reaction',
      'particle',
      'atom',
      'химия',
      'молекула',
      'реакция',
      'частицы',
      'атом',
    ],
  },
  {
    id: 'recalc',
    ru: 'Пересчитать всё',
    en: 'Recalculate all',
    keywords: ['recalc', 'calc', 'пересчет', 'пересчёт'],
  },
  {
    id: 'calc-now',
    ru: 'Пересчитать видимые',
    en: 'Recalculate visible',
    keywords: ['visible', 'now', 'видимые'],
  },
  {
    id: 'scope-mon',
    ru: 'Пульт переменных',
    en: 'Variable scope monitor',
    keywords: ['scope', 'monitor', 'пульт', 'телеметрия'],
  },
  {
    id: 'quickstart',
    ru: 'Быстрый старт: парабола со слайдером',
    en: 'Quickstart: parabola with slider',
    keywords: ['quickstart', 'старт', 'parabola', 'парабола', 'slider', 'demo', 'демо', '60'],
  },
  {
    id: 'ex20',
    ru: 'Пример: электродинамика',
    en: 'Example: electrodynamics',
    keywords: ['example', 'пример', 'variant', 'ex20'],
  },
  {
    id: 'ex-advanced',
    ru: 'Пример: матрицы и программы',
    en: 'Example: matrices & programs',
    keywords: ['advanced', 'матрицы', 'демо'],
  },
  {
    id: 'theme',
    ru: 'Переключить тему',
    en: 'Toggle theme',
    keywords: ['theme', 'dark', 'тема', 'темная', 'тёмная'],
  },
  { id: 'grid', ru: 'Переключить сетку', en: 'Toggle grid', keywords: ['grid', 'сетка', 'snap'] },
  {
    id: 'pages',
    ru: 'Страницы A4',
    en: 'A4 page view',
    keywords: ['pages', 'page', 'a4', 'страницы', 'печать', 'print', 'layout'],
  },
  {
    id: 'inspector',
    ru: 'Инспектор свойств',
    en: 'Property inspector',
    keywords: ['inspector', 'properties', 'свойства', 'инспектор', 'panel', 'панель'],
  },
  {
    id: 'reference',
    ru: 'Справочник функций и шаблонов',
    en: 'Function and template reference',
    keywords: ['reference', 'help', 'справка', 'справочник', 'функции', 'шаблоны', 'functions'],
  },
  {
    id: 'origin-0',
    ru: 'ORIGIN = 0',
    en: 'ORIGIN = 0',
    keywords: ['origin', 'index', 'индекс', 'нумерация', 'с нуля'],
  },
  {
    id: 'origin-1',
    ru: 'ORIGIN = 1',
    en: 'ORIGIN = 1',
    keywords: ['origin', 'index', 'индекс', 'нумерация'],
  },
  {
    id: 'animation',
    ru: 'Анимация (FRAME)',
    en: 'Animation (FRAME)',
    keywords: ['animation', 'frame', 'анимация', 'кадр', 'play'],
  },
  {
    id: 'projector',
    ru: 'Режим проектора',
    en: 'Projector mode',
    keywords: ['projector', 'presentation', 'проектор', 'презентация', 'крупно'],
  },
  {
    id: 'subst',
    ru: 'Показывать подстановку',
    en: 'Show substitution',
    keywords: ['substitution', 'подстановка', 'промежуточные', 'значения'],
  },
  {
    id: 'code-export',
    ru: 'Экспорт кода C/Python/MATLAB',
    en: 'Export code C/Python/MATLAB',
    keywords: ['code', 'export', 'python', 'matlab', 'c', 'код', 'экспорт'],
  },
  {
    id: 'formula-solver',
    ru: 'Решатель формул',
    en: 'Formula solver',
    keywords: ['formula', 'solver', 'solve', 'формула', 'решатель', 'fx'],
  },
  {
    id: 'input-form',
    ru: 'Форма ввода',
    en: 'Input form',
    keywords: ['form', 'input', 'форма', 'ввод', 'заказчик', 'customer'],
  },
  {
    id: 'report-preview',
    ru: 'Превью отчёта',
    en: 'Report preview',
    keywords: ['report', 'отчет', 'отчёт', 'preview', 'печать', 'print', 'hide', '#hide'],
  },
];

export interface RankedCmd {
  spec: CmdSpec;
  label: string;
  score: number;
}

export function cmdLabel(spec: CmdSpec, lang: Lang): string {
  return lang === 'ru' ? spec.ru : spec.en;
}

/** Ранжированные команды для запроса; пустой запрос — все по порядку. */
export function filterCommands(q: string, lang: Lang, limit = 8): RankedCmd[] {
  const query = q.trim().toLowerCase();
  if (!query) {
    return COMMANDS.map((spec) => ({ spec, label: cmdLabel(spec, lang), score: 1 }));
  }
  const out: RankedCmd[] = [];
  for (const spec of COMMANDS) {
    const label = cmdLabel(spec, lang);
    let best = fuzzyScore(query, label);
    for (const kw of spec.keywords) {
      const s = fuzzyScore(query, kw);
      if (s > best) best = s;
    }
    // запасной вариант: подстрока по второму языку
    if (best <= 0) {
      const other = lang === 'ru' ? spec.en : spec.ru;
      if (other.toLowerCase().includes(query)) best = 1;
    }
    if (best > 0) out.push({ spec, label, score: best });
  }
  out.sort((a, b) => b.score - a.score || a.label.length - b.label.length);
  return out.slice(0, limit);
}

/** Fuzzy-оценка имени переменной (имя важнее сниппета). */
export function varScore(query: string, name: string, snippet: string): number {
  const s = fuzzyScore(query, name);
  if (s > 0) return s + 50;
  const nq = query.trim().toLowerCase();
  if (nq && snippet.toLowerCase().includes(nq)) return 1;
  return 0;
}
