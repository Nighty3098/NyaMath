/**
 * lib/mcdxExport — экспорт листа в Mathcad Prime `.mcdx` (подмножество).
 *
 * `.mcdx` Prime — это OPC/ZIP-пакет, где `mathcad/worksheet.xml` хранит
 * регионы (namespace worksheet50/math50). Здесь собирается совместимое
 * подмножество: math-регионы с базовыми выражениями, текст и подписи,
 * плюс минимальные служебные части пакета. NyaMath читает такой файл
 * обратно (см. `mathcadFile.ts` / `parseXmcd`), а Prime открывает простые
 * листы; программы и графики переносятся текстовыми подписями.
 */
import type { MathBlockData } from '../engine/dependencies';
import { isReportVisible } from './blocks';
import { downloadBlob } from './exportFiles';
import { zipStore } from './zipWrite';

const WS_NS = 'http://schemas.mathsoft.com/worksheet50';
const ML_NS = 'http://schemas.mathsoft.com/math50';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface Tok {
  v: string;
  t: 'num' | 'id' | 'op' | 'punct';
}

function tokenize(input: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i] as string;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (input.startsWith(':=', i)) {
      out.push({ v: ':=', t: 'op' });
      i += 2;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] ?? ''))) {
      let j = i;
      while (j < input.length && /[0-9.]/.test(input[j] as string)) j++;
      out.push({ v: input.slice(i, j), t: 'num' });
      i = j;
      continue;
    }
    if (/[\p{L}_]/u.test(ch)) {
      let j = i + 1;
      while (j < input.length && /[\p{L}\p{N}_]/u.test(input[j] as string)) j++;
      out.push({ v: input.slice(i, j), t: 'id' });
      i = j;
      continue;
    }
    if ('+-*/^=(),;[]'.includes(ch)) {
      out.push({ v: ch, t: '+-*/^='.includes(ch) ? 'op' : 'punct' });
      i++;
      continue;
    }
    out.push({ v: ch, t: 'op' });
    i++;
  }
  return out;
}

function apply(op: string, ...kids: string[]): string {
  return `<ml:apply><ml:${op}/>${kids.join('')}</ml:apply>`;
}

function idXml(name: string): string {
  const m = /^([\p{L}][\p{L}\p{N}]*?)_(.+)$/u.exec(name);
  return m
    ? `<ml:id subscript="${esc(m[2] as string)}">${esc(m[1] as string)}</ml:id>`
    : `<ml:id>${esc(name)}</ml:id>`;
}

function fnXml(name: string, args: string[]): string {
  return `<ml:function><ml:id>${esc(name)}</ml:id><ml:args>${args.join('')}</ml:args></ml:function>`;
}

class MxParser {
  private i = 0;
  private readonly toks: Tok[];

  constructor(toks: Tok[]) {
    this.toks = toks;
  }

  parse(): string {
    const out = this.expr();
    if (this.i < this.toks.length) throw new Error('mcdx: trailing tokens');
    return out;
  }

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }

  private next(): Tok {
    const tok = this.toks[this.i++];
    if (!tok) throw new Error('mcdx: unexpected end');
    return tok;
  }

  private eat(v: string): boolean {
    if (this.peek()?.v === v) {
      this.i++;
      return true;
    }
    return false;
  }

  private expr(): string {
    let left = this.term();
    for (;;) {
      const op = this.peek()?.v;
      if (op !== '+' && op !== '-') break;
      this.next();
      const right = this.term();
      left = apply(op === '+' ? 'plus' : 'minus', left, right);
    }
    return left;
  }

  private term(): string {
    let left = this.unary();
    for (;;) {
      const tok = this.peek();
      if (tok?.v === '*') {
        this.next();
        left = apply('mult', left, this.unary());
      } else if (tok?.v === '/') {
        this.next();
        left = apply('div', left, this.unary());
      } else if (tok && (tok.t === 'num' || tok.t === 'id' || tok.v === '(')) {
        left = apply('mult', left, this.unary());
      } else break;
    }
    return left;
  }

  private unary(): string {
    if (this.eat('-')) return apply('neg', this.unary());
    if (this.eat('+')) return this.unary();
    return this.power();
  }

  private power(): string {
    const base = this.primary();
    if (this.eat('^')) return apply('pow', base, this.unary());
    return base;
  }

  private primary(): string {
    const tok = this.next();
    if (tok.t === 'num') return `<ml:real>${esc(tok.v)}</ml:real>`;
    if (tok.t === 'id') {
      if (this.peek()?.v === '(') {
        this.next();
        const args: string[] = [];
        if (!this.eat(')')) {
          for (;;) {
            args.push(this.expr());
            if (this.eat(',')) continue;
            if (this.eat(')')) break;
            throw new Error('mcdx: missing )');
          }
        }
        return fnXml(tok.v, args);
      }
      return idXml(tok.v);
    }
    if (tok.v === '(') {
      const inner = this.expr();
      if (!this.eat(')')) throw new Error('mcdx: missing )');
      return `<ml:parens>${inner}</ml:parens>`;
    }
    throw new Error(`mcdx: unsupported ${tok.v}`);
  }
}

/** Выражение NyaMath → Mathcad-математика (подмножество ml:*). null — не смогли. */
export function mathToMathcadXml(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    return new MxParser(tokenize(text)).parse();
  } catch {
    return null;
  }
}

