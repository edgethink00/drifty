// Behaviour: reads the pointer and decides what the cat does. All distances are cat points
// (the cat is about 107 wide), so the same numbers hold at every pet size.
import { FRONT, HANG, clamp, mix, smooth } from "./rig.js";

export const TUNE = {
  noticeRadius: 230, loseRadius: 300, stillAfter: 2.6, boredAfter: 16, boredFor: 7,
  startleSpeed: 1600, startleRadius: 120,
  teaseLeg: 14, teaseReversals: 3, teaseWindow: .95, teaseMin: 52, teaseMax: 260, huntCooldown: 4.5, leap: 250, leapHeight: 78,
  tapCooldown: 3.2, strokeMin: 14, strokeMax: 1050, petFull: 150, tooMuch: 15,
  dragStart: 7, gravity: 3400, throwMax: 2300, bounce: .42,
};
const PAW = [...Array(15).keys()].map((f) => [f, f < 7 ? 2 / 3 : 1]).concat([...Array(14).keys()].map((i) => [13 - i, .75]));
const PAW_END = PAW.reduce((sum, [, d]) => sum + d, 0);
const PAW_HIT = 7 * 2 / 3 + 7;
// The head keeps its three-quarter outline, so the face may slide only this far before it looks pasted on.
const LOOK_BACK = -19;
const rand = (a, b) => a + Math.random() * (b - a);

export class Pointer {
  constructor() { this.x = this.y = 0; this.on = false; this.down = false; this.log = []; this.vx = this.vy = this.speed = 0; this.movedAt = -9; }
  move(x, y, t) { if (this.on && Math.hypot(x - this.restX, y - this.restY) > 1.5) { this.movedAt = t; this.restX = x; this.restY = y; } if (!this.on) { this.log = []; this.movedAt = t; this.restX = x; this.restY = y; } this.on = true; this.x = x; this.y = y; this.log.push({ x, y, t }); }
  /** Velocity over the last 80 ms, so holding still before letting go never throws. */
  step(t) {
    while (this.log.length && t - this.log[0].t > 1.3) this.log.shift();
    const recent = this.log.filter((s) => t - s.t < .08);
    const a = recent[0], b = recent.at(-1), dt = a && b ? Math.max(b.t - a.t, .016) : 1;
    this.vx = a && b && a !== b ? (b.x - a.x) / dt : 0; this.vy = a && b && a !== b ? (b.y - a.y) / dt : 0;
    this.speed = Math.hypot(this.vx, this.vy);
  }
  reversals(t, windowS, leg) {
    const count = (key) => {
      let dir = 0, edge = null, n = 0;
      for (const s of this.log) {
        if (t - s.t > windowS) continue;
        const v = s[key];
        if (edge === null) { edge = v; continue; }
        if (dir === 0) { if (Math.abs(v - edge) >= leg) { dir = Math.sign(v - edge); edge = v; } continue; }
        if ((v - edge) * dir > 0) edge = v;
        else if ((edge - v) * dir >= leg) { n++; dir = -dir; edge = v; }
      }
      return n;
    };
    return Math.max(count("x"), count("y"));
  }
}

export class Cat {
  constructor(rig, { focus = false } = {}) {
    this.rig = rig; this.focus = focus; this.x = 0; this.y = 0; this.vx = this.vy = 0;
    this.mode = "rest"; this.at = 0; this.t = 0;
    this.interest = 0; this.seenAt = -1; this.behind = 0; this.bored = 0; this.boredUntil = 0;
    this.pet = 0; this.petTime = 0; this.annoyed = 0; this.lastStroke = -9; this.zone = null;
    this.huntReady = 0; this.tapReady = 1; this.nextBlink = 2; this.nextTwitch = 3; this.slowBlinkAt = 0; this.slowBlinkUntil = 0; this.tailKick = 0;
    this.effects = []; this.loved = false; this.clicks = []; this.press = null; this.theta = 0; this.omega = 0;
    this.resting = focus ? "sit" : "idle"; rig.setPose(rig.shapes[this.resting], .001);
  }

