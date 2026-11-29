// Where a schema's types go on the canvas when they have no saved position,
// as plain functions of the schema so they can be tested and measured away
// from a canvas. Nothing here needs a browser, a canvas or a library. Same
// input, same seed, same answer, every render.
//
// Adapted (JS port, Apache-2.0, our own code) from the open-source
// HarnessRouter repo: ui/src/components/hrui/memories/graph/layout.ts at
// commit ecd946b (branch feat/memories). What changed in the port: plain JS;
// `arrive` takes the same `spread` as `initialLayout`; `placeUnsavedTypes` is
// the schema view's entry point; the d3-force settle (simulate.ts) is NOT
// ported, since d3-force is not a dependency of the builds that ship this.
//
// The rule:
// 1. Find the connected components.
// 2. In each, the type with the most links is the centre. Its neighbours go on
//    a ring around it. Each further layer goes in the mean direction, from the
//    centre, of the types it links to in the layer before; where those cancel
//    out, a seeded random direction. A layer that outgrows its ring carries on
//    to the next ring.
// 3. Each component is then a circle, and the circles are packed: biggest in
//    the middle, the rest tangent around it (so isolated types sit at the edge).
// 4. Sizes come from the labels (footprint), and a last pass parts any boxes
//    that still overlap (resolveOverlaps).
// 5. New types arrive on rings around what they link to (placeAround/arrive);
//    a new component takes a free spot by the circles already there (freeSpot).
//    The schema view does NOT use rule 5 (placeUnsavedTypes keeps every
//    unsaved type in the whole arrangement, so a save never re-places others);
//    arrive, placeAround and freeSpot stay exported and tested for parity with
//    the OSS module, and the product bundle drops them as unused.
//
// reifyui/graph (from 0.20): this is now the ONE copy every schema drawing uses
// (app.contextualgraph.ai, the AgentStudio studio, the HarnessRouter console),
// moved here from the studio's lib/schemaLayout.js as deployed (767365e4a).
// Richard 11-29: "这个 layout 要用统一的方式去做，不要每个地方都给我 diverge".
// Added here, for every app at once:
// 6. A link's length grows with how many links join the same two types
//    (schemaSpread): each one past the first fans out a canvas step further, so
//    their names keep their room. A schema with one link per pair is laid out
//    exactly as before.
// 7. A saved position that is a retired template default (RETIRED_POSITIONS,
//    the agent_memory template's old grid) counts as unsaved: the type is laid
//    out by this rule, and the arrangement is placed where those types sat (the
//    same centre), so a type a person placed beside them stays beside them.
//    Nothing is written back: a retired value stays stored until a person moves
//    that type and saves (CAT 11-29: no rewrite of anyone's stored schema).
// 8. A type's links to itself are aimed into its own free side (aimLoops).

/** Room for names to grow this much as the canvas is zoomed out, so they never come to overlap. */
export const LABEL_RESERVE = 1.3;
// Character width, wrap width and line height of a node label at the canvas's
// label size (CytoscapeCanvas STYLE: font-size 10, line-height 1.25,
// text-max-width 140, text-background-padding 4).
const CHAR = 5.7, WRAP = 132, LINE = 12.5;
const TWO_PI = Math.PI * 2;

/** The schema canvas draws every type as a 38px disc (CytoscapeCanvas STYLE). */
export const SCHEMA_NODE_SIZE = 38;
/** Schema links carry their names along them, which need the room: links this much longer than the base estimate. */
export const SCHEMA_SPREAD = 1.7;

/** What a type with this name takes up: a disc of radius r, and the disc with its name below it, w wide and h tall from the disc's top. */
export function footprint(caption, size = SCHEMA_NODE_SIZE) {
  let lines = 0, widest = 0;
  for (const part of String(caption || '').split('\n')) {
    const w = part.length * CHAR;
    lines += Math.max(1, Math.ceil(w / WRAP));
    widest = Math.max(widest, Math.min(w, 140));
  }
  return { r: size / 2, w: Math.max(size, (widest + 8) * LABEL_RESERVE), h: size + 6 + (lines * LINE + 8) * LABEL_RESERVE };
}

/** Distances for this schema, from the size of what is in it.
 *  L: a link's rest length, and the distance from a type to the ring of its neighbours.
 *  sep: centre to centre along a ring, so neighbours on it stay clear of each other.
 *  gap: from one ring to the next where a layer needs more than one.
 *  pad: clear space kept between two boxes. */
