import * as THREE from "three";
import { softTexture } from "./look.js";

const { smootherstep: ease } = THREE.MathUtils;
const V = THREE.Vector3;
const X = new V(1, 0, 0),
  Y = new V(0, 1, 0),
  Z = new V(0, 0, 1);
export const BOX_YAW = -0.14;
export const SLOT_Y = 0.564;

// Offset the free shoulder toward the slot without bringing the stick
// across the post. Gameplay, replay and the film use the same footing.
export function postSpot(obj, radius) {
  const offset = new V(-0.82, 0, -0.57)
    .normalize()
    .applyAxisAngle(Y, BOX_YAW)
    .applyQuaternion(obj.parts[0].quaternion);
  const arc = 0.593 / radius;
  return obj.dir.clone().multiplyScalar(Math.cos(arc)).addScaledVector(offset, Math.sin(arc)).normalize();
}

// The travelling envelope is a physical object. No diary text is drawn on it.
function stationery() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff2c7";
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = "#e8c089";
  ctx.beginPath();
  ctx.moveTo(0, 160);
  ctx.lineTo(128, 51);
  ctx.lineTo(256, 160);
  ctx.fill();
  ctx.fillStyle = "#fff7da";
  ctx.strokeStyle = "#96512f";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(128, 97);
  ctx.lineTo(256, 0);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#b52a25";
  ctx.beginPath();
  ctx.arc(128, 91, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffdc86";
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      r = i % 2 ? 6 : 20;
    ctx.lineTo(128 + r * Math.cos(a), 91 + r * Math.sin(a));
  }
  ctx.fill();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const card = new THREE.Mesh(
    new THREE.BoxGeometry(0.168, 0.105, 0.005),
    new THREE.MeshStandardMaterial({
      map,
      roughness: 0.92,
      emissive: 0xffcf7e,
      emissiveIntensity: 0.19,
    }),
  );
  card.name = "outgoing-letter";
  return card;
}

