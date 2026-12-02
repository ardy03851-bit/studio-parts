// Data model + solid modelling (CSG) + geometric helpers for Studio Parts.
import * as THREE from 'three';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

export const SHAPES = {
  Block: { size: [4, 1, 2], label: 'Block' },
  Sphere: { size: [2, 2, 2], label: 'Sphere' },
  Cylinder: { size: [2, 2, 2], label: 'Cylinder' },
  Wedge: { size: [2, 2, 4], label: 'Wedge' },
  CornerWedge: { size: [2, 2, 2], label: 'Corner Wedge' },
};

// Roblox Enum.Material name -> [roughness, metalness]
export const MATERIALS = {
  Plastic: [0.55, 0], SmoothPlastic: [0.3, 0], Neon: [0.5, 0], Metal: [0.35, 0.9],
  DiamondPlate: [0.35, 0.8], CorrodedMetal: [0.7, 0.6], Foil: [0.2, 1], Wood: [0.85, 0],
  WoodPlanks: [0.85, 0], Concrete: [0.95, 0], Brick: [0.9, 0], Granite: [0.8, 0],
  Marble: [0.25, 0], Slate: [0.85, 0], Cobblestone: [0.9, 0], Sand: [1, 0],
  Grass: [1, 0], Ice: [0.1, 0], Glass: [0.05, 0], Fabric: [1, 0],
};

export const MIN_SIZE = 0.05;
let counter = 0;
export const uid = () => 'n' + (++counter).toString(36) + Math.random().toString(36).slice(2, 6);

export function newPart(shape, pos) {
  return {
    id: uid(), type: 'part', shape, name: shape === 'CornerWedge' ? 'CornerWedge' : shape === 'Block' ? 'Part' : shape,
    pos: pos ? pos.slice() : [0, 0, 0], q: [0, 0, 0, 1], size: SHAPES[shape].size.slice(),
    color: '#a3a2a5', material: 'Plastic', transparency: 0, anchored: true, canCollide: true,
    negated: false, locked: false, hidden: false,
  };
}

