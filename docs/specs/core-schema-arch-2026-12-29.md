<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura, Contratos, Límites y Plan de Desarrollo: @lexsank/core-schema

**Fecha:** 2026-12-29  
**Módulo:** `@lexsank/core-schema`  
**Nivel:** Nivel 1 (Dominios Puros — Sin dependencias externas ni módulos nativos)  
**Proyecto:** LexSank Nexus (`LEXSANK_SDK`)

---

## 1. Visión General y Arquitectura

`@lexsank/core-schema` provee el motor de **validación estructural**, **serialización de contratos** y **evolución de esquemas** determinista, ligero e isomórfico para el ecosistema LexSank. Opera bajo las reglas de pureza de Nivel 1: cero dependencias externas de npm, cero módulos nativos de Node.js y compatibilidad total con entornos de servidor, edge y navegadores.

### Principios de Diseño

1. **Cero dependencias externas:** Solo ECMAScript 2022+ y primitivas de Nivel 0 (`@lexsank/core-kernel`, `@lexsank/core-canonical`, `@lexsank/core-time`).
2. **Errores explícitos (`Result<T, E>`):** Ninguna validación, serialización o migración lanza excepciones no controladas.
3. **Determinismo y seguridad estructural:** Protección estricta contra contaminación de prototipos (`__proto__`, `constructor`, `prototype`), límites de profundidad/tamaño y serialización canónica.
4. **Evolución compatible y auditable:** Registro de versiones semánticas de esquema, detección de cambios incompatibles y ejecución determinista de migraciones encadenadas.

### Componentes Arquitectónicos

1. **Motor de Validación Estructural (`SchemaValidator`):**
   - Evaluación recursiva acotada (`maxDepth`, `maxNodes`, `maxArrayLength`) sobre definiciones declarativas de esquema.
   - Soporte para primitivas, objetos, arreglos, tuplas, uniones discriminadas, literales, restricciones numéricas/de longitud y campos opcionales/anulables.
   - Colecta de múltiples incidencias con rutas JSON (`path`) precisas y códigos tipados.
2. **Serialización de Contratos (`ContractSerializer`):**
   - Codificación y decodificación determinista de payloads validados mediante `canonicalJson` y verificación de integridad por versión de contrato.
   - Envoltura estándar de contrato (`ContractEnvelope`) con identificador, versión de esquema, checksum opcional y marca de tiempo inyectada vía `ClockProvider`.
   - Políticas explícitas de manejo de campos desconocidos (`strip`, `reject`, `passthrough`).
3. **Registro y Evolución de Esquemas (`SchemaRegistry` / `SchemaMigrator`):**
   - Almacenamiento versionado en memoria de definiciones de esquema (`schemaId` + `SchemaVersion`).
   - Cadena determinista de migradores (`up` / `down` opcional) entre versiones consecutivas o declaradas.
   - Clasificador de compatibilidad entre revisiones: `BACKWARD`, `FORWARD`, `FULL` y `BREAKING`.

---

## 2. Estructura de Directorios Sugerida

```text
packages/level-1/core-schema/
├── package.json
├── tsconfig.json
├── README.md
├── src/
│   ├── index.ts                # Punto de entrada y exports públicos
│   ├── errors.ts               # Códigos y fábrica de SchemaError
│   ├── types/
│   │   ├── schema.types.ts     # AST declarativo de esquemas y restricciones
│   │   ├── contract.types.ts   # Envolturas, serialización y políticas de campos
│   │   └── evolution.types.ts  # Versionado, compatibilidad y migraciones
│   ├── validator/
│   │   ├── validator.ts        # Motor recursivo con límites anti-DoS
│   │   └── guards.ts           # Bloqueo de claves peligrosas (__proto__, etc.)
│   ├── serializer/
│   │   └── serializer.ts       # Serialización/deserialización canónica de contratos
│   └── evolution/
│       ├── registry.ts         # SchemaRegistry versionado
│       ├── compatibility.ts    # Detección de compatibilidad entre versiones
│       └── migrator.ts         # Planificador y ejecutor de migraciones
└── tests/
    ├── validator.test.ts
    ├── serializer.test.ts
    └── evolution.test.ts
```

---

## 3. Contratos e Interfaces (TypeScript)

