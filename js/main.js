import * as THREE from 'three';
import {
  SHAPES, MATERIALS, MIN_SIZE, newPart, nodeMatrix, structKey, unionGeo, localBox, worldBox, unitGeo,
  cloneNode, makeUnion, separate, serialize, parseProject,
} from './model.js';
import { buildScript } from './export.js';
import { createGizmo, AXIS_COLORS } from './gizmo.js';

/* ============================== state ============================== */
const DEF = { moveStep: 0.5, rotStep: 15, scaleStep: 0.5, sens: 1, fine: 0.25, handle: 1, grid: true, orbit: 1, pan: 1, space: 'local', panel: true, dock: true };
let settings = { ...DEF, ...safeJSON(localStorage.getItem('sp.settings'), {}) };
let doc = { name: 'Model', nodes: [] };
let sel = [];
let tool = 'move';
let multi = false, fineOn = false;
const byId = id => doc.nodes.find(n => n.id === id);
const selNodes = () => sel.map(byId).filter(Boolean);
const primary = () => byId(sel[0]);
const $ = (s, r = document) => r.querySelector(s);
function safeJSON(t, d) { try { return t ? JSON.parse(t) : d; } catch { return d; } }
const saveSettings = () => localStorage.setItem('sp.settings', JSON.stringify(settings));
const fmt = v => { const r = Math.round(v * 1000) / 1000; return String(Object.is(r, -0) ? 0 : r); };
const stepFor = t => (t === 'move' ? settings.moveStep : t === 'rotate' ? settings.rotStep : settings.scaleStep);
const AXN = ['X', 'Y', 'Z'];

/* ============================== icons ============================== */
const IC = {
  select: '<path d="M6 3l12 8.5-5.5 1.2L15 19l-2.3 1-2.5-6.2L6 17z"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  scale: '<path d="M4 20V11h9v9zM14 4h6v6M20 4l-8 8"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5"/>',
  part: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  union: '<path d="M4 4h10v6h6v10H10v-6H4z"/>',
  intersect: '<rect x="3.5" y="3.5" width="11" height="11"/><rect x="9.5" y="9.5" width="11" height="11"/><rect x="9.5" y="9.5" width="5" height="5" fill="currentColor" stroke="none"/>',
  separate: '<rect x="3.5" y="3.5" width="8" height="8"/><rect x="12.5" y="12.5" width="8" height="8"/><path d="M13 7h5M16 4.5L18.5 7 16 9.5"/>',
  negate: '<rect x="4" y="4" width="16" height="16" stroke-dasharray="3 2.6"/><path d="M8 12h8"/>',
  undo: '<path d="M9 6L4 11l5 5M4 11h9.5a5 5 0 0 1 0 10H10"/>',
  redo: '<path d="M15 6l5 5-5 5M20 11h-9.5a5 5 0 0 0 0 10H14"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>',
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
  Block: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  Sphere: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3"/>',
  Cylinder: '<ellipse cx="12" cy="6" rx="7" ry="2.7"/><path d="M5 6v12c0 1.5 3 2.7 7 2.7s7-1.2 7-2.7V6"/>',
  Wedge: '<path d="M4 18h16V7zM4 18l5-3.2M20 7l-5 3.2"/>',
  CornerWedge: '<path d="M4 17l8-12 8 12-8 3zM12 5v15M4 17l16 0"/>',
  union_n: '<path d="M4 4h10v6h6v10H10v-6H4z"/>',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24">${IC[n] || ''}</svg>`;

/* ============================== three setup ============================== */
const canvas = $('#view');
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.autoClear = false;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1c1d20);
const gScene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 4000);
const orbit = { target: new THREE.Vector3(0, 2, 0), r: 24, th: 0.75, ph: 1.0 };
function applyCam() {
  const sp = Math.sin(orbit.ph);
  cam.position.set(orbit.target.x + orbit.r * sp * Math.sin(orbit.th), orbit.target.y + orbit.r * Math.cos(orbit.ph), orbit.target.z + orbit.r * sp * Math.cos(orbit.th));
  cam.lookAt(orbit.target);
  cam.updateMatrixWorld(true);
}
scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3b44, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(6, 12, 8); scene.add(sun);
const fill = new THREE.DirectionalLight(0xbfd4ff, 0.9); fill.position.set(-8, 5, -6); scene.add(fill);
const under = new THREE.DirectionalLight(0xffffff, 0.35); under.position.set(0, -10, 2); scene.add(under);

const gridFine = new THREE.GridHelper(64, 64, 0x33353a, 0x2a2c30);
const gridCoarse = new THREE.GridHelper(256, 32, 0x45484f, 0x3a3d43);
gridFine.material.transparent = gridCoarse.material.transparent = true;
gridFine.position.y = -0.002;
const axesLines = new THREE.Group();
[[0, 0xf0543c], [2, 0x3f8cff]].forEach(([a, c]) => {
  const g = new THREE.BufferGeometry().setFromPoints(a === 0 ? [new THREE.Vector3(-256, 0.004, 0), new THREE.Vector3(256, 0.004, 0)] : [new THREE.Vector3(0, 0.004, -256), new THREE.Vector3(0, 0.004, 256)]);
  axesLines.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.55 })));
});
const world = new THREE.Group(); world.add(gridFine, gridCoarse, axesLines); scene.add(world);

const gizmo = createGizmo(); gScene.add(gizmo.root);

const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
const outlineMat = new THREE.LineBasicMaterial({ color: 0x0d99ff, depthTest: false, transparent: true });
const outlineMatP = new THREE.LineBasicMaterial({ color: 0x7fd0ff, depthTest: false, transparent: true });

let dirty = true;
const invalidate = () => { dirty = true; };

function resize() {
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
  renderer.setSize(w, h, false);
  cam.aspect = w / h; cam.updateProjectionMatrix(); invalidate();
}
new ResizeObserver(resize).observe(stage);

