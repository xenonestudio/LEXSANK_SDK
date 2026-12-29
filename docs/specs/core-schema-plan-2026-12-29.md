<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura, Contratos, Límites de Capa y Plan de Desarrollo — `@lexsank/core-schema`

**Proyecto:** `LEXSANK_SDK` (`packages/level-1/core-schema`)
**Capa:** Nivel 1 — Dominio Puro
**Versión objetivo:** `0.3.0` (extensión sobre base `v0.2.0`)
**Fecha:** 2026-12-29
**Carpeta Drive:** `lexsank_nexus`
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz

---

## 1. Propósito y Alcance

`@lexsank/core-schema` es el módulo de Nivel 1 encargado de proveer:

1. **Definición de esquemas tipados** (constructores declarativos e inmutables con inferencia estática de TypeScript 5+ bajo `strict: true`, `exactOptionalPropertyTypes: true` y `noUncheckedIndexedAccess: true`).
2. **Validación de datos en tiempo de ejecución** determinista, sin efectos secundarios ni excepciones no controladas, retornando `Result<T, SchemaValidationError>`.
3. **Transformación y coerción segura de tipos** (normalización, recorte, parseo explícito de fechas/números/`BigInt`, proyección de campos permitidos y eliminación de claves no declaradas).
4. **Coherencia de contratos en Nivel 1** (verificación de compatibilidad de versiones de esquema, huellas canónicas SHA-256 opcionales vía puerto, y validación de `EventEnvelope`/DTOs de entrada/salida).

**Restricción fundacional inviolable:** cero dependencias externas y cero módulos nativos (solo ECMAScript 2022+ y primitivas de Nivel 0 del propio `LEXSANK_SDK`).

---

## 2. Límites de Capa y Reglas de Aislamiento

```mermaid
flowchart TD
  L2["Nivel 2 — Adaptadores y Puentes (packages/adapters/*)\napp-shell | persistence | sockets-*"]
  L1_S["Nivel 1 — @lexsank/core-schema\n(sin imports a otros paquetes de Nivel 1)"]
  L1_O["Nivel 1 — Otros dominios hermanos\n(auth | rbac | profile | currency | relations | ...)"]
  L0["Nivel 0 — Núcleo Fundacional (packages/level-0/*)\ncore-kernel | core-canonical | core-time | core-patterns"]

  L2 --> L1_S
  L2 --> L1_O
  L2 --> L0
  L1_S --> L0
  L1_O --> L0
```

### 2.1. Dependencias Permitidas (Exclusivamente Nivel 0)
- `@lexsank/core-kernel`: `Result<T, E>`, `ok`, `err`, `KernelError`, `ExecutionContext`.
- `@lexsank/core-canonical`: `canonicalJson`, `canonicalEquals`, `redactObject` (para huellas de contrato, comparación profunda y sanitización de payloads en errores).
- `@lexsank/core-time`: `ClockProvider` (solo si se requiere sellar metadatos de compilación/registro; prohibido `Date.now()` o `new Date()` directo).
- `@lexsank/core-patterns`: `matchesPattern` (solo si se habilita validación opcional de rutas/tópicos con comodines).

### 2.2. Prohibiciones Estrictas
- **Prohibido** importar paquetes hermanos de Nivel 1 (`core-auth`, `core-rbac`, `core-profile`, `core-currency`, etc.). La composición de esquemas entre dominios se realiza en Nivel 2 (`@lexsank/app-shell` o adaptadores).
- **Prohibido** usar dependencias de npm de terceros (`zod`, `ajv`, `valibot`, `io-ts`, etc.) o módulos nativos de Node.js (`node:fs`, `node:crypto`, `node:buffer`, etc.).
- **Prohibido** el uso de `any`, `eval`, `new Function` o compilación dinámica de código (compatibilidad estricta con CSP y runtimes Edge/Web/Android).
- **Prohibido** el uso de `JSON.stringify` directo fuera de `@lexsank/core-canonical`.
- **Prohibido** lanzar excepciones en operaciones de validación o transformación; todo fallo se modela explícitamente como `err(SchemaValidationError)`.

