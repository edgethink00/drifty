// Replays pointer scripts without a browser and reports frames where the outline or face jumps.
// node check.mjs [lab directory]
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
const dir = path.resolve(process.argv[2] ?? import.meta.dirname);
const { Rig, loadShapes } = await import(pathToFileURL(path.join(dir, "rig.js")));
const { Cat, Pointer } = await import(pathToFileURL(path.join(dir, "brain.js")));
globalThis.fetch = async () => ({ json: async () => JSON.parse(readFileSync(path.join(dir, "shapes.json"), "utf8")) });
const shapes = await loadShapes("");

class Matrix {
  constructor() { this.m = [1, 0, 0, 1, 0, 0]; }
  mul(a, b, c, d, e, f) { const m = this.m; this.m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; }
  translate(x, y) { this.mul(1, 0, 0, 1, x, y); }
  scale(x, y) { this.mul(x, 0, 0, y, 0, 0); }
  rotate(a) { this.mul(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0); }
  at(x, y) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
}

const inside = (p, x, y) => { let yes = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [a, b] = p[i], [c, d] = p[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) yes = !yes; } return yes; };
/** Silhouette as spans on every other row: comparable even when the outline points are different ones. */
function spans(o, cx, cy) {
  const rows = [];
  for (let y = -130; y < 60; y += 2) { let lo = 1e9, hi = -1e9; for (const p of o.lines) for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [a, b] = p[i], [c, d] = p[j], Y = y + cy; if (b > Y !== d > Y) { const x = (c - a) * (Y - b) / (d - b) + a - cx; lo = Math.min(lo, x); hi = Math.max(hi, x); } } rows.push(hi > lo ? [lo, hi] : null); }
  return rows;
}
/** Mean edge travel between two silhouettes, in points. */
export const travel = (a, b) => { let s = 0, n = 0; a.forEach((q, i) => { if (q && b[i]) { s += Math.abs(q[0] - b[i][0]) + Math.abs(q[1] - b[i][1]); n += 2; } }); return s / n; };
export { spans };

export function world(seed = 7, focus = false) {
  let s = seed; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const rig = new Rig(shapes), cat = new Cat(rig, { focus }), pointer = new Pointer();
  cat.scale = 1; cat.x = 600; cat.y = 700; rig.step(1 / 60);
  let clock = 0;
  const outline = () => { const m = new Matrix(); rig.apply(m, cat.x, cat.drawY, 1); const p = []; for (let i = 0; i < rig.n; i++) p.push(m.at(rig.out[i * 2], rig.out[i * 2 + 1])); const lines = (rig.parts ?? [rig.out]).map((line) => { const q = []; for (let i = 0; i < line.length; i += 2) q.push(m.at(line[i], line[i + 1])); return q; });
    return { p, lines, turning: rig.turn < 1, face: rig.marks().map((k) => m.at(k.x, k.y)) }; };
  const stage = { scale: 1, left: 0, right: 1200, floor: 700, hit(q) { return outline().lines.some((p) => inside(p, q.x, q.y)); } };
  return { rig, cat, pointer, stage, outline, time: () => clock,
    move: (x, y) => pointer.move(x, y, clock),
    down() { pointer.down = true; cat.down(pointer, 1, stage.hit(pointer)); },
    up() { pointer.step(clock); pointer.down = false; cat.up(pointer, 1); },
    tick(dt = 1 / 60) { clock += dt; pointer.step(clock); cat.step(dt, pointer, stage); rig.step(dt); } };
}

/** Largest distance, in points, between the drawn head and the standing cat's head after moving it without scaling. */
const CORE = [...Array(shapes.idle.p.length / 2).keys()].filter((i) => [shapes.idle, shapes.sit, shapes.held, ...shapes.run, ...shapes.paw].every((q) => q.w.head[i] > .999));
export function headError(rig) {
  const src = shapes.idle, m = rig.marks(), P = CORE.map((i) => [src.p[i * 2], src.p[i * 2 + 1], rig.out[i * 2], rig.out[i * 2 + 1]]);
  const mean = [0, 1, 2, 3].map((k) => P.reduce((s, q) => s + q[k], 0) / P.length);
  let sin = 0, cos = 0; for (const [x, y, u, v] of P) { const [a, b, c, d] = [x - mean[0], y - mean[1], u - mean[2], v - mean[3]]; sin += a * d - b * c; cos += a * c + b * d; }
  const t = Math.atan2(sin, cos), n = Math.sin(t), o = Math.cos(t), fit = (x, y) => [mean[2] + (x - mean[0]) * o - (y - mean[1]) * n, mean[3] + (x - mean[0]) * n + (y - mean[1]) * o];
  const outline = Math.max(...P.map(([x, y, u, v]) => { const q = fit(x, y); return Math.hypot(q[0] - u, q[1] - v); }));
  const face = Math.max(...m.map((k, i) => { const q = fit(src.f[i * 2], src.f[i * 2 + 1]); return Math.hypot(q[0] - k.x, q[1] - k.y); }));
  return { outline, face, eyes: Math.hypot(m[2].x - m[0].x, m[2].y - m[0].y) / Math.hypot(src.f[4] - src.f[0], src.f[5] - src.f[1]) };
}

