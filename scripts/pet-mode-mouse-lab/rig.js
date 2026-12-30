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
const FACE_YAW = 34.4, EYE_SPREAD = 23.1;
export const FRONT = -FACE_YAW;

function prepare(raw, kind) {
  const p = Float32Array.from(raw.p), f = raw.f, n = p.length / 2;
  const mouth = { x: f[2], y: f[3] };
  const neck = { x: mouth.x - 22.8, y: mouth.y + 4.5 };
  const w = { head: new Float32Array(n), earBack: new Float32Array(n), earFront: new Float32Array(n), tail: new Float32Array(n) };
  const tail = kind === "sit" ? { x: -25, y: -8, dx: -1, dy: -.1, len: 24 } : { x: -32, y: -50, dx: -.5, dy: -.87, len: 27 };
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], y = p[i * 2 + 1];
    // The scruffed drawing hangs as one piece, so its head is not bent separately.
    if (kind !== "held") w.head[i] = smooth(-9, 13, (x - neck.x) * .66 - (y - neck.y) * .75);
    const ear = smooth(mouth.y - 19, mouth.y - 31, y) * (w.head[i] > .5 ? 1 : 0);
    if (x < mouth.x - 14.5) w.earBack[i] = ear; else w.earFront[i] = ear;
    if (kind === "idle" || kind === "sit") w.tail[i] = clamp(((x - tail.x) * tail.dx + (y - tail.y) * tail.dy) / tail.len) * (x < tail.x + 6 ? 1 : 0);
  }
  const ears = [w.earBack, w.earFront].map((weight) => {
    let left = 1e9, right = -1e9;
    for (let i = 0; i < n; i++) if (weight[i] > .15) { left = Math.min(left, p[i * 2]); right = Math.max(right, p[i * 2]); }
    return right > left ? { x: (left + right) / 2, y: mouth.y - 19 } : { x: mouth.x, y: mouth.y - 19 };
  });
  return { p, f: Float32Array.from(f), w, neck, tail, kind, ears };
}

