// main.js — bootstrap: fixed-size canvas, the game loop, and the shot modes.
// The canvas is 1280x720 and scaled by CSS to fit the window, so screenshots
// are always exactly 1280x720 and the game looks the same on any desktop.
//
// The loop runs the physics at a fixed 60 Hz in an accumulator, so the game
// runs at full speed even on a slow renderer (a 10 fps display still advances
// the race in real time), and the frame rate never changes the physics.

import { Game, exposeForTests } from './game.js';

const canvas = document.getElementById('game');
const game = new Game(canvas);
exposeForTests(game);

const STEP = 1 / 60;
let last = performance.now();
let acc = 0;

function loop(now) {
  acc += Math.min(0.5, (now - last) / 1000);
  last = now;
  let n = 0;
  while (acc >= STEP && n < 16) {
    game.tick(STEP);
    acc -= STEP;
    n++;
  }
  if (n === 16) acc = 0; // hopelessly behind: drop time rather than spiral
  game.pump();
  requestAnimationFrame(loop);
}

if (game.shotMode) {
  // Screenshot modes render deterministically: fast-forward the simulation,
  // paint one frame, and signal the runner. No animation loop is needed.
  // The page hint bar is hidden so it never overlaps the game's own HUD.
  const hint = document.getElementById('hint');
  if (hint) hint.style.display = 'none';
  game.runShot();
  game.render();
  game.input.endFrame();
} else {
  requestAnimationFrame(loop);
}
