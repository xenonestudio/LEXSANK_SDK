// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  InMemoryLockProvider,
  LightweightConsensus,
  TermLeaderElector,
  validateFencingToken
} from "../../packages/level-1/core-coordination/dist/index.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL: ${name} -> ${e instanceof Error ? e.message : String(e)}`);
  }
}

const ctx = (tenantId = "t1", correlationId = "c1") => ({ tenantId, correlationId });

await test("InMemoryLockProvider: exclusivity, monotonic fencing, renew, expire & release", async () => {
  const clock = new ManualClock(1_000);
  const locks = new InMemoryLockProvider({ clock });

  const l1 = await locks.acquire({ resourceKey: "res-1", ownerId: "n1", ttlMs: 500 }, ctx());
  assert.equal(l1.ok, true);
  assert.equal((await locks.acquire({ resourceKey: "res-1", ownerId: "n2", ttlMs: 500 }, ctx())).ok, false);
  assert.equal(validateFencingToken(l1.value.fencingToken, l1.value.fencingToken).ok, true);

  // Renew by wrong owner fails
  assert.equal((await locks.renew({ lease: { ...l1.value, ownerId: "n2" }, ttlMs: 500 }, ctx())).ok, false);
  // Expire & re-acquire with strictly higher fencing token
  clock.advanceBy(500);
  const l2 = await locks.acquire({ resourceKey: "res-1", ownerId: "n2", ttlMs: 500 }, ctx());
  assert.equal(l2.ok, true);
  assert.ok(l2.value.fencingToken > l1.value.fencingToken);
  assert.equal(validateFencingToken(l1.value.fencingToken, l2.value.fencingToken).ok, false);
  assert.equal((await locks.release(l2.value, ctx())).ok, true);
});

await test("TermLeaderElector: acquire, heartbeat, higher-term step-down", async () => {
  const clock = new ManualClock(2_000);
  const locks = new InMemoryLockProvider({ clock });
  const n1 = new TermLeaderElector({ electionGroup: "grp", nodeId: "n1", leaseTtlMs: 1_000, lockProvider: locks, clock });
  const n2 = new TermLeaderElector({ electionGroup: "grp", nodeId: "n2", leaseTtlMs: 1_000, lockProvider: locks, clock });

  const e1 = await n1.tryAcquireLeadership(ctx());
  assert.equal(e1.ok && e1.value.role, "LEADER");
  assert.equal((await n2.tryAcquireLeadership(ctx())).ok, false);
  assert.equal((await n1.sendHeartbeat(ctx())).ok, true);

  n1.observeTerm(10n);
  assert.equal(n1.getSnapshot().role, "FOLLOWER");
  assert.equal(n1.getSnapshot().term, 10n);
});

await test("LightweightConsensus: quorum, vote deduplication & outdated term rejection", async () => {
  const cons = new LightweightConsensus({
    nodeId: "n1",
    clusterSize: 3,
    transport: {
      async requestVotes(proposal) {
        return ok([
          { proposalId: proposal.proposalId, term: proposal.term, voterId: "n1", approved: true },
          { proposalId: proposal.proposalId, term: proposal.term, voterId: "n1", approved: true }, // dup ignored
          { proposalId: proposal.proposalId, term: proposal.term, voterId: "n2", approved: true }
        ]);
      }
    }
  });

  const out = await cons.propose(2n, { shard: 1 }, ctx());
  assert.equal(out.ok && out.value.decided, true);
  assert.equal(out.value.votesFor, 2);
  assert.equal(out.value.quorumRequired, 2);

  const stale = await cons.propose(1n, { shard: 2 }, ctx());
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "TERM_OUTDATED");
});

console.log(`\nCoordination Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
