import * as THREE from "three";
import {
  R, Y, POLE, PATH_ANGLE, SUN, WIND, shared, NOISE_GLSL, patchMaterial,
  surfaceRadius, randomDir, yawToward, dirAt, rng
} from "./geo.js";

// A broad wash for the hills and smaller broken patches for turf and worn earth.
// Work in radial coordinates so the paint never stretches at either pole.
const GROUND_GLSL = /* glsl */`
  ${NOISE_GLSL}
  uniform float uTime, uBreeze;
  vec3 meadowOf(float p) {
    vec3 a = vec3(0.46, 0.593, 0.211);
    vec3 b = vec3(0.148, 0.376, 0.179);
    vec3 c = vec3(0.055, 0.227, 0.202);
    return p < 0.5 ? mix(a, b, p * 2.0) : mix(b, c, (p - 0.5) * 2.0);
  }
  vec3 strawOf(float p) {
    return mix(vec3(0.845, 0.676, 0.353), vec3(0.347, 0.301, 0.193), p);
  }
  vec3 groundColour(vec3 d, float health, vec4 aprons[6]) {
    float meadow = smoothstep(0.05, 0.64, health);
    float broad = vnoise(d * 4.4);
    float wash = vnoise(d * 11.5);
    float verge = vnoise(d * 38.0);
    float grain = vnoise(d * 91.0);
    float band = mix(broad, wash, 0.41);
    float patchTone = smoothstep(0.25, 0.76, band) * 0.58 + 0.21;
    vec3 col = mix(strawOf(patchTone), meadowOf(patchTone), meadow);
    col *= 0.84 + 0.19 * verge + 0.13 * grain;
    // An arch of reflected light travels with the bending grass, even in the distance.
    float phase = dot(d, vec3(7.4, 0.9, -5.1)) + wash * 1.8 - uTime * 1.73;
    col += vec3(0.054, 0.039, 0.008) * smoothstep(0.49, 0.98, sin(phase)) * uBreeze;

    float theta = acos(clamp(dot(d, vec3(${POLE.x.toFixed(5)}, ${POLE.y.toFixed(5)}, ${POLE.z.toFixed(5)})), -1.0, 1.0));
    float off = abs(theta - ${PATH_ANGLE.toFixed(5)} + (wash - 0.5) * 0.035);
    float edge = 0.027 + (wash - 0.5) * 0.022 + (verge - 0.5) * 0.021 + (grain - 0.5) * 0.012;
    float path = 1.0 - smoothstep(edge, edge + 0.031, off);
    vec3 clay = mix(vec3(0.493, 0.26, 0.139), vec3(0.894, 0.666, 0.378), 1.0 - smoothstep(0.002, 0.047, off));
    clay *= 0.85 + 0.18 * verge + 0.12 * grain;
    col = mix(col, clay, path);

    for (int i = 0; i < 6; i++) {
      float dist = length(d - aprons[i].xyz);
      float r = aprons[i].w;
      float dirtK = 1.0 - smoothstep(r * 0.35, r, dist);
      col = mix(col, vec3(0.50, 0.33, 0.172), dirtK * 0.61);
      col *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, r * 1.15, dist));
    }
    return col;
  }
`;

export function buildPlanet(aprons) {
  const geometry = new THREE.SphereGeometry(1, 128, 80);
  const pos = geometry.attributes.position;
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    d.fromBufferAttribute(pos, i).normalize();
    const r = surfaceRadius(d);
    pos.setXYZ(i, d.x * r, d.y * r, d.z * r);
  }
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, color: 0xffffff, envMapIntensity: 0.22 });
  material.defines.TOON_GROUND = "";
  const uAprons = { value: aprons };
  patchMaterial(material, "ground", shader => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uBreeze = shared.uBreeze;
    shader.uniforms.uHealth = shared.uHealth;
    shader.uniforms.uHaze = shared.uHaze;
    shader.uniforms.uBenchHaze = shared.uBenchHaze;
    shader.uniforms.uLimb = shared.uLimb;
    shader.uniforms.uAprons = uAprons;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPlanetDir;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvPlanetDir = normalize(position);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uHealth;\nuniform vec3 uHaze;\nuniform float uBenchHaze;\nuniform float uLimb;\nuniform vec4 uAprons[6];\nvarying vec3 vPlanetDir;\n${GROUND_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 g = groundColour(normalize(vPlanetDir), uHealth, uAprons);
        diffuseColor.rgb *= g;`)
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>
        float haze = smoothstep(0.35, 0.98, 1.0 - max(dot(normalize(vPlanetDir), vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5, 0.0));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, haze * 0.05);
        float facing = dot(normalize(vPlanetDir), normalize(cameraPosition));
        float shelf = 1.0 - smoothstep(uLimb + 0.02, uLimb + 0.16, facing);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, shelf * uBenchHaze * 0.40);`);
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return { mesh, material };
}

