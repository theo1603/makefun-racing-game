// car.js — the cars: arcade physics with real drift, and four distinct silhouettes.
//
// Physics model: each car keeps a velocity vector. The engine pushes along the
// heading; grip damps the sideways (lateral) part of the velocity. Full grip on
// asphalt keeps the car planted; a handbrake (or grass) drops the grip, so the
// car slides — that slide is what leaves skid marks and smoke. Steering bites
// harder at low speed and fades as the car approaches its top speed, so fast
// corners reward braking early instead of yanking the wheel.

export const CAR_DEFS = [
  // name, colour, body shape, top speed, accel, grip, steer — each plays differently.
  { name: 'AMBER', color: '#ff7a1a', shape: 'wedge', top: 545, accel: 400, grip: 7.5, steer: 2.05, desc: 'Balanced all-rounder' },
  { name: 'VEX', color: '#a55eea', shape: 'coupe', top: 585, accel: 360, grip: 6.8, steer: 1.85, desc: 'Top-speed king' },
  { name: 'JUNO', color: '#19c2b8', shape: 'rally', top: 510, accel: 380, grip: 9.5, steer: 2.25, desc: 'Corner-grip master' },
  { name: 'BOLT', color: '#ffd21a', shape: 'hatch', top: 520, accel: 460, grip: 7.0, steer: 2.15, desc: 'Quick off the line' },
];

const TAU = Math.PI * 2;

export class Car {
  constructor(def, index) {
    this.def = def;
    this.index = index;
    this.name = def.name;
    this.color = def.color;
    this.shape = def.shape;
    this.isPlayer = false;
    this.x = 0; this.y = 0; this.angle = 0;
    this.vx = 0; this.vy = 0;
    this.speed = 0;        // forward speed along the heading (px/s)
    this.slip = 0;         // sideways speed — drives skids, smoke and sound
    this.offTrack = false;
    this.sampleIndex = 0;  // nearest centreline sample
    this.progress = 0;     // unwrapped distance along the track (px)
    this.lap = 1;
    this.lapStart = 0;
    this.lastLapMs = null;
    this.bestLapMs = null;
    this.raceTimeMs = 0;
    this.finished = false;
    this.finishMs = null;
    this.position = 4;
    this.steerVis = 0;     // smoothed steering, for the drawn front wheels
    this.collisionFlash = 0;
  }

  reset(x, y, angle) {
    this.x = x; this.y = y; this.angle = angle;
    this.vx = 0; this.vy = 0; this.speed = 0; this.slip = 0;
    this.lap = 1; this.progress = 0; this.lastLapMs = null; this.bestLapMs = null;
    this.raceTimeMs = 0; this.finished = false; this.finishMs = null;
    this._prevIndex = undefined;
  }

  get kmh() {
    return Math.round(Math.abs(this.speed) * 0.62);
  }

