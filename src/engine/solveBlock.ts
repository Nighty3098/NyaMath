/**
 * Solve Blocks в стиле Mathcad Prime.
 *
 * ```
 * Given
 *   x^2 + y^2 = 4
 *   x - y = 1
 * Find(x, y)
 * ```
 * Поддержаны `Find`, `Minerr`, `Minimize`, `Maximize` с равенствами и
 * неравенствами (`=`, `<`, `>`, `<=`, `>=`). Равенства при квадратной системе
 * решает Ньютон, остальное — Нелдер–Мид по сумме квадратов невязок (minerr)
 * или по цели с штрафом за ограничения.
 *
 * `Odesolve` пока не поддержан: Mathcad возвращает функцию, а наш воркер
 * результатов не умеет сериализовать функции; честно сообщаем об этом.
 */
import type { Scope } from './core';
import { evaluateLine, extractDependencies, formatResult, parseLine } from './mathEngine';
import { nelderMead, newtonSystem, pushSolverTrace, type TraceFn } from './numeric';
import { plainScope } from './packs';

export type SolveKind = 'find' | 'minerr' | 'minimize' | 'maximize' | 'odesolve';

export interface ParsedSolveBlock {
  kind: SolveKind;
  /** Строки-ограничения между Given и финальной строкой. */
  constraints: string[];
  /** Переменные решения. */
  vars: string[];
  /** Minimize/Maximize: минимизируемое выражение. */
  objective?: string;
  /** Odesolve: независимая переменная и конец интервала. */
  odeVar?: string;
  odeEnd?: string;
}

const FINAL_RE = /^(find|minerr|minimize|maximize|odesolve)\s*\(([\s\S]*)\)$/i;
const FINAL_ASSIGN_RE =
  /^([A-Za-z_]\w*)\s*:=\s*(find|minerr|minimize|maximize|odesolve)\s*\(([\s\S]*)\)$/i;

function splitArgs(s: string): string[] {
  return s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Разобрать solve-блок; null — обычная формула. */
export function parseSolveBlock(raw: string): ParsedSolveBlock | null {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//') && !l.startsWith('#'));
  const gi = lines.findIndex((l) => /^given$/i.test(l));
  if (gi < 0) return null;
  const last = lines[lines.length - 1] ?? '';
  let m = FINAL_RE.exec(last);
  let assignTo: string | null = null;
  if (!m) {
    const am = FINAL_ASSIGN_RE.exec(last);
    if (am) {
      assignTo = am[1] as string;
      m = [am[0], am[2] as string, am[3] as string] as unknown as RegExpExecArray;
    }
  }
  if (!m) return null;
  const kind = m[1]!.toLowerCase() as SolveKind;
  const args = splitArgs(m[2] ?? '');
  if (!args.length) return null;
  const constraints = lines.slice(gi + 1, lines.length - 1);
  if (kind === 'odesolve') {
    return {
      kind,
      constraints,
      vars: assignTo ? [assignTo] : [],
      odeVar: args[0],
      odeEnd: args[1],
    };
  }
  if (kind === 'minimize' || kind === 'maximize') {
    if (args.length < 2) return null;
    return { kind, constraints, vars: args.slice(1), objective: args[0] };
  }
  return { kind, constraints, vars: args };
}

/** Тип ограничения: равенство/неравенство и его левая-правая части. */
function constraintOf(line: string): { op: '=' | '<=' | '>='; lhs: string; rhs: string } | null {
  // `=` не внутри `==`, `<=`, `>=`, `!=`; первое вхождение верхнего уровня.
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (depth !== 0) continue;
    const two = line.slice(i, i + 2);
    if (two === '<=' || two === '>=') {
      return {
        op: two as '<=' | '>=',
        lhs: line.slice(0, i),
        rhs: line.slice(i + 2),
      };
    }
    if (two === '!=' || two === '==') {
      i++;
      continue;
    }
    if (ch === '=') return { op: '=', lhs: line.slice(0, i), rhs: line.slice(i + 1) };
    if (ch === '<') return { op: '<=', lhs: line.slice(0, i), rhs: line.slice(i + 1) };
    if (ch === '>') return { op: '>=', lhs: line.slice(0, i), rhs: line.slice(i + 1) };
    if (ch === '≤') return { op: '<=', lhs: line.slice(0, i), rhs: line.slice(i + 1) };
    if (ch === '≥') return { op: '>=', lhs: line.slice(0, i), rhs: line.slice(i + 1) };
  }
  return null;
}

export interface SolveOutcome {
  /** Найденные значения по именам. */
  values: Record<string, unknown>;
  /** Одно значений для показа или вектор. */
  result: unknown;
  resultStr: string;
  error: string | null;
  dependencies: string[];
}

/**
 * Зависимости solve-блока: имена из ограничений и цели минус переменные решения.
 * Чистая функция: используется и при расчёте, и при анализе порядка блоков.
 */
