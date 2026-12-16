// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type {
  CieLabColor,
  ColorMode,
  InteractiveColorStates,
  OklabColor,
  OklchColor,
  SpringSpecValue,
} from './types.js';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function round(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function oklchToOklab(color: OklchColor): OklabColor {
  const rad = color.h * DEG_TO_RAD;
  return {
    l: round(clamp(color.l, 0, 1), 6),
    a: round(color.c * Math.cos(rad), 6),
    b: round(color.c * Math.sin(rad), 6),
    alpha: round(clamp(color.alpha ?? 1, 0, 1), 4),
  };
}

export function oklabToOklch(color: OklabColor): OklchColor {
  const c = Math.hypot(color.a, color.b);
  let h = Math.atan2(color.b, color.a) * RAD_TO_DEG;
  if (h < 0) h += 360;
  return {
    l: round(clamp(color.l, 0, 1), 6),
    c: round(c, 6),
    h: c < 1e-7 ? 0 : round(h, 4),
    alpha: round(clamp(color.alpha, 0, 1), 4),
  };
}

/**
 * Converts OKLab to CIE Lab (D65) via linear sRGB -> XYZ D65 -> CIE Lab.
 * Enables exact CIEDE2000 perceptual parity checks between Web (OKLCH) and Android (Oklab).
 */
export function oklabToCieLab(lab: OklabColor): CieLabColor {
  const l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = 0.0193339 * r + 0.119192 * g + 0.9503041 * b;

  // D65 reference white
  const fx = labF(x / 0.95047);
  const fy = labF(y / 1.0);
  const fz = labF(z / 1.08883);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

function labF(t: number): number {
  const delta = 6 / 29;
  return t > delta ** 3 ? Math.cbrt(t) : t / (3 * delta * delta) + 4 / 29;
}

/**
 * Computes exact CIEDE2000 perceptual color difference (Delta-E 2000).
 * Acceptance criterion in spec: Delta-E_00 < 1.0 between Web and Android.
 */
export function deltaE2000(lab1: CieLabColor, lab2: CieLabColor): number {
  const avgL = (lab1.L + lab2.L) / 2;
  const c1 = Math.hypot(lab1.a, lab1.b);
  const c2 = Math.hypot(lab2.a, lab2.b);
  const avgC = (c1 + c2) / 2;

  const g = 0.5 * (1 - Math.sqrt(avgC ** 7 / (avgC ** 7 + 25 ** 7)));
  const a1p = (1 + g) * lab1.a;
  const a2p = (1 + g) * lab2.a;

  const c1p = Math.hypot(a1p, lab1.b);
  const c2p = Math.hypot(a2p, lab2.b);
  const avgCp = (c1p + c2p) / 2;

  const h1p = hueAngle(lab1.b, a1p);
  const h2p = hueAngle(lab2.b, a2p);

  const dLp = lab2.L - lab1.L;
  const dCp = c2p - c1p;

  let dhp = 0;
  if (c1p * c2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }
  const dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin((dhp / 2) * DEG_TO_RAD);

  let avgHp = h1p + h2p;
  if (c1p * c2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) avgHp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) avgHp = (h1p + h2p + 360) / 2;
    else avgHp = (h1p + h2p - 360) / 2;
  }

  const T =
    1 -
    0.17 * Math.cos((avgHp - 30) * DEG_TO_RAD) +
    0.24 * Math.cos(2 * avgHp * DEG_TO_RAD) +
    0.32 * Math.cos((3 * avgHp + 6) * DEG_TO_RAD) -
    0.2 * Math.cos((4 * avgHp - 63) * DEG_TO_RAD);

  const dTheta = 30 * Math.exp(-(((avgHp - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(avgCp ** 7 / (avgCp ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (avgL - 50) ** 2) / Math.sqrt(20 + (avgL - 50) ** 2);
  const sc = 1 + 0.045 * avgCp;
  const sh = 1 + 0.015 * avgCp * T;
  const rt = -Math.sin(2 * dTheta * DEG_TO_RAD) * rc;

  const termL = dLp / sl;
  const termC = dCp / sc;
  const termH = dHp / sh;

  return round(Math.sqrt(termL ** 2 + termC ** 2 + termH ** 2 + rt * termC * termH), 6);
}

function hueAngle(b: number, ap: number): number {
  if (b === 0 && ap === 0) return 0;
  const angle = Math.atan2(b, ap) * RAD_TO_DEG;
  return angle >= 0 ? angle : angle + 360;
}

/**
 * Algorithmic interactive state derivation per Section 2.1 of the architecture spec.
 * Guarantees Delta-L >= 0.45 for focus-ring relative to underlying surface lightness.
 */
export function deriveInteractiveStates(
  base: OklchColor,
  mode: ColorMode,
  accentHue: number,
  surfaceLightness: number
): InteractiveColorStates {
  const dir = mode === 'dark' ? 1 : -1;
  const alpha = base.alpha ?? 1;

  const idle: OklchColor = {
    l: round(clamp(base.l, 0, 1), 4),
    c: round(clamp(base.c, 0, 0.4), 4),
    h: round(base.h, 2),
    alpha,
  };

  const hover: OklchColor = {
    l: round(clamp(base.l + dir * 0.04, 0, 1), 4),
    c: round(clamp(base.c * 1.05, 0, 0.4), 4),
    h: idle.h,
    alpha,
  };

  const pressed: OklchColor = {
    l: round(clamp(base.l - dir * 0.03, 0, 1), 4),
    c: round(clamp(base.c * 0.95, 0, 0.4), 4),
    h: idle.h,
    alpha,
  };

  let focusL = 0.72;
  if (Math.abs(focusL - surfaceLightness) < 0.45) {
    focusL =
      surfaceLightness >= 0.5
        ? clamp(surfaceLightness - 0.46, 0.05, 0.55)
        : clamp(surfaceLightness + 0.46, 0.45, 0.96);
  }
  const focusRing: OklchColor = {
    l: round(focusL, 4),
    c: 0.16,
    h: round(accentHue, 2),
    alpha: 1,
  };

  const disabled: OklchColor = {
    l: idle.l,
    c: round(clamp(base.c * 0.25, 0, 0.4), 4),
    h: idle.h,
    alpha: 0.55,
  };

  return { idle, hover, pressed, focusRing, disabled };
}

/**
 * Computes Compose-compatible damping ratio: zeta = c / (2 * sqrt(k * m)).
 */
export function computeDampingRatio(spring: SpringSpecValue): number {
  return round(spring.damping / (2 * Math.sqrt(spring.stiffness * spring.mass)), 4);
}

export function formatOklchCss(color: OklchColor): string {
  const l = round(clamp(color.l, 0, 1), 4);
  const c = round(clamp(color.c, 0, 0.4), 4);
  const h = round(color.h, 2);
  const alpha = color.alpha ?? 1;
  if (alpha < 1) {
    return `oklch(${l} ${c} ${h} / ${round(alpha, 4)})`;
  }
  return `oklch(${l} ${c} ${h})`;
}
