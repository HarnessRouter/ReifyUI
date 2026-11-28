// A node label's default (fill, ring) pair: a few named labels have their own, every other label
// hashes into a fallback palette, so a type keeps the same color on every screen and every load.
// Moved verbatim from the AgentStudio studio's CytoscapeCanvas.jsx; it lives in its own module so
// the schema element builder and the pickers can use it without loading the canvas.
export const LABEL_COLORS = {
  Contact:         { fill: '#FCE7F3', ring: '#EC4899' },
  Conversation:    { fill: '#E7E3F5', ring: '#7C3AED' },
  Message:         { fill: '#DBEAFE', ring: '#3B82F6' },
  Playbook:        { fill: '#FEF3C7', ring: '#D97706' },
  Document:        { fill: '#D1FAE5', ring: '#059669' },
  Chunk:           { fill: '#DCFCE7', ring: '#16A34A' },
  Worker:          { fill: '#E0F2FE', ring: '#0EA5E9' },
  Workflow:        { fill: '#E7E3F5', ring: '#42309C' },
  WorkflowVersion: { fill: '#E7E3F5', ring: '#8B73FF' },
  WorkflowRun:     { fill: '#D1FAE5', ring: '#10B981' },
  NodeRun:         { fill: '#DCFCE7', ring: '#34D399' },
  Trigger:         { fill: '#FEF3C7', ring: '#F59E0B' },
  Integration:     { fill: '#FCE7F3', ring: '#EC4899' },
  Approval:        { fill: '#FEE2E2', ring: '#EF4444' },
  AuditEvent:      { fill: '#F1F5F9', ring: '#64748B' },
  Audit:           { fill: '#FEF3C7', ring: '#F59E0B' },
};
const FALLBACK_PALETTE = [
  { fill: '#E7E3F5', ring: '#7C3AED' },
  { fill: '#DBEAFE', ring: '#3B82F6' },
  { fill: '#D1FAE5', ring: '#059669' },
  { fill: '#FEF3C7', ring: '#D97706' },
  { fill: '#FCE7F3', ring: '#EC4899' },
  { fill: '#F1F5F9', ring: '#475569' },
];
function hash(s) {
  let h = 0; for (let i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; } return Math.abs(h);
}
export function colorFor(label) {
  return LABEL_COLORS[label] || FALLBACK_PALETTE[hash(String(label || '')) % FALLBACK_PALETTE.length];
}
