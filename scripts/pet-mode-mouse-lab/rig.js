// Body: bends the traced production silhouette with springs. Knows nothing about the mouse.
// Local space is cat points: nose to the right, feet on y = 0, up is negative.
import { merge } from "./merge.js";
export const FUR = "#e8e5da";
export const INK = "#171916";
export const ACCENT = "#a9d66d";
const RAD = Math.PI / 180;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

/** Critically tunable spring; stays stable at any frame rate by sub-stepping. */
export class Spring {
  constructor(hz, damping, value = 0) { this.w = hz * Math.PI * 2; this.z = damping; this.x = value; this.v = 0; this.to = value; }
  step(dt) {
    for (let left = dt; left > 0; left -= 0.004) {
      const h = Math.min(0.004, left);
      this.v += (this.w * this.w * (this.to - this.x) - 2 * this.z * this.w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  snap(value) { this.x = this.to = value; this.v = 0; }
}

// The three face marks fit a sphere: eyes sit 23 degrees either side of the mouth,
// and the drawn three-quarter face is that sphere turned 34 degrees.
// Lid shapes: how closed, then the height of the lid ends and of its middle.
const LIDS = { open: [0, 0, 0], happy: [1, .8, -2.4], sleepy: [1, -.3, 1.9], cross: [1, 0, 0] };
const FACE_YAW = 34.4, EYE_SPREAD = 23.1;
const FACE_SPAN = Math.sin((FACE_YAW + EYE_SPREAD) * RAD) - Math.sin((FACE_YAW - EYE_SPREAD) * RAD);
export const FRONT = -FACE_YAW;

// The source drawings disagree on how big the cat is: measured by eye spacing, the run is 10%
// larger than standing and the sit 10% smaller. Everything is brought to the standing size.
const MATCH = { idle: 1, paw: 1, run: 15.05 / 16.55, sit: 15.05 / 13.53, held: 15.05 / 15.95 };
/** Feet below the origin: the scruffed pose hangs from the hand, the others stand on y = 0. */
export const HANG = 57;
const BODY_CENTRE = -38;

/** The head runs from the nape, over the ears, to the chin. Only the neck on either side may bend. */
const headWeight = (i, chin = 8) => i > 120 ? smooth(158, 177, i) : 1 - smooth(chin, chin + 10, i);
/** Ears, brow and nose: drawn the same way in every pose, unlike the chin, which a raised paw can cover. */
const isSkull = (i) => i >= 180 || i <= 1;

/** Rotation and shift, never scale, that best lays the standing head over another pose's head. */
function headFit(from, to) {
  const pairs = [];
  for (let i = 0; i < from.p.length / 2; i++) if (isSkull(i)) pairs.push([from.p[i * 2], from.p[i * 2 + 1], to.p[i * 2], to.p[i * 2 + 1]]);
  const mean = [0, 1, 2, 3].map((k) => pairs.reduce((s, q) => s + q[k], 0) / pairs.length);
  let sin = 0, cos = 0;
  for (const [x, y, u, v] of pairs) { const [a, b, c, d] = [x - mean[0], y - mean[1], u - mean[2], v - mean[3]]; sin += a * d - b * c; cos += a * c + b * d; }
  const a = Math.atan2(sin, cos), n = Math.sin(a), o = Math.cos(a);
  return (x, y) => [mean[2] + (x - mean[0]) * o - (y - mean[1]) * n, mean[3] + (x - mean[0]) * n + (y - mean[1]) * o];
}

/** Every pose wears the standing cat's head, so the face cannot change shape between drawings. */
function wearHead(pose, idle) {
  const fit = headFit(idle, pose), n = pose.p.length / 2, at = (i) => fit(idle.p[i * 2], idle.p[i * 2 + 1]);
  const gap = (i) => { const [x, y] = at(i); return Math.hypot(pose.p[i * 2] - x, pose.p[i * 2 + 1] - y); };
  // Borrow the skull, and its cheeks only while they lie on this drawing: a raised paw stays as drawn.
  let nape = 180, chin = 1;
  while (nape > 166 && gap(nape - 1) < 3) nape--;
  while (chin < 8 && gap(chin + 1) < 3) chin++;
  for (let i = 0; i < n; i++) {
    pose.w.head[i] = headWeight(i, chin);
    // The skull itself is always borrowed whole; the blend happens below it, on the cheek and the nape.
    const w = i >= 180 ? 1 : i > 120 ? smooth(Math.min(nape, 176) - 6, 180, i) : 1 - smooth(0, Math.max(chin + 1, 7), i); if (!w) continue;
    const q = at(i);
    pose.p[i * 2] = mix(pose.p[i * 2], q[0], w); pose.p[i * 2 + 1] = mix(pose.p[i * 2 + 1], q[1], w);
  }
  pose.seam = [nape, chin];
  for (const i of [0, 2, 4, 6, 10, 12]) [pose.f[i], pose.f[i + 1]] = fit(idle.f[i], idle.f[i + 1]);
  pose.w.earBack = idle.w.earBack; pose.w.earFront = idle.w.earFront;
  return pose;
}

function prepare(raw, kind, match) {
  const k = match ? MATCH[kind] : 1;
  const p = Float32Array.from(raw.p, (v) => v * k), f = raw.f.map((v) => v * k), n = p.length / 2;
  const mouth = { x: f[2], y: f[3] };
  const neck = { x: mouth.x - 22.8, y: mouth.y + 4.5 };
  const w = { head: new Float32Array(n), earBack: new Float32Array(n), earFront: new Float32Array(n), tail: new Float32Array(n) };
  const tail = kind === "sit" ? { x: -25 * k, y: -8 * k, dx: -1, dy: -.1, len: 24 * k } : { x: -32, y: -50, dx: -.5, dy: -.87, len: 27 };
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], y = p[i * 2 + 1];
    // The scruffed drawing hangs as one piece, so its head is not bent separately.
    if (kind !== "held" || match) w.head[i] = match ? headWeight(i) : smooth(-9, 13, (x - neck.x) * .66 - (y - neck.y) * .75);
    const ear = smooth(mouth.y - 19, mouth.y - 31, y) * (w.head[i] > .5 ? 1 : 0);
    if (x < mouth.x - 14.5) w.earBack[i] = ear; else w.earFront[i] = ear;
    if (kind === "idle" || kind === "sit") w.tail[i] = clamp(((x - tail.x) * tail.dx + (y - tail.y) * tail.dy) / tail.len) * (x < tail.x + 6 ? 1 : 0);
  }
  const ears = [w.earBack, w.earFront].map((weight) => {
    let left = 1e9, right = -1e9;
    for (let i = 0; i < n; i++) if (weight[i] > .15) { left = Math.min(left, p[i * 2]); right = Math.max(right, p[i * 2]); }
    return right > left ? { x: (left + right) / 2, y: mouth.y - 19 } : { x: mouth.x, y: mouth.y - 19 };
  });
  // Everything that has a position, in one list, so blending and re-anchoring treat it alike.
  const marks = Float32Array.from([...f, neck.x, neck.y, tail.x, tail.y, ears[0].x, ears[0].y, ears[1].x, ears[1].y]);
  return { p, f: marks, w, neck, tail, kind, base: kind === "held" ? HANG : 0 };
}

// Turning: the outline is cut into the parts an animal really has, and each part turns in depth.
// Together they cover exactly the drawn silhouette, so a turn can start from any pose.
const LEGS = [{ from: 10, to: 38, side: 1, front: true }, { from: 38, to: 57, side: -1, front: true }, { from: 57, to: 77, side: 1 }, { from: 77, to: 101, side: -1 }];
const TAIL = { from: 104, to: 146 };
const HEAD_TOP = 204, HEAD_FROM = 166, CHEEK = 26, STANCE = 7.7, GIRTH = 14.2;
/** Seen from the front the head is its own right half, mirrored: [left index, right index]. */
const MIRROR = [[173, 237], [177, 234], [181, 230], [184, 226], [187, 222], [190, 219], [193, 216], [196, 213], [199, 210], [202, 207], [204, 204]];

/** Outline indices of the head, then points across the neck that swell into the far cheek; and the front view of each. */
function turningHead(idle) {
  const n = idle.p.length / 2, centre = idle.p[HEAD_TOP * 2] - 1;
  const right = (k) => { const i = Math.floor(k), t = k - i, a = (i % n) * 2, b = ((i + 1) % n) * 2; return [mix(idle.p[a], idle.p[b], t) - centre, mix(idle.p[a + 1], idle.p[b + 1], t)]; };
  const list = [];
  for (let k = HEAD_TOP; k <= n + 9; k++) list.push({ i: k % n, at: right(k) });
  for (let c = 1; c < CHEEK; c++) { const [x, y] = right(mix(n + 9, 237, c / CHEEK)); list.push({ i: -1, at: [-x, y] }); }
  for (let i = 173; i < HEAD_TOP; i++) {
    const m = MIRROR.findIndex(([left]) => left > i), [a, u] = MIRROR[m - 1], [b, v] = MIRROR[m], [x, y] = right(mix(u, v, (i - a) / (b - a)));
    list.push({ i, at: [-x, y] });
  }
  return { list, top: idle.p[HEAD_TOP * 2 + 1] };
}

export async function loadShapes(url, match = true) {
  const raw = await (await fetch(url)).json();
  const idle = prepare(raw.idle, "idle", match), pose = (r, kind) => { const p = prepare(r, kind, match); return match ? wearHead(p, idle) : p; };
  const sit = pose(raw.sit, "sit");
  return {
    idle, sit, head: turningHead(idle), held: pose(raw.held, "held"),
    paw: raw.paw.map((r) => pose(r, "paw")), run: raw.run.map((r) => pose(r, "run")),
  };
}

export class Rig {
  constructor(shapes) {
    this.shapes = shapes;
    this.pose = shapes.idle;
    this.n = shapes.idle.p.length / 2;
    this.p = Float32Array.from(shapes.idle.p);
    this.f = Float32Array.from(shapes.idle.f);
    this.w = Object.fromEntries(Object.entries(shapes.idle.w).map(([k, v]) => [k, Float32Array.from(v)]));
    this.out = new Float32Array(this.n * 2);
    this.seen = { f: this.f.slice() };
    this.parts = null;
    // Fast parts lead, heavy parts follow: eyes, ears, head, then body and tail.
    this.s = {
      eyeX: new Spring(6, .9), eyeY: new Spring(6, .9),
      yaw: new Spring(2.3, .82), pitch: new Spring(2.3, .8), tilt: new Spring(1.9, .8),
      headX: new Spring(2.6, .75), headY: new Spring(2.6, .75),
      earBack: new Spring(4.6, .5), earFront: new Spring(5.2, .5),
      tail: new Spring(1.5, .45), curl: new Spring(1.1, .4),
      crouch: new Spring(3.4, .8), arch: new Spring(2.4, .7), lean: new Spring(2.2, .6),
      squash: new Spring(3.6, .32), press: new Spring(5, .8), legs: new Spring(2.1, .22),
      spin: new Spring(3, .8), wide: new Spring(5, .7), offX: new Spring(3.4, .9), offY: new Spring(3.4, .9),
    };
    this.eyes = "open";
    this.lid = { shut: 0, edge: 0, bend: 0 };
    this.lidTime = .05;
    this.blink = 0;
    this.handX = 0;
    this.wiggle = 0;
    this.purr = 0;
    this.facing = 1;
    this.heading = 1;
    this.turn = 1;
    // Which way the head and the body point: 0 is right, half a turn is left. The head leads.
    this.aimTurn = new Spring(3.6, 1); this.headTurn = new Spring(5.2, 1); this.bodyTurn = new Spring(3.1, 1);
    this.next = null;
    this.between = 0;
    this.base = 0;
    this.pivot = BODY_CENTRE;
    this.hop = 0;
    this.t = 0;
    this.morph = 0.045;
    this.headK = 1;
    this.side = this.headSide = 1;
  }

