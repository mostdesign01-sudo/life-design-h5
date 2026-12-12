import { tailorTraveler } from "./tailor.js";
import * as THREE from "three";
import { BOX_YAW, SLOT_Y } from "./letter.js";
import { SEAT, travelHarness } from "./seat.js";
import { RoundedBoxGeometry } from "../vendor/three-addons/geometries/RoundedBoxGeometry.js";
import {
  R, shared, seeThrough, patchMaterial, mergeStatic, mergeGeometries,
  taperedTube, lumpGeometry
} from "./geo.js";
import { softTexture, blobTexture, woodTexture, shingleTexture, stoneTexture } from "./look.js";

export const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, envMapIntensity: 0.25, ...extra });

export const textured = (map, extra = {}) =>
  new THREE.MeshStandardMaterial({ map, roughness: 0.9, metalness: 0, envMapIntensity: 0.3, ...extra });

export function shadow(obj) {
  obj.traverse(node => {
    if (node.isMesh && !node.userData.noShadow) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });
  return obj;
}

const BLOB = blobTexture();
const SOFT = softTexture();

export function addBlob(group, radius, opacity = 0.45, color = 0x353126) {
  // Hug the sphere: on a planet of radius R a flat tangent disk floats r²/2R above the ground at
  // its edge, so droop the disk to follow the curvature before rotating it into place.
  const geo = new THREE.CircleGeometry(radius, 40);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    pos.setZ(i, 0.014 - (x * x + y * y) / (2 * R));
  }
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  const blob = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: BLOB, transparent: true, opacity, depthWrite: false, color,
      polygonOffset: true, polygonOffsetFactor: -2
    })
  );
  blob.position.y = 0.004;
  blob.userData.noShadow = true;
  blob.renderOrder = 1;
  group.add(blob);
  return blob;
}

export function addHalo(parent, position, size, color = 0xffc66b) {
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: SOFT, color, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  halo.position.copy(position);
  halo.scale.setScalar(size);
  parent.add(halo);
  return halo;
}

const FOLIAGE_DARK = new THREE.Color("#395746");
const FOLIAGE_LIGHT = new THREE.Color("#93a371");
const foliageMat = seeThrough(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.3 }));

function foliageShadow(group) {
  group.traverse(node => {
    if (node.isMesh && node.material === foliageMat) node.receiveShadow = false;
  });
  return group;
}

// Paint merged crown lumps: height grade plus soft AO where blobs overlap.
function paintFoliage(geo, lumps, dark, light) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.001, maxY - minY);
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    const t = THREE.MathUtils.clamp((v.y - minY) / span, 0, 1);
    c.copy(dark).lerp(light, t * t * (3 - 2 * t));
    let ao = 0;
    for (let k = 0; k < lumps.length; k += 1) {
      const L = lumps[k];
      const dx = v.x - L.x;
      const dy = v.y - L.y;
      const dz = v.z - L.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      ao += THREE.MathUtils.clamp(1 - d / (L.r * 1.15), 0, 1);
    }
    ao = THREE.MathUtils.clamp((ao - 1) * 0.55, 0, 0.55);
    // Down-facing patches stay a touch cooler so the crown reads painted, not flat.
    const down = THREE.MathUtils.clamp((-v.y + lumps[0].y) * 0.4, 0, 0.15);
    c.multiplyScalar(1 - ao * 0.4 - down);
    c.offsetHSL(0, 0, Math.sin(v.x * 31 + v.z * 17) * 0.02);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makeCrown(rand, blobCount, spread, yJitter) {
  const crown = new THREE.Group();
  crown.userData.keep = true;
  const parts = [];
  const lumps = [];
  for (let i = 0; i < blobCount; i += 1) {
    const a = (i / blobCount) * Math.PI * 2 + rand();
    const r = 0.24 + rand() * 0.17;
    const ox = i === 0 ? 0 : Math.cos(a) * spread;
    const oy = i === 0 ? 0.32 : (rand() - 0.3) * yJitter;
    const oz = i === 0 ? 0 : Math.sin(a) * spread;
    const geo = lumpGeometry(r, rand() * 100, { detail: 2, amount: 0.16 + rand() * 0.06, squash: 0.62 + rand() * 0.20 });
    const matrix = new THREE.Matrix4().makeTranslation(ox, oy, oz);
    parts.push({ geometry: geo, matrix });
    lumps.push({ x: ox, y: oy, z: oz, r });
  }
  // Small overlapping sprays interrupt the contour of the larger boughs.
  // They share the crown geometry and its shadow-to-sun colour ramp.
  for (const lobe of lumps) {
    for (let j = 0; j < 5; j++) {
      const angle = j * 2.4 + lobe.x * 5;
      const leaf = lumpGeometry(lobe.r * 0.42, angle, { detail: 0, amount: 0.20, squash: 0.50 });
      const matrix = new THREE.Matrix4().makeRotationY(angle);
      matrix.setPosition(lobe.x + Math.cos(angle) * lobe.r * 0.82,
        lobe.y + lobe.r * (0.16 + 0.10 * j), lobe.z + Math.sin(angle) * lobe.r * 0.82);
      parts.push({ geometry: leaf, matrix });
    }
  }
  const merged = paintFoliage(mergeGeometries(parts, false), lumps, FOLIAGE_DARK, FOLIAGE_LIGHT);
  const mesh = new THREE.Mesh(merged, foliageMat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  crown.add(mesh);
  return crown;
}

export function buildTree(rand, scale = 1) {
  const group = new THREE.Group();
  const bark = new THREE.Color("#6e4a32");
  const barkLight = new THREE.Color("#8a6240");
  const trunkPoints = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    trunkPoints.push(new THREE.Vector3(
      Math.sin(t * 1.4) * 0.07 * t,
      t * 1.05,
      Math.cos(t * 0.9) * 0.045 * t
    ));
  }
  const trunkGeo = taperedTube(trunkPoints, t => 0.13 * (1 - t * 0.55) * (1 + (1 - t) * (1 - t) * 0.35), {
    segments: 14,
    radial: 7,
    colorAt: (t, c) => c.copy(bark).lerp(barkLight, t * 0.35)
  });
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  group.add(trunk);

  for (let i = 0; i < 2; i += 1) {
    const a = rand() * Math.PI * 2;
    const branch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.035, 0.28, 5),
      mat(0x6e4a32)
    );
    branch.position.set(Math.cos(a) * 0.08, 0.72 + rand() * 0.12, Math.sin(a) * 0.08);
    branch.rotation.z = Math.cos(a) * 0.9;
    branch.rotation.x = Math.sin(a) * 0.7;
    group.add(branch);
  }

  const crown = makeCrown(rand, 5 + Math.floor(rand() * 3), 0.42, 0.46);
  crown.position.y = 1.05;
  group.add(crown);
  addBlob(group, 0.7, 0.4);
  group.scale.setScalar(scale);
  foliageShadow(shadow(group));
  mergeStatic(group);
  return { group, crown, phase: rand() * 6 };
}

