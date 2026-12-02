// Headless smoke test for Studio Parts logic modules (no DOM/WebGL needed).
// Run with: npm test  (scripts/prepare-test.mjs first makes vendored three resolvable)
import * as THREE from 'three';
import { createGizmo } from '../js/gizmo.js';
import {
  newPart, unitGeo, unionGeo, makeUnion, separate, structKey, worldBox, cloneNode,
  serialize, parseProject, localBox, projectNodeAlongDir,
} from '../js/model.js';
import {
  snapAxisMove, snapPlaneMove, snapScaleFace, computeFaceConnect, dropToSurface,
  alignNodes, stackNodes, distributeNodes, mirrorNodes, buildLinearArray, buildRadialArray,
  createSnapVisuals, invalidateBoxCache,
} from '../js/snap.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error('FAIL:', msg); } else console.log('ok  :', msg); };

/* ---------------- gizmo animation ---------------- */
const g = createGizmo();
g.show('move');
let t = performance.now();
const tickN = (n, step = 16.7) => { let moving = false; for (let i = 0; i < n; i++) { t += step; moving = g.tick(t) || moving; } return moving; };
tickN(40); // let the pop-in finish
const arrow = g.all.find(h => h.kind === 'axis' && h.axis === 0 && h.sign === 1);
const other = g.all.find(h => h.kind === 'axis' && h.axis === 1 && h.sign === 1);

g.setHover(arrow);
ok(tickN(30), 'hover keeps frames moving');
ok(arrow.a.hover > 0.95, 'hover factor rises to ~1');
ok(arrow.node.scale.x > 1.1, 'hovered handle scales up');
ok(other.node.scale.x < 1.001, 'non-hovered handle stays at rest scale');

g.focus(arrow);
tickN(40);
ok(arrow.a.act > 0.95, 'active handle animates to full focus');
ok(other.a.act < 0.05, 'other handles animate out of focus');
let dimmed = false;
other.visuals[0].traverse(o => { if (o.material && o.material.opacity < 0.2) dimmed = true; });
ok(dimmed, 'non-active handle dims while dragging');

g.pulse(arrow);
ok(arrow.a.pulse === 1, 'pulse fires');
tickN(60);
ok(arrow.a.pulse === 0, 'pulse decays to zero');

g.show('rotate'); // tool switch pop-in
ok(tickN(10) === true, 'tool switch keeps animating');
tickN(60);
g.placeMove([2, 0.5, 1], 2, new THREE.Quaternion());
g.placeScale([4, 1, 2], 2);
g.setAngleArc(0, 0.2, 1.4);
g.setAngleArc(-1, 0, 0);
g.setTouchPadding(1.6); g.setTouchPadding(1.1);
g.setStyle('compact'); g.placeMove([1, 1, 1], 1, new THREE.Quaternion());
g.setStyle('studio'); g.placeMove([2, 0.5, 1], 2, new THREE.Quaternion()); // restore visibility
ok(g.hits('move').length === 10 && g.hits('rotate').length === 3 && g.hits('scale').length === 6, 'hit caches per tool');
console.log('--- gizmo done');

/* ---------------- snap + box cache ---------------- */
const A = newPart('Block', [0, 0.5, 0]);       // 4 x 1 x 2 at origin
const B = newPart('Block', [10, 0.5, 0]);      // target far away
const nodes = [A, B];
const settings = {
  smartSnap: true, snapFaceFlush: true, snapEdgeAlign: true, snapFloor: false,
  snapScaleFlush: true, preventOverlap: false, showSnapGuides: true, snapRadius: 0.42, moveStep: 0.5,
};
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);

// Free move (no snap candidates nearby)
let r = snapAxisMove({ movingNodes: [A], startPos: [A.pos.slice()], axisVec: X, rawDelta: 2.3, allNodes: nodes, settings, moveStep: 0.5 });
ok(!r.snapped && Math.abs(r.delta - 2.5) < 1e-9, 'free move grid-snaps to 2.5');