/* ============================== scene sync ============================== */
const objs = new Map(); // id -> {mesh, outline, key}

function nodeVisualKey(n) { return n.type === 'part' ? 'p' + n.shape : 'u' + structKey(n); }

function syncScene() {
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
  m.color.set(n.negated ? '#ff4d4d' : n.color);
  m.roughness = r; m.metalness = me;
  if (n.material === 'Neon' && !n.negated) { m.emissive.set(n.color); m.emissiveIntensity = 0.85; }
  else if (isSel) { m.emissive.set(0x0d99ff); m.emissiveIntensity = 0.07; }
  else { m.emissive.set(0x000000); m.emissiveIntensity = 1; }
  let op = n.negated ? 0.4 : 1 - (n.transparency || 0);
  const tr = op < 1;
  if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
  m.opacity = op; m.depthWrite = !tr;
  o.outline.visible = isSel;
  o.outline.material = n.id === sel[0] && sel.length > 1 ? outlineMatP : outlineMat;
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
function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem('sp.doc', snapshot()); } catch (e) { /* storage full */ } }, 250); }
function commit() {
  const s = snapshot();
  if (s !== lastSnap) { past.push(lastSnap); if (past.length > 100) past.shift(); lastSnap = s; future = []; persist(); }
  syncScene(); refreshUI();
}
function undo() { if (!past.length) return; future.push(lastSnap); lastSnap = past.pop(); restore(lastSnap); persist(); syncScene(); refreshUI(); }
function redo() { if (!future.length) return; past.push(lastSnap); lastSnap = future.pop(); restore(lastSnap); persist(); syncScene(); refreshUI(); }

/* ============================== selection ============================== */
function setSel(ids) { sel = ids.filter(id => byId(id)); refreshSelectionVisuals(); refreshUI(true); }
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
const axesWorld = () => { const q = gizmoQuat(); return [0, 1, 2].map(i => gizmoUnit(i).applyQuaternion(q)); };
const gizmoUnit = i => new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0);
function snapV(v, step) { return step > 0 ? Math.round(v / step) * step : v; }
const mult = () => settings.sens * (fineOn ? settings.fine : 1);
const clean = a => a.map(v => Math.round(v * 1e6) / 1e6);

function updateGizmo() {
  const ns = selNodes();
  if (!ns.length || tool === 'select') { gizmo.root.visible = false; return; }
  gizmo.root.visible = true; gizmo.show(tool);
  const pos = pivotPoint(); gizmo.root.position.copy(pos); gizmo.root.quaternion.copy(gizmoQuat());
  const s = Math.max(0.0001, cam.position.distanceTo(pos) * 0.12 * settings.handle);
  gizmo.root.scale.setScalar(s);
  if (tool === 'scale') {
    const ok = ns.length === 1 && ns[0].type === 'part';
    gizmo.groups.scale.visible = ok;
    if (ok) gizmo.placeScale(ns[0].size, s);
  }
  gizmo.root.updateMatrixWorld(true);
}
function gizmoActive() { return gizmo.root.visible && gizmo.groups[tool] && gizmo.groups[tool].visible; }

/* ============================== render loop ============================== */
function frame() {
  requestAnimationFrame(frame);
  if (refreshPending) { refreshPending = false; refreshProps(); }
  if (!dirty) return; dirty = false;
  applyCam(); updateGizmo();
  const fineVis = settings.grid && orbit.r < 60;
  world.visible = settings.grid; gridFine.visible = fineVis; gridFine.material.opacity = Math.min(1, (60 - orbit.r) / 25);
  renderer.clear(); renderer.render(scene, cam);
  if (gizmo.root.visible) { renderer.clearDepth(); renderer.render(gScene, cam); }
}

/* ============================== camera control ============================== */
function orbitBy(dx, dy) { orbit.th -= dx * 0.0075 * settings.orbit; orbit.ph = Math.min(Math.PI - 0.04, Math.max(0.04, orbit.ph - dy * 0.0075 * settings.orbit)); invalidate(); }
function panBy(dx, dy) {
  const ppu = (2 * orbit.r * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / stage.clientHeight * settings.pan;
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
  orbit.target.addScaledVector(right, -dx * ppu).addScaledVector(up, dy * ppu); invalidate();
}
function zoomBy(f) { orbit.r = Math.min(900, Math.max(0.8, orbit.r * f)); invalidate(); }
function focusOn(nodes) {
  const box = new THREE.Box3();
  (nodes.length ? nodes : doc.nodes).forEach(n => box.union(worldBox(n)));
  if (box.isEmpty()) { orbit.target.set(0, 2, 0); orbit.r = 24; invalidate(); return; }
  orbit.target.copy(box.getCenter(new THREE.Vector3()));
  orbit.r = Math.min(400, Math.max(5, box.getSize(new THREE.Vector3()).length() * 1.5)); invalidate();
}
const VIEWS = [['Perspective', 0.75, 1.0], ['Top', orbit.th, 0.04], ['Front', 0, Math.PI / 2], ['Right', Math.PI / 2, Math.PI / 2], ['Back', Math.PI, Math.PI / 2]];
let viewIdx = 0;
function cycleView() { viewIdx = (viewIdx + 1) % VIEWS.length; const v = VIEWS[viewIdx]; orbit.th = v[1]; orbit.ph = v[2]; invalidate(); toast(v[0] + ' view'); }

/* ============================== pointer input ============================== */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function setRay(x, y) {
  applyCam();
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, cam);
  return raycaster.ray;
}
function pickNode() {
  const hits = raycaster.intersectObjects([...objs.values()].map(o => o.mesh), false);
  return hits.length ? hits[0].object.userData.id : null;
}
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

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  closePop();
  if (mode === 'gizmo' || mode === 'objmove') return;
  if (ptrs.size === 2) {
    mode = 'two'; down = null;
    const [a, b] = [...ptrs.values()];
    two = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    return;
  }
  if (ptrs.size > 2 || mode === 'two') return;
  const ray = setRay(e.clientX, e.clientY);
  down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, id: null, shift: e.shiftKey || e.ctrlKey || e.metaKey };
  if (e.pointerType === 'mouse' && e.button === 2) { mode = 'orbit'; return; }
  if (e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && e.altKey))) { mode = 'pan'; return; }
  const h = pickHandle();
  if (h) { beginGizmo(h, ray); return; }
  down.id = pickNode();
  mode = 'pending';
});