  /** One physics step. `ctrl` = {throttle 0..1, brake 0..1, steer -1..1, handbrake bool}. */
  update(dt, ctrl, track, others) {
    const def = this.def;
    const fx = Math.cos(this.angle), fy = Math.sin(this.angle);
    const rx = -fy, ry = fx; // right-hand normal
    let forward = this.vx * fx + this.vy * fy;
    let lateral = this.vx * rx + this.vy * ry;

    // Engine and brakes.
    const top = this.offTrack ? def.top * 0.46 : def.top;
    if (ctrl.throttle > 0 && forward < top) {
      forward += def.accel * ctrl.throttle * dt * (1 - Math.max(0, forward) / (top * 1.25));
    }
    if (ctrl.brake > 0) {
      forward -= (forward > 8 ? 780 : 260) * ctrl.brake * dt;
      if (forward < -170) forward = -170; // reverse is capped
    }
    // Rolling drag + grass drag.
    forward -= forward * (this.offTrack ? 0.9 : 0.22) * dt;
    if (Math.abs(forward) < 4 && ctrl.throttle === 0) forward = 0;

    // Steering: bite scales with speed, fades near top speed.
    const steerAuthority = Math.min(1, Math.abs(forward) / 130) * (1 - Math.min(0.42, Math.abs(forward) / top * 0.42));
    const dir = forward >= 0 ? 1 : -1;
    this.angle += ctrl.steer * def.steer * steerAuthority * dir * dt;
    this.steerVis += (ctrl.steer - this.steerVis) * Math.min(1, dt * 10);

    // Grip: handbrake or grass lets the tail step out.
    let grip = def.grip;
    if (ctrl.handbrake) grip = 2.2;
    if (this.offTrack) grip = Math.min(grip, 3.4);
    lateral -= lateral * Math.min(1, grip * dt);

    // Recompose the velocity vector from the (possibly rotated) heading.
    const nfx = Math.cos(this.angle), nfy = Math.sin(this.angle);
    const nrx = -nfy, nry = nfx;
    this.vx = nfx * forward + nrx * lateral;
    this.vy = nfy * forward + nry * lateral;
    this.speed = forward;
    this.slip = lateral;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Soft world bounds: the circuit sits well inside the world, so this is a
    // safety net, not a wall the player should ever feel.
    this.x = Math.max(30, Math.min(2570, this.x));
    this.y = Math.max(30, Math.min(1670, this.y));

    // Car-to-car shove: circles push apart and trade a little speed.
    for (const o of others) {
      if (o === this) continue;
      const dx = o.x - this.x, dy = o.y - this.y;
      const d = Math.hypot(dx, dy);
      const min = 34;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d, ny = dy / d;
        this.x -= nx * push; this.y -= ny * push;
        o.x += nx * push; o.y += ny * push;
        const rel = (this.vx - o.vx) * nx + (this.vy - o.vy) * ny;
        if (rel > 0) {
          this.vx -= nx * rel * 0.4; this.vy -= ny * rel * 0.4;
          o.vx += nx * rel * 0.4; o.vy += ny * rel * 0.4;
          this.collisionFlash = 1;
          o.collisionFlash = 1;
        }
      }
    }
    this.collisionFlash = Math.max(0, this.collisionFlash - dt * 4);

