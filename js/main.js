import * as THREE from 'three';
import {
  SHAPES, MATERIALS, MIN_SIZE, newPart, nodeMatrix, structKey, unionGeo, localBox, worldBox, unitGeo,
  selectionWorldBox, cloneNode, makeUnion, separate, serialize, parseProject,
} from './model.js';
import { buildScript } from './export.js';
import { createGizmo } from './gizmo.js';
import {
  snapAxisMove, snapPlaneMove, snapScaleFace, computeFaceConnect, dropToSurface,
  alignNodes, stackNodes, distributeNodes, mirrorNodes, buildLinearArray, buildRadialArray,
  createSnapVisuals, invalidateBoxCache,
} from './snap.js';
import { createViewCube } from './viewcube.js';

/* ============================== state & settings ============================== */
const DEF = {
  // Snapping & Grid
  moveStep: 0.5, rotStep: 15, scaleStep: 0.5, space: 'local',
  dupMode: 'flush', insertOnSelected: true,
  // Smart Connect
  smartSnap: true, snapFaceFlush: true, snapEdgeAlign: true, snapFloor: true,
  snapScaleFlush: true, preventOverlap: false, snapRadius: 0.42,
  connectMatchRotation: true, connectAlign: 'center', showSnapGuides: true,
  // Controls & iPad
  gizmoStyle: 'studio', handle: 1.05, touchPad: 1.3, sens: 1, fine: 0.25,
  orbit: 1, pan: 1, zoom: 1, invertOrbitY: false,
  railSide: 'left', gesturesUndo: true, longPressMenu: true, doubleTapFocus: true,
  // Viewport & Layout
  grid: true, studsFloor: true, viewCube: true, wireframe: false, xray: false,
  panel: true, sideMode: 'split', dock: true, showDock: true, density: 'comfortable',
  tab: 'home',
};
let settings = { ...DEF, ...safeJSON(localStorage.getItem('sp.settings'), {}) };
let doc = { name: 'Model', nodes: [] };
let sel = [];
let tool = 'move';
let multi = false, fineOn = false, symScale = false, propScale = false;
let connectSource = null; // { nodeId, worldPoint, worldNormal, localNormal }
let explorerFilter = '';
let settingsTab = 'smart';
let clipboard = []; // copy/cut/paste buffer (deep-cloned nodes)

const byId = id => doc.nodes.find(n => n.id === id);
const selNodes = () => sel.map(byId).filter(Boolean);
const primary = () => byId(sel[0]);
const $ = (s, r = document) => r.querySelector(s);
function safeJSON(t, d) { try { return t ? JSON.parse(t) : d; } catch { return d; } }
const saveSettings = () => localStorage.setItem('sp.settings', JSON.stringify(settings));
const fmt = v => { const r = Math.round(v * 1000) / 1000; return String(Object.is(r, -0) ? 0 : r); };
const stepFor = t => (t === 'move' ? settings.moveStep : t === 'rotate' ? settings.rotStep : settings.scaleStep);
const AXN = ['X', 'Y', 'Z'];
const clean = a => a.map(v => Math.round(v * 1e6) / 1e6);

/* ============================== icons ============================== */
const IC = {
  select: '<path d="M6 3l12 8.5-5.5 1.2L15 19l-2.3 1-2.5-6.2L6 17z"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  scale: '<path d="M4 20V11h9v9zM14 4h6v6M20 4l-8 8"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5"/>',
  connect: '<path d="M8 7H4v10h4M16 7h4v10h-4M9 12h6M12.5 9.5L15 12l-2.5 2.5"/>',
  magnet: '<path d="M6 4v7a6 6 0 0 0 12 0V4h-3.5v7a2.5 2.5 0 0 1-5 0V4zM6 7h3.5M14.5 7H18"/>',
  collide: '<rect x="3" y="6" width="7" height="12" rx="1"/><rect x="14" y="6" width="7" height="12" rx="1"/><path d="M12 4v16" stroke-dasharray="2.5 2"/>',
  drop: '<path d="M12 3v12M8 11l4 4 4-4M4 19h16"/>',
  align: '<path d="M4 4v16M8 7h12v4H8zM8 14h8v4H8z"/>',
  mirror: '<path d="M12 3v18" stroke-dasharray="2.5 2.5"/><path d="M9 7L4 12l5 5zM15 7l5 5-5 5z"/>',
  array: '<rect x="3" y="4" width="5" height="5" rx=".8"/><rect x="9.5" y="4" width="5" height="5" rx=".8"/><rect x="16" y="4" width="5" height="5" rx=".8"/><rect x="3" y="13" width="5" height="5" rx=".8"/><rect x="9.5" y="13" width="5" height="5" rx=".8"/><rect x="16" y="13" width="5" height="5" rx=".8"/>',
  part: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  union: '<path d="M4 4h10v6h6v10H10v-6H4z"/>',
  intersect: '<rect x="3.5" y="3.5" width="11" height="11"/><rect x="9.5" y="9.5" width="11" height="11"/><rect x="9.5" y="9.5" width="5" height="5" fill="currentColor" stroke="none"/>',
  separate: '<rect x="3.5" y="3.5" width="8" height="8"/><rect x="12.5" y="12.5" width="8" height="8"/><path d="M13 7h5M16 4.5L18.5 7 16 9.5"/>',
  negate: '<rect x="4" y="4" width="16" height="16" stroke-dasharray="3 2.6"/><path d="M8 12h8"/>',
  undo: '<path d="M9 6L4 11l5 5M4 11h9.5a5 5 0 0 1 0 10H10"/>',
  redo: '<path d="M15 6l5 5-5 5M20 11h-9.5a5 5 0 0 0 0 10H14"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>',
  paste: '<rect x="5.5" y="4.5" width="13" height="16.5" rx="2"/><path d="M9 2.9h6v3.2H9z"/><path d="M9 12h6M9 15.4h6M9 18.8h3.4"/>',
  cut: '<circle cx="6.5" cy="17.8" r="2.4"/><circle cx="17.5" cy="17.8" r="2.4"/><path d="M8.3 16.1L18 4.2M15.7 16.1L6 4.2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.3 9.3a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.2-2.7 4.1"/><circle cx="12" cy="17.5" r=".75" fill="currentColor" stroke="none"/>',
  del: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  file: '<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>',
  export: '<path d="M12 15V3M7 8l5-5 5 5M5 14v7h14v-7"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M15 4v16"/>',
  focus: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><circle cx="12" cy="12" r="2"/>',
  multi: '<rect x="3.5" y="3.5" width="11" height="11" rx="1"/><rect x="9.5" y="9.5" width="11" height="11" rx="1"/>',
  fine: '<circle cx="12" cy="12" r="6.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  view: '<path d="M3 8l9-4 9 4-9 4zM3 8v8l9 4 9-4V8M12 12v8"/>',
  space: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.6"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 10.6A2.5 2.5 0 0 0 13.4 13.4M9.5 6.3A10.4 10.4 0 0 1 12 6c6.5 0 10 6 10 6a16 16 0 0 1-3.3 4M6.2 8.2A16 16 0 0 0 2 12s3.5 6 10 6c1.5 0 2.9-.3 4.1-.8"/>',
  anchor: '<circle cx="12" cy="5" r="2.2"/><path d="M12 7.5V20M7 12h10M5 16a7 7 0 0 0 14 0"/>',
  grid: '<path d="M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16"/>',
  studs: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="2"/><circle cx="15.5" cy="8.5" r="2"/><circle cx="8.5" cy="15.5" r="2"/><circle cx="15.5" cy="15.5" r="2"/>',
  wire: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l16 9M20 7.5l-16 9M12 3v18"/>',
  xray: '<rect x="4" y="4" width="12" height="12" rx="1.5" stroke-dasharray="2.5 2"/><rect x="8" y="8" width="12" height="12" rx="1.5"/>',
  more: '<circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/>',
  hand: '<path d="M8 11V6a1.5 1.5 0 0 1 3 0v4M11 10V5a1.5 1.5 0 0 1 3 0v5M14 10V6.5a1.5 1.5 0 0 1 3 0V13a6 6 0 0 1-6 6H9.5a4.5 4.5 0 0 1-4-2.5L4 13a1.5 1.5 0 0 1 2.4-1.7L8 13"/>',
  dock: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 16.5h2M11 16.5h2M15 16.5h2"/>',
  Block: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  Sphere: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3"/>',
  Cylinder: '<ellipse cx="12" cy="6" rx="7" ry="2.7"/><path d="M5 6v12c0 1.5 3 2.7 7 2.7s7-1.2 7-2.7V6"/>',
  Wedge: '<path d="M4 18h16V7zM4 18l5-3.2M20 7l-5 3.2"/>',
  CornerWedge: '<path d="M4 17l8-12 8 12-8 3zM12 5v15M4 17l16 0"/>',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24">${IC[n] || ''}</svg>`;

/* ============================== three.js scene ============================== */
const canvas = $('#view');
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.autoClear = false;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x191a1e);
const gScene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 4000);
const orbit = { target: new THREE.Vector3(0, 2, 0), r: 24, th: 0.75, ph: 1.0 };
let camAnim = null;

function applyCam() {
  const sp = Math.sin(orbit.ph);
  cam.position.set(
    orbit.target.x + orbit.r * sp * Math.sin(orbit.th),
    orbit.target.y + orbit.r * Math.cos(orbit.ph),
    orbit.target.z + orbit.r * sp * Math.cos(orbit.th),
  );
  cam.lookAt(orbit.target);
  cam.updateMatrixWorld(true);
  if (viewCube) viewCube.sync(orbit.th, orbit.ph);
}

function animateCameraTo({ target, r, th, ph }, duration = 220) {
  const start = { target: orbit.target.clone(), r: orbit.r, th: orbit.th, ph: orbit.ph };
  let endTh = th !== undefined && th !== null ? th : orbit.th;
  // Shortest angular path for azimuth
  let dTh = ((endTh - start.th + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  camAnim = {
    t0: performance.now(), duration,
    start,
    end: {
      target: target ? target.clone() : orbit.target.clone(),
      r: r !== undefined ? r : orbit.r,
      th: start.th + dTh,
      ph: ph !== undefined ? ph : orbit.ph,
    },
  };
  invalidate();
}

// Lighting
scene.add(new THREE.HemisphereLight(0xffffff, 0x3b3d47, 1.15));
const sun = new THREE.DirectionalLight(0xffffff, 2.35); sun.position.set(8, 15, 10); scene.add(sun);
const fill = new THREE.DirectionalLight(0xbfd6ff, 0.9); fill.position.set(-10, 6, -8); scene.add(fill);
const under = new THREE.DirectionalLight(0xffffff, 0.35); under.position.set(0, -10, 2); scene.add(under);

// Studs Baseplate + Grid
function makeStudTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#202227';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 62, 62);
  // Subtle Roblox stud ring
  ctx.beginPath();
  ctx.arc(32, 32, 16, 0, Math.PI * 2);
  ctx.fillStyle = '#25282f';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(32, 32, 12, Math.PI * 1.1, Math.PI * 1.9);
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(128, 128);
  tex.anisotropy = 4;
  return tex;
}

const studFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(128, 128),
  new THREE.MeshBasicMaterial({ map: makeStudTexture(), transparent: true, opacity: 0.72, depthWrite: false })
);
studFloor.rotation.x = -Math.PI / 2;
studFloor.position.y = -0.006;

const gridFine = new THREE.GridHelper(64, 64, 0x343740, 0x2b2e35);
const gridCoarse = new THREE.GridHelper(256, 32, 0x474b56, 0x3b3e47);
gridFine.material.transparent = gridCoarse.material.transparent = true;
gridFine.position.y = -0.002;
const axesLines = new THREE.Group();
[[0, 0xf0543c], [2, 0x3f8cff]].forEach(([a, c]) => {
  const g = new THREE.BufferGeometry().setFromPoints(
    a === 0 ? [new THREE.Vector3(-256, 0.004, 0), new THREE.Vector3(256, 0.004, 0)]
      : [new THREE.Vector3(0, 0.004, -256), new THREE.Vector3(0, 0.004, 256)]
  );
  axesLines.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.55 })));
});
const world = new THREE.Group();
world.add(studFloor, gridFine, gridCoarse, axesLines);
scene.add(world);

const gizmo = createGizmo(); gScene.add(gizmo.root);
const snapVis = createSnapVisuals(); gScene.add(snapVis.group);

const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
const outlineMat = new THREE.LineBasicMaterial({ color: 0x0d99ff, depthTest: false, transparent: true });
const outlineMatP = new THREE.LineBasicMaterial({ color: 0x7fd0ff, depthTest: false, transparent: true });
const outlineMatLock = new THREE.LineBasicMaterial({ color: 0xfbbf24, depthTest: false, transparent: true });

let dirty = true;
const invalidate = () => { dirty = true; };

function resize() {
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
  renderer.setSize(w, h, false);
  cam.aspect = w / h; cam.updateProjectionMatrix(); invalidate();
}
new ResizeObserver(resize).observe(stage);

// 3D ViewCube
const viewCube = createViewCube($('#viewcube'), {
  onSnapView: (th, ph, label) => {
    animateCameraTo({ th: th !== null ? th : orbit.th, ph });
    toast(label + ' view');
  },
  onOrbit: (dx, dy) => orbitBy(dx, dy),
  onHome: () => {
    animateCameraTo({ th: 0.75, ph: 1.0 });
    toast('Perspective view');
  },
});

/* ============================== scene sync ============================== */
const objs = new Map(); // id -> { mesh, outline, key }
function nodeVisualKey(n) { return n.type === 'part' ? 'p' + n.shape : 'u' + structKey(n); }

function syncScene() {
  invalidateBoxCache(); // static target boxes changed (add/remove/commit/undo/redo)
  const live = new Set();
  for (const n of doc.nodes) {
    live.add(n.id);
    let o = objs.get(n.id);
    const key = nodeVisualKey(n);
    if (!o || o.key !== key) {
      if (o) { scene.remove(o.mesh); o.mesh.material.dispose(); }
      const geo = n.type === 'part' ? unitGeo(n.shape) : unionGeo(n);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }));
      mesh.userData.id = n.id;
      const outline = new THREE.LineSegments(edgeGeo, outlineMat);
      outline.raycast = () => {}; outline.renderOrder = 5;
      if (n.type === 'union') {
        const b = localBox(n); const sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
        outline.scale.set(Math.max(sz.x, 1e-3), Math.max(sz.y, 1e-3), Math.max(sz.z, 1e-3)); outline.position.copy(c);
      }
      mesh.add(outline); scene.add(mesh);
      o = { mesh, outline, key }; objs.set(n.id, o);
    }
    applyAppearance(o, n);
  }
  for (const [id, o] of objs) if (!live.has(id)) { scene.remove(o.mesh); o.mesh.material.dispose(); objs.delete(id); }
  updateTransforms(); invalidate();
}

function applyAppearance(o, n) {
  const m = o.mesh.material, [r, me] = MATERIALS[n.material] || [0.55, 0];
  const isSel = sel.includes(n.id);
  o.mesh.visible = !n.hidden;
  m.color.set(n.negated ? '#ff4d4d' : n.color);
  m.roughness = r; m.metalness = me;
  m.wireframe = !!settings.wireframe;
  if (n.material === 'Neon' && !n.negated) { m.emissive.set(n.color); m.emissiveIntensity = 0.85; }
  else if (isSel) { m.emissive.set(n.locked ? 0xfbbf24 : 0x0d99ff); m.emissiveIntensity = 0.08; }
  else { m.emissive.set(0x000000); m.emissiveIntensity = 1; }
  let op = n.negated ? 0.4 : 1 - (n.transparency || 0);
  if (settings.xray && !isSel) op = Math.min(op, 0.35);
  const tr = op < 1;
  if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
  m.opacity = op; m.depthWrite = !tr;
  o.outline.visible = isSel && !n.hidden;
  o.outline.material = n.locked ? outlineMatLock : (n.id === sel[0] && sel.length > 1 ? outlineMatP : outlineMat);
}

function updateTransforms() {
  for (const n of doc.nodes) {
    const o = objs.get(n.id); if (!o) continue;
    o.mesh.position.fromArray(n.pos); o.mesh.quaternion.fromArray(n.q);
    if (n.type === 'part') o.mesh.scale.fromArray(n.size); else o.mesh.scale.set(1, 1, 1);
  }
}
function refreshSelectionVisuals() { for (const n of doc.nodes) { const o = objs.get(n.id); if (o) applyAppearance(o, n); } invalidate(); }

