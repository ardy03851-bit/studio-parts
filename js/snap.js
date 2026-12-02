// Smart piece-to-piece connecting, magnetic flush snapping, anti-overlap collisions,
// 2-tap face connect, alignment tools, and 3D visual snap guides.
import * as THREE from 'three';
import { MIN_SIZE, worldBox, worldOBB, projectNodeAlongDir, cloneNode } from './model.js';

const EPS = 1e-4;
const OVERLAP_EPS = 0.015;
const AXN = ['X', 'Y', 'Z'];
const clean = a => a.map(v => Math.round(v * 1e6) / 1e6);
const snapGrid = (v, step) => (step > 0 ? Math.round(v / step) * step : v);

// World-space bounding box cache. Snap queries run on every pointer-move while dragging,
// but static (non-moving) target boxes only change when the document is committed.
// main.js calls invalidateBoxCache() from syncScene(), which every mutation path funnels through.
const boxCache = new Map();
export function invalidateBoxCache() { boxCache.clear(); }
function wBox(n) {
  let c = boxCache.get(n.id);
  if (c && c.n === n) return c.b;
  const b = worldBox(n);
  boxCache.set(n.id, { n, b });
  return b;
}

function worldAxisIndex(v) {
  if (Math.abs(v.x) > 0.998) return 0;
  if (Math.abs(v.y) > 0.998) return 1;
  if (Math.abs(v.z) > 0.998) return 2;
  return -1;
}

function combinedBoxAt(nodes, startPos, offsetVec) {
  const out = new THREE.Box3();
  const saved = nodes.map(n => n.pos.slice());
  nodes.forEach((n, i) => {
    n.pos = [startPos[i][0] + offsetVec.x, startPos[i][1] + offsetVec.y, startPos[i][2] + offsetVec.z];
    out.union(worldBox(n));
  });
  nodes.forEach((n, i) => { n.pos = saved[i]; });
  return out;
}

function projectSelectionAlongDir(nodes, startPos, offsetVec, dir) {
  let mn = Infinity, mx = -Infinity;
  const saved = nodes.map(n => n.pos.slice());
  nodes.forEach((n, i) => {
    n.pos = [startPos[i][0] + offsetVec.x, startPos[i][1] + offsetVec.y, startPos[i][2] + offsetVec.z];
    const iv = projectNodeAlongDir(n, dir);
    if (iv.min < mn) mn = iv.min;
    if (iv.max > mx) mx = iv.max;
  });
  nodes.forEach((n, i) => { n.pos = saved[i]; });
  return { min: mn, max: mx, center: (mn + mx) * 0.5 };
}

function getTargets(allNodes, movingIds) {
  const idSet = new Set(movingIds);
  const out = [];
  for (const n of allNodes) {
    if (idSet.has(n.id) || n.hidden) continue;
    out.push({ node: n, box: wBox(n) });
  }
  return out;
}

function perpStats(boxA, boxB, axisIdx) {
  const o1 = (axisIdx + 1) % 3, o2 = (axisIdx + 2) % 3;
  const g1 = Math.max(0, Math.max(boxA.min.getComponent(o1) - boxB.max.getComponent(o1), boxB.min.getComponent(o1) - boxA.max.getComponent(o1)));
  const g2 = Math.max(0, Math.max(boxA.min.getComponent(o2) - boxB.max.getComponent(o2), boxB.min.getComponent(o2) - boxA.max.getComponent(o2)));
  const ov1 = Math.min(boxA.max.getComponent(o1), boxB.max.getComponent(o1)) - Math.max(boxA.min.getComponent(o1), boxB.min.getComponent(o1));
  const ov2 = Math.min(boxA.max.getComponent(o2), boxB.max.getComponent(o2)) - Math.max(boxA.min.getComponent(o2), boxB.min.getComponent(o2));
  return {
    gap: Math.hypot(g1, g2),
    strictOverlap: ov1 > OVERLAP_EPS && ov2 > OVERLAP_EPS,
    touchOrOverlap: ov1 > -0.05 && ov2 > -0.05,
    ov1Min: Math.max(boxA.min.getComponent(o1), boxB.min.getComponent(o1)),
    ov1Max: Math.min(boxA.max.getComponent(o1), boxB.max.getComponent(o1)),
    ov2Min: Math.max(boxA.min.getComponent(o2), boxB.min.getComponent(o2)),
    ov2Max: Math.min(boxA.max.getComponent(o2), boxB.max.getComponent(o2)),
  };
}

