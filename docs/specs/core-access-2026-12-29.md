<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Arquitectura, Contratos, Límites de Capa y Plan de Desarrollo — `@lexsank/core-access`

**Proyecto:** `LEXSANK_SDK` (`packages/level-1/core-access`)  
**Paquete:** `@lexsank/core-access`  
**Capa:** Nivel 1 — Dominio Puro  
**Versión objetivo:** `0.1.0` (alineada a `LEXSANK_SDK v0.2.0+`)  
**Fecha:** 2026-12-29  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz  

---

## 1. Resumen Ejecutivo

`@lexsank/core-access` es el módulo de dominio puro de **Nivel 1** responsable de la **evaluación unificada de permisos RBAC/ABAC**, la **aplicación de políticas en tiempo real**, el **aislamiento estricto multi-tenant** y la **emisión de auditoría de accesos verificable** dentro de `LEXSANK_SDK`.

Está diseñado bajo las reglas inviolables del monorepo:
- **0 dependencias externas** y **0 módulos nativos** (solo ECMAScript 2022+ y estándares web como `WebCrypto`, `AbortSignal`, `TextEncoder`).
- **Dependencias internas restringidas exclusivamente a Nivel 0** (`@lexsank/core-kernel`, `@lexsank/core-canonical`, `@lexsank/core-time`, `@lexsank/core-crypto`, `@lexsank/core-patterns`, `@lexsank/core-resilience`).
- **Errores explícitos mediante `Result<T, AccessError>`** (sin excepciones no controladas en operaciones de dominio).
- **Determinismo temporal** vía `ClockProvider` (prohibido `Date.now()` y `new Date()` directos).
- **Fail-closed por defecto**: ante ausencia de política, contexto inválido, expiración o discrepancia de `tenantId`, la decisión siempre es `DENY`.

---

## 2. Arquitectura Interna

```mermaid
flowchart TD
    Req["AccessRequest + ExecutionContext"] --> TG["TenantIsolationGuard\n(validación y anti-spoofing)"]
    TG --> Cache["DecisionCache\n(LruTtlCache + canonicalJson)"]
    Cache -->|miss| Engine["RealTimePolicyEngine\n(RBAC PatternIndex + ABAC)"]
    Engine --> Comb["PolicyCombinator\n(deny-overrides, fail-closed)"]
    Comb --> Audit["AccessAuditEmitter\n(EventEnvelope redactado + hash)"]
    Audit --> Out["Result<AccessDecision, AccessError>"]
    PortStore["PolicyStorePort (Nivel 2)"] -.-> Engine
    PortSink["AccessAuditSinkPort (Nivel 2)"] -.-> Audit
```

### 2.1. Subsistemas

1. **`TenantIsolationGuard`**: Verifica presencia, formato y coincidencia exacta de `tenantId` entre `ExecutionContext`, `subject`, `resource` y cualquier metadato de cabecera. Bloquea intentos de acceso *cross-tenant* devolviendo `TENANT_MISMATCH` y emitiendo evento de auditoría de severidad alta.
2. **`RbacMatcher`**: Índice de permisos basado en `PatternIndex<T>` de `@lexsank/core-patterns` (comodines `*` y `**`, memoizado, anti-ReDoS) para evaluar roles asignados frente a acciones y recursos jerárquicos (ej. `docs:invoice:read`).
3. **`AbacConditionEvaluator`**: Motor puro y determinista de predicados sobre atributos de sujeto, recurso, acción y entorno (horarios, región, etiquetas de clasificación, nivel de confianza), sin `eval` ni ejecución dinámica de código.
4. **`RealTimePolicyEngine`**: Orquesta la evaluación RBAC + ABAC combinando reglas con semántica **`deny-overrides`** (cualquier `DENY` explícito prevalece sobre uno o más `ALLOW`). Soporta invalidación en tiempo real por versión de política (`policyVersion`) y cancelación vía `AbortSignal`.
5. **`DecisionCache`**: Caché acotada LRU/TTL reutilizando `LruTtlCache` de `@lexsank/core-crypto`, con claves deterministas construidas mediante `canonicalJson` de `@lexsank/core-canonical`, particionadas obligatoriamente por `tenantId` y `policyVersion`.
6. **`AccessAuditEmitter`**: Construye registros inmutables de auditoría encapsulados en `EventEnvelope` (`@lexsank/core-kernel`), redactando automáticamente campos sensibles/PII con `redactObject` y encadenando huella `SHA-256` opcional vía `digestHex` (`@lexsank/core-crypto`).

