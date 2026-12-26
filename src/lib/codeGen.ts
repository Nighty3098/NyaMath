/**
 * lib/codeGen — экспорт листа в C / Python / MATLAB.
 *
 * Выражения разбираются обычным mathjs-парсером и обходятся по AST, поэтому
 * одинаковая логика работает для трёх языков: скобки, степени, вызовы,
 * индексация, диапазоны. Блоки-программы транслируются построчно для
 * Python/MATLAB (for/if/while/else/end); для C сложные программы честно
 * комментируются, а не переводятся в неверный код.
 *
 * Ограничения честно пишутся в шапке файла: единицы измерения не переводятся,
 * а матричная арифметика в чистом Python/C отличается от mathjs.
 */
import { parse } from 'mathjs';
import type { MathBlockData } from '../engine/dependencies';
import { isReportVisible } from './blocks';
import { preprocessRanges } from '../engine/mathEngine';

export type CodeLang = 'python' | 'matlab' | 'c';

interface LineNode {
  type: string;
  [k: string]: unknown;
}

function asNode(n: unknown): LineNode {
  return n as LineNode;
}

function parseExpr(src: string): LineNode | null {
  try {
    return asNode(parse(preprocessRanges(src.trim())));
  } catch {
    return null;
  }
}

function symbol(name: string, lang: CodeLang): string {
  switch (name) {
    case 'pi':
      return lang === 'python' ? 'math.pi' : lang === 'c' ? 'M_PI' : 'pi';
    case 'e':
      return lang === 'python' ? 'math.e' : lang === 'c' ? 'M_E' : 'exp(1)';
    case 'j':
      return lang === 'python' ? '1j' : lang === 'matlab' ? '1i' : '0 /* imaginary */';
    case 'Infinity':
      return lang === 'python' ? 'math.inf' : lang === 'c' ? 'INFINITY' : 'Inf';
    case 'seq':
    case 'last':
    case 'length':
    case 'vectorSum':
      return name;
    default:
      return name;
  }
}

const PY_MATH = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'exp',
  'sqrt',
  'floor',
  'ceil',
  'log10',
  'log2',
  'atan2',
  'hypot',
]);

function funcName(name: string, argc: number, lang: CodeLang): string {
  if (name === 'ln') return lang === 'python' ? 'math.log' : 'log';
  if (name === 'log') {
    if (argc > 1) {
      if (lang === 'python') return 'math.log';
      if (lang === 'matlab') return 'log';
      return 'log';
    }
    return lang === 'python' ? 'math.log10' : 'log10';
  }
  if (name === 'abs') return lang === 'c' ? 'fabs' : 'abs';
  if (lang === 'python' && PY_MATH.has(name)) return `math.${name}`;
  return name;
}