const X = 600, F = 700;
export const SCRIPTS = {
  look: (w, t) => w.move(X + Math.cos(t * 1.1) * 130, F - 60 + Math.sin(t * 1.1) * 90),
  behind: (w, t) => w.move(X - 110 + t * 4, F - 80),
  petHead: (w, t) => t < 5 ? w.move(X + 28 + Math.sin(t * 8) * 12, F - 74) : w.move(X + 200, F - 200),
  petBack: (w, t) => t < 5 ? w.move(X - 8 + Math.sin(t * 6) * 16, F - 48) : w.move(X + 200, F - 200),
  tail: (w, t) => w.move(X - 46 + Math.sin(t * 10) * 5, F - 60 + Math.sin(t * 10) * 9),
  tease: (w, t) => w.move(X + (t < 6 ? 150 : 90) + Math.sin(t * 14) * 24, F - 50),
  startle: (w, t) => w.move(X + (t < 1 ? 230 : Math.max(75, 230 - (t - 1) * 2600)), F - 60),
  boop: (w, t) => { w.move(X + 44, F - 46); if (t > 1 && t < 1.05 && !w.pointer.down) w.down(); else if (w.pointer.down) w.up(); },
  clicks: (w, t) => { w.move(X - 5, F - 38); if (t > 1 && t < 3) { const on = t * 5 % 1 < .3; if (on && !w.pointer.down) w.down(); if (!on && w.pointer.down) w.up(); } },
  grabTail: (w, t) => { if (t < 1) w.move(X - 45, F - 62); else { if (!w.pointer.down && t < 1.05) w.down(); w.move(X - 45 + (t - 1) * 60, F - 62 - Math.min(1, t - 1) * 120); } },
  throw: (w, t) => { if (t < 1) w.move(X, F - 45); else if (t < 1.7) { if (!w.pointer.down) w.down(); w.move(X - 80 * Math.sin((t - 1) * 3) + Math.max(0, t - 1.45) * 900, F - 45 - (t - 1) * 230); } else if (w.pointer.down) w.up(); },
  drop: (w, t) => { if (t < 1) w.move(X, F - 45); else if (t < 2.5) { if (!w.pointer.down) w.down(); w.move(X, F - 45 - Math.min(1, t - 1) * 120); } else if (w.pointer.down) w.up(); },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const focus of [false, true]) for (const [name, script] of Object.entries(SCRIPTS)) {
    const w = world(7, focus); let last = null, move = null; const turns = [];
    const jumps = [], modes = []; let head = 0, slide = 0, eyes = [9, 0];
    for (let i = 0; i < 9 * 60; i++) {
      script(w, i / 60); w.tick();
      const o = w.outline(), size = (a, b) => Math.max(...a.map(([x, y], k) => Math.hypot(x - b[k][0], y - b[k][1])));
      if (last) {
        // While turning, the outline is rebuilt every frame, so silhouettes are compared instead of points.
        if (o.turning || last.turning) {
          const a = spans(o, w.cat.x, w.cat.drawY), b = spans(last, w.cat.x, w.cat.drawY), body = travel(a, b), gap = (a, b) => Math.max(...a.map(([x, y]) => Math.min(...b.map(([u, v]) => Math.hypot(x - u, y - v))))), face = gap(o.face, last.face);
          turns.push(body); if (body > 9 || face > 7) jumps.push(`${(i / 60).toFixed(2)}s turning body ${body.toFixed(1)} face ${face.toFixed(1)}`);
          move = null; last = o; continue;
        }
        // Change of per-frame motion: smooth travel scores low however fast it is, a teleport scores high.
        const step = { p: o.p.map(([x, y], k) => [x - last.p[k][0], y - last.p[k][1]]), face: o.face.map(([x, y], k) => [x - last.face[k][0], y - last.face[k][1]]) };
        if (move) { const body = size(step.p, move.p), face = size(step.face, move.face); if (body > 9 || face > 7) jumps.push(`${(i / 60).toFixed(2)}s ${w.cat.mode} body ${body.toFixed(0)} face ${face.toFixed(0)}`); }
        move = step;
      }
      if (w.rig.turn === 1) { const e = headError(w.rig); head = Math.max(head, e.outline); slide = Math.max(slide, e.face); eyes = [Math.min(eyes[0], e.eyes), Math.max(eyes[1], e.eyes)]; }
      last = o; if (modes.at(-1) !== w.cat.mode) modes.push(w.cat.mode);
    }
    console.log(`${focus ? "focus " : ""}${name}: ${modes.join(">")} | head bent ${head.toFixed(1)}, face slid ${slide.toFixed(1)}, eye gap ${eyes.map((v) => v.toFixed(2)).join("-")}${turns.length ? `, turn step ${Math.max(...turns).toFixed(1)}` : ""}${jumps.length ? `\n   ${jumps.slice(0, 9).join("\n   ")}${jumps.length > 9 ? `\n   +${jumps.length - 9}` : ""}` : ""}`);
  }
}