canvas.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (mode === 'gizmo' || mode === 'objmove') { updateDrag(e); return; }
  if (mode === 'two' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y);
    panBy(cx - two.cx, cy - two.cy);
    if (d > 0 && two.d > 0) zoomBy(two.d / d);
    two.cx = cx; two.cy = cy; two.d = d; return;
  }
  if (mode === 'pending') {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) return;
    down.moved = true;
    if (tool === 'select' && down.id) {
      if (!sel.includes(down.id)) setSel(multi ? [...sel, down.id] : [down.id]);
      beginObjMove(e); return;
    }
    mode = 'orbit'; return;
  }
  if (mode === 'orbit') orbitBy(dx, dy);
  else if (mode === 'pan') panBy(dx, dy);
});

function endPointer(e, cancel) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (mode === 'gizmo' || mode === 'objmove') { endDrag(); mode = null; return; }
  if (mode === 'pending' && !cancel && down && !down.moved) {
    if (down.id) { (multi || down.shift) ? toggleSel(down.id) : setSel([down.id]); }
    else if (!multi && !down.shift) setSel([]);
  }
  if (ptrs.size === 0) { mode = null; down = null; two = null; }
  else if (mode !== 'two') mode = null;
}
canvas.addEventListener('pointerup', e => endPointer(e, false));
canvas.addEventListener('pointercancel', e => endPointer(e, true));
canvas.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(e.deltaY * 0.01)); else if (e.shiftKey) panBy(-e.deltaX, -e.deltaY); else zoomBy(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
['gesturestart', 'gesturechange', 'gestureend', 'dblclick'].forEach(t => document.addEventListener(t, e => e.preventDefault()));

/* ---- dragging ---- */
function beginGizmo(h, ray) {
  const ns = selNodes(); if (!ns.length) return;
  const E = axesWorld(), O = pivotPoint();
  drag = { type: 'gizmo', h, E, O, ns, start: ns.map(n => ({ pos: n.pos.slice(), q: n.q.slice(), size: n.size ? n.size.slice() : null })), changed: false, total: 0 };
  if (h.kind === 'axis') drag.t0 = axisParam(ray, O, E[h.axis]);
  else if (h.kind === 'face') { drag.dir = E[h.axis].clone().multiplyScalar(h.sign); drag.t0 = axisParam(ray, O, drag.dir); }
  else if (h.kind === 'plane') { drag.p0 = planePoint(ray, E[h.axis], O); drag.u = E[(h.axis + 1) % 3]; drag.v = E[(h.axis + 2) % 3]; }
  else if (h.kind === 'ring') {
    drag.u = E[(h.axis + 1) % 3]; drag.v = E[(h.axis + 2) % 3];
    const p = planePoint(ray, E[h.axis], O);
    drag.last = p ? ringAngle(p, drag) : 0;
  }
  if ((drag.t0 === null && (h.kind === 'axis' || h.kind === 'face')) || (h.kind === 'plane' && !drag.p0)) { drag = null; return; }
  mode = 'gizmo'; gizmo.focus(h); invalidate();
}
function ringAngle(p, d) { const r = p.clone().sub(d.O); return Math.atan2(r.dot(d.v), r.dot(d.u)); }

function beginObjMove(e) {
  const ns = selNodes(); if (!ns.length) { mode = null; return; }
  const O = pivotPoint(); const ray = setRay(e.clientX, e.clientY);
  const normal = new THREE.Vector3(0, 1, 0);
  const p0 = planePoint(ray, normal, O); if (!p0) { mode = null; return; }
  drag = { type: 'obj', O, p0, ns, start: ns.map(n => ({ pos: n.pos.slice() })), changed: false };
  mode = 'objmove';
}

function updateDrag(e) {
  if (!drag) return;
  const ray = setRay(e.clientX, e.clientY), m = mult(), { h, E, O, ns, start } = drag;
  let hud = '';
  if (drag.type === 'obj') {
    const p = planePoint(ray, new THREE.Vector3(0, 1, 0), O); if (!p) return;
    const st = settings.moveStep;
    const dx = snapV((p.x - drag.p0.x) * m, st), dz = snapV((p.z - drag.p0.z) * m, st);
    ns.forEach((n, i) => { n.pos = clean([start[i].pos[0] + dx, start[i].pos[1], start[i].pos[2] + dz]); });
    hud = `Move  X ${fmt(dx)}   Z ${fmt(dz)}`; drag.changed = dx !== 0 || dz !== 0;
  } else if (h.kind === 'axis') {
    const t = axisParam(ray, O, E[h.axis]); if (t === null) return;
    const d = snapV((t - drag.t0) * m, settings.moveStep);
    ns.forEach((n, i) => { n.pos = clean([0, 1, 2].map(k => start[i].pos[k] + E[h.axis].getComponent(k) * d)); });
    hud = `Move ${AXN[h.axis]}  ${d >= 0 ? '+' : ''}${fmt(d)} studs`; drag.changed = d !== 0;
  } else if (h.kind === 'plane') {
    const p = planePoint(ray, E[h.axis], O); if (!p) return;
    const r = p.clone().sub(drag.p0);
    const a = snapV(r.dot(drag.u) * m, settings.moveStep), b = snapV(r.dot(drag.v) * m, settings.moveStep);
    const off = drag.u.clone().multiplyScalar(a).addScaledVector(drag.v, b);
    ns.forEach((n, i) => { n.pos = clean([start[i].pos[0] + off.x, start[i].pos[1] + off.y, start[i].pos[2] + off.z]); });
    hud = `Move ${AXN[(h.axis + 1) % 3]} ${fmt(a)}   ${AXN[(h.axis + 2) % 3]} ${fmt(b)}`; drag.changed = a !== 0 || b !== 0;
  } else if (h.kind === 'ring') {
    const p = planePoint(ray, E[h.axis], O); if (!p) return;
    const a = ringAngle(p, drag); let d = a - drag.last;
    if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
    drag.total += d; drag.last = a;
    const stepRad = THREE.MathUtils.degToRad(settings.rotStep);
    const ang = snapV(drag.total * m, stepRad);
    const qa = new THREE.Quaternion().setFromAxisAngle(E[h.axis], ang);
    ns.forEach((n, i) => {
      n.q = new THREE.Quaternion().fromArray(start[i].q).premultiply(qa).normalize().toArray();
      const rel = new THREE.Vector3().fromArray(start[i].pos).sub(O).applyQuaternion(qa).add(O);
      n.pos = clean(rel.toArray());
    });
    const deg = THREE.MathUtils.radToDeg(ang);
    hud = `Rotate ${AXN[h.axis]}  ${deg >= 0 ? '+' : ''}${fmt(deg)}°`; drag.changed = Math.abs(ang) > 1e-9;
  } else if (h.kind === 'face') {
    const t = axisParam(ray, O, drag.dir); if (t === null) return;
    const n = ns[0], s0 = start[0];
    let d = snapV((t - drag.t0) * m, settings.scaleStep);
    const nsz = Math.max(MIN_SIZE, s0.size[h.axis] + d); d = nsz - s0.size[h.axis];
    if (n.shape === 'Sphere') n.size = [nsz, nsz, nsz]; else { n.size = s0.size.slice(); n.size[h.axis] = nsz; }
    n.size = clean(n.size);
    n.pos = clean([0, 1, 2].map(k => s0.pos[k] + drag.dir.getComponent(k) * d / 2));
    hud = `Size ${AXN[h.axis]}  ${fmt(nsz)}  (${d >= 0 ? '+' : ''}${fmt(d)})`; drag.changed = d !== 0;
  }
  showHud(hud); updateTransforms(); invalidate(); refreshPending = true;
}
function endDrag() {
  const ch = drag && drag.changed; drag = null; gizmo.focus(null); hideHud();
  if (ch) commit(); else invalidate();
}

/* ============================== operations ============================== */
function nodeCenterSnap() {
  const st = settings.moveStep > 0 ? settings.moveStep : 0.5;
  return [Math.round(orbit.target.x / st) * st, Math.round(orbit.target.z / st) * st];
}
function addPart(shape) {
  const [x, z] = nodeCenterSnap();
  const n = newPart(shape, [x, 0, z]); n.pos[1] = n.size[1] / 2;
  doc.nodes.push(n); sel = [n.id]; commit(); toast(`${SHAPES[shape].label} added`);
}
function deleteSel() { if (!sel.length) return; doc.nodes = doc.nodes.filter(n => !sel.includes(n.id)); sel = []; commit(); }
function duplicateSel() {
  const ns = selNodes(); if (!ns.length) return;
  const off = Math.max(1, settings.moveStep || 1);
  const copies = ns.map(n => { const c = cloneNode(n); c.pos = clean([c.pos[0] + off, c.pos[1], c.pos[2] + off]); return c; });
  doc.nodes.push(...copies); sel = copies.map(c => c.id); commit();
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
  const ids = [];
  const out = [];
  doc.nodes.forEach(n => {
    if (us.includes(n)) { separate(n).forEach(c => { out.push(c); ids.push(c.id); }); } else out.push(n);
  });
  doc.nodes = out; sel = ids; commit(); toast('Separated');
}
function doNegate() {
  const ns = selNodes(); if (!ns.length) return;
  const v = !ns[0].negated; ns.forEach(n => { n.negated = v; });
  commit(); toast(v ? 'Negated - use Union to cut it from other parts' : 'Negate removed');
}
function toggleSpace() { settings.space = settings.space === 'local' ? 'world' : 'local'; saveSettings(); refreshUI(); invalidate(); toast(settings.space === 'local' ? 'Local axes' : 'World axes'); }
function setTool(t) { tool = t; refreshUI(); invalidate(); }

/* ---- nudge ---- */
function nudge(axis, dir) {
  const ns = selNodes(); if (!ns.length) return;
  const E = axesWorld(), st = stepFor(tool) || (tool === 'rotate' ? 1 : 0.1);
  if (tool === 'move') {
    ns.forEach(n => { n.pos = clean([0, 1, 2].map(k => n.pos[k] + E[axis].getComponent(k) * st * dir)); });
    showHud(`Move ${AXN[axis]} ${dir > 0 ? '+' : '-'}${fmt(st)}`);
  } else if (tool === 'rotate') {
    const qa = new THREE.Quaternion().setFromAxisAngle(E[axis], THREE.MathUtils.degToRad(st * dir)), O = pivotPoint();
    ns.forEach(n => {
      n.q = new THREE.Quaternion().fromArray(n.q).premultiply(qa).normalize().toArray();
      n.pos = clean(new THREE.Vector3().fromArray(n.pos).sub(O).applyQuaternion(qa).add(O).toArray());
    });
    showHud(`Rotate ${AXN[axis]} ${dir > 0 ? '+' : '-'}${fmt(st)}°`);
  } else if (tool === 'scale') {
    const n = ns[0]; if (ns.length > 1 || n.type !== 'part') return toast(n.type === 'union' ? 'Separate the union to resize its parts' : 'Select a single part to scale');
    const ax = n.shape === 'Sphere' ? [0, 1, 2] : [axis];
    ax.forEach(a => { n.size[a] = Math.max(MIN_SIZE, n.size[a] + st * dir); }); n.size = clean(n.size);
    showHud(`Size ${AXN[axis]} ${fmt(n.size[axis])}`);
  } else return;
  updateTransforms(); invalidate(); refreshPending = true;
}

/* ============================== UI helpers ============================== */
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2400); }
let hudT = 0;
function showHud(s) { const h = $('#hud'); h.textContent = s; h.hidden = false; clearTimeout(hudT); hudT = setTimeout(() => { if (!drag) h.hidden = true; }, 1300); }
function hideHud() { $('#hud').hidden = true; }
const pop = $('#pop');
let popOpener = null;
function openPop(anchor, el, align = 'left') {
  if (!pop.hidden && popOpener === anchor) { closePop(); return; }
  pop.innerHTML = ''; pop.appendChild(el); pop.hidden = false; popOpener = anchor;
  const r = anchor.getBoundingClientRect();
  pop.style.top = r.bottom + 6 + 'px';
  const w = pop.offsetWidth;
  let left = align === 'right' ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  pop.style.left = left + 'px';
}
function closePop() { pop.hidden = true; popOpener = null; }
document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !(popOpener && popOpener.contains(e.target))) closePop(); }, true);
const modal = $('#modal');
function openModal(title, body) {
  closePop(); modal.innerHTML = '';
  const card = document.createElement('div'); card.className = 'card';
  card.innerHTML = `<div class="ch"><span>${title}</span><button aria-label="Close">&times;</button></div><div class="cb"></div>`;
  $('.cb', card).appendChild(body); $('button', card).onclick = closeModal;
  modal.appendChild(card); modal.hidden = false;
}
function closeModal() { modal.hidden = true; modal.innerHTML = ''; }
modal.addEventListener('pointerdown', e => { if (e.target === modal) closeModal(); });
function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }

