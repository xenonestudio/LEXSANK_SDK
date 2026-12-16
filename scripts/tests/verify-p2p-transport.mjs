// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

import { ManualClock } from "@lexsank/core-time";
import { WebSocketMultiplexedDriver } from "@lexsank/adapter-sockets-web";
import { NodeStreamMultiplexedDriver } from "@lexsank/adapter-sockets-node";
import {
  CONTROL_OPCODE_CHANNEL_CLOSE,
  createBinaryTlvCodec,
  decodeCreditGrantPayload,
  decodeFrame,
  decodeMuxFrame,
  encodeControlMessage,
  encodeCreditGrantPayload,
  encodeFrame,
  encodeMuxFrame,
  FRAME_FLAG_SIGNED,
  FrameReassembler,
  fromBase64Url,
  MultiplexedChannelScheduler,
  MultiplexedSessionDriver,
  MUX_FLAG_CONTROL,
  MUX_FLAG_FIN,
  MUX_FRAME_VERSION,
  StreamFrameAccumulator,
  toBase64Url,
  WebCryptoFrameSigner
} from "@lexsank/core-transport";
import {
  compareHlc,
  HybridLogicalClock,
  MultisigReceiptBuilder,
  OptimisticAuditVerifier,
  P2pChannelSession
} from "@lexsank/core-p2p";

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

await test("core-transport: LXSK frame Big-Endian Codec 0x01 (JSON) + 0x02 (Binary TLV) + HMAC-SHA256", async () => {
  const key = { keyId: "k-net", version: 1, secret: new TextEncoder().encode("network-frame-secret-32bytes!!!!") };
  const signer = new WebCryptoFrameSigner((id, ver) => (id === "k-net" && ver === 1 ? key : undefined));

  const headerJson = {
    protocolVersion: 1,
    schemaId: "lexsank.trade.commit",
    schemaVersion: "1.2.0",
    keyId: "k-net",
    keyVersion: 1,
    timestampMs: 1_700_000_000_000,
    correlationId: "corr-tr-1",
    tenantId: "t1",
    codec: 0x01,
    flags: FRAME_FLAG_SIGNED
  };

  // Codec 0x01: Canonical JSON + Base64url no padding + order-independent determinism
  const rawBin = new Uint8Array([1, 2, 255, 0, 42]);
  assert.deepEqual(fromBase64Url(toBase64Url(rawBin)), rawBin);

  const f1 = await encodeFrame(headerJson, { b: 2, a: 1, data: rawBin }, { signer });
  const f2 = await encodeFrame(headerJson, { a: 1, data: rawBin, b: 2 }, { signer });
  assert.equal(f1.ok && f2.ok, true);
  if (!f1.ok || !f2.ok) return;
  assert.deepEqual(f1.value, f2.value);

  const decJson = await decodeFrame(f1.value, { signer, expectedSchemaVersion: "1.1.0", requireSigned: true });
  assert.equal(decJson.ok && decJson.value.payload.a === 1 && decJson.value.header.schemaId === "lexsank.trade.commit", true);

  // Tamper 1 byte -> SIGNATURE_INVALID
  const tampered = new Uint8Array(f1.value);
  tampered[tampered.length - 1] ^= 0xff;
  const badSig = await decodeFrame(tampered, { signer, requireSigned: true });
  assert.equal(badSig.ok === false && badSig.error.code === "SIGNATURE_INVALID", true);

  // SemVer MAJOR mismatch -> SCHEMA_MAJOR_MISMATCH
  const badMajor = await decodeFrame(f1.value, { signer, expectedSchemaVersion: "2.0.0" });
  assert.equal(badMajor.ok === false && badMajor.error.code === "SCHEMA_MAJOR_MISMATCH", true);

  // Invalid magic & FRAME_TOO_LARGE
  const badMagicBytes = new Uint8Array(f1.value);
  badMagicBytes[0] = 0x00;
  assert.equal((await decodeFrame(badMagicBytes)).error?.code, "INVALID_MAGIC");
  assert.equal((await decodeFrame(f1.value, { maxFrameBytes: 32 })).error?.code, "FRAME_TOO_LARGE");

  // Codec 0x02: Deterministic Binary TLV with BigInt int64 BE + Uint8Array
  const headerTlv = { ...headerJson, codec: 0x02 };
  const tlvEnc = await encodeFrame(headerTlv, { amount: 9007199254740995n, bin: rawBin, nested: { z: true, a: null } }, { signer });
  assert.equal(tlvEnc.ok, true);
  if (!tlvEnc.ok) return;
  const tlvDec = await decodeFrame(tlvEnc.value, { signer, requireSigned: true });
  assert.equal(tlvDec.ok, true);
  if (tlvDec.ok) {
    assert.equal(tlvDec.value.payload.amount, 9007199254740995n);
    assert.deepEqual(tlvDec.value.payload.bin, rawBin);
  }
});

