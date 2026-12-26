import { describe, expect, it } from 'vitest';
import {
  ATOMIC_WEIGHTS,
  ELEMENT_SYMBOLS,
  FormulaError,
  elementColor,
  elementName,
  elementRadius,
  elementWeight,
  parseFormula,
  prettyFormula,
  tryParseFormula,
} from './elements';
import {
  MOLECULES,
  SUBSTANCES,
  buildGenericMolecule,
  findMolecule,
  findMoleculeByFormula,
  formulaModel,
  modelBounds,
  resolveSubstance,
} from './molecules';
import { crystalModel } from './crystals';
import {
  REACTIONS,
  REACTION_TYPES,
  balanceReactionEquation,
  findReaction,
  isReactionBalanced,
  reactionAtomCounts,
} from './reactions';
import {
  FUNDAMENTAL_PARTICLES,
  PARTICLES,
  PARTICLE_DECAYS,
  PARTICLE_LINKS,
  filterParticles,
  findParticle,
  formatCharge,
  formatParticleMass,
  formatSpin,
  layoutParticles2d,
  layoutParticles3d,
  particleConnections,
  visibleParticleLinks,
  type ForceKind,
  type ParticleGroup,
} from './particles';
import {
  CHEM_COLOR_SCHEMES,
  CHEM_FORCES,
  CHEM_MODES,
  CHEM_SCENES,
  DEFAULT_CHEM_CONFIG,
  PARTICLE_GROUPS,
  chemSummary,
  normalizeChemConfig,
} from './types';

const VALENCE: Record<string, number> = {
  H: 1,
  B: 3,
  C: 4,
  N: 4,
  O: 3,
  P: 5,
  S: 6,
  Si: 4,
  F: 1,
  Cl: 1,
  Br: 1,
  I: 1,
  Na: 1,
  K: 1,
  Li: 1,
  Ca: 2,
  Mg: 2,
  Al: 3,
  Zn: 2,
  Cu: 2,
  Fe: 2,
};

function bondSum(
  atoms: { el: string }[],
  bonds: { a: number; b: number; order: number }[],
): number[] {
  const sum = new Array<number>(atoms.length).fill(0);
  for (const b of bonds) {
    sum[b.a] = (sum[b.a] ?? 0) + b.order;
    sum[b.b] = (sum[b.b] ?? 0) + b.order;
  }
  return sum;
}

function componentCount(atoms: { el: string }[], bonds: { a: number; b: number }[]): number {
  if (atoms.length === 0) return 0;
  const adj: number[][] = atoms.map(() => []);
  for (const b of bonds) {
    adj[b.a]?.push(b.b);
    adj[b.b]?.push(b.a);
  }
  const seen = new Set<number>();
  let comps = 0;
  for (let start = 0; start < atoms.length; start++) {
    if (seen.has(start)) continue;
    comps++;
    seen.add(start);
    const stack = [start];
    while (stack.length) {
      const i = stack.pop() as number;
      for (const j of adj[i] ?? []) {
        if (!seen.has(j)) {
          seen.add(j);
          stack.push(j);
        }
      }
    }
  }
  return comps;
}