export function solveBlockDependencies(pb: ParsedSolveBlock): string[] {
  const depSet = new Set<string>();
  for (const c of [...pb.constraints, pb.objective ?? '']) {
    try {
      const p = parseLine(c);
      for (const d of extractDependencies(p.expr, p.fnParams)) depSet.add(d);
    } catch {
      /* необязательный анализ зависимостей */
    }
  }
  for (const v of pb.vars) depSet.delete(v);
  return [...depSet];
}

/**
 * Выполнить solve-блок в scope. Найденные переменные записываются в scope
 * (как в Mathcad), чтобы следующие блоки их видели.
 */
export function runSolveBlock(pb: ParsedSolveBlock, scope: Scope): SolveOutcome {
  const { vars } = pb;
  const deps = solveBlockDependencies(pb);

  if (pb.kind === 'odesolve') {
    return {
      values: {},
      result: null,
      resultStr: '',
      error: 'Odesolve пока не поддержан: используйте y := rk4(...) или sim-блок',
      dependencies: deps,
    };
  }

  const guess = vars.map((v) => {
    const val = scope[v];
    const n = Number(val);
    return typeof val === 'number' && isFinite(n) ? n : 1;
  });

  const constrs = pb.constraints.map(constraintOf).filter((c): c is NonNullable<typeof c> => !!c);
  if (pb.constraints.length && !constrs.length) {
    return {
      values: {},
      result: null,
      resultStr: '',
      error: 'Solve: не разобраны ограничения',
      dependencies: deps,
    };
  }

  // PartitionedMap mathjs не видит записей снаружи: решаем в плоской копии,
  // а результат переносим в настоящий scope в конце.
  const local: Scope = plainScope(scope);
  const setPoint = (p: number[]): void => {
    vars.forEach((v, i) => {
      local[v] = p[i];
    });
  };
  const evalNum = (expr: string): number => {
    const r = evaluateLine(expr, local);
    if (r.error) throw new Error(r.error);
    const n = Number(r.value);
    if (!isFinite(n)) throw new Error('Solve: выражение не дало число');
    return n;
  };
  const residuals = (): number[] =>
    constrs.map((c) => {
      const d = evalNum(c.lhs) - evalNum(c.rhs);
      return c.op === '=' ? d : Math.max(0, c.op === '<=' ? d : -d);
    });

  const traceLines: string[] = [];
  const trace: TraceFn = (line) => {
    if (traceLines.length < 30) traceLines.push(line);
  };

  let solution: number[] = guess;
  let converged = false;
  let label = 'Solve';
  try {
    setPoint(guess);
    const allEq = constrs.every((c) => c.op === '=');
    if (pb.kind === 'find' && allEq && constrs.length === vars.length) {
      const res = newtonSystem(
        (p) => {
          setPoint(p);
          return residuals();
        },
        guess,
        100,
        1e-10,
        trace,
      );
      solution = res.x;
      converged = res.converged;
      label = `Find(${vars.join(', ')}): ${res.converged ? 'сошлось' : 'нет сходимости'}, ${res.iters} итер.`;
    } else {
      const objective =
        pb.kind === 'minimize' || pb.kind === 'maximize'
          ? (): number => (pb.kind === 'minimize' ? 1 : -1) * evalNum(pb.objective ?? '0')
          : null;
      const f = (p: number[]): number => {
        setPoint(p);
        const rr = residuals();
        const sq = rr.reduce((s, v) => s + v * v, 0);
        // неравенства уже обрезаны max(0, …), равенства штрафуем сильно
        if (!objective) return sq;
        return objective() + 1e6 * sq;
      };
      const res = nelderMead(f, guess, 2000, 1e-10, trace);
      solution = res.x;
      converged = res.converged;
      label =
        pb.kind === 'minimize' || pb.kind === 'maximize'
          ? `${pb.kind === 'minimize' ? 'Minimize' : 'Maximize'}: ${res.converged ? 'сошлось' : 'нет сходимости'}, ${res.iters} итер.`
          : `Minerr(${vars.join(', ')}): ${res.converged ? 'сошлось' : 'нет сходимости'}, ${res.iters} итер.`;
    }
  } catch (e) {
    // сингулярный якобиан/ошибка выражения — это результат «не сошлось»,
    // а не падение всего листа
    converged = false;
    label = `Solve: ${e instanceof Error ? e.message : String(e)}`;
  }

  if (traceLines.length) pushSolverTrace(scope, { label, lines: traceLines });

  if (!converged) {
    return {
      values: {},
      result: null,
      resultStr: '',
      error: `${label}${converged ? '' : ` (${vars.join(', ')})`}`,
      dependencies: deps,
    };
  }

  const values: Record<string, unknown> = {};
  vars.forEach((v, i) => {
    local[v] = solution[i];
    scope[v] = solution[i];
    values[v] = solution[i];
  });
  const result = solution.length === 1 ? solution[0] : solution;
  return {
    values,
    result,
    resultStr: vars.map((v, i) => `${v} = ${formatResult(solution[i])}`).join(', '),
    error: null,
    dependencies: deps,
  };
}