/** Позиция `sep` на верхнем уровне (вне скобок и кавычек) или -1. */
function topLevelIndex(s: string, sep: string): number {
  let depth = 0;
  let quote = false;
  for (let i = 0; i <= s.length - sep.length; i++) {
    const ch = s[i] as string;
    if (ch === '"') quote = !quote;
    else if (!quote && '([{'.includes(ch)) depth++;
    else if (!quote && ')]}'.includes(ch)) depth--;
    else if (!quote && depth === 0 && s.startsWith(sep, i)) return i;
  }
  return -1;
}

/** Одна строка math-блока → mathcad-выражение (define/eval). null — пропуск. */
export function lineToMathcadXml(line: string): string | null {
  const s = line.trim();
  if (!s || s.startsWith('//') || s.startsWith('#')) return null;
  const assign = topLevelIndex(s, ':=');
  if (assign >= 0) {
    const lhs = mathToMathcadXml(s.slice(0, assign));
    const rhs = mathToMathcadXml(s.slice(assign + 2));
    return lhs && rhs ? `<ml:define>${lhs}${rhs}</ml:define>` : null;
  }
  const isEval = /=\s*$/.test(s) && !/[<>!=]=/.test(s.slice(-2));
  const body = isEval ? s.replace(/=\s*$/, '') : s;
  const expr = mathToMathcadXml(body);
  return expr ? `<ml:eval>${expr}</ml:eval>` : null;
}

function textRegion(text: string, x: number, y: number): string {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => `<p>${esc(l)}</p>`)
    .join('');
  return `<region left="${Math.round(x)}" top="${Math.round(y)}"><text>${lines}</text></region>`;
}

function sorted(blocks: Record<string, MathBlockData>): MathBlockData[] {
  return Object.values(blocks)
    .filter(isReportVisible)
    .sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
}

/** Лист → `mathcad/worksheet.xml` (регионы Prime-подмножества). */
export function blocksToMcdxWorksheet(blocks: Record<string, MathBlockData>): string {
  const regions: string[] = [];
  for (const b of sorted(blocks)) {
    const x = b.x;
    const y = b.y;
    if (b.kind === 'text') {
      const text = b.rawInput.replace(/^(\/\/|#)\s?/, '').trim();
      if (text) regions.push(textRegion(text, x, y));
      continue;
    }
    if (b.kind === 'plot' || b.kind === 'plot3d' || b.kind === 'contour') {
      regions.push(textRegion(`[Figure: ${(b.plotFn ?? '').slice(0, 160)}]`, x, y));
      continue;
    }
    if (b.kind === 'sim') {
      regions.push(textRegion(`[Simulation: ${(b.simStates ?? '').slice(0, 120)}]`, x, y));
      continue;
    }
    if (b.kind === 'chem') {
      const c = b.chem;
      const cap = !c
        ? 'default'
        : c.scene === 'substance'
          ? c.substanceId === 'custom'
            ? c.customFormula || 'custom'
            : c.substanceId
          : c.scene === 'reaction'
            ? c.reactionId
            : c.particleGroup;
      regions.push(textRegion(`[Chemistry (${c?.scene ?? 'substance'}): ${cap}]`, x, y));
      continue;
    }
    if (b.kind === 'program') {
      regions.push(textRegion(`[Program]\n${b.rawInput}`, x, y));
      continue;
    }
    if (b.kind === 'slider') {
      regions.push(textRegion(`${b.sliderVar ?? 'k'} = ${b.resultStr ?? b.sliderVal ?? ''}`, x, y));
      continue;
    }
    for (const line of b.rawInput.split('\n')) {
      const math = lineToMathcadXml(line);
      if (math) {
        regions.push(
          `<region left="${Math.round(x)}" top="${Math.round(y)}"><math>${math}</math></region>`,
        );
      } else if (line.trim()) {
        regions.push(textRegion(line, x, y));
      }
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<worksheet xmlns="${WS_NS}" xmlns:ml="${ML_NS}">`,
    '<regions>',
    ...regions,
    '</regions>',
    '</worksheet>',
    '',
  ].join('\n');
}

/** Части OPC-пакета `.mcdx` (worksheet + минимальные служебные файлы). */
export function mcdxParts(blocks: Record<string, MathBlockData>): Record<string, string> {
  return {
    '[Content_Types].xml': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/mathcad/worksheet.xml" ContentType="application/vnd.mathsoft.worksheet+xml"/>',
      '<Override PartName="/mathcad/result.xml" ContentType="application/vnd.mathsoft.result+xml"/>',
      '</Types>',
      '',
    ].join('\n'),
    '_rels/.rels': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.mathsoft.com/2006/relationships/worksheet" Target="mathcad/worksheet.xml"/>',
      '</Relationships>',
      '',
    ].join('\n'),
    'mathcad/worksheet.xml': blocksToMcdxWorksheet(blocks),
    // Prime хранит инлайн-результаты отдельно; пустой файл валиден для подмножества.
    'mathcad/result.xml': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<worksheet xmlns="${WS_NS}" xmlns:ml="${ML_NS}"><regions/></worksheet>`,
      '',
    ].join('\n'),
    'mathcad/app.xml': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<app xmlns="http://schemas.mathsoft.com/app50"><name>NyaMath</name></app>',
      '',
    ].join('\n'),
  };
}

/** Лист → байты `.mcdx`. */
export function blocksToMcdx(blocks: Record<string, MathBlockData>): Uint8Array {
  const parts = mcdxParts(blocks);
  return zipStore(Object.entries(parts).map(([name, data]) => ({ name, data })));
}

export function downloadMcdx(blocks: Record<string, MathBlockData>): void {
  const bytes = blocksToMcdx(blocks);
  downloadBlob(
    new Blob([bytes as unknown as BlobPart], { type: 'application/vnd.mathsoft.mcdx' }),
    'nyamath-worksheet.mcdx',
  );
}