await test("core-p2p: HLC causal ordering, P2pChannelSession anti-replay, MultisigReceipt & OptimisticAuditVerifier", async () => {
  const clockA = new ManualClock(10_000);
  const clockB = new ManualClock(9_500); // skewed 500ms behind A
  const hlcA = new HybridLogicalClock("nodeA", clockA);
  const hlcB = new HybridLogicalClock("nodeB", clockB);

  const tA1 = hlcA.tick();
  const tB1 = hlcB.receive(tA1);
  assert.equal(compareHlc(tA1, tB1) < 0, true);

  const keyA = { keyId: "kA", version: 1, secret: new TextEncoder().encode("secret-node-A-32bytes-entropy!!!") };
  const keyB = { keyId: "kB", version: 1, secret: new TextEncoder().encode("secret-node-B-32bytes-entropy!!!") };
  const ctx = { tenantId: "game-1", correlationId: "trade-99" };

  const chanA = new P2pChannelSession("nodeA", "game-1", hlcA);
  const chanB = new P2pChannelSession("nodeB", "game-1", hlcB);

  const pktRes = await chanA.createPacket({ offer: "sword-1" }, keyA, ctx);
  assert.equal(pktRes.ok, true);
  if (!pktRes.ok) return;

  const verOk = await chanB.verifyPacket(pktRes.value, keyA, ctx);
  assert.equal(verOk.ok, true);

  // Replay attack with same sequenceNumber -> SEQUENCE_REPLAY_DETECTED
  const replay = await chanB.verifyPacket(pktRes.value, keyA, ctx);
  assert.equal(replay.ok === false && replay.error.code === "SEQUENCE_REPLAY_DETECTED", true);

  // Malicious HLC future drift poisoning (+1 hour) -> HLC_DRIFT_EXCEEDED
  const futureClock = new ManualClock(10_000 + 3_600_000);
  const evilChan = new P2pChannelSession("evilNode", "game-1", new HybridLogicalClock("evilNode", futureClock));
  const evilPkt = await evilChan.createPacket({ cheat: true }, keyA, ctx);
  assert.equal(evilPkt.ok, true);
  if (evilPkt.ok) {
    const driftReject = await chanB.verifyPacket(evilPkt.value, keyA, ctx);
    assert.equal(driftReject.ok === false && driftReject.error.code === "HLC_DRIFT_EXCEEDED", true);
  }

  // Multisig Trade Agreement + Async Server Audit
  const agreement = {
    tenantId: "game-1",
    correlationId: "trade-99",
    participants: ["nodeA", "nodeB"],
    transfers: [
      { assetId: "sword-1", fromNodeId: "nodeA", toNodeId: "nodeB", stateVersion: 3 },
      { assetId: "gold-500", fromNodeId: "nodeB", toNodeId: "nodeA", stateVersion: 7 }
    ],
    startedAtMs: 10_000,
    completedAtMs: 10_250,
    durationMs: 250,
    hlc: hlcA.tick()
  };

  const builder = new MultisigReceiptBuilder(agreement);
  assert.equal((await builder.signAs("nodeA", keyA, ctx)).ok, true);
  assert.equal((await builder.signAs("nodeB", keyB, ctx)).ok, true);
  const receiptRes = builder.build();
  assert.equal(receiptRes.ok, true);
  if (!receiptRes.ok) return;

  const auditor = new OptimisticAuditVerifier(
    (nodeId) => (nodeId === "nodeA" ? keyA : nodeId === "nodeB" ? keyB : undefined),
    async () => true,
    clockA
  );

  // First node submits -> COMMITTED (replayed=false)
  const v1 = await auditor.auditReceipt(receiptRes.value, ctx);
  assert.equal(v1.ok && v1.value.status === "COMMITTED" && v1.value.replayed === false, true);

  // Second node submits same receipt -> idempotent replay (replayed=true)
  const v2 = await auditor.auditReceipt(receiptRes.value, ctx);
  assert.equal(v2.ok && v2.value.status === "COMMITTED" && v2.value.replayed === true, true);

  // Double-spend attempt in a new correlationId reusing sword-1 v3 -> DOUBLE_SPEND_DETECTED
  const evilAgreement = { ...agreement, correlationId: "trade-100" };
  const evilBuilder = new MultisigReceiptBuilder(evilAgreement);
  await evilBuilder.signAs("nodeA", keyA, { ...ctx, correlationId: "trade-100" });
  await evilBuilder.signAs("nodeB", keyB, { ...ctx, correlationId: "trade-100" });
  const evilReceipt = evilBuilder.build();
  assert.equal(evilReceipt.ok, true);
  if (evilReceipt.ok) {
    const doubleSpend = await auditor.auditReceipt(evilReceipt.value, { ...ctx, correlationId: "trade-100" });
    assert.equal(doubleSpend.ok === false && doubleSpend.error.code === "DOUBLE_SPEND_DETECTED", true);
  }
});

