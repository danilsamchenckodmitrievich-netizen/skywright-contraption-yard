// Skywright — Contraption Yard: every tunable number of the game in one place.
export const CONFIG = {
  worldWidth: 1280,
  worldHeight: 480,
  groundHeight: 56,
  fixedDt: 1 / 60,
  substeps: 4,
  constraintRounds: 4,
  maxStepsPerFrame: 6,
  gravityBase: 1500,
  windAccel: 260,
  // A resting contact is dead, not bouncy: below this approach speed there is no bounce at all.
  restSpeed: 90,
  bounce: 0.22,
  groundFriction: 0.86,
  airDrag: 0.995,
  // Rolling resistance (px/s^2) opposing a supported motor wheel: with
  // motorForce 1000 the wheel tops out near 580 px/s instead of flying
  // over the pit, and it has to climb the ramp out of the pit floor.
  rollingResistance: 300,
  // Sleep: a supported part this slow for this many frames freezes until something wakes it.
  sleepSpeed: 1.4,
  sleepFrames: 45,
  wakeImpactSpeed: 50,
  // Breaking strain of a distance link: 1.0 is its rest length.
  linkBreakStrain: 1.6,
  // Ropes are strong in tension: a balloon raft yanking a crate must not
  // snap its ropes on the first tug (the whip of light beads used to
  // stretch a 22 px link past 43 px and break it at strain 1.9).
  ropeBreakStrain: 3.0,
  plankLength: 132,
  crateSize: 48,
  wheelRadius: 22,
  ballRadius: 16,
  balloonRadius: 19,
  rocketRadius: 14,
  motorForce: 1000,
  rocketThrust: 2600,
  // A balloon lifts 3400 px/s^2 against gravity 1500: one balloon carries
  // itself, and a raft of them lifts a wheel (3) or a crate (6) — the
  // Sky High construction actually works now (before: 25 balloons/crate).
  // Rope beads are nearly weightless (mass 0.08): at 0.4 a 5-bead rope
  // weighed more than the balloon pulling it, and a raft could not lift
  // its own ropes, let alone a crate.
  balloonLift: 3400,
  blastRadius: 170,
  blastPower: 2400,
  skyWinHeight: 300,
  towerBonus: 50,
  crateScore: 10,
  gapScore: 100,
  skyScore: 50,
};

// The eleven tools of the toolbar, in the order the player sees them.
export const TOOLS = [
  { id: 'grab', label: 'Grab', hint: 'Drag any part — even mid-flight' },
  { id: 'plank', label: 'Plank', hint: 'Drag to lay a wooden plank' },
  { id: 'crate', label: 'Crate', hint: 'Click to drop a wooden crate' },
  { id: 'wheel', label: 'Wheel', hint: 'Click to add a motor wheel (arrows drive it)' },
  { id: 'ball', label: 'Ball', hint: 'Click to drop a heavy steel ball' },
  { id: 'balloon', label: 'Balloon', hint: 'Click to float a lifting balloon' },
  { id: 'rocket', label: 'Rocket', hint: 'Click to place a rocket — it fires on Play' },
  { id: 'rope', label: 'Rope', hint: 'Drag to string a rope between two points' },
  { id: 'pin', label: 'Pin', hint: 'Click to hammer in a red anchor pin' },
  { id: 'blast', label: 'Blast', hint: 'Click to detonate a blast (key 0)' },
  { id: 'erase', label: 'Erase', hint: 'Click a part to remove only that part (key E)' },
];

export const MODES = [
  { id: 'free', label: 'Free Build', hint: 'Build anything. No score, pure sandbox.' },
  { id: 'tower', label: 'Tower Topple', labelShort: 'Tower', hint: 'Knock all 6 crates off the platform: +10 each, +50 bonus.' },
  { id: 'gap', label: 'Gap Crossing', labelShort: 'Gap', hint: 'Drive a motor wheel to the red flag across the pit: +100.' },
  { id: 'sky', label: 'Sky High', labelShort: 'Sky', hint: 'Lift a crate, plank or wheel 300 px up: +50. A lone ball does not count.' },
];
