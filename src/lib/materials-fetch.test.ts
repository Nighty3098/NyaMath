import { describe, expect, it } from 'vitest';
import {
  elementDensityRows,
  parseFrictionCoefficients,
  parseSolidDensities,
} from '../../scripts/fetch-materials.mjs';

describe('material reference data import', () => {
  it('converts exact solid densities to SI and excludes unbounded ranges', () => {
    const html = `<table><thead><tr><th>Solid</th><th>Density (10³ kg/m³)</th></tr></thead>
      <tbody><tr><td>Aluminum</td><td>2.7</td></tr>
      <tr><td>Agate</td><td>2.5 - 2.7</td></tr></tbody></table>`;
    expect(parseSolidDensities(html)).toMatchObject([
      { material: 'Aluminum', property: 'density', value: 2700, unit: 'kg/m³' },
    ]);
  });

  it('keeps static and kinetic values tied to pair and surface condition', () => {
    const html = `<table><tr><th>Material 1</th><th>Material 2</th><th>Condition</th>
      <th>Static Coefficient</th><th>Kinetic Coefficient</th></tr>
      <tr><td>Aluminum</td><td>Mild Steel</td><td>Clean and Dry</td><td>0.61</td><td>0.47</td></tr>
      <tr><td>Carbon</td><td>Steel</td><td>Grease</td><td>0.11 - 0.14</td><td></td></tr></table>`;
    expect(parseFrictionCoefficients(html)).toMatchObject([
      { material_a: 'Aluminum', material_b: 'Mild Steel', coefficient_type: 'static', value: 0.61 },
      {
        material_a: 'Aluminum',
        material_b: 'Mild Steel',
        coefficient_type: 'kinetic',
        value: 0.47,
      },
    ]);
  });

  it('converts elemental gas and solid density units differently', () => {
    expect(
      elementDensityRows([
        { number: 1, name_en: 'Hydrogen', symbol: 'H', phase: 'Gas', density: 0.08988 },
        { number: 26, name_en: 'Iron', symbol: 'Fe', phase: 'Solid', density: 7.874 },
      ]).map((r) => r.value),
    ).toEqual([0.08988, 7874]);
  });
});