describe('chem/elements', () => {
  it('содержит все 118 элементов с разумными массами', () => {
    expect(ELEMENT_SYMBOLS).toHaveLength(118);
    expect(new Set(ELEMENT_SYMBOLS).size).toBe(118);
    for (const el of ELEMENT_SYMBOLS) {
      const w = ATOMIC_WEIGHTS[el];
      expect(typeof w).toBe('number');
      expect(Number.isFinite(w)).toBe(true);
      expect(w as number).toBeGreaterThan(0);
      expect(elementWeight(el)).toBe(w);
      expect(elementName(el).length).toBeGreaterThan(0);
      expect(elementRadius(el)).toBeGreaterThan(0);
    }
    expect(ATOMIC_WEIGHTS['H']).toBeCloseTo(1.008, 2);
    expect(ATOMIC_WEIGHTS['O']).toBeCloseTo(15.999, 2);
    expect(ATOMIC_WEIGHTS['Og']).toBeGreaterThan(290);
  });

  it('разбирает формулы, скобки, гидраты и считает молярную массу', () => {
    const water = parseFormula('H2O');
    expect(water.atoms).toEqual({ H: 2, O: 1 });
    expect(water.totalAtoms).toBe(3);
    expect(water.molarMass).toBeCloseTo(18.015, 2);

    const gypsum = parseFormula('CuSO4·5H2O');
    expect(gypsum.atoms).toEqual({ Cu: 1, S: 1, O: 9, H: 10 });

    const glucose = parseFormula('C6H12O6');
    expect(glucose.molarMass).toBeCloseTo(180.156, 1);

    const lime = parseFormula('Ca(OH)2');
    expect(lime.atoms).toEqual({ Ca: 1, O: 2, H: 2 });

    const ferric = parseFormula('Fe2(SO4)3');
    expect(ferric.atoms).toEqual({ Fe: 2, S: 3, O: 12 });

    const nested = parseFormula('K4[Fe(CN)6]');
    expect(nested.atoms).toEqual({ K: 4, Fe: 1, C: 6, N: 6 });

    expect(parseFormula('2H2O').atoms).toEqual({ H: 4, O: 2 });
    expect(tryParseFormula('H2O')).not.toBeNull();
    expect(tryParseFormula('Xx2')).toBeNull();
  });

  it('отклоняет пустые/битые формулы с кодом ошибки', () => {
    for (const bad of ['', '   ', 'H2O)', '(H2O', '2', 'C0', 'Xx2', 'H2O·']) {
      let err: unknown;
      try {
        parseFormula(bad);
      } catch (e) {
        err = e;
      }
      expect(err, bad).toBeInstanceOf(FormulaError);
      expect(['empty', 'syntax', 'unknown-element']).toContain((err as FormulaError).code);
    }
  });

  it('оформляет формулу и цвета по схемам', () => {
    expect(prettyFormula('H2O')).toBe('H₂O');
    expect(prettyFormula('Fe2(SO4)3')).toBe('Fe₂(SO₄)₃');
    for (const el of ['H', 'O', 'C', 'Na', 'Cl', 'Fe', 'Au', 'Xx']) {
      for (const scheme of CHEM_COLOR_SCHEMES) {
        expect(elementColor(el, scheme)).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });
});

describe('chem/molecules', () => {
  it('в каталоге уникальные id и непустые описания', () => {
    const ids = MOLECULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SUBSTANCES.length).toBeGreaterThanOrEqual(40);
    for (const m of MOLECULES) {
      expect(m.atoms.length, m.id).toBeGreaterThan(0);
      expect(m.nameRu.length, m.id).toBeGreaterThan(0);
      expect(m.nameEn.length, m.id).toBeGreaterThan(0);
      expect(m.descriptionRu.length, m.id).toBeGreaterThan(0);
      expect(m.descriptionEn.length, m.id).toBeGreaterThan(0);
      expect(findMolecule(m.id)).toBe(m);
    }
    expect(findMolecule('nope')).toBeUndefined();
  });

  it('число атомов совпадает с формулой (кроме кластеров-кристаллов)', () => {
    for (const m of SUBSTANCES) {
      if (m.crystal) {
        const parsed = parseFormula(m.formula);
        for (const a of m.atoms) expect(parsed.atoms[a.el], `${m.id}:${a.el}`).toBeGreaterThan(0);
        continue;
      }
      const parsed = parseFormula(m.formula);
      const count: Record<string, number> = {};
      for (const a of m.atoms) count[a.el] = (count[a.el] ?? 0) + 1;
      expect(count, m.id).toEqual(parsed.atoms);
    }
  });

  it('координаты конечны, связи корректны и модели связны', () => {
    for (const m of MOLECULES) {
      for (const [i, a] of m.atoms.entries()) {
        expect(Number.isFinite(a.x), `${m.id}[${i}]`).toBe(true);
        expect(Number.isFinite(a.y), `${m.id}[${i}]`).toBe(true);
        expect(Number.isFinite(a.z), `${m.id}[${i}]`).toBe(true);
      }
      const seen = new Set<string>();
      for (const b of m.bonds) {
        expect(b.a, m.id).toBeGreaterThanOrEqual(0);
        expect(b.b, m.id).toBeGreaterThanOrEqual(0);
        expect(b.a, m.id).toBeLessThan(m.atoms.length);
        expect(b.b, m.id).toBeLessThan(m.atoms.length);
        expect(b.a, m.id).not.toBe(b.b);
        expect([1, 2, 3]).toContain(b.order);
        const key = b.a < b.b ? `${b.a}-${b.b}` : `${b.b}-${b.a}`;
        expect(seen.has(key), `${m.id}: dup bond ${key}`).toBe(false);
        seen.add(key);
      }
      // Графит — три слоя без ковалентных связей между ними (силы Ван-дер-Ваальса)
      const comps = componentCount(m.atoms, m.bonds);
      expect(comps, `${m.id}: components`).toBe(m.id === 'graphite' ? 3 : 1);
    }
  });

  it('валентности не превышены (H и октет для неметаллов)', () => {
    const violations: string[] = [];
    for (const m of SUBSTANCES) {
      if (m.crystal) continue;
      const sums = bondSum(m.atoms, m.bonds);
      m.atoms.forEach((a, i) => {
        const max = VALENCE[a.el];
        if (max && (sums[i] as number) > max)
          violations.push(`${m.id}: ${a.el}[${i}] = ${sums[i]} > ${max}`);
        if (a.el === 'H' && sums[i] !== 1) violations.push(`${m.id}: H[${i}] = ${sums[i]}`);
      });
    }
    expect(violations).toEqual([]);
  });

  it('кристаллы строятся, связны и согласованы с формулой', () => {
    for (const kind of ['NaCl', 'KCl', 'Cu', 'Al', 'Au', 'Fe', 'diamond', 'graphite', 'quartz']) {
      const m = crystalModel(kind);
      expect(m, kind).not.toBeNull();
      expect((m as { atoms: unknown[] }).atoms.length).toBeGreaterThan(1);
      const comps = componentCount(
        (m as { atoms: { el: string }[] }).atoms,
        (m as { bonds: { a: number; b: number }[] }).bonds,
      );
      expect(comps, kind).toBe(kind === 'graphite' ? 3 : 1);
    }
    expect(crystalModel('unknown')).toBeNull();
    const quartz = findMolecule('quartz');
    expect(quartz?.formula).toBe('SiO2');
    expect(quartz?.atoms.filter((a) => a.el === 'Si')).toHaveLength(5);
    expect(quartz?.atoms.filter((a) => a.el === 'O')).toHaveLength(10);
    expect(findMolecule('salt')?.formula).toBe('NaCl');
    expect(findMolecule('metal_kcl')?.formula).toBe('KCl');
    expect(findMolecule('metal_cu')?.formula).toBe('Cu');
  });

  it('находит вещество по формуле и строит модель', () => {
    expect(findMoleculeByFormula('C2H6O')?.id).toBe('ethanol');
    expect(findMoleculeByFormula('H2O')?.id).toBe('water');
    expect(findMoleculeByFormula('C8H10N4O2')?.id).toBe('caffeine');
    expect(findMoleculeByFormula('C6H12O6')?.id).toBe('glucose');
    expect(findMoleculeByFormula('C3H6O3')?.id).toBe('lactic_acid');
    expect(findMoleculeByFormula('C3H8O3')?.id).toBe('glycerol');
    expect(findMoleculeByFormula('NaHCO3')?.id).toBe('sodium_bicarbonate');
    expect(findMoleculeByFormula('C99H200')).toBeUndefined();
  });

  it('resolveSubstance обрабатывает каталог, custom-формулу и ошибки', () => {
    const water = resolveSubstance('water');
    expect(water.error).toBeNull();
    expect(water.formula).toBe('H2O');
    expect(water.atoms).toHaveLength(3);
    expect(water.approximate).toBe(false);

    const fallback = resolveSubstance('does-not-exist');
    expect(fallback.entry?.id).toBe('water');

    const knownCustom = resolveSubstance('custom', 'C6H12O6');
    expect(knownCustom.error).toBeNull();
    expect(knownCustom.approximate).toBe(false);
    expect(knownCustom.entry?.id).toBe('glucose');

    const unknownCustom = resolveSubstance('custom', 'C7H16');
    expect(unknownCustom.error).toBeNull();
    expect(unknownCustom.approximate).toBe(true);
    expect(unknownCustom.parsed?.molarMass).toBeCloseTo(100.2, 1);
    expect(unknownCustom.atoms.filter((a) => a.el === 'C')).toHaveLength(7);
    expect(unknownCustom.atoms.filter((a) => a.el === 'H')).toHaveLength(16);

    const empty = resolveSubstance('custom', '');
    expect(empty.error).toBe('empty');
    expect(empty.atoms).toEqual([]);

    const badEl = resolveSubstance('custom', 'Xx2O');
    expect(badEl.error).toBe('unknown-element');
    expect(badEl.errorToken).toBe('Xx');
    expect(badEl.atoms).toEqual([]);

    const badSyntax = resolveSubstance('custom', 'C(OH2');
    expect(badSyntax.error).toBe('syntax');
  });

  it('автомодель сохраняет точное количество H и корректные связи', () => {
    for (const f of ['C7H16', 'C4H10O', 'H2SO4', 'C2H4O2', 'S8', 'C6H6O', 'NaCl']) {
      const parsed = parseFormula(f);
      const built = buildGenericMolecule(parsed);
      const count: Record<string, number> = {};
      for (const a of built.atoms) count[a.el] = (count[a.el] ?? 0) + 1;
      expect(count, f).toEqual(parsed.atoms);
      for (const b of built.bonds) {
        expect(b.a).toBeGreaterThanOrEqual(0);
        expect(b.b).toBeLessThan(built.atoms.length);
        expect(b.a).not.toBe(b.b);
      }
      const bounds = modelBounds(built.atoms);
      expect(Number.isFinite(bounds.radius)).toBe(true);
      expect(bounds.radius).toBeGreaterThan(0);
    }
    const formula = parseFormula('C7H16');
    expect(formula.molarMass).toBeCloseTo(100.205, 2);
  });

  it('formulaModel возвращает каталог или автомодель и null для мусора', () => {
    expect(formulaModel('H2O')?.catalog?.id).toBe('water');
    expect(formulaModel('C7H16')?.catalog).toBeNull();
    expect(formulaModel('C7H16')?.atoms.length).toBeGreaterThan(0);
    expect(formulaModel('???')).toBeNull();
    expect(modelBounds([])).toMatchObject({ cx: 0, cy: 0, cz: 0, radius: 1 });
  });
});

describe('chem/reactions', () => {
  it('каталог согласован: уникальные id, все формулы парсятся', () => {
    const ids = REACTIONS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(REACTIONS.length).toBeGreaterThanOrEqual(14);
    for (const r of REACTIONS) {
      expect(r.left.length, r.id).toBeGreaterThan(0);
      expect(r.right.length, r.id).toBeGreaterThan(0);
      expect(REACTION_TYPES).toContain(r.type);
      expect(findReaction(r.id)).toBe(r);
      for (const s of [...r.left, ...r.right]) {
        expect(s.coefficient, `${r.id}:${s.formula}`).toBeGreaterThan(0);
        expect(() => parseFormula(s.formula), `${r.id}:${s.formula}`).not.toThrow();
        expect(s.nameRu.length).toBeGreaterThan(0);
        expect(s.nameEn.length).toBeGreaterThan(0);
      }
    }
    expect(findReaction('nope')).toBe(REACTIONS[0]);
  });

  it('все реакции сбалансированы по атомам', () => {
    for (const r of REACTIONS) {
      expect(isReactionBalanced(r), r.id).toBe(true);
      const { left, right } = reactionAtomCounts(r);
      expect(left, r.id).toEqual(right);
    }
  });

  it('ΔH и обратимость заданы корректно', () => {
    for (const r of REACTIONS) {
      if (r.deltaH !== null) expect(Number.isFinite(r.deltaH), r.id).toBe(true);
      expect(typeof r.reversible).toBe('boolean');
      if (r.reversible) expect(r.reversible).toBe(true);
    }
    const combustion = findReaction('methane_combustion');
    expect(combustion.deltaH).toBeLessThan(0);
    expect(isReactionBalanced(combustion)).toBe(true);
    expect(findReaction('haber').reversible).toBe(true);
    expect(findReaction('water_electrolysis').deltaH).toBeGreaterThan(0);
  });

  it('пользовательское уравнение автоматически балансируется и сохраняет состояния', () => {
    const water = balanceReactionEquation('H2 + O2 -> H2O(l)');
    expect(water.ok).toBe(true);
    if (!water.ok) return;
    expect(water.equation).toBe('2 H2(g) + O2(g) → 2 H2O(l)');
    expect(isReactionBalanced(water.reaction)).toBe(true);
    expect(water.reaction.deltaH).toBeNull();

    const rust = balanceReactionEquation('Fe + O2 -> Fe2O3');
    expect(rust.ok).toBe(true);
    if (!rust.ok) return;
    expect(rust.equation).toBe('4 Fe(g) + 3 O2(g) → 2 Fe2O3(g)');
    expect(isReactionBalanced(rust.reaction)).toBe(true);

    const reversible = balanceReactionEquation('Ca(OH)2 + HCl ⇌ CaCl2 + H2O');
    expect(reversible.ok).toBe(true);
    if (!reversible.ok) return;
    expect(reversible.reaction.reversible).toBe(true);
    expect(reversible.equation).toBe('Ca(OH)2(g) + 2 HCl(g) ⇌ CaCl2(g) + 2 H2O(g)');
  });

  it('rejects invalid and ambiguous user equations instead of guessing', () => {
    expect(balanceReactionEquation('H2 + O2').ok).toBe(false);
    expect(balanceReactionEquation('H2 + O2 -> ???')).toEqual({
      ok: false,
      error: 'formula',
    });
    expect(balanceReactionEquation('H2 + O2 -> H2O + H2O')).toEqual({
      ok: false,
      error: 'ambiguous',
    });
    expect(balanceReactionEquation('H2 + O2 -> CO')).toEqual({
      ok: false,
      error: 'unbalanceable',
    });
  });

  it('rejects custom species that are too large for a molecule model', () => {
    expect(balanceReactionEquation('H100000 -> H100000')).toEqual({
      ok: false,
      error: 'formula',
    });

    const overflowingFormula = `${'('.repeat(60)}H${')100000'.repeat(60)}`;
    expect(balanceReactionEquation(`${overflowingFormula} -> H`)).toEqual({
      ok: false,
      error: 'formula',
    });
  });
});

describe('chem/particles', () => {
  it('Стандартная модель: 30 фундаментальных частиц с античастицами + 17 адронов', () => {
    expect(FUNDAMENTAL_PARTICLES).toHaveLength(30);
    expect(PARTICLES).toHaveLength(47);
    const ids = PARTICLES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const counts: Record<ParticleGroup, number> = { quark: 0, lepton: 0, boson: 0, composite: 0 };
    for (const p of PARTICLES) {
      counts[p.group]++;
      expect(p.nameRu.length).toBeGreaterThan(0);
      expect(p.nameEn.length).toBeGreaterThan(0);
      expect(p.descriptionRu.length).toBeGreaterThan(0);
      expect(p.descriptionEn.length).toBeGreaterThan(0);
      expect(Number.isFinite(p.charge)).toBe(true);
      expect(Number.isFinite(p.massMeV)).toBe(true);
      expect(p.massMeV).toBeGreaterThanOrEqual(0);
      expect(p.symbol.length).toBeGreaterThan(0);
    }
    expect(counts.quark).toBe(12);
    expect(counts.lepton).toBe(12);
    expect(counts.boson).toBe(6);
    expect(counts.composite).toBe(17);
    expect(findParticle('p')?.symbol).toBe('p');
    expect(findParticle('missing')).toBeUndefined();
    expect(findParticle('e_minus')?.charge).toBe(-1);
    expect(findParticle('e_plus')?.antiparticle).toBe(true);
    expect(findParticle('gamma')?.massMeV).toBe(0);
  });

  it('каждая античастица ссылается на существующий партнёр', () => {
    for (const p of PARTICLES) {
      if (p.antiparticle) {
        expect(p.antiparticleOf, p.id).toBeTruthy();
        const partner = findParticle(p.antiparticleOf as string);
        expect(partner, p.id).toBeDefined();
        expect(partner?.charge, p.id).toBeCloseTo(-p.charge, 9);
        expect(partner?.massMeV, p.id).toBeCloseTo(p.massMeV, 9);
        expect(partner?.baryon, p.id).toBeCloseTo(-p.baryon, 9);
        expect(partner?.lepton, p.id).toBeCloseTo(-p.lepton, 9);
      }
    }
  });

  it('заряды, барионные числа и состав адронов согласованы', () => {
    for (const p of PARTICLES) {
      if (!p.composition) continue;
      let q = 0;
      let baryon = 0;
      let atoms = 0;
      for (const c of p.composition) {
        const sub = findParticle(c.id);
        expect(sub, `${p.id}:${c.id}`).toBeDefined();
        expect(sub?.group, `${p.id}:${c.id}`).toBe('quark');
        q += (sub?.charge ?? 0) * c.count;
        baryon += (sub?.baryon ?? 0) * c.count;
        atoms += c.count;
      }
      expect(q, `${p.id} charge`).toBeCloseTo(p.charge, 9);
      expect(baryon, `${p.id} baryon`).toBeCloseTo(p.baryon, 9);
      if (p.kind === 'meson') {
        expect(atoms, p.id).toBe(2);
        expect(p.baryon, p.id).toBe(0);
      } else {
        expect(atoms, p.id).toBe(3);
        expect(Math.abs(p.baryon), p.id).toBe(1);
      }
      expect([0, 0.5, 1]).toContain(p.spin);
      if (p.kind === 'baryon') expect(p.spin, p.id).toBe(0.5);
    }
  });

  it('ссылки и распады валидны, все силы представлены', () => {
    const forces = new Set<ForceKind>();
    for (const l of PARTICLE_LINKS) {
      expect(findParticle(l.from), l.id).toBeDefined();
      expect(findParticle(l.to), l.id).toBeDefined();
      expect(l.from, l.id).not.toBe(l.to);
      expect(l.force, l.id).toBeTruthy();
      forces.add(l.force as ForceKind);
      expect(['interaction', 'composition', 'decay']).toContain(l.relation);
    }
    expect([...forces].sort()).toEqual([...CHEM_FORCES].sort());
    expect(new Set(PARTICLE_LINKS.map((l) => l.id)).size).toBe(PARTICLE_LINKS.length);
    for (const d of PARTICLE_DECAYS) {
      expect(findParticle(d.from), d.from).toBeDefined();
      expect(d.to.length).toBeGreaterThan(0);
      for (const t of d.to) expect(findParticle(t), `${d.from}->${t}`).toBeDefined();
      expect(CHEM_FORCES).toContain(d.force);
    }
  });

  it('фильтрация по семействам и античастицам', () => {
    const all = filterParticles('all', true);
    expect(all).toHaveLength(PARTICLES.length);
    const noAnti = filterParticles('all', false);
    expect(noAnti.every((p) => !p.antiparticle)).toBe(true);
    expect(noAnti.length).toBeLessThan(all.length);
    expect(filterParticles('quark', true).every((p) => p.group === 'quark')).toBe(true);
    expect(
      filterParticles('composite', false).every((p) => p.group === 'composite' && !p.antiparticle),
    ).toBe(true);
    expect(filterParticles('boson', false).map((p) => p.id)).toContain('gamma');
    const vis = new Set(noAnti.map((p) => p.id));
    const links = visibleParticleLinks(vis, ['strong']);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every((l) => l.force === 'strong' && vis.has(l.from) && vis.has(l.to))).toBe(true);
    expect(visibleParticleLinks(vis, [])).toHaveLength(0);
  });

  it('связи частицы: взаимодействия, состав, распады', () => {
    const p = particleConnections('p');
    expect(p.constituents.map((c) => c.id).sort()).toEqual(['d', 'u']);
    expect(p.interactions.some((i) => i.other === 'gamma' && i.force === 'electromagnetic')).toBe(
      true,
    );
    expect(p.interactions.some((i) => i.other === 'n' && i.force === 'strong')).toBe(true);
    const electron = particleConnections('e_minus');
    expect(electron.interactions.some((i) => i.other === 'W_minus' && i.force === 'weak')).toBe(
      true,
    );
    expect(electron.interactions.some((i) => i.other === 'Z' && i.force === 'weak')).toBe(true);
    expect(electron.interactions.some((i) => i.other === 'higgs' && i.force === 'higgs')).toBe(
      true,
    );
    const n = particleConnections('n');
    expect(n.decays.some((d) => d.to.includes('p') && d.to.includes('e_minus'))).toBe(true);
    const intoP = particleConnections('p');
    expect(intoP.incomingDecays.some((d) => d.from === 'n' && d.to.includes('p'))).toBe(true);
    expect(intoP.incomingDecays.some((d) => d.from === 'lambda' && d.to.includes('p'))).toBe(true);
    const pi = particleConnections('pi_plus');
    expect(pi.constituents.map((c) => c.id).sort()).toEqual(['dbar', 'u']);
  });

  it('форматирование заряда, массы и спина', () => {
    expect(formatCharge(0)).toBe('0');
    expect(formatCharge(2 / 3)).toBe('+2/3');
    expect(formatCharge(-1 / 3)).toBe('−1/3');
    expect(formatCharge(-1)).toBe('−1');
    expect(formatCharge(1)).toBe('+1');
    expect(formatSpin(0.5)).toBe('1/2');
    expect(formatSpin(0)).toBe('0');
    expect(formatSpin(1)).toBe('1');
    expect(formatParticleMass(findParticle('e_minus') as never, 'ru')).toContain('МэВ');
    expect(formatParticleMass(findParticle('higgs') as never, 'en')).toContain('GeV');
    expect(formatParticleMass(findParticle('gamma') as never, 'ru')).toContain('0');
    expect(formatParticleMass(findParticle('nu_e') as never, 'ru')).toBe('< 0,8 эВ');
    expect(formatParticleMass(findParticle('nu_e') as never, 'en')).toBe('< 0.8 eV');
  });

  it('раскладки 2D/3D конечны и не перекрываются при одиночной группе', () => {
    for (const group of PARTICLE_GROUPS) {
      const list = filterParticles(group, true);
      const l2 = layoutParticles2d(list);
      const l3 = layoutParticles3d(list);
      expect(l2.size).toBe(list.length);
      expect(l3.size).toBe(list.length);
      const coords2: string[] = [];
      for (const p of list) {
        const pos = l2.get(p.id);
        expect(pos).toBeDefined();
        expect(Number.isFinite(pos?.x)).toBe(true);
        expect(Number.isFinite(pos?.y)).toBe(true);
        expect(pos?.x).toBeGreaterThan(0);
        expect(pos?.x).toBeLessThan(1000);
        expect(pos?.y).toBeGreaterThan(0);
        expect(pos?.y).toBeLessThan(712);
        coords2.push(`${Math.round(pos?.x ?? 0)}:${Math.round(pos?.y ?? 0)}`);
        const pos3 = l3.get(p.id) as [number, number, number];
        for (const v of pos3) expect(Number.isFinite(v)).toBe(true);
      }
      if (group !== 'all') expect(new Set(coords2).size, group).toBe(list.length);
    }
  });
});

