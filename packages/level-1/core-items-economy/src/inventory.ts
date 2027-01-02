// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createItemsEconomyError, type ItemsEconomyError } from "./errors.js";
import type { ItemDefinition, ItemInstance } from "./types.js";

export interface InventoryContainerOptions {
  readonly containerId: string;
  readonly maxSlots: number;
  readonly maxMassGrams: number;
}

export class InventoryContainer {
  public readonly containerId: string;
  private readonly maxSlots: number;
  private readonly maxMassGrams: number;
  private readonly defs = new Map<string, ItemDefinition>();
  private readonly slots = new Map<string, ItemInstance>();
  private readonly equipped = new Map<string, string>(); // slotName -> instanceId

  public constructor(options: InventoryContainerOptions) {
    this.containerId = options.containerId;
    this.maxSlots = Math.max(1, Math.trunc(options.maxSlots));
    this.maxMassGrams = Math.max(1, Math.trunc(options.maxMassGrams));
  }

  public registerDefinition(def: ItemDefinition): void {
    this.defs.set(def.itemId, def);
  }

  public getTotalMassGrams(): number {
    let total = 0;
    for (const inst of this.slots.values()) {
      const def = this.defs.get(inst.itemId);
      if (def) total += def.physics.massGrams * inst.quantity;
    }
    return total;
  }

  public getSlotCount(): number {
    return this.slots.size;
  }

  public getItem(instanceId: string): ItemInstance | undefined {
    return this.slots.get(instanceId);
  }

  public listItems(): readonly ItemInstance[] {
    return Array.from(this.slots.values());
  }

  public addItem(instance: ItemInstance): Result<ItemInstance, ItemsEconomyError> {
    if (!Number.isInteger(instance.quantity) || instance.quantity <= 0) {
      return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "quantity must be a positive integer"));
    }
    const def = this.defs.get(instance.itemId);
    if (!def) {
      return err(createItemsEconomyError("ITEM_NOT_FOUND", `Definition ${instance.itemId} not registered`));
    }
    const addedMass = def.physics.massGrams * instance.quantity;
    if (this.getTotalMassGrams() + addedMass > this.maxMassGrams) {
      return err(createItemsEconomyError("OVER_WEIGHT_LIMIT", `Adding ${instance.itemId} exceeds ${this.maxMassGrams}g`));
    }

    // Try stacking into existing partial stack of the same itemId with matching condition
    for (const [id, existing] of this.slots.entries()) {
      if (
        existing.itemId === instance.itemId &&
        existing.quantity + instance.quantity <= def.maxStack &&
        existing.durabilityFp === instance.durabilityFp &&
        existing.healthFp === instance.healthFp
      ) {
        const merged: ItemInstance = { ...existing, quantity: existing.quantity + instance.quantity };
        this.slots.set(id, merged);
        return ok(merged);
      }
    }

    if (this.slots.size >= this.maxSlots) {
      return err(createItemsEconomyError("CONTAINER_FULL", `Container ${this.containerId} is full`));
    }
    this.slots.set(instance.instanceId, instance);
    return ok(instance);
  }

  public removeQuantity(instanceId: string, quantity: number): Result<ItemInstance, ItemsEconomyError> {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "quantity must be > 0"));
    }
    const existing = this.slots.get(instanceId);
    if (!existing) {
      return err(createItemsEconomyError("SLOT_NOT_FOUND", `Instance ${instanceId} not found`));
    }
    if (quantity > existing.quantity) {
      return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "Insufficient stack quantity"));
    }
    const remaining = existing.quantity - quantity;
    if (remaining === 0) {
      this.slots.delete(instanceId);
      for (const [slotName, eqId] of this.equipped.entries()) {
        if (eqId === instanceId) this.equipped.delete(slotName);
      }
    } else {
      this.slots.set(instanceId, { ...existing, quantity: remaining });
    }
    return ok({ ...existing, quantity });
  }

  public splitStack(
    instanceId: string,
    splitQuantity: number,
    newInstanceId: string
  ): Result<ItemInstance, ItemsEconomyError> {
    const existing = this.slots.get(instanceId);
    if (!existing) {
      return err(createItemsEconomyError("SLOT_NOT_FOUND", `Instance ${instanceId} not found`));
    }
    if (!Number.isInteger(splitQuantity) || splitQuantity <= 0 || splitQuantity >= existing.quantity) {
      return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "splitQuantity must be between 1 and quantity - 1"));
    }
    if (this.slots.size >= this.maxSlots) {
      return err(createItemsEconomyError("CONTAINER_FULL", `Container ${this.containerId} is full`));
    }
    this.slots.set(instanceId, { ...existing, quantity: existing.quantity - splitQuantity });
    const created: ItemInstance = { ...existing, instanceId: newInstanceId, quantity: splitQuantity };
    this.slots.set(newInstanceId, created);
    return ok(created);
  }

  public equip(slotName: string, instanceId: string): Result<void, ItemsEconomyError> {
    const existing = this.slots.get(instanceId);
    if (!existing) {
      return err(createItemsEconomyError("SLOT_NOT_FOUND", `Instance ${instanceId} not found`));
    }
    if (existing.durabilityFp <= 0 || existing.healthFp <= 0) {
      return err(createItemsEconomyError("ITEM_BROKEN", `Instance ${instanceId} is broken and cannot be equipped`));
    }
    if (this.equipped.has(slotName)) {
      return err(createItemsEconomyError("EQUIPMENT_SLOT_OCCUPIED", `Equipment slot ${slotName} is already occupied`));
    }
    this.equipped.set(slotName, instanceId);
    return ok(undefined);
  }

  public unequip(slotName: string): Result<string, ItemsEconomyError> {
    const id = this.equipped.get(slotName);
    if (!id) {
      return err(createItemsEconomyError("SLOT_NOT_FOUND", `Equipment slot ${slotName} is empty`));
    }
    this.equipped.delete(slotName);
    return ok(id);
  }

  public getEquipped(slotName: string): ItemInstance | undefined {
    const id = this.equipped.get(slotName);
    return id !== undefined ? this.slots.get(id) : undefined;
  }

  public transferTo(
    target: InventoryContainer,
    instanceId: string,
    quantity: number
  ): Result<ItemInstance, ItemsEconomyError> {
    const existing = this.slots.get(instanceId);
    if (!existing) {
      return err(createItemsEconomyError("SLOT_NOT_FOUND", `Instance ${instanceId} not found`));
    }
    const def = this.defs.get(existing.itemId);
    if (def && !target.defs.has(def.itemId)) target.registerDefinition(def);

    const moved: ItemInstance = { ...existing, quantity };
    const removed = this.removeQuantity(instanceId, quantity);
    if (!removed.ok) return removed;

    const added = target.addItem(moved);
    if (!added.ok) {
      // Roll back into source container deterministically
      this.addItem(moved);
      return added;
    }
    return added;
  }
}