/* ============================== ribbon ============================== */
const ribbon = $('#ribbon');
const RB = [];
function rbtn(id, ic, label, fn, opts = {}) {
  const b = el(`<button class="rb ${opts.cls || ''}" data-id="${id}">${icon(ic)}<span>${label}</span></button>`);
  b.addEventListener('click', e => fn(e, b)); ribbon.appendChild(b); RB.push(b); return b;
}
const sep = () => ribbon.appendChild(el('<div class="sep"></div>'));
function buildRibbon() {
  rbtn('file', 'file', 'File', (e, b) => openFileMenu(b));
  sep();
  rbtn('t-select', 'select', 'Select', () => setTool('select'));
  rbtn('t-move', 'move', 'Move', () => setTool('move'));
  rbtn('t-scale', 'scale', 'Scale', () => setTool('scale'));
  rbtn('t-rotate', 'rotate', 'Rotate', () => setTool('rotate'));
  rbtn('space', 'space', 'Local', toggleSpace);
  sep();
  rbtn('part', 'part', 'Part', (e, b) => openPartMenu(b));
  rbtn('union', 'union', 'Union', () => doUnion('union'));
  rbtn('intersect', 'intersect', 'Intersect', () => doUnion('intersect'));
  rbtn('separate', 'separate', 'Separate', doSeparate);
  rbtn('negate', 'negate', 'Negate', doNegate);
  sep();
  rbtn('undo', 'undo', 'Undo', undo);
  rbtn('redo', 'redo', 'Redo', redo);
  rbtn('dup', 'dup', 'Duplicate', duplicateSel);
  rbtn('del', 'del', 'Delete', deleteSel);
  ribbon.appendChild(el('<div class="grow"></div>'));
  rbtn('settings', 'settings', 'Settings', openSettings);
  rbtn('panel', 'panel', 'Panels', () => { settings.panel = !settings.panel; saveSettings(); refreshUI(); });
  rbtn('export', 'export', 'Export', copyScript, { cls: 'primary' });
}
const rb = id => RB.find(b => b.dataset.id === id);