    // Where am I on the track? Nearest sample, then unwrapped progress.
    const near = track.nearest(this.x, this.y, this.sampleIndex);
    this.sampleIndex = near.index;
    this.offTrack = near.dist > 58;
    const step = track.totalLength / track.length;
    let delta = (near.index - this._prevIndex + track.length * 1.5) % track.length - track.length * 0.5;
    if (this._prevIndex === undefined) delta = 0;
    // Guard against the nearest-point search jumping across the loop.
    if (Math.abs(delta) > step * 90) delta = 0;
    this.progress += delta * step;
    this._prevIndex = near.index;
  }

  /** Draw the car, rotated to its heading. px/py/pa override its position
   *  (the menu picker draws the silhouette away from the car's grid slot). */
  draw(ctx, showRing = true, px = null, py = null, pa = null) {
    ctx.save();
    ctx.translate(px ?? this.x, py ?? this.y);
    ctx.rotate(pa ?? this.angle);
    // Cheap contact shadow: a soft dark ellipse under the body. (A real
    // canvas shadowBlur costs a fortune on software rendering.)
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath(); ctx.ellipse(0, 4, 24, 12, 0, 0, TAU); ctx.fill();
    if (this.shape === 'wedge') this.drawWedge(ctx);
    else if (this.shape === 'coupe') this.drawCoupe(ctx);
    else if (this.shape === 'rally') this.drawRally(ctx);
    else this.drawHatch(ctx);
    ctx.restore();
    // Player marker: a small white ring so your car is findable at a glance.
    if (this.isPlayer && showRing) {
      ctx.save();
      ctx.translate(px ?? this.x, py ?? this.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }

  wheels(ctx, frontX, rearX, w) {
    ctx.fillStyle = '#14161a';
    const s = this.steerVis * 0.45;
    ctx.save(); ctx.translate(frontX, -w); ctx.rotate(s); ctx.fillRect(-6, -4, 12, 8); ctx.restore();
    ctx.save(); ctx.translate(frontX, w); ctx.rotate(s); ctx.fillRect(-6, -4, 12, 8); ctx.restore();
    ctx.fillRect(rearX - 6, -w - 4, 12, 8);
    ctx.fillRect(rearX - 6, w - 4, 12, 8);
  }

  body(ctx, path, fill, detail) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    path(ctx);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.5; ctx.stroke();
    if (detail) detail(ctx);
  }

  // AMBER — open-wheel wedge: long nose, wide rear wing, exposed wheels.
  drawWedge(ctx) {
    this.wheels(ctx, 12, -13, 11);
    this.body(ctx, (c) => {
      c.moveTo(22, 0); c.lineTo(10, -7); c.lineTo(-8, -9); c.lineTo(-16, -7); c.lineTo(-16, 7); c.lineTo(-8, 9); c.lineTo(10, 7);
    }, this.color, (c) => {
      c.fillStyle = '#1c1e22';
      c.beginPath(); c.ellipse(2, 0, 9, 6, 0, 0, TAU); c.fill(); // cockpit
      c.fillStyle = '#fff';
      c.fillRect(-20, -13, 5, 26); // rear wing
      c.fillStyle = this.color;
      c.fillRect(-20, -13, 2, 26);
    });
  }

  // VEX — low sleek coupe: long bonnet, swept cabin, rear spoiler.
  drawCoupe(ctx) {
    this.wheels(ctx, 13, -13, 10);
    this.body(ctx, (c) => {
      c.moveTo(23, 0); c.lineTo(18, -6); c.lineTo(6, -9); c.lineTo(-10, -9); c.lineTo(-19, -6); c.lineTo(-21, 0); c.lineTo(-19, 6); c.lineTo(-10, 9); c.lineTo(6, 9); c.lineTo(18, 6);
    }, this.color, (c) => {
      c.fillStyle = '#20242c';
      c.beginPath(); c.moveTo(8, -7); c.lineTo(-4, -7); c.lineTo(-8, 0); c.lineTo(-4, 7); c.lineTo(8, 7); c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.75)';
      c.fillRect(-21, -8, 4, 16); // spoiler lip
      c.fillStyle = '#ffe9a8';
      c.beginPath(); c.arc(21, -4, 1.8, 0, TAU); c.arc(21, 4, 1.8, 0, TAU); c.fill(); // headlights
    });
  }

  // JUNO — boxy rally car: tall roof, roof scoop, mud flaps, fog lamps.
  drawRally(ctx) {
    this.wheels(ctx, 12, -12, 11);
    this.body(ctx, (c) => {
      c.moveTo(21, -4); c.lineTo(21, 4); c.lineTo(16, 9); c.lineTo(-16, 9); c.lineTo(-20, 5); c.lineTo(-20, -5); c.lineTo(-16, -9); c.lineTo(16, -9); c.closePath();
    }, this.color, (c) => {
      c.fillStyle = '#20242c';
      c.fillRect(-2, -7, 12, 14); // cabin
      c.fillStyle = '#fff';
      c.fillRect(6, -3, 6, 6); // roof scoop
      c.fillStyle = '#ffe9a8';
      c.fillRect(19, -8, 2, 4); c.fillRect(19, 4, 2, 4); // lamps
      c.fillStyle = '#111';
      c.fillRect(-20, -9, 3, 5); c.fillRect(-20, 4, 3, 5); // flaps
    });
  }

  // BOLT — compact hatch: short nose, big glasshouse, chunky stance.
  drawHatch(ctx) {
    this.wheels(ctx, 11, -11, 10);
    this.body(ctx, (c) => {
      c.moveTo(20, 0); c.lineTo(15, -8); c.lineTo(-6, -10); c.lineTo(-17, -8); c.lineTo(-19, 0); c.lineTo(-17, 8); c.lineTo(-6, 10); c.lineTo(15, 8);
    }, this.color, (c) => {
      c.fillStyle = '#20242c';
      c.beginPath(); c.moveTo(6, -8); c.lineTo(-8, -8); c.lineTo(-11, 0); c.lineTo(-8, 8); c.lineTo(6, 8); c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.85)';
      c.beginPath(); c.arc(19, -5, 1.8, 0, TAU); c.arc(19, 5, 1.8, 0, TAU); c.fill();
      c.fillStyle = '#111';
      c.fillRect(-19, -7, 3, 14); // rear bumper
    });
  }
}