// Flush snap: A.max.x = 2; B.min.x = 8 -> flush at delta 6. Raw 6.25 is within snapRadius.
r = snapAxisMove({ movingNodes: [A], startPos: [A.pos.slice()], axisVec: X, rawDelta: 6.25, allNodes: nodes, settings, moveStep: 0.5 });
ok(r.snapped && Math.abs(r.delta - 6) < 1e-9 && /Flush/.test(r.label), `flush snap engages (${r.label})`);
ok(r.guides.length === 1 && r.guides[0].type === 'contact', 'contact guide produced');

// Repeat identical query -> cached boxes give identical answer
const r2 = snapAxisMove({ movingNodes: [A], startPos: [A.pos.slice()], axisVec: X, rawDelta: 6.25, allNodes: nodes, settings, moveStep: 0.5 });
ok(r2.delta === r.delta && r2.label === r.label, 'cached box query is consistent');

// Move B away, invalidate, re-query -> snap must disengage
B.pos = [40, 0.5, 0];
const stale = snapAxisMove({ movingNodes: [A], startPos: [A.pos.slice()], axisVec: X, rawDelta: 6.25, allNodes: nodes, settings, moveStep: 0.5 });
ok(stale.snapped, 'stale cache still snaps (expected until invalidation)');
invalidateBoxCache();
const fresh = snapAxisMove({ movingNodes: [A], startPos: [A.pos.slice()], axisVec: X, rawDelta: 6.25, allNodes: nodes, settings, moveStep: 0.5 });
ok(!fresh.snapped, 'after invalidateBoxCache the moved target no longer snaps');
B.pos = [10, 0.5, 0]; invalidateBoxCache();

// Plane move
r = snapPlaneMove({ movingNodes: [A], startPos: [A.pos.slice()], u: X, v: Z, rawA: 6.25, rawB: 1.1, allNodes: nodes, settings, moveStep: 0.5 });
ok(Math.abs(r.a - 6) < 1e-9 && Math.abs(r.b - 1) < 1e-9, `plane move snaps A flush (${r.a}, ${r.b})`);

// Scale-to-flush: asymmetric face pulls use outward-positive rawDelta.
// A spans -2..2 on X; pulling +X face to flush with B.min.x = 8 means max face = 2 + delta = 8.
A.pos = [0, 0.5, 0]; A.size = [4, 1, 2]; invalidateBoxCache();
r = snapScaleFace({ node: A, startPos: A.pos.slice(), startSize: A.size.slice(), axisIdx: 0, sign: 1, dir: X, rawDelta: 5.75, allNodes: nodes, settings, scaleStep: 0.5, symmetric: false });
ok(r.snapped && Math.abs((2 + r.delta) - 8) < 1e-9, `scale-to-flush reaches neighbor face (delta ${r.delta})`);

// Floor snap for the -Y face (outward = down = positive rawDelta)
const F = newPart('Block', [0, 3, 0]);
invalidateBoxCache();
const rf = snapScaleFace({ node: F, startPos: F.pos.slice(), startSize: F.size.slice(), axisIdx: 1, sign: -1, dir: new THREE.Vector3(0, -1, 0), rawDelta: 2.2, allNodes: [F], settings: { ...settings, snapFloor: true }, scaleStep: 0.5 });
ok(rf.snapped, 'floor snap engages when stretching down');

// 2-tap face connect: attach A's top face onto B's top face
const CA = { worldPoint: new THREE.Vector3(0, 1, 0), worldNormal: new THREE.Vector3(0, 1, 0), localNormal: new THREE.Vector3(0, 1, 0) };
const CB = { worldPoint: new THREE.Vector3(10, 1, 0), worldNormal: new THREE.Vector3(0, 1, 0), localNormal: new THREE.Vector3(0, 1, 0) };
const res = computeFaceConnect({ sourceNode: A, sourceHit: CA, targetNode: B, targetHit: CB, settings });
ok(Array.isArray(res.pos) && res.pos.length === 3 && Math.abs(res.pos[1] - 1.5) < 1e-6, `face connect lands flush (y=${res.pos[1]})`);