export function buildBush(rand, scale = 1) {
  const group = new THREE.Group();
  const blobs = 2 + Math.floor(rand() * 2);
  const parts = [];
  const lumps = [];
  for (let i = 0; i < blobs; i += 1) {
    const r = 0.16 + rand() * 0.1;
    const ox = (rand() - 0.5) * 0.3;
    const oy = 0.1 + rand() * 0.05;
    const oz = (rand() - 0.5) * 0.3;
    const geo = lumpGeometry(r, rand() * 80, { detail: 2, amount: 0.18, squash: 0.75 });
    parts.push({ geometry: geo, matrix: new THREE.Matrix4().makeTranslation(ox, oy, oz) });
    lumps.push({ x: ox, y: oy, z: oz, r });
  }
  const mesh = new THREE.Mesh(paintFoliage(mergeGeometries(parts, false), lumps, FOLIAGE_DARK, FOLIAGE_LIGHT), foliageMat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  group.add(mesh);
  addBlob(group, 0.35, 0.35);
  group.scale.setScalar(scale);
  foliageShadow(shadow(group));
  mergeStatic(group);
  return group;
}

// Use the scene's actual prefiltered sky. Ripple slopes are transformed from
// pond space to view space, so the reflected sky tracks the moving camera.
function waterMaterial() {
  const material = mat(0xffffff, {
    roughness: 0.15, envMapIntensity: 1.15, emissive: 0x021b22, emissiveIntensity: 0.38
  });
  material.defines.NO_OUTLINE = "";
  const uBurst = { value: 0 };
  material.userData.uBurst = uBurst;
  patchMaterial(material, "springWater", shader => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uHealth = shared.uHealth;
    shader.uniforms.uSunTint = shared.uSunTint;
    shader.uniforms.uBurst = uBurst;
    material.userData.uniforms = shader.uniforms;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        varying vec2 vPond;
        varying vec3 vAxis;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vPond = position.xy / .85;
        vAxis = normalize(normalMatrix[0]);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uTime, uHealth, uBurst;
        uniform vec3 uSunTint;
        varying vec2 vPond;
        varying vec3 vAxis;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float clarity = smoothstep(.02, .82, uHealth);
        float depthR = length(vPond);
        vec2 flow = sin(vPond.yx * vec2(8., 13.) + uTime * vec2(.62, -.54));
        vec2 p = vPond + .028 * flow;
        // Three crossing wave trains make soft, irregular refracted lines.
        vec3 waves = sin(vec3(p.x * 17., p.y * 29., dot(p, vec2(19., 25.)))
          + uTime * vec3(.9, -.8, .65));
        float caustic = abs(dot(waves, vec3(.53,.68,.61)));
        float px = max(.025, fwidth(caustic));
        float vein = 1. - smoothstep(.02, .12 + px, caustic);
        float shallows = smoothstep(.10, .97, length(p + vec2(.12, .05)));
        vec3 deep = mix(vec3(.10,.165,.109), vec3(.007,.093,.215), clarity);
        vec3 bank = mix(vec3(.30,.345,.159), vec3(.096,.53,.46), clarity);
        vec3 bed = mix(deep, bank, shallows);
        bed += vein * vec3(.031,.078,.061) * (.12 + .88 * clarity)
          * smoothstep(.05,.73,depthR) * (1. - smoothstep(.44,1.25,px));
        float phase = length(p) * 22. - uTime * 2.2;
        float surge = sin(31. * depthR - uTime * 6.) * uBurst;
        float shore = smoothstep(.80,.97,length(p));
        float crest = smoothstep(.88,1.,sin(phase)) * smoothstep(-.3,.87,flow.x + .5 * flow.y);
        bed += vec3(.33,.44,.38) * (.55 * shore + .47 * crest) * (.45 + .55 * clarity);
        diffuseColor.rgb = bed;`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec2 slope = vec2(waves.x + .6 * waves.z, waves.y + .55 * waves.z) * .057
          + vPond * (.036 * cos(phase) + .108 * surge);
        normal = normalize(normal + slope.x * vAxis + slope.y * cross(normal, vAxis));`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        // Glints break into short strokes along the ripples, never a flat white disk.
        float sky = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.);
        float spark = smoothstep(.83,.99,waves.y) * smoothstep(.85,1.,waves.x * .4 + waves.z * .6);
        float shine = (.23 * sky + .86 * spark) * (.052 + .95 * clarity);
        totalEmissiveRadiance += uSunTint * shine + vec3(.05,.24,.34) * (.25 + .75 * surge * surge) * clarity;`);
  });
  return material;
}

// Sink a continuous moss bank under the stones. The outside lip drops
// below the curved terrain, even when the water is viewed at grazing angles.
function springBank() {
  const coast = new THREE.RingGeometry(.77, 1.18, 64, 4);
  const pos = coast.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const profile = [-.036,.053,.021,-.061,-.205];
  const palette = [0x416957,0xb9ab70,0x9e9e60,0x879252,0x5f7745].map(c => new THREE.Color(c));
  const tone = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getY(i), pos.getX(i));
    const ring = Math.floor(i / 65);
    const wave = .55 * Math.sin(a * 5) + .3 * Math.sin(a * 11) + .15 * Math.sin(a * 19);
    const r = .77 + ring * .1025 + .052 * wave;
    pos.setXYZ(i, r * Math.cos(a), r * Math.sin(a), profile[ring] + wave * .014);
    tone.copy(palette[ring]).multiplyScalar(.93 + .21 * wave).toArray(colors, i * 3);
  }
  coast.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  coast.computeVertexNormals();
  return coast.rotateX(-Math.PI / 2);
}

const ROCK_GEO = (() => {
  const geo = new THREE.IcosahedronGeometry(0.11, 1);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const stone = new THREE.Color("#aca397");
  const moss = new THREE.Color("#809663");
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(1 + Math.sin(v.x * 40) * 0.08 + Math.sin(v.z * 33) * 0.06);
    v.y *= 0.7;
    pos.setXYZ(i, v.x, v.y, v.z);
    c.copy(stone).lerp(moss, THREE.MathUtils.smoothstep(v.y, 0.02, 0.07));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
})();
const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });

export function buildSpring(rand) {
  const group = new THREE.Group();
  const waterMat = waterMaterial();
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.87, 64), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.04;
  water.receiveShadow = true;
  water.userData.noShadow = true;
  water.userData.keep = true;
  group.add(water, new THREE.Mesh(springBank(), rockMat));

  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2 + rand() * 0.2;
    const stone = new THREE.Mesh(ROCK_GEO, rockMat);
    const r = .94 + .052 * Math.sin(a * 7.5);
    stone.position.set(Math.cos(a) * r, .028, Math.sin(a) * r);
    stone.rotation.y = rand() * 6;
    const size = .63 + rand() * .96;
    stone.scale.set(size * 1.16, size * .91, size * .96);
    if (i % 3 === 0) {
      const small = new THREE.Mesh(ROCK_GEO, rockMat);
      small.position.set(Math.cos(a + .18) * 1.01, .026, Math.sin(a + .18) * 1.01);
      small.scale.set(.77, .57, .52);
      group.add(small);
    }
    group.add(stone);
  }

  const padMat = mat(0x53963b, { side: THREE.DoubleSide });
  [[0.3, 0.2], [-0.35, -0.1], [0.05, -0.45]].forEach(([x, z], i) => {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(.14 - i * .019, 24, 0.4, Math.PI * 2 - 0.5), padMat);
    pad.rotation.set(-Math.PI / 2, 0, i * 2);
    pad.position.set(x, 0.05, z);
    group.add(pad);
    if (i === 0) {
      const petal = new THREE.SphereGeometry(.026, 8, 6);
      const white = mat(0xffd9da, { emissive: 0xff9994, emissiveIntensity: .18 });
      for (let j = 0; j < 7; j++) {
        const a = j * 2 * Math.PI / 7;
        const bloom = new THREE.Mesh(petal, white);
        bloom.scale.set(1.15, .67, 2.3);
        bloom.rotation.order = "YXZ";
        bloom.rotation.set(-.51, a, 0);
        bloom.position.set(x + Math.sin(a)*.051, .087, z + Math.cos(a)*.051);
        group.add(bloom);
      }
      const center = new THREE.Mesh(petal, mat(0xffb646));
      center.position.set(x, .095, z);
      group.add(center);
    }
  });

  const reedMat = mat(0x6b9a4b);
  const blade = new THREE.SphereGeometry(1, 5, 5);
  reedMat.defines.NO_OUTLINE = "";
  const tipMat = mat(0xa86239);
  tipMat.defines.NO_OUTLINE = "";
  for (let i = 0; i < 5; i += 1) {
    const a = 2.25 + i * 0.19;
    const h = 0.34 + rand() * 0.16;
    const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.022, h, 7), reedMat);
    reed.position.set(Math.cos(a) * .79, h / 2, Math.sin(a) * .79);
    reed.rotation.z = (rand() - 0.5) * 0.22;
    reed.userData.noShadow = true;
    group.add(reed);
    for (let j = 0; j < 4; j++) {
      const tilt = (j % 2 ? 1 : -1) * (.26 + .20 * j);
      const len = h * (.28 + .083 * Math.sin(i + 4.3 * j));
      const leaf = new THREE.Mesh(blade, reedMat);
      leaf.position.copy(reed.position);
      leaf.position.y = .042;
      leaf.rotation.order = "YXZ";
      leaf.rotation.set(.12, i * 1.93 + j * 1.68, tilt);
      leaf.translateY(len);
      leaf.scale.set(.024, len, .012);
      leaf.userData.noShadow = true;
      group.add(leaf);
    }
    if (i % 2 === 0) {
      const tip = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.065, 5, 8), tipMat);
      tip.position.copy(reed.position);
      tip.quaternion.copy(reed.quaternion);
      tip.translateY(h * .51);
      tip.userData.noShadow = true;
      group.add(tip);
    }
  }

  shadow(group);
  mergeStatic(group);
  return { group, waterMat, water };
}

function smokeMaterial() {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, transparent: true, opacity: 1, depthWrite: false
  });
  patchMaterial(material, "smokeAlpha", shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float aAlpha;
        varying float vAlpha;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vAlpha = aAlpha;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying float vAlpha;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Fade out toward the silhouette so the low-poly puff outline never shows as a facet edge.
        float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        diffuseColor.a *= smoothstep(0.12, 0.78, facing);
        diffuseColor.a *= vAlpha;`);
  });
  return material;
}

