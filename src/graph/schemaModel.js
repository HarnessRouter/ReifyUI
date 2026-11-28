// The schema canvas's rules that need no React: what counts as a pending edit, how a drag becomes
// a position draft, which published schema the canvas takes, how a failed change is said, and the
// per-change save. Moved out of the AgentStudio studio's SpacesGraphView.jsx unchanged, into
// functions of their own so they can be tested without a canvas.
import { schemaVersionNum, semanticIndexFor } from './vgraph.js';

/** The empty edit draft of one type. */
export const EMPTY_DRAFT = Object.freeze({ color: null, icon: null, props: [], addConns: [], removeConns: [] });

/** A fresh, writable empty draft (what an edit of a type with no draft yet starts from). */
export function emptyDraft() {
  return { color: null, icon: null, props: [], addConns: [], removeConns: [] };
}

/** Whether a type draft holds anything to save. */
export function draftHasContent(d) {
  return !!d && (d.color != null || d.icon != null || d.description != null || d.labelProps != null
    || (d.props && d.props.length) || (d.addConns && d.addConns.length) || (d.removeConns && d.removeConns.length));
}

// Edge labels read as UPPER_SNAKE_CASE link names (WORKS_AT). Normalize as
// the user types: uppercase, spaces to underscores, strip everything else,
// and never start with a digit (identifier rule).
export function normalizeEdgeLabel(v) {
  return String(v || '')
    .toUpperCase()
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_]/g, '')
    .replace(/^[0-9]+/, '')
    .slice(0, 64);
}

/** A property name the schema accepts: a letter or underscore, then letters, digits, underscores. */
export const FIELD_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * The drag-end handler that turns a node drag into a position draft, bound to the setter it is
 * given. The canvas rebuilds it whenever the setter changes (useCallback over [setPositionDrafts]):
 * the setter is NOT identity-stable — it swaps from local state to the shared collab draft when
 * the host's realtime layer connects, and a handler frozen on the FIRST (local) setter silently
 * orphaned every later drag from the shared doc.
 */
export function positionDraftWriter(setPositionDrafts) {
  return (cyNodeId, pos, data) => {
    const label = (data && data.id) || cyNodeId;
    if (!label || !pos) return;
    setPositionDrafts((p) => ({ ...p, [label]: { x: Math.round(pos.x), y: Math.round(pos.y) } }));
  };
}

/** What a Save would send: the dragged positions and the types with something pending. */
export function pendingEdits(positionDrafts, typeDrafts) {
  return {
    posEntries: Object.entries(positionDrafts || {}),
    draftEntries: Object.entries(typeDrafts || {}).filter(([, d]) => draftHasContent(d)),
  };
}

/**
 * The positions a save persists: ONLY the mouse-up drafts, rounded. Never harvest the canvas's
 * node positions — the canvas can hold mid-glide animation coordinates (a peer's node easing
 * toward its target) and any presentation transform, and persisting harvested render coordinates
 * is how positions drifted a little on every save.
 */
export function positionsToSave(posEntries) {
  const positions = {};
  for (const [label, pos] of posEntries) positions[label] = { x: Math.round(pos.x), y: Math.round(pos.y) };
  return positions;
}

/**
 * The canvas state after a published schema arrives on the live channel. Applied only when
 * STRICTLY newer: schema_version is monotonic and bumps on every save (ui edits included), so an
 * equal-version live doc is the same truth at best — and at worst a stale serialization (e.g. one
 * captured without the ui overlay) that would repaint every type default-green and then poison
 * the next save's diff base. The freshly fetched graph always wins ties. Skipped while the first
 * load is in flight. Ordering goes through schemaVersionNum: Number("2.10") is 2.1 < 2.9.
 */
export function withLiveGraph(state, liveGraph) {
  if (!liveGraph || state.loading) return state;
  const cur = schemaVersionNum(state.graph && state.graph.schema_version);
  const next = schemaVersionNum(liveGraph.schema_version);
  if (state.graph && cur && next && next <= cur) return state;
  return { ...state, graph: liveGraph, error: null };
}

/**
 * How a failed change is said. A transient toast for "retry shortly" cases (a schema-change job
 * holds a write fence on the label → the gateway 409s writes to it; a route this deployment lacks
 * → 404/405); a dialog for everything that needs acknowledgment, in plain words — never the raw
 * transport detail. `t` is the canvas's string lookup.
 */
export function describeFailure(e, fallback, t) {
  const status = e && e.status;
  if (status === 409) return { toast: t('toastBusy') };
  if (status === 404 || status === 405) return { toast: t('toastUnavailable') };
  const raw = String((e && e.message) || '');
  let message = fallback || t('errorDefault');
  if (/already exists/i.test(raw)) message = t('errorNameTaken');
  else if (/not found/i.test(raw)) message = t('errorGone');
  else if (/referenced by/i.test(raw) && /index/i.test(raw)) message = t('errorIndexed');
  return { dialog: { title: t('errorTitle'), message, variant: 'error' } };
}

/**
 * The per-change save, for hosts without a batched save (`onSave`): every pending edit as its own
 * call on the graph client, in this order — dragged positions, then per type: ui (color, icon,
 * caption), description, added properties (+ a semantic index where asked), added connections,
 * removed connections. Resolves the graph the last call returned.
 *
 * TODO(schema-batch): vg-gateway is growing POST /v1/graphs/{kb}/schema-batch (parallel work). Once
 * it ships, build the same op list and send it in ONE client.schemaBatch(kb, subgraph, ops) call.
 */
export async function saveEditsOneByOne(client, kb, subgraph, posEntries, draftEntries) {
  let g = null;
  // Persist ONLY the dragged nodes' mouse-up positions. Positions render
  // verbatim from persisted coordinates, so undragged nodes need no
  // write — and harvesting cy positions would persist render-time
  // coordinates (mid-animation frames), the source of save-over-save
  // position drift.
  for (const [label, pos] of posEntries) {
    g = await client.patchUi(kb, subgraph, 'vertex', label,
      { position: { x: Math.round(pos.x), y: Math.round(pos.y) } });
  }
  for (const [key, d] of draftEntries) {
    const sep = key.indexOf(':');
    const kind = key.slice(0, sep);
    const label = key.slice(sep + 1);
    const isVertex = kind === 'vertex';
    const ui = {};
    if (d.color != null) ui.color = d.color;
    if (d.icon != null) ui.icon = d.icon;
    if (d.labelProps != null) ui.labelProps = d.labelProps;
    if (Object.keys(ui).length) g = await client.patchUi(kb, subgraph, kind, label, ui);
    if (d.description != null) g = await client.patchTypeMeta(kb, subgraph, kind, label, d.description);
    for (const raw of (d.props || [])) {
      if (!raw.name || !raw.name.trim()) continue;   // ignore blank rows
      const name = raw.name.trim();
      const body = { name, type: raw.type };
      if (raw.type === 'vector') body.dimensions = Number(raw.dimensions) || null;
      g = await (isVertex
        ? client.addVertexProperty(kb, subgraph, label, body)
        : client.addEdgeProperty(kb, subgraph, label, body));
      // Semantic search requested on the new field → register its index
      // (dims picked by field name: prose-like fields go wide).
      if (isVertex && raw.type === 'string' && raw.semantic) {
        g = await client.addIndex(kb, subgraph, 'vertex', label, semanticIndexFor(name));
      }
    }
    for (const c of (d.addConns || [])) g = await client.addConnection(kb, subgraph, label, c.from_type, c.to_type);
    for (const c of (d.removeConns || [])) g = await client.removeConnection(kb, subgraph, label, c.from_type, c.to_type);
  }
  return g;
}
