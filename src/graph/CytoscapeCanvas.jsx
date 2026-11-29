// The Cytoscape canvas the schema and data views draw on, moved from the AgentStudio studio
// (frontend/src/studio/components/CytoscapeCanvas.jsx) with its behaviour and its ref API intact
// (getCy, pinPositionsAndSkipLayout, anchorMetrics, componentRingRefine, ...: the data explorer
// and the ContextualGraph thumbnails drive the canvas through them).
//
// What changed in the move: cytoscape and its two extensions are optional peers the APP brings
// (`import 'reifyui/graph-cytoscape'` once, or configureCytoscape(); see cytoscapeLoader.js)
// instead of imports at the top of this file, and two additive props (`nodesDraggable`,
// `onCyReady`). With the library registered before the first canvas, a canvas mounts
// synchronously exactly as before; one that mounts earlier waits for it.
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadCytoscape, loadedCytoscape } from './cytoscapeLoader.js';

let _warnedNoCytoscape = false;

// Honor the OS reduced-motion preference: layout/glide animations become
// instant placements. Module-level (read once) — the preference rarely flips
// mid-session, and every layout config below reads this same constant.
const REDUCED_MOTION = typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Shared Cytoscape canvas used by both schema and data graphs.
 *
 * - `elements` is a plain array of `{ data, position?, classes? }`.
 * - `layout` is either:
 *     - `"preset"` — honors `position` on each node (used for the schema
 *       view where label positions are deterministic / saved).
 *     - `"fcose"` (default) — uses the force config below. The numeric
 *       parameters come straight from stanford-sis/web/.../knowledge-graph.tsx
 *       which was tuned to produce well-separated clusters: high
 *       nodeRepulsion + low gravity + short idealEdgeLength means
 *       intra-cluster edges win and bridges between clusters get
 *       overpowered, so the layout fans out instead of collapsing.
 *
 * Lifecycle follows the healthcare-agent pattern:
 *   - mount cy once (empty)
 *   - diff-sync elements on prop change
 *   - persist drag positions to a ref-held Map
 *   - ResizeObserver -> cy.resize() so parent split-pane drags don't clip
 *   - on unmount: stop running layout, stop cy, destroy
 */

// AdminPortal palette — keep this in lockstep with frontend-shared tokens.
// Each node-label gets a (fill, ring) pair. Unknown labels hash into PALETTE.
// (Lives in labelColors.js so the element builder needs no canvas; re-exported here so the
// studio's `import { colorFor } from '.../CytoscapeCanvas.jsx'` shape keeps working.)
export { LABEL_COLORS, colorFor } from './labelColors.js';

// Stanford-sis fCoSE config — verbatim from
// stanford-sis/web/src/components/sis/knowledge-graph.tsx runLayout()
// (~ lines 416–443). Used on the first full layout pass.
export const FCOSE_LAYOUT = {
  name: 'fcose',
  quality: 'proof',
  animate: !REDUCED_MOTION,
  animationDuration: 1200,
  animationEasing: 'ease-out',
  fit: true,
  padding: 80,
  randomize: true,
  idealEdgeLength: 120,
  edgeElasticity: 0.45,
  nestingFactor: 0.1,
  gravity: 0.15,
  gravityRange: 3.8,
  gravityCompound: 0.5,
  gravityRangeCompound: 1.5,
  numIter: 10000,
  tile: true,
  packComponents: false,
  nodeSeparation: 120,
  nodeRepulsion: 8500,
  uniformNodeDimensions: true,
  initialEnergyOnIncremental: 0.3,
};

// Incremental layout — stanford-sis knowledge-graph.tsx ~ lines 518–554.
// Run after `cy.add(newEles)` with all PRE-EXISTING nodes locked so
// they don't drift while the new nodes settle. Very low numIter +
// weak edgeElasticity keep new nodes close to their seeded positions.
export const FCOSE_LAYOUT_INCREMENTAL = {
  name: 'fcose',
  quality: 'default',
  animate: !REDUCED_MOTION,
  animationDuration: 500,
  animationEasing: 'ease-out',
  fit: false,
  randomize: false,
  idealEdgeLength: 85,
  edgeElasticity: 0.05,
  gravity: 0.0,
  gravityRange: 1.2,
  gravityRangeCompound: 1.0,
  gravityCompound: 0.25,
  numIter: 5,
  tile: false,
  initialEnergyOnIncremental: 0.05,
  nodeSeparation: 85,
  nodeRepulsion: 80000,
  uniformNodeDimensions: true,
};

