// Served by render.py at /planet/main.js. Uses the game's models and the same lighting rig.
import * as THREE from "three";
import { createWorld, buildTraveler, surfaceRadius, POLE, SUN, R } from "./world.js";
import { dirAt } from "./geo.js";
import { TRAVELER_DROP } from "./props.js";
let seed = 146;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const canvas = document.querySelector("#scene"),
  world = createWorld(canvas);
const { scene, camera, objects, renderer } = world;
world.setQuality(1);
world.setSize(innerWidth, innerHeight);
const T = buildTraveler();
scene.add(T.group);
const waitUntil = performance.now() + 15000;
while (T.head.name !== "head" && performance.now() < waitUntil) await new Promise((r) => setTimeout(r, 45));
const V = THREE.Vector3,
  rad = THREE.MathUtils.degToRad;
const toward = (a, b) => b.clone().addScaledVector(a, -b.dot(a)).normalize();
const mix = (a, b, k) => a * (1 - k) + b * k;
const S = (a, b, x) => THREE.MathUtils.smootherstep(x, a, b);
const axis = (u, fwd, angle) => fwd.clone().applyAxisAngle(u, angle);
const stepOut = (dir, tangent, d) =>
  dir.clone().multiplyScalar(Math.cos(d)).addScaledVector(tangent, Math.sin(d)).normalize();