export function estimate(nodes) {
  const n = Math.max(1, nodes.length);
  const w = nodes.reduce((s, b) => s + b.w, 0) / n || 60, h = nodes.reduce((s, b) => s + b.h, 0) / n || 60;
  const pad = 6;
  const sep = 0.65 * w + 0.35 * h + pad;
  return { L: Math.max(90, ((w + h) / 2 + pad) * 1.2), sep, gap: w + pad, pad };
}

/** A small seeded generator, so a random direction is the same one every time for the same schema. */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function adjacency(ids, edges) {
  const adj = new Map(ids.map((i) => [i, new Set()]));
  for (const e of edges) {
    if (e.source === e.target) continue;
    const a = adj.get(e.source), b = adj.get(e.target);
    if (a && b) { a.add(e.target); b.add(e.source); }
  }
  return adj;
}

/** The connected components, each in the order its types were given. */
export function components(ids, edges) {
  const adj = adjacency(ids, edges);
  const order = new Map(ids.map((x, i) => [x, i]));
  const seen = new Set();
  const out = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const comp = [];
    const stack = [id];
    seen.add(id);
    while (stack.length) {
      const c = stack.pop();
      comp.push(c);
      for (const o of adj.get(c) || []) if (!seen.has(o)) { seen.add(o); stack.push(o); }
    }
    out.push(comp.sort((a, b) => order.get(a) - order.get(b)));
  }
  return out;
}

function farthest(from, adj) {
  const prev = new Map([[from, from]]);
  const q = [from];
  let far = from;
  for (let i = 0; i < q.length; i++) {
    far = q[i];
    for (const o of adj.get(far) || []) if (!prev.has(o)) { prev.set(o, far); q.push(o); }
  }
  return { far, prev };
}

/** The type with the most links. Between equals, the one in the middle of the longest path, which is what
 *  makes a chain grow both ways from its middle. */
export function centerOf(comp, adj) {
  let most = -1;
  for (const id of comp) most = Math.max(most, adj.get(id).size);
  const best = comp.filter((id) => adj.get(id).size === most);
  if (best.length === 1) return best[0];
  const a = farthest(best[0], adj).far;
  const { far: b, prev } = farthest(a, adj);
  const path = [b];
  for (let c = b; c !== a; c = prev.get(c)) path.push(prev.get(c));
  const inBest = new Set(best);
  for (let d = 0; d <= path.length; d++) {
    const i = Math.floor(path.length / 2);
    if (path[i + d] && inBest.has(path[i + d])) return path[i + d];
    if (path[i - d] && inBest.has(path[i - d])) return path[i - d];
  }
  return best[0];
}

/** Neighbours in an order that keeps those sharing further links side by side, so what they share can sit between them. */
function ringOrder(first, adj) {
  if (first.length <= 2 || first.length > 64) return first;
  const shared = (a, b) => {
    const A = adj.get(a), B = adj.get(b);
    let n = A.has(b) ? 2 : 0;
    for (const x of A) if (B.has(x)) n += 1;
    return n;
  };
  const left = new Set(first);
  const start = first.reduce((m, x) => (adj.get(x).size > adj.get(m).size ? x : m), first[0]);
  const out = [start];
  left.delete(start);
  while (left.size) {
    const cur = out[out.length - 1];
    let best = '', score = -1;
    for (const x of left) { const s = shared(cur, x); if (s > score) { score = s; best = x; } }
    out.push(best);
    left.delete(best);
  }
  return out;
}

/** Angles as near as possible to those wanted, at least `gap` apart around the circle. */
export function spreadAngles(wanted, gap) {
  const n = wanted.length;
  if (n <= 1) return wanted.slice();
  const g = Math.min(gap, TWO_PI / n);
  const norm = wanted.map((a) => ((a % TWO_PI) + TWO_PI) % TWO_PI);
  const order = norm.map((_, i) => i).sort((a, b) => norm[a] - norm[b]);
  // cut the circle at its widest gap, and lay the angles out from there
  let cut = 0, widest = -1;
  for (let i = 0; i < n; i++) {
    const here = norm[order[i]], next = i === n - 1 ? norm[order[0]] + TWO_PI : norm[order[i + 1]];
    if (next - here > widest) { widest = next - here; cut = (i + 1) % n; }
  }
  const seq = Array.from({ length: n }, (_, i) => order[(cut + i) % n]);
  const base = norm[seq[0]];
  const want = seq.map((i) => { const a = norm[i]; return a < base ? a + TWO_PI : a; });
  const got = want.slice();
  for (let i = 1; i < n; i++) got[i] = Math.max(got[i], got[i - 1] + g);
  // pushing only forward drifts everything one way: share it out
  const drift = got.reduce((s, a, i) => s + (a - want[i]), 0) / n;
  const out = new Array(n);
  seq.forEach((orig, i) => { out[orig] = got[i] - drift; });
  return out;
}

