/**
 * Chem3dScene — Three.js-сцены химико-физического визуализатора.
 * Грузится лениво (отдельный чанк с three.js) только при выборе режима 3D.
 *
 * Вещества/кристаллы: объёмные шары атомов, двухцветные связи (кратные —
 * параллельными цилиндрами), подписи/заряды спрайтами, OrbitControls.
 * Реакции: модели реагентов слева, продуктов справа, 3D-стрелка (двойная для
 * обратимых), подписи коэффициентов/формул/названий, выбор карточки кликом.
 * Частицы: объёмный граф Стандартной модели с рёбрами-взаимодействиями,
 * составом и распадами; фильтры и античастицы учитываются из ChemConfig.
 */
import { memo, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useCanvasStore } from '../store/canvasStore';
import { plotPalettes } from '../theme';
import { t, type StrKey } from '../i18n';
import {
  contrastText,
  elementColor,
  elementRadius,
  parseFormula,
  prettyFormula,
} from '../lib/chem/elements';
import {
  formulaModel,
  modelBounds,
  type MoleculeAtom,
  type MoleculeBond,
  type ResolvedSubstance,
} from '../lib/chem/molecules';
import type { ReactionEntry, ReactionSpecies, ReactionType } from '../lib/chem/reactions';
import {
  filterParticles,
  formatCharge,
  layoutParticles3d,
  visibleParticleLinks,
  type ForceKind,
  type ParticleGroup,
} from '../lib/chem/particles';
import type { ChemColorScheme, ChemConfig } from '../lib/chem/types';

interface Props {
  cfg: ChemConfig;
  sub: ResolvedSubstance;
  reaction: ReactionEntry;
  onSelect: (id: string) => void;
}

const FOV = 42;

const FORCE_HEX: Record<ForceKind, number> = {
  strong: 0xff6b6b,
  electromagnetic: 0xffd43b,
  weak: 0x4dabf7,
  higgs: 0xc77dff,
};
const FORCE_CSS: Record<ForceKind, string> = {
  strong: '#ff6b6b',
  electromagnetic: '#ffd43b',
  weak: '#4dabf7',
  higgs: '#c77dff',
};
const FORCE_KEY: Record<ForceKind, StrKey> = {
  strong: 'chem.force.strong',
  electromagnetic: 'chem.force.electromagnetic',
  weak: 'chem.force.weak',
  higgs: 'chem.force.higgs',
};
const GROUP_KEY: Record<ParticleGroup, StrKey> = {
  quark: 'chem.group.quark',
  lepton: 'chem.group.lepton',
  boson: 'chem.group.boson',
  composite: 'chem.group.composite',
};
const FORCE_ORDER: readonly ForceKind[] = ['strong', 'electromagnetic', 'weak', 'higgs'];
const GROUP_COLORS: Record<ChemColorScheme, Record<ParticleGroup, string>> = {
  cpk: { quark: '#ff6b6b', lepton: '#4dabf7', boson: '#ffd43b', composite: '#69db7c' },
  pastel: { quark: '#ffb3c1', lepton: '#a5d8ff', boson: '#ffe08a', composite: '#b2f2bb' },
  mono: { quark: '#9aa4b2', lepton: '#c2cad6', boson: '#7e8896', composite: '#aeb7c4' },
};
const REACTION_TYPE_KEY: Record<ReactionType, StrKey> = {
  combustion: 'chem.type.combustion',
  synthesis: 'chem.type.synthesis',
  decomposition: 'chem.type.decomposition',
  exchange: 'chem.type.exchange',
  redox: 'chem.type.redox',
  electrolysis: 'chem.type.electrolysis',
  biological: 'chem.type.biological',
  reversible: 'chem.type.reversible',
  custom: 'chem.type.custom',
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const truncate = (s: string, n: number): string =>
  s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s;

function subErrorMessage(sub: ResolvedSubstance): string {
  if (sub.error === 'unknown-element') {
    return t('chem.err.unknown-element', { el: sub.errorToken ?? '?' });
  }
  if (sub.error === 'empty') return t('chem.err.empty');
  return t('chem.err.syntax');
}

function reactionEquation(r: ReactionEntry): string {
  const side = (list: ReactionSpecies[]) =>
    list
      .map((s) => `${s.coefficient > 1 ? `${s.coefficient} ` : ''}${prettyFormula(s.formula)}`)
      .join(' + ');
  return `${side(r.left)} ${r.reversible ? '⇄' : '→'} ${side(r.right)}`;
}

function deltaHText(v: number | null, lang: 'ru' | 'en'): string {
  if (v === null) return 'ΔH ?';
  const nf = new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 1 });
  const sign = v < 0 ? '−' : v > 0 ? '+' : '';
  return `ΔH = ${sign}${nf.format(Math.abs(v))} ${t('chem.energyUnit')}`;
}

