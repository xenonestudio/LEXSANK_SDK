// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { MikroTikControlAdapter, parseMndpPacket } from "../../packages/adapters/mikrotik/dist/index.js";
import { UbiquitiControlAdapter, parseUbntDiscoveryPacket } from "../../packages/adapters/ubiquiti/dist/index.js";
import { NetFlowTemplateCache } from "../../packages/adapters/netflow/dist/index.js";
import { GnmiTelemetryProcessor, normalizeYangPath } from "../../packages/adapters/gnmi/dist/index.js";

const ctx = { tenantId: "t-net", correlationId: "corr-wave-a" };

// 1. MikroTik adapter guardrail + MNDP parser
{
  const adapter = new MikroTikControlAdapter({
    async fetchSnapshot() { return ok({ envelopeId: "e1", tenantId: "t-net", deviceId: "mk-1", revision: 1, etag: "v1", createdAtHlc: "0", digestSha256Hex: "aa", sections: [] }); },
    async ping() { return ok(3); },
    async executePlan() { return ok({ newEtag: "v2", appliedStepIds: ["s1"] }); },
    async restoreSnapshot() { return ok({ restoredEtag: "v1" }); }
  });
  const badVendor = await adapter.verifyReachability({ tenantId: "t-net", deviceId: "u1", vendor: "ubiquiti", platform: "unifi_os", firmwareVersion: "4", capabilities: [] }, ctx);
  assert.equal(badVendor.ok, false);
  assert.equal(badVendor.error.code, "VENDOR_GUARDRAIL_VIOLATION");

  const goodPing = await adapter.verifyReachability({ tenantId: "t-net", deviceId: "mk-1", vendor: "mikrotik", platform: "routeros_v7", firmwareVersion: "7.15", capabilities: [] }, ctx);
  assert.equal(goodPing.value?.latencyMs, 3);

  // MNDP TLV: header(4) + identity(type=5, len=4, "Core")
  const mndp = new Uint8Array([0, 0, 0, 1, 0, 5, 0, 4, 67, 111, 114, 101]);
  const parsed = parseMndpPacket(mndp);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.identity, "Core");
}

// 2. Ubiquiti adapter guardrail + Discovery v2 parser
{
  const adapter = new UbiquitiControlAdapter({
    async fetchSnapshot() { return ok({ envelopeId: "e2", tenantId: "t-net", deviceId: "ub-1", revision: 1, etag: "v1", createdAtHlc: "0", digestSha256Hex: "bb", sections: [] }); },
    async ping() { return ok(5); },
    async executePlan() { return ok({ newEtag: "v2", appliedStepIds: ["s1"] }); },
    async restoreSnapshot() { return ok({ restoredEtag: "v1" }); }
  });
  const goodPing = await adapter.verifyReachability({ tenantId: "t-net", deviceId: "ub-1", vendor: "ubiquiti", platform: "unifi_os", firmwareVersion: "4", capabilities: [] }, ctx);
  assert.equal(goodPing.value?.latencyMs, 5);

  // UBNT TLV: version=2, cmd=0, len=5, type=0x0b(hostname), len=2, "AP"
  const ubnt = new Uint8Array([2, 0, 0, 5, 0x0b, 0, 2, 65, 80]);
  const parsed = parseUbntDiscoveryPacket(ubnt);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.hostname, "AP");
}

// 3. NetFlow v9 / IPFIX template cache TTL & exporter allowlist
{
  const clock = new ManualClock(1_000);
  const cache = new NetFlowTemplateCache({ clock, allowedExporters: ["10.0.0.1"], templateTtlMs: 10_000 });
  assert.equal(cache.put({ exporterIp: "9.9.9.9", observationDomainId: 1, templateId: 256, version: 9, fields: [] }).error?.code, "EXPORTER_DENIED");
  assert.equal(cache.put({ exporterIp: "10.0.0.1", observationDomainId: 1, templateId: 256, version: 10, fields: [{ fieldType: 1, length: 4 }] }).ok, true);
  assert.ok(cache.get("10.0.0.1", 1, 256));
  clock.advanceBy(11_000);
  assert.equal(cache.get("10.0.0.1", 1, 256), undefined);

  const flow = cache.normalizeFlow({
    timestampStartMs: 100, timestampEndMs: 200, exporterIp: "10.0.0.1", observationDomainId: 1,
    srcIp: "10.0.0.2", dstIp: "10.0.0.3", srcPort: 1234, dstPort: 443, protocol: 6, tcpFlags: 0x18,
    rawBytes: 500, rawPackets: 5, inIfIndex: 1, outIfIndex: 2, samplingRate: 10, protocolVersion: 10
  });
  assert.equal(flow.value?.bytes, 5000);
  assert.equal(flow.value?.packets, 50);
}

// 4. gNMI telemetry processor (path normalization, ON_CHANGE dedup, counter rate/sec)
{
  const clock = new ManualClock(1_000);
  const proc = new GnmiTelemetryProcessor(clock);
  assert.equal(normalizeYangPath("//interfaces//interface/eth0/"), "interfaces/interface/eth0");

  const ev1 = proc.ingest({ timestampNs: 1n, targetId: "r1", subscriptionName: "state", mode: "ON_CHANGE", rawPath: "/interfaces/eth0/oper", metricValue: "UP" });
  const ev2 = proc.ingest({ timestampNs: 2n, targetId: "r1", subscriptionName: "state", mode: "ON_CHANGE", rawPath: "/interfaces/eth0/oper", metricValue: "UP" });
  const ev3 = proc.ingest({ timestampNs: 3n, targetId: "r1", subscriptionName: "state", mode: "ON_CHANGE", rawPath: "/interfaces/eth0/oper", metricValue: "DOWN" });
  assert.equal(ev1.value?.metricValue, "UP");
  assert.equal(ev2.value, null, "duplicate ON_CHANGE must be dropped");
  assert.equal(ev3.value?.metricValue, "DOWN");

  proc.ingest({ timestampNs: 10n, targetId: "r1", subscriptionName: "bw", mode: "SAMPLE", rawPath: "/if/in-octets", metricValue: 1000, isMonotonicCounter: true });
  clock.advanceBy(2_000);
  const rate = proc.ingest({ timestampNs: 20n, targetId: "r1", subscriptionName: "bw", mode: "SAMPLE", rawPath: "/if/in-octets", metricValue: 3000, isMonotonicCounter: true });
  assert.equal(rate.value?.ratePerSec, 1000);
}

console.log("PASS: wave-a-net adapters (4/4 verification groups)");
