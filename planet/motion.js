import * as THREE from "three";

// Slerp the complete viewing frame. Blending direction and up independently can
// roll the horizon, or even invert it when a traveler turns around at a stop.
const frame = new THREE.Matrix4();
const origin = new THREE.Vector3();
const from = new THREE.Quaternion();
const to = new THREE.Quaternion();
export function turnCamera(cam, target, k) {
  from.setFromRotationMatrix(frame.lookAt(cam.dir, origin, cam.up));
  to.setFromRotationMatrix(frame.lookAt(target.dir, origin, target.up));
  from.slerp(to, k);
  cam.dir.set(0, 0, 1).applyQuaternion(from);
  cam.up.set(0, 1, 0).applyQuaternion(from);
}

// A single depth-tested draw call during a reaction, none between stops.
// All paths live in the landmark's tangent frame, even across the horizon.
const colors = {
  spring: 0xbaffff, workshop: 0xffcf75, bench: 0xffe5ad,
  lanterns: 0xffb04e, vine: 0xe1ffac, sign: 0xffdf8b
};
export function createMotes(scene, objects, reduced) {
  const count = 32;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const glints = new THREE.BufferAttribute(new Float32Array(count), 1);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("glint", glints);
  const uniforms = { tint: { value: new THREE.Color() }, pixels: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: `
      attribute float glint;
      uniform float pixels;
      varying float power;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        power = glint;
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp((.08 + glint * .14) * pixels / max(.3, -p.z), 2., 80.);
      }`,
    fragmentShader: `
      uniform vec3 tint;
      varying float power;
      void main() {
        vec2 p = abs(gl_PointCoord * 2. - 1.);
        float core = exp(-42. * dot(p, p));
        float star = exp(-6. * (p.x + p.y + 22. * p.x * p.y));
        float halo = exp(-4. * dot(p, p));
        gl_FragColor = vec4(tint * (core * 3. + star * 4. + halo * .45), power);
      }`
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);
  let start, id;
  function stop() {
    points.visible = false;
  }
  function emit(station, time) {
    if (reduced.matches) return;
    id = station;
    start = time;
    const root = objects[id].parts[0];
    points.position.copy(root.position);
    points.quaternion.copy(root.quaternion);
    uniforms.tint.value.set(colors[id]);
    points.visible = true;
  }
  function update(time, pixels) {
    if (!points.visible) return;
    const elapsed = time - start;
    if (elapsed >= 2 || reduced.matches) return stop();
    uniforms.pixels.value = pixels;
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996;
      const seed = (i * .4187) % 1;
      const t = THREE.MathUtils.clamp((elapsed - seed * .44) / (1.08 + .44 * (i % 3) / 2), 0, 1);
      const rise = 1 - (1 - t) ** 2;
      const arc = 4 * t * (1 - t);
      const side = i % 2 ? 1 : -1;
      const phase = a + t * 3;
      let x, y, z;
      switch (id) {
        case "spring": { // droplets fall back into the water
          const r = .15 + rise * (.48 + seed * .43);
          x = Math.cos(a) * r;
          y = .1 + arc * (.18 + seed * .5);
          z = Math.sin(a) * r;
          break;
        }
        case "workshop": // chaff carried past the sails
          x = -1.3 + t * 3.1;
          y = .75 + seed * .9 + .22 * Math.sin(phase);
          z = .45 + .45 * Math.cos(a);
          break;
        case "bench": // slow fireflies on either side of the seat
          x = side * (.42 + seed * 1.65) + Math.sin(phase) * .18;
          y = .12 + rise * (.5 + 1.55 * seed);
          z = .65 * Math.sin(a);
          break;
        case "lanterns": // light travels from each lamp to meet at the middle
          x = side * (.16 + .95 * (1 - rise)) + Math.sin(a) * .16;
          y = 1 + seed * .35 + arc * .47 + rise * .2;
          z = Math.cos(phase) * .29;
          break;
        case "vine": // follow the new growth up the trellis
          x = Math.cos(phase) * (.32 + .29 * seed);
          y = .15 + rise * (1 + seed);
          z = Math.sin(phase) * (.32 + .29 * seed);
          break;
        case "sign": // lift off with the last wide shot
          x = Math.cos(a) * (.16 + 1.65 * rise);
          y = .92 + t * (1 + seed * 2.3);
          z = Math.sin(a) * (.16 + 1.65 * rise);
          break;
      }
      positions.setXYZ(i, x, y, z);
      glints.setX(i, Math.sin(t * Math.PI) * (.72 + .28 * Math.cos(phase * 2)));
    }
    positions.needsUpdate = glints.needsUpdate = true;
  }
  return { emit, update, stop };
}
