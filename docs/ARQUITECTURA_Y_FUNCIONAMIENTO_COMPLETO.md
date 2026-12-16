<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Informe Maestro: Estructura, Código, Funcionamiento y Flujos de `LEXSANK_SDK`

**Proyecto:** `LEXSANK_SDK` (`c:\www\LEXSANK_SDK`)  
**Versión SDK Core:** `0.2.0` (coexistiendo con el SDK de Diseño Multiplataforma Web & Android `0.1.0`)  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz  
**Fecha:** 2026-12-16  

---

## 1. Estructura Completa del Monorepo

El repositorio `c:\www\LEXSANK_SDK` es un monorepo ESM (`"type": "module"`) gobernado por npm Workspaces y referencias compuestas de TypeScript (`composite: true`, `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`).

```text
c:\www\LEXSANK_SDK\
├── AGENTS.md                        # Reglas arquitectónicas de LEXSANK_SDK v0.2.0 (< 12 KB)
├── GEMINI.md                        # Reglas del SDK de Diseño Multiplataforma (Web & Android)
├── package.json                     # Workspaces: packages/*, packages/level-0/*, packages/level-1/*, tooling/*, apps/*
├── tsconfig.base.json               # Configuración estricta ES2022 + NodeNext
├── .agents/
│   ├── rules/
│   │   └── level-0-core.md          # Regla glob (packages/level-0/**/*.ts)
│   └── skills/
│       ├── crear-modulo-sdk/        # Skill para materializar paquetes v0.2.0
│       ├── sdk-new-component/       # Skill de componentes UI (OKLCH, Web/Android)
│       ├── sdk-perf-audit/          # Skill de auditoría 120 FPS
│       └── sdk-release-audit/       # Skill de auditoría de release
├── docs/
│   ├── INFORME_AUDITORIA_SDK_V020.md
│   ├── ARQUITECTURA_Y_FUNCIONAMIENTO_COMPLETO.md
│   ├── stages/                      # Especificaciones de Etapas 01 a 06 (v0.2.0)
│   └── specs/                       # Especificaciones del Design System y UI Kit
├── packages/
│   ├── level-0/                     # [6 paquetes] Núcleo fundacional puro (0 deps externas)
│   │   ├── core-canonical/
│   │   ├── core-time/
│   │   ├── core-kernel/
│   │   ├── core-crypto/
│   │   ├── core-patterns/
│   │   └── core-resilience/
│   ├── level-1/                     # [11 paquetes] Dominios de negocio y seguridad (solo consumen level-0)
│   │   ├── core-auth/
│   │   ├── core-rbac/
│   │   ├── core-profile/
│   │   ├── core-currency/
│   │   ├── core-relations/
│   │   ├── core-address/
│   │   ├── core-telemetry/
│   │   ├── core-notifications/
│   │   ├── core-layout/
│   │   ├── core-identity-media/
│   │   └── core-face-mapping/
│   ├── core-tokens/                 # [Design System] Tokens W3C OKLCH -> CSS @theme & Kotlin
│   ├── core-bus/                    # [Design System] ReactiveBus tipado, FSM y MemoryAuditor
│   ├── core-kinematics/             # [Design System] Resortes analíticos, FLIP y óptica espacial
│   ├── core-a11y/                   # [Design System] RovingTabindex, FocusTrapStack
│   ├── platform-web/                # [Design System] React 19 + Tailwind v4
│   └── platform-android/            # [Design System] Jetpack Compose 1.13 + Skia
├── scripts/
│   └── tests/
│       ├── verify-v020.mjs                # 13 pruebas funcionales y de contratos
│       └── stress-chaos-security-v020.mjs # 8 escenarios adversariales (estrés, caos, seguridad)
└── tooling/
    ├── benchmarks/
    ├── release-check/
    └── visual-regression/
```

---

## 2. Grafo de Dependencias Acíclico (`LEXSANK_SDK v0.2.0`)

La arquitectura impone **aislamiento unidireccional estricto**:
- `packages/level-0/*` **no tiene dependencias externas** y nunca importa `level-1`.
- `packages/level-1/*` **solo importa paquetes de `level-0`**, prohibiendo dependencias cruzadas o circulares entre módulos de `level-1`.