function timberBeam(group, wood, x, y, z, width, height, depth, angle = 0) {
  const beam = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), wood);
  beam.position.set(x, y, z);
  beam.rotation.z = angle;
  group.add(beam);
}

function cottageShell() {
  const group = new THREE.Group();
  const plaster = mat(0xf3dbac);
  const walls = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.7, 0.8, 2, 0.035), plaster);
  walls.position.y = 0.35;
  group.add(walls);

  const shingles = shingleTexture("#a1513e");
  shingles.center.set(0.5, 0.5);
  shingles.rotation = Math.PI / 2;
  shingles.repeat.set(1.4, 1);
  const roofMat = textured(shingles, { roughness: 0.8 });
  [-1, 1].forEach(side => {
    const slope = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.07, 1.02, 2, 0.025), roofMat);
    slope.position.set(side * 0.28, 0.87, 0);
    slope.rotation.z = -side * 0.62;
    group.add(slope);
  });
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.04, 8), mat(0x8f3b2a));
  ridge.rotation.x = Math.PI / 2;
  ridge.position.y = 1.07;
  group.add(ridge);

  const gable = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.36)]);
  const gableMat = mat(0xefcf99, { side: THREE.DoubleSide });
  [-0.4, 0.4].forEach(z => {
    const tri = new THREE.Mesh(new THREE.ShapeGeometry(gable), gableMat);
    tri.position.set(0, 0.7, z);
    group.add(tri);
  });

  const wood = mat(0x65412f);
  for (const z of [-0.408, 0.408]) {
    for (const x of [-0.47, 0, 0.47]) {
      timberBeam(group, wood, x, 0.36, z, 0.041, 0.70, 0.025);
    }
    timberBeam(group, wood, 0, 0.68, z, 0.98, 0.044, 0.03);
    timberBeam(group, wood, 0, 0.85, z, 0.04, 0.33, 0.03);
  }
  for (const x of [-0.51, 0.51]) {
    timberBeam(group, wood, x, 0.35, 0, 0.025, 0.69, 0.04);
    timberBeam(group, wood, x, 0.66, 0, 0.025, 0.044, 0.8);
  }
  return group;
}

export function buildCottage() {
  const house = cottageShell();
  const green = mat(0x536c58);
  const amber = mat(0xffce75, { emissive: 0xe2a85e, emissiveIntensity: 0.35 });
  timberBeam(house, green, -0.22, 0.22, 0.42, 0.21, 0.44, 0.035);
  for (const side of [-1, 1]) {
    timberBeam(house, amber, 0.23, 0.43, side * 0.419, 0.19, 0.22, 0.03);
    for (const x of [0.08, 0.38]) {
      timberBeam(house, green, x, 0.43, side * 0.419, 0.08, 0.23, 0.034);
    }
  }
  return mergeStatic(shadow(house));
}

function buildSails(wood) {
  const rotor = new THREE.Group();
  const linen = mat(0xffe7ac, { side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Group();
    blade.rotation.z = i * Math.PI / 2;
    rotor.add(blade);
    timberBeam(blade, wood, 0, 0.24, 0, 0.024, 0.49, 0.028);
    timberBeam(blade, linen, 0.055, 0.33, 0, 0.10, 0.27, 0.012);
    timberBeam(blade, wood, 0.108, 0.33, 0.012, 0.014, 0.29, 0.02);
    for (const y of [0.20, 0.29, 0.38, 0.47]) {
      timberBeam(blade, wood, 0.054, y, 0.014, 0.12, 0.014, 0.018);
    }
  }
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 8), wood);
  rotor.add(hub);
  fit(rotor, new THREE.CylinderGeometry(.042,.053,.028,12), BRASS, 0,0,.057,Math.PI / 2);
  fit(rotor, new THREE.SphereGeometry(.017, 8, 6), wood, 0,0,.073);
  mergeStatic(shadow(rotor));
  rotor.userData.keep = true;
  rotor.position.set(0, 1.09, 0.57);
  rotor.scale.setScalar(1.15);
  rotor.rotation.z = Math.PI / 5;
  return rotor;
}

