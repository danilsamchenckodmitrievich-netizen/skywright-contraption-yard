// Skywright — Contraption Yard: the physics world, written from scratch.
// Verlet point masses, breakable distance links, static segments, circle
// contacts against segments, circles and crate boxes (OBB), all solved
// together over several rounds inside 4 substeps per step. Resting contacts
// are inelastic; slow supported crates fall asleep until woken.
import { CONFIG } from './config.js';

export function makeParticle(x, y, radius, invMass, partId, kind, drag) {
  return {
    x, y, px: x, py: y, radius, invMass, partId, kind,
    // Per-particle air drag (fraction of velocity kept per substep).
    // The default 0.995 eats ~70% of speed per second — fine for a
    // falling crate, fatal for a pendulum: balls and rope beads keep
    // 0.9998/0.9995 so a swing survives several seconds.
    drag: drag === undefined ? CONFIG.airDrag : drag,
    supported: false, sleep: false, fixed: invMass === 0,
  };
}

export function makeLink(a, b, rest, partId, stiffness, breakStrain) {
  return { a, b, rest, partId, stiffness, breakStrain, broken: false };
}

export function makeSegment(x1, y1, x2, y2, kind) {
  return { x1, y1, x2, y2, kind: kind || 'ground' };
}

export class PhysicsWorld {
  constructor() {
    this.particles = [];
    this.links = [];
    this.segments = [];
    this.parts = [];
    this.fx = [];
    this.gravityScale = 1;
    this.wind = 0;
    this.playing = true;
    this.time = 0;
    this.stepCount = 0;
    this.nextPartId = 1;
    this.motorDir = 0;
    this.grab = null;
    this.lastAnyGrabStep = -1e9;
    this.onBreak = null;
    this.onImpact = null;
  }

  groundY() { return CONFIG.worldHeight - CONFIG.groundHeight; }

  addParticle(p) { this.particles.push(p); return this.particles.length - 1; }
  addLink(l) { this.links.push(l); return this.links.length - 1; }
  addSegment(s) { this.segments.push(s); return this.segments.length - 1; }

  registerPart(kind, label, particleIds, extra) {
    const part = Object.assign({
      id: this.nextPartId++, kind, label, particleIds: particleIds.slice(),
      sleep: false, sleepTimer: 0, scored: false, angle: 0,
    }, extra || {});
    this.parts.push(part);
    return part;
  }

  partById(id) { return this.parts.find((p) => p.id === id); }

  wakePart(id) {
    const part = this.partById(id);
    if (!part) return;
    part.sleep = false;
    part.sleepTimer = 0;
    for (const i of part.particleIds) {
      const p = this.particles[i];
      if (p) p.sleep = false;
    }
  }

  wakeAll() { for (const part of this.parts) this.wakePart(part.id); }

  // Remove exactly one part: only particles that belong to it alone leave
  // the world, and only its own links. A pin a rope hangs from survives.
  erasePart(id) {
    const part = this.partById(id);
    if (!part) return false;
    const owned = new Set(part.particleIds);
    // A particle stays when another part's link still touches it.
    const shared = new Set();
    for (const l of this.links) {
      if (l.partId === id || l.broken) continue;
      if (owned.has(l.a)) shared.add(l.a);
      if (owned.has(l.b)) shared.add(l.b);
    }
    const doomed = new Set([...owned].filter((i) => !shared.has(i)));
    const indexMap = new Map();
    this.particles = this.particles.filter((p, i) => {
      if (doomed.has(i)) return false;
      indexMap.set(i, indexMap.size);
      return true;
    });
    // Remap every surviving link and part to the compacted particle list.
    this.links = this.links.filter((l) => {
      if (l.partId === id) return false;
      if (doomed.has(l.a) || doomed.has(l.b)) return false;
      l.a = indexMap.get(l.a);
      l.b = indexMap.get(l.b);
      return true;
    });
    for (const other of this.parts) {
      other.particleIds = other.particleIds
        .filter((i) => !doomed.has(i))
        .map((i) => indexMap.get(i));
      // Rope drawing points live in a second list (ropePoints): remap
      // them through the same indexMap, or a rope drawn after an erase
      // points at the wrong particles and renders shortened/shifted.
      if (other.ropePoints) {
        other.ropePoints = other.ropePoints
          .filter((i) => !doomed.has(i))
          .map((i) => indexMap.get(i));
      }
    }
    this.parts = this.parts.filter((p) => p.id !== id);
    return true;
  }

