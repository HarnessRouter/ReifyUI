// reifyui/graph — a graph resource as a shared surface: the canvas hook that makes it live,
// the draft flow, the schema canvas, the Connect and Logs panes, and the schema helpers they
// speak through.
//
// Every request the panes make goes through the client the host injects
// ({getConnect, putConnect, testConnectTool, listConnectKeys, createConnectKey,
// revokeConnectKey, fetchAudit, endpointUrl(path)}); the graph transport is configured once
// with configureVgraph(transport), and the schema canvas takes a vgraph-like `client` (the
// configured module client by default). Nothing here knows a host's API base or auth.
//
// The schema canvas draws with cytoscape (+ cytoscape-fcose, cytoscape-edgehandles): optional
// peers this entry never names, so an app that only shows Connect or Logs needs none of them. An
// app that draws the canvas adds `import 'reifyui/graph-cytoscape'` once (or calls
// configureCytoscape). Its styles are reifyui/styles/schema.css.
export { useGraphCollab } from './useGraphCollab.js';
export { materializeDraft, saveDraft } from './draft.js';
export { ConnectPane } from './ConnectPane.jsx';
export { LogsPane } from './LogsPane.jsx';
export { Skeleton } from './Skeleton.jsx';
export { fmtUnits, relativeTime, absoluteTime } from './format.js';
export * from './vgraph.js';
export { SchemaCanvas } from './SchemaCanvas.jsx';
export { DEFAULT_SCHEMA_STRINGS } from './schemaStrings.js';
export { CytoscapeCanvas, FCOSE_LAYOUT, FCOSE_LAYOUT_INCREMENTAL } from './CytoscapeCanvas.jsx';
export { configureCytoscape, loadCytoscape } from './cytoscapeLoader.js';
export { LABEL_COLORS, colorFor } from './labelColors.js';
export {
  buildSchemaElements, DEFAULT_SWATCHES, DEFAULT_CANVAS_BACKGROUND, DEFAULT_EDGE_COLOR,
} from './schemaElements.js';
export {
  placeUnsavedTypes, schemaPlacement, schemaSpread, aimLoops, footprint, RETIRED_POSITIONS,
  SCHEMA_NODE_SIZE, SCHEMA_SPREAD, FAN_STEP,
} from './schemaLayout.js';
export { untangle, sizesAt } from './untangle.js';
export { IconByName, searchIcons, getIconUrl, iconKeys } from './iconCatalog.jsx';
export { I, Icon } from './icons.jsx';