/** The rings a layer of n types needs, from radius R0 outward: [{ R, take }]. */
function ringsFor(n, R0, est) {
  const out = [];
  let left = n, R = R0;
  // A few more than the ring holds: a slightly wider ring, rather than a second one for the last two.
  const oneRing = (n * est.sep) / TWO_PI;
  if (oneRing > R0 && oneRing < R0 + est.gap * 0.75) R = oneRing;
  while (left > 0) {
    const cap = Math.max(1, Math.floor((TWO_PI * R) / est.sep));
    const take = Math.min(cap, left);
    out.push({ R, take });
    left -= take;
    R += est.gap;
  }
  return out;
}

/** Types with the directions they want, onto rings: spread evenly between the rings along the circle, so no
 *  ring takes one side, and each kept as near its direction as its ring allows. Returns the outermost radius. */
function placeLayer(items, R0, est, pos) {
  const n = items.length;
  if (!n) return R0;
  const sorted = items.slice().sort((a, b) => a.theta - b.theta);
  const rings = ringsFor(n, R0, est);
  const given = rings.map(() => []);
  sorted.forEach((it, i) => {
    let best = 0, lack = -Infinity;
    rings.forEach((r, j) => {
      const d = (r.take * (i + 1)) / n - given[j].length;
      if (given[j].length < r.take && d > lack) { lack = d; best = j; }
    });
    given[best].push(it);
  });
  rings.forEach((r, j) => {
    const list = given[j];
    const angles = spreadAngles(list.map((x) => x.theta), est.sep / r.R);
    list.forEach((it, i) => pos.set(it.id, { x: r.R * Math.cos(angles[i]), y: r.R * Math.sin(angles[i]) }));
  });
  return rings[rings.length - 1].R;
}

/** The box a type takes up at p: its disc, with its name hanging below. */
export const rectOf = (p, b, pad = 0) => ({ x0: p.x - b.w / 2 - pad, x1: p.x + b.w / 2 + pad, y0: p.y - b.r - pad, y1: p.y - b.r + b.h + pad });
const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Pairs of types close enough to overlap, found through a grid: every box fits a cell, so a pair that touches
 *  has its centres in neighbouring cells. */
function closePairs(ids, pos, boxes, pad) {
  let cell = 1;
  for (const id of ids) { const b = boxes.get(id); cell = Math.max(cell, b.w + pad * 2, b.h + pad * 2); }
  const grid = new Map();
  const keyOf = (i, j) => `${i}:${j}`;
  const mid = (id) => { const b = boxes.get(id), p = pos.get(id); return { x: p.x, y: p.y - b.r + b.h / 2 }; };
  for (const id of ids) {
    if (!pos.has(id)) continue;
    const m = mid(id), k = keyOf(Math.floor(m.x / cell), Math.floor(m.y / cell));
    const l = grid.get(k);
    if (l) l.push(id); else grid.set(k, [id]);
  }
  const out = [];
  for (const [k, list] of grid) {
    const [i, j] = k.split(':').map(Number);
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) out.push([list[a], list[b]]);
    for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const other = grid.get(keyOf(i + di, j + dj));
      if (other) for (const a of list) for (const b of other) out.push([a, b]);
    }
  }
  return out;
}

/** How many pairs of types overlap, discs and names both. */
export function overlaps(ids, pos, boxes, pad = 0) {
  let n = 0;
  for (const [a, b] of closePairs(ids, pos, boxes, pad)) {
    if (hit(rectOf(pos.get(a), boxes.get(a), pad / 2), rectOf(pos.get(b), boxes.get(b), pad / 2))) n += 1;
  }
  return n;
}

/** Part overlapping types by the least movement that does it. A type in `held` stays put.
 *  Returns the rounds it took, or -1 if it ran out of rounds. */
