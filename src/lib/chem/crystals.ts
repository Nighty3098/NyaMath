/**
 * lib/chem/crystals — процедурные кристаллические решётки для 2D/3D-сцен.
 * Небольшие наглядные кластеры (не периодические ячейки): конечные,
 * детерминированные и пригодные для тестов на связность/конечность координат.
 */
import type { BuiltMolecule, MoleculeAtom, MoleculeBond } from './molecules';

type Vec = [number, number, number];
const r3 = (v: number) => Math.round(v * 1000) / 1000;

function cluster(points: Vec[]): BuiltMolecule {
  const atoms: MoleculeAtom[] = points.map(([x, y, z]) => ({
    el: 'C',
    x: r3(x),
    y: r3(y),
    z: r3(z),
  }));
  const bonds: MoleculeBond[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i] as Vec;
      const b = points[j] as Vec;
      const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (d < 0.62) bonds.push({ a: i, b: j, order: 1 });
    }
  }
  return { atoms, bonds };
}

/** Каменная соль: чередование Na⁺/Cl⁻ в кубической решётке. */
function rockSalt(symbolA = 'Na', symbolB = 'Cl', n = 1): BuiltMolecule {
  const atoms: MoleculeAtom[] = [];
  const index = new Map<string, number>();
  const key = (i: number, j: number, k: number) => `${i},${j},${k}`;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      for (let k = -n; k <= n; k++) {
        const odd = (((i + j + k) % 2) + 2) % 2 === 1;
        index.set(key(i, j, k), atoms.length);
        atoms.push({
          el: odd ? symbolB : symbolA,
          x: r3(i * 1.3),
          y: r3(j * 1.3),
          z: r3(k * 1.3),
          charge: odd ? -1 : 1,
        });
      }
    }
  }
  const bonds: MoleculeBond[] = [];
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      for (let k = -n; k <= n; k++) {
        const a = index.get(key(i, j, k));
        if (a === undefined) continue;
        for (const [di, dj, dk] of [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ] as const) {
          const b = index.get(key(i + di, j + dj, k + dk));
          if (b !== undefined) bonds.push({ a, b, order: 1 });
        }
      }
    }
  }
  return { atoms, bonds };
}

/** ГЦК-металл (Cu, Al, Au): 3×3×3 примитивных ячеек (углы + центры граней). */
function fccMetal(symbol: string): BuiltMolecule {
  const step = 1.3;
  const a1: Vec = [0, 0.5, 0.5];
  const a2: Vec = [0.5, 0, 0.5];
  const a3: Vec = [0.5, 0.5, 0];
  const seen = new Set<string>();
  const pts: Vec[] = [];
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (let k = -1; k <= 1; k++) {
        const x = (i * a1[0] + j * a2[0] + k * a3[0]) * step;
        const y = (i * a1[1] + j * a2[1] + k * a3[1]) * step;
        const z = (i * a1[2] + j * a2[2] + k * a3[2]) * step;
        const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
        if (!seen.has(key)) {
          seen.add(key);
          pts.push([x, y, z]);
        }
      }
    }
  }
  const atoms: MoleculeAtom[] = pts.map(([x, y, z]) => ({
    el: symbol,
    x: r3(x),
    y: r3(y),
    z: r3(z),
  }));
  const bonds: MoleculeBond[] = [];
  const nn = Math.SQRT1_2 * step * 1.06; // ближайшие соседи ~0,707·step
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i] as Vec;
      const b = pts[j] as Vec;
      if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < nn) {
        bonds.push({ a: i, b: j, order: 1 });
      }
    }
  }
  return { atoms, bonds };
}

/** ОЦК-железо: углы и центры ячеек 2×2×2. */
function bccIron(): BuiltMolecule {
  const pts: Vec[] = [];
  for (let i = 0; i <= 2; i++)
    for (let j = 0; j <= 2; j++) for (let k = 0; k <= 2; k++) pts.push([i - 1, j - 1, k - 1]);
  const body: Vec[] = [];
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) body.push([i - 0.5, j - 0.5, k - 0.5]);
  const all = [...pts, ...body];
  const atoms: MoleculeAtom[] = all.map(([x, y, z]) => ({
    el: 'Fe',
    x: r3(x),
    y: r3(y),
    z: r3(z),
  }));
  const bonds: MoleculeBond[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i] as Vec;
      const b = all[j] as Vec;
      if (Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - Math.sqrt(3) / 2) < 0.06) {
        bonds.push({ a: i, b: j, order: 1 });
      }
    }
  }
  return { atoms, bonds };
}