const lengths = [4, 4, 4, 4, 4, 2, 2, 6];
let shot, fps, last;
function setCamera(look, dir, up, view, y = 0.5, x = 0.5) {
  camera.fov = 34;
  camera.position.copy(look).addScaledVector(dir, view / (2 * Math.tan(rad(17))));
  camera.up.copy(up);
  camera.lookAt(look);
  camera.setViewOffset(
    innerWidth,
    innerHeight,
    innerWidth * (0.5 - x),
    innerHeight * (0.5 - y),
    innerWidth,
    innerHeight,
  );
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  world.setFocus(1 - y, true);
}
function walk(dir, face, t, phase = 0, s = 0) {
  T.group.position.copy(dir).multiplyScalar(surfaceRadius(dir) - 0.01);
  T.group.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(new V().crossVectors(dir, face), dir, face),
  );
  T.group.rotateX(-0.1 * s);
  const swing = Math.sin(phase) * 0.8 * s;
  T.legs.forEach((l, i) => l.rotation.set((i ? -1 : 1) * swing, 0, 0));
  T.arms.forEach((a, i) => a.rotation.set((i ? 1 : -1) * swing * 0.74, 0, 0));
  T.body.position.y = Math.abs(Math.sin(phase)) * 0.034 * s;
  T.body.scale.set(1, 1 + Math.sin(t * 2.4) * 0.016, 1);
  T.head.rotation.set(0.06 + 0.07 * Math.sin(t * 2), 0.19 * Math.sin(t * 1.75), 0.04 * Math.cos(t * 2));
  T.charm.rotation.z = swing * 0.5 + Math.sin(t * 1.7) * 0.09;
  T.scarf.rotation.z = 0.12 + 0.21 * swing + Math.sin(t * 1.9) * 0.08;
  T.scarf.rotation.x = -0.13 - 0.16 * s;
  T.eyes.forEach((e) => (e.scale.y = Math.sin(t * 2.8) > 0.988 ? 0.1 : 1));
}
function sit(t) {
  const bench = objects.bench.parts[0];
  bench.updateMatrixWorld(true);
  T.group.position.copy(bench.localToWorld(new V(0, -0.06 + (T.drop ?? TRAVELER_DROP), 0.07)));
  T.group.quaternion.copy(bench.quaternion);
  T.legs.forEach((l, i) =>
    l.rotation.set(-1.45 + 0.08 * Math.sin(t * 2.1 + i * 2), 0, (i ? 1 : -1) * 0.06),
  );
  T.arms.forEach((a, i) => a.rotation.set(-0.55, 0, (i ? 1 : -1) * 0.12));
  T.body.scale.set(1, 1 + 0.013 * Math.sin(t * 2), 1);
  T.body.position.y = 0;
  T.head.rotation.set(-0.12 + 0.06 * Math.cos(t * 1.6), 0.18 * Math.sin(t * 1.2), -0.07);
  T.scarf.rotation.z = 0.09 + 0.13 * Math.sin(t * 3);
}
const ids = [null, "spring", "workshop", "bench", "lanterns", "vine", "sign", null];
function pose(i, t) {
  const k = Math.max(0, Math.min(1, t / lengths[i])),
    u = 0.42 * k + 0.58 * S(0, 1, k);
  const id = ids[i],
    obj = objects[id];
  if (!id) {
    const d = dirAt(31, 65).applyAxisAngle(POLE, i === 0 ? mix(-0.32, 0.14, u) : mix(0.32, -0.18, u));
    const center = 0.536;
    const z = i === 0 ? mix(23, 19.4, u) - 9 * S(2.88, 4.3, t) : mix(17.5, 24.8, u);
    setCamera(new V(), d, dirAt(90, 210), z, center);
    world.frameSky(0.5, 1 - center, 0.96, 1.71);
    if (innerWidth > innerHeight) {
      setCamera(new V(), d, dirAt(90, 210), 13.65, 0.53, 0.737);
      world.frameSky(0.737, 0.47, 2.2, 1.24);
    }
    walk(POLE, toward(POLE, objects.spring.dir), t);
    return;
  }
  const n = obj.dir,
    front = obj.front || toward(n, POLE);
  const side = new V().crossVectors(n, front).normalize();
  let h = 0.53,
    az = 2.4,
    el = 32,
    view = 5.5,
    y = 0.535;
  let where = front,
    dist = obj.reach + 0.055,
    travel = 0;
  if (i === 1) {
    az = 2.21 + 0.47 * u;
    el = mix(40, 27, u);
    view = mix(5.35, 4.65, u);
    h = 0.4;
  }
  if (i === 2 || i === 4) {
    where = front.clone().multiplyScalar(0.45).add(side).normalize();
    dist += i === 2 ? 0.16 * (1 - S(-0.7, 1.85, t)) : 0;
    travel = i === 2 ? 0.16 * R * S(-0.7, 1.85, t) : 0;
    az = i === 2 ? mix(-0.93, -0.47, u) : mix(-0.55, -0.26, u);
    el = i === 2 ? mix(10, 22, u) : mix(21, 10, u);
    h = i === 2 ? 0.81 : 0.57;
    view = i === 2 ? mix(6.4, 5.65, u) : mix(6.6, 5.85, u);
  }
  if (i === 3) {
    az = mix(-0.66, -0.2, u);
    el = mix(11, 5, u);
    view = mix(4.8, 3.8, u);
    h = 0.73;
    y = 0.59;
  }
  if (i === 5) {
    az = 2.12 + 0.33 * u;
    el = 29;
    h = 0.5;
    view = mix(4.6, 4.15, u);
  }
  if (i === 6) {
    az = 2.44 + 0.34 * u;
    el = 19;
    h = 0.55;
    view = mix(4.15, 4.9, u);
  }
  const here = stepOut(n, where, dist);
  if (i === 3) sit(t);
  else walk(here, toward(here, n), t, (travel * Math.PI) / 0.6, i === 2 ? 0.73 * (1 - S(0.83, 1.9, t)) : 0);
  const look = n.clone().multiplyScalar(R + h);
  if (i !== 3)
    look.lerp(
      here.clone().multiplyScalar(R + 0.49),
      i === 1 ? 0.34 : i === 4 ? 0.43 : i === 2 ? 0.43 : 0.37,
    );
  const away = axis(n, i === 3 ? toward(n, SUN).negate() : front, az);
  const eye = stepOut(n, away, rad(90 - el));
  setCamera(look, eye, n, view, y);
}
function animate(i, t, dt) {
  const id = ids[i],
    obj = objects[id],
    time = t + 11 + i * 7;
  const values = {
    health: 0.8,
    work: 0.7,
    play: 0.72,
    love: 0.8,
    problem: 1,
    designable: 0.63,
    gravity: 0.37,
  };
  if (i === 1) values.health = mix(0.22, 0.8, S(0.32, 2.63, t));
  if (i === 2) values.work = mix(0.2, 0.7, S(0.36, 2.8, t));
  if (i === 3) values.play = mix(0.38, 0.92, S(0.38, 2.92, t));
  if (i === 4) {
    values.love = mix(0.0, 0.8, Math.min(1, Math.max(0, (t - 0.04) / 3)));
    values.play = 0.97;
  }
  if (i === 5) values.problem = S(0.03, 0.64, t);
  if (i === 7 || i === 6) values.play = 0.92;
  world.setTargets(values);
  world.snap();
  world.setDiaryReady(i >= 6, i === 7);
  world.setCoverPage(obj ? 0 : 1);
  world.setBenchGaze(i === 3 ? 1 : 0);
  world.setVillageHorizon(i === 2, dt);
  world.update(dt, time);
  world.farPlanets.forEach((p) => (p.group.visible = false));
  world.clouds.visible = false;
  for (const [key, o] of Object.entries(objects)) o.parts[0].visible = !obj || key === id;
  if (!obj) {
    for (const tree of [...world.trees, ...world.bushes]) tree.visible = true;
  }
  if (obj) {
    for (const tree of [...world.trees, ...world.bushes])
      tree.visible = tree.position.angleTo(obj.dir) > 0.91;
  }
  pose(i, t);
  return time;
}
window.film = {
  setup(i, f) {
    shot = i;
    fps = f;
    seed = 120 + i;
    for (let n = -76; n < 0; n++) animate(i, n / 30, 1 / 30);
    last = -1;
  },
  draw(n) {
    let time;
    for (let z = last + 1; z <= n; z++) time = animate(shot, z / fps, 1 / fps);
    last = n;
    world.render(camera, time);
    return canvas.toDataURL("image/jpeg", 0.985);
  },
};
