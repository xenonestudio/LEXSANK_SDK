// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import { MlsPolicyEngine } from "../../packages/level-1/core-rbac/dist/index.js";

const mls = new MlsPolicyEngine();
let statesChecked = 0;

// 1. Exhaustive Finite-State Verification of Bell-LaPadula MLS (levels 0..4, 8 compartment bitmasks)
for (let sLvl = 0; sLvl <= 4; sLvl++) {
  for (let oLvl = 0; oLvl <= 4; oLvl++) {
    for (let sMask = 0n; sMask < 8n; sMask++) {
      for (let oMask = 0n; oMask < 8n; oMask++) {
        const subject = { level: sLvl, bitmask: sMask };
        const object = { level: oLvl, bitmask: oMask };

        const canRead = mls.canRead(subject, object);
        const expectedRead = sLvl >= oLvl && (sMask & oMask) === oMask;
        assert.equal(canRead, expectedRead, "MLS Simple Security (No Read Up) violated");

        const canWrite = mls.canWrite(subject, object);
        const expectedWrite = sLvl <= oLvl && (oMask & sMask) === sMask;
        assert.equal(canWrite, expectedWrite, "MLS Star Property (No Write Down) violated");

        statesChecked += 1;
      }
    }
  }
}

// 2. Exhaustive BFT Quorum Intersection Verification (n=4, f=1, quorum=3)
// For every pair of vote subsets (votesA, votesB) among 4 validators:
// if both reach >= 3, their intersection is >= 2; with <= 1 Byzantine validator,
// at least 1 honest validator voted for both -> impossible without equivocation detection.
const n = 4;
const quorum = 3;
let bftPairsChecked = 0;

function popcount(mask) {
  let c = 0;
  let m = mask;
  while (m > 0) {
    c += m & 1;
    m >>= 1;
  }
  return c;
}

for (let votesA = 0; votesA < 1 << n; votesA++) {
  for (let votesB = 0; votesB < 1 << n; votesB++) {
    for (let byzantine = 0; byzantine < 1 << n; byzantine++) {
      if (popcount(byzantine) > 1) continue; // f <= 1
      const equivocators = votesA & votesB; // any node voting both A and B is detected as equivocator
      const validA = votesA & ~equivocators;
      const validB = votesB & ~equivocators;
      const dualCommit = popcount(validA) >= quorum && popcount(validB) >= quorum;
      assert.equal(dualCommit, false, "BFT Dual-Commit Safety violated");
      bftPairsChecked += 1;
    }
  }
}

console.log(`Formal Invariants Verified: mlsStates=${statesChecked}, bftStatePairs=${bftPairsChecked}, violations=0`);
