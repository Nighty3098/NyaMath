import { describe, expect, it } from 'vitest';
import {
  classifyPaste,
  delimitedTable,
  latexToMath,
  parseMarkdownTable,
} from './smartPaste';

describe('smartPaste: LaTeX', () => {
  it('дробь, степень и корень', () => {
    expect(latexToMath('\\frac{a}{b}')).toBe('((a)/(b))');
    expect(latexToMath('x^{2}')).toBe('x^(2)');
    expect(latexToMath('\\sqrt{x+1}')).toBe('sqrt(x+1)');
    expect(latexToMath('\\sqrt[3]{x}')).toBe('((x)^(1/(3)))');
  });

  it('команды и константы', () => {
    expect(latexToMath('2 \\cdot \\pi')).toBe('2 * pi');
    expect(latexToMath('\\sin(x) + \\cos(y)')).toBe('sin(x) + cos(y)');
    expect(latexToMath('a \\le b')).toBe('a <= b');
  });

  it('снимает $…$ и \\[…\\]', () => {
    expect(latexToMath('$x^2$')).toBe('x^2');
    expect(latexToMath('\\[x_1\\]')).toBe('x_1');
  });

  it('матричные окружения → [a, b; c, d]', () => {
    expect(latexToMath('\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}')).toBe('[1, 2; 3, 4]');
  });

  it('не путает Windows-путь с формулой', () => {
    expect(classifyPaste('C:\\Users\\Nighty\\Desktop')).toBeNull();
  });
});

describe('smartPaste: таблицы', () => {
  it('Markdown-таблица с разделителем', () => {
    const rows = parseMarkdownTable('| a | b |\n|---|---|\n| 1 | 2 |');
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseMarkdownTable('| a | b |\n| 1 | 2 |')).toBeNull();
  });

  it('TSV/CSV распознаётся как таблица', () => {
    expect(delimitedTable('1\t2\n3\t4')).toEqual([
      [1, 2],
      [3, 4],
    ]);
    // одна колонка — не таблица
    expect(delimitedTable('1\n2\n3')).toBeNull();
  });
});

describe('smartPaste: классификация', () => {
  it('Excel-copy-paste → матрица', () => {
    const sp = classifyPaste('1\t2\n3\t4');
    expect(sp?.source).toBe('table');
    expect(sp?.math).toBe('[1, 2; 3, 4]');
  });

  it('Markdown-таблица сохраняет исходник', () => {
    const md = '| a | b |\n|---|---|\n| 1 | 2 |';
    const sp = classifyPaste(md);
    expect(sp?.source).toBe('markdown-table');
    expect(sp?.markdown).toBe(md);
    expect(sp?.rows?.[0]).toEqual(['a', 'b']);
  });

  it('LaTeX-формула', () => {
    const sp = classifyPaste('\\frac{1}{2}');
    expect(sp?.source).toBe('latex');
    expect(sp?.math).toBe('((1)/(2))');
  });

  it('OMML из Word-HTML', () => {
    const html =
      '<p>Формула: <m:oMath><m:r><m:t>x</m:t></m:r><m:r><m:t>+</m:t></m:r><m:r><m:t>1</m:t></m:r></m:oMath></p>';
    const sp = classifyPaste('x+1', html);
    expect(sp?.source).toBe('omml');
    expect(sp?.math).toContain('x');
    expect(sp?.math).toContain('1');
  });

  it('обычный текст → null (вставляется как есть)', () => {
    expect(classifyPaste('просто заметка')).toBeNull();
    expect(classifyPaste('x := 5')).toBeNull();
  });
});