function uniqueElements(formulas: string[]): string[] {
  const out: string[] = [];
  for (const f of formulas) {
    try {
      for (const el of parseFormula(f).order) if (!out.includes(el)) out.push(el);
    } catch {
      /* ignore malformed formula */
    }
  }
  return out;
}

type Disposable = { dispose: () => void };

interface BuildCtx {
  cfg: ChemConfig;
  lang: 'ru' | 'en';
  disposables: Disposable[];
  sphereGeo: THREE.SphereGeometry;
  cylinderGeo: THREE.CylinderGeometry;
  coneGeo: THREE.ConeGeometry;
  accentMat: THREE.MeshBasicMaterial;
  accentHex: number;
  legendCss: string;
  bgCss: string;
  atomMats: Map<string, THREE.MeshStandardMaterial>;
  bondMats: Map<string, THREE.MeshStandardMaterial>;
  pickables: THREE.Mesh[];
}

/* ------------------------------ Спрайты-подписи ------------------------------ */

const LABEL_TEXTURE_SCALE = 2;

interface LabelOpts {
  px?: number;
  weight?: number;
  fill?: string;
  stroke?: string;
  strokeW?: number;
  sub?: string;
  subPx?: number;
  subFill?: string;
  maxChars?: number;
}

function makeLabelSprite(
  text: string,
  opts: LabelOpts,
  disposables: Disposable[],
): { sprite: THREE.Sprite; aspect: number } {
  const px = opts.px ?? 64;
  const weight = opts.weight ?? 700;
  const subPx = opts.subPx ?? Math.round(px * 0.62);
  const padX = Math.round(px * 0.32);
  const padY = Math.round(px * 0.16);
  const maxChars = opts.maxChars ?? 40;
  const main = truncate(text, maxChars);
  const sub = opts.sub ? truncate(opts.sub, maxChars) : '';
  const font = `${weight} ${px}px "Segoe UI", system-ui, -apple-system, sans-serif`;
  const subFont = `600 ${subPx}px "Segoe UI", system-ui, -apple-system, sans-serif`;

  const probe = document.createElement('canvas').getContext('2d');
  let mainW = px * main.length * 0.58;
  let subW = 0;
  if (probe) {
    probe.font = font;
    mainW = probe.measureText(main).width;
    if (sub) {
      probe.font = subFont;
      subW = probe.measureText(sub).width;
    }
  }
  const lineH = Math.round(px * 1.16);
  const subH = sub ? Math.round(subPx * 1.22) : 0;
  const w = Math.max(8, Math.ceil(Math.max(mainW, subW) + padX * 2));
  const h = Math.ceil(lineH + subH + padY * 2);
  const canvas = document.createElement('canvas');
  canvas.width = w * LABEL_TEXTURE_SCALE;
  canvas.height = h * LABEL_TEXTURE_SCALE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(LABEL_TEXTURE_SCALE, 0, 0, LABEL_TEXTURE_SCALE, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const draw = (s: string, f: string, fill: string, y: number, stroke?: string, sw?: number) => {
      ctx.font = f;
      if (stroke && sw) {
        ctx.lineJoin = 'round';
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        ctx.strokeText(s, w / 2, y);
      }
      ctx.fillStyle = fill;
      ctx.fillText(s, w / 2, y);
    };
    draw(main, font, opts.fill ?? '#ffffff', padY + lineH / 2, opts.stroke, opts.strokeW);
    if (sub) {
      draw(
        sub,
        subFont,
        opts.subFill ?? opts.fill ?? '#ffffff',
        padY + lineH + subH / 2,
        opts.stroke,
        (opts.strokeW ?? 0) * 0.7,
      );
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 30;
  disposables.push(texture, mat);
  return { sprite, aspect: w / h };
}

function setSpriteSize(sprite: THREE.Sprite, height: number, aspect: number): void {
  sprite.scale.set(height * aspect, height, 1);
}

function makeChargeBadge(
  text: string,
  disposables: Disposable[],
): { sprite: THREE.Sprite; aspect: number } {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 58px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, size / 2, size / 2 + 3, size * 0.74);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 32;
  disposables.push(texture, mat);
  return { sprite, aspect: 1 };
}

/* ------------------------------ Построение молекул ------------------------------ */

function atomMaterial(ctx: BuildCtx, hex: string): THREE.MeshStandardMaterial {
  const hit = ctx.atomMats.get(hex);
  if (hit) return hit;
  const color = new THREE.Color(hex);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.36,
    metalness: 0.06,
    emissive: color.clone().multiplyScalar(0.1),
  });
  ctx.atomMats.set(hex, mat);
  ctx.disposables.push(mat);
  return mat;
}

