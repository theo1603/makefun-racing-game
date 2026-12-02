// track.js — Crescent Ridge Circuit: the closed-loop centreline, its sampling,
// curvature, nearest-point lookup, minimap, and the pre-rendered world backdrop.
//
// The circuit is an original shape: a long start straight, a sweeping T1, a fast
// carousel on the east side, an S-curve through the middle, and a tight hairpin
// on the west end that feeds back onto the straight. The centreline is a closed
// Catmull-Rom spline through hand-picked control points; everything else (the
// asphalt, kerbs, start line, trees, stands) is drawn from it.

export const WORLD_W = 2600;
export const WORLD_H = 1700;
export const ROAD_HALF = 58;

// Control points, clockwise, y down. Start/finish sits on the bottom straight.
const CONTROL = [
  [400, 1300],
  [1000, 1400],
  [1650, 1380],
  [2150, 1180],
  [2380, 820],
  [2300, 480],
  [1950, 300],
  [1450, 290],
  [1150, 430],
  [1000, 700],
  [1180, 950],
  [850, 1080],
  [500, 1000],
  [330, 1150],
];

/** Small deterministic RNG so the scenery is identical on every load. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor() {
    this.samples = []; // {x, y, angle, curve} — dense, ~5px apart, closed loop
    const n = CONTROL.length;
    for (let i = 0; i < n; i++) {
      const p0 = CONTROL[(i - 1 + n) % n], p1 = CONTROL[i];
      const p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
      const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const steps = Math.max(8, Math.round(segLen / 5));
      for (let s = 0; s < steps; s++) {
        const [x, y] = catmullRom(p0, p1, p2, p3, s / steps);
        this.samples.push({ x, y, angle: 0, curve: 0 });
      }
    }
    const m = this.samples.length;
    for (let i = 0; i < m; i++) {
      const a = this.samples[(i - 1 + m) % m], b = this.samples[i], c = this.samples[(i + 1) % m];
      b.angle = Math.atan2(c.y - a.y, c.x - a.x);
      let d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      b.curve = d;
    }
    // Smooth the curvature so AI braking is not jittery.
    for (let pass = 0; pass < 3; pass++) {
      const old = this.samples.map((s) => s.curve);
      for (let i = 0; i < m; i++) {
        this.samples[i].curve = (old[(i - 2 + m) % m] + old[(i - 1 + m) % m] * 2 + old[i] * 3 + old[(i + 1) % m] * 2 + old[(i + 2) % m]) / 9;
      }
    }
    this.length = m;
    // Total centreline length in px, for speed/lap estimates.
    this.totalLength = 0;
    for (let i = 0; i < m; i++) {
      const a = this.samples[i], b = this.samples[(i + 1) % m];
      this.totalLength += Math.hypot(b.x - a.x, b.y - a.y);
    }
    // Hairpin: the sample with the sharpest sustained left-hand curve.
    let best = 0, bestScore = -Infinity;
    for (let i = 0; i < m; i++) {
      let score = 0;
      for (let k = -6; k <= 6; k++) score += Math.abs(this.samples[(i + k + m) % m].curve);
      if (score > bestScore) { bestScore = score; best = i; }
    }
    this.hairpinIndex = best;
    this.background = null;
    this.minimapImage = null;
  }

  /** Pre-render the minimap's track outline once (1105-point path, static). */
  buildMinimap(w) {
    const scale = w / WORLD_W;
    const h = WORLD_H * scale;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w) + 2; cv.height = Math.ceil(h) + 2;
    const g = cv.getContext('2d');
    g.translate(1, 1);
    g.beginPath();
    g.moveTo(this.samples[0].x * scale, this.samples[0].y * scale);
    for (let i = 1; i < this.length; i++) {
      g.lineTo(this.samples[i].x * scale, this.samples[i].y * scale);
    }
    g.closePath();
    g.strokeStyle = '#c8ccd4'; g.lineWidth = 3; g.stroke();
    g.strokeStyle = '#3b4048'; g.lineWidth = 1.5; g.stroke();
    this.minimapImage = { canvas: cv, w, h };
    return this.minimapImage;
  }

  /** Nearest sample to (x, y), searching a window around a previous guess. */
  nearest(x, y, hint = 0) {
    const m = this.length;
    let best = hint, bestD = Infinity;
    for (let k = -60; k <= 60; k++) {
      const i = (hint + k + m * 2) % m;
      const s = this.samples[i];
      const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    // If the window search looks lost (car teleported), fall back to a full scan.
    if (bestD > 120 * 120) {
      for (let i = 0; i < m; i++) {
        const s = this.samples[i];
        const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return { index: best, dist: Math.sqrt(bestD) };
  }

  /** Distance along the centreline from the start line to sample i (px). */
  distanceAt(i) {
    return (i / this.length) * this.totalLength;
  }

  /** Point on the centreline `ahead` px past sample i, plus its angle. */
  pointAhead(i, ahead) {
    const step = this.totalLength / this.length;
    const j = (i + Math.round(ahead / step) + this.length) % this.length;
    return this.samples[j];
  }

  /** Speed limit (px/s) the corner at sample i allows — used by the AI. */
  cornerSpeed(i, base) {
    const c = Math.abs(this.samples[i].curve);
    // curve is radians per ~5px step; sharper corner -> slower.
    return base / (1 + c * 260);
  }

  /** Pre-render the whole world once: grass, asphalt, kerbs, start line, scenery. */
  buildBackground() {
    if (this.background) return this.background;
    const cv = document.createElement('canvas');
    cv.width = WORLD_W; cv.height = WORLD_H;
    const g = cv.getContext('2d');
    const rnd = mulberry32(20261202);

    // Grass with soft tonal patches.
    g.fillStyle = '#3d7a35';
    g.fillRect(0, 0, WORLD_W, WORLD_H);
    for (let i = 0; i < 900; i++) {
      const x = rnd() * WORLD_W, y = rnd() * WORLD_H, r = 12 + rnd() * 46;
      g.fillStyle = rnd() > 0.5 ? 'rgba(46,110,40,0.25)' : 'rgba(96,150,62,0.22)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }

    // Outer runoff ring (pale gravel) and the asphalt.
    const path = () => {
      g.beginPath();
      g.moveTo(this.samples[0].x, this.samples[0].y);
      for (let i = 1; i < this.length; i++) g.lineTo(this.samples[i].x, this.samples[i].y);
      g.closePath();
    };
    path(); g.strokeStyle = '#c9b489'; g.lineWidth = ROAD_HALF * 2 + 34; g.lineJoin = 'round'; g.stroke();
    path(); g.strokeStyle = '#f4f6f8'; g.lineWidth = ROAD_HALF * 2 + 8; g.stroke();
    path(); g.strokeStyle = '#3b4048'; g.lineWidth = ROAD_HALF * 2; g.stroke();
    // Centre dashes.
    g.setLineDash([26, 34]);
    path(); g.strokeStyle = 'rgba(244,246,248,0.55)'; g.lineWidth = 4; g.stroke();
    g.setLineDash([]);

    // Red/white kerbs on the sharp corners, on both edges.
    for (let i = 0; i < this.length; i += 2) {
      const s = this.samples[i];
      if (Math.abs(s.curve) < 0.028) continue;
      const nx = Math.cos(s.angle + Math.PI / 2), ny = Math.sin(s.angle + Math.PI / 2);
      const side = s.curve > 0 ? 1 : -1; // outside of the corner
      const red = ((i / 2) | 0) % 2 === 0;
      g.fillStyle = red ? '#d23b2e' : '#f4f6f8';
      g.fillRect(
        s.x + nx * side * ROAD_HALF - 7, s.y + ny * side * ROAD_HALF - 7, 14, 14,
      );
    }

    // Start/finish: a checkered band across the road at sample 0.
    const s0 = this.samples[0];
    const dx = Math.cos(s0.angle), dy = Math.sin(s0.angle);
    const px = Math.cos(s0.angle + Math.PI / 2), py = Math.sin(s0.angle + Math.PI / 2);
    for (let r = -2; r < 2; r++) {
      for (let c = -6; c < 6; c++) {
        g.fillStyle = (r + c) % 2 === 0 ? '#111' : '#f8f8f8';
        const cx = s0.x + dx * r * 9 + px * c * 10;
        const cy = s0.y + dy * r * 9 + py * c * 10;
        g.save();
        g.translate(cx, cy); g.rotate(s0.angle);
        g.fillRect(-4.5, -5, 9, 10);
        g.restore();
      }
    }

    // Scenery: trees kept off the road, tyre stacks at corner exits, stands
    // along the main straight. All positions are seeded, so they never move.
    const onRoad = (x, y) => this.nearest(x, y, 0).dist < ROAD_HALF + 70;
    for (let i = 0; i < 260; i++) {
      const x = 60 + rnd() * (WORLD_W - 120), y = 60 + rnd() * (WORLD_H - 120);
      if (onRoad(x, y)) continue;
      const r = 10 + rnd() * 12;
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.beginPath(); g.ellipse(x + 5, y + 7, r, r * 0.7, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = rnd() > 0.5 ? '#2c6b26' : '#3f8a2f';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.45, 0, Math.PI * 2); g.fill();
    }
    // Tyre stacks (dark rings) guarding the hairpin and T1 exits.
    for (const idx of [this.hairpinIndex, Math.floor(this.length * 0.22), Math.floor(this.length * 0.55)]) {
      const s = this.samples[idx];
      const nx = Math.cos(s.angle + Math.PI / 2), ny = Math.sin(s.angle + Math.PI / 2);
      for (let k = -2; k <= 2; k++) {
        const x = s.x + nx * (ROAD_HALF + 26) + Math.cos(s.angle) * k * 26;
        const y = s.y + ny * (ROAD_HALF + 26) + Math.sin(s.angle) * k * 26;
        g.fillStyle = '#1c1e22';
        g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#33363d';
        g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill();
      }
    }
    // Grandstand along the start straight (south side).
    g.fillStyle = '#8a5a2e';
    g.fillRect(700, 1520, 700, 46);
    g.fillStyle = '#e8b23a';
    g.fillRect(700, 1520, 700, 10);
    g.fillStyle = '#5d3d1e';
    for (let x = 720; x < 1380; x += 28) g.fillRect(x, 1532, 16, 30);
    g.fillStyle = '#f4f6f8';
    g.font = 'bold 26px sans-serif';
    g.fillText('CRESCENT RIDGE', 760, 1512 - 6);

    this.background = cv;
    return cv;
  }

  /** Draw the minimap into ctx at (x, y) with the given width. */
  drawMinimap(ctx, x, y, w, cars) {
    const scale = w / WORLD_W;
    const h = WORLD_H * scale;
    ctx.save();
    ctx.fillStyle = 'rgba(10,14,20,0.72)';
    ctx.beginPath(); ctx.roundRect(x - 8, y - 8, w + 16, h + 16, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (!this.minimapImage || this.minimapImage.w !== w) this.buildMinimap(w);
    ctx.drawImage(this.minimapImage.canvas, x - 1, y - 1);
    for (const car of cars) {
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(x + car.x * scale, y + car.y * scale, car.isPlayer ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }
    ctx.restore();
    return h;
  }
}