export function resolveOverlaps(ids, pos, boxes, o = {}) {
  const pad = o.pad ?? 6, held = o.held;
  for (let round = 0; round < (o.rounds ?? 800); round++) {
    let moved = 0;
    for (const [a, b] of closePairs(ids, pos, boxes, pad)) {
      const pa = pos.get(a), pb = pos.get(b);
      const ra = rectOf(pa, boxes.get(a), pad / 2), rb = rectOf(pb, boxes.get(b), pad / 2);
      if (!hit(ra, rb)) continue;
      const ox = Math.min(ra.x1, rb.x1) - Math.max(ra.x0, rb.x0), oy = Math.min(ra.y1, rb.y1) - Math.max(ra.y0, rb.y0);
      const ha = held?.has(a), hb = held?.has(b);
      if (ha && hb) continue;
      const wa = ha ? 0 : hb ? 1 : 0.5, wb = hb ? 0 : ha ? 1 : 0.5;
      if (ox < oy) {
        const s = pa.x < pb.x || (pa.x === pb.x && a < b) ? -1 : 1;
        pa.x += s * (ox + 0.5) * wa; pb.x -= s * (ox + 0.5) * wb;
      } else {
        const s = pa.y < pb.y || (pa.y === pb.y && a < b) ? -1 : 1;
        pa.y += s * (oy + 0.5) * wa; pb.y -= s * (oy + 0.5) * wb;
      }
      moved += 1;
    }
    if (!moved) return round;
  }
  return -1;
}

/** One component, around its centre (rules 1 and 2). Positions are relative to the middle of its circle. */
export function placeComponent(comp, adj, boxes, est, rng) {
  const local = new Map();
  const center = centerOf(comp, adj);
  local.set(center, { x: 0, y: 0 });
  const depth = new Map([[center, 0]]);
  let layer = [center];
  let outer = 0;
  while (layer.length) {
    const next = [];
    for (const id of layer) for (const o of adj.get(id)) if (!depth.has(o)) { depth.set(o, depth.get(id) + 1); next.push(o); }
    if (!next.length) break;
    const d = depth.get(next[0]);
    let items;
    if (d === 1) {
      const order = ringOrder(next, adj);
      // A type's name hangs below it, so no spoke runs straight down through the centre's name: an odd number
      // starts from straight up, and an even one from half a step round. Two would then lie level, with their
      // names side by side along the link, so they slant.
      const start = order.length === 2 ? -Math.PI / 6 : -Math.PI / 2 + (order.length % 2 ? 0 : Math.PI / order.length);
      items = order.map((id, i) => ({ id, theta: start + (i * TWO_PI) / order.length }));
    } else {
      items = next.map((id) => {
        let dx = 0, dy = 0;
        for (const p of adj.get(id)) {
          if (depth.get(p) !== d - 1) continue;
          const q = local.get(p), len = Math.hypot(q.x, q.y) || 1;
          dx += q.x / len; dy += q.y / len;
        }
        const len = Math.hypot(dx, dy);
        return { id, theta: len < 0.05 ? rng() * TWO_PI : Math.atan2(dy, dx) };
      });
    }
    outer = placeLayer(items, outer + est.L, est, local);
    layer = next;
  }
  resolveOverlaps(comp, local, boxes, { pad: est.pad });
  // the circle it now takes up
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const id of comp) { const r = rectOf(local.get(id), boxes.get(id)); x0 = Math.min(x0, r.x0); x1 = Math.max(x1, r.x1); y0 = Math.min(y0, r.y0); y1 = Math.max(y1, r.y1); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let radius = 0;
  for (const id of comp) {
    const p = local.get(id);
    p.x -= cx; p.y -= cy;
    const r = rectOf(p, boxes.get(id));
    radius = Math.max(radius, Math.hypot(Math.max(Math.abs(r.x0), Math.abs(r.x1)), Math.max(Math.abs(r.y0), Math.abs(r.y1))));
  }
  return { ids: comp, local, radius };
}