await test("core-transport Fase 4: Mux 18B framing, prioridad estricta (0 HoL), DWRR, backpressure por créditos y FrameReassembler", () => {
  // 1. Credit grant payload roundtrip
  const grantBytes = encodeCreditGrantPayload({ targetChannelId: 7, grantedBytes: 4096 });
  const grantDec = decodeCreditGrantPayload(grantBytes);
  assert.equal(grantDec.ok && grantDec.value.targetChannelId === 7 && grantDec.value.grantedBytes === 4096, true);

  // 2. Strict priority preemption + auto-fragmentation + reassembly
  const scheduler = new MultiplexedChannelScheduler({
    maxFrameBytes: 118, // 100B payload + 18B header
    baseQuantumBytes: 100,
    defaultInitialCredits: 500
  });
  scheduler.registerChannel({ channelId: 0, priority: 0, initialSendCredits: 1000 }); // CONTROL
  scheduler.registerChannel({ channelId: 10, priority: 2, weight: 2, initialSendCredits: 200 }); // NORMAL W=2
  scheduler.registerChannel({ channelId: 11, priority: 2, weight: 1, initialSendCredits: 500 }); // NORMAL W=1
  scheduler.registerChannel({ channelId: 20, priority: 3, weight: 1, initialSendCredits: 1000 }); // BULK

  const bulkPayload = new Uint8Array(250);
  for (let i = 0; i < bulkPayload.length; i++) bulkPayload[i] = i & 0xff;
  scheduler.enqueue(20, bulkPayload);

  // Emit 1st fragment of BULK (100B)
  const fBulk1 = scheduler.nextFrame();
  assert.equal(fBulk1.ok && fBulk1.value !== null, true);
  const dBulk1 = decodeMuxFrame(fBulk1.value);
  assert.equal(dBulk1.ok && dBulk1.value.header.channelId === 20 && dBulk1.value.header.fragmentIndex === 0, true);
  assert.equal((dBulk1.value.header.flags & MUX_FLAG_FIN) === 0, true);

  // Now enqueue urgent CONTROL message mid-transfer -> must preempt BULK immediately!
  const ctrlPayload = new Uint8Array([9, 8, 7]);
  scheduler.enqueue(0, ctrlPayload);
  const fCtrl = scheduler.nextFrame();
  const dCtrl = decodeMuxFrame(fCtrl.value);
  assert.equal(dCtrl.ok && dCtrl.value.header.channelId === 0 && dCtrl.value.header.priority === 0, true);

  // Reassemble remaining BULK fragments
  const clock = new ManualClock(50_000);
  const reassembler = new FrameReassembler({ maxReassemblyBufferBytes: 1024, reassemblyTtlMs: 5000, clock });
  assert.equal(reassembler.ingest(fBulk1.value).value, null);
  const fBulk2 = scheduler.nextFrame();
  assert.equal(reassembler.ingest(fBulk2.value).value, null);
  const fBulk3 = scheduler.nextFrame();
  const doneBulk = reassembler.ingest(fBulk3.value);
  assert.equal(doneBulk.ok && doneBulk.value !== null, true);
  assert.deepEqual(doneBulk.value.payload, bulkPayload);
  assert.equal(reassembler.currentInFlightBytes, 0);

  // 3. DWRR weight & credit backpressure on channel 10 (initial credits = 200)
  scheduler.enqueue(10, new Uint8Array(300).fill(1));
  scheduler.enqueue(11, new Uint8Array(100).fill(2));
  const n1 = decodeMuxFrame(scheduler.nextFrame().value).value;
  const n2 = decodeMuxFrame(scheduler.nextFrame().value).value;
  // Channel 10 has W=2 (quantum 200) -> emits 2 frames of 100B, exhausting its 200 credits!
  assert.equal(n1.header.channelId, 10);
  assert.equal(n2.header.channelId, 10);
  assert.equal(scheduler.getSendCredits(10), 0);
  // Channel 10 is now paused by backpressure; channel 11 proceeds without blocking!
  const n3 = decodeMuxFrame(scheduler.nextFrame().value).value;
  assert.equal(n3.header.channelId, 11);
  // Grant credits to channel 10 -> emits final 100B fragment
  scheduler.grantCredits(10, 100);
  const n4 = decodeMuxFrame(scheduler.nextFrame().value).value;
  assert.equal(n4.header.channelId === 10 && (n4.header.flags & MUX_FLAG_FIN) !== 0, true);

  // 4. FrameReassembler defenses: OUT_OF_ORDER_FRAGMENT, REASSEMBLY_BUFFER_EXCEEDED, TTL expiry
  const badFrag = encodeMuxFrame({
    header: { version: MUX_FRAME_VERSION, flags: 0, channelId: 99, messageId: 1, fragmentIndex: 2, payloadLength: 4, priority: 2 },
    payload: new Uint8Array([1, 2, 3, 4])
  }).value;
  assert.equal(reassembler.ingest(badFrag).error?.code, "OUT_OF_ORDER_FRAGMENT");

  const smallReasm = new FrameReassembler({ maxReassemblyBufferBytes: 1024, reassemblyTtlMs: 2000, clock });
  const bigPartial = encodeMuxFrame({
    header: { version: MUX_FRAME_VERSION, flags: 0, channelId: 88, messageId: 1, fragmentIndex: 0, payloadLength: 600, priority: 3 },
    payload: new Uint8Array(600)
  }).value;
  assert.equal(smallReasm.ingest(bigPartial).ok, true);
  const overflowFrag = encodeMuxFrame({
    header: { version: MUX_FRAME_VERSION, flags: 0, channelId: 88, messageId: 1, fragmentIndex: 1, payloadLength: 600, priority: 3 },
    payload: new Uint8Array(600)
  }).value;
  assert.equal(smallReasm.ingest(overflowFrag).error?.code, "REASSEMBLY_BUFFER_EXCEEDED");

  // TTL expiry cleans in-flight buffer
  clock.advanceBy(2500);
  assert.equal(smallReasm.pruneExpired(), 1);
  assert.equal(smallReasm.currentInFlightBytes, 0);
});