  /** Where a local point is drawn right now. */
  spot(x, y) { return this.rig.world(x, y, this.x, this.drawY, this.scale); }
  go(mode) { this.mode = mode; this.at = 0; }
  local(p, s) { return { x: (p.x - this.x) / s * this.rig.facing, y: (p.y - this.y) / s }; }

  down(p, s, inside) {
    if (!inside) return false;
    this.press = { x: p.x, y: p.y, local: this.local(p, s), t: this.t };
    return true;
  }

  up(p, s) {
    const press = this.press; this.press = null;
    if (this.mode === "held") return this.release(p, s);
    if (press) this.tap(press.local);
  }

  tap(l) {
    const { rig } = this, mouth = rig.marks()[1];
    this.clicks = this.clicks.filter((t) => this.t - t < 2.2).concat(this.t);
    rig.blink = 1;
    if (this.clicks.length >= 4) { this.annoyed = 1.1; return; }
    if (Math.hypot(l.x - mouth.x, l.y - mouth.y) < 11) {
      rig.s.headX.v -= 190; rig.s.pitch.v -= 7; rig.s.earBack.v -= 16; rig.s.earFront.v -= 16; rig.s.squash.v += 1.6;
      this.happyUntil = this.t + .75; this.heart();
    } else {
      rig.s.squash.v += 2.4; rig.s.earBack.v -= 12; rig.s.earFront.v -= 12; this.tailKick = .5;
      this.interest = 1; this.bored = 0;
    }
  }

  heart() { const m = this.rig.marks()[1], [x, y] = this.spot(m.x + 13, m.y - 34); this.effects.push({ x, y, t: 0 }); }

  hold(p, s) {
    const { rig } = this, sp = rig.s, before = this.spot(0, rig.base - 40);
    this.go("held"); this.press = null; this.pet = 0;
    this.theta = sp.spin.x / 57.3; this.omega = 0; this.holdV = { x: p.vx, y: p.vy };
    for (const k of ["arch", "crouch", "tilt", "pitch", "yaw", "press", "tail", "curl", "headX", "headY"]) sp[k].to = 0;
    // Grabbed anywhere, the cat swings up under the hand instead of jumping there.
    rig.anchor(true); this.lift = 0; this.x = p.x; this.y = p.y;
    sp.offX.x = sp.offY.x = 0;
    const after = this.spot(0, rig.base - 40);
    sp.offX.x = before[0] - after[0]; sp.offY.x = before[1] - after[1]; sp.offX.v = sp.offY.v = 0;
    rig.setPose(rig.shapes.held, .07); rig.eyes = "open"; sp.wide.to = 1; sp.squash.v -= 1.2;
  }

  release(p, s) {
    // Let go below the floor (the hand can go there, the cat cannot): start from the floor instead.
    const { rig } = this, sp = rig.s, k = Math.min(1, TUNE.throwMax / Math.max(1, p.speed / s)), before = this.spot(0, 20);
    this.go("air"); this.vx = p.vx * k; this.vy = p.vy * k;
    rig.anchor(false);
    const after = this.spot(0, 20 - HANG);
    this.x += before[0] - after[0]; this.y += before[1] - after[1];
    const under = this.floor === undefined ? 0 : this.y - this.floor;
    if (under > 0) { this.y -= under; sp.offY.x += under; }
    sp.spin.v = this.omega * 57.3; sp.spin.to = 0; sp.legs.to = 0;
    if (Math.abs(this.vx) > 220 * s) rig.face(Math.sign(this.vx));
    rig.setPose(rig.shapes.run[10], .08);
  }

