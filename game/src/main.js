// Skywright — Contraption Yard: the game itself. Wires the physics world,
// the parts, the renderer, the sounds and the input into four playable
// modes, eleven tools, and deterministic staged scenes for screenshots.
import { CONFIG, TOOLS, MODES } from './config.js';
import { PhysicsWorld, makeSegment } from './physics.js';
import {
  createPlank, createCrate, createWheel, createBall, createBalloon,
  createRocket, createPin, createRope, snapToPin, nearestPartAt,
  nearestParticleAt,
} from './parts.js';
import { SceneRenderer } from './render.js';
import { SoundBank } from './audio.js';
import { InputHandler } from './input.js';
import { makeRng } from './random.js';

const $ = (sel) => document.querySelector(sel);

export class SkywrightGame {
  constructor() {
    this.world = new PhysicsWorld();
    this.sounds = new SoundBank();
    this.renderer = new SceneRenderer($('#game-canvas'));
    this.tool = 'grab';
    this.mode = 'free';
    this.score = 0;
    this.won = false;
    this.banner = '';
    this.bannerUntil = 0;
    this.camX = 0;
    this.camY = 0;
    this.followPart = null;
    this.lastPlaced = null;
    this.drag = null;
    this.grabIndex = -1;
    this.wind = 0;
    this.gravityScale = 1;
    this.skyTimer = 0;
    this.flag = null;
    this.platform = null;
    this.shot = new URLSearchParams(location.search).get('shot');
    this.rng = makeRng(this.shot || 'play');
    this.buildDom();
    this.input = new InputHandler($('#game-canvas'), {
      press: (x, y) => this.onPress(x, y),
      move: (x, y, down) => this.onMove(x, y, down),
      release: (x, y) => this.onRelease(x, y),
      key: (k, e) => this.onKey(k, e),
    });
    this.setMode(this.shot ? this.shotMode() : 'free');
    if (this.shot) this.runStagedShot();
    else this.startLoop();
    window.__skywright = this;
    window.__shotReady = !!this.shot;
  }

  shotMode() {
    if (this.shot === 'collapse') return 'tower';
    if (this.shot === 'bridge') return 'free';
    return 'free';
  }

  buildDom() {
    const top = $('#topbar');
    top.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = 'Skywright — Contraption Yard';
    top.appendChild(title);
    this.modeButtons = {};
    for (const m of MODES) {
      const b = document.createElement('button');
      b.className = 'mode-btn';
      b.textContent = m.label;
      b.title = m.hint;
      b.addEventListener('click', () => { this.setMode(m.id); this.sounds.click(); });
      top.appendChild(b);
      this.modeButtons[m.id] = b;
    }
    const sliders = document.createElement('div');
    sliders.className = 'sliders';
    sliders.innerHTML =
      '<label>Wind <input id="wind-slider" type="range" min="-10" max="10" value="0" step="1"></label>' +
      '<label>Gravity <input id="gravity-slider" type="range" min="2" max="20" value="10" step="1"></label>';
    top.appendChild(sliders);
    const score = document.createElement('div');
    score.className = 'score';
    score.id = 'score-box';
    score.textContent = 'Score 0';
    top.appendChild(score);
    const mkBtn = (label, title, fn) => {
      const b = document.createElement('button');
      b.className = 'top-btn';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', fn);
      top.appendChild(b);
      return b;
    };
    this.playBtn = mkBtn('⏸ Pause', 'Space — pause or resume the simulation', () => this.togglePlay());
    mkBtn('↺ Reset', 'R — rebuild this mode', () => this.setMode(this.mode));
    mkBtn('✕ Clear', 'C — remove every part', () => this.clearParts());
    this.soundBtn = mkBtn('♪ Sound', 'M — mute or unmute', () => this.toggleSound());
    mkBtn('? Help', 'H — show the help card', () => this.toggleHelp());
    $('#wind-slider').addEventListener('input', (e) => {
      this.wind = Number(e.target.value) / 10;
      this.world.wind = this.wind;
      this.world.wakeAll();
    });
    $('#gravity-slider').addEventListener('input', (e) => {
      this.gravityScale = Number(e.target.value) / 10;
      this.world.gravityScale = this.gravityScale;
      this.world.wakeAll();
    });

    const bar = $('#toolbar');
    bar.innerHTML = '';
    this.toolButtons = {};
    for (const t of TOOLS) {
      const b = document.createElement('button');
      b.className = 'tool-btn';
      b.textContent = t.label;
      b.title = t.hint;
      b.addEventListener('click', () => this.selectTool(t.id));
      bar.appendChild(b);
      this.toolButtons[t.id] = b;
    }
    this.selectTool('grab');
    $('#help-close').addEventListener('click', () => this.toggleHelp(false));
    this.updateScore();
  }