  speedOf(p) {
    const dx = p.x - p.px, dy = p.y - p.py;
    return Math.hypot(dx, dy) * 60;
  }

  // One fixed step of 1/60 s, split into substeps.
  step() {
    const h = CONFIG.fixedDt / CONFIG.substeps;
    for (let s = 0; s < CONFIG.substeps; s++) this.substep(h);
    this.updateSleep();
    this.stepCount++;
    this.time += CONFIG.fixedDt;
    // Fade blast sparks and smoke.
    this.fx = this.fx.filter((f) => (f.life -= CONFIG.fixedDt) > 0);
  }

  substep(h) {
    const g = CONFIG.gravityBase * this.gravityScale;
    const windA = this.wind * CONFIG.windAccel;
    for (const p of this.particles) {
      if (p.fixed || p.sleep) continue;
      let ax = windA;
      let ay = g;
      if (p.kind === 'balloon') ay -= CONFIG.balloonLift;
      // The motor is CONFIG.motorForce, not a hardcoded number: 1000
      // px/s^2 with rolling resistance below tops the wheel out near
      // 580 px/s, so the pit and the ramp are felt instead of jumped.
      if (p.kind === 'wheel' && this.motorDir !== 0) ax += this.motorDir * CONFIG.motorForce;
      if (p.kind === 'rocket') {
        const part = this.partById(p.partId);
        if (part && this.playing && part.fuel > 0) {
          part.fuel -= h;
          ay -= CONFIG.rocketThrust;
          ax += (part.aim || 0) * 300;
          if (Math.random() < 0.5) {
            this.fx.push({
              kind: 'smoke', x: p.x + (Math.random() - 0.5) * 10, y: p.y + 16,
              vx: (Math.random() - 0.5) * 30, vy: 60 + Math.random() * 40,
              life: 0.7, maxLife: 0.7, size: 5 + Math.random() * 5,
            });
          }
        }
      }
      let vx = (p.x - p.px) * (p.drag === undefined ? CONFIG.airDrag : p.drag);
      let vy = (p.y - p.py) * (p.drag === undefined ? CONFIG.airDrag : p.drag);
      // Rolling resistance: a supported wheel loses a fixed deceleration
      // opposing its horizontal motion (capped so it never reverses the
      // wheel — the motor can always start it from rest).
      if (p.kind === 'wheel' && p.supported) {
        const rr = CONFIG.rollingResistance * h * h;
        if (vx > 0) vx = Math.max(0, vx - rr);
        else if (vx < 0) vx = Math.min(0, vx + rr);
      }
      p.px = p.x; p.py = p.y;
      p.x += vx + ax * h * h;
      p.y += vy + ay * h * h;
      p.supported = false;
    }
    for (let round = 0; round < CONFIG.constraintRounds; round++) {
      this.solveLinks();
      this.solveCollisions();
    }
    this.solveLinks();
    this.solveCollisions();
    // The grab runs AFTER the constraint rounds, so the world's own
    // constraints win when they must: a pendulum ball stops at the end
    // of its rope instead of stretching the rope and storing a
    // slingshot, and a grabbed crate still follows the mouse, just with
    // a little lag. It can drag any part, even mid-flight, and wakes
    // the part it belongs to.
    if (this.grab) {
      const gp = this.particles[this.grab.index];
      if (gp && !gp.fixed) {
        // Capped per substep: a hard yank would outrun the constraint
        // solver (a rope's relaxation wave crosses only a few links per
        // substep) and stretch the rope instead of sliding along it.
        // 4 px a substep is still ~1000 px/s for a free part.
        let dx = (this.grab.x - gp.x) * 0.15;
        let dy = (this.grab.y - gp.y) * 0.15;
        const d = Math.hypot(dx, dy);
        if (d > 4) { dx = (dx / d) * 4; dy = (dy / d) * 4; }
        gp.x += dx;
        gp.y += dy;
        gp.px = gp.x;
        gp.py = gp.y;
        if (gp.partId) {
          this.wakePart(gp.partId);
          // The grab leaves a fingerprint: a part moved by the grab does
          // not score until it has moved on its own for a while (the
          // game checks this in checkScores). Grab-cheat proofing.
          // lastAnyGrabStep is global: a crate shoved off by a grabbed
          // crate is spoiled too, not just the crate in the hand.
          this.lastAnyGrabStep = this.stepCount;
          const gpPart = this.partById(gp.partId);
          if (gpPart) gpPart.lastGrabStep = this.stepCount;
        }
      }
    }
  }

