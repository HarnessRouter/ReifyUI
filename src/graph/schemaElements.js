// A graph schema as Cytoscape elements, and the schema canvas's default look. Moved from the
// AgentStudio studio's SpacesGraphView.jsx (where ContextualGraph's thumbnails, template preview
// and thumbnail generator also import it from). Pure: no canvas, no React.
import { colorFor } from './labelColors.js';
import { getIconUrl } from './iconCatalog.jsx';

/** The color swatches the type editor offers, in order (the first is a new type's color). */
export const DEFAULT_SWATCHES = [
  '#42309C', '#8B73FF', '#A78BFA', '#3B82F6', '#0EA5E9', '#14B8A6',
  '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#64748B', '#111827',
];
/** The schema canvas's background. */
export const DEFAULT_CANVAS_BACKGROUND = '#FAFBFD';
/** A link type's line color when it has no saved one. */
export const DEFAULT_EDGE_COLOR = '#94A3B8';

// Initial schema layout for vertex types with no saved ui.position: a circle.
export function circlePos(idx, n) {
  const R = 90 + n * 26;
  const a = (2 * Math.PI * idx) / Math.max(1, n) - Math.PI / 2;
  return { x: Math.round(R * Math.cos(a)), y: Math.round(R * Math.sin(a)) };
}

// ── Schema → Cytoscape elements (one node per vertex type, one edge per rule).
// `posDrafts` overlays dragged-but-unsaved positions; `typeDrafts` overlays
// unsaved color/icon + connection add/remove edits so the canvas previews the
// pending schema change before Save.
//
// Positions render VERBATIM from persisted ui.position (circle fallback for
// nodes that have none). A render-layer "compaction" pass (uniform scale
// toward the centroid for sparse layouts) used to sit here — it corrupted
// data: the save path harvested the RENDERED coordinates, so every save
// persisted another compaction pass and the whole layout crept toward the
// centroid ("saved position has some inaccuracy even if I save multiple
// times"). Persisted model coordinates are the single truth; any presentation
// scaling must never be harvested back into saves.
//
// `opts.edgeColor` (optional) replaces the default line color of a link type with no saved color.
export function buildSchemaElements(graph, posDrafts, typeDrafts, opts) {
  if (!graph) return [];
  const edgeColor = (opts && opts.edgeColor) || DEFAULT_EDGE_COLOR;
  const drafts = typeDrafts || {};
  const elements = [];
  const vts = graph.vertex_types || graph.node_types || [];
  const savedPos = {};
  vts.forEach((vt, idx) => {
    const label = vt.label || vt.name;
    savedPos[label] = (vt.ui && vt.ui.position) || circlePos(idx, vts.length);
  });
  vts.forEach((vt) => {
    const label = vt.label || vt.name;
    const d = drafts[`vertex:${label}`] || {};
    const color = d.color || (vt.ui && vt.ui.color) || colorFor(label).ring;
    const iconKey = d.icon != null ? d.icon : (vt.ui && vt.ui.icon);
    const iconUrl = iconKey ? getIconUrl(iconKey, '#FFFFFF') : null;
    const pos = (posDrafts && posDrafts[label]) || savedPos[label];
    const data = { id: label, kind: 'vertex', caption: label, color };
    if (iconUrl) data.iconUrl = iconUrl;
    elements.push({ data, position: { x: pos.x, y: pos.y }, grabbable: true });
  });
  (graph.edge_types || []).forEach((et) => {
    const label = et.label || et.name;
    const d = drafts[`edge:${label}`] || {};
    const color = d.color || (et.ui && et.ui.color) || edgeColor;
    const removed = new Set((d.removeConns || []).map((c) => `${c.from_type}->${c.to_type}`));
    const merged = [
      ...(et.connections || []).filter((c) => !removed.has(`${c.from_type}->${c.to_type}`)),
      ...(d.addConns || []),
    ];
    const seen = new Set();
    merged.forEach((c) => {
      if (!c.from_type || !c.to_type) return;
      const key = `${c.from_type}->${c.to_type}`;
      if (seen.has(key)) return; seen.add(key);
      const preview = !(et.connections || []).some((x) => `${x.from_type}->${x.to_type}` === key);
      elements.push({
        data: {
          id: `e-${label}-${c.from_type}-${c.to_type}`,
          kind: 'edge', edgeLabel: label,
          source: c.from_type, target: c.to_type, caption: label, lineColor: color,
        },
        ...(preview ? { classes: 'preview' } : {}),
      });
    });
  });
  return elements;
}
