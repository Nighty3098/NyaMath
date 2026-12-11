/**
 * lib/xlsxExport — настоящая книга Excel `.xlsx` (OOXML) без зависимостей.
 *
 * Старый экспорт отдавал HTML-таблицу с расширением `.xls`. Здесь полноценный
 * ZIP-пакет: workbook + worksheet + styles, строки как inlineStr, числа как
 * числа. Excel/LibreOffice открывают без предупреждений о формате.
 */
import type { MathBlockData } from '../engine/dependencies';
import { downloadBlob } from './exportFiles';
import { scopeRows } from './tableIO';
import { zipStore } from './zipWrite';

const S_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

function cell(ref: string, value: string, style = 0): string {
  const s = style ? ` s="${style}"` : '';
  if (value.trim() !== '' && NUM_RE.test(value.trim())) {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return `<c r="${ref}"${s}><v>${n}</v></c>`;
  }
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
}

/** Строки [имя, значение] → XML листа (шапка жирная, ширины колонок). */
export function sheetXml(rows: [string, string][], lang: 'ru' | 'en' = 'ru'): string {
  const head = lang === 'ru' ? ['Переменная', 'Значение'] : ['Variable', 'Value'];
  const all: [string, string][] = [head as [string, string], ...rows];
  const rowXml = all
    .map(([a, b], r) => {
      const style = r === 0 ? 1 : 0;
      return `<row r="${r + 1}">${cell(`A${r + 1}`, a, style)}${cell(`B${r + 1}`, b, style)}</row>`;
    })
    .join('');
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<worksheet xmlns="${S_NS}">`,
    '<cols><col min="1" max="1" width="30" customWidth="1"/><col min="2" max="2" width="48" customWidth="1"/></cols>',
    `<sheetData>${rowXml}</sheetData>`,
    '</worksheet>',
    '',
  ].join('\n');
}

const STYLES_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  `<styleSheet xmlns="${S_NS}">`,
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>',
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>',
  '<borders count="1"><border/></borders>',
  '<cellStyleXfs count="1"><xf/></cellStyleXfs>',
  '<cellXfs count="2"><xf xfId="0"/><xf fontId="1" applyFont="1" xfId="0"/></cellXfs>',
  '</styleSheet>',
  '',
].join('\n');

/** Части OOXML-пакета книги (для тестов и для zip). */
export function xlsxParts(
  rows: [string, string][],
  lang: 'ru' | 'en' = 'ru',
): Record<string, string> {
  return {
    '[Content_Types].xml': [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      '</Types>',
      '',
    ].join('\n'),
    '_rels/.rels': [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
      '</Relationships>',
      '',
    ].join('\n'),
    'xl/workbook.xml': [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      `<workbook xmlns="${S_NS}" xmlns:r="${R_NS}">`,
      `<sheets><sheet name="${lang === 'ru' ? 'Переменные' : 'Scope'}" sheetId="1" r:id="rId1"/></sheets>`,
      '</workbook>',
      '',
    ].join('\n'),
    'xl/_rels/workbook.xml.rels': [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
      '</Relationships>',
      '',
    ].join('\n'),
    'xl/worksheets/sheet1.xml': sheetXml(rows, lang),
    'xl/styles.xml': STYLES_XML,
  };
}

/** Строки [имя, значение] → байты `.xlsx`. */
export function rowsToXlsx(rows: [string, string][], lang: 'ru' | 'en' = 'ru'): Uint8Array {
  const parts = xlsxParts(rows, lang);
  return zipStore(Object.entries(parts).map(([name, data]) => ({ name, data })));
}

/** Scope листа → `.xlsx`-файл. */
export function downloadScopeXlsx(
  blocks: Record<string, MathBlockData>,
  lang: 'ru' | 'en' = 'ru',
): void {
  const bytes = rowsToXlsx(scopeRows(blocks), lang);
  downloadBlob(
    new Blob([bytes as unknown as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'nyamath-scope.xlsx',
  );
}
