// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

// Doc 01: Aislamiento Tenants Zero Trust
export * from "./policy-types.js";
export * from "./tenant-partition.js";
export * from "./security-context.js";
export * from "./memory-isolation-boundary.js";

// Doc 02: Gestion de Claves, Envelope Encryption, KMS
export * from "./kms-port.js";
export * from "./envelope-engine.js";
export * from "./tenant-key-lifecycle.js";
export * from "./zero-downtime-reencryptor.js";
export * from "./crypto-shredding.js";

// Doc 03: Policy Engine Dinamico Rego/OPA ABAC
export * from "./policy-runtime.js";
export * from "./abac-context.js";
export * from "./policy-decision-cache.js";
export * from "./policy-audit-emitter.js";

// Doc 04: Canales Seguros TLS 1.3, mTLS, Anti-Exfiltracion
export * from "./tls13-policy.js";
export * from "./mtls-tenant-verifier.js";
export * from "./tls-channel-binding.js";
export * from "./exfiltration-inspector.js";
export * from "./session-kill-switch.js";

// Doc 05A: Auditoria Criptografica Ed25519 + HLC
export * from "./audit/audit-trace-types.js";
export * from "./audit/trace-signer-port.js";
export * from "./audit/cryptographic-tenant-audit-emitter.js";

// Doc 05B-1: Ingesta Asincrona Lock-Free DXR
export * from "./ingest/dxr-types.js";
export * from "./ingest/lock-free-ring-buffer.js";
export * from "./ingest/dxr-ingest-pipeline.js";

// Doc 05B-2: W3C TraceContext, Baggage, SIEM COFF
export * from "./observability/w3c-security-types.js";
export * from "./observability/w3c-security-normalizer.js";
export * from "./forwarder/coff-packager.js";
export * from "./forwarder/siem-coff-forwarder.js";