```mermaid
flowchart TD
    subgraph L0["Nivel 0 — Núcleo Fundacional (0 dependencias externas)"]
        CAN["@lexsank/core-canonical"]
        TIME["@lexsank/core-time"]
        PAT["@lexsank/core-patterns"]
        KER["@lexsank/core-kernel"]
        CRY["@lexsank/core-crypto"]
        RES["@lexsank/core-resilience"]

        KER --> CAN
        KER --> TIME
        CRY --> KER
        CRY --> TIME
        RES --> KER
        RES --> TIME
    end

    subgraph L1["Nivel 1 — Dominios Desacoplados (sin cruces entre sí)"]
        AUTH["core-auth"]
        RBAC["core-rbac"]
        PROF["core-profile"]
        CURR["core-currency"]
        REL["core-relations"]
        ADDR["core-address"]
        TEL["core-telemetry"]
        NOTIF["core-notifications"]
        LAY["core-layout"]
        MED["core-identity-media"]
        FACE["core-face-mapping"]
    end

    AUTH --> CAN & CRY & KER & TIME
    RBAC --> CAN & CRY & KER & PAT & TIME
    PROF --> CAN & KER & TIME
    CURR --> CAN & KER & RES
    REL --> CAN & KER
    ADDR --> CAN & CRY & KER & RES & TIME
    TEL --> CAN & KER & PAT & TIME
    NOTIF --> CAN & CRY & KER & PAT & RES & TIME
    LAY --> CAN & CRY & KER
    MED --> CAN & CRY & PAT
    FACE --> CAN & CRY & KER & PAT & RES & TIME
```

---

## 3. Detalle del Código y Funcionamiento por Paquete

### 3.1. Nivel 0 (`packages/level-0/*`)

#### 1. `@lexsank/core-canonical` (`packages/level-0/core-canonical/src/index.ts`)
- **Función:** Serialización determinista, igualdad estructural profunda y sanitización de PII/secretos.
- **API y comportamiento:**
  - `canonicalJson(value)`: Ordena recursivamente las claves de objetos lexicográficamente, omite `undefined`/`function`/`symbol`, normaliza `-0` → `"0"`, `NaN`/`Infinity` → `"null"`, formatea `Date` a ISO y `Uint8Array` a arreglo numérico. Usa `WeakSet` para lanzar `CanonicalError("CIRCULAR_REFERENCE")` ante ciclos.
  - `canonicalEquals(a, b)`: Compara estructuras en profundidad manejando `Date`, `Uint8Array`, `-0 === 0`, `NaN === NaN` y referencias circulares (`WeakMap<object, WeakSet<object>>`) sin clonar.
  - `redactObject(input, extraKeys?)`: Reemplaza por `"[REDACTED]"` cualquier clave que coincida o contenga tokens sensibles (`password`, `token`, `secret`, `authorization`, `apikey`, `privatekey`, `cookie`, `email`, `phone`, `ssn`, `creditcard`). Preserva `Date` y `Uint8Array`, corta ciclos como `"[CIRCULAR]"` y **elimina explícitamente `__proto__`, `constructor` y `prototype`** (anti-Prototype Pollution).

#### 2. `@lexsank/core-time` (`packages/level-0/core-time/src/index.ts`)
- **Función:** Única fuente permitida de tiempo e IDs deterministas.
- **API y comportamiento:**
  - `ClockProvider`: Interfaz `{ nowMs(): number; nowIso(): string }`.
  - `SystemClock`, `FixedClock`, `ManualClock` (`advanceBy`, `setMs`).
  - `MonotonicTelemetryClock`: Garantiza `lastMs = Math.max(lastMs, baseClock.nowMs())` para resistir saltos retroactivos de NTP.
  - `createIdGenerator(clock)` / `defaultIdGenerator`: Genera IDs con prefijo (`evt_`, `trc_`, `spn_`) combinando timestamp en base 36 y 6 bytes de entropía `crypto.getRandomValues`.

#### 3. `@lexsank/core-kernel` (`packages/level-0/core-kernel/src/index.ts`)
- **Función:** Contratos transversales de resultado, contexto y eventos.
- **API y comportamiento:**
  - `Result<T, E>` + constructores `ok(value)` y `err(error)`.
  - `ExecutionContext`: `{ tenantId, correlationId, causationId?, actorId?, signal?: AbortSignal }`.
  - `assertActiveContext(context)`: Falla con `CONTEXT_ABORTED` (499) si `signal.aborted` es `true`, o `INVALID_CONTEXT` (400) si faltan `tenantId`/`correlationId`.
  - `KernelError`: Error serializable (`toJSON()`) que pasa `details` por `redactObject`.
  - `createEventEnvelope(options)`: Valida contexto y `type` no vacío (`INVALID_EVENT_METADATA`), inyecta `clock` e `idGenerator` y redacta el `payload`.

