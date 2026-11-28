// Every word the schema canvas shows a person: labels, buttons, placeholders, tooltips, aria
// labels, empty states, toasts and dialog text. The defaults are the AgentStudio studio's text
// exactly, so a host that passes no `strings` renders what it rendered before the move.
//
// A value is a string, or a function of the values the sentence carries (the arguments are listed
// beside each one). A host may replace a function with a plain string when it does not need them.
export const DEFAULT_SCHEMA_STRINGS = {
  // ── Toolbar ──────────────────────────────────────────────────────────────
  editTitle: 'Inspect / edit selected type',
  addType: '+ Type',
  addTypeTitle: 'Add a type',
  discard: 'Discard',
  save: 'Save',
  saving: 'Saving…',
  savingQuiet: 'saving…',

  // ── Canvas ───────────────────────────────────────────────────────────────
  schemaAria: (nv, ne) => `Schema: ${nv} node type${nv === 1 ? '' : 's'}, ${ne} relationship type${ne === 1 ? '' : 's'}`,
  emptyHint: 'This graph is empty. Add a type to start.',
  peerMoving: (name, label) => `${name} is moving ${label}`,

  // ── Loading and load errors (when the canvas loads the graph itself) ─────
  noBinding: 'No graph binding (assetRef missing).',
  loadRefusedTitle: 'You don’t have access to this graph',
  loadRefusedBody: 'Ask its owner for access.',
  loadMissingTitle: 'This graph was not found',
  loadMissingBody: 'It may have been removed.',
  loadFailedTitle: 'This graph could not be loaded',
  loadFailedBody: 'Check your connection and try again.',
  retry: 'Retry',

  // ── Type editor ──────────────────────────────────────────────────────────
  nothingSelected: 'Nothing selected',
  nothingSelectedHint: 'click a type in the diagram to edit it',
  descriptionPlaceholder: 'Add a description…',
  recordType: 'record type',
  linkType: 'link type',
  close: 'Close',
  color: 'Color',
  icon: 'Icon',
  caption: 'Caption',
  captionNone: 'Type and id',
  captionHint: (label) => `Which field labels each ${label} on the canvas.`,
  endpoints: 'Endpoints',
  endpointSource: 'source',
  endpointTarget: 'target',
  endpointRemoveColumn: 'remove',
  endpointRemove: 'Remove',
  removePending: 'Remove pending',
  sourcePick: 'source…',
  targetPick: 'target…',
  addEndpoint: 'Add endpoint',
  properties: 'Properties',
  noProperties: 'no properties yet',
  propName: 'name',
  propType: 'type',
  propNamePlaceholder: 'property_name',
  dimPlaceholder: 'dim',
  addProperty: '+ Add property',
  saveNewName: 'Save new name',
  keepOldName: 'Keep the old name',
  semanticOn: 'Semantic search is on. Click to turn it off',
  semanticTurnOn: 'Turn on semantic search for this field',
  semanticWillTurnOn: 'Semantic search will be turned on. Click to skip it',
  deleteField: 'Delete this field',
  deletingVertexType: (label) => `Deleting ${label} and all of its records…`,
  deletingEdgeType: (label) => `Deleting ${label} links…`,
  deleteThisType: 'Delete this type',
  deleteVertexTypeHint: (label) => `Removes ${label} from the graph along with every ${label} record and its links.`,
  deleteEdgeTypeHint: (label) => `Removes ${label} from the graph along with every ${label} link between records.`,
  unsavedChanges: 'Unsaved changes',

  // ── Icon picker ──────────────────────────────────────────────────────────
  chooseIcon: 'Choose an icon',
  iconFilterPlaceholder: 'type to filter…',
  noIconsMatch: (q) => `no icons match “${q}”`,

  // ── New type ─────────────────────────────────────────────────────────────
  newType: 'New type',
  edgeLabelPlaceholder: 'Label (e.g. WORKS_AT)',
  vertexLabelPlaceholder: 'Label (e.g. Project)',
  vertex: 'Vertex',
  edge: 'Edge',
  sourcePickCap: 'Source…',
  targetPickCap: 'Target…',
  edgeDirectionHint: 'Links point from the source type to the target type. Both can be the same type.',
  edgeNeedsVertex: 'Add a vertex type first. An edge links two vertex types.',
  cancel: 'Cancel',
  create: 'Create',
  creating: 'Creating…',

  // ── Name the drawn link ──────────────────────────────────────────────────
  linkNamePlaceholder: 'LINK_NAME (e.g. WORKS_AT)',
  linkAddsPair: (label) => `Adds this pair to the existing ${label} links.`,
  alreadyLinked: (from, to, label) => `${from} and ${to} are already linked with ${label}.`,

  // ── Toasts ───────────────────────────────────────────────────────────────
  toastBusy: 'This type is being updated right now. Please try again in a moment.',
  toastUnavailable: 'This action is not available yet.',
  dismiss: 'Dismiss',

  // ── Error dialogs ────────────────────────────────────────────────────────
  errorTitle: 'That did not work',
  errorDefault: 'That change could not be saved. Please try again.',
  errorNameTaken: 'That name is already in use here. Pick a different one.',
  errorGone: 'That item no longer exists. Reload the graph and try again.',
  errorIndexed: 'Turn off search options on this field first, then delete it.',
  failCreateType: 'The type could not be created.',
  failCreateLink: 'The link could not be created.',
  failRenameField: 'The field could not be renamed.',
  failDeleteField: 'The field could not be deleted.',
  failSemanticOn: 'Semantic search could not be turned on.',
  failSemanticOff: 'Semantic search could not be turned off.',
  failDeleteType: 'The type could not be deleted.',
  failSave: 'Your changes could not be saved.',
  saveSomeFailedTitle: 'Some changes could not be saved',
  badNameTitle: 'That name will not work',
  badNameBody: 'Field names start with a letter or underscore and use only letters, numbers, and underscores.',

  // ── Confirmations ────────────────────────────────────────────────────────
  deleteFieldTitle: (name) => `Delete field "${name}"`,
  // (name, label, indexed): indexed = the field has search turned on
  deleteFieldBody: (name, label, indexed) => `This removes "${name}" from every ${label}. Values already saved on existing records stop showing anywhere${indexed ? ', and search on this field turns off' : ''}. This cannot be undone.`,
  deleteTypeTitle: (label) => `Delete ${label}`,
  deleteVertexTypeBody: (label) => `This permanently deletes the ${label} type, every ${label} record in this graph, and all of their links. This cannot be undone.`,
  deleteEdgeTypeBody: (label) => `This permanently deletes the ${label} link type and removes every ${label} link between records. The records on both ends stay. This cannot be undone.`,
  deleteConfirm: 'Delete',
};

/** A lookup over the defaults with the host's overrides on top: t('key', ...values). An unknown
 *  key returns the key itself, so a missing word shows up instead of vanishing. */
export function makeSchemaT(overrides) {
  const table = overrides ? { ...DEFAULT_SCHEMA_STRINGS, ...overrides } : DEFAULT_SCHEMA_STRINGS;
  return (key, ...args) => {
    const v = table[key];
    if (typeof v === 'function') return v(...args);
    return v == null ? key : v;
  };
}
