import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import { parseMathcadFile } from './mathcadFile';
import {
  blocksToMcdx,
  blocksToMcdxWorksheet,
  lineToMathcadXml,
  mathToMathcadXml,
  mcdxParts,
} from './mcdxExport';

function block(patch: Partial<MathBlockData> = {}): MathBlockData {
  return {
    id: 'b1',
    x: 80,
    y: 60,
    rawInput: '',
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind: 'math',
    plotPreview: null,
    ...patch,
  };
}

describe('mcdxExport: выражения', () => {
  it('бинарные операции → ml:apply', () => {
    const xml = mathToMathcadXml('2+3*4');
    expect(xml).toContain('<ml:plus/>');
    expect(xml).toContain('<ml:mult/>');
    expect(xml).toContain('<ml:real>2</ml:real>');
  });

  it('define с идентификатором', () => {
    expect(lineToMathcadXml('x := 5')).toBe(
      '<ml:define><ml:id>x</ml:id><ml:real>5</ml:real></ml:define>',
    );
  });

  it('индекс в имени → subscript', () => {
    expect(mathToMathcadXml('V_0')).toBe('<ml:id subscript="0">V</ml:id>');
  });

  it('вызов функции → ml:function/ml:args', () => {
    const xml = lineToMathcadXml('sin(x) =');
    expect(xml).toContain('<ml:eval>');
    expect(xml).toContain('<ml:function><ml:id>sin</ml:id><ml:args><ml:id>x</ml:id></ml:args>');
  });

  it('неразборное → null (строка станет текстом)', () => {
    expect(mathToMathcadXml('x @ y')).toBeNull();
    expect(lineToMathcadXml('// комментарий')).toBeNull();
  });
});

describe('mcdxExport: пакет', () => {
  it('worksheet.xml содержит регионы math и text', () => {
    const xml = blocksToMcdxWorksheet({
      a: block({ id: 'a', rawInput: 'x := 5' }),
      t: block({ id: 't', y: 200, kind: 'text', rawInput: '// Заметка' }),
    });
    expect(xml).toContain('<worksheet xmlns="http://schemas.mathsoft.com/worksheet50"');
    expect(xml).toContain('<ml:define>');
    expect(xml).toContain('<text><p>Заметка</p></text>');
  });

  it('OPC-части на месте', () => {
    const parts = mcdxParts({});
    expect(Object.keys(parts)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'mathcad/worksheet.xml',
        'mathcad/result.xml',
      ]),
    );
  });

  it('.mcdx начинается с ZIP и читается обратно нашим импортом', async () => {
    const bytes = blocksToMcdx({
      a: block({ id: 'a', rawInput: 'x := 5' }),
      b: block({ id: 'b', y: 140, rawInput: 'y := x^2' }),
      t: block({ id: 't', y: 240, kind: 'text', rawInput: '// Заметка' }),
    });
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const parsed = await parseMathcadFile(bytes, 'test.mcdx');
    const bodies = parsed.blocks.map((b) => b.body);
    expect(bodies).toContain('x := 5');
    expect(bodies).toContain('y := x ^ 2');
    expect(bodies).toContain('Заметка');
  });
});