#### 4. `@lexsank/core-crypto` (`packages/level-0/core-crypto/src/index.ts`)
- **Función:** Primitivas WebCrypto, higiene de entropía/memoria y caché criptográfica.
- **API y comportamiento:**
  - `digestHex(algorithm, data)`: `SHA-256` / `SHA-384` / `SHA-512` en hexadecimal minúsculas.
  - `timingSafeEqualBytes` / `timingSafeEqualHex`: Comparación XOR bit a bit sin cortocircuitos por longitud ni primer byte distinto.
  - `zeroize(bytes)`: Sobrescribe buffers `Uint8Array` con `0`.
  - `safeRandomBytes(length, rng?)`: Detecta fallos silenciosos de RNG por hardware (como *RDSEED Silent Failure* devolviendo bytes constantes/ceros) y retorna `Result.err("ENTROPY_FAILURE")`.
  - `LruTtlCache<V>`: Mapa con promoción LRU en $O(1)$, desalojo al alcanzar `maxEntries`, TTL por `ClockProvider`, `deleteByPrefix` y `pruneExpired()`.
  - `WebCryptoHmacService` / `CachedHmacSigner`: Firma y verificación `HMAC-SHA256` con caché versionada `${keyId}@v${version}:${usage}`, invalidación por `keyId` y verificación en tiempo constante.

#### 5. `@lexsank/core-patterns` (`packages/level-0/core-patterns/src/index.ts`)
- **Función:** Resolución rápida de permisos, tópicos y rutas con separador `:`.
- **API y comportamiento:**
  - `matchesPattern(pattern, target, separator = ":")`: Colapsa `**` consecutivos y memoiza estados `(pi, ti)` en $O(P \times T)$ para eliminar riesgo de ReDoS. `*` coincide con 1 segmento no vacío; `**` con 0 o más segmentos.
  - `PatternIndex<T>`: Trie jerárquico con deduplicación de resultados y control de estados visitados (`WeakMap<TrieNode, Set<number>>`).

#### 6. `@lexsank/core-resilience` (`packages/level-0/core-resilience/src/index.ts`)
- **Función:** Resiliencia de red, idempotencia, Outbox y control de cuotas.
- **API y comportamiento:**
  - `computeBackoffMs(attempt, options)`: Espera exponencial acotada por `maxMs` con *jitter*.
  - `abortableSleep(ms, signal?)`: Escucha `abort` con `{ once: true }` y ejecuta `clearTimeout` de inmediato sin fugas de temporizadores.
  - `InMemoryIdempotencyStore<T>`: Caché acotada (`maxEntries`) con TTL (`ClockProvider`) y `pruneExpired()`.
  - `OutboxRelay<TPayload>`: Cola acotada (`maxEntries = 1024`) con estados `pending` → `processing` → `retrying` → `delivered` / `dead_letter` y `pruneDelivered()`.
  - `SlidingWindowRateLimiter`: Limitador por ventana deslizante acotado por `maxEntries` y `ClockProvider` (`RATE_LIMIT_EXCEEDED`, 429).

---

### 3.2. Nivel 1 (`packages/level-1/*`)

1. **`@lexsank/core-auth`:**
   - `AesGcmCredentialVault`: Cifrado/descifrado `AES-GCM` con IV de 96 bits vía `safeRandomBytes(12)`, autenticación adicional (AAD = `tenantId:keyId`) para impedir intercambio de cifrados entre inquilinos, validación hex estricta y caché de claves en `LruTtlCache`.
   - `SessionVerifier`: Valida expiración por `ClockProvider` y huella en tiempo constante (`timingSafeEqualHex`).
   - `AdaptiveTrustEvaluator` (CARTA): Calcula riesgo `0–100` (`ipSubnetDrift`, `deviceFingerprintShift`, `impossibleTravel`, `burstRequestsPerMin`, `failedActionRatio`) y decide `allow` (`0–30`), `step_up` (`31–70`) o `revoke` (`>70`, persistido en caché de revocación).
