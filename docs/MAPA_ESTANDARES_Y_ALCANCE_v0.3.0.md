<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-29 | Editado: 2026-12-30 -->

# Mapa Maestro de Estándares, Certificaciones y Alcance — LEXSANK_SDK v0.3.x

> **Aviso de transparencia:** Este documento mapea la **evidencia técnica real** de `LEXSANK_SDK` (**67 paquetes SDK** + 6 paquetes Design System) frente a estándares internacionales. **No constituye una certificación emitida.** Toda certificación formal requiere auditoría externa acreditada sobre la organización, el producto final y/o el hardware desplegado.

---

## 1. Software, Privacidad e Infraestructura Cloud / Financiera

| Estándar | Evidencia técnica actual en `LEXSANK_SDK` | Brecha para certificar (externa / organizativa) |
| :--- | :--- | :--- |
| **ISO/IEC 25010 & 29119** | `npm run verify:full` (`67` paquetes SDK), matriz de trazabilidad (`docs/TRAZABILIDAD_PRUEBAS_v0.3.0.md`), fuzzing, propiedades, carga extrema y WCET. | Plan maestro de pruebas firmado, gestión formal de incidencias y cobertura de líneas/MC-DC. |
| **ISO/IEC 27001 & 27701** | `core-access` (RBAC/ABAC), `core-policy-invariant`, `core-control-plane`, `core-audit` (*tamper-evident*), `redactObject` (PII), `core-crypto` (AES-256-GCM/HKDF), `core-safety`, SBOM (`73`), `npm audit: 0`. | SGSI / PIMS organizativo, DPIA, políticas de retención/borrado, IAM productivo y auditoría anual. |
| **SOC 2 Tipo II** | Controles de disponibilidad (`core-resilience-runtime`, `core-net`), confidencialidad (`core-crypto`), integridad (`core-schema`, `core-store`), CI/SLSA (`ci-slsa.yml`). | Evidencia operativa continua durante `6–12` meses y auditoría por CPA independiente. |
| **PCI-DSS Nivel 1** | **Fuera de almacenamiento directo:** nunca persistir PAN/CVV en claro; usar `redactObject`, `AES-256-GCM` y tokenización vía pasarela externa. | Ambiente CDE segmentado, ASV scans trimestrales, pentest anual y QSA acreditado. |
| **CCSS & Proof of Reserves (PoR)** | `verify-crypto-kat.mjs` (`KAT-04` árbol Merkle PoR + detección 1 centavo), custodia adaptativa (`adapter-custody-adaptive`), PQC (`adapter-pqc-node`). | Cold storage con HSM físico, ceremonias de claves, MPC auditado y atestación de reservas por firma externa. |

---

## 2. Educación Superior, Salud e Investigación

| Estándar | Evidencia técnica actual en `LEXSANK_SDK` | Brecha para certificar / aprobar |
| :--- | :--- | :--- |
| **HECVAT** *(Harvard / Ivy League)* | Cero deps externas en `level-0`/`level-1`, SBOM CycloneDX, aislamiento por `tenantId`, `npm audit: 0`, `TRAZABILIDAD_PRUEBAS_v0.3.0.md`. | Responder cuestionario oficial HECVAT del proveedor con datos de hosting, cifrado en tránsito, SSO/SAML y SLA. |
| **FERPA & HIPAA** | Control de acceso granular (`core-access`), redacción PII (`core-canonical`), logs inmutables (`core-audit`), cifrado autenticado (`core-crypto`). | BAA (Business Associate Agreement) para HIPAA, cifrado de disco/BD en infraestructura, auditoría legal de privacidad y gestión de incidentes. |
| **NIST SP 800-171** | Aislamiento, `timingSafeEqualHex`, `KAT` (`verify-crypto-kat.mjs`), `SafetyKillSwitch`, trazabilidad de dependencias y verificación CI. | Evaluación formal de los `110` controles CUI, SSP (*System Security Plan*), POA&M y módulo cripto FIPS 140-3. |

---

## 3. Infraestructura Crítica, Defensa y Seguridad Funcional

| Estándar | Evidencia técnica actual en `LEXSANK_SDK` | Brecha para certificar |
| :--- | :--- | :--- |
| **ISA/IEC 62443** | Operación *air-gap* en `level-0`/`level-1`, zonas lógicas por tenant, guardia CDS (`CC-02`), logs *tamper-evident*, SBOM. | Segmentación física OT/ICS de planta y auditoría externa de zonas y conductos. |
| **Common Criteria (`ISO/IEC 15408`, EAL 1–7)** | Diseño modular (`67/67`), `stress-redteam-hardening`, `verify-industrial-qa`, `verify-high-assurance`, invariantes acotados. | *Security Target*, laboratorio acreditado; **EAL 5–7** exige pruebas formales completas y canales laterales físicos. |
| **FIPS 140-3 (Niveles 1–4)** | Auto-pruebas **KAT** (`verify-crypto-kat.mjs`: NIST SHA-256, RFC 5869 HKDF, AES-256-GCM) y zeroizado lógico (`CC-01`). | Validación CMVP del módulo cripto (p. ej. HSM / OpenSSL FIPS) y hardware anti-tamper para Niveles 3–4. |
| **IEC 61508 / DO-178C / ISO 26262 / MISRA** | Determinismo (`ClockProvider`, `canonicalJson`), degradación MCU (`core-opt`), fuzzing y propiedades. | Requiere núcleo en **C/C++ (MISRA) o Rust (`no_std` + Kani)**, RTOS determinista, cobertura **MC/DC** e IV&V independiente. |
| **MIL-STD-498 / 882E / DO-254 / TEMPEST** | Trazabilidad automatizada, quórum dual lógico (`CC-03`), `SafetyKillSwitch`. | Procesos de defensa, hardware redundante certificado y mediciones EMSEC/TEMPEST en cámara blindada. |

---

## 4. Ruta recomendada (3 fases)

1. **Fase 1 — Completada en `v0.3.x`:** `verify:full` (`67` paquetes SDK), `verify:kat` (NIST/RFC 5869/PoR), `verify:industrial`, `verify:ha`, `verify:compliance`, SBOM CycloneDX (`73`) y matriz de trazabilidad.
2. **Fase 2 — Endurecimiento CI y nativo (próximo paso):** añadir CodeQL/Semgrep (SAST), cobertura automática de líneas/ramas, Stryker (*mutation testing*) y adaptador a proveedor cripto validado **FIPS 140-3**.
3. **Fase 3 — Auditoría externa:** seleccionar un producto y entorno de despliegue concretos para auditoría formal (`SOC 2 Tipo II`, `ISO 27001`, `HECVAT`, `PCI-DSS`, `CC` o `CMVP`).