// The fly touches the hand at the lights and leads the eye to the sprout.
// Endpoints are in the local frames of the animated meshes, never screen pixels.
export function createLetter(scene, traveler, objects) {
  const card = stationery();
  const fly = new THREE.Group();
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: softTexture(),
      color: 0xffbb45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  halo.scale.setScalar(0.34);
  const spark = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 10, 7),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.1, 0.64) }),
  );
  const wings = [-1, 1].map((side) => {
    const wing = new THREE.Mesh(
      new THREE.SphereGeometry(1, 7, 4),
      new THREE.MeshBasicMaterial({ color: 0xffefad, transparent: true, opacity: 0.8, depthWrite: false }),
    );
    wing.scale.set(0.032, 0.008, 0.016);
    wing.position.set(side * 0.031, 0.022, 0);
    return wing;
  });
  fly.name = "guide-firefly";
  fly.add(halo, spark, ...wings);
  scene.add(card, fly);
  card.visible = fly.visible = false;
  const a = new V(),
    b = new V(),
    hand = new V(),
    grip = new V();
  const wrist = new THREE.Quaternion(),
    box = new THREE.Quaternion(),
    flat = new THREE.Quaternion();
  const rot = new THREE.Quaternion();
  const sign = objects.sign.parts[0];
  let previous,
    entered = 0;

  function update(id, time, still, posted = false, delivery = -1, free = false) {
    if (previous !== id) {
      previous = id;
      entered = time;
    }
    const age = still ? 1.6 : Math.max(0, time - entered);
    const t = still ? 0 : time;
    const { pack, body, arms } = traveler;
    const glb = body.name === "body";
    const palm = arms[0];
    const mailing = id === "sign" && (!posted || delivery >= 0);
    card.visible = (!posted || mailing) && (free || !!id) && delivery < 0.86;
    if (card.visible && !mailing) {
      pack.updateWorldMatrix(true, false);
      card.position.set(0, glb ? -0.056 : 0.027, glb ? -0.12 : -0.105).applyMatrix4(pack.matrixWorld);
      card.quaternion
        .setFromRotationMatrix(pack.matrixWorld)
        .normalize()
        .multiply(rot.setFromAxisAngle(Z, -0.09));
    }
    if (mailing || id === "lanterns") {
      palm.updateWorldMatrix(true, false);
      if (glb) grip.set(-0.064, -0.35, 0.02);
      else grip.set(-0.018, -0.28, 0.018);
      hand.copy(grip).applyMatrix4(palm.matrixWorld);
    }
    if (mailing && card.visible) {
      sign.updateWorldMatrix(true, false);
      box.copy(sign.quaternion).multiply(rot.setFromAxisAngle(Y, BOX_YAW));
      // Aim at the nearer of the two slots. Align the thin edge with the brass
      // lip before advancing the paper through the last 12 cm.
      const side = Math.sign(a.copy(hand).sub(sign.position).dot(b.copy(X).applyQuaternion(box))) || -1;
      const phase = Math.max(0, delivery);
      const roll = ease(phase, 0, 0.53);
      const approach = ease(phase, 0.4, 0.59);
      const slide = ease(phase, 0.56, 0.86);
      // Guide the free arm from the shoulder. The sleeve keeps its length,
      // and the fingers release only after the leading edge is in the slot.
      const press = ease(phase, 0.12, 0.53) * (1 - ease(phase, 0.7, 1.02));
      if (press > 0) {
        b.set(side * (0.366 - 0.055 * ease(phase, 0.56, 0.71)), SLOT_Y, 0)
          .applyQuaternion(box)
          .add(sign.position);
        palm.parent.worldToLocal(b).sub(palm.position).normalize();
        a.copy(grip).applyQuaternion(palm.quaternion).normalize();
        rot.setFromUnitVectors(a, b);
        wrist.copy(palm.quaternion).premultiply(rot);
        palm.quaternion.slerp(wrist, press);
        palm.updateWorldMatrix(false, false);
        hand.copy(grip).applyMatrix4(palm.matrixWorld);
      }
      wrist
        .copy(box)
        .multiply(rot.setFromAxisAngle(Y, side * 0.24))
        .multiply(rot.setFromAxisAngle(Z, side * 0.23));
      flat.copy(box).multiply(rot.setFromAxisAngle(X, -Math.PI / 2));
      card.quaternion.copy(wrist).slerp(flat, roll);
      a.set(-side * 0.061, 0.019 * (1 - roll), 0.007 * (1 - roll))
        .applyQuaternion(wrist)
        .add(hand);
      b.set(side * (0.302 - 0.195 * slide), SLOT_Y, 0)
        .applyQuaternion(box)
        .add(sign.position);
      card.position.lerpVectors(a, b, approach);
    }

    fly.visible = !!id;
    if (!fly.visible) return;
    const root = objects[id].parts[0];
    root.updateWorldMatrix(true, false);
    const drift = Math.sin(t * 1.68),
      flick = Math.sin(t * 2.33);
    const u = ease(age, 0.18, 1.5);
    switch (id) {
      case "spring":
        a.set(-0.4 + 0.58 * u + 0.24 * drift, 0.27 + 0.08 * flick, 0.18 * Math.cos(t * 1.24));
        break;
      case "workshop":
        a.set(0.55 + 0.34 * drift, 0.88 + 0.41 * u + 0.12 * flick, 0.56);
        break;
      case "bench":
        // A single point of warm light above the roll. Keep the sky still.
        a.set(-0.4 - 0.14 * drift, 0.98 + 0.065 * flick, -0.07);
        break;
      case "lanterns": {
        const land = ease(age, 0.28, 1.17) * (1 - ease(age, 2.05, 3.25));
        a.set(0.33 + 0.2 * drift, 1.15 + 0.12 * flick, 0.24);
        b.copy(hand).addScaledVector(traveler.group.position, 0.011);
        a.applyMatrix4(root.matrixWorld).lerp(b, land);
        a.addScaledVector(objects.lanterns.dir, 0.13 * Math.sin(land * Math.PI));
        break;
      }
      case "vine":
        a.set(-0.35 + 0.1 * drift, 0.62 - 0.18 * u + 0.07 * flick, -0.5);
        break;
      case "sign":
        a.set(-0.22 + 0.14 * drift, 1.29 + 0.08 * flick, 0.12);
        if (delivery >= 0) a.y += ease(delivery, 0.65, 1.36) * 0.47;
        break;
      default:
        fly.visible = false;
        return;
    }
    if (id !== "lanterns") a.applyMatrix4(root.matrixWorld);
    fly.position.copy(a);
    fly.quaternion.copy(root.quaternion);
    fly.scale.setScalar((id === "bench" ? 0.72 : 1) * ease(age, 0, 0.29));
    halo.material.opacity = 0.62 + 0.26 * Math.sin(t * 3.41);
    wings.forEach((wing, i) => {
      wing.rotation.z = (i ? 1 : -1) * (0.63 + 0.49 * Math.sin(t * 28));
    });
  }
  return { update, card, fly };
}