  solveLinks() {
    for (const l of this.links) {
      if (l.broken) continue;
      const a = this.particles[l.a], b = this.particles[l.b];
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.0001;
      // A joint with a near-zero rest (two members sharing one node)
      // must not "break" when the node separates by a pixel: strain
      // explodes at tiny rests, so the strain is measured against an
      // effective rest of at least 8 px, and breaking also needs a real
      // stretch. A truss node only breaks after a >64 px pull, not from
      // the few-px jolt of coincident joint particles settling.
      const effRest = Math.max(l.rest, 8);
      const strain = effRest > 0.001 ? dist / effRest : 1;
      if (strain > l.breakStrain && dist - l.rest > 8) {
        l.broken = true;
        if (this.onBreak) this.onBreak(l);
        continue;
      }
      // A one-way tether only pulls when stretched past its rest length:
      // it keeps a part from wandering off but never carries its weight,
      // so a cart resting on its wheels is held up by the contact, not
      // yanked down by the tether.
      if (l.oneWay && dist <= l.rest) continue;
      const diff = (dist - l.rest) / dist;
      const wa = a.sleep || a.fixed ? 0 : a.invMass;
      const wb = b.sleep || b.fixed ? 0 : b.invMass;
      const sum = wa + wb;
      if (sum === 0) continue;
      const k = l.stiffness;
      const cx = dx * diff * k, cy = dy * diff * k;
      a.x += cx * (wa / sum);
      a.y += cy * (wa / sum);
      b.x -= cx * (wb / sum);
      b.y -= cy * (wb / sum);
    }
    this.links = this.links.filter((l) => !l.broken);
  }