2. **`@lexsank/core-rbac`:**
   - `RolePermissionRegistry`: Resuelve roles por patrón `dominio:recurso:accion` sobre `PatternIndex`.
   - `buildAbacCacheKey` + `CachedAbacEvaluator`: Ordena roles, redacta atributos sensibles y serializa con `canonicalJson`. Caché LRU/TTL (`1024` entradas, `30s`) con invalidación inmediata (`invalidateAll`) al rotar `policyVersion`.
3. **`@lexsank/core-profile`:**
   - `applyProfilePatch`: Compara estado previo y siguiente con `canonicalEquals` para descartar escrituras *no-op* sin incrementar `version`. Solo guarda referencia `avatarSlot: { mediaAssetId, slotKey }` (sin mezclar lógica multimedia).
   - `projectPublicProfile`: Filtra por `visibilityMask` y aplica `redactObject`.
4. **`@lexsank/core-currency`:**
   - `Money` (`amountMinor: bigint`, `currencyCode`, `scale`): Cero aritmética de punto flotante.
   - `addMoney`, `subtractMoney`, `allocateMoney` (método real de **residuo mayor / Hamilton**) y `convertMoney` en `BigInt` con redondeos `HALF_EVEN`, `HALF_UP` y `FLOOR`.
   - `ExchangeRateProvider`: Clave canónica + reintentos cancelables con `computeBackoffMs` y `abortableSleep`.
5. **`@lexsank/core-relations`:**
   - `findDuplicateEdges`: Agrupación por buckets `${fromId}\0${toId}\0${kind}` en $O(E)$ promedio + `canonicalEquals` sobre `metadata`.
   - `validateRelationGraph`: DFS acotado (`maxDepth = 64`), `activeSet`/`activePath` (reporta ruta exacta del ciclo `A -> B -> A`) y poda con `exploredNodes` devolviendo `GraphValidationReport`.
6. **`@lexsank/core-address`:**
   - `normalizeAddress` + `computeAddressHash`: Normaliza espacios y mayúsculas, serializa con `canonicalJson` y calcula `SHA-256`.
   - `GeocodingGateway`: Deduplica por `addressHash` en `InMemoryIdempotencyStore` y reintenta con backoff cancelable.
7. **`@lexsank/core-telemetry`:**
   - `SpanRecorder` + `SpanFilterEngine`: Usa `MonotonicTelemetryClock` (`endTimeMs >= startTimeMs`), bloquea spans internos `debug:**` / `**:pprof**` (`SPAN_BLOCKED`), limita atributos (`maxAttributes = 64`) y aplica `redactObject`.
8. **`@lexsank/core-notifications`:**
   - `TopicSubscriptionIndex` (`PatternIndex`), `WebhookPayloadSigner` (`canonicalJson` + `WebCryptoHmacService`) y `NotificationDispatcher` (deduplicación idempotente + `OutboxRelay` con auditoría redactada y reintentos cancelables).
9. **`@lexsank/core-layout`:**
   - `normalizeLayoutTree` + `computeLayoutTreeHash`: Recorrido acotado (`maxDepth = 64`) con `Set` de ancestros activos (bloquea ciclos con `LAYOUT_CYCLE_DETECTED`) y huella determinista `SHA-256`.
10. **`@lexsank/core-identity-media`:**
    - `MediaAssetDescriptor`, `EntityMediaLink`, `computeLineageHash` (cadena criptográfica `SHA-256` sobre transformaciones) y `MediaAclEvaluator` (`matchesPattern`). Desacoplado de `core-profile`.
11. **`@lexsank/core-face-mapping`:**
    - `computeTemplateFingerprintSha256`: Rechaza vectores vacíos o con `NaN`/`Infinity` y genera huella irreversible `SHA-256` sin exponer embeddings crudos.
    - `TemporalFaceTracker`: Seguimiento entre cuadros por *IoU*, expiración por `ClockProvider` y tope `maxTracks = 128`.
    - `LivenessVerifier`: Anti-*deepfake* con umbral `minScore`, vigencia temporal y `challengeNonce` de un solo uso (`LIVENESS_REPLAY_DETECTED`).
    - `verifyModelArtifactIntegrity`: Verifica SHA-256 del modelo con `timingSafeEqualHex`.
    - `InferenceGovernanceRouter`: Enruta hacia `local_webgpu`, `local_wasm` o `server_cloud` con cuotas anti-*LLMjacking* (`SlidingWindowRateLimiter`).

---

## 4. Flujo de Ejecución de Extremo a Extremo