function makeContactGuide(boxA, boxB, axisIdx, coord, color = 0x34d399) {
  const o1 = (axisIdx + 1) % 3, o2 = (axisIdx + 2) % 3;
  let a1 = Math.max(boxA.min.getComponent(o1), boxB.min.getComponent(o1));
  let b1 = Math.min(boxA.max.getComponent(o1), boxB.max.getComponent(o1));
  let a2 = Math.max(boxA.min.getComponent(o2), boxB.min.getComponent(o2));
  let b2 = Math.min(boxA.max.getComponent(o2), boxB.max.getComponent(o2));
  // If adjacent (not overlapping), highlight moving face slightly
  if (b1 - a1 < 0.04) { a1 = boxA.min.getComponent(o1); b1 = boxA.max.getComponent(o1); }
  if (b2 - a2 < 0.04) { a2 = boxA.min.getComponent(o2); b2 = boxA.max.getComponent(o2); }
  return { type: 'contact', axisIdx, coord, o1, o2, a1, b1, a2, b2, color };
}

function makeAlignLine(boxA, boxB, axisIdx, coord, color = 0x38bdf8) {
  const cA = boxA.getCenter(new THREE.Vector3());
  const cB = boxB.getCenter(new THREE.Vector3());
  cA.setComponent(axisIdx, coord);
  cB.setComponent(axisIdx, coord);
  return { type: 'line', from: cA, to: cB, color };
}