  pushParticleOut(p, nx, ny, depth, otherSpeed, frictionScale) {
    const w = p.sleep || p.fixed ? 0 : p.invMass;
    if (w === 0) return;
    const vx = p.x - p.px, vy = p.y - p.py;
    p.x += nx * depth;
    p.y += ny * depth;
    // Set the post-push normal velocity explicitly. A slow touch gets no
    // bounce at all, a fast one a small one — and a push that only moves
    // the position (a particle squeezed between two surfaces) must never
    // inject velocity equal to the push depth, or the contacts ping-pong
    // the particle faster every round.
    const vn = vx * nx + vy * ny;
    const rest = vn < 0 && -vn * 60 > CONFIG.restSpeed ? CONFIG.bounce : 0;
    const postVn = vn < 0 ? -rest * vn : vn;
    const dvn = vn - postVn;
    // A hard hit is audible: the game wires onImpact to the thud sound.
    if (this.onImpact && vn < 0 && -vn * 60 > 250) this.onImpact(-vn * 60);
    p.px = p.x - (vx - nx * dvn) * 0.999;
    p.py = p.y - (vy - ny * dvn) * 0.999;
    // Tangential friction on a resting contact: rub off a little slide.
    // Kept small — it runs once per contact per round, so 0.05 would eat
    // 88% of a shoved crate's speed in a single step and nothing could
    // ever slide off a platform. The rate comes from
    // CONFIG.groundFriction (0.86): (1 - 0.86) / 14 = 0.01 per contact.
    // Wheels roll instead of sliding, so they rub at 0.2x: at full rub a
    // motor wheel carrying a cart plank crawled at ~20 px/s, because the
    // deck contact and the plank contact each rubbed it every round.
    // Rolling resistance (CONFIG.rollingResistance) is what caps a
    // wheel's speed, not contact rub. (Crates keep full rub: at 0.5x the
    // tower slid apart on its own within 600 untouched steps.)
    const tx = -ny, ty = nx;
    const tvx = (p.x - p.px) * tx, tvy = (p.y - p.py) * ty;
    const rub = ((1 - CONFIG.groundFriction) / 14) * (p.kind === 'wheel' ? 0.2 : 1) * (frictionScale === undefined ? 1 : frictionScale);
    p.px += tx * tvx * rub;
    p.py += ty * tvy * rub;
    if (ny < -0.5) p.supported = true;
    if (otherSpeed > CONFIG.wakeImpactSpeed && p.partId) this.wakePart(p.partId);
  }

  // Circle against one segment: work out the push, but do not apply it.
  // The push-out is side-aware: it uses the particle's previous position
  // to know which side it came from, so a particle that starts exactly on
  // the line, or crosses it by a hair in one substep, is pushed back out
  // the side it came from — never shoved through to the other side.
  // Returns { nx, ny, depth, t, teleport } or null when there is no hit.
  segmentContact(p, s, extraRadius) {
    const abx = s.x2 - s.x1, aby = s.y2 - s.y1;
    const len2 = abx * abx + aby * aby || 1;
    let t = ((p.x - s.x1) * abx + (p.y - s.y1) * aby) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = s.x1 + abx * t, cy = s.y1 + aby * t;
    const rr = p.radius + (extraRadius || 0);
    let dx = p.x - cx, dy = p.y - cy;
    const d = Math.hypot(dx, dy);
    if (d >= rr) return null;
    // The segment's play side: for a segment drawn left-to-right (ground,
    // platform, ramp) this is the upper side the game is played on.
    const segLen = Math.hypot(abx, aby) || 1;
    const snx = aby / segLen, sny = -abx / segLen;
    let nx, ny, depth;
    let teleport = false;
    if (d < 0.001) {
      // Dead centre on the line: fall back to where it was a step ago, or
      // to the segment's play side when it has no history yet (spawn).
      const pvx = p.px - cx, pvy = p.py - cy;
      const pd = Math.hypot(pvx, pvy);
      if (pd > 0.001) { nx = pvx / pd; ny = pvy / pd; }
      else { nx = snx; ny = sny; }
      depth = rr;
      teleport = true;
    } else {
      nx = dx / d; ny = dy / d;
      depth = rr - d;
      // Crossed the line since the last position? Push back out the side
      // it came from, all the way across.
      const pvx = p.px - cx, pvy = p.py - cy;
      const pd = Math.hypot(pvx, pvy);
      if (pd > 0.001 && (pvx * nx + pvy * ny) < 0) {
        nx = pvx / pd; ny = pvy / pd;
        depth = rr + d;
        teleport = true;
      } else if (pd <= 0.05 && (nx * snx + ny * sny) < 0) {
        // No history at all (spawned exactly on the line) and the offset
        // points away from the play side: flip to the play side.
        nx = snx; ny = sny;
        depth = rr + d;
        teleport = true;
      }
    }
    return { nx, ny, depth, t, teleport };
  }

