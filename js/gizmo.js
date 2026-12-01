// Touch-friendly transform gizmo (move / rotate / scale) rendered on top of the scene.
import * as THREE from 'three';

export const AXIS_COLORS = [0xf0543c, 0x58d26b, 0x3f8cff];
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
const vis = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, opacity, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
});

function orientAxis(obj, i) { // object built along +Y -> point along axis i
  if (i === 0) obj.rotation.z = -Math.PI / 2;
  else if (i === 2) obj.rotation.x = Math.PI / 2;
}

export function createGizmo() {
  const root = new THREE.Group();
  const groups = { move: new THREE.Group(), rotate: new THREE.Group(), scale: new THREE.Group() };
  Object.values(groups).forEach(g => { g.visible = false; root.add(g); });
  const all = [];

  function handle(group, kind, axis, sign, visuals, hitMesh) {
    const h = { kind, axis, sign, node: new THREE.Group(), visuals: [], hit: hitMesh };
    visuals.forEach(v => { v.renderOrder = 10; h.node.add(v); h.visuals.push(v); });
    hitMesh.userData.handle = h;
    h.node.add(hitMesh);
    group.add(h.node);
    h.group = group;
    all.push(h);
    return h;
  }

  // ----- move -----
  for (let i = 0; i < 3; i++) {
    const col = AXIS_COLORS[i];
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 10), vis(col));
    shaft.position.y = 0.46;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 16), vis(col));
    cone.position.y = 0.97;
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.2, 8), hitMat);
    hit.position.y = 0.65;
    const h = handle(groups.move, 'axis', i, 1, [shaft, cone], hit);
    orientAxis(h.node, i);
  }
  for (let k = 0; k < 3; k++) {
    const col = AXIS_COLORS[k];
    const sq = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), vis(col, 0.5));
    const hit = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), hitMat);
    const h = handle(groups.move, 'plane', k, 1, [sq], hit);
    if (k === 0) { sq.rotation.y = hit.rotation.y = Math.PI / 2; h.node.position.set(0, 0.5, 0.5); }
    if (k === 1) { sq.rotation.x = hit.rotation.x = Math.PI / 2; h.node.position.set(0.5, 0, 0.5); }
    if (k === 2) { h.node.position.set(0.5, 0.5, 0); }
  }

  // ----- rotate -----
  for (let k = 0; k < 3; k++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.022, 8, 96), vis(AXIS_COLORS[k]));
    const hit = new THREE.Mesh(new THREE.TorusGeometry(1, 0.15, 8, 48), hitMat);
    if (k === 0) { ring.rotation.y = hit.rotation.y = Math.PI / 2; }
    if (k === 1) { ring.rotation.x = hit.rotation.x = Math.PI / 2; }
    handle(groups.rotate, 'ring', k, 1, [ring], hit);
  }

  // ----- scale (positions set per frame) -----
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) {
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), vis(AXIS_COLORS[i]));
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), hitMat);
    handle(groups.scale, 'face', i, s, [cube], hit);
  }

  const hitsByTool = {};
  for (const t of Object.keys(groups)) hitsByTool[t] = all.filter(h => h.group === groups[t]).map(h => h.hit);

  return {
    root, groups, all, AXES,
    show(tool) { for (const t in groups) groups[t].visible = t === tool; },
    hits(tool) { return hitsByTool[tool] || []; },
    // while dragging only the grabbed handle is shown
    focus(h) { all.forEach(x => { x.node.visible = !h || x === h; }); },
    placeScale(size, s) { // size = object size in world units, s = gizmo scale
      all.filter(h => h.kind === 'face').forEach(h => {
        const d = (size[h.axis] / 2) / s + 0.28;
        h.node.position.set(0, 0, 0);
        h.node.position.setComponent(h.axis, d * h.sign);
      });
    },
  };
}
