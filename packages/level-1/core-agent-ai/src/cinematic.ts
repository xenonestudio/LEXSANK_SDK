// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import type { AnimationSignal, CinematicGait, EmotionHint, Vec2 } from "./types.js";

export interface SteeringInput {
  readonly agentId: string;
  readonly position: Vec2;
  readonly currentVelocity: Vec2;
  readonly flowDirection: Vec2;
  readonly neighbors: readonly Vec2[];
  readonly separationRadius: number;
  readonly maxSpeed: number;
  readonly maxTurnRateRad: number;
  readonly dtSec: number;
  readonly gait: CinematicGait;
  readonly emotionHint: EmotionHint;
}

export function computeCinematicSteering(input: SteeringInput): {
  readonly velocity: Vec2;
  readonly animation: AnimationSignal;
} {
  let sepX = 0;
  let sepZ = 0;
  const radiusSq = input.separationRadius * input.separationRadius;

  for (const n of input.neighbors) {
    const dx = input.position.x - n.x;
    const dz = input.position.z - n.z;
    const dSq = dx * dx + dz * dz;
    if (dSq > 1e-6 && dSq < radiusSq) {
      const dist = Math.sqrt(dSq);
      const weight = (input.separationRadius - dist) / input.separationRadius;
      sepX += (dx / dist) * weight;
      sepZ += (dz / dist) * weight;
    }
  }

  const desiredX = input.flowDirection.x + sepX * 1.35;
  const desiredZ = input.flowDirection.z + sepZ * 1.35;
  const desiredLen = Math.hypot(desiredX, desiredZ);

  const curSpeed = Math.hypot(input.currentVelocity.x, input.currentVelocity.z);
  const curAngle = curSpeed > 1e-5 ? Math.atan2(input.currentVelocity.z, input.currentVelocity.x) : Math.atan2(input.flowDirection.z, input.flowDirection.x);
  const targetAngle = desiredLen > 1e-5 ? Math.atan2(desiredZ, desiredX) : curAngle;

  let deltaAngle = targetAngle - curAngle;
  while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
  while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;

  const maxDelta = Math.max(0, input.maxTurnRateRad * input.dtSec);
  const appliedDelta = Math.max(-maxDelta, Math.min(maxDelta, deltaAngle));
  const newAngle = curAngle + appliedDelta;

  const targetSpeed = desiredLen > 1e-5 ? Math.min(input.maxSpeed, desiredLen * input.maxSpeed) : 0;
  const newSpeed = curSpeed + (targetSpeed - curSpeed) * Math.min(1, input.dtSec * 6);
  const velocity: Vec2 = { x: Math.cos(newAngle) * newSpeed, z: Math.sin(newAngle) * newSpeed };

  const speedNormalized = input.maxSpeed > 0 ? Math.max(0, Math.min(1, newSpeed / input.maxSpeed)) : 0;
  const leanFactor = Math.max(-1, Math.min(1, appliedDelta * speedNormalized * 2));
  const headLookTarget: Vec2 = {
    x: input.position.x + Math.cos(targetAngle) * 2.5,
    z: input.position.z + Math.sin(targetAngle) * 2.5
  };

  return {
    velocity,
    animation: {
      agentId: input.agentId,
      speedNormalized,
      turnAngleRad: appliedDelta,
      leanFactor,
      headLookTarget,
      gaitBlend: input.gait,
      expressionHint: input.emotionHint
    }
  };
}
