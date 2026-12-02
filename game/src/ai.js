// ai.js — the AI drivers: each follows the racing line, brakes for corners,
// and has its own personality. No rubber-banding tricks that teleport cars —
// the field stays close because the drivers' strengths differ by corner, not
// by cheating: VEX is fastest on straights but brakes late and wide, JUNO
// carries speed through corners, BOLT launches hardest off the line.

import { mulberry32 } from './track.js';

/**
 * One AI brain per car. `skill` tunes the driver:
 *   top — fraction of the car's top speed the driver dares to use
 *   lookahead — how far ahead (px) it aims, longer = smoother, later braking
 *   line — lateral offset from the centreline (its own racing line)
 *   wobble — how much its line wanders, so two AIs never trace each other
 *   brakeMargin — how early it lifts for a corner (higher = earlier, safer)
 */
export class AiDriver {
  constructor(car, track, skill, seed) {
    this.car = car;
    this.track = track;
    this.skill = skill;
    this.rng = mulberry32(seed);
    this.wobblePhase = this.rng() * Math.PI * 2;
    this.stuckTimer = 0;
    this.lastProgress = 0;
  }

  /** Returns a control object in the same shape the player uses. */
  drive(dt, raceTime) {
    const car = this.car;
    const track = this.track;
    const s = this.skill;

    // Anti-stuck: if the car has barely moved for 2.5s (wedged on a tyre
    // stack or another car), reverse briefly, then rejoin.
    if (car.progress - this.lastProgress < 4 && Math.abs(car.speed) > 20) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = 0;
    }
    this.lastProgress = car.progress;
    if (this.stuckTimer > 2.5) {
      this.stuckTimer = 0;
      return { throttle: 0, brake: 0.6, steer: 0, handbrake: false, reversing: true };
    }

    // Look ahead along the centreline; the faster the car, the further it looks.
    const look = 90 + Math.abs(car.speed) * 0.55 * s.lookahead;
    const target = track.pointAhead(car.sampleIndex, look);

    // Its own racing line: a slow wander across the road, plus a fixed offset.
    const wander = Math.sin(raceTime * 0.35 + this.wobblePhase) * 22 * s.wobble;
    const nx = Math.cos(target.angle + Math.PI / 2);
    const ny = Math.sin(target.angle + Math.PI / 2);
    const tx = target.x + nx * (s.line + wander);
    const ty = target.y + ny * (s.line + wander);

    // Steer towards the target point.
    const dx = tx - car.x, dy = ty - car.y;
    const want = Math.atan2(dy, dx);
    let diff = want - car.angle;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    const steer = Math.max(-1, Math.min(1, diff * 2.4));

    // Corner speed: scan the curvature ahead and take the slowest it allows.
    let targetSpeed = car.def.top * s.top;
    const scan = 60 + Math.abs(car.speed) * 0.9;
    const steps = Math.ceil(scan / 25);
    for (let k = 0; k <= steps; k++) {
      const idx = (car.sampleIndex + Math.round((k * 25) / (track.totalLength / track.length)) + track.length) % track.length;
      const cs = track.cornerSpeed(idx, car.def.top);
      // A corner further ahead matters less — the car can still brake for it.
      const allowed = cs + k * 14 * s.brakeMargin;
      if (allowed < targetSpeed) targetSpeed = allowed;
    }
    // Off the road, just get back on it slowly.
    if (car.offTrack) targetSpeed = Math.min(targetSpeed, 190);

    const ctrl = { throttle: 0, brake: 0, steer, handbrake: false };
    if (car.speed < targetSpeed - 12) ctrl.throttle = 1;
    else if (car.speed > targetSpeed + 12) ctrl.brake = 1;
    else ctrl.throttle = 0.35; // hold speed through the corner
    return ctrl;
  }
}

export const AI_SKILLS = {
  // VEX (purple coupe): brave on straights, late and wide into corners.
  VEX: { top: 0.99, lookahead: 1.15, line: -14, wobble: 0.6, brakeMargin: 0.75 },
  // JUNO (teal rally): carries corner speed, gives a little away on straights.
  JUNO: { top: 0.96, lookahead: 0.95, line: 10, wobble: 0.8, brakeMargin: 1.25 },
  // BOLT (yellow hatch): punchy launch, tidy lines, fades at the very top end.
  BOLT: { top: 0.94, lookahead: 1.0, line: 4, wobble: 1.0, brakeMargin: 1.0 },
  // AMBER (player's car when the AI drives it, e.g. demo / screenshots).
  AMBER: { top: 0.97, lookahead: 1.0, line: 0, wobble: 0.7, brakeMargin: 1.0 },
};