function bondMaterial(ctx: BuildCtx, hex: string): THREE.MeshStandardMaterial {
  const hit = ctx.bondMats.get(hex);
  if (hit) return hit;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex),
    roughness: 0.55,
    metalness: 0.08,
  });
  ctx.bondMats.set(hex, mat);
  ctx.disposables.push(mat);
  return mat;
}

function addCylinder(
  parent: THREE.Object3D,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  geometry: THREE.BufferGeometry,
): void {
  const dir = to.clone().sub(from);
  const len = dir.length();
  if (len < 1e-5) return;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.scale.set(radius, len, radius);
  parent.add(mesh);
}

interface MoleculeOpts {
  fitRadius: number;
  pickId: string | ((index: number) => string);
  selectedAtoms?: Set<number>;
  showAtomLabels?: boolean;
}

function buildMolecule(
  atoms: MoleculeAtom[],
  bonds: MoleculeBond[],
  o: MoleculeOpts,
  ctx: BuildCtx,
): THREE.Group {
  const group = new THREE.Group();
  if (!atoms.length) return group;
  const b = modelBounds(atoms);
  const scale = o.fitRadius / Math.max(b.radius, 0.55);
  const { cfg } = ctx;
  const pos = atoms.map(
    (a) => new THREE.Vector3((a.x - b.cx) * scale, (a.y - b.cy) * scale, (a.z - b.cz) * scale),
  );
  const radii = atoms.map((a) =>
    clamp(
      elementRadius(a.el) * scale * 0.45 * cfg.atomScale,
      o.fitRadius * 0.035,
      o.fitRadius * 0.62,
    ),
  );

  atoms.forEach((a, i) => {
    const hex = elementColor(a.el, cfg.colorScheme);
    const mesh = new THREE.Mesh(ctx.sphereGeo, atomMaterial(ctx, hex));
    mesh.position.copy(pos[i] as THREE.Vector3);
    mesh.scale.setScalar(radii[i] as number);
    mesh.userData.id = typeof o.pickId === 'function' ? o.pickId(i) : o.pickId;
    group.add(mesh);
    ctx.pickables.push(mesh);
    if (o.selectedAtoms?.has(i)) {
      const halo = new THREE.Mesh(ctx.sphereGeo, ctx.accentMat);
      halo.position.copy(pos[i] as THREE.Vector3);
      halo.scale.setScalar((radii[i] as number) * 1.3);
      group.add(halo);
    }
  });

  if (cfg.showBonds) {
    for (const bond of bonds) {
      const pa = pos[bond.a];
      const pb = pos[bond.b];
      if (!pa || !pb) continue;
      const dir = pb.clone().sub(pa);
      const len = dir.length();
      if (len < 1e-4) continue;
      const dirN = dir.clone().normalize();
      const ref = Math.abs(dirN.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      const perp = new THREE.Vector3().crossVectors(dirN, ref).normalize();
      const rBond =
        clamp(0.04 * len, o.fitRadius * 0.016, o.fitRadius * 0.052) * (bond.order > 1 ? 0.66 : 1);
      const offs = bond.order === 2 ? [-1.5, 1.5] : bond.order === 3 ? [-2.9, 0, 2.9] : [0];
      const matA = bondMaterial(
        ctx,
        elementColor((atoms[bond.a] as MoleculeAtom).el, cfg.colorScheme),
      );
      const matB = bondMaterial(
        ctx,
        elementColor((atoms[bond.b] as MoleculeAtom).el, cfg.colorScheme),
      );
      for (const k of offs) {
        const off = perp.clone().multiplyScalar(k * rBond);
        const sa = pa.clone().add(off);
        const sb = pb.clone().add(off);
        const mid = sa.clone().add(sb).multiplyScalar(0.5);
        addCylinder(group, sa, mid, rBond, matA, ctx.cylinderGeo);
        addCylinder(group, mid, sb, rBond, matB, ctx.cylinderGeo);
      }
    }
  }

  if (cfg.showLabels && o.showAtomLabels) {
    const limit = 48;
    const idxs: number[] = [];
    if (atoms.length <= limit) {
      for (let i = 0; i < atoms.length; i++) idxs.push(i);
    } else {
      for (let i = 0; i < atoms.length && idxs.length < limit; i++) {
        if ((atoms[i] as MoleculeAtom).el !== 'H') idxs.push(i);
      }
    }
    for (const i of idxs) {
      const a = atoms[i] as MoleculeAtom;
      const hex = elementColor(a.el, cfg.colorScheme);
      const r = radii[i] as number;
      const h = clamp(r * 0.7, o.fitRadius * 0.06, o.fitRadius * 0.2);
      const lbl = makeLabelSprite(
        a.el,
        { px: 64, weight: 700, fill: contrastText(hex) },
        ctx.disposables,
      );
      lbl.sprite.position.copy(pos[i] as THREE.Vector3);
      setSpriteSize(lbl.sprite, h, lbl.aspect);
      group.add(lbl.sprite);
    }
  }

  if (cfg.showCharges) {
    atoms.forEach((a, i) => {
      if (!a.charge) return;
      const r = radii[i] as number;
      const badge = makeChargeBadge(formatCharge(a.charge), ctx.disposables);
      badge.sprite.position
        .copy(pos[i] as THREE.Vector3)
        .add(new THREE.Vector3(r * 0.78, r * 0.78, r * 0.45));
      setSpriteSize(badge.sprite, clamp(r * 0.85, o.fitRadius * 0.085, o.fitRadius * 0.22), 1);
      group.add(badge.sprite);
    });
  }

  return group;
}

/* ------------------------------ Сцены ------------------------------ */

function populateSubstance(
  scene: THREE.Scene,
  ctx: BuildCtx,
  sub: ResolvedSubstance,
): { halfW: number; halfH: number } {
  const fitRadius = 3.15;
  const m = /^a:(\d+)$/.exec(ctx.cfg.selectedId);
  const idx = m ? Number(m[1]) : -1;
  const selected = idx >= 0 && idx < sub.atoms.length ? new Set([idx]) : undefined;
  const group = buildMolecule(
    sub.atoms,
    sub.bonds,
    { fitRadius, pickId: (i) => `a:${i}`, selectedAtoms: selected, showAtomLabels: true },
    ctx,
  );
  scene.add(group);
  return { halfW: fitRadius, halfH: fitRadius };
}

function populateReaction(
  scene: THREE.Scene,
  ctx: BuildCtx,
  reaction: ReactionEntry,
): { halfW: number; halfH: number } {
  const { cfg, lang } = ctx;
  const fitRadius = 1.02;
  const maxSide = Math.max(reaction.left.length, reaction.right.length, 1);
  const spacing = maxSide >= 3 ? 3.04 : 2.9;
  const sides: Array<{ list: ReactionSpecies[]; side: 'L' | 'R'; x: number }> = [
    { list: reaction.left, side: 'L', x: -3.95 },
    { list: reaction.right, side: 'R', x: 3.95 },
  ];

  for (const { list, side, x } of sides) {
    const n = list.length;
    list.forEach((sp, i) => {
      const pickId = `sp:${side}:${i}`;
      const y = ((n - 1) / 2 - i) * spacing;
      const grp = new THREE.Group();
      grp.position.set(x, y, 0);
      const model = formulaModel(sp.formula);
      if (model && model.atoms.length) {
        const inner = buildMolecule(
          model.atoms,
          model.bonds,
          { fitRadius, pickId, showAtomLabels: false },
          ctx,
        );
        grp.add(inner);
      }
      if (cfg.selectedId === pickId) {
        const halo = new THREE.Mesh(ctx.sphereGeo, ctx.accentMat);
        halo.scale.setScalar(fitRadius * 1.38);
        grp.add(halo);
      }
      const name = lang === 'ru' ? sp.nameRu : sp.nameEn;
      const state = t(`chem.state.${sp.state}`);
      const main = `${sp.coefficient > 1 ? `${sp.coefficient} ` : ''}${prettyFormula(sp.formula)}`;
      const subLine = cfg.showLabels ? `${truncate(name, 20)} · ${state}` : undefined;
      const lbl = makeLabelSprite(
        main,
        {
          px: 64,
          weight: 700,
          fill: ctx.legendCss,
          stroke: ctx.bgCss,
          strokeW: 8,
          sub: subLine,
          subPx: 38,
          subFill: ctx.legendCss,
          maxChars: 24,
        },
        ctx.disposables,
      );
      lbl.sprite.center.set(0.5, 1);
      lbl.sprite.position.set(0, -fitRadius - 0.14, 0);
      setSpriteSize(lbl.sprite, subLine ? 0.64 : 0.46, lbl.aspect);
      grp.add(lbl.sprite);
      scene.add(grp);
    });
  }

  // Стрелка реакции (для обратимых — две встречные)
  const arrowMat = new THREE.MeshStandardMaterial({
    color: ctx.accentHex,
    roughness: 0.42,
    metalness: 0.08,
    emissive: new THREE.Color(ctx.accentHex).multiplyScalar(0.22),
  });
  ctx.disposables.push(arrowMat);
  const addArrow = (yOff: number, dir: 1 | -1, thin: boolean) => {
    const tipX = 2.02 * dir;
    const coneLen = thin ? 0.42 : 0.52;
    const coneR = thin ? 0.17 : 0.23;
    const cone = new THREE.Mesh(ctx.coneGeo, arrowMat);
    cone.position.set(tipX - (dir * coneLen) / 2, yOff, 0);
    cone.rotation.z = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    cone.scale.set(coneR, coneLen, coneR);
    scene.add(cone);
    const start = -1.98 * dir;
    const end = tipX - dir * coneLen * 0.95;
    const shaft = new THREE.Mesh(ctx.cylinderGeo, arrowMat);
    shaft.position.set((start + end) / 2, yOff, 0);
    shaft.rotation.z = -Math.PI / 2;
    shaft.scale.set(thin ? 0.055 : 0.075, Math.abs(end - start), thin ? 0.055 : 0.075);
    scene.add(shaft);
  };
  if (reaction.reversible) {
    addArrow(0.17, 1, true);
    addArrow(-0.17, -1, true);
  } else {
    addArrow(0, 1, false);
  }

  const halfW = 3.95 + fitRadius + 0.35;
  const halfH = ((maxSide - 1) / 2) * spacing + 2.25;
  return { halfW, halfH };
}

function populateParticles(
  scene: THREE.Scene,
  ctx: BuildCtx,
): { halfW: number; halfH: number; count: number; linkCount: number } {
  const { cfg, lang } = ctx;
  const visible = filterParticles(cfg.particleGroup, cfg.showAntiparticles);
  const layout = layoutParticles3d(visible);
  const visibleIds = new Set(visible.map((p) => p.id));
  const links = visibleParticleLinks(visibleIds, cfg.activeForces);

  const raw = new Map<string, THREE.Vector3>();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of visible) {
    const c = layout.get(p.id);
    if (!c) continue;
    const v = new THREE.Vector3(c[0] * 0.95, c[1] * 0.95, c[2] * 0.95);
    raw.set(p.id, v);
    minX = Math.min(minX, v.x);
    maxX = Math.max(maxX, v.x);
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
    minZ = Math.min(minZ, v.z);
    maxZ = Math.max(maxZ, v.z);
  }
  const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
  const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;
  const cz = Number.isFinite(minZ) ? (minZ + maxZ) / 2 : 0;
  const pos = new Map<string, THREE.Vector3>();
  for (const [id, v] of raw) pos.set(id, new THREE.Vector3(v.x - cx, v.y - cy, v.z - cz));

  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  const wireCache = new Map<string, THREE.MeshBasicMaterial>();
  const getMat = (hex: string, anti: boolean): THREE.MeshStandardMaterial => {
    const key = `${hex}|${anti ? 1 : 0}`;
    const hit = matCache.get(key);
    if (hit) return hit;
    const color = new THREE.Color(hex);
    const mat = anti
      ? new THREE.MeshStandardMaterial({
          color,
          roughness: 0.35,
          metalness: 0.05,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        })
      : new THREE.MeshStandardMaterial({
          color,
          roughness: 0.34,
          metalness: 0.08,
          emissive: color.clone().multiplyScalar(0.1),
        });
    matCache.set(key, mat);
    ctx.disposables.push(mat);
    return mat;
  };
  const getWire = (hex: string): THREE.MeshBasicMaterial => {
    const hit = wireCache.get(hex);
    if (hit) return hit;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex),
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    });
    wireCache.set(hex, mat);
    ctx.disposables.push(mat);
    return mat;
  };

  const scale = clamp(cfg.atomScale, 0.5, 1.8);
  const hasSel = cfg.selectedId !== '' && pos.has(cfg.selectedId);

  for (const p of visible) {
    const v = pos.get(p.id);
    if (!v) continue;
    const hex = GROUP_COLORS[cfg.colorScheme][p.group];
    const r = (p.group === 'composite' ? 0.34 : 0.29) * scale;
    const sphere = new THREE.Mesh(ctx.sphereGeo, getMat(hex, p.antiparticle));
    sphere.position.copy(v);
    sphere.scale.setScalar(r);
    sphere.userData.id = p.id;
    scene.add(sphere);
    ctx.pickables.push(sphere);
    if (p.antiparticle) {
      const wire = new THREE.Mesh(ctx.sphereGeo, getWire(hex));
      wire.position.copy(v);
      wire.scale.setScalar(r * 1.003);
      scene.add(wire);
    }
    if (cfg.selectedId === p.id) {
      const halo = new THREE.Mesh(ctx.sphereGeo, ctx.accentMat);
      halo.position.copy(v);
      halo.scale.setScalar(r * 1.45);
      scene.add(halo);
    }
    const chargeLine = cfg.showCharges && p.charge !== 0 ? formatCharge(p.charge) : undefined;
    const fill = p.antiparticle ? ctx.legendCss : contrastText(hex);
    const sym = makeLabelSprite(
      p.symbol,
      {
        px: 64,
        weight: 800,
        fill,
        stroke: p.antiparticle ? ctx.bgCss : undefined,
        strokeW: p.antiparticle ? 8 : 0,
        sub: chargeLine,
        subPx: 36,
        subFill: fill,
      },
      ctx.disposables,
    );
    sym.sprite.position.copy(v);
    sym.sprite.position.z += r * 0.5;
    setSpriteSize(sym.sprite, r * (chargeLine ? 2.0 : 1.5), sym.aspect);
    scene.add(sym.sprite);
    if (cfg.showLabels) {
      const name = truncate(lang === 'ru' ? p.nameRu : p.nameEn, 18);
      const nm = makeLabelSprite(
        name,
        { px: 48, weight: 600, fill: ctx.legendCss, stroke: ctx.bgCss, strokeW: 8 },
        ctx.disposables,
      );
      nm.sprite.center.set(0.5, 1);
      nm.sprite.position.copy(v);
      nm.sprite.position.y -= r + 0.05;
      setSpriteSize(nm.sprite, 0.24, nm.aspect);
      scene.add(nm.sprite);
    }
  }

  for (const l of links) {
    const a = pos.get(l.from);
    const b = pos.get(l.to);
    if (!a || !b || !l.force) continue;
    const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    const incident = cfg.selectedId === l.from || cfg.selectedId === l.to;
    const opacity = hasSel
      ? incident
        ? 0.95
        : 0.05
      : l.relation === 'composition'
        ? 0.36
        : l.relation === 'decay'
          ? 0.24
          : 0.2;
    const color = FORCE_HEX[l.force];
    let mat: THREE.Material;
    if (l.relation === 'interaction') {
      mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    } else {
      mat = new THREE.LineDashedMaterial({
        color,
        transparent: true,
        opacity,
        dashSize: l.relation === 'composition' ? 0.2 : 0.06,
        gapSize: l.relation === 'composition' ? 0.14 : 0.1,
      });
    }
    const line = new THREE.Line(geo, mat);
    if (l.relation !== 'interaction') line.computeLineDistances();
    ctx.disposables.push(geo, mat);
    scene.add(line);
  }

  const halfW =
    (Number.isFinite(minX) ? Math.max(Math.abs(minX - cx), Math.abs(maxX - cx)) : 1.5) + 0.35;
  const halfH =
    (Number.isFinite(minY) ? Math.max(Math.abs(minY - cy), Math.abs(maxY - cy)) : 1.5) + 0.6;
  return { halfW, halfH, count: visible.length, linkCount: links.length };
}

