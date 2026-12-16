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
 * `Odesolve` решает ОДУ/системы первых производных RK4 и возвращает
 * матрицу `[t, y…]` плюс функцию-интерполятор `yFn(t)` (Mathcad отдаёт только
 * функцию, но функции не сериализуются из воркера).
 */
import type { Scope } from './core';
import { evaluateLine, extractDependencies, formatResult, math, parseLine } from './mathEngine';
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
  /** Odesolve: имя переменной-присваивания и число шагов. */
  odeAssign?: string;
  odeSteps?: string;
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
      odeSteps: args[2],
      odeAssign: assignTo ?? undefined,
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
  /** Не строить таблицу результата (например, длинная траектория Odesolve). */
  noTable?: boolean;
}

interface UnitLike {
  isUnit?: boolean;
  formatUnits?: () => string;
  toSI?: () => { formatUnits: () => string; toNumber: (u: string) => number };
}

/** Число в базовых единицах SI (решатели работают в SI, потом возвращаем unit). */
function toSiNumber(v: unknown): number {
  if (v !== null && typeof v === 'object' && (v as UnitLike).isUnit) {
    try {
      const si = (v as UnitLike).toSI?.();
      if (si) return si.toNumber(si.formatUnits());
    } catch {
      /* ниже обычный Number */
    }
  }
  return Number(v);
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
    return runOdesolve(pb, scope, deps);
  }

  const varUnits = vars.map((v) => {
    const val = scope[v];
    if (val !== null && typeof val === 'object' && (val as UnitLike).isUnit) {
      try {
        const si = (val as UnitLike).toSI?.();
        return { label: (val as UnitLike).formatUnits?.() ?? '', si: si?.formatUnits() ?? '' };
      } catch {
        return null;
      }
    }
    return null;
  });
  const guess = vars.map((v) => {
    const n = toSiNumber(scope[v]);
    return Number.isFinite(n) ? n : 1;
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
    const n = toSiNumber(r.value);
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
  const solved = vars.map((_v, i) => {
    const info = varUnits[i];
    if (!info) return solution[i];
    try {
      const inSi = math.unit(solution[i] as number, info.si as never);
      return info.label ? inSi.to(info.label as never) : inSi;
    } catch {
      return solution[i];
    }
  });
  vars.forEach((v, i) => {
    scope[v] = solved[i];
    values[v] = solved[i];
  });
  const result = solved.length === 1 ? solved[0] : solved;
  return {
    values,
    result,
    resultStr: vars.map((v, i) => `${v} = ${formatResult(solved[i])}`).join(', '),
    error: null,
    dependencies: deps,
  };
}

/**
 * Odesolve: RK4 для системы первых производных.
 * ```
 * Given
 *   y'(t) = -y(t)
 *   y(0) = 1
 * y := Odesolve(t, 5)
 * ```
 * Результат — матрица `[t, y1, y2, …]` в `y` и функция-интерполятор `yFn(t)`.
 * Mathcad возвращает только функцию; таблица выбрана потому, что функция
 * не сериализуется из воркера, а матрица — да.
 */
function runOdesolve(pb: ParsedSolveBlock, scope: Scope, deps: string[]): SolveOutcome {
  const fail = (error: string): SolveOutcome => ({
    values: {},
    result: null,
    resultStr: '',
    error,
    dependencies: deps,
  });
  const name = (pb.odeAssign ?? '').trim();
  const xVar = (pb.odeVar ?? 't').trim();
  if (!name) return fail('Odesolve: нужна форма y := Odesolve(t, end)');
  if (!/^[A-Za-z_]\w*$/.test(xVar)) return fail(`Odesolve: неверная переменная ${xVar}`);
  const derivs: Array<{ name: string; rhs: string }> = [];
  const initials = new Map<string, { at: string; value: string }>();
  for (const c of pb.constraints) {
    const s = c.trim();
    const dm = /^([A-Za-z_]\w*)('+)\s*(?:\(([^)]*)\))?\s*=\s*([\s\S]+)$/.exec(s);
    if (dm) {
      if ((dm[2] as string).length > 1) return fail('Odesolve: порядок выше первого не поддержан');
      derivs.push({ name: dm[1] as string, rhs: dm[4] as string });
      continue;
    }
    const im = /^([A-Za-z_]\w*)\s*\(([^)]*)\)\s*=\s*([\s\S]+)$/.exec(s);
    if (im) initials.set(im[1] as string, { at: im[2] as string, value: im[3] as string });
  }
  if (!derivs.length) return fail("Odesolve: нет уравнений вида y'(t) = …");
  for (const d of derivs) {
    if (!initials.has(d.name)) return fail(`Odesolve: нет начального условия для ${d.name}`);
  }
  const local: Scope = plainScope(scope);
  const num = (expr: string): number => {
    const r = evaluateLine(expr, local);
    if (r.error) throw new Error(r.error);
    const n = toSiNumber(r.value);
    if (!isFinite(n)) throw new Error(`Odesolve: не число: ${expr}`);
    return n;
  };
  try {
    const t0 = num((initials.get(derivs[0]!.name) as { at: string }).at);
    const tEnd = num(pb.odeEnd ?? String(t0 + 1));
    if (!(tEnd > t0)) return fail('Odesolve: конец интервала должен быть больше начала');
    const steps = Math.max(10, Math.min(5000, Math.round(pb.odeSteps ? num(pb.odeSteps) : 200)));
    local[xVar] = t0;
    const s0 = derivs.map((d) => num((initials.get(d.name) as { value: string }).value));
    const rhs = (tt: number, state: number[]): number[] => {
      local[xVar] = tt;
      derivs.forEach((d, k) => {
        local[d.name] = state[k];
      });
      return derivs.map((d) => {
        // В Mathcad `y(t)` внутри solve-блока означает состояние y, а не вызов
        // функции: подставляем имя состояния без аргумента.
        let expr = d.rhs;
        for (const q of derivs) {
          expr = expr.replace(new RegExp(`\\b${q.name}\\s*\\(\\s*${xVar}\\s*\\)`, 'g'), q.name);
        }
        const r = evaluateLine(expr, local);
        if (r.error) throw new Error(r.error);
        const n = toSiNumber(r.value);
        if (!isFinite(n)) throw new Error('Odesolve: производная не дала число');
        return n;
      });
    };
    const h = (tEnd - t0) / steps;
    let tt = t0;
    let st = s0.slice();
    const rows: number[][] = [[tt, ...st]];
    for (let k = 0; k < steps; k++) {
      const k1 = rhs(tt, st);
      const k2 = rhs(
        tt + h / 2,
        st.map((v, i) => v + (h / 2) * (k1[i] as number)),
      );
      const k3 = rhs(
        tt + h / 2,
        st.map((v, i) => v + (h / 2) * (k2[i] as number)),
      );
      const k4 = rhs(
        tt + h,
        st.map((v, i) => v + h * (k3[i] as number)),
      );
      st = st.map(
        (v, i) =>
          v +
          (h / 6) *
            ((k1[i] as number) + 2 * (k2[i] as number) + 2 * (k3[i] as number) + (k4[i] as number)),
      );
      tt += h;
      rows.push([tt, ...st]);
    }
    const m = derivs.length;
    const ts = rows.map((r) => r[0] as number);
    const interp = (x: number): unknown => {
      const lo = ts[0] as number;
      const hi = ts[ts.length - 1] as number;
      const at = (r: number[]): unknown => (m === 1 ? r[1] : r.slice(1));
      if (x <= lo) return at(rows[0] as number[]);
      if (x >= hi) return at(rows[rows.length - 1] as number[]);
      let a = 0;
      let b = ts.length - 1;
      while (b - a > 1) {
        const mid = (a + b) >> 1;
        if ((ts[mid] as number) <= x) a = mid;
        else b = mid;
      }
      const f = (x - (ts[a] as number)) / ((ts[b] as number) - (ts[a] as number));
      const va = rows[a] as number[];
      const vb = rows[b] as number[];
      const out = Array.from(
        { length: m },
        (_, i) => (va[i + 1] as number) * (1 - f) + (vb[i + 1] as number) * f,
      );
      return m === 1 ? out[0] : out;
    };
    const matrix = math.matrix(rows);
    // Mathcad-семантика: имя — функция y(t), а таблица — отдельным именем.
    // Функция не сериализуется из воркера, но collectDefLines восстанавливает
    // её на главном потоке по скрытым векторам __odeT/__odeV.
    scope[name] = interp;
    scope[`${name}Table`] = matrix;
    if (m === 1) {
      scope[`__odeT_${name}`] = math.matrix(ts);
      scope[`__odeV_${name}`] = math.matrix(rows.map((r) => r[1]));
    }
    scope[`${name}Fn`] = interp;
    pushSolverTrace(scope, {
      label: `Odesolve: RK4, ${steps} шагов`,
      lines: [`${xVar}: ${t0} → ${tEnd}`, derivs.map((d) => d.name).join(', ')],
    });
    return {
      values: { [name]: interp },
      result: matrix,
      resultStr: `${name}(${xVar}) — функция; ${name}Table: ${rows.length}×${m + 1}`,
      error: null,
      dependencies: deps,
      noTable: true,
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}