// dropToSurface
const D = newPart('Block', [10, 9, 0]);
ok(dropToSurface([D], [B, D]) === true, 'drop reports a change');
ok(Math.abs(worldBox(D).min.y - 1) < 1e-6, `dropped onto B's top (y=${worldBox(D).min.y})`);

// align / stack / distribute / mirror / arrays
const P1 = newPart('Block', [0, 0.5, 0]), P2 = newPart('Block', [5, 0.5, 3]), P3 = newPart('Block', [9, 0.5, 7]);
const grp = [P1, P2, P3];
alignNodes(grp, 0, 'min');
ok(Math.abs(worldBox(P2).min.x - worldBox(P1).min.x) < 1e-6, 'align min X matched');
stackNodes(grp, 1, 1);
distributeNodes(grp, 2);
const mir = mirrorNodes(grp, 0, true);
ok(mir.length === 3 && mir.every(m => m.id !== grp[0].id), 'mirror duplicates with fresh ids');
const lin = buildLinearArray(grp, 2, [5, 0, 0]);
ok(lin.length === 6, 'linear array count');
const rad = buildRadialArray(grp.slice(0, 1), 4, 3, 1);
ok(rad.length === 3, 'radial array count');

/* ---------------- CSG + caches ---------------- */
const U1 = newPart('Block', [0, 1, 0]), U2 = newPart('Block', [1.5, 1, 0]);
const u = makeUnion([U1, U2], 'union');
ok(!!u && u.children.length === 2, 'union built');
const geo1 = unionGeo(u);
ok(geo1.attributes.position && geo1.attributes.position.count > 0, 'union geometry has vertices');
ok(geo1 === unionGeo(u), 'per-node unionGeo cache returns same geometry');
ok(JSON.stringify(u).indexOf('__ugc') === -1, '__ugc stays out of JSON (non-enumerable)');
const rt = parseProject(serialize({ name: 'T', nodes: [u] }));
ok(rt.nodes[0].type === 'union' && unionGeo(rt.nodes[0]).attributes.position.count > 0, 'serialize round-trip + CSG');
const parts = separate(u);
ok(parts.length === 2 && parts[0].type === 'part', 'separate restores children');
const iv = projectNodeAlongDir(U1, new THREE.Vector3(0, 1, 0));
ok(iv.max > iv.min, 'support projection works');
ok(unitGeo('Wedge').attributes.position.count > 0 && localBox(U1).max.x === 2, 'unit geoms + localBox');

/* ---------------- snap visuals ---------------- */
const sv = createSnapVisuals();
sv.setGuides([{ type: 'contact', axisIdx: 0, coord: 8, o1: 1, o2: 2, a1: 0, b1: 1, a2: -1, b2: 1, color: 0x34d399 },
  { type: 'line', from: new THREE.Vector3(), to: new THREE.Vector3(1, 0, 0), color: 0x38bdf8 },
  { type: 'floor', box: new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1)), color: 0x34d399 }]);
ok(sv.group.children[0].children.length === 3, 'three guide types render');
sv.setConnectSource({ worldPoint: new THREE.Vector3(), worldNormal: new THREE.Vector3(0, 1, 0) }, 0x0d99ff);
sv.clearConnect(); sv.clearGuides();
ok(true, 'snap visuals clean up');

// clone independence
const c = cloneNode(u);
ok(c.id !== u.id && structKey(c) === structKey(u), 'clone keeps structure, new id');

console.log(fails === 0 ? '\nALL SMOKE TESTS PASSED' : `\n${fails} TEST(S) FAILED`);
process.exit(fails === 0 ? 0 : 1);