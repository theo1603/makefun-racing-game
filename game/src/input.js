// input.js — keyboard + mouse, in one place. The game reads this each frame;
// menus read the edge-triggered `pressed` set. Touch is mapped onto the same
// buttons: the on-screen pedals and steering zones are drawn by the HUD and
// hit-tested here through `touchZones`.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set(); // keys pressed since the last frame was consumed
    this.mouse = { x: 0, y: 0, clicked: false };
    this.touchZones = []; // {x,y,w,h,action} in screen px, set by the HUD
    this.touchHeld = new Set();
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
      this.keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left; this.mouse.y = e.clientY - r.top;
    });
    canvas.addEventListener('mousedown', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left; this.mouse.y = e.clientY - r.top;
      this.mouse.clicked = true;
    });
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      for (const t of e.changedTouches) {
        const x = t.clientX - r.left, y = t.clientY - r.top;
        for (const z of this.touchZones) {
          if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) this.touchHeld.add(z.action);
        }
      }
    }, { passive: false });
    canvas.addEventListener('touchend', (e) => {
      e.preventDefault();
      this.touchHeld.clear();
    }, { passive: false });
    window.addEventListener('blur', () => { this.keys.clear(); this.touchHeld.clear(); });
  }

  down(...names) {
    return names.some((n) => this.keys.has(n) || this.touchHeld.has(n));
  }

  wasPressed(...names) {
    return names.some((n) => this.pressed.has(n));
  }

  /** The game loop calls this after reading input, so a press fires once. */
  endFrame() {
    this.pressed.clear();
    this.mouse.clicked = false;
  }

  /** Driving controls for the player car. */
  driveControls() {
    const throttle = this.down('ArrowUp', 'w', 'gas') ? 1 : 0;
    const brake = this.down('ArrowDown', 's', 'brake') ? 1 : 0;
    const steer = (this.down('ArrowLeft', 'a', 'left') ? -1 : 0) + (this.down('ArrowRight', 'd', 'right') ? 1 : 0);
    return { throttle, brake, steer, handbrake: this.down(' ', 'handbrake') };
  }
}
