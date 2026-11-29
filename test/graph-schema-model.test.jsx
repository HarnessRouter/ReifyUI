// The schema canvas's rules without a canvas: schema → elements, the draft rules (positions are
// never harvested from the canvas; the drag handler follows the setter it is given), the live
// channel's newer-only rule, how a failure is said, and the per-change save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchemaElements, DEFAULT_EDGE_COLOR } from '../src/graph/schemaElements.js';
import { placeUnsavedTypes } from '../src/graph/schemaLayout.js';
import { colorFor, LABEL_COLORS } from '../src/graph/labelColors.js';
import {
  draftHasContent, normalizeEdgeLabel, FIELD_NAME, positionDraftWriter, pendingEdits, positionsToSave,
  withLiveGraph, describeFailure, saveEditsOneByOne,
} from '../src/graph/schemaModel.js';
import { makeSchemaT, DEFAULT_SCHEMA_STRINGS } from '../src/graph/schemaStrings.js';
import { pollSchemaChange } from '../src/graph/vgraph.js';

const GRAPH = {
  schema_version: '2.9',
  vertex_types: [
    { label: 'Person', ui: { color: '#3B82F6', icon: 'User', position: { x: 10.4, y: -20 } }, properties: [{ name: 'name', type: 'string' }] },
    { label: 'Company', properties: [] },
  ],
  edge_types: [
    { label: 'WORKS_AT', connections: [{ from_type: 'Person', to_type: 'Company' }] },
    { label: 'KNOWS', ui: { color: '#EF4444' }, connections: [{ from_type: 'Person', to_type: 'Person' }, { from_type: '', to_type: 'Person' }] },
  ],
};
const byId = (els) => Object.fromEntries(els.map((e) => [e.data.id, e]));

test('buildSchemaElements: one node per vertex type, saved positions verbatim, the shared rule for the rest', () => {
  const els = buildSchemaElements(GRAPH, null, null);
  const m = byId(els);
  assert.deepEqual(m.Person.position, { x: 10.4, y: -20 }, 'saved coordinates render verbatim, never rounded or compacted');
  const links = [{ source: 'Person', target: 'Company' }, { source: 'Person', target: 'Person' }];
  assert.deepEqual(m.Company.position, placeUnsavedTypes([{ id: 'Person', caption: 'Person', saved: { x: 10.4, y: -20 } }, { id: 'Company', caption: 'Company', saved: null }], links).get('Company'));
  assert.equal(m.Person.grabbable, true);
  assert.equal(m.Person.data.kind, 'vertex');
  assert.equal(m.Person.data.caption, 'Person');
  assert.equal(m.Person.data.color, '#3B82F6', 'the saved ui color');
  assert.equal(m.Company.data.color, colorFor('Company').ring, 'no saved color: the label palette');
  assert.ok(!('iconUrl' in m.Company.data), 'no icon, no iconUrl (a mapper on an empty value throws in cytoscape)');
  assert.match(m.Person.data.iconUrl, /^data:image\/svg\+xml;utf8,/);
  assert.ok(decodeURIComponent(m.Person.data.iconUrl).includes('#FFFFFF'), 'the glyph is drawn white on the disk');
});