/* ==================== 1. Smart Axis Move Snap ==================== */
export function snapAxisMove({
  movingNodes, startPos, axisVec, rawDelta, allNodes, settings, moveStep, baseOffset = null,
}) {
  const dir = axisVec.clone().normalize();
  const base = baseOffset ? baseOffset.clone() : new THREE.Vector3();
  const wAx = worldAxisIndex(dir);
  const wSign = wAx >= 0 ? Math.sign(dir.getComponent(wAx)) : 1;
  const targets = getTargets(allNodes, movingNodes.map(n => n.id));
  const solidTargets = targets.filter(t => !t.node.negated);
  const movingNegated = movingNodes.some(n => n.negated);

  // Start state & raw candidate state
  const startBox = combinedBoxAt(movingNodes, startPos, base);
  const rawOff = base.clone().addScaledVector(dir, rawDelta);
  const rawBox = combinedBoxAt(movingNodes, startPos, rawOff);
  const startIv = wAx >= 0
    ? { min: startBox.min.getComponent(wAx), max: startBox.max.getComponent(wAx), center: (startBox.min.getComponent(wAx) + startBox.max.getComponent(wAx)) * 0.5 }
    : projectSelectionAlongDir(movingNodes, startPos, base, dir);
  const rawIv = wAx >= 0
    ? { min: rawBox.min.getComponent(wAx), max: rawBox.max.getComponent(wAx), center: (rawBox.min.getComponent(wAx) + rawBox.max.getComponent(wAx)) * 0.5 }
    : projectSelectionAlongDir(movingNodes, startPos, rawOff, dir);

  const threshold = Math.max(0.06, settings.snapRadius ?? 0.42);
  let best = null;

  const consider = (adjAlongDir, priority, label, buildGuide) => {
    const dist = Math.abs(adjAlongDir);
    if (dist > threshold) return;
    // Score: lower is better. Slight preference for direct flush contact over coplanar alignment.
    const score = dist + priority * 0.08;
    if (!best || score < best.score) {
      best = { delta: rawDelta + adjAlongDir, score, label, buildGuide };
    }
  };

  if (settings.smartSnap) {
    // 1a. Floor snap (Y = 0)
    if (settings.snapFloor && wAx === 1) {
      const adjY = 0 - rawBox.min.y;
      const adjDir = adjY * wSign;
      consider(adjDir, 0.2, 'Floor (Y = 0)', (finalBox) => ({
        type: 'floor', box: finalBox, color: 0x34d399,
      }));
    }

    // 1b. Target part snaps
    if (wAx >= 0) {
      const maxPerpFlush = Math.max(1.5, threshold * 4);
      const maxPerpAlign = 14;
      for (const { node: tn, box: tb } of solidTargets) {
        const ps = perpStats(rawBox, tb, wAx);
        const name = tn.name || tn.shape || 'Part';

        // Flush face-to-face attachment
        if (settings.snapFaceFlush && ps.gap <= maxPerpFlush) {
          const prio = ps.strictOverlap ? 0 : (ps.touchOrOverlap ? 0.35 : 0.9);
          // Our +face to target -face
          const adj1 = (tb.min.getComponent(wAx) - rawBox.max.getComponent(wAx)) * wSign;
          consider(adj1, prio, `Flush ${AXN[wAx]} ↔ ${name}`, (fb) => makeContactGuide(fb, tb, wAx, tb.min.getComponent(wAx), 0x34d399));
          // Our -face to target +face
          const adj2 = (tb.max.getComponent(wAx) - rawBox.min.getComponent(wAx)) * wSign;
          consider(adj2, prio, `Flush ${AXN[wAx]} ↔ ${name}`, (fb) => makeContactGuide(fb, tb, wAx, tb.max.getComponent(wAx), 0x34d399));
        }

        // Coplanar edge & center alignment
        if (settings.snapEdgeAlign && ps.gap <= maxPerpAlign) {
          const prio = ps.gap < 3 ? 0.65 : 1.15;
          const tMin = tb.min.getComponent(wAx), tMax = tb.max.getComponent(wAx), tC = (tMin + tMax) * 0.5;
          const rMin = rawBox.min.getComponent(wAx), rMax = rawBox.max.getComponent(wAx), rC = (rMin + rMax) * 0.5;

          consider((tMin - rMin) * wSign, prio, `Align ${AXN[wAx]} Edge (${name})`, (fb) => makeAlignLine(fb, tb, wAx, tMin, 0x38bdf8));
          consider((tMax - rMax) * wSign, prio, `Align ${AXN[wAx]} Edge (${name})`, (fb) => makeAlignLine(fb, tb, wAx, tMax, 0x38bdf8));
          consider((tC - rC) * wSign, prio + 0.1, `Center ${AXN[wAx]} (${name})`, (fb) => makeAlignLine(fb, tb, wAx, tC, 0xfbbf24));
        }
      }
    } else {
      // Arbitrary rotated local axis: exact support projection flush snap
      for (const { node: tn, box: tb } of solidTargets) {
        const distBetween = rawBox.distanceToPoint(tb.getCenter(new THREE.Vector3()));
        if (distBetween > tb.getSize(new THREE.Vector3()).length() + 8) continue;
        const tiv = projectNodeAlongDir(tn, dir);
        const name = tn.name || tn.shape || 'Part';
        if (settings.snapFaceFlush) {
          consider(tiv.min - rawIv.max, 0.2, `Flush ↔ ${name}`, null);
          consider(tiv.max - rawIv.min, 0.2, `Flush ↔ ${name}`, null);
        }
        if (settings.snapEdgeAlign) {
          consider(tiv.min - rawIv.min, 0.8, `Align Edge (${name})`, null);
          consider(tiv.max - rawIv.max, 0.8, `Align Edge (${name})`, null);
        }
      }
    }
  }

  let finalDelta = best ? best.delta : snapGrid(rawDelta, moveStep);
  let snapped = !!best;
  let label = best ? best.label : '';
  let collided = false;
  let collisionGuide = null;

  // 1c. Collision Stop (Anti-Overlap) — only for solid parts moving along a world-aligned axis
  if (settings.preventOverlap && !movingNegated && wAx >= 0 && Math.abs(finalDelta) > EPS) {
    const moveWorldDir = Math.sign(finalDelta * wSign); // +1 or -1 in world axis
    const candOff = base.clone().addScaledVector(dir, finalDelta);
    const candBox = combinedBoxAt(movingNodes, startPos, candOff);
    let clampedDelta = finalDelta;
    let blocker = null;

    for (const { node: tn, box: tb } of solidTargets) {
      const ps = perpStats(startBox, tb, wAx);
      if (!ps.strictOverlap) continue;
      const tMin = tb.min.getComponent(wAx), tMax = tb.max.getComponent(wAx);
      const sMin = startBox.min.getComponent(wAx), sMax = startBox.max.getComponent(wAx);
      const cMin = candBox.min.getComponent(wAx), cMax = candBox.max.getComponent(wAx);

      if (moveWorldDir > 0 && sMax <= tMin + OVERLAP_EPS && cMax > tMin - EPS) {
        const limitWorld = tMin - sMax;
        const limitDelta = limitWorld * wSign;
        if ((finalDelta > 0 && limitDelta < clampedDelta) || (finalDelta < 0 && limitDelta > clampedDelta)) {
          clampedDelta = limitDelta;
          blocker = { tb, coord: tMin, name: tn.name || tn.shape || 'Part' };
        }
      } else if (moveWorldDir < 0 && sMin >= tMax - OVERLAP_EPS && cMin < tMax + EPS) {
        const limitWorld = tMax - sMin;
        const limitDelta = limitWorld * wSign;
        if ((finalDelta > 0 && limitDelta < clampedDelta) || (finalDelta < 0 && limitDelta > clampedDelta)) {
          clampedDelta = limitDelta;
          blocker = { tb, coord: tMax, name: tn.name || tn.shape || 'Part' };
        }
      }
    }

    if (blocker) {
      finalDelta = clampedDelta;
      collided = true;
      snapped = true;
      label = `Contact ${blocker.name}`;
      const finalBox = combinedBoxAt(movingNodes, startPos, base.clone().addScaledVector(dir, finalDelta));
      collisionGuide = makeContactGuide(finalBox, blocker.tb, wAx, blocker.coord, 0x34d399);
    }
  }

  const guides = [];
  if (settings.showSnapGuides !== false) {
    if (collisionGuide) guides.push(collisionGuide);
    else if (best && best.buildGuide) {
      const finalBox = combinedBoxAt(movingNodes, startPos, base.clone().addScaledVector(dir, finalDelta));
      const g = best.buildGuide(finalBox);
      if (g) guides.push(g);
    }
  }

  return { delta: finalDelta, snapped, collided, label, guides };
}

