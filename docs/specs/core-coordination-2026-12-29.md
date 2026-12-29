<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura y Plan de Desarrollo — `@lexsank/core-coordination`

**Paquete:** `@lexsank/core-coordination`  
**Capa:** Nivel 1 (`packages/level-1/core-coordination`)  
**Fecha:** 2026-12-29  
**Versión objetivo:** `0.1.0` (compatible con `LEXSANK_SDK v0.2.0`)  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz  

---

## 1. Resumen Ejecutivo

`@lexsank/core-coordination` define las primitivas y contratos agnósticos de **coordinación distribuida** dentro del **Nivel 1** del `LEXSANK_SDK`. Cubre tres pilares fundamentales:

1. **Bloqueo distribuido (*Distributed Locking*)** con *leases* acotados y *fencing tokens* monotónicos.
2. **Elección de líder (*Leader Election*)** determinista basada en términos (*terms*), *heartbeats* y renovación de *lease*.
3. **Consenso ligero (*Lightweight Consensus*)** orientado a coordinación de estado crítico (configuración, asignación de particiones, barreras) mediante votación por mayoría simple (*quorum*).

El paquete es **100% TypeScript puro**, **sin dependencias externas** y **sin módulos nativos**, garantizando portabilidad total en Node.js, navegadores, *edge runtimes* y entornos de prueba deterministas.

---

## 2. Posición en la Arquitectura y Límites de Capa

### 2.1 Dependencias Permitidas (solo Nivel 0)

Conforme a las reglas arquitectónicas de `LEXSANK_SDK`:

| Paquete de Nivel 0 | Uso en `@lexsank/core-coordination` |
| :--- | :--- |
| `@lexsank/core-kernel` | `Result<T, E>`, `ok`, `err`, `ExecutionContext`, `KernelError`, `createEventEnvelope` |
| `@lexsank/core-time` | `ClockProvider`, `FixedClock`, `ManualClock`, `createIdGenerator` |
| `@lexsank/core-canonical` | `canonicalJson`, `canonicalEquals` para hashing y comparación determinista de propuestas |
| `@lexsank/core-resilience` | `computeBackoffMs`, `abortableSleep` para reintentos cancelables y renovación de *leases* |
| `@lexsank/core-crypto` | `safeRandomBytes`, `digestHex` (opcional para *nonces* y firmas de propuesta) |

### 2.2 Prohibiciones Estrictas

- **Cero** dependencias externas de `npm` y **cero** módulos nativos (`node:fs`, `node:net`, `node:crypto`, etc.).
- **Cero** acoplamiento horizontal con otros paquetes de Nivel 1 (por ejemplo, `core-auth`, `core-audit`, `core-p2p`).
- **Cero** llamadas directas a `Date.now()` o `new Date()` (todo tiempo proviene de `ClockProvider`).
- **Cero** llamadas directas a `JSON.stringify` (usar `canonicalJson`).
- **Cero** uso de `any`. Compilación estricta con `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true` y `composite: true`.
- **Cero** I/O de red o persistencia concreta dentro del paquete; la red, Redis, SQLite/Postgres o Raft/etcd se inyectan mediante puertos/adaptadores en capas superiores.

---

## 3. Contratos Públicos y Tipos Base

### 3.1 Errores de Coordinación

```ts
import { KernelError } from "@lexsank/core-kernel";

export type CoordinationErrorCode =
  | "LOCK_ALREADY_HELD"
  | "LOCK_NOT_OWNED"
  | "LEASE_EXPIRED"
  | "FENCING_TOKEN_STALE"
  | "QUORUM_NOT_REACHED"
  | "TERM_OUTDATED"
  | "OPERATION_ABORTED"
  | "CAPACITY_EXCEEDED"
  | "INVALID_ARGUMENT";

export class CoordinationError extends KernelError {
  public constructor(
    code: CoordinationErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super({ code, message, statusCode: 409, ...(details ? { details } : {}) });
    this.name = "CoordinationError";
  }
}
```