---

## 3. Contratos Públicos y Tipos (TypeScript Estricto)

> Sin uso de `any`, compatible con `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true` y `composite: true`.

```ts
// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, KernelError, Result } from "@lexsank/core-kernel";

export type AccessEffect = "ALLOW" | "DENY";

export type AccessErrorCode =
  | "INVALID_INPUT"
  | "TENANT_MISMATCH"
  | "POLICY_EVALUATION_ABORTED"
  | "POLICY_STORE_ERROR"
  | "AUDIT_EMIT_ERROR"
  | "CACHE_ERROR";

export interface AccessSubject {
  readonly subjectId: string;
  readonly tenantId: string;
  readonly roles: readonly string[];
  readonly attributes: Readonly<Record<string, string | number | boolean | readonly string[]>>;
}

export interface AccessResource {
  readonly resourceType: string;
  readonly resourceId: string;
  readonly tenantId: string;
  readonly attributes: Readonly<Record<string, string | number | boolean | readonly string[]>>;
}

export interface AccessRequest {
  readonly subject: AccessSubject;
  readonly action: string;
  readonly resource: AccessResource;
  readonly environment?: Readonly<Record<string, string | number | boolean>>;
}

export type PolicyOperator =
  | "EQ"
  | "NEQ"
  | "IN"
  | "NOT_IN"
  | "GTE"
  | "LTE"
  | "STARTS_WITH";

export interface PolicyCondition {
  readonly field: string; // ej. "subject.attributes.region" | "resource.attributes.tier"
  readonly operator: PolicyOperator;
  readonly value: string | number | boolean | readonly (string | number | boolean)[];
}

export interface PolicyRule {
  readonly id: string;
  readonly tenantId: string;
  readonly version: number;
  readonly effect: AccessEffect;
  readonly roles?: readonly string[];
  readonly actionPattern: string;   // compatible con PatternIndex (":" como separador)
  readonly resourcePattern: string; // compatible con PatternIndex
  readonly conditions?: readonly PolicyCondition[];
  readonly enabled: boolean;
  readonly expiresAtMs?: number;
}

export interface AccessDecision {
  readonly effect: AccessEffect;
  readonly reason: string;
  readonly tenantId: string;
  readonly matchedRuleIds: readonly string[];
  readonly policyVersion: number;
  readonly evaluatedAtMs: number;
  readonly cacheHit: boolean;
  readonly auditEventId: string;
}

export interface AccessAuditRecord {
  readonly eventId: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly subjectId: string;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly effect: AccessEffect;
  readonly reason: string;
  readonly matchedRuleIds: readonly string[];
  readonly policyVersion: number;
  readonly evaluatedAtMs: number;
  readonly payloadHashHex?: string;
}

export interface PolicyStorePort {
  getPoliciesForTenant(
    tenantId: string,
    context: ExecutionContext
  ): Promise<Result<readonly PolicyRule[], KernelError>>;
}

export interface AccessAuditSinkPort {
  record(
    entry: AccessAuditRecord,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>>;
}

export interface AccessEvaluator {
  evaluate(
    request: AccessRequest,
    context: ExecutionContext
  ): Promise<Result<AccessDecision, AccessError>>;
  invalidateTenant(tenantId: string): number;
}
```

---

## 4. Límites de Capa y Gobernanza

| Regla | Estado en `@lexsank/core-access` | Verificación |
| :--- | :--- | :--- |
| **Solo dependencias de Nivel 0** | Permitidas únicamente: `core-canonical`, `core-time`, `core-kernel`, `core-crypto`, `core-patterns`, `core-resilience`. | `audit-governance.mjs` |
| **Cero dependencias externas / nativas** | Prohibido `npm` externo y módulos `node:*` en `src/`. Solo Web Standards + ES2022+. | `audit-governance.mjs` |
| **Cero acoplamiento entre hermanos de Nivel 1** | **Prohibido** importar `@lexsank/core-auth`, `@lexsank/core-rbac`, `@lexsank/core-audit` u otros Nivel 1. La integración se realiza en Nivel 2 (ej. `@lexsank/app-shell`). | `audit-governance.mjs` |
| **Cero `any` y cero `JSON.stringify` directo** | Usar tipos estrictos y `canonicalJson`. | `tsc -b` + `audit-governance.mjs` |
| **Cero `Date.now()` / `new Date()` directo** | Inyectar `ClockProvider` (`ManualClock` en pruebas, `SystemClock` en adaptadores). | `audit-governance.mjs` |
| **Formato de módulos** | ESM (`"type": "module"`) con cabecera de autoría LexSank en cada archivo `.ts`. | `audit-governance.mjs` |

