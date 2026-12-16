// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { matchesPattern } from "@lexsank/core-patterns";

export interface MediaAssetDescriptor {
  readonly assetId: string;
  readonly tenantId: string;
  readonly slotKind: string;
  readonly mimeType: string;
  readonly byteLength: number;
  readonly contentSha256: string;
  readonly parentAssetSha256?: string;
  readonly lineageChainHash: string;
}

export interface EntityMediaLink {
  readonly entityId: string;
  readonly entityKind: string;
  readonly slotKind: string;
  readonly assetId: string;
}

export async function computeLineageHash(
  currentSha256: string,
  parentLineageHash?: string
): Promise<string> {
  const payload = canonicalJson({
    currentSha256: currentSha256.toLowerCase(),
    parentLineageHash: parentLineageHash ? parentLineageHash.toLowerCase() : null
  });
  return digestHex("SHA-256", payload);
}

export class MediaAclEvaluator {
  public canAccess(grantedPatterns: readonly string[], slotPath: string): boolean {
    return grantedPatterns.some((pattern) => matchesPattern(pattern, slotPath, ":"));
  }
}