function openPartMenu(anchor) {
  const w = el('<div></div>');
  Object.keys(SHAPES).forEach(s => {
    const b = el(`<button class="pi">${icon(s)}<span>${SHAPES[s].label}</span><small>${SHAPES[s].size.join(' × ')}</small></button>`);
    b.onclick = () => { closePop(); addPart(s); }; w.appendChild(b);
  });
  openPop(anchor, w);
}
function openFileMenu(anchor) {
  const w = el(`<div><div class="pname"><input class="txt" id="pname" style="margin:0" maxlength="40" placeholder="Model name"></div></div>`);
  const inp = $('#pname', w); inp.value = doc.name;
  inp.addEventListener('change', () => { doc.name = inp.value.trim() || 'Model'; commit(); });
  const items = [
    ['file', 'New project', () => { doc = { name: 'Model', nodes: [] }; sel = []; commit(); focusOn([]); toast('New project (undo to bring the old one back)'); }],
    ['file', 'Open file…', () => $('#openfile').click()],
    ['export', 'Save as file', saveFile],
    ['export', 'Copy Roblox script', copyScript],
    ['file', 'View script', viewScript],
  ];
  items.forEach(([ic, t, fn], i) => { const b = el(`<button class="pi ${i === 2 ? 'hr' : ''}">${icon(ic)}<span>${t}</span></button>`); b.onclick = () => { closePop(); fn(); }; w.appendChild(b); });
  openPop(anchor, w);
}