/* ==================== 2. Smart Plane Move Snap ==================== */
export function snapPlaneMove({
  movingNodes, startPos, u, v, rawA, rawB, allNodes, settings, moveStep,
}) {
  const resA = snapAxisMove({
    movingNodes, startPos, axisVec: u, rawDelta: rawA, allNodes, settings, moveStep,
  });
  const baseAfterA = u.clone().multiplyScalar(resA.delta);
  const resB = snapAxisMove({
    movingNodes, startPos, axisVec: v, rawDelta: rawB, allNodes, settings, moveStep, baseOffset: baseAfterA,
  });
  const guides = [...resA.guides, ...resB.guides];
  const labels = [resA.label, resB.label].filter(Boolean);
  return {
    a: resA.delta,
    b: resB.delta,
    snapped: resA.snapped || resB.snapped,
    label: labels.join(' · '),
    guides,
  };
}

/* ==================== 3. Smart Scale-to-Flush Snap ==================== */
export function snapScaleFace({
  node, startPos, startSize, axisIdx, sign, dir, rawDelta, allNodes, settings, scaleStep, symmetric = false,
}) {
  const dVec = dir.clone().normalize();
  const wAx = worldAxisIndex(dVec);
  const wSign = wAx >= 0 ? Math.sign(dVec.getComponent(wAx)) : 1; // direction the pulled face moves in world axis
  const targets = getTargets(allNodes, [node.id]).filter(t => !t.node.negated);
  const threshold = Math.max(0.06, settings.snapRadius ?? 0.42);

  const savedPos = node.pos.slice(), savedSize = node.size.slice();
  const boxForDelta = (d) => {
    const nsz = Math.max(MIN_SIZE, startSize[axisIdx] + (symmetric ? d * 2 : d));
    const eff = symmetric ? (nsz - startSize[axisIdx]) / 2 : (nsz - startSize[axisIdx]);
    node.size = node.shape === 'Sphere' ? [nsz, nsz, nsz] : startSize.map((v, i) => (i === axisIdx ? nsz : v));
    node.pos = symmetric
      ? startPos.slice()
      : [0, 1, 2].map(k => startPos[k] + dVec.getComponent(k) * eff * 0.5);
    return worldBox(node);
  };

  const startBox = boxForDelta(0);
  const rawBox = boxForDelta(rawDelta);
  const rawFaceCoord = wAx >= 0 ? (wSign > 0 ? rawBox.max.getComponent(wAx) : rawBox.min.getComponent(wAx)) : 0;
  const startFaceCoord = wAx >= 0 ? (wSign > 0 ? startBox.max.getComponent(wAx) : startBox.min.getComponent(wAx)) : 0;

  let best = null;
  const consider = (targetCoord, priority, label, buildGuide) => {
    const diff = (targetCoord - rawFaceCoord) * wSign;
    const dist = Math.abs(diff);
    if (dist > threshold) return;
    const candDelta = rawDelta + diff;
    const minDelta = symmetric ? (MIN_SIZE - startSize[axisIdx]) / 2 : (MIN_SIZE - startSize[axisIdx]);
    if (candDelta < minDelta) return;
    const score = dist + priority * 0.08;
    if (!best || score < best.score) best = { delta: candDelta, score, label, buildGuide };
  };

  if (settings.smartSnap && settings.snapScaleFlush && wAx >= 0) {
    // Floor snap when pulling -Y face
    if (settings.snapFloor && wAx === 1 && wSign < 0) {
      consider(0, 0.15, 'Flush Floor (Y = 0)', (fb) => ({ type: 'floor', box: fb, color: 0x34d399 }));
    }

    const maxPerpFlush = Math.max(1.5, threshold * 4);
    for (const { node: tn, box: tb } of targets) {
      const ps = perpStats(rawBox, tb, wAx);
      const name = tn.name || tn.shape || 'Part';
      // Stretch until flush against neighbor's facing side
      if (ps.gap <= maxPerpFlush) {
        const nearFace = wSign > 0 ? tb.min.getComponent(wAx) : tb.max.getComponent(wAx);
        const prio = ps.strictOverlap ? 0 : 0.4;
        consider(nearFace, prio, `Flush → ${name}`, (fb) => makeContactGuide(fb, tb, wAx, nearFace, 0x34d399));
      }
      // Match neighbor's outer coplanar face (same height/width!)
      if (settings.snapEdgeAlign && ps.gap <= 14) {
        const matchFace = wSign > 0 ? tb.max.getComponent(wAx) : tb.min.getComponent(wAx);
        consider(matchFace, 0.75, `Match ${AXN[wAx]} (${name})`, (fb) => makeAlignLine(fb, tb, wAx, matchFace, 0x38bdf8));
      }
    }
  }

  let finalDelta = best ? best.delta : snapGrid(rawDelta, scaleStep);
  let snapped = !!best;
  let label = best ? best.label : '';
  let guides = [];

  // Collision stop when growing into a solid part
  if (settings.preventOverlap && !node.negated && wAx >= 0 && finalDelta > EPS) {
    const candBox = boxForDelta(finalDelta);
    const candFace = wSign > 0 ? candBox.max.getComponent(wAx) : candBox.min.getComponent(wAx);
    let clampedDelta = finalDelta;
    let blocker = null;

    for (const { node: tn, box: tb } of targets) {
      const ps = perpStats(startBox, tb, wAx);
      if (!ps.strictOverlap) continue;
      const nearFace = wSign > 0 ? tb.min.getComponent(wAx) : tb.max.getComponent(wAx);
      if (wSign > 0 && startFaceCoord <= nearFace + OVERLAP_EPS && candFace > nearFace - EPS) {
        const lim = nearFace - startFaceCoord;
        if (lim < clampedDelta) { clampedDelta = Math.max(0, lim); blocker = { tb, coord: nearFace, name: tn.name || tn.shape || 'Part' }; }
      } else if (wSign < 0 && startFaceCoord >= nearFace - OVERLAP_EPS && candFace < nearFace + EPS) {
        const lim = startFaceCoord - nearFace;
        if (lim < clampedDelta) { clampedDelta = Math.max(0, lim); blocker = { tb, coord: nearFace, name: tn.name || tn.shape || 'Part' }; }
      }
    }
    if (blocker) {
      finalDelta = clampedDelta;
      snapped = true;
      label = `Flush → ${blocker.name}`;
      if (settings.showSnapGuides !== false) {
        const fb = boxForDelta(finalDelta);
        guides = [makeContactGuide(fb, blocker.tb, wAx, blocker.coord, 0x34d399)];
      }
    }
  }

  if (!guides.length && best && best.buildGuide && settings.showSnapGuides !== false) {
    const fb = boxForDelta(finalDelta);
    const g = best.buildGuide(fb);
    if (g) guides.push(g);
  }

  node.pos = savedPos;
  node.size = savedSize;
  return { delta: finalDelta, snapped, label, guides };
}

