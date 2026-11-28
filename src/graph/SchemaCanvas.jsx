// The schema canvas: a graph's types drawn on a Cytoscape canvas, with the type editor, new type,
// drag-to-connect, the edit draft and its Save / Discard, and the immediate changes (rename or
// delete a field, semantic search, delete a type). It is the schema half (the LEFT pane) of the
// AgentStudio studio's SpacesGraphView, moved here so every product draws a schema with the same
// component; the data explorer and the dual-pane shell stay with their host.
//
// Behaviour is the studio's, unchanged, when it is given the studio's inputs. What is new is only
// how it is fed: an injected graph client (`client`, the module's own vgraph by default), the
// graph either loaded by the canvas (`kb` + `subgraph`, or `assetRef`) or handed in (`graph`),
// every word in `strings`, the default look in `theme`, and a `readOnly` mode. See index.d.ts for
// every prop. Styles: reifyui/styles/schema.css plus the host's base controls (.btn, .pane-btn,
// .input, .card, .stat-lbl, .hr) and design tokens (--line, --mute, --brand, ...).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CytoscapeCanvas from './CytoscapeCanvas.jsx';
import { colorFor } from './labelColors.js';
import { IconByName, searchIcons } from './iconCatalog.jsx';
import { I } from './icons.jsx';
import { useOptionalDialog } from '../components/Dialog.jsx';
import {
  vgraph, parseAssetRef, DATA_TYPES,
  semanticIndexFor, semanticIndexOn, pollSchemaChange,
} from './vgraph.js';
import { buildSchemaElements, DEFAULT_SWATCHES, DEFAULT_CANVAS_BACKGROUND, DEFAULT_EDGE_COLOR } from './schemaElements.js';
import { makeSchemaT } from './schemaStrings.js';
import {
  EMPTY_DRAFT, emptyDraft, draftHasContent, normalizeEdgeLabel, FIELD_NAME, positionDraftWriter,
  pendingEdits, positionsToSave, withLiveGraph, describeFailure, saveEditsOneByOne,
} from './schemaModel.js';

// Container-local compact breakpoint: the editor floats over the canvas (compact) when the pane is
// too narrow to show editor + canvas side by side. Measured on the canvas's own body via
// ResizeObserver — never window width. The side-by-side editor shrinks below its default width on
// narrow panes (.dg-detail width clamps in CSS), so the split layout stays usable down to
// COMPACT_PANE_WIDTH; only below that does the editor float over the canvas — and even then it
// leaves a visible canvas strip (see .dg-detail.compact).
const COMPACT_PANE_WIDTH = 460;

// No dialog prop and no <DialogHost>: render anyway (a read-only view never asks anything), and
// fail loudly the moment something needs to ask or tell the person.
function noDialog() { throw new Error('SchemaCanvas: pass `dialog` or render it inside <DialogHost>'); }
const MISSING_DIALOG = { alert: noDialog, confirm: noDialog, prompt: noDialog };

// ONE fit: frame all nodes centered, with a zoom cap so a tiny graph doesn't
// blow up. fitSoon defers to after the next paint (flex/container laid out) so
// a single fit lands correctly — no staggered re-fits (those zig-zag).
function fitCanvas(ref) {
  const cy = ref && ref.current && ref.current.getCy && ref.current.getCy();
  if (!cy || cy.nodes().length === 0) return;
  try {
    // Catch the renderer up to the container's CURRENT size first — after an
    // expand/collapse the pane was display:none (size 0) and the ResizeObserver
    // hasn't fired yet, so fitting without this would frame a zero-size canvas
    // (off-center, blown-up zoom). Skip entirely while the pane is still hidden.
    cy.resize();
    if (cy.width() < 2 || cy.height() < 2) return;
    // Modest padding — generous padding plus a sparse layout is what made
    // small schemas render tiny (fit zoom scales inversely with slack).
    cy.fit(undefined, 40);
    if (cy.zoom() > 1.3) { cy.zoom(1.3); cy.center(); }
    // Labels hide below zoom 0.6 (min-zoomed-font-size 6 / font-size 10 in
    // the canvas stylesheet). A small graph fitted into a narrow pane can
    // land under that and read as unlabeled dots — clamp the zoom up to
    // the label threshold and let the user pan instead.
    else if (cy.zoom() < 0.6 && cy.nodes().length <= 12) { cy.zoom(0.6); cy.center(); }
  } catch {}
}
// Defer past the React commit AND the browser's reflow/paint so the fit reads
// the FINAL container size. Two rAFs = two frames: the first lands after the
// commit's style/layout is flushed, the second after paint — by then a pane
// that just un-collapsed (display flipped) has its real width. A trailing
// timeout covers the rare case where layout is still settling.
function fitSoon(ref) {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fitCanvas(ref);
    setTimeout(() => fitCanvas(ref), 60);
  }));
}

// ── Schema editing controls ──────────────────────────────────────────────────
function ColorPicker({ value, onPick, swatches }) {
  const lower = (value || '').toLowerCase();
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {swatches.map((hex) => (
        <button key={hex} type="button" title={hex} onClick={() => onPick(hex)}
          style={{ width: 22, height: 22, borderRadius: 6, padding: 0, cursor: 'pointer', background: hex,
            border: '2px solid ' + (hex.toLowerCase() === lower ? '#111827' : 'rgba(0,0,0,.12)') }}/>
      ))}
    </div>
  );
}

