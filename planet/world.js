import * as THREE from "three";
import { createPost, softTexture } from "./look.js";
import {
  R, Y, Z, SUN, POLE, TERMINATOR, WIND, PATH_ANGLE, shared, patchMaterial,
  dirAt, surfaceRadius, placeOnPlanet, yawToward, rng, randomDir
} from "./geo.js";
import { buildSky, buildCloudSea, buildMotes } from "./sky.js";
import {
  buildPlanet, buildAtmosphere, buildGrass, scatter, flowerGeometry, mossyRockGeometry
} from "./ground.js";
import {
  buildTree, buildBush, buildSpring, buildCottage, buildWorkshop, buildLanterns,
  buildBench, buildVine, buildSignpost, buildTraveler, buildFarPlanets
} from "./props.js";

export { R, SUN, POLE, surfaceRadius, buildTraveler };

const SOFT = softTexture();

export function createWorld(canvas) {
  // A touch laptop still has a big screen and a real GPU; treat it as a phone only when the
  // viewport is actually phone-sized.
  const touchOnly = (navigator.maxTouchPoints || 0) > 0 && !matchMedia("(hover: hover)").matches;
  const mobile = window.innerWidth < 700 || touchOnly;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, mobile ? 1.75 : 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  // Plain filtered shadows, not variance ones: the toon step in geo.js sharpens whatever the
  // shadow lookup returns, and sharpening VSM's light bleeding turned every shadow into speckle.
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xf0e2d4, 55, 140);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);

  const rand = rng(612);
  const { sky, uniforms: skyUniforms, setMood } = buildSky(renderer);
  let coverPage = 1;
  scene.add(sky);

  // Image-based lighting: bake the sky into a PMREM env map so every standard material
  // (especially the water) finally has something to reflect, and dark sides pick up skylight.
  // The clone shares the sky's material, so mood changes propagate before each rebake.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(sky.clone());
  let envPlay = -1;
  let envTarget;
  let playChangedAt = 0;
  function bakeEnv(play) {
    const page = skyUniforms.uCoverPage.value;
    const skyUp = skyUniforms.uSkyUp.value.clone();
    const seat = skyUniforms.uSeat.value;
    const paint = skyUniforms.uPaintMix.value;
    try {
      skyUniforms.uCoverPage.value = 0;
      skyUniforms.uSeat.value = 0;
      // PMREM renders six square cameras. The local panorama is art-directed
      // for the player's lens only. Bake the true world-space sky here.
      skyUniforms.uPaintMix.value = 0;
      skyUniforms.uSkyUp.value.copy(Y);
      const next = pmrem.fromScene(envScene, 0.038, 1, 400);
      scene.environment = next.texture;
      envTarget?.dispose();
      envTarget = next;
      envPlay = play;
    } finally {
      skyUniforms.uCoverPage.value = page;
      skyUniforms.uSeat.value = seat;
      skyUniforms.uPaintMix.value = paint;
      skyUniforms.uSkyUp.value.copy(skyUp);
    }
  }

  const clouds = buildCloudSea(rand);
  scene.add(clouds.group);

  const hemi = new THREE.HemisphereLight(0xd6e6ff, 0x6b8a4e, 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe0b5, 2.35);
  sun.position.copy(SUN).multiplyScalar(28);
  sun.castShadow = true;
  const shadowSize = mobile ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  const shadowExtent = R + 1.9;
  sc.left = sc.bottom = -shadowExtent;
  sc.right = sc.top = shadowExtent;
  sc.near = 8;
  sc.far = 48;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = mobile ? 1.4 : 2.2;
  scene.add(sun, sun.target);
  // A fixed warm bounce reveals the viewer-facing terrain without flattening the solar rim.
  const fill = new THREE.DirectionalLight(0xf7dfbf, 0.72);
  fill.position.copy(SUN).negate().applyAxisAngle(Y, 0.68).addScaledVector(Y, 0.24).normalize().multiplyScalar(24);
  scene.add(fill);

  const spring = buildSpring(rand);
  const workshop = buildWorkshop();
  const lanterns = buildLanterns();
  const bench = buildBench();
  const vine = buildVine(rand);
  const sign = buildSignpost();

  const benchDir = TERMINATOR.clone().multiplyScalar(0.97).add(SUN.clone().multiplyScalar(0.26)).normalize();
  const layout = {
    spring: { dir: dirAt(34, 120), radius: 1.15 / R, labelHeight: 0.7, focus: 1.1, parts: [spring.group] },
    workshop: { dir: dirAt(40, 190), radius: 0.85 / R, labelHeight: 1.55, focus: 1.3, parts: [workshop.group] },
    bench: { dir: benchDir, radius: 0.62 / R, labelHeight: 1.0, focus: 0.85, parts: [bench.group] },
    lanterns: { dir: dirAt(32, 52), radius: 0.9 / R, labelHeight: 1.25, focus: 1.05, parts: [lanterns.group] },
    vine: { dir: dirAt(40, 255), radius: 0.6 / R, labelHeight: 1.1, focus: 1.2, parts: [vine.group] },
    sign: { dir: dirAt(20, 305), radius: 0.25 / R, labelHeight: 1.45, focus: 0.9, parts: [sign.group] }
  };

  // Dirt aprons under each stop so the props sit in worn soil rather than floating on grass.
  const aprons = Object.values(layout).map(item =>
    new THREE.Vector4(item.dir.x, item.dir.y, item.dir.z, item.radius * 1.35)
  );
  while (aprons.length < 6) aprons.push(new THREE.Vector4(0, 1, 0, 0));

  const planet = buildPlanet(aprons);
  scene.add(planet.mesh);
  const atmosphere = buildAtmosphere();
  scene.add(atmosphere.mesh);

  placeOnPlanet(spring.group, layout.spring.dir, 0, -0.03);
  placeOnPlanet(workshop.group, layout.workshop.dir, yawToward(layout.workshop.dir, POLE), -0.03);
  placeOnPlanet(lanterns.group, layout.lanterns.dir, yawToward(layout.lanterns.dir, POLE), -0.02);
  placeOnPlanet(bench.group, benchDir, yawToward(benchDir, SUN), -0.02);
  placeOnPlanet(vine.group, layout.vine.dir, yawToward(layout.vine.dir, POLE), -0.03);
  placeOnPlanet(sign.group, layout.sign.dir, yawToward(layout.sign.dir, POLE) + 0.6, -0.02);
  [spring.group, workshop.group, lanterns.group, bench.group, vine.group, sign.group].forEach(g => scene.add(g));

  const pops = [];
  let clockTime = 0;
  function popIn(obj, delay, from = 0) {
    pops.push({ obj, base: obj.scale.clone(), start: delay, kind: "in", from });
    obj.scale.copy(obj.scale).multiplyScalar(Math.max(from, 0.0001));
  }
  function squash(obj, amount = 0.22) {
    for (let i = pops.length - 1; i >= 0; i -= 1) if (pops[i].obj === obj && pops[i].kind === "squash") pops.splice(i, 1);
    pops.push({ obj, base: obj.userData.baseScale || obj.scale.clone(), start: clockTime, kind: "squash", amount });
  }
  [spring.group, workshop.group, lanterns.group, bench.group, vine.group, sign.group].forEach((g, i) => {
    g.userData.baseScale = g.scale.clone();
    popIn(g, 0.05 + i * 0.06, 0.96);
  });

  layout.workshop.front = Z.clone().applyQuaternion(workshop.group.quaternion);
  layout.lanterns.front = Z.clone().applyQuaternion(lanterns.group.quaternion);

  const blockers = Object.values(layout).map(item => ({ dir: item.dir, radius: item.radius }));

  const cottage = buildCottage();
  const cottages = [];
  for (const [latitude, longitude, size, yaw] of [
    [66, 163, 0.70, -0.24], [76, 182, 0.56, 0.38], [69, 205, 0.66, -0.12]
  ]) {
    const dir = dirAt(latitude, longitude);
    const house = cottage.clone();
    house.scale.setScalar(size);
    placeOnPlanet(house, dir, yawToward(dir, POLE) + yaw, -0.035);
    scene.add(house);
    cottages.push(house);
    blockers.push({ dir, radius: 0.68 * size / R });
  }

  const trees = [];
  const treeSpots = [[58, 20, 0.86], [62, 95, 0.64], [55, 150, 0.91], [64, 236, 0.78], [58, 285, 0.74], [70, 330, 0.75], [105, 200, 0.72], [120, 300, 0.66]];
  treeSpots.forEach(([a, b, s]) => {
    const dir = dirAt(a, b);
    if (blockers.some(item => dir.angleTo(item.dir) < item.radius + 0.18)) return;
    const tree = buildTree(rand, s);
    placeOnPlanet(tree.group, dir, rand() * 6, -0.04);
    scene.add(tree.group);
    popIn(tree.group, 0.15 + trees.length * 0.05, 0.96);
    tree.wind = WIND.clone().applyQuaternion(tree.group.quaternion.clone().invert());
    trees.push(tree);
    blockers.push({ dir, radius: (0.22 * s) / R });
  });
  const bushes = [];
  for (let i = 0; i < 17; i += 1) {
    const dir = randomDir(rand);
    if (blockers.some(item => dir.angleTo(item.dir) < item.radius + 0.12)) continue;
    if (Math.abs(dir.angleTo(POLE) - PATH_ANGLE) < 0.07) continue;
    const bush = buildBush(rand, 0.8 + rand() * 0.7);
    placeOnPlanet(bush, dir, rand() * 6, -0.02);
    scene.add(bush);
    bushes.push(bush);
  }

  const grass = buildGrass(rand, blockers, { count: mobile ? 4800 : 9500, aprons });
  grass.meshes.forEach(mesh => scene.add(mesh));

  const flowerMat = new THREE.MeshStandardMaterial({ roughness: 0.82, envMapIntensity: 0.22, side: THREE.DoubleSide });
  flowerMat.defines.TOON_GROUND = "";
  patchMaterial(flowerMat, "flowerNormal", shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
      normal = normalize(vNormal);`);
  });
  // Flowers grow in soft, cohesive drifts without depth outlines so they never speckle the lawn.
  const flowerPalette = [0xe9d8bc, 0xd9ba78, 0xc9948a, 0xb0a4bc, 0xd7ad72].map(c => new THREE.Color(c));
  const drifts = Array.from({ length: 24 }, (_, i) => {
    let dir = randomDir(rand);
    if (dir.dot(POLE) < 0 && rand() < 0.75) dir.multiplyScalar(-1);
    return { dir, spread: 0.04 + rand() * 0.055, colour: i % flowerPalette.length };
  });
  for (const [lat, lon] of [[28, 144], [38, 152], [28, 161], [38, 174], [26, 195]]) {
    drifts.push({ dir: dirAt(lat, lon), spread: 0.037, colour: drifts.length % 2 });
  }
  const flowers = scatter(rand, 400, blockers, flowerGeometry(flowerMat), flowerMat, {
    avoidPath: true, tilt: 0.12, scaleMin: 0.85, scaleMax: 1.2,
    near: r => {
      const drift = drifts[Math.floor(r() * drifts.length)];
      return randomDir(r).multiplyScalar(drift.spread * (0.35 + r() * 0.85)).add(drift.dir).normalize();
    }
  });
  flowers.dirs.forEach((dir, i) => {
    let best = drifts[0];
    drifts.forEach(drift => { if (drift.dir.dot(dir) > best.dir.dot(dir)) best = drift; });
    flowers.mesh.setColorAt(i, flowerPalette[rand() < 0.9 ? best.colour : Math.floor(rand() * flowerPalette.length)]);
  });
  flowers.mesh.receiveShadow = true;
  scene.add(flowers.mesh);

  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.25 });
  rockMat.defines.NO_OUTLINE = "";
  const rocks = scatter(rand, 70, blockers, mossyRockGeometry(), rockMat, { scaleMin: 0.5, scaleMax: 1.8, tilt: 0.4 });
  rocks.mesh.castShadow = true;
  rocks.mesh.receiveShadow = true;
  scene.add(rocks.mesh);

  const fireflies = buildMotes(rand, { count: 70, color: 0xfff09a, size: 26, minLift: 0.25, maxLift: 1.4, speed: 0.5, opacity: 0.9 });
  const fluff = buildMotes(rand, { count: 40, color: 0xd4be92, size: 18, minLift: 0.6, maxLift: 3.2, speed: 0.25, opacity: 0.23 });
  scene.add(fireflies, fluff);

  const dust = Array.from({ length: 14 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: SOFT, color: 0xe6d2ad, transparent: true, opacity: 0, depthWrite: false }));
    sprite.visible = false;
    scene.add(sprite);
    return { sprite, age: 0, up: new THREE.Vector3() };
  });
  let dustIndex = 0;
  function kickDust(position, up) {
    const d = dust[dustIndex];
    dustIndex = (dustIndex + 1) % dust.length;
    d.sprite.position.copy(position).addScaledVector(up, 0.05);
    d.up.copy(up);
    d.age = 0;
    d.sprite.visible = true;
  }

  const farPlanets = buildFarPlanets(rand);
  farPlanets.forEach(p => scene.add(p.group));

  const objects = {};
  Object.entries(layout).forEach(([id, item]) => {
    const hit = [];
    item.parts.forEach(part => part.traverse(node => { if (node.isMesh && !node.userData.noShadow) hit.push(node); }));
    objects[id] = { id, ...item, hit, reach: item.radius + 0.1 };
  });

  const post = createPost(renderer, scene, shared.uHole);
  let tiltShift = true;
  let qualityLevel = 2;
  let benchGaze = 0;
  let villageBlend = 0;
  let twilight = 0;
  // Local framing only. Never change the visibility used for navigation,
  // ray casting or the full-planet postcard.
  const hideAt = {
    spring: [workshop.group,sign.group,...cottages],
    workshop: [spring.group],
    bench: [sign.group,lanterns.group,...bushes,...trees.map(t=>t.group),...cottages],
    lanterns: [sign.group,spring.group,vine.group],
    vine: [workshop.group],
    sign: [vine.group]
  };
  const hidden = [];
  let chapter;
  function drawShot(cam,time,full=false) {
    const masks = !full && hideAt[chapter];
    try {
      if(masks) for(const m of masks) {
        if(m.visible){hidden.push(m);m.visible=false;}
      }
      post.render(cam,time);
    } finally {
      while(hidden.length) hidden.pop().visible = true;
    }
  }
  const coolBlue = new THREE.Color(0x8398f4);
  const indigo = new THREE.Color(0x61518f);
  const amber = new THREE.Color(0xffbe7e);
  function setChapter(id,dt) {
    chapter=id;
    const dusk = skyUniforms.uShot.value.x;
    const target = dusk >= 0 ? THREE.MathUtils.smoothstep(dusk, .33, .84)
      : id === "lanterns" ? 1 : id === "sign" ? .44 : id === "vine" ? .25 : 0;
    const light = skyUniforms.uShot.value;
    light.y = THREE.MathUtils.damp(light.y, id === "spring" ? 1 : id === "vine" ? .66 : 0, 4, dt);
    twilight = THREE.MathUtils.damp(twilight, target, 4, dt);
    if (Math.abs(target - twilight)<.0005) twilight = target;
    skyUniforms.uShot.value.z = twilight;
  }
  function setVillageHorizon(active, dt) {
    // On this side of the sphere, the local horizon tilts well away from world Y.
    const blend = 1 - Math.exp(-dt * 2);
    skyUniforms.uSkyUp.value.lerp(active ? layout.workshop.dir : Y, blend).normalize();
    villageBlend += (Number(active) - villageBlend) * blend;
  }
  function setBenchGaze(value) {
    benchGaze = THREE.MathUtils.clamp(value, 0, 1);
    skyUniforms.uSeat.value = benchGaze;
  }

  const current = { health: 0.5, work: 0.5, play: 0.5, love: 0.5, gravity: 0, designable: 0, problem: 0 };
  const target = { ...current };
  const velocity = { health: 0, work: 0, play: 0, love: 0 };
  const windowCalm = new THREE.Color(0xffb455);
  const windowHot = new THREE.Color(0xe99760);
  const smokeDark = new THREE.Color(0x938994);
  const smokeLight = new THREE.Color(0xfff6f0);
  const fogTint = new THREE.Color(0xe8ddd0);
  const studioSky = new THREE.Color(0xe4e5e8);
  const studioGround = new THREE.Color(0xaead91);
  const studioSun = new THREE.Color(0xffefd7);
  const benchWarm = new THREE.Color(0xffd2a8);
  const cloudVivid = new THREE.Color(0xffffff);
  const cloudDull = new THREE.Color(0xb8bcc9);
  const bulbOn = new THREE.Color(0xffc861);
  const bulbOff = new THREE.Color(0x000000);
  const lanternA = new THREE.Vector3();
  const lanternB = new THREE.Vector3();
  const smokeMat4 = new THREE.Matrix4();
  const smokePos = new THREE.Vector3();
  const smokeQuat = new THREE.Quaternion();
  const smokeScale = new THREE.Vector3();
  const smokeEuler = new THREE.Euler();
  const spinQuat = new THREE.Quaternion();

  function setTargets(next) {
    if (next.play !== undefined && next.play !== target.play) playChangedAt = clockTime;
    Object.assign(target, next);
  }

  function snap() {
    Object.assign(current, target);
    Object.keys(velocity).forEach(key => { velocity[key] = 0; });
  }

  const fx = { glint: -10, orb: -10, bulbs: -10, gem: -10, flash: -10, sprout: -10 };
  const bumpAt = (start, duration) => {
    const t = (clockTime - start) / duration;
    return t > 0 && t < 1 ? Math.sin(t * Math.PI) : 0;
  };

  function celebrate(id) {
    const group = { spring: spring.group, workshop: workshop.group, lanterns: lanterns.group, bench: bench.group, vine: vine.group, sign: sign.group }[id];
    // A seated guest and the pack need a stable, load-bearing surface.
    if (group && id !== "bench") squash(group);
    if (id === "spring") fx.glint = clockTime;
    else if (id === "workshop") {
      fx.flash = clockTime;
      workshop.spawn += 6;
    } else if (id === "lanterns") fx.bulbs = clockTime;
    else if (id === "vine") fx.sprout = clockTime;
    else if (id === "sign") fx.gem = clockTime;
  }

  let diaryReady = false;
  function setDiaryReady(ready, written = false) {
    diaryReady = ready;
    sign.pennant.visible = written;
  }

  let cull = null;
  const cullTmp = new THREE.Vector3();
  function setNearCull(dir, look, travelerPos) {
    cull = dir ? { dir, look, travelerPos } : null;
  }

  function applyHealth(h) {
    shared.uHealth.value = h;
    flowers.mesh.count = Math.round(flowers.max * (0.12 + 0.88 * h));
  }

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const chimneyWind = WIND.clone().applyQuaternion(workshop.group.quaternion.clone().invert());
  function breezeAt(time) {
    return reducedMotion.matches ? 0 : THREE.MathUtils.smoothstep(Math.sin(time * 0.66), -0.42, 0.83);
  }
  function updateWorkshop(v, dt, time) {
    const w = current.work;
    if (!reducedMotion.matches) v.rotor.rotation.z -= dt * (0.24 + (1 - THREE.MathUtils.clamp(w, 0, 1)) * 0.8);
    v.windowMat.emissive.copy(windowCalm).lerp(windowHot, THREE.MathUtils.clamp((1 - w) * 1.4 - 0.2, 0, 1));
    v.windowMat.emissiveIntensity = 0.9 + Math.sin(time * 2) * 0.09 * (1 - w);
    const drift = 0.035 + breezeAt(time - 0.7) * 0.34;
    const rate = 1.5 + (1 - w) * 6;
    v.spawn += dt * rate;
    const smoke = v.smoke;
    const alphas = smoke.mesh.geometry.getAttribute("aAlpha");
    while (v.spawn >= 1) {
      v.spawn -= 1;
      let slot = -1;
      for (let i = 0; i < smoke.max; i += 1) {
        if (smoke.ages[i] < 0 || smoke.ages[i] >= smoke.lives[i]) { slot = i; break; }
      }
      if (slot < 0 && smoke.mesh.count < smoke.max) slot = smoke.mesh.count;
      if (slot < 0) break;
      smoke.ages[slot] = 0;
      smoke.lives[slot] = 2.2 + Math.random() * 1.6;
      smoke.drifts[slot * 2] = (Math.random() - 0.5) * 0.25;
      smoke.drifts[slot * 2 + 1] = (Math.random() - 0.5) * 0.25;
      smoke.spins[slot] = (Math.random() - 0.5) * 1.2;
      smoke.sizes[slot] = 0.72 + Math.random() * 0.55;
      smokePos.copy(v.emit);
      // A little scatter at the mouth of the chimney so puffs never line up into a chain.
      smokePos.x += (Math.random() - 0.5) * 0.12;
      smokePos.y += Math.random() * 0.1;
      smokePos.z += (Math.random() - 0.5) * 0.12;
      smokeQuat.setFromEuler(smokeEuler.set(
        (Math.random() - 0.5) * 0.5, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.5
      ));
      smokeScale.setScalar(0.7);
      smokeMat4.compose(smokePos, smokeQuat, smokeScale);
      smoke.mesh.setMatrixAt(slot, smokeMat4);
      alphas.setX(slot, 0.6);
      smoke.mesh.count = Math.max(smoke.mesh.count, slot + 1);
    }
    for (let i = 0; i < smoke.mesh.count; i += 1) {
      if (!(smoke.lives[i] > 0) || smoke.ages[i] >= smoke.lives[i]) {
        alphas.setX(i, 0);
        continue;
      }
      smoke.ages[i] += dt;
      const k = smoke.ages[i] / smoke.lives[i];
      if (k >= 1) {
        alphas.setX(i, 0);
        continue;
      }
      smoke.mesh.getMatrixAt(i, smokeMat4);
      smokeMat4.decompose(smokePos, smokeQuat, smokeScale);
      smokePos.y += dt * (0.35 + (1 - w) * 0.25);
      smokePos.x += (smoke.drifts[i * 2] + chimneyWind.x * drift) * dt;
      smokePos.z += (smoke.drifts[i * 2 + 1] + chimneyWind.z * drift) * dt;
      const size = smoke.sizes[i] * (0.75 + (1.7 + (1 - w) * 1.9) * Math.pow(k, 0.55));
      smokeScale.set(size, size, size);
      // Every puff slowly turns on its own axis so facets never line up across instances.
      spinQuat.setFromAxisAngle(Y, smoke.spins[i] * dt);
      smokeQuat.multiply(spinQuat);
      smokeMat4.compose(smokePos, smokeQuat, smokeScale);
      smoke.mesh.setMatrixAt(i, smokeMat4);
      const shade = THREE.MathUtils.smoothstep(1 - w, 0.25, 0.8);
      smoke.mesh.material.color.copy(smokeLight).lerp(smokeDark, shade);
      // Ease in, hold, ease out — no mid-life brightness spike like the old sine curve.
      alphas.setX(i, THREE.MathUtils.smoothstep(k, 0, 0.12)
        * (1 - THREE.MathUtils.smoothstep(k, 0.55 - coverPage * .36, 1 - coverPage * .5)) * (0.42 + (1 - w) * 0.3));
    }
    smoke.mesh.instanceMatrix.needsUpdate = true;
    alphas.needsUpdate = true;
  }

  function update(dt, time) {
    shared.uTime.value = time;
    shared.uBreeze.value = breezeAt(time);
    clockTime = time;
    const k = 1 - Math.exp(-dt * 2.5);
    Object.keys(current).forEach(key => {
      if (key in velocity) {
        velocity[key] += ((target[key] - current[key]) * 45 - velocity[key] * 7.5) * dt;
        current[key] = THREE.MathUtils.clamp(current[key] + velocity[key] * dt, -0.05, 1.05);
      } else {
        current[key] += (target[key] - current[key]) * k;
      }
    });

    pops.forEach(p => {
      const t = time - p.start;
      if (t < 0) return;
      if (p.kind === "in") {
        const u = Math.min(1, t / 0.55);
        const c = 2.2;
        const e = 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
        p.obj.scale.copy(p.base).multiplyScalar(p.from + (1 - p.from) * e);
        if (u >= 1) p.done = true;
      } else {
        const sy = 1 - p.amount * Math.sin(t * 14) * Math.exp(-t * 5);
        const sxz = 1 / Math.sqrt(sy);
        p.obj.scale.set(p.base.x * sxz, p.base.y * sy, p.base.z * sxz);
        if (t > 1.2) {
          p.obj.scale.copy(p.base);
          p.done = true;
        }
      }
    });
    for (let i = pops.length - 1; i >= 0; i -= 1) if (pops[i].done) pops.splice(i, 1);

    applyHealth(THREE.MathUtils.clamp(current.health, 0, 1));
    const burst = bumpAt(fx.glint, 1.2);
    if (spring.waterMat.userData.uBurst) spring.waterMat.userData.uBurst.value = burst;

    updateWorkshop(workshop, dt, time);

    const love = current.love;
    lanterns.posts.forEach((p, i) => {
      p.rotation.z = (i === 0 ? -1 : 1) * (love * 0.3 - 0.12);
      lanterns.glassMats[i].emissiveIntensity = 0.15 + love * 2.2 + Math.sin(time * 2 + i) * 0.08;
      lanterns.halos[i].material.opacity = 0.06 + love * 0.35;
      lanterns.halos[i].scale.setScalar(0.3 + love * 0.4);
    });
    lanterns.posts[0].updateMatrix();
    lanterns.posts[1].updateMatrix();
    lanternA.set(0.16, 0.78, 0).applyMatrix4(lanterns.posts[0].matrix);
    lanternB.set(-0.16, 0.78, 0).applyMatrix4(lanterns.posts[1].matrix);
    const lit = Math.round(THREE.MathUtils.clamp(target.love, 0, 1) * lanterns.bulbs.length);
    lanterns.bulbs.forEach((bulb, i) => {
      const t = (i + 1) / (lanterns.bulbs.length + 1);
      bulb.position.lerpVectors(lanternA, lanternB, t);
      bulb.position.y -= Math.sin(t * Math.PI) * (0.1 + (1 - love) * 0.14);
      const fromEdge = Math.min(i, lanterns.bulbs.length - 1 - i);
      const rank = fromEdge * 2 + (i < lanterns.bulbs.length / 2 ? 0 : 1);
      const on = rank < lit ? 1 : 0;
      bulb.material.color.set(on ? 0xffc851 : 0x3c384b);
      bulb.material.emissive.copy(bulbOff).lerp(bulbOn, on);
      bulb.material.emissiveIntensity = 0.88;
      bulb.scale.setScalar(0.92 + 0.15 * on + bumpAt(fx.bulbs + fromEdge * 0.09, 0.35) * 0.9 * on);
    });

    const play = current.play;
    const mood = setMood(play, time);
    // The animation clock is in seconds. Wait for both the slider and the spring to settle.
    const settled = time - playChangedAt >= 0.4 && Math.abs(play - target.play) < 0.01 && Math.abs(velocity.play) < 0.04;
    if (envPlay < 0 || (settled && Math.abs(play - envPlay) > 0.04)) bakeEnv(play);
    shared.uHaze.value.copy(fogTint).lerp(mood.skyLight, 0.24);
    shared.uSunTint.value.copy(mood.light);
    const gaze = benchGaze;
    shared.uBenchHaze.value = gaze;
    shared.uLimb.value = R / Math.max(camera.position.length(), R + 0.25);
    hemi.color.copy(studioSky).lerp(mood.skyLight, 0.24);
    hemi.groundColor.copy(studioGround).lerp(mood.groundLight, 0.18);
    hemi.intensity = THREE.MathUtils.lerp(1.08, mood.ambient, 0.28) + 0.06 * gaze;
    sun.color.copy(studioSun).lerp(mood.light, 0.32 + 0.25 * gaze).lerp(benchWarm, 0.12 * gaze);
    sun.intensity = THREE.MathUtils.lerp(1.62, mood.lightPower, 0.38) * (1 - 0.09 * gaze);
    fill.intensity = 0.72 + 0.08 * gaze;
    // Blue hour around the lamps. Keep a warm key on the traveler.
    hemi.color.lerp(coolBlue,twilight*.78);
    hemi.groundColor.lerp(indigo,twilight*.64);
    hemi.intensity *= 1.-.37*twilight;
    sun.color.lerp(amber,.08 + .35*gaze+.15*twilight);
    sun.intensity *= 1.1 - twilight * .72;
    fill.intensity *= .86 - twilight*.28;
    scene.fog.color.copy(shared.uHaze.value);
    clouds.materials.forEach(m => {
      m.color.copy(cloudDull).lerp(cloudVivid, mood.vivid * 0.7);
      m.opacity = THREE.MathUtils.lerp(0.70 - 0.32 * villageBlend, 0.0, coverPage) * (1 - (.87 + twilight * .11) * skyUniforms.uPaintMix.value);
    });
    atmosphere.material.uniforms.uStrength.value = 0.11 + mood.vivid * 0.09;

    const knotScale = current.problem < 0.5 ? 0.45 : 0.4 + current.gravity * 1.2;
    vine.knot.scale.setScalar(knotScale);
    vine.sprout.visible = current.problem > 0.5;
    vine.sprout.scale.setScalar((0.6 + current.designable * 1.6) * (1 + bumpAt(fx.sprout + 0.4, 0.6) * 0.6));
    vine.glowMat.emissiveIntensity = 0.6 + Math.sin(time * 2.4) * 0.35;

    sign.gem.material.emissiveIntensity = (diaryReady ? 1.8 : 0.15) + bumpAt(fx.gem, 1) * 2;
    sign.halo.visible = diaryReady;
    workshop.windowMat.emissiveIntensity += bumpAt(fx.flash, 0.5) * 1.5;

    const canopyBreeze = breezeAt(time - 0.32);
    trees.forEach(tree => {
      tree.crown.rotation.z = -tree.wind.x * canopyBreeze * (0.075 + Math.sin(time + tree.phase) * 0.012);
      tree.crown.rotation.x = tree.wind.z * canopyBreeze * 0.07;
      tree.group.visible = !cull || cullTmp.copy(tree.group.position).sub(cull.look).dot(cull.dir) < 1.2;
      if (tree.group.visible && cull?.travelerPos) {
        // Keep the mill visitor's silhouette clear of background foliage.
        cullTmp.copy(tree.group.position).multiplyScalar(1.22).sub(cull.travelerPos);
        cullTmp.addScaledVector(cull.dir, -cullTmp.dot(cull.dir));
        if (cullTmp.lengthSq() < 2.3) tree.group.visible = false;
      }
    });
    bushes.forEach(bush => {
      bush.visible = !cull || cullTmp.copy(bush.position).sub(cull.look).dot(cull.dir) < 1.2;
    });
    fireflies.material.uniforms.uTime.value = time;
    fluff.material.uniforms.uTime.value = time;
    dust.forEach(d => {
      if (!d.sprite.visible) return;
      d.age += dt;
      const t = d.age / 0.7;
      if (t >= 1) {
        d.sprite.visible = false;
        return;
      }
      d.sprite.position.addScaledVector(d.up, dt * 0.25);
      d.sprite.scale.setScalar(0.12 + t * 0.25);
      d.sprite.material.opacity = (1 - t) * 0.5;
    });

    clouds.group.rotation.y = time * 0.004;
    farPlanets.forEach(p => {
      p.group.visible = coverPage < 0.22 && benchGaze < 0.1;
      p.group.position.y = p.pos[1] + Math.sin(time * 0.4 + p.phase) * 0.6;
      p.group.rotation.y = time * 0.08 + p.phase;
    });
  }

  function setSize(w, h) {
    const pr = pixelRatio;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    post.setSize(w, h, pr);
    [fireflies, fluff].forEach(m => { m.material.uniforms.uPixelRatio.value = pr * (h / 800); });
  }

  function setQuality(level) {
    qualityLevel = level;
    tiltShift = level >= 2;
    post.setTiltShift(tiltShift);
    // Two samples even on the slowest tier: without any multisampling every silhouette turns into
    // a staircase, which reads as a low-resolution picture rather than a cheap effect.
    post.setSamples(level >= 1 ? 4 : 2);
    grass.setCount(level >= 2 ? 1 : level >= 1 ? 0.7 : 0.45);
  }

  function render(cam, time) {
    sky.position.copy(cam.position);
    skyUniforms.uCoverPage.value = coverPage;
    skyUniforms.uAspect.value = cam.aspect;
    const v = cam.view;
    skyUniforms.uFraming.value.set(.5, .5);
    if (v?.enabled) skyUniforms.uFraming.value.set(.5-v.offsetX/v.fullWidth,.5+v.offsetY/v.fullHeight);
    drawShot(cam, time);
  }

  function snapshot(cam, size, height = size, wallpaper = false) {
    // A postcard can be requested from any stop, even while a foreground tree is culled.
    const frame = skyUniforms.uFrame.value.clone();
    const page = skyUniforms.uCoverPage.value;
    const seat = skyUniforms.uSeat.value;
    const aspect = skyUniforms.uAspect.value;
    const framing = skyUniforms.uFraming.value.clone();
    const hole = shared.uHole.value.clone();
    const foliage = [...trees.map(t => t.group), ...bushes];
    const visibility = [...foliage, workshop.smoke.mesh, ...farPlanets.map(p => p.group)].map(obj => [obj, obj.visible]);
    const fog = scene.fog;
    const cloudsVisible = clouds.group.visible;
    const skyPosition = sky.position.clone();
    const sizeBefore = renderer.getSize(new THREE.Vector2());
    try {
      renderer.setPixelRatio(1);
      if (wallpaper) {
        skyUniforms.uAspect.value = size / height;
        skyUniforms.uFraming.value.set(.5,.5);
        shared.uHole.value.set(0,0,0,0);
      } else if (height !== size) {
        skyUniforms.uFrame.value.set(.5, .5, size / 835, height / 835);
        skyUniforms.uCoverPage.value = 1;
        skyUniforms.uSeat.value = 0;
        shared.uHole.value.set(0, 0, 0, 0);
        foliage.forEach(obj => { obj.visible = true; });
        // A plume can randomly rise into the postcard headline.
        workshop.smoke.mesh.visible = false;
        farPlanets.forEach(p => { p.group.visible = false; });
      }
      renderer.setSize(size, height, false);
      post.setSize(size, height, 1);
      post.setTiltShift(false);
      clouds.group.visible = false;
      sky.position.copy(cam.position);
      scene.fog = null;
      drawShot(cam, 0, !wallpaper);
      const out = document.createElement("canvas");
      out.width = size;
      out.height = height;
      out.getContext("2d").drawImage(renderer.domElement, 0, 0, size, height);
      return out;
    } finally {
      skyUniforms.uFrame.value.copy(frame);
      skyUniforms.uAspect.value = aspect;
      skyUniforms.uFraming.value.copy(framing);
      skyUniforms.uCoverPage.value = page;
      skyUniforms.uSeat.value = seat;
      shared.uHole.value.copy(hole);
      visibility.forEach(([obj, visible]) => { obj.visible = visible; });
      scene.fog = fog;
      sky.position.copy(skyPosition);
      clouds.group.visible = cloudsVisible;
      post.setTiltShift(tiltShift);
      setSize(sizeBefore.x, sizeBefore.y);
    }
  }

  // See-through window around the traveler (screen-space). Main.js writes this each frame.
  function setSeeThrough(cx, cy, radius, viewDepth) {
    shared.uHole.value.set(cx, cy, radius, viewDepth);
  }

  return {
    renderer, scene, camera, sky, clouds: clouds.group, trees: trees.map(t => t.group), bushes, cottages, objects, farPlanets, blockers,
    setDusk(value,meteor) {
      skyUniforms.uShot.value.x = value;
      skyUniforms.uMeteor.value.copy(meteor);
    },
    frameSky: (x, y, sx, sy) => skyUniforms.uFrame.value.set(x, y, sx, sy),
    setCoverPage: value => { coverPage = value; },
    setTargets, snap, update, render, setSize, setQuality, snapshot, kickDust, celebrate, setDiaryReady, setNearCull,
    setFocus: post.setFocus, setSeeThrough, setChapter, setVillageHorizon, setBenchGaze, get benchGaze() { return benchGaze; }, get resolutionScale() { return 1; },
    get quality() { return qualityLevel; }
  };
}