  /** Aim at a pose, or at a point between two frames of a cycle. */
  setPose(pose, morph = .045, next = null, between = 0) { this.pose = pose; this.morph = morph; this.next = next; this.between = between; }

  /** Turn toward the viewer and round to the other side. */
  face(direction) {
    if (direction === this.heading) return;
    this.heading = direction;
    this.aimTurn.to = direction > 0 ? 0 : Math.PI;
    this.turn = 0;
    this.blink = Math.max(this.blink, 1.35);
  }

  stepTurn(dt) {
    if (this.turn === 1) return;
    const { aimTurn, headTurn, bodyTurn, s } = this, before = Math.cos(headTurn.x);
    headTurn.to = aimTurn.step(dt); headTurn.step(dt); bodyTurn.to = headTurn.x; bodyTurn.step(dt);
    const goal = aimTurn.to;
    if (Math.abs(goal - bodyTurn.x) < .012 && Math.abs(bodyTurn.v) < .3) { aimTurn.snap(goal); headTurn.snap(goal); bodyTurn.snap(goal); }
    // Past the front, the ear that was behind is the one in front.
    if (before * Math.cos(headTurn.x) < 0) for (const key of ["x", "v", "to"]) [s.earBack[key], s.earFront[key]] = [s.earFront[key], s.earBack[key]];
    // Left and right are relabelled while the body looks the same from both sides, so nothing on screen changes.
    if (this.facing * Math.cos(bodyTurn.x) < 0) {
      this.facing = -this.facing;
      for (const key of ["eyeX", "headX", "tilt", "lean", "legs"]) { s[key].x *= -1; s[key].v *= -1; }
    }
    this.side = Math.abs(Math.cos(bodyTurn.x)); this.headSide = this.facing * Math.cos(headTurn.x);
    const done = 1 - Math.abs(goal - bodyTurn.x) / Math.PI;
    this.turn = bodyTurn.x === goal ? 1 : Math.min(.999, Math.max(0, done));
  }

