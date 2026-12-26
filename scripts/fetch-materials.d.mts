export const DENSITIES_URL: string;
export const FRICTION_URL: string;
export const PERIODIC_TABLE_URL: string;
export const MATERIAL_SOURCE: string;
export interface MaterialPropertySeedRow {
  id: string;
  material: string;
  property: string;
  value: number;
  unit: string;
  conditions: string;
  source_title: string;
  source_url: string;
}
export interface MaterialInteractionSeedRow {
  id: string;
  material_a: string;
  material_b: string;
  condition: string;
  coefficient_type: 'static' | 'kinetic';
  value: number;
  source_title: string;
  source_url: string;
}
export function parseSolidDensities(html: string): MaterialPropertySeedRow[];
export function parseFrictionCoefficients(html: string): MaterialInteractionSeedRow[];
export function elementDensityRows(
  elements: Array<{
    number: number;
    name_en: string;
    symbol: string;
    phase: string | null;
    density: number | null;
  }>,
): MaterialPropertySeedRow[];