### 3.2 Identificadores, *Leases* y *Fencing Tokens*

```ts
export type NodeId = string;
export type ResourceKey = string;
export type FencingToken = bigint;

export interface Lease {
  readonly resourceKey: ResourceKey;
  readonly ownerId: NodeId;
  readonly fencingToken: FencingToken;
  readonly acquiredAtMs: number;
  readonly expiresAtMs: number;
}
```

---

## 4. Diseño de Primitivas

### 4.1 Bloqueo Distribuido (`DistributedLockProvider`)

Permite exclusión mutua temporal sobre un `ResourceKey` con protección contra *split-brain* mediante `FencingToken` estrictamente creciente (`bigint`).

```ts
import { ExecutionContext, Result } from "@lexsank/core-kernel";

export interface LockAcquireInput {
  readonly resourceKey: ResourceKey;
  readonly ownerId: NodeId;
  readonly ttlMs: number;
}

export interface LockRenewInput {
  readonly lease: Lease;
  readonly ttlMs: number;
}

export interface DistributedLockProvider {
  acquire(input: LockAcquireInput, ctx: ExecutionContext): Promise<Result<Lease, CoordinationError>>;
  renew(input: LockRenewInput, ctx: ExecutionContext): Promise<Result<Lease, CoordinationError>>;
  release(lease: Lease, ctx: ExecutionContext): Promise<Result<void, CoordinationError>>;
  isHeld(resourceKey: ResourceKey, ctx: ExecutionContext): Promise<Result<boolean, CoordinationError>>;
}
```

**Garantías clave:**
- Toda adquisición válida incrementa el `fencingToken` de forma monotónica.
- `renew` y `release` validan tanto `ownerId` como `fencingToken` para evitar que un propietario expirado interfiera con un nuevo dueño.
- Respeta `ctx.signal` (`AbortSignal`) en todas las operaciones asíncronas.

### 4.2 Elección de Líder (`LeaderElector`)

Implementa una máquina de estados acotada para elección de líder por grupo (`electionGroup`).

- **Estados:** `"FOLLOWER" | "CANDIDATE" | "LEADER"`
- **Transiciones:**
  - `FOLLOWER -> CANDIDATE`: expiración del *lease* del líder actual o ausencia de *heartbeat*.
  - `CANDIDATE -> LEADER`: obtención de mayoría simple (`Math.floor(totalNodes / 2) + 1`) en el `term` vigente.
  - `LEADER -> FOLLOWER`: pérdida de quórum, recepción de un `term` mayor o cancelación por `AbortSignal`.

```ts
export type LeaderRole = "FOLLOWER" | "CANDIDATE" | "LEADER";

export interface ElectionSnapshot {
  readonly electionGroup: string;
  readonly nodeId: NodeId;
  readonly role: LeaderRole;
  readonly term: bigint;
  readonly leaderId?: NodeId;
  readonly leaseExpiresAtMs?: number;
}

export interface LeaderElector {
  getSnapshot(): ElectionSnapshot;
  tryAcquireLeadership(ctx: ExecutionContext): Promise<Result<ElectionSnapshot, CoordinationError>>;
  sendHeartbeat(ctx: ExecutionContext): Promise<Result<ElectionSnapshot, CoordinationError>>;
  stepDown(ctx: ExecutionContext): Promise<Result<ElectionSnapshot, CoordinationError>>;
}
```

### 4.3 Consenso Ligero (`LightweightConsensus`)

Orientado a decisiones pequeñas y de baja frecuencia (actualización de topología, *feature flags* críticos, reasignación de *shards*). No pretende reemplazar un log Raft completo.

