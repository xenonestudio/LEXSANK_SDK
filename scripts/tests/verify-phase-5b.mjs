// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock, formatHlcStamp } from "../../packages/level-0/core-time/dist/index.js";
import {
  ChunkedFlowRevisionTracker,
  FlowFieldCache,
  IMPASSABLE_COST,
  buildFlowField,
  computeCinematicSteering,
  computeFlockingVector,
  createSelectorNode,
  createUtilityNode,
  disposeFlowField,
  evaluateDecisionTree,
  getOrBuildFlowField,
  sampleFlowVectorBilinear
} from "../../packages/level-1/core-agent-ai/dist/index.js";
import {
  DynamicMountGraph,
  FIXED_SCALE as VEH_SCALE,
  computeAntiRolloverTorqueFp,
  computeSuspensionForceFp,
  createVehicleSnapshot,
  sampleTorqueCurveFp,
  selectSimulationLod,
  stepVehicleKinematics,
  verifyVehicleSnapshot
} from "../../packages/level-1/core-vehicles/dist/index.js";
import {
  WeatherAtmosphereEngine,
  WeatherFrontSimulator,
  computeAstronomicalState,
  interpolateMicroclimate
} from "../../packages/level-1/core-weather-atmosphere/dist/index.js";
import {
  CinematicSequenceController,
  FIXED_SCALE as CAM_SCALE,
  collectDueMarkers,
  evaluateCatmullRomVec3,
  evaluateCubicBezierVec3,
  interpolateCameraPose,
  resolveActiveCut,
  slerpFixedQuat,
  validateCutSchedule,
  validateShotKeyframes
} from "../../packages/level-1/core-cinematics-camera/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "c1" };
const clock = new FixedClock(1_000_000);
const hlc = new BoundedHlcClock("node-5b", clock);

// 1. core-agent-ai
{
  const lowNode = { id: "idle", kind: "leaf", tick: () => ({ ok: true, value: { status: "SUCCESS" } }) };
  const highNode = {
    id: "patrol",
    kind: "leaf",
    tick: () => ({
      ok: true,
      value: {
        status: "RUNNING",
        intent: { intentId: "i1", goalCellId: 8, targetWorld: { x: 2, z: 2 }, gait: "tactical_jog", priority: 80 }
      }
    })
  };
  const tree = createSelectorNode("root", [
    createUtilityNode("u", [
      { node: lowNode, score: () => 0.2 },
      { node: highNode, score: () => 0.9 }
    ])
  ]);
  const res = evaluateDecisionTree(tree, { agentId: "npc-1", hlcTimestamp: formatHlcStamp(hlc.now()), entries: {} }, ctx, { maxNodesPerTick: 16 });
  assert.equal(res.ok, true);
  assert.equal(res.value.intent?.gait, "tactical_jog");

  const costs = new Uint8Array(9).fill(1);
  costs[4] = IMPASSABLE_COST;
  const cache = new FlowFieldCache(8, 60_000, clock);
  const built = await getOrBuildFlowField(cache, "chunk-0", 3, 3, costs, 1, 8, 100, ctx);
  assert.equal(built.ok, true);
  const vec = sampleFlowVectorBilinear(built.value, 0, 0);
  assert.ok(Math.hypot(vec.x, vec.z) > 0.9);
  const steered = computeCinematicSteering({
    agentId: "npc-1",
    position: { x: 0, z: 0 },
    currentVelocity: { x: 1, z: 0 },
    flowDirection: vec,
    neighbors: [{ x: 0.2, z: 0.1 }],
    separationRadius: 1.0,
    maxSpeed: 5,
    maxTurnRateRad: 3,
    dtSec: 0.1,
    gait: "tactical_jog",
    emotionHint: "alert"
  });
  assert.ok(steered.animation.speedNormalized >= 0 && steered.animation.speedNormalized <= 1);
  disposeFlowField(built.value);
  cache.clear();
  const direct = buildFlowField(3, 3, costs, 99, 100);
  assert.equal(direct.error?.code, "AGENT_AI_INVALID_GRID");

  // Flocking & chunked flow revision tracker
  const flockVec = computeFlockingVector(
    { x: 0, z: 0 },
    [
      { position: { x: 0.3, z: 0 }, velocity: { x: 0, z: 1 } },
      { position: { x: 2.0, z: 2.0 }, velocity: { x: 0, z: 1 } }
    ],
    4.0,
    1.0
  );
  assert.ok(Math.hypot(flockVec.x, flockVec.z) > 0.99);
  assert.equal(computeFlockingVector({ x: 0, z: 0 }, [], 4.0, 1.0).x, 0);

  const revs = new ChunkedFlowRevisionTracker();
  assert.equal(revs.markDirty("c-0-0"), 1);
  assert.equal(revs.markDirty("c-0-0"), 2);
  assert.deepEqual(revs.drainDirtyChunks(), ["c-0-0"]);
  assert.deepEqual(revs.drainDirtyChunks(), []);
}

