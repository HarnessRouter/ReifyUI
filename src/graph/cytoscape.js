// reifyui/graph-cytoscape — the one import an app that draws a graph canvas adds:
//   import 'reifyui/graph-cytoscape';
// It imports cytoscape, cytoscape-fcose and cytoscape-edgehandles (the app installs them) and
// registers them for every SchemaCanvas / CytoscapeCanvas. It is a separate entry so that only an
// app that imports it has to resolve the three packages; reifyui/graph itself never names them.
import cytoscapeLib from 'cytoscape';
import fcose from 'cytoscape-fcose';
import edgehandles from 'cytoscape-edgehandles';
import { configureCytoscape } from './cytoscapeLoader.js';

/** The registered cytoscape function (the same one the canvases use). */
export const cytoscape = configureCytoscape({ cytoscape: cytoscapeLib, fcose, edgehandles });
