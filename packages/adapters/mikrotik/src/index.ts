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

export interface MikroTikTransportBridge {
  fetchSnapshot(target: DeviceTarget, ctx: ExecutionContext): Promise<Result<DesiredConfigEnvelope, ControlPlaneError>>;
  ping(target: DeviceTarget, ctx: ExecutionContext): Promise<Result<number, ControlPlaneError>>;
  executePlan(target: DeviceTarget, plan: MutationPlan, ctx: ExecutionContext): Promise<Result<{ readonly newEtag: string; readonly appliedStepIds: readonly string[] }, ControlPlaneError>>;
  restoreSnapshot(target: DeviceTarget, snapshotId: string, ctx: ExecutionContext): Promise<Result<{ readonly restoredEtag: string }, ControlPlaneError>>;
}

export class MikroTikControlAdapter implements DeviceControlPort {
  private readonly bridge: MikroTikTransportBridge;

  public constructor(bridge: MikroTikTransportBridge) {
    this.bridge = bridge;
  }

  private assertVendor(target: DeviceTarget): Result<void, ControlPlaneError> {
    if (target.vendor !== "mikrotik") {
      return err(new ControlPlaneError("VENDOR_GUARDRAIL_VIOLATION", `Expected mikrotik target, got ${target.vendor}.`, 400));
    }
    if (target.platform !== "routeros_v7" && target.platform !== "routeros_v6") {
      return err(new ControlPlaneError("UNSUPPORTED_CAPABILITY", `Unsupported MikroTik platform ${target.platform}.`, 400));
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

export interface MndpDiscoveryRecord {
  readonly mac?: string;
  readonly identity?: string;
  readonly version?: string;
  readonly platform?: string;
  readonly board?: string;
}

const decoder = new TextDecoder();

/**
 * Passive zero-mutation parser for MikroTik Neighbor Discovery Protocol (MNDP, UDP 5678) TLVs.
 */
export function parseMndpPacket(bytes: Uint8Array): Result<MndpDiscoveryRecord, ControlPlaneError> {
  if (bytes.byteLength < 4) {
    return err(new ControlPlaneError("SCHEMA_INVALID", "MNDP packet truncated (< 4 bytes)."));
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 4;
  let mac: string | undefined;
  let identity: string | undefined;
  let version: string | undefined;
  let platform: string | undefined;
  let board: string | undefined;

  while (offset + 4 <= bytes.byteLength) {
    const type = view.getUint16(offset, false);
    const len = view.getUint16(offset + 2, false);
    offset += 4;
    if (offset + len > bytes.byteLength) {
      return err(new ControlPlaneError("SCHEMA_INVALID", "MNDP TLV length exceeds packet size."));
    }
    const val = bytes.subarray(offset, offset + len);
    if (type === 1 && len === 6) {
      mac = Array.from(val, (b) => b.toString(16).padStart(2, "0")).join(":");
    } else if (type === 5) {
      identity = decoder.decode(val);
    } else if (type === 7) {
      version = decoder.decode(val);
    } else if (type === 8) {
      platform = decoder.decode(val);
    } else if (type === 12) {
      board = decoder.decode(val);
    }
    offset += len;
  }

  return ok({
    ...(mac !== undefined ? { mac } : {}),
    ...(identity !== undefined ? { identity } : {}),
    ...(version !== undefined ? { version } : {}),
    ...(platform !== undefined ? { platform } : {}),
    ...(board !== undefined ? { board } : {})
  });
}
