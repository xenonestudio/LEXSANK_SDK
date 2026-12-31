// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import { createRoutingError, type RoutingError } from "../errors.js";
import type { ExecutorPort } from "../ports/executor-port.js";
import type { ThermalSensorPort } from "../ports/thermal-sensor-port.js";
import { BackendRegistry } from "../registry/backend-registry.js";
import { HealthTracker, type HealthTrackerOptions } from "../registry/health-tracker.js";
import { computeBackendScore, rankCandidates, type ScoredCandidate } from "../scoring/cost-model.js";
import { ThermalGovernor, type ThermalGovernorOptions } from "../thermal/governor.js";
import { planThermalMitigation } from "../thermal/mitigation.js";
import type {
  BackendDescriptor,
  ExecutionHint,
  RoutingAuditRecord,
  RoutingDecision,
  ThermalState,
  WorkloadProfile
} from "../types.js";
import { buildFallbackChain } from "./failover-chain.js";

export interface DynamicBackendRouterOptions {
  readonly clock: ClockProvider;
  readonly backends: readonly BackendDescriptor[];
  readonly thermalSensor?: ThermalSensorPort;
  readonly healthOptions?: HealthTrackerOptions;
  readonly thermalOptions?: ThermalGovernorOptions;
  readonly onAudit?: (record: RoutingAuditRecord) => void;
  readonly baseBatchSize?: number;
  readonly baseConcurrency?: number;
}

export class DynamicBackendRouter {
  public readonly registry: BackendRegistry;
  public readonly health: HealthTracker;
  public readonly thermal: ThermalGovernor;
  private readonly clock: ClockProvider;
  private readonly thermalSensor: ThermalSensorPort | undefined;
  private readonly onAudit: ((record: RoutingAuditRecord) => void) | undefined;
  private readonly baseBatchSize: number;
  private readonly baseConcurrency: number;
  private readonly activeByWorkload = new Map<string, string>();

  public constructor(options: DynamicBackendRouterOptions) {
    this.clock = options.clock;
    this.registry = new BackendRegistry(options.backends);
    this.health = new HealthTracker(options.clock, options.healthOptions);
    this.thermal = new ThermalGovernor(options.clock, options.thermalOptions);
    this.thermalSensor = options.thermalSensor;
    this.onAudit = options.onAudit;
    this.baseBatchSize = options.baseBatchSize ?? 4;
    this.baseConcurrency = options.baseConcurrency ?? 2;
  }

  private emitAudit(
    workloadId: string,
    thermalState: ThermalState,
    reasonCode: string,
    fromBackendId?: string,
    toBackendId?: string
  ): void {
    if (!this.onAudit) return;
    const decidedAtMs = this.clock.nowMs();
    const payload = {
      workloadId,
      ...(fromBackendId !== undefined ? { fromBackendId } : {}),
      ...(toBackendId !== undefined ? { toBackendId } : {}),
      thermalState,
      reasonCode,
      decidedAtMs
    };
    const receiptDigest = canonicalJson(payload);
    this.onAudit({
      ...payload,
      receiptDigest
    });
  }

  public async refreshThermalSnapshots(context: ExecutionContext): Promise<void> {
    if (!this.thermalSensor) return;
    for (const backend of this.registry.list()) {
      const snap = await this.thermalSensor.readSnapshot(backend.backendId, context);
      if (snap.ok) {
        this.thermal.update(backend.kind, snap.value);
      }
    }
  }

  public select(workload: WorkloadProfile): Result<RoutingDecision, RoutingError> {
    const allBackends = this.registry.list();
    if (allBackends.length === 0) {
      return err(createRoutingError("RT_NO_COMPATIBLE_BACKEND", "No compute backends registered"));
    }

    const maxThroughput = allBackends.reduce(
      (max, b) => (b.relativeThroughput > max ? b.relativeThroughput : max),
      1
    );
    const activeBackendId = this.activeByWorkload.get(workload.workloadId);
    const candidates: ScoredCandidate[] = [];
    let sawThermalLockout = false;
    let sawCircuitOpen = false;
    let sawMemoryExhausted = false;

    for (const backend of allBackends) {
      if (this.thermal.isLockedOut(backend.backendId)) {
        sawThermalLockout = true;
        continue;
      }
      if (!this.health.canDispatch(backend.backendId, workload.workloadId)) {
        sawCircuitOpen = true;
        continue;
      }
      if (this.registry.getAvailableMemoryBytes(backend.backendId) < workload.estimatedMemoryBytes) {
        sawMemoryExhausted = true;
        continue;
      }
      if (!this.registry.isCompatible(backend, workload)) {
        continue;
      }

      const thermalState = this.thermal.getState(backend.backendId);
      const score = computeBackendScore({
        backend,
        workload,
        availableMemoryBytes: this.registry.getAvailableMemoryBytes(backend.backendId),
        thermalState,
        maxThroughput,
        ...(activeBackendId !== undefined ? { activeBackendId } : {})
      });
      candidates.push({ backend, score });
    }

    if (candidates.length === 0) {
      if (sawThermalLockout) {
        return err(createRoutingError("RT_THERMAL_LOCKOUT", "All compatible backends are thermally locked out"));
      }
      if (sawCircuitOpen) {
        return err(createRoutingError("RT_CIRCUIT_OPEN", "All compatible backends have open circuit breakers"));
      }
      if (sawMemoryExhausted) {
        return err(createRoutingError("RT_MEMORY_EXHAUSTED", "Insufficient memory across compatible backends"));
      }
      return err(createRoutingError("RT_NO_COMPATIBLE_BACKEND", `No compatible backend for workload ${workload.workloadId}`));
    }

    const ranked = rankCandidates(candidates);
    const primary = ranked[0];
    if (!primary) {
      return err(createRoutingError("RT_NO_COMPATIBLE_BACKEND", "No ranked backend available"));
    }

    const resolvedPrecision = this.registry.resolvePrecision(primary.backend, workload);
    if (!resolvedPrecision) {
      return err(createRoutingError("RT_UNSUPPORTED_OP", "No compatible precision found", { backendId: primary.backend.backendId }));
    }

    const thermalState = this.thermal.getState(primary.backend.backendId);
    const mitigation = planThermalMitigation(
      primary.backend,
      workload,
      resolvedPrecision,
      thermalState,
      this.baseBatchSize,
      this.baseConcurrency
    );
    const fallbackChain = buildFallbackChain(ranked, primary.backend.backendId, workload);
    const decidedAtMs = this.clock.nowMs();

    if (activeBackendId !== primary.backend.backendId) {
      this.emitAudit(
        workload.workloadId,
        thermalState,
        activeBackendId ? `MIGRATE_${mitigation.reasonCode}` : `SELECT_${mitigation.reasonCode}`,
        activeBackendId,
        primary.backend.backendId
      );
      this.activeByWorkload.set(workload.workloadId, primary.backend.backendId);
    }

    return ok({
      selectedBackendId: primary.backend.backendId,
      selectedKind: primary.backend.kind,
      activePrecision: mitigation.activePrecision,
      maxBatchSize: mitigation.maxBatchSize,
      maxConcurrency: mitigation.maxConcurrency,
      thermalState,
      fallbackChain,
      reasonCode: mitigation.reasonCode,
      decidedAtMs
    });
  }