// Soft limb of air around the planet: brightest where the view grazes the surface.
export function buildAtmosphere() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHaze: shared.uHaze,
      uSunTint: shared.uSunTint,
      uSunDir: { value: SUN.clone() },
      uStrength: { value: 1 },
      uBenchHaze: shared.uBenchHaze
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vNormal;
      varying vec3 vWorld;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uHaze, uSunTint, uSunDir;
      uniform float uStrength;
      uniform float uBenchHaze;
      varying vec3 vNormal;
      varying vec3 vWorld;
      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 N = normalize(vNormal);
        float fres = pow(clamp(-dot(N, V) / 0.531, 0.0, 1.0), 2.5);
        float sunSide = 0.55 + 0.45 * max(dot(normalize(vWorld), uSunDir), 0.0);
        vec3 tint = mix(uHaze, uSunTint, 0.35 * sunSide);
        float lip = smoothstep(0.48, 0.82, fres) * uBenchHaze;
        gl_FragColor = vec4(tint * fres * uStrength * 0.85 + tint * lip * 0.28, fres * uStrength + lip * 0.16);
      }
    `
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(R * 1.18, 48, 32), material);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return { mesh, material };
}

const TUFT_H = 0.185;

// A soft velvet tuft rather than spiky needles: fewer, broader blades leaning gently downwind so
// neighbouring tufts blend into one calm carpet instead of breaking up into pixel-wide stripes.
function tuftGeometry() {
  const blades = 6;
  const segs = 2;
  const positions = [];
  const indices = [];
  const normals = [];
  const uvs = [];
  const rand = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
  for (let b = 0; b < blades; b += 1) {
    const ba = (b / blades) * Math.PI * 2 + rand() * 0.45;
    const br = 0.024 + 0.082 * Math.sqrt(rand());
    const bx = Math.cos(ba) * br;
    const bz = Math.sin(ba) * br;
    const face = rand() * Math.PI;
    const lean = 0.03 + rand() * 0.015;
    const h = TUFT_H * (0.67 + rand() * 0.48);
    const w = 0.024 + .016 * rand();
    const width = t => w * (1 - t * 0.89);
    const first = positions.length / 3;
    for (let row = 0; row <= segs; row += 1) {
      const t = row / segs;
      const y = t * h;
      const z = bz + lean * t * t;
      const wx = Math.cos(face) * width(t);
      const wz = Math.sin(face) * width(t);
      positions.push(bx - wx, y, z - wz, bx + wx, y, z + wz);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(b / blades, t, b / blades, t);
      if (row < segs) {
        const left = first + 2 * row;
        indices.push(left, left + 1, left + 3, left, left + 3, left + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

function grassMaterial(aprons) {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.98,
    envMapIntensity: 0.18,
    side: THREE.DoubleSide
  });
  material.defines.TOON_GROUND = "";
  patchMaterial(material, "grass", shader => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uBreeze = shared.uBreeze;
    shader.uniforms.uFeet = shared.uFeet;
    shader.uniforms.uHealth = shared.uHealth;
    shader.uniforms.uHaze = shared.uHaze;
    shader.uniforms.uBenchHaze = shared.uBenchHaze;
    shader.uniforms.uLimb = shared.uLimb;
    shader.uniforms.uAprons = { value: aprons };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform float uTime, uBreeze;
        uniform vec3 uFeet;
        varying vec3 vGrass;
        varying vec3 vPlanetDir;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        vPlanetDir = normalize(ip);
        float phase = dot(ip, vec3(1.68, 0.20, -1.16)) + 0.94 * sin(ip.z * 2.03 + ip.y);
        float wave = smoothstep(-0.61, 1.0, sin(phase + 0.81 - uTime * 1.73)) * uBreeze;
        float h = uv.y;
        float tip = h * h;
        vec3 localRight = normalize(instanceMatrix[0].xyz);
        vec3 localForward = normalize(instanceMatrix[2].xyz);
        vec3 away = ip - uFeet;
        float pressed = 1.0 - smoothstep(0.08, 0.48, length(away));
        // Keep the turf rooted. Only the upper blades give way to the traveler.
        transformed.xz += vec2(dot(away, localRight), dot(away, localForward)) * pressed * tip * 0.56;
        transformed.z += (0.01 + 0.072 * wave) * tip;
        transformed.y *= 1.0 - 0.21 * wave * h - 0.62 * pressed;
        float facing = dot(vPlanetDir, normalize(cameraPosition - ip));
        float silhouette = smoothstep(-0.04, 0.24, facing);
        transformed.y *= mix(0.26, 1.0, silhouette);
        transformed.y -= 0.014 * (1.0 - h);
        vGrass = vec3(h, wave, uv.x);`)
      .replace("#include <shadowmap_vertex>", `
        #if defined( USE_SHADOWMAP ) && defined( USE_INSTANCING )
          worldPosition = modelMatrix * instanceMatrix * vec4(position.x, 0.01, position.z, 1.0);
        #endif
        #include <shadowmap_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uHealth, uBenchHaze, uLimb;
        uniform vec3 uHaze;
        uniform vec4 uAprons[6];
        varying vec3 vGrass;
        varying vec3 vPlanetDir;
        ${GROUND_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 g = groundColour(normalize(vPlanetDir), uHealth, uAprons);
        // Blue-green at the roots, soft yellow-green translucency at the tips.
        float nearField = 1.0 - smoothstep(9.0, 30.0, length(vViewPosition));
        float fill = vGrass.y * .58 + vGrass.z * .42;
        vec3 rootC = g * vec3(.61, .78, .91);
        vec3 tipC = g * vec3(1.14, 1.12, .97) + vec3(.142, .108, .024) * fill;
        vec3 leaf = mix(rootC, tipC, vGrass.x);
        diffuseColor.rgb = mix(g, leaf, mix(.22, 1.0, nearField));`)
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>
        float facing = dot(normalize(vPlanetDir), normalize(cameraPosition));
        float shelf = 1.0 - smoothstep(uLimb + 0.02, uLimb + 0.16, facing);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, shelf * uBenchHaze * 0.62);`)
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
        normal = normalize(vNormal);`);
  });
  return material;
}