  // Apply a segment contact to one particle (a static segment, which has
  // nothing to push back). A teleport across the line must not inject
  // velocity: the position moves by `depth`, so the previous position
  // moves with it and the particle keeps exactly the velocity it had.
  applyContact(p, c, speed, frictionScale) {
    if (c.teleport) {
      const vx0 = p.x - p.px, vy0 = p.y - p.py;
      this.pushParticleOut(p, c.nx, c.ny, c.depth, speed, frictionScale);
      p.px = p.x - vx0;
      p.py = p.y - vy0;
    } else {
      this.pushParticleOut(p, c.nx, c.ny, c.depth, speed, frictionScale);
    }
  }

  // Apply a segment contact two-sided: the particle is pushed out and the
  // segment's endpoints share the reaction by bilinear weights, so a cart
  // resting on its wheels is held up by them instead of sinking through.
  // Without the reaction the plank only ever pushes down and the cart
  // falls through the wheels onto the deck.
  applyPlankContact(p, a, b, c, speed) {
    const wp = p.sleep || p.fixed ? 0 : p.invMass;
    const wa = a.sleep || a.fixed ? 0 : a.invMass;
    const wb = b.sleep || b.fixed ? 0 : b.invMass;
    // Effective inverse mass of the segment at the contact point.
    const wseg = (1 - c.t) * (1 - c.t) * wa + c.t * c.t * wb;
    const sum = wp + wseg;
    if (sum === 0) return;
    const pShare = wp / sum;
    const aShare = ((1 - c.t) * wa) / sum;
    const bShare = (c.t * wb) / sum;
    if (c.teleport) {
      const vx0 = p.x - p.px, vy0 = p.y - p.py;
      const ax0 = a.x - a.px, ay0 = a.y - a.py;
      const bx0 = b.x - b.px, by0 = b.y - b.py;
      this.pushParticleOut(p, c.nx, c.ny, c.depth * pShare, speed);
      this.pushParticleOut(a, -c.nx, -c.ny, c.depth * aShare, speed);
      this.pushParticleOut(b, -c.nx, -c.ny, c.depth * bShare, speed);
      p.px = p.x - vx0; p.py = p.y - vy0;
      a.px = a.x - ax0; a.py = a.y - ay0;
      b.px = b.x - bx0; b.py = b.y - by0;
    } else {
      this.pushParticleOut(p, c.nx, c.ny, c.depth * pShare, speed);
      this.pushParticleOut(a, -c.nx, -c.ny, c.depth * aShare, speed);
      this.pushParticleOut(b, -c.nx, -c.ny, c.depth * bShare, speed);
    }
  }

  // Pairs of particles joined by a link, for the joint rule below.
  linkedPairs() {
    const pairs = new Set();
    for (const l of this.links) {
      if (l.broken) continue;
      const a = Math.min(l.a, l.b), b = Math.max(l.a, l.b);
      pairs.add(a * 100000 + b);
    }
    return pairs;
  }

