LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
Creado: 2026-12-15 | Editado: 2026-12-16

========================================================================
LEXSANK_SDK v0.2.0 — Monorepo SDK Core, Persistencia, P2P, Observabilidad y Design System
========================================================================

1. ALCANCE
----------
Monorepo modular en TypeScript estricto (ESM, composite: true) compuesto por:
- Nivel 0 (`packages/level-0/*`, 6 paquetes, 0 deps externas):
  `core-canonical`, `core-time`, `core-kernel`, `core-crypto`, `core-patterns`, `core-resilience`.
- Nivel 1 (`packages/level-1/*`, 14 paquetes puros, solo consumen Nivel 0):
  `core-auth`, `core-rbac`, `core-profile`, `core-currency`, `core-relations`, `core-address`,
  `core-telemetry`, `core-notifications`, `core-layout`, `core-identity-media`, `core-face-mapping`,
  `core-transport`, `core-p2p`, `core-audit`.
- Nivel 2 (`packages/adapters/*`, 6 adaptadores/puentes):
  `adapter-persistence` (SQLite/PostgreSQL/MySQL + OutboxWorker + Migrations + Telemetry),
  `adapter-sockets-web` (WebSocket + WebRTC), `adapter-sockets-node` (TCP/TLS + WS), `app-shell` (`TelemetryAuditBridge`),
  `adapter-pqc-node` (PQC híbrido `X25519+ML-KEM-768` / `Ed25519+ML-DSA-65` + verificador SPKI cacheado),
  `adapter-custody-adaptive` (TEE enclave + crate Rust `zeroize`/`mlock` + fallback automático Node).
- Design System Multiplataforma (`packages/core-*`, `packages/platform-web`, `packages/platform-android`):
  Tokens OKLCH, `ReactiveBus`, cinemática 120 FPS, accesibilidad WAI-ARIA, React 19 + Tailwind v4 y Jetpack Compose + Skia.

Qué NO hace este repositorio directamente:
- No instala drivers de base de datos externos (`pg`, `mysql2`) ni SDKs OTLP de terceros; usa tipado estructural para que cada app instale solo su motor.
- La ejecución de Gradle Android requiere configurar `ANDROID_HOME` en el entorno de compilación móvil.

2. STACK
--------
- Node.js >= 24 (ESM, `node:sqlite`, `node:net`, WebCrypto `HMAC-SHA256` / `AES-GCM` / `Ed25519`, PQC `ML-KEM-768` / `ML-DSA-65`)
- TypeScript 5.8 (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`)
- Rust opcional (solo si se compila el crate nativo `packages/adapters/custody-adaptive/native`)

3. USO
------
- Instalar y enlazar workspaces:
  npm install
- Compilar los 26 paquetes de LEXSANK_SDK v0.2.0:
  npm run build:v020
- Auditar gobernanza, 53 pruebas automatizadas, verificación formal y fuzzing:
  npm run verify:all
- Generar SBOM CycloneDX 1.5 reproducible:
  npm run sbom
- Prueba de carga dinámica integrada:
  node --expose-gc ./scripts/tests/load-dynamic-military-grade.mjs
- Compilar tokens y pruebas del Design System:
  npm run tokens:build
  npm run build
  npm test

4. VARIABLES DE ENTORNO
-----------------------
El núcleo del SDK no requiere variables de entorno ni secretos embebidos.
Variables opcionales de despliegue para `@lexsank/adapter-custody-adaptive` (definir solo en entorno local/producción, nunca en Git):
- `LEXSANK_HOSTING_PROFILE` (`confidential-cloud` | `vps-container` | `shared-hosting` | `serverless` | `local-dev`)
- `LEXSANK_TEE_ENDPOINT` (URL HTTPS o loopback del puente TEE)
- `LEXSANK_TEE_MEASUREMENT` (PCR/MRENCLAVE esperado en hex)
- `LEXSANK_TEE_TOKEN` (token de autenticación interna hacia el enclave)
Las claves de cifrado, HMAC o credenciales de BD deben inyectarse desde el entorno de la aplicación consumidora.
