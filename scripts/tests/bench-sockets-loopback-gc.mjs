// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { performance } from "node:perf_hooks";

import {
  NodeStreamMultiplexedDriver,
  NodeWebSocketMultiplexedDriver
} from "@lexsank/adapter-sockets-node";

const REPORT_PATH = path.resolve(process.cwd(), ".antigravity", "test_reports", "sockets_loopback_gc.json");
const soakMinutes = Number(process.env.SOAK_MINUTES ?? "0");
const soakSeconds = soakMinutes > 0 ? soakMinutes * 60 : Number(process.env.SOAK_SECONDS ?? "10");
const hasGc = typeof globalThis.gc === "function";

const toMb = (bytes) => Number((bytes / (1024 * 1024)).toFixed(2));
const percentile = (sorted, p) =>
  sorted.length === 0
    ? 0
    : Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(3));

// 1. Real TCP loopback benchmark with NodeStreamMultiplexedDriver
async function runTcpLoopbackSoak() {
  let receivedMessages = 0;
  let receivedBytes = 0;
  let protocolViolations = 0;
  const rttsMs = [];
  const heapSamples = [];

  const serverDrivers = [];
  const server = net.createServer((srvSocket) => {
    const drv = new NodeStreamMultiplexedDriver(srvSocket, {
      sessionId: `srv-${serverDrivers.length + 1}`,
      tenantId: "t-bench",
      maxFrameBytes: 1024,
      onProtocolViolation: () => {
        protocolViolations++;
      }
    });
    drv.session.openChannel({ channelId: 7, priority: 1 });
    drv.session.onMessage(7, (payload) => {
      receivedMessages++;
      receivedBytes += payload.byteLength;
    });
    serverDrivers.push(drv);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const socket = net.createConnection({ host: "127.0.0.1", port: addr.port });
  await new Promise((resolve) => socket.once("connect", resolve));

  let pendingPingAt = 0;
  const clientDriver = new NodeStreamMultiplexedDriver(socket, {
    sessionId: "cli-1",
    tenantId: "t-bench",
    maxFrameBytes: 1024,
    onPong: () => {
      if (pendingPingAt > 0) {
        rttsMs.push(performance.now() - pendingPingAt);
        pendingPingAt = 0;
      }
    },
    onProtocolViolation: () => {
      protocolViolations++;
    }
  });
  clientDriver.session.openChannel({ channelId: 7, priority: 1 });

  if (hasGc) globalThis.gc();
  const heapStartMb = toMb(process.memoryUsage().heapUsed);
  const rssStartMb = toMb(process.memoryUsage().rss);

  const payload = new Uint8Array(256);
  for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff;

  const t0 = performance.now();
  const endAt = t0 + soakSeconds * 1000;
  let sentMessages = 0;
  let nextSampleAt = t0 + Math.min(2000, Math.max(500, (soakSeconds * 1000) / 5));

  while (performance.now() < endAt) {
    for (let i = 0; i < 64; i++) {
      await clientDriver.session.send(7, payload);
      sentMessages++;
    }
    if (pendingPingAt === 0) {
      pendingPingAt = performance.now();
      clientDriver.session.sendPing(sentMessages);
    }
    await new Promise((resolve) => setImmediate(resolve));

    const now = performance.now();
    if (now >= nextSampleAt) {
      if (hasGc) globalThis.gc();
      const mem = process.memoryUsage();
      heapSamples.push({
        sec: Number(((now - t0) / 1000).toFixed(1)),
        heapUsedMb: toMb(mem.heapUsed),
        rssMb: toMb(mem.rss),
        sentMessages,
        receivedMessages
      });
      nextSampleAt = now + Math.max(1000, (soakSeconds * 1000) / 10);
    }
  }

  // Wait up to 2s for tail delivery
  const drainDeadline = performance.now() + 2000;
  while (receivedMessages < sentMessages && performance.now() < drainDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  const elapsedSec = (performance.now() - t0) / 1000;
  socket.end();
  await new Promise((resolve) => server.close(resolve));
  if (hasGc) globalThis.gc();
  const heapEndMb = toMb(process.memoryUsage().heapUsed);
  const rssEndMb = toMb(process.memoryUsage().rss);

  rttsMs.sort((a, b) => a - b);
  assert.equal(protocolViolations, 0, `Protocol violations detected: ${protocolViolations}`);

  return {
    durationSec: Number(elapsedSec.toFixed(2)),
    gcExposed: hasGc,
    sentMessages,
    receivedMessages,
    deliveryRatio: sentMessages > 0 ? Number((receivedMessages / sentMessages).toFixed(4)) : 1,
    msgsPerSec: Math.round(receivedMessages / elapsedSec),
    mbPerSec: Number((receivedBytes / (1024 * 1024) / elapsedSec).toFixed(2)),
    pingRttP50Ms: percentile(rttsMs, 0.5),
    pingRttP95Ms: percentile(rttsMs, 0.95),
    pingRttP99Ms: percentile(rttsMs, 0.99),
    heapStartMb,
    heapEndMb,
    heapDeltaMb: Number((heapEndMb - heapStartMb).toFixed(2)),
    rssStartMb,
    rssEndMb,
    rssDeltaMb: Number((rssEndMb - rssStartMb).toFixed(2)),
    protocolViolations,
    heapSamples
  };
}

// 2. WebSocket multiplexed driver backpressure & burst test (in-process duplex)
async function runWsDriverBurst() {
  class DuplexWs extends EventEmitter {
    constructor(highWaterBytes) {
      super();
      this.readyState = 1;
      this.bufferedAmount = 0;
      this.peer = null;
      this.highWaterBytes = highWaterBytes;
      this.framesSent = 0;
    }
    send(data) {
      this.framesSent++;
      this.bufferedAmount += data.byteLength;
      setImmediate(() => {
        this.bufferedAmount = Math.max(0, this.bufferedAmount - data.byteLength);
        this.peer?.emit("message", data);
      });
    }
    close() {
      this.readyState = 3;
      this.emit("close");
    }
  }

  const wsClient = new DuplexWs(4096);
  const wsServer = new DuplexWs(4096);
  wsClient.peer = wsServer;
  wsServer.peer = wsClient;

  let wsReceived = 0;
  const drvSrv = new NodeWebSocketMultiplexedDriver(wsServer, {
    sessionId: "ws-srv",
    tenantId: "t-ws",
    maxFrameBytes: 512,
    highWaterMarkBytes: 4096,
    backpressurePollMs: 5
  });
  drvSrv.session.openChannel({ channelId: 3, priority: 1 });
  drvSrv.session.onMessage(3, () => {
    wsReceived++;
  });

  const drvCli = new NodeWebSocketMultiplexedDriver(wsClient, {
    sessionId: "ws-cli",
    tenantId: "t-ws",
    maxFrameBytes: 512,
    highWaterMarkBytes: 4096,
    backpressurePollMs: 5
  });
  drvCli.session.openChannel({ channelId: 3, priority: 1 });

  const msg = new Uint8Array(128).fill(0x42);
  const total = 1000;
  const t0 = performance.now();
  for (let i = 0; i < total; i++) {
    await drvCli.session.send(3, msg);
  }
  const deadline = performance.now() + 2000;
  while (wsReceived < total && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  wsClient.close();
  wsServer.close();

  return {
    totalSent: total,
    totalReceived: wsReceived,
    elapsedMs,
    msgsPerSec: Math.round(wsReceived / (elapsedMs / 1000))
  };
}

const tcpReport = await runTcpLoopbackSoak();
const wsReport = await runWsDriverBurst();

const report = {
  suite: "bench-sockets-loopback-gc",
  timestamp: new Date().toISOString(),
  tcp: tcpReport,
  ws: wsReport
};
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

console.log(`TCP Loopback (${tcpReport.durationSec}s, gc=${tcpReport.gcExposed}): sent=${tcpReport.sentMessages} recv=${tcpReport.receivedMessages} (${tcpReport.msgsPerSec} msg/s, ${tcpReport.mbPerSec} MB/s) | RTT p50=${tcpReport.pingRttP50Ms}ms p95=${tcpReport.pingRttP95Ms}ms p99=${tcpReport.pingRttP99Ms}ms | heapDelta=${tcpReport.heapDeltaMb}MB rssDelta=${tcpReport.rssDeltaMb}MB`);
console.log(`WS Driver Burst: sent=${wsReport.totalSent} recv=${wsReport.totalReceived} (${wsReport.msgsPerSec} msg/s, ${wsReport.elapsedMs}ms)`);