// ---------- unit geometries ----------
function poly(faces) {
  const pos = [], nor = [], uv = [];
  const c = new THREE.Vector3(); let n = 0;
  faces.forEach(f => f.forEach(v => { c.add(new THREE.Vector3(...v)); n++; }));
  c.multiplyScalar(1 / n);
  for (let f of faces) {
    const V = f.map(v => new THREE.Vector3(...v));
    let nm = new THREE.Vector3().subVectors(V[1], V[0]).cross(new THREE.Vector3().subVectors(V[2], V[0])).normalize();
    if (nm.dot(new THREE.Vector3().subVectors(V[0], c)) < 0) { V.reverse(); nm.negate(); }
    for (let i = 1; i < V.length - 1; i++) {
      for (const v of [V[0], V[i], V[i + 1]]) { pos.push(v.x, v.y, v.z); nor.push(nm.x, nm.y, nm.z); uv.push(0, 0); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

const unitCache = {};
export function unitGeo(shape) {
  if (unitCache[shape]) return unitCache[shape];
  let g;
  if (shape === 'Block') g = new THREE.BoxGeometry(1, 1, 1);
  else if (shape === 'Sphere') g = new THREE.SphereGeometry(0.5, 40, 24);
  else if (shape === 'Cylinder') { g = new THREE.CylinderGeometry(0.5, 0.5, 1, 40); g.rotateZ(-Math.PI / 2); }
  else if (shape === 'Wedge') {
    // slope rises toward +Z (Roblox WedgePart: vertical wall at the back)
    const a = [-.5, -.5, -.5], b = [.5, -.5, -.5], c = [.5, -.5, .5], d = [-.5, -.5, .5];
    const e = [-.5, .5, .5], f = [.5, .5, .5];
    g = poly([[a, b, c, d], [d, c, f, e], [a, b, f, e], [a, d, e], [b, c, f]]);
  } else if (shape === 'CornerWedge') {
    const a = [-.5, -.5, -.5], b = [.5, -.5, -.5], c = [.5, -.5, .5], d = [-.5, -.5, .5], t = [.5, .5, .5];
    g = poly([[a, b, c, d], [b, c, t], [d, c, t], [a, b, t], [a, d, t]]);
  }
  g.computeBoundingBox();
  unitCache[shape] = g;
  return g;
}

// ---------- matrices ----------
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1);
export function nodeMatrix(n, withScale = false) {
  _p.fromArray(n.pos); _q.fromArray(n.q);
  if (withScale && n.type === 'part') _s.fromArray(n.size); else _s.set(1, 1, 1);
  return new THREE.Matrix4().compose(_p, _q, _s);
}
const round = v => Math.round(v * 1e6) / 1e6;
function decompose(m) {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  return { pos: [round(p.x), round(p.y), round(p.z)], q: [q.x, q.y, q.z, q.w] };
}

// ---------- CSG ----------
const evaluator = new Evaluator();
evaluator.useGroups = false;
const ucache = new Map();

export function structKey(n) {
  return JSON.stringify([n.op, n.children.map(c => [c.type === 'part' ? c.shape : 'U', c.pos, c.q,
    c.type === 'part' ? c.size : structKey(c), c.negated ? 1 : 0])]);
}

function childGeometry(c) {
  const g = c.type === 'part' ? unitGeo(c.shape).clone() : unionGeo(c).clone();
  g.applyMatrix4(nodeMatrix(c, true));
  return g;
}

export function unionGeo(n) {
  // Per-node cache: union children are immutable after creation (makeUnion builds them once,
  // separate/mirror deep-clone), so keying on the children array identity is safe. This is a
  // non-enumerable field, so it never leaks into serialize()/cloneNode() JSON round-trips.
  const kids = n.children;
  const nc = n.__ugc;
  if (nc && nc.kids === kids) return nc.geo;
  const remember = geo => {
    try { Object.defineProperty(n, '__ugc', { value: { kids, geo }, enumerable: false, writable: true, configurable: true }); } catch { /* frozen — skip */ }
    return geo;
  };
  const key = structKey(n);
  let hit = ucache.get(key);
  if (hit) return remember(hit);
  const mk = c => new Brush(childGeometry(c));
  const pos = n.children.filter(c => !c.negated), neg = n.children.filter(c => c.negated);
  let geo;
  try {
    let res = mk(pos[0]);
    for (let i = 1; i < pos.length; i++) res = evaluator.evaluate(res, mk(pos[i]), n.op === 'intersect' ? INTERSECTION : ADDITION);
    for (const c of neg) res = evaluator.evaluate(res, mk(c), SUBTRACTION);
    geo = res.geometry.clone();
  } catch (err) {
    console.error('CSG failed', err);
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  }
  geo.computeBoundingBox();
  if (!geo.boundingBox || geo.boundingBox.isEmpty()) geo.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
  if (ucache.size > 150) ucache.clear();
  ucache.set(key, geo);
  return remember(geo);
}

// local-space bounding box of a node
export function localBox(n) {
  if (n.type === 'part') {
    const h = n.size.map(v => v / 2);
    return new THREE.Box3(new THREE.Vector3(-h[0], -h[1], -h[2]), new THREE.Vector3(h[0], h[1], h[2]));
  }
  return unionGeo(n).boundingBox.clone();
}

export function worldBox(n, parentMatrix) {
  const b = localBox(n), m = (parentMatrix || new THREE.Matrix4()).clone().multiply(nodeMatrix(n));
  const out = new THREE.Box3();
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z])
    out.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(m));
  return out;
}

export function selectionWorldBox(nodes) {
  const out = new THREE.Box3();
  for (const n of nodes) out.union(worldBox(n));
  return out;
}

// Oriented bounding box in world space
export function worldOBB(n) {
  const b = localBox(n);
  const lc = b.getCenter(new THREE.Vector3());
  const half = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const q = new THREE.Quaternion().fromArray(n.q);
  const center = lc.clone().applyQuaternion(q).add(new THREE.Vector3().fromArray(n.pos));
  const axes = [
    new THREE.Vector3(1, 0, 0).applyQuaternion(q),
    new THREE.Vector3(0, 1, 0).applyQuaternion(q),
    new THREE.Vector3(0, 0, 1).applyQuaternion(q),
  ];
  return { center, half, axes, q };
}

