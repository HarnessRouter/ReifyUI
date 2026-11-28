// reifyui/graph-cytoscape — importing it registers cytoscape, cytoscape-fcose and
// cytoscape-edgehandles for every reifyui/graph canvas (the app installs the three packages).
/** The registered cytoscape function (the same one the canvases use). */
export const cytoscape: (...args: any[]) => any;