/* ---- file io ---- */
const fileInput = el('<input type="file" id="openfile" accept=".json,application/json,.studioparts" hidden>');
document.body.appendChild(fileInput);
fileInput.addEventListener('change', async () => {
  const f = fileInput.files[0]; fileInput.value = ''; if (!f) return;
  try {
    const d = parseProject(await f.text());
    doc = d; sel = []; commit(); focusOn([]); toast(`Opened "${d.name}"`);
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
  try { await navigator.clipboard.writeText(text); toast('Roblox script copied. Paste it into the Studio command bar.'); return; } catch { /* fall through */ }
  const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
  ta.remove();
  if (ok) toast('Roblox script copied. Paste it into the Studio command bar.'); else viewScript();
}
function viewScript() {
  const text = buildScript(doc);
  const w = el(`<div><textarea readonly spellcheck="false"></textarea><div class="btns"><button class="btn pri" id="cp">Copy script</button><button class="btn" id="sa">Select all</button></div>
  <p class="note">In Studio open View &gt; Command Bar, paste, press Enter.</p></div>`);
  const ta = $('textarea', w); ta.value = text;
  $('#cp', w).onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); document.execCommand('copy'); toast('Copied'); } };
  $('#sa', w).onclick = () => { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); };
  openModal('Roblox command bar script', w);
}

/* ---- settings ---- */
function openSettings() {
  const w = el('<div></div>');
  const slider = (label, key, min, max, step, show = v => fmt(v)) => {
    const r = el(`<div class="setrow"><label><span>${label}</span><b></b></label><input type="range" min="${min}" max="${max}" step="${step}"></div>`);
    const i = $('input', r), b = $('b', r); i.value = settings[key]; b.textContent = show(settings[key]);
    i.oninput = () => { settings[key] = +i.value; b.textContent = show(settings[key]); saveSettings(); renderDock(); invalidate(); };
    w.appendChild(r);
  };
  const stepRow = (label, key, unit) => {
    const r = el(`<div class="setrow"><label><span>${label}</span><b>${unit}</b></label><div class="fr"><div class="fld"><input type="text" inputmode="text"></div></div><p class="note" style="margin:0 0 6px">0 = free, no snapping</p></div>`);
    const i = $('input', r); i.value = fmt(settings[key]);
    i.onchange = () => { const v = parseFloat(i.value.replace(',', '.')); if (isFinite(v) && v >= 0) settings[key] = v; i.value = fmt(settings[key]); saveSettings(); renderDock(); };
    w.appendChild(r);
  };
  w.appendChild(el('<p class="note" style="margin:0 0 4px">Movement detail</p>'));
  stepRow('Move snap', 'moveStep', 'studs');
  stepRow('Rotate snap', 'rotStep', 'degrees');
  stepRow('Scale snap', 'scaleStep', 'studs');
  slider('Drag sensitivity', 'sens', 0.1, 2, 0.05, v => v.toFixed(2) + '×');
  slider('Fine mode sensitivity', 'fine', 0.02, 0.5, 0.01, v => v.toFixed(2) + '×');
  slider('Handle size', 'handle', 0.7, 1.8, 0.05, v => v.toFixed(2) + '×');
  slider('Orbit speed', 'orbit', 0.3, 2.5, 0.05, v => v.toFixed(2) + '×');
  slider('Pan speed', 'pan', 0.3, 2.5, 0.05, v => v.toFixed(2) + '×');
  const g = el('<div class="setrow"><div class="tg"><button class="tgl" id="sg"></button><button class="tgl" id="ss"></button></div></div>');
  const sg = $('#sg', g), ss = $('#ss', g);
  const paint = () => { sg.textContent = 'Grid ' + (settings.grid ? 'on' : 'off'); sg.classList.toggle('on', settings.grid); ss.textContent = settings.space === 'local' ? 'Local axes' : 'World axes'; ss.classList.toggle('on', settings.space === 'local'); };
  paint();
  sg.onclick = () => { settings.grid = !settings.grid; saveSettings(); paint(); invalidate(); };
  ss.onclick = () => { settings.space = settings.space === 'local' ? 'world' : 'local'; saveSettings(); paint(); refreshUI(); invalidate(); };
  w.appendChild(g);
  const rs = el('<div class="btns"><button class="btn">Reset to defaults</button></div>');
  $('button', rs).onclick = () => { settings = { ...DEF }; saveSettings(); closeModal(); refreshUI(); renderDock(); invalidate(); toast('Settings reset'); };
  w.appendChild(rs);
  openModal('Settings', w);
}

/* ============================== dock (steps + nudge) ============================== */
const dock = $('#dock');
const PRESETS = { move: [0, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8], rotate: [0, 1, 5, 15, 22.5, 30, 45, 90], scale: [0, 0.05, 0.1, 0.25, 0.5, 1, 2, 4] };
const KEYS = { move: 'moveStep', rotate: 'rotStep', scale: 'scaleStep' };
function renderDock() {
  if (tool === 'select') { dock.hidden = true; return; }
  dock.hidden = false; dock.classList.toggle('min', !settings.dock);
  const key = KEYS[tool], unit = tool === 'rotate' ? '°' : ' studs';
  dock.innerHTML = `<div class="dh"><span>${tool} · snap ${settings[key] ? fmt(settings[key]) + unit : 'free'}${tool !== 'scale' ? ' · ' + settings.space : ''}</span><button aria-label="Toggle">${settings.dock ? '▾' : '▴'}</button></div>
  <div class="chips"></div><div class="nudge"></div>`;
  $('.dh button', dock).onclick = () => { settings.dock = !settings.dock; saveSettings(); renderDock(); };
  const chips = $('.chips', dock);
  PRESETS[tool].forEach(v => {
    const c = el(`<button class="chip ${settings[key] === v ? 'on' : ''}">${v === 0 ? 'Free' : fmt(v)}</button>`);
    c.onclick = () => { settings[key] = v; saveSettings(); renderDock(); };
    chips.appendChild(c);
  });
  const ci = el('<input type="text" placeholder="custom">'); ci.value = PRESETS[tool].includes(settings[key]) ? '' : fmt(settings[key]);
  ci.onchange = () => { const v = parseFloat(ci.value.replace(',', '.')); if (isFinite(v) && v >= 0) { settings[key] = v; saveSettings(); } renderDock(); };
  chips.appendChild(ci);
  const nu = $('.nudge', dock);
  [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]].forEach(([a, d]) => {
    const b = el(`<button class="nb ${'xyz'[a]}">${AXN[a]}${d > 0 ? '+' : '−'}</button>`);
    let t1 = 0, t2 = 0, did = false;
    const stop = () => { clearTimeout(t1); clearInterval(t2); if (did) { did = false; commit(); } };
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); nudge(a, d); did = true; t1 = setTimeout(() => { t2 = setInterval(() => nudge(a, d), 90); }, 380); });
    b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop);
    nu.appendChild(b);
  });
}