export function buildWorkshop() {
  const group = cottageShell();
  const stone = textured(stoneTexture());
  const chimney = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.55, 0.17, 2, 0.02), stone);
  chimney.position.set(-0.28, 0.98, -0.12);
  group.add(chimney);
  const cap = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.05, 0.22, 2, 0.015), mat(0x6f6a66));
  cap.position.set(-0.28, 1.27, -0.12);
  group.add(cap);

  const darkWood = mat(0x5a3b28);
  // The front corners project beyond the curved ground. Sink a sill under the walls.
  fit(group, new RoundedBoxGeometry(.986, .135, .786, 1, .014), darkWood, 0, -.03, 0);
  const rotor = buildSails(darkWood);
  group.add(rotor);
  timberBeam(group, darkWood, 0, 1.035, 0.48, 0.08, 0.18, 0.19);
  const trim = mat(0xf1e4cc);
  const door = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.44, 0.04, 2, 0.012), darkWood);
  door.position.set(-0.18, 0.22, 0.41);
  group.add(door);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(.017, 8, 6), BRASS);
  knob.position.set(-0.1, 0.22, 0.435);
  group.add(knob);
  starInlay(group, -.18, .336, .43, .047);
  for (const x of [-.309,-.051]) {
    timberBeam(group, darkWood, x, .229, .438, .028, .445, .045);
  }
  timberBeam(group, darkWood, -.18, .467, .436, .313,.036,.065);

  const windowMat = new THREE.MeshStandardMaterial({ color: 0x3a2418, emissive: 0xffb455, emissiveIntensity: 0.8 });
  // The round attic light stays visible from both side approaches to the workshop.
  const flowerColours = [0xff9fb8, 0xfff2d6, 0xffc857].map(color => mat(color));
  const planter = mat(0x7a4e30);
  for (const side of [-1, 1]) {
    const x = .508 * side;
    fit(group, new THREE.TorusGeometry(.128, .019, 6, 24), darkWood, x, .41, .186, 0, Math.PI / 2);
    fit(group, new THREE.CircleGeometry(.12, 24), windowMat, x, .41, .186, 0, side * Math.PI / 2);
    timberBeam(group, trim, x * 1.013, .41, .186, .017, .24, .016);
    timberBeam(group, trim, x * 1.013, .41, .186, .017, .016, .24);
  }
  [0.41, -0.41].forEach(z => {
    const frame = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.26, 0.03, 2, 0.01), trim);
    frame.position.set(0.22, 0.43, z);
    group.add(frame);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.2), windowMat);
    glass.position.set(0.22, 0.43, z + Math.sign(z) * 0.017);
    if (z < 0) glass.rotation.y = Math.PI;
    group.add(glass);
    [[0.012, 0.2], [0.24, 0.012]].forEach(([w, h]) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.01), trim);
      bar.position.set(0.22, 0.43, z + Math.sign(z) * 0.022);
      group.add(bar);
    });
    const box = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.06, 0.08, 2, 0.01), planter);
    box.position.set(0.22, 0.27, z + Math.sign(z) * 0.05);
    group.add(box);
    [0, 1, 2, 0].forEach((colour, k) => {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), flowerColours[colour]);
      f.position.set(0.12 + k * 0.065, 0.31, z + Math.sign(z) * 0.05);
      group.add(f);
    });
  });

  const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6), mat(0x2f3440));
  lampPost.rotation.x = Math.PI / 2;
  lampPost.position.set(-0.36, 0.52, 0.47);
  group.add(lampPost);
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xffe6a8, emissive: 0xffc35a, emissiveIntensity: 2 })
  );
  lamp.position.set(-0.36, 0.48, 0.54);
  lamp.userData.keep = true;
  group.add(lamp);
  addHalo(group, lamp.position, 0.35);

  // Tall hollyhocks frame the door. Leaves and blossoms merge with the static workshop.
  const stalk = mat(0x587346);
  const petals = mat(0xd69281);
  for (const [x, height] of [[-0.45, 0.40], [-0.39, 0.29], [0.45, 0.32]]) {
    timberBeam(group, stalk, x, (height - .09) / 2, 0.49, 0.012, height + .09, 0.012);
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? -1 : 1;
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), stalk);
      leaf.position.set(x + side * 0.027, height * (0.20 + i * 0.15), 0.49);
      leaf.scale.set(0.045, 0.018, 0.019);
      leaf.rotation.z = side * 0.48;
      group.add(leaf);
      if (i > 0) {
        const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), petals);
        bloom.scale.z = 0.55;
        bloom.position.set(x + side * 0.015, height * (0.53 + i * 0.15), 0.505);
        group.add(bloom);
      }
    }
  }

  const bark = mat(0x7a5232);
  const cut = mat(0xe2b884);
  // Stack across the log axes, following the slope beside the wall.
  const pile = new THREE.Group();
  pile.rotation.z = -.22;
  pile.position.set(.574, .01, 0);
  group.add(pile);
  for (let i = 0; i < 6; i += 1) {
    const row = i < 3 ? 0 : i < 5 ? 1 : 2;
    const k = i < 3 ? i : i < 5 ? i - 3 : 0;
    const x = (k + row / 2) * .118;
    const y = row * .102;
    fit(pile, new THREE.CylinderGeometry(.06, .06, .4, 12), bark, x, y, 0, Math.PI / 2);
    [-.202, .202].forEach(z => {
      fit(pile, new THREE.CircleGeometry(.054, 12), cut, x, y, z, 0, z < 0 ? Math.PI : 0);
    });
  }

  addBlob(group, 0.85, 0.5);
  shadow(group);

  const max = 28;
  const puffGeo = new THREE.IcosahedronGeometry(0.11, 2);
  const alphas = new Float32Array(max);
  puffGeo.setAttribute("aAlpha", new THREE.InstancedBufferAttribute(alphas, 1));
  const smokeMesh = new THREE.InstancedMesh(puffGeo, smokeMaterial(), max);
  smokeMesh.count = 0;
  smokeMesh.castShadow = false;
  smokeMesh.receiveShadow = false;
  smokeMesh.frustumCulled = false;
  smokeMesh.userData.noShadow = true;
  group.add(smokeMesh);

  mergeStatic(group);

  return {
    group,
    windowMat,
    rotor,
    smoke: {
      mesh: smokeMesh,
      max,
      ages: new Float32Array(max),
      lives: new Float32Array(max),
      drifts: new Float32Array(max * 2),
      spins: new Float32Array(max),
      sizes: new Float32Array(max)
    },
    emit: new THREE.Vector3(-0.28, 1.3, -0.12),
    spawn: 0
  };
}

// Small, shared hardware keeps the three stops in the same handmade world.
// All pieces inside each moving assembly are batched before it starts moving.
const BRASS = mat(0xe6ad57, {
  roughness: .39, metalness: .46, emissive: 0x723817, emissiveIntensity: .29
});
const INK_IRON = mat(0x304451, { roughness: .52, metalness: .28 });

function fit(group, geo, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  group.add(mesh);
  return mesh;
}

function starInlay(group, x, y, z, r) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * i / 4;
    const radius = r * (i % 2 ? .33 : 1);
    shape[i ? "lineTo" : "moveTo"](Math.cos(a) * radius, Math.sin(a) * radius * 1.12);
  }
  fit(group, new THREE.ExtrudeGeometry(shape, { depth: .008, bevelEnabled: false }), BRASS, x, y, z);
}