/* ============================== history / persistence ============================== */
let past = [], future = [], lastSnap = '';
const snapshot = () => JSON.stringify({ name: doc.name, nodes: doc.nodes });
function restore(s) {
  const d = JSON.parse(s); doc = { name: d.name, nodes: d.nodes };
  sel = sel.filter(id => byId(id));
}
let saveTimer = 0;
function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem('sp.doc', snapshot()); } catch { /* ignore */ } }, 250); }
function commit() {
  const s = snapshot();
  if (s !== lastSnap) { past.push(lastSnap); if (past.length > 120) past.shift(); lastSnap = s; future = []; persist(); }
  syncScene(); refreshUI();
}
function undo() { if (!past.length) return toast('Nothing to undo'); future.push(lastSnap); lastSnap = past.pop(); restore(lastSnap); persist(); syncScene(); refreshUI(); toast('Undo'); }
function redo() { if (!future.length) return toast('Nothing to redo'); past.push(lastSnap); lastSnap = future.pop(); restore(lastSnap); persist(); syncScene(); refreshUI(); toast('Redo'); }

/* ============================== selection ============================== */
function setSel(ids) { sel = ids.filter(id => byId(id)); refreshSelectionVisuals(); refreshUI(); }
function toggleSel(id) { setSel(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]); }

/* ============================== gizmo / transform helpers ============================== */
function gizmoQuat() {
  const p = primary();
  return settings.space === 'local' && sel.length === 1 && p ? new THREE.Quaternion().fromArray(p.q) : new THREE.Quaternion();
}
function pivotPoint() {
  const ns = selNodes(); const v = new THREE.Vector3();
  ns.forEach(n => v.add(new THREE.Vector3().fromArray(n.pos)));
  return ns.length ? v.multiplyScalar(1 / ns.length) : v;
}
const gizmoUnit = i => new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0);
const axesWorld = () => { const q = gizmoQuat(); return [0, 1, 2].map(i => gizmoUnit(i).applyQuaternion(q)); };
function snapV(v, step) { return step > 0 ? Math.round(v / step) * step : v; }
const mult = () => settings.sens * (fineOn ? settings.fine : 1);

function selectionHalfExtentsInGizmo(ns) {
  if (ns.length === 1 && settings.space === 'local') {
    const b = localBox(ns[0]).getSize(new THREE.Vector3());
    return [b.x / 2, b.y / 2, b.z / 2];
  }
  const b = selectionWorldBox(ns).getSize(new THREE.Vector3());
  return [b.x / 2, b.y / 2, b.z / 2];
}

function updateGizmo() {
  const ns = selNodes().filter(n => !n.hidden);
  if (!ns.length || tool === 'select' || tool === 'connect' || ns.every(n => n.locked)) {
    gizmo.root.visible = false; gizmoVisPrev = false; return;
  }
  gizmo.setStyle(settings.gizmoStyle);
  gizmo.setTouchPadding(settings.touchPad);
  const wasHidden = !gizmoVisPrev;
  gizmo.root.visible = true; gizmo.show(tool);
  if (wasHidden) gizmo.appear(); // springy pop-in when the gizmo appears over a new selection
  const pos = pivotPoint();
  gizmo.root.position.copy(pos);
  gizmo.root.quaternion.copy(gizmoQuat());
  // Smoothly damped handle scale — glides instead of snapping when zooming or resizing handles
  const sTarget = Math.max(0.0001, cam.position.distanceTo(pos) * 0.125 * settings.handle);
  if (wasHidden || gizmoSm <= 0) gizmoSm = sTarget;
  else gizmoSm += (sTarget - gizmoSm) * 0.35;
  const s = gizmoSm;
  gizmo.root.scale.setScalar(s);
  if (tool === 'move') {
    gizmo.placeMove(selectionHalfExtentsInGizmo(ns), s, cam.quaternion);
  } else if (tool === 'scale') {
    const ok = ns.length === 1 && ns[0].type === 'part' && !ns[0].locked;
    gizmo.groups.scale.visible = ok;
    if (ok) gizmo.placeScale(ns[0].size, s);
  }
  gizmo.root.updateMatrixWorld(true);
  gizmoVisPrev = true;
}
function gizmoActive() { return gizmo.root.visible && gizmo.groups[tool] && gizmo.groups[tool].visible; }

/* ============================== render loop ============================== */
let gizmoSm = 0, gizmoVisPrev = false; // damped gizmo handle scale (set in updateGizmo)
function frame() {
  requestAnimationFrame(frame);
  if (refreshPending) { refreshPending = false; refreshProps(); }
  if (gizmo.root.visible && gizmo.tick(performance.now())) dirty = true; // keep animating handle springs
  if (camAnim) {
    const t = Math.min(1, (performance.now() - camAnim.t0) / camAnim.duration);
    const e = 1 - Math.pow(1 - t, 3);
    orbit.target.lerpVectors(camAnim.start.target, camAnim.end.target, e);
    orbit.r = THREE.MathUtils.lerp(camAnim.start.r, camAnim.end.r, e);
    orbit.th = THREE.MathUtils.lerp(camAnim.start.th, camAnim.end.th, e);
    orbit.ph = THREE.MathUtils.lerp(camAnim.start.ph, camAnim.end.ph, e);
    if (t >= 1) camAnim = null;
    dirty = true;
  }
  if (!dirty) return; dirty = false;
  applyCam(); updateGizmo();
  const fineVis = settings.grid && orbit.r < 65;
  world.visible = settings.grid || settings.studsFloor;
  studFloor.visible = settings.studsFloor;
  gridFine.visible = fineVis; gridFine.material.opacity = Math.min(1, (65 - orbit.r) / 25);
  gridCoarse.visible = settings.grid;
  axesLines.visible = settings.grid;
  renderer.clear(); renderer.render(scene, cam);
  if (gizmo.root.visible || snapVis.group.children.some(c => c.children.length > 0)) {
    renderer.clearDepth(); renderer.render(gScene, cam);
  }
}

/* ============================== camera control ============================== */
function orbitBy(dx, dy) {
  camAnim = null;
  const inv = settings.invertOrbitY ? -1 : 1;
  orbit.th -= dx * 0.0075 * settings.orbit;
  orbit.ph = Math.min(Math.PI - 0.04, Math.max(0.04, orbit.ph - dy * inv * 0.0075 * settings.orbit));
  invalidate();
}
function panBy(dx, dy) {
  camAnim = null;
  const ppu = (2 * orbit.r * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / stage.clientHeight * settings.pan;
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
  orbit.target.addScaledVector(right, -dx * ppu).addScaledVector(up, dy * ppu);
  invalidate();
}
function zoomBy(f) {
  camAnim = null;
  const adj = Math.pow(f, settings.zoom || 1);
  orbit.r = Math.min(900, Math.max(0.8, orbit.r * adj));
  invalidate();
}
function focusOn(nodes, animate = true) {
  const list = (nodes.length ? nodes : doc.nodes).filter(n => !n.hidden);
  const box = new THREE.Box3();
  list.forEach(n => box.union(worldBox(n)));
  const target = box.isEmpty() ? new THREE.Vector3(0, 2, 0) : box.getCenter(new THREE.Vector3());
  const r = box.isEmpty() ? 24 : Math.min(400, Math.max(4.5, box.getSize(new THREE.Vector3()).length() * 1.55));
  if (animate) animateCameraTo({ target, r });
  else { orbit.target.copy(target); orbit.r = r; invalidate(); }
}

/* ============================== raycasting & pointer input ============================== */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function setRay(x, y) {
  applyCam();
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, cam);
  return raycaster.ray;
}
function pickHit({ includeLocked = false } = {}) {
  const meshes = [...objs.values()]
    .filter(o => {
      const n = byId(o.mesh.userData.id);
      return n && !n.hidden && (includeLocked || !n.locked);
    })
    .map(o => o.mesh);
  const hits = raycaster.intersectObjects(meshes, false);
  if (!hits.length) return null;
  const h = hits[0];
  const worldNormal = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize() : new THREE.Vector3(0, 1, 0);
  // Ensure normal faces toward camera (important for DoubleSide)
  if (worldNormal.dot(raycaster.ray.direction) > 0) worldNormal.negate();
  return {
    id: h.object.userData.id,
    worldPoint: h.point.clone(),
    worldNormal,
    localNormal: h.face ? h.face.normal.clone() : new THREE.Vector3(0, 1, 0),
  };
}
function pickNode() { const h = pickHit({ includeLocked: false }); return h ? h.id : null; }
function pickHandle() {
  if (!gizmoActive()) return null;
  gizmo.root.updateMatrixWorld(true);
  const hits = raycaster.intersectObjects(gizmo.hits(tool), false);
  return hits.length ? hits[0].object.userData.handle : null;
}
function axisParam(ray, O, D) {
  const w = O.clone().sub(ray.origin), b = D.dot(ray.direction), d = D.dot(w), e = ray.direction.dot(w), den = 1 - b * b;
  if (den < 1e-4) return null;
  return (b * e - d) / den;
}
function planePoint(ray, normal, point) {
  const p = new THREE.Vector3();
  return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point), p) ? p : null;
}

const ptrs = new Map();
let mode = null, down = null, drag = null, two = null;
let longPressT = 0;
let lastTap = { t: 0, x: 0, y: 0, id: null };
let gestureState = { maxCount: 0, startTime: 0, moved: false, origins: new Map() };
let mq = null; // marquee box-select state { x0, y0, rect }
const marqueeEl = $('#marquee');
const _mqv = new THREE.Vector3();

function cancelLongPress() { if (longPressT) { clearTimeout(longPressT); longPressT = 0; } }
function setCanvasCursor(c) { if (canvas.style.cursor !== c) canvas.style.cursor = c; }

canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  const ray = setRay(e.clientX, e.clientY); void ray;
  const h = pickHit({ includeLocked: true });
  if (h) {
    if (!sel.includes(h.id)) setSel([h.id]);
    openQuickContextMenu(e.clientX, e.clientY);
  }
});

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  closePop();
  cancelLongPress();

  if (ptrs.size === 1) {
    gestureState = { maxCount: 1, startTime: performance.now(), moved: false, origins: new Map([[e.pointerId, { x: e.clientX, y: e.clientY }]]) };
  } else {
    gestureState.maxCount = Math.max(gestureState.maxCount, ptrs.size);
    gestureState.origins.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  if (mode === 'gizmo' || mode === 'objmove') return;
  if (ptrs.size === 2) {
    mode = 'two'; down = null;
    const [a, b] = [...ptrs.values()];
    two = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    return;
  }
  if (ptrs.size > 2 || mode === 'two') return;

  const ray = setRay(e.clientX, e.clientY);
  down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, id: null, hit: null, shift: e.shiftKey || e.ctrlKey || e.metaKey };
  if (e.pointerType === 'mouse' && e.button === 2) { mode = 'orbit'; return; }
  if (e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && e.altKey))) { mode = 'pan'; return; }

  const h = pickHandle();
  if (h) { beginGizmo(h, ray, e); return; }

  down.hit = pickHit({ includeLocked: tool === 'connect' });
  down.id = down.hit ? down.hit.id : null;
  mode = 'pending';

  // Mouse marquee box-select (Studio-style) while the Select tool is active
  if (tool === 'select' && !down.hit && e.pointerType === 'mouse' && e.button === 0) {
    mode = 'marquee';
    mq = { x0: e.clientX, y0: e.clientY, rect: canvas.getBoundingClientRect() };
    marqueeEl.hidden = false;
    marqueeEl.style.left = (e.clientX - mq.rect.left) + 'px';
    marqueeEl.style.top = (e.clientY - mq.rect.top) + 'px';
    marqueeEl.style.width = '0px'; marqueeEl.style.height = '0px';
    setCanvasCursor('crosshair');
    return;
  }

  // Long-press quick menu for iPad touch ergonomics
  if (settings.longPressMenu && tool !== 'connect' && e.pointerType !== 'mouse') {
    const cx = e.clientX, cy = e.clientY, hitId = down.id;
    longPressT = setTimeout(() => {
      longPressT = 0;
      if (mode === 'pending' && down && !down.moved && ptrs.size === 1) {
        mode = 'menu';
        down.moved = true;
        if (hitId && !sel.includes(hitId)) setSel([hitId]);
        openQuickContextMenu(cx, cy);
      }
    }, 430);
  }
});

canvas.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId);
  if (!p) {
    // Idle mouse hover: animate gizmo handle highlights + cursor feedback
    if (mode === null && e.pointerType === 'mouse' && e.buttons === 0) {
      setRay(e.clientX, e.clientY);
      const hv = pickHandle();
      gizmo.setHover(hv);
      setCanvasCursor(hv ? 'grab' : '');
    }
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  const orig = gestureState.origins.get(e.pointerId);
  if (orig && Math.hypot(e.clientX - orig.x, e.clientY - orig.y) > 12) gestureState.moved = true;

  if (mode === 'menu') return;
  if (mode === 'gizmo' || mode === 'objmove') { updateDrag(e); return; }
  if (mode === 'marquee' && mq) {
    const x = Math.min(mq.x0, e.clientX) - mq.rect.left, y = Math.min(mq.y0, e.clientY) - mq.rect.top;
    marqueeEl.style.left = x + 'px'; marqueeEl.style.top = y + 'px';
    marqueeEl.style.width = Math.abs(e.clientX - mq.x0) + 'px';
    marqueeEl.style.height = Math.abs(e.clientY - mq.y0) + 'px';
    return;
  }
  if (mode === 'two' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y);
    panBy(cx - two.cx, cy - two.cy);
    if (d > 0 && two.d > 0) zoomBy(two.d / d);
    two.cx = cx; two.cy = cy; two.d = d; return;
  }
  if (mode === 'pending') {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) return;
    cancelLongPress();
    down.moved = true;
    if (tool === 'select' && down.id) {
      const n = byId(down.id);
      if (n && !n.locked) {
        if (!sel.includes(down.id)) setSel(multi ? [...sel, down.id] : [down.id]);
        beginObjMove(e); return;
      }
    }
    mode = 'orbit'; return;
  }
  if (mode === 'orbit') orbitBy(dx, dy);
  else if (mode === 'pan') panBy(dx, dy);
});

function endPointer(e, cancel) {
  cancelLongPress();
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (mode === 'gizmo' || mode === 'objmove') { endDrag(); mode = null; return; }
  if (mode === 'marquee') {
    marqueeEl.hidden = true;
    setCanvasCursor('');
    if (!cancel && mq) finishMarquee(e);
    mq = null; mode = null; down = null; two = null;
    return;
  }
  if (mode === 'menu') { if (ptrs.size === 0) { mode = null; down = null; } return; }

  // Multi-finger quick tap Undo / Redo (Procreate / iPad ergonomics!)
  if (ptrs.size === 0 && !cancel && settings.gesturesUndo && !gestureState.moved && (performance.now() - gestureState.startTime) < 280) {
    if (gestureState.maxCount === 2) { mode = null; down = null; two = null; undo(); return; }
    if (gestureState.maxCount === 3) { mode = null; down = null; two = null; redo(); return; }
  }

  if (mode === 'pending' && !cancel && down && !down.moved) {
    if (tool === 'connect') {
      handleConnectTap(down.hit);
    } else if (down.id) {
      const now = performance.now();
      const isDouble = settings.doubleTapFocus && !multi && !down.shift
        && lastTap.id === down.id && (now - lastTap.t) < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24;
      if (isDouble) {
        setSel([down.id]);
        focusOn([byId(down.id)], true);
        lastTap = { t: 0, x: 0, y: 0, id: null };
      } else {
        (multi || down.shift) ? toggleSel(down.id) : setSel([down.id]);
        lastTap = { t: now, x: e.clientX, y: e.clientY, id: down.id };
      }
    } else if (!multi && !down.shift) {
      setSel([]);
      lastTap = { t: 0, x: 0, y: 0, id: null };
    }
  }
  if (ptrs.size === 0) { mode = null; down = null; two = null; }
  else if (mode !== 'two') mode = null;
}
canvas.addEventListener('pointerup', e => endPointer(e, false));
canvas.addEventListener('pointercancel', e => endPointer(e, true));
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(e.deltaY * 0.01));
  else if (e.shiftKey) panBy(-e.deltaX, -e.deltaY);
  else zoomBy(Math.exp(e.deltaY * 0.0012));
}, { passive: false });
['gesturestart', 'gesturechange', 'gestureend', 'dblclick'].forEach(t => document.addEventListener(t, e => e.preventDefault()));

