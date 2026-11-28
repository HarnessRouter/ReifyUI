// cytoscape, cytoscape-fcose and cytoscape-edgehandles are OPTIONAL peers: only an app that draws
// a graph canvas installs them, so nothing in reifyui/graph imports them, not even lazily. A
// dynamic import() would not do: Rollup and webpack resolve its specifier at BUILD time, so an app
// that shows only the Connect or Logs pane, without cytoscape installed, would fail to build (the
// trap FilePreview's parseWorkbook note describes for xlsx).
//
// An app that draws the canvas brings the library in itself, once, before the first canvas mounts:
//   import 'reifyui/graph-cytoscape';     // imports the three packages and registers them
// or, with modules it already imports:
//   configureCytoscape({ cytoscape, fcose, edgehandles });
// Then every canvas mounts synchronously, as it did when it imported cytoscape itself. A canvas
// that mounts before either waits for it and mounts the moment it arrives.
//
// The registered library lives on a global slot, not in this module, so it is shared by the ESM
// chunks, by the CJS builds (which each carry their own copy of this module) and by any second
// copy of the package an app ends up with.

const KEY = Symbol.for('reifyui.graph.cytoscape');

function slot() {
  const g = globalThis;
  if (!g[KEY]) g[KEY] = { cytoscape: null, waiters: [] };
  return g[KEY];
}

const unwrap = (m) => (m && m.default) || m;

// Register the two extensions. Cytoscape keeps extensions on its module-level prototype, so a
// second registration (another canvas in the same app already did it) is a no-op or a warning;
// the guard keeps a throw from one of them from breaking the canvas.
function register({ cytoscape, fcose, edgehandles }) {
  const cy = unwrap(cytoscape);
  if (typeof cy !== 'function') throw new Error('configureCytoscape: `cytoscape` is not the cytoscape function');
  const f = unwrap(fcose);
  const eh = unwrap(edgehandles);
  if (f) { try { cy.use(f); } catch { /* already registered */ } }
  if (eh) { try { cy.use(eh); } catch { /* already registered */ } }
  return cy;
}

/** Hand the canvas the cytoscape modules (`fcose` = force layouts, `edgehandles` = drag-to-connect;
 *  either may be omitted). Canvases waiting for it mount now; later ones mount synchronously. */
export function configureCytoscape(mods) {
  const s = slot();
  s.cytoscape = register(mods || {});
  const waiting = s.waiters.splice(0);
  for (const resolve of waiting) resolve(s.cytoscape);
  return s.cytoscape;
}

/** The registered cytoscape function, or null while none has been handed over. */
export function loadedCytoscape() {
  return slot().cytoscape;
}

/** Resolves the registered cytoscape function: now, or once configureCytoscape() runs. */
export function loadCytoscape() {
  const s = slot();
  if (s.cytoscape) return Promise.resolve(s.cytoscape);
  return new Promise((resolve) => { s.waiters.push(resolve); });
}
