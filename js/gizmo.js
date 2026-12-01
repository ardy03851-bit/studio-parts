// Custom iPad-first Roblox Studio-style transform gizmo (move / rotate / scale) rendered on top of the scene.
import * as THREE from 'three';

export const AXIS_COLORS = [0xf0543c, 0x58d26b, 0x3f8cff];
export const AXIS_BRIGHT = [0xff7a66, 0x7ef08f, 0x70adff];
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

const hitMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
const vis = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, opacity, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
});

function orientAxis(obj, i, sign = 1) { // object built along +Y -> point along sign * axis i
  obj.rotation.set(0, 0, 0);
  if (i === 0) obj.rotation.z = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
  else if (i === 1) obj.rotation.z = sign > 0 ? 0 : Math.PI;
  else if (i === 2) obj.rotation.x = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
}

export function createGizmo() {
  const root = new THREE.Group();
  const groups = { move: new THREE.Group(), rotate: new THREE.Group(), scale: new THREE.Group() };
  Object.values(groups).forEach(g => { g.visible = false; root.add(g); });
  const all = [];
  let style = 'studio'; // 'studio' (bidirectional handles outside bounds) | 'compact' (3 arrows at pivot)
  let touchPad = 1.25;

  function handle(group, kind, axis, sign, visuals, hitMesh, baseOp = 1) {
    const h = {
      kind, axis, sign, node: new THREE.Group(), visuals: [], hit: hitMesh,
      baseOp, group, baseColor: axis >= 0 ? AXIS_COLORS[axis] : 0xffffff,
      brightColor: axis >= 0 ? AXIS_BRIGHT[axis] : 0xffffff,
    };
    visuals.forEach(v => {
      v.renderOrder = 10;
      v.traverse(o => {
        if (o.material) {
          o.userData.baseOp = o.material.opacity;
          if (o.material.color) o.userData.baseHex = o.material.color.getHex();
        }
      });
      h.node.add(v); h.visuals.push(v);
    });
    hitMesh.userData.handle = h;
    h.node.add(hitMesh);
    group.add(h.node);
    all.push(h);
    return h;
  }

  // ----- MOVE: bidirectional (+ and -) axis arrows -----
  for (let i = 0; i < 3; i++) {
    for (const s of [1, -1]) {
      const col = AXIS_COLORS[i];
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.62, 12), vis(col));
      shaft.position.y = 0.34;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.34, 18), vis(col));
      cone.position.y = 0.78;
      // Subtle ring collar at base of cone for crisp Studio feel
      const collar = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.125, 18), vis(0xffffff, 0.25));
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.61;
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.15, 10), hitMat);
      hit.position.y = 0.56;
      const h = handle(groups.move, 'axis', i, s, [shaft, cone, collar], hit, 1);
      orientAxis(h.node, i, s);
    }
  }

  // ----- MOVE: planar handles (XY, XZ, YZ) -----
  for (let k = 0; k < 3; k++) {
    const col = AXIS_COLORS[k];
    const sqGeo = new THREE.PlaneGeometry(0.32, 0.32);
    const sq = new THREE.Mesh(sqGeo, vis(col, 0.36));
    const border = new THREE.LineSegments(new THREE.EdgesGeometry(sqGeo), new THREE.LineBasicMaterial({
      color: col, transparent: true, opacity: 0.9, depthTest: false,
    }));
    const hit = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.52), hitMat);
    const h = handle(groups.move, 'plane', k, 1, [sq, border], hit, 0.36);
    if (k === 0) { sq.rotation.y = border.rotation.y = hit.rotation.y = Math.PI / 2; h.node.position.set(0, 0.44, 0.44); }
    if (k === 1) { sq.rotation.x = border.rotation.x = hit.rotation.x = Math.PI / 2; h.node.position.set(0.44, 0, 0.44); }
    if (k === 2) { h.node.position.set(0.44, 0.44, 0); }
  }

  // ----- MOVE: center free-horizontal drag orb -----
  {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), vis(0xe8f4ff, 0.9));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.175, 24), vis(0x0d99ff, 0.7));
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), hitMat);
    const h = handle(groups.move, 'center', -1, 1, [orb, ring], hit, 0.9);
    h.billboard = ring;
  }

  // ----- ROTATE: rings + tick marks + live angle arc -----
  const arcGroup = new THREE.Group();
  arcGroup.visible = false;
  groups.rotate.add(arcGroup);
  let arcMesh = null, arcLine = null;

  for (let k = 0; k < 3; k++) {
    const col = AXIS_COLORS[k];
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.032, 10, 96), vis(col));
    // Subtle 15-degree tick marks on the ring
    const tickPts = [];
    for (let deg = 0; deg < 360; deg += 15) {
      const a = THREE.MathUtils.degToRad(deg);
      const r0 = deg % 45 === 0 ? 0.94 : 0.99;
      const r1 = 1.05;
      tickPts.push(new THREE.Vector3(Math.cos(a) * r0, Math.sin(a) * r0, 0));
      tickPts.push(new THREE.Vector3(Math.cos(a) * r1, Math.sin(a) * r1, 0));
    }
    const ticks = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(tickPts),
      new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.45, depthTest: false })
    );
    const hit = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.2, 10, 48), hitMat);
    if (k === 0) { ring.rotation.y = ticks.rotation.y = hit.rotation.y = Math.PI / 2; }
    if (k === 1) { ring.rotation.x = ticks.rotation.x = hit.rotation.x = Math.PI / 2; }
    handle(groups.rotate, 'ring', k, 1, [ring, ticks], hit, 1);
  }

  // ----- SCALE: chunky Studio spheres + connecting stems on all 6 faces -----
  for (let i = 0; i < 3; i++) {
    for (const s of [1, -1]) {
      const col = AXIS_COLORS[i];
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.145, 20, 16), vis(col));
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), vis(0xffffff, 0.55));
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.28, 8), vis(col, 0.8));
      stem.position.y = -0.18;
      const stemHolder = new THREE.Group();
      stemHolder.add(stem);
      orientAxis(stemHolder, i, s);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), hitMat);
      handle(groups.scale, 'face', i, s, [sphere, inner, stemHolder], hit, 1);
    }
  }

  const hitsByTool = {};
  function rebuildHitCache() {
    for (const t of Object.keys(groups)) {
      hitsByTool[t] = all.filter(h => h.group === groups[t] && h.node.visible).map(h => h.hit);
    }
  }

  function applyTouchPadding() {
    for (const h of all) {
      if (h.kind === 'axis') h.hit.scale.set(touchPad, 1, touchPad);
      else if (h.kind === 'ring') {
        if (h.hit.geometry) h.hit.geometry.dispose();
        h.hit.geometry = new THREE.TorusGeometry(1.05, 0.16 * touchPad, 10, 48);
      } else h.hit.scale.setScalar(touchPad);
    }
  }
  applyTouchPadding();

  function setAngleArc(axisIdx, startAngle, deltaAngle) {
    if (arcMesh) { arcGroup.remove(arcMesh); arcMesh.geometry.dispose(); arcMesh.material.dispose(); arcMesh = null; }
    if (arcLine) { arcGroup.remove(arcLine); arcLine.geometry.dispose(); arcLine.material.dispose(); arcLine = null; }
    if (axisIdx < 0 || Math.abs(deltaAngle) < 1e-4) { arcGroup.visible = false; return; }
    arcGroup.visible = true;
    const col = AXIS_COLORS[axisIdx];
    const segs = Math.max(8, Math.ceil(Math.abs(deltaAngle) / 0.08));
    const verts = [0, 0, 0];
    const r = 1.02;
    for (let i = 0; i <= segs; i++) {
      const a = startAngle + (deltaAngle * i) / segs;
      verts.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
    const idx = [];
    for (let i = 1; i <= segs; i++) idx.push(0, i, i + 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    arcMesh = new THREE.Mesh(geo, vis(col, 0.25));
    arcMesh.renderOrder = 9;

    const linePts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(startAngle) * r, Math.sin(startAngle) * r, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(startAngle + deltaAngle) * r, Math.sin(startAngle + deltaAngle) * r, 0),
    ];
    arcLine = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(linePts),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false })
    );
    arcLine.renderOrder = 11;

    arcGroup.rotation.set(0, 0, 0);
    // Ring coordinates: u = axis (k+1)%3, v = axis (k+2)%3, normal = axis k
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), e3 = new THREE.Vector3();
    e1.setComponent((axisIdx + 1) % 3, 1);
    e2.setComponent((axisIdx + 2) % 3, 1);
    e3.setComponent(axisIdx, 1);
    arcGroup.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(e1, e2, e3));
    arcGroup.add(arcMesh, arcLine);
  }

  return {
    root, groups, all, AXES,
    show(tool) {
      for (const t in groups) groups[t].visible = t === tool;
    },
    setStyle(st) {
      style = st === 'compact' ? 'compact' : 'studio';
    },
    setTouchPadding(pad) {
      const next = Math.max(0.8, Math.min(2.2, pad || 1.25));
      if (Math.abs(next - touchPad) < 1e-4) return;
      touchPad = next;
      applyTouchPadding();
    },
    hits(tool) {
      rebuildHitCache();
      return hitsByTool[tool] || [];
    },
    // While dragging, highlight active handle and dim others so spatial context stays readable
    focus(active) {
      all.forEach(x => {
        const isActive = !active || x === active;
        if (x.kind === 'axis' && style === 'compact' && x.sign < 0) {
          x.node.visible = false;
          return;
        }
        x.node.visible = true;
        x.visuals.forEach(v => {
          v.traverse(o => {
            if (!o.material) return;
            const bOp = o.userData.baseOp !== undefined ? o.userData.baseOp : x.baseOp;
            const bHex = o.userData.baseHex !== undefined ? o.userData.baseHex : x.baseColor;
            if (!active) {
              o.material.opacity = bOp;
              if (o.material.color) o.material.color.setHex(bHex);
            } else if (isActive) {
              o.material.opacity = Math.min(1, bOp + 0.3);
              if (x.axis >= 0 && o.material.color && bHex === x.baseColor) o.material.color.setHex(x.brightColor);
            } else {
              o.material.opacity = Math.min(0.16, bOp * 0.22);
            }
          });
        });
      });
      if (!active) setAngleArc(-1, 0, 0);
    },
    placeMove(extents, s, camQuat) {
      // extents = half-size [hx, hy, hz] along gizmo axes in world units, s = gizmo scale
      all.forEach(h => {
        if (h.group !== groups.move) return;
        if (h.kind === 'axis') {
          if (style === 'compact') {
            h.node.visible = h.sign > 0;
            h.node.position.set(0, 0, 0);
          } else {
            h.node.visible = true;
            const d = (extents ? extents[h.axis] : 0) / s + 0.22;
            h.node.position.set(0, 0, 0);
            h.node.position.setComponent(h.axis, d * h.sign);
          }
        } else if (h.kind === 'center' && h.billboard && camQuat) {
          // Keep subtle center ring facing camera
          const invRoot = root.quaternion.clone().invert();
          h.billboard.quaternion.copy(invRoot.multiply(camQuat));
        }
      });
    },
    placeScale(size, s) {
      all.filter(h => h.kind === 'face').forEach(h => {
        const d = (size[h.axis] / 2) / s + 0.34;
        h.node.position.set(0, 0, 0);
        h.node.position.setComponent(h.axis, d * h.sign);
      });
    },
    setAngleArc,
  };
}