/* ---- marquee box-select (mouse, Select tool): pick everything inside the screen rect ---- */
function finishMarquee(e) {
  const r = mq.rect;
  const x1 = Math.min(mq.x0, e.clientX), x2 = Math.max(mq.x0, e.clientX);
  const y1 = Math.min(mq.y0, e.clientY), y2 = Math.max(mq.y0, e.clientY);
  if (x2 - x1 < 6 && y2 - y1 < 6) { // tiny drag = plain click on empty space
    if (!multi && !e.shiftKey) setSel([]);
    return;
  }
  const ids = [];
  for (const n of doc.nodes) {
    if (n.hidden) continue;
    const b = worldBox(n);
    if (b.isEmpty()) continue;
    // Skip nodes entirely behind the camera
    const c = b.getCenter(new THREE.Vector3());
    if (c.clone().project(cam).z > 1) continue;
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const px of [b.min.x, b.max.x]) for (const py of [b.min.y, b.max.y]) for (const pz of [b.min.z, b.max.z]) {
      _mqv.set(px, py, pz).project(cam);
      const sx = (_mqv.x * 0.5 + 0.5) * r.width + r.left;
      const sy = (-_mqv.y * 0.5 + 0.5) * r.height + r.top;
      if (sx < minx) minx = sx; if (sx > maxx) maxx = sx;
      if (sy < miny) miny = sy; if (sy > maxy) maxy = sy;
    }
    if (maxx >= x1 && minx <= x2 && maxy >= y1 && miny <= y2) ids.push(n.id);
  }
  setSel(multi || e.shiftKey ? [...new Set([...sel, ...ids])] : ids);
}

/* ============================== 2-Tap Precision Face Connect ============================== */
function handleConnectTap(hit) {
  if (!hit) {
    if (connectSource) {
      connectSource = null;
      snapVis.clearConnect();
      renderDock(); invalidate();
      toast('Connect selection cleared');
    }
    return;
  }
  const node = byId(hit.id);
  if (!node) return;
  if (!connectSource) {
    if (node.locked) return toast('Part is locked — unlock it first to move it');
    connectSource = { nodeId: hit.id, worldPoint: hit.worldPoint, worldNormal: hit.worldNormal, localNormal: hit.localNormal };
    setSel([hit.id]);
    snapVis.setConnectSource(hit, 0x0d99ff);
    renderDock(); invalidate();
    toast(`Picked face on "${node.name || node.shape}". Now tap destination face.`);
    return;
  }
  if (hit.id === connectSource.nodeId) {
    // Re-pick another face on the same source part
    connectSource = { nodeId: hit.id, worldPoint: hit.worldPoint, worldNormal: hit.worldNormal, localNormal: hit.localNormal };
    snapVis.setConnectSource(hit, 0x0d99ff);
    invalidate();
    toast('Updated source face. Tap destination face on another part.');
    return;
  }
  const srcNode = byId(connectSource.nodeId);
  if (!srcNode) { connectSource = null; snapVis.clearConnect(); renderDock(); return; }
  const res = computeFaceConnect({
    sourceNode: srcNode,
    sourceHit: connectSource,
    targetNode: node,
    targetHit: hit,
    settings,
  });
  srcNode.pos = res.pos;
  srcNode.q = res.q;
  connectSource = null;
  snapVis.clearConnect();
  // Brief emerald contact confirmation ring
  snapVis.setConnectSource({ worldPoint: res.contactCenter, worldNormal: res.normal }, 0x34d399);
  setTimeout(() => { if (!connectSource) { snapVis.clearConnect(); invalidate(); } }, 650);
  setSel([srcNode.id]);
  commit();
  toast(`Connected "${srcNode.name || srcNode.shape}" flush to "${node.name || node.shape}"`);
}

/* ============================== dragging (with Smart Snap + Hybrid Rotation) ============================== */
function beginGizmo(h, ray, e) {
  const ns = selNodes().filter(n => !n.locked && !n.hidden);
  if (!ns.length) return;
  const E = axesWorld(), O = pivotPoint();
  const start = ns.map(n => ({ pos: n.pos.slice(), q: n.q.slice(), size: n.size ? n.size.slice() : null }));
  const startPos = start.map(s => s.pos);
  drag = { type: 'gizmo', h, E, O, ns, start, startPos, changed: false, total: 0, lastSnapTag: '', startScreen: { x: e.clientX, y: e.clientY } };

  if (h.kind === 'axis') {
    drag.dir = E[h.axis].clone().multiplyScalar(h.sign);
    drag.t0 = axisParam(ray, O, drag.dir);
  } else if (h.kind === 'face') {
    drag.dir = E[h.axis].clone().multiplyScalar(h.sign);
    drag.t0 = axisParam(ray, O, drag.dir);
  } else if (h.kind === 'plane') {
    drag.p0 = planePoint(ray, E[h.axis], O);
    drag.u = E[(h.axis + 1) % 3];
    drag.v = E[(h.axis + 2) % 3];
  } else if (h.kind === 'center') {
    const fp = pickFreeMovePlane();
    drag.planeNormal = fp.normal;
    drag.u = fp.u; drag.v = fp.v; drag.lu = fp.lu; drag.lv = fp.lv;
    drag.p0 = planePoint(ray, drag.planeNormal, O);
  } else if (h.kind === 'ring') {
    drag.u = E[(h.axis + 1) % 3];
    drag.v = E[(h.axis + 2) % 3];
    const camDir = new THREE.Vector3(); cam.getWorldDirection(camDir);
    // Hybrid rotation: if viewing ring nearly edge-on, use screen-tangent linear drag so it never flips or jumps!
    drag.edgeOn = Math.abs(camDir.dot(E[h.axis])) < 0.24;
    const p = planePoint(ray, E[h.axis], O);
    drag.startAng = p ? ringAngle(p, drag) : 0;
    drag.last = drag.startAng;
    if (drag.edgeOn) {
      // Compute screen tangent direction perpendicular to projected axis
      const aScreen = projectToScreen(O.clone().add(E[h.axis])).sub(projectToScreen(O));
      if (aScreen.lengthSq() < 1e-4) drag.screenTan = new THREE.Vector2(1, 0);
      else drag.screenTan = new THREE.Vector2(-aScreen.y, aScreen.x).normalize();
    }
  }
  if ((drag.t0 === null && (h.kind === 'axis' || h.kind === 'face')) || ((h.kind === 'plane' || h.kind === 'center') && !drag.p0)) {
    drag = null; return;
  }
  mode = 'gizmo'; gizmo.focus(h); gizmo.pulse(h); setCanvasCursor('grabbing'); invalidate();
}

function projectToScreen(worldPt) {
  const v = worldPt.clone().project(cam);
  const r = canvas.getBoundingClientRect();
  return new THREE.Vector2((v.x * 0.5 + 0.5) * r.width, (-v.y * 0.5 + 0.5) * r.height);
}
function ringAngle(p, d) { const r = p.clone().sub(d.O); return Math.atan2(r.dot(d.v), r.dot(d.u)); }

function pickFreeMovePlane() {
  const cd = new THREE.Vector3(); cam.getWorldDirection(cd);
  if (Math.abs(cd.y) >= 0.25) {
    return { normal: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, 1), lu: 'X', lv: 'Z' };
  }
  if (Math.abs(cd.z) >= Math.abs(cd.x)) {
    return { normal: new THREE.Vector3(0, 0, 1), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 1, 0), lu: 'X', lv: 'Y' };
  }
  return { normal: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 0, 1), v: new THREE.Vector3(0, 1, 0), lu: 'Z', lv: 'Y' };
}

function beginObjMove(e) {
  const ns = selNodes().filter(n => !n.locked && !n.hidden);
  if (!ns.length) { mode = null; return; }
  const O = pivotPoint(); const ray = setRay(e.clientX, e.clientY);
  const fp = pickFreeMovePlane();
  const p0 = planePoint(ray, fp.normal, O); if (!p0) { mode = null; return; }
  const start = ns.map(n => ({ pos: n.pos.slice() }));
  drag = { type: 'obj', O, p0, planeNormal: fp.normal, u: fp.u, v: fp.v, lu: fp.lu, lv: fp.lv, ns, start, startPos: start.map(s => s.pos), changed: false, lastSnapTag: '' };
  mode = 'objmove';
}

function updateDrag(e) {
  if (!drag) return;
  const ray = setRay(e.clientX, e.clientY), m = mult(), { h, E, O, ns, start, startPos } = drag;
  let hud = '', snapTag = '';
  snapVis.clearGuides();

  if (drag.type === 'obj' || (h && h.kind === 'center')) {
    const p = planePoint(ray, drag.planeNormal, O); if (!p) return;
    const r = p.clone().sub(drag.p0);
    const res = snapPlaneMove({
      movingNodes: ns, startPos,
      u: drag.u, v: drag.v,
      rawA: r.dot(drag.u) * m, rawB: r.dot(drag.v) * m,
      allNodes: doc.nodes, settings, moveStep: settings.moveStep,
    });
    const off = drag.u.clone().multiplyScalar(res.a).addScaledVector(drag.v, res.b);
    ns.forEach((n, i) => { n.pos = clean([start[i].pos[0] + off.x, start[i].pos[1] + off.y, start[i].pos[2] + off.z]); });
    if (res.guides.length) snapVis.setGuides(res.guides);
    hud = `Move  ${drag.lu} ${fmt(res.a)}   ${drag.lv} ${fmt(res.b)}`;
    snapTag = res.label;
    drag.changed = Math.abs(res.a) > 1e-6 || Math.abs(res.b) > 1e-6;
  } else if (h.kind === 'axis') {
    const t = axisParam(ray, O, drag.dir); if (t === null) return;
    const rawD = (t - drag.t0) * m;
    const res = snapAxisMove({
      movingNodes: ns, startPos, axisVec: drag.dir, rawDelta: rawD,
      allNodes: doc.nodes, settings, moveStep: settings.moveStep,
    });
    const d = res.delta;
    ns.forEach((n, i) => { n.pos = clean([0, 1, 2].map(k => start[i].pos[k] + drag.dir.getComponent(k) * d)); });
    if (res.guides.length) snapVis.setGuides(res.guides);
    const signed = d * h.sign;
    hud = `Move ${AXN[h.axis]}  ${signed >= 0 ? '+' : ''}${fmt(signed)} studs`;
    snapTag = res.label;
    drag.changed = Math.abs(d) > 1e-6;
  } else if (h.kind === 'plane') {
    const p = planePoint(ray, E[h.axis], O); if (!p) return;
    const r = p.clone().sub(drag.p0);
    const res = snapPlaneMove({
      movingNodes: ns, startPos, u: drag.u, v: drag.v,
      rawA: r.dot(drag.u) * m, rawB: r.dot(drag.v) * m,
      allNodes: doc.nodes, settings, moveStep: settings.moveStep,
    });
    const off = drag.u.clone().multiplyScalar(res.a).addScaledVector(drag.v, res.b);
    ns.forEach((n, i) => { n.pos = clean([start[i].pos[0] + off.x, start[i].pos[1] + off.y, start[i].pos[2] + off.z]); });
    if (res.guides.length) snapVis.setGuides(res.guides);
    hud = `Move ${AXN[(h.axis + 1) % 3]} ${fmt(res.a)}   ${AXN[(h.axis + 2) % 3]} ${fmt(res.b)}`;
    snapTag = res.label;
    drag.changed = Math.abs(res.a) > 1e-6 || Math.abs(res.b) > 1e-6;
  } else if (h.kind === 'ring') {
    if (drag.edgeOn) {
      const dx = e.clientX - drag.startScreen.x, dy = e.clientY - drag.startScreen.y;
      drag.total = (dx * drag.screenTan.x + dy * drag.screenTan.y) * 0.012;
    } else {
      const p = planePoint(ray, E[h.axis], O); if (!p) return;
      const a = ringAngle(p, drag); let d = a - drag.last;
      if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      drag.total += d; drag.last = a;
    }
    const stepRad = THREE.MathUtils.degToRad(settings.rotStep);
    const ang = snapV(drag.total * m, stepRad);
    const qa = new THREE.Quaternion().setFromAxisAngle(E[h.axis], ang);
    ns.forEach((n, i) => {
      n.q = new THREE.Quaternion().fromArray(start[i].q).premultiply(qa).normalize().toArray();
      const rel = new THREE.Vector3().fromArray(start[i].pos).sub(O).applyQuaternion(qa).add(O);
      n.pos = clean(rel.toArray());
    });
    gizmo.setAngleArc(h.axis, drag.startAng, ang);
    const deg = THREE.MathUtils.radToDeg(ang);
    hud = `Rotate ${AXN[h.axis]}  ${deg >= 0 ? '+' : ''}${fmt(deg)}°`;
    drag.changed = Math.abs(ang) > 1e-9;
  } else if (h.kind === 'face') {
    const t = axisParam(ray, O, drag.dir); if (t === null) return;
    const n = ns[0], s0 = start[0];
    const rawD = (t - drag.t0) * m;
    const res = snapScaleFace({
      node: n, startPos: s0.pos, startSize: s0.size,
      axisIdx: h.axis, sign: h.sign, dir: drag.dir, rawDelta: rawD,
      allNodes: doc.nodes, settings, scaleStep: settings.scaleStep, symmetric: symScale,
    });
    let d = res.delta;
    const deltaSize = symScale ? d * 2 : d;
    const nsz = Math.max(MIN_SIZE, s0.size[h.axis] + deltaSize);
    const actualDeltaSize = nsz - s0.size[h.axis];

    if (n.shape === 'Sphere') {
      n.size = [nsz, nsz, nsz];
    } else if (propScale && s0.size[h.axis] > EPS_S) {
      const ratio = nsz / s0.size[h.axis];
      n.size = s0.size.map(v => Math.max(MIN_SIZE, v * ratio));
    } else {
      n.size = s0.size.slice();
      n.size[h.axis] = nsz;
    }
    n.size = clean(n.size);
    n.pos = symScale
      ? s0.pos.slice()
      : clean([0, 1, 2].map(k => s0.pos[k] + drag.dir.getComponent(k) * actualDeltaSize * 0.5));
    if (res.guides.length) snapVis.setGuides(res.guides);
    hud = `Size ${AXN[h.axis]}  ${fmt(nsz)}  (${actualDeltaSize >= 0 ? '+' : ''}${fmt(actualDeltaSize)})${symScale ? ' · Sym' : ''}${propScale ? ' · Prop' : ''}`;
    snapTag = res.label;
    drag.changed = Math.abs(actualDeltaSize) > 1e-6;
  }

  // Tactile pulse the moment a smart snap engages
  if (snapTag && snapTag !== drag.lastSnapTag) gizmo.pulse(drag.h);
  drag.lastSnapTag = snapTag || '';
  showHud(hud, snapTag); updateTransforms(); invalidate(); refreshPending = true;
}
const EPS_S = 1e-4;

function endDrag() {
  const ch = drag && drag.changed; drag = null;
  gizmo.focus(null);
  snapVis.clearGuides();
  hideHud();
  setCanvasCursor('');
  if (ch) commit(); else invalidate();
}

/* ============================== building operations ============================== */
function nodeCenterSnap() {
  const st = settings.moveStep > 0 ? settings.moveStep : 0.5;
  return [Math.round(orbit.target.x / st) * st, Math.round(orbit.target.z / st) * st];
}

function addPart(shape) {
  let pos;
  const p = primary();
  if (settings.insertOnSelected && p && !p.hidden) {
    // Smart Insert: place cleanly flush on top of the selected part!
    const pb = worldBox(p);
    const pc = pb.getCenter(new THREE.Vector3());
    const sz = SHAPES[shape].size;
    pos = clean([pc.x, pb.max.y + sz[1] / 2, pc.z]);
  } else {
    const [x, z] = nodeCenterSnap();
    const sz = SHAPES[shape].size;
    pos = clean([x, sz[1] / 2, z]);
  }
  const n = newPart(shape, pos);
  doc.nodes.push(n); sel = [n.id]; commit();
  toast(settings.insertOnSelected && p ? `${SHAPES[shape].label} stacked on "${p.name || p.shape}"` : `${SHAPES[shape].label} added`);
}

