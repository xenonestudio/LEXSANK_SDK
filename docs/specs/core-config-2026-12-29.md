<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# LexSank Nexus — Arquitectura, Contratos y Plan de Desarrollo: `@lexsank/core-config`

**Fecha:** 29 de diciembre de 2026  
**Proyecto:** LEXSANK_SDK (`v0.2.0`) / `@lexsank/core-config`  
**Ubicación en el monorepo:** `packages/level-1/core-config`  
**Autor / Contacto:** Xenon Estudio (<xenonestudio@gmail.com> | <http://lexsank.xyz>)

---

## 1. Resumen Ejecutivo y Propósito

`@lexsank/core-config` es el paquete de **Nivel 1** encargado de la **carga, validación tipada, fusión jerárquica, ocultación de secretos y resolución de entornos** para todo el ecosistema `LEXSANK_SDK v0.2.0`.

Su diseño garantiza que cualquier aplicación o adaptador (Nivel 2) pueda consumir una configuración inmutable, determinista y auditada sin acoplarse a APIs específicas de runtime (`process.env`, sistema de archivos o módulos nativos) y sin dependencias externas.

### Capacidades Clave
1. **Carga y validación tipada:** Definición declarativa de esquemas con inferencia estricta en TypeScript (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`), coerción explícita y errores estructurados en `Result<T, ConfigError>`.
2. **Fusión jerárquica determinista:** Combinación profunda y ordenada por precedencia (por ejemplo: `defaults` < `base` < `entorno` < `override`), con protección estricta contra contaminación de prototipos (`__proto__`, `constructor`, `prototype`).
3. **Ocultación de secretos (Zero Secret Leakage):** Redacción automática basada en metadatos de esquema (`secret: true`) y en el escáner recursivo de `@lexsank/core-canonical` (`redactObject`) para logs, errores, snapshots y telemetría.
4. **Resolución de entornos:** Normalización y resolución pura de perfiles de entorno (ej. `development`, `test`, `staging`, `production`, o perfiles de despliegue personalizados) con reglas de precedencia y restricciones de seguridad por entorno.

---

## 2. Límites de Capa y Aislamiento Arquitectónico

`@lexsank/core-config` reside estrictamente en **Nivel 1** (`packages/level-1/core-config`) y obedece las reglas inviolables verificadas por `npm run audit:arch`:

```mermaid
flowchart TD
  L2["Nivel 2 — Adaptadores (packages/adapters/*)\nnode-env, file-loader, app-shell"]
  L1["Nivel 1 — @lexsank/core-config (puro, 0 deps externas)"]
  L0["Nivel 0 — Núcleo Fundacional\ncore-canonical | core-kernel | core-time | core-patterns | core-crypto"]

  L2 --> L1
  L1 --> L0
```

### Reglas Inviolables
- **Cero dependencias externas y cero módulos nativos:** Solo ECMAScript 2022+ y APIs estándar. Prohibido importar `node:fs`, `node:path`, `process`, o paquetes de terceros.
- **Sin acoplamiento cruzado con otros paquetes de Nivel 1:** No importa `core-auth`, `core-telemetry`, `core-audit`, ni ningún otro paquete hermano. La inyección de fuentes reales (variables de entorno del SO, archivos JSON/TOML, bóvedas de secretos) ocurre mediante puertos implementados en **Nivel 2**.
- **Errores explícitos (`Result<T, E>`):** Prohibido lanzar excepciones no controladas en operaciones de carga, fusión, coerción o validación.
- **Determinismo temporal:** Prohibido usar `Date.now()` o `new Date()` directamente; se inyecta `ClockProvider` de `@lexsank/core-time` para marcas de tiempo de snapshots o metadatos de carga.
- **Inmutabilidad:** Todo objeto de configuración resuelto y todo snapshot exportado se devuelve congelado (`Object.freeze` profundo).

### Dependencias Permitidas (solo Nivel 0)
| Paquete Nivel 0 | Primitivas Utilizadas |
| :--- | :--- |
| `@lexsank/core-kernel` | `Result<T, E>`, `ok`, `err`, `KernelError`, `ExecutionContext` |
| `@lexsank/core-canonical` | `canonicalJson`, `canonicalEquals`, `redactObject` |
| `@lexsank/core-time` | `ClockProvider` |
| `@lexsank/core-patterns` | `matchesPattern`, `PatternIndex<T>` (filtrado/redacción por rutas) |
| `@lexsank/core-crypto` | `digestHex` (opcional, para huella SHA-256 de configuración canónica) |

---

## 3. Contratos Públicos y Tipos Base

### 3.1 Errores Estructurados (`ConfigError`)
```typescript
export type ConfigErrorCode =
  | "CONFIG_SOURCE_FAILED"
  | "CONFIG_INVALID_SCHEMA"
  | "CONFIG_MISSING_REQUIRED"
  | "CONFIG_TYPE_MISMATCH"
  | "CONFIG_CONSTRAINT_VIOLATION"
  | "CONFIG_FORBIDDEN_KEY"
  | "CONFIG_INVALID_ENV"
  | "CONFIG_MERGE_CONFLICT";

export interface ConfigIssue {
  readonly path: string;          // ej. "database.port"
  readonly code: ConfigErrorCode;
  readonly message: string;       // Nunca incluye valores de campos secret: true
  readonly sourceId?: string;
}

export interface ConfigError extends KernelError {
  readonly code: ConfigErrorCode;
  readonly issues: readonly ConfigIssue[];
}
```

### 3.2 Puerto de Fuente de Configuración (`ConfigSource`)
Permite que Nivel 2 inyecte cualquier origen (objetos en memoria, mapas de env, JSON parseado) sin acoplar Nivel 1 a I/O:
```typescript
export interface ConfigLayer {
  readonly sourceId: string;
  readonly priority: number;      // Mayor valor = mayor precedencia en la fusión
  readonly data: Readonly<Record<string, unknown>>;
}

export interface ConfigSource {
  readonly id: string;
  readonly priority: number;
  load(ctx?: ExecutionContext): Promise<Result<ConfigLayer, ConfigError>> | Result<ConfigLayer, ConfigError>;
}
```

### 3.3 Definición de Esquema y Metadatos de Secretos
```typescript
export type ConfigFieldKind = "string" | "number" | "boolean" | "enum" | "object" | "array";

export interface ConfigFieldSpec<T = unknown> {
  readonly kind: ConfigFieldKind;
  readonly required?: boolean;
  readonly defaultValue?: T;
  readonly envKey?: string;
  readonly secret?: boolean;      // Activa ocultación obligatoria en logs/errores/snapshots
  readonly allowEmpty?: boolean;
  readonly allowedValues?: readonly T[];
  readonly validate?: (value: T) => Result<T, string>;
  readonly properties?: Readonly<Record<string, ConfigFieldSpec>>;
  readonly itemSpec?: ConfigFieldSpec;
}

export type ConfigSchema<T extends Record<string, unknown>> = {
  readonly [K in keyof T]: ConfigFieldSpec<T[K]>;
};
```

### 3.4 Resolución de Entornos
```typescript
export type RuntimeEnvironment = "development" | "test" | "staging" | "production";

export interface EnvironmentResolution {
  readonly raw: string | undefined;
  readonly resolved: RuntimeEnvironment;
  readonly isProduction: boolean;
  readonly strictValidation: boolean;
}
```

### 3.5 Snapshot y Redacción (`ResolvedConfig`)
```typescript
export interface ResolvedConfig<T extends Record<string, unknown>> {
  readonly value: Readonly<T>;
  readonly environment: EnvironmentResolution;
  readonly loadedAtMs: number;    // Provisto por ClockProvider
  readonly sources: readonly string[];
  readonly digestHex?: string;    // Hash SHA-256 sobre canonicalJson(value)
  toRedacted(): Readonly<Record<string, unknown>>;
}
```

---

## 4. Diseño Interno de Módulos

Estructura propuesta en `packages/level-1/core-config/`:
```text
packages/level-1/core-config/
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts                # Barrel público (exports estables)
│   ├── types.ts                # Contratos, ConfigError, ConfigSchema, ResolvedConfig
│   ├── env-resolver.ts         # resolveEnvironment() y reglas de normalización
│   ├── merge.ts                # mergeConfigLayers() con guardas anti-proto-pollution
│   ├── redactor.ts             # redactConfig() combinando flags secret + redactObject
│   ├── validator.ts            # validateAndCoerceConfig() y congelación profunda
│   └── loader.ts               # loadConfig() orquestando fuentes, fusión, entorno y validación
└── tests/
    └── core-config.test.ts     # Pruebas unitarias e invariantes de seguridad
```

### Decisiones Técnicas Clave
1. **Fusión jerárquica (`merge.ts`):**
   - Ordenación determinista por `priority` ascendente (desempate por `sourceId` lexicográfico).
   - Rechazo explícito de claves prohibidas (`__proto__`, `constructor`, `prototype`) con `CONFIG_FORBIDDEN_KEY`.
   - Los objetos planos se fusionan recursivamente; los arreglos y valores primitivos se reemplazan por la capa de mayor precedencia.
2. **Ocultación de secretos (`redactor.ts`):**
   - Doble barrera: cualquier campo marcado con `secret: true` en el esquema o coincidente con patrones sensibles (`PatternIndex`) se reemplaza por `"[REDACTED]"`.
   - Se aplica `redactObject` de `@lexsank/core-canonical` como red de seguridad final contra tokens JWT, Bearer o PEM incrustados en strings.
   - Los mensajes de error de `validator.ts` jamás interpolan el valor crudo de un campo sensible.
3. **Resolución de entornos (`env-resolver.ts`):**
   - Normaliza alias comunes (`dev` → `development`, `prod` → `production`, `stage` → `staging`).
   - En ausencia de valor, aplica un `fallback` explícito y controlado (por defecto `development`).
   - En `production`, puede exigir reglas estrictas (`strictValidation: true`) que impidan valores por defecto inseguros en campos marcados como críticos.

---

## 5. Plan de Desarrollo por Fases

### Fase 1 — Esqueleto del Paquete y Contratos Base
- Crear `packages/level-1/core-config` con `package.json`, `tsconfig.json` (extendiendo `tsconfig.base.json`) y firma estándar de LexSank.
- Implementar `src/types.ts` con `ConfigError`, `ConfigIssue`, `ConfigSource`, `ConfigSchema`, `EnvironmentResolution` y `ResolvedConfig`.
- Registrar el paquete en `build:v020` del `package.json` raíz y verificar `npm run audit:arch`.

### Fase 2 — Resolución de Entornos y Fusión Jerárquica Segura
- Implementar `src/env-resolver.ts` con normalización determinista y validación de entorno.
- Implementar `src/merge.ts` con ordenación por prioridad, fusión profunda inmutable y bloqueo estricto de `__proto__`, `constructor` y `prototype`.
- Agregar pruebas unitarias para conflictos de fusión, precedencia y vectores de *prototype pollution*.

### Fase 3 — Validación Tipada y Coerción Segura
- Implementar `src/validator.ts` con soporte para `string`, `number`, `boolean`, `enum`, `object` anidado y `array`.
- Garantizar coerción explícita desde fuentes tipo string (ej. variables de entorno) sin conversiones implícitas peligrosas (`NaN`, strings vacíos tratados como `0`).
- Implementar congelación profunda (`deepFreeze`) del resultado validado.

### Fase 4 — Ocultación de Secretos y Auditoría de Fugas
- Implementar `src/redactor.ts` integrando metadatos `secret: true`, `PatternIndex` y `redactObject` de `@lexsank/core-canonical`.
- Verificar que `ConfigError`, `toRedacted()` y cualquier salida de diagnóstico no filtren secretos en claro bajo ningún escenario de fallo.

### Fase 5 — Orquestador `loadConfig()` e Integración con Nivel 0
- Implementar `src/loader.ts` respetando `ExecutionContext`, `AbortSignal`, `ClockProvider` y generación opcional de `digestHex` canónico.
- Exportar la superficie pública en `src/index.ts`.

### Fase 6 — Pruebas, Gobernanza y Validación Final
- Completar `tests/core-config.test.ts` cubriendo: carga feliz, fusión jerárquica multi-capa, errores agregados de validación, coerción, redacción de secretos, resolución de entornos y determinismo con `ManualClock`.
- Ejecutar `npm run audit:arch`, `npm run build:v020`, `npm run typecheck` y las pruebas del paquete.

---

## 6. Criterios de Aceptación
- [ ] Cero dependencias externas y cero importaciones de módulos nativos de Node.js.
- [ ] Sin importaciones cruzadas hacia otros paquetes de Nivel 1.
- [ ] Todas las operaciones falibles devuelven `Result<T, ConfigError>` sin excepciones no controladas.
- [ ] Ningún valor marcado como `secret: true` ni patrón sensible (JWT/Bearer/PEM) aparece en `toRedacted()` ni en `ConfigError.issues`.
- [ ] Uso exclusivo de `ClockProvider` para marcas temporales y de `canonicalJson`/`canonicalEquals` para comparaciones y hashes.
- [ ] Cobertura completa de pruebas unitarias y aprobación de `npm run audit:arch`.
