// Nothing on anything else, in a schema's drawing: whether a link would pass under a type it doesn't join, or a link's
// name would sit on a type, a type's name or another link's name, and how far a link would have to bow to clear it.
// It is the check a layout is held to, not something applied to it.
//
// Moved to reifyui/graph (0.20) from the HarnessRouter console (memories/graph/untangle.ts), the same logic without
// its types, so every app holds its schema drawings to one check. Sizes are the canvas stylesheet's (CytoscapeCanvas
// STYLE) at `k` times: sizesAt(1) is the canvas at 100%.

const sizesAt = (k) => ({ r: 19 * k, font: 10 * k, nodeText: 140 * k, edgeText: 120 * k });
const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function hitsDisc(b, cx, cy, r) {
  const x = Math.max(b.x0, Math.min(cx, b.x1)), y = Math.max(b.y0, Math.min(cy, b.y1));
  return (x - cx) ** 2 + (y - cy) ** 2 < r * r;
}
// text widths as the canvas sets them (its system sans, weight 600 for a type's name, 500 for a link's)
const NODE_CHAR = 0.6, EDGE_CHAR = 0.56;
/** A type's name under it: as wide as its longest line (wrapped at its widest), with its soft background around it. */
function nameBox(n, s) {
  const lines = n.caption.split("\n").filter(Boolean);
  if (!lines.length) return null;
  const w = Math.min(Math.max(...lines.map((l) => l.length)) * s.font * NODE_CHAR, s.nodeText) + 8;
  const rows = lines.reduce((t, l) => t + Math.max(1, Math.ceil(l.length * s.font * NODE_CHAR / s.nodeText)), 0);
  const top = n.y + s.r + 6 - 4;
  return { x0: n.x - w / 2, y0: top, x1: n.x + w / 2, y1: top + rows * s.font * 1.25 + 8 };
}
/** The middle of a link bowed by `d`, its direction there, and points along it. */
function along(a, b, d) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const cx = (a.x + b.x) / 2 + nx * d, cy = (a.y + b.y) / 2 + ny * d;
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, u = 1 - t;
    pts.push([u * u * a.x + 2 * u * t * cx + t * t * b.x, u * u * a.y + 2 * u * t * cy + t * t * b.y]);
  }
  const mid = pts[12];
  return { mid, angle: Math.atan2(dy, dx), pts, len };
}
function linkName(e, mid, angle, s) {
  if (!e.caption) return null;
  const w = Math.min(e.caption.length * s.font * EDGE_CHAR, s.edgeText) + 6, h = s.font + 6;
  return { cx: mid[0], cy: mid[1], hw: w / 2, hh: h / 2, ux: Math.cos(angle), uy: Math.sin(angle) };
}
const corners = (t) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [
  t.cx + a * t.hw * t.ux - b * t.hh * t.uy,
  t.cy + a * t.hw * t.uy + b * t.hh * t.ux
]);
const boxCorners = (b) => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
function apart(p, q, axes) {
  return axes.some(([ax, ay]) => {
    const pr = p.map(([x, y]) => x * ax + y * ay), qr = q.map(([x, y]) => x * ax + y * ay);
    return Math.max(...pr) <= Math.min(...qr) || Math.max(...qr) <= Math.min(...pr);
  });
}
const axesOf = (t) => [[t.ux, t.uy], [-t.uy, t.ux]];
const nameOnBox = (t, b) => !apart(corners(t), boxCorners(b), [[1, 0], [0, 1], ...axesOf(t)]);
const nameOnName = (t, o) => !apart(corners(t), corners(o), [...axesOf(t), ...axesOf(o)]);
function nameOnDisc(t, x, y, r) {
  const dx = x - t.cx, dy = y - t.cy;
  const lx = dx * t.ux + dy * t.uy, ly = -dx * t.uy + dy * t.ux;
  const qx = Math.max(-t.hw, Math.min(lx, t.hw)), qy = Math.max(-t.hh, Math.min(ly, t.hh));
  return (lx - qx) ** 2 + (ly - qy) ** 2 < r * r;
}
/** How far each link bows (absent: straight), and how many clashes no bow could clear (types on each other, names on
 *  types, a link nothing could route clear). Links between the same two types more than once, and a type's link to
 *  itself, are the canvas's to curve, and are left as they are. nodes: [{id, x, y, caption}], edges: [{id, source,
 *  target, caption}], s: sizesAt(k). */
function untangle(nodes, edges, s) {
  const at = new Map(nodes.map((n) => [n.id, n]));
  const names = new Map(nodes.map((n) => [n.id, nameBox(n, s)]));
  let clashes = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j], na = names.get(a.id), nb = names.get(b.id);
      if (Math.hypot(a.x - b.x, a.y - b.y) < 2 * s.r + 4) clashes++;
      else if (na && hitsDisc(na, b.x, b.y, s.r) || nb && hitsDisc(nb, a.x, a.y, s.r) || na && nb && hit(na, nb)) clashes++;
    }
  }
  const pair = (e) => [e.source, e.target].sort().join("\0");
  const many = /* @__PURE__ */ new Map();
  for (const e of edges) many.set(pair(e), (many.get(pair(e)) || 0) + 1);
  const placed = [];
  const bows = /* @__PURE__ */ new Map();
  const step = s.r;
  for (const e of edges) {
    const a = at.get(e.source), b = at.get(e.target);
    if (!a || !b || e.source === e.target || (many.get(pair(e)) || 0) > 1) continue;
    const cost = (d) => {
      const g = along(a, b, d);
      let n = 0;
      for (const o of nodes) {
        if (o.id === a.id || o.id === b.id) continue;
        if (g.pts.some(([x, y]) => Math.hypot(x - o.x, y - o.y) < s.r + 2)) n++;
      }
      const box = linkName(e, g.mid, g.angle, s);
      if (box) {
        for (const o of nodes) {
          if (nameOnDisc(box, o.x, o.y, s.r + 1)) n++;
          const nb = names.get(o.id);
          if (nb && nameOnBox(box, nb)) n++;
        }
        for (const p of placed) if (nameOnName(box, p)) n++;
      }
      return { n, box };
    };
    let best = { d: 0, ...cost(0) };
    for (let i = 1; best.n && i <= 8; i++) {
      for (const d of [i * step, -i * step]) {
        const c = cost(d);
        if (c.n < best.n) best = { d, ...c };
        if (!best.n) break;
      }
    }
    if (best.d) bows.set(e.id, best.d);
    clashes += best.n;
    if (best.box) placed.push(best.box);
  }
  return { bows, clashes };
}
export {
  sizesAt,
  untangle
};
