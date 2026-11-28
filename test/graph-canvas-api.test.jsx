// The canvas's ref API (the contract the data explorer and ContextualGraph's thumbnails drive it
// through), how an app hands cytoscape over, and the icon catalog. cytoscape runs headless here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync } from 'node:fs';
import CytoscapeCanvas, { createCanvasApi, colorFor as canvasColorFor } from '../src/graph/CytoscapeCanvas.jsx';
import { loadCytoscape, loadedCytoscape, configureCytoscape } from '../src/graph/cytoscapeLoader.js';
import { colorFor } from '../src/graph/labelColors.js';
import { getIconUrl, searchIcons, iconKeys, IconByName } from '../src/graph/iconCatalog.jsx';

const API = ['getCy', 'runIncrementalLayout', 'fit', 'pinPositionsAndSkipLayout', 'anchorMetrics', 'nodeCentroidExcluding', 'componentRingRefine'];

function refs(cy) {
  return { cyRef: { current: cy }, layoutRef: { current: null }, positionsRef: { current: new Map() } };
}

test('the ref API has every method, and each is a safe no-op before cytoscape mounts', () => {
  const r = refs(null);
  const api = createCanvasApi(r);
  assert.deepEqual(Object.keys(api), API);
  for (const m of API) assert.equal(typeof api[m], 'function', m);
  assert.equal(api.getCy(), null);
  assert.equal(api.anchorMetrics('x'), null);
  assert.equal(api.nodeCentroidExcluding(), null);
  assert.doesNotThrow(() => { api.fit(); api.pinPositionsAndSkipLayout({ a: { x: 1, y: 1 } }, true); api.componentRingRefine(); api.runIncrementalLayout({}); });
  assert.equal(r.positionsRef.current.size, 0, 'nothing pinned without an instance');
});

test('cytoscape: nothing until the app registers it; then fcose and edgehandles are there', async () => {
  assert.equal(loadedCytoscape(), null, 'reifyui/graph never loads cytoscape on its own');
  const waiting = loadCytoscape();   // a canvas that mounted first
  let arrived = null;
  waiting.then((c) => { arrived = c; });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(arrived, null, 'still waiting');
  const entry = await import('../src/graph/cytoscape.js');   // import 'reifyui/graph-cytoscape'
  const cytoscape = await waiting;
  assert.equal(typeof cytoscape, 'function');
  assert.equal(entry.cytoscape, cytoscape);
  assert.equal(loadedCytoscape(), cytoscape, 'later canvases mount synchronously');
  assert.equal(await loadCytoscape(), cytoscape);
  const cy = cytoscape({ headless: true, elements: [{ data: { id: 'a' } }] });
  assert.equal(typeof cy.edgehandles, 'function', 'edgehandles registered');
  assert.doesNotThrow(() => cy.layout({ name: 'fcose', animate: false, randomize: false, numIter: 1 }).run(), 'fcose registered');
  cy.destroy();
  // a host that imported cytoscape itself hands it over; registering twice is harmless
  assert.equal(configureCytoscape({ cytoscape }), cytoscape);
  assert.throws(() => configureCytoscape({ cytoscape: {} }), /not the cytoscape function/);
  configureCytoscape({ cytoscape });
});