function deleteSel() {
  const unlocked = selNodes().filter(n => !n.locked);
  if (!unlocked.length) return toast(sel.length ? 'Selected parts are locked' : 'Nothing selected');
  const ids = new Set(unlocked.map(n => n.id));
  doc.nodes = doc.nodes.filter(n => !ids.has(n.id));
  sel = sel.filter(id => !ids.has(id));
  commit();
  toast(`${unlocked.length} part${unlocked.length > 1 ? 's' : ''} deleted`, { action: { label: 'Undo', fn: undo } });
}

/* ---- copy / cut / paste ---- */
function copySel(quiet = false) {
  const ns = selNodes();
  if (!ns.length) { if (!quiet) toast('Nothing selected to copy'); return false; }
  clipboard = ns.map(n => cloneNode(n));
  if (!quiet) toast(`Copied ${ns.length} part${ns.length > 1 ? 's' : ''} — paste with Ctrl/⌘ + V`);
  return true;
}
function cutSel() { if (copySel(true)) deleteSel(); }
let lastPasteT = 0, pasteStack = 0;
function pasteSel() {
  if (!clipboard.length) return toast('Clipboard is empty — select parts and press Ctrl/⌘ + C');
  const copies = clipboard.map(n => cloneNode(n)); // fresh ids on every paste
  const now = performance.now();
  pasteStack = now - lastPasteT < 1600 ? pasteStack + 1 : 0; // repeated pastes fan out in a row
  lastPasteT = now;
  const src = selectionWorldBox(copies);
  const sz = src.getSize(new THREE.Vector3());
  const ctr = src.getCenter(new THREE.Vector3());
  const st = settings.moveStep > 0 ? settings.moveStep : 0.5;
  const dx = Math.round(orbit.target.x / st) * st - ctr.x + (sz.x + 1) * pasteStack;
  const dz = Math.round(orbit.target.z / st) * st - ctr.z;
  copies.forEach(n => { n.pos = clean([n.pos[0] + dx, n.pos[1], n.pos[2] + dz]); });
  doc.nodes.push(...copies);
  sel = copies.map(n => n.id);
  commit();
  toast(`Pasted ${copies.length} part${copies.length > 1 ? 's' : ''} at view center`);
}

function duplicateSel(modeOverride = null) {
  const ns = selNodes(); if (!ns.length) return;
  const dupMode = modeOverride || settings.dupMode || 'flush';
  let off = [0, 0, 0];
  if (dupMode === 'flush') {
    const b = selectionWorldBox(ns);
    const sz = b.getSize(new THREE.Vector3());
    off = [sz.x, 0, 0];
  } else if (dupMode === 'offset') {
    const d = Math.max(1, settings.moveStep || 1);
    off = [d, 0, d];
  }
  const copies = ns.map(n => {
    const c = cloneNode(n);
    c.locked = false;
    c.pos = clean([c.pos[0] + off[0], c.pos[1] + off[1], c.pos[2] + off[2]]);
    return c;
  });
  doc.nodes.push(...copies); sel = copies.map(c => c.id); commit();
  toast(dupMode === 'flush' ? 'Duplicated flush (+X)' : dupMode === 'inplace' ? 'Duplicated in place' : 'Duplicated');
}

function doDrop() {
  const ns = selNodes().filter(n => !n.locked);
  if (!ns.length) return toast('Select unlocked part(s) to drop');
  if (dropToSurface(ns, doc.nodes)) { commit(); toast('Dropped flush onto surface'); }
  else toast('Already resting on surface');
}

function doLockToggle() {
  const ns = selNodes(); if (!ns.length) return;
  const v = !ns.every(n => n.locked);
  ns.forEach(n => { n.locked = v; });
  commit(); toast(v ? 'Locked' : 'Unlocked');
}

function doAnchorToggle() {
  const ns = selNodes(); if (!ns.length) return;
  const v = !ns.every(n => n.anchored);
  ns.forEach(n => { n.anchored = v; });
  commit(); toast(v ? 'Anchored' : 'Unanchored');
}

function doHideToggle() {
  const ns = selNodes(); if (!ns.length) return;
  const v = !ns.every(n => n.hidden);
  ns.forEach(n => { n.hidden = v; });
  commit(); toast(v ? 'Hidden in viewport' : 'Shown');
}

function doUnion(op) {
  const ns = doc.nodes.filter(n => sel.includes(n.id));
  if (ns.length < 2) return toast('Select two or more parts first');
  const u = makeUnion(ns, op);
  if (!u) return toast('Need at least one non-negated part');
  const g = unionGeo(u);
  if (!g.attributes.position || g.attributes.position.count === 0) return toast(op === 'intersect' ? 'The parts do not overlap' : 'Result is empty');
  const first = doc.nodes.findIndex(n => sel.includes(n.id));
  doc.nodes = doc.nodes.filter(n => !sel.includes(n.id));
  doc.nodes.splice(Math.min(first, doc.nodes.length), 0, u);
  sel = [u.id]; commit(); toast(op === 'intersect' ? 'Intersected' : 'Unioned');
}

function doSeparate() {
  const us = selNodes().filter(n => n.type === 'union'); if (!us.length) return toast('Select a union to separate');
  const ids = [], out = [];
  doc.nodes.forEach(n => {
    if (us.includes(n)) { separate(n).forEach(c => { out.push(c); ids.push(c.id); }); } else out.push(n);
  });
  doc.nodes = out; sel = ids; commit(); toast('Separated');
}

function doNegate() {
  const ns = selNodes(); if (!ns.length) return;
  const v = !ns[0].negated; ns.forEach(n => { n.negated = v; });
  commit(); toast(v ? 'Negated — Union cuts this shape from solid parts' : 'Negate removed');
}

function toggleSpace() { settings.space = settings.space === 'local' ? 'world' : 'local'; saveSettings(); refreshUI(); invalidate(); toast(settings.space === 'local' ? 'Local axes' : 'World axes'); }
function toggleSmartSnap() { settings.smartSnap = !settings.smartSnap; saveSettings(); refreshUI(); toast(settings.smartSnap ? 'Smart Snap ON' : 'Smart Snap OFF'); }
function toggleCollisions() { settings.preventOverlap = !settings.preventOverlap; saveSettings(); refreshUI(); toast(settings.preventOverlap ? 'Collisions ON (prevents overlap)' : 'Collisions OFF (free overlap)'); }

function setTool(t) {
  if (tool === 'connect' && t !== 'connect') { connectSource = null; snapVis.clearConnect(); }
  tool = t;
  if (t === 'connect') {
    connectSource = null;
    snapVis.clearConnect();
    toast('Connect: Tap a face on the part to move, then tap a destination face');
  }
  refreshUI(); invalidate();
}

/* ---- nudge ---- */
function nudge(axis, dir) {
  const ns = selNodes().filter(n => !n.locked); if (!ns.length) return;
  const E = axesWorld(), st = stepFor(tool) || (tool === 'rotate' ? 1 : 0.1);
  const step = fineOn ? st * settings.fine : st;
  if (tool === 'move') {
    ns.forEach(n => { n.pos = clean([0, 1, 2].map(k => n.pos[k] + E[axis].getComponent(k) * step * dir)); });
    showHud(`Move ${AXN[axis]} ${dir > 0 ? '+' : '−'}${fmt(step)}`);
  } else if (tool === 'rotate') {
    const qa = new THREE.Quaternion().setFromAxisAngle(E[axis], THREE.MathUtils.degToRad(step * dir)), O = pivotPoint();
    ns.forEach(n => {
      n.q = new THREE.Quaternion().fromArray(n.q).premultiply(qa).normalize().toArray();
      n.pos = clean(new THREE.Vector3().fromArray(n.pos).sub(O).applyQuaternion(qa).add(O).toArray());
    });
    showHud(`Rotate ${AXN[axis]} ${dir > 0 ? '+' : '−'}${fmt(step)}°`);
  } else if (tool === 'scale') {
    const n = ns[0]; if (ns.length > 1 || n.type !== 'part') return toast(n.type === 'union' ? 'Separate union to resize parts' : 'Select a single part to scale');
    const delta = symScale ? step * dir * 2 : step * dir;
    const oldVal = n.size[axis];
    const nsz = Math.max(MIN_SIZE, oldVal + delta);
    if (n.shape === 'Sphere') n.size = [nsz, nsz, nsz];
    else if (propScale && oldVal > 1e-4) { const r = nsz / oldVal; n.size = n.size.map(v => Math.max(MIN_SIZE, v * r)); }
    else n.size[axis] = nsz;
    n.size = clean(n.size);
    showHud(`Size ${AXN[axis]} ${fmt(n.size[axis])}`);
  } else return;
  updateTransforms(); invalidate(); refreshPending = true;
}

/* ---- arrow-key nudge: move the selection relative to the current camera view ---- */
let nudgeCommitT = 0;
function nudgeAtView(key, fine) {
  const ns = selNodes().filter(n => !n.locked); if (!ns.length) return;
  const st = (settings.moveStep > 0 ? settings.moveStep : 0.5) * (fine ? settings.fine : 1);
  const dir = new THREE.Vector3();
  if (key === 'arrowright') dir.setFromMatrixColumn(cam.matrixWorld, 0);
  else if (key === 'arrowleft') dir.setFromMatrixColumn(cam.matrixWorld, 0).negate();
  else if (key === 'arrowup') dir.setFromMatrixColumn(cam.matrixWorld, 2).negate(); // camera forward
  else dir.setFromMatrixColumn(cam.matrixWorld, 2);
  dir.y = 0;
  if (dir.lengthSq() < 1e-8) return; // looking straight down — no horizontal basis
  dir.normalize().multiplyScalar(st);
  ns.forEach(n => { n.pos = clean([n.pos[0] + dir.x, n.pos[1], n.pos[2] + dir.z]); });
  updateTransforms(); invalidate(); refreshPending = true;
  const fx = fmt(dir.x), fz = fmt(dir.z);
  showHud(`Nudge  X ${dir.x >= 0 ? '+' : '−'}${fx}   Z ${dir.z >= 0 ? '+' : '−'}${fz}${fine ? '  · Fine' : ''}`);
  clearTimeout(nudgeCommitT); // batch rapid key presses into one history entry
  nudgeCommitT = setTimeout(() => commit(), 450);
}

/* ============================== UI helpers ============================== */
let toastT = 0;
function toast(msg, opts = {}) {
  const t = $('#toast');
  t.innerHTML = '';
  const s = el('<span></span>'); s.textContent = msg; t.appendChild(s);
  const act = opts.action;
  t.classList.toggle('has-act', !!act);
  if (act) {
    const b = el(`<button class="tact">${esc(act.label)}</button>`);
    b.onclick = () => { t.hidden = true; clearTimeout(toastT); act.fn(); };
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, act ? 4600 : 2400);
}
let hudT = 0, hudTxt = null, hudSnap = null;
function showHud(s, snapTag = '') {
  const h = $('#hud');
  if (!hudTxt) { // build once, then only touch textContent — drag calls this ~60x/s
    h.innerHTML = '<span class="htxt"></span><span class="hsnap" hidden></span>';
    hudTxt = h.children[0]; hudSnap = h.children[1];
  }
  if (hudTxt.textContent !== s) hudTxt.textContent = s;
  const wasSnapped = h.classList.contains('snapped');
  if (snapTag) {
    const tag = '⚡ ' + snapTag;
    if (hudSnap.textContent !== tag) hudSnap.textContent = tag;
    hudSnap.hidden = false;
    h.classList.add('snapped');
    if (!wasSnapped) { h.classList.remove('pop'); void h.offsetWidth; h.classList.add('pop'); }
  } else {
    hudSnap.hidden = true;
    h.classList.remove('snapped');
  }
  h.hidden = false;
  clearTimeout(hudT);
  hudT = setTimeout(() => { if (!drag) h.hidden = true; }, 1400);
}
function hideHud() { $('#hud').hidden = true; if (hudSnap) hudSnap.hidden = true; }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

const pop = $('#pop');
let popOpener = null;
function openPop(anchor, elNode, align = 'left') {
  if (!pop.hidden && popOpener === anchor && anchor) { closePop(); return; }
  pop.innerHTML = ''; pop.appendChild(elNode); pop.hidden = false; popOpener = anchor;
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let left, top;
  if (anchor && anchor.getBoundingClientRect) {
    const r = anchor.getBoundingClientRect();
    top = r.bottom + 6;
    if (top + h > window.innerHeight - 10) top = Math.max(8, r.top - h - 6);
    left = align === 'right' ? r.right - w : r.left;
  } else {
    left = anchor.x - w / 2;
    top = anchor.y - 16;
    if (top + h > window.innerHeight - 10) top = window.innerHeight - h - 10;
  }
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  top = Math.max(8, top);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}
function closePop() { pop.hidden = true; popOpener = null; }
document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !(popOpener && popOpener.contains && popOpener.contains(e.target))) closePop(); }, true);

const modal = $('#modal');
function openModal(title, body, tabs = null) {
  closePop(); modal.innerHTML = '';
  const card = document.createElement('div'); card.className = 'card';
  card.innerHTML = `<div class="ch"><span>${esc(title)}</span><button aria-label="Close">&times;</button></div>`;
  if (tabs) card.appendChild(tabs);
  const cb = document.createElement('div'); cb.className = 'cb'; cb.appendChild(body);
  card.appendChild(cb);
  $('.ch button', card).onclick = closeModal;
  modal.appendChild(card); modal.hidden = false;
  return cb;
}
function closeModal() { modal.hidden = true; modal.innerHTML = ''; }
modal.addEventListener('pointerdown', e => { if (e.target === modal) closeModal(); });
function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }

/* ============================== TOP STUDIO BAR + TABBED RIBBON ============================== */
const topbar = $('#topbar');
const ribbon = $('#ribbon');
let RB = [];

function renderTopbar() {
  topbar.innerHTML = '';
  const fbtn = el(`<button class="tb-file" title="File Menu">${icon('file')}<span>${esc(doc.name)}</span></button>`);
  fbtn.onclick = () => openFileMenu(fbtn);
  topbar.appendChild(fbtn);

  const tabs = el('<div class="stabs"></div>');
  [['home', 'Home'], ['model', 'Model'], ['view', 'View']].forEach(([id, label]) => {
    const t = el(`<button class="stab ${settings.tab === id ? 'on' : ''}">${label}</button>`);
    t.onclick = () => { settings.tab = id; saveSettings(); renderTopbar(); renderRibbon(); };
    tabs.appendChild(t);
  });
  topbar.appendChild(tabs);
  topbar.appendChild(el('<div class="grow"></div>'));

  const qbtn = (id, ic, label, fn, opts = {}) => {
    const b = el(`<button class="qbtn ${opts.cls || ''}" data-qid="${id}" title="${opts.tip || label || id}">${ic ? icon(ic) : ''}${opts.dot ? '<span class="dot"></span>' : ''}${label ? `<span class="qlbl">${label}</span>` : ''}</button>`);
    b.onclick = () => fn(b);
    if (opts.disabled) b.setAttribute('disabled', '');
    topbar.appendChild(b);
    return b;
  };

  qbtn('undo', 'undo', '', undo, { disabled: !past.length });
  qbtn('redo', 'redo', '', redo, { disabled: !future.length });
  topbar.appendChild(el('<div class="tb-sep"></div>'));
  qbtn('qsnap', 'magnet', 'Smart Snap', () => toggleSmartSnap(), { cls: settings.smartSnap ? 'snap-on' : '', dot: true });
  qbtn('qcol', 'collide', 'Collide', () => toggleCollisions(), { cls: settings.preventOverlap ? 'on' : '' });
  topbar.appendChild(el('<div class="tb-sep"></div>'));
  qbtn('settings', 'settings', '', () => openSettings('smart'));
  qbtn('panel', 'panel', '', () => { settings.panel = !settings.panel; saveSettings(); refreshUI(); }, { cls: settings.panel ? 'on' : '' });
  qbtn('help', 'help', '', openHelp, { tip: 'Controls & Shortcuts  (?)' });
  qbtn('export', 'export', 'Export', copyScript, { cls: 'pri' });
}