// Reuse the existing positions computed for the moving bulbs. The two samples
// constrain a symmetric sine curve, including the parts above the sockets.
function stringCable(bulbs) {
  const cableMat = mat(0x633f28);
  const wire = new THREE.CylinderGeometry(.007, .007, 1, 5, 32).rotateZ(-Math.PI / 2);
  const socket = new THREE.CylinderGeometry(.019, .025, .022, 7);
  const parts = [wire.translate(.5, .057, 0)];
  bulbs.forEach((_, i) => {
    const t = (i + 1) / (bulbs.length + 1);
    parts.push({ geometry: socket, matrix: new THREE.Matrix4().makeTranslation(t, .049, 0) });
  });
  patchMaterial(cableMat, "festoon", shader => {
    shader.uniforms.uFirst = { value: bulbs[0].position };
    shader.uniforms.uMid = { value: bulbs[4].position };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform vec3 uFirst, uMid;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float a = sin(PI / 11.);
        float b = sin(5. * PI / 11.);
        float sag = (sin(PI * position.x) - a) / (b - a);
        transformed.x = (1. - 2. * position.x) * uFirst.x * 11. / 9.;
        transformed.y += mix(uFirst.y, uMid.y, sag);`);
  });
  const cable = new THREE.Mesh(mergeGeometries(parts), cableMat);
  cable.userData.keep = true;
  cable.userData.noShadow = true;
  cable.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .75, 0), 1.2);
  return cable;
}

export function buildLanterns() {
  const group = new THREE.Group();
  const wood = textured(woodTexture("#765441", 9));
  const iron = INK_IRON;
  const stone = textured(stoneTexture());
  const posts = [];
  const glassMats = [];
  const halos = [];

  [-1, 1].forEach(side => {
    const plinth = new THREE.Mesh(new RoundedBoxGeometry(0.225, 0.28, 0.225, 2, 0.025), stone);
    plinth.position.set(side * 0.85, -.04, 0);
    group.add(plinth);

    const pivot = new THREE.Group();
    pivot.userData.keep = true;
    pivot.position.x = side * 0.85;

    const post = new THREE.Mesh(new RoundedBoxGeometry(0.1, 1, 0.1, 2, 0.02), wood);
    post.position.y = 0.56;
    const arm = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.045, 0.05, 2, 0.012), wood);
    arm.position.set(-side * 0.1, 0.98, 0);
    const brace = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.03, 0.03, 2, 0.008), wood);
    brace.position.set(-side * 0.06, 0.9, 0);
    brace.rotation.z = side * 0.55;

    const lx = -side * 0.16;
    const ly = 0.78;
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xffe3a8, emissive: 0xffb84d, emissiveIntensity: 1.2, roughness: 0.4, transparent: true, opacity: 0.92
    });
    // Tapered square lantern body (4-sided cylinder reads as a bevelled box).
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.052, 0.13, 4), glassMat);
    glass.position.set(lx, ly, 0);
    glass.rotation.y = Math.PI / 4;
    glass.userData.keep = true;

    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.07, 0.05, 4), iron);
    topCap.position.set(lx, ly + 0.09, 0);
    topCap.rotation.y = Math.PI / 4;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.07, 4), iron);
    roof.position.set(lx, ly + 0.14, 0);
    roof.rotation.y = Math.PI / 4;
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.018, 0.1), iron);
    bottom.position.set(lx, ly - 0.075, 0);
    bottom.rotation.y = Math.PI / 4;

    const barGeo = new THREE.BoxGeometry(0.012, 0.14, 0.012);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const bar = new THREE.Mesh(barGeo, iron);
      bar.position.set(lx + Math.cos(a) * 0.048, ly, Math.sin(a) * 0.048);
      pivot.add(bar);
    }

    const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 5), iron);
    hook.position.set(lx, ly + 0.18, 0);

    pivot.add(post, arm, brace, glass, topCap, roof, bottom, hook);
    for (const y of [.17, .868, 1.02]) {
      fit(pivot, new RoundedBoxGeometry(.116, .037, .116, 1, .006), BRASS, 0, y, 0);
    }
    fit(pivot, new THREE.SphereGeometry(.042, 10, 8), BRASS, 0, 1.076, 0);
    fit(pivot, new THREE.CylinderGeometry(.047, .052, .025, 8), BRASS, lx, ly - .068, 0);
    fit(pivot, new THREE.CylinderGeometry(.066, .072, .014, 4), BRASS, lx, ly + .068, 0, 0, Math.PI / 4);
    starInlay(pivot, 0, .718, .05, .039);
    mergeStatic(shadow(pivot));
    halos.push(addHalo(pivot, new THREE.Vector3(lx, ly, 0), 0.5));
    group.add(pivot);
    posts.push(pivot);
    glassMats.push(glassMat);
  });

  // Keep horizontal gaps after the poles lean together and bloom is applied.
  const bulbGeo = new THREE.SphereGeometry(.035, 12, 9).scale(1, 1.34, 1);
  const bulbs = [];
  for (let i = 0; i < 10; i += 1) {
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0x5e5866, emissive: 0xffc861, emissiveIntensity: 0, roughness: 0.5
    });
    patchMaterial(bulbMat, "filament", shader => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
          float facing = max(0.,dot(normal, normalize(vViewPosition)));
          totalEmissiveRadiance *= .41 + vec3(1.14,1.46,2.7) * pow(facing, 2.8);`);
    });
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.userData.keep = true;
    group.add(bulb);
    bulbs.push(bulb);
  }

  group.add(stringCable(bulbs));
  addBlob(group, 1.0, 0.3);
  shadow(group);
  mergeStatic(group);
  return { group, posts, glassMats, halos, bulbs };
}

export function buildBench() {
  const group = new THREE.Group();
  const wood = textured(woodTexture("#b67740", 13), { roughness: .66 });
  // Each slat samples one plank instead of repeating the entire atlas.
  const plank = (row, width, height, depth, y, z, rx = 0) => {
    const geo = new RoundedBoxGeometry(width, height, depth, 2, .017);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, (row + .035 + .85 * uv.getY(i)) / 6);
    return fit(group, geo, wood, 0, y, z, rx);
  };
  [-.09, .03, .15].forEach((z, i) => plank(i, SEAT.width, .045, .108, SEAT.top - .0225, z));
  [.44, .564].forEach((y, i) => {
    plank(i + 3, SEAT.width, .105, .051, y, -.148 - .024 * i, -.18);
  });
  for (const side of [-1, 1]) {
    const x = side * .496;
    // The feet sink into the slope. Open ironwork lets sunset show through.
    const arch = [[-.191,-.08],[-.152,.18],[-.112,.258],[.1,.258],[.151,.18],[.198,-.08]];
    const back = [[-.082,.24],[-.17,.305],[-.191,.45],[-.227,.636]];
    for (const path of [arch, back]) {
      const curve = path.map(([z,y]) => new THREE.Vector3(x, y, z));
      const tube = taperedTube(curve, () => .028, { segments: 18, radial: 8 });
      group.add(new THREE.Mesh(tube, INK_IRON));
    }
    for (const y of [.44,.564]) {
      const z = -.19 - (y - .44) * .19;
      fit(group, new THREE.SphereGeometry(.019, 8, 5), BRASS, x, y, z - .033);
    }
    fit(group, new THREE.SphereGeometry(.035, 10, 6), BRASS, x, .632, -.225);
    fit(group, new THREE.TorusGeometry(.075, .012, 6, 16), INK_IRON, x, .179, 0, 0, Math.PI / 2);
    for (const z of [-.173,.174]) {
      fit(group, new THREE.CylinderGeometry(.034, .047, .061, 10), BRASS, x, .046, z);
    }
    starInlay(group, side * .364, .565, -.208, .034);
  }
  // Back brace and the brass rails are hidden beneath the seat at eye level.
  fit(group, new RoundedBoxGeometry(1.02,.04,.041,1,.009), INK_IRON, 0,.239,-.154);
  addBlob(group, 0.72, 0.58, 0x30251b);
  return { group: mergeStatic(shadow(group)) };
}

function vineColorAt(t, c) {
  c.setRGB(0.42, 0.3, 0.2).lerp(new THREE.Color("#5f7a3a"), THREE.MathUtils.smoothstep(t, 0.15, 0.85));
}

function spiralStem(turns, height, radius, phase, curl = 0.12) {
  const pts = [];
  const n = 28;
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    // Unequal loops pinch in at the crossings, then bend towards the light.
    const sweep = t * Math.PI * 2;
    const arc = Math.sin(Math.PI * t);
    const a = phase + sweep * turns + .42 * arc * Math.sin(sweep * 1.65 + phase);
    const r = radius * (1 - t * .32 + .23 * Math.cos(a * 2 + phase) - .16 * Math.sin(sweep));
    // Bury the open ends of the thick stems even when the knot expands.
    const depth = .14 * Math.max(0, 1 - 10 * t) ** 2;
    pts.push(new THREE.Vector3(
      Math.cos(a) * r + .093 * Math.sin(sweep + phase) * arc,
      t * height + .138 * Math.sin(a + .67 * phase) * arc - depth,
      Math.sin(a) * r + .074 * Math.cos(sweep * 1.5) * arc
    ));
  }
  const tip = pts[pts.length - 1];
  const a = phase + turns * Math.PI * 2;
  pts.push(tip.clone().add(new THREE.Vector3(Math.cos(a) * curl, curl * 0.6, Math.sin(a) * curl)));
  pts.push(tip.clone().add(new THREE.Vector3(Math.cos(a + 0.8) * curl * 0.4, curl * 1.1, Math.sin(a + 0.8) * curl * 0.4)));
  return pts;
}