  /** Move the origin between the feet and the hand without moving a single drawn point. */
  anchor(held) {
    const dy = held ? HANG - this.base : -this.base;
    for (let i = 1; i < this.p.length; i += 2) this.p[i] += dy;
    for (let i = 1; i < this.f.length; i += 2) this.f[i] += dy;
    this.base += dy;
    this.pivot = held ? 0 : BODY_CENTRE;
  }

  /** Local point to world, matching apply(). */
  world(lx, ly, x, y, scale) {
    const a = this.s.spin.x * RAD, c = Math.cos(a), n = Math.sin(a);
    const u = lx * this.facing, v = ly - this.pivot;
    return [x + this.s.offX.x + (u * c - v * n) * scale, y + this.s.offY.x + (u * n + v * c + this.pivot - this.hop) * scale];
  }

  step(dt) {
    this.t += dt;
    for (const spring of Object.values(this.s)) spring.step(dt);
    const k = 1 - Math.exp(-dt / this.morph), { pose, between } = this, next = this.next ?? pose;
    const ease = (from, a, b) => { for (let i = 0; i < from.length; i++) from[i] += (a[i] + (b[i] - a[i]) * between - from[i]) * k; };
    ease(this.p, pose.p, next.p); ease(this.f, pose.f, next.f);
    for (const key in this.w) ease(this.w[key], pose.w[key], next.w[key]);
    this.base += (pose.base - this.base) * k;
    this.headK += ((pose.kind === "held" ? 0 : 1) - this.headK) * k;
    this.stepTurn(dt);
    this.hop = 0;
    this.blink = Math.max(0, this.blink - dt / .17);
    const [shut, edge, bend] = LIDS[this.eyes], e = 1 - Math.exp(-dt / this.lidTime);
    this.lid.shut += (shut - this.lid.shut) * e; this.lid.edge += (edge - this.lid.edge) * e; this.lid.bend += (bend - this.lid.bend) * e;
    this.deform();
  }