/* ==================== 4. 2-Tap Precision Face-to-Face Connect ==================== */
export function computeFaceConnect({ sourceNode, sourceHit, targetNode, targetHit, settings }) {
  const nA = sourceHit.worldNormal.clone().normalize();
  const nB = targetHit.worldNormal.clone().normalize();
  const desiredNA = nB.clone().negate();

  let newQ = new THREE.Quaternion().fromArray(sourceNode.q);

  if (settings.connectMatchRotation !== false) {
    // 1. Align source face normal to opposite of target face normal
    const dot = THREE.MathUtils.clamp(nA.dot(desiredNA), -1, 1);
    let qAlign = new THREE.Quaternion();
    if (dot < -0.9999) {
      // 180-degree flip around an axis perpendicular to nA (prefer a local axis of target)
      const tQ = new THREE.Quaternion().fromArray(targetNode.q);
      let flipAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(tQ);
      if (Math.abs(flipAxis.dot(nA)) > 0.9) flipAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(tQ);
      flipAxis.sub(nA.clone().multiplyScalar(flipAxis.dot(nA))).normalize();
      qAlign.setFromAxisAngle(flipAxis, Math.PI);
    } else if (dot < 0.999999) {
      qAlign.setFromUnitVectors(nA, desiredNA);
    }
    newQ = newQ.clone().premultiply(qAlign).normalize();

    // 2. Smart Twist Quantization: align a perpendicular local axis of source to nearest 90° of target's local axes
    // This prevents rotated blocks from arriving at an ugly diagonal twist!
    const tQ = new THREE.Quaternion().fromArray(targetNode.q);
    const pickPerpAxis = (q) => {
      const candidates = [
        new THREE.Vector3(1, 0, 0).applyQuaternion(q),
        new THREE.Vector3(0, 1, 0).applyQuaternion(q),
        new THREE.Vector3(0, 0, 1).applyQuaternion(q),
      ];
      let bestA = null, bestProj = -1;
      for (const c of candidates) {
        const proj = c.clone().addScaledVector(nB, -c.dot(nB));
        const len = proj.length();
        if (len > bestProj) { bestProj = len; bestA = proj.normalize(); }
      }
      return bestA;
    };
    const srcPerp = pickPerpAxis(newQ);
    const tgtPerp = pickPerpAxis(tQ);
    if (srcPerp && tgtPerp) {
      const cross = new THREE.Vector3().crossVectors(srcPerp, tgtPerp);
      const angle = Math.atan2(cross.dot(nB), THREE.MathUtils.clamp(srcPerp.dot(tgtPerp), -1, 1));
      // Snap twist to nearest 90 degrees so orientation stays clean and minimal
      const snappedTwist = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
      const twistCorrection = angle - snappedTwist;
      // Rotate by twistCorrection so srcPerp aligns to nearest 90° of tgtPerp
      const qTwist = new THREE.Quaternion().setFromAxisAngle(nB, twistCorrection);
      newQ.premultiply(qTwist).normalize();
    }
  }

  // Temporarily apply new rotation to compute exact support extent along -nB
  const probe = { ...sourceNode, pos: [0, 0, 0], q: newQ.toArray() };
  const iv = projectNodeAlongDir(probe, nB);
  // Along nB, the minimum point of sourceNode relative to its origin is `iv.min`.
  // We want `pos · nB + iv.min = targetFaceD`, so `pos · nB = targetFaceD - iv.min`.
  const targetFaceD = targetHit.worldPoint.dot(nB);
  const requiredNormalCoord = targetFaceD - iv.min;

  // Choose lateral position according to settings.connectAlign
  const alignMode = settings.connectAlign || 'center';
  let basePt;
  if (alignMode === 'hit') {
    basePt = targetHit.worldPoint.clone();
  } else if (alignMode === 'keep') {
    basePt = new THREE.Vector3().fromArray(sourceNode.pos);
  } else {
    // 'center': center of target's face projected onto target face plane
    const tObb = worldOBB(targetNode);
    basePt = tObb.center.clone();
  }

  // Project basePt onto the required plane perpendicular to nB
  const curCoord = basePt.dot(nB);
  const newPos = basePt.addScaledVector(nB, requiredNormalCoord - curCoord);

  // Also compute target face contact point for visual feedback
  const contactCenter = newPos.clone().addScaledVector(nB, iv.min);
  return {
    pos: clean(newPos.toArray()),
    q: newQ.toArray(),
    contactCenter,
    normal: nB,
  };
}

