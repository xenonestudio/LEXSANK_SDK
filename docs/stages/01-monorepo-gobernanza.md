<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Etapa 01 — Monorepo y Gobernanza (`LEXSANK_SDK v0.2.0`)

**Proyecto:** `LEXSANK_SDK` (`c:\www\LEXSANK_SDK`)  
**Versión objetivo:** `0.2.0`  
**Autor / Firma:** LexSank - lexsank@lexsank.xyz - http://lexsank.xyz

## 1. Reglas de arquitectura por capas
- **Nivel 0 (`packages/level-0/*`):** `core-kernel`, `core-canonical`, `core-crypto`, `core-patterns`, `core-resilience`, `core-time`. Cero dependencias externas y prohibido importar paquetes de Nivel 1.
- **Nivel 1 (`packages/level-1/*`):** `core-auth`, `core-rbac`, `core-profile`, `core-currency`, `core-relations`, `core-address`, `core-telemetry`, `core-notifications`, `core-layout`, `core-identity-media`, `core-face-mapping`. Solo consumen primitivas de Nivel 0 y contratos explícitos entre dominios sin ciclos.
- **Contratos obligatorios:** `Result<T, E>`, `ExecutionContext` (`tenantId`, `correlationId`, `causationId?`, `actorId?`, `signal?`), `EventEnvelope`, `canonicalJson`, `canonicalEquals`, `digestHex` y `redactObject`.

## 2. Estructura de directorios
```text
LEXSANK_SDK/
├── docs/stages/
├── package.json
├── tsconfig.base.json
└── packages/
    ├── level-0/
    │   ├── core-kernel/
    │   ├── core-canonical/
    │   ├── core-crypto/
    │   ├── core-patterns/
    │   ├── core-resilience/
    │   └── core-time/
    └── level-1/
        ├── core-auth/
        ├── core-rbac/
        ├── core-profile/
        ├── core-currency/
        ├── core-relations/
        ├── core-address/
        ├── core-telemetry/
        ├── core-notifications/
        ├── core-layout/
        ├── core-identity-media/
        └── core-face-mapping/
```
