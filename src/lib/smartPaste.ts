/**
 * lib/smartPaste — умная вставка из буфера: LaTeX, OMML из Word, таблицы.
 *
 * Один классификатор для холста и редакторов. Возвращает готовую строку
 * NyaMath для math-блока (LaTeX/OMML → синтаксис листа, таблица → матрица)
 * либо помечает текст как таблицу/обычный текст.
 */
import { numericTableToMatrix, parseCell, parseTable } from './tableIO';
import { ommlHtmlToMath } from './docxImport';

export interface ClassifiedPaste {
  source: 'omml' | 'latex' | 'table' | 'markdown-table';
  /** Готовая строка NyaMath для math-блока/редактора (нет, если таблица текстовая). */
  math: string | null;
  /** Ячейки таблицы (уже разобранные числа/текст). */
  rows?: (number | string | null)[][];
  /** Исходная Markdown-таблица (чтобы вставить её текстовым блоком). */
  markdown?: string;
}

/** LaTeX-команды, по которым узнаём формулу (а не путь `C:\Users`). */
const LATEX_CMD =
  /^\\(?:frac|sqrt|cdot|times|div|pi|alpha|beta|gamma|delta|theta|lambda|mu|sigma|omega|phi|sum|int|lim|sin|cos|tan|cot|ln|log|exp|left|right|text|begin|end|overline|vec|hat|partial|infty|le|ge|ne|approx|pm|mp|Delta|Omega)/;

const CMD_MAP: Record<string, string> = {
  cdot: '*',
  times: '*',
  div: '/',
  pm: '+-',
  mp: '-',
  infty: 'Infinity',
  le: '<=',
  leq: '<=',
  ge: '>=',
  geq: '>=',
  ne: '!=',
  neq: '!=',
  approx: '~=',
  to: '->',
  rightarrow: '->',
  leftarrow: '<-',
  quad: ' ',
  qquad: ' ',
  pi: 'pi',
  theta: 'theta',
  phi: 'phi',
  lambda: 'lambda',
  mu: 'mu',
  sigma: 'sigma',
  omega: 'omega',
  alpha: 'alpha',
  beta: 'beta',
  gamma: 'gamma',
  delta: 'delta',
  eps: 'eps',
  epsilon: 'epsilon',
  zeta: 'zeta',
  eta: 'eta',
  rho: 'rho',
  tau: 'tau',
  xi: 'xi',
  psi: 'psi',
  Delta: 'Delta',
  Omega: 'Omega',
};

function skipWs(s: string, i: number): number {
  while (i < s.length && /\s/.test(s[i] as string)) i++;
  return i;
}

/** `{...}` с балансом скобок начиная с i (пробелы перед скобкой пропускаются). */
function readBraced(s: string, i: number): { body: string; end: number } | null {
  i = skipWs(s, i);
  if (s[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}') {
      depth--;
      if (depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
    }
  }
  return null;
}

/** `\begin{matrix}…\end{matrix}` и родственные окружения → матрица/строки. */
function convertEnvironments(s: string): string {
  return s.replace(
    /\\begin\{([a-zA-Z]+)\}([\s\S]*?)\\end\{\1\}/g,
    (_m, env: string, body: string) => {
      const rows = body
        .split(/\\\\/)
        .map((r) => r.trim())
        .filter((r) => r.length > 0);
      const cells = rows.map((r) => r.split('&').map((c) => convertLatex(c.trim())));
      if (/(matrix|array|align|gather|split)/i.test(env)) {
        return `[${cells.map((r) => r.join(', ')).join('; ')}]`;
      }
      return cells.map((r) => r.join(' ')).join('\n');
    },
  );
}

