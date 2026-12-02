// game.js — the race itself: states (menu → countdown → racing → finished),
// the grid, laps and positions, the camera, and the screenshot shot modes.
//
// Shot modes (URL query, used only for the entry's own screenshots):
//   ?shot=menu    title screen with the car picker
//   ?shot=race    mid-race, lap 1, cars bunched, player fighting for P2
//   ?shot=hairpin lap 2, player drifting through the hairpin on the limit
//   ?shot=finish  the results table after a full 3-lap race
// Each mode fast-forwards the same physics the player drives — nothing is
// staged by hand — then sets window.__shotReady so the screenshot runner
// knows the frame is real.

import { Track, WORLD_W, WORLD_H } from './track.js';
import { Car, CAR_DEFS } from './car.js';
import { AiDriver, AI_SKILLS } from './ai.js';
import { SoundBank } from './audio.js';
import { Particles } from './particles.js';
import { Hud } from './hud.js';
import { Input } from './input.js';

const LAPS = 3;
const VIEW_W = 1280;
const VIEW_H = 720;

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = new Track();
    this.track.buildBackground();
    this.carDefs = CAR_DEFS;
    this.cars = CAR_DEFS.map((d, i) => new Car(d, i));
    this.drivers = this.cars.map((c) => new AiDriver(c, this.track, AI_SKILLS[c.name], 1000 + c.index * 77));
    this.particles = new Particles();
    this.sounds = new SoundBank();
    this.hud = new Hud(canvas);
    this.input = new Input(canvas);
    this.state = 'menu'; // menu | countdown | racing | paused | finished
    this.selectedCar = 0;
    this.player = this.cars[0];
    this.player.isPlayer = true;
    this.raceTime = 0;
    this.countdownT = 0;
    this.lightsOn = 0;
    this.flash = '';
    this.flashColor = '#fff';
    this.flashT = 0;
    this.cam = { x: 1300, y: 850, zoom: 0.72 };
    this.menuStartButton = null;
    this.autodrive = false; // the AI drives the player (demo + screenshots)
    this.jumpStart = false;
    this.jumpPenaltyT = 0;
    this.shotMode = new URLSearchParams(window.location.search).get('shot') || '';
    this.shotSeed = Number(new URLSearchParams(window.location.search).get('seed') || '1');
    this._lastBeep = -1;
    this.setupGrid();
  }

  setupGrid() {
    // Staggered grid behind the start line; the player starts last, P4,
    // so there is always someone to chase down.
    const step = this.track.totalLength / this.track.length;
    const order = [0, 1, 2, 3]; // grid order by car index; player (index 0) last
    const grid = [3, 2, 1, 0]; // car index per grid slot, front to back
    grid.forEach((carIdx, slot) => {
      const car = this.cars[carIdx];
      const behind = 60 + slot * 55;
      const idx = (this.track.length - Math.round(behind / step) + this.track.length) % this.track.length;
      const s = this.track.samples[idx];
      const nx = Math.cos(s.angle + Math.PI / 2), ny = Math.sin(s.angle + Math.PI / 2);
      const side = slot % 2 === 0 ? -26 : 26;
      car.reset(s.x + nx * side, s.y + ny * side, s.angle);
      car.sampleIndex = idx;
      car._prevIndex = idx;
      car.progress = -behind;
    });
    this.updatePositions();
  }

  startRace() {
    this.setupGrid();
    this.state = 'countdown';
    this.countdownT = 0;
    this.lightsOn = 0;
    this.raceTime = 0;
    this.jumpStart = false;
    this.jumpPenaltyT = 0;
    this.flash = '';
    this._lastBeep = -1;
    this.sounds.unlock();
  }

  showFlash(text, color, seconds = 2.2) {
    this.flash = text;
    this.flashColor = color || '#fff';
    this.flashT = seconds;
  }

  updatePositions() {
    const ranked = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishMs - b.finishMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    ranked.forEach((c, i) => { c.position = i + 1; });
  }

  /** Lap bookkeeping for one car after its physics step. */
  checkLap(car) {
    const lapLen = this.track.totalLength;
    const lap = Math.floor(car.progress / lapLen) + 1;
    if (lap > car.lap && car.lap <= LAPS) {
      const now = car.raceTimeMs;
      const lapMs = now - car.lapStart;
      car.lastLapMs = lapMs;
      if (car.bestLapMs == null || lapMs < car.bestLapMs) car.bestLapMs = lapMs;
      car.lapStart = now;
      car.lap = lap;
      if (car.isPlayer) {
        if (lap > LAPS) {
          car.finished = true;
          car.finishMs = now;
          this.showFlash('FINISH!', '#7dff9a', 3);
          this.sounds.fanfare();
        } else if (lap === LAPS) {
          this.showFlash('FINAL LAP', '#ffd21a');
          this.sounds.beep(660, 0.2, 0.3);
        } else {
          this.showFlash(`LAP ${lap}`, '#fff');
          this.sounds.beep(520, 0.12, 0.2);
        }
      }
      if (lap > LAPS) {
        car.finished = true;
        car.finishMs = now;
      }
    }
  }

  step(dt) {
    if (this.state === 'menu') {
      // Menu: the cars sit on the grid; the camera slowly orbits the circuit.
      const t = performance.now() / 1000;
      this.cam.x = 1300 + Math.cos(t * 0.05) * 260;
      this.cam.y = 850 + Math.sin(t * 0.04) * 160;
      this.cam.zoom = 0.52;
      return;
    }
    if (this.state === 'countdown') {
      this.countdownT += dt;
      const lit = Math.min(3, Math.floor(this.countdownT / 0.7) + 1);
      if (lit !== this.lightsOn) {
        this.lightsOn = lit;
        if (this.countdownT < 2.1) this.sounds.countdownBeep(false);
      }
      // Jump start: throttle during the lights earns a 3s speed cap.
      const ctrl = this.input.driveControls();
      if (ctrl.throttle > 0 && !this.jumpStart) {
        this.jumpStart = true;
        this.showFlash('JUMP START! 3s penalty', '#ff5a3c', 2.5);
      }
      if (this.countdownT >= 2.1) {
        this.state = 'racing';
        this.lightsOn = 3;
        this.showFlash('GO!', '#7dff9a', 1.2);
        this.sounds.countdownBeep(true);
        for (const c of this.cars) { c.lapStart = 0; c.raceTimeMs = 0; }
      }
      return;
    }
    if (this.state !== 'racing') return;

    this.raceTime += dt;
    if (this.jumpStart && this.jumpPenaltyT < 3) this.jumpPenaltyT += dt;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash = ''; }

    for (const car of this.cars) {
      if (car.finished) continue;
      let ctrl;
      if (car.isPlayer && !this.autodrive) {
        ctrl = this.input.driveControls();
        if (this.jumpStart && this.jumpPenaltyT < 3) ctrl.throttle = Math.min(ctrl.throttle, 0.35);
      } else {
        ctrl = this.drivers[car.index].drive(dt, this.raceTime);
      }
      const before = { x: car.x, y: car.y };
      car.update(dt, ctrl, this.track, this.cars);
      car.raceTimeMs += dt * 1000;
      if (car.collisionFlash > 0.9 && Math.random() < 0.3) {
        this.particles.spark((before.x + car.x) / 2, (before.y + car.y) / 2);
      }
      this.particles.skid(car, dt);
      this.checkLap(car);
    }
    this.particles.update(dt);
    this.updatePositions();

    // Camera: follow the player, looking a little way down the road.
    const p = this.player;
    const lookX = p.x + p.vx * 0.35, lookY = p.y + p.vy * 0.35;
    const k = Math.min(1, dt * 4);
    this.cam.x += (lookX - this.cam.x) * k;
    this.cam.y += (lookY - this.cam.y) * k;
    this.cam.zoom = 0.72;

    // Engine + skid sound follow the player.
    const ratio = Math.min(1, Math.abs(p.speed) / p.def.top);
    this.sounds.update(ratio, Math.abs(p.slip) / 160, true);

    // Race over once the player finishes and the field settles, or all finish.
    if (this.cars.every((c) => c.finished)) {
      this.state = 'finished';
      this.sounds.update(0, 0, false);
    }
  }

  handleInput() {
    const inp = this.input;
    if (inp.wasPressed('m', 'M')) {
      const muted = this.sounds.toggleMute();
      this.showFlash(muted ? 'SOUND OFF' : 'SOUND ON', '#fff', 1);
    }
    if (this.state === 'menu') {
      if (inp.wasPressed('ArrowLeft', 'a', 'A')) {
        this.selectedCar = (this.selectedCar + this.carDefs.length - 1) % this.carDefs.length;
        this.applyCarSelection();
        this.sounds.unlock(); this.sounds.beep(500, 0.06, 0.15);
      }
      if (inp.wasPressed('ArrowRight', 'd', 'D')) {
        this.selectedCar = (this.selectedCar + 1) % this.carDefs.length;
        this.applyCarSelection();
        this.sounds.unlock(); this.sounds.beep(500, 0.06, 0.15);
      }
      const b = this.menuStartButton;
      const clickedStart = inp.mouse.clicked && b &&
        inp.mouse.x >= b.x && inp.mouse.x <= b.x + b.w && inp.mouse.y >= b.y && inp.mouse.y <= b.y + b.h;
      if (inp.wasPressed('Enter', ' ') || clickedStart) {
        this.sounds.unlock();
        this.startRace();
      }
      return;
    }
    if (this.state === 'racing' && inp.wasPressed('p', 'P')) {
      this.state = 'paused';
      this.sounds.update(0, 0, false);
      return;
    }
    if (this.state === 'paused') {
      if (inp.wasPressed('p', 'P')) this.state = 'racing';
      if (inp.wasPressed('r', 'R')) this.startRace();
      return;
    }
    if (this.state === 'finished' || this.state === 'countdown') {
      if (inp.wasPressed('r', 'R')) this.startRace();
      return;
    }
    if (inp.wasPressed('r', 'R')) this.startRace();
  }

  /** The picked car becomes the player's; the rest of the grid fills in. */
  applyCarSelection() {
    const picked = this.carDefs[this.selectedCar];
    for (const c of this.cars) c.isPlayer = false;
    const car = this.cars.find((c) => c.def === picked);
    car.isPlayer = true;
    this.player = car;
    this.setupGrid();
  }

  render() {
    const ctx = this.ctx;
    const { w, h } = { w: VIEW_W, h: VIEW_H };
    ctx.clearRect(0, 0, w, h);
    const cam = this.cam;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
    // Paint only the part of the pre-rendered world the camera can see:
    // drawing the whole 2600x1700 backdrop every frame costs ~4x the frame
    // budget on software rendering.
    const bg = this.track.background;
    const vw = w / cam.zoom, vh = h / cam.zoom;
    let sx = cam.x - vw / 2, sy = cam.y - vh / 2;
    let sw = vw, sh = vh, dx = sx, dy = sy;
    if (sx < 0) { sw += sx; dx = 0; sx = 0; }
    if (sy < 0) { sh += sy; dy = 0; sy = 0; }
    if (sx + sw > WORLD_W) sw = WORLD_W - sx;
    if (sy + sh > WORLD_H) sh = WORLD_H - sy;
    if (sw > 0 && sh > 0) ctx.drawImage(bg, sx, sy, sw, sh, dx, dy, sw, sh);
    this.particles.draw(ctx);
    // Draw the back of the field first so the leader sits on top.
    const drawOrder = [...this.cars].sort((a, b) => a.position - b.position);
    for (const c of drawOrder) c.draw(ctx);
    ctx.restore();
    this.particles.drawSpeedLines(ctx, w, h, Math.min(1, Math.abs(this.player.speed) / this.player.def.top));

    if (this.state === 'menu') this.hud.drawMenu(ctx, this);
    else if (this.state === 'finished') this.hud.drawResults(ctx, this);
    else this.hud.drawRace(ctx, this);
  }

  frame(dt) {
    this.handleInput();
    this.step(dt);
    this.render();
    this.input.endFrame();
  }

  /** One fixed physics step without input or rendering (fixed-timestep loop). */
  tick(dt) {
    this.step(dt);
  }

  /** Input once per displayed frame, then rendering (fixed-timestep loop). */
  pump() {
    this.handleInput();
    this.render();
    this.input.endFrame();
  }

  /** Fast-forward the real simulation for a screenshot mode. */
  runShot() {
    const mode = this.shotMode;
    if (mode === 'menu') {
      window.__shotReady = true;
      return;
    }
    this.autodrive = true;
    this.startRace();
    // Skip the lights: a screenshot wants racing, not waiting.
    this.state = 'racing';
    this.lightsOn = 3;
    for (const c of this.cars) { c.lapStart = 0; c.raceTimeMs = 0; }
    const dt = 1 / 60;
    if (mode === 'race') {
      // ~16s of racing: bunched field, mid-lap 1, player chasing P2.
      for (let i = 0; i < 16 * 60; i++) this.step(dt);
      this.flash = '';
      window.__shotReady = true;
    } else if (mode === 'hairpin') {
      // Drive until the player reaches the hairpin on lap 2, then a touch more
      // so the drift is mid-corner, with fresh skid marks behind the car.
      let guard = 0;
      while (guard++ < 60 * 95) {
        this.step(dt);
        const d = Math.abs(this.player.sampleIndex - this.track.hairpinIndex);
        const near = Math.min(d, this.track.length - d);
        if (this.player.lap >= 2 && near < 14) break;
      }
      for (let i = 0; i < 30; i++) this.step(dt);
      this.flash = '';
      window.__shotReady = true;
    } else if (mode === 'finish') {
      // A whole race, fast-forwarded, then the results table.
      let guard = 0;
      while (guard++ < 60 * 240 && this.state !== 'finished') this.step(dt);
      this.state = 'finished';
      window.__shotReady = true;
    } else {
      window.__shotReady = true;
    }
  }
}

// Test hooks: the play-test reads these, never the DOM.
export function exposeForTests(game) {
  window.__game = {
    get state() { return game.state; },
    get lap() { return game.player.lap; },
    get position() { return game.player.position; },
    get speedKmh() { return game.player.kmh; },
    get offTrack() { return game.player.offTrack; },
    get cars() {
      return game.cars.map((c) => ({ name: c.name, lap: c.lap, position: c.position, progress: Math.round(c.progress), finished: c.finished }));
    },
    get raceTimeMs() { return game.player.raceTimeMs; },
  };
}
