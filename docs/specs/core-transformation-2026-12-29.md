# Arquitectura, Contratos, Límites de Capa y Plan de Desarrollo: `@lexsank/core-transformation`

**Fecha:** 2026-12-29  
**Paquete:** `@lexsank/core-transformation`  
**Capa:** Nivel 1 (Core Puro / Determinista)  
**Restricciones de entorno:** Sin dependencias externas ni módulos nativos (`node:*`, APIs del navegador o DOM).

---

## 1. Resumen Ejecutivo y Propósito

`@lexsank/core-transformation` es el núcleo de Nivel 1 de LexSank Nexus encargado de ejecutar transformaciones de datos puras, deterministas e inmutables. Su objetivo es proporcionar un motor ligero y predecible para:

1. **Composición determinista de datos:** Encadenar funciones puras y operadores de mapeo/proyección garantizando que ante las mismas entradas siempre se produzca exactamente la misma salida.
2. **Ejecución de tuberías inmutables (`pipelines`):** Ejecutar secuencias ordenadas de pasos (`stages`) sin mutar el estado de entrada ni depender de efectos secundarios ocultos.
3. **Transformación segura de esquemas:** Reestructurar, renombrar, filtrar y normalizar objetos entre formatos de origen y destino de forma tipada y controlada.
4. **Validación de integridad en Nivel 1:** Verificar invariantes estructurales, tipos en tiempo de ejecución y reglas de consistencia antes y después de cada etapa de transformación.

---

## 2. Arquitectura del Módulo

La arquitectura sigue un diseño modular basado en flujos de datos unidireccionales y funciones puras.

### 2.1 Estructura de Directorios Propuesta

```text
packages/core-transformation/
├── src/
│   ├── index.ts                 # Exportaciones públicas y contratos base
│   ├── types.ts                 # Tipos inmutables, Result, Diagnostic e interfaces
│   ├── pipeline/
│   │   ├── builder.ts           # Constructor fluido de tuberías inmutables
│   │   └── runner.ts            # Ejecutor determinista paso a paso
│   ├── schema/
│   │   ├── mapper.ts            # Mapeo y proyección segura entre esquemas
│   │   └── normalizer.ts        # Normalización canónica (claves, nulos, defaults)
│   ├── validation/
│   │   ├── integrity.ts         # Validadores de integridad y pre/post condiciones
│   │   └── guards.ts            # Type guards puros en tiempo de ejecución
│   └── utils/
│       └── immutability.ts      # Clonación/congelación profunda segura (sin ciclos)
└── tests/
    ├── pipeline.test.ts
    ├── schema-mapper.test.ts
    └── integrity.test.ts
```

### 2.2 Componentes Principales

- **`PipelineBuilder`:** Permite componer etapas de transformación de manera declarativa. Cada método retorna una nueva instancia de la tubería sin modificar la anterior.
- **`PipelineRunner`:** Ejecuta cada etapa de forma secuencial y síncrona sobre una copia inmutable (`deepFreeze`) del contexto o entrada. Recopila diagnósticos estructurados y detiene la ejecución ante un fallo crítico según la política configurada (`fail-fast` o `collect-errors`).
- **`SchemaMapper`:** Aplica reglas declarativas de transformación (selección, renombrado, conversión de valores y valores por defecto) entre un esquema fuente y uno destino.
- **`IntegrityValidator`:** Evalúa invariantes de dominio y estructura en fronteras de entrada, etapas intermedias y salida final.

---

## 3. Contratos e Interfaces (TypeScript)

```typescript
/** Resultado discriminado puro para evitar excepciones no controladas. */
export type Result<T, E = TransformationError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type ErrorSeverity = 'WARNING' | 'ERROR' | 'FATAL';

export interface TransformationError {
  readonly code: string;
  readonly stage: string;
  readonly message: string;
  readonly path?: readonly string[];
  readonly severity: ErrorSeverity;
}

/** Contrato de una etapa pura dentro de una tubería. */
export interface TransformationStage<TIn, TOut> {
  readonly id: string;
  readonly description?: string;
  readonly transform: (input: Readonly<TIn>, context: Readonly<ExecutionContext>) => Result<TOut>;
}

/** Contexto determinista e inmutable inyectado en cada etapa. */
export interface ExecutionContext {
  readonly pipelineId: string;
  readonly correlationId?: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

/** Política de ejecución de la tubería. */
export interface PipelineOptions {
  readonly mode: 'fail-fast' | 'collect-errors';
  readonly enforceImmutability?: boolean;
  readonly validateBoundaries?: boolean;
}

/** Resultado completo de la ejecución de una tubería. */
export interface PipelineResult<TOut> {
  readonly ok: boolean;
  readonly value?: TOut;
  readonly errors: readonly TransformationError[];
  readonly executedStages: readonly string[];
}

/** Regla de integridad para validación en Nivel 1. */
export interface IntegrityRule<T> {
  readonly id: string;
  readonly check: (value: Readonly<T>) => Result<void>;
}

/** Definición de tubería inmutable. */
export interface TransformationPipeline<TIn, TOut> {
  readonly id: string;
  pipe<TNext>(stage: TransformationStage<TOut, TNext>): TransformationPipeline<TIn, TNext>;
  validate(rule: IntegrityRule<TOut>): TransformationPipeline<TIn, TOut>;
  execute(input: TIn, options?: PipelineOptions): PipelineResult<TOut>;
}
```

