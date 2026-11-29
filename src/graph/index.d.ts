// reifyui/graph — public type surface (hand-authored; the source is plain-ESM React).
import type { ComponentType, CSSProperties, ForwardRefExoticComponent, KeyboardEvent, ReactElement, ReactNode, RefAttributes, RefObject } from 'react';

/** Everything the panes ask a host for, bound to the host's API base and auth. */
export interface GraphClient {
  getConnect(graphId: string): Promise<unknown>;
  putConnect(graphId: string, registry: unknown): Promise<unknown>;
  testConnectTool(graphId: string, tool: string, args: Record<string, unknown>): Promise<unknown>;
  listConnectKeys(graphId: string): Promise<unknown[]>;
  /** `readOnly`: the key may only read; the answer's `read_only` says what was minted. */
  createConnectKey(graphId: string, name: string, opts?: { readOnly?: boolean }): Promise<unknown>;
  revokeConnectKey(graphId: string, keyId: string): Promise<unknown>;
  fetchAudit(graphId: string, params: { limit?: number; cursor?: string | null; q?: string }): Promise<unknown>;
  /** Absolute URL for a gateway path (the MCP endpoint shown to the user). */
  endpointUrl(path: string): string;
}
export interface ConnectPaneProps { graphId: string; client: GraphClient; liveRegistry?: unknown; }
export interface LogsPaneProps {
  graphId: string;
  client: GraphClient;
  /** The mark shown for entries the product's own copilot wrote; a generic icon when absent. */
  copilotMark?: ReactNode;
}
export const ConnectPane: ComponentType<ConnectPaneProps>;
export const LogsPane: ComponentType<LogsPaneProps>;
export const Skeleton: ComponentType<Record<string, unknown>>;
export function fmtUnits(consumption: unknown): string | null;
export function relativeTime(ts: number | string | null | undefined): string | null;
export function absoluteTime(ts: number | string | null | undefined): string | null;

// ── Graph schema shapes ─────────────────────────────────────────────────────

export interface SchemaProperty { name: string; type: string; dimensions?: number | null; id?: string; [k: string]: unknown; }
export interface SchemaIndex { name: string; property: string; type: string; embedder?: string; dimensions?: number; [k: string]: unknown; }
export interface SchemaConnection { from_type: string; to_type: string; }
export interface SchemaTypeUi {
  color?: string;
  icon?: string;
  position?: { x: number; y: number };
  labelProps?: string[];
  caption?: string;
  [k: string]: unknown;
}
export interface SchemaType {
  label?: string;
  name?: string;
  description?: string;
  properties?: SchemaProperty[];
  indices?: SchemaIndex[];
  connections?: SchemaConnection[];
  ui?: SchemaTypeUi;
  [k: string]: unknown;
}
/** A graph schema as the gateway returns it (`node_types` is the legacy name of `vertex_types`). */
export interface GraphSchema {
  vertex_types?: SchemaType[];
  node_types?: SchemaType[];
  edge_types?: SchemaType[];
  schema_version?: string | number;
  [k: string]: unknown;
}
/** One type's pending edits, keyed `${kind}:${label}` in a TypeDrafts map. */
export interface TypeDraft {
  color?: string | null;
  icon?: string | null;
  description?: string | null;
  labelProps?: string[] | null;
  props?: Array<{ name: string; type: string; dimensions?: number | string | null; semantic?: boolean }>;
  addConns?: SchemaConnection[];
  removeConns?: SchemaConnection[];
}
export type TypeDrafts = Record<string, TypeDraft>;
export type PositionDrafts = Record<string, { x: number; y: number }>;
type SetState<T> = (next: T | ((prev: T) => T)) => void;
/** The shared edit draft a realtime host keeps (useGraphCollab().draftStore): drop-in for local state. */
export interface SchemaDraftStore {
  typeDrafts: TypeDrafts;
  positionDrafts: PositionDrafts;
  setTypeDrafts: SetState<TypeDrafts>;
  setPositionDrafts: SetState<PositionDrafts>;
}

// ── The graph transport ─────────────────────────────────────────────────────

/** Where the module's graph client sends requests: `base` (default `/api/vg`) and the headers
 *  each request carries (called per request, so a token refresh is picked up). */
export interface VgraphTransport { base?: string; headers?: () => Record<string, string>; }
/** Configure the module's graph client once at boot. */
export function configureVgraph(transport: VgraphTransport | null): void;