/* ============================== rail ============================== */
const rail = $('#rail');
function buildRail() {
  const mk = (id, ic, fn) => { const b = el(`<button class="rbtn" data-id="${id}" aria-label="${id}">${icon(ic)}</button>`); b.addEventListener('click', fn); rail.appendChild(b); return b; };
  mk('multi', 'multi', () => { multi = !multi; refreshUI(); toast(multi ? 'Multi-select on: tap parts to add or remove' : 'Multi-select off'); });
  mk('fine', 'fine', () => { fineOn = !fineOn; refreshUI(); toast(fineOn ? `Fine mode: drags are ${settings.fine}× speed` : 'Fine mode off'); });
  mk('focus', 'focus', () => focusOn(selNodes()));
  mk('view', 'view', cycleView);
}

/* ============================== explorer ============================== */
function renderExplorer() {
  const ex = $('#explorer');
  ex.innerHTML = `<div class="ph"><span>Explorer · ${doc.nodes.length}</span><button id="selall">Select all</button></div><div id="list"></div>`;
  $('#selall', ex).onclick = () => setSel(doc.nodes.map(n => n.id));
  const list = $('#list', ex);
  if (!doc.nodes.length) { list.innerHTML = '<div class="empty">Empty project. Tap Part in the toolbar to insert your first shape.</div>'; return; }
  doc.nodes.forEach(n => {
    const r = el(`<div class="row ${sel.includes(n.id) ? 'sel' : ''} ${sel[0] === n.id && sel.length > 1 ? 'prim' : ''}">${icon(n.type === 'union' ? (n.op === 'intersect' ? 'intersect' : 'union') : n.shape)}<span class="nm"></span>${n.negated ? '<span class="tag neg">negated</span>' : ''}${n.type === 'union' ? `<span class="tag">${n.children.length}</span>` : ''}</div>`);
    $('.nm', r).textContent = n.name || n.shape;
    r.addEventListener('click', e => { (multi || e.shiftKey || e.ctrlKey || e.metaKey) ? toggleSel(n.id) : setSel([n.id]); });
    list.appendChild(r);
  });
}

/* ============================== properties ============================== */
const PALETTE = ['#f2f3f3', '#a3a2a5', '#635f62', '#1b2a35', '#c4281c', '#da8541', '#f5cd30', '#4b974b', '#287f47', '#0d69ac', '#75b5e5', '#7c5c46', '#e8bac8', '#6b327c', '#cdb27a', '#2e2e2e'];
let propFns = [];
let refreshPending = false;
const eulerOf = n => new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(n.q), 'YXZ');