---

## 4. Límites de Capa (Nivel 1)

### 4.1 Responsabilidades Permitidas (Dentro de Nivel 1)
- Composición de funciones puras y tuberías síncronas.
- Clonación y congelación segura de estructuras de datos en memoria.
- Mapeo, proyección, filtrado y normalización determinista de objetos y arreglos.
- Validación de tipos, nulabilidad, rangos, formatos y referencias internas.
- Retorno de errores estructurados mediante `Result<T, E>`.

### 4.2 Prohibiciones Estrictas (Fuera de Nivel 1)
- **Cero dependencias externas:** No importar librerías de terceros en `dependencies`.
- **Cero módulos nativos:** Prohibido el uso de `fs`, `path`, `crypto`, `http`, `process`, `Buffer`, etc.
- **Cero I/O y efectos secundarios:** No realizar llamadas de red, lecturas de disco, acceso a bases de datos ni mutaciones globales.
- **Cero no-determinismo:** Prohibido depender de `Date.now()`, `Math.random()` o variables de entorno dentro de las etapas del núcleo (cualquier dato variable debe entrar explícitamente por `input` o `context`).
- **Cero acoplamiento a capas superiores:** No conocer detalles de `@lexsank/core-ai`, `@lexsank/core-sync`, `@lexsank/core-worker` ni capas de UI o infraestructura.

---

## 5. Plan de Desarrollo

### Fase 1: Fundaciones y Contratos Base
- Inicializar la estructura del paquete `@lexsank/core-transformation` con TypeScript estricto (`strict: true`, `noImplicitAny: true`).
- Definir `Result<T, E>`, `TransformationError`, `TransformationStage`, `ExecutionContext` y `PipelineOptions`.
- Implementar utilidades puras de inmutabilidad (`deepFreeze`, `safeClone`) con detección de referencias circulares.

### Fase 2: Motor de Tuberías Inmutables
- Implementar `PipelineBuilder` con encadenamiento inmutable (`pipe`, `validate`).
- Implementar `PipelineRunner` soportando modos `fail-fast` y `collect-errors`.
- Registrar el orden exacto de etapas ejecutadas (`executedStages`) y propagar errores con trazabilidad de ruta (`path`).

### Fase 3: Transformación Segura de Esquemas
- Implementar `SchemaMapper` para proyección, renombrado de propiedades, valores por defecto y conversiones puras.
- Implementar `normalizer` para limpieza determinista de campos opcionales, claves ordenadas y representación canónica.
- Asegurar rechazo controlado de propiedades prohibidas (protección contra *prototype pollution*: `__proto__`, `constructor`, `prototype`).

### Fase 4: Validación de Integridad en Nivel 1
- Implementar `IntegrityValidator` con soporte para precondiciones, postcondiciones y reglas compuestas (`allOf`, `anyOf`).
- Agregar *type guards* puros para primitivos, objetos planos, arreglos y registros tipados.

### Fase 5: Pruebas y Verificación de Límites
- Escribir pruebas unitarias deterministas (sin mocks de I/O).
- Verificar inmutabilidad real (la entrada original nunca cambia tras ejecutar una tubería).
- Añadir verificación estática de límites de capa (confirmar cero dependencias externas y cero importaciones nativas).

---

## 6. Criterios de Aceptación

1. El paquete compila en modo estricto sin errores ni advertencias.
2. `package.json` declara cero dependencias de tiempo de ejecución (`dependencies: {}`).
3. No existe ninguna importación de módulos nativos de Node.js ni APIs globales no deterministas.
4. Ejecutar una misma tubería dos veces con la misma entrada produce salidas estructuralmente idénticas.
5. Ninguna etapa puede mutar el objeto de entrada ni contaminar el prototipo global.
6. Todos los fallos de transformación o validación se retornan como objetos `TransformationError` estructurados.