test('buildSchemaElements: edges per connection, default and saved line colors, invalid pairs skipped', () => {
  const m = byId(buildSchemaElements(GRAPH, null, null));
  const w = m['e-WORKS_AT-Person-Company'];
  assert.deepEqual(w.data, { id: 'e-WORKS_AT-Person-Company', kind: 'edge', edgeLabel: 'WORKS_AT', source: 'Person', target: 'Company', caption: 'WORKS_AT', lineColor: DEFAULT_EDGE_COLOR });
  assert.equal(w.classes, undefined, 'a saved connection is not a preview');
  assert.equal(m['e-KNOWS-Person-Person'].data.lineColor, '#EF4444');
  assert.equal(Object.keys(m).filter((k) => k.startsWith('e-KNOWS')).length, 1, 'a connection with a missing end draws nothing');
  assert.equal(DEFAULT_EDGE_COLOR, '#94A3B8');
  const themed = byId(buildSchemaElements(GRAPH, null, null, { edgeColor: '#000000' }));
  assert.equal(themed['e-WORKS_AT-Person-Company'].data.lineColor, '#000000', 'theme.edgeColor replaces only the default');
  assert.equal(themed['e-KNOWS-Person-Person'].data.lineColor, '#EF4444');
  assert.deepEqual(buildSchemaElements(null), []);
  assert.equal(buildSchemaElements({ node_types: [{ name: 'Legacy' }] })[0].data.id, 'Legacy', 'legacy node_types / name');
});

test('buildSchemaElements: drafts preview on the canvas (position, color, icon, added and removed connections)', () => {
  const m = byId(buildSchemaElements(GRAPH, { Company: { x: 300, y: 40 } }, {
    'vertex:Company': { color: '#10B981', icon: 'Building' },
    'vertex:Person': { icon: '' },
    'edge:WORKS_AT': { removeConns: [{ from_type: 'Person', to_type: 'Company' }], addConns: [{ from_type: 'Company', to_type: 'Person' }, { from_type: 'Company', to_type: 'Person' }] },
  }));
  assert.deepEqual(m.Company.position, { x: 300, y: 40 });
  assert.equal(m.Company.data.color, '#10B981');
  assert.ok(m.Company.data.iconUrl);
  assert.ok(!('iconUrl' in m.Person.data), 'an icon cleared in the draft hides the saved one');
  assert.equal(m['e-WORKS_AT-Person-Company'], undefined, 'a removed connection is gone');
  assert.equal(m['e-WORKS_AT-Company-Person'].classes, 'preview', 'an added connection is a dashed preview');
  assert.equal(Object.keys(m).filter((k) => k === 'e-WORKS_AT-Company-Person').length, 1, 'duplicates collapse');
});

