// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import type { PeripheralDevice, PeripheralKind } from "./types.js";

export interface HotplugDiff {
  readonly added: readonly PeripheralDevice[];
  readonly removed: readonly PeripheralDevice[];
  readonly updated: readonly PeripheralDevice[];
}

export class PeripheralRegistry {
  private readonly devices = new Map<string, PeripheralDevice>();

  public constructor(initial: readonly PeripheralDevice[] = []) {
    for (const d of initial) {
      this.devices.set(d.id, d);
    }
  }

  public listByKind(kind: PeripheralKind): readonly PeripheralDevice[] {
    const out: PeripheralDevice[] = [];
    for (const d of this.devices.values()) {
      if (d.kind === kind) out.push(d);
    }
    return out;
  }

  public listAll(): readonly PeripheralDevice[] {
    return [...this.devices.values()];
  }

  public applySnapshot(next: readonly PeripheralDevice[]): HotplugDiff {
    const nextMap = new Map<string, PeripheralDevice>();
    const added: PeripheralDevice[] = [];
    const removed: PeripheralDevice[] = [];
    const updated: PeripheralDevice[] = [];

    for (const dev of next) {
      nextMap.set(dev.id, dev);
      const prev = this.devices.get(dev.id);
      if (!prev) {
        added.push(dev);
      } else if (prev.connected !== dev.connected || prev.permissionState !== dev.permissionState) {
        updated.push(dev);
      }
    }
    for (const [id, prev] of this.devices.entries()) {
      if (!nextMap.has(id)) {
        removed.push(prev);
      }
    }

    this.devices.clear();
    for (const [id, dev] of nextMap.entries()) {
      this.devices.set(id, dev);
    }

    return { added, removed, updated };
  }

  public toRedactedSnapshot(): readonly Readonly<Record<string, unknown>>[] {
    return [...this.devices.values()].map((dev) => {
      const { busPath: _bp, ...rest } = dev;
      void _bp;
      return redactObject(rest);
    });
  }
}