function fitCameraDistance(halfW: number, halfH: number, aspect: number): number {
  const tan = Math.tan((FOV * Math.PI) / 360);
  return Math.max(halfH / tan, halfW / (tan * Math.max(0.35, aspect))) * 1.06 + 0.5;
}

/* ------------------------------ Компонент ------------------------------ */

function Chem3dScene({ cfg, sub, reaction, onSelect }: Props) {
  const theme = useCanvasStore((s) => s.theme);
  const lang = useCanvasStore((s) => s.lang);
  const pal = plotPalettes[theme];
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<{
    key: string;
    pos: [number, number, number];
    target: [number, number, number];
  } | null>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  });
  const [glError, setGlError] = useState<string | null>(null);

  const visibleParticles = filterParticles(cfg.particleGroup, cfg.showAntiparticles);
  const hasContent =
    cfg.scene === 'substance'
      ? !sub.error && sub.atoms.length > 0
      : cfg.scene === 'reaction'
        ? reaction.left.length + reaction.right.length > 0
        : visibleParticles.length > 0;

  const sceneKey =
    cfg.scene === 'substance'
      ? `sub:${cfg.substanceId}:${sub.formula}:${sub.approximate ? 'g' : 'c'}:${sub.atoms.length}`
      : cfg.scene === 'reaction'
        ? `rxn:${reaction.id}`
        : `prt:${cfg.particleGroup}:${cfg.showAntiparticles ? 1 : 0}`;

  const particleStats = (() => {
    if (cfg.scene !== 'particles') return { n: 0, m: 0 };
    const ids = new Set(visibleParticles.map((p) => p.id));
    return {
      n: visibleParticles.length,
      m: visibleParticleLinks(ids, cfg.activeForces).length,
    };
  })();

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !hasContent) return;
    const w = host.clientWidth || 600;
    const h = host.clientHeight || 420;
    if (w < 2 || h < 2) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setGlError(t('p3.webglFailed'));
      return;
    }
    setGlError(null);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.display = 'block';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, w / h, 0.1, 200);
    const disposables: Disposable[] = [];

    const probe = document.createElement('span');
    probe.style.display = 'none';
    probe.style.color = 'var(--accent-line)';
    document.body.appendChild(probe);
    const accentRgb = getComputedStyle(probe).color;
    probe.remove();
    let accentColor: THREE.Color;
    try {
      accentColor = new THREE.Color(accentRgb || pal.series[0]);
    } catch {
      accentColor = new THREE.Color(pal.series[0]);
    }

    const sphereGeo = new THREE.SphereGeometry(1, 24, 16);
    const cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
    const coneGeo = new THREE.ConeGeometry(1, 1, 16);
    disposables.push(sphereGeo, cylinderGeo, coneGeo);
    const accentMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    disposables.push(accentMat);

    const ctx: BuildCtx = {
      cfg,
      lang,
      disposables,
      sphereGeo,
      cylinderGeo,
      coneGeo,
      accentMat,
      accentHex: accentColor.getHex(),
      legendCss: pal.legend,
      bgCss: pal.svgBg,
      atomMats: new Map(),
      bondMats: new Map(),
      pickables: [],
    };

    let halfW = 3.2;
    let halfH = 3.2;
    if (cfg.scene === 'substance') {
      ({ halfW, halfH } = populateSubstance(scene, ctx, sub));
    } else if (cfg.scene === 'reaction') {
      ({ halfW, halfH } = populateReaction(scene, ctx, reaction));
    } else {
      ({ halfW, halfH } = populateParticles(scene, ctx));
    }

    scene.add(new THREE.AmbientLight(0xffffff, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(4, 5, 6);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.45);
    fill.position.set(-5, -2, 4);
    scene.add(fill);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.enablePan = true;
    controls.minDistance = 3;
    controls.maxDistance = 40;
    controls.autoRotate = cfg.autoRotate;
    controls.autoRotateSpeed = 1.8;

    const saved = viewRef.current;
    if (saved && saved.key === sceneKey) {
      camera.position.set(saved.pos[0], saved.pos[1], saved.pos[2]);
      controls.target.set(saved.target[0], saved.target[1], saved.target[2]);
      controls.update();
    } else {
      const dist = fitCameraDistance(halfW, halfH, w / h);
      camera.position.set(0, 0.8, dist);
      controls.target.set(0, 0, 0);
      controls.update();
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down: { x: number; y: number; t: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const onPointerUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (dx * dx + dy * dy > 36 || performance.now() - d.t > 700) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(ctx.pickables, false);
      const id = hits[0]?.object.userData.id as string | undefined;
      onSelectRef.current(id ?? '');
    };
    const onPointerCancel = () => {
      down = null;
    };
    const onWheel = (e: WheelEvent) => e.stopPropagation();
    const onContext = (e: Event) => e.preventDefault();
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    host.addEventListener('wheel', onWheel);
    host.addEventListener('contextmenu', onContext);

    const ro = new ResizeObserver(() => {
      const nw = host.clientWidth || w;
      const nh = host.clientHeight || h;
      if (nw < 2 || nh < 2) return;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(host);

    let raf = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      viewRef.current = {
        key: sceneKey,
        pos: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
      };
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      host.removeEventListener('wheel', onWheel);
      host.removeEventListener('contextmenu', onContext);
      controls.dispose();
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          /* ignore */
        }
      }
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, sub, reaction, theme, lang, hasContent, sceneKey]);

  const overlayBg = {
    background: 'color-mix(in srgb, var(--sheet) 86%, transparent)',
  } as const;

  const substanceLegend = cfg.scene === 'substance' ? uniqueElementsFromAtoms(sub) : [];
  const reactionLegend =
    cfg.scene === 'reaction'
      ? uniqueElements([...reaction.left, ...reaction.right].map((s) => s.formula))
      : [];

  return (
    <div
      className="relative h-full w-full min-h-[200px] select-none overflow-hidden rounded-lg border border-[var(--line)]"
      style={{ background: 'var(--input-bg)', touchAction: 'none' }}
      role="img"
      aria-label={t('chem.aria')}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

      {!hasContent && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-4 text-center">
          {cfg.scene === 'substance' ? (
            <>
              <span className="text-[22px] font-bold text-[var(--danger)]">⚠</span>
              <span className="text-[13px] font-semibold text-[var(--ink)]">
                {sub.error ? subErrorMessage(sub) : t('chem.err.syntax')}
              </span>
              <span className="text-[11px] text-[var(--faint)]">{t('chem.formulaPh')}</span>
            </>
          ) : (
            <span className="text-[13px] text-[var(--faint)]">{t('chem.particles.empty')}</span>
          )}
        </div>
      )}

      {glError && hasContent && (
        <div
          className="absolute inset-0 flex items-center justify-center p-4 text-center text-[12px] text-[var(--danger)]"
          role="alert"
        >
          {glError}
        </div>
      )}

      {hasContent && cfg.scene === 'substance' && (
        <div
          className="pointer-events-none absolute left-2 top-2 max-w-[60%] truncate rounded-md border border-[var(--line)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)]"
          style={overlayBg}
          title={`${prettyFormula(sub.formula)} — ${lang === 'ru' ? sub.nameRu : sub.nameEn}`}
        >
          {prettyFormula(sub.formula)}
          {sub.approximate ? ' ≈' : ''} · {lang === 'ru' ? sub.nameRu : sub.nameEn}
        </div>
      )}

      {hasContent && cfg.scene === 'reaction' && (
        <div className="pointer-events-none absolute left-2 right-2 top-1.5 z-10 flex flex-col items-center gap-0.5 text-center">
          <div
            className="max-w-full truncate rounded-md border border-[var(--line)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ink)]"
            style={overlayBg}
            title={reactionEquation(reaction)}
          >
            {reactionEquation(reaction)}
          </div>
          <div
            className="max-w-full truncate rounded-md border border-[var(--line)] px-2 py-0.5 text-[10px] text-[var(--ink-soft)]"
            style={overlayBg}
            title={`${lang === 'ru' ? reaction.conditionsRu : reaction.conditionsEn} · ${deltaHText(reaction.deltaH, lang)}`}
          >
            {lang === 'ru' ? reaction.conditionsRu : reaction.conditionsEn}
            {' · '}
            <span
              className="font-semibold"
              style={{
                color:
                  reaction.deltaH === null
                    ? 'var(--ink-soft)'
                    : reaction.deltaH < 0
                      ? '#ff9f0a'
                      : '#4dabf7',
              }}
            >
              {deltaHText(reaction.deltaH, lang)}
            </span>{' '}
            · {t(REACTION_TYPE_KEY[reaction.type])}
          </div>
        </div>
      )}

      {hasContent && cfg.scene === 'particles' && (
        <div
          className="pointer-events-none absolute left-2 top-2 rounded-md border border-[var(--line)] px-2 py-0.5 text-[10.5px] text-[var(--ink-soft)]"
          style={overlayBg}
        >
          {t('chem.stats.particles', { n: particleStats.n, m: particleStats.m })}
        </div>
      )}

      {hasContent && cfg.showLegend && cfg.scene !== 'particles' && (
        <div
          className="pointer-events-none absolute bottom-1.5 left-1/2 flex max-w-[94%] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 rounded-md border border-[var(--line)] px-2 py-0.5 text-[10px] text-[var(--ink-soft)]"
          style={overlayBg}
        >
          <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--faint)]">
            {t('chem.legend.atoms')}
          </span>
          {(cfg.scene === 'substance' ? substanceLegend : reactionLegend).slice(0, 12).map((el) => (
            <span key={el} className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full border border-black/25"
                style={{ background: elementColor(el, cfg.colorScheme) }}
              />
              {el}
            </span>
          ))}
        </div>
      )}

      {hasContent && cfg.showLegend && cfg.scene === 'particles' && (
        <div
          className="pointer-events-none absolute bottom-1.5 left-1/2 flex max-w-[96%] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 rounded-md border border-[var(--line)] px-2 py-0.5 text-[10px] text-[var(--ink-soft)]"
          style={overlayBg}
        >
          {FORCE_ORDER.map((f) => (
            <span
              key={f}
              className="inline-flex items-center gap-1"
              style={{ opacity: cfg.activeForces.includes(f) ? 1 : 0.4 }}
            >
              <span
                className="inline-block h-[3px] w-4 rounded-full"
                style={{ background: FORCE_CSS[f] }}
              />
              {t(FORCE_KEY[f])}
            </span>
          ))}
          <span className="inline-flex items-center gap-x-1.5">
            {(['quark', 'lepton', 'boson', 'composite'] as ParticleGroup[]).map((g) => (
              <span key={g} className="inline-flex items-center gap-1">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full border border-black/25"
                  style={{ background: GROUP_COLORS[cfg.colorScheme][g] }}
                />
                {t(GROUP_KEY[g])}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}

function uniqueElementsFromAtoms(sub: ResolvedSubstance): string[] {
  const seen: string[] = [];
  for (const a of sub.atoms) if (!seen.includes(a.el)) seen.push(a.el);
  return seen;
}

export default memo(Chem3dScene);
