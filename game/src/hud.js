// hud.js — everything drawn on top of the world: the menu, the race HUD
// (lap, position, speed, times, minimap, standings), the countdown lights,
// flash messages and the results table. The HUD is drawn on the canvas so it
// is part of every screenshot, and it stays at the frame edges, off the road.

export function fmtTime(ms) {
  if (ms == null) return '--:--.---';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const t = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(t).padStart(3, '0')}`;
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(10,14,20,0.72)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1; ctx.stroke();
}

export class Hud {
  constructor(canvas) {
    this.canvas = canvas;
    this.w = canvas.width;
    this.h = canvas.height;
  }

  resize(w, h) { this.w = w; this.h = h; }

  drawMenu(ctx, game) {
    const { w, h } = this;
    ctx.fillStyle = 'rgba(8,10,16,0.55)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb347';
    ctx.font = '900 64px system-ui, sans-serif';
    ctx.fillText('EMBER RIDGE', w / 2, 118);
    ctx.fillStyle = '#fff';
    ctx.font = '900 64px system-ui, sans-serif';
    ctx.fillText('GRAND PRIX', w / 2, 186);
    ctx.fillStyle = '#ffd21a';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText('Crescent Ridge Circuit  ·  3 laps  ·  4 cars  ·  first across the line wins', w / 2, 224);

    // Car picker: ← → to choose your car; the four silhouettes are drawn live.
    const defs = game.carDefs;
    const sel = game.selectedCar;
    const cw = 150, gap = 26;
    const total = defs.length * cw + (defs.length - 1) * gap;
    let x0 = w / 2 - total / 2;
    ctx.font = '700 15px system-ui, sans-serif';
    for (let i = 0; i < defs.length; i++) {
      const x = x0 + i * (cw + gap);
      const y = 268;
      if (i === sel) {
        ctx.fillStyle = 'rgba(255,178,71,0.25)';
        ctx.beginPath(); ctx.roundRect(x - 8, y - 8, cw + 16, 108, 12); ctx.fill();
        ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.save();
      ctx.translate(x + cw / 2, y + 40);
      ctx.scale(1.6, 1.6);
      ctx.rotate(-Math.PI / 2); // nose up, like a showroom turntable
      // Draw the silhouette with the car's own renderer, without the
      // in-race player ring (the picker highlights the selection itself).
      const tmp = game.cars[i];
      tmp.draw(ctx, false, 0, 0, 0);
      ctx.restore();
      ctx.fillStyle = i === sel ? '#ffb347' : '#fff';
      ctx.fillText(defs[i].name, x + cw / 2, y + 82);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '500 12px system-ui, sans-serif';
      ctx.fillText(defs[i].desc, x + cw / 2, y + 98);
      ctx.font = '700 15px system-ui, sans-serif';
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText('← → choose your car', w / 2, 402);

    // Start button (also clickable with the mouse).
    const bw = 300, bh = 58, bx = w / 2 - bw / 2, by = 432;
    const hover = game.input.mouse.x >= bx && game.input.mouse.x <= bx + bw &&
      game.input.mouse.y >= by && game.input.mouse.y <= by + bh;
    ctx.fillStyle = hover ? '#ff8c1a' : '#ff7a1a';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 12); ctx.fill();
    ctx.fillStyle = '#1a1206';
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.fillText('START RACE', w / 2, by + 38);
    game.menuStartButton = { x: bx, y: by, w: bw, h: bh };

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '500 16px system-ui, sans-serif';
    ctx.fillText('Drive:  ↑ / W accelerate    ↓ / S brake    ← → / A D steer    SPACE handbrake drift', w / 2, 536);
    ctx.fillText('P pause    M sound    R restart    ·    Brake early for the hairpin — the carousel rewards a late apex', w / 2, 562);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText('Best lap so far is shown after every lap. No network, no downloads — the whole game is in this page.', w / 2, 606);
    ctx.textAlign = 'left';
  }

  drawRace(ctx, game) {
    const { w, h } = this;
    const p = game.player;
    ctx.textAlign = 'left';

    // Top centre: lap + position.
    panel(ctx, w / 2 - 130, 12, 260, 62);
    ctx.fillStyle = '#fff';
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`LAP ${Math.min(p.lap, 3)}/3`, w / 2 - 52, 52);
    const posColor = p.position === 1 ? '#ffd21a' : '#fff';
    ctx.fillStyle = posColor;
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.fillText(`P${p.position}`, w / 2 + 78, 54);
    ctx.textAlign = 'left';

    // Top right: speed.
    panel(ctx, w - 208, 12, 196, 62);
    ctx.fillStyle = '#fff';
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${p.kmh}`, w - 96, 52);
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('km/h', w - 26, 50);
    // Speed bar under the number.
    const ratio = Math.min(1, Math.abs(p.speed) / p.def.top);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(w - 196, 62, 172, 5);
    ctx.fillStyle = ratio > 0.85 ? '#ff5a3c' : '#19c2b8';
    ctx.fillRect(w - 196, 62, 172 * ratio, 5);
    ctx.textAlign = 'left';

    // Top left: race time, last lap, best lap.
    panel(ctx, 12, 12, 252, 62);
    ctx.fillStyle = '#fff';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(`TIME  ${fmtTime(p.raceTimeMs)}`, 24, 34);
    ctx.fillStyle = p.bestLapMs != null ? '#7dff9a' : 'rgba(255,255,255,0.7)';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText(`BEST  ${fmtTime(p.bestLapMs)}`, 24, 58);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(`LAST  ${fmtTime(p.lastLapMs)}`, 142, 58);

    // Bottom left: live standings with gaps.
    const rows = [...game.cars].sort((a, b) => a.position - b.position);
    panel(ctx, 12, h - 24 - rows.length * 26 - 14, 236, rows.length * 26 + 14);
    ctx.font = '700 15px system-ui, sans-serif';
    rows.forEach((c, i) => {
      const y = h - 24 - (rows.length - 1 - i) * 26;
      ctx.fillStyle = c.color;
      ctx.fillRect(24, y - 12, 12, 12);
      ctx.fillStyle = c.isPlayer ? '#ffd21a' : '#fff';
      ctx.fillText(`${c.position}. ${c.name}${c.isPlayer ? '  (YOU)' : ''}`, 44, y);
      if (c.finished) {
        ctx.fillStyle = '#7dff9a';
        ctx.fillText('FINISH', 178, y);
      } else if (i > 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        const gap = Math.max(0, (rows[0].progress - c.progress) / 1000);
        ctx.fillText(`+${gap.toFixed(1)} km`, 178, y);
      }
    });

    // Bottom right: minimap.
    game.track.drawMinimap(ctx, w - 218, h - 158, 190, game.cars);

    // Centre flash messages (countdown, lap, finish).
    if (game.flash) {
      ctx.textAlign = 'center';
      ctx.font = '900 52px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillText(game.flash, w / 2 + 3, h / 2 - 96 + 3);
      ctx.fillStyle = game.flashColor || '#fff';
      ctx.fillText(game.flash, w / 2, h / 2 - 96);
      ctx.textAlign = 'left';
    }
    // Start lights.
    if (game.state === 'countdown') {
      const cx = w / 2, cy = h / 2 - 40;
      ctx.fillStyle = 'rgba(10,14,20,0.85)';
      ctx.beginPath(); ctx.roundRect(cx - 110, cy - 34, 220, 68, 12); ctx.fill();
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < game.lightsOn ? '#ff2e2e' : '#3a1515';
        ctx.beginPath(); ctx.arc(cx - 70 + i * 70, cy, 24, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
      }
    }
    // Off-track warning.
    if (p.offTrack && game.state === 'racing') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffb347';
      ctx.font = '800 20px system-ui, sans-serif';
      ctx.fillText('OFF TRACK — get back on the asphalt!', w / 2, h - 24);
      ctx.textAlign = 'left';
    }
    // Pause veil.
    if (game.state === 'paused') {
      ctx.fillStyle = 'rgba(8,10,16,0.6)';
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillText('PAUSED', w / 2, h / 2 - 10);
      ctx.font = '500 18px system-ui, sans-serif';
      ctx.fillText('P to resume  ·  R to restart', w / 2, h / 2 + 26);
      ctx.textAlign = 'left';
    }
  }

  drawResults(ctx, game) {
    const { w, h } = this;
    ctx.fillStyle = 'rgba(8,10,16,0.72)';
    ctx.fillRect(0, 0, w, h);
    const rows = [...game.cars].sort((a, b) => (a.finishMs ?? Infinity) - (b.finishMs ?? Infinity));
    const p = game.player;
    ctx.textAlign = 'center';
    ctx.fillStyle = p.position === 1 ? '#ffd21a' : '#fff';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillText(p.position === 1 ? 'YOU WIN!' : 'RACE COMPLETE', w / 2, 108);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText(`You finished P${p.position}  ·  Best lap ${fmtTime(p.bestLapMs)}`, w / 2, 146);

    const bw = 560, bx = w / 2 - bw / 2, by = 180;
    panel(ctx, bx, by, bw, 46 + rows.length * 40);
    ctx.font = '700 20px system-ui, sans-serif';
    rows.forEach((c, i) => {
      const y = by + 44 + i * 40;
      ctx.fillStyle = c.color;
      ctx.fillRect(bx + 22, y - 15, 14, 14);
      ctx.fillStyle = c.isPlayer ? '#ffd21a' : '#fff';
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}.  ${c.name}${c.isPlayer ? '  (YOU)' : ''}`, bx + 46, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(c.finished ? fmtTime(c.finishMs) : 'DNF', bx + bw - 130, y);
      ctx.fillStyle = c.bestLapMs != null ? '#7dff9a' : 'rgba(255,255,255,0.5)';
      ctx.fillText(fmtTime(c.bestLapMs), bx + bw - 22, y);
      ctx.textAlign = 'center';
    });
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText('TOTAL          BEST LAP', w / 2 + 180, by + 22);
    ctx.fillStyle = '#fff';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText('Press R to race again  ·  ← → to change car on the menu', w / 2, by + 46 + rows.length * 40 + 34);
    ctx.textAlign = 'left';
  }
}