// Pack circles so the LARGEST is centred and the rest are tangent-packed around it (d3-pack-style front chain):
// each new circle is placed tangent to two front circles at the candidate nearest the global centre that overlaps
// nothing. Input: radii. Output: {x,y} centres, SAME order, no overlap (a GAP is kept between circles).
// The same function as CytoscapeCanvas.jsx's packCircles (kept private there for the explore canvas).
export function packCircles(radii, gap = 14) {
  const GAP = gap;
  const n = radii.length;
  if (n === 0) return [];
  const HG = GAP / 2;
  const order = radii.map((_, i) => i).sort((a, b) => radii[b] - radii[a]);
  const centers = new Array(n);
  if (n === 1) { centers[order[0]] = { x: 0, y: 0 }; return centers; }
  const placed = [];
  const node = (oi, x, y) => ({ i: order[oi], x, y, er: radii[order[oi]] + HG });
  function overlapsAny(x, y, er, skipA, skipB) {
    for (let k = 0; k < placed.length; k++) {
      if (k === skipA || k === skipB) continue;
      const p = placed[k];
      const need = er + p.er, dx = x - p.x, dy = y - p.y;
      if (dx * dx + dy * dy < need * need - 1e-6) return true;
    }
    return false;
  }
  function tangentTo(A, B, er) {
    const rA = A.er + er, rB = B.er + er;
    const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
    if (d < 1e-9 || d > rA + rB + 1e-9 || d < Math.abs(rA - rB) - 1e-9) return null;
    const a = (rA * rA - rB * rB + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, rA * rA - a * a));
    const mx = A.x + (a * dx) / d, my = A.y + (a * dy) / d;
    const ox = (-dy / d) * h, oy = (dx / d) * h;
    const c1 = { x: mx + ox, y: my + oy }, c2 = { x: mx - ox, y: my - oy };
    return (c1.x * c1.x + c1.y * c1.y) <= (c2.x * c2.x + c2.y * c2.y) ? [c1, c2] : [c2, c1];
  }
  const c0 = node(0, 0, 0); placed.push(c0);
  placed.push(node(1, c0.er + (radii[order[1]] + HG), 0));
  let front = [0, 1];
  if (n >= 3) {
    const er2 = radii[order[2]] + HG;
    const t = tangentTo(placed[0], placed[1], er2);
    const c = t ? t[0] : { x: 0, y: c0.er + er2 };
    placed.push(node(2, c.x, c.y)); front = [0, 2, 1];
  }
  function spiralPlace(er) {
    let maxR = 0;
    for (const p of placed) maxR = Math.max(maxR, Math.hypot(p.x, p.y) + p.er);
    const baseR = maxR + er, stepPerTurn = Math.max(er, 4);
    for (let ang = 0; ang < 400000; ang += 0.12) {
      const rad = baseR + (ang / (2 * Math.PI)) * stepPerTurn * 0.5;
      const x = Math.cos(ang) * rad, y = Math.sin(ang) * rad;
      if (!overlapsAny(x, y, er, -1, -1)) return { x, y };
    }
    return { x: baseR + er * 3, y: 0 };
  }
  for (let oi = 3; oi < n; oi++) {
    const er = radii[order[oi]] + HG;
    let best = null;
    for (let m = 0; m < front.length; m++) {
      const ia = front[m], ib = front[(m + 1) % front.length];
      const cand = tangentTo(placed[ia], placed[ib], er);
      if (!cand) continue;
      for (const c of cand) {
        if (overlapsAny(c.x, c.y, er, ia, ib)) continue;
        const score = c.x * c.x + c.y * c.y;
        if (!best || score < best.score) best = { x: c.x, y: c.y, m, score };
      }
    }
    if (!best) best = { ...spiralPlace(er), m: undefined };
    const newIdx = placed.length;
    placed.push(node(oi, best.x, best.y));
    if (best.m === undefined) front.push(newIdx);
    else front.splice(best.m + 1, 0, newIdx);
  }
  for (const p of placed) centers[p.i] = { x: p.x, y: p.y };
  return centers;
}

const boxMap = (nodes) => new Map(nodes.map((n) => [n.id, n]));
const spreadOf = (est, spread) => (spread ? { ...est, L: est.L * spread } : est);

/** The whole arrangement (rules 1 to 4). nodes: [{ id, r, w, h }], edges: [{ source, target }].
 *  Returns { pos: Map id -> {x,y}, est, circles: [{ ids, x, y, r }] }. */
export function initialLayout(nodes, edges, o = {}) {
  const est = spreadOf(o.est || estimate(nodes), o.spread);
  const ids = nodes.map((n) => n.id), boxes = boxMap(nodes), rng = seeded(o.seed ?? 1);
  const adj = adjacency(ids, edges);
  const placed = components(ids, edges).map((c) => placeComponent(c, adj, boxes, est, rng));
  const centers = packCircles(placed.map((p) => p.radius), est.pad * 2);
  const pos = new Map();
  const circles = placed.map((p, i) => {
    const c = centers[i];
    for (const id of p.ids) { const q = p.local.get(id); pos.set(id, { x: q.x + c.x, y: q.y + c.y }); }
    return { ids: p.ids, x: c.x, y: c.y, r: p.radius };
  });
  return { pos, est, circles };
}

/** The mean length of the links between types that have a place (`or` when none do). */
export function meanEdge(edges, pos, or = 120) {
  let sum = 0, n = 0;
  for (const e of edges) {
    const a = pos.get(e.source), b = pos.get(e.target);
    if (!a || !b || e.source === e.target) continue;
    sum += Math.hypot(a.x - b.x, a.y - b.y); n += 1;
  }
  return n ? sum / n : or;
}

/** New types on rings around their parent: the ring spacing the schema's mean link length, neighbours on a ring
 *  no closer than that allows, as many rings as they need. A place something already holds is skipped. The first
 *  ring opens away from what is already around the parent, so a few new types land on the free side. */
