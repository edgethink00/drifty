// Body: bends the traced production silhouette with springs. Knows nothing about the mouse.
// Local space is cat points: nose to the right, feet on y = 0, up is negative.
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

/** Right half of the front view, chin to ear, as [outline index on the right, on the left, x, y]. */
const FRONT_VIEW = {
  idle: { feet: 37, half: [[33, 41, 2.6, -11], [30, 44, 4.6, -2.2], [27, 47, 9.5, 0], [24, 51, 14.6, -2.4], [20, null, 16, -9], [null, 57, 14.6, -2.6], [null, 67, 13.6, -2.4], [null, 76, 13.6, -2.6], [null, 84, 14.4, -4], [14, 96, 15.6, -20]], gap: -13.5 },
  sit: { feet: 37, half: [[33, 41, 1.8, -2], [30, 44, 5, -.2], [26, 49, 10, -.1], [21, 90, 17.5, -.4], [18, 104, 21, -5], [14, 126, 19.4, -15]], gap: -3.4 },
};
/** The head seen from the front is the drawn head's own right half, mirrored: [right index, left index]. */
const FRONT_HEAD = [[9, 144], [6, 154], [3, 162], [0, 168], [237, 173], [234, 177], [230, 181], [226, 184], [222, 187], [219, 190], [216, 193], [213, 196], [210, 199], [207, 202]];
const HEAD_TOP = 204;

/** The front view keeps the point order of its side view, so one can bend into the other. */
function facing(side, { feet, half, gap }, head = side) {
  const n = side.p.length / 2, centre = head.p[HEAD_TOP * 2] - 1, drop = side.p[HEAD_TOP * 2 + 1] - head.p[HEAD_TOP * 2 + 1], valley = side.p[HEAD_TOP * 2 + 1], keys = [[feet, 0, gap], [HEAD_TOP, 0, valley]];
  for (const [right, left] of FRONT_HEAD) { const x = head.p[right * 2] - centre, y = head.p[right * 2 + 1] + drop; keys.push([right, x, y], [left, -x, y]); }
  for (const [right, left, x, y] of half) { if (right !== null) keys.push([right, x, y]); if (left !== null) keys.push([left, -x, y]); }
  keys.sort((a, b) => a[0] - b[0]);
  const at = (k) => keys[(k + keys.length) % keys.length], p = new Float32Array(n * 2);
  for (let k = 0; k < keys.length; k++) {
    const [a, b, c, d] = [at(k - 1), at(k), at(k + 1), at(k + 2)], span = (c[0] - b[0] + n) % n;
    for (let j = 0; j < span; j++) {
      const t = j / span, i = (b[0] + j) % n;
      for (const q of [1, 2]) p[i * 2 + q - 1] = .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3);
    }
  }
  const f = Float32Array.from(side.f), shift = f[2] - (f[4] - f[0]) / FACE_SPAN * Math.sin(FACE_YAW * RAD);
  for (const i of [0, 2, 4, 6]) f[i] -= shift;
  f[6] = -5; f[10] = -13; f[12] = 13; f[11] = f[13] = valley + 6;
  const w = { head: new Float32Array(n), earBack: new Float32Array(n), earFront: new Float32Array(n), tail: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], y = p[i * 2 + 1];
    w.head[i] = smooth(f[3] + 17, f[3] + 7, y);
    w[x < 0 ? "earBack" : "earFront"][i] = smooth(valley + 7, valley - 5, y) * smooth(1, 7, Math.abs(x));
  }
  return { p, f, w };
}