/** Алмаз: фрагмент кубической алмазной решётки (sp³-каркас). */
function diamond(): BuiltMolecule {
  const basis: Vec[] = [
    [0, 0, 0],
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
    [0.5, 0.5, 0],
    [0.25, 0.25, 0.25],
    [0.25, 0.75, 0.75],
    [0.75, 0.25, 0.75],
    [0.75, 0.75, 0.25],
  ];
  const seen = new Set<string>();
  const pts: Vec[] = [];
  for (let i = -2; i <= 1; i++) {
    for (let j = -2; j <= 1; j++) {
      for (let k = -2; k <= 1; k++) {
        for (const b of basis) {
          const x = i + b[0] + 0.125;
          const y = j + b[1] + 0.125;
          const z = k + b[2] + 0.125;
          if (Math.hypot(x, y, z) > 0.95) continue;
          const key = `${Math.round(x * 8)},${Math.round(y * 8)},${Math.round(z * 8)}`;
          if (!seen.has(key)) {
            seen.add(key);
            pts.push([x, y, z]);
          }
        }
      }
    }
  }
  const m = cluster(pts);
  return { atoms: m.atoms.map((a) => ({ ...a, el: 'C' })), bonds: m.bonds };
}

/** Графит: три слоя гексагональных фрагментов, связи только внутри слоёв. */
function graphite(): BuiltMolecule {
  const atoms: MoleculeAtom[] = [];
  const bonds: MoleculeBond[] = [];
  const r = 0.71;
  for (const z of [-0.75, 0, 0.75]) {
    const base = atoms.length;
    atoms.push({ el: 'C', x: 0, y: 0, z });
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i + (z === 0 ? 0.2 : 0);
      atoms.push({ el: 'C', x: r3(Math.cos(a) * r * 2), y: r3(Math.sin(a) * r * 2), z });
      bonds.push({ a: base, b: base + 1 + i, order: 1 });
      bonds.push({ a: base + 1 + i, b: base + 1 + ((i + 1) % 6), order: 1 });
    }
  }
  return { atoms, bonds };
}

/** Кварц: винтовая цепочка SiO₄-тетраэдров с мостиковыми атомами кислорода. */
function quartz(): BuiltMolecule {
  const atoms: MoleculeAtom[] = [];
  const bonds: MoleculeBond[] = [];
  const siCount = 5;
  const si: number[] = [];
  for (let i = 0; i < siCount; i++) {
    const t = i * 1.25;
    si.push(atoms.length);
    atoms.push({
      el: 'Si',
      x: r3(Math.cos(t) * 0.9),
      y: r3(i * 1.15 - 2.3),
      z: r3(Math.sin(t) * 0.9),
    });
  }
  const addO = (x: number, y: number, z: number, links: number[]): void => {
    const idx = atoms.length;
    atoms.push({ el: 'O', x: r3(x), y: r3(y), z: r3(z) });
    for (const s of links) bonds.push({ a: idx, b: s, order: 1 });
  };
  // мостиковые O между соседними Si по цепочке
  for (let i = 0; i < siCount - 1; i++) {
    const a = atoms[si[i] as number] as MoleculeAtom;
    const b = atoms[si[i + 1] as number] as MoleculeAtom;
    addO((a.x + b.x) / 2 + 0.55 * (i % 2 ? 1 : -1), (a.y + b.y) / 2, (a.z + b.z) / 2, [
      si[i] as number,
      si[i + 1] as number,
    ]);
  }
  // дополнительные мостиковые O замыкают каркас до стехиометрии SiO₂ (10 O на 5 Si)
  const extraPairs: Array<[number, number]> = [
    [0, 2],
    [1, 3],
    [2, 4],
    [0, 3],
    [1, 4],
    [0, 4],
  ];
  extraPairs.forEach(([ia, ib], k) => {
    const a = atoms[si[ia] as number] as MoleculeAtom;
    const b = atoms[si[ib] as number] as MoleculeAtom;
    const sx = k % 2 ? 0.6 : -0.6;
    const sz = k % 3 === 0 ? 0.75 : k % 3 === 1 ? -0.55 : 0.3;
    addO((a.x + b.x) / 2 + sx, (a.y + b.y) / 2, (a.z + b.z) / 2 + sz, [
      si[ia] as number,
      si[ib] as number,
    ]);
  });
  return { atoms, bonds };
}

/** Модель решётки по id; null — не кристалл. */
export function crystalModel(kind: string): BuiltMolecule | null {
  switch (kind) {
    case 'NaCl':
      return rockSalt('Na', 'Cl', 1);
    case 'KCl':
      return rockSalt('K', 'Cl', 1);
    case 'Cu':
      return fccMetal('Cu');
    case 'Al':
      return fccMetal('Al');
    case 'Au':
      return fccMetal('Au');
    case 'Fe':
      return bccIron();
    case 'diamond':
      return diamond();
    case 'graphite':
      return graphite();
    case 'quartz':
      return quartz();
    default:
      return null;
  }
}
