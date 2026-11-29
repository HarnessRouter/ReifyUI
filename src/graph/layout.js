// reifyui/graph-layout: where a schema's types go and the check a drawing is held to, with nothing else. Pure
// functions, no React and no canvas, so an app (or its tests) can place a schema without loading the canvas,
// the icon catalog or the editor. reifyui/graph exports the same functions.
export {
  placeUnsavedTypes, schemaPlacement, schemaSpread, aimLoops, footprint, RETIRED_POSITIONS,
  SCHEMA_NODE_SIZE, SCHEMA_SPREAD, FAN_STEP,
} from './schemaLayout.js';
export { untangle, sizesAt } from './untangle.js';
