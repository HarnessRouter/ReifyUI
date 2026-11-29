// Where a schema's types go (schemaLayout.js), as every app draws them: the rule app.contextualgraph.ai shipped
// (767365e4a; these are its tests, on Node's runner), and what 0.20 adds for every app at once: room for links that
// share two types, retired template defaults laid out by the rule, and a type's links to itself aimed into its free
// side. The agent_memory schema's drawing is held to untangle: nothing on anything else.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrive, components, footprint, initialLayout, meanEdge, overlaps, placeUnsavedTypes, rectOf, schemaPlacement,
  schemaSpread, aimLoops, RETIRED_POSITIONS, SCHEMA_NODE_SIZE, SCHEMA_SPREAD,
} from '../src/graph/schemaLayout.js';
import { buildSchemaElements, circlePos } from '../src/graph/schemaElements.js';
import { untangle, sizesAt } from '../src/graph/untangle.js';
import community from './fixtures/communitySchema.json';
import memory from './fixtures/agentMemorySchema.json';

const linksOf = (g) => g.edge_types.flatMap((e) => e.connections.map((c) => ({ source: c.from_type, target: c.to_type })));
const labels = community.vertex_types.map((v) => v.label);
const links = linksOf(community);
const boxes = new Map(labels.map((l) => [l, footprint(l, SCHEMA_NODE_SIZE)]));
const unsaved = labels.map((l) => ({ id: l, caption: l, saved: null }));
const vertexPositions = (els) => new Map(els.filter((e) => e.data.kind === 'vertex').map((e) => [e.data.id, e.position]));
const graphOf = (positions = {}) => ({
  vertex_types: community.vertex_types.map((v) => ({ label: v.label, ...(positions[v.label] ? { ui: { position: positions[v.label] } } : {}) })),
  edge_types: community.edge_types,
});

// Links drawn straight, centre to centre; two cross when they properly intersect and share no type.
function crossings(edges, pos) {
  const segs = edges.filter((e) => e.source !== e.target).map((e) => [e.source, e.target, pos.get(e.source), pos.get(e.target)]);
  const orient = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  let n = 0;
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const [s1, t1, a, b] = segs[i], [s2, t2, c, d] = segs[j];
    if (s1 === s2 || s1 === t2 || t1 === s2 || t1 === t2) continue;
    if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) n += 1;
  }
  return n;
}

// ── The rule as shipped (community schema) ───────────────────────────────────────────────────────────────────────

