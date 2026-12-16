<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Etapa 06 — Materialización y Adaptadores (`LEXSANK_SDK v0.2.0`)

**Proyecto:** `LEXSANK_SDK` (`c:\www\LEXSANK_SDK`)  
**Versión objetivo:** `0.2.0`  
**Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz

## 1. Materialización Completada
- **Nivel 0 (`packages/level-0/*`):** `core-canonical`, `core-time`, `core-kernel`, `core-crypto`, `core-patterns`, `core-resilience`.
- **Nivel 1 (`packages/level-1/*`):** `core-auth`, `core-rbac`, `core-profile`, `core-currency`, `core-relations`, `core-address`, `core-telemetry`, `core-notifications`, `core-layout`, `core-identity-media`, `core-face-mapping`.

## 2. Puertos para Adaptadores de Plataforma
- `ClockProvider` / `IdGenerator` (`@lexsank/core-time`)
- `WebCryptoHmacService` / `LruTtlCache` (`@lexsank/core-crypto`)
- `CachedAbacEvaluator` (`@lexsank/core-rbac`)
- `ExchangeRateProvider` (`@lexsank/core-currency`)
- `GeocodingGateway` (`@lexsank/core-address`)
- `OutboxRelay` / `NotificationDispatcher` (`@lexsank/core-resilience`, `@lexsank/core-notifications`)
- `InferenceGovernanceRouter` (`@lexsank/core-face-mapping`)
