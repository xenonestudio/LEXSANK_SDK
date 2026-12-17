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

function hexToBytes(hex: string): Uint8Array {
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
    const canonical = canonicalizeUnsignedTrace(unsigned);
    const computedHash = await digestHex("SHA-256", canonical);
    if (!timingSafeEqualHex(computedHash, t.traceHashHex)) {
      return err(new SecurityError("AUDIT_CHAIN_BROKEN", `Hash manipulado en secuencia ${t.sequence}.`, 409));
    }
    const sigCheck = await signer.verify(TEXT_ENCODER.encode(canonical), hexToBytes(t.signatureHex));
    if (!sigCheck.ok || !sigCheck.value) {
      return err(new SecurityError("SIGNATURE_INVALID", `Firma Ed25519 invalida en secuencia ${t.sequence}.`, 403));
    }

    expectedPrev = t.traceHashHex;
    prevHlc = t.hlc;
  }

  return ok(true);
}
