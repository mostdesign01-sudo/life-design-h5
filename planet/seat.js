import * as THREE from "three";
import { surfaceRadius } from "./geo.js";

// All dimensions are bench-local. Both the live scene and promo stage use this
// same seat, including when the procedural traveler is replaced by the GLB.
export const SEAT = { width: 1.22, top: 0.3225, guestX: 0.135, guestZ: 0.126, bagX: -0.367, bagZ: 0.045 };
const chairPoint = new THREE.Vector3();
const stickTip = new THREE.Vector3();
const bent = new WeakMap();
const scarfOrigins = new WeakMap();

// The authored legs pivot at the hip. Make a second, knee-bent rest pose once,
// retaining the original vertex colours and the shape of each rigid boot.
// Only the cloth across the knee uses a blend of the two joint transforms.
function seatedLeg(leg) {
  const changes = [];
  leg.traverse((node) => {
    if (!node.isMesh) return;
    const standing = node.geometry;
    const folded = standing.clone();
    const pos = folded.attributes.position;
    const normal = folded.attributes.normal;
    node.updateMatrix();
    const inv = node.matrix.clone().invert();
    const v = new THREE.Vector3(),
      n = new THREE.Vector3(),
      knee = new THREE.Vector3(0, -0.171, 0);
    const axis = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(node.matrix);
      const angle = 1.4 * THREE.MathUtils.smoothstep(-v.y, 0.112, 0.221);
      v.sub(knee).applyAxisAngle(axis, angle).add(knee).applyMatrix4(inv);
      pos.setXYZ(i, v.x, v.y, v.z);
      n.fromBufferAttribute(normal, i)
        .transformDirection(node.matrix)
        .applyAxisAngle(axis, angle)
        .transformDirection(inv);
      normal.setXYZ(i, n.x, n.y, n.z);
    }
    folded.computeBoundingSphere();
    folded.computeBoundingBox();
    changes.push({ node, standing, folded });
  });
  bent.set(leg, changes);
  return changes;
}

function foldKnees(legs, sit) {
  for (const leg of legs) {
    const changes = bent.get(leg) || (sit && seatedLeg(leg));
    if (changes) for (const { node, standing, folded } of changes) node.geometry = sit ? folded : standing;
  }
}

// Both shoulder straps are part of the same exported mesh as the coat.
// Split by the leather dye once, keeping the shared material and vertex data.
export function travelHarness(body, pack) {
  const coat = body.children.find((m) => m.isMesh && m.material.name === "Textiles" && m.geometry.index);
  if (!coat) return;
  const g = coat.geometry,
    c = g.getAttribute("color");
  if (!c) return;
  const leather = (i) =>
    Math.abs(c.getX(i) - 0.3467) < 0.001 &&
    Math.abs(c.getY(i) - 0.2384) < 0.001 &&
    Math.abs(c.getZ(i) - 0.08866) < 0.001;
  const indices = [];
  for (let i = 0; i < g.index.count; i += 3) {
    if (!leather(g.index.getX(i))) indices.push(g.index.getX(i), g.index.getX(i + 1), g.index.getX(i + 2));
  }
  const plain = new THREE.BufferGeometry();
  for (const [key, attr] of Object.entries(g.attributes)) plain.setAttribute(key, attr);
  plain.setIndex(indices);
  // Off the shoulders the straps lie flat against the bag, below its top roll.
  const loops = new THREE.Group();
  const strap = new THREE.MeshStandardMaterial({ color: 0x986536, roughness: 0.92 });
  for (const x of [-0.093, 0.093]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.072, 0.074),
      new THREE.Vector3(x, 0.021, 0.124),
      new THREE.Vector3(x, -0.13, 0.13),
      new THREE.Vector3(x, -0.194, 0.087),
    ]);
    loops.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.014, 6, false), strap));
  }
  loops.visible = false;
  pack.add(loops);
  return (sitting) => {
    coat.geometry = sitting ? plain : g;
    loops.visible = sitting;
  };
}

export function leaveSeat(traveler) {
  if (!traveler.seatedBody) return;
  foldKnees(traveler.legs, false);
  const { pack, body, scarf } = traveler;
  const origin = scarfOrigins.get(scarf);
  if (origin) scarf.position.copy(origin);
  pack.position.set(0, 0.58 - traveler.drop, body.name === "body" ? -0.216 : -0.165);
  pack.scale.setScalar(1);
  pack.rotation.set(0, 0, 0);
  traveler.group.scale.setScalar(1);
  traveler.harness?.(false);
  traveler.contact.visible = true;
  traveler.seatedBody = null;
}

export function sitTraveler(traveler, bench, time, notice, still) {
  const { body, group, pack, legs, arms, scarf, head, charm } = traveler;
  const glb = body.name === "body";
  const hip = 0.38 - traveler.drop;
  const hipY = SEAT.top + (glb ? 0.088 : 0.081);
  if (traveler.seatedBody !== body) {
    foldKnees(legs, true);
    traveler.seatedBody = body;
    if (glb && !scarfOrigins.has(scarf)) scarfOrigins.set(scarf, scarf.position.clone());
    traveler.harness?.(true);
    traveler.contact.visible = false;
  }
  bench.updateWorldMatrix(true, false);
  chairPoint.set(SEAT.guestX, hipY - hip, SEAT.guestZ);
  group.position.copy(chairPoint).applyMatrix4(bench.matrixWorld);
  group.quaternion.copy(bench.quaternion);
  group.scale.copy(bench.scale);
  // Breathe above the hips. Feet, luggage and the staff's tip have separate
  // contact points, so none of them move up and down with the chest.
  const breath = still ? 0 : Math.sin(time * 1.49) * 0.006;
  body.scale.set(1, 1 + breath, 1);
  body.rotation.set(0, 0, 0);
  body.position.set(0, -hip * breath, 0);
  const localY = (y) => hip + (y - hipY) / body.scale.y;
  pack.scale.set(1, 1 / body.scale.y, 1);
  pack.position.set(
    SEAT.bagX - SEAT.guestX,
    localY(SEAT.top + (glb ? 0.26653 : 0.19)),
    SEAT.bagZ - SEAT.guestZ,
  );
  pack.rotation.set(0, -0.075, 0);
  charm.rotation.z = 0;
  legs.forEach((leg, i) => {
    leg.position.y = hip;
    leg.rotation.set(-Math.PI / 2, 0, (i ? 1 : -1) * 0.045);
  });
  arms[0].rotation.set(-0.52, 0, 0.025);
  arms[1].rotation.set(-0.075, 0, -0.025);
  const arm = arms[1];
  stickTip.set(glb ? 0.118 : 0.02, glb ? -0.699 : -0.65, glb ? 0.096 : 0.06).applyQuaternion(arm.quaternion);
  chairPoint.set(SEAT.guestX + arm.position.x + stickTip.x, 0, SEAT.guestZ + arm.position.z + stickTip.z);
  chairPoint.applyMatrix4(bench.matrixWorld);
  const radius = chairPoint.length();
  const ground = surfaceRadius(chairPoint.normalize()) - radius;
  arm.position.y = localY(ground) - stickTip.y;
  if (glb) {
    // With the bag gone the loose end hangs down the back of the coat.
    scarf.position.set(-0.096, 0.747, -0.111);
    scarf.rotation.set(0.14, -0.23, 1.12 + 0.032 * (still ? 0 : Math.sin(time * 1.8)));
  }
  // Let the gaze settle on the sky before a small glance at the bag.
  head.rotation.y -= 0.19 * notice;
  head.rotation.z -= notice * 0.015;
}