  step(dt, p, stage) {
    this.t += dt; this.at += dt; this.floor = stage.floor;
    const { rig, t } = this, s = stage.scale, sp = rig.s;
    const l = this.local(p, s), speed = p.speed / s;
    // The outline moves under a still pointer, so a touch lingers briefly instead of flickering.
    const over = p.on && stage.hit(p);
    if (over) this.touchedAt = t;
    const inside = over || (p.on && t - (this.touchedAt ?? -9) < .35);
    for (const e of this.effects) e.t += dt;
    this.effects = this.effects.filter((e) => e.t < 1);
    rig.wiggle = 0; rig.purr = mix(rig.purr, this.pet > .75 ? 1 : 0, dt * 4);

    if (this.press && p.down && Math.hypot(p.x - this.press.x, p.y - this.press.y) / s > TUNE.dragStart) this.hold(p, s);
    if (this.mode === "held") return this.stepHeld(dt, p, s);
    if (this.mode === "air") return this.stepAir(dt, s, stage);
    if (this.mode === "pounce") return this.stepPounce(dt, p, s, stage);
    if (this.mode === "swat") return this.stepSwat(dt, p, s, l);
    if (this.mode === "leave") return this.stepLeave(dt, s, stage);

    this.idleLife(dt);
    const mouth = rig.marks()[1], dx = l.x - mouth.x, dy = l.y - mouth.y, dist = Math.hypot(dx, dy);
    this.stepPetting(dt, p, l, inside, speed);
    if (this.annoyed > 1 && this.mode === "rest") return this.leave(l);
    this.stepAttention(dt, p, dist, speed, inside);

    const petting = this.pet > .08;
    const calm = !this.focus && !petting && !inside && this.interest > .35;
    // A pointer that flies straight at the face is scary; one that merely crosses is not.
    const closing = -(p.vx / s * rig.facing * dx + p.vy / s * dy) / Math.max(1, dist);
    if (calm && this.mode === "rest" && dist < TUNE.startleRadius && closing > TUNE.startleSpeed && t > this.huntReady - 2) {
      this.vy = -260; this.go("startle"); this.huntReady = t + 2.5;
      sp.earBack.v -= 34; sp.earFront.v -= 34; sp.squash.v -= 5; sp.arch.v += 16; sp.headX.v -= 120; this.tailKick = 1;
    }
    if (this.mode === "startle") {
      sp.wide.to = 1; sp.earBack.to = sp.earFront.to = -.7; sp.arch.to = .9;
      this.lift = Math.max(0, Math.sin(clamp(this.at / .24) * Math.PI) * 9);
      if (this.at > .85) { this.go("rest"); sp.wide.to = 0; sp.arch.to = 0; this.tapReady = t + 4; this.slowBlinkAt = t + 6; }
    } else this.lift = 0;

    if (calm && this.mode === "rest" && t > this.huntReady && dist > TUNE.teaseMin && dist < TUNE.teaseMax && Math.abs(dy) < 190
      && p.reversals(t, TUNE.teaseWindow, TUNE.teaseLeg * s) >= TUNE.teaseReversals) {
      this.go("stalk"); this.boredUntil = 0; this.bored = 0; if (dx < -20 && rig.turn === 1) rig.face(-rig.facing);
    }
    if (this.mode === "stalk") {
      this.interest = 1; sp.crouch.to = 1; sp.wide.to = 1; sp.earBack.to = sp.earFront.to = .5;
      const shake = smooth(.42, .55, this.at) * (1 - smooth(1.06, 1.14, this.at));
      rig.wiggle = Math.sin(this.at * 34) * 2.7 * shake;
      if (dist > TUNE.loseRadius * 1.15 || !p.on || inside) { this.go("rest"); this.huntReady = t + 1.5; sp.crouch.to = 0; sp.wide.to = 0; }
      else if (dx < -30 && this.at > .2 && rig.turn === 1) rig.face(-rig.facing);
      else if (this.at > 1.16 && rig.turn === 1) return this.pounce(p, s, stage);
    } else sp.crouch.to = 0;

    if (calm && this.mode === "rest" && t > this.tapReady && dx > 2 && dx < 40 && dy > -26 && dy < 30 && this.interest > .8 && t - this.seenAt > .7 && speed < 420) {
      this.go("swat"); this.tapReady = t + TUNE.tapCooldown + rand(0, 2); return;
    }
    this.aim(dx, dy, dist, dt, petting && inside, l);
    rig.setPose(rig.shapes[this.resting], .085);
  }