function IconPicker({ value, onPick, t }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  // Searched only while the list is open: a closed picker costs nothing (no icon index built).
  const matches = useMemo(() => (open ? searchIcons(q, 160) : []), [q, open]);
  return (
    <div ref={ref} className="icon-combo">
      <button type="button" className="icon-combo-trigger" onClick={() => setOpen((o) => !o)}>
        <span className="icon-combo-glyph">{value ? <IconByName name={value} size={14}/> : null}</span>
        <span className="icon-combo-name">{value || t('chooseIcon')}</span>
        <span className="icon-combo-caret" aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="icon-combo-popover">
          <input className="icon-combo-search" autoFocus placeholder={t('iconFilterPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)}/>
          <div className="icon-combo-list">
            {matches.map((n) => (
              <button key={n} type="button" className={'icon-combo-item' + (n === value ? ' active' : '')}
                      onClick={() => { onPick(n); setOpen(false); setQ(''); }}>
                <span className="icon-combo-glyph"><IconByName name={n} size={14}/></span>
                <span className="icon-combo-name">{n}</span>
              </button>
            ))}
            {matches.length === 0 && <div className="icon-combo-empty">{t('noIconsMatch', q)}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// A saved property row: inline rename (Enter or check commits, Esc reverts),
// type (immutable here), optional semantic-search toggle (string properties on
// vertex types), delete. Rename/delete/toggle are immediate API operations —
// the host passes handlers and a per-row busy map.
function SavedPropRow({ p, isVertex, busy, semantic, onRename, onDelete, onToggleSemantic, t }) {
  const [name, setName] = useState(p.name);
  useEffect(() => { setName(p.name); }, [p.name]);
  const dirty = name.trim() !== p.name;
  const commit = () => { if (dirty && name.trim()) onRename(p, name.trim()); };
  const revert = () => setName(p.name);
  const canSemantic = isVertex && p.type === 'string' && onToggleSemantic;
  return (
    <div className="prop-row" style={{ gridTemplateColumns: '1fr 1fr auto', alignItems: 'center', gap: 6 }}>
      <input className="input sm mono" value={name} disabled={busy}
             onChange={(e) => setName(e.target.value)}
             onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') revert(); }}/>
      <select className="input sm" disabled><option>{p.type}{p.dimensions ? `(${p.dimensions})` : ''}</option></select>
      <span className="dg-prop-actions">
        {dirty ? (<>
          <button type="button" className="dg-row-btn confirm" title={t('saveNewName')} disabled={busy} onClick={commit}>
            <IconByName name="Check" size={14}/>
          </button>
          <button type="button" className="dg-row-btn" title={t('keepOldName')} disabled={busy} onClick={revert}>
            <IconByName name="Undo2" size={14}/>
          </button>
        </>) : (<>
          {canSemantic && (
            <button type="button" className={'dg-row-btn' + (semantic ? ' on' : '')} disabled={busy}
                    title={semantic ? t('semanticOn') : t('semanticTurnOn')}
                    onClick={() => onToggleSemantic(p, !semantic)}>
              <IconByName name="Sparkles" size={14}/>
            </button>
          )}
          {onDelete && (
            <button type="button" className="dg-row-btn danger" title={t('deleteField')} disabled={busy}
                    onClick={() => onDelete(p)}>
              <IconByName name="Trash2" size={14}/>
            </button>
          )}
        </>)}
      </span>
    </div>
  );
}

// Schema type editor. Cosmetic + additive edits accumulate into `draft` (via
// onDraft) — color, icon, description, caption, added properties, connection
// add/remove — with a live canvas preview; the global Save/Discard commits or
// reverts the whole draft. Destructive/structural edits (rename or delete a
// property, semantic search on/off, delete the type) are IMMEDIATE operations
// passed in as handlers — each confirms via the dialog where it destroys
// anything.
function TypeDetail({
  graph, sel, draft, onDraft, compact, onClose, caps,
  rowBusy, onRenameProp, onDeleteProp, onToggleSemantic,
  typeJob, onDeleteType,
  dirty, busy, onSave, onDiscard,
  t, swatches, edgeColor,
}) {
  const [pendConn, setPendConn] = useState({ from_type: '', to_type: '' });
  const cls = 'dg-detail' + (compact ? ' compact' : '');
  if (!graph || !sel) {
    return (
      <div className={cls}>
        <div className="dg-detail-h"><div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{t('nothingSelected')}</div>
          <div className="stat-lbl">{t('nothingSelectedHint')}</div>
        </div></div>
      </div>
    );
  }
  const isVertex = sel.kind === 'vertex';
  const list = isVertex ? (graph.vertex_types || graph.node_types || []) : (graph.edge_types || []);
  const ty = list.find((x) => (x.label || x.name) === sel.label);
  if (!ty) return null;
  const label = ty.label || ty.name;
  const d = draft || EMPTY_DRAFT;
  const ring = d.color || (ty.ui && ty.ui.color) || (isVertex ? colorFor(label).ring : edgeColor);
  const iconName = d.icon != null ? d.icon : ((ty.ui && ty.ui.icon) || '');
  const savedProps = ty.properties || [];
  const draftProps = d.props || [];
  const removedSet = new Set((d.removeConns || []).map((c) => `${c.from_type}->${c.to_type}`));
  const savedConns = (ty.connections || []).filter((c) => !removedSet.has(`${c.from_type}->${c.to_type}`));
  const draftConns = d.addConns || [];
  const vLabels = (graph.vertex_types || graph.node_types || []).map((v) => v.label || v.name);
  const canDescribe = !caps || caps.typeDescription !== false;
  const description = d.description != null ? d.description : (ty.description || '');
  const jobRunning = typeJob && typeJob.label === label && typeJob.kind === sel.kind;

  const setColor = (color) => onDraft({ color });
  const setIcon = (icon) => onDraft({ icon });
  const setDescription = (v) => onDraft((p) => ({ ...p, description: v === (ty.description || '') ? null : v }));
  // Properties: "+ Add property" drops an editable blank row straight into the
  // draft (no sub-form / Cancel-Add). Edits update it in place; the global
  // Save/Discard commits or reverts. Blank-name rows are ignored on Save.
  const addDraftProp = () => onDraft((p) => ({ ...p, props: [...(p.props || []), { name: '', type: 'string', dimensions: null, semantic: false }] }));
  const updateDraftProp = (i, patch) => onDraft((p) => ({ ...p, props: (p.props || []).map((x, idx) => idx === i ? { ...x, ...patch } : x) }));
  const removeDraftProp = (i) => onDraft((p) => ({ ...p, props: (p.props || []).filter((_, idx) => idx !== i) }));
  const addConn = () => {
    if (!pendConn.from_type || !pendConn.to_type) return;
    const key = `${pendConn.from_type}->${pendConn.to_type}`;
    onDraft((p) => {
      // Re-adding a pending-removed connection just cancels the removal.
      if ((p.removeConns || []).some((c) => `${c.from_type}->${c.to_type}` === key)) {
        return { ...p, removeConns: p.removeConns.filter((c) => `${c.from_type}->${c.to_type}` !== key) };
      }
      if ((p.addConns || []).some((c) => `${c.from_type}->${c.to_type}` === key)) return p;
      // Already a saved connection? no-op.
      if ((ty.connections || []).some((c) => `${c.from_type}->${c.to_type}` === key)) return p;
      return { ...p, addConns: [...(p.addConns || []), { from_type: pendConn.from_type, to_type: pendConn.to_type }] };
    });
    setPendConn({ from_type: '', to_type: '' });
  };
  const removeSavedConn = (c) => onDraft((p) => ({ ...p, removeConns: [...(p.removeConns || []), { from_type: c.from_type, to_type: c.to_type }] }));
  const removeDraftConn = (c) => onDraft((p) => ({ ...p, addConns: (p.addConns || []).filter((x) => !(x.from_type === c.from_type && x.to_type === c.to_type)) }));

  // Caption: the property whose value labels each record on the explore canvas.
  // Persisted as ui.labelProps (array — [] means "type + id"); templates seed a
  // single ui.caption name, honored as the saved fallback.
  const savedLabelProps = Array.isArray(ty.ui && ty.ui.labelProps)
    ? ty.ui.labelProps
    : ((ty.ui && ty.ui.caption) ? [ty.ui.caption] : []);
  const effectiveLabelProps = d.labelProps != null ? d.labelProps : savedLabelProps;
  const captionValue = effectiveLabelProps[0] || '';
  const setCaption = (v) => onDraft((p) => {
    const next = v ? [v] : [];
    const same = next.length === savedLabelProps.length && next.every((x) => savedLabelProps.includes(x));
    return { ...p, labelProps: same ? null : next };
  });

  return (
    <div className={cls}>
      <div className="dg-detail-h" style={{ alignItems: 'flex-start' }}>
        {isVertex ? (
          <span style={{ width: 32, height: 32, borderRadius: 16, flexShrink: 0, background: ring, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
            {iconName ? <IconByName name={iconName} size={16} color="#fff"/> : null}
          </span>
        ) : (
          <span style={{ width: 32, height: 32, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: ring }}>
            <IconByName name="ArrowRight" size={26} color={ring} strokeWidth={2.25}/>
          </span>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14, padding: '0 6px' }}>{label}</div>
          {canDescribe ? (
            <textarea
              className="dg-inline-input stat-lbl" rows={description.length > 70 ? 3 : 1}
              value={description} placeholder={t('descriptionPlaceholder')}
              onChange={(e) => setDescription(e.target.value)}
              style={{ lineHeight: 1.5, fontSize: 11 }}
            />
          ) : (
            <div className="stat-lbl" style={{ lineHeight: 1.5, padding: '0 6px' }}>{ty.description || (isVertex ? t('recordType') : t('linkType'))}</div>
          )}
        </div>
        {onClose && <button className="pane-btn dg-detail-close" onClick={onClose} title={t('close')} aria-label={t('close')}>{I.close}</button>}
      </div>
      <div className="dg-detail-b">
        <div className="dg-field-label">{t('color')}</div>
        <ColorPicker value={ring} onPick={setColor} swatches={swatches}/>
        {isVertex && (<>
          <div className="dg-field-label" style={{ marginTop: 16 }}>{t('icon')}</div>
          <IconPicker value={iconName} onPick={setIcon} t={t}/>
          {savedProps.length > 0 && (<>
            <div className="dg-field-label" style={{ marginTop: 16 }}>{t('caption')}</div>
            <select className="input sm" value={captionValue} onChange={(e) => setCaption(e.target.value)} style={{ width: '100%' }}>
              <option value="">{t('captionNone')}</option>
              {savedProps.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
            <div className="stat-lbl" style={{ marginTop: 4 }}>{t('captionHint', label)}</div>
          </>)}
        </>)}

        {!isVertex && (<>
          <hr className="hr"/>
          <div className="dg-field-label">{t('endpoints')}</div>
          <div className="endpoint-table">
            <div className="endpoint-head"><span>{t('endpointSource')}</span><span>{t('endpointTarget')}</span><span aria-label={t('endpointRemoveColumn')}/></div>
            {savedConns.map((c) => (
              <div className="endpoint-row" key={`${c.from_type}->${c.to_type}`}>
                <span className="mono">{c.from_type}</span><span className="mono">{c.to_type}</span>
                <button type="button" className="dg-conn-x" title={t('endpointRemove')} onClick={() => removeSavedConn(c)}>×</button>
              </div>
            ))}
            {draftConns.map((c) => (
              <div className="endpoint-row" key={`draft-${c.from_type}->${c.to_type}`} style={{ background: '#42309C0d' }}>
                <span className="mono">{c.from_type}</span><span className="mono">{c.to_type}</span>
                <button type="button" className="dg-conn-x" title={t('removePending')} onClick={() => removeDraftConn(c)}>×</button>
              </div>
            ))}
            <div className="endpoint-row endpoint-add">
              <select className="input sm" value={pendConn.from_type} onChange={(e) => setPendConn({ ...pendConn, from_type: e.target.value })}>
                <option value="">{t('sourcePick')}</option>{vLabels.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <select className="input sm" value={pendConn.to_type} onChange={(e) => setPendConn({ ...pendConn, to_type: e.target.value })}>
                <option value="">{t('targetPick')}</option>{vLabels.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <button type="button" className="dg-conn-x endpoint-add-btn" title={t('addEndpoint')}
                      disabled={!pendConn.from_type || !pendConn.to_type} onClick={addConn}>+</button>
            </div>
          </div>
        </>)}

        <hr className="hr"/>
        <div className="dg-field-label">{t('properties')}</div>
        {savedProps.length === 0 && draftProps.length === 0 ? <div className="stat-lbl" style={{ marginBottom: 8 }}>{t('noProperties')}</div> : (
          <div className="prop-table">
            <div className="prop-head" style={{ gridTemplateColumns: '1fr 1fr auto' }}><span>{t('propName')}</span><span>{t('propType')}</span><span/></div>
            {savedProps.map((p) => (
              <SavedPropRow key={p.id || p.name} p={p} isVertex={isVertex}
                busy={!!(rowBusy && rowBusy[p.name]) || jobRunning}
                semantic={!!semanticIndexOn(ty, p.name)}
                onRename={onRenameProp} onDelete={onDeleteProp}
                onToggleSemantic={isVertex ? onToggleSemantic : null}
                t={t}/>
            ))}
            {draftProps.map((p, i) => (
              <div className="prop-row" key={`draft-${i}`} style={{ gridTemplateColumns: p.type === 'vector' ? '1fr 1fr 64px auto' : '1fr 1fr auto', alignItems: 'center', gap: 6 }}>
                <input className="input sm mono" placeholder={t('propNamePlaceholder')} autoFocus={!p.name} value={p.name}
                       onChange={(e) => updateDraftProp(i, { name: e.target.value })} style={{ borderColor: '#42309C55' }}/>
                <select className="input sm" value={p.type} onChange={(e) => updateDraftProp(i, { type: e.target.value, ...(e.target.value !== 'string' ? { semantic: false } : {}) })} style={{ borderColor: '#42309C55' }}>
                  {DATA_TYPES.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
                </select>
                {p.type === 'vector' && <input className="input sm" type="number" placeholder={t('dimPlaceholder')} value={p.dimensions || ''} onChange={(e) => updateDraftProp(i, { dimensions: e.target.value })}/>}
                <span className="dg-prop-actions">
                  {isVertex && p.type === 'string' && (
                    <button type="button" className={'dg-row-btn' + (p.semantic ? ' on' : '')}
                            title={p.semantic ? t('semanticWillTurnOn') : t('semanticTurnOn')}
                            onClick={() => updateDraftProp(i, { semantic: !p.semantic })}>
                      <IconByName name="Sparkles" size={14}/>
                    </button>
                  )}
                  <button type="button" className="dg-row-btn danger" title={t('removePending')} onClick={() => removeDraftProp(i)}>
                    <IconByName name="Trash2" size={14}/>
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
        <div style={{ marginTop: 8 }}>
          <button type="button" className="btn sm" onClick={addDraftProp}>{t('addProperty')}</button>
        </div>

        {onDeleteType && (<>
          <hr className="hr"/>
          {jobRunning ? (
            <div className="dg-job-note">
              <span className="dg-job-spin" aria-hidden/>
              {isVertex ? t('deletingVertexType', label) : t('deletingEdgeType', label)}
            </div>
          ) : (
            <button type="button" className="btn sm dg-danger-btn" onClick={() => onDeleteType(sel.kind, label)}>
              {t('deleteThisType')}
            </button>
          )}
          <div className="stat-lbl" style={{ marginTop: 6 }}>
            {isVertex ? t('deleteVertexTypeHint', label) : t('deleteEdgeTypeHint', label)}
          </div>
        </>)}
      </div>
      {/* Pending-edit footer. The canvas toolbar also offers Save/Discard, but a
          compact (full-pane floating) editor covers that toolbar — the footer
          keeps committing reachable everywhere. */}
      {dirty && (
        <div className="dg-detail-f">
          <span className="stat-lbl">{t('unsavedChanges')}</span>
          <span style={{ flex: 1 }}/>
          <button type="button" className="btn sm" disabled={busy} onClick={onDiscard}>{t('discard')}</button>
          <button type="button" className="btn sm primary" disabled={busy} onClick={onSave}>{busy ? t('saving') : t('save')}</button>
        </div>
      )}
    </div>
  );
}

// Peer drag indicators (collab hosts): while another person moves a node
// type, their initial rides the node on THIS screen — coarse awareness
// positions in MODEL coordinates, converted with the local pan/zoom so the
// badge lands on the same spot regardless of each user's viewport. Re-renders
// on cy view changes; unmounts as soon as the peer releases.
function PeerDragBadges({ peers, canvasRef, t }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const cy = canvasRef.current && canvasRef.current.getCy && canvasRef.current.getCy();
    if (!cy) return undefined;
    const bump = () => setTick((n) => n + 1);
    cy.on('pan zoom render', bump);
    return () => { try { cy.off('pan zoom render', bump); } catch { /* destroyed */ } };
  }, [canvasRef, peers.length]);
  const cy = canvasRef.current && canvasRef.current.getCy && canvasRef.current.getCy();
  if (!cy) return null;
  const zoom = cy.zoom();
  const pan = cy.pan();
  return peers.map((p) => {
    let mx = p.x, my = p.y;
    if (!mx && !my) {   // no live coords yet — sit on the node itself
      const n = cy.getElementById(p.label);
      if (!n || !n.length) return null;
      const np = n.position(); mx = np.x; my = np.y;
    }
    return (
      <span
        key={p.id}
        className="dg-drag-badge"
        style={{ left: mx * zoom + pan.x, top: my * zoom + pan.y, background: p.color || '#42309C' }}
        title={t('peerMoving', p.name, p.label)}
      >
        {String(p.name || '?').trim() || '?'}
      </span>
    );
  });
}

function AddTypeForm({ onCreate, busy, onClose, vertexLabels = [], t, swatches }) {
  const [d, setD] = useState({ label: '', kind: 'vertex', color: swatches[0], from_type: '', to_type: '' });
  const isEdge = d.kind === 'edge';
  // An edge type needs its two endpoints up front — without them it renders
  // nowhere on the canvas, which is how "created but invisible" bugs felt.
  const canCreate = !!d.label.trim() && (!isEdge || (d.from_type && d.to_type));
  async function commit() {
    if (!canCreate) return;
    await onCreate({
      label: d.label.trim(), kind: d.kind, color: d.color,
      connections: isEdge ? [{ from_type: d.from_type, to_type: d.to_type }] : undefined,
    });
    onClose();
  }
  return (
    // Escape closes the popover from anywhere inside it (same pattern as
    // LinkDrawPopover's input handler, lifted to the container).
    <div className="sp-graph-addtype card"
         onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="dg-field-label">{t('newType')}</div>
      <input className="input sm mono" autoFocus
             placeholder={isEdge ? t('edgeLabelPlaceholder') : t('vertexLabelPlaceholder')}
             value={d.label}
             onChange={(e) => setD({ ...d, label: isEdge ? normalizeEdgeLabel(e.target.value) : e.target.value })}
             style={{ marginBottom: 8 }}/>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <button type="button" className={'btn sm' + (!isEdge ? ' primary' : '')} onClick={() => setD({ ...d, kind: 'vertex' })}>{t('vertex')}</button>
        <button type="button" className={'btn sm' + (isEdge ? ' primary' : '')} onClick={() => setD({ ...d, kind: 'edge', label: normalizeEdgeLabel(d.label) })}>{t('edge')}</button>
      </div>
      {isEdge && (vertexLabels.length ? (
        <>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <select className="input sm" value={d.from_type} style={{ flex: 1, minWidth: 0 }}
                    onChange={(e) => setD({ ...d, from_type: e.target.value })}>
              <option value="">{t('sourcePickCap')}</option>
              {vertexLabels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <span className="dg-eh-pop-arrow" aria-hidden><IconByName name="ArrowRight" size={14}/></span>
            <select className="input sm" value={d.to_type} style={{ flex: 1, minWidth: 0 }}
                    onChange={(e) => setD({ ...d, to_type: e.target.value })}>
              <option value="">{t('targetPickCap')}</option>
              {vertexLabels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
          <div className="stat-lbl" style={{ marginBottom: 8 }}>
            {t('edgeDirectionHint')}
          </div>
        </>
      ) : (
        <div className="stat-lbl" style={{ marginBottom: 8 }}>
          {t('edgeNeedsVertex')}
        </div>
      ))}
      <ColorPicker value={d.color} onPick={(color) => setD({ ...d, color })} swatches={swatches}/>
      <div style={{ display: 'flex', gap: 6, marginTop: 12, justifyContent: 'flex-end' }}>
        <button type="button" className="btn sm" disabled={busy} onClick={onClose}>{t('cancel')}</button>
        <button type="button" className="btn sm primary" disabled={busy || !canCreate} onClick={commit}>{busy ? t('creating') : t('create')}</button>
      </div>
    </div>
  );
}

// Inline popover after a drag-to-connect drop: the two endpoints are already
// chosen by the gesture — ask only for the link's name (and a color when it
// is a brand-new link type). Enter creates, Escape cancels.
function LinkDrawPopover({ pend, edgeTypes, colorByLabel, busy, onCreate, onCancel, t, swatches, edgeColor }) {
  const [label, setLabel] = useState('');
  const [color, setColor] = useState(edgeColor);
  const existing = label && (edgeTypes || []).find((e) => (e.label || e.name) === label);
  const canCreate = !!label && !busy;
  return (
    <div className="dg-eh-pop" style={{ left: pend.x, top: pend.y }}>
      <div className="dg-eh-pop-ends">
        <span className="dg-eh-pop-end" style={{ background: colorByLabel[pend.from] || '#42309C' }}>{pend.from}</span>
        <span className="dg-eh-pop-arrow" aria-hidden><IconByName name="ArrowRight" size={14}/></span>
        <span className="dg-eh-pop-end" style={{ background: colorByLabel[pend.to] || '#42309C' }}>{pend.to}</span>
      </div>
      <input className="input sm mono" autoFocus placeholder={t('linkNamePlaceholder')}
             value={label} style={{ width: '100%' }}
             onChange={(e) => setLabel(normalizeEdgeLabel(e.target.value))}
             onKeyDown={(e) => {
               if (e.key === 'Enter' && canCreate) { e.preventDefault(); onCreate({ label, color }); }
               if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
             }}/>
      {existing ? (
        <div className="stat-lbl" style={{ marginTop: 8 }}>{t('linkAddsPair', label)}</div>
      ) : (
        <div style={{ marginTop: 8 }}><ColorPicker value={color} onPick={setColor} swatches={swatches}/></div>
      )}
      <div style={{ display: 'flex', gap: 6, marginTop: 12, justifyContent: 'flex-end' }}>
        <button type="button" className="btn sm" disabled={busy} onClick={onCancel}>{t('cancel')}</button>
        <button type="button" className="btn sm primary" disabled={!canCreate} onClick={() => onCreate({ label, color })}>
          {busy ? t('creating') : t('create')}
        </button>
      </div>
    </div>
  );
}

// Loading skeleton — shimmer toolbar + tabular rows (no graph mimicry), the
// schema pane of the studio's dual-pane skeleton, so nothing jumps when the
// real graph arrives.
function SkelRows() {
  const W = ['92%', '78%', '85%', '70%', '88%', '64%'];
  return (
    <div className="sp-skel-rows">
      {W.map((w, i) => <span key={i} className="sp-skel" style={{ height: 13, width: w }}/>)}
    </div>
  );
}

// Decorative ghost schema — three faint outlined circles joined by dashed
// lines, drawn in the tokens' muted grays. Used by the quiet empty state.
function GhostSchemaGlyph() {
  return (
    <svg className="dg-blank-quiet-glyph" width="120" height="60" viewBox="0 0 120 60" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M25.2 39.7 L52.8 19.3" strokeDasharray="3 4"/>
        <path d="M67.2 19.3 L94.8 39.7" strokeDasharray="3 4"/>
        <circle cx="18" cy="45" r="9"/>
        <circle cx="60" cy="14" r="9"/>
        <circle cx="102" cy="45" r="9"/>
      </g>
    </svg>
  );
}

export function SchemaCanvas({
  // ── the graph ──
  graph: graphProp,          // a graph the host already has (no fetch); undefined = load it
  client,                    // vgraph-like client; the module's own vgraph when absent
  kb: kbProp,
  subgraph: subgraphProp,
  assetRef,                  // "<kb>#<subgraph>", the studio's binding (kb / subgraph win)
  liveGraph,                 // server-published schema truth; applied only when strictly newer
  draftStore,                // shared edit draft {typeDrafts, positionDrafts, setTypeDrafts, setPositionDrafts}
  onSave,                    // ({graph, typeDrafts, positions}) => Promise<settled graph | null>
  capabilities,              // { typeDescription?: boolean }
  readOnly = false,
  presence,                  // { onEditChange, setDrag, dragPeers }
  onReady,                   // (ref) whenever the graph (re)loads: the CytoscapeCanvas ref
  strings,
  theme,                     // { swatches, background, edgeColor }
  emptyHint,
  quietEmpty = false,
  dialog: dialogProp,
  // ── for a host shell that puts the canvas beside other panes (all optional) ──
  onGraphChange,             // (graph) after a load, a change, a live update or a save
  onTypeDeleted,             // ({kind, label}) after a type and its data are deleted
  onToast,                   // (message) shows the canvas's transient notes in the host instead
  toolbarExtra,              // node(s) placed in the canvas toolbar after "+ Type"
  frozen = false,            // the host is resizing the pane: hold renderer resizes
  fitKey,                    // any value; the canvas refits when it changes (the host's layout)
  animatePositions,          // glide nodes to incoming positions; default on with live editing
  className,
  style,
}) {
  const ctxDialog = useOptionalDialog();
  const dialog = dialogProp || ctxDialog || MISSING_DIALOG;
  const t = useMemo(() => makeSchemaT(strings), [strings]);
  const swatches = (theme && theme.swatches && theme.swatches.length) ? theme.swatches : DEFAULT_SWATCHES;
  const background = (theme && theme.background) || DEFAULT_CANVAS_BACKGROUND;
  const edgeColor = (theme && theme.edgeColor) || DEFAULT_EDGE_COLOR;
  const api = client || vgraph;
  const apiRef = useRef(api);
  apiRef.current = api;
  const bound = parseAssetRef(assetRef);
  const kb = kbProp != null ? kbProp : bound.kb;
  const subgraph = subgraphProp != null ? subgraphProp : bound.subgraph;
  const controlled = graphProp !== undefined;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  const [state, setState] = useState(() => (controlled
    ? { loading: graphProp == null, graph: graphProp == null ? null : graphProp, error: null }
    : { loading: true, graph: null, error: null }));
  const [busy, setBusy] = useState(false);
  const [addType, setAddType] = useState(false);

  // Selection drives the type editor.
  const [schemaSel, setSchemaSel] = useState(null);   // { kind, label }
  const [edit, setEdit] = useState(false);
  const editOpen = edit && !readOnly;
  // Canvas handlers are registered once, at the canvas mount: they read readOnly through a ref.
  const openEditor = useCallback(() => { if (!readOnlyRef.current) setEdit(true); }, []);
  // Schema vertex-type position drags (label -> {x,y}); dirty until Save persists.
  const [positionDraftsLocal, setPositionDraftsLocal] = useState({});
  // Unified schema-edit drafts, keyed `${kind}:${label}` — color/icon/property-
  // adds/connection add+remove accumulate here (NOT applied to the server) with a
  // live preview on the canvas, and commit together on Save / revert on Discard.
  // One global "schema change detection" alongside positionDrafts; nothing hits
  // the API until the user clicks Save.
  const [typeDraftsLocal, setTypeDraftsLocal] = useState({});   // { 'vertex:User': {color,icon,description,labelProps,props[],addConns[],removeConns[]} }
  // With a host draft store, BOTH draft maps live in the shared realtime doc
  // instead of local state (same shapes, same setter call forms), so every
  // editor of the graph sees the same pending edits and their canvas preview.
  const positionDrafts = draftStore ? draftStore.positionDrafts : positionDraftsLocal;
  const setPositionDrafts = draftStore ? draftStore.setPositionDrafts : setPositionDraftsLocal;
  const typeDrafts = draftStore ? draftStore.typeDrafts : typeDraftsLocal;
  const setTypeDrafts = draftStore ? draftStore.setTypeDrafts : setTypeDraftsLocal;
  const typeDirty = Object.values(typeDrafts).some(draftHasContent);
  const positionsDirty = Object.keys(positionDrafts).length > 0;
  const schemaDirty = positionsDirty || typeDirty;

  const schemaRef = useRef(null);
  const bodyRef = useRef(null);
  const [compact, setCompact] = useState(false);

  // ── Load schema (unless the host hands the graph in) ─────────────────────
  const [reloadTick, setReloadTick] = useState(0);
  useEffect(() => {
    if (controlled) return undefined;
    let cancelled = false;
    setState({ loading: true, graph: null, error: null });
    setSchemaSel(null);
    if (!kb) { setState({ loading: false, graph: null, error: t('noBinding') }); return undefined; }
    apiRef.current.getGraph(kb, subgraph)
      .then((g) => { if (!cancelled) setState({ loading: false, graph: g, error: null }); })
      // the status says which of three things happened: no access, no such graph, or the load failed
      .catch((e) => { if (!cancelled) setState({ loading: false, graph: null, error: String(e.message || e), errorStatus: Number(e?.status) || 0 }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kb, subgraph, reloadTick, controlled]);

  // A host-supplied graph is the host's truth: a new one replaces what the canvas shows (the way
  // a fresh fetch does). A new binding clears the selection, as a load does.
  useEffect(() => {
    if (!controlled) return;
    setState((s) => (s.graph === graphProp && s.loading === (graphProp == null) && !s.error ? s
      : { loading: graphProp == null, graph: graphProp == null ? null : graphProp, error: null }));
  }, [graphProp, controlled]);
  useEffect(() => {
    if (controlled) setSchemaSel(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kb, subgraph]);

  // Live channel: the host feeds server-published schema truth (the copilot
  // building a schema, another user saving) — render it as it arrives, no
  // refetch, and only when strictly newer (withLiveGraph says why).
  useEffect(() => {
    if (!liveGraph) return;
    setState((s) => withLiveGraph(s, liveGraph));
  }, [liveGraph]);

  // Presence: tell the host when this user enters/leaves schema edit mode.
  useEffect(() => {
    if (!(presence && presence.onEditChange)) return undefined;
    presence.onEditChange(editOpen);
    return () => presence.onEditChange(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editOpen]);

  // Auto-select the first vertex type once.
  const autoSel = useRef(false);
  useEffect(() => {
    if (autoSel.current) return;
    const vts = state.graph && (state.graph.vertex_types || state.graph.node_types);
    if (vts && vts.length) { setSchemaSel({ kind: 'vertex', label: vts[0].label || vts[0].name }); autoSel.current = true; }
  }, [state.graph]);

  // Center the schema once it loads — a single deferred fit (the canvas mounts
  // before the async fetch + flex layout settles, so we fit after a paint).
  useEffect(() => { if (state.graph) fitSoon(schemaRef); }, [state.graph]);

  // Hand the canvas ref to the host once real content is up (thumbnails).
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  useEffect(() => {
    if (state.graph && onReadyRef.current) onReadyRef.current(schemaRef);
  }, [state.graph]);

  // Tell a host shell the graph the canvas now shows (its data pane reads the same types).
  const onGraphChangeRef = useRef(onGraphChange);
  onGraphChangeRef.current = onGraphChange;
  const graphPropRef = useRef(graphProp);
  graphPropRef.current = graphProp;
  useEffect(() => {
    const fn = onGraphChangeRef.current;
    if (fn && state.graph && state.graph !== graphPropRef.current) fn(state.graph);
  }, [state.graph]);

  // cytoscape was registered after the first paint: fit then, and hand the host the ref again
  // so a capture can see the canvas.
  const onCyReady = useCallback((_cy, info) => {
    if (!(info && info.late)) return;
    fitSoon(schemaRef);
    if (onReadyRef.current) onReadyRef.current(schemaRef);
  }, []);

  // Draft for the currently-selected type + an updater that targets just it.
  const selKey = schemaSel ? `${schemaSel.kind}:${schemaSel.label}` : null;
  const selDraft = (selKey && typeDrafts[selKey]) || EMPTY_DRAFT;
  const updateSelDraft = useCallback((patch) => {
    if (!selKey) return;
    setTypeDrafts((m) => {
      const cur = m[selKey] || emptyDraft();
      const next = typeof patch === 'function' ? patch(cur) : { ...cur, ...patch };
      return { ...m, [selKey]: next };
    });
  }, [selKey, setTypeDrafts]);

  // ── Error surface ─────────────────────────────────────────────────────────
  // A transient toast for "retry shortly" cases; the dialog for everything
  // that needs acknowledgment. NEVER native popups, and never raw
  // transport/internal detail in user-facing copy — the raw error goes to the
  // console.
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const showToast = useCallback((msg) => {
    if (onToastRef.current) { onToastRef.current(msg); return; }
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const surfaceError = useCallback((e, fallback) => {
    console.warn('[graph-view] mutation failed:', e);
    const said = describeFailure(e, fallback, t);
    if (said.toast) { showToast(said.toast); return; }
    dialog.alert(said.dialog);
  }, [dialog, showToast, t]);

  // Mutation runner — every graph mutation returns the re-adapted graph.
  const apply = useCallback(async (thunk, fallbackMsg) => {
    setBusy(true);
    try { const g = await thunk(); if (g) setState((s) => ({ ...s, graph: g })); return g; }
    catch (e) { surfaceError(e, fallbackMsg); throw e; }
    finally { setBusy(false); }
  }, [surfaceError]);

  // ui (color/icon) is passed explicitly at create time — ui style is
  // first-class truth, so every open window converges on the same look.
  const createType = useCallback(({ label, kind, color, connections }) => apply(() => (kind === 'vertex'
    ? api.addVertexType(kb, subgraph, label, '', { color, icon: 'Box' })
    : api.addEdgeType(kb, subgraph, label, '', connections || [], { color })), t('failCreateType')), [apply, api, kb, subgraph, t]);

  // ── Drag-to-connect ───────────────────────────────────────────────────────
  // The canvas handle gesture ends on a target node; the popover then asks
  // for the link's name. Creating persists through the SAME routes the
  // inspector uses (new edge type with its first connection, or one more
  // connection on an existing label), so live publish/refresh behaves like
  // any other schema mutation.
  const [linkDraw, setLinkDraw] = useState(null);   // { from, to, x, y }
  const onSchemaEdgeDraw = useCallback((sourceId, targetId, pos) => {
    const cy = schemaRef.current && schemaRef.current.getCy && schemaRef.current.getCy();
    const W = cy ? cy.width() : 600, H = cy ? cy.height() : 400;
    setLinkDraw({
      from: sourceId, to: targetId,
      x: Math.max(10, Math.min(pos.x - 126, W - 262)),
      y: Math.max(10, Math.min(pos.y + 16, H - 210)),
    });
  }, []);
  const createDrawnLink = useCallback(async ({ label, color }) => {
    const pend = linkDraw;
    if (!pend || !label) return;
    const ets = (state.graph && state.graph.edge_types) || [];
    const existing = ets.find((e) => (e.label || e.name) === label);
    if (existing && (existing.connections || []).some((c) => c.from_type === pend.from && c.to_type === pend.to)) {
      setLinkDraw(null);
      showToast(t('alreadyLinked', pend.from, pend.to, label));
      return;
    }
    try {
      await apply(() => (existing
        ? api.addConnection(kb, subgraph, label, pend.from, pend.to)
        : api.addEdgeType(kb, subgraph, label, '', [{ from_type: pend.from, to_type: pend.to }], { color })),
        t('failCreateLink'));
      setLinkDraw(null);
      setSchemaSel({ kind: 'edge', label });
    } catch { /* surfaced by apply; the popover stays open to adjust */ }
  }, [linkDraw, state.graph, apply, api, kb, subgraph, showToast, t]);

  // ── Immediate schema operations (per-property + type delete) ─────────────
  // These bypass the draft/Save loop: they either destroy something (confirm
  // first, in plain language about what happens to data) or must reflect the
  // server's truth right away (rename, semantic search).
  const [rowBusy, setRowBusy] = useState({});        // { [propName]: true }
  const [typeJob, setTypeJob] = useState(null);      // { kind, label } while a delete job runs
  const markRow = useCallback((name, on) => setRowBusy((m) => {
    if (on) return { ...m, [name]: true };
    const { [name]: _, ...rest } = m; return rest;
  }), []);

  const renameProperty = useCallback(async (kind, label, prop, newName) => {
    if (!FIELD_NAME.test(newName)) {
      dialog.alert({ title: t('badNameTitle'), message: t('badNameBody'), variant: 'error' });
      return;
    }
    markRow(prop.name, true);
    try { await apply(() => api.patchProperty(kb, subgraph, kind, label, prop.name, { new_name: newName }), t('failRenameField')); }
    catch { /* surfaced */ }
    finally { markRow(prop.name, false); }
  }, [apply, api, dialog, kb, subgraph, markRow, t]);

  const deleteProperty = useCallback(async (kind, label, type, prop) => {
    const covering = ((type && type.indices) || []).filter((i) => i.property === prop.name);
    const ok = await dialog.confirm({
      title: t('deleteFieldTitle', prop.name),
      message: t('deleteFieldBody', prop.name, label, covering.length > 0),
      destructive: true, confirmLabel: t('deleteConfirm'),
    });
    if (!ok) return;
    markRow(prop.name, true);
    try {
      await apply(async () => {
        // Indexed fields reject deletion — drop the covering indices first.
        for (const idx of covering) await api.removeIndex(kb, subgraph, kind, label, idx.name);
        return api.deleteProperty(kb, subgraph, kind, label, prop.name);
      }, t('failDeleteField'));
    } catch { /* surfaced */ }
    finally { markRow(prop.name, false); }
  }, [apply, api, dialog, kb, subgraph, markRow, t]);

  const toggleSemantic = useCallback(async (label, type, prop, on) => {
    markRow(prop.name, true);
    try {
      if (on) {
        await apply(() => api.addIndex(kb, subgraph, 'vertex', label, semanticIndexFor(prop.name)), t('failSemanticOn'));
      } else {
        const idx = semanticIndexOn(type, prop.name);
        if (idx) await apply(() => api.removeIndex(kb, subgraph, 'vertex', label, idx.name), t('failSemanticOff'));
      }
    } catch { /* surfaced */ }
    finally { markRow(prop.name, false); }
  }, [apply, api, kb, subgraph, markRow, t]);

  // Delete a whole type: the schema-change JOB path (drops the type AND its
  // stored records/links, fencing writes to the label while it runs). Poll to
  // completion, then re-read the schema and clear every trace of the label
  // from local state (drafts, selection) — and tell the host, whose data pane
  // may show records of it.
  const onTypeDeletedRef = useRef(onTypeDeleted);
  onTypeDeletedRef.current = onTypeDeleted;
  const deleteType = useCallback(async (kind, label) => {
    const isVertex = kind === 'vertex';
    const ok = await dialog.confirm({
      title: t('deleteTypeTitle', label),
      message: isVertex ? t('deleteVertexTypeBody', label) : t('deleteEdgeTypeBody', label),
      destructive: true, confirmLabel: t('deleteConfirm'),
    });
    if (!ok) return;
    setTypeJob({ kind, label });
    try {
      const { job_id } = await api.scheduleSchemaChange(kb, isVertex ? 'drop_vertex_type' : 'drop_edge_type', { label });
      const job = await pollSchemaChange(kb, job_id, { client: api });
      if (job.status === 'failed') { const err = new Error(job.error || 'schema change failed'); throw err; }
      const g = await api.getGraph(kb, subgraph);
      setState((s) => ({ ...s, graph: g }));
      setSchemaSel(null); setEdit(false);
      setTypeDrafts((m) => { const { [`${kind}:${label}`]: _, ...rest } = m; return rest; });
      setPositionDrafts((p) => { const { [label]: _, ...rest } = p; return rest; });
      if (onTypeDeletedRef.current) onTypeDeletedRef.current({ kind, label });
    } catch (e) { surfaceError(e, t('failDeleteType')); }
    finally { setTypeJob(null); }
  }, [dialog, api, kb, subgraph, surfaceError, setTypeDrafts, setPositionDrafts, t]);

  // Schema vertex-type position drags → drafts; Save persists ui.position.
  // Rebuilt whenever the setter changes: setPositionDrafts is NOT identity-
  // stable (it swaps from local state to the shared draft when the host's
  // realtime layer connects); a handler frozen on the FIRST (local) setter
  // silently orphaned every later drag from the shared doc.
  const onSchemaNodeDragEnd = useMemo(() => positionDraftWriter(setPositionDrafts), [setPositionDrafts]);

  // Commit EVERY pending schema edit in one pass — dragged positions plus all
  // per-type drafts (color, icon, description, caption, added properties,
  // connection add/remove). The canvas previews them live; nothing reaches the
  // API until this runs.
  const saveChanges = useCallback(async () => {
    const { posEntries, draftEntries } = pendingEdits(positionDrafts, typeDrafts);
    if (!posEntries.length && !draftEntries.length) return;
    if (onSave) {
      // Host save: the host materializes the (shared) draft and applies it
      // server-side as ONE diffed batch (its conflict contract replaces the
      // per-op loop). The host also clears exactly the draft entries it
      // consumed — NOT the whole shared map, so an edit a peer makes while
      // this save is in flight survives as a pending draft ("no operation
      // lost"). Positions: ONLY the mouse-up drafts (positionsToSave).
      setBusy(true);
      try {
        const fresh = await onSave({ graph: state.graph, typeDrafts, positions: positionsToSave(posEntries) });
        if (fresh) setState((s) => ({ ...s, graph: fresh, error: null }));
        setEdit(false);
      } catch (e) {
        console.warn('[graph-view] collab save failed:', e);
        if (e && e.friendly) dialog.alert({ title: t('saveSomeFailedTitle'), message: String(e.message || e), variant: 'error' });
        else surfaceError(e, t('failSave'));
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      await apply(() => saveEditsOneByOne(api, kb, subgraph, posEntries, draftEntries));
      setPositionDrafts({}); setTypeDrafts({});
    } catch { /* apply already surfaced the error */ }
  }, [positionDrafts, typeDrafts, apply, api, kb, subgraph, onSave, state.graph,
      setPositionDrafts, setTypeDrafts, dialog, surfaceError, t]);
  const discardChanges = useCallback(() => { setPositionDrafts({}); setTypeDrafts({}); }, [setPositionDrafts, setTypeDrafts]);

  // RULE: any panel appearing/disappearing changes the canvas's available
  // size, so it must recalculate + re-center. The triggers: the host's layout
  // (fitKey), the editor opening/closing, the compact flip. fitSoon defers
  // past the React commit + DOM reflow and cy.resize()es first, so the fit
  // always frames the FINAL container size.
  useEffect(() => { fitSoon(schemaRef); }, [fitKey, editOpen, compact]);

  // The schema canvas is ALWAYS auto-framed: whenever its body is resized by
  // the host (a chat/side column restoring its saved width after mount, a
  // divider drag, window resize), refit after the size settles. Without this
  // the one-shot fit at load frames a TRANSIENT size and the schema sits
  // small/off-center in the final one. Debounced so drags refit once at rest.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let timer = null, last = null;
    const ro = new ResizeObserver((es) => {
      const r = es[es.length - 1].contentRect;
      if (r.width < 2 || r.height < 2) return;
      if (last && Math.abs(r.width - last.width) < 2 && Math.abs(r.height - last.height) < 2) return;
      const first = last === null;
      last = { width: r.width, height: r.height };
      if (first) return;   // mount observation — the load-time fitSoon covers it
      clearTimeout(timer);
      timer = setTimeout(() => fitCanvas(schemaRef), 160);
    });
    ro.observe(el);
    return () => { clearTimeout(timer); ro.disconnect(); };
  }, [state.loading]);

  // Compact observer. `state.loading` is in the deps so the observer
  // re-attaches once the real body mounts (it is absent during the loading
  // skeleton); `fitKey` re-attaches it when the host's layout changes.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((es) => { for (const e of es) setCompact(e.contentRect.width > 0 && e.contentRect.width < COMPACT_PANE_WIDTH); });
    ro.observe(el); return () => ro.disconnect();
  }, [fitKey, state.loading]);

  // ── Canvas elements + lookups ─────────────────────────────────────────────
  const schemaElements = useMemo(
    () => buildSchemaElements(state.graph, positionDrafts, typeDrafts, { edgeColor }),
    [state.graph, positionDrafts, typeDrafts, edgeColor],
  );
  const vertexColorByLabel = useMemo(() => {
    const m = {};
    for (const v of ((state.graph && (state.graph.vertex_types || state.graph.node_types)) || [])) m[v.label || v.name] = (v.ui && v.ui.color) || colorFor(v.label || v.name).ring;
    return m;
  }, [state.graph]);

  // ── Canvas accessibility ──────────────────────────────────────────────────
  // A generated summary keeps the role="img" label current as content changes.
  const schemaAriaLabel = useMemo(() => {
    const nv = ((state.graph && (state.graph.vertex_types || state.graph.node_types)) || []).length;
    const ne = ((state.graph && state.graph.edge_types) || []).length;
    return t('schemaAria', nv, ne);
  }, [state.graph, t]);
  // Canvas keyboard: with the (tabbable) canvas focused, Left/Right cycle the
  // vertex-type selection through the SAME schemaSel state clicks drive,
  // Enter opens the editor for the selected type, Escape closes the editor
  // (or clears the selection when it is already closed).
  const onSchemaCanvasKeyDown = useCallback((e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const vts = (state.graph && (state.graph.vertex_types || state.graph.node_types)) || [];
      const labels = vts.map((v) => v.label || v.name);
      if (!labels.length) return;
      e.preventDefault();
      setSchemaSel((sel) => {
        const cur = sel && sel.kind === 'vertex' ? labels.indexOf(sel.label) : -1;
        const next = e.key === 'ArrowRight'
          ? (cur + 1) % labels.length
          : (cur <= 0 ? labels.length - 1 : cur - 1);
        return { kind: 'vertex', label: labels[next] };
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (schemaSel) openEditor();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (editOpen) setEdit(false); else setSchemaSel(null);
    }
  }, [state.graph, schemaSel, editOpen, openEditor]);

  // ── Render ────────────────────────────────────────────────────────────────
  const rootCls = className ? ` ${className}` : '';
  if (state.loading) {
    return (
      <div className={'dg-body' + rootCls} style={style} aria-busy="true">
        <div className="dg-canvas">
          <div className="sp-skel-toolbar">
            <span className="sp-skel" style={{ width: 32, height: 32 }}/>
            <span className="sp-skel" style={{ width: 64, height: 32 }}/>
          </div>
          <SkelRows/>
        </div>
      </div>
    );
  }
  if (state.error) {
    // Never surface transport/internal detail in user-facing copy (global
    // rule) — the raw error goes to the console for diagnosis.
    console.warn('[graph-view] load failed:', state.error);
    // A refusal is not a connection problem, and retrying it changes nothing: say what it is.
    const refused = state.errorStatus === 401 || state.errorStatus === 403;
    const missing = state.errorStatus === 404;
    return (
      <div className={'sp-graph-msg' + rootCls} style={style}>
        <div className="card" style={{ padding: 28, maxWidth: 380, textAlign: 'center' }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            {refused ? t('loadRefusedTitle') : missing ? t('loadMissingTitle') : t('loadFailedTitle')}
          </div>
          <div className="stat-lbl" style={refused || missing ? undefined : { marginBottom: 16 }}>
            {refused ? t('loadRefusedBody') : missing ? t('loadMissingBody') : t('loadFailedBody')}
          </div>
          {!refused && !missing && (
            <button type="button" className="btn primary" onClick={() => setReloadTick((n) => n + 1)}>{t('retry')}</button>
          )}
        </div>
      </div>
    );
  }
  const g = state.graph;
  const animate = animatePositions != null ? !!animatePositions : !!(presence || draftStore || liveGraph);
  const setDrag = presence && presence.setDrag;
  const dragPeers = presence && presence.dragPeers;

  return (
    <div className={'dg-body' + rootCls} ref={bodyRef} style={style}>
      {toast && (
        <div className="dg-toast" role="status">
          <span className="dg-toast-dot" aria-hidden/>
          <span>{toast}</span>
          <button type="button" className="dg-toast-x" aria-label={t('dismiss')} onClick={() => setToast(null)}>{I.close}</button>
        </div>
      )}
      <div className="dg-canvas">
        <div className="dg-canvas-tools" style={{ zIndex: editOpen ? 4 : undefined }}>
          {!readOnly && <button className={'pane-btn' + (editOpen ? ' active' : '')} onClick={() => setEdit(!edit)} title={t('editTitle')}>{I.pencil}</button>}
          {!readOnly && <button type="button" className="btn sm" onClick={() => setAddType((v) => !v)} title={t('addTypeTitle')}>{t('addType')}</button>}
          {toolbarExtra}
          {!readOnly && schemaDirty && (
            <>
              <button type="button" className="btn sm" disabled={busy} onClick={discardChanges}>{t('discard')}</button>
              <button type="button" className="btn sm primary" disabled={busy} onClick={saveChanges}>{busy ? t('saving') : t('save')}</button>
            </>
          )}
          {busy && !schemaDirty && <span className="stat-lbl" style={{ marginLeft: 6 }}>{t('savingQuiet')}</span>}
        </div>
        <CytoscapeCanvas
          ref={schemaRef}
          elements={schemaElements}
          layout="preset"
          selectedId={schemaSel && schemaSel.kind === 'vertex' ? schemaSel.label : null}
          onTapNode={(id) => setSchemaSel({ kind: 'vertex', label: id })}
          onDblTapNode={(id) => { setSchemaSel({ kind: 'vertex', label: id }); openEditor(); }}
          onTapEdge={(_id, data) => { if (data && data.edgeLabel) setSchemaSel({ kind: 'edge', label: data.edgeLabel }); }}
          onDblTapEdge={(_id, data) => { if (data && data.edgeLabel) { setSchemaSel({ kind: 'edge', label: data.edgeLabel }); openEditor(); } }}
          onNodeDragEnd={onSchemaNodeDragEnd}
          animatePositions={animate}
          onNodeGrab={setDrag ? (id, pos) => setDrag(id, pos) : undefined}
          onNodeDrag={setDrag ? (id, pos) => setDrag(id, pos) : undefined}
          onNodeFree={setDrag ? () => setDrag(null) : undefined}
          edgeDrawEnabled={!readOnly}
          onEdgeDraw={onSchemaEdgeDraw}
          nodesDraggable={!readOnly}
          frozen={frozen}
          background={background}
          ariaLabel={schemaAriaLabel}
          onCanvasKeyDown={onSchemaCanvasKeyDown}
          onCyReady={onCyReady}
        />
        {dragPeers && dragPeers.length > 0 && (
          <PeerDragBadges peers={dragPeers} canvasRef={schemaRef} t={t} />
        )}
        {linkDraw && !readOnly && (
          <LinkDrawPopover
            pend={linkDraw}
            edgeTypes={g.edge_types || []}
            colorByLabel={vertexColorByLabel}
            busy={busy}
            onCreate={createDrawnLink}
            onCancel={() => setLinkDraw(null)}
            t={t} swatches={swatches} edgeColor={edgeColor}
          />
        )}
        {schemaElements.length === 0 && (quietEmpty ? (
          <div className="dg-canvas-blank">
            <div className="dg-blank-quiet">
              <GhostSchemaGlyph/>
              <div className="dg-blank-quiet-line">
                {emptyHint || t('emptyHint')}
              </div>
              {!addType && !readOnly && (
                <button type="button" className="btn sm" onClick={() => setAddType(true)}>{t('addType')}</button>
              )}
            </div>
          </div>
        ) : (
          <div className="dg-canvas-blank" aria-hidden="true">
            <div className="dg-canvas-blank-hint">
              {emptyHint || t('emptyHint')}
            </div>
          </div>
        ))}
        {addType && !readOnly && <div className="sp-graph-addtype-wrap"><AddTypeForm onCreate={createType} busy={busy} onClose={() => setAddType(false)} vertexLabels={(g.vertex_types || g.node_types || []).map((v) => v.label || v.name)} t={t} swatches={swatches}/></div>}
      </div>
      {editOpen && (
        <TypeDetail
          graph={g} sel={schemaSel} draft={selDraft} onDraft={updateSelDraft}
          compact={compact} onClose={() => setEdit(false)}
          caps={capabilities}
          rowBusy={rowBusy}
          onRenameProp={(p, newName) => renameProperty(schemaSel.kind, schemaSel.label, p, newName)}
          onDeleteProp={(p) => {
            const list = schemaSel.kind === 'vertex' ? (g.vertex_types || g.node_types || []) : (g.edge_types || []);
            const ty = list.find((x) => (x.label || x.name) === schemaSel.label);
            deleteProperty(schemaSel.kind, schemaSel.label, ty, p);
          }}
          onToggleSemantic={(p, on) => {
            const ty = (g.vertex_types || g.node_types || []).find((x) => (x.label || x.name) === schemaSel.label);
            toggleSemantic(schemaSel.label, ty, p, on);
          }}
          typeJob={typeJob}
          onDeleteType={deleteType}
          dirty={schemaDirty} busy={busy} onSave={saveChanges} onDiscard={discardChanges}
          t={t} swatches={swatches} edgeColor={edgeColor}
        />
      )}
    </div>
  );
}
