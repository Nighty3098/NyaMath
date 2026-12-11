import { describe, expect, it } from 'vitest';
import { columnName, rowsToXlsx, sheetXml, xlsxParts } from './xlsxExport';

describe('xlsxExport', () => {
  it('имена колонок Excel', () => {
    expect(columnName(0)).toBe('A');
    expect(columnName(25)).toBe('Z');
    expect(columnName(26)).toBe('AA');
    expect(columnName(27)).toBe('AB');
    expect(columnName(51)).toBe('AZ');
    expect(columnName(52)).toBe('BA');
  });

  it('лист: шапка со стилем, числа числом, текст inlineStr', () => {
    const xml = sheetXml(
      [
        ['a', '23 mm'],
        ['b', '42'],
      ],
      'ru',
    );
    expect(xml).toContain('<row r="1">');
    expect(xml).toContain('s="1"');
    expect(xml).toContain('t="inlineStr"');
    expect(xml).toContain('<v>42</v>');
    expect(xml).toContain('23 mm');
  });

  it('пакет книги содержит workbook, worksheet и styles', () => {
    const parts = xlsxParts([['x', '1']], 'en');
    expect(parts['[Content_Types].xml']).toContain('spreadsheetml.sheet.main+xml');
    expect(parts['xl/workbook.xml']).toContain('sheet name="Scope"');
    expect(parts['xl/worksheets/sheet1.xml']).toContain('A1');
    expect(parts['xl/styles.xml']).toContain('cellXfs');
  });

  it('экранирует XML в ячейках', () => {
    const xml = sheetXml([['a<b', 'x & y']]);
    expect(xml).toContain('a&lt;b');
    expect(xml).toContain('x &amp; y');
  });

  it('.xlsx начинается с ZIP-подписи', () => {
    const bytes = rowsToXlsx([['x', '1']]);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
});