/* ==================== 5. Drop to Surface / Floor ==================== */
export function dropToSurface(selectedNodes, allNodes) {
  if (!selectedNodes.length) return false;
  const selIds = new Set(selectedNodes.map(n => n.id));
  // Sort selected nodes bottom-up so stacked selections settle cleanly
  const sorted = [...selectedNodes].sort((a, b) => worldBox(a).min.y - worldBox(b).min.y);
  const placedBoxes = allNodes
    .filter(n => !selIds.has(n.id) && !n.hidden && !n.negated)
    .map(n => worldBox(n));

  let changed = false;
  for (const n of sorted) {
    const b = worldBox(n);
    let targetY = b.min.y >= -EPS ? 0 : -Infinity;
    for (const tb of placedBoxes) {
      const ovX = Math.min(b.max.x, tb.max.x) - Math.max(b.min.x, tb.min.x);
      const ovZ = Math.min(b.max.z, tb.max.z) - Math.max(b.min.z, tb.min.z);
      if (ovX > OVERLAP_EPS && ovZ > OVERLAP_EPS && tb.max.y <= b.min.y + 0.05) {
        if (tb.max.y > targetY) targetY = tb.max.y;
      }
    }
    if (!isFinite(targetY)) targetY = 0;
    const dy = targetY - b.min.y;
    if (Math.abs(dy) > EPS) {
      n.pos = clean([n.pos[0], n.pos[1] + dy, n.pos[2]]);
      changed = true;
    }
    if (!n.negated) placedBoxes.push(worldBox(n));
  }
  return changed;
}

/* ==================== 6. Align / Stack / Distribute / Mirror / Array ==================== */
export function alignNodes(selectedNodes, axisIdx, mode) {
  if (selectedNodes.length < 2) return false;
  // Primary (first selected) is the anchor!
  const anchorBox = worldBox(selectedNodes[0]);
  const targetVal = mode === 'min' ? anchorBox.min.getComponent(axisIdx)
    : mode === 'max' ? anchorBox.max.getComponent(axisIdx)
    : (anchorBox.min.getComponent(axisIdx) + anchorBox.max.getComponent(axisIdx)) * 0.5;

  let changed = false;
  for (let i = 1; i < selectedNodes.length; i++) {
    const n = selectedNodes[i];
    const b = worldBox(n);
    const curVal = mode === 'min' ? b.min.getComponent(axisIdx)
      : mode === 'max' ? b.max.getComponent(axisIdx)
      : (b.min.getComponent(axisIdx) + b.max.getComponent(axisIdx)) * 0.5;
    const d = targetVal - curVal;
    if (Math.abs(d) > EPS) {
      n.pos[axisIdx] = Math.round((n.pos[axisIdx] + d) * 1e6) / 1e6;
      changed = true;
    }
  }
  return changed;
}