export function buildVine(rand) {
  const group = new THREE.Group();
  const knot = new THREE.Group();
  knot.userData.keep = true;
  const vineMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const parts = [];
  const stems = [];

  // One strand runs against the others. Keep the original three random
  // samples and tube count, and enlarge the silhouette at the first visit.
  const turns = [1.21, -1.48, 1.87];
  for (let s = 0; s < 3; s += 1) {
    const pts = spiralStem(turns[s], .90 + s * .124, .407 - s * .04, s * 2.1 + rand(), .18);
    stems.push(new THREE.CatmullRomCurve3(pts));
    parts.push({
      geometry: taperedTube(pts, t => .069 * (1 - t * .77) + .009, {
        segments: 36, radial: 6, colorAt: vineColorAt
      })
    });
  }

  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const rootPts = [
      stems[i % 3].getPointAt(.053 + .027 * i),
      new THREE.Vector3(Math.cos(a) * 0.38, 0.02, Math.sin(a) * 0.38),
      new THREE.Vector3(Math.cos(a) * 0.5, -0.06, Math.sin(a) * 0.5),
      new THREE.Vector3(Math.cos(a) * 0.58, -0.1, Math.sin(a) * 0.58)
    ];
    parts.push({
      geometry: taperedTube(rootPts, t => 0.045 * (1 - t * 0.7), {
        segments: 10, radial: 5, colorAt: (t, c) => c.setRGB(0.36, 0.24, 0.16)
      })
    });
  }

  for (let i = 0; i < 4; i += 1) {
    const a = i * 1.7 + 0.5;
    const base = stems[i % 3].getPointAt(.31 + .12 * i);
    const tendril = [
      base,
      base.clone().add(new THREE.Vector3(Math.cos(a + 1) * 0.12, 0.08, Math.sin(a + 1) * 0.12)),
      base.clone().add(new THREE.Vector3(Math.cos(a + 2) * 0.18, 0.02, Math.sin(a + 2) * 0.18)),
      base.clone().add(new THREE.Vector3(Math.cos(a + 3.2) * 0.1, -0.04, Math.sin(a + 3.2) * 0.1))
    ];
    parts.push({
      geometry: taperedTube(tendril, t => 0.018 * (1 - t * 0.8), {
        segments: 12, radial: 5, colorAt: vineColorAt
      })
    });
  }

  const stemMesh = new THREE.Mesh(mergeGeometries(parts, true), vineMat);
  knot.add(stemMesh);

  // Leaves and thorns grow from the same curves as the knot. Preserve the
  // number of random samples so that the rest of the seeded world stays put.
  const leafMat = mat(0x6c9244);
  const leafGeo = new THREE.SphereGeometry(.054, 8, 5);
  for (let i = 0; i < 20; i++) {
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    const pos = stems[i % 3].getPointAt(.26 + rand() * .73);
    const angle = Math.atan2(pos.x, pos.z) + (rand() - .5) * 1.08;
    const length = .085 + rand() * .053;
    leaf.scale.set(.96 + rand() * .42, .25 + rand() * .16, length / .054);
    leaf.rotation.set(-.24 - .38 * rand(), angle, (rand() - .5) * .84, "YXZ");
    leaf.position.copy(pos);
    leaf.translateZ(.88 * length);
    knot.add(leaf);
  }
  const thornMat = mat(0x875036);
  const thornGeo = new THREE.ConeGeometry(.018, .081, 5);
  for (let i = 0; i < 16; i++) {
    const pos = stems[i % 3].getPointAt(.14 + i * .04);
    const thorn = fit(knot, thornGeo, thornMat, pos.x, pos.y, pos.z);
    thorn.rotation.set(1.14, Math.atan2(pos.x, pos.z), 0, "YXZ");
    thorn.translateY(.061);
  }

  addBlob(knot, 0.6, 0.4);
  shadow(knot);
  mergeStatic(knot);
  group.add(knot);

  const sprout = new THREE.Group();
  sprout.userData.keep = true;
  // Keep the designability pulse on the outer group, independent from the
  // young shoot's proportions. It emerges beside the right-hand root.
  const shoot = new THREE.Group();
  shoot.scale.setScalar(.74);
  sprout.add(shoot);
  const glowMat = mat(0x8dcb6a, { emissive: 0x5a902c, emissiveIntensity: .73, roughness: .64 });
  const stem = taperedTube([
    new THREE.Vector3(0, -.21, 0), new THREE.Vector3(.008, .015, 0),
    new THREE.Vector3(-.022, .149, .016), new THREE.Vector3(0, .228, 0)
  ], t => .022 - .012 * t, { segments: 9, radial: 6 });
  shoot.add(new THREE.Mesh(stem, glowMat));
  const bud = new THREE.SphereGeometry(1, 10, 6);
  // Opposing, cupped cotyledons catch the light at different angles.
  for (const side of [-1, 1]) {
    const leaf = fit(shoot, bud, glowMat, -.004, .2, 0);
    leaf.scale.set(side > 0 ? .113 : .088, .025, .061);
    leaf.rotation.set(.24, -.34, side > 0 ? .39 : -.81, "YXZ");
    leaf.translateX(side * leaf.scale.x * .87);
  }
  fit(shoot, bud, glowMat, .005, .235, 0, .28, 0, -.32).scale.set(.022, .046, .025);
  addHalo(shoot, new THREE.Vector3(0, .234, 0), .37, 0xffef93).material.opacity = .44;
  mergeStatic(sprout);
  sprout.position.set(-.355, 0, -.493);
  sprout.visible = false;
  group.add(sprout);

  return { group, knot, sprout, glowMat };
}

