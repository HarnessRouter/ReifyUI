// SchemaCanvas as markup (react-dom/server): today's words by default, the host's words when it
// passes `strings`, no edit control at all when `readOnly`, and every word in the source coming
// from the strings table. cytoscape is never loaded here: the canvas mounts it in an effect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { SchemaCanvas } from '../src/graph/SchemaCanvas.jsx';
import { DialogHost } from '../src/components/Dialog.jsx';
import { DEFAULT_SCHEMA_STRINGS } from '../src/graph/schemaStrings.js';
import { DEFAULT_SWATCHES, DEFAULT_CANVAS_BACKGROUND } from '../src/graph/schemaElements.js';
import { I } from '../src/graph/icons.jsx';
import { getIconUrl } from '../src/graph/iconCatalog.jsx';

const GRAPH = {
  schema_version: '1.4',
  vertex_types: [
    { label: 'Person', ui: { color: '#3B82F6', icon: 'User', position: { x: 0, y: 0 } }, properties: [{ name: 'name', type: 'string' }] },
    { label: 'Company', properties: [] },
  ],
  edge_types: [{ label: 'WORKS_AT', connections: [{ from_type: 'Person', to_type: 'Company' }] }],
};
const EMPTY = { schema_version: '1.0', vertex_types: [], edge_types: [] };
const noopDialog = { alert() {}, confirm: async () => false };
// getIconUrl renders a glyph with react-dom/server the first time it meets an icon. Inside a
// SERVER render that nested render clobbers the outer one's hook state (in a browser the two
// renderers are separate and it is fine, as it is in the studio today), so these server-rendered
// tests warm the cache for the icons in GRAPH first. The canvas only builds icon URLs once a graph
// is shown, and today's hosts render it in the browser.
getIconUrl('User', '#FFFFFF');
const html = (props) => renderToStaticMarkup(<SchemaCanvas dialog={noopDialog} {...props} />);
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const titles = (h) => Array.from(h.matchAll(/title="([^"]*)"/g)).map((m) => m[1]);
const dirtyStore = {
  typeDrafts: { 'vertex:Person': { color: '#111827' } },
  positionDrafts: { Company: { x: 5, y: 5 } },
  setTypeDrafts() {}, setPositionDrafts() {},
};