export function stackNodes(selectedNodes, axisIdx, dir = 1, gap = 0) {
  if (selectedNodes.length < 2) return false;
  let prevBox = worldBox(selectedNodes[0]);
  let changed = false;
  for (let i = 1; i < selectedNodes.length; i++) {
    const n = selectedNodes[i];
    const b = worldBox(n);
    const d = dir > 0
      ? (prevBox.max.getComponent(axisIdx) + gap) - b.min.getComponent(axisIdx)
      : (prevBox.min.getComponent(axisIdx) - gap) - b.max.getComponent(axisIdx);
    if (Math.abs(d) > EPS) {
      n.pos[axisIdx] = Math.round((n.pos[axisIdx] + d) * 1e6) / 1e6;
      changed = true;
    }
    prevBox = worldBox(n);
  }
  return changed;
}

export function distributeNodes(selectedNodes, axisIdx) {
  if (selectedNodes.length < 3) return false;
  const items = selectedNodes.map(n => {
    const b = worldBox(n);
    return { n, b, center: (b.min.getComponent(axisIdx) + b.max.getComponent(axisIdx)) * 0.5 };
  }).sort((a, b) => a.center - b.center);
  const first = items[0].center, last = items[items.length - 1].center;
  const step = (last - first) / (items.length - 1);
  let changed = false;
  for (let i = 1; i < items.length - 1; i++) {
    const d = (first + step * i) - items[i].center;
    if (Math.abs(d) > EPS) {
      items[i].n.pos[axisIdx] = Math.round((items[i].n.pos[axisIdx] + d) * 1e6) / 1e6;
      changed = true;
    }
  }
  return changed;
}

export function mirrorNodes(selectedNodes, axisIdx, duplicate = false) {
  if (!selectedNodes.length) return [];
  const box = new THREE.Box3();
  selectedNodes.forEach(n => box.union(worldBox(n)));
  const pivot = box.getCenter(new THREE.Vector3());
  const targets = duplicate ? selectedNodes.map(n => cloneNode(n, true)) : selectedNodes;

  const flipSign = [1, 1, 1];
  flipSign[axisIdx] = -1;

  for (const n of targets) {
    // Mirror position across selection pivot (or world origin if duplicating single part? Actually across own bounding edge or pivot!)
    if (duplicate && selectedNodes.length === 1) {
      // Mirror flush across its own face on that axis so it forms a symmetrical pair!
      const edge = box.max.getComponent(axisIdx);
      n.pos[axisIdx] = Math.round((2 * edge - n.pos[axisIdx]) * 1e6) / 1e6;
    } else {
      n.pos[axisIdx] = Math.round((2 * pivot.getComponent(axisIdx) - n.pos[axisIdx]) * 1e6) / 1e6;
    }
    // Mirror orientation quaternion cleanly across world axis plane
    const q = new THREE.Quaternion().fromArray(n.q);
    if (axisIdx === 0) q.set(q.x, -q.y, -q.z, q.w);
    else if (axisIdx === 1) q.set(-q.x, q.y, -q.z, q.w);
    else q.set(-q.x, -q.y, q.z, q.w);
    n.q = q.normalize().toArray();
  }
  return duplicate ? targets : [];
}

export function buildLinearArray(selectedNodes, count, offsetVec) {
  const created = [];
  for (let i = 1; i <= count; i++) {
    for (const n of selectedNodes) {
      const c = cloneNode(n, true);
      c.pos = clean([
        n.pos[0] + offsetVec[0] * i,
        n.pos[1] + offsetVec[1] * i,
        n.pos[2] + offsetVec[2] * i,
      ]);
      created.push(c);
    }
  }
  return created;
}

export function buildRadialArray(selectedNodes, count, radius, axisIdx = 1) {
  const created = [];
  const box = new THREE.Box3();
  selectedNodes.forEach(n => box.union(worldBox(n)));
  const center = box.getCenter(new THREE.Vector3());
  const ax = new THREE.Vector3(axisIdx === 0 ? 1 : 0, axisIdx === 1 ? 1 : 0, axisIdx === 2 ? 1 : 0);
  // Shift pivot by radius perpendicular to axis if radius > 0
  const radialShift = axisIdx === 1 ? new THREE.Vector3(radius, 0, 0)
    : axisIdx === 0 ? new THREE.Vector3(0, radius, 0) : new THREE.Vector3(radius, 0, 0);
  const pivot = center.clone().sub(radialShift);

  for (let i = 1; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count;
    const qa = new THREE.Quaternion().setFromAxisAngle(ax, ang);
    for (const n of selectedNodes) {
      const c = cloneNode(n, true);
      const rel = new THREE.Vector3().fromArray(n.pos).sub(pivot).applyQuaternion(qa).add(pivot);
      c.pos = clean(rel.toArray());
      c.q = new THREE.Quaternion().fromArray(n.q).premultiply(qa).normalize().toArray();
      created.push(c);
    }
  }
  return created;
}