export function buildSignpost() {
  const group = new THREE.Group();
  const wood = textured(woodTexture("#995832", 21));
  const lacquer = mat(0xc4412d, { roughness: .46 });
  const paper = mat(0xffeac0);
  const rounded = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 1, r);
  fit(group, rounded(.105, 1.12, .105, .016), wood, 0, .55, 0);
  fit(group, rounded(.17, .12, .17, .014), INK_IRON, 0, .06, 0);
  for (const y of [.12,.363,.711,1.085]) {
    fit(group, rounded(.129, .035, .129, .009), BRASS, 0, y, 0);
  }

  // A two-sided waymark can be read from either direction along the path.
  const board = new THREE.Group();
  board.position.set(0, .866, 0);
  board.rotation.y = -.19;
  const shape = new THREE.Shape([
    [-.138,-.084],[.317,-.084],[.422,0],[.317,.084],[-.138,.084],[-.104,0]
  ].map(p => new THREE.Vector2(...p)));
  const arrow = new THREE.ExtrudeGeometry(shape, {
    depth: .112, bevelThickness: .006, bevelSize: .006, bevelSegments: 1
  });
  fit(board, arrow, wood, 0, 0, -.056);
  for (const side of [-1, 1]) {
    const z = side * .065;
    starInlay(board, .235, 0, z - .004, .049);
    fit(board, rounded(.184, .014, .01, .004), BRASS, .065, 0, z);
    fit(board, new THREE.SphereGeometry(.018, 8, 6), BRASS, .327, 0, z);
  }
  group.add(board);

  // A sealed letter on the front, a brass posting slot on each end.
  // The box turns across the path so the letter faces the final approach.
  const box = new THREE.Group();
  box.position.y = .532;
  box.rotation.y = BOX_YAW;
  fit(box, rounded(.398, .298, .257, .046), lacquer, 0, 0, 0);
  fit(box, rounded(.427, .044, .286, .018), BRASS, 0, -.145, 0);
  fit(box, rounded(.434, .055, .30, .023), lacquer, 0, .123, 0);
  for (const side of [-1, 1]) {
    fit(box, rounded(.023, .048, .228, .008), BRASS, side * .196, SLOT_Y - box.position.y, 0);
    fit(box, rounded(.026, .021, .201, .006), INK_IRON, side * .197, SLOT_Y - box.position.y, 0);
    // The far side gets the same letter, so walking around it never reveals a blank face.
    const letter = new THREE.Group();
    letter.position.set(0, -.009, side * .127);
    letter.rotation.y = side < 0 ? Math.PI : 0;
    fit(letter, rounded(.255, .151, .022, .008), paper, 0, 0, 0);
    for (const s of [-1, 1]) {
      fit(letter, rounded(.14,.012,.008,.003), wood, s * .062, .032, .011, 0, 0, s * .525);
    }
    fit(letter, new THREE.CylinderGeometry(.027, .03, .014, 12), lacquer, 0, -.005, .021, Math.PI / 2);
    box.add(letter);
  }
  group.add(box);
  const lamp = fit(group, new THREE.SphereGeometry(.072, 16, 10), mat(0xffe2a0, {
    emissive: 0xffc35a, emissiveIntensity: 1.8
  }), 0, 1.174, 0);
  lamp.userData.keep = true;
  fit(group, new THREE.TorusGeometry(.109, .009, 6, 24), BRASS, 0, 1.174, 0, 1.18, .14, .1);
  // A folded gold pennant stays on the diary post once a page has been written.
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute("position", new THREE.Float32BufferAttribute([
    0, 1.09, 0.03, 0, 0.90, 0.03, -0.15, 0.94, 0.08,
    0, 1.09, 0.03, -0.15, 0.94, 0.08, -0.15, 1.11, 0.08,
    -0.15, 1.11, 0.08, -0.15, 0.94, 0.08, -0.36, 1.06, 0.01
  ], 3));
  cloth.computeVertexNormals();
  const pennant = new THREE.Mesh(cloth, mat(0xf8c669, { side: THREE.DoubleSide }));
  pennant.userData.keep = true;
  pennant.visible = false;
  group.add(pennant);
  const halo = addHalo(group, lamp.position, 0.45);
  addBlob(group, 0.38, 0.4);
  shadow(group);
  mergeStatic(group);
  return { group, gem: lamp, halo, pennant };
}

// main.js uses a 0.38 hip reference. The exported hip pivots sit at y = 0.375.
export const TRAVELER_DROP = 0.38 - 0.375;

const LEG = 0.78;
const PROCEDURAL_DROP = 0.38 * (1 - LEG);

function buildProceduralTraveler() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const jacket = mat(0xaa644d, { roughness: 0.96, envMapIntensity: 0.12 });
  const pants = mat(0x3a3d46);
  const skin = mat(0xf2cfb2, { roughness: 0.7 });
  const hairMat = mat(0x3b2a20);
  const beanieMat = mat(0x4f7773, { roughness: 1, envMapIntensity: 0.10 });

  // The stock capsule has one long strip between its caps. Add rings at the
  // knee so the bent cloth can follow the leg around the front of the seat.
  const profile = new THREE.Path();
  profile.absarc(0, -.14, .046, 1.5 * Math.PI, 0);
  for (let i = -3; i <= 4; i++) profile.lineTo(.046, i * .02);
  profile.absarc(0, .14, .046, 0, Math.PI / 2);
  const trouserLeg = new THREE.LatheGeometry(profile.getPoints(4), 10);
  const legs = [-1, 1].map(side => {
    const pivot = new THREE.Group();
    pivot.userData.keep = true;
    // Storybook proportions: short sturdy legs under a big head (about 2.6 heads tall).
    pivot.position.set(side * 0.075, 0.38 * LEG, 0);
    pivot.scale.set(1.18, LEG, 1.18);
    const leg = new THREE.Mesh(trouserLeg, pants);
    leg.position.y = -0.18;
    const boot = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.07, 0.16, 2, 0.025), mat(0x6b4429));
    boot.position.set(0, -0.36, 0.02);
    pivot.add(leg, boot);
    body.add(pivot);
    return pivot;
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.2, 6, 16), jacket);
  torso.position.y = 0.57;
  torso.scale.set(0.92, 1.05, 0.8);
  body.add(torso);
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 6, 20), mat(0x9a4628));
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.43;
  hem.scale.multiplyScalar(0.92);
  hem.scale.set(1, 0.85, 1);
  body.add(hem);
  const zip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.3, 0.01), mat(0x8f3f22));
  zip.position.set(0, 0.58, 0.128);
  body.add(zip);

  const arms = [-1, 1].map(side => {
    const pivot = new THREE.Group();
    pivot.userData.keep = true;
    pivot.position.set(side * 0.17, 0.7, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.22, 4, 10), jacket);
    arm.position.y = -0.13;
    arm.rotation.z = side * 0.12;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), skin);
    hand.position.set(side * 0.018, -0.28, 0);
    pivot.add(arm, hand);
    body.add(pivot);
    return pivot;
  });
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.8, 8), mat(0x7a5634));
  stick.position.set(0.02, -0.25, 0.06);
  arms[1].add(stick);

  const head = new THREE.Group();
  head.userData.keep = true;
  head.position.y = 1.0;
  head.scale.setScalar(1.24);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.165, 28, 20), skin));
  const eyes = [-1, 1].map(side => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023, 12, 10), mat(0x2a2230, { roughness: 0.3 }));
    eye.position.set(side * 0.06, -0.012, 0.15);
    eye.scale.y = 1.25;
    head.add(eye);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), mat(0xf0a48c, { roughness: 1 }));
    cheek.position.set(side * 0.098, -0.058, 0.128);
    cheek.scale.set(1, 0.7, 0.35);
    cheek.userData.noShadow = true;
    head.add(cheek);
    return eye;
  });
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hair.rotation.x = -0.5;
  head.add(hair);
  const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.177, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), beanieMat);
  beanie.position.y = 0.03;
  head.add(beanie);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.032, 10, 28), beanieMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.06;
  head.add(rim);
  const pompom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.052, 2), mat(0xf3ead8, { roughness: 1 }));
  pompom.position.y = 0.215;
  head.add(pompom);
  body.add(head);

  const pack = new THREE.Group();
  pack.userData.keep = true;
  pack.position.set(0, 0.58, -0.165);
  const canvas = mat(0x8c7a4e, { roughness: 0.95 });
  const bag = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.38, 0.18, 3, 0.05), canvas);
  pack.add(bag);
  const pocket = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.14, 0.06, 2, 0.02), mat(0x6f6140));
  pocket.position.set(0, -0.08, -0.11);
  pack.add(pocket);
  const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 16), mat(0xd4553a));
  bedroll.rotation.z = Math.PI / 2;
  bedroll.position.set(0, 0.25, 0.01);
  pack.add(bedroll);
  [-0.12, 0.12].forEach(x => {
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.008, 6, 16), mat(0x3b2a20));
    tie.rotation.y = Math.PI / 2;
    tie.position.set(x, 0.25, 0.01);
    pack.add(tie);
  });
  const charm = new THREE.Group();
  charm.userData.keep = true;
  charm.position.set(0.17, 0.08, 0);
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xffe6a8, emissive: 0xffc35a, emissiveIntensity: 1.8 })
  );
  lamp.position.y = -0.07;
  charm.add(lamp);
  addHalo(charm, lamp.position, 0.22);
  pack.add(charm);
  body.add(pack);
  const straps = [];
  [-1, 1].forEach(side => {
    const strap = new THREE.Mesh(new RoundedBoxGeometry(0.045, 0.3, 0.02, 2, 0.008), mat(0x5f5236));
    strap.position.set(side * 0.09, 0.61, 0.13);
    strap.userData.keep = true;
    straps.push(strap);
    body.add(strap);
  });

  // A cream scarf: a ring at the neck and a loose end that swings with the walk.
  const scarfMat = mat(0xe8d5b6, { roughness: 1, envMapIntensity: 0.12 });
  const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.046, 10, 24), scarfMat);
  wrap.rotation.x = Math.PI / 2;
  wrap.position.y = 0.8;
  wrap.scale.set(1, 0.85, 1);
  body.add(wrap);
  const scarf = new THREE.Group();
  scarf.userData.keep = true;
  scarf.position.set(-0.08, 0.79, 0.15);
  const tail = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.2, 0.03, 2, 0.012), scarfMat);
  tail.position.y = -0.1;
  scarf.add(tail);
  scarf.rotation.z = 0.12;
  scarf.rotation.x = -0.12;
  body.add(scarf);

  // Drop everything above the hips by what the legs lost.
  body.children.forEach(child => {
    if (!legs.includes(child)) child.position.y -= PROCEDURAL_DROP;
  });

  const contact = addBlob(group, 0.3, 0.45);
  shadow(group);
  mergeStatic(body);
  const harness = seated => straps.forEach(m => { m.visible = !seated; });
  return { group, contact, harness, body, legs, arms, head, pack, charm, eyes, scarf, drop: PROCEDURAL_DROP };
}

