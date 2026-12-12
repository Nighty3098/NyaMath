import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import { parseDocxFile } from './docxImport';
import { blocksToDocx, docxParts } from './docxExport';

let id = 0;
function block(
  kind: MathBlockData['kind'],
  y: number,
  patch: Partial<MathBlockData> = {},
): MathBlockData {
  return {
    id: `d${id++}`,
    x: 80,
    y,
    rawInput: '',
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
    toc: block('text', 5, { rawInput: '[[toc]]' }),
    t: block('text', 10, { rawInput: '# Раздел отчёта' }),
    ref: block('text', 15, { rawInput: '// См. [[#Раздел отчёта]]' }),
    m: block('math', 20, {
      rawInput: 'x := 5',
      resultStr: '5',
      resultLatex: '5',
      resultValue: 5,
      isOutput: true,
      definedVar: 'x',
    }),
    p: block('plot', 30, { plotFn: 'sin(x)' }),
  };
}

describe('docxExport', () => {
  it('пакет содержит обязательные OOXML-части', () => {
    const parts = docxParts(doc(), 'ru');
    expect(Object.keys(parts)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'word/document.xml',
        'word/styles.xml',
        'word/_rels/document.xml.rels',
      ]),
    );
    expect(parts['[Content_Types].xml']).toContain('wordprocessingml.document.main+xml');
  });

  it('формулы идут через OMML, текст и рисунок попадают в документ', () => {
    const xml = docxParts(doc(), 'ru')['word/document.xml'] as string;
    expect(xml).toContain('<m:oMath>');
    expect(xml).toContain('x');
    expect(xml).toContain(' = 5');
    expect(xml).toContain('Раздел отчёта');
    expect(xml).toContain('Рисунок');
    expect(xml).toContain('w:pgSz w:w="11906"');
  });

  it('оглавление кликабельно: закладки у заголовков и гиперссылки', () => {
    const xml = docxParts(doc(), 'ru')['word/document.xml'] as string;
    expect(xml).toContain('<w:bookmarkStart w:id="900001" w:name="_Toc_900001"/>');
    expect(xml).toContain('<w:hyperlink w:anchor="_Toc_900001">');
    expect(xml).toContain('1 Раздел отчёта');
    // перекрёстная ссылка развёрнута в §номер заголовок
    expect(xml).toContain('См. §1 Раздел отчёта');
  });

  it('учитывает visibility: result скрывает ввод, hide убирает блок', () => {
    const blocks = {
      m: block('math', 20, {
        rawInput: 'secret := 42',
        resultStr: '42',
        visibility: 'result',
      }),
      h: block('math', 30, { rawInput: 'hidden := 1', resultStr: '1', visibility: 'hide' }),
    };
    const xml = docxParts(blocks, 'en')['word/document.xml'] as string;
    expect(xml).toContain('42');
    expect(xml).not.toContain('secret');
    expect(xml).not.toContain('hidden');
  });

  it('байты .docx начинаются с ZIP-подписи и читаются нашим импортом', async () => {
    const bytes = blocksToDocx(doc(), 'ru');
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const parsed = await parseDocxFile(bytes);
    expect(parsed.items.length).toBeGreaterThan(0);
  });
});