// Split tufts into chunks whose origins sit on an icosahedron, so the far side of the planet can
// be frustum-culled without walking every instance.
export function buildGrass(rand, blockers, { count, aprons }) {
  const material = grassMaterial(aprons);

  const chunkDirs = [];
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const cpos = ico.attributes.position;
  for (let i = 0; i < cpos.count; i += 1) {
    const d = new THREE.Vector3().fromBufferAttribute(cpos, i).normalize();
    if (!chunkDirs.some(x => x.dot(d) > 0.92)) chunkDirs.push(d);
  }
  ico.dispose();

  const geo = tuftGeometry();
  const per = Math.ceil(count / chunkDirs.length);
  const chunks = chunkDirs.map(center => {
    const mesh = new THREE.InstancedMesh(geo, material, per);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // Instances are in world space; a single generous sphere keeps culling simple and safe.
    mesh.frustumCulled = true;
    mesh.boundingSphere = new THREE.Sphere(center.clone().multiplyScalar(R), R * 0.9);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const q2 = new THREE.Quaternion();
    const e = new THREE.Euler();
    let placed = 0;
    let guard = 0;
    while (placed < per && guard < per * 40) {
      guard += 1;
      let d = randomDir(rand);
      if (d.dot(POLE) < -0.05 && rand() < 0.7) d = d.multiplyScalar(-1);
      d = d.addScaledVector(center, 1.4).normalize();
      if (d.dot(center) < 0.55) continue;
      if (blockers.some(b => d.angleTo(b.dir) < b.radius + 0.04)) continue;
      if (Math.abs(d.angleTo(POLE) - PATH_ANGLE) < 0.032) continue;
      const s = 0.64 + rand() * 0.65;
      q.setFromUnitVectors(Y, d);
      q2.setFromEuler(e.set((rand() - 0.5) * 0.015, yawToward(d, WIND) + (rand() - 0.5) * 0.55, (rand() - 0.5) * 0.015));
      q.multiply(q2);
      m.compose(d.clone().multiplyScalar(surfaceRadius(d)), q, new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(placed, m);
      placed += 1;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  });

  return {
    meshes: [...chunks, pathStones(blockers), seedHeads(blockers)],
    material,
    setCount(ratio) {
      chunks.forEach(mesh => {
        mesh.count = Math.max(0, Math.floor(mesh.instanceMatrix.count * ratio));
      });
    }
  };
}

// Thin, half-buried patches of stone along the footpath. A separate seeded stream
// keeps all existing trees, herbs and rocks in place when a pebble is adjusted.
function pathStones(blockers) {
  const random = rng(997);
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: .15 });
  mat.defines.TOON_GROUND = "";
  const stones = new THREE.InstancedMesh(geo, mat, 90);
  const dummy = new THREE.Object3D();
  const sand = new THREE.Color("#e7c396");
  const cream = new THREE.Color("#f6dba8");
  const clay = new THREE.Color("#b57c5d");
  let written = 0;
  for (let i = 0; i < 30; i++) {
    const offset = (random() - .5) * 3;
    const lon = (i + random()) * 12;
    for (let j = 0; j < 3; j++) {
      const angle = THREE.MathUtils.radToDeg(PATH_ANGLE) + offset + (random() - .5) * 1.35;
      const dir = dirAt(angle, lon + j * 1.94);
      if (blockers.some(item => dir.angleTo(item.dir) < item.radius * 1.07)) continue;
      const r = (.054 + random() * .032) / (1 + j * .64);
      dummy.position.copy(dir).multiplyScalar(surfaceRadius(dir) - .005);
      dummy.quaternion.setFromUnitVectors(Y, dir);
      dummy.rotateY(yawToward(dir, POLE) + random() - .5);
      dummy.scale.set(r, r * .26, r * (1.34 + random() * .46));
      dummy.updateMatrix();
      stones.setMatrixAt(written, dummy.matrix);
      stones.setColorAt(written, sand.clone().lerp(random() < .5 ? clay : cream, random() * .76));
      written++;
    }
  }
  stones.count = written;
  stones.receiveShadow = true;
  return stones;
}

