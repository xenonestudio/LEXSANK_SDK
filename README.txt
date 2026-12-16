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
- Nivel 2 (`packages/adapters/*`, 4 adaptadores/puentes):
  `adapter-persistence` (SQLite/PostgreSQL/MySQL + OutboxWorker + Migrations + Telemetry),
  `adapter-sockets-web` (WebSocket + WebRTC), `adapter-sockets-node` (TCP/TLS + WS), `app-shell` (`TelemetryAuditBridge`).
- Design System Multiplataforma (`packages/core-*`, `packages/platform-web`, `packages/platform-android`):
  Tokens OKLCH, `ReactiveBus`, cinemática 120 FPS, accesibilidad WAI-ARIA, React 19 + Tailwind v4 y Jetpack Compose + Skia.

Qué NO hace este repositorio directamente:
- No instala drivers de base de datos externos (`pg`, `mysql2`) ni SDKs OTLP de terceros; usa tipado estructural para que cada app instale solo su motor.
- La ejecución de Gradle Android requiere configurar `ANDROID_HOME` en el entorno de compilación móvil.

2. STACK
--------
- Node.js >= 22 (ESM, `node:sqlite`, `node:net`, WebCrypto `HMAC-SHA256` / `AES-GCM` / `Ed25519`)
- TypeScript 5.8 (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`)

3. USO
------
- Instalar y enlazar workspaces:
  npm install
- Compilar los 24 paquetes de LEXSANK_SDK v0.2.0:
  npm run build:v020
- Auditar gobernanza de capas y ejecutar las 40 pruebas automatizadas:
  npm run verify:all
- Compilar tokens y pruebas del Design System:
  npm run tokens:build
  npm run build
  npm test

4. VARIABLES DE ENTORNO
-----------------------
El núcleo del SDK no requiere variables de entorno ni secretos embebidos.
Las claves de cifrado, HMAC o credenciales de BD deben inyectarse desde el entorno de la aplicación consumidora.
