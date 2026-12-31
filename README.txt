LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
Creado: 2026-12-15 | Editado: 2026-12-30

========================================================================
LEXSANK_SDK v0.3.1 (HEAD: 67 paquetes SDK) — Monorepo SDK Modular, Seguridad, IA y Design System
========================================================================

1. ALCANCE Y ESTADO ACTUAL (TAG: v0.3.1 + 4 paquetes Nivel 1 en HEAD)
--------------------------------------------------------------------
Monorepo modular en TypeScript estricto (ESM, composite: true) compuesto por **67 paquetes SDK aislados**
(6 `level-0` + 45 `level-1` + 16 `adapters`) + 6 paquetes de Design System, con **0 dependencias externas** y **0 imports `node:*`**
en todas las capas puras (`level-0` y `level-1`):

- Nivel 0 (`packages/level-0/*`, 6 paquetes):
  `core-canonical`, `core-time`, `core-kernel`, `core-crypto`, `core-patterns`, `core-resilience`.
- Nivel 1 (`packages/level-1/*`, 45 paquetes):
  - Identidad/Seguridad/Políticas: `core-auth`, `core-rbac`, `core-access`, `core-policy`, `core-policy-invariant`,
    `core-control-plane`, `core-security`, `core-audit`, `core-safety`, `core-identity`, `core-signatures`,
    `core-profile`, `core-identity-media`, `core-face-mapping`.
  - Datos/Esquemas/Config: `core-schema`, `core-transformation`, `core-store`, `core-memory`,
    `core-relations`, `core-config`, `core-currency`, `core-address`, `core-i18n`, `core-feature-flags`.
  - Sync/Red/Coordinación: `core-sync`, `core-transport`, `core-net`, `core-p2p`, `core-coordination`, `core-graph`.
  - Ejecución/Resiliencia/Observabilidad: `core-resilience-runtime`, `core-scheduler`, `core-worker`,
    `core-observability`, `core-telemetry`, `core-stream`, `core-notifications`, `core-testing`.
  - IA/Evaluación/Hardware/Optimización: `core-ai`, `core-intelligence`, `core-eval`, `core-layout`,
    `core-hardware`, `core-gpu`, `core-opt`.
- Nivel 2 (`packages/adapters/*`, 16 adaptadores):
  `adapter-persistence`, `adapter-sockets-web`, `adapter-sockets-node`, `app-shell`, `adapter-pqc-node`,
  `adapter-custody-adaptive`, `adapter-gpu-webgpu`, `adapter-telemetry-otlp-http`, `adapter-storage-indexeddb`,
  `adapter-ai-gemini`, `adapter-ai-ollama`, `adapter-ai-openai-compat`, `adapter-http-health`,
  `adapter-webhook-hmac`, `adapter-http-client`, `adapter-secrets-env`.

2. QUÉ NO HACE DIRECTAMENTE ESTE REPOSITORIO
--------------------------------------------
- No incluye credenciales ni secretos embebidos; todas las claves se inyectan por el entorno de la app.
- No sustituye auditorías externas acreditadas (SOC 2 Tipo II, ISO 27001, PCI-DSS, Common Criteria, FIPS 140-3).
- La compilación móvil Android (Gradle) requiere `ANDROID_HOME`.

3. COMANDOS PRINCIPALES
-----------------------
- Instalar y enlazar workspaces:
  npm install --ignore-scripts
- Compilar los 67 paquetes SDK:
  npm run build:v020
- Typecheck global:
  npm run typecheck
- Suites funcionales + verificación formal + fuzzing:
  npm run verify:all
- Pipeline completo (igual que CI: funcional + estrés + ruptura + aislamiento 67/67 + industrial + HA + compliance + KAT/PoR + ASVS):
  npm run verify:full
- Ejecución unificada con soak continuo en intervalos aleatorios y reporte `.md` (5 min por defecto; configurable a 10 min):
  npm run verify:report
  $env:DURATION_MINUTES=10; npm run verify:report
- Benchmark real TCP/WS en loopback (`127.0.0.1`) con `--expose-gc`:
  npm run bench:sockets:gc
- Pruebas individuales de seguridad/cumplimiento:
  npm run verify:industrial
  npm run verify:ha
  npm run verify:compliance
  npm run verify:kat
  npm run verify:asvs
- Generar SBOM CycloneDX reproducible (73 componentes):
  npm run sbom

4. INTEGRACIÓN CONTINUA Y RELEASES
----------------------------------
- `.github/workflows/ci-slsa.yml`: `npm ci --ignore-scripts`, `build:v020`, `verify:full`, `npm audit --audit-level=high`, SBOM y atestación SLSA.
- `.github/workflows/sast-codeql.yml`: análisis estático SAST CodeQL (`javascript-typescript`, `security-extended`).
- Tags publicados: `v0.3.0`, `v0.3.1`.

5. VARIABLES DE ENTORNO OPCIONALES
----------------------------------
El núcleo (`level-0` / `level-1`) no requiere variables de entorno.
Para adaptadores de despliegue (definir solo en entorno local/producción, nunca en Git):
- `LEXSANK_HOSTING_PROFILE`, `LEXSANK_TEE_ENDPOINT`, `LEXSANK_TEE_MEASUREMENT`, `LEXSANK_TEE_TOKEN` (`adapter-custody-adaptive`).
- Claves de API / webhooks / secretos inyectadas explícitamente en constructores (`adapter-ai-gemini`, `adapter-ai-openai-compat`, `adapter-webhook-hmac`, `adapter-secrets-env`).

6. DOCUMENTACIÓN ADICIONAL (`docs/`)
------------------------------------
- `docs/INFORME_AUDITORIA_Y_PRUEBAS_v0.2.0.md`
- `docs/REPORTE_DETALLADO_PRUEBAS_v0.2.0.md`
- `docs/CIERRE_MODULOS_v0.2.0.md`
- `docs/REPORTE_UNIFICADO_PRUEBAS_v0.3.0.md`
- `docs/TRAZABILIDAD_PRUEBAS_v0.3.0.md` (regenerada automáticamente para los 67 paquetes SDK)
- `docs/MAPA_ESTANDARES_Y_ALCANCE_v0.3.0.md`
- `tooling/benchmarks/LEXSANK_SDK_Colab_T4_Benchmark.ipynb`