/** The graph client: every mutation resolves the re-adapted graph. The module's `vgraph` is one;
 *  SchemaCanvas takes any object with the methods it uses (`client`). */
export interface VgraphClient {
  getGraph(kb: string, subgraph?: string): Promise<GraphSchema>;
  patchUi(kb: string, subgraph: string, kind: 'vertex' | 'edge', label: string, ui: SchemaTypeUi): Promise<GraphSchema>;
  addVertexType(kb: string, subgraph: string, label: string, description: string, ui?: SchemaTypeUi): Promise<GraphSchema>;
  addEdgeType(kb: string, subgraph: string, label: string, description: string, connections: SchemaConnection[], ui?: SchemaTypeUi): Promise<GraphSchema>;
  patchTypeMeta(kb: string, subgraph: string, kind: 'vertex' | 'edge', label: string, description: string): Promise<GraphSchema>;
  addVertexProperty(kb: string, subgraph: string, label: string, prop: { name: string; type: string; dimensions?: number | null }): Promise<GraphSchema>;
  addEdgeProperty(kb: string, subgraph: string, label: string, prop: { name: string; type: string; dimensions?: number | null }): Promise<GraphSchema>;
  patchProperty(kb: string, subgraph: string, kind: 'vertex' | 'edge', label: string, name: string, patch: Record<string, unknown>): Promise<GraphSchema>;
  deleteProperty(kb: string, subgraph: string, kind: 'vertex' | 'edge', label: string, name: string): Promise<GraphSchema>;
  addIndex(kb: string, subgraph: string, kind: 'vertex' | 'edge', label: string, index: SchemaIndex): Promise<GraphSchema>;
  removeIndex(kb: string, subgraph: string, kind: 'vertex' | 'edge', label: string, indexName: string): Promise<GraphSchema>;
  scheduleSchemaChange(kb: string, op: string, params: Record<string, unknown>): Promise<{ job_id: string; status?: string }>;
  getSchemaChange(kb: string, jobId: string): Promise<{ status: string; error?: string; [k: string]: unknown }>;
  addConnection(kb: string, subgraph: string, label: string, from_type: string, to_type: string): Promise<GraphSchema>;
  removeConnection(kb: string, subgraph: string, label: string, from_type: string, to_type: string): Promise<GraphSchema>;
  [method: string]: (...args: any[]) => Promise<unknown>;
}
export const vgraph: VgraphClient;
export const DATA_TYPES: readonly string[];
export function parseAssetRef(ref: string | null | undefined): { kb: string; subgraph: string };
export function schemaVersionNum(v: unknown): number;
export function semanticDimsFor(propName: string): number;
export function semanticIndexFor(propName: string, dims?: number): SchemaIndex;
export function semanticIndexOn(type: SchemaType | null | undefined, propName: string): SchemaIndex | null;
/** Poll a schema-change job until it is done or failed; `client` defaults to the module's vgraph. */
export function pollSchemaChange(kb: string, jobId: string, opts?: {
  intervalMs?: number; timeoutMs?: number; onTick?: (job: unknown) => void; client?: Pick<VgraphClient, 'getSchemaChange'>;
}): Promise<{ status: string; error?: string; [k: string]: unknown }>;

// ── Realtime + draft ────────────────────────────────────────────────────────

export interface GraphCollabUser { id: string; name?: string; }
export interface GraphDragPeer { id: string; name: string; color: string; label: string; x: number; y: number; }
export interface GraphCollab {
  /** Connected to the doc (false = fall back to refresh-based UX). */
  ready: boolean;
  /** The latest server-published schema (null until one arrives). */
  liveGraph: GraphSchema | null;
  peers: Array<{ id: string; name: string; mode: 'viewing' | 'editing'; drag: unknown; self: boolean }>;
  copilotBuilding: boolean;
  /** Latest copilot-shown query: {query, note, requested_by, version}. */
  explorer: { query: string; note?: string; requested_by?: string; version: number } | null;
  /** Latest published Connect tool registry. */
  connect: unknown;
  setEditing(editing: boolean): void;
  setDrag(label: string | null, pos?: { x: number; y: number }): void;
  /** The shared draft as it is now; pass it to clearDraftEntries after a save. */
  snapshotDraft(): unknown;
  /** Remove exactly the draft entries a save consumed (value-compared). */
  clearDraftEntries(consumed: unknown): void;
  dragPeers: GraphDragPeer[];
  draftStore: SchemaDraftStore;
}
/** Live channel for one graph: `fetchTicket(graphId)` resolves the host's short-lived doc ticket. */
export function useGraphCollab(graphId: string, user: GraphCollabUser, opts?: {
  fetchTicket?: (graphId: string) => Promise<unknown>;
}): GraphCollab;
/** The draft as a full graph JSON (current truth + pending edits). Synchronous. */
export function materializeDraft(graph: GraphSchema | null | undefined, draft: {
  typeDrafts?: TypeDrafts; positions?: PositionDrafts;
}): GraphSchema;
/** Post a materialized draft to the service's save route; resolves the settled graph. Throws an
 *  Error with `.friendly = true` and words for the person on the conflict contract. */