  headPoint(x, y) {
    const { s } = this, { f } = this.seen, px = f[6] + 5, py = f[7] - 2;
    const h = this.headK, a = (s.tilt.x + s.pitch.x * (s.pitch.x > 0 ? 6 : 9) * this.headSide) * h * RAD, c = Math.cos(a), n = Math.sin(a);
    const purr = this.purr * Math.sin(this.t * 150) * .22;
    return [px + (x - px) * c - (y - py) * n + s.headX.x * h + purr, py + (x - px) * n + (y - py) * c + s.headY.x * h];
  }

  /** Middle of the skull, from the side drawing and as it stands now. */
  get skull() { const { f } = this; return f[2] - (f[4] - f[0]) / FACE_SPAN * Math.sin(FACE_YAW * RAD); }
  get headX() { return this.skull * mix(this.side, this.headSide, .35); }

  /** Neck, tail root and ears as they stand now. */
  look() {
    const f = this.seen.f; f.set(this.f);
    if (this.turn === 1) return;
    f[6] *= this.side; f[8] *= this.side;
    const t = 1 - Math.abs(this.headSide), sign = Math.sign(this.headSide) || 1;
    f[10] = this.headX + sign * mix(this.f[10] - this.skull, -13, t); f[12] = this.headX + sign * mix(this.f[12] - this.skull, 13, t);
  }

