import React from 'react';

// Shared icon registry across the user-facing console and AdminPortal.
// Both apps import from here so we only ever maintain one SVG set.
// (Moved verbatim from the AgentStudio studio's lib/icons.jsx: the schema canvas uses I.close and
// I.pencil, and a host's graph shell uses the rest. Plain inline SVG, no icon library.)

export const Icon = ({ d, size = 16, stroke = 1.6, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={style}>
    {d}
  </svg>
);

export const I = {
  // Layout / nav
  home:     <Icon d={<><path d="M3 11l9-7 9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2Z"/></>}/>,
  phones:   <Icon d={<><path d="M5 4a2 2 0 0 1 2-2h2l2 4-2 1a12 12 0 0 0 6 6l1-2 4 2v2a2 2 0 0 1-2 2A16 16 0 0 1 5 4Z"/></>}/>,
  contacts: <Icon d={<><circle cx="9" cy="8" r="3.2"/><path d="M3 19c1-3.4 3.5-5 6-5s5 1.6 6 5"/><path d="M16 11a3 3 0 0 0 0-6"/><path d="M21 19c-.6-2-2-3.4-4-4"/></>}/>,
  chat:     <Icon d={<><path d="M4 5h16v10H8l-4 4Z"/></>}/>,
  intent:   <Icon d={<><circle cx="12" cy="12" r="9"/><path d="M12 12V3a9 9 0 0 1 9 9Z"/></>}/>,
  handoff:  <Icon d={<><path d="M3 12h12"/><path d="M11 7l5 5-5 5"/><circle cx="20" cy="12" r="1.6"/></>}/>,
  bcast:    <Icon d={<><path d="M3 11l14-6v14L3 13Z"/><path d="M7 12v5"/></>}/>,
  play:     <Icon d={<><path d="M4 4l8 6-8 6V4Z"/><path d="M14 6h6v12h-6"/></>}/>,
  spark:    <Icon d={<><path d="M12 3l1.8 4.5L18 9l-4.2 1.5L12 15l-1.8-4.5L6 9l4.2-1.5Z"/></>}/>,
  brain:    <Icon d={<><path d="M9 4a3 3 0 0 0-3 3v1a3 3 0 0 0-2 3 3 3 0 0 0 2 3v1a3 3 0 0 0 3 3"/><path d="M15 4a3 3 0 0 1 3 3v1a3 3 0 0 1 2 3 3 3 0 0 1-2 3v1a3 3 0 0 1-3 3"/><path d="M9 4v14M15 4v14"/></>}/>,
  search:   <Icon d={<><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></>}/>,
  route:    <Icon d={<><circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 5h6a4 4 0 0 1 4 4v8"/></>}/>,
  video:    <Icon d={<><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/></>}/>,
  worker:   <Icon d={<><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7" cy="7" r="0.8"/><circle cx="7" cy="17" r="0.8"/></>}/>,
  server:   <Icon d={<><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7" cy="7" r="0.8"/><circle cx="7" cy="17" r="0.8"/></>}/>,
  cog:      <Icon d={<><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.2-1.6l2-1.5-2-3.5-2.4.9a7 7 0 0 0-2.8-1.6L13 2h-4l-.6 2.7A7 7 0 0 0 5.6 6.3l-2.4-.9-2 3.5 2 1.5A7 7 0 0 0 3 14l-2 1.5 2 3.5 2.4-.9a7 7 0 0 0 2.8 1.6L9 22h4l.6-2.7a7 7 0 0 0 2.8-1.6l2.4.9 2-3.5-2-1.5c.1-.5.2-1 .2-1.6Z"/></>}/>,
  bolt:     <Icon d={<><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z"/></>}/>,
  bell:     <Icon d={<><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6Z"/><path d="M10 19a2 2 0 0 0 4 0"/></>}/>,
  full:     <Icon d={<><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></>}/>,
  sun:      <Icon d={<><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4l1.4-1.4M17 7l1.4-1.4"/></>}/>,
  caret:    <Icon d={<><path d="M6 9l6 6 6-6"/></>} size={14}/>,
  caretR:   <Icon d={<><path d="M9 6l6 6-6 6"/></>} size={14}/>,
  plus:     <Icon d={<><path d="M12 5v14M5 12h14"/></>}/>,
  upload:   <Icon d={<><path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/></>}/>,
  download: <Icon d={<><path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/></>}/>,
  filter:   <Icon d={<><path d="M3 5h18M6 12h12M10 19h4"/></>}/>,
  sortDesc: <Icon d={<><path d="M7 4v16M3 16l4 4 4-4"/><path d="M14 6h7M14 11h5M14 16h3"/></>}/>,
  copy:     <Icon d={<><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></>}/>,
  takeover: <Icon d={<><path d="M3 10l4-4 4 4M7 6v8"/><path d="M13 14l4 4 4-4M17 18v-8"/></>}/>,
  refresh:  <Icon d={<><path d="M4 12a8 8 0 0 1 14-5l2-2v6h-6l2.5-2.5"/><path d="M20 12a8 8 0 0 1-14 5l-2 2v-6h6l-2.5 2.5"/></>}/>,
  send:     <Icon d={<><path d="M4 12l16-8-6 16-3-7-7-1Z"/></>}/>,
  mic:      <Icon d={<><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></>}/>,
  clock:    <Icon d={<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>}/>,
  check:    <Icon d={<><path d="M5 12l5 5 9-11"/></>}/>,
  warn:     <Icon d={<><path d="M12 3l10 17H2Z"/><path d="M12 10v4M12 17v.5"/></>}/>,
  spark2:   <Icon d={<><path d="M12 3v18M3 12h18"/><path d="M6 6l12 12M18 6L6 18"/></>}/>,
  link:     <Icon d={<><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/></>}/>,
  doc:      <Icon d={<><path d="M6 3h8l5 5v13H6Z"/><path d="M14 3v5h5"/></>}/>,
  flag:     <Icon d={<><path d="M5 21V4h12l-2 4 2 4H5"/></>}/>,
  trash:    <Icon d={<><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/></>}/>,
  brush:    (
    <svg width="16" height="16" viewBox="0 0 297 297" fill="currentColor"
         style={{ transform: 'scaleY(-1)' }}>
      <path d="M249.774,121.802l-0.008-111.81c0-5.513-4.469-9.981-9.98-9.981h-33.201c-4.297,0-8.111,2.749-9.469,6.825l-7.125,21.375l-7.137-21.383c-1.359-4.073-5.172-6.821-9.467-6.821L57.198,0c-0.002,0-0.002,0-0.002,0c-2.646,0-5.186,1.052-7.057,2.923c-1.873,1.873-2.924,4.412-2.924,7.059l0.008,111.813c-1.287,0.934-2.514,1.972-3.662,3.119c-5.666,5.666-8.785,13.18-8.785,21.155v9.836c0.002,16.512,13.436,29.944,29.945,29.944l47.756,0.004l0.002,75.129c-0.002,9.622,3.746,18.668,10.553,25.471c6.805,6.801,15.852,10.547,25.473,10.547c0.004,0,0.008,0,0.012,0c9.621,0,18.666-3.744,25.469-10.544c6.807-6.804,10.555-15.851,10.549-25.472l-0.004-75.126l47.75,0.004l0,0c7.976,0,15.49-3.121,21.156-8.787c5.668-5.667,8.787-13.181,8.787-21.156v-9.84C262.222,136.098,257.306,127.245,249.774,121.802z M67.187,116.125l-0.008-96.161l9.566,0.001v45.79c0,5.513,4.471,9.981,9.982,9.981c5.512,0,9.981-4.469,9.981-9.981V19.966l13.738,0.001v68.236c0,5.513,4.469,9.982,9.98,9.982c5.514,0,9.982-4.47,9.982-9.982V19.969h10.93v23.33c0,5.512,4.469,9.981,9.98,9.981c5.512,0,9.982-4.47,9.982-9.981V19.971h4.893l14.334,42.95c1.361,4.074,5.174,6.822,9.471,6.821c4.295-0.001,8.109-2.75,9.467-6.825l14.314-42.942h16.025l0.004,96.159L67.187,116.125z M164.571,260.99c0.002,4.286-1.666,8.316-4.699,11.347c-3.033,3.031-7.064,4.7-11.359,4.7c-0.002,0-0.004,0-0.004,0c-4.295,0-8.33-1.671-11.363-4.703c-3.033-3.031-4.703-7.063-4.703-11.351l-0.002-75.129l32.127,0.003L164.571,260.99z M232.286,136.099c5.5,0.005,9.973,4.481,9.975,9.981v9.84c0,2.644-1.045,5.144-2.939,7.04c-1.896,1.895-4.396,2.939-7.039,2.939l-167.559-0.013c-5.504,0-9.982-4.479-9.984-9.982v-9.836c0-2.644,1.045-5.145,2.939-7.04c1.896-1.896,4.396-2.939,7.041-2.939L232.286,136.099z"/>
    </svg>
  ),
  pause:    <Icon d={<><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></>}/>,
  drag:     <Icon d={<><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></>} stroke={2}/>,
  tag:      <Icon d={<><path d="M3 12V4h8l9 9-8 8z"/><circle cx="8" cy="8" r="1.4"/></>}/>,
  user:     <Icon d={<><circle cx="12" cy="8" r="4"/><path d="M4 20c1-4 4.5-6 8-6s7 2 8 6"/></>}/>,
  shield:   <Icon d={<><path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6Z"/></>}/>,
  cpu:      <Icon d={<><rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9" y="9" width="6" height="6"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/></>}/>,
  gpu:      <Icon d={<><rect x="3" y="7" width="18" height="10" rx="1.5"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/></>}/>,
  disk:     <Icon d={<><ellipse cx="12" cy="6" rx="8" ry="2.5"/><path d="M4 6v12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5V6"/><path d="M4 12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5"/></>}/>,
  network:  <Icon d={<><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></>}/>,
  arr:      <Icon d={<><path d="M5 12h14M13 6l6 6-6 6"/></>}/>,
  inbox:    <Icon d={<><path d="M3 13l3-9h12l3 9v6H3z"/><path d="M3 13h6l1 3h4l1-3h6"/></>}/>,

  // AdminPortal additions (from the handoff)
  close:      <Icon d={<><path d="M6 6l12 12M18 6L6 18"/></>}/>,
  chevD:      <Icon d={<><path d="M6 9l6 6 6-6"/></>}/>,
  chevL:      <Icon d={<><path d="M14 6l-6 6 6 6"/></>}/>,
  chevR:      <Icon d={<><path d="M10 6l6 6-6 6"/></>}/>,
  zoomIn:     <Icon d={<><circle cx="11" cy="11" r="6.5"/><path d="M8 11h6M11 8v6M20 20l-4-4"/></>}/>,
  zoomOut:    <Icon d={<><circle cx="11" cy="11" r="6.5"/><path d="M8 11h6M20 20l-4-4"/></>}/>,
  fit:        <Icon d={<><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M9 9h6v6H9z"/></>}/>,
  expandN:    <Icon d={<><circle cx="12" cy="12" r="3"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 7l3 3M17 7l-3 3M7 17l3-3M17 17l-3-3"/></>}/>,
  expandD:    <Icon d={<><path d="M4 14v6h6M20 10V4h-6"/><path d="M20 4l-7 7M4 20l7-7"/></>}/>,
  pencil:     <Icon d={<><path d="M16 4l4 4-11 11H5v-4z"/><path d="M13 7l4 4"/></>}/>,
  cornersOut: <Icon d={<><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></>}/>,
  cornersIn:  <Icon d={<><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></>}/>,
};