  idleLife(dt) {
    const { rig, t } = this, sp = rig.s;
    if (t > this.nextBlink) { rig.blink = 1; this.nextBlink = t + rand(3.2, 6.8); if (Math.random() < .2) this.nextBlink = t + .28; }
    if (t > this.nextTwitch) { sp[Math.random() < .5 ? "earBack" : "earFront"].v -= rand(9, 15); this.nextTwitch = t + rand(4, 10); }
    this.tailKick = Math.max(0, this.tailKick - dt * .7);
    const busy = this.mode === "stalk" ? 1 : this.interest * .35;
    this.raised = mix(this.raised ?? 0, this.zone === "back" ? smooth(.1, .6, this.pet) : 0, Math.min(1, dt * 6));
    this.stir = mix(this.stir ?? 0, Math.max(busy, this.tailKick), Math.min(1, dt * 9));
    // Phase is accumulated: scaling the clock itself would make the tail skip whenever its pace changes.
    this.wag = (this.wag ?? 0) + dt * mix(1.1, 5.2, this.stir);
    sp.tail.to = Math.sin(this.wag) * mix(4, 17, this.stir) + 14 * this.raised;
    sp.curl.to = Math.sin(t * 1.1 - 1.1) * 7 + (this.annoyed > .4 ? Math.sin(t * 8) * 22 * this.annoyed : 0);
    const eyesHappy = t < (this.happyUntil ?? 0) || (this.pet > (this.glad ? .22 : .4) && this.annoyed < .55);
    this.glad = eyesHappy;
    rig.eyes = this.annoyed > .7 ? "cross" : eyesHappy ? (this.petTime > 5.5 && this.pet > .6 ? "sleepy" : "happy") : t < this.slowBlinkUntil ? "sleepy" : "open";
  }

  zoneAt(l) {
    const { neck, tail } = this.rig.pose;
    if (tail && l.x < tail.x + 3) return "tail";
    if ((l.x - neck.x) * .66 - (l.y - neck.y) * .75 > 0) return "head";
    return l.y > -20 ? "belly" : "back";
  }

  /** Petting needs no button: rubbing over the body is enough, as with a hand. */
  stepPetting(dt, p, l, inside, speed) {
    const { rig, t } = this, sp = rig.s;
    // A hand resting on the border between two zones must not flip the reaction back and forth.
    const zone = inside ? this.zoneAt(l) : this.zone;
    this.zoneFor = zone === this.zone ? 0 : (this.zoneFor ?? 0) + dt;
    if (zone !== this.zone && (this.zoneFor > .14 || this.pet < .08)) { this.zone = zone; this.zoneFor = 0; }
    const stroking = inside && !p.down && speed > TUNE.strokeMin;
    const rough = stroking && speed > TUNE.strokeMax;
    if (stroking) {
      this.lastStroke = t;
      const liked = this.zone === "head" || this.zone === "back";
      if (liked && !rough) { this.pet = Math.min(1, this.pet + Math.min(speed, 420) * dt / TUNE.petFull); this.petTime += dt; }
      this.annoyed += dt * (rough ? 1.5 : this.zone === "tail" ? .75 : this.zone === "belly" ? .5 : this.petTime > TUNE.tooMuch ? .45 : -.4);
    } else this.annoyed -= dt * .28;
    this.annoyed = clamp(this.annoyed, 0, 1.2);
    // The glow lingers under a resting hand, but fades at once when the hand leaves.
    if (!inside || t - this.lastStroke > .55) this.pet = Math.max(0, this.pet - dt * (inside ? .7 : 2.6));
    if (t - this.lastStroke > 2.5) { this.petTime = Math.max(0, this.petTime - dt * 4); this.loved = false; }
    if (this.pet > .7 && !this.loved && this.annoyed < .4) { this.loved = true; this.heart(); }
    rig.handX += (l.x - rig.handX) * Math.min(1, dt * 18);
    const touch = inside ? 1 : 0;
    sp.press.to = touch * .8;
    sp.arch.to = this.mode === "startle" ? .9 : this.zone === "back" && inside ? .35 + this.pet * .65 : 0;
  }