  /** The body turned in depth, part by part. Same colour, so overlapping parts read as one animal. */
  turned() {
    const { p, n, side: s, base } = this, parts = [], at = (i) => [p[(i % n) * 2], p[(i % n) * 2 + 1]], across = Math.sqrt(1 - s * s);
    const add = (points) => { parts.push(points); };

    // Sitting, the drawn head outline runs on into the chest, so while turning the head part draws back to the chin.
    const sitting = this.pose.kind === "sit";
    // Barrel: as long as the drawing from the side, as wide as the chest from the front.
    const ring = []; for (let i = 97; i <= 178; i++) if (i < TAIL.from + 1 || i > TAIL.to - 1) ring.push(i);
    for (let i = n + (sitting ? 6 : 9); i <= n + 14; i++) ring.push(i);
    ring.push(n + 38); for (let i = 55; i <= 60; i++) ring.push(i); ring.push(77);
    let left = 1e9, right = -1e9, top = 1e9, low = -1e9;
    for (const i of ring) { const [x, y] = at(i); left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); low = Math.max(low, y); }
    const cx = (left + right) / 2, cy = (top + low) / 2, long = (right - left) / 2, tall = (low - top) / 2, m = (Math.hypot(long * s, GIRTH * across) - GIRTH) / (long - GIRTH);
    add(ring.map((i) => {
      const [x, y] = at(i), a = Math.atan2((y - cy) / tall, (x - cx) / long), c = Math.cos(a), o = Math.sin(a), k = (Math.abs(c) ** 3 + Math.abs(o) ** 3) ** (-1 / 3);
      const wide = sitting ? GIRTH + 5.5 * smooth(-.2, .8, o * k) : GIRTH * mix(.8, 1, smooth(-.8, .3, o * k));
      return [cx * s + (x - cx) * m + c * k * wide * (1 - m), mix(cy + o * k * tall, y, m), i % n];
    }));