export function saveDraft(graphId: string, kb: string, draftGraph: GraphSchema, opts: {
  request: (path: string, init: RequestInit) => Promise<Response>;
}): Promise<GraphSchema | null>;

// ── The canvas ──────────────────────────────────────────────────────────────

export interface CytoscapeElement {
  data: { id: string; source?: string; target?: string; [k: string]: unknown };
  position?: { x: number; y: number };
  classes?: string;
  grabbable?: boolean;
}
/** The canvas's ref API (what the data explorer and thumbnail capture drive it through). */
export interface CytoscapeCanvasHandle {
  /** The cytoscape core, or null before it mounts (it mounts once cytoscape is registered). */
  getCy(): any;
  runIncrementalLayout(opts?: { anchorId?: string; newNodeIds?: string[]; opts?: Record<string, unknown> }): void;
  fit(): void;
  /** Seed positions for nodes about to be added; skipLayout = no layout pass on the next sync. */
  pinPositionsAndSkipLayout(positionsByKey: Record<string, { x: number; y: number }>, skipLayout?: boolean): void;
  anchorMetrics(id: string): { x: number; y: number; radius: number } | null;
  nodeCentroidExcluding(excludeId?: string): { x: number; y: number } | null;
  /** Re-lay the whole canvas by connected component, then a short fcose settle. */
  componentRingRefine(): void;
}
export interface CytoscapeCanvasProps {
  elements: CytoscapeElement[];
  /** 'preset' (saved positions), 'fcose' (default, force layout) or 'fcose-explore' (caller-driven). */
  layout?: 'preset' | 'fcose' | 'fcose-explore';
  selectedId?: string | null;
  onTapNode?(id: string, data: Record<string, unknown>): void;
  onTapEdge?(id: string, data: Record<string, unknown>): void;
  onDblTapNode?(id: string, data: Record<string, unknown>): void;
  onDblTapEdge?(id: string, data: Record<string, unknown>): void;
  onContextMenuNode?(id: string, data: Record<string, unknown>, pos: { x: number; y: number }): void;
  onBackgroundTap?(): void;
  onNodeDragEnd?(id: string, pos: { x: number; y: number }, data: Record<string, unknown>): void;
  onNodeGrab?(id: string, pos: { x: number; y: number }): void;
  onNodeDrag?(id: string, pos: { x: number; y: number }): void;
  onNodeFree?(id: string, pos: { x: number; y: number }): void;
  /** Drag-to-connect: hovering a node arms its whole rim. */
  edgeDrawEnabled?: boolean;
  onEdgeDraw?(sourceId: string, targetId: string, renderedPos: { x: number; y: number }): void;
  /** Glide existing nodes to incoming positions (collab hosts). */
  animatePositions?: boolean;
  /** A count badge on each listed node. */
  badges?: Record<string, number>;
  /** Hold renderer resizes (the host is dragging a divider); refits on release. */
  frozen?: boolean;
  background?: string;
  className?: string;
  style?: CSSProperties;
  /** The wrapper gets role="img" and this label. */
  ariaLabel?: string;
  /** The wrapper becomes tabbable and gets these keys. */
  onCanvasKeyDown?(e: KeyboardEvent<HTMLDivElement>): void;
  /** false: no node can be grabbed or moved. Default true. */
  nodesDraggable?: boolean;
  /** Once the cytoscape instance exists; `late` = cytoscape was registered after the first commit. */
  onCyReady?(cy: any, info: { late: boolean }): void;
}
export const CytoscapeCanvas: ForwardRefExoticComponent<CytoscapeCanvasProps & RefAttributes<CytoscapeCanvasHandle>>;
export const FCOSE_LAYOUT: Readonly<Record<string, unknown>>;
export const FCOSE_LAYOUT_INCREMENTAL: Readonly<Record<string, unknown>>;
/** Register the cytoscape modules the app imported (`import 'reifyui/graph-cytoscape'` does this
 *  for you). reifyui/graph never imports cytoscape itself: a canvas that mounts before this waits. */
