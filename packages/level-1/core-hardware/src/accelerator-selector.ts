// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { HardwareError } from "./errors.js";
import type { AcceleratorDevice, VideoCodecCapability } from "./types.js";

export interface AcceleratorRequirement {
  readonly workload: "ai" | "video" | "compute";
  readonly precision?: AcceleratorDevice["supportedPrecisions"][number];
  readonly videoCodec?: VideoCodecCapability["codec"];
  readonly requireEncode?: boolean;
  readonly requireDecode?: boolean;
  readonly minVramBytes?: number;
}

function scoreDevice(dev: AcceleratorDevice, req: AcceleratorRequirement): number {
  let score = 0;
  if (req.workload === "ai") {
    if (dev.kind === "npu" || dev.kind === "tpu") score += 100;
    else if (dev.kind === "gpu_discrete") score += 80;
    else if (dev.kind === "gpu_integrated") score += 40;
    score += dev.topsInt8 ?? 0;
  } else if (req.workload === "video") {
    if (dev.kind === "video_engine") score += 100;
    else if (dev.kind === "gpu_discrete") score += 70;
    else if (dev.kind === "gpu_integrated") score += 50;
  } else {
    if (dev.kind === "gpu_discrete") score += 100;
    else if (dev.kind === "gpu_integrated") score += 50;
    else if (dev.kind === "fpga") score += 60;
  }
  if (dev.vramBytes) {
    score += Math.min(50, Math.floor(dev.vramBytes / (1024 * 1024 * 1024)));
  }
  return score;
}

export function selectOptimalAccelerator(
  devices: readonly AcceleratorDevice[],
  req: AcceleratorRequirement
): Result<AcceleratorDevice, HardwareError> {
  const candidates = devices.filter((dev) => {
    if (!dev.available) return false;
    if (req.precision && !dev.supportedPrecisions.includes(req.precision)) return false;
    if (req.minVramBytes !== undefined && (dev.vramBytes ?? 0) < req.minVramBytes && !dev.unifiedMemory) {
      return false;
    }
    if (req.videoCodec) {
      const codecCap = dev.videoCodecs.find((c) => c.codec === req.videoCodec);
      if (!codecCap) return false;
      if (req.requireEncode && !codecCap.encode) return false;
      if (req.requireDecode && !codecCap.decode) return false;
    }
    return true;
  });

  if (candidates.length === 0) {
    return err(
      new HardwareError("HW_ACCELERATOR_NOT_FOUND", `No available accelerator matches workload ${req.workload}`, {
        recoverable: true,
        statusCode: 404
      })
    );
  }

  candidates.sort((a, b) => {
    const diff = scoreDevice(b, req) - scoreDevice(a, req);
    if (diff !== 0) return diff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return ok(candidates[0]!);
}