test('community schema, nothing saved: every type placed, deterministic in any listing order, no box on another', () => {
  const pos = placeUnsavedTypes(unsaved, links);
  assert.deepEqual([...pos.keys()].sort(), [...labels].sort());
  pos.forEach((p) => assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.deepEqual([...placeUnsavedTypes(unsaved, links)], [...pos]);
  assert.deepEqual(new Map(placeUnsavedTypes(unsaved.slice().reverse(), links.slice().reverse())), new Map(pos));
  assert.equal(overlaps(labels, pos, boxes), 0);
});

test('community schema: types linked to nothing sit outside the main group, which is in the middle', () => {
  const pos = placeUnsavedTypes(unsaved, links);
  const sortedNodes = labels.slice().sort().map((l) => ({ id: l, ...boxes.get(l) }));
  const sortedLinks = links.slice().sort((a, b) => (a.source + '>' + a.target < b.source + '>' + b.target ? -1 : 1));
  const { circles, pos: raw } = initialLayout(sortedNodes, sortedLinks, { spread: schemaSpread(sortedNodes, sortedLinks) });
  raw.forEach((p, id) => assert.deepEqual(pos.get(id), { x: Math.round(p.x), y: Math.round(p.y) }));
  const main = circles.reduce((m, c) => (c.ids.length > m.ids.length ? c : m), circles[0]);
  const isolated = components(labels, links).filter((c) => c.length === 1).map((c) => c[0]);
  assert.ok(isolated.length > 0);
  assert.ok(Math.hypot(main.x, main.y) < 1);
  for (const id of isolated) {
    const r = rectOf(raw.get(id), boxes.get(id));
    const nx = Math.max(r.x0, Math.min(main.x, r.x1)), ny = Math.max(r.y0, Math.min(main.y, r.y1));
    assert.ok(Math.hypot(nx - main.x, ny - main.y) >= main.r - 1e-6);
  }
});

test('community schema: shorter and fewer crossings than the circle it replaced', () => {
  const pos = placeUnsavedTypes(unsaved, links);
  const before = new Map(labels.map((l, i) => [l, circlePos(i, labels.length)]));
  assert.ok(meanEdge(links, pos) < meanEdge(links, before));
  assert.ok(crossings(links, pos) < crossings(links, before));
});

test('some types saved: a saved type is never returned or moved, the rest stay clear of it, one drag moves nothing else', () => {
  const saved = { Event: { x: 400, y: 300 }, CommunityProfile: { x: -350, y: 120 }, Project: { x: -60, y: -420 } };
  const input = labels.map((l) => ({ id: l, caption: l, saved: saved[l] || null }));
  const copy = JSON.parse(JSON.stringify(saved));
  const pos = placeUnsavedTypes(input, links);
  assert.deepEqual(saved, copy);
  Object.keys(saved).forEach((l) => assert.equal(pos.has(l), false));
  assert.equal(overlaps(labels, new Map([...Object.entries(saved), ...pos]), boxes), 0);
  const base = placeUnsavedTypes(unsaved, links);
  const far = placeUnsavedTypes(labels.map((l) => ({ id: l, caption: l, saved: l === 'Label' ? { x: 9000, y: 9000 } : null })), links);
  labels.filter((l) => l !== 'Label').forEach((l) => assert.deepEqual(far.get(l), base.get(l)));
  const same = placeUnsavedTypes(labels.map((l) => ({ id: l, caption: l, saved: l === 'Event' ? base.get('Event') : null })), links);
  labels.filter((l) => l !== 'Event').forEach((l) => assert.deepEqual(same.get(l), base.get(l)));
});

test('arrive: a new group linked to nothing saved takes a free spot outside what is there', () => {
  const nodes = ['a', 'b', 'c', 'x', 'y'].map((id) => ({ id, ...footprint(id) }));
  const known = new Map([['a', { x: 0, y: 0 }], ['b', { x: 200, y: 0 }]]);
  const out = arrive(nodes, [{ source: 'a', target: 'b' }, { source: 'x', target: 'y' }], known, { spread: SCHEMA_SPREAD });
  assert.deepEqual([...out.keys()].sort(), ['c', 'x', 'y']);
  assert.equal(overlaps(['a', 'b', 'c', 'x', 'y'], new Map([...known, ...out]), new Map(nodes.map((n) => [n.id, n]))), 0);
});

test('buildSchemaElements: saved positions and drag drafts verbatim; unsaved types the same every render; a draft moves only itself', () => {
  const pos = vertexPositions(buildSchemaElements(graphOf({ Event: { x: 400.5, y: -300.25 }, Club: { x: 0, y: 0 } }), { Team: { x: 17, y: -9 } }, null));
  assert.deepEqual(pos.get('Event'), { x: 400.5, y: -300.25 });
  assert.deepEqual(pos.get('Club'), { x: 0, y: 0 });
  assert.deepEqual(pos.get('Team'), { x: 17, y: -9 });
  const a = vertexPositions(buildSchemaElements(graphOf(), null, null));
  assert.deepEqual(a, placeUnsavedTypes(unsaved, links));
  const dragged = vertexPositions(buildSchemaElements(graphOf(), { Label: { x: 5, y: 5 } }, null));
  const linked = vertexPositions(buildSchemaElements(graphOf(), null, { 'edge:IN_EVENT': { addConns: [{ from_type: 'Vote', to_type: 'Event' }] } }));
  labels.forEach((l) => { if (l !== 'Label') assert.deepEqual(dragged.get(l), a.get(l)); assert.deepEqual(linked.get(l), a.get(l)); });
});

// ── 0.20: rule 6, room for links that share two types ────────────────────────────────────────────────────────────

test('schemaSpread: one link per pair is laid out exactly as before; the busiest pair widens it', () => {
  const nodes = ['a', 'b', 'c'].map((id) => ({ id, ...footprint(id) }));
  assert.equal(schemaSpread(nodes, [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }, { source: 'a', target: 'a' }]), SCHEMA_SPREAD);
  const two = schemaSpread(nodes, [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }]);
  const five = schemaSpread(nodes, Array.from({ length: 5 }, (_, i) => (i % 2 ? { source: 'a', target: 'b' } : { source: 'b', target: 'a' })));
  assert.ok(two > SCHEMA_SPREAD && five > two);
});

