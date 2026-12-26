/**
 * lib/docxExport — настоящий Word `.docx` (OOXML) без зависимостей.
 *
 * В отличие от старого Word-HTML `.doc`, это ZIP с `word/document.xml`:
 * Word/LibreOffice открывают его как обычный документ, формулы идут через
 * OMML (`omml.ts`) и остаются редактируемой математикой, а не текстом.
 * Архив собирает `zipWrite.ts` (метод store), чтение уже есть в `docxImport.ts`.
 */
import type { MathBlockData } from '../engine/dependencies';
import { isReportVisible, visibilityOf } from './blocks';
import { downloadBlob } from './exportFiles';
import { normalizeChemConfig } from './chem/types';
import { mathToOmml, xmlEscape } from './omml';
import { buildOutline, headingOf, isTocText, renderRefText, type OutlineEntry } from './toc';
import { zipStore } from './zipWrite';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function sortedBlocks(blocks: Record<string, MathBlockData>): MathBlockData[] {
  return Object.values(blocks)
    .filter(isReportVisible)
    .sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
}

function commentText(raw: string): string {
  return raw.replace(/^(\/\/|#)\s?/, '').trim();
}

/** Word-run с необязательным форматированием. */
function run(
  text: string,
  opts: { bold?: boolean; italic?: boolean; size?: number; mono?: boolean; color?: string } = {},
): string {
  if (!text) return '';
  const rPr: string[] = [];
  if (opts.mono) rPr.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>');
  if (opts.bold) rPr.push('<w:b/>');
  if (opts.italic) rPr.push('<w:i/>');
  if (opts.color) rPr.push(`<w:color w:val="${opts.color}"/>`);
  if (opts.size) rPr.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
  const props = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
  return `<w:r>${props}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
}

/** Многострочный код: каждая строка через `w:br`. */
function codeRun(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const body = lines.map((line, i) => `${i ? '<w:br/>' : ''}${xmlEscape(line)}`).join('');
  return `<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${body}</w:t></w:r>`;
}

function para(body: string, opts: { spacing?: boolean } = {}): string {
  const pPr = opts.spacing === false ? '' : '<w:pPr><w:spacing w:after="80"/></w:pPr>';
  return `<w:p>${pPr}${body}</w:p>`;
}

/** Формула + результат одной строкой (с учётом visibility). */
function mathPara(b: MathBlockData): string {
  const vis = visibilityOf(b);
  const raw = b.rawInput.trim().split('\n').join(' ');
  const res = (b.resultStr || '').trim();
  if (vis === 'result') return para(run(res || '—'));
  const formula = mathToOmml(raw || '—');
  const tail = b.error
    ? run(`   ⚠ ${b.error.slice(0, 300)}`, { color: 'B00020', size: 20 })
    : vis === 'input' || !res
      ? ''
      : run(` = ${res.slice(0, 300)}`, { size: 20 });
  return para(`${formula}${tail}`);
}

function blockParagraphs(
  b: MathBlockData,
  lang: 'ru' | 'en',
  outline: OutlineEntry[],
  links: Map<string, { anchor: string; bookmarkId: number }>,
): string[] {
  const L = lang === 'ru';
  const vis = visibilityOf(b);
  switch (b.kind) {
    case 'text': {
      if (isTocText(b.rawInput)) {
        if (!outline.length) {
          return [
            para(
              run(
                L
                  ? 'Оглавление пусто: добавьте заголовки #, ##, ###'
                  : 'Contents is empty: add #, ##, ### headings',
                {
                  italic: true,
                  color: '595959',
                },
              ),
            ),
          ];
        }
        return outline.map((e) => {
          const link = links.get(e.id);
          const label = `${'    '.repeat(e.level - 1)}${e.number} ${e.title}`;
          const r = run(label);
          return para(link ? `<w:hyperlink w:anchor="${link.anchor}">${r}</w:hyperlink>` : r);
        });
      }
      const h = headingOf(b.rawInput);
      if (h) {
        const link = links.get(b.id);
        const size = h.level === 1 ? 30 : h.level === 2 ? 26 : 24;
        const start = link
          ? `<w:bookmarkStart w:id="${link.bookmarkId}" w:name="${link.anchor}"/>`
          : '';
        const end = link ? `<w:bookmarkEnd w:id="${link.bookmarkId}"/>` : '';
        return [
          para(`${start}${run(renderRefText(h.title, outline), { bold: true, size })}${end}`),
        ];
      }
      const c = commentText(b.rawInput);
      return c ? [para(run(renderRefText(c, outline)))] : [];
    }
    case 'math':
      return [mathPara(b)];
    case 'program': {
      const out: string[] = [];
      if (vis !== 'result') out.push(para(codeRun(b.rawInput.slice(0, 4000))));
      if (vis !== 'input') {
        if ((b.resultStr || '').trim())
          out.push(para(run(`→ ${b.resultStr.trim().slice(0, 300)}`)));
        else if (b.error) out.push(para(run(`⚠ ${b.error.slice(0, 300)}`, { color: 'B00020' })));
      }
      return out;
    }
    case 'slider': {
      const name = b.sliderVar ?? 'k';
      const val = (b.resultStr || '—').slice(0, 120);
      if (vis === 'input') return [para(run(name))];
      if (vis === 'result') return [para(run(val))];
      return [para(`${mathToOmml(name)}${run(` = ${val}`)}`)];
    }
    case 'plot':
    case 'plot3d':
    case 'contour':
      return [
        para(
          run(`[${L ? 'Рисунок' : 'Figure'}: ${(b.plotFn ?? '').slice(0, 200)}]`, {
            italic: true,
            color: '595959',
          }),
        ),
      ];
    case 'sim':
      return [
        para(
          run(`[${L ? 'Моделирование' : 'Simulation'}: ${(b.simStates ?? '').slice(0, 120)}]`, {
            italic: true,
            color: '595959',
          }),
        ),
      ];
    case 'chem': {
      const cfg = normalizeChemConfig(b.chem);
      const cap =
        cfg.scene === 'substance'
          ? cfg.substanceId === 'custom'
            ? cfg.customFormula || 'custom'
            : cfg.substanceId
          : cfg.scene === 'reaction'
            ? cfg.reactionId
            : cfg.particleGroup;
      return [
        para(
          run(`[${L ? 'Химия' : 'Chemistry'} (${cfg.scene}, ${cfg.mode}): ${cap.slice(0, 120)}]`, {
            italic: true,
            color: '595959',
          }),
        ),
      ];
    }
    default:
      return [];
  }
}

function documentXml(blocks: Record<string, MathBlockData>, lang: 'ru' | 'en'): string {
  const title = lang === 'ru' ? 'Отчёт NyaMath' : 'NyaMath report';
  const date = new Date().toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US');
  const body: string[] = [
    para(run(title, { bold: true, size: 36 })),
    para(run(date, { color: '595959', size: 20 })),
  ];
  const outline = buildOutline(blocks);
  const links = new Map(
    outline.map((e, i) => [e.id, { anchor: `_Toc_${900001 + i}`, bookmarkId: 900001 + i }]),
  );
  for (const b of sortedBlocks(blocks)) {
    body.push(...blockParagraphs(b, lang, outline, links));
    if ((b.comment ?? '').trim()) {
      body.push(para(run(`💬 ${b.comment!.trim()}`, { italic: true, color: '6B6B6B', size: 18 })));
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<w:document xmlns:w="${W_NS}" xmlns:m="${M_NS}" xmlns:r="${R_NS}">`,
    '<w:body>',
    ...body,
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>',
    '</w:body>',
    '</w:document>',
    '',
  ].join('\n');
}

const STYLES_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  `<w:styles xmlns:w="${W_NS}">`,
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Cambria" w:hAnsi="Cambria" w:eastAsia="Cambria"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>',
  '<w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults>',
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>',
  '</w:styles>',
  '',
].join('\n');

/** Части OOXML-пакета (для тестов и для zip). */
export function docxParts(
  blocks: Record<string, MathBlockData>,
  lang: 'ru' | 'en' = 'ru',
): Record<string, string> {
  return {
    '[Content_Types].xml': [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
      '</Types>',
      '',
    ].join('\n'),
    '_rels/.rels': [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
      '</Relationships>',
      '',
    ].join('\n'),
    'word/document.xml': documentXml(blocks, lang),
    'word/styles.xml': STYLES_XML,
    'word/_rels/document.xml.rels': [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
      '</Relationships>',
      '',
    ].join('\n'),
  };
}

/** Лист → байты `.docx`. */
export function blocksToDocx(
  blocks: Record<string, MathBlockData>,
  lang: 'ru' | 'en' = 'ru',
): Uint8Array {
  const parts = docxParts(blocks, lang);
  return zipStore(Object.entries(parts).map(([name, data]) => ({ name, data })));
}

export function downloadDocx(
  blocks: Record<string, MathBlockData>,
  lang: 'ru' | 'en' = 'ru',
): void {
  const bytes = blocksToDocx(blocks, lang);
  downloadBlob(
    new Blob([bytes as unknown as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
    'nyamath-report.docx',
  );
}