  solveCollisions() {
    const ps = this.particles;
    const linked = this.linkedPairs();
    // Circles against static segments.
    for (const p of ps) {
      if (p.fixed) continue;
      for (const s of this.segments) {
        const c = this.segmentContact(p, s, 0);
        // The tower platform is slicker than the dirt (0.25x friction):
        // a crate kicked at 400 px/s slides ~130 px on it instead of
        // ~30, so a pendulum can actually shove a lone crate off the
        // platform. Crate-on-crate friction is untouched, so the tower
        // still stands square for 600 steps untouched.
        if (c) this.applyContact(p, c, this.speedOf(p), s.kind === 'platform' ? 0.25 : 1);
      }
    }
    // Circles against planks, which are live segments: a wheel can roll
    // along a plank and a crate can rest on one.
    for (const part of this.parts) {
      if (part.kind !== 'plank') continue;
      const a = this.particles[part.particleIds[0]];
      const b = this.particles[part.particleIds[1]];
      if (!a || !b) continue;
      const plankIds = new Set(part.particleIds);
      for (let pi = 0; pi < ps.length; pi++) {
        const p = ps[pi];
        if (plankIds.has(pi) || p.fixed) continue;
        // A joint, not a hit: a particle linked to this plank's endpoint
        // and sitting right at it (a truss node, a pinned plank end) does
        // not collide with the plank — the link holds the joint together.
        // A wheel linked 33 px away from the endpoint still collides.
        let jointed = false;
        for (const ei of part.particleIds) {
          const lo = Math.min(ei, pi), hi = Math.max(ei, pi);
          if (!linked.has(lo * 100000 + hi)) continue;
          const e = ps[ei];
          if (e && Math.hypot(p.x - e.x, p.y - e.y) < 12) { jointed = true; break; }
        }
        if (jointed) continue;
        const c = this.segmentContact(p, { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, 7);
        if (c) {
          // Wake BEFORE the push: a sleeping plank has zero weight in
          // the contact solver, so an unwoken plank is an immovable wall
          // and a motor wheel spins against it forever. Any real touch
          // — a driven wheel, or anything moving faster than a crawl —
          // wakes the plank first, so the push can move it.
          const sp = this.speedOf(p);
          if ((p.kind === 'wheel' && this.motorDir !== 0) || sp > 5) this.wakePart(part.id);
          this.applyPlankContact(p, a, b, c, sp);
        }
      }
    }
    // Circles against each other. Crate corners never collide with each
    // other this way: two stacked crates' corners overlap by construction,
    // and the repulsion would wedge them apart sideways. The crate-box
    // contact below handles every crate-against-crate touch instead.
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (a.fixed) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        if (b.fixed) continue;
        if (a.kind === 'crate' && b.kind === 'crate') continue;
        // A joint, not a hit: two particles joined by a link (a truss
        // node, a rope tied to a pin) sit on top of each other by design.
        // As circles they would overlap by up to both radii and shove
        // the joint apart faster than the link can hold it.
        if (linked.has(i * 100000 + j)) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const rr = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d;
        const overlap = rr - d;
        // Wake before resolving: a sleeping part has zero weight, so
        // resolving first would treat it as a wall. Any touch faster
        // than a crawl wakes both sides (resting neighbours move ~0, so
        // a settled stack never wakes itself).
        const speed = Math.max(this.speedOf(a), this.speedOf(b));
        if (speed > 5) {
          if (a.partId) this.wakePart(a.partId);
          if (b.partId) this.wakePart(b.partId);
        }
        const wa = a.sleep ? 0 : a.invMass, wb = b.sleep ? 0 : b.invMass;
        const sum = wa + wb;
        if (sum === 0) continue;
        a.x -= nx * overlap * (wa / sum);
        a.y -= ny * overlap * (wa / sum);
        b.x += nx * overlap * (wb / sum);
        b.y += ny * overlap * (wb / sum);
      }
    }
    // Circles against crates, treated as oriented boxes: the normal of the
    // nearest face, with bilinear corner weights, works from both sides, and
    // a fast ball whose centre lands inside is thrown out along the
    // shortest face instead of tunnelling through.
    for (const part of this.parts) {
      if (part.kind !== 'crate') continue;
      const corners = part.particleIds.map((i) => this.particles[i]).filter(Boolean);
      if (corners.length < 4) continue;
      const cx = (corners[0].x + corners[2].x) / 2;
      const cy = (corners[0].y + corners[2].y) / 2;
      const ex = corners[1].x - corners[0].x, ey = corners[1].y - corners[0].y;
      const fx = corners[3].x - corners[0].x, fy = corners[3].y - corners[0].y;
      const hw = Math.hypot(ex, ey) / 2, hh = Math.hypot(fx, fy) / 2;
      if (hw < 1 || hh < 1) continue;
      const ux = ex / (hw * 2), uy = ey / (hw * 2);
      const vx2 = fx / (hh * 2), vy2 = fy / (hh * 2);
      const crateIds = new Set(part.particleIds);
      for (let pi = 0; pi < ps.length; pi++) {
        const p = ps[pi];
        if (crateIds.has(pi) || p.fixed) continue;
        const dx = p.x - cx, dy = p.y - cy;
        const lx = dx * ux + dy * uy;
        const ly = dx * vx2 + dy * vy2;
        const qx = Math.max(-hw, Math.min(hw, lx));
        const qy = Math.max(-hh, Math.min(hh, ly));
        const inside = Math.abs(lx) < hw && Math.abs(ly) < hh;
        let nx, ny, depth;
        if (inside) {
          const penX = hw - Math.abs(lx), penY = hh - Math.abs(ly);
          if (penX < penY) {
            const s = lx >= 0 ? 1 : -1;
            nx = ux * s; ny = uy * s; depth = penX + p.radius;
          } else {
            const s = ly >= 0 ? 1 : -1;
            nx = vx2 * s; ny = vy2 * s; depth = penY + p.radius;
          }
        } else {
          // Face contact first: while the particle is within its own
          // radius of a face's span, the contact normal is that face's
          // normal, even a pixel past the edge. Only past that flat zone
          // does the corner itself take over. Without the flat zone, a
          // 1 px sideways drift tilts the normal and wedges a resting
          // stack apart, corner by corner.
          const dTop = -hh - ly, dBottom = ly - hh;
          const dLeft = -hw - lx, dRight = lx - hw;
          let faceNx = 0, faceNy = 0, faceDepth = -1;
          if (dTop >= 0 && Math.abs(lx) <= hw + p.radius) { faceNx = -vx2; faceNy = -vy2; faceDepth = p.radius - dTop; }
          else if (dBottom >= 0 && Math.abs(lx) <= hw + p.radius) { faceNx = vx2; faceNy = vy2; faceDepth = p.radius - dBottom; }
          else if (dLeft >= 0 && Math.abs(ly) <= hh + p.radius) { faceNx = -ux; faceNy = -uy; faceDepth = p.radius - dLeft; }
          else if (dRight >= 0 && Math.abs(ly) <= hh + p.radius) { faceNx = ux; faceNy = uy; faceDepth = p.radius - dRight; }
          if (faceDepth >= 0) {
            nx = faceNx; ny = faceNy; depth = faceDepth;
          } else {
            const ddx = lx - qx, ddy = ly - qy;
            const d = Math.hypot(ddx, ddy);
            if (d >= p.radius || d === 0) continue;
            const inv = 1 / d;
            nx = (ux * ddx + vx2 * ddy) * inv;
            ny = (uy * ddx + vy2 * ddy) * inv;
            depth = p.radius - d;
          }
        }
        const speed = this.speedOf(p);
        // Wake first: a sleeping crate's corners ignore pushes, so a
        // swung ball would stop dead against a crate it never moves.
        // Any touch faster than a crawl wakes it (a settled stack
        // touches at ~0, so it never wakes itself).
        if (speed > 5) this.wakePart(part.id);
        // Two-sided: the particle is pushed out and the crate's corners
        // share the reaction by bilinear weights, so a swung ball shoves
        // the crate instead of stopping against it. A one-sided push
        // plus a small kick cannot topple a tower.
        const wp = p.sleep || p.fixed ? 0 : p.invMass;
        const u = (qx + hw) / (2 * hw), v = (qy + hh) / (2 * hh);
        const wts = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
        let wc = 0;
        for (let ci = 0; ci < 4; ci++) {
          const c = corners[ci];
          if (!c.sleep && !c.fixed) wc += wts[ci] * wts[ci] * c.invMass;
        }
        const sum = wp + wc;
        if (sum > 0) {
          // The ball's incoming normal velocity, before the push zeroes
          // it: a positional shove alone cannot topple a tower, the
          // crate has to leave with a share of the impact speed.
          const bvx = p.x - p.px, bvy = p.y - p.py;
          const vn0 = bvx * nx + bvy * ny;
          this.pushParticleOut(p, nx, ny, depth * (wp / sum), speed);
          const mBall = wp > 0 ? 1 / wp : 0;
          const mCrate = wc > 0 ? 1 / wc : 0;
          const vShare = mBall + mCrate > 0 ? mBall / (mBall + mCrate) : 0;
          const vHit = vn0 < 0 ? -vn0 * vShare : 0;
          for (let ci = 0; ci < 4; ci++) {
            const c = corners[ci];
            if (c.sleep || c.fixed) continue;
            const share = (wts[ci] * c.invMass) / sum;
            this.pushParticleOut(c, -nx, -ny, depth * share, speed);
            // The crate leaves with its share of the impact speed, along
            // the push direction. A resting touch (vn0 ~ 0) adds nothing.
            if (vHit > 0) {
              c.px += nx * vHit;
              c.py += ny * vHit;
            }
          }
        }
      }
    }
    // Keep everything inside the world walls.
    for (const p of ps) {
      if (p.fixed) continue;
      if (p.x < p.radius) { p.x = p.radius; }
      if (p.x > CONFIG.worldWidth - p.radius) { p.x = CONFIG.worldWidth - p.radius; }
      if (p.y < p.radius) { p.y = p.radius; }
      if (p.y > CONFIG.worldHeight - p.radius) {
        p.y = CONFIG.worldHeight - p.radius;
        p.supported = true;
      }
    }
  }

  updateSleep() {
    for (const part of this.parts) {
      if (part.kind !== 'crate' && part.kind !== 'plank') continue;
      const pts = part.particleIds.map((i) => this.particles[i]).filter(Boolean);
      if (!pts.length) continue;
      let maxSpeed = 0, anySupported = false;
      for (const p of pts) {
        maxSpeed = Math.max(maxSpeed, this.speedOf(p));
        if (p.supported) anySupported = true;
      }
      if (maxSpeed < CONFIG.sleepSpeed && anySupported) {
        part.sleepTimer++;
        if (part.sleepTimer >= CONFIG.sleepFrames && !part.sleep) {
          part.sleep = true;
          for (const p of pts) { p.sleep = true; p.px = p.x; p.py = p.y; }
        }
      } else {
        part.sleepTimer = 0;
      }
    }
  }

  // Radial blast: a sharp impulse plus sparks. Wakes everything nearby.
  blast(x, y) {
    for (const p of this.particles) {
      if (p.fixed || p.sleep === undefined) continue;
      const dx = p.x - x, dy = p.y - y;
      const d = Math.hypot(dx, dy);
      if (d > CONFIG.blastRadius || d < 1) continue;
      const fall = 1 - d / CONFIG.blastRadius;
      // A real velocity kick: up to blastPower px/s at the centre, fading
      // to zero at the edge. In Verlet terms the kick is v/240 per substep.
      const f = (CONFIG.blastPower * fall) / 240;
      const nx = dx / d, ny = dy / d;
      p.px -= nx * f;
      p.py -= ny * f;
      if (p.partId) this.wakePart(p.partId);
      p.sleep = false;
    }
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 320;
      this.fx.push({
        kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.5 + Math.random() * 0.4, maxLife: 0.9, size: 2 + Math.random() * 3,
      });
    }
    for (const f of this.fx) {
      if (f.kind === 'spark' || f.kind === 'smoke') {
        f.x += (f.vx || 0) * CONFIG.fixedDt;
        f.y += (f.vy || 0) * CONFIG.fixedDt;
      }
    }
  }

  crateCenter(part) {
    const pts = part.particleIds.map((i) => this.particles[i]).filter(Boolean);
    if (!pts.length) return { x: 0, y: 0 };
    let x = 0, y = 0;
    for (const p of pts) { x += p.x; y += p.y; }
    return { x: x / pts.length, y: y / pts.length };
  }

  crateAngle(part) {
    const a = this.particles[part.particleIds[0]];
    const b = this.particles[part.particleIds[1]];
    if (!a || !b) return 0;
    return Math.atan2(b.y - a.y, b.x - a.x);
  }
}