function renderRibbon() {
  ribbon.innerHTML = ''; RB = [];
  const ns = selNodes();
  const hasSel = ns.length > 0;
  const hasMulti = ns.length >= 2;
  const p = primary();

  const group = (title, items) => {
    const g = el(`<div class="rgrp"><div class="rgrp-btns"></div><div class="rgrp-lbl">${title}</div></div>`);
    const wrap = $('.rgrp-btns', g);
    items.forEach(it => {
      const b = el(`<button class="rb ${it.cls || ''}" data-id="${it.id}">${it.customIcon || icon(it.ic)}<span>${it.label}</span></button>`);
      if (it.disabled) b.setAttribute('disabled', '');
      b.onclick = e => it.fn(e, b);
      wrap.appendChild(b); RB.push(b);
    });
    ribbon.appendChild(g);
  };
  const sep = () => ribbon.appendChild(el('<div class="sep"></div>'));

  if (settings.tab === 'home') {
    group('Tools', [
      { id: 't-select', ic: 'select', label: 'Select', cls: tool === 'select' ? 'on' : '', fn: () => setTool('select') },
      { id: 't-move', ic: 'move', label: 'Move', cls: tool === 'move' ? 'on' : '', fn: () => setTool('move') },
      { id: 't-scale', ic: 'scale', label: 'Scale', cls: tool === 'scale' ? 'on' : '', fn: () => setTool('scale') },
      { id: 't-rotate', ic: 'rotate', label: 'Rotate', cls: tool === 'rotate' ? 'on' : '', fn: () => setTool('rotate') },
      { id: 'space', ic: 'space', label: settings.space === 'local' ? 'Local' : 'World', cls: settings.space === 'local' ? 'on' : '', fn: toggleSpace },
    ]);
    sep();
    group('Insert', [
      { id: 'part', ic: 'part', label: 'Part ▾', fn: (e, b) => openPartMenu(b) },
      {
        id: 'color', label: 'Color', disabled: !hasSel,
        customIcon: `<div class="cswatch" style="background:${p ? p.color : '#a3a2a5'}"></div>`,
        fn: (e, b) => openColorMenu(b),
      },
    ]);
    sep();
    group('Smart Connect', [
      { id: 't-connect', ic: 'connect', label: 'Connect', cls: tool === 'connect' ? 'snap-on' : '', fn: () => setTool(tool === 'connect' ? 'move' : 'connect') },
      { id: 'drop', ic: 'drop', label: 'Drop', disabled: !hasSel, fn: doDrop },
      { id: 'align', ic: 'align', label: 'Align ▾', disabled: !hasMulti, fn: (e, b) => openAlignMenu(b) },
      { id: 'mirror', ic: 'mirror', label: 'Mirror ▾', disabled: !hasSel, fn: (e, b) => openMirrorMenu(b) },
    ]);
    sep();
    group('Edit', [
      { id: 'dup', ic: 'dup', label: 'Duplicate', disabled: !hasSel, fn: () => duplicateSel() },
      ...(clipboard.length ? [{ id: 'paste', ic: 'paste', label: 'Paste', fn: pasteSel }] : []),
      { id: 'del', ic: 'del', label: 'Delete', disabled: !hasSel, fn: deleteSel },
      { id: 'lock', ic: p && p.locked ? 'lock' : 'unlock', label: p && p.locked ? 'Locked' : 'Lock', cls: p && p.locked ? 'warn-on' : '', disabled: !hasSel, fn: doLockToggle },
    ]);
  } else if (settings.tab === 'model') {
    group('Transform', [
      { id: 't-move', ic: 'move', label: 'Move', cls: tool === 'move' ? 'on' : '', fn: () => setTool('move') },
      { id: 't-scale', ic: 'scale', label: 'Scale', cls: tool === 'scale' ? 'on' : '', fn: () => setTool('scale') },
      { id: 't-rotate', ic: 'rotate', label: 'Rotate', cls: tool === 'rotate' ? 'on' : '', fn: () => setTool('rotate') },
      { id: 'space', ic: 'space', label: settings.space === 'local' ? 'Local' : 'World', cls: settings.space === 'local' ? 'on' : '', fn: toggleSpace },
    ]);
    sep();
    group('Smart Connect', [
      { id: 't-connect', ic: 'connect', label: 'Connect', cls: tool === 'connect' ? 'snap-on' : '', fn: () => setTool(tool === 'connect' ? 'move' : 'connect') },
      { id: 'msnap', ic: 'magnet', label: 'Smart Snap', cls: settings.smartSnap ? 'snap-on' : '', fn: toggleSmartSnap },
      { id: 'mcol', ic: 'collide', label: 'Collisions', cls: settings.preventOverlap ? 'on' : '', fn: toggleCollisions },
      { id: 'align', ic: 'align', label: 'Align ▾', disabled: !hasMulti, fn: (e, b) => openAlignMenu(b) },
      { id: 'drop', ic: 'drop', label: 'Drop', disabled: !hasSel, fn: doDrop },
      { id: 'mirror', ic: 'mirror', label: 'Mirror ▾', disabled: !hasSel, fn: (e, b) => openMirrorMenu(b) },
      { id: 'array', ic: 'array', label: 'Array', disabled: !hasSel, fn: openArrayModal },
    ]);
    sep();
    group('Solid Modeling', [
      { id: 'union', ic: 'union', label: 'Union', disabled: !hasMulti, fn: () => doUnion('union') },
      { id: 'intersect', ic: 'intersect', label: 'Intersect', disabled: !hasMulti, fn: () => doUnion('intersect') },
      { id: 'separate', ic: 'separate', label: 'Separate', disabled: !ns.some(n => n.type === 'union'), fn: doSeparate },
      { id: 'negate', ic: 'negate', label: 'Negate', cls: hasSel && ns.every(n => n.negated) ? 'on' : '', disabled: !hasSel, fn: doNegate },
    ]);
    sep();
    group('State', [
      { id: 'anchor', ic: 'anchor', label: 'Anchor', cls: hasSel && ns.every(n => n.anchored) ? 'on' : '', disabled: !hasSel, fn: doAnchorToggle },
      { id: 'lock', ic: p && p.locked ? 'lock' : 'unlock', label: 'Lock', cls: hasSel && ns.every(n => n.locked) ? 'warn-on' : '', disabled: !hasSel, fn: doLockToggle },
      { id: 'hide', ic: p && p.hidden ? 'eyeOff' : 'eye', label: 'Hide', cls: hasSel && ns.every(n => n.hidden) ? 'warn-on' : '', disabled: !hasSel, fn: doHideToggle },
    ]);
  } else if (settings.tab === 'view') {
    group('Camera', [
      { id: 'vfocus', ic: 'focus', label: 'Focus', fn: () => focusOn(selNodes()) },
      { id: 'viso', ic: 'view', label: 'ISO', fn: () => animateCameraTo({ th: 0.75, ph: 1.0 }) },
      { id: 'vtop', ic: 'Block', label: 'Top', fn: () => animateCameraTo({ ph: 0.04 }) },
      { id: 'vfront', ic: 'Block', label: 'Front', fn: () => animateCameraTo({ th: 0, ph: Math.PI / 2 }) },
      { id: 'vright', ic: 'Block', label: 'Right', fn: () => animateCameraTo({ th: Math.PI / 2, ph: Math.PI / 2 }) },
    ]);
    sep();
    group('Display', [
      { id: 'vgrid', ic: 'grid', label: 'Grid', cls: settings.grid ? 'on' : '', fn: () => { settings.grid = !settings.grid; saveSettings(); refreshUI(); } },
      { id: 'vstuds', ic: 'studs', label: 'Studs', cls: settings.studsFloor ? 'on' : '', fn: () => { settings.studsFloor = !settings.studsFloor; saveSettings(); refreshUI(); } },
      { id: 'vcube', ic: 'view', label: 'ViewCube', cls: settings.viewCube ? 'on' : '', fn: () => { settings.viewCube = !settings.viewCube; saveSettings(); refreshUI(); } },
      { id: 'vwire', ic: 'wire', label: 'Wireframe', cls: settings.wireframe ? 'on' : '', fn: () => { settings.wireframe = !settings.wireframe; saveSettings(); refreshSelectionVisuals(); refreshUI(); } },
      { id: 'vxray', ic: 'xray', label: 'X-Ray', cls: settings.xray ? 'on' : '', fn: () => { settings.xray = !settings.xray; saveSettings(); refreshSelectionVisuals(); refreshUI(); } },
    ]);
    sep();
    group('iPad Layout', [
      { id: 'vdock', ic: 'dock', label: 'Dock', cls: settings.showDock ? 'on' : '', fn: () => { settings.showDock = !settings.showDock; saveSettings(); refreshUI(); } },
      { id: 'vhand', ic: 'hand', label: settings.railSide === 'left' ? 'Left Rail' : 'Right Rail', fn: () => { settings.railSide = settings.railSide === 'left' ? 'right' : 'left'; saveSettings(); refreshUI(); toast(`Thumb rail moved to ${settings.railSide}`); } },
      { id: 'vset', ic: 'settings', label: 'All Settings', fn: () => openSettings('layout') },
    ]);
  }
}

/* ============================== POPOVERS & MENUS ============================== */
const PALETTE = [
  '#f2f3f3', '#cdcdcd', '#a3a2a5', '#635f62', '#2e2e2e', '#1b2a35',
  '#c4281c', '#ff5959', '#da8541', '#f5cd30', '#4b974b', '#287f47',
  '#0d69ac', '#75b5e5', '#6b327c', '#e8bac8', '#7c5c46', '#cdb27a',
];

function openPartMenu(anchor) {
  const w = el('<div><div class="pop-title">Insert Part</div></div>');
  Object.keys(SHAPES).forEach(s => {
    const b = el(`<button class="pi">${icon(s)}<span>${SHAPES[s].label}</span><small>${SHAPES[s].size.join(' × ')}</small></button>`);
    b.onclick = () => { closePop(); addPart(s); }; w.appendChild(b);
  });
  const opt = el(`<button class="pi hr">${icon('drop')}<span>Stack on selected</span><small>${settings.insertOnSelected ? 'ON' : 'OFF'}</small></button>`);
  opt.onclick = () => { settings.insertOnSelected = !settings.insertOnSelected; saveSettings(); closePop(); toast(settings.insertOnSelected ? 'New parts stack on selected part' : 'New parts insert at camera target'); };
  w.appendChild(opt);
  openPop(anchor, w);
}

function openColorMenu(anchor) {
  const p = primary(); if (!p) return;
  const w = el('<div style="padding:6px"><div class="pop-title" style="padding:2px 4px 8px">Color & Material</div></div>');
  const sw = el('<div class="sw"></div>');
  PALETTE.forEach(c => {
    const b = el(`<button style="background:${c}" aria-label="${c}"></button>`);
    if (p.color.toLowerCase() === c) b.classList.add('on');
    b.onclick = () => { selNodes().forEach(n => { n.color = c; }); commit(); closePop(); };
    sw.appendChild(b);
  });
  const ci = el('<input type="color">'); ci.value = p.color;
  ci.oninput = () => { selNodes().forEach(n => { n.color = ci.value; }); syncScene(); };
  ci.onchange = () => commit();
  sw.appendChild(ci);
  w.appendChild(sw);
  const ms = el('<select class="txt" style="margin:4px 0 0"></select>');
  Object.keys(MATERIALS).forEach(m => ms.appendChild(el(`<option ${m === p.material ? 'selected' : ''}>${m}</option>`)));
  ms.onchange = () => { selNodes().forEach(n => { n.material = ms.value; }); commit(); };
  w.appendChild(ms);
  openPop(anchor, w);
}

function openAlignMenu(anchor) {
  const ns = selNodes().filter(n => !n.locked);
  if (ns.length < 2) return toast('Select 2 or more parts to align');
  const w = el('<div></div>');
  w.appendChild(el('<div class="pop-title">Align to Primary (Light Blue)</div>'));
  const g1 = el('<div class="align-grid"></div>');
  [[0, 'min', 'Min X'], [0, 'center', 'Mid X'], [0, 'max', 'Max X'],
   [1, 'min', 'Min Y'], [1, 'center', 'Mid Y'], [1, 'max', 'Max Y'],
   [2, 'min', 'Min Z'], [2, 'center', 'Mid Z'], [2, 'max', 'Max Z']].forEach(([ax, m, lbl]) => {
    const b = el(`<button class="ag-btn ${'xyz'[ax]}">${lbl}</button>`);
    b.onclick = () => { if (alignNodes(ns, ax, m)) { commit(); toast(`Aligned ${lbl}`); } closePop(); };
    g1.appendChild(b);
  });
  w.appendChild(g1);

  w.appendChild(el('<div class="pop-title">Flush Stack (Zero Gap)</div>'));
  const g2 = el('<div class="align-grid"></div>');
  [[0, 1, 'Stack +X'], [1, 1, 'Stack +Y'], [2, 1, 'Stack +Z'],
   [0, -1, 'Stack −X'], [1, -1, 'Stack −Y'], [2, -1, 'Stack −Z']].forEach(([ax, dir, lbl]) => {
    const b = el(`<button class="ag-btn ${'xyz'[ax]}">${lbl}</button>`);
    b.onclick = () => { if (stackNodes(ns, ax, dir, 0)) { commit(); toast(`Stacked flush ${lbl.slice(6)}`); } closePop(); };
    g2.appendChild(b);
  });
  w.appendChild(g2);

  if (ns.length >= 3) {
    w.appendChild(el('<div class="pop-title">Distribute Evenly</div>'));
    const g3 = el('<div class="align-grid"></div>');
    [[0, 'Dist X'], [1, 'Dist Y'], [2, 'Dist Z']].forEach(([ax, lbl]) => {
      const b = el(`<button class="ag-btn ${'xyz'[ax]}">${lbl}</button>`);
      b.onclick = () => { if (distributeNodes(ns, ax)) { commit(); toast(`Distributed along ${AXN[ax]}`); } closePop(); };
      g3.appendChild(b);
    });
    w.appendChild(g3);
  }
  openPop(anchor, w);
}

function openMirrorMenu(anchor) {
  const ns = selNodes().filter(n => !n.locked);
  if (!ns.length) return toast('Select unlocked part(s) first');
  const w = el('<div></div>');
  w.appendChild(el('<div class="pop-title">Duplicate & Mirror (Symmetry)</div>'));
  const g1 = el('<div class="align-grid"></div>');
  [[0, 'Mirror X'], [1, 'Mirror Y'], [2, 'Mirror Z']].forEach(([ax, lbl]) => {
    const b = el(`<button class="ag-btn ${'xyz'[ax]}">${lbl}</button>`);
    b.onclick = () => {
      const copies = mirrorNodes(ns, ax, true);
      if (copies.length) { doc.nodes.push(...copies); sel = copies.map(c => c.id); commit(); toast(`Mirrored copy across ${AXN[ax]}`); }
      closePop();
    };
    g1.appendChild(b);
  });
  w.appendChild(g1);

  w.appendChild(el('<div class="pop-title">Flip In Place</div>'));
  const g2 = el('<div class="align-grid"></div>');
  [[0, 'Flip X'], [1, 'Flip Y'], [2, 'Flip Z']].forEach(([ax, lbl]) => {
    const b = el(`<button class="ag-btn ${'xyz'[ax]}">${lbl}</button>`);
    b.onclick = () => { mirrorNodes(ns, ax, false); commit(); toast(`Flipped across ${AXN[ax]}`); closePop(); };
    g2.appendChild(b);
  });
  w.appendChild(g2);
  openPop(anchor, w);
}