/** Рекурсивный конвертер LaTeX-подмножества в запись NyaMath. */
function convertLatex(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; ) {
    const ch = s[i] as string;
    if (ch === '\\') {
      const m = /^\\([a-zA-Z]+)\*?/.exec(s.slice(i));
      if (!m) {
        const n = s[i + 1] ?? '';
        if (n === '\\') {
          out += '\n';
          i += 2;
        } else if (n === ',' || n === ';' || n === '!' || n === ' ') {
          out += ' ';
          i += 2;
        } else if ('{}%&_#'.includes(n)) {
          out += n;
          i += 2;
        } else {
          out += n;
          i += 2;
        }
        continue;
      }
      const name = m[1] as string;
      i += m[0].length;
      if (name === 'frac') {
        const a = readBraced(s, i);
        const b = a ? readBraced(s, a.end) : null;
        if (a && b) {
          out += `((${convertLatex(a.body)})/(${convertLatex(b.body)}))`;
          i = b.end;
        } else {
          out += '/';
        }
        continue;
      }
      if (name === 'sqrt') {
        let j = skipWs(s, i);
        let deg: string | null = null;
        if (s[j] === '[') {
          const close = s.indexOf(']', j);
          if (close > j) {
            deg = s.slice(j + 1, close);
            j = close + 1;
          }
        }
        const g = readBraced(s, j);
        if (g) {
          out += deg
            ? `((${convertLatex(g.body)})^(1/(${convertLatex(deg)})))`
            : `sqrt(${convertLatex(g.body)})`;
          i = g.end;
        } else {
          out += 'sqrt';
        }
        continue;
      }
      if (
        /^(text|mathrm|mathit|operatorname|mathbf|overline|underline|vec|hat|bar|tilde)$/.test(
          name,
        )
      ) {
        const g = readBraced(s, i);
        if (g) {
          out += convertLatex(g.body);
          i = g.end;
        }
        continue;
      }
      if (name === 'left' || name === 'right') continue;
      out += CMD_MAP[name] ?? name;
      continue;
    }
    if (ch === '{') {
      const g = readBraced(s, i);
      if (g) {
        out += `(${convertLatex(g.body)})`;
        i = g.end;
      } else i++;
      continue;
    }
    if (ch === '}') {
      i++;
      continue;
    }
    if (ch === '^' || ch === '_') {
      out += ch;
      i++;
      const j = skipWs(s, i);
      if (s[j] === '{') {
        const g = readBraced(s, j);
        if (g) {
          out += `(${convertLatex(g.body)})`;
          i = g.end;
          continue;
        }
      } else if (j < s.length) {
        out += s[j];
        i = j + 1;
        continue;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** LaTeX (с обёрткой `$…$`, `\\[…\\]`, `\\(…\\)` или без) → NyaMath. */
export function latexToMath(input: string): string {
  let s = input.trim();
  s = s
    .replace(/^\$\$([\s\S]*?)\$\$$/, '$1')
    .replace(/^\$([\s\S]*?)\$$/, '$1')
    .replace(/^\\\[([\s\S]*?)\\\]$/, '$1')
    .replace(/^\\\(([\s\S]*?)\\\)$/, '$1');
  s = convertEnvironments(s);
  s = convertLatex(s);
  return s
    .replace(/−/g, '-')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Markdown-таблица `| a | b |` + разделитель → строки ячеек. */
export function parseMarkdownTable(text: string): string[][] | null {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2 || !lines.every((l) => l.includes('|'))) return null;
  const split = (line: string): string[] => {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map((c) => c.trim());
  };
  const head = split(lines[0] as string);
  const sep = split(lines[1] as string);
  if (head.length < 2 || sep.length < 2) return null;
  if (!sep.every((c) => /^:?-{2,}:?$/.test(c))) return null;
  const rows = [head, ...lines.slice(2).map(split)];
  const width = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => {
    while (r.length < width) r.push('');
    return r;
  });
}

/** CSV/TSV/Excel-copy-paste → таблица, если это действительно таблица. */
export function delimitedTable(text: string): (number | string | null)[][] | null {
  if (!/[\t;,]|\n/.test(text)) return null;
  const rows = parseTable(text);
  if (rows.length < 2) return null;
  const width = Math.max(...rows.map((r) => r.length));
  return width >= 2 ? rows : null;
}

function classifyLatex(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const wrapped = /^\$\$?[\s\S]*\$\$?$/.test(t) || /^\\[[(][\s\S]*\\[)\]]$/.test(t);
  if (wrapped || (t.includes('\\') && LATEX_CMD.test(t))) {
    const out = latexToMath(t);
    return out || null;
  }
  return null;
}

/**
 * Классифицировать буфер обмена. null — обычный текст, вставляем как есть.
 * Приоритет: OMML (Word) → LaTeX → Markdown-таблица → CSV/TSV.
 */
export function classifyPaste(text: string, html?: string): ClassifiedPaste | null {
  if (html) {
    const omml = ommlHtmlToMath(html);
    if (omml) return { source: 'omml', math: omml };
  }
  const tex = classifyLatex(text);
  if (tex) return { source: 'latex', math: tex };

  const md = parseMarkdownTable(text);
  if (md) {
    const rows = md.map((r) => r.map((c) => parseCell(c)));
    return {
      source: 'markdown-table',
      rows,
      math: numericTableToMatrix(rows),
      markdown: text.trim(),
    };
  }
  const rows = delimitedTable(text);
  if (rows) return { source: 'table', rows, math: numericTableToMatrix(rows) };
  return null;
}