  stepAttention(dt, p, dist, speed, inside) {
    const t = this.t, near = p.on && dist < (this.interest > .1 ? TUNE.loseRadius : TUNE.noticeRadius);
    const awake = t - p.movedAt < TUNE.stillAfter;
    if (near && awake && this.seenAt < 0) { this.seenAt = t; this.glanceUntil = t + 1.6; this.rig.s.earBack.v += 9; this.rig.s.earFront.v += 11; }
    if (!near) { this.seenAt = -1; this.bored = Math.max(0, this.bored - dt * 1.5); }
    if (near && awake && this.pet < .1) this.bored += dt;
    if (this.bored > TUNE.boredAfter) { this.boredUntil = t + TUNE.boredFor; this.bored = 0; }
    let want = near && awake && t > this.boredUntil ? 1 : 0;
    // While the owner is focusing the cat gives one glance, then minds its own business.
    if (this.focus && t > (this.glanceUntil ?? 0) && !inside) want = 0;
    this.interest += (want - this.interest) * Math.min(1, dt * (want ? 9 : 2.6));
    // Quiet company near the face earns the slow blink cats give people they trust.
    if (near && !this.focus && !awake && dist < 120 && t > this.slowBlinkAt) { this.slowBlinkUntil = t + .75; this.slowBlinkAt = t + rand(5, 9); }
  }

  aim(dx, dy, dist, dt, petting, l) {
    const t0 = this.t - (this.touchedAt ?? -9);
    const { rig } = this, sp = rig.s, since = this.seenAt < 0 ? 0 : this.t - this.seenAt;
    // Cat face total turn: +44 is past three-quarter, 0 looks out of the screen, negative looks back over the shoulder.
    const total = 44 * Math.tanh(dx / 42) - 8 * smooth(-25, -60, dx);
    const yaw = clamp(FRONT + total, LOOK_BACK, 4), pitch = clamp(dy / (55 + Math.abs(dx) * .45), -1, 1);
    const on = this.interest, head = on * smooth(.06, .2, since);
    if (petting && this.zone === "head") {
      // Push the head up into the hand and tip the cheek toward it.
      const side = clamp(dx / 16, -1, 1);
      sp.yaw.to = -9; sp.pitch.to = -.45 * this.pet; sp.tilt.to = side * 11 * this.pet;
      sp.headX.to = clamp(dx * .16, -4, 4) * this.pet; sp.headY.to = -3.6 * this.pet;
      sp.earBack.to = sp.earFront.to = -.6;
    } else if (petting && this.zone === "back") {
      sp.yaw.to = -12; sp.pitch.to = -.55 * this.pet; sp.tilt.to = -6 * this.pet; sp.headX.to = 1.5; sp.headY.to = -1.5 * this.pet;
      sp.earBack.to = sp.earFront.to = -.15;
    } else {
      sp.yaw.to = yaw * head; sp.pitch.to = pitch * head; sp.headX.to = clamp(dx / 60, -1, 1) * 3 * head; sp.headY.to = clamp(dy / 80, -1, 1) * 2.2 * head;
      sp.tilt.to = this.mode === "stalk" ? 0 : (dist < 60 && this.t % 9 > 6 ? 9 : 0) * head;
      if (this.mode === "rest") { const ear = this.annoyed > .45 ? -.8 : on * .85; sp.earBack.to = ear; sp.earFront.to = ear; sp.wide.to = 0; }
    }
    // Eyes jump first and hand over to the head as it arrives.
    sp.eyeX.to = petting ? 0 : (clamp((yaw - sp.yaw.x) / 22, -1, 1) * 2.1 + clamp(dx / 60, -1, 1) * .4) * on;
    sp.eyeY.to = petting ? 0 : (clamp((pitch - sp.pitch.x) * 1.4, -1, 1) * 1.8 + pitch * .5) * on;
    this.behind = dx < -62 && on > .7 && t0 > .5 && !petting && !this.focus && this.mode === "rest" ? this.behind + dt : 0;
    if (this.behind > .45) { rig.face(-rig.facing); this.behind = 0; }
  }