/* ==================== 7. 3D Visual Snap Guides Renderer ==================== */
export function createSnapVisuals() {
  const group = new THREE.Group();
  const guideGroup = new THREE.Group();
  const connectGroup = new THREE.Group();
  group.add(guideGroup, connectGroup);

  function clearGroup(g) {
    while (g.children.length) {
      const ch = g.children.pop();
      ch.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
    }
  }

  function setGuides(guides) {
    clearGroup(guideGroup);
    if (!guides || !guides.length) return;
    for (const g of guides) {
      if (g.type === 'contact') {
        const w = Math.max(0.08, g.b1 - g.a1);
        const h = Math.max(0.08, g.b2 - g.a2);
        const c1 = (g.a1 + g.b1) * 0.5, c2 = (g.a2 + g.b2) * 0.5;
        const planeGeo = new THREE.PlaneGeometry(w, h);
        const planeMat = new THREE.MeshBasicMaterial({
          color: g.color, transparent: true, opacity: 0.28, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(planeGeo, planeMat);
        mesh.renderOrder = 8;

        const edges = new THREE.EdgesGeometry(planeGeo);
        const lineMat = new THREE.LineBasicMaterial({ color: g.color, transparent: true, opacity: 0.95, depthTest: false });
        const border = new THREE.LineSegments(edges, lineMat);
        border.renderOrder = 9;

        const holder = new THREE.Group();
        holder.add(mesh, border);
        const pos = new THREE.Vector3();
        pos.setComponent(g.axisIdx, g.coord);
        pos.setComponent(g.o1, c1);
        pos.setComponent(g.o2, c2);
        holder.position.copy(pos);

        // PlaneGeometry lies in XY (normal +Z). Cyclic (o1, o2, axisIdx) is always right-handed.
        const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), e3 = new THREE.Vector3();
        e1.setComponent(g.o1, 1); e2.setComponent(g.o2, 1); e3.setComponent(g.axisIdx, 1);
        const m = new THREE.Matrix4().makeBasis(e1, e2, e3);
        holder.quaternion.setFromRotationMatrix(m);
        guideGroup.add(holder);
      } else if (g.type === 'line') {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([g.from, g.to]);
        const lineMat = new THREE.LineBasicMaterial({ color: g.color, transparent: true, opacity: 0.95, depthTest: false });
        const line = new THREE.Line(lineGeo, lineMat);
        line.renderOrder = 9;
        guideGroup.add(line);
      } else if (g.type === 'floor') {
        const sz = g.box.getSize(new THREE.Vector3());
        const c = g.box.getCenter(new THREE.Vector3());
        const planeGeo = new THREE.PlaneGeometry(Math.max(0.2, sz.x + 0.25), Math.max(0.2, sz.z + 0.25));
        const edges = new THREE.EdgesGeometry(planeGeo);
        const mat = new THREE.LineBasicMaterial({ color: g.color, transparent: true, opacity: 0.9, depthTest: false });
        const border = new THREE.LineSegments(edges, mat);
        border.rotation.x = -Math.PI / 2;
        border.position.set(c.x, 0.008, c.z);
        border.renderOrder = 9;
        planeGeo.dispose();
        guideGroup.add(border);
      }
    }
  }

  function setConnectSource(hit, color = 0x0d99ff) {
    clearGroup(connectGroup);
    if (!hit) return;
    const p = hit.worldPoint.clone();
    const n = hit.worldNormal.clone().normalize();

    // Glowing ring on the picked face
    const ringGeo = new THREE.RingGeometry(0.18, 0.34, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    ring.quaternion.copy(q);
    ring.position.copy(p).addScaledVector(n, 0.02);
    ring.renderOrder = 11;

    // Normal arrow pointing outward from the picked face
    const shaftGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.9, 10);
    const coneGeo = new THREE.ConeGeometry(0.11, 0.28, 14);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false });
    const shaft = new THREE.Mesh(shaftGeo, mat); shaft.position.y = 0.45; shaft.renderOrder = 11;
    const cone = new THREE.Mesh(coneGeo, mat); cone.position.y = 0.98; cone.renderOrder = 11;
    const arrow = new THREE.Group();
    arrow.add(shaft, cone);
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    arrow.position.copy(p);

    connectGroup.add(ring, arrow);
  }

  return {
    group,
    setGuides,
    clearGuides: () => clearGroup(guideGroup),
    setConnectSource,
    clearConnect: () => clearGroup(connectGroup),
  };
}
