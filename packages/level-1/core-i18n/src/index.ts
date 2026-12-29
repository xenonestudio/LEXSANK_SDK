// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { err, KernelError, ok, type Result } from "@lexsank/core-kernel";

export type LocaleTag = string;
export type MessageParams = Readonly<Record<string, string | number | boolean>>;

export interface PluralForms {
  readonly zero?: string;
  readonly one: string;
  readonly other: string;
}

export type MessageEntry = string | PluralForms;
export type MessageCatalog = Readonly<Record<string, MessageEntry>>;

export class I18nError extends KernelError {
  public constructor(
    code: "I18N_LOCALE_INVALID" | "I18N_KEY_MISSING" | "I18N_PARAM_MISSING",
    message: string,
    details?: Record<string, unknown>
  ) {
    super({
      code,
      message,
      statusCode: 400,
      ...(details ? { details: redactObject(details) } : {})
    });
  }
}

export function normalizeLocale(tag: string): Result<LocaleTag, I18nError> {
  const clean = tag.trim().replace(/_/g, "-");
  if (!/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(clean)) {
    return err(new I18nError("I18N_LOCALE_INVALID", `Invalid locale tag: ${tag}`));
  }
  const parts = clean.split("-");
  const out = parts.map((p, idx) =>
    idx === 0 ? p.toLowerCase() : p.length === 2 ? p.toUpperCase() : p
  );
  return ok(out.join("-"));
}

const PLACEHOLDER_RE = /\{\{([a-zA-Z0-9_]+)\}\}/g;

export function interpolateTemplate(
  template: string,
  params: MessageParams = {}
): Result<string, I18nError> {
  let missingKey: string | undefined;
  const rendered = template.replace(PLACEHOLDER_RE, (_m, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, key)) {
      missingKey = key;
      return "";
    }
    return String(params[key]);
  });
  if (missingKey !== undefined) {
    return err(new I18nError("I18N_PARAM_MISSING", `Missing template param: ${missingKey}`));
  }
  return ok(rendered);
}

export class I18nCatalogRegistry {
  private readonly catalogs = new Map<LocaleTag, MessageCatalog>();
  private readonly fallbackLocale: LocaleTag;

  public constructor(fallbackLocale = "es") {
    const norm = normalizeLocale(fallbackLocale);
    this.fallbackLocale = norm.ok ? norm.value : "es";
  }

  public register(locale: LocaleTag, catalog: MessageCatalog): Result<void, I18nError> {
    const norm = normalizeLocale(locale);
    if (!norm.ok) return norm;
    const prev = this.catalogs.get(norm.value) ?? {};
    this.catalogs.set(norm.value, { ...prev, ...catalog });
    return ok(undefined);
  }

  public translate(
    locale: LocaleTag,
    key: string,
    params: MessageParams = {},
    count?: number
  ): Result<string, I18nError> {
    const norm = normalizeLocale(locale);
    if (!norm.ok) return norm;
    const langOnly = norm.value.split("-")[0] ?? norm.value;
    const entry =
      this.catalogs.get(norm.value)?.[key] ??
      this.catalogs.get(langOnly)?.[key] ??
      this.catalogs.get(this.fallbackLocale)?.[key];
    if (entry === undefined) {
      return err(new I18nError("I18N_KEY_MISSING", `Missing translation key: ${key}`, { locale: norm.value }));
    }
    let template: string;
    if (typeof entry === "string") {
      template = entry;
    } else if (count === 0 && entry.zero !== undefined) {
      template = entry.zero;
    } else if (count === 1) {
      template = entry.one;
    } else {
      template = entry.other;
    }
    const merged: MessageParams = count !== undefined ? { count, ...params } : params;
    return interpolateTemplate(template, merged);
  }
}

export function formatFixedCurrency(
  amount: number,
  currencyCode: string,
  locale = "es-VE",
  decimals = 2
): string {
  const safeDecimals = Math.max(0, Math.min(6, Math.floor(decimals)));
  const fixed = amount.toFixed(safeDecimals);
  const [intPart = "0", fracPart] = fixed.split(".");
  const useCommaDecimal = locale.toLowerCase().startsWith("es");
  const thousandSep = useCommaDecimal ? "." : ",";
  const decSep = useCommaDecimal ? "," : ".";
  const negative = intPart.startsWith("-");
  const digits = negative ? intPart.slice(1) : intPart;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, thousandSep);
  const sign = negative ? "-" : "";
  const formatted = fracPart !== undefined ? `${sign}${grouped}${decSep}${fracPart}` : `${sign}${grouped}`;
  return `${currencyCode.toUpperCase()} ${formatted}`;
}