test('the ref API over a live instance: pin, anchor, centroid, fit, component re-layout', async () => {
  const cytoscape = await loadCytoscape();
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: 'preset' },
    style: [{ selector: 'node', style: { width: 38, height: 38 } }],
    elements: [
      { data: { id: 'a' }, position: { x: 0, y: 0 } },
      { data: { id: 'b' }, position: { x: 100, y: 0 } },
      { data: { id: 'c' }, position: { x: 0, y: 100 } },
      { data: { id: 'z' }, position: { x: 500, y: 500 } },
      { data: { id: 'ab', source: 'a', target: 'b' } },
      { data: { id: 'ac', source: 'a', target: 'c' } },
    ],
  });
  const r = refs(cy);
  const api = createCanvasApi(r);
  try {
  assert.equal(api.getCy(), cy);

  api.pinPositionsAndSkipLayout({ n1: { x: 5, y: 6 } });
  assert.deepEqual(r.positionsRef.current.get('n1'), { x: 5, y: 6 });
  assert.notEqual(cy.scratch('_skipNextLayout'), true, 'no skip unless asked');
  api.pinPositionsAndSkipLayout({}, true);
  assert.equal(cy.scratch('_skipNextLayout'), true, 'the next sync skips its layout pass');

  const m = api.anchorMetrics('b');
  assert.equal(m.x, 100); assert.equal(m.y, 0);
  assert.ok(m.radius >= 19, `radius from the node's outer size (${m.radius})`);
  assert.equal(api.anchorMetrics('nope'), null);
  assert.deepEqual(api.nodeCentroidExcluding('z'), { x: 100 / 3, y: 100 / 3 });

  api.componentRingRefine();
  assert.ok(r.layoutRef.current, 'the settle pass is held so a later one can stop it');
  r.layoutRef.current.stop();
  const a = cy.getElementById('a').position(), z = cy.getElementById('z').position();
  assert.ok(Math.hypot(a.x - z.x, a.y - z.y) > 0, 'components are placed apart');
  assert.equal(cy.nodes(':locked').length, 0, 'nothing left locked');
  } finally {
    try { r.layoutRef.current && r.layoutRef.current.stop(); } catch { /* not started */ }
    cy.destroy();
  }
});

test('the canvas renders its wrapper without loading cytoscape (server render, read-only label)', () => {
  const h = renderToStaticMarkup(<CytoscapeCanvas elements={[]} ariaLabel="Schema: 0 node types, 0 relationship types" onCanvasKeyDown={() => {}} background="#FAFBFD" />);
  assert.match(h, /^<div style="position:relative;width:100%;height:100%" class="cy-canvas-wrap" role="img" aria-label="Schema: 0 node types, 0 relationship types" tabindex="0"><div style="background:#FAFBFD;width:100%;height:100%"><\/div><\/div>$/);
  const bare = renderToStaticMarkup(<CytoscapeCanvas elements={[]} nodesDraggable={false} />);
  assert.doesNotMatch(bare, /role=|tabindex/, 'no label, no key handler: no role, not tabbable');
  assert.equal(canvasColorFor, colorFor, 'colorFor is still importable from the canvas module');
});

test('icon catalog: names in either case, the HTTP glyph, color inlined for the canvas, search', () => {
  const url = getIconUrl('Box', '#FFFFFF');
  assert.match(url, /^data:image\/svg\+xml;utf8,/);
  const svg = decodeURIComponent(url.slice('data:image/svg+xml;utf8,'.length));
  assert.match(svg, /^<svg/);
  assert.ok(svg.includes('#FFFFFF') && !svg.includes('currentColor'), 'the stroke color is inlined');
  assert.equal(getIconUrl('Box', '#FFFFFF'), url, 'cached');
  assert.equal(getIconUrl('file-text', '#000'), getIconUrl('FileText', '#000'), 'kebab-case names resolve');
  assert.match(decodeURIComponent(getIconUrl('HTTP')), />HTTP<\/text>/);
  assert.equal(getIconUrl('NoSuchIcon'), null);
  assert.equal(getIconUrl(''), null);
  const keys = iconKeys();
  assert.ok(keys.length > 1000);
  assert.deepEqual(keys, [...keys].sort());
  assert.ok(searchIcons('arrow right').includes('ArrowRight'));
  assert.equal(searchIcons('', 5).length, 5);
  assert.deepEqual(searchIcons('zzzz-no-icon'), []);
  assert.match(renderToStaticMarkup(<IconByName name="Check" size={14} />), /^<svg[^>]*width="14"/);
  assert.equal(renderToStaticMarkup(<IconByName name="NoSuchIcon" />), '');
});

test('reifyui/graph never names cytoscape: an app that shows only Connect or Logs need not install it', () => {
  const dir = new URL('../src/graph/', import.meta.url);
  const files = readdirSync(dir).filter((f) => /\.(js|jsx)$/.test(f) && f !== 'cytoscape.js');
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(src, /(from|import\()\s*['"]cytoscape/, `${f} imports a cytoscape package`);
  }
  // the opt-in entry is the one place that does, and it is a separate build entry
  assert.match(readFileSync(new URL('cytoscape.js', dir), 'utf8'), /from 'cytoscape-edgehandles'/);
  assert.match(readFileSync(new URL('../tsup.config.ts', import.meta.url), 'utf8'), /'graph-cytoscape': 'src\/graph\/cytoscape\.js'/);
});
