// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export interface LabColor {
  readonly L: number; // CIE L* [0..100]
  readonly a: number; // Green-Red axis
  readonly b: number; // Blue-Yellow axis
}

export type PerceptualVerdict = 'imperceptible' | 'minimal' | 'fail';

export const DELTA_E_IMPERCEPTIBLE_MAX = 1.0;
export const DELTA_E_FAIL_THRESHOLD = 2.0;

/**
 * Computes exact CIEDE2000 perceptual color distance in CIE L*a*b* space.
 * Enforces cross-platform parity (Delta-E < 1.0) between Web OKLCH and Android Oklab.
 */
export function computeDeltaE2000(c1: LabColor, c2: LabColor): number {
  const rad2deg = (rad: number): number => (rad * 180) / Math.PI;
  const deg2rad = (deg: number): number => (deg * Math.PI) / 180;

  const C1 = Math.sqrt(c1.a * c1.a + c1.b * c1.b);
  const C2 = Math.sqrt(c2.a * c2.a + c2.b * c2.b);
  const avgC = (C1 + C2) * 0.5;

  const avgC7 = Math.pow(avgC, 7);
  const G = 0.5 * (1 - Math.sqrt(avgC7 / (avgC7 + Math.pow(25, 7))));

  const a1Prime = (1 + G) * c1.a;
  const a2Prime = (1 + G) * c2.a;

  const C1Prime = Math.sqrt(a1Prime * a1Prime + c1.b * c1.b);
  const C2Prime = Math.sqrt(a2Prime * a2Prime + c2.b * c2.b);

  const h1Prime =
    c1.b === 0 && a1Prime === 0 ? 0 : (rad2deg(Math.atan2(c1.b, a1Prime)) + 360) % 360;
  const h2Prime =
    c2.b === 0 && a2Prime === 0 ? 0 : (rad2deg(Math.atan2(c2.b, a2Prime)) + 360) % 360;

  const deltaLPrime = c2.L - c1.L;
  const deltaCPrime = C2Prime - C1Prime;

  let deltahPrime = 0;
  if (C1Prime * C2Prime !== 0) {
    const diff = h2Prime - h1Prime;
    if (Math.abs(diff) <= 180) deltahPrime = diff;
    else if (diff > 180) deltahPrime = diff - 360;
    else deltahPrime = diff + 360;
  }

  const deltaHPrime = 2 * Math.sqrt(C1Prime * C2Prime) * Math.sin(deg2rad(deltahPrime * 0.5));

  const avgLPrime = (c1.L + c2.L) * 0.5;
  const avgCPrime = (C1Prime + C2Prime) * 0.5;

  let avghPrime = h1Prime + h2Prime;
  if (C1Prime * C2Prime !== 0) {
    if (Math.abs(h1Prime - h2Prime) <= 180) avghPrime = (h1Prime + h2Prime) * 0.5;
    else if (h1Prime + h2Prime < 360) avghPrime = (h1Prime + h2Prime + 360) * 0.5;
    else avghPrime = (h1Prime + h2Prime - 360) * 0.5;
  }

  const T =
    1 -
    0.17 * Math.cos(deg2rad(avghPrime - 30)) +
    0.24 * Math.cos(deg2rad(2 * avghPrime)) +
    0.32 * Math.cos(deg2rad(3 * avghPrime + 6)) -
    0.2 * Math.cos(deg2rad(4 * avghPrime - 63));

  const deltaTheta = 30 * Math.exp(-Math.pow((avghPrime - 275) / 25, 2));
  const avgCPrime7 = Math.pow(avgCPrime, 7);
  const RC = 2 * Math.sqrt(avgCPrime7 / (avgCPrime7 + Math.pow(25, 7)));

  const avgLMinus50Sq = Math.pow(avgLPrime - 50, 2);
  const SL = 1 + (0.015 * avgLMinus50Sq) / Math.sqrt(20 + avgLMinus50Sq);
  const SC = 1 + 0.045 * avgCPrime;
  const SH = 1 + 0.015 * avgCPrime * T;
  const RT = -Math.sin(deg2rad(2 * deltaTheta)) * RC;

  const termL = deltaLPrime / SL;
  const termC = deltaCPrime / SC;
  const termH = deltaHPrime / SH;

  return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
}

export function classifyDeltaE(deltaE: number): PerceptualVerdict {
  if (deltaE < DELTA_E_IMPERCEPTIBLE_MAX) return 'imperceptible';
  if (deltaE < DELTA_E_FAIL_THRESHOLD) return 'minimal';
  return 'fail';
}