export function placeAround(parent, newIds, pos, boxes, unit, est) {
  const at = pos.get(parent);
  const taken = [];
  for (const [id, p] of pos) taken.push(rectOf(p, boxes.get(id), est.pad / 2));
  let ax = 0, ay = 0;
  for (const [id, p] of pos) {
    if (id === parent) continue;
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d > 0 && d < unit * 2.5) { ax += (p.x - at.x) / d; ay += (p.y - at.y) / d; }
  }
  const outward = ax || ay ? Math.atan2(-ay, -ax) : -Math.PI / 2;
  const left = newIds.slice();
  // A schema with big hubs has long links on its far rings: what arrives stays near its parent all the same.
  const spacing = Math.max(Math.min(unit, est.L * 2), est.sep);
  const neighbour = Math.max(est.sep, spacing * 0.8);
  for (let ring = 1; left.length; ring++) {
    const R = spacing * ring;
    const count = Math.max(1, Math.floor((TWO_PI * R) / neighbour));
    const free = [];
    const box = boxes.get(left[0]);
    for (let i = 0; i < count; i++) {
      const a = outward + (i * TWO_PI) / count + (ring % 2 ? 0 : Math.PI / count);
      const p = { x: at.x + R * Math.cos(a), y: at.y + R * Math.sin(a) };
      const r = rectOf(p, box, est.pad / 2);
      if (!taken.some((t) => hit(t, r))) free.push(p);
    }
    if (!free.length) continue;
    // as many as this ring can take, evenly around what is free on it, each clear of the ones just placed
    const want = Math.min(free.length, left.length);
    const tried = new Set();
    for (let i = 0; i < want && left.length; i++) {
      const first = Math.floor((i * free.length) / want);
      const id = left[0];
      const b = boxes.get(id);
      for (let k = 0; k < free.length; k++) {
        const j = (first + k) % free.length;
        if (tried.has(j)) continue;
        const r = rectOf(free[j], b, est.pad / 2);
        tried.add(j);
        if (taken.some((t) => hit(t, r))) continue;
        pos.set(id, { x: free[j].x, y: free[j].y });
        taken.push(r);
        left.shift();
        break;
      }
    }
  }
}

/** A place for a circle of radius r, tangent to a circle already there, as near the middle as is free. */
export function freeSpot(circles, r, gap) {
  if (!circles.length) return { x: 0, y: 0 };
  const big = circles.reduce((m, c) => (c.r > m.r ? c : m), circles[0]);
  let best = null, score = Infinity;
  for (const c of circles) {
    for (let k = 0; k < 24; k++) {
      const a = (k * TWO_PI) / 24, d = c.r + r + gap;
      const p = { x: c.x + d * Math.cos(a), y: c.y + d * Math.sin(a) };
      if (circles.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < o.r + r + gap - 1e-6)) continue;
      const s = (p.x - big.x) ** 2 + (p.y - big.y) ** 2;
      if (s < score) { score = s; best = p; }
    }
  }
  if (best) return best;
  const far = Math.max(...circles.map((c) => Math.hypot(c.x - big.x, c.y - big.y) + c.r));
  return { x: big.x + far + r + gap, y: big.y };
}

/** Where everything new goes, with what is already placed (`known`) left alone (rule 5): what links to something
 *  placed arrives around it, layer by layer, and a new component takes a free place by the circles.
 *  Returns a Map of positions for the new types only; `known` is never written. */
