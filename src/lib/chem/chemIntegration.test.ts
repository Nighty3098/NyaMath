import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../../engine/dependencies';
import { recalculateAll } from '../../engine/dependencies';
import { sameBlocksInput, sameWorkerInput, slimWorkerInput } from '../../engine/workerProtocol';
import { normalizeBlock, slimBlock } from '../blocks';
import { diffLine } from '../slimDiff';
import { estBlockHeight } from '../viewport';
import { decodeShareParam, encodeShare } from '../share';
import { blocksToLatex, blocksToMarkdown } from '../report';
import { blocksToWordHtml } from '../wordExport';
import { docxParts } from '../docxExport';
import { blocksToMcdxWorksheet } from '../mcdxExport';
import { blockToCode } from '../codeGen';
import { DEFAULT_CHEM_CONFIG, normalizeChemConfig, type ChemConfig } from './types';

function chemBlock(patch: Partial<MathBlockData> = {}): MathBlockData {
  return {
    id: 'chem-1',
    x: 80,
    y: 60,
    rawInput: 'chem',
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind: 'chem',
    plotPreview: null,
    w: 640,
    h: 680,
    chem: normalizeChemConfig({
      mode: '3d',
      scene: 'particles',
      particleGroup: 'boson',
      activeForces: ['weak', 'electromagnetic'],
      colorScheme: 'pastel',
      atomScale: 1.5,
      showAntiparticles: false,
      showLegend: false,
      selectedId: 'W+',
    }),
    ...patch,
  };
}

