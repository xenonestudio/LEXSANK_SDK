// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { KernelError, err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";

export interface NetFlowFieldSpec {
  readonly fieldType: number;
  readonly length: number;
  readonly enterpriseNumber?: number;
}

export interface NetFlowTemplate {
  readonly exporterIp: string;
  readonly observationDomainId: number;
  readonly templateId: number;
  readonly version: 9 | 10;
  readonly fields: readonly NetFlowFieldSpec[];
  readonly cachedAtMs: number;
}

export interface CanonicalFlowRecord {
  readonly timestampStartMs: number;
  readonly timestampEndMs: number;
  readonly exporterIp: string;
  readonly observationDomainId: number;
  readonly srcIp: string;
  readonly dstIp: string;
  readonly srcPort: number;
  readonly dstPort: number;
  readonly protocol: number;
  readonly tcpFlags: number;
  readonly bytes: number;
  readonly packets: number;
  readonly inIfIndex: number;
  readonly outIfIndex: number;
  readonly samplingRate: number;
  readonly protocolVersion: 9 | 10;
}

export interface NetFlowCollectorConfig {
  readonly clock: ClockProvider;
  readonly allowedExporters?: readonly string[];
  readonly templateTtlMs?: number;
  readonly maxTemplates?: number;
}

/**
 * NetFlow v9 (RFC 3954) / IPFIX (RFC 7011) template cache & exporter guard.
 */
export class NetFlowTemplateCache {
  private readonly clock: ClockProvider;
  private readonly ttlMs: number;
  private readonly maxTemplates: number;
  private readonly allowlist: ReadonlySet<string> | undefined;
  private readonly templates = new Map<string, NetFlowTemplate>();

  public constructor(config: NetFlowCollectorConfig) {
    this.clock = config.clock;
    this.ttlMs = config.templateTtlMs ?? 30 * 60 * 1000;
    this.maxTemplates = config.maxTemplates ?? 4_096;
    this.allowlist = config.allowedExporters ? new Set(config.allowedExporters) : undefined;
  }

  private key(exporterIp: string, domainId: number, templateId: number): string {
    return `${exporterIp}|${domainId}|${templateId}`;
  }

  public isExporterAllowed(exporterIp: string): boolean {
    return this.allowlist === undefined || this.allowlist.has(exporterIp);
  }

  public put(template: Omit<NetFlowTemplate, "cachedAtMs">): Result<void, KernelError> {
    if (!this.isExporterAllowed(template.exporterIp)) {
      return err(new KernelError({ code: "EXPORTER_DENIED", message: "Unauthorized NetFlow/IPFIX exporter.", statusCode: 403 }));
    }
    const k = this.key(template.exporterIp, template.observationDomainId, template.templateId);
    if (!this.templates.has(k) && this.templates.size >= this.maxTemplates) {
      const oldestKey = this.templates.keys().next().value;
      if (oldestKey !== undefined) this.templates.delete(oldestKey);
    }
    this.templates.set(k, Object.freeze({ ...template, cachedAtMs: this.clock.nowMs() }));
    return ok(undefined);
  }

  public get(exporterIp: string, domainId: number, templateId: number): NetFlowTemplate | undefined {
    const k = this.key(exporterIp, domainId, templateId);
    const entry = this.templates.get(k);
    if (!entry) return undefined;
    if (this.clock.nowMs() - entry.cachedAtMs > this.ttlMs) {
      this.templates.delete(k);
      return undefined;
    }
    return entry;
  }

  public normalizeFlow(raw: Omit<CanonicalFlowRecord, "bytes" | "packets"> & { readonly rawBytes: number; readonly rawPackets: number }): Result<CanonicalFlowRecord, KernelError> {
    if (!this.isExporterAllowed(raw.exporterIp)) {
      return err(new KernelError({ code: "EXPORTER_DENIED", message: "Unauthorized NetFlow/IPFIX exporter.", statusCode: 403 }));
    }
    const rate = Math.max(1, Math.floor(raw.samplingRate));
    return ok({
      timestampStartMs: raw.timestampStartMs,
      timestampEndMs: raw.timestampEndMs,
      exporterIp: raw.exporterIp,
      observationDomainId: raw.observationDomainId,
      srcIp: raw.srcIp,
      dstIp: raw.dstIp,
      srcPort: raw.srcPort,
      dstPort: raw.dstPort,
      protocol: raw.protocol,
      tcpFlags: raw.tcpFlags,
      bytes: raw.rawBytes * rate,
      packets: raw.rawPackets * rate,
      inIfIndex: raw.inIfIndex,
      outIfIndex: raw.outIfIndex,
      samplingRate: rate,
      protocolVersion: raw.protocolVersion
    });
  }
}