```ts
export interface ConsensusProposal<T = unknown> {
  readonly proposalId: string;
  readonly term: bigint;
  readonly proposerId: NodeId;
  readonly payload: T;
  readonly payloadDigestHex: string;
}

export interface ConsensusVote {
  readonly proposalId: string;
  readonly term: bigint;
  readonly voterId: NodeId;
  readonly approved: boolean;
}

export interface ConsensusOutcome<T = unknown> {
  readonly proposalId: string;
  readonly term: bigint;
  readonly decided: boolean;
  readonly votesFor: number;
  readonly quorumRequired: number;
  readonly value?: T;
}

export interface ConsensusTransport {
  requestVotes<T>(
    proposal: ConsensusProposal<T>,
    ctx: ExecutionContext
  ): Promise<Result<readonly ConsensusVote[], CoordinationError>>;
}
```

**Reglas de quórum:**
- `quorumRequired = Math.floor(clusterSize / 2) + 1`.
- Los votos duplicados de un mismo `voterId` se ignoran (deduplicación por conjunto acotado).
- Las propuestas con `term` inferior al observado se rechazan con `TERM_OUTDATED`.

### 4.4 Adaptador en Memoria (`InMemoryCoordinationAdapter`)

Se incluirá una implementación determinista en memoria (con límites de capacidad configurables `maxLocks`, `maxGroups`, `maxProposals`) exclusivamente para:
- Pruebas unitarias y de integración con `FixedClock` / `ManualClock`.
- Simulación de contención, expiración de *leases*, *split-brain* y pérdida de quórum.

---

## 5. Estructura Propuesta del Paquete

```text
packages/level-1/core-coordination/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts
    ├── errors.ts
    ├── types.ts
    ├── lock.ts
    ├── leader-election.ts
    ├── consensus.ts
    └── adapters/
        └── in-memory.ts
```

---

## 6. Seguridad, Resiliencia y Determinismo

- **Estructuras acotadas:** todos los `Map`/`Set` internos en adaptadores en memoria deben tener límite máximo configurable para evitar agotamiento de memoria (DoS).
- **Limpieza de temporizadores:** cualquier bucle de renovación o *heartbeat* que use `abortableSleep` debe liberar recursos al dispararse `AbortSignal`.
- **Protección contra *stale writes*:** los consumidores deben validar el `fencingToken` antes de persistir cambios protegidos por un bloqueo.
- **Trazabilidad:** emitir eventos mediante `createEventEnvelope` de `@lexsank/core-kernel` al cambiar de rol (`FOLLOWER`, `CANDIDATE`, `LEADER`), adquirir/perder *leases* o decidir propuestas.

---

## 7. Plan de Desarrollo por Fases

### Fase 1 — Andamiaje y Contratos Base
- Crear `package.json` y `tsconfig.json` con `composite: true` y referencias estrictas a Nivel 0.
- Implementar `errors.ts` y `types.ts`.
- Verificar compilación limpia con `tsc -b`.

### Fase 2 — Bloqueo Distribuido y Adaptador en Memoria
- Implementar interfaces de `DistributedLockProvider` y helper de validación de `fencingToken`.
- Implementar `InMemoryLockProvider` con expiración determinista vía `ClockProvider` y cota `maxLocks`.
- Pruebas unitarias: adquisición exclusiva, expiración, renovación, liberación inválida y cancelación por `AbortSignal`.

### Fase 3 — Elección de Líder
- Implementar `LeaderElector` y su máquina de estados (`FOLLOWER` / `CANDIDATE` / `LEADER`).
- Integrar reintentos con `computeBackoffMs` y `abortableSleep`.
- Pruebas con `ManualClock`: elecciones concurrentes, *step-down* por `term` mayor y recuperación tras caída del líder.

### Fase 4 — Consenso Ligero, Endurecimiento y Auditoría
- Implementar `LightweightConsensus`, cálculo de `payloadDigestHex` con `canonicalJson` y deduplicación de votos.
- Ejecutar pruebas adversariales: votos duplicados, *terms* obsoletos, particiones simuladas y saturación de capacidad.
- Validar pureza arquitectónica (`0` dependencias externas, `0` acoplamientos de Nivel 1, `0` `any`, `0` `Date.now()`/`JSON.stringify`) y actualizar `sbom.cdx.json`.