// 2. core-vehicles
{
  assert.equal(selectSimulationLod(50), "LOD0_FULL");
  assert.equal(selectSimulationLod(150), "LOD1_KINEMATIC");
  assert.equal(selectSimulationLod(500), "LOD2_RAILS");
  assert.equal(selectSimulationLod(1200), "LOD3_HIBERNATED");

  const state0 = {
    vehicleId: "car-1",
    domain: "ground",
    tick: 0,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: VEH_SCALE },
    linearVelocity: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    engineRpm: 800,
    gear: 0,
    fuelLevel: VEH_SCALE,
    scaleClass: 2,
    parentMountRef: null,
    wheels: [{ wheelIndex: 0, grounded: true, compression: 100, slipRatio: 0, slipAngle: 0, surface: "asphalt", normal: { x: 0, y: VEH_SCALE, z: 0 } }],
    lod: "LOD0_FULL"
  };
  const step1 = stepVehicleKinematics(state0, { tick: 1, throttle: 8000, brake: 0, steer: 500, handbrake: false, pitch: 0, roll: 0, yaw: 0 }, 16, ctx);
  assert.equal(step1.ok, true);
  assert.equal(step1.value.tick, 1);
  assert.ok(step1.value.position.x > 0);
  assert.equal(stepVehicleKinematics(step1.value, { tick: 1, throttle: 0, brake: 0, steer: 0, handbrake: false, pitch: 0, roll: 0, yaw: 0 }, 16, ctx).error?.code, "SIMULATION_TICK_REGRESSION");

  const graph = new DynamicMountGraph(clock);
  const sock = { socketId: "bay-1", role: "cargo_bay", localOffset: { x: 0, y: 0, z: 0 }, localRotation: { x: 0, y: 0, z: 0, w: VEH_SCALE }, maxChildScaleClass: 2, inheritsParentVelocity: true, allowInputPassthrough: false };
  assert.equal(graph.registerVehicle("ship", 5, [sock]).ok, true);
  assert.equal(graph.registerVehicle("car", 2, [sock]).ok, true);
  assert.equal(graph.attach("ship", "car", "bay-1").error?.code, "SCALE_MISMATCH");
  assert.equal(graph.attach("car", "ship", "bay-1", "idem-1").ok, true);
  assert.equal(graph.attach("car", "ship", "bay-1", "idem-1").ok, true);
  assert.equal(graph.attach("ship", "car", "bay-1").error?.code, "SCALE_MISMATCH");
  assert.equal(graph.detach("car").value?.inheritsParentVelocity, true);

  // Suspension, torque curve, anti-rollover & snapshot digest
  assert.equal(computeSuspensionForceFp(5_000, 1_000, 20_000, 5_000), 10_500);
  assert.equal(sampleTorqueCurveFp(3_000, [[1_000, 200], [5_000, 600]]), 400);
  assert.equal(computeAntiRolloverTorqueFp(3_000, 2_000, 5_000), -2_000);
  assert.equal(computeAntiRolloverTorqueFp(1_000, 2_000, 5_000), 0);
  const snap = await createVehicleSnapshot(step1.value);
  assert.equal((await verifyVehicleSnapshot(snap)).ok, true);
  assert.equal((await verifyVehicleSnapshot({ ...snap, digestHex: "0000" })).error?.code, "DIGEST_MISMATCH");
}

// 3. core-weather-atmosphere
{
  const astro = computeAstronomicalState(600, 1200, 360);
  assert.equal(astro.daylightPhase, "NOON");
  assert.equal(astro.season, "SPRING");

  const engineA = new WeatherAtmosphereEngine("seed-42", new BoundedHlcClock("n1", new FixedClock(1000)));
  const engineB = new WeatherAtmosphereEngine("seed-42", new BoundedHlcClock("n1", new FixedClock(1000)));
  assert.equal(engineA.registerZone("valley", "CLEAR").ok, true);
  assert.equal(engineB.registerZone("valley", "CLEAR").ok, true);
  const sA = await engineA.stepZone("valley", 15, ctx);
  const sB = await engineB.stepZone("valley", 15, ctx);
  assert.equal(sA.ok, true);
  assert.equal(sB.ok, true);
  assert.equal(sA.value.stateHashHex, sB.value.stateHashHex);
  assert.equal((await engineA.stepZone("valley", 15, ctx)).error?.code, "WEATHER_TICK_OUT_OF_ORDER");

  // WeatherFrontSimulator & microclimate interpolation
  const fronts = new WeatherFrontSimulator();
  assert.equal(
    fronts.upsertFront({ frontId: "f1", kind: "storm", centerX: 0, centerZ: 0, radiusMeters: 1000, velocityX: 10, velocityZ: 0, intensityScaled: 10_000, pressureDeltaPa: -2000 }).ok,
    true
  );
  fronts.stepFronts(10); // centerX -> 100
  assert.equal(fronts.samplePressureDeltaPa(100, 0), -2000);
  assert.equal(fronts.samplePressureDeltaPa(5000, 0), 0);

  const sC = await engineB.stepZone("valley", 30, ctx);
  const midClimate = interpolateMicroclimate(sA.value, { ...sC.value, temperatureCentiC: sA.value.temperatureCentiC + 1000 }, 5_000);
  assert.equal(midClimate.temperatureCentiC, sA.value.temperatureCentiC + 500);
}

