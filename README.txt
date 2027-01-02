LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
Creado: 2026-12-15 | Editado: 2027-01-01

========================================================================
LEXSANK_SDK v0.5.0 (107 paquetes SDK) — Monorepo SDK Modular, Seguridad, IA, Simulación y Design System
========================================================================

1. ALCANCE Y ESTADO ACTUAL (TAG: v0.5.0)
----------------------------------------
Monorepo modular en TypeScript estricto (ESM, composite: true) compuesto por **107 paquetes SDK**
(6 `level-0` + 68 `level-1` + 29 `adapters` + 4 `level-3`) + `apps/nexus-demo` + 6 paquetes de Design System, con **0 dependencias externas**
y **0 imports `node:*`** en todas las capas puras (`level-0` y `level-1`):

- Nivel 0 (`packages/level-0/*`, 6 paquetes):
  `core-canonical`, `core-time`, `core-kernel`, `core-crypto`, `core-patterns`, `core-resilience`.
- Nivel 1 (`packages/level-1/*`, 68 paquetes):
  - Identidad/Seguridad/Políticas (14): `core-auth`, `core-rbac`, `core-access`, `core-policy`, `core-policy-invariant`,
    `core-control-plane`, `core-security`, `core-audit`, `core-safety`, `core-identity`, `core-signatures`,
    `core-profile`, `core-identity-media`, `core-face-mapping`.
  - Datos/Esquemas/Config (10): `core-schema`, `core-transformation`, `core-store`, `core-memory`,
    `core-relations`, `core-config`, `core-currency`, `core-address`, `core-i18n`, `core-feature-flags`.
  - Sync/Red/Coordinación (7): `core-sync`, `core-transport`, `core-net`, `core-net-sync`, `core-p2p`, `core-coordination`, `core-graph`.
  - Ejecución/Resiliencia/Observabilidad (9): `core-resilience-runtime`, `core-scheduler`, `core-worker`,
    `core-observability`, `core-telemetry`, `core-telemetry-diagnostics`, `core-stream`, `core-notifications`, `core-testing`.
  - IA/Voz/Visión/Remoto/Hardware/GPU (13): `core-ai`, `core-intelligence`, `core-eval`, `core-layout`,
    `core-hardware`, `core-hw-router`, `core-gpu` (RT BVH + HDR post-processing), `core-opt`, `core-asr`, `core-slm`,
    `core-vlm`, `core-mcp`, `core-ssh`.
  - Simulación/Mundos/Narrativa/Economía (15): `core-world-frames`, `core-global-state`, `core-entities-characters`,
    `core-agent-ai`, `core-vehicles`, `core-weather-atmosphere`, `core-cinematics-camera`, `core-items-economy`,
    `core-loot-requirements`, `core-quests-progression`, `core-events-achievements`, `core-dialogue-narrative`,
    `core-physics-fixed`, `core-crafting`, `core-replay`.
- Nivel 2 (`packages/adapters/*`, 29 adaptadores):
  `adapter-persistence`, `adapter-items-sql`, `adapter-quests-store`, `adapter-weather-store`, `adapter-sockets-web`, `adapter-sockets-node`, `app-shell`, `adapter-pqc-node`,
  `adapter-custody-adaptive`, `adapter-gpu-webgpu`, `adapter-gpu-vulkan`, `adapter-gpu-metal`, `adapter-gpu-cuda`,
  `adapter-telemetry-otlp-http`, `adapter-storage-indexeddb`, `adapter-ai-gemini`, `adapter-ai-ollama`,
  `adapter-ai-openai-compat`, `adapter-tinyasr`, `adapter-local-slm`, `adapter-local-vlm`, `adapter-mikrotik`,
  `adapter-ubiquiti`, `adapter-netflow`, `adapter-gnmi`, `adapter-http-health`, `adapter-webhook-hmac`,
  `adapter-http-client`, `adapter-secrets-env`.
- Nivel 3 (`packages/level-3/*`, 4 raíces de composición LexSank Nexus):
  `nexus-gpu-orchestrator`, `nexus-world-runtime`, `nexus-rpg-runtime`, `nexus-ai-edge-runtime`.

2. QUÉ NO HACE DIRECTAMENTE ESTE REPOSITORIO
--------------------------------------------
- No incluye credenciales ni secretos embebidos; todas las claves se inyectan por el entorno de la app.
- No sustituye auditorías externas acreditadas (SOC 2 Tipo II, ISO 27001, PCI-DSS, Common Criteria, FIPS 140-3).
- La compilación móvil Android (Gradle) requiere `ANDROID_HOME`.

3. COMANDOS PRINCIPALES
-----------------------
- Instalar y enlazar workspaces:
  npm install --ignore-scripts
- Compilar los 101 paquetes SDK (strict global en tsconfig.base.json):
  npm run build:sdk
- Auditoría de gobernanza (101 paquetes) y escaneo Shift-Left de secretos:
  npm run audit:arch
  npm run secret:scan
- Suites funcionales + verificación formal + fuzzing:
  npm run verify:all
- Suites del Design System, benchmarks y regresión visual:
  npm run test
- App demo E2E (4 raíces L3 + SQLite real):
  npm run demo:nexus
- Release check y SBOM CycloneDX (109 componentes):
  npm run release:check
  npm run sbom
- Benchmark de rendimiento con --expose-gc:
  npm run bench:v020

4. VARIABLES DE ENTORNO OPCIONALES
----------------------------------
El núcleo (`level-0` / `level-1`) no requiere variables de entorno.
Para adaptadores de despliegue (definir solo en entorno local/producción, nunca en Git):
- `LEXSANK_HOSTING_PROFILE`, `LEXSANK_TEE_ENDPOINT`, `LEXSANK_TEE_MEASUREMENT`, `LEXSANK_TEE_TOKEN` (`adapter-custody-adaptive`).
- Claves de API / webhooks / secretos inyectadas explícitamente en constructores (`adapter-ai-gemini`, `adapter-ai-openai-compat`, `adapter-webhook-hmac`, `adapter-secrets-env`).

5. DOCUMENTACIÓN Y GOBERNANZA
-----------------------------
- `STRUCTURE.md` (índice vivo de paquetes)
- `BITACORA.md` (registro de decisiones y releases)
- `.github/PULL_REQUEST_TEMPLATE.md` (CLs pequeños, `[blocking]`/`[suggestion]`/`[nit]`, revisión IA)
- `.github/workflows/ci-slsa.yml`, `.github/workflows/sast-codeql.yml`, `.github/workflows/ci-quality-gates.yml`
- Tags publicados: `v0.3.0`, `v0.3.1`, `v0.3.2`, `v0.3.3`, `v0.4.0`, `v0.5.0`