async function loadTraveler(traveler) {
  const { GLTFLoader } = await import("../vendor/three-addons/loaders/GLTFLoader.js");
  const url = new URL("../assets/character/traveler.glb", import.meta.url);
  const { scene } = await new GLTFLoader().loadAsync(url.href);
  const part = name => {
    const node = scene.getObjectByName(name);
    if (!node) throw new Error(`Missing traveler node: ${name}`);
    return node;
  };
  const body = part("body"), head = part("head"), pack = part("pack");
  const eyeGroup = part("eyes");
  const eyes = [part("eyeL"), part("eyeR")];
  if (!eyes.every(eye => eye.isMesh && eye.parent === eyeGroup)) {
    throw new Error("Invalid traveler eye meshes");
  }
  const charm = part("charm"), scarf = part("scarf");
  const legs = [part("legL"), part("legR")];
  const arms = [part("armL"), part("armR")];

  const harness = travelHarness(body,pack);
  tailorTraveler({body,head,pack,arms,legs,eyes,scarf,charm});
  shadow(scene);
  scene.traverse(node => {
    if (!node.isMesh) return;
    node.material.vertexColors = node.geometry.hasAttribute("color");
    node.material.envMapIntensity = node.material.name === "Textiles" ? 0.15 : 0.3;
  });

  // Loading may finish mid-stride or on the bench. Transfer animation deltas
  // while retaining the bind positions and joint scales authored in Blender.
  body.position.y = traveler.body.position.y;
  body.scale.copy(traveler.body.scale);
  head.rotation.copy(traveler.head.rotation);
  if (!traveler.seatedBody) pack.position.y += traveler.pack.position.y - (0.58 - traveler.drop);
  pack.rotation.copy(traveler.pack.rotation);
  charm.rotation.copy(traveler.charm.rotation);
  scarf.rotation.copy(traveler.scarf.rotation);
  legs.forEach((leg, i) => leg.rotation.copy(traveler.legs[i].rotation));
  arms.forEach((arm, i) => arm.rotation.copy(traveler.arms[i].rotation));

  const previous = traveler.body;
  traveler.group.add(scene);
  traveler.group.remove(previous);
  Object.assign(traveler, { body, harness, head, pack, charm, scarf, legs, arms, eyes, drop: TRAVELER_DROP });
  // If the GLB arrives between two seated frames, never carry a reference
  // to the retired pose into a subsequent walk.
  traveler.seatedBody = null;
  traveler.contact.visible = true;
  traveler.group.scale.setScalar(1);
  // Only the procedural body is retired. The contact shadow and shared texture
  // maps still belong to the page, as does Three's shared sprite geometry.
  const materials = new Set();
  previous.traverse(node => {
    if (node.isMesh) node.geometry.dispose();
    if (node.material) materials.add(node.material);
  });
  materials.forEach(material => material.dispose());
}

export function buildTraveler() {
  const traveler = buildProceduralTraveler();
  loadTraveler(traveler).catch(error => console.warn("Using procedural traveler.", error));
  return traveler;
}

export function buildFarPlanets(rand) {
  const defs = [
    { id: "gravity", name: "引力星", sub: "重力问题", color: 0x7a6cc0, pos: [-26, 9, -16], r: 2.3, ring: 0xe6c97a },
    { id: "compass", name: "指南针星", sub: "工作观与人生观", color: 0x5d95d6, pos: [-6, 15, -30], r: 1.6, needle: true },
    { id: "flow", name: "心流星", sub: "心流与能量", color: 0x4fc2b0, pos: [-34, 3, 14], r: 2.2, glow: 0x9ff5e0 },
    { id: "anchor", name: "锚点星", sub: "锚点", color: 0xc08a66, pos: [12, 12, -26], r: 1.8, anchor: true },
    { id: "crossroads", name: "三岔路星", sub: "奥德赛计划", color: 0xe8bb84, pos: [30, 7, -6], r: 2.6, roads: true }
  ];
  return defs.map((def, i) => {
    const group = new THREE.Group();
    const ball = new THREE.Mesh(
      new THREE.IcosahedronGeometry(def.r, 5),
      new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.95 })
    );
    group.add(ball);
    if (def.ring) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(def.r * 1.6, def.r * 0.06, 8, 64),
        new THREE.MeshStandardMaterial({ color: def.ring, roughness: 0.6 })
      );
      ring.rotation.x = Math.PI / 2.4;
      group.add(ring);
    }
    if (def.needle) {
      const needle = new THREE.Group();
      const north = new THREE.Mesh(new THREE.ConeGeometry(0.25, 1.2, 4), mat(0xe0475a));
      north.position.y = 0.6;
      const south = new THREE.Mesh(new THREE.ConeGeometry(0.25, 1.2, 4), mat(0xf3ead8));
      south.position.y = -0.6;
      south.rotation.z = Math.PI;
      needle.add(north, south);
      needle.rotation.z = Math.PI / 2;
      needle.position.y = def.r + 0.5;
      group.add(needle);
    }
    if (def.glow) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(def.r * 1.05, def.r * 0.08, 8, 48),
        new THREE.MeshStandardMaterial({ color: def.glow, emissive: def.glow, emissiveIntensity: 1.4 })
      );
      band.rotation.x = Math.PI / 2 - 0.3;
      group.add(band);
    }
    if (def.anchor) {
      const metal = mat(0x3c4250, { roughness: 0.5 });
      const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.2, 8), metal);
      shank.position.y = def.r + 0.6;
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.09, 8, 20, Math.PI), metal);
      hook.rotation.z = Math.PI;
      hook.position.y = def.r + 0.15;
      const eye = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.06, 8, 16), metal);
      eye.position.y = def.r + 1.3;
      group.add(shank, hook, eye);
    }
    if (def.roads) {
      [0xe0475a, 0x3476d9, 0x1f9c8c].forEach((c, k) => {
        const road = new THREE.Mesh(
          new THREE.TorusGeometry(def.r * 1.01, def.r * 0.05, 6, 40, Math.PI * 0.7),
          new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 })
        );
        road.rotation.set(Math.PI / 2, 0, (k * Math.PI * 2) / 3);
        group.add(road);
      });
    }
    group.position.set(...def.pos);
    return { ...def, group, hit: [ball], phase: rand() * Math.PI * 2 + i };
  });
}