function gen(node: LineNode, lang: CodeLang): string {
  switch (node.type) {
    case 'ConstantNode': {
      const v = node.value;
      if (typeof v === 'string') {
        if (lang === 'python') return JSON.stringify(v);
        if (lang === 'matlab') return `'${v.replace(/'/g, "''")}'`;
        return JSON.stringify(v);
      }
      return String(v);
    }
    case 'SymbolNode':
      return symbol(String(node.name ?? ''), lang);
    case 'ParenthesisNode':
      return `(${gen(asNode(node.content), lang)})`;
    case 'OperatorNode': {
      const fn = String(node.fn ?? node.op ?? '');
      const args = (node.args as unknown[]).map((a) => asNode(a));
      const a = args[0] ? gen(args[0], lang) : '';
      const b = args[1] ? gen(args[1], lang) : '';
      const both = (op: string): string => `${a} ${op} ${b}`;
      switch (fn) {
        case 'add':
          return both('+');
        case 'subtract':
          return both('-');
        case 'multiply':
          return both('*');
        case 'divide':
          return both('/');
        case 'pow':
          return lang === 'python' ? `${a} ** ${b}` : lang === 'c' ? `pow(${a}, ${b})` : both('^');
        case 'mod':
          return lang === 'matlab'
            ? `mod(${a}, ${b})`
            : lang === 'c'
              ? `fmod(${a}, ${b})`
              : both('%');
        case 'unaryMinus':
          return `-${a}`;
        case 'unaryPlus':
          return `+${a}`;
        case 'factorial':
          return lang === 'python' ? `math.factorial(${a})` : `${a}!`;
        case 'and':
          return lang === 'python' ? `${a} and ${b}` : both('&&');
        case 'or':
          return lang === 'python' ? `${a} or ${b}` : both('||');
        case 'equal':
          return both('==');
        case 'unequal':
          return both(lang === 'matlab' ? '~=' : '!=');
        case 'smaller':
          return both('<');
        case 'larger':
          return both('>');
        case 'smallerEq':
          return both('<=');
        case 'largerEq':
          return both('>=');
        default:
          return args.length ? `${fn}(${args.map((x) => gen(x, lang)).join(', ')})` : fn;
      }
    }
    case 'FunctionNode': {
      const fn = asNode(node.fn);
      const name = fn.type === 'SymbolNode' ? String(fn.name ?? '') : fn.toString();
      const args = (node.args as unknown[]).map((a) => asNode(a));
      if (name === 'log' && args.length > 1 && lang !== 'python') {
        const a = gen(args[0] as LineNode, lang);
        const base = gen(args[1] as LineNode, lang);
        return `(log(${a}) / log(${base}))`;
      }
      const mapped = funcName(name, args.length, lang);
      return `${mapped}(${args.map((x) => gen(x, lang)).join(', ')})`;
    }
    case 'ArrayNode': {
      const items = (node.items as unknown[]).map((x) => asNode(x));
      if (items.every((x) => x.type === 'ArrayNode')) {
        const rows = items.map((row) =>
          (row.items as unknown[]).map((cell) => gen(asNode(cell), lang)),
        );
        if (lang === 'matlab') return `[${rows.map((r) => r.join(', ')).join('; ')}]`;
        return `[${rows.map((r) => `[${r.join(', ')}]`).join(', ')}]`;
      }
      return `[${items.map((x) => gen(x, lang)).join(', ')}]`;
    }
    case 'AccessorNode': {
      const obj = gen(asNode(node.object), lang);
      const index = asNode(node.index);
      const dims = ((index.dimensions as unknown[]) ?? []).map((d) => gen(asNode(d), lang));
      if (lang === 'matlab') return `${obj}(${dims.join(', ')})`;
      return dims.reduce((s, d) => `${s}[${d}]`, obj);
    }
    case 'RangeNode': {
      const a = gen(asNode(node.start), lang);
      const b = gen(asNode(node.end), lang);
      const step = node.step ? gen(asNode(node.step), lang) : null;
      if (lang === 'matlab') return step ? `${a}:${step}:${b}` : `${a}:${b}`;
      return step ? `seq(${a}, ${b}, ${step})` : `seq(${a}, ${b})`;
    }
    case 'AssignmentNode': {
      const obj = asNode(node.object);
      const value = gen(asNode(node.value), lang);
      if (obj.type === 'SymbolNode') return `${String(obj.name)} = ${value}`;
      if (obj.type === 'AccessorNode') {
        const target = gen(obj, lang);
        return `${target} = ${value}`;
      }
      return `${obj.toString()} = ${value}`;
    }
    case 'ConditionalNode': {
      const cond = gen(asNode(node.condition), lang);
      const t = gen(asNode(node.trueExpr), lang);
      const f = gen(asNode(node.falseExpr), lang);
      if (lang === 'python') return `${t} if ${cond} else ${f}`;
      if (lang === 'c') return `(${cond} ? ${t} : ${f})`;
      return `(${cond}) * (${t}) + (1 - (${cond})) * (${f})`;
    }
    case 'RelationalNode': {
      const conds = (node.conditions as unknown[]).map((c) => asNode(c));
      const params = (node.params as unknown[]).map((p) => asNode(p));
      const ops = conds.map((c) => String(c));
      const parts: string[] = [];
      for (let k = 0; k < ops.length; k++) {
        const left = gen(params[k] as LineNode, lang);
        const right = gen(params[k + 1] as LineNode, lang);
        const op =
          ops[k] === 'equal'
            ? '=='
            : ops[k] === 'unequal'
              ? lang === 'matlab'
                ? '~='
                : '!='
              : ops[k] === 'smaller'
                ? '<'
                : ops[k] === 'larger'
                  ? '>'
                  : ops[k] === 'smallerEq'
                    ? '<='
                    : '>=';
        parts.push(`${left} ${op} ${right}`);
      }
      return parts.join(lang === 'python' ? ' and ' : ' && ');
    }
    default:
      return node.toString();
  }
}

