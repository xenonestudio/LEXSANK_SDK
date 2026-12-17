// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalEquals, redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";

export interface ProfileAggregate {
  readonly id: string;
  readonly tenantId: string;
  readonly version: number;
  readonly displayName: string;
  readonly avatarSlot?: { readonly mediaAssetId: string; readonly slotKey: string };
  readonly preferences: Readonly<Record<string, unknown>>;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ProfilePatch {
  readonly displayName?: string;
  readonly avatarSlot?: { readonly mediaAssetId: string; readonly slotKey: string };
  readonly preferences?: Readonly<Record<string, unknown>>;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ProfilePatchResult {
  readonly changed: boolean;
  readonly profile: ProfileAggregate;
}

export function applyProfilePatch(
  current: ProfileAggregate,
  patch: ProfilePatch,
  context: ExecutionContext
): Result<ProfilePatchResult, KernelError> {
  const ctx = assertActiveContext(context);
  if (!ctx.ok) return err(ctx.error);

  if (context.tenantId !== current.tenantId) {
    return err(
      new KernelError({
        code: "TENANT_MISMATCH",
        message: "Execution context tenantId does not match profile tenantId",
        statusCode: 403
      })
    );
  }

  const next: ProfileAggregate = {
    ...current,
    displayName: patch.displayName !== undefined ? patch.displayName.trim() : current.displayName,
    ...(patch.avatarSlot !== undefined
      ? { avatarSlot: patch.avatarSlot }
      : current.avatarSlot !== undefined
        ? { avatarSlot: current.avatarSlot }
        : {}),
    preferences: patch.preferences ? { ...current.preferences, ...patch.preferences } : current.preferences,
    ...(patch.metadata !== undefined
      ? { metadata: { ...current.metadata, ...patch.metadata } }
      : current.metadata !== undefined
        ? { metadata: current.metadata }
        : {})
  };

  if (canonicalEquals(current, next)) {
    return ok({ changed: false, profile: current });
  }

  return ok({
    changed: true,
    profile: { ...next, version: current.version + 1 }
  });
}

export function projectPublicProfile(
  profile: ProfileAggregate,
  visibilityMask: readonly string[]
): Record<string, unknown> {
  const allowed = new Set(visibilityMask);
  const out: Record<string, unknown> = {
    id: profile.id,
    displayName: profile.displayName
  };
  if (allowed.has("avatarSlot") && profile.avatarSlot) {
    out["avatarSlot"] = profile.avatarSlot;
  }
  if (allowed.has("preferences")) {
    out["preferences"] = redactObject(profile.preferences);
  }
  if (allowed.has("metadata") && profile.metadata) {
    out["metadata"] = redactObject(profile.metadata);
  }
  return out;
}