---

## 3. Arquitectura Interna del Paquete

```text
packages/level-1/core-schema/
├── package.json
├── tsconfig.json              # composite: true, strict: true, references a level-0
├── src/
│   ├── index.ts               # Barril público exportando tipos, builders y utilidades
│   ├── errors.ts              # SchemaValidationError, SchemaIssue, códigos estandarizados
│   ├── types.ts               # Schema<T>, Infer<S>, ParseOptions, ValidationContext
│   ├── guards.ts              # Defensas anti-prototype-pollution y límites de profundidad/tamaño
│   ├── primitives.ts          # string, number, bigint, boolean, literal, enum, null, unknown
│   ├── combinators.ts         # object, array, tuple, record, union, discriminatedUnion, optional, nullable
│   ├── transforms.ts          # pipe, transform, coerce, defaultValue, refine, readonly
│   ├── contract.ts            # ContractSchema<TIn, TOut>, versionado, canonicalHash y compatibilidad
│   └── metadata.ts            # Exportación declarativa de descriptor JSON (sin JSON Schema externo obligatorio)
└── test/
    ├── primitives.test.ts
    ├── combinators.test.ts
    ├── security-bounds.test.ts
    └── contract.test.ts
```

---

## 4. Contratos Públicos Clave

### 4.1. Errores Estandarizados (`errors.ts`)
- `SchemaIssue`:
  - `readonly path: readonly (string | number)[]`
  - `readonly code: SchemaIssueCode` (`"INVALID_TYPE" | "TOO_SMALL" | "TOO_BIG" | "INVALID_FORMAT" | "UNKNOWN_KEY" | "DEPTH_EXCEEDED" | "NODES_EXCEEDED" | "FORBIDDEN_KEY" | "REFINEMENT_FAILED" | "TRANSFORM_FAILED" | "CONTRACT_MISMATCH"`)
  - `readonly message: string`
  - `readonly expected?: string`
  - `readonly received?: string`
- `SchemaValidationError extends KernelError`:
  - `readonly issues: readonly SchemaIssue[]`
  - `readonly schemaId?: string`
  - `readonly schemaVersion?: string`
  - Los valores incluidos en `details` pasan siempre por `redactObject` para evitar fuga de PII o secretos en logs.

### 4.2. Contrato Base de Esquema (`types.ts`)
```ts
export interface ParseOptions {
  readonly maxDepth?: number;        // Por defecto: 32
  readonly maxNodes?: number;        // Por defecto: 10_000
  readonly maxArrayLength?: number;  // Por defecto: 1_000
  readonly maxKeys?: number;         // Por defecto: 500
  readonly unknownKeys?: "strip" | "reject" | "passthrough"; // Por defecto: "reject"
  readonly abortEarly?: boolean;     // Por defecto: false
  readonly redactErrors?: boolean;   // Por defecto: true
  readonly context?: ExecutionContext;
}

export interface Schema<TOut, TIn = unknown> {
  readonly id?: string;
  readonly version?: string;
  readonly kind: SchemaKind;
  parse(input: TIn, options?: ParseOptions): Result<TOut, SchemaValidationError>;
  safeAssert(input: unknown, options?: ParseOptions): input is TOut;
  describe(): SchemaDescriptor;
}

export type Infer<S extends Schema<unknown, unknown>> =
  S extends Schema<infer TOut, unknown> ? TOut : never;
```

### 4.3. Defensas de Seguridad en Tiempo de Ejecución (`guards.ts`)
1. **Bloqueo de contaminación de prototipos:** rechazo inmediato de claves `__proto__`, `constructor` y `prototype` (`FORBIDDEN_KEY`).
2. **Límites anti-DoS estructurales:** control estricto de `maxDepth`, `maxNodes`, `maxArrayLength` y `maxKeys`.
3. **Detección de ciclos:** seguimiento mediante `WeakSet<object>` para evitar recursión infinita ante referencias circulares.
4. **Control de regex (anti-ReDoS):** formatos comunes (`uuid`, `email`, `iso-date`, `hex`, `semver`) validados mediante parsers deterministas de complejidad $O(n)$ o expresiones ancladas lineales.