  pounce(p, s, stage) {
    const { rig } = this, paw = 48;
    const reach = clamp((p.x - this.x) / s - paw * rig.facing, -TUNE.leap, TUNE.leap);
    this.go("pounce"); this.swing = 0; this.from = this.x; this.to = clamp(this.x + reach * s, stage.left + 56 * s, stage.right - 56 * s);
    const far = Math.abs(this.to - this.from) / s;
    this.air = mix(.26, .46, clamp(far / TUNE.leap)); this.peak = clamp((this.y - p.y) / s - 40, 12, TUNE.leapHeight);
    rig.s.crouch.to = 0; rig.s.crouch.v -= 14; rig.s.squash.v -= 4.5; rig.s.lean.to = 0; rig.s.yaw.to = 0; rig.s.pitch.to = -.2; rig.s.headX.to = rig.s.headY.to = 0;
  }

  stepPounce(dt, p, s, stage) {
    const { rig } = this, u = clamp(this.at / this.air), e = mix(u, smooth(0, 1, u), .55);
    // The first half of the leap still corrects toward a target that keeps moving.
    if (u < .55 && p.on) {
      const want = clamp(p.x - 48 * rig.facing * s, Math.max(stage.left + 56 * s, this.from - TUNE.leap * s), Math.min(stage.right - 56 * s, this.from + TUNE.leap * s));
      if ((want - this.from) * rig.facing > -20 * s) this.to += (want - this.to) * Math.min(1, dt * 7);
    }
    this.x = mix(this.from, this.to, e); this.lift = Math.sin(u * Math.PI) * this.peak;
    rig.s.spin.to = mix(-13, 13, u) * rig.facing;
    this.cycle("run", mix(7, 14, u), .04);
    if (u >= 1) { rig.s.spin.to = 0; rig.s.squash.v += 3 + this.peak * .025; this.lift = 0; this.hunting = true; this.go("swat"); }
  }

  /** A pose between two drawn frames, so motion does not tick at the source frame rate. */
  cycle(kind, at, morph) {
    const frames = this.rig.shapes[kind], i = Math.floor(at), wrap = (n) => kind === "run" ? n % frames.length : clamp(n, 0, frames.length - 1);
    this.rig.setPose(frames[wrap(i)], morph, frames[wrap(i + 1)], at - i);
  }