export function arrive(nodes, edges, known, o = {}) {
  const ids = nodes.map((n) => n.id), boxes = boxMap(nodes), est = spreadOf(estimate(nodes), o.spread), rng = seeded(o.seed ?? 1);
  const adj = adjacency(ids, edges);
  const pos = new Map();
  for (const id of ids) { const p = known.get(id); if (p) pos.set(id, { x: p.x, y: p.y }); }
  const unit = meanEdge(edges, pos, est.L);
  const out = new Map();
  const newOnes = new Set(ids.filter((i) => !pos.has(i)));
  let frontier = true;
  while (frontier && newOnes.size) {
    frontier = false;
    const byParent = new Map();
    for (const id of newOnes) {
      let parent = '', most = -1;
      for (const o2 of adj.get(id)) {
        if (!pos.has(o2)) continue;
        const deg = adj.get(o2).size;
        if (deg > most) { most = deg; parent = o2; }
      }
      if (parent) byParent.set(parent, [...(byParent.get(parent) || []), id]);
    }
    for (const [parent, list] of byParent) {
      placeAround(parent, list, pos, boxes, unit, est);
      for (const id of list) { out.set(id, pos.get(id)); newOnes.delete(id); }
      frontier = true;
    }
  }
  if (newOnes.size) {
    const rest = [...newOnes];
    const circles = [];
    const knownIds = ids.filter((i) => pos.has(i));
    for (const c of components(knownIds, edges)) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const id of c) { const r = rectOf(pos.get(id), boxes.get(id)); x0 = Math.min(x0, r.x0); x1 = Math.max(x1, r.x1); y0 = Math.min(y0, r.y0); y1 = Math.max(y1, r.y1); }
      circles.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2 });
    }
    const placed = components(rest, edges).map((c) => placeComponent(c, adj, boxes, est, rng)).sort((a, b) => b.radius - a.radius);
    for (const p of placed) {
      const at = freeSpot(circles, p.radius, est.pad * 2);
      circles.push({ x: at.x, y: at.y, r: p.radius });
      for (const id of p.ids) {
        const q = p.local.get(id), here = { x: q.x + at.x, y: q.y + at.y };
        pos.set(id, here); out.set(id, here);
      }
    }
  }
  return out;
}

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const finitePt = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/**
 * The schema view's entry point: model coordinates for the types that have NO
 * saved position. A type with a saved position is never moved and never
 * returned; the caller renders its saved position verbatim.
 *
 *   types: [{ id, caption?, saved?, was?, frame? }]   saved: the persisted ui.position, or null;
 *                                       was: the retired default it is still on; frame: its template's default
 *                                       (both from schemaPlacement; they place the arrangement, rule 7)
 *   links: [{ source, target }]         the schema's persisted connections
 *
 * Every unsaved type takes its place in the whole schema's arrangement, the
 * same one whether or not other types are saved. So saving a drag moves
 * nothing else: the one exception is an unsaved type whose box a saved type
 * now covers, which is parted from it by the least movement (the saved type is
 * held). Arranging around saved types instead (arrive) would re-place every
 * unsaved type on each save of a single drag.
 *
 * The input is put in a fixed order first (types by id, links by ends), so the
 * answer does not depend on the order the schema was listed in. Returns a Map
 * id -> {x, y}, rounded to whole model units.
 */
export function placeUnsavedTypes(types, links, o = {}) {
  const size = o.size ?? SCHEMA_NODE_SIZE;
  const byId = new Map();
  for (const t of types) if (t && !byId.has(t.id)) byId.set(t.id, t);
  const list = [...byId.values()].sort((a, b) => byText(String(a.id), String(b.id)));
  const nodes = list.map((t) => ({ id: t.id, ...footprint(t.caption != null ? t.caption : t.id, size) }));
  const edges = links.filter((l) => l && l.source != null && l.target != null)
    .map((l) => ({ source: l.source, target: l.target }))
    .sort((a, b) => byText(String(a.source), String(b.source)) || byText(String(a.target), String(b.target)));
  const spread = o.spread ?? schemaSpread(nodes, edges);
  const out = new Map();
  const round = (p) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const pos = new Map();
  for (const [id, p] of initialLayout(nodes, edges, { spread }).pos) pos.set(id, { x: p.x, y: p.y });
  // Rule 7: where a type is still on a retired default, the arrangement goes where that template's types sat: the
  // centre of their defaults onto the centre of their places here. Every type the template has counts (`frame`),
  // moved or not, so a person moving one of them moves nothing else.
  if (list.some((t) => !t.saved && finitePt(t.was))) {
    const frame = list.filter((t) => finitePt(t.frame));
    const mean = (f) => frame.reduce((a, t) => a + f(t), 0) / frame.length;
    const dx = mean((t) => t.frame.x) - mean((t) => pos.get(t.id).x), dy = mean((t) => t.frame.y) - mean((t) => pos.get(t.id).y);
    for (const p of pos.values()) { p.x += dx; p.y += dy; }
  }
  const held = new Set();
  for (const t of list) if (finitePt(t.saved)) { pos.set(t.id, { x: t.saved.x, y: t.saved.y }); held.add(t.id); }
  // A saved position that is not a usable point still renders verbatim (the
  // caller's job); it just isn't something to part others from.
  if (held.size) {
    const ids = list.filter((t) => held.has(t.id) || !t.saved).map((t) => t.id);
    resolveOverlaps(ids, pos, new Map(nodes.map((n) => [n.id, n])), { held });
  }
  for (const t of list) if (!t.saved) out.set(t.id, round(pos.get(t.id)));
  return out;
}

// ── Rule 6: links that share two types get the room their names need.

/** One canvas step between two links that join the same two types (CytoscapeCanvas STYLE control-point-step-size). */
export const FAN_STEP = 40;

