import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import { blocksToCode, type CodeLang } from './codeGen';

let n = 0;
function block(
  kind: MathBlockData['kind'],
  y: number,
  rawInput: string,
  patch: Partial<MathBlockData> = {},
): MathBlockData {
  return {
    id: `cg${n++}`,
    x: 80,
    y,
    rawInput,
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind,
    plotPreview: null,
    ...patch,
  };
}

function doc(): Record<string, MathBlockData> {
  return {
    a: block('math', 0, 'x := 5'),
    b: block('math', 60, 'f(t) := t^2'),
    c: block('math', 120, 'sin(x) =', { isOutput: true }),
    d: block('text', 180, '// Раздел'),
    e: block('math', 240, 'M := [1, 2; 3, 4]'),
  };
}

const code = (lang: CodeLang): string => blocksToCode(doc(), lang);

describe('codeGen: Python', () => {
  it('переменные, функции и вывод', () => {
    const py = code('python');
    expect(py).toContain('x = 5');
    expect(py).toContain('def f(t):');
    expect(py).toContain('return t ** 2');
    expect(py).toContain('print(math.sin(x))');
    expect(py).toContain('# Раздел');
  });

  it('матрица как вложенные списки', () => {
    expect(code('python')).toContain('M = [[1, 2], [3, 4]]');
  });

  it('лог по основанию и range', () => {
    const py = blocksToCode(
      {
        a: block('math', 0, 'log(8, 2) =', { isOutput: true }),
        b: block('math', 60, 'v := 1..3'),
      },
      'python',
    );
    expect(py).toContain('print(math.log(8, 2))');
    expect(py).toContain('v = seq(1, 3)');
    expect(py).toContain('def seq(a, b, step=1):');
  });

  it('program-блок: for/if/end с отступами', () => {
    const py = blocksToCode(
      {
        a: block('program', 0, 'for i in 1..3\n  if i > 1\n    s := s + i\n  end\nend\ns'),
      },
      'python',
    );
    expect(py).toContain('for i in seq(1, 3):');
    expect(py).toContain('    if i > 1:');
    expect(py).toContain('        s = s + i');
  });
});

describe('codeGen: MATLAB', () => {
  it('переменные, анонимная функция, вывод, матрица', () => {
    const ml = code('matlab');
    expect(ml).toContain('x = 5;');
    expect(ml).toContain('f = @(t) t ^ 2;');
    expect(ml).toContain('disp(sin(x));');
    expect(ml).toContain('M = [1, 2; 3, 4];');
    expect(ml).toContain('% Раздел');
  });

  it('двухаргументный log разворачивается', () => {
    const ml = blocksToCode({ a: block('math', 0, 'log(8, 2) =', { isOutput: true }) }, 'matlab');
    expect(ml).toContain('(log(8) / log(2))');
  });
});

describe('codeGen: C', () => {
  it('объявления, функция и printf', () => {
    const c = code('c');
    expect(c).toContain('double x = 5;');
    expect(c).toContain('double f(double t) {');
    expect(c).toContain('return pow(t, 2);');
    expect(c).toContain('printf("%g\\n", (double)(sin(x)));');
    expect(c).toContain('/* Раздел */');
  });

  it('повторное присваивание без повторного объявления', () => {
    const c = blocksToCode(
      {
        a: block('math', 0, 'x := 1'),
        b: block('math', 60, 'x := x + 1'),
      },
      'c',
    );
    expect(c.match(/double x/g)).toHaveLength(1);
    expect(c).toContain('x = x + 1;');
  });

  it('программа честно уходит в комментарий', () => {
    const c = blocksToCode({ a: block('program', 0, 'x := 1\nx') }, 'c');
    expect(c).toContain('/* program:');
    expect(c).toContain('   x := 1');
  });
});