### 4.4. Transformaciones y Coerción (`transforms.ts`)
- `pipe(a, b)`: encadena validación/transformación de forma pura.
- `transform(schema, fn)`: transforma `TOut -> TNext` capturando errores y devolviendo `TRANSFORM_FAILED`.
- `refine(schema, predicate, message)`: aplica invariantes de dominio sobre el valor ya tipado.
- `coerce.number()`, `coerce.boolean()`, `coerce.bigint()`: conversiones explícitas y estrictas (por ejemplo, `""` o `NaN`/`Infinity` se rechazan).
- `withDefault(schema, fallback)`: aplica valor por defecto únicamente cuando la entrada es `undefined`.

### 4.5. Coherencia de Contratos (`contract.ts`)
- `defineContract({ id, version, input, output })`: agrupa versión, esquema de entrada y esquema de salida.
- `computeContractDescriptorHash(contract)`: serializa el `SchemaDescriptor` con `canonicalJson` (determinismo bit a bit independiente del orden de propiedades).
- `checkCompatibility(prevDescriptor, nextDescriptor)`: valida reglas mínimas de compatibilidad hacia atrás (campos requeridos añadidos, estrechamiento de tipos o eliminación de variantes de unión) y reporta `CONTRACT_MISMATCH`.

---

## 5. Plan de Desarrollo por Fases

| Fase | Entregables | Criterio de Aceptación |
| :--- | :--- | :--- |
| **Fase 1 — Base y Seguridad** | `package.json`, `tsconfig.json`, `errors.ts`, `types.ts`, `guards.ts` | Compilación limpia con `tsc -b`, cero imports prohibidos y rechazo verificado de `__proto__`, ciclos y exceso de profundidad. |
| **Fase 2 — Primitivas y Combinadores** | `primitives.ts`, `combinators.ts` (`object`, `array`, `tuple`, `record`, `union`, `discriminatedUnion`) | Inferencia estática exacta (`Infer<S>`) bajo `exactOptionalPropertyTypes: true` y `noUncheckedIndexedAccess: true`. |
| **Fase 3 — Transformaciones y Coerción** | `transforms.ts` (`pipe`, `transform`, `refine`, `coerce`, `withDefault`) | 100% de errores retornados vía `Result<T, SchemaValidationError>` sin excepciones no controladas y con `redactObject`. |
| **Fase 4 — Coherencia de Contratos** | `contract.ts`, `metadata.ts`, `index.ts` | Serialización canónica estable con `canonicalJson` y pruebas de detección de cambios incompatibles entre versiones. |
| **Fase 5 — Auditoría y Pruebas** | Suite unitaria + escenarios adversariales (DoS estructural, PII, prototipos, BigInt, Unicode) | `0` dependencias externas, `0` módulos nativos, `0` acoplamientos cruzados en Nivel 1 y `100%` de pruebas aprobadas. |

---

## 6. Matriz de Riesgos y Mitigaciones

- **Riesgo:** ReDoS por validaciones de formato en entradas hostiles.
  **Mitigación:** parsers lineales $O(n)$ para formatos estándar y longitud máxima obligatoria en `string({ max })`.
- **Riesgo:** Agotamiento de pila o memoria con payloads profundamente anidados.
  **Mitigación:** `maxDepth = 32`, `maxNodes = 10_000` y detección de ciclos con `WeakSet`.
- **Riesgo:** Fuga de secretos en mensajes de error de validación.
  **Mitigación:** `redactErrors: true` por defecto apoyado en `redactObject` de `@lexsank/core-canonical`.
- **Riesgo:** Ruptura silenciosa de contratos entre paquetes de Nivel 1 y adaptadores de Nivel 2.
  **Mitigación:** `defineContract` + `checkCompatibility` y exportación de `SchemaDescriptor` canónico.