function openQuickContextMenu(x, y) {
  const ns = selNodes();
  const w = el('<div></div>');
  if (!ns.length) {
    w.appendChild(el('<div class="pop-title">Quick Insert</div>'));
    Object.keys(SHAPES).forEach(s => {
      const b = el(`<button class="pi">${icon(s)}<span>Add ${SHAPES[s].label}</span></button>`);
      b.onclick = () => { closePop(); addPart(s); }; w.appendChild(b);
    });
    if (clipboard.length) {
      const pb = el(`<button class="pi">${icon('paste')}<span>Paste at View Center</span></button>`);
      pb.onclick = () => { closePop(); pasteSel(); }; w.appendChild(pb);
    }
    const f = el(`<button class="pi hr">${icon('focus')}<span>Frame All Parts</span></button>`);
    f.onclick = () => { closePop(); focusOn([]); }; w.appendChild(f);
  } else {
    const p = ns[0];
    w.appendChild(el(`<div class="pop-title">${ns.length > 1 ? ns.length + ' Parts Selected' : esc(p.name || p.shape)}</div>`));
    const items = [
      ['connect', 'Connect Face-to-Face…', () => setTool('connect')],
      ['drop', 'Drop Flush to Surface', doDrop],
      ['dup', 'Duplicate Flush (+X)', () => duplicateSel('flush')],
      ['dup', 'Duplicate In Place', () => duplicateSel('inplace')],
      ['dup', 'Copy to Clipboard', () => copySel()],
      ...(clipboard.length ? [['paste', 'Paste at View Center', pasteSel]] : []),
      ...(ns.length >= 2 ? [['align', 'Align / Stack…', () => openAlignMenu({ x, y })]] : []),
      ['mirror', 'Mirror / Symmetry…', () => openMirrorMenu({ x, y })],
      ['array', 'Smart Array…', openArrayModal],
      ['focus', 'Focus Camera', () => focusOn(ns)],
      ['negate', p.negated ? 'Remove Negate' : 'Negate (Cutter)', doNegate],
      [p.locked ? 'unlock' : 'lock', p.locked ? 'Unlock' : 'Lock Part', doLockToggle],
      ['del', 'Delete', deleteSel, 'danger hr'],
    ];
    items.forEach(([ic, lbl, fn, cls = '']) => {
      const b = el(`<button class="pi ${cls}">${icon(ic)}<span>${lbl}</span></button>`);
      b.onclick = () => { closePop(); fn(); };
      w.appendChild(b);
    });
  }
  openPop({ x, y }, w);
}

function openFileMenu(anchor) {
  const w = el(`<div><div class="pname"><input class="txt" id="pname" style="margin:0" maxlength="40" placeholder="Model name"></div></div>`);
  const inp = $('#pname', w); inp.value = doc.name;
  inp.addEventListener('change', () => { doc.name = inp.value.trim() || 'Model'; commit(); });
  const items = [
    ['file', 'New project', () => { doc = { name: 'Model', nodes: [] }; sel = []; commit(); focusOn([]); toast('New project (Undo brings the previous one back)'); }],
    ['file', 'Open project file…', () => $('#openfile').click()],
    ['export', 'Save project file', saveFile],
    ['export', 'Copy Roblox script', copyScript],
    ['file', 'View Roblox script', viewScript],
  ];
  items.forEach(([ic, t, fn], i) => {
    const b = el(`<button class="pi ${i === 2 ? 'hr' : ''}">${icon(ic)}<span>${t}</span></button>`);
    b.onclick = () => { closePop(); fn(); }; w.appendChild(b);
  });
  openPop(anchor, w);
}

/* ============================== HELP & SHORTCUTS ============================== */
function openHelp() {
  const w = el('<div class="help"></div>');
  const sec = t => w.appendChild(el(`<div class="hsec">${t}</div>`));
  const row = (l, d) => w.appendChild(el(`<div class="hrow"><span class="hk">${l}</span><span class="hd">${d}</span></div>`));
  sec('Touch — iPad');
  row('One finger · empty space', 'Orbit camera');
  row('Two fingers', 'Pan &amp; pinch-zoom');
  row('Two-finger quick tap', 'Undo');
  row('Three-finger quick tap', 'Redo');
  row('Double-tap a part', 'Smooth camera focus');
  row('Long-press a part', 'Quick context menu');
  sec('Mouse');
  row('Left-drag empty space <small>(Select tool)</small>', 'Marquee box-select');
  row('Right-drag / Middle-drag', 'Orbit / Pan · Alt-drag also pans');
  row('Wheel · Shift+Wheel', 'Zoom · Pan');
  sec('Keyboard');
  row('<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><kbd>4</kbd><kbd>5</kbd> or <kbd>Q</kbd><kbd>W</kbd><kbd>E</kbd><kbd>R</kbd><kbd>C</kbd>', 'Select · Move · Scale · Rotate · Connect');
  row('<kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd>', 'Nudge at view center — hold <kbd>Shift</kbd> for Fine precision');
  row('<kbd>Ctrl/⌘</kbd>+<kbd>Z</kbd> · <kbd>Ctrl/⌘</kbd>+<kbd>Y</kbd>', 'Undo · Redo');
  row('<kbd>Ctrl/⌘</kbd>+<kbd>C</kbd> <kbd>X</kbd> <kbd>V</kbd>', 'Copy · Cut · Paste at view center');
  row('<kbd>Ctrl/⌘</kbd>+<kbd>D</kbd> · <kbd>Ctrl/⌘</kbd>+<kbd>A</kbd>', 'Duplicate · Select all');
  row('<kbd>Ctrl/⌘</kbd>+<kbd>U</kbd>', 'Union selected parts');
  row('<kbd>G</kbd> · <kbd>S</kbd> · <kbd>L</kbd> · <kbd>F</kbd>', 'Drop to surface · Smart Snap · Local/World · Focus');
  row('<kbd>Esc</kbd>', 'Cancel Connect · Deselect · Close dialogs');
  row('<kbd>?</kbd>', 'Open this help sheet');
  sec('Good to know');
  row('Gizmo handles', 'Hover to pop them, grab to drag. Handles pulse softly whenever Smart Snap engages.');
  row('Sym / Prop', 'Symmetric &amp; Proportional scale toggles live in the dock under the Scale tool.');
  row('ViewCube', 'Tap a face to snap the camera, drag the cube to orbit, ISO to reset.');
  row('Explorer', 'Double-click a part name to rename it inline.');
  openModal('Controls & Shortcuts', w);
}

/* ============================== SMART ARRAY MODAL ============================== */
function openArrayModal() {
  const ns = selNodes(); if (!ns.length) return toast('Select part(s) first');
  const box = selectionWorldBox(ns);
  const sz = box.getSize(new THREE.Vector3());
  let arrayType = 'linear';
  let count = 4, ox = Math.round(sz.x * 1000) / 1000, oy = 0, oz = 0, radius = Math.max(3, Math.round(sz.x * 1.5)), radAxis = 1;

  const w = el('<div></div>');
  function paint() {
    w.innerHTML = '';
    const seg = el(`<div class="seg"><button class="${arrayType === 'linear' ? 'on' : ''}">Linear Array</button><button class="${arrayType === 'radial' ? 'on' : ''}">Radial Ring</button></div>`);
    seg.children[0].onclick = () => { arrayType = 'linear'; paint(); };
    seg.children[1].onclick = () => { arrayType = 'radial'; paint(); };
    w.appendChild(seg);

    if (arrayType === 'linear') {
      w.appendChild(el(`<div class="setrow"><label><span>Extra copies</span><b>${count}</b></label><input id="ac" type="range" min="1" max="24" step="1" value="${count}"></div>`));
      $('#ac', w).oninput = e => { count = +e.target.value; $('.setrow b', w).textContent = count; };

      const presetRow = el(`<div class="setrow"><label><span>Quick flush offset (touches zero-gap!)</span></label><div class="tg">
        <button class="tgl" id="fx">Flush +X (${fmt(sz.x)})</button>
        <button class="tgl" id="fy">Flush +Y (${fmt(sz.y)})</button>
        <button class="tgl" id="fz">Flush +Z (${fmt(sz.z)})</button>
      </div></div>`);
      $('#fx', presetRow).onclick = () => { ox = sz.x; oy = 0; oz = 0; paint(); };
      $('#fy', presetRow).onclick = () => { ox = 0; oy = sz.y; oz = 0; paint(); };
      $('#fz', presetRow).onclick = () => { ox = 0; oy = 0; oz = sz.z; paint(); };
      w.appendChild(presetRow);

      const offRow = el(`<div class="setrow"><label><span>Step Offset (X / Y / Z studs)</span></label>
        <div class="fr">
          <div class="fld"><div class="lb x">X</div><input id="ox" type="text" value="${fmt(ox)}"></div>
          <div class="fld"><div class="lb y">Y</div><input id="oy" type="text" value="${fmt(oy)}"></div>
          <div class="fld"><div class="lb z">Z</div><input id="oz" type="text" value="${fmt(oz)}"></div>
        </div></div>`);
      $('#ox', offRow).onchange = e => { const v = parseFloat(e.target.value); if (isFinite(v)) ox = v; };
      $('#oy', offRow).onchange = e => { const v = parseFloat(e.target.value); if (isFinite(v)) oy = v; };
      $('#oz', offRow).onchange = e => { const v = parseFloat(e.target.value); if (isFinite(v)) oz = v; };
      w.appendChild(offRow);
    } else {
      w.appendChild(el(`<div class="setrow"><label><span>Total items in ring</span><b id="rcb">${count + 1}</b></label><input id="rc" type="range" min="3" max="24" step="1" value="${count + 1}"></div>`));
      $('#rc', w).oninput = e => { count = +e.target.value - 1; $('#rcb', w).textContent = count + 1; };
      w.appendChild(el(`<div class="setrow"><label><span>Ring radius (studs)</span><b id="rrb">${fmt(radius)}</b></label><input id="rr" type="range" min="0" max="25" step="0.5" value="${radius}"></div>`));
      $('#rr', w).oninput = e => { radius = +e.target.value; $('#rrb', w).textContent = fmt(radius); };
      const axRow = el('<div class="setrow"><label><span>Axis</span></label><div class="seg"><button>X</button><button>Y</button><button>Z</button></div></div>');
      [0, 1, 2].forEach(a => {
        const b = axRow.querySelectorAll('button')[a];
        if (radAxis === a) b.classList.add('on');
        b.onclick = () => { radAxis = a; paint(); };
      });
      w.appendChild(axRow);
    }

    const btns = el('<div class="btns"><button class="btn pri" id="go">Create Array</button><button class="btn" id="cn">Cancel</button></div>');
    $('#cn', btns).onclick = closeModal;
    $('#go', btns).onclick = () => {
      const created = arrayType === 'linear'
        ? buildLinearArray(ns, count, [ox, oy, oz])
        : buildRadialArray(ns, count + 1, radius, radAxis);
      if (created.length) {
        doc.nodes.push(...created);
        sel = [...ns.map(n => n.id), ...created.map(c => c.id)];
        commit();
        toast(`Created ${created.length} arrayed part(s)`);
      }
      closeModal();
    };
    w.appendChild(btns);
  }
  paint();
  openModal('Smart Array Duplicate', w);
}

/* ============================== FILE I/O & EXPORT ============================== */
const fileInput = el('<input type="file" id="openfile" accept=".json,application/json,.studioparts" hidden>');
document.body.appendChild(fileInput);
fileInput.addEventListener('change', async () => {
  const f = fileInput.files[0]; fileInput.value = ''; if (!f) return;
  try {
    const d = parseProject(await f.text());
    doc = d; sel = []; commit(); focusOn([], false); toast(`Opened "${d.name}"`);
  } catch (err) { toast('Could not open that file: ' + err.message); }
});
function saveFile() {
  const name = (doc.name || 'Model').replace(/[^\w\- ]+/g, '').trim() || 'Model';
  const blob = new Blob([serialize(doc)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name + '.studioparts.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Project file saved');
}
async function copyScript() {
  const topCount = doc.nodes.filter(n => !n.negated).length;
  if (!topCount) return toast('Nothing to export yet');
  const text = buildScript(doc);
  try { await navigator.clipboard.writeText(text); toast('Roblox script copied — paste into Studio Command Bar'); return; } catch { /* fall through */ }
  const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
  ta.remove();
  if (ok) toast('Roblox script copied — paste into Studio Command Bar'); else viewScript();
}
function viewScript() {
  const text = buildScript(doc);
  const w = el(`<div><textarea readonly spellcheck="false"></textarea><div class="btns"><button class="btn pri" id="cp">Copy script</button><button class="btn" id="sa">Select all</button></div>
  <p class="note">In Roblox Studio open View &gt; Command Bar, paste, and press Enter.</p></div>`);
  const ta = $('textarea', w); ta.value = text;
  $('#cp', w).onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); document.execCommand('copy'); toast('Copied'); } };
  $('#sa', w).onclick = () => { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); };
  openModal('Roblox Command Bar Script', w);
}

