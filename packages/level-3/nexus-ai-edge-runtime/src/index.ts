// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { type ThermalState } from "@lexsank/core-hw-router";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";

export type EdgeModality = "asr" | "slm" | "vlm" | "mcp_tool";

export interface EdgeExecutionDecision {
  readonly modality: EdgeModality;
  readonly thermalState: ThermalState;
  readonly allowed: boolean;
  readonly degraded: boolean;
  readonly mitigationReason: string;
  readonly maxTokensHint: number;
  readonly hlcTimestamp: string;
  readonly auditDigestHex: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface EdgeModalityRequest {
  readonly modality: EdgeModality;
  readonly thermalState: ThermalState;
  readonly requestedMaxTokens?: number;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export class NexusAiEdgeRuntime {
  public constructor(private readonly hlc: BoundedHlcClock) {}

  public async planModalityExecution(
    req: EdgeModalityRequest,
    ctx: ExecutionContext
  ): Promise<Result<EdgeExecutionDecision, { readonly code: string; readonly message: string }>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err({ code: active.error.code, message: active.error.message });
    }

    const requestedTokens = req.requestedMaxTokens ?? 512;
    const isHeavy = req.modality === "slm" || req.modality === "vlm";

    let allowed = true;
    let degraded = false;
    let maxTokensHint = requestedTokens;
    let mitigationReason = "nominal";

    if (req.thermalState === "emergency" && isHeavy) {
      allowed = false;
      degraded = true;
      maxTokensHint = 0;
      mitigationReason = "emergency_thermal_halt";
    } else if (req.thermalState === "throttled" && isHeavy) {
      degraded = true;
      maxTokensHint = Math.max(64, Math.trunc(requestedTokens / 2));
      mitigationReason = "thermal_token_throttle";
    } else if (req.thermalState === "elevated" && isHeavy) {
      degraded = true;
      maxTokensHint = Math.max(128, Math.trunc((requestedTokens * 3) / 4));
      mitigationReason = "thermal_elevated_cap";
    } else {
      mitigationReason = req.thermalState;
    }

    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const metadata = redactObject({
      modality: req.modality,
      thermalState: req.thermalState,
      ...(req.attributes ?? {})
    }) as Readonly<Record<string, unknown>>;

    const auditDigestHex = await digestHex(
      "SHA-256",
      canonicalJson({
        modality: req.modality,
        thermalState: req.thermalState,
        allowed,
        degraded,
        maxTokensHint,
        hlcTimestamp
      })
    );

    return ok({
      modality: req.modality,
      thermalState: req.thermalState,
      allowed,
      degraded,
      mitigationReason,
      maxTokensHint,
      hlcTimestamp,
      auditDigestHex,
      metadata
    });
  }
}