// Exact support interval [min, max] of a node's geometry projected onto a unit world direction `dir`.
// Works accurately for Blocks, Spheres, Cylinders, Wedges, CornerWedges, and Unions at any rotation.
export function projectNodeAlongDir(n, dir) {
  const d = dir.clone().normalize();
  const pos = new THREE.Vector3().fromArray(n.pos);
  const q = new THREE.Quaternion().fromArray(n.q);
  const invQ = q.clone().invert();
  const localDir = d.clone().applyQuaternion(invQ);
  const originProj = pos.dot(d);

  if (n.type === 'part') {
    const [sx, sy, sz] = n.size;
    if (n.shape === 'Block') {
      const ext = Math.abs(localDir.x) * sx * 0.5 + Math.abs(localDir.y) * sy * 0.5 + Math.abs(localDir.z) * sz * 0.5;
      return { min: originProj - ext, max: originProj + ext };
    }
    if (n.shape === 'Sphere') {
      const ext = Math.hypot(localDir.x * sx * 0.5, localDir.y * sy * 0.5, localDir.z * sz * 0.5);
      return { min: originProj - ext, max: originProj + ext };
    }
    if (n.shape === 'Cylinder') {
      // Cylinder axis is local X
      const ext = Math.abs(localDir.x) * sx * 0.5 + Math.hypot(localDir.y * sy * 0.5, localDir.z * sz * 0.5);
      return { min: originProj - ext, max: originProj + ext };
    }
    // Wedge / CornerWedge: exact over unit vertices scaled by size
    const g = unitGeo(n.shape);
    const pa = g.attributes.position;
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < pa.count; i++) {
      const p = pa.getX(i) * sx * localDir.x + pa.getY(i) * sy * localDir.y + pa.getZ(i) * sz * localDir.z;
      if (p < mn) mn = p;
      if (p > mx) mx = p;
    }
    return { min: originProj + mn, max: originProj + mx };
  }

  // Union: exact over union geometry vertices
  const g = unionGeo(n);
  const pa = g.attributes.position;
  if (!pa || pa.count === 0) return { min: originProj, max: originProj };
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < pa.count; i++) {
    const p = pa.getX(i) * localDir.x + pa.getY(i) * localDir.y + pa.getZ(i) * localDir.z;
    if (p < mn) mn = p;
    if (p > mx) mx = p;
  }
  return { min: originProj + mn, max: originProj + mx };
}

// ---------- operations ----------
export function cloneNode(n, fresh = true) {
  const c = JSON.parse(JSON.stringify(n));
  if (fresh) { c.id = uid(); }
  return c;
}

export function makeUnion(nodes, op) {
  const positives = nodes.filter(n => !n.negated);
  if (nodes.length < 2 || !positives.length) return null;
  const box = new THREE.Box3();
  nodes.forEach(n => box.union(worldBox(n)));
  const center = box.getCenter(new THREE.Vector3());
  const first = positives[0];
  const pivot = new THREE.Matrix4().compose(center, new THREE.Quaternion().fromArray(first.q), new THREE.Vector3(1, 1, 1));
  const inv = pivot.clone().invert();
  const children = nodes.map(n => {
    const c = cloneNode(n, false);
    delete c.id;
    const rel = inv.clone().multiply(nodeMatrix(n));
    Object.assign(c, decompose(rel));
    return c;
  });
  return {
    id: uid(), type: 'union', op, name: op === 'intersect' ? 'Intersection' : 'Union',
    pos: [round(center.x), round(center.y), round(center.z)], q: first.q.slice(),
    children, color: first.color, material: first.material, transparency: first.transparency,
    anchored: first.anchored, canCollide: first.canCollide, negated: false, locked: false, hidden: false,
  };
}

export function separate(u) {
  const pm = nodeMatrix(u);
  return u.children.map(c => {
    const n = cloneNode(c, true);
    Object.assign(n, decompose(pm.clone().multiply(nodeMatrix(c))));
    if (!n.name) n.name = n.type === 'union' ? 'Union' : n.shape;
    if (n.locked === undefined) n.locked = false;
    if (n.hidden === undefined) n.hidden = false;
    return n;
  });
}

// ---------- file ----------
export function serialize(doc) {
  return JSON.stringify({ format: 'studio-parts', version: 1, name: doc.name, nodes: doc.nodes }, null, 1);
}
export function parseProject(text) {
  const d = JSON.parse(text);
  if (!d || d.format !== 'studio-parts' || !Array.isArray(d.nodes)) throw new Error('Not a project file');
  const fix = n => {
    if (!Array.isArray(n.pos) || !Array.isArray(n.q)) throw new Error('Bad node');
    if (n.locked === undefined) n.locked = false;
    if (n.hidden === undefined) n.hidden = false;
    if (n.type === 'union') { if (!Array.isArray(n.children)) throw new Error('Bad union'); n.children.forEach(fix); }
    else if (!SHAPES[n.shape] || !Array.isArray(n.size)) throw new Error('Bad part');
    return n;
  };
  d.nodes.forEach(n => { fix(n); if (!n.id) n.id = uid(); });
  return { name: String(d.name || 'Model'), nodes: d.nodes };
}