/* ============================== TABBED SETTINGS MODAL ============================== */
function openSettings(tab = settingsTab) {
  settingsTab = tab;
  const tabBar = el('<div class="mtabs"></div>');
  const body = el('<div></div>');

  const TABS = [
    ['smart', 'Smart Connect'],
    ['ipad', 'iPad & Controls'],
    ['snap', 'Grid & Snap'],
    ['layout', 'Layout & View'],
  ];

  const toggleRow = (parent, title, desc, key, opts = {}) => {
    const r = el(`<div class="swrow"><div class="swmeta"><div class="swtitle">${title}</div>${desc ? `<div class="swdesc">${desc}</div>` : ''}</div><button class="ios-sw ${opts.snap ? 'snap' : ''} ${settings[key] ? 'on' : ''}" role="switch" aria-checked="${!!settings[key]}"></button></div>`);
    const sw = $('.ios-sw', r);
    sw.onclick = () => {
      settings[key] = !settings[key];
      sw.classList.toggle('on', settings[key]);
      sw.setAttribute('aria-checked', String(settings[key]));
      saveSettings(); refreshUI(); invalidate();
    };
    parent.appendChild(r);
  };

  const sliderRow = (parent, label, key, min, max, step, show = v => fmt(v), desc = '') => {
    const r = el(`<div class="setrow"><label><span>${label}</span><b>${show(settings[key])}</b></label><input type="range" min="${min}" max="${max}" step="${step}" value="${settings[key]}">${desc ? `<div class="desc">${desc}</div>` : ''}</div>`);
    const i = $('input', r), b = $('b', r);
    i.oninput = () => { settings[key] = +i.value; b.textContent = show(settings[key]); saveSettings(); scheduleDock(); invalidate(); };
    parent.appendChild(r);
  };

  const segRow = (parent, label, key, choices, desc = '') => {
    const r = el(`<div class="setrow"><label><span>${label}</span></label><div class="seg"></div>${desc ? `<div class="desc">${desc}</div>` : ''}</div>`);
    const seg = $('.seg', r);
    choices.forEach(([val, lbl]) => {
      const b = el(`<button class="${settings[key] === val ? 'on' : ''}">${lbl}</button>`);
      b.onclick = () => {
        settings[key] = val; saveSettings();
        seg.querySelectorAll('button').forEach((x, idx) => x.classList.toggle('on', choices[idx][0] === val));
        refreshUI(); invalidate();
      };
      seg.appendChild(b);
    });
    parent.appendChild(r);
  };

  const stepInput = (parent, label, key, unit) => {
    const r = el(`<div class="setrow"><label><span>${label}</span><b>${unit}</b></label><div class="fr"><div class="fld"><input type="text" inputmode="decimal" value="${fmt(settings[key])}"></div></div><div class="desc">Set to 0 for smooth free movement without grid snapping</div></div>`);
    const i = $('input', r);
    i.onchange = () => { const v = parseFloat(i.value.replace(',', '.')); if (isFinite(v) && v >= 0) settings[key] = v; i.value = fmt(settings[key]); saveSettings(); renderDock(); };
    parent.appendChild(r);
  };

  function paintTab() {
    tabBar.innerHTML = '';
    TABS.forEach(([id, lbl]) => {
      const b = el(`<button class="mtab ${settingsTab === id ? 'on' : ''}">${lbl}</button>`);
      b.onclick = () => { settingsTab = id; paintTab(); };
      tabBar.appendChild(b);
    });
    body.innerHTML = '';

    if (settingsTab === 'smart') {
      toggleRow(body, 'Smart Snap (Master)', 'Magnetically snaps faces, edges, and centers to nearby parts during Move & Scale.', 'smartSnap', { snap: true });
      toggleRow(body, 'Face-to-Face Flush Snap', 'Snaps pieces cleanly flush against neighboring faces with zero gap and zero overlap.', 'snapFaceFlush', { snap: true });
      toggleRow(body, 'Edge & Center Alignment Guides', 'Aligns top, bottom, side edges, and centers with nearby parts.', 'snapEdgeAlign', { snap: true });
      toggleRow(body, 'Scale-to-Flush Snap', 'Pulling a Scale face stops cleanly flush against adjacent parts or matches their height/width.', 'snapScaleFlush', { snap: true });
      toggleRow(body, 'Snap to Floor (Y = 0)', 'Magnetically lands parts flush on the ground plane.', 'snapFloor', { snap: true });
      toggleRow(body, 'Prevent Overlap (Collisions)', 'Stops solid parts from clipping into each other. Negated cutter parts always pass through freely.', 'preventOverlap');
      sliderRow(body, 'Magnetic Snap Radius', 'snapRadius', 0.1, 1.4, 0.02, v => v.toFixed(2) + ' studs', 'How close a face needs to get before Smart Snap locks on. Dragging past breaks free cleanly.');
      toggleRow(body, 'Connect Tool: Match Face Rotation', 'When using 2-tap Connect, rotates the moved part to sit flat on sloped/angled faces (with clean 90° alignment).', 'connectMatchRotation', { snap: true });
      segRow(body, 'Connect Tool: Lateral Placement', 'connectAlign', [['center', 'Face Center'], ['keep', 'Keep Position'], ['hit', 'Tapped Point']], 'Where the moved part sits sideways along the target face when connected.');
      toggleRow(body, 'Show 3D Snap Visual Guides', 'Highlight flush contact planes and alignment guide lines in the viewport.', 'showSnapGuides', { snap: true });
      toggleRow(body, 'Smart Insert on Selected Part', 'Newly inserted parts stack cleanly flush on top of your selected part.', 'insertOnSelected', { snap: true });
    } else if (settingsTab === 'ipad') {
      segRow(body, 'Gizmo Handle Style', 'gizmoStyle', [['studio', 'Studio Bidirectional (6-Way)'], ['compact', 'Compact (3-Way)']], 'Studio style places Move arrows on all 6 sides outside the part — no orbiting behind parts on iPad.');
      sliderRow(body, 'Gizmo Handle Size', 'handle', 0.7, 1.9, 0.05, v => v.toFixed(2) + '×');
      segRow(body, 'Touch Target Hit Padding', 'touchPad', [[1.0, 'Normal'], [1.3, 'Large (iPad)'], [1.75, 'Extra Large']], 'Expands invisible touch area around arrows, rings, and scale spheres for effortless grabbing.');
      segRow(body, 'Thumb Rail Side (Handedness)', 'railSide', [['left', 'Left Thumb'], ['right', 'Right Thumb']], 'Places floating quick toggles under your preferred thumb and moves the ViewCube to the opposite corner.');
      sliderRow(body, 'Drag Sensitivity', 'sens', 0.15, 2.0, 0.05, v => v.toFixed(2) + '×');
      sliderRow(body, 'Fine Mode Sensitivity', 'fine', 0.02, 0.5, 0.01, v => v.toFixed(2) + '×');
      toggleRow(body, 'Two-Finger Tap Undo / Three-Finger Redo', 'Classic iPad creative app shortcut directly on the viewport.', 'gesturesUndo');
      toggleRow(body, 'Long-Press Quick Context Menu', 'Hold a part briefly to pop up Connect, Drop, Mirror, Duplicate, and Lock actions right under your finger.', 'longPressMenu');
      toggleRow(body, 'Double-Tap Part to Focus Camera', 'Smoothly frames the tapped part.', 'doubleTapFocus');
      sliderRow(body, 'Orbit Speed', 'orbit', 0.3, 2.4, 0.05, v => v.toFixed(2) + '×');
      sliderRow(body, 'Pan Speed', 'pan', 0.3, 2.4, 0.05, v => v.toFixed(2) + '×');
      sliderRow(body, 'Zoom Speed', 'zoom', 0.4, 2.2, 0.05, v => v.toFixed(2) + '×');
      toggleRow(body, 'Invert Vertical Orbit', 'Flips up/down camera orbit direction.', 'invertOrbitY');
    } else if (settingsTab === 'snap') {
      stepInput(body, 'Move Grid Increment', 'moveStep', 'studs');
      stepInput(body, 'Rotate Increment', 'rotStep', 'degrees');
      stepInput(body, 'Scale Increment', 'scaleStep', 'studs');
      segRow(body, 'Default Transform Axes', 'space', [['local', 'Local Axes'], ['world', 'World Axes']]);
      segRow(body, 'Duplicate Behavior', 'dupMode', [['flush', 'Flush (+X)'], ['offset', 'Grid Offset'], ['inplace', 'In Place']], 'Flush (+X) places duplicate pieces touching side-by-side with zero gap.');
    } else if (settingsTab === 'layout') {
      segRow(body, 'Touch Button Density', 'density', [['compact', 'Compact'], ['comfortable', 'Comfortable iPad'], ['large', 'Large Touch']]);
      toggleRow(body, 'Show 3D ViewCube', 'Interactive Roblox Studio camera cube in the viewport corner.', 'viewCube');
      toggleRow(body, 'Show Bottom Transform Dock', 'Quick snap chips, Symmetric/Proportional scale, and thumb nudge pad.', 'showDock');
      toggleRow(body, 'Show Studs Baseplate', 'Subtle Roblox-inspired stud floor texture at Y = 0.', 'studsFloor');
      toggleRow(body, 'Show Coordinate Grid', 'Stud grid lines and X/Z world axes.', 'grid');
      const rs = el('<div class="btns"><button class="btn">Reset All Settings to Defaults</button></div>');
      $('button', rs).onclick = () => {
        settings = { ...DEF }; saveSettings(); closeModal(); refreshUI(); invalidate(); toast('All settings reset to defaults');
      };
      body.appendChild(rs);
    }
  }

  paintTab();
  openModal('Studio Settings', body, tabBar);
}

/* ============================== TRANSFORM & CONNECT DOCK ============================== */
const dock = $('#dock');
const PRESETS = {
  move: [0, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8],
  rotate: [0, 1, 5, 15, 22.5, 30, 45, 90],
  scale: [0, 0.05, 0.1, 0.25, 0.5, 1, 2, 4],
};
const KEYS = { move: 'moveStep', rotate: 'rotStep', scale: 'scaleStep' };

let lastDockSig = null;
let dockRaf = 0;
function scheduleDock() { if (!dockRaf) dockRaf = requestAnimationFrame(() => { dockRaf = 0; renderDock(); }); }
function renderDock() {
  // Skip the DOM rebuild entirely when nothing the dock shows has changed
  const sig = [tool, settings.showDock, settings.dock, KEYS[tool] ? settings[KEYS[tool]] : '', settings.space,
    symScale, propScale, connectSource ? connectSource.nodeId : '', settings.connectMatchRotation, settings.connectAlign].join('|');
  if (sig === lastDockSig) return;
  lastDockSig = sig;
  if (tool === 'connect') {
    dock.hidden = false;
    dock.classList.remove('min');
    dock.classList.add('connect-mode');
    const step2 = !!connectSource;
    const srcNode = step2 ? byId(connectSource.nodeId) : null;
    dock.innerHTML = `
      <div class="dh">
        <span class="title" style="color:var(--snap)">Smart Connect</span>
        <span class="meta">2-Tap Face-to-Face Join</span>
        <button class="dmini" id="conn-done">Done</button>
      </div>
      <div class="conn-body">
        <div class="conn-step">
          <span class="pill ${step2 ? 's2' : ''}">${step2 ? 'STEP 2' : 'STEP 1'}</span>
          <span>${step2 ? `Source: <b>${esc(srcNode ? (srcNode.name || srcNode.shape) : '')}</b> — now tap destination face` : 'Tap any face on the part you want to move'}</span>
        </div>
        <div class="conn-opts">
          <button class="dmini ${settings.connectMatchRotation ? 'snap-on' : ''}" id="crot">Match Rotation: ${settings.connectMatchRotation ? 'ON' : 'OFF'}</button>
          <button class="dmini on" id="caln">Align: ${settings.connectAlign === 'center' ? 'Face Center' : settings.connectAlign === 'keep' ? 'Keep Pos' : 'Tap Point'}</button>
          ${step2 ? '<button class="dmini" id="cclr">Repick Source</button>' : ''}
        </div>
      </div>`;
    $('#conn-done', dock).onclick = () => setTool('move');
    $('#crot', dock).onclick = () => { settings.connectMatchRotation = !settings.connectMatchRotation; saveSettings(); renderDock(); };
    $('#caln', dock).onclick = () => {
      const order = ['center', 'keep', 'hit'];
      settings.connectAlign = order[(order.indexOf(settings.connectAlign) + 1) % order.length];
      saveSettings(); renderDock();
    };
    const clr = $('#cclr', dock);
    if (clr) clr.onclick = () => { connectSource = null; snapVis.clearConnect(); renderDock(); invalidate(); };
    return;
  }

  dock.classList.remove('connect-mode');
  if (tool === 'select' || !settings.showDock) { dock.hidden = true; return; }
  dock.hidden = false; dock.classList.toggle('min', !settings.dock);
  const key = KEYS[tool], unit = tool === 'rotate' ? '°' : ' studs';

  dock.innerHTML = `
    <div class="dh">
      <span class="title">${tool}</span>
      <span class="meta">step ${settings[key] ? fmt(settings[key]) + unit : 'free'}</span>
      ${tool !== 'scale' ? `<button class="dmini ${settings.space === 'local' ? 'on' : ''}" id="dspace">${settings.space === 'local' ? 'Local' : 'World'}</button>` : ''}
      ${tool === 'scale' ? `<button class="dmini ${symScale ? 'on' : ''}" id="dsym" title="Scale symmetrically from center">Sym</button><button class="dmini ${propScale ? 'on' : ''}" id="dprop" title="Keep aspect ratio">Prop</button>` : ''}
      ${tool === 'move' ? `<button class="dmini ${settings.smartSnap ? 'snap-on' : ''}" id="dsnap">${settings.smartSnap ? '⚡ Snap' : 'Snap Off'}</button>` : ''}
      <button class="dtog" id="dtog" aria-label="Collapse">${settings.dock ? '▾' : '▴'}</button>
    </div>
    <div class="chips"></div>
    <div class="nudge"></div>`;

  $('#dtog', dock).onclick = () => { settings.dock = !settings.dock; saveSettings(); renderDock(); };
  if ($('#dspace', dock)) $('#dspace', dock).onclick = toggleSpace;
  if ($('#dsnap', dock)) $('#dsnap', dock).onclick = toggleSmartSnap;
  if ($('#dsym', dock)) $('#dsym', dock).onclick = () => { symScale = !symScale; renderDock(); toast(symScale ? 'Symmetric scaling ON (scales both sides)' : 'Symmetric scaling OFF'); };
  if ($('#dprop', dock)) $('#dprop', dock).onclick = () => { propScale = !propScale; renderDock(); toast(propScale ? 'Proportional scaling ON' : 'Proportional scaling OFF'); };

  const chips = $('.chips', dock);
  PRESETS[tool].forEach(v => {
    const c = el(`<button class="chip ${settings[key] === v ? 'on' : ''}">${v === 0 ? 'Free' : fmt(v)}</button>`);
    c.onclick = () => {
      settings[key] = v; saveSettings(); renderDock();
      // Pop the freshly-built active chip so the change feels tactile (query the live dock,
      // the captured `chips` node was replaced by the re-render)
      const nc = dock.querySelector('.chips .chip.on');
      if (nc) { nc.classList.remove('pinged'); void nc.offsetWidth; nc.classList.add('pinged'); }
    };
    chips.appendChild(c);
  });
  const ci = el('<input type="text" inputmode="decimal" placeholder="custom">');
  ci.value = PRESETS[tool].includes(settings[key]) ? '' : fmt(settings[key]);
  ci.onchange = () => { const v = parseFloat(ci.value.replace(',', '.')); if (isFinite(v) && v >= 0) { settings[key] = v; saveSettings(); } renderDock(); };
  chips.appendChild(ci);

  const nu = $('.nudge', dock);
  [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]].forEach(([a, d]) => {
    const b = el(`<button class="nb ${'xyz'[a]}">${AXN[a]}${d > 0 ? '+' : '−'}</button>`);
    let t1 = 0, t2 = 0, did = false;
    const stop = () => { clearTimeout(t1); clearInterval(t2); if (did) { did = false; commit(); } };
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); b.setPointerCapture(e.pointerId);
      nudge(a, d); did = true;
      t1 = setTimeout(() => { t2 = setInterval(() => nudge(a, d), 85); }, 360);
    });
    b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop);
    nu.appendChild(b);
  });
}

/* ============================== THUMB RAIL ============================== */
const rail = $('#rail');
function buildRail() {
  rail.innerHTML = '';
  const mk = (id, ic, lbl, fn) => {
    const b = el(`<button class="rbtn" data-id="${id}" aria-label="${lbl}">${icon(ic)}<small>${lbl}</small></button>`);
    b.addEventListener('click', e => fn(e, b));
    rail.appendChild(b); return b;
  };
  mk('multi', 'multi', 'Multi', () => { multi = !multi; refreshUI(); toast(multi ? 'Multi-select ON: tap parts to add/remove' : 'Multi-select OFF'); });
  mk('fine', 'fine', 'Fine', () => { fineOn = !fineOn; refreshUI(); toast(fineOn ? `Fine precision ON (${settings.fine}× speed)` : 'Fine precision OFF'); });
  mk('snap', 'magnet', 'Snap', toggleSmartSnap);
  mk('connect', 'connect', 'Join', () => setTool(tool === 'connect' ? 'move' : 'connect'));
  mk('focus', 'focus', 'Focus', () => focusOn(selNodes()));
  mk('quick', 'more', 'Actions', (e, b) => {
    const r = b.getBoundingClientRect();
    openQuickContextMenu(settings.railSide === 'left' ? r.right + 120 : r.left - 120, r.top + 20);
  });
}

/* ============================== SIDE PANEL (STUDIO EXPLORER + PROPERTIES) ============================== */
function renderSideTabs() {
  const st = $('#side-tabs');
  st.innerHTML = '';
  [['split', 'Split'], ['explorer', `Explorer (${doc.nodes.length})`], ['props', 'Properties']].forEach(([m, lbl]) => {
    const b = el(`<button class="${settings.sideMode === m ? 'on' : ''}">${lbl}</button>`);
    b.onclick = () => { settings.sideMode = m; saveSettings(); applySideMode(); renderSideTabs(); };
    st.appendChild(b);
  });
  applySideMode();
}
function applySideMode() {
  const side = $('#side');
  side.classList.remove('mode-explorer', 'mode-props');
  if (settings.sideMode === 'explorer') side.classList.add('mode-explorer');
  else if (settings.sideMode === 'props') side.classList.add('mode-props');
}

let exShellKey = '';
function renderExplorer() {
  // Only rebuild the shell (header + search box) when its shape actually changes —
  // this keeps focus and scroll position stable while the filter is being typed into.
  const sk = (doc.nodes.length >= 4 || explorerFilter ? 'S' : 'P') + doc.nodes.length;
  if (sk !== exShellKey || !$('#list')) {
    exShellKey = sk;
    const ex = $('#explorer');
    ex.innerHTML = `<div class="ph"><span>Explorer · ${doc.nodes.length}</span><div class="ph-acts"><button id="selall">Select All</button></div></div>`;
    $('#selall', ex).onclick = () => setSel(doc.nodes.filter(n => !n.hidden).map(n => n.id));
    if (doc.nodes.length >= 4 || explorerFilter) {
      const sr = el('<div class="ex-search"><input type="text" placeholder="Filter parts…" autocomplete="off"></div>');
      const inp = $('input', sr); inp.value = explorerFilter;
      inp.oninput = () => { explorerFilter = inp.value; renderExplorerList(); };
      ex.appendChild(sr);
    }
    ex.appendChild(el('<div id="list"></div>'));
  }
  renderExplorerList();
}

