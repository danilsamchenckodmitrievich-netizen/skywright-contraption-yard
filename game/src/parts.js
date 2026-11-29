// Skywright — Contraption Yard: every buildable part, made from the
// physics world's own particles and links. A part is just a named bundle of
// particles; erasing one never touches another part's particles.
import { CONFIG } from './config.js';
import { makeParticle, makeLink } from './physics.js';

function invMassOf(mass) { return mass <= 0 ? 0 : 1 / mass; }

export function createPlank(world, x, y, angle, length) {
  const len = length || CONFIG.plankLength;
  const dx = Math.cos(angle) * len / 2, dy = Math.sin(angle) * len / 2;
  const a = world.addParticle(makeParticle(x - dx, y - dy, 7, invMassOf(2), 0, 'plank'));
  const b = world.addParticle(makeParticle(x + dx, y + dy, 7, invMassOf(2), 0, 'plank'));
  const part = world.registerPart('plank', 'Plank', [a, b], { angle, length: len });
  world.particles[a].partId = part.id;
  world.particles[b].partId = part.id;
  world.addLink(makeLink(a, b, len, part.id, 0.9, CONFIG.linkBreakStrain));
  part.angle = angle;
  return part;
}

export function createCrate(world, x, y) {
  const s = CONFIG.crateSize / 2;
  const offs = [[-s, -s], [s, -s], [s, s], [-s, s]];
  // Corner particles are small structural points (radius 3): the box
  // contact in physics.js does the real work, and neighbours placed a few
  // pixels apart must not overlap and shove each other.
  const ids = offs.map(([ox, oy]) => {
    const i = world.addParticle(makeParticle(x + ox, y + oy, 3, invMassOf(1.5), 0, 'crate'));
    return i;
  });
  const part = world.registerPart('crate', 'Crate', ids, {});
  for (const i of ids) world.particles[i].partId = part.id;
  const edge = (i, j) => {
    const a = world.particles[ids[i]], b = world.particles[ids[j]];
    world.addLink(makeLink(ids[i], ids[j], Math.hypot(b.x - a.x, b.y - a.y), part.id, 1, CONFIG.linkBreakStrain));
  };
  edge(0, 1); edge(1, 2); edge(2, 3); edge(3, 0);
  edge(0, 2); edge(1, 3);
  return part;
}

export function createWheel(world, x, y) {
  const i = world.addParticle(makeParticle(x, y, CONFIG.wheelRadius, invMassOf(3), 0, 'wheel'));
  const part = world.registerPart('wheel', 'Wheel', [i], { spin: 0 });
  world.particles[i].partId = part.id;
  return part;
}

export function createBall(world, x, y) {
  const i = world.addParticle(makeParticle(x, y, CONFIG.ballRadius, invMassOf(6), 0, 'ball', 0.9998));
  const part = world.registerPart('ball', 'Ball', [i], {});
  world.particles[i].partId = part.id;
  return part;
}

export function createBalloon(world, x, y) {
  // Heavier than it looks (mass 1.5) with strong lift and heavy air
  // drag: one balloon rises at a sane speed, and a raft of them lifts a
  // wheel (3 balloons) or a crate (6) — the Sky High construction.
  const i = world.addParticle(makeParticle(x, y, CONFIG.balloonRadius, invMassOf(1.5), 0, 'balloon', 0.99));
  const part = world.registerPart('balloon', 'Balloon', [i], {});
  world.particles[i].partId = part.id;
  return part;
}

export function createRocket(world, x, y) {
  const i = world.addParticle(makeParticle(x, y, CONFIG.rocketRadius, invMassOf(2), 0, 'rocket'));
  const part = world.registerPart('rocket', 'Rocket', [i], { fuel: 6, aim: 0 });
  world.particles[i].partId = part.id;
  return part;
}

export function createPin(world, x, y) {
  const i = world.addParticle(makeParticle(x, y, 6, 0, 0, 'pin'));
  const part = world.registerPart('pin', 'Pin', [i], {});
  world.particles[i].partId = part.id;
  return part;
}

// A rope is a chain of small beads. Its ends snap to the nearest red pin
// (within 26 px) or to a part particle under the cursor (a ball, crate,
// plank end or wheel) — so a rope can lift a crate on balloons, which a
// pin-only rope could never do. Fixture ropes (the tower pendulum) pass
// { attachToParts: false }: their ends pass close to the crates and must
// not tie themselves to one.
export function createRope(world, x1, y1, x2, y2, opts) {
  const attachParts = !opts || opts.attachToParts !== false;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const beads = Math.max(2, Math.min(12, Math.round(dist / 22)));
  const ids = [];
  for (let i = 0; i <= beads; i++) {
    const t = i / beads;
    const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
    const atEnd = i === 0 || i === beads;
    // Ends attach: pin first, then any part particle under the cursor.
    // Beads keep a low drag (0.9995) so a pendulum rope does not bleed
    // the swing away through its own beads.
    const anchor = atEnd ? nearestPin(world, x, y, 26) : -1;
    const attach = atEnd && anchor < 0 && attachParts ? nearestAttachableParticle(world, x, y, 26) : -1;
    let idx;
    if (anchor >= 0) idx = anchor;
    else if (attach >= 0) idx = attach;
    else idx = world.addParticle(makeParticle(x, y, 4, invMassOf(0.15), 0, 'rope', 0.9995));
    ids.push(idx);
  }
  // A rope owns only its own beads. An end snapped to a pin borrows the
  // pin's particle for its link, but never owns it: erasing the rope must
  // never delete the pin. The full point list (pins included) is kept
  // separately for drawing.
  const owned = ids.filter((i) => world.particles[i].partId === 0);
  const part = world.registerPart('rope', 'Rope', [...new Set(owned)], {});
  part.ropePoints = [...new Set(ids)];
  for (const i of ids) {
    if (world.particles[i].partId === 0) world.particles[i].partId = part.id;
  }
  for (let i = 0; i < ids.length - 1; i++) {
    const a = world.particles[ids[i]], b = world.particles[ids[i + 1]];
    const rest = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    world.addLink(makeLink(ids[i], ids[i + 1], rest, part.id, 0.85, CONFIG.ropeBreakStrain));
  }
  return part;
}