// ── 0.20: rule 7, retired template defaults ──────────────────────────────────────────────────────────────────────

test('schemaPlacement: only a retired default, exactly, by its own type name, counts as unsaved', () => {
  const E = { x: 200, y: 400 };
  assert.deepEqual(schemaPlacement('Entity', { x: 200, y: 400 }), { saved: null, was: { x: 200, y: 400 }, frame: E });
  assert.deepEqual(schemaPlacement('Entity', { x: 201, y: 400 }), { saved: { x: 201, y: 400 }, was: null, frame: E });
  assert.deepEqual(schemaPlacement('Person', { x: 200, y: 400 }), { saved: { x: 200, y: 400 }, was: null, frame: null });
  assert.deepEqual(schemaPlacement('Entity', null), { saved: null, was: null, frame: E });
  assert.deepEqual(schemaPlacement('constructor', { x: 0, y: 0 }), { saved: { x: 0, y: 0 }, was: null, frame: null });
  assert.equal(Object.keys(RETIRED_POSITIONS).length, 9);
});

const memLabels = memory.vertex_types.map((v) => v.label);
const memLinks = linksOf(memory);
const memBoxes = new Map(memLabels.map((l) => [l, footprint(l)]));
const drawn = (g, drafts) => buildSchemaElements(g, drafts || null, null);
const withPos = (moves) => ({ ...memory, vertex_types: memory.vertex_types.map((v) => (moves[v.label] ? { ...v, ui: { position: moves[v.label] } } : v)) });

test('agent_memory on the old grid: drawn by the rule, the hub in the middle, around where the grid was', () => {
  const pos = vertexPositions(drawn(memory));
  for (const l of memLabels) assert.notDeepEqual(pos.get(l), RETIRED_POSITIONS[l], `${l} is still on the old grid`);
  assert.equal(overlaps(memLabels, pos, memBoxes), 0);
  // Entity links to every other type: it is the centre, every other type around it
  const cx = memLabels.reduce((a, l) => a + pos.get(l).x, 0) / memLabels.length, cy = memLabels.reduce((a, l) => a + pos.get(l).y, 0) / memLabels.length;
  const dist = (l) => Math.hypot(pos.get(l).x - cx, pos.get(l).y - cy);
  assert.ok(memLabels.filter((l) => l !== 'Entity').every((l) => dist(l) > dist('Entity')));
  // the same centre as the grid it replaces (620, 400), so a type placed beside the grid stays beside the drawing
  assert.ok(Math.abs(cx - 620) <= 1 && Math.abs(cy - 400) <= 1, `centre ${cx},${cy}`);
});

test('agent_memory: a type a person moved stays where they put it; the rest are drawn as before, clear of it', () => {
  const base = vertexPositions(drawn(memory));
  const moved = vertexPositions(drawn(withPos({ Link: { x: 1400, y: 90 } })));
  assert.deepEqual(moved.get('Link'), { x: 1400, y: 90 });
  memLabels.filter((l) => l !== 'Link').forEach((l) => assert.deepEqual(moved.get(l), base.get(l)));
  // a person's type added beside the old grid (as the console placed one) keeps its place
  const added = { ...memory, vertex_types: [...memory.vertex_types, { label: 'Order', ui: { position: { x: 1460, y: 400 } } }] };
  assert.deepEqual(vertexPositions(drawn(added)).get('Order'), { x: 1460, y: 400 });
});

test('agent_memory drawing: nothing on anything else (untangle, 0 clashes) and every name has its room', () => {
  const els = drawn(memory);
  const pos = vertexPositions(els);
  const nodes = memLabels.map((l) => ({ id: l, x: pos.get(l).x, y: pos.get(l).y, caption: l }));
  const edges = els.filter((e) => e.data.kind === 'edge').map((e) => ({ id: e.data.id, source: e.data.source, target: e.data.target, caption: e.data.caption }));
  const { clashes } = untangle(nodes, edges, sizesAt(1));
  assert.equal(clashes, 0);
});

// ── 0.20: rule 8, a type's links to itself ───────────────────────────────────────────────────────────────────────

