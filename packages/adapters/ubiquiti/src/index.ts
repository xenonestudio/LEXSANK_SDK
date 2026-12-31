// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import {
  ControlPlaneError,
  type DesiredConfigEnvelope,
  type DeviceControlPort,
  type DeviceTarget,
  type MutationPlan
} from "@lexsank/core-control-plane";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export interface UbiquitiTransportBridge {
  fetchSnapshot(target: DeviceTarget, ctx: ExecutionContext): Promise<Result<DesiredConfigEnvelope, ControlPlaneError>>;
  ping(target: DeviceTarget, ctx: ExecutionContext): Promise<Result<number, ControlPlaneError>>;
  executePlan(target: DeviceTarget, plan: MutationPlan, ctx: ExecutionContext): Promise<Result<{ readonly newEtag: string; readonly appliedStepIds: readonly string[] }, ControlPlaneError>>;
  restoreSnapshot(target: DeviceTarget, snapshotId: string, ctx: ExecutionContext): Promise<Result<{ readonly restoredEtag: string }, ControlPlaneError>>;
}

export class UbiquitiControlAdapter implements DeviceControlPort {
  private readonly bridge: UbiquitiTransportBridge;

  public constructor(bridge: UbiquitiTransportBridge) {
    this.bridge = bridge;
  }

  private assertVendor(target: DeviceTarget): Result<void, ControlPlaneError> {
    if (target.vendor !== "ubiquiti") {
      return err(new ControlPlaneError("VENDOR_GUARDRAIL_VIOLATION", `Expected ubiquiti target, got ${target.vendor}.`, 400));
    }
    if (target.platform !== "unifi_os" && target.platform !== "edgemax" && target.platform !== "airos") {
      return err(new ControlPlaneError("UNSUPPORTED_CAPABILITY", `Unsupported Ubiquiti platform ${target.platform}.`, 400));
    }
    return ok(undefined);
  }

  public async readConfigSnapshot(
    target: DeviceTarget,
    ctx: ExecutionContext
  ): Promise<Result<DesiredConfigEnvelope, ControlPlaneError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new ControlPlaneError("EXECUTION_ABORTED", active.error.message, 499));
    const v = this.assertVendor(target);
    if (!v.ok) return v;
    return this.bridge.fetchSnapshot(target, ctx);
  }

  public async verifyReachability(
    target: DeviceTarget,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly ok: true; readonly latencyMs: number }, ControlPlaneError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new ControlPlaneError("EXECUTION_ABORTED", active.error.message, 499));
    const v = this.assertVendor(target);
    if (!v.ok) return v;
    const pingRes = await this.bridge.ping(target, ctx);
    if (!pingRes.ok) return pingRes;
    return ok({ ok: true as const, latencyMs: pingRes.value });
  }

  public async applyPlan(
    target: DeviceTarget,
    plan: MutationPlan,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly newEtag: string; readonly appliedStepIds: readonly string[] }, ControlPlaneError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new ControlPlaneError("EXECUTION_ABORTED", active.error.message, 499));
    const v = this.assertVendor(target);
    if (!v.ok) return v;
    if (plan.deviceId !== target.deviceId) {
      return err(new ControlPlaneError("SCHEMA_INVALID", "MutationPlan deviceId does not match target."));
    }
    return this.bridge.executePlan(target, plan, ctx);
  }

  public async rollbackToSnapshot(
    target: DeviceTarget,
    snapshotId: string,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly restoredEtag: string }, ControlPlaneError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new ControlPlaneError("EXECUTION_ABORTED", active.error.message, 499));
    const v = this.assertVendor(target);
    if (!v.ok) return v;
    return this.bridge.restoreSnapshot(target, snapshotId, ctx);
  }
}

export interface UbntDiscoveryRecord {
  readonly version: number;
  readonly mac?: string;
  readonly hostname?: string;
  readonly firmware?: string;
  readonly model?: string;
}

const decoder = new TextDecoder();

/**
 * Passive zero-mutation parser for Ubiquiti Discovery v1/v2 frames (UDP 10001).
 */
export function parseUbntDiscoveryPacket(bytes: Uint8Array): Result<UbntDiscoveryRecord, ControlPlaneError> {
  if (bytes.byteLength < 4) {
    return err(new ControlPlaneError("SCHEMA_INVALID", "Ubiquiti discovery packet truncated (< 4 bytes)."));
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = bytes[0] ?? 0;
  const payloadLen = view.getUint16(2, false);
  const end = Math.min(bytes.byteLength, 4 + payloadLen);
  let offset = 4;
  let mac: string | undefined;
  let hostname: string | undefined;
  let firmware: string | undefined;
  let model: string | undefined;

  while (offset + 3 <= end) {
    const type = bytes[offset] ?? 0;
    const len = view.getUint16(offset + 1, false);
    offset += 3;
    if (offset + len > end) {
      return err(new ControlPlaneError("SCHEMA_INVALID", "Ubiquiti discovery TLV exceeds payload."));
    }
    const val = bytes.subarray(offset, offset + len);
    if (type === 0x01 && len === 6) {
      mac = Array.from(val, (b) => b.toString(16).padStart(2, "0")).join(":");
    } else if (type === 0x0b) {
      hostname = decoder.decode(val);
    } else if (type === 0x03) {
      firmware = decoder.decode(val);
    } else if (type === 0x0c) {
      model = decoder.decode(val);
    }
    offset += len;
  }

  return ok({
    version,
    ...(mac !== undefined ? { mac } : {}),
    ...(hostname !== undefined ? { hostname } : {}),
    ...(firmware !== undefined ? { firmware } : {}),
    ...(model !== undefined ? { model } : {})
  });
}