  selectTool(id) {
    this.tool = id;
    for (const [tid, b] of Object.entries(this.toolButtons)) {
      b.classList.toggle('active', tid === id);
    }
    const t = TOOLS.find((x) => x.id === id);
    $('#hint').textContent = t ? `${t.label}: ${t.hint}` : '';
  }

  togglePlay() {
    this.world.playing = !this.world.playing;
    this.playBtn.textContent = this.world.playing ? '⏸ Pause' : '▶ Play';
  }

  toggleSound() {
    const muted = this.sounds.toggleMute();
    this.soundBtn.textContent = muted ? '♪ Muted' : '♪ Sound';
  }

  toggleHelp(show) {
    const el = $('#help');
    const want = show === undefined ? el.classList.contains('hidden') : show;
    el.classList.toggle('hidden', !want);
  }

  updateScore() {
    $('#score-box').textContent = `Score ${this.score}`;
  }

  addScore(n, text) {
    this.score += n;
    this.updateScore();
    if (text) this.showBanner(text);
    this.sounds.score();
  }

  showBanner(text, ms) {
    this.banner = text;
    this.bannerUntil = performance.now() + (ms || 2600);
  }

  clearParts() {
    for (const part of [...this.world.parts]) this.world.erasePart(part.id);
    this.score = 0;
    this.won = false;
    this.updateScore();
  }

  // ---- Modes -------------------------------------------------------------
  groundSegment(x1, x2, y) {
    this.world.addSegment(makeSegment(x1, y, x2, y, 'ground'));
  }

  setMode(mode) {
    this.mode = mode;
    this.world = new PhysicsWorld();
    this.world.gravityScale = this.gravityScale;
    this.world.wind = this.wind;
    // Breaks and hard hits are audible (the world calls these from the
    // solver; the sound bank throttles them so a collapse is one crack,
    // not fifty).
    this.world.onBreak = () => this.sounds.breakSound();
    this.world.onImpact = (speed) => this.sounds.impactSound(speed);
    this.score = 0;
    this.won = false;
    this.skyTimer = 0;
    this.flag = null;
    this.platform = null;
    this.followPart = null;
    this.lastPlaced = null;
    this.grabIndex = -1;
    this.drag = null;
    for (const [id, b] of Object.entries(this.modeButtons)) {
      b.classList.toggle('active', id === mode);
    }
    const gy = this.world.groundY();
    if (mode === 'gap') this.setupGap(gy);
    else if (mode === 'tower') this.setupTower(gy);
    else if (mode === 'sky') this.setupSky(gy);
    else this.setupFree(gy);
    this.updateScore();
    const m = MODES.find((x) => x.id === mode);
    $('#hint').textContent = m ? m.hint : '';
    if (!this.shot) this.showBanner(m.label, 1800);
  }

  setupFree(gy) {
    this.groundSegment(0, CONFIG.worldWidth, gy);
  }