test('aimLoops: every link to itself has its own direction, never toward its own name or along another link', () => {
  const els = drawn(memory);
  const pos = vertexPositions(els);
  const loops = els.filter((e) => e.data.kind === 'edge' && e.data.source === e.data.target);
  assert.equal(loops.length, memLinks.filter((l) => l.source === l.target).length);
  assert.equal(loops.length, 18);   // SUPERSEDES ×9; Fact CONTRADICTS, CLOSED_BY, REFERENCES; Note DERIVED_FROM, PART_OF, REFERENCES; Record PART_OF, REFERENCES; Episode PART_OF
  const deg = (e) => parseFloat(e.data.loopDir);
  for (const e of loops) {
    assert.match(e.data.loopDir, /^\d+deg$/);
    const d = deg(e);
    assert.ok(d < 150 || d > 210, `${e.data.id} points at its own name (${d})`);
    // not along a link to another type
    const mine = e.data.source;
    for (const o of els.filter((x) => x.data.kind === 'edge' && x.data.source !== x.data.target && (x.data.source === mine || x.data.target === mine))) {
      const other = o.data.source === mine ? o.data.target : o.data.source;
      const a = ((Math.atan2(pos.get(other).x - pos.get(mine).x, pos.get(mine).y - pos.get(other).y) * 180) / Math.PI + 360) % 360;
      const off = Math.min(Math.abs(a - d), 360 - Math.abs(a - d));
      assert.ok(off >= 5, `${e.data.id} at ${d} runs along a link toward ${other} at ${Math.round(a)}`);
    }
  }
  const byType = new Map();
  for (const e of loops) { const s = byType.get(e.data.source) || new Set(); s.add(e.data.loopDir); byType.set(e.data.source, s); }
  for (const [t, dirs] of byType) assert.equal(dirs.size, loops.filter((e) => e.data.source === t).length, `${t} has two loops the same way`);
});

test('aimLoops: a type with no other link fans its loops away from its name', () => {
  const els = aimLoops([
    { data: { id: 'A', kind: 'vertex' }, position: { x: 0, y: 0 } },
    { data: { id: 'l1', kind: 'edge', source: 'A', target: 'A' } },
    { data: { id: 'l2', kind: 'edge', source: 'A', target: 'A' } },
  ]);
  const dirs = els.slice(1).map((e) => parseFloat(e.data.loopDir));
  assert.notEqual(dirs[0], dirs[1]);
  dirs.forEach((d) => assert.ok(d < 150 || d > 210));
});

test('reifyui/graph-layout: the layout and its check alone, as its own entry, typed', async () => {
  const { readFileSync } = await import('node:fs');
  const entry = await import('../src/graph/layout.js');
  for (const name of ['placeUnsavedTypes', 'schemaPlacement', 'schemaSpread', 'aimLoops', 'footprint', 'RETIRED_POSITIONS',
    'SCHEMA_NODE_SIZE', 'SCHEMA_SPREAD', 'FAN_STEP', 'untangle', 'sizesAt']) {
    assert.ok(name in entry, name);
  }
  const src = readFileSync(new URL('../src/graph/layout.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from '(react|\.\/SchemaCanvas|\.\/CytoscapeCanvas|\.\/iconCatalog)/, 'nothing but the layout and its check');
  assert.match(readFileSync(new URL('../tsup.config.ts', import.meta.url), 'utf8'), /'graph-layout': 'src\/graph\/layout\.js'/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.exports['./graph-layout'].types, './dist/graph-layout.d.ts');
});

// ContextualGraph's agent_memory template stores these as its types' positions from 0.20 on (templates.py); its own
// test pins the same nine, so a change to the rule on either side fails a test until both move together.
test('agent_memory as the rule draws it: the nine places ContextualGraph’s template stores', () => {
  const pos = vertexPositions(drawn(memory));
  assert.deepEqual(Object.fromEntries([...pos].sort(([a], [b]) => (a < b ? -1 : 1))), {
    Entity: { x: 620, y: 400 }, Episode: { x: 724, y: 148 }, Fact: { x: 872, y: 296 }, Link: { x: 368, y: 296 },
    Note: { x: 872, y: 504 }, Procedure: { x: 516, y: 652 }, Profile: { x: 516, y: 148 }, Record: { x: 724, y: 652 },
    Summary: { x: 368, y: 504 },
  });
  // stored as they are, the same picture: every one saved, none moved
  const stored = { ...memory, vertex_types: memory.vertex_types.map((v) => ({ ...v, ui: { position: pos.get(v.label) } })) };
  assert.deepEqual(vertexPositions(drawn(stored)), pos);
});
