<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Matriz de Trazabilidad de Pruebas — LEXSANK_SDK v0.3.0

**Total de paquetes trazados:** 67  
**Gate de CI:** `.github/workflows/ci-slsa.yml` → `npm run verify:full` + `npm audit` + `npm run sbom`  
**Aviso:** Evidencia técnica de soporte para `ISO/IEC 25010`, `ISO/IEC 29119`, `SOC 2` e `ISO/IEC 27001`. No sustituye auditoría externa acreditada.

| Paquete | Capa | Versión | Verificación automatizada |
| :--- | :--- | :--- | :--- |
| `@lexsank/core-canonical` | `level-0` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-crypto` | `level-0` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-kernel` | `level-0` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-patterns` | `level-0` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-resilience` | `level-0` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-time` | `level-0` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-access` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-address` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-ai` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-audit` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-auth` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-config` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-control-plane` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-coordination` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-currency` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-eval` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-face-mapping` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-feature-flags` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-gpu` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-graph` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-hardware` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-i18n` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-identity` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-identity-media` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-intelligence` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-layout` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-memory` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-net` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-notifications` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-observability` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-opt` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-p2p` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-policy` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-policy-invariant` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-profile` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-rbac` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-relations` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-resilience-runtime` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-safety` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-scheduler` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-schema` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-security` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-signatures` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-store` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-stream` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-sync` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-telemetry` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-testing` | `level-1` | `0.3.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-transformation` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-transport` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/core-worker` | `level-1` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-ai-gemini` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-ai-ollama` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-ai-openai-compat` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/app-shell` | `adapters` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-custody-adaptive` | `adapters` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-gpu-webgpu` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-http-client` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-http-health` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-persistence` | `adapters` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-pqc-node` | `adapters` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-secrets-env` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-sockets-node` | `adapters` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-sockets-web` | `adapters` | `0.2.0` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-storage-indexeddb` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-telemetry-otlp-http` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
| `@lexsank/adapter-webhook-hmac` | `adapters` | `0.3.1` | `verify:full` + `verify-isolation-matrix.mjs` |