describe('chem/types', () => {
  it('normalizeChemConfig устойчив к мусору и клэмпит диапазоны', () => {
    expect(normalizeChemConfig(null)).toEqual(DEFAULT_CHEM_CONFIG);
    expect(normalizeChemConfig('bad')).toEqual(DEFAULT_CHEM_CONFIG);
    expect(normalizeChemConfig({})).toEqual(DEFAULT_CHEM_CONFIG);

    const cfg = normalizeChemConfig({
      mode: '3d',
      scene: 'reaction',
      substanceId: '  ethanol  ',
      customFormula: '  C6H12O6  ',
      reactionId: 'haber',
      particleGroup: 'quark',
      showAntiparticles: false,
      activeForces: ['weak', 'bogus', 'strong', 'weak'],
      showLabels: false,
      showBonds: false,
      showCharges: false,
      showLegend: false,
      colorScheme: 'pastel',
      atomScale: 99,
      autoRotate: true,
      selectedId: 'x'.repeat(200),
    });
    expect(cfg.mode).toBe('3d');
    expect(cfg.scene).toBe('reaction');
    expect(cfg.substanceId).toBe('ethanol');
    expect(cfg.customFormula).toBe('C6H12O6');
    expect(cfg.reactionId).toBe('haber');
    expect(cfg.particleGroup).toBe('quark');
    expect(cfg.showAntiparticles).toBe(false);
    expect(cfg.activeForces).toEqual(['strong', 'weak']);
    expect(cfg.colorScheme).toBe('pastel');
    expect(cfg.atomScale).toBe(2);
    expect(cfg.selectedId).toHaveLength(120);

    expect(
      normalizeChemConfig({ mode: 'x', scene: 'y', atomScale: -5, activeForces: 'nope' }),
    ).toMatchObject({
      mode: '2d',
      scene: 'substance',
      atomScale: 0.5,
      activeForces: ['strong', 'electromagnetic', 'weak', 'higgs'],
    });
    expect(normalizeChemConfig({ activeForces: [] }).activeForces).toEqual([]);
    expect(normalizeChemConfig({ atomScale: 1.234 }).atomScale).toBe(1.25);
    expect(normalizeChemConfig({ substanceId: '   ' }).substanceId).toBe('water');
    expect(normalizeChemConfig({ customFormula: 'x'.repeat(100) }).customFormula).toHaveLength(64);
    expect(
      normalizeChemConfig({
        scene: 'reaction',
        reactionId: 'custom',
        customReaction: '  2 H2 + O2 -> 2 H2O  ',
      }),
    ).toMatchObject({
      reactionId: 'custom',
      customReaction: '2 H2 + O2 -> 2 H2O',
    });
    expect(normalizeChemConfig({ customReaction: 'x'.repeat(600) }).customReaction).toHaveLength(
      512,
    );
  });

  it('константы режимов и chemSummary', () => {
    expect(CHEM_SCENES).toEqual(['substance', 'reaction', 'particles']);
    expect(CHEM_MODES).toEqual(['2d', '3d']);
    expect(PARTICLE_GROUPS).toEqual(['all', 'quark', 'lepton', 'boson', 'composite']);
    expect(chemSummary(DEFAULT_CHEM_CONFIG)).toBe('substance/water');
    expect(
      chemSummary({
        ...DEFAULT_CHEM_CONFIG,
        scene: 'substance',
        substanceId: 'custom',
        customFormula: 'H2O',
      }),
    ).toBe('substance/H2O');
    expect(
      chemSummary({
        ...DEFAULT_CHEM_CONFIG,
        scene: 'substance',
        substanceId: 'custom',
        customFormula: '',
      }),
    ).toBe('substance/?');
    expect(chemSummary({ ...DEFAULT_CHEM_CONFIG, scene: 'reaction', reactionId: 'haber' })).toBe(
      'reaction/haber',
    );
    expect(
      chemSummary({
        ...DEFAULT_CHEM_CONFIG,
        scene: 'reaction',
        reactionId: 'custom',
        customReaction: '2 H2(g) + O2(g) → 2 H2O(l)',
      }),
    ).toBe('reaction/custom/2 H2(g) + O2(g) → 2 H2O(l)');
    expect(
      chemSummary({
        ...DEFAULT_CHEM_CONFIG,
        scene: 'particles',
        particleGroup: 'quark',
        showAntiparticles: false,
        activeForces: ['weak', 'strong'],
      }),
    ).toBe('particles/quark/weak,strong');
  });
});