    // Legs keep their thickness. Each pair swings round the middle of the body, and steps as it goes.
    const leading = this.heading === this.facing ? 1 : -1, stepping = this.pose.kind === "idle" ? 1 : 0;
    for (const pair of [[LEGS[0], LEGS[1]], [LEGS[2], LEGS[3]]]) {
      const root = pair.map((leg) => (at(leg.front && leg.side > 0 ? 24 : leg.from)[0] + at(leg.side < 0 && !leg.front ? 93 : leg.to)[0]) / 2), mid = (root[0] + root[1]) / 2;
      pair.forEach((leg, j) => {
        const up = Math.min(at(leg.from)[1], at(leg.to)[1]), count = leg.to - leg.from; let foot = -1e9;
        for (let i = leg.from; i <= leg.to; i++) foot = Math.max(foot, at(i)[1]);
        const x0 = mid * mix(s, s * s, .45 * across) + mix(leg.side * STANCE, root[j] - mid, s), first = leg.side * leading > 0 === !!leg.front, u = this.turn;
        const lift = stepping * 4.5 * Math.sin(clamp((u - (first ? .04 : .42)) / .5) * Math.PI) ** 2, raise = leg.front || !stepping ? 0 : 5 * across;
        const line = [];
        for (let i = leg.from; i <= leg.to; i++) {
          const [x, y] = at(i), a = (i - leg.from) / count * Math.PI, c = Math.cos(a), o = Math.sin(a);
          // A plain round-footed leg, seen from the front.
          const fx = Math.sign(c) * Math.abs(c) ** .5 * (leg.front ? 5.5 : 4.8), h = Math.max(6, foot - up), fy = foot - h + h * o ** .42;
          const ly = mix(fy, y, s), down = clamp((ly - up) / Math.max(1, foot - up)), slim = mix(.45, 1, smooth(0, .55, down));
          line.push([x0 + mix(fx * slim, x - root[j], s), ly - (lift + raise) * down, i]);
        }
        const a = line[0], b = line.at(-1);
        const y = Math.min(a[1], b[1]) - 5; add([...line, [mix(b[0], a[0], .35), y, -1], [mix(a[0], b[0], .35), y, -1]]);
      });
    }

    // Tail: its length foreshortens, its thickness does not.
    const bx = this.f[8], half = (TAIL.to - TAIL.from) / 2, spine = [];
    for (let k = 0; k <= half; k++) { const a = at(TAIL.from + k), b = at(TAIL.to - k); spine.push([(a[0] + b[0]) / 2 * s, mix((a[1] + b[1]) / 2, this.f[9], .42 * across), (a[0] - b[0]) / 2, (a[1] - b[1]) / 2]); }
    const turn = smooth(0, .35, 1 - s), rim = (k, sign) => {
      const q = spine[k], a = spine[Math.max(0, k - 3)], b = spine[Math.min(half, k + 3)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, w = Math.hypot(q[2], q[3]);
      return [q[0] + sign * mix(q[2], dy / d * w, turn), q[1] + sign * mix(q[3], -dx / d * w, turn), sign > 0 ? TAIL.from + k : TAIL.to - k];
    };
    const tail = []; for (let k = 0; k <= half; k++) tail.push(rim(k, 1)); for (let k = half - 1; k >= 0; k--) tail.push(rim(k, -1));
    tail.push([bx * s + 6 * s, tail.at(-1)[1] + 3, -1]); add(tail);

    // Head: the drawn head turns to its own front and on to its mirror image, ahead of the body.
    const { list, top: crown } = this.shapes.head, t = 1 - Math.abs(this.headSide), sign = Math.sign(this.headSide) || 1, hx = this.headX, drop = p[HEAD_TOP * 2 + 1] - crown;
    const skull = list.map(({ i, at: front }) => {
      const [x, y] = i < 0 ? [0, 0] : at(i), round = i < 0 ? 1 : i > 120 && i < HEAD_TOP ? mix(1 - smooth(173, 181, i), 1, t) : t;
      return [hx + sign * mix(x - this.skull, front[0], round), mix(y, front[1] + drop, round), i, 1];
    });
    if (sitting) {
      const k = skull.findIndex((q) => q[2] === 4), a = skull[k], b = skull[k + 6], pull = smooth(0, .75, across);
      for (let j = 1; j < 6; j++) { const q = skull[k + j]; q[0] = mix(q[0], mix(a[0], b[0], j / 6), pull); q[1] = mix(q[1], mix(a[1], b[1], j / 6), pull); }
    }
    add(skull);
    return parts;
  }