export async function loadShapes(url) {
  const raw = await (await fetch(url)).json();
  return {
    idle: prepare(raw.idle, "idle"), sit: prepare(raw.sit, "sit"), held: prepare(raw.held, "held"),
    paw: raw.paw.map((r) => prepare(r, "paw")), run: raw.run.map((r) => prepare(r, "run")),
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
    // Fast parts lead, heavy parts follow: eyes, ears, head, then body and tail.
    this.s = {
      eyeX: new Spring(6, .9), eyeY: new Spring(6, .9),
      yaw: new Spring(2.3, .82), pitch: new Spring(2.3, .8), tilt: new Spring(1.9, .62),
      headX: new Spring(2.6, .75), headY: new Spring(2.6, .75),
      earBack: new Spring(4.6, .5), earFront: new Spring(5.2, .5),
      tail: new Spring(1.5, .45), curl: new Spring(1.1, .4),
      crouch: new Spring(3.4, .8), arch: new Spring(2.4, .7), lean: new Spring(2.2, .6),
      squash: new Spring(3.6, .32), press: new Spring(5, .8), legs: new Spring(2.1, .22),
      spin: new Spring(3, .8), wide: new Spring(5, .7),
    };
    this.eyes = "open";
    this.blink = 0;
    this.handX = 0;
    this.wiggle = 0;
    this.purr = 0;
    this.facing = 1;
    this.turn = 1;
    this.hop = 0;
    this.t = 0;
    this.morph = 0.045;
    this.headK = 1;
  }

  setPose(pose, morph = 0.045) { this.pose = pose; this.morph = morph; }
  face(direction) { if (direction !== this.facing) { this.facing = direction; this.turn = 0; } }

  step(dt) {
    this.t += dt;
    for (const spring of Object.values(this.s)) spring.step(dt);
    const k = 1 - Math.exp(-dt / this.morph), { pose } = this;
    for (let i = 0; i < this.p.length; i++) this.p[i] += (pose.p[i] - this.p[i]) * k;
    for (let i = 0; i < 6; i++) this.f[i] += (pose.f[i] - this.f[i]) * k;
    for (const key in this.w) { const a = this.w[key], b = pose.w[key]; for (let i = 0; i < this.n; i++) a[i] += (b[i] - a[i]) * k; }
    this.headK += ((pose.kind === "held" ? 0 : 1) - this.headK) * k;
    this.turn = Math.min(1, this.turn + dt / .16);
    this.hop = Math.sin(this.turn * Math.PI) * 5;
    this.blink = Math.max(0, this.blink - dt / .17);
    this.deform();
  }

  headPoint(x, y) {
    const { s, pose } = this, px = pose.neck.x + 5, py = pose.neck.y - 2;
    const h = this.headK, a = (s.tilt.x + s.pitch.x * 13) * h * RAD, c = Math.cos(a), n = Math.sin(a);
    const purr = this.purr * Math.sin(this.t * 150) * .22;
    return [px + (x - px) * c - (y - py) * n + s.headX.x * h + purr, py + (x - px) * n + (y - py) * c + s.headY.x * h];
  }

  deform() {
    const { p, w, out, s, pose } = this, tail = pose.tail;
    const breathe = 1 + Math.sin(this.t * 1.75) * .006;
    for (let i = 0; i < this.n; i++) {
      let x = p[i * 2], y = p[i * 2 + 1];
      const top = smooth(-34, -50, y) * (1 - w.head[i]);
      if (w.tail[i] > 0) {
        const u = w.tail[i], a = (s.tail.x * u + s.curl.x * u * u) * RAD, c = Math.cos(a), n = Math.sin(a), dx = x - tail.x, dy = y - tail.y;
        x = tail.x + dx * c - dy * n; y = tail.y + dx * n + dy * c;
      }
      y -= s.arch.x * 6 * Math.exp(-(((x + 8) / 19) ** 2)) * top;
      y += s.press.x * 3.2 * Math.exp(-(((x - this.handX) / 9) ** 2)) * Math.max(top, w.earBack[i] * .8, w.earFront[i] * .8);
      const eb = w.earBack[i], ef = w.earFront[i];
      // Folded ears swing out sideways on their own base instead of sinking into the skull.
      for (let e = 0; e < 2; e++) {
        const k = e ? ef : eb;
        if (k <= 0) continue;
        const lift = e ? s.earFront.x : s.earBack.x, base = pose.ears[e], fold = Math.min(0, lift);
        const a = fold * (e ? -36 : 40) * RAD, c = mix(1, Math.cos(a), k), n = Math.sin(a) * k, ex = (x - base.x) * (1 + fold * .3 * k), ey = y - base.y;
        x = base.x + ex * c - ey * n; y = base.y + ex * n + ey * c - Math.max(0, lift) * 3 * k;
      }
      if (w.head[i] > 0) { const h = this.headPoint(x, y); x = mix(x, h[0], w.head[i]); y = mix(y, h[1], w.head[i]); }
      if (this.pose.kind === "held") { const d = clamp((y + 4) / 44); x += s.legs.x * d * d; }
      const front = smooth(-42, 42, x), up = clamp(-y / 34);
      y += s.crouch.x * mix(4, 13, front) * up;
      x += this.wiggle * (1 - front) * up + s.lean.x * -y * .01;
      out[i * 2] = x; out[i * 2 + 1] = y * breathe;
    }
  }

  /** Face marks after the head turn, in local points. */
  marks() {
    const { f, s } = this, ex = f[0], ey = f[1], mx = f[2], my = f[3], fx = f[4], fy = f[5];
    const R = (fx - ex) / (Math.sin((FACE_YAW + EYE_SPREAD) * RAD) - Math.sin((FACE_YAW - EYE_SPREAD) * RAD));
    const cx = mx - R * Math.sin(FACE_YAW * RAD), yaw = FACE_YAW + s.yaw.x, level = clamp((s.yaw.x) / FRONT);
    const eyeY = (ey + fy) / 2;
    const place = (deg, y, eye) => {
      const a = (yaw + deg) * RAD, lift = s.pitch.x * 6.5;
      // Keep both eyes inside the cheeks: a dot cut by the outline reads as a scratch, not an eye.
      const x = clamp(cx + R * Math.sin(a) + (eye ? s.eyeX.x : s.eyeX.x * .35), fx - 38.4, fx + .6);
      const c = this.crouched(...this.headPoint(x, y + lift + (eye ? s.eyeY.x : s.eyeY.x * .35)));
      return { x: c[0], y: c[1], k: Math.max(.6, Math.max(.05, Math.cos(a)) ** .26) };
    };
    return [place(-EYE_SPREAD, mix(ey, eyeY, level), true), place(0, my, false), place(EYE_SPREAD, mix(fy, eyeY, level), true)];
  }

  crouched(x, y) {
    const front = smooth(-42, 42, x), up = clamp(-y / 34);
    return [x + this.wiggle * (1 - front) * up + this.s.lean.x * -y * .01, y + this.s.crouch.x * mix(4, 13, front) * up];
  }

  /** World transform: feet (or the scruff while held) at x, y. */
  apply(ctx, x, y, scale) {
    const q = this.s.squash.x, flip = Math.cos((1 - this.turn) * Math.PI);
    ctx.translate(x, y - this.hop * scale);
    ctx.scale(scale, scale);
    ctx.rotate(this.s.spin.x * RAD);
    ctx.scale(this.facing * (Math.abs(flip) < .55 ? .55 * Math.sign(flip || 1) : flip) * (1 + q * .55), 1 - q);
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

  eye(ctx, { x, y, k }) {
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (this.eyes === "happy") { ctx.moveTo(x - 2.2 * k, y + .8); ctx.quadraticCurveTo(x, y - 2.4, x + 2.2 * k, y + .8); ctx.stroke(); return; }
    if (this.eyes === "sleepy") { ctx.moveTo(x - 2.2 * k, y - .3); ctx.quadraticCurveTo(x, y + 1.9, x + 2.2 * k, y - .3); ctx.stroke(); return; }
    if (this.eyes === "cross") { ctx.moveTo(x - 2.2 * k, y); ctx.lineTo(x + 2.2 * k, y); ctx.stroke(); return; }
    const r = 1.95 + this.s.wide.x * .75, open = 1 - Math.sin(clamp(this.blink) * Math.PI);
    ctx.ellipse(x, y, r * Math.min(1.05, k), Math.max(.45, r * 1.06 * open), 0, 0, 7); ctx.fill();
  }
}