function header(lang: CodeLang): string[] {
  if (lang === 'python') {
    return [
      '# Generated by NyaMath. Units are not translated; matrices are plain lists.',
      'import math',
      '',
      'def seq(a, b, step=1):',
      '    n = int(round((b - a) / step)) + 1',
      '    return [a + k * step for k in range(max(0, n))]',
      '',
      'def last(v):',
      '    return len(v) - 1',
      '',
      'def length(v):',
      '    return len(v)',
      '',
      'def vectorSum(v):',
      '    return sum(v)',
      '',
    ];
  }
  if (lang === 'matlab') {
    return [
      '% Generated by NyaMath. Units are not translated.',
      'seq = @(a, b, step) a:step:b;',
      '',
    ];
  }
  return [
    '/* Generated by NyaMath. Units are not translated;',
    '   programs are emitted as comments (C needs types and memory management). */',
    '#include <stdio.h>',
    '#include <math.h>',
    '',
  ];
}

const FN_DEF = /^([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:=\s*([\s\S]+)$/;

function splitAssign(raw: string): { name: string; index: string | null; rhs: string } | null {
  let depth = 0;
  for (let i = 0; i < raw.length - 1; i++) {
    const ch = raw[i] as string;
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (depth === 0 && raw.startsWith(':=', i)) {
      const lhs = raw.slice(0, i).trim();
      const m = /^([A-Za-z_]\w*)\s*(?:\[([\s\S]+)\])?$/.exec(lhs);
      if (!m) return null;
      return { name: m[1] as string, index: m[2] ?? null, rhs: raw.slice(i + 2).trim() };
    }
  }
  return null;
}

function isOutputLine(raw: string): { expr: string } | null {
  const s = raw.trim();
  if (!/=\s*$/.test(s)) return null;
  if (/[<>!]=\s*$/.test(s)) return null;
  if (/==\s*$/.test(s)) return null;
  return { expr: s.replace(/=\s*$/, '').trim() };
}

interface GenCtx {
  lang: CodeLang;
  declared: Set<string>;
}

function exprCode(raw: string, ctx: GenCtx): string {
  const node = parseExpr(raw);
  return node ? gen(node, ctx.lang) : raw;
}

function outputStatement(expr: string, ctx: GenCtx): string {
  const code = exprCode(expr, ctx);
  if (ctx.lang === 'python') return `print(${code})`;
  if (ctx.lang === 'matlab') return `disp(${code});`;
  return `printf("%g\\n", (double)(${code}));`;
}

function assignmentStatement(name: string, index: string | null, rhs: string, ctx: GenCtx): string {
  const value = exprCode(rhs, ctx);
  const target =
    index === null
      ? name
      : ctx.lang === 'matlab'
        ? `${name}(${exprCode(index, ctx)})`
        : `${name}[${exprCode(index, ctx)}]`;
  if (ctx.lang === 'c') {
    if (index !== null) return `${target} = ${value};`;
    if (ctx.declared.has(name)) return `${target} = ${value};`;
    ctx.declared.add(name);
    return `double ${target} = ${value};`;
  }
  return ctx.lang === 'matlab' ? `${target} = ${value};` : `${target} = ${value}`;
}

function functionStatement(name: string, paramsRaw: string, body: string, ctx: GenCtx): string[] {
  const params = paramsRaw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const bodyCode = exprCode(body, ctx);
  if (ctx.lang === 'python') {
    return [`def ${name}(${params.join(', ')}):`, `    return ${bodyCode}`];
  }
  if (ctx.lang === 'matlab') {
    return [`${name} = @(${params.join(', ')}) ${bodyCode};`];
  }
  const cParams = params.map((p) => `double ${p}`).join(', ');
  return [`double ${name}(${cParams}) {`, `    return ${bodyCode};`, '}'];
}

function mathBlockLines(b: MathBlockData, ctx: GenCtx): string[] {
  const out: string[] = [];
  const lines = b.rawInput.split('\n');
  for (const line of lines) {
    const raw = line.trim();
    if (!raw || raw.startsWith('//') || raw.startsWith('#')) continue;
    const fn = FN_DEF.exec(raw);
    if (fn) {
      out.push(...functionStatement(fn[1] as string, fn[2] as string, fn[3] as string, ctx));
      continue;
    }
    const assign = splitAssign(raw);
    if (assign) {
      out.push(assignmentStatement(assign.name, assign.index, assign.rhs, ctx));
      continue;
    }
    const output = isOutputLine(raw);
    if (output) {
      out.push(outputStatement(output.expr, ctx));
      continue;
    }
    const code = exprCode(raw, ctx);
    if (ctx.lang === 'python') out.push(code);
    else if (ctx.lang === 'matlab') out.push(`ans = ${code};`);
    else out.push(`(void)(${code});`);
  }
  return out;
}

function pyProgram(b: MathBlockData, ctx: GenCtx): string[] {
  const out: string[] = [];
  let indent = 0;
  const pad = (): string => '    '.repeat(indent);
  const lines = b.rawInput.split('\n');
  for (const line of lines) {
    const s = line.trim();
    if (!s || s.startsWith('//')) continue;
    const m = /^(if|for|while)\b(.*)$/.exec(s);
    if (m) {
      let head = m[2].trim();
      if (m[1] === 'for') {
        const fm = /^([A-Za-z_]\w*)\s+in\s+([\s\S]+)$/.exec(head);
        if (fm) head = `${fm[1]} in ${exprCode(fm[2] as string, ctx)}`;
      } else {
        head = exprCode(head, ctx);
      }
      out.push(`${pad()}${m[1]} ${head}:`);
      indent++;
      continue;
    }
    if (/^else\s+if\b/.test(s)) {
      indent = Math.max(0, indent - 1);
      out.push(`${pad()}elif ${exprCode(s.replace(/^else\s+if\s+/, ''), ctx)}:`);
      indent++;
      continue;
    }
    if (/^else$/.test(s)) {
      indent = Math.max(0, indent - 1);
      out.push(`${pad()}else:`);
      indent++;
      continue;
    }
    if (/^end$/.test(s)) {
      indent = Math.max(0, indent - 1);
      continue;
    }
    if (/^return\b/.test(s)) {
      out.push(`${pad()}return ${exprCode(s.replace(/^return\s*/, ''), ctx)}`);
      continue;
    }
    if (/^(break|continue)$/.test(s)) {
      out.push(`${pad()}${s}`);
      continue;
    }
    const assign = splitAssign(s);
    if (assign) {
      out.push(`${pad()}${assignmentStatement(assign.name, assign.index, assign.rhs, ctx)}`);
      continue;
    }
    out.push(`${pad()}${exprCode(s, ctx)}`);
  }
  return out;
}

function matlabProgram(b: MathBlockData, ctx: GenCtx): string[] {
  const out: string[] = [];
  for (const line of b.rawInput.split('\n')) {
    const s = line.trim();
    if (!s || s.startsWith('//')) continue;
    const m = /^(if|for|while)\b(.*)$/.exec(s);
    if (m) {
      let head = m[2].trim();
      if (m[1] === 'for') {
        const fm = /^([A-Za-z_]\w*)\s+in\s+([\s\S]+)$/.exec(head);
        if (fm) head = `${fm[1]} = ${exprCode(fm[2] as string, ctx)}`;
      } else {
        head = exprCode(head, ctx);
      }
      out.push(`${m[1]} ${head}`);
      continue;
    }
    if (/^else\s+if\b/.test(s)) {
      out.push(`elseif ${exprCode(s.replace(/^else\s+if\s+/, ''), ctx)}`);
      continue;
    }
    if (/^else$/.test(s)) {
      out.push('else');
      continue;
    }
    if (/^end$/.test(s)) {
      out.push('end');
      continue;
    }
    if (/^return\b/.test(s)) {
      out.push(`return;`);
      continue;
    }
    const assign = splitAssign(s);
    if (assign) {
      out.push(assignmentStatement(assign.name, assign.index, assign.rhs, ctx));
      continue;
    }
    out.push(`${exprCode(s, ctx)};`);
  }
  return out;
}

function programLines(b: MathBlockData, ctx: GenCtx): string[] {
  if (ctx.lang === 'python') return pyProgram(b, ctx);
  if (ctx.lang === 'matlab') return matlabProgram(b, ctx);
  return ['/* program:', ...b.rawInput.split('\n').map((l) => `   ${l}`), '*/'];
}

function comment(text: string, lang: CodeLang): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (lang === 'python') return `# ${one}`;
  if (lang === 'matlab') return `% ${one}`;
  return `/* ${one.replace(/\*\//g, '* /')} */`;
}

/** Один блок документа → строки кода. */
export function blockToCode(b: MathBlockData, lang: CodeLang, ctx?: GenCtx): string[] {
  const c = ctx ?? { lang, declared: new Set<string>() };
  if (b.kind === 'text') {
    const text = b.rawInput.replace(/^(\/\/|#)\s?/, '').trim();
    return text ? [comment(text, lang)] : [];
  }
  if (b.kind === 'plot' || b.kind === 'plot3d' || b.kind === 'contour') {
    return [comment(`plot: ${b.plotFn ?? ''}`, lang)];
  }
  if (b.kind === 'sim') {
    return [comment(`simulation: ${b.simStates ?? b.simMode ?? 'sim'}`, lang)];
  }
  if (b.kind === 'chem') {
    const c = b.chem;
    const cap = !c
      ? 'default'
      : c.scene === 'substance'
        ? c.substanceId === 'custom'
          ? c.customFormula || 'custom'
          : c.substanceId
        : c.scene === 'reaction'
          ? c.reactionId
          : c.particleGroup;
    return [comment(`chemistry (${c?.scene ?? 'substance'}, ${c?.mode ?? '2d'}): ${cap}`, lang)];
  }
  if (b.kind === 'slider') {
    return [assignmentStatement(b.sliderVar ?? 'k', null, String(b.sliderVal ?? 0), c)];
  }
  if (b.kind === 'program') return programLines(b, c);
  return mathBlockLines(b, c);
}

/** Лист → исходник на выбранном языке. */
export function blocksToCode(blocks: Record<string, MathBlockData>, lang: CodeLang): string {
  const ctx: GenCtx = { lang, declared: new Set<string>() };
  const out: string[] = header(lang);
  const list = Object.values(blocks)
    .filter(isReportVisible)
    .sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  for (const b of list) {
    const code = blockToCode(b, lang, ctx);
    if (code.length) out.push(...code, '');
  }
  return (
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd() + '\n'
  );
}