---

## 5. Seguridad, Aislamiento Multi-Tenant y Auditoría

1. **Aislamiento estricto por `tenantId`**:
   - `request.subject.tenantId === request.resource.tenantId === context.tenantId`.
   - Cualquier discrepancia retorna `TENANT_MISMATCH` y nunca consulta caché ni reglas de otro inquilino.
   - Las claves de `DecisionCache` incluyen prefijo obligatorio `tenant:{tenantId}:v:{policyVersion}:`.
2. **Fail-Closed y Deny-Overrides**:
   - Si no hay reglas coincidentes, si el `PolicyStorePort` falla o si se dispara `AbortSignal`, nunca se otorga `ALLOW`.
   - Si coinciden tanto reglas `ALLOW` como `DENY`, el resultado siempre es `DENY`.
3. **Auditoría en Nivel 1 con privacidad por defecto**:
   - Toda decisión (tanto `ALLOW` como `DENY`, incluidos rechazos por `TENANT_MISMATCH`) genera un `AccessAuditRecord`.
   - Los atributos incluidos en la traza se sanitizan mediante `redactObject` para evitar fugas de tokens, contraseñas, claves PEM o PII.
4. **Protección contra DoS y timing**:
   - `PatternIndex` evita backtracking catastrófico (ReDoS).
   - `LruTtlCache` impone límite máximo de entradas (`maxEntries`) y TTL acotado para evitar crecimiento no acotado de memoria.
   - Comparación de identificadores sensibles/firmas mediante `timingSafeEqualHex` cuando aplique en validaciones criptográficas.

---

## 6. Plan de Desarrollo

### Fase 1 — Scaffolding y Contratos (Día 1)
- Crear `packages/level-1/core-access` con `package.json` (ESM), `tsconfig.json` (`composite: true`) y exportaciones en `src/index.ts`.
- Definir `AccessError`, tipos de dominio, `PolicyStorePort` y `AccessAuditSinkPort`.
- Registrar el paquete en `scripts/audit-governance.mjs`.
- **Criterio de aceptación:** `tsc -b` y `audit-governance.mjs` en verde con `0` errores.

### Fase 2 — Aislamiento Multi-Tenant y Motor RBAC/ABAC (Días 2–3)
- Implementar `TenantIsolationGuard`, `RbacMatcher` (`PatternIndex`), `AbacConditionEvaluator` y combinador `deny-overrides`.
- Soporte de expiración de reglas con `ClockProvider` y cancelación vía `AbortSignal`.
- **Criterio de aceptación:** Pruebas unitarias deterministas con `ManualClock` cubriendo `ALLOW`, `DENY`, comodines `*`/`**`, reglas expiradas y bloqueos *cross-tenant*.

### Fase 3 — Caché en Tiempo Real e Invalidación (Día 4)
- Integrar `LruTtlCache` con claves generadas por `canonicalJson`, particionadas por `tenantId` y `policyVersion`.
- Exponer `invalidateTenant(tenantId)` y poda de entradas expiradas.
- **Criterio de aceptación:** Hit/miss deterministas, cero colisiones entre inquilinos y refresco inmediato al cambiar `policyVersion`.

### Fase 4 — Auditoría de Accesos y Resiliencia (Día 5)
- Implementar `AccessAuditEmitter` con `EventEnvelope`, `redactObject` y `digestHex` SHA-256 opcional.
- Integrar política degradada configurable ante fallos de `AccessAuditSinkPort` (fail-closed estricto por defecto para operaciones críticas).
- **Criterio de aceptación:** Verificación de redacción de PII/secretos y consistencia de `payloadHashHex`.

### Fase 5 — Pruebas Adversariales e Integración en Nivel 2 (Días 6–7)
- Suite adversarial: intentos de *tenant spoofing*, polución de prototipo (`__proto__`, `constructor`), saturación de caché (20,000 evaluaciones), patrones extremos anti-ReDoS y abortos en vuelo.
- Documentar guía de integración para Nivel 2 (`@lexsank/app-shell` y `@lexsank/adapter-persistence`) sin introducir acoplamiento en Nivel 1.
- **Criterio de aceptación:** 100% de pruebas funcionales y adversariales aprobadas; `tsc -b` y auditoría arquitectónica sin incidencias.