await test("Fase 5: WebSocketMultiplexedDriver (backpressure + GOAWAY) y NodeStreamMultiplexedDriver sobre TCP real (node:net)", async () => {
  // 1. WebSocketMultiplexedDriver: enforces binaryType='arraybuffer', bufferedAmount backpressure, and AbortSignal -> GOAWAY
  const sentFrames = [];
  const listeners = new Map();
  let wsClosedCode = 0;
  const fakeWs = {
    binaryType: "blob",
    bufferedAmount: 0,
    bufferedAmountLowThreshold: 0,
    readyState: 1,
    send(data) {
      sentFrames.push(new Uint8Array(data));
      this.bufferedAmount += data.byteLength;
    },
    close(code) {
      wsClosedCode = code ?? 1000;
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    }
  };

  const ac = new AbortController();
  const webDriver = new WebSocketMultiplexedDriver(fakeWs, {
    sessionId: "ws-1",
    tenantId: "t1",
    highWaterMarkBytes: 1024,
    lowWaterMarkBytes: 512,
    maxFrameBytes: 518,
    context: { tenantId: "t1", correlationId: "c1", signal: ac.signal }
  });
  assert.equal(fakeWs.binaryType, "arraybuffer");
  webDriver.session.openChannel({ channelId: 1, priority: 1 });
  await webDriver.session.send(1, new Uint8Array(1500).fill(7)); // 3 fragments of 500B -> pauses after HWM=1024
  assert.equal(sentFrames.length, 2); // paused due to backpressure!
  fakeWs.bufferedAmount = 0;
  listeners.get("bufferedamountlow")?.({}); // resumes!
  assert.equal(sentFrames.length, 3);
  ac.abort(); // triggers GOAWAY + close
  assert.equal(wsClosedCode, 1000);

  // 2. NodeStreamMultiplexedDriver over REAL TCP loopback (node:net) with PING->PONG & multi-fragment delivery
  const receivedOnServer = [];
  let pongRtt = -1;
  let serverDriver;

  const server = net.createServer((srvSocket) => {
    serverDriver = new NodeStreamMultiplexedDriver(srvSocket, {
      sessionId: "srv-1",
      tenantId: "t1",
      maxFrameBytes: 518
    });
    serverDriver.session.openChannel({ channelId: 5, priority: 2 });
    serverDriver.session.onMessage(5, (payload) => {
      receivedOnServer.push(payload);
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const clientSocket = net.createConnection({ host: "127.0.0.1", port: addr.port });
  await new Promise((resolve) => clientSocket.once("connect", resolve));

  const clientDriver = new NodeStreamMultiplexedDriver(clientSocket, {
    sessionId: "cli-1",
    tenantId: "t1",
    maxFrameBytes: 518,
    onPong: (rtt) => {
      pongRtt = rtt;
    }
  });
  clientDriver.session.openChannel({ channelId: 5, priority: 2 });

  // Send PING + large 2,500B payload (5 fragments over TCP stream)
  clientDriver.session.sendPing(12345);
  const bigMsg = new Uint8Array(2500);
  for (let i = 0; i < bigMsg.length; i++) bigMsg[i] = (i * 7) & 0xff;
  await clientDriver.session.send(5, bigMsg);

  // Wait up to 500ms for TCP loopback delivery & PONG
  const deadline = Date.now() + 500;
  while ((receivedOnServer.length === 0 || pongRtt < 0) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }

  await clientDriver.session.close(0);
  await new Promise((resolve) => server.close(resolve));

  assert.equal(receivedOnServer.length, 1);
  assert.deepEqual(receivedOnServer[0], bigMsg);
  assert.equal(pongRtt >= 0, true);
});

await test("Regresiones Transporte/P2P: TLV maxDepth, StreamAccumulator anti-Slowloris, QUEUE_OVERFLOW, CHANNEL_CLOSE y Signer cache", async () => {
  // 1. BinaryTlvCodec rejects > 64 nesting depth & circular references without stack overflow
  const tlv = createBinaryTlvCodec();
  const deepPayload = new Uint8Array(80 * 5 + 1);
  for (let i = 0; i < 80; i++) {
    deepPayload[i * 5] = 0x07; // array
    deepPayload[i * 5 + 4] = 0x01; // len 1
  }
  deepPayload[80 * 5] = 0x00; // null leaf
  assert.equal(tlv.decodeValue(deepPayload).ok, false);

  const circ = {};
  circ.self = circ;
  assert.equal(tlv.encodeValue(circ).ok, false);

  // 2. StreamFrameAccumulator anti-Slowloris (1-byte chunks) + hard maxBufferBytes cap
  const acc = new StreamFrameAccumulator(256);
  const validFrame = encodeMuxFrame({
    header: { version: MUX_FRAME_VERSION, flags: MUX_FLAG_FIN, channelId: 1, messageId: 1, fragmentIndex: 0, payloadLength: 4, priority: 1 },
    payload: new Uint8Array([10, 20, 30, 40])
  }).value;
  let extracted = [];
  for (let i = 0; i < validFrame.length; i++) {
    const res = acc.push(validFrame.subarray(i, i + 1));
    assert.equal(res.ok, true);
    if (res.ok && res.value.length > 0) extracted.push(...res.value);
  }
  assert.equal(extracted.length, 1);
  assert.deepEqual(extracted[0], validFrame);
  assert.equal(acc.push(new Uint8Array(1000)).error?.code, "FRAME_TOO_LARGE");

  // 3. Scheduler QUEUE_OVERFLOW + SessionDriver rejects channelId=0 + handles CHANNEL_CLOSE
  const sched = new MultiplexedChannelScheduler({ maxQueuedBytesPerChannel: 1024 });
  sched.registerChannel({ channelId: 1, priority: 2, initialSendCredits: 0 });
  assert.equal(sched.enqueue(1, new Uint8Array(600)).ok, true);
  assert.equal(sched.enqueue(1, new Uint8Array(600)).error?.code, "QUEUE_OVERFLOW");

  let closedCh = -1;
  const drv = new MultiplexedSessionDriver(
    { canSend: () => true, sendFrame: () => true, close: () => {} },
    { sessionId: "s-close", tenantId: "t1", onChannelClose: (ch) => { closedCh = ch; } }
  );
  assert.equal(drv.openChannel({ channelId: 0, priority: 1 }).error?.code, "INVALID_CHANNEL_ID");
  assert.equal(drv.openChannel({ channelId: 70000, priority: 1 }).error?.code, "INVALID_CHANNEL_ID");
  assert.equal(drv.openChannel({ channelId: 4, priority: 1 }).ok, true);

  const closeCtrlFrame = encodeMuxFrame({
    header: { version: MUX_FRAME_VERSION, flags: MUX_FLAG_FIN | MUX_FLAG_CONTROL, channelId: 0, messageId: 1, fragmentIndex: 0, payloadLength: 5, priority: 0 },
    payload: encodeControlMessage({ opcode: CONTROL_OPCODE_CHANNEL_CLOSE, channelId: 4, reasonCode: 0 })
  }).value;
  drv.ingestFrame(closeCtrlFrame);
  assert.equal(closedCh, 4);
  assert.equal((await drv.send(4, new Uint8Array([1]))).error?.code, "UNKNOWN_CHANNEL");

  // 4. WebCryptoFrameSigner caches CryptoKey (resolveKey called only once across multiple signs)
  let resolveCount = 0;
  const key = { keyId: "k-cache", version: 1, secret: new TextEncoder().encode("cached-hmac-secret-32bytes!!!!!!") };
  const cachedSigner = new WebCryptoFrameSigner(() => {
    resolveCount++;
    return key;
  });
  await cachedSigner.sign(new Uint8Array([1, 2, 3]), "k-cache", 1);
  await cachedSigner.sign(new Uint8Array([4, 5, 6]), "k-cache", 1);
  assert.equal(resolveCount, 1);
  assert.equal(cachedSigner.invalidateKey("k-cache"), 1);
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
const report = { timestamp: new Date().toISOString(), total: results.length, passed, failedCount: failed.length, failed };

const reportPath = path.resolve(".antigravity/test_reports/p2p_transport_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`P2P & Transport Tests: ${passed}/${results.length} passed`);
if (failed.length > 0) {
  console.error("Failed:", JSON.stringify(failed, null, 2));
  process.exit(1);
}