export function configureCytoscape(mods: { cytoscape: unknown; fcose?: unknown; edgehandles?: unknown }): unknown;
/** Resolves the registered cytoscape function: now, or once configureCytoscape() runs. */
export function loadCytoscape(): Promise<unknown>;
export const LABEL_COLORS: Readonly<Record<string, { fill: string; ring: string }>>;
/** A label's default (fill, ring) pair: named labels have their own, the rest hash into a palette. */
export function colorFor(label: string): { fill: string; ring: string };
/** A schema as canvas elements: one node per vertex type, one edge per connection. `posDrafts` and
 *  `typeDrafts` overlay unsaved edits (dashed `preview` edges for added connections). */
export function buildSchemaElements(
  graph: GraphSchema | null | undefined,
  posDrafts?: PositionDrafts | null,
  typeDrafts?: TypeDrafts | null,
  opts?: { edgeColor?: string },
): CytoscapeElement[];
export const DEFAULT_SWATCHES: readonly string[];
export const DEFAULT_CANVAS_BACKGROUND: string;
export const DEFAULT_EDGE_COLOR: string;

// ── Where a schema's types go: ONE rule for every app's schema drawing (schemaLayout.js) ──────────────────────
export interface SchemaPoint { x: number; y: number }
/** A type's stored position read for the drawing: keep it (`saved`), or lay it out by the rule because it is still on
 *  a retired template default (`was`); `frame` is that template's default for the type, whatever its position now. */
export interface SchemaPlacement { saved: SchemaPoint | null; was: SchemaPoint | null; frame: SchemaPoint | null }
/** The canvas draws every type as a disc this many pixels across. */
export const SCHEMA_NODE_SIZE: number;
/** How much longer than the base estimate a schema link is where no two types share more than one link. */
export const SCHEMA_SPREAD: number;
/** The canvas's step between two links that join the same two types. */
export const FAN_STEP: number;
/** Saved positions that were a template's default and no longer are (by type name): drawn by the rule. */
export const RETIRED_POSITIONS: Readonly<Record<string, SchemaPoint>>;
/** What a type with this name takes up: its disc's radius, and the disc with its name under it (w wide, h tall). */
export function footprint(caption: string, size?: number): { r: number; w: number; h: number };
/** How far apart a schema's types go: SCHEMA_SPREAD, widened by the most links between any two types. */
export function schemaSpread(nodes: { w: number; h: number }[], edges: { source: string; target: string }[]): number;
export function schemaPlacement(label: string, position: SchemaPoint | null | undefined): SchemaPlacement;
/** Model coordinates for the types with no saved position (and those still on a retired default), each in the whole
 *  schema's arrangement; a saved type is never moved or returned. Deterministic for a schema. */
export function placeUnsavedTypes(
  types: { id: string; caption?: string; saved?: SchemaPoint | null; was?: SchemaPoint | null; frame?: SchemaPoint | null }[],
  links: { source: string; target: string }[],
  o?: { spread?: number; size?: number },
): Map<string, SchemaPoint>;
/** Aims each type's links to itself into its free side (sets data.loopDir and data.loopSweep in place). */
export function aimLoops<T extends CytoscapeElement[]>(elements: T): T;
/** The canvas's sizes at k times (sizesAt(1) is the canvas at 100%). */
export function sizesAt(k: number): { r: number; font: number; nodeText: number; edgeText: number };
/** The check a schema drawing is held to: links that would pass under a type, names on types or on other names. */
export function untangle(
  nodes: { id: string; x: number; y: number; caption: string }[],
  edges: { id: string; source: string; target: string; caption: string }[],
  s: { r: number; font: number; nodeText: number; edgeText: number },
): { bows: Map<string, number>; clashes: number };

// ── Icons ───────────────────────────────────────────────────────────────────

/** A Lucide icon by name (PascalCase or kebab-case), or the "HTTP" text glyph; null when unknown. */
export function IconByName(props: { name: string; size?: number; color?: string; strokeWidth?: number; [k: string]: unknown }): ReactElement | null;
/** Case-insensitive token search over the icon names. */
export function searchIcons(query: string, limit?: number): string[];
/** The named icon as a data: URI with the stroke color inlined (for canvas node images). */
export function getIconUrl(name: string | null | undefined, color?: string): string | null;
/** Every icon name, sorted. */
export function iconKeys(): string[];
/** The inline SVG icon set (close, pencil, chevrons, cornersIn / cornersOut, search, ...). */
export const I: Readonly<Record<string, ReactElement>>;
export function Icon(props: { d: ReactNode; size?: number; stroke?: number; style?: CSSProperties }): ReactElement;

