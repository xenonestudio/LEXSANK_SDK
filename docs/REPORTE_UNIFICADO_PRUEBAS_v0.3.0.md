<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->

# Reporte Unificado de Pruebas, Errores y Traza Temporal — LEXSANK_SDK v0.3.0

- **Inicio (UTC):** `2026-12-29T17:57:40.930Z`
- **Fin (UTC):** `2026-12-29T18:03:11.350Z`
- **Duración total:** `330.42 s`
- **Suites ejecutadas:** **9 PASS / 0 FAIL**
- **Soak continuo con intervalos aleatorios:** `300.01 s` | **`2,985,676` ops** (`9,952 ops/s`) | `905` ops AES-256-GCM | `0` errores
- **Memoria final tras drenado y GC:** Heap `6.02 MB` | RSS `66.13 MB`

---

## 1. Resumen de todas las suites ejecutadas

| Suite | Estado | Duración (ms) | Resumen |
| :--- | :---: | ---: | :--- |
| verify:all (36 suites + formal + fuzz) | **PASS** | 9830.11 | `Fuzzing Suite: 4 targets x 2500 iterations passed (seed=0x20261216, durationMs=144.87)` |
| stress-redteam-hardening (1M ops, chaos, sec) | **PASS** | 6225.88 | `Stress & Red-Team Suite: 16 passed, 0 failed (5868.47 ms)` |
| stress-break-limits (4-core + edge limits) | **PASS** | 8741.57 | `Break-Limits Suite Complete: probes=10 / defectsFound=3` |
| verify-isolation-matrix (53/53 + 6 combos) | **PASS** | 4007.83 | `Isolation Matrix: staticViolations=0 / standalone=53/53 / combos=6/6` |
| verify-industrial-qa (bypass, property, L7, WCET) | **PASS** | 559.79 | `Industrial QA Suite: 7 passed, 0 failed` |
| verify-high-assurance (SEU, Y2038, replay, power) | **PASS** | 277.05 | `High-Assurance Suite: 6 passed, 0 failed` |
| verify-compliance-controls (zeroize, CDS, HITL) | **PASS** | 225.65 | `Compliance Controls Suite: 4 passed, 0 failed` |
| verify-crypto-kat (NIST SHA-256, RFC5869, PoR) | **PASS** | 152.66 | `Crypto KAT & PoR Suite: 4 passed, 0 failed` |
| verify-asvs-enterprise (ASVS, PCI, HIPAA, HECVAT) | **PASS** | 386.62 | `ASVS & Enterprise Readiness Suite: 5 passed, 0 failed` |

---

## 2. Errores, advertencias y hallazgos detectados