export function nearestPin(world, x, y, maxDist) {
  let best = -1, bestD = maxDist;
  for (let i = 0; i < world.particles.length; i++) {
    const p = world.particles[i];
    if (p.kind !== 'pin') continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Nearest particle of a real part (ball, crate, plank end, wheel,
// balloon, rocket) — anything a rope end can tie to. Pins and rope beads
// are excluded: pins have their own lookup, beads would tie a rope to
// itself. Distance is measured to the part's surface, not to its
// particles: a rope aimed at a crate's body ties to its nearest corner,
// and a rope aimed at a plank's middle ties to its nearer end.
export function nearestAttachableParticle(world, x, y, maxDist) {
  let best = -1, bestD = maxDist;
  for (const part of world.parts) {
    if (part.kind === 'pin' || part.kind === 'rope') continue;
    const pts = part.particleIds.map((i) => world.particles[i]).filter(Boolean);
    if (!pts.length) continue;
    let d, idx;
    if (part.kind === 'crate' && pts.length >= 4) {
      const cx = (pts[0].x + pts[2].x) / 2, cy = (pts[0].y + pts[2].y) / 2;
      d = Math.hypot(x - cx, y - cy) - 30;
      idx = part.particleIds.reduce((bi, i) => {
        const p = world.particles[i];
        const bp = world.particles[bi];
        return Math.hypot(x - p.x, y - p.y) < Math.hypot(x - bp.x, y - bp.y) ? i : bi;
      }, part.particleIds[0]);
    } else if (part.kind === 'plank' && pts.length >= 2) {
      d = distToSegment(x, y, pts[0].x, pts[0].y, pts[1].x, pts[1].y) - 8;
      idx = Math.hypot(x - pts[0].x, y - pts[0].y) <= Math.hypot(x - pts[1].x, y - pts[1].y)
        ? part.particleIds[0] : part.particleIds[1];
    } else {
      const p = pts[0];
      d = Math.hypot(x - p.x, y - p.y) - p.radius;
      idx = part.particleIds[0];
    }
    if (d < bestD) { bestD = d; best = idx; }
  }
  return best;
}

// Planks and ropes snap their ends to a nearby pin while being dragged,
// or to a part particle when there is no pin close by.
export function snapToPin(world, x, y) {
  const pin = nearestPin(world, x, y, 26);
  if (pin >= 0) {
    const p = world.particles[pin];
    return { x: p.x, y: p.y };
  }
  const att = nearestAttachableParticle(world, x, y, 26);
  if (att >= 0) {
    const p = world.particles[att];
    return { x: p.x, y: p.y };
  }
  return { x, y };
}

// Distance from a point to a segment (a plank's spine).
export function distToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const len2 = abx * abx + aby * aby || 1;
  let t = ((px - ax) * abx + (py - ay) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

export function nearestPartAt(world, x, y, maxDist) {
  let best = null, bestD = maxDist;
  for (const part of world.parts) {
    // A plank is a segment, not two points: its middle is 130 px from
    // either end, so measure to the segment or the middle is unclickable.
    if (part.kind === 'plank' && part.particleIds.length >= 2) {
      const a = world.particles[part.particleIds[0]];
      const b = world.particles[part.particleIds[1]];
      if (a && b) {
        const d = distToSegment(x, y, a.x, a.y, b.x, b.y) - 8;
        if (d < bestD) { bestD = d; best = part; }
      }
      continue;
    }
    for (const i of part.particleIds) {
      const p = world.particles[i];
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y) - p.radius;
      if (d < bestD) { bestD = d; best = part; }
    }
  }
  return best;
}

export function nearestParticleAt(world, x, y, maxDist) {
  let best = -1, bestD = maxDist;
  for (let i = 0; i < world.particles.length; i++) {
    const p = world.particles[i];
    if (p.fixed || p.kind === 'pin') continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  // Planks again: the middle of a long plank is far from both ends, so
  // a grab in the middle finds the segment and takes the nearer end.
  for (const part of world.parts) {
    if (part.kind !== 'plank' || part.particleIds.length < 2) continue;
    const a = world.particles[part.particleIds[0]];
    const b = world.particles[part.particleIds[1]];
    if (!a || !b) continue;
    const d = distToSegment(x, y, a.x, a.y, b.x, b.y) - 8;
    if (d < bestD) {
      bestD = d;
      best = Math.hypot(x - a.x, y - a.y) <= Math.hypot(x - b.x, y - b.y)
        ? part.particleIds[0] : part.particleIds[1];
    }
  }
  return best;
}
