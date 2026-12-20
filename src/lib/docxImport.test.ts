import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import {
  balanceParens,
  docxToImport,
  normalizeDocxMath,
  parseDocxFile,
  type DocxParseResult,
} from './docxImport';

/* ---------------- минимальный ZIP-конструктор ---------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u16(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff];
}
function u32(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

/** Собрать DOCX-ZIP с deflate-сжатием (как настоящий Word). */
function makeDocx(parts: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const nameBytes = enc.encode(name);
    const raw = enc.encode(content);
    const packed = new Uint8Array(deflateRawSync(raw));
    const crc = crc32(raw);
    const local = [
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0x0800),
      ...u16(8),
      ...u16(0),
      ...u16(0),
      ...u32(crc),
      ...u32(packed.length),
      ...u32(raw.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...nameBytes,
      ...packed,
    ];
    locals.push(...local);
    central.push(
      ...u32(0x02014b50),
      ...u16(20),
      ...u16(20),
      ...u16(0x0800),
      ...u16(8),
      ...u16(0),
      ...u16(0),
      ...u32(crc),
      ...u32(packed.length),
      ...u32(raw.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
      ...nameBytes,
    );
    offset += local.length;
  }
  const eocd = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(Object.keys(parts).length),
    ...u16(Object.keys(parts).length),
    ...u32(central.length),
    ...u32(offset),
    ...u16(0),
  ];
  return Uint8Array.from([...locals, ...central, ...eocd]);
}

const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. Цель работы</w:t></w:r></w:p>
    <w:p><w:r><w:t>λ = c/f = 3·10</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>8</w:t></w:r><w:r><w:t>/(8,15·10</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>9</w:t></w:r><w:r><w:t>) = 36,81 мм</w:t></w:r></w:p>
    <w:p><m:oMath><m:sSub><m:e><m:r><m:t>λ</m:t></m:r></m:e><m:sub><m:r><m:t>в</m:t></m:r></m:sub></m:sSub><m:r><m:t>=</m:t></m:r><m:f><m:num><m:r><m:t>λ</m:t></m:r></m:num><m:den><m:r><m:t>sin</m:t></m:r><m:r><m:t>φ</m:t></m:r></m:den></m:f></m:oMath></w:p>
    <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>Первый пункт</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>f, ГГц</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>λ, мм</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>8,15</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>36,81</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:drawing/></w:r></w:p>
  </w:body>