test('a handed-in graph renders the canvas with today’s toolbar and its summary label', () => {
  const h = html({ graph: GRAPH });
  assert.match(h, /^<div class="dg-body">/);
  assert.match(h, /<div class="dg-canvas"><div class="dg-canvas-tools">/);
  assert.deepEqual(titles(h), ['Inspect / edit selected type', 'Add a type']);
  assert.match(text(h), /\+ Type/);
  assert.match(h, /class="cy-canvas-wrap" role="img" aria-label="Schema: 2 node types, 1 relationship type" tabindex="0"/);
  assert.match(h, /background:#FAFBFD/, 'the canvas background');
  assert.doesNotMatch(h, /Discard|Save/, 'nothing pending: no Save / Discard');
  assert.doesNotMatch(h, /dg-canvas-blank/, 'not empty');
});

test('a pending draft (here a shared draft store) shows Save and Discard in the toolbar', () => {
  const h = html({ graph: GRAPH, draftStore: dirtyStore });
  assert.match(h, /<button type="button" class="btn sm">Discard<\/button><button type="button" class="btn sm primary">Save<\/button>/);
});

test('strings: every word is the host’s when it passes them, today’s otherwise', () => {
  const strings = {
    editTitle: 'Modifier le type', addType: '+ Tipo', addTypeTitle: 'Ajouter un type',
    discard: 'Annuler', save: 'Enregistrer',
    schemaAria: (nv, ne) => `Schéma : ${nv} types, ${ne} liens`,
  };
  const h = html({ graph: GRAPH, draftStore: dirtyStore, strings });
  assert.deepEqual(titles(h), ['Modifier le type', 'Ajouter un type']);
  assert.match(text(h), /\+ Tipo/);
  assert.match(text(h), /Annuler Enregistrer/);
  assert.match(h, /aria-label="Schéma : 2 types, 1 liens"/);
  assert.doesNotMatch(h, /Add a type|Inspect|Discard|>Save</);
  const empty = html({ graph: EMPTY, strings: { emptyHint: 'Rien ici.' } });
  assert.match(text(empty), /Rien ici\./);
  assert.match(empty, /aria-label="Schema: 0 node types, 0 relationship types"/, 'a key the host leaves out keeps its default');
  // emptyHint (the prop) still wins over the strings table, as before the move
  assert.match(text(html({ graph: EMPTY, emptyHint: 'Ask your copilot.', strings: { emptyHint: 'Rien ici.' } })), /Ask your copilot\./);
});

test('readOnly: no pencil, no + Type, no Save / Discard, no drag affordance; the canvas and its label stay', () => {
  const h = html({ graph: GRAPH, draftStore: dirtyStore, readOnly: true });
  assert.deepEqual(titles(h), []);
  assert.doesNotMatch(h, /\+ Type|Discard|Save|<button/);
  assert.match(h, /role="img" aria-label="Schema: 2 node types, 1 relationship type"/);
  const quiet = html({ graph: EMPTY, quietEmpty: true, readOnly: true });
  assert.match(quiet, /class="dg-blank-quiet-line"/);
  assert.doesNotMatch(quiet, /<button/, 'the quiet empty state offers no + Type either');
  // a host's own toolbar control still shows (e.g. an expand button)
  assert.match(html({ graph: GRAPH, readOnly: true, toolbarExtra: <button type="button" title="expand">x</button> }), /title="expand"/);
});

test('empty schema: the hint pill, or the quiet composition with + Type', () => {
  const pill = html({ graph: EMPTY });
  assert.match(pill, /<div class="dg-canvas-blank" aria-hidden="true"><div class="dg-canvas-blank-hint">This graph is empty\. Add a type to start\.<\/div><\/div>/);
  const quiet = html({ graph: EMPTY, quietEmpty: true, emptyHint: 'Ask your copilot to design your graph, or add a type.' });
  assert.match(quiet, /<svg class="dg-blank-quiet-glyph"/);
  assert.match(quiet, /<div class="dg-blank-quiet-line">Ask your copilot to design your graph, or add a type\.<\/div><button type="button" class="btn sm">\+ Type<\/button>/);
});

test('loading: a handed-in null graph, or a graph the canvas loads itself, shows the skeleton', () => {
  for (const props of [{ graph: null }, { kb: 'kb1', subgraph: 'default', client: { getGraph: () => new Promise(() => {}) } }, { assetRef: 'kb1#default' }]) {
    const h = html(props);
    assert.match(h, /^<div class="dg-body" aria-busy="true"><div class="dg-canvas"><div class="sp-skel-toolbar">/, JSON.stringify(Object.keys(props)));
    assert.equal((h.match(/class="sp-skel"/g) || []).length, 8);
  }
});

test('the toolbar order: pencil, + Type, the host’s extra control, then Save / Discard', () => {
  const h = html({ graph: GRAPH, draftStore: dirtyStore, toolbarExtra: <button type="button" title="expand">x</button> });
  const order = Array.from(h.matchAll(/<button([^>]*)>([^<]*)/g)).map(([, attrs, txt]) => (attrs.match(/title="([^"]*)"/) || [])[1] || txt.trim());
  assert.deepEqual(order.slice(0, 5), ['Inspect / edit selected type', 'Add a type', 'expand', 'Discard', 'Save']);
});

test('dialogs: the mounted DialogHost serves when no dialog is passed; neither is needed just to render', () => {
  assert.doesNotThrow(() => renderToStaticMarkup(<DialogHost><SchemaCanvas graph={GRAPH} /></DialogHost>));
  assert.doesNotThrow(() => renderToStaticMarkup(<SchemaCanvas graph={GRAPH} readOnly />));
});

test('theme: swatches, background and edge color default to today’s, and a host can replace them', () => {
  assert.match(html({ graph: GRAPH, theme: { background: '#000000' } }), /background:#000000/);
  assert.deepEqual(DEFAULT_SWATCHES.slice(0, 2), ['#42309C', '#8B73FF']);
  assert.equal(DEFAULT_CANVAS_BACKGROUND, '#FAFBFD');
});

test('every word in the canvas source comes from the strings table, and every entry is used', () => {
  const src = readFileSync(new URL('../src/graph/SchemaCanvas.jsx', import.meta.url), 'utf8');
  // no literal text in a user-facing attribute
  const attrs = Array.from(src.matchAll(/\b(title|placeholder|aria-label|confirmLabel|message)=\s*["'][^"'{]*[A-Za-z]{2}[^"']*["']/g)).map((m) => m[0]);
  assert.deepEqual(attrs, [], 'literal user-facing attributes');
  // no literal words between JSX tags (a symbol like × or + alone is fine)
  const jsxText = Array.from(src.matchAll(/(?<![=-])>([^<>{}\n]*[A-Za-z]{2,}[^<>{}\n]*)</g)).map((m) => m[1].trim())
    .filter((s) => s && !/^[=)&|?:]/.test(s) && !/=>|\(\)|&&/.test(s));
  assert.deepEqual(jsxText, [], 'literal JSX text');
  // no dialog / toast text outside t(...)
  assert.doesNotMatch(src, /(title|message|confirmLabel):\s*['"`]/);
  const model = readFileSync(new URL('../src/graph/schemaModel.js', import.meta.url), 'utf8');
  for (const key of Object.keys(DEFAULT_SCHEMA_STRINGS)) {
    assert.ok(src.includes(`t('${key}'`) || model.includes(`t('${key}'`), `strings.${key} is used`);
  }
});

// (The index itself is not imported here: its collab hook needs yjs, which this package's tests do
// not install. Its export list is read instead; the build checks that every name resolves.)
test('reifyui/graph exports the canvas, its helpers and the icon catalog', () => {
  const index = readFileSync(new URL('../src/graph/index.js', import.meta.url), 'utf8');
  const exported = new Set(Array.from(index.matchAll(/export\s*\{([^}]*)\}/g)).flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+as\s+/).pop()).filter(Boolean)));
  for (const name of ['SchemaCanvas', 'CytoscapeCanvas', 'buildSchemaElements', 'colorFor', 'LABEL_COLORS', 'IconByName',
    'searchIcons', 'getIconUrl', 'iconKeys', 'I', 'Icon', 'configureCytoscape', 'loadCytoscape', 'DEFAULT_SCHEMA_STRINGS',
    'FCOSE_LAYOUT', 'FCOSE_LAYOUT_INCREMENTAL', 'DEFAULT_EDGE_COLOR', 'DEFAULT_SWATCHES', 'DEFAULT_CANVAS_BACKGROUND',
    // the panes and helpers that were already there
    'ConnectPane', 'LogsPane', 'useGraphCollab', 'materializeDraft', 'saveDraft']) {
    assert.ok(exported.has(name), name);
  }
  assert.match(index, /export \* from '\.\/vgraph\.js';/);
  assert.ok(I.close && I.pencil && I.cornersIn && I.cornersOut);
  const types = readFileSync(new URL('../src/graph/index.d.ts', import.meta.url), 'utf8');
  for (const name of exported) assert.match(types, new RegExp(`export (const|function|interface|type) ${name}\\b`), `typed: ${name}`);
});