  stepSwat(dt, p, s, l) {
    const { rig } = this, units = this.at * 24 * (this.hunting ? 1.35 : 1);
    let acc = 0, frame = 0;
    for (let i = 0; i < PAW.length; i++) { const [f, d] = PAW[i]; if (units < acc + d) { frame = mix(f, (PAW[i + 1] ?? [0])[0], (units - acc) / d); break; } acc += d; }
    this.cycle("paw", frame, .035);
    const sp = rig.s, my = rig.marks()[1].y, look = clamp((l.y - my) / 60, -1, 1);
    // Eyes stay on the target through the strike.
    sp.yaw.to = 0; sp.pitch.to = look * .5; sp.tilt.to = 0; sp.headX.to = sp.headY.to = 0; sp.wide.to = this.hunting ? 1 : .4; sp.earBack.to = sp.earFront.to = .4; sp.eyeX.to = .6; sp.eyeY.to = look;
    if (!this.struck && units >= PAW_HIT) {
      this.struck = true;
      this.caught = p.on && l.x > 22 && l.x < 80 && l.y > -84 && l.y < 6;
      if (this.caught) this.effects.push({ x: p.x, y: p.y, t: 0, hit: true });
    }
    if (units >= PAW_END) {
      const hunted = this.hunting;
      this.struck = this.hunting = false; sp.wide.to = 0; this.go("rest"); this.huntReady = this.t + TUNE.huntCooldown; this.tapReady = this.t + TUNE.tapCooldown; this.interest = 1;
      if (hunted && this.caught) { this.happyUntil = this.t + 1.1; this.tailKick = .7; this.heart(); }
      if (hunted && !this.caught) { sp.tilt.v += 160; sp.earBack.v -= 14; }
      this.caught = false;
    }
  }

  /** Enough is enough: ears flat, walk off, and ignore the pointer for a while. */
  leave(l) {
    const { rig } = this;
    this.go("leave"); this.pet = 0; this.petTime = 0; rig.eyes = "cross"; this.away = l.x > 0 ? -rig.facing : rig.facing; this.from = this.x;
    rig.s.earBack.to = rig.s.earFront.to = -1; rig.s.press.to = rig.s.arch.to = 0; rig.s.squash.v += 2; rig.s.yaw.to = rig.s.pitch.to = rig.s.tilt.to = rig.s.headX.to = rig.s.headY.to = 0;
  }

  stepLeave(dt, s, stage) {
    const { rig } = this;
    rig.eyes = "cross";
    if (this.at < .3) return;
    if (this.at - dt < .3) { if (this.x + this.away * 150 * s < stage.left || this.x + this.away * 150 * s > stage.right) this.away *= -1; rig.face(this.away); this.gait = 0; }
    // Legs and travel share one speed, so the paws do not skate while starting and stopping.
    const go = smooth(.34, .56, this.at) * (1 - smooth(.95, 1.25, this.at));
    this.gait += dt * 17 / .56 * go;
    this.x = clamp(this.x + this.away * 230 * s * go * dt, stage.left + 56 * s, stage.right - 56 * s);
    if (go > .12) this.cycle("run", this.gait, .07); else rig.setPose(rig.shapes.idle, .09);
    if (this.at > 1.3) { this.annoyed = 0; this.go("rest"); this.boredUntil = this.t + 5; this.slowBlinkAt = this.t + 9; this.interest = 0; this.clicks = []; this.huntReady = this.t + 5; }
  }

  stepHeld(dt, p, s) {
    const { rig } = this, ax = (p.vx - this.holdV.x) / dt / s, L = 46;
    this.holdV.x += (p.vx - this.holdV.x) * Math.min(1, dt * 14);
    const pull = clamp((p.vx - this.holdV.x) * 14 / s, -9000, 9000);
    for (let i = 0; i < 4; i++) { const h = dt / 4; this.omega += (-1500 / L * Math.sin(this.theta) - pull * Math.cos(this.theta) / L * .55 - this.omega * 3.2) * h; this.theta = clamp(this.theta + this.omega * h, -1.25, 1.25); }
    this.x = p.x; this.y = p.y;
    rig.s.spin.snap(this.theta * 57.3);
    rig.s.legs.to = clamp(-this.omega * 2.2 * rig.facing, -13, 13);
    rig.s.earBack.to = rig.s.earFront.to = -.5; rig.s.eyeX.to = clamp(this.omega * .3 * rig.facing, -1.4, 1.4); rig.s.eyeY.to = .8;
  }