// ── SchemaCanvas ────────────────────────────────────────────────────────────

/** Every word SchemaCanvas shows; the defaults are DEFAULT_SCHEMA_STRINGS. A value is a string or a
 *  function of the values the sentence carries (see the comments in schemaStrings.js). */
export type SchemaStrings = Record<string, string | ((...args: any[]) => string)>;
export const DEFAULT_SCHEMA_STRINGS: Readonly<SchemaStrings>;
/** The dialog API SchemaCanvas asks and tells through (reifyui's useDialog() returns one). */
export interface SchemaDialog {
  alert(opts: { title: string; message: string; variant?: string }): unknown;
  confirm(opts: { title: string; message: string; destructive?: boolean; confirmLabel?: string }): Promise<boolean>;
}
export interface SchemaCanvasProps {
  /** A graph the host already holds. Given (even null = still loading), the canvas never fetches
   *  and shows each new graph it is handed. Omitted, the canvas loads `kb` / `subgraph`. */
  graph?: GraphSchema | null;
  /** The graph client every read and change goes through; the module's `vgraph` by default. */
  client?: Partial<VgraphClient>;
  kb?: string;
  subgraph?: string;
  /** "<kb>#<subgraph>", the studio's binding; `kb` / `subgraph` win when both are given. */
  assetRef?: string;
  /** Server-published schema truth; shown only when its schema_version is strictly newer. */
  liveGraph?: GraphSchema | null;
  /** The shared edit draft (useGraphCollab().draftStore); local state when absent. */
  draftStore?: SchemaDraftStore;
  /** Host save: apply the draft as one batch and resolve the settled graph. Without it, Save sends
   *  each pending change through `client`. Throw an Error with `.friendly` to show its message. */
  onSave?(save: { graph: GraphSchema | null; typeDrafts: TypeDrafts; positions: PositionDrafts }): Promise<GraphSchema | null | undefined>;
  /** typeDescription: false renders a type's description read-only (the host cannot PATCH it). */
  capabilities?: { typeDescription?: boolean };
  /** No editing at all: no pencil, + Type, Save / Discard, drag-to-connect, node drag or editor. */
  readOnly?: boolean;
  /** Realtime presence: editor open/closed, this person's drags, other people's drags. */
  presence?: {
    onEditChange?(editing: boolean): void;
    setDrag?(label: string | null, pos?: { x: number; y: number }): void;
    dragPeers?: GraphDragPeer[];
  };
  /** Called with the canvas ref whenever the shown graph (re)loads (e.g. to capture cy.png()). */
  onReady?(ref: RefObject<CytoscapeCanvasHandle>): void;
  strings?: SchemaStrings;
  theme?: { swatches?: string[]; background?: string; edgeColor?: string };
  /** Replaces the empty-schema line. */
  emptyHint?: string;
  /** A quiet empty state: a ghost glyph, one muted line and "+ Type". */
  quietEmpty?: boolean;
  /** The dialogs to ask and tell through; the mounted <DialogHost>'s when absent. */
  dialog?: SchemaDialog;
  // A host shell that puts the canvas beside other panes:
  /** After a load, a change, a live update or a save: the graph the canvas now shows. */
  onGraphChange?(graph: GraphSchema): void;
  /** After a type and all of its data were deleted. */
  onTypeDeleted?(info: { kind: 'vertex' | 'edge'; label: string }): void;
  /** Show the canvas's transient notes yourself (else it shows them over the canvas). */
  onToast?(message: string): void;
  /** Placed in the canvas toolbar after "+ Type" (e.g. the shell's expand button). */
  toolbarExtra?: ReactNode;
  /** The host is resizing the pane: hold renderer resizes. */
  frozen?: boolean;
  /** Any value; the canvas refits when it changes (pass the shell's layout). */
  fitKey?: unknown;
  /** Glide nodes to incoming positions; on by default with liveGraph, draftStore or presence. */
  animatePositions?: boolean;
  className?: string;
  style?: CSSProperties;
}
export function SchemaCanvas(props: SchemaCanvasProps): ReactElement;