</w:document>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
</w:styles>`;

function sampleDocx(): Uint8Array {
  return makeDocx({
    'word/document.xml': DOCUMENT_XML,
    'word/styles.xml': STYLES_XML,
  });
}

/* ---------------- тесты ---------------- */

describe('docxImport: OMML и текст', () => {
  it('нормализует индексы, степени, единицы и запятые', () => {
    expect(normalizeDocxMath('λ = c/f = 3·10^8/(8,15·10^9) = 36,81 мм')).toBe(
      'lambda = c/f = 3*10^8/(8.15*10^9) = 36.81 mm',
    );
    expect(normalizeDocxMath('Vф = λв·f')).toBe('V_f = lambda_v*f');
    expect(normalizeDocxMath('√(1 − x²)')).toBe('sqrt(1 - x^2)');
    expect(normalizeDocxMath('sin φ')).toBe('sin(phi)');
  });

  it('разбирает заголовки, формулы, списки, таблицы и картинки', async () => {
    const parsed = await parseDocxFile(sampleDocx());
    expect(parsed.stats.headings).toBe(1);
    expect(parsed.stats.lists).toBe(1);
    expect(parsed.stats.ommlFormulas).toBe(1);
    expect(parsed.stats.textFormulas).toBe(1);
    expect(parsed.stats.equations).toBe(2);
    expect(parsed.stats.tables).toBe(1);
    expect(parsed.stats.images).toBe(1);
    expect(parsed.notes.join(' ')).toContain('Изображений');
  });

  it('собирает блоки NyaMath и выбрасывает готовые результаты после =', async () => {
    const parsed = await parseDocxFile(sampleDocx());
    const result = docxToImport(parsed);
    const math = result.blocks.filter((b) => b.kind === 'math').map((b) => b.body);
    expect(math).toContain('lambda := c/f =');
    expect(math).toContain('lambda_v := lambda/sin(phi) =');
    expect(math.join('\n')).not.toContain('36.81');
    expect(result.format).toBe('docx');
    expect(result.blocks.some((b) => b.kind === 'text' && b.body.includes('1. Цель работы'))).toBe(
      true,
    );
    expect(result.blocks.some((b) => b.kind === 'text' && b.body.includes('f, ГГц | лямбда'))).toBe(
      false,
    );
    expect(result.blocks.some((b) => b.kind === 'text' && b.body.includes('f, ГГц | λ, мм'))).toBe(
      true,
    );
  });

  it('галочки отключают разделы', async () => {
    const parsed = await parseDocxFile(sampleDocx());
    const result = docxToImport(parsed, {
      headings: false,
      text: false,
      lists: false,
      formulas: false,
      tables: false,
    });
    expect(result.blocks).toHaveLength(0);
  });

  it('формулы из текста переносятся, даже если текст выключен', async () => {
    const parsed: DocxParseResult = {
      items: [{ kind: 'text', text: 'x = 2+2 = 4' }],
      stats: { ...emptyStats(), textFormulas: 1, equations: 1 },
      notes: [],
    };
    const result = docxToImport(parsed, { text: false, formulas: true });
    expect(result.blocks).toEqual([{ kind: 'math', body: 'x := 2+2 =', x: 80, y: 60 }]);
  });

  it('присваивание и вычисление с единицами', async () => {
    const parsed: DocxParseResult = {
      items: [
        { kind: 'text', text: 'a = 23,0 мм' },
        { kind: 'text', text: 'λ/(2a) = 36,81/46,0 = 0,8002' },
        { kind: 'text', text: 'f = 8,15 ГГц' },
      ],
      stats: emptyStats(),
      notes: [],
    };
    const result = docxToImport(parsed, { text: false, formulas: true });
    expect(result.blocks.map((b) => b.body)).toEqual([
      'a := 23.0 mm =',
      'lambda/(2*a) =',
      'f := 8.15 GHz =',
    ]);
  });

  it('восстанавливает неявное умножение, русские функции и градусы', () => {
    expect(normalizeDocxMath('πD + 2a + jB_L')).toBe('pi*D + 2*a + j*B_L');
    expect(normalizeDocxMath('ctg^2(θ)')).toBe('cot(theta)^2');
    expect(normalizeDocxMath('cosec(θ_C)')).toBe('csc(theta_C)');
    expect(normalizeDocxMath('45∘')).toBe('45*deg');
    expect(normalizeDocxMath('B_L,эксп')).toBe('B_L_eksp');
    expect(normalizeDocxMath('ΔL_смещ')).toBe('DeltaL_smesch');
    expect(normalizeDocxMath('L_кз1')).toBe('L_kz1');
  });

  it('склеивает соседние OMML-runs как умножение, а имя(Z) — как вызов', async () => {
    const doc = makeDocx({
      'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p><m:oMath>
      <m:r><m:t>2</m:t></m:r><m:r><m:t>a</m:t></m:r><m:r><m:t>+</m:t></m:r>
      <m:r><m:t>π</m:t></m:r><m:r><m:t>D</m:t></m:r><m:r><m:t>+</m:t></m:r>
      <m:r><m:t>j</m:t></m:r>
      <m:sSub><m:e><m:r><m:t>B</m:t></m:r></m:e><m:sub><m:r><m:t>L</m:t></m:r></m:sub></m:sSub>
      <m:r><m:t>+</m:t></m:r>
      <m:sSup><m:e><m:r><m:t>ctg</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>
      <m:d><m:e><m:r><m:t>θ</m:t></m:r></m:e></m:d>
      <m:r><m:t>=</m:t></m:r><m:r><m:t>0</m:t></m:r>
    </m:oMath></w:p>
    <w:p><m:oMath>
      <m:sSub><m:e><m:r><m:t>КСВ</m:t></m:r></m:e><m:sub><m:r><m:t>L</m:t></m:r></m:sub></m:sSub>
      <m:d><m:e><m:r><m:t>Z</m:t></m:r></m:e></m:d>
      <m:r><m:t>=</m:t></m:r>
      <m:f>
        <m:num><m:r><m:t>1+Z</m:t></m:r></m:num>
        <m:den><m:r><m:t>1-Z</m:t></m:r></m:den>
      </m:f>
    </m:oMath></w:p>
  </w:body>
</w:document>`,
    });
    const parsed = await parseDocxFile(doc);
    const result = docxToImport(parsed, { text: false, formulas: true });
    expect(result.blocks.map((b) => b.body)).toEqual([
      '2*a+pi*D+j*B_L+cot(theta)^2 =',
      'KSV_L(Z) := (1+Z)/(1-Z) =',
    ]);
  });

  it('таблица данных становится определениями', () => {
    const parsed: DocxParseResult = {
      items: [
        {
          kind: 'table',
          text: 'Таблица',
          rows: [
            ['Параметр', 'a', '23 мм'],
            ['Параметр', 'b', '10 мм'],
          ],
        },
      ],
      stats: emptyStats(),
      notes: [],
    };
    const result = docxToImport(parsed, { text: false, formulas: false });
    expect(result.blocks.map((b) => b.body)).toEqual(['a := 23 mm =', 'b := 10 mm =']);
  });

  it('делит OMML-формулы по запятой и точке с запятой', () => {
    const parsed: DocxParseResult = {
      items: [
        {
          kind: 'formula',
          text: 'Γ=(Z−1)/(Z+1);КСВ=(1+abs(Γ))/(1−abs(Γ))',
        },
      ],
      stats: emptyStats(),
      notes: [],
    };
    const result = docxToImport(parsed, { text: false, formulas: true });
    expect(result.blocks.map((b) => b.body)).toEqual([
      'Gamma := (Z-1)/(Z+1) =',
      'KSV := (1+abs(Gamma))/(1-abs(Gamma)) =',
    ]);
  });
});

function emptyStats(): DocxParseResult['stats'] {
  return {
    headings: 0,
    paragraphs: 0,
    lists: 0,
    equations: 0,
    ommlFormulas: 0,
    textFormulas: 0,
    tables: 0,
    images: 0,
    objects: 0,
  };
}

describe('docxImport: нормализация формул', () => {
  it('точка-умножение ∙ и ∗ → *', () => {
    expect(normalizeDocxMath('a∙b')).toBe('a*b');
    expect(normalizeDocxMath('a∗b')).toBe('a*b');
  });

  it('balanceParens добивает пропущенную )', () => {
    expect(balanceParens('sin(x')).toBe('sin(x)');
    expect(balanceParens('sin(x)')).toBe('sin(x)');
    expect(balanceParens('(a+(b')).toBe('(a+(b))');
  });
});