  public async execute<TInput, TOutput>(
    workload: WorkloadProfile,
    input: TInput,
    executor: ExecutorPort,
    context: ExecutionContext
  ): Promise<Result<TOutput, RoutingError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(createRoutingError("RT_ABORTED", active.error.message, { recoverable: false }));
    }

    await this.refreshThermalSnapshots(context);
    const initial = this.select(workload);
    if (!initial.ok) return initial;

    const attemptIds = [initial.value.selectedBackendId, ...initial.value.fallbackChain];
    let lastError: RoutingError | undefined;
    let prevBackendId: string | undefined;

    for (const backendId of attemptIds) {
      if (context.signal?.aborted) {
        return err(createRoutingError("RT_ABORTED", "Execution aborted during failover", { recoverable: false }));
      }
      const backend = this.registry.get(backendId);
      if (!backend) continue;
      if (!this.health.canDispatch(backendId, workload.workloadId)) continue;
      if (this.thermal.isLockedOut(backendId)) continue;

      const precision = this.registry.resolvePrecision(backend, workload);
      if (!precision) continue;

      const thermalState = this.thermal.getState(backendId);
      const mitigation = planThermalMitigation(
        backend,
        workload,
        precision,
        thermalState,
        this.baseBatchSize,
        this.baseConcurrency
      );
      const hint: ExecutionHint = {
        backendId,
        kind: backend.kind,
        activePrecision: mitigation.activePrecision,
        maxBatchSize: mitigation.maxBatchSize,
        maxConcurrency: mitigation.maxConcurrency,
        thermalState
      };

      const reserved = this.registry.reserveMemory(backendId, workload.estimatedMemoryBytes);
      if (!reserved) {
        lastError = createRoutingError("RT_MEMORY_EXHAUSTED", "Pool memory exhausted during dispatch", { backendId });
        this.emitAudit(workload.workloadId, thermalState, "FAILOVER_MEMORY_EXHAUSTED", prevBackendId, backendId);
        prevBackendId = backendId;
        continue;
      }

      this.health.beginProbeIfHalfOpen(backendId);
      try {
        const result = await executor.execute<TInput, TOutput>(hint, workload, input, context);
        if (result.ok) {
          this.health.recordSuccess(backendId);
          if (this.activeByWorkload.get(workload.workloadId) !== backendId) {
            this.emitAudit(workload.workloadId, thermalState, "FAILOVER_RECOVERED", this.activeByWorkload.get(workload.workloadId), backendId);
            this.activeByWorkload.set(workload.workloadId, backendId);
          }
          return result;
        }

        lastError = result.error;
        if (result.error.code === "RT_ABORTED") {
          return result;
        }
        if (result.error.code === "RT_UNSUPPORTED_OP") {
          this.health.excludeForWorkload(backendId, workload.workloadId);
          this.emitAudit(workload.workloadId, thermalState, "FAILOVER_UNSUPPORTED_OP", prevBackendId, backendId);
        } else if (result.error.code === "RT_MEMORY_EXHAUSTED") {
          this.emitAudit(workload.workloadId, thermalState, "FAILOVER_OOM", prevBackendId, backendId);
        } else {
          this.health.recordHardFailure(backendId);
          this.emitAudit(workload.workloadId, thermalState, `FAILOVER_${result.error.code}`, prevBackendId, backendId);
        }
        prevBackendId = backendId;
      } finally {
        this.registry.releaseMemory(backendId, workload.estimatedMemoryBytes);
      }
    }

    return err(
      createRoutingError(
        "RT_FALLBACK_EXHAUSTED",
        lastError ? `All backends failed. Last error: ${lastError.code}` : "No eligible backend executed workload",
        {
          recoverable: false,
          ...(lastError?.backendId !== undefined ? { backendId: lastError.backendId } : {})
        }
      )
    );
  }
}