  /** Body bends. The head rides on the neck: it moves with the bend but is never bent, squashed or stretched. */
  settle(x, y) {
    const { s, base } = this, q = s.squash.x, up = clamp((base - y) / 34), front = mix(.5, smooth(-42, 42, x), this.side);
    if (this.headK < 1) { const d = clamp((y + 4) / 44); x += s.legs.x * d * d * (1 - this.headK); }
    y += s.crouch.x * mix(4, 13, front) * up;
    x += this.wiggle * this.side * (1 - front) * up + s.lean.x * (base - y) * .01;
    return [x * (1 + q * .55), (y - base) * (1 - q) * (1 + Math.sin(this.t * 1.75) * .006) + base];
  }

  onNeck(x, y) {
    const { f } = this.seen, h = this.headPoint(x, y), n = this.settle(f[6], f[7]);
    return [h[0] + n[0] - f[6], h[1] + n[1] - f[7]];
  }

  deform() {
    const { out, p, w } = this;
    this.look();
    this.parts = this.turn === 1 ? null : this.turned().map((part) => {
      const line = new Float32Array(part.length * 2);
      part.forEach(([x, y, i, rigid], k) => {
        const q = this.bend(x, y, rigid ?? (i < 0 ? 0 : w.head[i]), i < 0 ? 0 : w.earBack[i], i < 0 ? 0 : w.earFront[i], i < 0 ? 0 : w.tail[i]);
        line[k * 2] = q[0]; line[k * 2 + 1] = q[1];
        if (i >= 0) { out[i * 2] = q[0]; out[i * 2 + 1] = q[1]; }
      });
      return line;
    });
    if (this.parts) this.parts = merge(this.parts, smooth(0, .4, Math.sqrt(1 - this.side ** 2)), this.pose.kind === "sit" ? 8 : 2.5, this.base);
    if (!this.parts) for (let i = 0; i < this.n; i++) { const q = this.bend(p[i * 2], p[i * 2 + 1], w.head[i], w.earBack[i], w.earFront[i], w.tail[i]); out[i * 2] = q[0]; out[i * 2 + 1] = q[1]; }
  }

  /** Where one point of the outline ends up once every spring has had its say. */
  bend(x, y, head, earBack, earFront, tail) {
    const { s, base, side } = this, { f } = this.seen, top = smooth(-34, -50, y - base) * (1 - head) * side;
    if (tail > 0) {
      const a = (s.tail.x * tail + s.curl.x * tail * tail) * side * RAD, c = Math.cos(a), n = Math.sin(a), dx = x - f[8], dy = y - f[9];
      x = f[8] + dx * c - dy * n; y = f[9] + dx * n + dy * c;
    }
    y -= s.arch.x * 6 * Math.exp(-(((x + 8) / 19) ** 2)) * top;
    y += s.press.x * 3.2 * Math.exp(-(((x - this.handX) / 9) ** 2)) * top;
    // Ears keep their drawn shape: they only lean a few degrees on their own base.
    for (let e = 0; e < 2; e++) {
      const k = e ? earFront : earBack;
      if (k <= 0) continue;
      const lift = clamp(e ? s.earFront.x : s.earBack.x, -1.3, 1.3), bx = f[10 + e * 2], by = f[11 + e * 2], sign = this.headSide < 0 ? -1 : 1;
      const a = lift * (e ? -7 : 7) * sign * k * RAD, c = Math.cos(a), n = Math.sin(a), ex = x - bx, ey = y - by;
      x = bx + ex * c - ey * n; y = by + ex * n + ey * c;
    }
    const q = this.settle(x, y);
    if (head > 0) { const h = this.onNeck(x, y); q[0] = mix(q[0], h[0], head); q[1] = mix(q[1], h[1], head); }
    return q;
  }