```mermaid
sequenceDiagram
    participant App as App / Adaptador
    participant Auth as core-auth (Vault + CARTA)
    participant Rbac as core-rbac (RBAC/ABAC)
    participant Dom as Dominio (Currency/Profile/Face)
    participant Tel as core-telemetry
    participant Notif as core-notifications

    App->>Tel: startSpan("pipeline:op", ExecutionContext)
    App->>Auth: verify(session) + evaluateTrustScore(signals)
    alt Riesgo > 70 (CARTA)
        Auth-->>App: Result.ok(decision="revoke") -> Bloqueo inmediato
    else Sesión válida
        App->>Rbac: evaluate(request, context) [clave canonicalJson]
        App->>Dom: Operación (BigInt / Liveness / Quota / Patch)
        Dom-->>App: Result.ok(value) o Result.err(KernelError)
        App->>Notif: sign(webhook) + dispatch(idempotencyKey, payload)
        App->>Tel: finishSpan(handle, attrs) [MonotonicClock + redactObject]
    end
```

---

## 5. Coexistencia con el SDK de Diseño Multiplataforma (`0.1.0`)

En el mismo workspace `packages/` coexisten sin conflictos los módulos del sistema de diseño visual descritos en `GEMINI.md`:
- `core-tokens`: Tokens OKLCH W3C → compilados a CSS `@theme` (Tailwind v4) y Kotlin `@Immutable`.
- `core-bus`: Bus reactivo tipado, máquinas de estados (FSM), `SubscriptionScope` y `MemoryAuditor`.
- `core-kinematics`: Solucionador analítico de resortes (`snappy`, `fluid`, `spatial`, `elastic`, `instant`), FLIP y óptica espacial.
- `core-a11y`: `RovingTabindexEngine`, `FocusTrapStack` LIFO y `AccessibilityGovernor`.
- `platform-web` (React 19 + Tailwind v4) y `platform-android` (Jetpack Compose 1.13 + Skia).

---

## 6. Garantías de Seguridad, Complejidad y Pruebas

| Propiedad | Garantía Implementada | Verificación |
| :--- | :--- | :--- |
| **Manejo de errores** | Todo flujo falible retorna `Result<T, E>` sin excepciones no controladas | `verify-v020.mjs` (13/13) |
| **Cancelación** | Toda operación asíncrona/recorrido valida `ExecutionContext.signal?.aborted` | `stress-chaos-security-v020.mjs` |
| **Memoria acotada** | `LruTtlCache`, `OutboxRelay`, `InMemoryIdempotencyStore`, `SlidingWindowRateLimiter`, `TemporalFaceTracker` acotados por `maxEntries`/`maxTracks` | 20,000 escrituras en **100.55 ms** |
| **Anti-ReDoS y Ciclos** | Memoización en `core-patterns` (**0.11 ms** ante 30x `**`); `maxDepth = 64` + `Set` de ancestros en `core-layout` y `core-relations` | `stress-chaos-security-v020.mjs` |
| **Privacidad y Cripto** | `redactObject` (bloqueo `__proto__`/`constructor`/`prototype`), `safeRandomBytes` (anti-RDSEED), `zeroize`, AES-GCM + AAD, `timingSafeEqualHex`, `LivenessVerifier`, `verifyModelArtifactIntegrity` | `8/8` escenarios adversariales OK |
| **Pureza de compilación** | `tsc -b` en los 17 paquetes, `0` `any`, `0` dependencias externas, `0` cruces Nivel 1 | Auditoría automatizada (`0` issues) |

---

## 7. Comandos de Operación

```powershell
# Compilar los 17 paquetes de LEXSANK_SDK v0.2.0
npx tsc -b packages/level-0/core-canonical packages/level-0/core-time packages/level-0/core-kernel packages/level-0/core-crypto packages/level-0/core-patterns packages/level-0/core-resilience packages/level-1/core-auth packages/level-1/core-rbac packages/level-1/core-profile packages/level-1/core-currency packages/level-1/core-relations packages/level-1/core-address packages/level-1/core-telemetry packages/level-1/core-notifications packages/level-1/core-layout packages/level-1/core-identity-media packages/level-1/core-face-mapping

# Ejecutar pruebas funcionales (13/13)
node scripts/tests/verify-v020.mjs

# Ejecutar pruebas de progreso, saturación, fuerza bruta, caos, corrupción, inyección y amenazas 2024-2026 (8/8)
node scripts/tests/stress-chaos-security-v020.mjs
```
