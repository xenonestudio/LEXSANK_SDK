# Arquitectura, Contratos, Límites y Plan de Desarrollo: @lexsank/core-store

**Fecha:** 2026-12-29  
**Módulo:** `@lexsank/core-store`  
**Nivel:** Nivel 1 (Sin dependencias externas ni módulos nativos)

---

## 1\. Visión General y Arquitectura

`@lexsank/core-store` provee abstracciones de almacenamiento de estado deterministas, ligeras y portables para el ecosistema LexSank. Está diseñado bajo el **Nivel 1**, lo que garantiza que opera de manera puramente isomórfica y autocontenida, sin dependencias de terceros ni módulos nativos de Node.js, permitiendo su ejecución tanto en entornos de servidor como en edge y navegadores.

### Componentes Arquitectónicos

1. **Storage Engine Abstraction (`StoreEngine`):** Interfaz genérica para operaciones de lectura/escritura atómicas sobre claves/valores o colecciones indexadas.  
2. **Control de Concurrencia Optimista (OCC):** Mecanismo de control basado en versiones (`version` o `etag`) para prevenir condiciones de carrera en actualizaciones concurrentes.  
3. **Indexación Determinista:** Sistema de índices secundarios basados en funciones de proyección puras y ordenamiento lexicográfico/numérico determinista.  
4. **Soporte WAL (Write-Ahead Logging) y Outbox:** Registro previo de transacciones para durabilidad y patrón Outbox para entrega garantizada de eventos y mutaciones.

---

## 2\. Contratos e Interfaces (TypeScript)

```ts
export interface StoreRecord<T = unknown> {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly data: T;
}

export interface StoreTransaction {
  put<T>(collection: string, record: StoreRecord<T>): Promise<void>;
  delete(collection: string, id: string, expectedVersion: number): Promise<void>;
}

export interface ICoreStore {
  get<T>(collection: string, id: string): Promise<StoreRecord<T> | null>;
  transact(fn: (tx: StoreTransaction) => Promise<void>): Promise<void>;
  query<T>(collection: string, indexName: string, queryValue: unknown): Promise<readonly StoreRecord<T>[]>;
}
```

---

## 3\. Límites de Capa (Layer Boundaries)

- **Capa 0 (Runtime / Primitivas Base):** Tipos de datos inmutables, utilidades de serialización determinista (JSON canónico) y hashing.  
- **Capa 1 (`@lexsank/core-store`):** Abstracciones de almacenamiento, OCC, WAL, Outbox y motor de índices en memoria/disco virtual.  
- **Capa 2 (Motores de Persistencia Concretos):** Adaptadores específicos (IndexedDB, FileSystem local, memoria RAM efímera).  
- **Capa 3 (Aplicación y Dominio LexSank):** Modelos de negocio, sincronización y agregados de dominio.

---

## 4\. Plan de Desarrollo

| Fase | Hito | Descripción | Estado |
| :---- | :---- | :---- | :---- |
| **Fase 1** | Especificación y Contratos | Definición de interfaces inmutables, OCC y contratos de WAL. | **Completado (2026-12-29)** |
| **Fase 2** | Motor de WAL & Outbox | Implementación de registro de operaciones append-only y patrón outbox. | En Progreso |
| **Fase 3** | Indexación Determinista | Índices secundarios sobre colecciones con ordenamiento estricto. | Planeado |
| **Fase 4** | Suite de Pruebas Unitarias | Cobertura total de pruebas de concurrencia y tolerancia a fallos. | Planeado |
| **Fase 5** | Publicación y Estabilización | Auditoría de Cero Dependencias y empaquetado final. | Planeado |

\---

## 5\. Actualización Arquitectónica Cruzada (2026-12-29)

### 5.1 Delimitación y Dependencias Cruzadas

* Los cálculos de hashing/integrity digests y etags criptográficos se delegan a `@lexsank/core-crypto` (sin reimplementar primitivas criptográficas en `core-store`).  
* La evaluación de políticas de acceso o expresiones dinámicas se delega a `@lexsank/core-policy` y `@lexsank/core-eval`, respectivamente.

### 5.2 Contratos Unificados (`Result` y `ClockProvider`)

Las interfaces de almacenamiento unifican el manejo explícito de errores con `Result<T, StoreError>` (`@lexsank/core-kernel`) y marcas temporales deterministas con `ClockProvider` (`@lexsank/core-time`).  
`import type { Result } from "@lexsank/core-kernel";`  
`import type { ClockProvider } from "@lexsank/core-time";`

`export interface StoreOptions {`  
  `readonly clock?: ClockProvider;`  
  `readonly limits?: StorePerformanceBounds;`  
  `readonly signal?: AbortSignal;`  
`}`

### 5.3 Cotas de Rendimiento por Defecto

| Parámetro | Valor por defecto | Descripción |
| :---- | :---- | :---- |
| `maxRecordBytes` | `1048576` (1 MiB) | Tamaño máximo serializado por registro |
| `maxBatchOps` | `500` | Operaciones máximas por transacción `transact` |
| `maxQueryLimit` | `1000` | Resultados máximos devueltos por `query` |
| `walFlushIntervalMs` | `100` ms | Intervalo por defecto de volcado WAL |
| `queryTimeoutMs` | `2000` ms | Timeout cooperativo de lectura/transacción |