function field(label, cls, get, set, stepFn, enabled = () => true, commitAfter = true) {
  const f = el(`<div class="fld"><div class="lb ${cls}">${label}</div><input type="text" autocomplete="off" autocorrect="off" spellcheck="false"></div>`);
  const input = $('input', f), lb = $('.lb', f);
  const refresh = () => { f.classList.toggle('off', !enabled()); if (document.activeElement !== input && primary()) input.value = fmt(get()); };
  input.addEventListener('focus', () => setTimeout(() => input.select(), 0));
  input.addEventListener('change', () => { const v = parseFloat(input.value.replace(',', '.')); if (isFinite(v)) { set(v); updateTransforms(); commit(); } else input.value = fmt(get()); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  let sx = 0, sv = 0, active = false, moved = false;
  lb.addEventListener('pointerdown', e => { e.preventDefault(); lb.setPointerCapture(e.pointerId); sx = e.clientX; sv = get(); active = true; moved = false; });
  lb.addEventListener('pointermove', e => {
    if (!active) return; const steps = Math.trunc((e.clientX - sx) / 6); if (!steps && !moved) return; moved = true;
    set(sv + steps * stepFn()); updateTransforms(); invalidate(); input.value = fmt(get()); showHud(`${label} ${fmt(get())}`);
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
  if (!p) { root.appendChild(el('<div class="empty">Nothing selected.<br>Tap a part in the viewport or in the Explorer. Turn on multi-select (left rail) to pick several.</div>')); return; }
  const single = sel.length === 1;
  const grp = (t) => { const g = el(`<div class="grp"><h4>${t}</h4></div>`); root.appendChild(g); return g; };
  const row3 = (g, cls, mk) => { const r = el('<div class="fr"></div>'); [0, 1, 2].forEach(i => r.appendChild(mk(i))); g.appendChild(r); };

  const g0 = grp(sel.length > 1 ? `${sel.length} selected` : p.type === 'union' ? (p.op === 'intersect' ? 'Intersection' : 'Union') : p.shape);
  const nm = el('<input class="txt" type="text" maxlength="60" autocomplete="off">'); nm.value = p.name || '';
  nm.disabled = !single; nm.style.opacity = single ? 1 : .4;
  nm.onchange = () => { p.name = nm.value.trim() || p.shape || 'Part'; commit(); };
  nm.onkeydown = e => { if (e.key === 'Enter') nm.blur(); };
  g0.appendChild(nm);

  const gp = grp('Position');
  row3(gp, '', i => field(AXN[i], 'xyz'[i], () => primary().pos[i], v => setPos(i, v), posStep));
  const gr = grp('Rotation (deg)');
  row3(gr, '', i => field(AXN[i], 'xyz'[i], () => THREE.MathUtils.radToDeg([eulerOf(primary()).x, eulerOf(primary()).y, eulerOf(primary()).z][i]), v => setRot(i, v), rotStepF, () => single));
  const gs = grp(p.type === 'part' ? 'Size (studs)' : 'Size');
  if (p.type === 'part') row3(gs, '', i => field(AXN[i], 'xyz'[i], () => primary().size[i], v => setSize(i, v), sclStep, () => single));
  else { const b = localBox(p).getSize(new THREE.Vector3()); gs.appendChild(el(`<div class="note" style="margin:0 0 8px">${fmt(b.x)} × ${fmt(b.y)} × ${fmt(b.z)}. Unions can't be resized. Separate them to edit the parts.</div>`)); }

  const ga = grp('Appearance');
  const sw = el('<div class="sw"></div>');
  PALETTE.forEach(c => { const b = el(`<button style="background:${c}" aria-label="${c}"></button>`); b.onclick = () => { selNodes().forEach(n => { n.color = c; }); commit(); renderProps(); }; if (p.color.toLowerCase() === c) b.classList.add('on'); sw.appendChild(b); });
  const ci = el('<input type="color">'); ci.value = p.color;
  ci.oninput = () => { selNodes().forEach(n => { n.color = ci.value; }); syncScene(); };
  ci.onchange = () => { commit(); };
  sw.appendChild(ci); ga.appendChild(sw);
  const ms = el('<select class="txt"></select>');
  Object.keys(MATERIALS).forEach(m => ms.appendChild(el(`<option ${m === p.material ? 'selected' : ''}>${m}</option>`)));
  ms.onchange = () => { selNodes().forEach(n => { n.material = ms.value; }); commit(); };
  ga.appendChild(ms);
  const tr = el('<div class="fr"></div>');
  tr.appendChild(field('T', '', () => primary().transparency || 0, v => { const c = Math.min(1, Math.max(0, v)); selNodes().forEach(n => { n.transparency = c; }); syncScene(); }, () => 0.05));
  ga.appendChild(tr);

  const gt = grp('Behavior');
  const tg = el('<div class="tg"></div>');
  const tgl = (label, key) => { const b = el(`<button class="tgl ${p[key] ? 'on' : ''}">${label}</button>`); b.onclick = () => { const v = !p[key]; selNodes().forEach(n => { n[key] = v; }); commit(); renderProps(); }; tg.appendChild(b); };
  tgl('Anchored', 'anchored'); tgl('CanCollide', 'canCollide'); tgl('Negated', 'negated');
  gt.appendChild(tg);
  refreshProps();
}
function refreshProps() { propFns.forEach(f => f()); }

/* ============================== refresh ============================== */
function refreshUI(selectionChanged) {
  RB.forEach(b => {
    const id = b.dataset.id, ns = selNodes();
    if (id.startsWith('t-')) b.classList.toggle('on', id === 't-' + tool);
    if (id === 'space') { b.lastChild.textContent = settings.space === 'local' ? 'Local' : 'World'; b.classList.toggle('on', settings.space === 'local'); }
    const dis = { union: sel.length < 2, intersect: sel.length < 2, separate: !ns.some(n => n.type === 'union'), negate: !ns.length, dup: !ns.length, del: !ns.length, undo: !past.length, redo: !future.length }[id];
    if (dis !== undefined) b.toggleAttribute('disabled', dis);
    if (id === 'negate') b.classList.toggle('on', !!ns.length && ns.every(n => n.negated));
    if (id === 'panel') b.classList.toggle('on', settings.panel);
  });
  $('#rail [data-id=multi]').classList.toggle('on', multi);
  $('#rail [data-id=fine]').classList.toggle('on', fineOn);
  $('#side').classList.toggle('hidden', !settings.panel);
  renderExplorer(); renderDock(); renderProps();
  invalidate();
}

/* ============================== keyboard ============================== */
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !modal.hidden) { closeModal(); return; }
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && k === 'y') { e.preventDefault(); redo(); }
  else if (mod && k === 'd') { e.preventDefault(); duplicateSel(); }
  else if (mod && k === 'a') { e.preventDefault(); setSel(doc.nodes.map(n => n.id)); }
  else if (mod && k === 'u') { e.preventDefault(); doUnion('union'); }
  else if (k === 'delete' || k === 'backspace') deleteSel();
  else if (k === '1' || k === 'q') setTool('select'); else if (k === '2' || k === 'w') setTool('move');
  else if (k === '3' || k === 'r') setTool('scale'); else if (k === '4' || k === 'e') setTool('rotate');
  else if (k === 'f') focusOn(selNodes());
  else if (k === 'escape') { if (!modal.hidden) closeModal(); else if (!pop.hidden) closePop(); else setSel([]); }
});

/* ============================== boot ============================== */
function boot() {
  buildRibbon(); buildRail();
  const saved = safeJSON(localStorage.getItem('sp.doc'), null);
  if (saved && Array.isArray(saved.nodes)) { try { doc = parseProject(JSON.stringify({ format: 'studio-parts', name: saved.name, nodes: saved.nodes })); } catch { /* ignore */ } }
  lastSnap = snapshot();
  resize(); applyCam(); syncScene(); refreshUI();
  if (doc.nodes.length) focusOn([]);
  requestAnimationFrame(frame);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
window.__app = { get doc() { return doc; }, get sel() { return sel; }, addPart, doUnion, doSeparate, doNegate, setSel, undo, redo, copyScript, buildScript: () => buildScript(doc), orbit, setTool, settings, commit, cam, scene, objs };
boot();