- **[verify:all (36 suites + formal + fuzz)]** `PASS: Pipeline immutability, determinism, fail-fast & collect-errors`
- **[verify:all (36 suites + formal + fuzz)]** `(node:9976) ExperimentalWarning: SQLite is an experimental feature and might change at any time`
- **[stress-break-limits (4-core + edge limits)]** `[DEFECT/HIGH] D-CAN-C500 (core-canonical): canonicalJson lacks maxDepth guard at depth 500 -> CanonicalError: Max depth 128 exceeded in canonicalJson`
- **[stress-break-limits (4-core + edge limits)]** `[DEFECT/HIGH] D-CAN-C2000 (core-canonical): canonicalJson lacks maxDepth guard at depth 2000 -> CanonicalError: Max depth 128 exceeded in canonicalJson`
- **[stress-break-limits (4-core + edge limits)]** `[DEFECT/MEDIUM] D-CAN-C8000 (core-canonical): canonicalJson lacks maxDepth guard at depth 8000 -> CanonicalError: Max depth 128 exceeded in canonicalJson`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-01] canonicalJson & redactObject nesting depth (500, 2000, 8000) (6.5 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-02] core-eval deep parens, long chains, huge exponent, weird numbers (15.79 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-03] core-schema 100k array, 10k object keys & deep nesting (13.6 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-04] core-graph 5,000-node chain topoSort & lineage (limits & stack) (29.7 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-05] core-transport binary TLV codec length-bomb, truncation & depth (1.36 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-06] core-crypto exact payload boundary & invalid key/HKDF lengths (13.04 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-07] core-canonical scanAndRedactString ReDoS probe (100k pathological) (1.47 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-08] 4-core worker_threads sustained saturation (8s) (8222.58 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-09] DeterministicJobQueue 10k churn (enqueue/remove/dequeue ties) (106.05 ms)`
- **[stress-break-limits (4-core + edge limits)]** `PASS [BREAK-10] StreamMulticast error-storm (50 subscribers, sync throw + async reject) (94.25 ms)`
- **[stress-break-limits (4-core + edge limits)]** `Break-Limits Suite Complete: probes=10 | defectsFound=3`

---

## 3. Traza temporal de rendimiento y eventos (soak en intervalos aleatorios)

| # | Timestamp (UTC) | Tiempo (s) | Ops ventana | Ops/s | Cripto acum. | Heap (MB) | RSS (MB) | Errores |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `2026-12-29T17:58:11.354Z` | 0 | 525 | 165464 | 0 | 5.79 | 58 | 0 |
| 2 | `2026-12-29T17:58:26.557Z` | 15.2 | 148604 | 9772 | 41 | 5.94 | 59.1 | 0 |
| 3 | `2026-12-29T17:58:41.682Z` | 30.3 | 145693 | 9633 | 83 | 5.94 | 61 | 0 |
| 4 | `2026-12-29T17:58:56.890Z` | 45.5 | 165964 | 10913 | 135 | 5.95 | 61.2 | 0 |
| 5 | `2026-12-29T17:59:11.922Z` | 60.6 | 133706 | 8895 | 181 | 5.96 | 61.16 | 0 |
| 6 | `2026-12-29T17:59:26.947Z` | 75.6 | 138333 | 9207 | 214 | 5.98 | 61.54 | 0 |
| 7 | `2026-12-29T17:59:42.026Z` | 90.7 | 166876 | 11067 | 263 | 5.99 | 61.41 | 0 |
| 8 | `2026-12-29T17:59:57.055Z` | 105.7 | 144390 | 9607 | 308 | 6 | 61.52 | 0 |
| 9 | `2026-12-29T18:00:12.073Z` | 120.7 | 151537 | 10090 | 357 | 6 | 61.79 | 0 |
| 10 | `2026-12-29T18:00:27.095Z` | 135.7 | 152587 | 10158 | 412 | 6.01 | 61.58 | 0 |
| 11 | `2026-12-29T18:00:42.206Z` | 150.9 | 149139 | 9870 | 460 | 6.01 | 61.66 | 0 |
| 12 | `2026-12-29T18:00:57.315Z` | 166 | 159385 | 10549 | 508 | 6.01 | 61.82 | 0 |
| 13 | `2026-12-29T18:01:12.391Z` | 181 | 134497 | 8922 | 550 | 6.07 | 62.75 | 0 |
| 14 | `2026-12-29T18:01:27.626Z` | 196.3 | 155231 | 10188 | 603 | 6.07 | 65.57 | 0 |
| 15 | `2026-12-29T18:01:42.643Z` | 211.3 | 159084 | 10594 | 647 | 6.07 | 65.66 | 0 |
| 16 | `2026-12-29T18:01:57.760Z` | 226.4 | 153272 | 10139 | 690 | 6.07 | 65.84 | 0 |
| 17 | `2026-12-29T18:02:12.926Z` | 241.6 | 137087 | 9039 | 735 | 6.07 | 65.68 | 0 |
| 18 | `2026-12-29T18:02:28.076Z` | 256.7 | 146621 | 9678 | 779 | 6.08 | 65.86 | 0 |
| 19 | `2026-12-29T18:02:43.146Z` | 271.8 | 154184 | 10231 | 818 | 6.1 | 65.85 | 0 |
| 20 | `2026-12-29T18:02:58.163Z` | 286.8 | 157515 | 10489 | 859 | 6.08 | 65.89 | 0 |

---

## 4. Cómo reproducir

```powershell
# 5 minutos (por defecto)
npm run verify:report

# 10 minutos
$env:DURATION_MINUTES=10; npm run verify:report
```