  setupTower(gy) {
    this.groundSegment(0, CONFIG.worldWidth, gy);
    // A wooden platform on stilts; the tower stands on it, not on the dirt.
    // The platform starts at x 706 (not 700): the pendulum ball hangs at
    // x 710 with radius 22, and at 700 the ball overlapped the tower's
    // left crate corners by 3 px and shoved the whole tower sideways
    // within 600 steps. At 706 the ball clears every corner.
    // The platform is only 190 px wide for a 160 px tower: 30 px of
    // slack, not 60. A swing that shoves the tower ~20 px drops the
    // right column in a swing or two instead of shoving the whole stack
    // back and forth forever — the tower still stands square for 600
    // steps untouched, it just cannot absorb six swings.
    const pl = { x: 706, y: gy - 64, w: 190 };
    this.platform = pl;
    this.world.addSegment(makeSegment(pl.x, pl.y, pl.x + pl.w, pl.y, 'platform'));
    this.world.addSegment(makeSegment(pl.x + 14, pl.y, pl.x + 14, gy, 'platform'));
    this.world.addSegment(makeSegment(pl.x + pl.w - 14, pl.y, pl.x + pl.w - 14, gy, 'platform'));
    // Six crates, three wide and two high, settled square on the platform.
    const s = CONFIG.crateSize;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 3; col++) {
        createCrate(this.world, pl.x + 30 + col * (s + 8) + s / 2, pl.y - s / 2 - 4 - row * (s + 8));
      }
    }
    // The pendulum hangs just LEFT of the platform, clear of the tower:
    // the player grabs the ball and swings it into the crates. The arc
    // matters: the pin is at (710,60) with a 270 px rope, so the ball
    // rests at (710,330) — its edge 4 px short of the tower's left face
    // — and its swing passes through the BOTTOM row at mid-height, where
    // it can shove the row off the platform instead of clipping the top
    // row's corners and sliding the tower as a block. (Before: pin at
    // (710,100), 198 px rope, ball edge 4 px short and the arc only
    // grazed the top row, so 4–10 swings dropped 0–3 crates.)
    // The ball is bigger (r 22) and heavier (mass 30), and balls keep
    // almost all of their speed (drag 0.9998 per substep instead of
    // 0.995, which ate ~70% of the speed every second).
    const pin = createPin(this.world, 710, 60);
    const pinP = this.world.particles[pin.particleIds[0]];
    const rope = createRope(this.world, pinP.x, pinP.y, 710, 312, { attachToParts: false });
    // The pendulum rope is a fixture of the mode, not a player rope: a
    // hard pull on the ball must not snap it, or the mode loses its tool.
    for (const l of this.world.links) {
      if (l.partId === rope.id) l.breakStrain = 100;
    }
    const ball = createBall(this.world, 710, 330);
    // A wrecking ball: almost seven times a normal ball's mass and a
    // bigger radius. The swing is the same (gravity does not care), but
    // the impact shoves a crate instead of stopping dead against one its
    // own weight, and the wider ball cannot slip through a 4 px gap.
    const ballP = this.world.particles[ball.particleIds[0]];
    ballP.invMass = 1 / 40;
    ballP.radius = 24;
    const lastBead = rope.particleIds[rope.particleIds.length - 1];
    const ballIdx = ball.particleIds[0];
    // The pendulum's tether is a fixture, not a player rope: a hard pull
    // on the ball must not snap it off the rope, or the mode loses its
    // only tool. The rope beads themselves can still break.
    this.world.addLink({
      a: lastBead, b: ballIdx, rest: 18, partId: rope.id, stiffness: 0.9,
      breakStrain: 100, broken: false,
    });
    // A rigid rod from the pin straight to the ball: the bead chain is
    // light, so a heavy ball drags the beads and stretches the chain
    // like a bungee. The rod is the real pendulum — the pin is fixed,
    // so the ball takes the full correction and stays on the arc, and
    // the beads just follow along for the look.
    this.world.addLink({
      a: pin.particleIds[0], b: ballIdx,
      rest: Math.hypot(710 - pinP.x, 330 - pinP.y),
      partId: rope.id, stiffness: 1, breakStrain: 100, broken: false,
    });
  }

  setupGap(gy) {
    // Left bank, a pit, then a gentle ramp up to the right bank and the flag.
    this.groundSegment(0, 520, gy);
    this.world.addSegment(makeSegment(520, gy, 520, gy + 36, 'ground'));
    this.groundSegment(520, 720, gy + 36);
    this.world.addSegment(makeSegment(720, gy + 36, 720, gy + 36, 'ground'));
    this.world.addSegment(makeSegment(720, gy + 36, 920, gy - 24, 'ramp'));
    this.groundSegment(920, CONFIG.worldWidth, gy - 24);
    this.flag = { x: 900, y: gy - 24 - 34 };
    // A motor wheel waits on the left bank, ready to be driven right.
    createWheel(this.world, 300, gy - 24);
    createCrate(this.world, 180, gy - 24);
  }

  setupSky(gy) {
    this.groundSegment(0, CONFIG.worldWidth, gy);
    // A crate to lift, two balloons above it, and a rocket for the bold.
    createCrate(this.world, 420, gy - 24);
    createBalloon(this.world, 400, gy - 120);
    createBalloon(this.world, 445, gy - 120);
    createRocket(this.world, 620, gy - 16);
    createPin(this.world, 900, 90);
  }

  // ---- Tools -------------------------------------------------------------
  worldPoint(x, y) { return { x: x + this.camX, y: y + this.camY }; }

  onPress(x, y) {
    const w = this.worldPoint(x, y);
    this.sounds.ensure();
    if (this.tool === 'grab') {
      const idx = nearestParticleAt(this.world, w.x, w.y, 60);
      if (idx >= 0) {
        this.grabIndex = idx;
        this.world.grab = { index: idx, x: w.x, y: w.y };
        const p = this.world.particles[idx];
        this.followPart = this.world.partById(p.partId);
        this.sounds.click();
      }
      return;
    }
    if (this.tool === 'plank' || this.tool === 'rope') {
      const s = snapToPin(this.world, w.x, w.y);
      this.drag = { tool: this.tool, start: s, current: { x: w.x, y: w.y } };
      return;
    }
    if (this.tool === 'blast') {
      this.world.blast(w.x, w.y);
      this.sounds.blastSound();
      return;
    }
    if (this.tool === 'erase') {
      const part = nearestPartAt(this.world, w.x, w.y, 40);
      if (part) {
        this.world.erasePart(part.id);
        this.sounds.pop();
      }
      return;
    }
    const place = {
      crate: () => createCrate(this.world, w.x, w.y),
      wheel: () => createWheel(this.world, w.x, w.y),
      ball: () => createBall(this.world, w.x, w.y),
      balloon: () => createBalloon(this.world, w.x, w.y),
      rocket: () => createRocket(this.world, w.x, w.y),
      pin: () => createPin(this.world, w.x, w.y),
    }[this.tool];
    if (place) {
      const part = place();
      this.lastPlaced = part;
      this.followPart = part;
      this.sounds.place();
    }
  }

  onMove(x, y, down) {
    const w = this.worldPoint(x, y);
    if (this.grabIndex >= 0 && this.world.grab) {
      this.world.grab.x = w.x;
      this.world.grab.y = w.y;
    }
    if (this.drag) this.drag.current = { x: w.x, y: w.y };
  }

  onRelease(x, y) {
    const w = this.worldPoint(x, y);
    if (this.grabIndex >= 0) {
      this.grabIndex = -1;
      this.world.grab = null;
      this.sounds.thud();
      return;
    }
    if (!this.drag) return;
    const { tool, start } = this.drag;
    const end = snapToPin(this.world, w.x, w.y);
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (tool === 'plank' && len > 24) {
      const ang = Math.atan2(end.y - start.y, end.x - start.x);
      const part = createPlank(this.world, (start.x + end.x) / 2, (start.y + end.y) / 2, ang, Math.min(len, 260));
      this.lastPlaced = part;
      this.followPart = part;
      this.sounds.place();
    } else if (tool === 'rope' && len > 20) {
      const part = createRope(this.world, start.x, start.y, end.x, end.y);
      this.lastPlaced = part;
      this.followPart = part;
      this.sounds.snap();
    }
    this.drag = null;
  }

  onKey(k, e) {
    if (k === ' ') { e.preventDefault(); this.togglePlay(); }
    else if (k === 'r') this.setMode(this.mode);
    else if (k === 'c') this.clearParts();
    else if (k === 'm') this.toggleSound();
    else if (k === 'h') this.toggleHelp();
    else if (k >= '1' && k <= '9') {
      const t = TOOLS[Number(k) - 1];
      if (t) this.selectTool(t.id);
    }
    else if (k === '0') this.selectTool('blast');
    else if (k === 'e') this.selectTool('erase');
  }

  // A part moved by the Grab does not score: while the grab holds it, or
  // for 45 steps (0.75 s) after release, so a dragged crate, a wheel
  // hauled to the flag or a crate lifted over the Sky line earns nothing.
  // After that the part has moved on its own and a genuine fall counts.
  grabTainted(part) {
    if (!part) return false;
    if (this.world.grab) {
      const gp = this.world.particles[this.world.grab.index];
      if (gp && gp.partId === part.id) return true;
    }
    const last = part.lastGrabStep;
    return last !== undefined && (this.world.stepCount - last) < 45;
  }

  // True while any grab is active or within 45 steps after one ended.
  // A fall that happens in that window was caused by the grab — even a
  // neighbour shoved off by the grabbed part — so it never scores.
  grabWindowActive() {
    return !!this.world.grab ||
      (this.world.stepCount - (this.world.lastAnyGrabStep ?? -1e9)) < 45;
  }

  // ---- Scoring -----------------------------------------------------------
  checkScores() {
    if (this.mode === 'tower' && this.platform) {
      const pl = this.platform;
      let fallen = 0, total = 0;
      const spoiling = this.grabWindowActive();
      for (const part of this.world.parts) {
        if (part.kind !== 'crate') continue;
        total++;
        const c = this.world.crateCenter(part);
        // Down means off the platform: past either side, or its centre
        // below the platform top + 20. A crate lying on the ground under
        // the platform (centre y ~400) counts — the old +46 line (406)
        // missed exactly that case and a crate could fall and not score.
        // No margin on the sides: a centre past the edge is past the
        // edge — the crate is tipping off, not standing on the platform.
        const off = c.x < pl.x || c.x > pl.x + pl.w || c.y > pl.y + 20;
        if (off && !part.scored) {
          if (spoiling) part.grabSpoiled = true;
          else if (!part.grabSpoiled) {
            part.scored = true;
            this.addScore(CONFIG.crateScore, `Crate down! +${CONFIG.crateScore}`);
          }
        }
        if (part.scored) fallen++;
      }
      if (total === 6 && fallen === 6 && !this.won) {
        this.won = true;
        this.addScore(CONFIG.towerBonus, `TOWER DOWN! Bonus +${CONFIG.towerBonus}`);
        this.sounds.win();
      }
    }
    if (this.mode === 'gap' && this.flag && !this.won) {
      // Only the player's motor wheel wins: a crate, a ball or a
      // balloon drifting onto the flag is not a crossing. A fast wheel
      // can jump past the flag circle between checks, so the whole right
      // bank past the flag counts as reaching it too. The wheel must be
      // actually driving when it gets there (speed > 60 px/s): a wheel
      // hauled to the flag by the Grab and dropped there sits still and
      // never wins, even after the grab grace expires.
      for (const part of this.world.parts) {
        if (part.kind !== 'wheel' || this.grabTainted(part) || this.grabWindowActive()) continue;
        const p = this.world.particles[part.particleIds[0]];
        if (!p) continue;
        const near = Math.hypot(p.x - this.flag.x, p.y - this.flag.y) < 52;
        const past = p.x > this.flag.x - 20 && p.y < this.world.groundY() - 14;
        if ((near || past) && this.world.speedOf(p) > 60) {
          this.won = true;
          this.addScore(CONFIG.gapScore, `FLAG REACHED! +${CONFIG.gapScore}`);
          this.sounds.win();
          break;
        }
      }
    }
    if (this.mode === 'sky' && !this.won) {
      const lineY = this.world.groundY() - CONFIG.skyWinHeight;
      let lifted = false;
      if (!this.grabWindowActive()) {
        for (const part of this.world.parts) {
          if (!['crate', 'plank', 'wheel'].includes(part.kind)) continue;
          if (this.grabTainted(part)) continue;
          for (const i of part.particleIds) {
            const p = this.world.particles[i];
            if (p && p.y < lineY) { lifted = true; break; }
          }
          if (lifted) break;
        }
      }
      if (lifted) {
        this.skyTimer++;
        if (this.skyTimer >= 20) {
          this.won = true;
          this.addScore(CONFIG.skyScore, `SKY HIGH! +${CONFIG.skyScore}`);
          this.sounds.win();
        }
      } else this.skyTimer = 0;
    }
  }

  // ---- Camera ------------------------------------------------------------
  updateCamera() {
    const W = this.renderer.cssW || CONFIG.worldWidth;
    const H = this.renderer.cssH || CONFIG.worldHeight;
    let tx = 0, ty = 0;
    const target = this.followPart || this.lastPlaced;
    if (target) {
      const c = this.partCenter(target);
      if (c) { tx = c.x - W / 2; ty = c.y - H / 2; }
    } else {
      // Otherwise follow the median free particle, so the view sits where
      // the action is instead of drifting to a corner.
      const xs = [], ys = [];
      for (const p of this.world.particles) {
        if (p.fixed) continue;
        xs.push(p.x); ys.push(p.y);
      }
      if (xs.length) {
        xs.sort((a, b) => a - b);
        ys.sort((a, b) => a - b);
        const mx = xs[Math.floor(xs.length / 2)], my = ys[Math.floor(ys.length / 2)];
        tx = mx - W / 2; ty = my - H / 2;
      }
    }
    const maxX = Math.max(0, CONFIG.worldWidth - W);
    const maxY = Math.max(0, CONFIG.worldHeight - H);
    tx = Math.max(-60, Math.min(maxX + 60, tx));
    ty = Math.max(-40, Math.min(maxY + 40, ty));
    this.camX += (tx - this.camX) * 0.08;
    this.camY += (ty - this.camY) * 0.08;
  }

  partCenter(part) {
    const pts = part.particleIds.map((i) => this.world.particles[i]).filter(Boolean);
    if (!pts.length) return null;
    let x = 0, y = 0;
    for (const p of pts) { x += p.x; y += p.y; }
    return { x: x / pts.length, y: y / pts.length };
  }

  // ---- Staged screenshot scenes ------------------------------------------
  runStagedShot() {
    const rng = makeRng(`skywright-shot-${this.shot}`);
    const gy = this.world.groundY();
    this.world.playing = true;
    if (this.shot === 'build') this.stageBuild(rng, gy);
    else if (this.shot === 'collapse') this.stageCollapse(rng, gy);
    else if (this.shot === 'flight') this.stageFlight(rng, gy);
    else if (this.shot === 'bridge') this.stageBridge(rng, gy);
    const steps = { build: 26, collapse: 300, flight: 28, bridge: 150 }[this.shot] || 60;
    // The collapse shot re-pulls the pendulum halfway through, exactly
    // as a player would: one kick spends its energy in the tower (the
    // ball comes to rest against the crates), so a single swing can only
    // drop two crates. The second pull drops two more, and the shot
    // catches the debris mid-flight.
    for (let i = 0; i < steps; i++) {
      this.world.step();
      if (this.shot === 'collapse' && i === 149) {
        const ball = this.world.parts.find((p) => p.kind === 'ball');
        const bp = this.world.particles[ball.particleIds[0]];
        bp.px = bp.x + 3.75; bp.py = bp.y;
      }
    }
    this.checkScores();
    this.camX = 0;
    // The bridge's truss hangs below the deck, past the bottom of a
    // 480 px frame at camY 0: drop the camera so the whole truss shows.
    this.camY = this.shot === 'bridge' ? 35 : 0;
    this.renderFrame();
  }

  stageBuild(rng, gy) {
    // A yard mid-build: a crate stack, a leaning plank, a pendulum ball,
    // a wheel, a balloon and a rocket, all in motion.
    createCrate(this.world, 300, gy - 24);
    createCrate(this.world, 300, gy - 80);
    createCrate(this.world, 358, gy - 24);
    createPlank(this.world, 380, gy - 90, -0.5, 150);
    createPin(this.world, 640, 70);
    const rope = createRope(this.world, 640, 70, 640, 220, { attachToParts: false });
    const ball = createBall(this.world, 640, 238);
    this.world.addLink({
      a: rope.particleIds[rope.particleIds.length - 1], b: ball.particleIds[0],
      rest: 18, partId: rope.id, stiffness: 0.9, breakStrain: CONFIG.ropeBreakStrain, broken: false,
    });
    const bp = this.world.particles[ball.particleIds[0]];
    // A gentle swing, not a fling: 26 px a substep tore the rope off
    // and sent the ball across the yard, dragging the rope behind it.
    bp.px -= 2;
    createWheel(this.world, 820, gy - 22);
    createBalloon(this.world, 950, gy - 160);
    createBalloon(this.world, 1000, gy - 120);
    createRocket(this.world, 1120, gy - 16);
    createPlank(this.world, 150, gy - 60, 0.35, 140);
  }

  stageCollapse(rng, gy) {
    // The tower falls to its own pendulum: the ball gets a hard pull
    // to the left at the bottom of its arc (like a player yanking it
    // back and letting go) and comes back through the crates. No blast:
    // the shot has to show the fixed pendulum doing the job.
    const ball = this.world.parts.find((p) => p.kind === 'ball');
    const bp = this.world.particles[ball.particleIds[0]];
    // 3.75 px a substep left is ~900 px/s — a full pull to the top of
    // the arc, the hardest swing a player can give it. The swing
    // carries through both rows of crates instead of dying to air drag.
    bp.px = bp.x + 3.75;
  }

  stageFlight(rng, gy) {
    // A rocket climbs with a smoke trail while a steel ball arcs past it.
    const rocket = createRocket(this.world, 420, gy - 16);
    const ball = createBall(this.world, 700, 180);
    const bp = this.world.particles[ball.particleIds[0]];
    // A gentle lob: about 480 px/s right, 240 px/s down.
    bp.px = bp.x - 2; bp.py = bp.y + 1;
    // Balloons start low: with the stronger lift they climb fast, and
    // from gy-200 they would be off the top of the frame by step 28.
    createBalloon(this.world, 950, gy - 90);
    createBalloon(this.world, 1010, gy - 60);
    createPlank(this.world, 200, gy - 70, 0.4, 150);
    createCrate(this.world, 150, gy - 24);
    createWheel(this.world, 1150, gy - 22);
  }

  stageBridge(rng, gy) {
    // A truss bridge across a real gap in the ground, with a cart rolling
    // across the middle of the span on a thick deck.
    this.world.segments = [];
    this.groundSegment(0, 480, gy);
    this.groundSegment(820, CONFIG.worldWidth, gy);
    // The pit floor is 52 px down: the low chord (centre y deckY+20,
    // bottom edge deckY+28) clears it by 24 px, so the truss reads as a
    // rigid span, not as a beam lying on the dirt. (Before: chord at
    // deckY+34 with a 46 px pit — 4 px of daylight.)
    this.groundSegment(480, 820, gy + 52);
    // Deck: ONE thick plank across the whole gap. Two planks meeting
    // mid-span would overlap at the joint and blow the bridge apart.
    const deckY = gy;
    const d1 = createPlank(this.world, 650, deckY - 4, 0, 340);
    // Triangular truss below the deck, only 20 px deep: the low chord is
    // two halves meeting at mid-span, and each diagonal runs from an
    // abutment to that centre node, so every joint is a shared point,
    // not a near miss.
    const chordL = createPlank(this.world, 567, deckY + 20, 0, 165);
    const chordR = createPlank(this.world, 733, deckY + 20, 0, 165);
    const dg1 = createPlank(this.world, 565, deckY + 8, 0.14, 172);
    const dg2 = createPlank(this.world, 735, deckY + 8, -0.14, 172);
    // Anchor pins at both abutments.
    const pinL = createPin(this.world, 480, deckY - 10);
    const pinR = createPin(this.world, 820, deckY - 10);
    // Join the truss with links between the nearest ends of each member,
    // so the whole bridge hangs together as one rigid frame.
    const join = (pa, pb) => {
      let best = null, bestD = 1e9;
      for (const ia of pa.particleIds) {
        for (const ib of pb.particleIds) {
          const a = this.world.particles[ia], b = this.world.particles[ib];
          const d = Math.hypot(b.x - a.x, b.y - a.y);
          if (d < bestD) { bestD = d; best = [ia, ib]; }
        }
      }
      if (best && bestD < 90) {
        // Structural joints, not ropes: a sagging deck stretches them, so
        // they only break under an extreme pull.
        // A shared node has rest ~0: a pin joint, not a compressed
        // spring. (A small positive rest at zero distance would fire the
        // joint apart in a random direction on the first separation.)
        // The solver also measures node-joint strain against an
        // effective rest of 8 px, so a node only breaks after a >64 px
        // pull, not from the settling jolt.
        this.world.addLink({
          a: best[0], b: best[1], rest: bestD, partId: pa.id, stiffness: 0.85,
          breakStrain: 8, broken: false,
        });
      }
    };
    join(pinL, d1); join(d1, pinR);
    join(d1, dg1); join(d1, dg2);
    join(dg1, chordL); join(dg1, chordR);
    join(dg2, chordL); join(dg2, chordR);
    join(chordL, chordR);
    // End posts: each chord half's outer end hangs from the deck end
    // above it, or the chord swings down from the centre node.
    join(chordL, d1); join(chordR, d1);
    // Every particle of the centre node is joined to every other one:
    // four members meet at one point, and two coincident particles with
    // no link between them repel each other as circles and blow the
    // joint apart on step 0. (That is what killed dg1's joints before:
    // dg1–chordL and dg1–chordR were the only centre links missing.)
    // The diagonals also tie to their abutment pins for the same reason.
    join(dg1, dg2);
    join(pinL, dg1); join(pinR, dg2);
    // The cart: a plank resting on two motor wheels, mid-span, level.
    // The wheels touch the deck (centre deckY-32) and the plank sits
    // 4 px clear above the wheels (centre deckY-66: wheel top deckY-54,
    // plank bottom deckY-58), so the wheels roll instead of being
    // squeezed between deck and cart — before, the plank bottom and the
    // wheel top were 1 px apart and the contact solver jammed the wheel.
    // The links are slack one-way tethers (14 px of slack): they only
    // stop the cart wandering off sideways and never carry its weight —
    // a taut link would yank the cart down toward the wheels and pump
    // the whole cart off the bridge.
    const cart = createPlank(this.world, 650, deckY - 66, 0, 110);
    const w1 = createWheel(this.world, 610, deckY - 32);
    const w2 = createWheel(this.world, 690, deckY - 32);
    for (const [wheel, end] of [[w1, 0], [w2, 1]]) {
      const wp = this.world.particles[wheel.particleIds[0]];
      const ep = this.world.particles[cart.particleIds[end]];
      const rest = Math.hypot(ep.x - wp.x, ep.y - wp.y) + 14;
      this.world.addLink({
        a: wheel.particleIds[0], b: cart.particleIds[end],
        rest, partId: cart.id, stiffness: 0.5, breakStrain: 2.2, broken: false,
        oneWay: true,
      });
    }
  }

  // ---- Main loop ---------------------------------------------------------
  startLoop() {
    let last = performance.now();
    let acc = 0;
    const frame = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.world.motorDir = this.input.motorDir;
      if (this.world.playing) {
        acc += dt;
        let n = 0;
        while (acc >= CONFIG.fixedDt && n < CONFIG.maxStepsPerFrame) {
          this.world.step();
          acc -= CONFIG.fixedDt;
          n++;
        }
        if (n === CONFIG.maxStepsPerFrame) acc = 0;
        this.checkScores();
      }
      this.updateCamera();
      this.renderFrame();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  renderFrame() {
    const canvas = $('#game-canvas');
    const wrap = $('#stage');
    const w = wrap.clientWidth || CONFIG.worldWidth;
    const h = wrap.clientHeight || CONFIG.worldHeight;
    this.renderer.resize(w, h, window.devicePixelRatio || 1);
    const banner = this.banner && performance.now() < this.bannerUntil ? this.banner : '';
    this.renderer.draw(this.world, { camX: this.camX, camY: this.camY }, {
      mode: this.mode,
      flag: this.flag,
      platform: this.platform,
      banner,
      drag: this.drag ? {
        tool: this.drag.tool,
        start: { x: this.drag.start.x - this.camX, y: this.drag.start.y - this.camY },
        current: { x: this.drag.current.x - this.camX, y: this.drag.current.y - this.camY },
      } : null,
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new SkywrightGame();
});