// Pack circles so the LARGEST is centered and the rest are tangent-packed around
// it (d3-pack-style front chain): each new circle is placed tangent to two front
// circles at the candidate nearest the global center that overlaps nothing.
// Input: array of radii. Output: array of {x,y} centers, SAME order, no overlap
// (a GAP is kept between circles). Used by componentRingRefine to lay out each
// connected component's bounding circle. (Verified no-overlap; compactness ~1.17
// on the realistic case.)
function packCircles(radii, gap = 14) {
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

// Stylesheet — AdminPortal palette, light surface.
const STYLE = [
  {
    selector: 'node',
    style: {
      // The whole disk is the stored color; no default border. Selection
      // is the only thing that draws a border.
      'background-color': 'data(color)',
      'border-width': 0,
      label: 'data(caption)',
      // Slate-600 -- matches the edge label color so node and edge text
      // read at the same visual weight.
      color: '#475569',
      // Node + edge labels MUST share font-size AND min-zoomed-font-size so they
      // appear/disappear at the exact same zoom (threshold = min-zoomed/font =
      // 6/10 = 0.6). Any divergence makes one fade before the other.
      'font-size': 10,
      'font-weight': 600,
      'font-family': '-apple-system, BlinkMacSystemFont, Inter, "Segoe UI", Roboto, sans-serif',
      'text-valign': 'bottom',
      'text-halign': 'center',
      'text-margin-y': 6,
      'text-wrap': 'wrap',
      'text-max-width': 140,
      'line-height': 1.25,
      'text-background-color': '#FFFFFF',
      'text-background-opacity': 0.8,
      'text-background-padding': 4,
      'text-background-shape': 'roundrectangle',
      // No border on labels -- the soft white background is enough.
      'text-border-width': 0,
      width: 38,
      height: 38,
      'min-zoomed-font-size': 6,
    },
  },
  {
    // Only apply the icon image to nodes that actually carry an iconUrl
    // -- mappers on an empty/undefined value throw at parse time.
    selector: 'node[iconUrl]',
    style: {
      'background-image': 'data(iconUrl)',
      'background-fit': 'none',
      'background-clip': 'node',
      'background-image-opacity': 1,
      'background-image-containment': 'inside',
      'background-position-x': '50%',
      'background-position-y': '50%',
      // Use fixed px width so the glyph sits comfortably inside the
      // 38px disk regardless of how Cytoscape interprets percentages.
      'background-width': 18,
      'background-height': 18,
    },
  },
  {
    // Cytoscape's default :active state paints a grey overlay disc on press —
    // off-brand noise; selection styling is the only press feedback we want.
    selector: ':active',
    style: { 'overlay-opacity': 0 },
  },
  {
    selector: 'node:selected',
    style: {
      // Selection ring sits OUTSIDE the disk so the colored fill stays
      // intact. Brand color so it's unambiguous which node is selected.
      'border-width': 3,
      'border-color': '#42309C',
      'border-opacity': 1,
    },
  },
  {
    selector: 'node.dim',
    style: { opacity: 0.25 },
  },
  {
    // Full-perimeter connect affordance: hovering the rim lights the WHOLE
    // border with a soft brand glow (drawn as an underlay ring behind the
    // disk, so the fill/icon stay intact). Signals "press anywhere on this
    // rim and drag to link".
    selector: 'node.eh-rim',
    style: {
      'underlay-color': '#42309C',
      'underlay-opacity': 0.18,
      'underlay-padding': 7,
      'underlay-shape': 'ellipse',
    },
  },
  {
    selector: 'edge',
    style: {
      width: 1.4,
      // Color is sourced from edge data so live preview / saved edits
      // flow through. buildSchemaElements always sets `lineColor` (grey
      // when no override exists) so the data() mapper never resolves to
      // null. Using a selector-matched override fails to re-evaluate
      // when the attribute is added after mount.
      'line-color': 'data(lineColor)',
      'target-arrow-color': 'data(lineColor)',
      'target-arrow-shape': 'triangle',
      'arrow-scale': 0.9,
      'curve-style': 'bezier',
      'control-point-step-size': 40,
      opacity: 0.85,
      label: 'data(caption)',
      // Match node labels exactly (font-size + min-zoomed-font-size) so node and
      // edge captions hide/show at the identical zoom threshold (0.6).
      'font-size': 10,
      'min-zoomed-font-size': 6,
      'font-weight': 500,
      color: '#475569',
      'text-background-color': '#FFFFFF',
      'text-background-opacity': 0.92,
      'text-background-padding': 2,
      'text-background-shape': 'roundrectangle',
      'text-rotation': 'autorotate',
      // Long relationship names ellipsize (native "…") instead of running long
      // under the rotated edge or hard-clipping. Matches the node-label intent.
      'text-wrap': 'ellipsis',
      'text-max-width': 120,
    },
  },
  {
    // A type's link to itself, aimed into its own free side (schemaLayout.js aimLoops): each loop in its own
    // direction, so none sits inside another, and its name level, beyond the loop.
    selector: 'edge[loopDir]',
    style: {
      'loop-direction': 'data(loopDir)',
      'loop-sweep': 'data(loopSweep)',
      'control-point-step-size': 52,
      'text-rotation': 'none',
    },
  },
  {
    // Draft (not-yet-saved) schema connection — dashed + brand tint so the
    // pending edge reads as a preview until the user clicks Save.
    selector: 'edge.preview',
    style: {
      'line-style': 'dashed',
      'line-dash-pattern': [6, 4],
      'line-color': '#42309C',
      'target-arrow-color': '#42309C',
      opacity: 0.9,
    },
  },
  {
    selector: 'edge:selected',
    style: {
      width: 2.4,
      'line-color': '#42309C',
      'target-arrow-color': '#42309C',
      color: '#332578',
      opacity: 1,
    },
  },
  // ── Drag-to-connect (cytoscape-edgehandles) ─────────────────────────────
  // The in-flight ghost edge + the snapped preview read as a pending link:
  // dashed brand line, no caption yet (the label is asked for on drop).
  // These selectors sit AFTER the base edge rules so they override the
  // data(lineColor)/data(caption) mappers, which the ghost edge lacks.
  //
  // CRITICAL: every edge-preview rule is EDGE-scoped (`edge.eh-*`). In a
  // SELF-LOOP draw (drag a node's rim back onto itself) edgehandles puts the
  // `eh-preview` / `eh-preview-active` classes on the SOURCE NODE too — a
  // class-only `.eh-preview` selector would then apply the edge's `width: 1.6`
  // to the node, collapsing the disk to a 1.6px vertical bar. Scoping to
  // `edge.` keeps the node a full circle while its loop preview draws.
  {
    selector: 'edge.eh-ghost-edge, edge.eh-preview',
    style: {
      width: 1.6,
      'line-style': 'dashed',
      'line-dash-pattern': [6, 4],
      'line-color': '#42309C',
      'target-arrow-color': '#42309C',
      'target-arrow-shape': 'triangle',
      'curve-style': 'bezier',
      label: '',
      opacity: 0.9,
    },
  },
  // Once the preview snaps onto a target, hide the free-floating ghost.
  {
    selector: 'edge.eh-ghost-edge.eh-preview-active',
    style: { opacity: 0 },
  },
  // Endpoints of the in-flight draw get the brand ring (node-scoped).
  {
    selector: 'node.eh-source, node.eh-target, node.eh-presumptive-target',
    style: { 'border-width': 3, 'border-color': '#42309C', 'border-opacity': 1 },
  },
  // Edgehandles' own invisible helper node (it anchors the ghost edge).
  {
    selector: 'node.eh-ghost-node',
    style: { 'background-opacity': 0, 'border-width': 0, width: 1, height: 1, label: '' },
  },
];

// The canvas's ref API, built over the component's refs (a function of its own so it can be
// checked without mounting a canvas). Every method is a no-op (or null) while cy is not mounted.
export function createCanvasApi({ cyRef, layoutRef, positionsRef }) {
  return {
    getCy: () => cyRef.current,
    runIncrementalLayout({ anchorId, newNodeIds, opts } = {}) {
      const cy = cyRef.current;
      if (!cy) return;
      const { FCOSE_LAYOUT_INCREMENTAL: _i } = {}; // pull below
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      const finalOpts = Object.assign({}, opts || {});
      // Lock every node we're NOT introducing this pass so they stay put.
      const lockedIds = new Set();
      cy.nodes().forEach((n) => {
        const id = n.id();
        if (!newNodeIds || !newNodeIds.includes(id)) {
          n.lock(); lockedIds.add(id);
        }
      });
      // If an anchor is supplied, seed new nodes in a fan around it.
      if (anchorId && newNodeIds && newNodeIds.length) {
        const anchor = cy.getElementById(anchorId);
        const ap = anchor && anchor.length ? anchor.position() : { x: 0, y: 0 };
        const R = 240;
        newNodeIds.forEach((id, i) => {
          const n = cy.getElementById(id);
          if (n && n.length) {
            const theta = (2 * Math.PI * i) / Math.max(1, newNodeIds.length);
            n.position({ x: ap.x + R * Math.cos(theta), y: ap.y + R * Math.sin(theta) });
          }
        });
      }
      try { layoutRef.current && layoutRef.current.stop(); } catch {}
      const lay = cy.layout(Object.assign(
        {},
        // imported at top of file
        FCOSE_LAYOUT_INCREMENTAL,
        finalOpts,
      ));
      layoutRef.current = lay;
      lay.one('layoutstop', () => {
        lockedIds.forEach((id) => {
          const n = cy.getElementById(id);
          if (n && n.length) n.unlock();
        });
      });
      lay.run();
    },
    fit() {
      const cy = cyRef.current;
      if (cy) try { cy.fit(undefined, 40); } catch {}
    },
    // Pre-stash SEED positions for nodes that are about to be added.
    // The sync useEffect will set each new node to its seeded
    // position before the fcose-incremental pass runs, so fcose
    // starts from those positions rather than scattering. Existing
    // nodes are not touched (the sync only applies positionsRef to
    // toAdd ids). For callers that want ZERO iterations (e.g.
    // restore-from-collapse), pass skipLayout=true and the next
    // sync will return before dispatching fcose.
    pinPositionsAndSkipLayout(positionsByKey, skipLayout = false) {
      const cy = cyRef.current;
      if (!cy) return;
      for (const [k, pos] of Object.entries(positionsByKey || {})) {
        positionsRef.current.set(k, pos);
      }
      if (skipLayout) cy.scratch('_skipNextLayout', true);
    },
    // Anchor position (in cy coordinates) for an existing node, plus
    // its radius. Lets the page compute a concentric-ring layout
    // around it before pinning the neighbors back.
    anchorMetrics(id) {
      const cy = cyRef.current;
      if (!cy) return null;
      const n = cy.getElementById(id);
      if (!n || !n.length) return null;
      const p = n.position();
      const w = n.outerWidth();
      const h = n.outerHeight();
      return { x: p.x, y: p.y, radius: Math.max(w, h) / 2 };
    },
    // Centroid of every node currently on canvas EXCEPT the given
    // anchor — used to derive the "outward" direction so new neighbors
    // can be biased away from existing clusters instead of being
    // dropped into the middle of them.
    nodeCentroidExcluding(excludeId) {
      const cy = cyRef.current;
      if (!cy) return null;
      let sx = 0, sy = 0, n = 0;
      cy.nodes().forEach((node) => {
        if (excludeId && node.id() === excludeId) return;
        const p = node.position();
        sx += p.x; sy += p.y; n += 1;
      });
      if (n === 0) return null;
      return { x: sx / n, y: sy / n };
    },
    // Re-layout the WHOLE canvas by connected component, then let fcose settle.
    // Per component: the highest-degree node anchors the cluster center and BFS
    // distance from it puts nodes on concentric rings (ring k at radius k·RING)
    // — that's the component's "occupied space". We then compute each component's
    // bounding circle (centroid + radius; a singleton's radius = ideal edge
    // length) and CIRCLE-PACK those bounding circles (largest centered, the rest
    // tangent-packed around it via packCircles — no overlap, compact). Finally a
    // short fcose pass (randomize:false, no gravity) relaxes residual tension
    // without disturbing the packing.
    componentRingRefine() {
      const cy = cyRef.current;
      if (!cy || cy.nodes().length === 0) return;
      cy.nodes().unlock();   // an interrupted incremental pass may have left locks
      const RING = 110;        // radial gap between BFS layers
      const NODE_PAD = 36;     // node visual radius padding inside a bounding circle
      const IDEAL_EDGE = 110;  // a single-node component's bounding radius
      const comps = cy.elements().components().map((comp) => {
        const nodes = comp.nodes();
        let center = nodes[0];
        nodes.forEach((nn) => { if (nn.degree(false) > center.degree(false)) center = nn; });
        // Radial-TREE layout: build a BFS spanning tree from the center, then give
        // each node an angular WEDGE sized by its subtree's leaf count. A node's
        // children get sub-wedges WITHIN the parent's wedge, so they fan straight
        // OUT along the center→parent direction (ring 3+ no longer drifts
        // clockwise — children sit radially beyond their parent).
        const inComp = new Set(nodes.map((nn) => nn.id()));
        const children = {}; nodes.forEach((nn) => { children[nn.id()] = []; });
        const depthOf = { [center.id()]: 0 };
        const visited = new Set([center.id()]);
        const queue = [center.id()];
        while (queue.length) {
          const uid = queue.shift();
          cy.getElementById(uid).neighborhood().nodes().forEach((v) => {
            const vid = v.id();
            if (inComp.has(vid) && !visited.has(vid)) {
              visited.add(vid); children[uid].push(vid); depthOf[vid] = depthOf[uid] + 1; queue.push(vid);
            }
          });
        }
        const weight = {};
        const computeWeight = (id) => {
          if (!children[id].length) { weight[id] = 1; return 1; }
          let w = 0; children[id].forEach((c) => { w += computeWeight(c); });
          weight[id] = w; return w;
        };
        computeWeight(center.id());
        const local = {};
        const assign = (id, a0, a1) => {
          const depth = depthOf[id]; const mid = (a0 + a1) / 2; const r = depth * RING;
          local[id] = depth === 0 ? { x: 0, y: 0 } : { x: r * Math.cos(mid), y: r * Math.sin(mid) };
          let a = a0; const wsum = weight[id] || 1;
          children[id].forEach((c) => { const span = (a1 - a0) * (weight[c] / wsum); assign(c, a, a + span); a += span; });
        };
        assign(center.id(), -Math.PI / 2, 3 * Math.PI / 2);  // start the spread at the top
        // Geometric center + bounding-circle radius of this component's layout.
        const ids = Object.keys(local);
        let sx = 0, sy = 0; ids.forEach((id) => { sx += local[id].x; sy += local[id].y; });
        const ctr = { x: sx / ids.length, y: sy / ids.length };
        let radius = 0; ids.forEach((id) => { radius = Math.max(radius, Math.hypot(local[id].x - ctr.x, local[id].y - ctr.y)); });
        radius = ids.length === 1 ? IDEAL_EDGE : radius + NODE_PAD;
        return { local, ctr, radius };
      });
      // Pack the bounding circles: largest centered, rest tangent-packed around,
      // with ~0.5·idealEdge of breathing room between connected components.
      const centers = packCircles(comps.map((c) => c.radius), 0.5 * IDEAL_EDGE);
      // Translate each component so its centroid lands on its packed center.
      comps.forEach((c, i) => {
        const off = { x: centers[i].x - c.ctr.x, y: centers[i].y - c.ctr.y };
        for (const [id, pos] of Object.entries(c.local)) {
          const node = cy.getElementById(id);
          if (node && node.length) node.position({ x: pos.x + off.x, y: pos.y + off.y });
        }
      });
      // Brief fcose settle — NO gravity (the packing already compacted; gravity
      // would collapse the packed circles into each other) and few iterations so
      // it relaxes overlaps/edges without disturbing the packing.
      try { layoutRef.current && layoutRef.current.stop(); } catch {}
      const lay = cy.layout({
        ...FCOSE_LAYOUT_INCREMENTAL,
        randomize: false,
        animate: !REDUCED_MOTION,
        fit: true,
        padding: 60,
        numIter: 25,
        gravity: 0,
        nodeRepulsion: 4500,    // gentle — just resolve residual overlaps (the
        idealEdgeLength: RING,  // base config's 80000 would blow the packing apart)
        edgeElasticity: 0.1,
        nodeSeparation: 40,
        packComponents: false,
        tile: false,
        initialEnergyOnIncremental: 0.1,
      });
      layoutRef.current = lay;
      lay.run();
    },
  };
}

const CytoscapeCanvas = forwardRef(function CytoscapeCanvas({
  elements,
  layout = 'fcose',
  selectedId,
  onTapNode,
  onTapEdge,
  onDblTapNode,
  onDblTapEdge,
  onContextMenuNode,
  onBackgroundTap,
  onNodeDragEnd,
  onNodeGrab,          // optional: user pressed a node (start of a drag)
  onNodeDrag,          // optional: coarse in-drag positions (throttled ~120ms)
  onNodeFree,          // optional: user released a node (fires even without movement)
  edgeDrawEnabled = false,   // drag-to-connect: hovering a node arms its whole rim
  onEdgeDraw,          // (sourceId, targetId, renderedPos) after a successful draw
  animatePositions = false,   // glide existing nodes to incoming positions (collab)
  badges,              // { [nodeId]: number } — render a count badge top-right of each
  frozen = false,
  background = '#FAFBFD',
  className,
  style,
  // Optional accessibility hooks (additive — omitted props change nothing):
  ariaLabel,           // wrapper gets role="img" + this label (content summary)
  onCanvasKeyDown,     // wrapper becomes tabbable and forwards keydown events
  // Additive (omitted = before the move):
  nodesDraggable = true,     // false: no node can be grabbed or moved (read-only views)
  onCyReady,           // (cy, {late}) once the instance exists; late = cytoscape registered after the first commit
}, ref) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const layoutRef = useRef(null);
  const positionsRef = useRef(new Map());
  const hasFitRef = useRef(false);
  // Bumped when the instance arrives AFTER the first commit (cytoscape was not registered yet), so
  // the sync / selection / handler effects below run again against it. A canvas whose library is
  // already registered mounts in the first commit and never bumps it: same effect runs as before.
  const [cyGen, setCyGen] = useState(0);
  const onCyReadyRef = useRef(onCyReady);
  onCyReadyRef.current = onCyReady;
  // Mirrors the `frozen` prop on a ref so the long-lived ResizeObserver
  // callback can read the latest value without being re-registered.
  const frozenRef = useRef(frozen);
  // ── Drag-to-connect (edgehandles) state ─────────────────────────────────
  // Full-perimeter model: hovering a node lights its whole rim (a glow ring),
  // and pressing on the rim band + dragging starts the edgehandles draw from
  // ANY point on the border — not a single top dot. Pressing the inner body
  // still moves the node. The eh instance is created once at mount and stays
  // inert until eh.start() fires from the rim mousedown. Refs mirror the
  // in-draw flag + the currently-armed rim node so the long-lived cy listeners
  // read fresh state without re-registering.
  const ehRef = useRef(null);
  const ehDrawingRef = useRef(false);
  const rimNodeRef = useRef(null);   // cy node whose rim the pointer is over (armed to draw)

  // Mount the cy instance once: right away when cytoscape is registered, else when it is.
  useEffect(() => {
    let dead = false;
    let teardown = null;
    const start = (cytoscape, late) => {
      if (dead || !containerRef.current) return;
      teardown = mountCy(cytoscape);
      if (late) setCyGen((g) => g + 1);
      if (onCyReadyRef.current) onCyReadyRef.current(cyRef.current, { late });
    };
    const loaded = loadedCytoscape();
    if (loaded) start(loaded, false);
    else {
      if (!_warnedNoCytoscape) {
        _warnedNoCytoscape = true;
        console.warn("[graph-canvas] waiting for cytoscape: add `import 'reifyui/graph-cytoscape'` (or call configureCytoscape) before the first canvas mounts");
      }
      loadCytoscape().then((c) => start(c, true));
    }
    return () => { dead = true; if (teardown) teardown(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function mountCy(cytoscape) {
    const cy = cytoscape({
      container: containerRef.current,
      elements: [],
      style: STYLE,
      layout: { name: 'preset' },
      wheelSensitivity: 0.25,
      minZoom: 0.1,
      maxZoom: 4,
      // Don't pixelate labels when zoomed out.
      textureOnViewport: false,
      pixelRatio: window.devicePixelRatio || 1,
    });
    cyRef.current = cy;

    // Debounce single-tap so a dbltap can cancel it. Cytoscape fires
    // `tap` AND `dbltap` on a double-click — without this guard, double-
    // clicking would both open the detail panel (from tap) and expand
    // neighbors (from dbltap). 250ms matches the OS double-click window.
    const TAP_DELAY_MS = 250;
    let pendingTap = null;
    const cancelPendingTap = () => {
      if (pendingTap) { clearTimeout(pendingTap); pendingTap = null; }
    };
    cy.on('tap', 'node', (e) => {
      const id = e.target.id();
      const data = e.target.data();
      cancelPendingTap();
      pendingTap = setTimeout(() => {
        pendingTap = null;
        onTapNode && onTapNode(id, data);
      }, TAP_DELAY_MS);
    });
    cy.on('tap', 'edge', (e) => {
      const id = e.target.id();
      const data = e.target.data();
      cancelPendingTap();
      pendingTap = setTimeout(() => {
        pendingTap = null;
        onTapEdge && onTapEdge(id, data);
      }, TAP_DELAY_MS);
    });
    cy.on('dbltap', 'node', (e) => {
      cancelPendingTap();
      onDblTapNode && onDblTapNode(e.target.id(), e.target.data());
    });
    cy.on('dbltap', 'edge', (e) => {
      cancelPendingTap();
      onDblTapEdge && onDblTapEdge(e.target.id(), e.target.data());
    });
    cy.on('tap', (e) => {
      if (e.target === cy) {
        cancelPendingTap();
        onBackgroundTap && onBackgroundTap();
      }
    });
    // Right-click on a node — emit screen coords so the page can render
    // a context menu absolutely positioned over the canvas.
    cy.on('cxttap', 'node', (e) => {
      cancelPendingTap();
      const fn = cy.scratch('_onContextMenuNode');
      if (!fn) return;
      const id = e.target.id();
      const data = e.target.data();
      // originalEvent gives us viewport coords; fall back to cy renderedPos.
      const oe = e.originalEvent;
      let x, y;
      if (oe && typeof oe.clientX === 'number') {
        x = oe.clientX; y = oe.clientY;
      } else {
        const r = containerRef.current.getBoundingClientRect();
        const rp = e.target.renderedPosition();
        x = r.left + rp.x; y = r.top + rp.y;
      }
      fn(id, data, { x, y });
    });
    // Suppress the browser context menu inside the canvas.
    if (containerRef.current) {
      containerRef.current.addEventListener('contextmenu', (ev) => ev.preventDefault());
    }
    cy.on('dragfree', 'node', (e) => {
      const n = e.target;
      const p = n.position();
      positionsRef.current.set(n.id(), p);
      // Always call the latest handler — the ref bypasses the stale-closure
      // problem from registering the listener once on mount.
      const fn = cy.scratch('_onNodeDragEnd');
      if (fn) fn(n.id(), { x: p.x, y: p.y }, n.data());
    });
    // Drag presence hooks (collab hosts): grab = drag start, drag = coarse
    // in-flight positions (throttled), free = release (fires even when the
    // node never moved, so a held awareness state always clears).
    cy.on('grab', 'node', (e) => {
      const fn = cy.scratch('_onNodeGrab');
      if (fn) { const p = e.target.position(); fn(e.target.id(), { x: p.x, y: p.y }); }
    });
    let lastDragEmit = 0;
    cy.on('drag', 'node', (e) => {
      const fn = cy.scratch('_onNodeDrag');
      if (!fn) return;
      const now = Date.now();
      if (now - lastDragEmit < 120) return;
      lastDragEmit = now;
      const p = e.target.position();
      fn(e.target.id(), { x: p.x, y: p.y });
    });
    cy.on('free', 'node', (e) => {
      const fn = cy.scratch('_onNodeFree');
      if (fn) { const p = e.target.position(); fn(e.target.id(), { x: p.x, y: p.y }); }
    });

    // Drag-to-connect. The extension is inert until the rim mousedown calls
    // eh.start(node): from there it draws the dashed ghost edge, snaps onto
    // candidate targets, and completes on mouseup over one. Self-loops are
    // allowed (canConnect always true — the schema popover decides validity),
    // and releasing over empty canvas cancels cleanly (ehcancel → no-op).
    let eh = null;
    try {
      eh = cy.edgehandles({
        canConnect: () => true,
        edgeParams: () => ({ data: {} }),
        snap: true,
        snapThreshold: 28,
        snapFrequency: 15,
        noEdgeEventsInDraw: true,
        disableBrowserGestures: true,
      });
    } catch { /* extension unavailable — the dialog path still works */ }
    ehRef.current = eh;
    cy.on('ehstart', () => { ehDrawingRef.current = true; });
    cy.on('ehstop', () => { ehDrawingRef.current = false; });
    cy.on('ehcomplete', (e, sourceNode, targetNode, addedEdge) => {
      // The drawn edge is a placeholder — remove it; the caller persists the
      // schema change and the element sync re-renders the real edge.
      try { addedEdge && addedEdge.remove(); } catch {}
      const fn = cy.scratch('_onEdgeDraw');
      if (!fn) return;
      const rp = targetNode.renderedPosition();
      fn(sourceNode.id(), targetNode.id(), { x: rp.x, y: rp.y });
    });
    // The draw starts on a cy mousedown, and a mouseup that never crosses the
    // canvas (released off-node on empty space, or outside the graph) would
    // otherwise leave the gesture hanging — end it from the window.
    const onWinMouseUp = () => { try { eh && eh.stop(); } catch {} };
    window.addEventListener('mouseup', onWinMouseUp);

    // On container resize: when the parent signals `frozen` (e.g. the
    // user is dragging the middle divider) we skip cy.resize() AND
    // cy.fit() entirely — even cy.resize() costs a layout pass and
    // visibly stutters at high frame rates. The frozen→unfrozen
    // transition is handled in a separate useEffect below: that's when
    // we do a single resize + fit to catch up to the final geometry.
    const ro = new ResizeObserver(() => {
      if (frozenRef.current) return;
      try { cy.resize(); } catch {}
    });
    ro.observe(containerRef.current);

    return () => {
      window.removeEventListener('mouseup', onWinMouseUp);
      try { ro.disconnect(); } catch {}
      try { eh && eh.destroy(); } catch {}
      try { layoutRef.current && layoutRef.current.stop(); } catch {}
      try { cy.stop(true, true); } catch {}
      try { cy.destroy(); } catch {}
      cyRef.current = null;
      ehRef.current = null;
      layoutRef.current = null;
    };
  }

  // Sync elements + run layout when props change.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    const incomingIds = new Set((elements || []).map((e) => e.data.id));
    let removed = 0;
    cy.elements().forEach((el) => {
      if (!incomingIds.has(el.id())) { el.remove(); removed += 1; }
    });

    const presentIds = new Set(cy.elements().map((el) => el.id()));
    const toAdd = [];
    const newNodeIds = new Set();
    (elements || []).forEach((el) => {
      if (presentIds.has(el.data.id)) {
        // Already present — update mutable data + position (the parent
        // owns positions so Discard can snap nodes back to saved state).
        const node = cy.getElementById(el.data.id);
        if (node && node.length) {
          node.data(el.data);
          if (el.position) {
            const cur = node.position();
            if (Math.abs(cur.x - el.position.x) > 0.5 || Math.abs(cur.y - el.position.y) > 0.5) {
              // Collab hosts glide nodes to incoming (peer-moved) positions
              // instead of teleporting — 0.5s eased. Never animate the node
              // the LOCAL user is holding (their drag owns it), and never
              // before the first fit (initial paint must be instant).
              if (animatePositions && !REDUCED_MOTION && hasFitRef.current && !node.grabbed()) {
                try { node.stop(); } catch {}
                node.animate({ position: { x: el.position.x, y: el.position.y } },
                             { duration: 500, easing: 'ease-in-out-cubic' });
              } else if (!node.grabbed()) {
                node.position(el.position);
              }
            }
          }
        }
      } else {
        toAdd.push(el);
        if (!el.data.source) newNodeIds.add(el.data.id);
      }
    });
    if (toAdd.length) cy.add(toAdd);

    // Apply pinned positions ONLY to nodes being added this sync.
    // Existing nodes are NEVER re-positioned by this loop — once a
    // node is on the canvas, its current cy position is the source of
    // truth and the sync must not stomp it. (Previously this loop
    // iterated every entry in positionsRef, which moved any node that
    // had ever been pinned/dragged back to its recorded position on
    // every render — the user kept seeing existing nodes 'snap' or
    // 'drag' on each expand. Limit application to fresh adds.)
    toAdd.forEach((el) => {
      if (el.data.source) return; // edge
      const pos = positionsRef.current.get(el.data.id);
      if (!pos) return;
      const n = cy.getElementById(el.data.id);
      if (n && n.length) n.position(pos);
    });

    // If nothing was added OR removed, skip the layout entirely. This is
    // the path taken after a drag (only data + position mutate) so the
    // viewport stays put instead of refitting and jumping the camera.
    const structuralChange = removed > 0 || toAdd.length > 0;
    if (!structuralChange) return;

    // The caller may pre-position nodes (e.g. restore from a collapsed
    // snapshot at concentric ring offsets) and request that we don't
    // run a layout pass on top of them. Honor that, consume the flag.
    if (cy.scratch('_skipNextLayout')) {
      cy.scratch('_skipNextLayout', false);
      return;
    }

    try { layoutRef.current && layoutRef.current.stop(); } catch {}

    if (layout === 'preset') {
      // Fit only on first paint; after that incremental adds keep the camera.
      const firstPaint = !hasFitRef.current;
      cy.layout({ name: 'preset', fit: firstPaint, padding: 60 }).run();
      hasFitRef.current = true;
    } else if (layout === 'fcose-explore') {
      // First add → full stanford-sis fcose. Subsequent adds → seed
      // the new nodes at their pre-pinned ring positions, LOCK every
      // existing node so it cannot move, and run a few fcose
      // iterations only to spread overlapping new neighbors apart
      // for legibility. The lock-existing rule plus the
      // toAdd-only positionsRef apply (above) jointly guarantee that
      // nothing already on canvas shifts.
      // No global fcose pass — EVER. The explore canvas is
      // caller-driven: pinPositions seeds new nodes at concentric
      // ring slots, dragfree records user moves, localStorage
      // restores prior layouts. The only fcose work allowed is a
      // short settle (numIter 8) on JUST the new nodes, with every
      // existing node locked — that prevents a single overlap from
      // requiring a manual drag, and the iteration count is too low
      // for fcose to drag new nodes back toward the cluster.
      hasFitRef.current = true;
      if (toAdd.some((el) => !el.data.source)) {
        const locked = [];
        cy.nodes().forEach((n) => {
          if (!newNodeIds.has(n.id())) { n.lock(); locked.push(n); }
        });
        // Explicitly zero every fcose knob that can shift nodes
        // OFF their seeded ring positions:
        //   - quality 'draft'  → skip the spectral re-placement
        //                        phase ('default'/'proof' compute a
        //                        spectral layout that REPLACES seed
        //                        positions before iterating)
        //   - initialEnergyOnIncremental: 0 → no random velocity
        //                        kick injected at simulation start
        //   - packComponents: false → don't pull disconnected
        //                        subgraphs toward each other
        //   - gravity / gravityCompound: 0 → no center pull
        //   - randomize: false → use current positions as starting
        //                        points (not random)
        // Edge springs (edgeElasticity 0.05) and node repulsion
        // (80000) stay at defaults so iterations resolve overlaps.
        // NB: quality: 'draft' would skip the spectral re-placement
        // phase (good) but triggers a cytoscape-fcose internal bug
        // (relocateComponent reads .nodeIndexes which only the
        // default-quality path populates). Stay on 'default' and
        // rely on the OTHER zeroed knobs to block shifting.
        const lay = cy.layout({
          ...FCOSE_LAYOUT_INCREMENTAL,
          randomize: false,
          numIter: 8,
          initialEnergyOnIncremental: 0,
          packComponents: false,
          gravity: 0,
          gravityCompound: 0,
        });
        layoutRef.current = lay;
        lay.one('layoutstop', () => { locked.forEach((n) => n.unlock()); });
        lay.run();
      }
    } else {
      // Lock everything that already had a pinned position so an
      // incremental expand doesn't re-flow the whole graph.
      const fixed = [];
      positionsRef.current.forEach((pos, id) => {
        const n = cy.getElementById(id);
        if (n && n.length && !newNodeIds.has(id)) fixed.push({ nodeId: id, position: pos });
      });
      const lay = cy.layout({
        ...FCOSE_LAYOUT,
        randomize: fixed.length === 0,
        ...(fixed.length ? { fixedNodeConstraint: fixed } : {}),
      });
      layoutRef.current = lay;
      lay.run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elements, layout, cyGen]);

  // Selection sync
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().unselect();
    if (selectedId) {
      const el = cy.getElementById(selectedId);
      if (el && el.length) el.select();
    }
  }, [selectedId, cyGen]);

  // Stash the latest drag-end handler on cy.scratch so the dragfree
  // listener (registered once on mount) always calls the current one
  // instead of capturing a stale closure.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.scratch('_onNodeDragEnd', onNodeDragEnd || null);
  }, [onNodeDragEnd, cyGen]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.scratch('_onContextMenuNode', onContextMenuNode || null);
  }, [onContextMenuNode, cyGen]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.scratch('_onNodeGrab', onNodeGrab || null);
    cy.scratch('_onNodeDrag', onNodeDrag || null);
    cy.scratch('_onNodeFree', onNodeFree || null);
  }, [onNodeGrab, onNodeDrag, onNodeFree, cyGen]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.scratch('_onEdgeDraw', onEdgeDraw || null);
  }, [onEdgeDraw, cyGen]);

  // ── Drag-to-connect: full-perimeter rim activation ───────────────────────
  // Hovering a node lights its ENTIRE border (a glow ring — the `.eh-rim`
  // class), signalling "this whole rim is draggable". A pointer inside the
  // rim BAND (an annulus hugging the border, ~0.62r..1.3r) arms the node:
  // its center-drag move is suspended (ungrabify) and user-panning is paused
  // so a press-and-drag there starts an edge draw from that exact point on
  // the border instead of moving the node or panning. The INNER body stays
  // grabbable, so pressing the center still repositions the node — the
  // standard graph-editor gesture (rim = draw, center = move).
  //
  // Always on for the schema canvas — connecting types is a first-class
  // canvas action, never gated on the inspector toggle (a compact pane
  // floats the inspector over the whole canvas, which would make it
  // unreachable). Pointer-driven, so desktop-only by nature — narrow / touch
  // flows go through the New-type dialog, which creates the same link.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return undefined;
    const container = containerRef.current;
    if (!edgeDrawEnabled) return undefined;

    // Disarm: re-grabify the armed node, restore panning + cursor, drop the ring.
    const disarm = () => {
      const n = rimNodeRef.current;
      if (n) { try { n.grabify(); n.removeClass('eh-rim'); } catch {} }
      rimNodeRef.current = null;
      try { cy.userPanningEnabled(true); } catch {}
      if (container) container.style.cursor = '';
    };
    // Arm node `n`: light its rim, suspend its move + panning so the next
    // press-drag draws an edge rather than moving/panning.
    const arm = (n) => {
      if (rimNodeRef.current === n) return;
      disarm();
      rimNodeRef.current = n;
      try { n.ungrabify(); n.addClass('eh-rim'); } catch {}
      try { cy.userPanningEnabled(false); } catch {}
      if (container) container.style.cursor = 'crosshair';
    };

    // Nearest node to the pointer whose rim band contains it. Model coords, so
    // the r*factor thresholds are zoom-independent (both are model units).
    const rimHit = (pos) => {
      let best = null, bestD = Infinity;
      cy.nodes().forEach((n) => {
        if (n.hasClass('eh-ghost-node')) return;
        const p = n.position();
        const r = Math.max(n.outerWidth(), n.outerHeight()) / 2;
        const d = Math.hypot(pos.x - p.x, pos.y - p.y);
        // Band hugs the border: from just inside (center-move zone ends at
        // 0.62r) out to a hair beyond the rim (1.3r). Inside 0.62r → move.
        if (d >= r * 0.62 && d <= r * 1.3 && d < bestD) { bestD = d; best = n; }
      });
      return best;
    };

    // Cytoscape's core `mousemove` does not reliably carry `.position` (the
    // model-space cursor) across builds — it can be undefined. Derive it from
    // `.renderedPosition` (screen space) through the live pan/zoom when it is,
    // and only bail if neither is available. Without this the hit-test threw
    // on every move and the rim never armed.
    const modelPos = (e) => {
      if (e.position && typeof e.position.x === 'number') return e.position;
      const rp = e.renderedPosition || (e.originalEvent && (() => {
        const b = container && container.getBoundingClientRect();
        return b ? { x: e.originalEvent.clientX - b.left, y: e.originalEvent.clientY - b.top } : null;
      })());
      if (!rp) return null;
      const pan = cy.pan(), z = cy.zoom() || 1;
      return { x: (rp.x - pan.x) / z, y: (rp.y - pan.y) / z };
    };
    const onMouseMove = (e) => {
      if (ehDrawingRef.current) return;   // a draw owns the pointer
      const pos = modelPos(e);
      if (!pos) return;
      let hit = null;
      try { hit = rimHit(pos); } catch { hit = null; }
      if (hit) arm(hit); else disarm();
    };
    // Press on an armed rim → start the draw from here. Bound at CAPTURE on the
    // container so it runs before edgehandles' own tapstart wiring; the node is
    // ungrabified and panning paused, so nothing competes with the draw.
    const onMouseDownCapture = () => {
      const n = rimNodeRef.current;
      const eh = ehRef.current;
      if (!n || !eh || ehDrawingRef.current) return;
      try { eh.start(n); } catch {}
    };

    cy.on('mousemove', onMouseMove);
    cy.on('ehstop', disarm);
    if (container) container.addEventListener('mousedown', onMouseDownCapture, true);
    return () => {
      cy.off('mousemove', onMouseMove);
      cy.off('ehstop', disarm);
      if (container) container.removeEventListener('mousedown', onMouseDownCapture, true);
      disarm();
    };
  }, [edgeDrawEnabled, cyGen]);

  // ── Badge overlay ───────────────────────────────────────────────────
  // Renders absolutely-positioned count chips on collapsed nodes. Tracks
  // cy pan/zoom/position events to keep badges glued to their nodes,
  // and scales the badge by cy.zoom() so it stays proportional to the
  // circle as the user zooms in/out.
  const [badgePositions, setBadgePositions] = useState({});
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const ids = Object.keys(badges || {});
    if (ids.length === 0) {
      setBadgePositions({});
      return undefined;
    }
    const recompute = () => {
      const next = {};
      for (const id of ids) {
        const n = cy.getElementById(id);
        if (!n || !n.length) continue;
        // The circle's actual box (ignore the caption below it AND the
        // selection/active overlay — otherwise selecting a node expands the
        // box and the badge drifts up-and-right off the circle). Top-right
        // corner is where the badge anchors, half-on / half-off the stroke.
        const bb = n.renderedBoundingBox({ includeLabels: false, includeOverlays: false });
        next[id] = { x: bb.x2, y: bb.y1 };
      }
      setBadgePositions(next);
      setZoom(cy.zoom());
    };
    recompute();
    cy.on('pan zoom position render layoutstop', recompute);
    return () => { cy.off('pan zoom position render layoutstop', recompute); };
  }, [badges, cyGen]);

  // When `frozen` toggles, mirror it onto the ref so the long-lived
  // ResizeObserver respects the latest value. On the unfreeze edge,
  // catch up: resize the renderer to the now-final container size and
  // refit so the camera lines up.
  useEffect(() => {
    const wasFrozen = frozenRef.current;
    frozenRef.current = frozen;
    if (wasFrozen && !frozen) {
      const cy = cyRef.current;
      if (!cy) return;
      try {
        cy.resize();
        cy.fit(undefined, 40);
      } catch {}
    }
  }, [frozen]);

  // Read-only views: no node can be grabbed. Only touches cytoscape when the prop asks for it (or
  // turns it back off), so a canvas that never passes it behaves exactly as before.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    try { if (!nodesDraggable || cy.autoungrabify()) cy.autoungrabify(!nodesDraggable); } catch {}
  }, [nodesDraggable, cyGen]);

  // Imperative escape hatch for callers that need fine-grained
  // control — e.g. seeding new nodes at specific positions, locking
  // existing nodes, then running an incremental fcose pass.
  useImperativeHandle(ref, () => createCanvasApi({ cyRef, layoutRef, positionsRef }), []);

  return (
    <div
      style={{ position: 'relative', width: '100%', height: '100%', ...style }}
      className="cy-canvas-wrap"
      {...(ariaLabel ? { role: 'img', 'aria-label': ariaLabel } : {})}
      {...(onCanvasKeyDown ? { tabIndex: 0, onKeyDown: onCanvasKeyDown } : {})}
    >
      <div
        ref={containerRef}
        className={className}
        style={{
          background,
          width: '100%',
          height: '100%',
        }}
      />
      {Object.entries(badgePositions).map(([id, pos]) => {
        const n = badges && badges[id];
        if (!n) return null;
        return (
          <div
            key={id}
            className="cy-badge"
            style={{
              position: 'absolute',
              // translate(-50%, -50%) centers the badge on the corner so
              // it sits half-on / half-off the node's stroke. scale(zoom)
              // keeps the badge proportional to the circle as the viewport
              // zooms; both transforms compose around the badge's center
              // (transform-origin defaults to 50% 50%).
              left: pos.x,
              top:  pos.y,
              transform: `translate(-50%, -50%) scale(${zoom})`,
              pointerEvents: 'none',
            }}
          >
            {n}
          </div>
        );
      })}
    </div>
  );
});

export default CytoscapeCanvas;
export { CytoscapeCanvas };