describe('chem block: framework preservation', () => {
  it('normalizeBlock accepts chem kind and normalizes config', () => {
    const raw = JSON.parse(JSON.stringify(chemBlock()));
    const b = normalizeBlock(raw);
    expect(b?.kind).toBe('chem');
    expect(b?.chem).toMatchObject({
      mode: '3d',
      scene: 'particles',
      particleGroup: 'boson',
      activeForces: ['electromagnetic', 'weak'],
      colorScheme: 'pastel',
      atomScale: 1.5,
      showAntiparticles: false,
      showLegend: false,
      selectedId: 'W+',
    });
    // битый конфиг → дефолты, не теряя блок
    const broken = normalizeBlock({
      id: 'x',
      x: 80,
      y: 60,
      rawInput: 'chem',
      kind: 'chem',
      chem: { mode: 'nope', atomScale: 99, activeForces: 'strong' },
    });
    expect(broken?.kind).toBe('chem');
    expect(broken?.chem).toMatchObject({
      mode: '2d',
      scene: 'substance',
      atomScale: 2,
      activeForces: ['strong', 'electromagnetic', 'weak', 'higgs'],
    });
    // chem-поле на не-chem блоке тоже сохраняется (нормализованным)
    const stray = normalizeBlock({
      id: 'y',
      x: 80,
      y: 60,
      rawInput: 'x := 1',
      chem: { scene: 'reaction', reactionId: 'combustion-methane' },
    });
    expect(stray?.kind).toBe('math');
    expect(stray?.chem?.scene).toBe('reaction');
    // блок chem без chem-поля получает дефолт
    const bare = normalizeBlock({ id: 'z', x: 80, y: 60, rawInput: 'chem', kind: 'chem' });
    expect(bare?.chem).toEqual(DEFAULT_CHEM_CONFIG);
  });

  it('slimBlock keeps chem config unchanged', () => {
    const b = chemBlock();
    const s = slimBlock(b);
    expect(s.chem).toEqual(b.chem);
    expect(s.chem).toBe(b.chem);
  });

  it('worker slim input and input comparison include chem', () => {
    const b = chemBlock();
    const slim = slimWorkerInput(b);
    expect(slim.chem).toBe(b.chem);
    const same = { ...b };
    expect(sameWorkerInput(b, same)).toBe(true);
    const changed = {
      ...b,
      chem: normalizeChemConfig({ ...b.chem, atomScale: 1.1 }),
    };
    expect(sameWorkerInput(b, changed)).toBe(false);
    expect(sameBlocksInput({ [b.id]: b }, { [b.id]: changed })).toBe(false);
  });

  it('recalculateAll passes chem through and invalidates on config change', () => {
    const chem = chemBlock({ id: 'c1', y: 60 });
    const math: MathBlockData = {
      ...chemBlock(),
      id: 'm1',
      kind: 'math',
      rawInput: 'x := 2 + 3 =',
      y: 200,
      chem: undefined,
      w: undefined,
      h: undefined,
    };
    const r1 = recalculateAll([chem, math]);
    expect(r1.changed).toBe(true);
    expect(r1.blocks['c1'].error).toBeNull();
    expect(r1.blocks['c1'].displayLatex).toBe('chem');
    expect(r1.blocks['c1'].resultStr).toBe('');
    expect(r1.blocks['c1'].chem).toEqual(chem.chem);
    expect(r1.scope['x']).toBe(5);

    // повтор без правок — кэш и та же ссылка
    const r2 = recalculateAll([{ ...r1.blocks['c1'] }, { ...r1.blocks['m1'] }]);
    expect(r2.changed).toBe(false);
    expect(r2.blocks['c1']).toBe(r1.blocks['c1']);

    // смена конфига химии не трогает расчёт, но обновляет блок
    const nextChem = normalizeChemConfig({
      ...chem.chem,
      scene: 'substance',
      substanceId: 'caffeine',
    });
    const r3 = recalculateAll([{ ...r1.blocks['c1'], chem: nextChem }, { ...r1.blocks['m1'] }]);
    expect(r3.changed).toBe(true);
    expect(r3.blocks['c1']).not.toBe(r1.blocks['c1']);
    expect(r3.blocks['c1'].chem?.scene).toBe('substance');
    expect(r3.blocks['c1'].chem?.substanceId).toBe('caffeine');
    expect(r3.blocks['c1'].error).toBeNull();
    expect(r3.blocks['m1']).toBe(r1.blocks['m1']);
    expect(r3.scope['x']).toBe(5);
  });

  it('slimDiff includes chem config in canonical line', () => {
    const line = diffLine(chemBlock());
    const parsed = JSON.parse(line) as { kind: string; body: string };
    expect(parsed.kind).toBe('chem');
    expect(JSON.parse(parsed.body)).toMatchObject({ mode: '3d', scene: 'particles' });
    const changed = diffLine(
      chemBlock({ chem: normalizeChemConfig({ ...chemBlock().chem, atomScale: 0.75 }) }),
    );
    expect(changed).not.toBe(line);
  });

  it('viewport estimates default and explicit chem heights', () => {
    expect(estBlockHeight({ kind: 'chem', h: null })).toBe(680);
    expect(estBlockHeight({ kind: 'chem', h: 900 })).toBe(900);
  });

  it('share encodes and decodes chem configs (including custom formula)', async () => {
    const cfg = normalizeChemConfig({
      mode: '3d',
      scene: 'substance',
      substanceId: 'custom',
      customFormula: 'Fe2(SO4)3',
      showCharges: false,
      showBonds: false,
      autoRotate: false,
    });
    const b = chemBlock({ chem: cfg, y: 60, x: 140 });
    const enc = await encodeShare({ [b.id]: b });
    expect(enc.count).toBe(1);
    const back = await decodeShareParam(enc.param as string);
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ kind: 'chem', rawInput: 'chem', x: 140, y: 60 });
    expect(back[0].chem).toEqual(cfg);
  });

  it('exports and code generation describe the chemistry block', () => {
    const list = { chem: chemBlock({ id: 'chem' }) };

    const md = blocksToMarkdown(list);
    expect(md).toContain('Chemistry (particles, 3d)');
    expect(md).toContain('boson');

    const tex = blocksToLatex(list);
    expect(tex).toContain('% chemistry (particles, 3d)');

    const word = blocksToWordHtml(list, 'ru');
    expect(word).toContain('Химия');
    expect(word).toContain('boson');

    const docx = docxParts(list, 'en');
    expect(docx['word/document.xml']).toContain('Chemistry');
    expect(docx['word/document.xml']).toContain('particles');

    const mcdx = blocksToMcdxWorksheet(list);
    expect(mcdx).toContain('Chemistry');
    expect(mcdx).toContain('particles');

    const py = blockToCode(chemBlock(), 'python', { lang: 'python', declared: new Set() });
    expect(py[0]).toContain('# chemistry (particles, 3d): boson');
  });

  it('export summary uses custom formula when configured', () => {
    const b = chemBlock({
      chem: normalizeChemConfig({
        mode: '3d',
        scene: 'substance',
        substanceId: 'custom',
        customFormula: 'C6H12O6',
      }),
    });
    expect(blocksToMarkdown({ c: b })).toContain('Chemistry (substance, 3d): `C6H12O6`');
    expect(blocksToMcdxWorksheet({ c: b })).toContain('[Chemistry (substance): C6H12O6]');
  });
});

// Sanity: type-level coverage of ChemConfig scenarios in this test fixture.
const _scene: ChemConfig['scene'] = 'particles';
void _scene;
