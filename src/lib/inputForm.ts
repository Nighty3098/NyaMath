/**
 * lib/inputForm — модель «формы ввода» листа (Calcpad `?`-паттерн).
 *
 * Входы: слайдеры и простые числовые присваивания `L := 10` / `f := 2.5 Hz`.
 * Выходы: всё, что посчиталось и имеет результат, кроме самих входов.
 * Чистые функции без DOM: диалог только рисует модель и применяет правки.
 */
import type { MathBlockData } from '../engine/dependencies';

export interface FormInput {
  id: string;
  name: string;
  value: number;
  unit: string;
  kind: 'slider' | 'assign';
}

export interface FormOutput {
  id: string;
  label: string;
  value: string;
}

/** Число + необязательная единица (без операторов — `5 + 1` не вход). */
const NUMERIC_ASSIGN =
  /^\s*([A-Za-z_]\w*)\s*:=\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)\s*([A-Za-zµ°%][A-Za-z0-9µ°%/*^ ]*)?$/;

const NOT_INPUT = new Set(['pi', 'e', 'i', 'j', 'Infinity', 'FRAME']);

export function formModel(blocks: Record<string, MathBlockData>): {
  inputs: FormInput[];
  outputs: FormOutput[];
} {
  const list = Object.values(blocks).sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  const byName = new Map<string, FormInput>();
  const inputIds = new Set<string>();

  for (const b of list) {
    if (b.disabled) continue;
    if (b.kind === 'slider') {
      const name = (b.sliderVar ?? '').trim();
      if (!name || NOT_INPUT.has(name)) continue;
      inputIds.add(b.id);
      byName.set(name, {
        id: b.id,
        name,
        value: b.sliderVal ?? 0,
        unit: '',
        kind: 'slider',
      });
      continue;
    }
    if (b.kind !== 'math' || b.rawInput.includes('\n')) continue;
    const m = NUMERIC_ASSIGN.exec(b.rawInput);
    if (!m) continue;
    const name = m[1] as string;
    if (NOT_INPUT.has(name)) continue;
    inputIds.add(b.id);
    byName.set(name, {
      id: b.id,
      name,
      value: Number(m[2]),
      unit: (m[3] ?? '').trim(),
      kind: 'assign',
    });
  }

  const inputs = [...byName.values()];
  const inputNames = new Set(inputs.map((x) => x.name));
  const outputsByName = new Map<string, FormOutput>();
  for (const b of list) {
    if (b.disabled || inputIds.has(b.id)) continue;
    if (!(b.resultStr ?? '').trim()) continue;
    if (b.definedVar && inputNames.has(b.definedVar)) continue;
    const label =
      b.definedVar ?? b.rawInput.split('\n')[0]?.replace(/=\s*$/, '').trim().slice(0, 40) ?? b.kind;
    outputsByName.set(label, {
      id: b.id,
      label,
      value: (b.resultStr ?? '').slice(0, 160),
    });
  }

  return { inputs, outputs: [...outputsByName.values()].slice(0, 300) };
}