export async function loadShapes(url, match = true) {
  const raw = await (await fetch(url)).json();
  const idle = prepare(raw.idle, "idle", match), pose = (r, kind) => { const p = prepare(r, kind, match); return match ? wearHead(p, idle) : p; };
  const sit = pose(raw.sit, "sit");
  return {
    idle, sit, front: { idle: facing(idle, FRONT_VIEW.idle), sit: facing(sit, FRONT_VIEW.sit, idle) }, held: pose(raw.held, "held"),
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
    this.mid = { p: this.p.slice(), f: this.f.slice(), w: Object.fromEntries(Object.entries(this.w).map(([k, v]) => [k, v.slice()])) };
    this.seen = this;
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
    this.turnTime = .36;
    this.next = null;
    this.between = 0;
    this.base = 0;
    this.pivot = BODY_CENTRE;
    this.hop = 0;
    this.t = 0;
    this.morph = 0.045;
    this.headK = 1;
    this.side = 1;
  }

  /** Aim at a pose, or at a point between two frames of a cycle. */
  setPose(pose, morph = .045, next = null, between = 0) { this.pose = pose; this.morph = morph; this.next = next; this.between = between; }

  /** Turn through a front view. The mirror happens half way, where both sides look alike. */
  face(direction) {
    if (direction === this.heading) return;
    this.heading = direction;
    this.turn = this.turn < 1 ? 1 - this.turn : 0;
  }

  flip() {
    this.facing = this.heading;
    const { s } = this;
    // At this instant the face looks straight out whatever the yaw is, so it can restart cleanly.
    s.yaw.x = s.yaw.v = 0;
    for (const key of ["eyeX", "headX", "tilt", "lean", "legs"]) { s[key].x *= -1; s[key].v *= -1; }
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
    this.turn = Math.min(1, this.turn + dt / this.turnTime);
    if (this.turn >= .5 && this.facing !== this.heading) this.flip();
    this.side = this.turn === 1 ? 1 : Math.abs(Math.cos(this.turn * Math.PI));
    this.hop = Math.sin(this.turn * Math.PI) * 4;
    this.blink = Math.max(0, this.blink - dt / .17);
    const [shut, edge, bend] = LIDS[this.eyes], e = 1 - Math.exp(-dt / this.lidTime);
    this.lid.shut += (shut - this.lid.shut) * e; this.lid.edge += (edge - this.lid.edge) * e; this.lid.bend += (bend - this.lid.bend) * e;
    this.deform();
  }

  headPoint(x, y) {
    const { s } = this, { f } = this.seen, px = f[6] + 5, py = f[7] - 2;
    const h = this.headK, a = (s.tilt.x + s.pitch.x * (s.pitch.x > 0 ? 6 : 9) * this.side) * h * RAD, c = Math.cos(a), n = Math.sin(a);
    const purr = this.purr * Math.sin(this.t * 150) * .22;
    return [px + (x - px) * c - (y - py) * n + s.headX.x * h + purr, py + (x - px) * n + (y - py) * c + s.headY.x * h];
  }

  /** The pose as seen right now: the side view, bent toward the front view during a turn. */
  view() {
    this.seen = this;
    if (this.side === 1) return this.seen;
    const to = this.shapes.front[this.pose.kind === "sit" ? "sit" : "idle"], t = 1 - this.side, v = this.mid;
    // The slit between the hind legs closes before the narrowing body can pinch it into a comb,
    // and the tail slips behind the hip a little ahead of it.
    const slit = smooth(0, .55, t), tail = smooth(0, .85, t), gap = smooth(.45, .85, t);
    for (let i = 0; i < this.n; i++) {
      const hind = smooth(66, 73, i) * (1 - smooth(80, 87, i)), tuck = smooth(98, 112, i) * (1 - smooth(132, 148, i)), belly = smooth(49, 54, i) * (1 - smooth(60, 66, i));
      v.p[i * 2] = mix(this.p[i * 2], to.p[i * 2], mix(t, tail, tuck));
      v.p[i * 2 + 1] = mix(this.p[i * 2 + 1], to.p[i * 2 + 1] + this.base, mix(mix(t, slit, hind), gap, belly));
    }
    this.round(v.p, 58, 150, smooth(0, .35, t));
    for (let i = 0; i < v.f.length; i++) v.f[i] = mix(this.f[i], to.f[i] + (i % 2 ? this.base : 0), t);
    for (const key in v.w) for (let i = 0; i < this.n; i++) v.w[key][i] = mix(this.w[key][i], to.w[key][i], t);
    return this.seen = v;
  }

  /** Soften a stretch of outline, so a hip or tail folding behind the body keeps a drawn, rounded edge. */
  round(p, from, to, amount) {
    const src = this.soft ??= new Float32Array(p.length);
    for (let pass = 0; pass < 10; pass++) {
      src.set(p);
      for (let i = from; i <= to; i++) {
        const k = amount * smooth(from, from + 8, i) * (1 - smooth(to - 10, to, i));
        for (let c = i * 2; c < i * 2 + 2; c++) p[c] = mix(src[c], (src[c - 2] + src[c] * 2 + src[c + 2]) / 4, k);
      }
    }
  }

  get headCentre() { const { f } = this.seen; return f[2] - (f[4] - f[0]) / FACE_SPAN * Math.sin(FACE_YAW * RAD); }

  /** Body bends. The head rides on the neck: it moves with the bend but is never bent, squashed or stretched. */
  settle(x, y) {
    const { s, base } = this, q = s.squash.x, up = clamp((base - y) / 34), front = smooth(-42, 42, x);
    if (this.headK < 1) { const d = clamp((y + 4) / 44); x += s.legs.x * d * d * (1 - this.headK); }
    y += s.crouch.x * mix(4, 13, front) * up;
    x += this.wiggle * (1 - front) * up + s.lean.x * (base - y) * .01;
    return [x * (1 + q * .55), (y - base) * (1 - q) * (1 + Math.sin(this.t * 1.75) * .006) + base];
  }

  onNeck(x, y) {
    const { f } = this.seen, h = this.headPoint(x, y), n = this.settle(f[6], f[7]);
    return [h[0] + n[0] - f[6], h[1] + n[1] - f[7]];
  }

  deform() {
    const { out, s, base } = this, { p, w, f } = this.view();
    for (let i = 0; i < this.n; i++) {
      let x = p[i * 2], y = p[i * 2 + 1];
      const head = w.head[i], top = smooth(-34, -50, y - base) * (1 - head);
      if (w.tail[i] > 0) {
        const u = w.tail[i], a = (s.tail.x * u + s.curl.x * u * u) * RAD, c = Math.cos(a), n = Math.sin(a), dx = x - f[8], dy = y - f[9];
        x = f[8] + dx * c - dy * n; y = f[9] + dx * n + dy * c;
      }
      y -= s.arch.x * 6 * Math.exp(-(((x + 8) / 19) ** 2)) * top;
      y += s.press.x * 3.2 * Math.exp(-(((x - this.handX) / 9) ** 2)) * top;
      // Ears keep their drawn shape: they only lean a few degrees on their own base.
      for (let e = 0; e < 2; e++) {
        const k = e ? w.earFront[i] : w.earBack[i];
        if (k <= 0) continue;
        const lift = clamp(e ? s.earFront.x : s.earBack.x, -1.3, 1.3), bx = f[10 + e * 2], by = f[11 + e * 2];
        const a = lift * (e ? -7 : 7) * k * RAD, c = Math.cos(a), n = Math.sin(a), ex = x - bx, ey = y - by;
        x = bx + ex * c - ey * n; y = by + ex * n + ey * c;
      }
      const q = this.settle(x, y);
      if (head > 0) { const h = this.onNeck(x, y); q[0] = mix(q[0], h[0], head); q[1] = mix(q[1], h[1], head); }
      out[i * 2] = q[0]; out[i * 2 + 1] = q[1];
    }
  }

  /** Face marks after the head turn, in local points. */
  marks() {
    const { s } = this, { f } = this.seen, ex = f[0], ey = f[1], mx = f[2], my = f[3], fx = f[4], fy = f[5];
    const R = (fx - ex) / FACE_SPAN, cx = this.headCentre, yaw = (FACE_YAW + s.yaw.x) * this.side, level = clamp((1 - yaw / FACE_YAW) * 1.6);
    const eyeY = (ey + fy) / 2;
    const place = (deg, y, eye) => {
      const a = (yaw + deg) * RAD, lift = s.pitch.x * 3;
      // Keep both eyes inside the cheeks: a dot cut by the outline reads as a scratch, not an eye.
      const x = clamp(cx + R * Math.sin(a) + (eye ? s.eyeX.x : s.eyeX.x * .35), fx - 34, fx + .4 - 1.3 * this.lid.shut);
      const c = this.onNeck(x, y + lift + (eye ? s.eyeY.x : s.eyeY.x * .35));
      return { x: c[0], y: c[1], k: Math.max(.86, Math.max(.05, Math.cos(a)) ** .26) };
    };
    return [place(-EYE_SPREAD, mix(ey, eyeY, level), true), place(0, my, false), place(EYE_SPREAD, mix(fy, eyeY, level), true)];
  }

  /** World transform: the feet, or the scruff while held, sit at x, y. */
  apply(ctx, x, y, scale) {
    ctx.translate(x + this.s.offX.x, y + this.s.offY.x - this.hop * scale);
    ctx.scale(scale, scale);
    ctx.translate(0, this.pivot); ctx.rotate(this.s.spin.x * RAD); ctx.translate(0, -this.pivot);
    ctx.scale(this.facing, 1);
  }

  trace(ctx) {
    const { out, n } = this;
    ctx.beginPath();
    ctx.moveTo((out[0] + out[n * 2 - 2]) / 2, (out[1] + out[n * 2 - 1]) / 2);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; ctx.quadraticCurveTo(out[i * 2], out[i * 2 + 1], (out[i * 2] + out[j * 2]) / 2, (out[i * 2 + 1] + out[j * 2 + 1]) / 2); }
    ctx.closePath();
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