  stepAir(dt, s, stage) {
    const { rig } = this;
    this.vy += TUNE.gravity * s * dt; this.x += this.vx * dt; this.y += this.vy * dt;
    const l = stage.left + 52 * s, r = stage.right - 52 * s;
    if (this.x < l || this.x > r) {
      this.x = clamp(this.x, l, r);
      if (Math.abs(this.vx) > 120 * s) { rig.s.squash.v -= 3; rig.s.spin.v += Math.sign(this.vx) * -220; }
      this.vx *= -TUNE.bounce; if (Math.abs(this.vx) > 120 * s) rig.face(Math.sign(this.vx));
    }
    this.cycle("run", mix(8, 10, smooth(-500, 500, this.vy / s)), .08); rig.s.wide.to = 1; rig.s.earBack.to = rig.s.earFront.to = -.6;
    if (this.y >= stage.floor) {
      this.y = stage.floor;
      const hit = this.vy / s;
      rig.s.squash.v += clamp(hit / 190, 1.5, 9);
      if (hit > 1250) { this.vy *= -.24; this.vx *= .55; return; }
      this.vx = this.vy = 0; this.go("rest"); rig.s.spin.to = 0; rig.s.offX.to = rig.s.offY.to = 0; rig.s.wide.to = 0; rig.s.legs.to = 0; this.interest = 1; this.bored = 0; this.huntReady = this.t + 1.5;
      rig.s.earBack.v += 14; rig.s.earFront.v += 14;
      if (hit > 700) { rig.s.tilt.v += 420; rig.blink = 1; }
    }
  }

  get drawY() { return this.y - (this.lift ?? 0) * (this.scale ?? 1); }
}

/** What ships today: 80 pt eye gaze only, click or drag, nothing in between. */
export class CurrentCat extends Cat {
  constructor(...args) { super(...args); this.rig.lidTime = .001; }
  hold(p, s) { super.hold(p, s); this.rig.s.offX.snap(0); this.rig.s.offY.snap(0); this.rig.setPose(this.rig.shapes.held, .02); }
  step(dt, p, stage) {
    this.t += dt; this.at += dt; this.lift = 0;
    const { rig, t } = this, s = stage.scale, sp = rig.s, l = this.local(p, s);
    for (const e of this.effects) e.t += dt;
    this.effects = this.effects.filter((e) => e.t < 1);
    if (this.press && p.down && Math.hypot(p.x - this.press.x, p.y - this.press.y) / s > TUNE.dragStart) { this.hold(p, s); this.shaken = false; }
    if (this.mode === "held") { this.x = p.x; this.y = p.y; if (p.reversals(t, 1, 24 * s) >= 4) this.shaken = true; sp.wide.to = 0; return; }
    if (this.mode === "air") {
      this.vy += 2600 * s * dt; this.y = Math.min(stage.floor, this.y + this.vy * dt);
      if (this.y >= stage.floor) { this.go("rest"); rig.setPose(rig.shapes[this.resting], .02); }
      return;
    }
    if (t > this.nextBlink) { rig.blink = 1; this.nextBlink = t + rand(4.42, 7.28); }
    rig.eyes = t < (this.happyUntil ?? 0) ? "happy" : "open";
    const m = rig.pose.f, dx = l.x - (m[0] + m[4]) / 2, dy = l.y - (m[1] + m[5]) / 2, d = Math.hypot(dx, dy);
    this.on = p.on && !this.focus && d > 0 && d < (this.on ? 110 : 80);
    const a = this.on ? Math.max(.22, .94 * smooth(0, 120, d)) : 0;
    sp.eyeX.to = this.on ? dx / d * a : 0; sp.eyeY.to = this.on ? dy / d * a * .78 : 0;
    rig.setPose(rig.shapes[this.resting], .02);
  }
  tap() { this.happyUntil = this.t + 1.2; this.heart(); }
  release(p, s) {
    this.rig.anchor(false); this.x = p.x; this.y = p.y + HANG * s; this.vx = this.vy = 0;
    this.go(this.shaken ? "air" : "rest"); this.rig.setPose(this.rig.shapes[this.resting], .02);
  }
}