// 4. core-cinematics-camera
{
  const poseA = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: CAM_SCALE }, fovDegFixed: 600_000, nearClipFixed: 100, farClipFixed: 10_000_000, rollDegFixed: 0 };
  const poseB = { position: { x: 10_000, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: CAM_SCALE }, fovDegFixed: 400_000, nearClipFixed: 100, farClipFixed: 10_000_000, rollDegFixed: 0 };
  const mid = interpolateCameraPose(poseA, poseB, 5_000, "linear");
  assert.equal(mid.position.x, 5_000);
  assert.equal(mid.fovDegFixed, 500_000);

  const shot = { shotId: "s1", startTick: 0, endTick: 60, priority: 10, keyframes: [{ tick: 0, pose: poseA, easing: "linear" }, { tick: 60, pose: poseB, easing: "ease_in_out_cubic" }] };
  assert.equal(validateShotKeyframes(shot).ok, true);
  const badShot = { ...shot, keyframes: [{ tick: 10, pose: poseA, easing: "linear" }, { tick: 10, pose: poseB, easing: "linear" }] };
  assert.equal(validateShotKeyframes(badShot).error?.code, "CINEMATICS_NON_MONOTONIC_KEYFRAMES");

  const ctrl = new CinematicSequenceController("intro", hlc);
  assert.equal(ctrl.transition("playing").ok, true);
  const frame = await ctrl.evaluateShotFrame(shot, 30, ctx);
  assert.equal(frame.ok, true);
  assert.equal(frame.value.frameDigestHex.length, 64);
  assert.equal(ctrl.transition("idle").error?.code, "CINEMATICS_INVALID_STATE_TRANSITION");

  // Curves & SLERP
  const bez = evaluateCubicBezierVec3(
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 10_000, z: 0 },
    { x: 10_000, y: 10_000, z: 0 },
    { x: 10_000, y: 0, z: 0 },
    5_000
  );
  assert.equal(bez.x, 5_000);
  assert.ok(bez.y > 7_000);

  const cr = evaluateCatmullRomVec3(
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 10_000, y: 0, z: 0 },
    { x: 10_000, y: 0, z: 0 },
    5_000
  );
  assert.equal(cr.x, 5_000);

  const qMid = slerpFixedQuat({ x: 0, y: 0, z: 0, w: CAM_SCALE }, { x: 0, y: CAM_SCALE, z: 0, w: 0 }, 5_000);
  assert.ok(Math.abs(qMid.y - qMid.w) < 5);

  // Cut arbiter & markers
  const cutA = { cutId: "c1", fromShotId: "s1", toShotId: "s2", kind: "cross_dissolve", startTick: 10, durationTicks: 20, easing: "linear", priority: 5 };
  const cutB = { ...cutA, cutId: "c2", priority: 10 };
  assert.equal(validateCutSchedule([cutA, { ...cutA, cutId: "c-dup" }]).error?.code, "CINEMATICS_OVERLAPPING_CUT");
  assert.equal(validateCutSchedule([cutA, cutB]).ok, true);
  const active = resolveActiveCut([cutA, cutB], 20);
  assert.equal(active?.cut.cutId, "c2");
  assert.equal(active?.weightFixed, 5_000);

  const due = collectDueMarkers(
    [
      { markerId: "m1", tick: 5, topic: "sfx:1", payload: {} },
      { markerId: "m2", tick: 15, topic: "sfx:2", payload: {} },
      { markerId: "m3", tick: 25, topic: "sfx:3", payload: {} }
    ],
    5,
    20
  );
  assert.deepEqual(due.map((m) => m.markerId), ["m2"]);
}

console.log("PASS: phase-5b simulation/AI packages (4/4 verification groups)");