test('colorFor: named labels keep their pair, every other label hashes into the palette, stably', () => {
  assert.equal(colorFor('Contact'), LABEL_COLORS.Contact);
  assert.deepEqual(colorFor('Anything'), colorFor('Anything'));
  assert.match(colorFor('Anything').ring, /^#[0-9A-F]{6}$/);
  assert.ok(colorFor(undefined).ring);
});

test('draft rule: a drag becomes a rounded position draft, keyed by the node label', () => {
  let drafts = { Person: { x: 1, y: 1 } };
  const set = (u) => { drafts = typeof u === 'function' ? u(drafts) : u; };
  const onDragEnd = positionDraftWriter(set);
  onDragEnd('cy-1', { x: 10.6, y: -3.2 }, { id: 'Company' });
  assert.deepEqual(drafts, { Person: { x: 1, y: 1 }, Company: { x: 11, y: -3 } });
  onDragEnd('Person', { x: 5, y: 5 }, null);
  assert.deepEqual(drafts.Person, { x: 5, y: 5 }, 'no data: the cytoscape id is the label');
  onDragEnd('Person', null, null);
  assert.deepEqual(drafts.Person, { x: 5, y: 5 }, 'no position, no write');
});

test('draft rule: the drag handler writes through the setter it was built from (local, then the shared draft)', () => {
  // The canvas rebuilds the handler whenever setPositionDrafts changes. Built over local state it
  // writes there; once the realtime layer connects the setter is the shared draft's, and a drag
  // must land in the shared draft, never in the orphaned local state.
  const local = []; const shared = [];
  const localSet = (u) => local.push(u({}));
  const sharedSet = (u) => shared.push(u({}));
  positionDraftWriter(localSet)('A', { x: 1, y: 2 }, { id: 'A' });
  positionDraftWriter(sharedSet)('B', { x: 3, y: 4 }, { id: 'B' });
  assert.deepEqual(local, [{ A: { x: 1, y: 2 } }]);
  assert.deepEqual(shared, [{ B: { x: 3, y: 4 } }]);
});

test('draft rule: a save persists ONLY the mouse-up drafts, rounded; it never reads canvas positions', () => {
  const positionDrafts = { Person: { x: 10.49, y: 20.5 } };
  const typeDrafts = { 'vertex:Company': { color: null, icon: null, props: [], addConns: [], removeConns: [] }, 'vertex:Person': { color: '#111827' } };
  const { posEntries, draftEntries } = pendingEdits(positionDrafts, typeDrafts);
  assert.deepEqual(posEntries, [['Person', { x: 10.49, y: 20.5 }]]);
  assert.deepEqual(draftEntries.map(([k]) => k), ['vertex:Person'], 'an empty draft is not pending');
  assert.deepEqual(positionsToSave(posEntries), { Person: { x: 10, y: 21 } }, 'Company was not dragged, so it is not in the save');
});

test('draftHasContent / normalizeEdgeLabel / field names', () => {
  assert.ok(!draftHasContent(null));
  assert.ok(!draftHasContent({ color: null, icon: null, props: [], addConns: [], removeConns: [] }));
  for (const d of [{ color: '#fff' }, { icon: '' }, { description: '' }, { labelProps: [] }, { props: [{}] }, { addConns: [{}] }, { removeConns: [{}] }]) {
    assert.ok(draftHasContent(d), JSON.stringify(d));
  }
  assert.equal(normalizeEdgeLabel('works at!'), 'WORKS_AT');
  assert.equal(normalizeEdgeLabel('12 rel-x'), '_RELX');
  assert.equal(normalizeEdgeLabel('x'.repeat(80)).length, 64);
  assert.ok(FIELD_NAME.test('_a1'));
  assert.ok(!FIELD_NAME.test('1a'));
  assert.ok(!FIELD_NAME.test('a-b'));
});

test('live channel: only a strictly newer schema_version replaces the graph ("2.10" is newer than "2.9")', () => {
  const s = { loading: false, graph: { schema_version: '2.9', id: 'cur' }, error: null };
  assert.equal(withLiveGraph(s, { schema_version: '2.10', id: 'live' }).graph.id, 'live');
  assert.equal(withLiveGraph(s, { schema_version: '2.9', id: 'same' }), s, 'equal version: the fetched graph wins the tie');
  assert.equal(withLiveGraph(s, { schema_version: '2.8', id: 'old' }), s);
  assert.equal(withLiveGraph({ ...s, loading: true }, { schema_version: '3.0' }).graph.id, 'cur', 'ignored while the first load runs');
  assert.equal(withLiveGraph({ loading: false, graph: null, error: 'x' }, { schema_version: '1.0', id: 'l' }).graph.id, 'l');
  assert.equal(withLiveGraph({ loading: false, graph: null, error: 'x' }, { schema_version: '1.0' }).error, null);
  assert.equal(withLiveGraph(s, { id: 'unversioned' }).graph.id, 'unversioned', 'no version to compare: shown');
  assert.equal(withLiveGraph(s, null), s);
});

test('failures: retry-shortly cases toast, the rest are a dialog in plain words', () => {
  const t = makeSchemaT();
  assert.deepEqual(describeFailure({ status: 409 }, 'x', t), { toast: DEFAULT_SCHEMA_STRINGS.toastBusy });
  assert.deepEqual(describeFailure({ status: 405 }, 'x', t), { toast: DEFAULT_SCHEMA_STRINGS.toastUnavailable });
  const d = (m, fb) => describeFailure(new Error(m), fb, t).dialog;
  assert.deepEqual(d('boom', 'The field could not be renamed.'), { title: 'That did not work', message: 'The field could not be renamed.', variant: 'error' });
  assert.equal(d('boom').message, 'That change could not be saved. Please try again.');
  assert.equal(d('label already exists').message, 'That name is already in use here. Pick a different one.');
  assert.equal(d('Vertex type not found').message, 'That item no longer exists. Reload the graph and try again.');
  assert.equal(d('property referenced by index x').message, 'Turn off search options on this field first, then delete it.');
  const fr = makeSchemaT({ errorTitle: 'Ça n’a pas marché', toastBusy: 'Occupé' });
  assert.equal(describeFailure(new Error('x'), null, fr).dialog.title, 'Ça n’a pas marché');
  assert.deepEqual(describeFailure({ status: 409 }, null, fr), { toast: 'Occupé' });
});

test('the per-change save: every call, in order, through the injected client', async () => {
  const calls = [];
  const client = new Proxy({}, { get: (_, name) => async (...args) => { calls.push([name, ...args]); return { step: calls.length }; } });
  const { posEntries, draftEntries } = pendingEdits(
    { Person: { x: 1.6, y: 2.4 } },
    {
      'vertex:Person': {
        color: '#111827', icon: 'User', labelProps: ['name'], description: 'A human',
        props: [{ name: ' email ', type: 'string', semantic: true }, { name: '  ', type: 'string' }, { name: 'vec', type: 'vector', dimensions: '384' }],
      },
      'edge:WORKS_AT': { color: '#EF4444', props: [{ name: 'since', type: 'datetime', semantic: true }], addConns: [{ from_type: 'Company', to_type: 'Person' }], removeConns: [{ from_type: 'Person', to_type: 'Company' }] },
    },
  );
  const g = await saveEditsOneByOne(client, 'kb1', 'default', posEntries, draftEntries);
  assert.deepEqual(calls.map((c) => c[0]), [
    'patchUi',                 // the dragged position
    'patchUi', 'patchTypeMeta', 'addVertexProperty', 'addIndex', 'addVertexProperty',   // Person
    'patchUi', 'addEdgeProperty', 'addConnection', 'removeConnection',                  // WORKS_AT
  ]);
  assert.deepEqual(calls[0], ['patchUi', 'kb1', 'default', 'vertex', 'Person', { position: { x: 2, y: 2 } }]);
  assert.deepEqual(calls[1], ['patchUi', 'kb1', 'default', 'vertex', 'Person', { color: '#111827', icon: 'User', labelProps: ['name'] }]);
  assert.deepEqual(calls[2], ['patchTypeMeta', 'kb1', 'default', 'vertex', 'Person', 'A human']);
  assert.deepEqual(calls[3], ['addVertexProperty', 'kb1', 'default', 'Person', { name: 'email', type: 'string' }], 'trimmed; a blank row is skipped');
  assert.equal(calls[4][5].name, 'email_semantic');
  assert.deepEqual(calls[5][4], { name: 'vec', type: 'vector', dimensions: 384 });
  assert.deepEqual(calls[6], ['patchUi', 'kb1', 'default', 'edge', 'WORKS_AT', { color: '#EF4444' }]);
  assert.deepEqual(calls[7][4], { name: 'since', type: 'datetime' }, 'semantic search is only for vertex string fields');
  assert.deepEqual(calls[8], ['addConnection', 'kb1', 'default', 'WORKS_AT', 'Company', 'Person']);
  assert.deepEqual(calls[9], ['removeConnection', 'kb1', 'default', 'WORKS_AT', 'Person', 'Company']);
  assert.deepEqual(g, { step: 10 }, 'resolves the graph the last call returned');
});

test('pollSchemaChange polls through an injected client', async () => {
  let n = 0;
  const client = { getSchemaChange: async (kb, id) => { n += 1; return { status: n < 2 ? 'running' : 'done', kb, id }; } };
  const job = await pollSchemaChange('kb1', 'job-1', { client, intervalMs: 1 });
  assert.deepEqual(job, { status: 'done', kb: 'kb1', id: 'job-1' });
  assert.equal(n, 2);
});
