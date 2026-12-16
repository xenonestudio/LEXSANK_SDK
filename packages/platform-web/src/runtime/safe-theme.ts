// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

const SAFE_CSS_VAR_REGEX = /^--(sdk|color)-[a-z0-9-]+$/;
const SAFE_OKLCH_REGEX =
  /^oklch\(\s*(?:0(?:\.\d+)?|1(?:\.0+)?)\s+(?:0(?:\.\d+)?)\s+(?:\d{1,3}(?:\.\d+)?)\s*(?:\/\s*(?:0(?:\.\d+)?|1(?:\.0+)?)\s*)?\)$/;

/**
 * Validates that a dynamic runtime color string strictly conforms to OKLCH syntax,
 * preventing CSS injection (no semicolons, url(), expression(), or closing braces).
 */
export function isValidOklchCssValue(value: string): boolean {
  return SAFE_OKLCH_REGEX.test(value.trim());
}

/**
 * Safely assigns a validated OKLCH token to a scoped CSS custom property via CSSOM.
 * Returns true if applied, false if rejected for security or invalid syntax.
 */
export function applySafeOklchToken(
  element: HTMLElement,
  cssVarName: string,
  oklchValue: string
): boolean {
  const cleanName = cssVarName.trim();
  const cleanVal = oklchValue.trim();
  if (!SAFE_CSS_VAR_REGEX.test(cleanName) || !isValidOklchCssValue(cleanVal)) {
    return false;
  }
  element.style.setProperty(cleanName, cleanVal);
  return true;
}
