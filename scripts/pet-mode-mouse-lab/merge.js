// Melts overlapping parts into one outline: fill them on a small grid, soften it, and trace the edge.
// Corners where a leg or the tail meets the body come out rounded, the way the cat is drawn.
const W = 200, H = 170, X0 = -100, Y0 = -135, ROWS = 2;
const grid = new Float32Array(W * H), row = new Float32Array(W * H), cover = new Float32Array(W);
// Only the part of the grid the cat covers is ever touched.
let left = 0, right = W, top = 0, bottom = H;

function frame(parts, dy) {
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (const line of parts) for (let i = 0; i < line.length; i += 2) { a = Math.min(a, line[i]); b = Math.max(b, line[i]); c = Math.min(c, line[i + 1]); d = Math.max(d, line[i + 1]); }
  left = Math.max(8, Math.floor(a - X0) - 9); right = Math.min(W - 8, Math.ceil(b - X0) + 9);
  top = Math.max(8, Math.floor(c - Y0 - dy) - 9); bottom = Math.min(H - 8, Math.ceil(d - Y0 - dy) + 9);
  for (let y = top - 8; y < bottom + 8; y++) grid.fill(0, y * W + left - 8, y * W + right + 8);
}

function fill(line, dy) {
  const n = line.length / 2, hits = [];
  let from = 1e9, to = -1e9;
  for (let i = 1; i < line.length; i += 2) { from = Math.min(from, line[i]); to = Math.max(to, line[i]); }
  for (let y = Math.max(top, Math.floor(from - Y0 - dy)); y < Math.min(bottom, Math.ceil(to - Y0 - dy)); y++) {
    let lo = W, hi = 0;
    for (let r = 0; r < ROWS; r++) {
      const v = Y0 + dy + y + (r + .5) / ROWS; hits.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const a = line[j * 2 + 1], b = line[i * 2 + 1];
        if (a <= v !== b <= v) hits.push([line[j * 2] + (line[i * 2] - line[j * 2]) * (v - a) / (b - a) - X0, b > a ? 1 : -1]);
      }
      hits.sort((p, q) => p[0] - q[0]);
      for (let k = 0, wind = 0; k < hits.length - 1; k++) {
        wind += hits[k][1]; if (!wind) continue;
        const u = Math.max(left, hits[k][0]), w = Math.min(right, hits[k + 1][0]);
        for (let c = Math.floor(u); c < w; c++) cover[c] += (Math.min(w, c + 1) - Math.max(u, c)) / ROWS;
        lo = Math.min(lo, Math.floor(u)); hi = Math.max(hi, Math.ceil(w));
      }
    }
    for (let c = lo; c < hi; c++) { if (cover[c] > grid[y * W + c]) grid[y * W + c] = cover[c]; cover[c] = 0; }
  }
}

/** A round brush of the given variance, across and then down. */
function soften(variance) {
  if (variance < .02) return;
  const reach = Math.min(8, Math.ceil(Math.sqrt(variance) * 2.6)), brush = []; let sum = 0;
  for (let k = 0; k <= reach; k++) { brush.push(Math.exp(-k * k / (2 * variance))); sum += brush[k] * (k ? 2 : 1); }
  for (const [from, to, stride] of [[grid, row, 1], [row, grid, W]]) {
    const pad = stride === 1 ? 8 : 0;
    for (let y = top - pad; y < bottom + pad; y++) for (let i = y * W + left, end = y * W + right; i < end; i++) {
      let v = from[i] * brush[0];
      for (let k = 1; k <= reach; k++) v += (from[i - k * stride] + from[i + k * stride]) * brush[k];
      to[i] = v / sum;
    }
  }
}

/** Every outer edge of the softened shape, as closed lines running the same way round. */
function edges(dy) {
  const next = new Map(), spot = new Map(), level = .5;
  const point = (a, b) => {
    const key = a < b ? a * 2 + (b - a === 1 ? 0 : 1) : b * 2 + (a - b === 1 ? 0 : 1);
    if (!spot.has(key)) { const t = (level - grid[a]) / (grid[b] - grid[a]); spot.set(key, [X0 + .5 + a % W + (b % W - a % W) * t, Y0 + dy + .5 + Math.floor(a / W) + (Math.floor(b / W) - Math.floor(a / W)) * t]); }
    return key;
  };
  for (let y = top; y < bottom - 1; y++) for (let x = left; x < right - 1; x++) {
    const a = y * W + x;
    if (grid[a] >= level === grid[a + 1] >= level && grid[a] >= level === grid[a + W] >= level && grid[a] >= level === grid[a + W + 1] >= level) continue;
    const c = [a, a + 1, a + W + 1, a + W], on = c.map((i) => grid[i] >= level);
    // Walk the cell; each edge where the shape is entered pairs with the next one where it is left.
    const go = []; for (let k = 0; k < 4; k++) if (on[k] !== on[(k + 1) % 4]) go.push([point(c[k], c[(k + 1) % 4]), on[(k + 1) % 4]]);
    const first = go[0][1] ? 0 : 1;
    for (let k = 0; k < go.length; k += 2) next.set(go[(first + k) % go.length][0], go[(first + k + 1) % go.length][0]);
  }
  const lines = [];
  while (next.size) {
    const start = next.keys().next().value, line = []; let k = start, area = 0;
    while (next.has(k)) { const to = next.get(k); next.delete(k); line.push(spot.get(k)); k = to; }
    for (let i = 0, j = line.length - 1; i < line.length; j = i++) area += line[j][0] * line[i][1] - line[i][0] * line[j][1];
    lines.push({ line, area });
  }
  return lines;
}

const area = (p) => { let s = 0; for (let n = p.length / 2, i = 0, j = n - 1; i < n; j = i++) s += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1]; return s; };

/** Parts are the trunk, four legs, the tail and the head. The head is drawn as it is on top; the joints between the rest melt. */
export function merge(parts, amount, legs, dy = 0) {
  const [trunk, a, b, c, d, tail, keep] = parts;
  frame(parts, dy);
  fill(trunk, dy); fill(tail, dy); fill(keep, dy); soften((1 + 8 * amount) / 2);
  // Legs join last and melt less, so the gaps between them stay open.
  for (const leg of [a, b, c, d]) fill(leg, dy);
  soften(legs * amount / 2);
  const found = edges(dy), body = found.reduce((a, b) => Math.abs(b.area) > Math.abs(a.area) ? b : a), out = [Float32Array.from(body.line.flat())];
  const head = Float32Array.from(keep);
  // Both must run the same way round, or the overlap would count as a hole.
  if (area(head) * body.area < 0) for (let i = 0, j = head.length / 2 - 1; i < j; i++, j--) for (const c of [0, 1]) [head[i * 2 + c], head[j * 2 + c]] = [head[j * 2 + c], head[i * 2 + c]];
  out.push(head);
  return out;
}