// A few oat heads catch the light above the leaf line. Offset their swaying
// tips along the wind projected into the tangent plane of each patch.
function seedHeads(blockers) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide, vertexColors: true });
  mat.defines.TOON_GROUND = "";
  patchMaterial(mat, "oats", shader => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uBreeze = shared.uBreeze;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform float uTime, uBreeze;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float phase = dot(ip, vec3(1.68, .20, -1.16)) + .94 * sin(ip.z * 2.03 + ip.y);
        float wind = smoothstep(-.61,1.,sin(phase + .81 - uTime*1.73)) * uBreeze;
        transformed.z += wind * position.y * position.y * .93;
        transformed.y *= 1.0 - .18 * wind * position.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
        normal = normalize(vNormal);`);
  });
  const geo = new THREE.BufferGeometry();
  const pos = [], colors = [], normals = [], indices = [];
  const blade = new THREE.Color("#8eaa50");
  const gold = new THREE.Color("#f9cd67");
  const silk = new THREE.Color("#fff0ae");
  // Two crossed, segmented ribbons keep the seed heads legible at all angles.
  const profile = [
    [0, .005, 0, blade], [.17, .004, .048, blade],
    [.255, .005, .11, gold], [.30, .018, .15, gold], [.35, .001, .203, silk]
  ];
  for (const axis of [0, 1]) {
    for (const [y, w, z, c] of profile) {
      const n = pos.length / 3;
      pos.push(-w * axis, y, z - w * (1 - axis), w * axis, y, z + w * (1 - axis));
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      normals.push(0, 1, 0, 0, 1, 0);
      if (y > 0) indices.push(n - 2, n - 1, n, n - 1, n, n + 1);
    }
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);

  const seeds = new THREE.InstancedMesh(geo, mat, 200);
  const random = rng(8399);
  const pose = new THREE.Object3D();
  let written = 0;
  for (let i = 0; i < 25; i++) {
    const center = dirAt(12 + random() * 48, i * 14.4 + 5);
    for (let j = 0; j < 8; j++) {
      const dir = randomDir(random).multiplyScalar(random() * .113).add(center).normalize();
      if (blockers.some(item => dir.angleTo(item.dir) < item.radius + .027)) continue;
      if (Math.abs(dir.angleTo(POLE) - PATH_ANGLE) < .051) continue;
      pose.position.copy(dir).multiplyScalar(surfaceRadius(dir));
      pose.quaternion.setFromUnitVectors(Y, dir);
      pose.rotateY(yawToward(dir, WIND) + random() - .5);
      pose.scale.setScalar(.7 + random() * .51);
      pose.updateMatrix();
      seeds.setMatrixAt(written++, pose.matrix);
    }
  }
  seeds.count = written;
  seeds.receiveShadow = true;
  return seeds;
}

export function scatter(rand, count, blockers, geometry, material, {
  lift = 0, scaleMin = 0.7, scaleMax = 1.3, tilt = 0.25, avoidPath = false, near = null
} = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const dirs = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const e = new THREE.Euler();
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 30) {
    guard += 1;
    const d = near ? near(rand) : randomDir(rand);
    if (blockers.some(b => d.angleTo(b.dir) < b.radius + 0.05)) continue;
    if (avoidPath && Math.abs(d.angleTo(POLE) - PATH_ANGLE) < 0.045) continue;
    const s = scaleMin + rand() * (scaleMax - scaleMin);
    q.setFromUnitVectors(Y, d);
    q2.setFromEuler(e.set((rand() - 0.5) * tilt, rand() * Math.PI * 2, (rand() - 0.5) * tilt));
    q.multiply(q2);
    m.compose(d.clone().multiplyScalar(surfaceRadius(d) + lift * s), q, new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(placed, m);
    dirs.push(d);
    placed += 1;
  }
  mesh.count = placed;
  return { mesh, dirs, max: placed };
}

// Cupped petals, a raised pollen disc and two tapered leaves. All blossoms share
// the existing single instanced draw and the score-driven flower count.
export function flowerGeometry(material) {
  const positions = [], uvs = [], indices = [];
  const vertex = (x, y, z, tone, part) => {
    positions.push(x, y, z);
    uvs.push(tone, part);
    return positions.length / 3 - 1;
  };
  // A pair of crossed stems, visible even when the flower faces away from us.
  for (const a of [0, Math.PI / 2]) {
    const dx = Math.cos(a) * .006, dz = Math.sin(a) * .006;
    const j = vertex(-dx, -.012, -dz, 0, 0);
    vertex(dx, -.012, dz, 0, 0);
    vertex(.033 + dx, .222, dz, .48, 0);
    vertex(.033 - dx, .222, -dz, .48, 0);
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  for (const sign of [-1, 1]) {
    const j = vertex(.017, .092, 0, .18, 0);
    vertex(.05 * sign, .107, -.024, .43, 0);
    vertex(.098 * sign, .167, -.009, 1, 0);
    vertex(.061 * sign, .121, .02, .65, 0);
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  const petal = (a, r, h, t, part) => {
    const u = r * Math.cos(a), v = r * Math.sin(a);
    return vertex(.033 + u, .218 + h + v * .38, v, t, part);
  };
  const center = petal(0, 0, .022, 1, 2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const j = petal(a, .008, .002, 0, 1);
    petal(a - .55, .046, .01, .56, 1);
    petal(a - .24, .076, .024, .94, 1);
    petal(a + .21, .075, .027, 1, 1);
    petal(a + .54, .05, .011, .67, 1);
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3, j, j + 3, j + 4);
    const k = petal(a, .024, .011, 0, 2);
    petal(a + Math.PI / 3, .024, .011, 0, 2);
    indices.push(k, k + 1, center);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  if (material) patchMaterial(material, "meadowBloom", shader => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uBreeze = shared.uBreeze;
    shader.uniforms.uFeet = shared.uFeet;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform float uTime, uBreeze;
        uniform vec3 uFeet;
        varying vec2 vPetal;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vPetal = uv;
        vec3 ip = instanceMatrix[3].xyz;
        float height = max(position.y, 0.0) / .23;
        float wind = sin(dot(ip, vec3(1.68, .20, -1.16)) + 0.81 - uTime * 1.73);
        vec3 flow = vec3(${WIND.x.toFixed(4)}, ${WIND.y.toFixed(4)}, ${WIND.z.toFixed(4)});
        float wave = uBreeze * (.038 + .034 * wind);
        transformed.xz += vec2(dot(flow, instanceMatrix[0].xyz),dot(flow, instanceMatrix[2].xyz)) * height * wave;
        transformed.y *= .39 + .61 * smoothstep(.07, .33, length(ip - uFeet));`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPetal;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float t = vPetal.x;
        if (vPetal.y < .5) diffuseColor.rgb = mix(vec3(.034, .124, .061),vec3(.228,.483,.111), t);
        else if (vPetal.y < 1.5) diffuseColor.rgb *= mix(vec3(.89,.59,.44),vec3(1.24,1.39,1.44),t);
        else diffuseColor.rgb = mix(vec3(.96,.34,.017),vec3(1.0,.73,.068),t);`);
  });
  return geo;
}

export function mossyRockGeometry() {
  const geo = new THREE.IcosahedronGeometry(0.11, 1);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const stone = new THREE.Color("#a49c96");
  const moss = new THREE.Color("#7fa04a");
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
}