/** How far apart a schema's types go: SCHEMA_SPREAD where no two types share more than one link; past that, each further
 *  link between the busiest pair adds three quarters of a fan step to a link's length, which is where the names along
 *  a fan of that many links stop meeting (the agent_memory schema: 5 between Fact and Entity, 3.03 against 1.7). */
export function schemaSpread(nodes, edges) {
  const pairs = new Map();
  for (const e of edges || []) {
    if (!e || e.source === e.target) continue;
    const k = byText(String(e.source), String(e.target)) <= 0 ? `${e.source}\u0000${e.target}` : `${e.target}\u0000${e.source}`;
    pairs.set(k, (pairs.get(k) || 0) + 1);
  }
  const most = Math.max(1, ...pairs.values());
  if (most <= 1) return SCHEMA_SPREAD;
  return SCHEMA_SPREAD + (0.75 * FAN_STEP * (most - 1)) / estimate(nodes).L;
}

// ── Rule 7: retired template defaults.

/** Saved positions that were a template's default and are no longer what that template draws: by type name, the
 *  value as stored. A type still at exactly this place was never moved by anyone, so it is laid out by the rule.
 *  agent_memory: ContextualGraph templates.py's grid before 11-29 (x 200/620/1040, y 120/400/680). */
export const RETIRED_POSITIONS = Object.freeze({
  Episode: { x: 200, y: 120 }, Note: { x: 620, y: 120 }, Link: { x: 1040, y: 120 },
  Entity: { x: 200, y: 400 }, Fact: { x: 620, y: 400 }, Summary: { x: 1040, y: 400 },
  Profile: { x: 200, y: 680 }, Procedure: { x: 620, y: 680 }, Record: { x: 1040, y: 680 },
});

/** What a type's stored position means for the drawing, from its name and the stored value: `saved` (keep it), or
 *  `was` (still on a retired default: lay it out by the rule); and `frame`, its template's retired default whatever
 *  its position now, which places the arrangement where that template's types sat. */
export function schemaPlacement(label, position) {
  const r = Object.prototype.hasOwnProperty.call(RETIRED_POSITIONS, label) ? RETIRED_POSITIONS[label] : null;
  const frame = r ? { x: r.x, y: r.y } : null;
  if (!finitePt(position)) return { saved: null, was: null, frame };
  if (r && r.x === position.x && r.y === position.y) return { saved: null, was: { x: position.x, y: position.y }, frame };
  return { saved: { x: position.x, y: position.y }, was: null, frame };
}

// ── Rule 8: a type's links to itself.

/** Each type's links to itself, aimed into the widest opening between its other links and its own name (which sits
 *  under it), fanned evenly across it, so no loop sits inside another and no loop's name lands on another name.
 *  Sets data.loopDir and data.loopSweep (CSS angles: from 12 o'clock, clockwise) on every self-link element, in place,
 *  from the elements' own positions; returns the elements. */
export function aimLoops(elements) {
  const at = new Map();
  for (const el of elements) if (el && el.data && el.data.kind === 'vertex' && finitePt(el.position)) at.set(el.data.id, el.position);
  const loops = new Map(), out = new Map();
  for (const el of elements) {
    if (!el || !el.data || el.data.kind !== 'edge') continue;
    const { source: s, target: t } = el.data;
    if (s === t) { if (!loops.has(s)) loops.set(s, []); loops.get(s).push(el); continue; }
    for (const [a, b] of [[s, t], [t, s]]) {
      const p = at.get(a), q = at.get(b);
      if (!p || !q || (p.x === q.x && p.y === q.y)) continue;
      if (!out.has(a)) out.set(a, []);
      out.get(a).push(((Math.atan2(q.x - p.x, p.y - q.y) * 180) / Math.PI + 360) % 360);
    }
  }
  for (const [id, mine] of loops) {
    // its name sits under it, so straight down is taken too, a little either side
    const taken = [...new Set([...(out.get(id) || []), 150, 180, 210].map((a) => Math.round(a)))].sort((a, b) => a - b);
    let from = 0, gap = -1;
    taken.forEach((a, i) => {
      const next = i + 1 < taken.length ? taken[i + 1] : taken[0] + 360;
      if (next - a > gap) { gap = next - a; from = a; }
    });
    const step = gap / (mine.length + 1);
    mine.forEach((el, i) => {
      el.data.loopDir = `${Math.round(from + step * (i + 1)) % 360}deg`;
      el.data.loopSweep = `${-Math.round(Math.min(70, Math.max(30, step * 0.8)))}deg`;
    });
  }
  return elements;
}
