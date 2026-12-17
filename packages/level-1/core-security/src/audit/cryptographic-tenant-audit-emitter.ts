// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import { SecurityError } from "../policy-types.js";
import type { TenantId } from "../tenant-partition.js";
import {
  compareHlcStamps,
  type SecurityTraceSeverity,
  type SignedSecurityAuditTrace,
  type UnsignedSecurityAuditTrace,
} from "./audit-trace-types.js";
import type { SecurityTraceSignerPort } from "./trace-signer-port.js";

const TEXT_ENCODER = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function computeTenantGenesisHash(tenantId: TenantId): Promise<string> {
  return digestHex("SHA-256", `lexsank:v0.2.0:audit-genesis:${tenantId}`);
}

export function canonicalizeUnsignedTrace(trace: UnsignedSecurityAuditTrace): string {
  return canonicalJson(trace);
}

interface TenantChainState {
  sequence: number;
  lastHashHex: string;
}

export class CryptographicTenantAuditEmitter {
  readonly #signer: SecurityTraceSignerPort;
  readonly #hlc: BoundedHlcClock;
  readonly #chains = new Map<TenantId, TenantChainState>();
  readonly #locks = new Map<TenantId, Promise<void>>();

  constructor(nodeId: string, signer: SecurityTraceSignerPort, clock?: ClockProvider) {
    this.#signer = signer;
    this.#hlc = new BoundedHlcClock(nodeId, clock);
  }

  public async emit(params: {
    tenantId: TenantId;
    actorId?: string;
    action: string;
    severity: SecurityTraceSeverity;
    outcome: "ALLOW" | "DENY" | "ERROR" | "KILL";
    traceId?: string;
    spanId?: string;
    payload: Record<string, unknown>;
  }): Promise<Result<SignedSecurityAuditTrace, SecurityError>> {
    const prevLock = this.#locks.get(params.tenantId) ?? Promise.resolve();
    let release!: () => void;
    const nextLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prevLock.then(() => nextLock);
    this.#locks.set(params.tenantId, chained);
    await prevLock;

    try {
      let state = this.#chains.get(params.tenantId);
      if (!state) {
        state = {
          sequence: 0,
          lastHashHex: await computeTenantGenesisHash(params.tenantId),
        };
        this.#chains.set(params.tenantId, state);
      }

      const hlc = this.#hlc.now();
      const sequence = state.sequence + 1;
      const unsigned: UnsignedSecurityAuditTrace = {
        traceEventId: `aud-${params.tenantId}-${sequence}-${hlc.physicalMs}`,
        tenantId: params.tenantId,
        sequence,
        previousHashHex: state.lastHashHex,
        hlc,
        ...(params.actorId !== undefined ? { actorId: params.actorId } : {}),
        action: params.action,
        severity: params.severity,
        outcome: params.outcome,
        ...(params.traceId !== undefined ? { traceId: params.traceId } : {}),
        ...(params.spanId !== undefined ? { spanId: params.spanId } : {}),
        payload: redactObject(params.payload),
      };

      const canonical = canonicalizeUnsignedTrace(unsigned);
      const traceHashHex = await digestHex("SHA-256", canonical);
      const sigRes = await this.#signer.sign(TEXT_ENCODER.encode(canonical));
      if (!sigRes.ok) return sigRes;

      state.sequence = sequence;
      state.lastHashHex = traceHashHex;

      return ok({
        ...unsigned,
        traceHashHex,
        signerKeyId: this.#signer.keyId,
        signatureHex: bytesToHex(sigRes.value),
      });
    } catch (e) {
      return err(
        new SecurityError("CRYPTO_UNAVAILABLE", `Error emitiendo traza de auditoria: ${String(e)}`, 500)
      );
    } finally {
      release();
      if (this.#locks.get(params.tenantId) === chained) {
        this.#locks.delete(params.tenantId);
      }
    }
  }
}

export async function verifyTenantAuditChain(
  tenantId: TenantId,
  traces: readonly SignedSecurityAuditTrace[],
  signer: SecurityTraceSignerPort
): Promise<Result<boolean, SecurityError>> {
  let expectedPrev = await computeTenantGenesisHash(tenantId);
  let prevHlc = undefined;

  for (let i = 0; i < traces.length; i++) {
    const t = traces[i]!;
    if (t.tenantId !== tenantId) {
      return err(new SecurityError("TENANT_MISMATCH", `Traza ${i} pertenece a otro tenant.`, 403));
    }
    if (t.sequence !== i + 1 || !timingSafeEqualHex(t.previousHashHex, expectedPrev)) {
      return err(new SecurityError("AUDIT_CHAIN_BROKEN", `Ruptura de cadena en secuencia ${t.sequence}.`, 409));
    }
    if (prevHlc && compareHlcStamps(prevHlc, t.hlc) > 0) {
      return err(new SecurityError("AUDIT_CHAIN_BROKEN", `Violacion de monotonicidad HLC en secuencia ${t.sequence}.`, 409));
    }

    const unsigned: UnsignedSecurityAuditTrace = {
      traceEventId: t.traceEventId,
      tenantId: t.tenantId,
      sequence: t.sequence,
      previousHashHex: t.previousHashHex,
      hlc: t.hlc,
      ...(t.actorId !== undefined ? { actorId: t.actorId } : {}),
      action: t.action,
      severity: t.severity,
      outcome: t.outcome,
      ...(t.traceId !== undefined ? { traceId: t.traceId } : {}),
      ...(t.spanId !== undefined ? { spanId: t.spanId } : {}),
      payload: t.payload,
    };
    let canonical: string;
    let computedHash: string;
    try {
      canonical = canonicalizeUnsignedTrace(unsigned);
      computedHash = await digestHex("SHA-256", canonical);
    } catch (e) {
      return err(new SecurityError("CRYPTO_UNAVAILABLE", `Error verificando traza ${t.sequence}: ${String(e)}`, 500));
    }
    if (!timingSafeEqualHex(computedHash, t.traceHashHex)) {
      return err(new SecurityError("AUDIT_CHAIN_BROKEN", `Hash manipulado en secuencia ${t.sequence}.`, 409));
    }
    if (t.signerKeyId !== signer.keyId) {
      return err(new SecurityError("SIGNATURE_INVALID", `signerKeyId no coincide en secuencia ${t.sequence}.`, 403));
    }
    const sigBytes = hexToBytes(t.signatureHex);
    if (!sigBytes) {
      return err(new SecurityError("SIGNATURE_INVALID", `Firma hexadecimal malformada en secuencia ${t.sequence}.`, 403));
    }
    const sigCheck = await signer.verify(TEXT_ENCODER.encode(canonical), sigBytes);
    if (!sigCheck.ok || !sigCheck.value) {
      return err(new SecurityError("SIGNATURE_INVALID", `Firma Ed25519 invalida en secuencia ${t.sequence}.`, 403));
    }

    expectedPrev = t.traceHashHex;
    prevHlc = t.hlc;
  }

  return ok(true);
}