  /** Face marks after the head turn, in local points. */
  marks() {
    const { s, f, headSide } = this, [ex, ey, , my, fx, fy] = f;
    const R = (fx - ex) / FACE_SPAN, yaw = (FACE_YAW + s.yaw.x) * headSide, sign = headSide < 0 ? -1 : 1, level = clamp((1 - Math.abs(yaw) / FACE_YAW) * 1.6);
    const eyeY = (ey + fy) / 2, cx = this.headX, far = 1 - Math.abs(headSide), limit = fx - this.skull;
    const place = (deg, y, eye) => {
      const a = (yaw + deg) * RAD, lift = s.pitch.x * 3;
      // Keep both eyes inside the cheeks: a dot cut by the outline reads as a scratch, not an eye.
      const x = cx + sign * clamp(sign * (R * Math.sin(a) + (eye ? s.eyeX.x : s.eyeX.x * .35)), mix(limit - 34, -20, far), limit + .4 - 1.3 * this.lid.shut);
      const c = this.onNeck(x, y + lift + (eye ? s.eyeY.x : s.eyeY.x * .35));
      return { x: c[0], y: c[1], k: Math.max(.86, Math.max(.05, Math.cos(a)) ** .26) };
    };
    const [back, front] = sign > 0 ? [ey, fy] : [fy, ey];
    return [place(-EYE_SPREAD, mix(back, eyeY, level), true), place(0, my, false), place(EYE_SPREAD, mix(front, eyeY, level), true)];
  }

  /** World transform: the feet, or the scruff while held, sit at x, y. */
  apply(ctx, x, y, scale) {
    ctx.translate(x + this.s.offX.x, y + this.s.offY.x - this.hop * scale);
    ctx.scale(scale, scale);
    ctx.translate(0, this.pivot); ctx.rotate(this.s.spin.x * RAD); ctx.translate(0, -this.pivot);
    ctx.scale(this.facing, 1);
  }

  trace(ctx) {
    ctx.beginPath();
    for (const line of this.parts ?? [this.out]) {
      const n = line.length / 2;
      ctx.moveTo((line[0] + line[n * 2 - 2]) / 2, (line[1] + line[n * 2 - 1]) / 2);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; ctx.quadraticCurveTo(line[i * 2], line[i * 2 + 1], (line[i * 2] + line[j * 2]) / 2, (line[i * 2 + 1] + line[j * 2 + 1]) / 2); }
      ctx.closePath();
    }
  }

  draw(ctx, x, y, scale, dpr) {
    ctx.save();
    this.apply(ctx, x, y, scale);
    this.trace(ctx);
    ctx.shadowColor = "rgba(0,0,0,.16)"; ctx.shadowBlur = 5 * scale * dpr; ctx.shadowOffsetY = 5 * scale * dpr;
    ctx.fillStyle = FUR; ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.clip();
    const [back, mouth, front] = this.marks();
    ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineCap = ctx.lineJoin = "round";
    for (const eye of [back, front]) this.eye(ctx, eye);
    const k = mouth.k;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(mouth.x - 3 * k, mouth.y - 1.4);
    ctx.bezierCurveTo(mouth.x - 3 * k, mouth.y + 1.7, mouth.x - .1 * k, mouth.y + 1.7, mouth.x, mouth.y - 1.1);
    ctx.bezierCurveTo(mouth.x + .1 * k, mouth.y + 1.7, mouth.x + 3 * k, mouth.y + 1.7, mouth.x + 3 * k, mouth.y - 1.7);
    ctx.stroke();
    ctx.restore();
  }

  /** One lid from wide open to any closed curve, so no expression ever pops in. */
  eye(ctx, { x, y, k }) {
    const { lid } = this, r = 1.95 + this.s.wide.x * .4;
    const shut = Math.max(lid.shut, Math.sin(clamp(this.blink) * Math.PI));
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (shut < .7) { ctx.ellipse(x, y, r * Math.min(1.05, k), mix(r * 1.06, .7, shut / .7), 0, 0, 7); ctx.fill(); return; }
    const u = smooth(.7, 1, shut) * clamp(lid.shut), half = mix(1.6, 2.2, u) * k;
    ctx.moveTo(x - half, y + lid.edge * u); ctx.quadraticCurveTo(x, y + lid.bend * u, x + half, y + lid.edge * u); ctx.stroke();
  }
}
