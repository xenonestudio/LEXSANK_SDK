// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";

export interface RecipeIngredient {
  readonly itemId: string;
  readonly quantity: number;
}

export interface CraftingRecipe {
  readonly recipeId: string;
  readonly outputItemId: string;
  readonly outputQuantity: number;
  readonly durationMs: number;
  readonly ingredients: readonly RecipeIngredient[];
}

export interface CraftingJob {
  readonly jobId: string;
  readonly recipeId: string;
  readonly outputItemId: string;
  readonly outputQuantity: number;
  readonly startedAtMs: number;
  readonly finishesAtMs: number;
}

export interface CraftingError {
  readonly code: "RECIPE_NOT_FOUND" | "INSUFFICIENT_INGREDIENTS" | "JOB_NOT_READY" | "QUEUE_FULL";
  readonly message: string;
}

export class CraftingQueue {
  private readonly recipes = new Map<string, CraftingRecipe>();
  private readonly jobs: CraftingJob[] = [];
  private nextSeq = 1;

  public constructor(
    private readonly clock: ClockProvider,
    private readonly maxJobs = 16
  ) {}

  public registerRecipe(recipe: CraftingRecipe): void {
    this.recipes.set(recipe.recipeId, recipe);
  }

  public canCraft(recipeId: string, stock: Readonly<Record<string, number>>): boolean {
    const recipe = this.recipes.get(recipeId);
    if (!recipe) return false;
    return recipe.ingredients.every((ing) => (stock[ing.itemId] ?? 0) >= ing.quantity);
  }

  public enqueue(
    recipeId: string,
    stock: Readonly<Record<string, number>>
  ): Result<{ readonly job: CraftingJob; readonly remainingStock: Record<string, number> }, CraftingError> {
    if (this.jobs.length >= this.maxJobs) {
      return err({ code: "QUEUE_FULL", message: `Crafting queue limit (${this.maxJobs}) reached` });
    }
    const recipe = this.recipes.get(recipeId);
    if (!recipe) {
      return err({ code: "RECIPE_NOT_FOUND", message: `Recipe ${recipeId} not found` });
    }
    if (!this.canCraft(recipeId, stock)) {
      return err({ code: "INSUFFICIENT_INGREDIENTS", message: `Missing ingredients for recipe ${recipeId}` });
    }

    const remainingStock: Record<string, number> = { ...stock };
    for (const ing of recipe.ingredients) {
      remainingStock[ing.itemId] = (remainingStock[ing.itemId] ?? 0) - ing.quantity;
    }

    const nowMs = this.clock.nowMs();
    const job: CraftingJob = {
      jobId: `craft-${this.nextSeq++}`,
      recipeId: recipe.recipeId,
      outputItemId: recipe.outputItemId,
      outputQuantity: recipe.outputQuantity,
      startedAtMs: nowMs,
      finishesAtMs: nowMs + Math.max(0, recipe.durationMs)
    };
    this.jobs.push(job);
    return ok({ job, remainingStock });
  }

  public collectCompleted(): readonly CraftingJob[] {
    const nowMs = this.clock.nowMs();
    const ready: CraftingJob[] = [];
    const pending: CraftingJob[] = [];
    for (const j of this.jobs) {
      if (nowMs >= j.finishesAtMs) ready.push(j);
      else pending.push(j);
    }
    this.jobs.length = 0;
    this.jobs.push(...pending);
    return ready;
  }
}
