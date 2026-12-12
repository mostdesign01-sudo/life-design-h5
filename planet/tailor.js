import * as THREE from "three";
import { mergeGeometries, taperedTube } from "./geo.js";

// The details live in the GLB's joint coordinates. Bake their colours and
// transforms once, so nothing here needs updating when a joint moves.
function tint(geometry, color) {
  const values = new Float32Array(geometry.attributes.position.count * 3);
  const rgb = new THREE.Color(color);
  for (let i = 0; i < values.length; i += 3) rgb.toArray(values, i);
  geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
  return geometry;
}

function oval(color, x, y, z, rx, ry, rz, tilt = 0) {
  return tint(new THREE.SphereGeometry(1, 10, 6).scale(rx, ry, rz).rotateZ(tilt).translate(x, y, z), color);
}

function curl(color, points, radius, segments = 10) {
  const path = points.map((p) => new THREE.Vector3(...p));
  return tint(
    taperedTube(path, (t) => radius * Math.sqrt(1 - Math.max(0, (t - 0.78) / 0.22) ** 2), {
      segments,
      radial: 7,
    }),
    color,
  );
}

function replaceHand(hand, parts) {
  const original = hand.geometry;
  hand.geometry = mergeGeometries(parts, true);
  original.dispose();
}

function relaxedHand(hand) {
  const skin = new THREE.Color().fromBufferAttribute(hand.geometry.attributes.color, 0);
  const parts = [oval(skin, -0.069, -0.333, 0.005, 0.027, 0.036, 0.034)];
  // Loose fingers fall toward the thigh, with the thumb over the index.
  for (let i = 0; i < 4; i++) {
    const z = 0.028 - i * 0.015;
    const y = [-0.387, -0.392, -0.387, -0.378][i];
    parts.push(
      curl(
        skin,
        [
          [-0.075, -0.342, z],
          [-0.078, -0.359, z],
          [-0.073, y + 0.009, z - 0.001],
          [-0.059, y, z - 0.003],
        ],
        0.0105 - i * 0.00045,
        7,
      ),
    );
  }
  parts.push(
    curl(
      skin,
      [
        [-0.068, -0.326, 0.021],
        [-0.058, -0.342, 0.031],
        [-0.047, -0.363, 0.025],
      ],
      0.013,
      7,
    ),
  );
  replaceHand(hand, parts);
}

function grip(hand) {
  const skin = new THREE.Color().fromBufferAttribute(hand.geometry.attributes.color, 0);
  const parts = [
    oval(skin, 0.144, -0.169, 0.086, 0.034, 0.039, 0.026),
    oval(skin, 0.158, -0.169, 0.105, 0.021, 0.04, 0.026),
  ];
  // Four progressively shorter fingers curl around the front of the crook.
  for (let i = 0; i < 4; i++) {
    const y = -0.144 - i * 0.0165;
    const x = 0.133 - 0.0007 * i;
    const z = 0.105 - 0.0004 * i;
    parts.push(
      curl(
        skin,
        [
          [x + 0.024, y - 0.002, z + 0.003],
          [x + 0.024, y, z + 0.019],
          [x + 0.011, y, z + 0.029],
          [x - 0.009, y - 0.002, z + 0.029],
          [x - 0.023 + i * 0.002, y - 0.005, z + 0.012 + i * 0.002],
        ],
        0.0115 - 0.0005 * i,
      ),
    );
  }
  parts.push(
    curl(
      skin,
      [
        [0.14, -0.158, 0.08],
        [0.119, -0.144, 0.087],
        [0.109, -0.14, 0.111],
        [0.116, -0.149, 0.135],
        [0.133, -0.161, 0.141],
      ],
      0.0135,
    ),
  );

  // Follow the bend of the wood above and below the palm.
  const collar = (x, y, z, radius, height, angle, color) =>
    tint(new THREE.CylinderGeometry(radius, radius, height, 10).rotateZ(-angle).translate(x, y, z), color);
  const brass = 0xe3aa5f;
  parts.push(
    collar(0.132, -0.169, 0.105, 0.0175, 0.137, 0.04, 0x633529),
    collar(0.1346, -0.104, 0.107, 0.0205, 0.011, 0.09, brass),
    collar(0.134, -0.119, 0.106, 0.0187, 0.006, 0.09, 0xae6a3c),
    collar(0.1295, -0.229, 0.104, 0.02, 0.01, 0.04, brass),
  );
  replaceHand(hand, parts);
}

function hatPin(head, material) {
  // A four-point compass worked into the folded brim, between two ribs.
  const backing = oval(0x1d5252, 0, 0, 0, 0.035, 0.035, 0.007);
  const edge = tint(new THREE.TorusGeometry(0.031, 0.0024, 4, 16).translate(0, 0, 0.004), 0xd49b54);
  const points = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 ? 0.009 : 0.025;
    points.push(new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), 0.007));
  }
  const faces = [];
  for (let i = 0; i < 8; i++) faces.push(8, i, (i + 1) % 8);
  points.push(new THREE.Vector3(0, 0, 0.014));
  const star = new THREE.BufferGeometry().setFromPoints(points).setIndex(faces).toNonIndexed();
  star.computeVertexNormals();
  const pin = new THREE.Mesh(mergeGeometries([backing, edge, tint(star, 0xffdb86)], true), material);
  pin.name = "compassPin";
  pin.position.set(-0.092, 0.293, 0.19);
  pin.rotation.set(-0.135, -0.45, 0);
  head.add(pin);
}

export function tailorTraveler({ body, head, arms }) {
  const [free, held] = arms.map((arm) => arm.children.find((obj) => obj.material?.name === "Skin"));
  if (free) relaxedHand(free);
  if (held) grip(held);
  const cloth = head.children.find((obj) => obj.material?.name === "Textiles");
  if (!cloth) return;
  hatPin(head, cloth.material);

  const toggles = [];
  for (const [y, z] of [
    [0.623, 0.115],
    [0.555, 0.122],
    [0.487, 0.126],
  ]) {
    toggles.push(
      oval(0x76372a, 0, y, z, 0.034, 0.01, 0.005),
      oval(0xe3aa5f, 0, y, z + 0.005, 0.022, 0.007, 0.006, 0.09),
    );
  }
  const closures = new THREE.Mesh(mergeGeometries(toggles, true), cloth.material);
  closures.name = "coatToggles";
  body.add(closures);
}
