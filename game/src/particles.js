// particles.js — skid marks, tyre smoke, collision sparks and speed lines.
// Skid marks persist (they fade slowly) so a drifted corner stays visible;
// smoke and sparks are short-lived puffs. All of it is drawn in world space
// except the speed lines, which are a screen-space effect at high speed.

export class Particles {
  constructor() {
    this.skids = [];   // {x1,y1,x2,y2,life} — rear-tyre marks, world space
    this.puffs = [];   // {x,y,vx,vy,r,life,maxLife,kind} — smoke / sparks
  }

  /** Called every frame for a car that is sliding or off the road. */
  skid(car, dt) {
    const sliding = Math.abs(car.slip) > 55;
    if (!sliding && !car.offTrack) return;
    const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
    const rx = -fy, ry = fx;
    for (const side of [-1, 1]) {
      const wx = car.x - fx * 13 + rx * side * 10;
      const wy = car.y - fy * 13 + ry * side * 10;
      const last = this.skids[this.skids.length - 1];
      if (last && last.side === side && Math.hypot(wx - last.x2, wy - last.y2) < 26) {
        last.x2 = wx; last.y2 = wy;
      } else {
        this.skids.push({ x1: wx, y1: wy, x2: wx, y2: wy, life: 1, side });
      }
    }
    if (this.skids.length > 900) this.skids.splice(0, this.skids.length - 900);
    // Smoke puffs from the sliding rear tyres.
    if (Math.random() < 0.55) {
      const wx = car.x - fx * 14 + (Math.random() - 0.5) * 14;
      const wy = car.y - fy * 14 + (Math.random() - 0.5) * 14;
      this.puffs.push({
        x: wx, y: wy,
        vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30 - 12,
        r: 5 + Math.random() * 5, life: 1, maxLife: 0.7 + Math.random() * 0.5,
        kind: car.offTrack ? 'dust' : 'smoke',
      });
    }
  }

  spark(x, y) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 140;
      this.puffs.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: 2 + Math.random() * 2, life: 1, maxLife: 0.3 + Math.random() * 0.3, kind: 'spark',
      });
    }
  }

  update(dt) {
    for (const s of this.skids) s.life -= dt * 0.02; // marks linger ~50s
    this.skids = this.skids.filter((s) => s.life > 0);
    for (const p of this.puffs) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.96; p.vy *= 0.96;
      p.r += dt * 14;
      p.life -= dt / p.maxLife;
    }
    this.puffs = this.puffs.filter((p) => p.life > 0);
  }

  draw(ctx) {
    // Skid marks first (under the cars).
    ctx.save();
    ctx.lineCap = 'round';
    for (const s of this.skids) {
      ctx.strokeStyle = `rgba(15,15,18,${0.5 * s.life})`;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    ctx.restore();
    // Smoke, dust and sparks.
    for (const p of this.puffs) {
      const a = Math.max(0, p.life);
      if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(255,200,60,${a})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * a, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'dust') {
        ctx.fillStyle = `rgba(190,170,130,${a * 0.55})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(230,230,230,${a * 0.4})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  /** Screen-space streaks at the frame edges when the player is flat out. */
  drawSpeedLines(ctx, w, h, speedRatio) {
    if (speedRatio < 0.72) return;
    const strength = (speedRatio - 0.72) / 0.28;
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${0.35 * strength})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const edge = i % 4;
      const t = (i * 97.3) % 1;
      let x1, y1, x2, y2;
      const len = 26 + strength * 46;
      if (edge === 0) { x1 = t * w; y1 = 0; x2 = x1; y2 = len; }
      else if (edge === 1) { x1 = t * w; y1 = h; x2 = x1; y2 = h - len; }
      else if (edge === 2) { x1 = 0; y1 = t * h; x2 = len; y2 = y1; }
      else { x1 = w; y1 = t * h; x2 = w - len; y2 = y1; }
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.restore();
  }
}
