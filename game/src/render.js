// Skywright — Contraption Yard: all drawing is procedural canvas art.
// No images, no fonts from the network; the whole scene is painted here.
import { CONFIG } from './config.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class SceneRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  // HiDPI: the backing store is scaled by the device pixel ratio and the
  // whole canvas is painted every frame, so nothing is ever left blank.
  resize(cssW, cssH, dpr) {
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cssW = cssW;
    this.cssH = cssH;
  }

  draw(world, view, ui) {
    const ctx = this.ctx;
    const W = this.cssW, H = this.cssH;
    const camX = view.camX, camY = view.camY;
    // Sky, painted edge to edge.
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#7ec8f2');
    sky.addColorStop(0.55, '#a8dcf5');
    sky.addColorStop(1, '#e8f6ff');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    // Sun and drifting clouds.
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.arc(1120 - camX * 0.2, 52 - camY * 0.2, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const [cx, cy, s] of [[220, 70, 1], [520, 46, 0.7], [820, 90, 0.9]]) {
      const x = ((cx + world.time * 6) % (W + 200)) - 100;
      ctx.beginPath();
      ctx.ellipse(x, cy, 46 * s, 14 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 30 * s, cy + 4, 30 * s, 11 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(-camX, -camY);
    this.drawGround(ctx, world, view);
    this.drawSegments(ctx, world);
    this.drawRopes(ctx, world);
    this.drawParts(ctx, world);
    this.drawPins(ctx, world);
    this.drawFx(ctx, world);
    this.drawModeMarks(ctx, world, ui);
    ctx.restore();
    this.drawDragPreview(ctx, ui);
    this.drawBanner(ctx, ui, W);
  }

  // Ground is drawn from the world's own ground segments, so a pit or a
  // bridge gap is a real hole in the dirt, not a painted one.
  drawGround(ctx, world, view) {
    for (const s of world.segments) {
      if (s.kind !== 'ground') continue;
      if (Math.abs(s.y1 - s.y2) > 1) continue;
      const x = Math.min(s.x1, s.x2), w = Math.abs(s.x2 - s.x1);
      ctx.fillStyle = '#8a6b46';
      ctx.fillRect(x, s.y1, w, CONFIG.worldHeight - s.y1 + 40);
      ctx.fillStyle = '#5da24a';
      ctx.fillRect(x, s.y1 - 6, w, 12);
      ctx.fillStyle = '#4c8a3e';
      for (let gx = x + 8; gx < x + w; gx += 46) {
        ctx.fillRect(gx, s.y1 - 10, 4, 5);
        ctx.fillRect(gx + 20, s.y1 - 12, 3, 6);
      }
    }
  }

  drawSegments(ctx, world) {
    for (const s of world.segments) {
      if (s.kind === 'ground') continue;
      ctx.strokeStyle = s.kind === 'ramp' ? '#9c7a52' : '#7d5a38';
      ctx.lineWidth = s.kind === 'ramp' ? 14 : 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1 - 4);
      ctx.lineTo(s.x2, s.y2 - 4);
      ctx.stroke();
    }
  }

  drawRopes(ctx, world) {
    for (const part of world.parts) {
      if (part.kind !== 'rope') continue;
      const pts = (part.ropePoints || part.particleIds).map((i) => world.particles[i]).filter(Boolean);
      if (pts.length < 2) continue;
      ctx.strokeStyle = '#c9a35c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  }

  drawParts(ctx, world) {
    for (const part of world.parts) {
      const pts = part.particleIds.map((i) => world.particles[i]).filter(Boolean);
      if (!pts.length) continue;
      if (part.kind === 'plank') this.drawPlank(ctx, pts, part);
      else if (part.kind === 'crate') this.drawCrate(ctx, pts, part);
      else if (part.kind === 'wheel') this.drawWheel(ctx, pts[0], part);
      else if (part.kind === 'ball') this.drawBall(ctx, pts[0]);
      else if (part.kind === 'balloon') this.drawBalloon(ctx, pts[0]);
      else if (part.kind === 'rocket') this.drawRocket(ctx, pts[0], part, world);
      else if (part.kind === 'pin') { /* pins drawn on top */ }
    }
  }

  drawPlank(ctx, pts, part) {
    const a = pts[0], b = pts[1];
    if (!a || !b) return;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = '#b98a4e';
    roundRect(ctx, -len / 2, -8, len, 16, 4);
    ctx.fill();
    ctx.strokeStyle = '#8a6232';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(138,98,50,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-len / 2 + 8, -3); ctx.lineTo(len / 2 - 8, -3);
    ctx.moveTo(-len / 2 + 8, 3); ctx.lineTo(len / 2 - 8, 3);
    ctx.stroke();
    ctx.fillStyle = '#6e4a22';
    ctx.beginPath(); ctx.arc(-len / 2 + 10, 0, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(len / 2 - 10, 0, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawCrate(ctx, pts, part) {
    if (pts.length < 4) return;
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const ang = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
    const size = CONFIG.crateSize;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = part.sleep ? '#c79a5e' : '#d2a35f';
    ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.strokeStyle = '#8a6232';
    ctx.lineWidth = 3;
    ctx.strokeRect(-size / 2, -size / 2, size, size);
    ctx.beginPath();
    ctx.moveTo(-size / 2, -size / 2); ctx.lineTo(size / 2, size / 2);
    ctx.moveTo(size / 2, -size / 2); ctx.lineTo(-size / 2, size / 2);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#8a6232';
    ctx.fillRect(-size / 2, -size / 2, size, 7);
    ctx.fillRect(-size / 2, size / 2 - 7, size, 7);
    if (part.sleep) {
      ctx.fillStyle = 'rgba(90,120,200,0.9)';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('z z', 0, -size / 2 - 5);
    }
    ctx.restore();
  }

  drawWheel(ctx, p, part) {
    if (!p) return;
    part.spin = (part.spin || 0) + (p.x - p.px) * 0.05;
    ctx.fillStyle = '#3a3f4a';
    ctx.beginPath(); ctx.arc(p.x, p.y, CONFIG.wheelRadius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#565d6b';
    ctx.beginPath(); ctx.arc(p.x, p.y, CONFIG.wheelRadius - 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d8dee9';
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const a = part.spin + (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a) * (CONFIG.wheelRadius - 7), p.y + Math.sin(a) * (CONFIG.wheelRadius - 7));
      ctx.stroke();
    }
    ctx.fillStyle = '#e8b23a';
    ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
  }

  drawBall(ctx, p) {
    if (!p) return;
    const r = p.radius || CONFIG.ballRadius;
    const g = ctx.createRadialGradient(p.x - 5, p.y - 6, 2, p.x, p.y, r);
    g.addColorStop(0, '#9aa7b8');
    g.addColorStop(1, '#4a5568');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#2d3748';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawBalloon(ctx, p) {
    if (!p) return;
    ctx.strokeStyle = '#8a6232';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(p.x, p.y + CONFIG.balloonRadius - 2); ctx.lineTo(p.x, p.y + CONFIG.balloonRadius + 12); ctx.stroke();
    const g = ctx.createRadialGradient(p.x - 6, p.y - 8, 3, p.x, p.y, CONFIG.balloonRadius);
    g.addColorStop(0, '#ff8fa3');
    g.addColorStop(1, '#e63956');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, CONFIG.balloonRadius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(p.x - 6, p.y - 8, 5, 3, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c22f47';
    ctx.beginPath(); ctx.moveTo(p.x - 4, p.y + CONFIG.balloonRadius - 1); ctx.lineTo(p.x + 4, p.y + CONFIG.balloonRadius - 1); ctx.lineTo(p.x, p.y + CONFIG.balloonRadius + 7); ctx.closePath(); ctx.fill();
  }

  drawRocket(ctx, p, part, world) {
    if (!p) return;
    const burning = world.playing && part.fuel > 0;
    if (burning) {
      ctx.fillStyle = 'rgba(255,170,40,0.9)';
      ctx.beginPath();
      ctx.moveTo(p.x - 8, p.y + 12);
      ctx.lineTo(p.x, p.y + 26 + Math.random() * 14);
      ctx.lineTo(p.x + 8, p.y + 12);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#e8eef4';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 10, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5a6b7d';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e63956';
    ctx.beginPath(); ctx.arc(p.x, p.y - 12, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b6cb0';
    ctx.beginPath(); ctx.arc(p.x, p.y + 2, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e63956';
    ctx.beginPath(); ctx.moveTo(p.x - 10, p.y + 6); ctx.lineTo(p.x - 18, p.y + 16); ctx.lineTo(p.x - 8, p.y + 12); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(p.x + 10, p.y + 6); ctx.lineTo(p.x + 18, p.y + 16); ctx.lineTo(p.x + 8, p.y + 12); ctx.closePath(); ctx.fill();
  }

  drawPins(ctx, world) {
    for (const part of world.parts) {
      if (part.kind !== 'pin') continue;
      const p = world.particles[part.particleIds[0]];
      if (!p) continue;
      ctx.fillStyle = '#d21f2c';
      ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff5b66';
      ctx.beginPath(); ctx.arc(p.x - 2, p.y - 2, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7d0d16';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.stroke();
    }
  }

  drawFx(ctx, world) {
    for (const f of world.fx) {
      const a = Math.max(0, f.life / f.maxLife);
      if (f.kind === 'spark') {
        ctx.fillStyle = `rgba(255,${Math.floor(140 + 100 * a)},40,${a})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.size * a + 0.5, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(220,220,220,${a * 0.55})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.size * (1.6 - a * 0.6), 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  drawModeMarks(ctx, world, ui) {
    const gy = world.groundY();
    if (ui.mode === 'gap' && ui.flag) {
      const { x, y } = ui.flag;
      ctx.strokeStyle = '#7d0d16';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y + 34); ctx.lineTo(x, y - 26); ctx.stroke();
      ctx.fillStyle = '#d21f2c';
      ctx.beginPath(); ctx.moveTo(x, y - 26); ctx.lineTo(x + 26, y - 16); ctx.lineTo(x, y - 6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(210,31,44,0.5)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(x, y, 46, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (ui.mode === 'sky') {
      const lineY = gy - CONFIG.skyWinHeight;
      ctx.strokeStyle = 'rgba(43,108,176,0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
      ctx.beginPath(); ctx.moveTo(60, lineY); ctx.lineTo(CONFIG.worldWidth - 60, lineY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#2b6cb0';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('SKY LINE — lift a crate, plank or wheel above this line (+50)', 70, lineY - 8);
    }
    if (ui.mode === 'tower' && ui.platform) {
      const pl = ui.platform;
      ctx.fillStyle = '#7d5a38';
      ctx.fillRect(pl.x, pl.y, pl.w, 12);
      ctx.fillStyle = '#9c7a52';
      ctx.fillRect(pl.x, pl.y, pl.w, 4);
    }
  }

  drawDragPreview(ctx, ui) {
    if (!ui.drag || !ui.drag.start) return;
    const { start, current, tool } = ui.drag;
    ctx.save();
    ctx.strokeStyle = 'rgba(43,108,176,0.9)';
    ctx.fillStyle = 'rgba(43,108,176,0.15)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    if (tool === 'plank') {
      const ang = Math.atan2(current.y - start.y, current.x - start.x);
      const len = Math.hypot(current.x - start.x, current.y - start.y);
      ctx.translate((start.x + current.x) / 2, (start.y + current.y) / 2);
      ctx.rotate(ang);
      ctx.fillRect(-len / 2, -8, len, 16);
      ctx.strokeRect(-len / 2, -8, len, 16);
    } else if (tool === 'rope') {
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(current.x, current.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // The banner lives in the sky, above the playfield, so it never covers a part.
  drawBanner(ctx, ui, W) {
    if (!ui.banner) return;
    ctx.save();
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(ui.banner).width;
    ctx.fillStyle = 'rgba(20,40,20,0.82)';
    roundRect(ctx, W / 2 - tw / 2 - 16, 8, tw + 32, 34, 8);
    ctx.fill();
    ctx.fillStyle = '#ffe66d';
    ctx.fillText(ui.banner, W / 2, 32);
    ctx.restore();
  }
}
