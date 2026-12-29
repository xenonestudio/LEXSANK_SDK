// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { formatFixedCurrency, I18nCatalogRegistry, normalizeLocale } from "../../packages/level-1/core-i18n/dist/index.js";

assert.equal(normalizeLocale("es_ve").value, "es-VE");
assert.equal(normalizeLocale("bad locale!").ok, false);

const reg = new I18nCatalogRegistry("es");
assert.equal(reg.register("es", { items: { zero: "Sin items", one: "{{count}} item", other: "{{count}} items" }, hi: "Hola {{name}}" }).ok, true);
assert.equal(reg.translate("es-VE", "hi", { name: "Ada" }).value, "Hola Ada");
assert.equal(reg.translate("es", "hi", {}).error.code, "I18N_PARAM_MISSING");
assert.equal(reg.translate("es", "items", {}, 0).value, "Sin items");
assert.equal(reg.translate("es", "items", {}, 1).value, "1 item");
assert.equal(reg.translate("es", "items", {}, 4).value, "4 items");
assert.equal(formatFixedCurrency(1234.5, "VES", "es-VE"), "VES 1.234,50");
assert.equal(formatFixedCurrency(1234.5, "USD", "en-US"), "USD 1,234.50");
console.log("I18n Suite: 1 passed, 0 failed");