```typescript
import type { Result } from "@lexsank/core-kernel";

export type SchemaVersion = `${number}.${number}.${number}`;

export type UnknownFieldPolicy = "reject" | "strip" | "passthrough";

export type CompatibilityMode = "BACKWARD" | "FORWARD" | "FULL" | "BREAKING";

export interface SchemaLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxArrayLength: number;
  readonly maxStringLength: number;
}

export interface SchemaIssue {
  readonly path: string;
  readonly code:
    | "INVALID_TYPE"
    | "REQUIRED_FIELD"
    | "UNKNOWN_FIELD"
    | "CONSTRAINT_VIOLATION"
    | "UNSAFE_KEY"
    | "LIMIT_EXCEEDED"
    | "INVALID_DISCRIMINATOR";
  readonly message: string;
  readonly expected?: string;
  readonly received?: string;
}

export interface SchemaError {
  readonly code:
    | "SCHEMA_VALIDATION_FAILED"
    | "SCHEMA_SERIALIZATION_FAILED"
    | "SCHEMA_DESERIALIZATION_FAILED"
    | "SCHEMA_NOT_FOUND"
    | "SCHEMA_VERSION_CONFLICT"
    | "SCHEMA_MIGRATION_FAILED"
    | "SCHEMA_INCOMPATIBLE";
  readonly message: string;
  readonly schemaId?: string;
  readonly version?: SchemaVersion;
  readonly issues?: readonly SchemaIssue[];
}

export interface SchemaDefinition<T = unknown> {
  readonly id: string;
  readonly version: SchemaVersion;
  readonly title?: string;
  readonly node: SchemaNode;
  readonly unknownFields?: UnknownFieldPolicy;
  readonly _type?: T;
}

export type SchemaNode =
  | { readonly kind: "string"; readonly minLength?: number; readonly maxLength?: number; readonly enum?: readonly string[] }
  | { readonly kind: "number"; readonly min?: number; readonly max?: number; readonly integer?: boolean }
  | { readonly kind: "boolean" }
  | { readonly kind: "null" }
  | { readonly kind: "literal"; readonly value: string | number | boolean | null }
  | { readonly kind: "array"; readonly items: SchemaNode; readonly minItems?: number; readonly maxItems?: number }
  | {
      readonly kind: "object";
      readonly properties: Readonly<Record<string, { readonly schema: SchemaNode; readonly optional?: boolean }>>;
      readonly unknownFields?: UnknownFieldPolicy;
    }
  | { readonly kind: "union"; readonly discriminator: string; readonly variants: Readonly<Record<string, SchemaNode>> }
  | { readonly kind: "nullable"; readonly inner: SchemaNode };

export interface ValidationOptions {
  readonly limits?: Partial<SchemaLimits>;
  readonly unknownFields?: UnknownFieldPolicy;
  readonly abortEarly?: boolean;
}

export interface ContractEnvelope<T = unknown> {
  readonly schemaId: string;
  readonly schemaVersion: SchemaVersion;
  readonly serializedAt: string;
  readonly payload: T;
  readonly integrityHash?: string;
}

export interface SchemaMigration<TFrom = unknown, TTo = unknown> {
  readonly schemaId: string;
  readonly fromVersion: SchemaVersion;
  readonly toVersion: SchemaVersion;
  readonly compatibility: CompatibilityMode;
  readonly migrate: (input: TFrom) => Result<TTo, SchemaError>;
}

export interface ICoreSchema {
  validate<T>(schema: SchemaDefinition<T>, input: unknown, options?: ValidationOptions): Result<T, SchemaError>;
  serialize<T>(schema: SchemaDefinition<T>, value: T, serializedAt: string): Result<string, SchemaError>;
  deserialize<T>(schema: SchemaDefinition<T>, rawJson: string, options?: ValidationOptions): Result<ContractEnvelope<T>, SchemaError>;
  register<T>(schema: SchemaDefinition<T>): Result<void, SchemaError>;
  registerMigration<TFrom, TTo>(migration: SchemaMigration<TFrom, TTo>): Result<void, SchemaError>;
  evolve<T>(schemaId: string, fromVersion: SchemaVersion, toVersion: SchemaVersion, payload: unknown): Result<T, SchemaError>;
  checkCompatibility(previous: SchemaDefinition, next: SchemaDefinition): CompatibilityMode;
}
```

---

## 4. Límites de Capa (Layer Boundaries)

| Capa | Alcance | Permitido | Prohibido |
| :--- | :--- | :--- | :--- |
| **Capa 0 (Núcleo Fundacional)** | `@lexsank/core-kernel`, `@lexsank/core-canonical`, `@lexsank/core-time` | `Result<T, E>`, `canonicalJson`, `canonicalEquals`, `ClockProvider`, sanitización de claves peligrosas | Lógica de validación o versionado de contratos de dominio |
| **Capa 1 (`@lexsank/core-schema`)** | Motor de validación estructural, serialización de contratos, registro y evolución de esquemas | Funciones puras, estructuras acotadas en memoria, migradores deterministas | Dependencias npm externas, módulos nativos de Node.js, I/O de disco/red, `Date.now()` directo, acoplamiento con otros módulos hermanos de Nivel 1 |
| **Capa 2 (Adaptadores y Puentes)** | `@lexsank/app-shell`, adaptadores HTTP/WebSocket, persistencia SQLite/Postgres/MySQL | Carga de esquemas desde disco/BD, validación en fronteras de red, exportación JSON Schema / OpenAPI | Duplicar lógica de validación o bypass de `SchemaError` |
| **Capa 3 (Aplicación y Dominio)** | Contratos de negocio, eventos, formularios y pipelines LexSank | Definición de esquemas concretos, composición de migraciones de producto | Parseo ad-hoc sin validación de contrato en fronteras externas |

---

## 5. Plan de Desarrollo

| Fase | Hito | Descripción | Estado |
| :--- | :--- | :--- | :--- |
| **Fase 1** | Especificación y Contratos | Definición del AST de esquemas, `ContractEnvelope`, `SchemaError`, límites de capa e interfaz `ICoreSchema`. | Completado (2026-12-29) |
| **Fase 2** | Validador Estructural Seguro | Implementación de `SchemaValidator` con límites anti-DoS, políticas de campos desconocidos y protección contra `__proto__` / `constructor` / `prototype`. | En Progreso |
| **Fase 3** | Serializador de Contratos | Integración con `canonicalJson` y `ClockProvider` para codificación/decodificación determinista y verificación de versión. | Planeado |
| **Fase 4** | Registro y Evolución | Implementación de `SchemaRegistry`, clasificador de compatibilidad (`BACKWARD`/`FORWARD`/`FULL`/`BREAKING`) y `SchemaMigrator` encadenado. | Planeado |
| **Fase 5** | Suite de Pruebas y Auditoría | Pruebas unitarias y adversariales (payloads profundos, claves maliciosas, migraciones inválidas) y verificación de cero dependencias (`tsc -b`). | Planeado |

---

*LexSank - lexsank@lexsank.xyz - http://lexsank.xyz*