let exListKey = '';
function renderExplorerList() {
  const list = $('#list'); if (!list) return;
  const q = explorerFilter.trim().toLowerCase();
  const filtered = q ? doc.nodes.filter(n => (n.name || n.shape || '').toLowerCase().includes(q)) : doc.nodes;
  const listKey = q + '#' + doc.nodes.map(n =>
    n.id + (n.name || n.shape || '') + (n.hidden ? 'h' : '') + (n.locked ? 'l' : '') + (n.negated ? 'g' : '') + (n.color || '') +
    (n.type === 'union' ? 'u' + n.children.length : 'p')).join(',');

  // Selection-only change: update row highlights in place instead of rebuilding the DOM
  if (listKey === exListKey && filtered.length && list.childElementCount === filtered.length) {
    for (const r of list.children) {
      const id = r.dataset.id;
      r.classList.toggle('sel', sel.includes(id));
      r.classList.toggle('prim', sel[0] === id && sel.length > 1);
    }
    return;
  }
  exListKey = listKey;
  list.innerHTML = '';
  if (!filtered.length) {
    list.innerHTML = doc.nodes.length
      ? '<div class="empty">No parts match that filter.</div>'
      : '<div class="empty">Empty Workspace.<br>Tap <b>Part</b> in the ribbon or long-press the canvas to insert your first shape.</div>';
    return;
  }
  filtered.forEach(n => {
    const r = el(`<div class="row ${sel.includes(n.id) ? 'sel' : ''} ${sel[0] === n.id && sel.length > 1 ? 'prim' : ''} ${n.hidden ? 'is-hidden' : ''}">
      <span class="cdot" style="background:${n.negated ? '#ff4d4d' : n.color}"></span>
      ${icon(n.type === 'union' ? (n.op === 'intersect' ? 'intersect' : 'union') : n.shape)}
      <span class="nm"></span>
      ${n.negated ? '<span class="tag neg">neg</span>' : ''}
      ${n.type === 'union' ? `<span class="tag">${n.children.length}</span>` : ''}
      <button class="ract ${n.locked ? 'on' : ''}" data-act="lock" title="Lock">${icon(n.locked ? 'lock' : 'unlock')}</button>
      <button class="ract ${n.hidden ? 'on' : ''}" data-act="hide" title="Visibility">${icon(n.hidden ? 'eyeOff' : 'eye')}</button>
    </div>`);
    r.dataset.id = n.id;
    $('.nm', r).textContent = n.name || n.shape;
    $('.nm', r).addEventListener('dblclick', e => { e.stopPropagation(); renameRow(r.dataset.id, r); });
    // Always resolve the live node by id — rows survive selection-only refreshes, and
    // undo/redo swaps node objects underneath them.
    r.addEventListener('click', e => {
      const live = byId(r.dataset.id); if (!live) return;
      const act = e.target.closest('.ract');
      if (act) {
        e.stopPropagation();
        if (act.dataset.act === 'lock') { live.locked = !live.locked; commit(); }
        else if (act.dataset.act === 'hide') { live.hidden = !live.hidden; commit(); }
        return;
      }
      (multi || e.shiftKey || e.ctrlKey || e.metaKey) ? toggleSel(live.id) : setSel([live.id]);
    });
    list.appendChild(r);
  });
}

// Double-click (or double-tap) a name in the Explorer to rename it inline
function renameRow(id, row) {
  const n = byId(id); if (!n) return;
  const span = $('.nm', row); if (!span) return;
  const inp = el('<input class="rn-input" type="text" maxlength="60" autocomplete="off" spellcheck="false">');
  inp.value = n.name || n.shape || '';
  span.replaceWith(inp);
  inp.focus(); inp.select();
  let done = false;
  const finish = save => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (save && v && v !== (n.name || n.shape)) { n.name = v; commit(); }
    else refreshUI();
  };
  inp.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter') inp.blur();
    else if (ev.key === 'Escape') { inp.value = n.name || n.shape || ''; inp.blur(); }
  });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('pointerdown', ev => ev.stopPropagation());
}

/* ============================== PROPERTIES ============================== */
let propFns = [];
let refreshPending = false;
const eulerOf = n => new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(n.q), 'YXZ');

function field(label, cls, get, set, stepFn, enabled = () => true) {
  const f = el(`<div class="fld"><div class="lb ${cls}" title="Drag to scrub">${label}</div><input type="text" inputmode="decimal" autocomplete="off" autocorrect="off" spellcheck="false"></div>`);
  const input = $('input', f), lb = $('.lb', f);
  const refresh = () => { f.classList.toggle('off', !enabled()); if (document.activeElement !== input && primary()) input.value = fmt(get()); };
  input.addEventListener('focus', () => setTimeout(() => input.select(), 0));
  input.addEventListener('change', () => { const v = parseFloat(input.value.replace(',', '.')); if (isFinite(v)) { set(v); updateTransforms(); commit(); } else input.value = fmt(get()); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  let sx = 0, sv = 0, active = false, moved = false;
  lb.addEventListener('pointerdown', e => { e.preventDefault(); lb.setPointerCapture(e.pointerId); sx = e.clientX; sv = get(); active = true; moved = false; });
  lb.addEventListener('pointermove', e => {
    if (!active) return; const steps = Math.trunc((e.clientX - sx) / 6); if (!steps && !moved) return; moved = true;
    const st = fineOn ? stepFn() * settings.fine : stepFn();
    set(sv + steps * st); updateTransforms(); invalidate(); input.value = fmt(get()); showHud(`${label}  ${fmt(get())}`);
  });
  const end = () => { if (!active) return; active = false; hideHud(); if (moved) commit(); };
  lb.addEventListener('pointerup', end); lb.addEventListener('pointercancel', end);
  propFns.push(refresh); return f;
}
function setPos(i, v) { const p = primary(); const d = v - p.pos[i]; selNodes().forEach(n => { n.pos[i] = Math.round((n.pos[i] + d) * 1e6) / 1e6; }); }
function setRot(i, deg) {
  const p = primary(); const e = eulerOf(p); const a = [e.x, e.y, e.z]; a[i] = THREE.MathUtils.degToRad(deg);
  p.q = new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0], a[1], a[2], 'YXZ')).toArray();
}
function setSize(i, v) {
  const p = primary(); v = Math.max(MIN_SIZE, v);
  if (p.shape === 'Sphere') p.size = [v, v, v]; else p.size[i] = v;
}
const posStep = () => settings.moveStep || 0.1, rotStepF = () => settings.rotStep || 1, sclStep = () => settings.scaleStep || 0.1;

function renderProps() {
  const root = $('#props'); root.innerHTML = ''; propFns = [];
  root.appendChild(el('<div class="ph"><span>Properties</span></div>'));
  const p = primary();
  if (!p) {
    root.appendChild(el('<div class="empty">Nothing selected.<br>Tap a part in the viewport or Explorer. Use <b>Multi</b> on the thumb rail to select multiple parts, or tap <b>Join</b> for 2-tap Smart Connect.</div>'));
    return;
  }
  const single = sel.length === 1;
  const grp = (t, action = null) => {
    const g = el(`<div class="grp"><div class="grp-h"><h4>${t}</h4></div></div>`);
    if (action) {
      const b = el(`<button>${action.label}</button>`);
      b.onclick = action.fn;
      $('.grp-h', g).appendChild(b);
    }
    root.appendChild(g); return g;
  };
  const row3 = (g, mk) => { const r = el('<div class="fr"></div>'); [0, 1, 2].forEach(i => r.appendChild(mk(i))); g.appendChild(r); };

  const g0 = grp(sel.length > 1 ? `${sel.length} Parts Selected` : p.type === 'union' ? (p.op === 'intersect' ? 'Intersection' : 'Union') : p.shape);
  const nm = el('<input class="txt" type="text" maxlength="60" autocomplete="off">'); nm.value = p.name || '';
  nm.disabled = !single; nm.style.opacity = single ? 1 : .4;
  nm.onchange = () => { p.name = nm.value.trim() || p.shape || 'Part'; commit(); };
  nm.onkeydown = e => { if (e.key === 'Enter') nm.blur(); };
  g0.appendChild(nm);

  const gp = grp('Position (studs)', { label: 'Drop Y', fn: doDrop });
  row3(gp, i => field(AXN[i], 'xyz'[i], () => primary().pos[i], v => setPos(i, v), posStep));

  const gr = grp('Rotation (deg)', single ? { label: 'Reset 0°', fn: () => { p.q = [0, 0, 0, 1]; commit(); toast('Rotation reset'); } } : null);
  row3(gr, i => field(AXN[i], 'xyz'[i], () => THREE.MathUtils.radToDeg([eulerOf(primary()).x, eulerOf(primary()).y, eulerOf(primary()).z][i]), v => setRot(i, v), rotStepF, () => single));

  const gs = grp(p.type === 'part' ? 'Size (studs)' : 'Bounds');
  if (p.type === 'part') row3(gs, i => field(AXN[i], 'xyz'[i], () => primary().size[i], v => setSize(i, v), sclStep, () => single));
  else {
    const b = localBox(p).getSize(new THREE.Vector3());
    gs.appendChild(el(`<div class="note" style="margin:0 0 6px">${fmt(b.x)} × ${fmt(b.y)} × ${fmt(b.z)} studs. Separate union to resize individual parts.</div>`));
  }

  const ga = grp('Appearance');
  const sw = el('<div class="sw"></div>');
  PALETTE.forEach(c => {
    const b = el(`<button style="background:${c}" aria-label="${c}"></button>`);
    b.onclick = () => { selNodes().forEach(n => { n.color = c; }); commit(); };
    if (p.color.toLowerCase() === c) b.classList.add('on');
    sw.appendChild(b);
  });
  const ci = el('<input type="color">'); ci.value = p.color;
  ci.oninput = () => { selNodes().forEach(n => { n.color = ci.value; }); syncScene(); };
  ci.onchange = () => commit();
  sw.appendChild(ci); ga.appendChild(sw);

  const ms = el('<select class="txt"></select>');
  Object.keys(MATERIALS).forEach(m => ms.appendChild(el(`<option ${m === p.material ? 'selected' : ''}>${m}</option>`)));
  ms.onchange = () => { selNodes().forEach(n => { n.material = ms.value; }); commit(); };
  ga.appendChild(ms);

  const trRow = el('<div class="fr" style="align-items:center"></div>');
  const trRange = el(`<input type="range" min="0" max="1" step="0.05" value="${p.transparency || 0}" style="flex:1.4">`);
  trRange.oninput = () => { const c = +trRange.value; selNodes().forEach(n => { n.transparency = c; }); syncScene(); refreshProps(); };
  trRange.onchange = () => commit();
  trRow.appendChild(trRange);
  trRow.appendChild(field('T', '', () => primary().transparency || 0, v => { const c = Math.min(1, Math.max(0, v)); selNodes().forEach(n => { n.transparency = c; }); trRange.value = c; syncScene(); }, () => 0.05));
  ga.appendChild(trRow);

  const gt = grp('Behavior');
  const tg = el('<div class="tg"></div>');
  const tgl = (label, key, cls = 'on') => {
    const b = el(`<button class="tgl ${p[key] ? cls : ''}">${label}</button>`);
    b.onclick = () => { const v = !p[key]; selNodes().forEach(n => { n[key] = v; }); commit(); };
    tg.appendChild(b);
  };
  tgl('Anchored', 'anchored');
  tgl('CanCollide', 'canCollide');
  tgl('Negated', 'negated');
  tgl('Locked', 'locked', 'warn-on');
  gt.appendChild(tg);

  const gq = grp('Smart Actions');
  const qg = el('<div class="tg"></div>');
  const qb = (lbl, fn, cls = '') => { const b = el(`<button class="tgl ${cls}">${lbl}</button>`); b.onclick = fn; qg.appendChild(b); };
  qb('Connect Face', () => setTool('connect'), 'snap-on');
  qb('Dup Flush', () => duplicateSel('flush'));
  qb('Array…', openArrayModal);
  gq.appendChild(qg);

  refreshProps();
}
function refreshProps() { propFns.forEach(f => f()); }

/* ============================== FULL UI REFRESH ============================== */
function applyLayoutSettings() {
  document.body.classList.remove('density-compact', 'density-comfortable', 'density-large');
  document.body.classList.add('density-' + (settings.density || 'comfortable'));
  stage.classList.toggle('rail-right', settings.railSide === 'right');
  viewCube.setVisible(settings.viewCube !== false);
}

// Everything the topbar + ribbon render depends on. When the signature is unchanged we skip
// rebuilding those DOM trees — selection taps and view toggles then cost almost nothing.
let lastChromeSig = '';
function chromeSig() {
  const p = primary(); const ns = selNodes();
  return [
    doc.name, tool, settings.tab, settings.space, settings.smartSnap, settings.preventOverlap,
    settings.panel, settings.grid, settings.studsFloor, settings.viewCube, settings.wireframe,
    settings.xray, settings.showDock, settings.railSide, past.length, future.length,
    sel.length, sel[0] || '', p ? p.color : '', p ? (p.locked ? 1 : 0) : '', p ? p.type : '',
    ns.length, ns.some(n => n.type === 'union') ? 1 : 0,
    ns.length && ns.every(n => n.negated) ? 1 : 0,
    ns.length && ns.every(n => n.anchored) ? 1 : 0,
    ns.length && ns.every(n => n.hidden) ? 1 : 0,
    ns.length && ns.every(n => n.locked) ? 1 : 0,
    clipboard.length,
  ].join('|');
}

function refreshUI() {
  applyLayoutSettings();
  const cs = chromeSig();
  if (cs !== lastChromeSig) { lastChromeSig = cs; renderTopbar(); renderRibbon(); }

  const railMulti = $('#rail [data-id=multi]');
  if (railMulti) {
    railMulti.classList.toggle('on', multi);
    let badge = railMulti.querySelector('.badge');
    if (sel.length > 1) {
      if (!badge) { badge = el('<span class="badge"></span>'); railMulti.appendChild(badge); }
      badge.textContent = sel.length;
    } else if (badge) badge.remove();
  }
  const railFine = $('#rail [data-id=fine]');
  if (railFine) railFine.classList.toggle('on', fineOn);
  const railSnap = $('#rail [data-id=snap]');
  if (railSnap) railSnap.classList.toggle('snap-on', settings.smartSnap);
  const railConn = $('#rail [data-id=connect]');
  if (railConn) railConn.classList.toggle('snap-on', tool === 'connect');

  $('#side').classList.toggle('hidden', !settings.panel);
  renderSideTabs();
  renderExplorer();
  renderDock();
  renderProps();
  invalidate();
}

/* ============================== KEYBOARD SHORTCUTS ============================== */
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !modal.hidden) { closeModal(); return; }
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && k === 'y') { e.preventDefault(); redo(); }
  else if (mod && k === 'd') { e.preventDefault(); duplicateSel(); }
  else if (mod && k === 'a') { e.preventDefault(); setSel(doc.nodes.filter(n => !n.hidden).map(n => n.id)); }
  else if (mod && k === 'u') { e.preventDefault(); doUnion('union'); }
  else if (mod && k === 'c') { e.preventDefault(); copySel(); }
  else if (mod && k === 'x') { e.preventDefault(); cutSel(); }
  else if (mod && k === 'v') { e.preventDefault(); pasteSel(); }
  else if (k === 'delete' || k === 'backspace') deleteSel();
  else if (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown') { e.preventDefault(); nudgeAtView(k, e.shiftKey); }
  else if (k === '?') openHelp();
  else if (k === '1' || k === 'q') setTool('select');
  else if (k === '2' || k === 'w') setTool('move');
  else if (k === '3' || k === 'r') setTool('scale');
  else if (k === '4' || k === 'e') setTool('rotate');
  else if (k === '5' || k === 'c') setTool(tool === 'connect' ? 'move' : 'connect');
  else if (k === 'g') doDrop();
  else if (k === 's' && !mod) toggleSmartSnap();
  else if (k === 'l') toggleSpace();
  else if (k === 'f') focusOn(selNodes());
  else if (k === 'escape') {
    if (!modal.hidden) closeModal();
    else if (!pop.hidden) closePop();
    else if (tool === 'connect') setTool('move');
    else setSel([]);
  }
});

/* ============================== BOOT ============================== */
function boot() {
  buildRail();
  const saved = safeJSON(localStorage.getItem('sp.doc'), null);
  if (saved && Array.isArray(saved.nodes)) {
    try { doc = parseProject(JSON.stringify({ format: 'studio-parts', name: saved.name, nodes: saved.nodes })); } catch { /* ignore */ }
  }
  lastSnap = snapshot();
  resize(); applyCam(); syncScene(); refreshUI();
  if (doc.nodes.length) focusOn([], false);
  requestAnimationFrame(frame);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}

window.__app = {
  get doc() { return doc; }, get sel() { return sel; }, get tool() { return tool; },
  addPart, doUnion, doSeparate, doNegate, doDrop, duplicateSel,
  setSel, undo, redo, copyScript, buildScript: () => buildScript(doc),
  orbit, setTool, settings, saveSettings, commit, cam, scene, objs,
  toggleSmartSnap, toggleCollisions, openSettings, openArrayModal,
  snapAxisMove, snapPlaneMove, snapScaleFace, computeFaceConnect, dropToSurface, alignNodes, stackNodes, distributeNodes, mirrorNodes,
};
boot();
