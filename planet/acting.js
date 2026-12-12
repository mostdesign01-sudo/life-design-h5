import * as THREE from "three";

const { smoothstep, clamp } = THREE.MathUtils;
const { sin, cos } = Math;

// Local Y of the feature being watched, in world units. The mill's top sail
// and the diary's page sit well above and below the centre of their meshes.
const gazeHeight = { spring: .09, workshop: 1.57, lanterns: .79, vine: .40, sign: .51 };

function blink(time) {
  // A quick close and slower open, with an occasional pair.
  const t = time % 12.7;
  for (const at of [2.2, 6.3, 6.61, 9.94]) {
    if (t > at && t < at + .17) {
      return smoothstep(t, at, at + .055) * (1 - smoothstep(t, at + .066, at + .17));
    }
  }
  return 0;
}

// Both the stand-in and GLB have rigid legs. Approximate each boot by its
// heel and toe. Roll over the planted foot while the other clears the ground.
function sole(hip, pitch) {
  return hip * cos(pitch) + (pitch > 0 ? .124 : -.052) * sin(pitch);
}

export function createActing(traveler, player, react, reduced) {
  const sight = new THREE.Vector3();
  const side = new THREE.Vector3();
  let previousId, arrived = 0;
  let pitch = 0, yaw = 0, tilt = 0, lean = 0, reach = 0;
  let pendulum = 0, velocity = 0;

  return function pose(dt, time, object) {
    const { body, legs, arms, head, pack, scarf, charm, eyes } = traveler;
    const { sitting, phase, dir, facing } = player;
    const id = object?.id;
    const still = reduced.matches;
    const stride = sitting ? 0 : Math.min(1, player.speed / 2.1);
    const idle = still ? 0 : 1 - stride;
    const wave = still ? 0 : sin(time * 1.44 + .24 * sin(.45 * time));
    const hopTime = (time - react.hop) / .46;
    const hop = !still && hopTime > 0 && hopTime < 1 ? 4 * hopTime * (1 - hopTime) : 0;
    const age = time - react.land;
    const settle = !still && age > 0 && age < .9 ? sin(age * 16) * Math.exp(-age * 6) * .15 : 0;
    const newShot = id !== previousId;
    if (newShot || player.standTarget) {
      previousId = id;
      arrived = time;
    }
    if (newShot) pendulum = velocity = 0;
    const t = time - arrived;
    // One small gesture, then stay with the view for as long as the reader needs.
    const notice = idle * smoothstep(t, .22, .92) * (1 - smoothstep(t, 1.14, 2.32));
    let targetPitch = 0, targetYaw = .25 * sin(.55 * time) * idle;
    let targetTilt = .035 * wave * idle, targetLean = .105 * stride, targetReach = 0;
    if (sitting) {
      targetPitch = -.15 - .08 * notice;
      targetYaw = -.14 * notice + wave * .048;
      targetTilt -= .085 * notice;
    } else if (gazeHeight[id] !== undefined && !player.standTarget) {
      // Aim in the tangent frame. On the little globe the horizon drops
      // appreciably even between the player and a nearby landmark.
      sight.copy(object.parts[0].position).addScaledVector(object.dir, gazeHeight[id])
        .sub(traveler.group.position).addScaledVector(dir, -.92).normalize();
      side.crossVectors(dir, facing);
      targetPitch = clamp(-Math.asin(clamp(sight.dot(dir), -1, 1)), -.25, .31);
      targetYaw = clamp(Math.atan2(sight.dot(side), sight.dot(facing)), -.46, .46);
      // The shot is upright at the landmark. At its edge the local ground
      // normal can lean back by 20 degrees. Align the shoulders toward the
      // landmark's up vector only once the traveler has turned to face it.
      const slope = clamp(Math.atan2(facing.dot(object.dir), dir.dot(object.dir)), 0, .36);
      switch (id) {
        case "spring": // bend toward the water
          targetLean += .29 * slope + .075 * notice;
          targetReach = .42 * notice;
          break;
        case "workshop": // follow a passing sail
          targetLean += slope + .026;
          targetYaw += .13 * notice * cos(t * 2.7);
          targetPitch += .06 - .075 * notice;
          break;
        case "lanterns": // look across the string, opening the free hand
          targetLean += .90 * slope + .026 * notice;
          targetYaw += .24 * notice * sin((t - 1.1) * 2.4);
          targetReach = .61 * notice;
          break;
        case "vine":
          targetTilt -= .14 * notice;
          targetLean += .34 * slope + .09 * notice;
          break;
        case "sign": // glance from the page to the light
          targetPitch -= .47 * notice;
          targetReach = .33 * notice;
          break;
      }
    }

    // Gaze leads the shoulders and the free arm follows. Reset the pose
    // immediately on seating and restoring a postcard after a replay.
    const snap = still || !dt || (sitting && newShot);
    const fast = snap ? 1 : 1 - Math.exp(-dt * 10);
    const slow = snap ? 1 : 1 - Math.exp(-dt * 6);
    pitch += (targetPitch - pitch) * fast;
    yaw += (targetYaw - yaw) * fast;
    tilt += (targetTilt - tilt) * slow;
    lean += (targetLean - lean) * slow;
    reach += (targetReach - reach) * slow;

    const hip = .38 - traveler.drop;
    const gait = Math.sqrt(stride) * (still ? .72 : 1);
    const swing = .60 * Math.asin(.93 * sin(phase)) * gait;
    const transfer = cos(phase);
    const lift = .053 * transfer * transfer * gait;
    const left = transfer < 0 ? lift : 0;
    const right = transfer > 0 ? lift : 0;
    const support = Math.max(sole(hip, swing) - left, sole(hip, -swing) - right);
    const sy = 1 + .009 * wave * idle - settle + (sitting ? 0 : .04 * hop);
    body.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
    body.rotation.set(lean, 0, still ? 0 : -.026 * transfer * stride);
    // Lean around the hips, not the shadow at the feet.
    body.position.z = -hip * sin(lean);
    body.position.y = sitting ? 0 : (support - hip * cos(lean)) * sy + hop * .145;
    legs[0].position.y = hip + left;
    legs[1].position.y = hip + right;
    if (sitting) {
      legs[0].rotation.x += notice * .14;
      legs[1].rotation.x -= notice * .11;
    } else {
      legs[0].rotation.set(swing - lean, 0, 0);
      legs[1].rotation.set(-swing - lean, 0, 0);
      arms[0].rotation.set(-swing * .72 - reach - .28 * hop, 0, -.12 * reach);
      // The walking stick is part of the right hand mesh. Limit its arc so
      // the tip doesn't swing up behind the traveler or through the ground.
      // Move the tip slightly ahead of the boots as the shoulder drops.
      const plant = .12 * smoothstep(lean, .14, .37);
      arms[1].rotation.set(-lean - plant + .30 * swing - .09 * hop, 0, .035 * gait);
    }
    head.rotation.set(pitch - .48 * lean - hop * .16 + wave * .017 * idle, yaw, tilt);
    const lid = still ? 1 : 1 - .94 * blink(time);
    eyes?.forEach(eye => { eye.scale.y = 1.25 * lid; });

    // Delayed load transfer on the straps, a damped pendulum for the little
    // lamp, and a lighter, faster response in the loose end of the scarf.
    const bounce = still ? 0 : stride * (.5 + .5 * cos(phase * 2 - 1.1));
    pack.position.y = .58 - traveler.drop + .018 * bounce - .025 * settle;
    pack.rotation.set(-.06 * stride - settle * .21, 0, still ? 0 : .036 * sin(phase - .72) * stride);
    if (snap) pendulum = velocity = 0;
    const force = still ? 0 : .32 * swing + .045 * wave + .22 * hop;
    velocity += ((force - pendulum) * 116 - velocity * 9) * dt;
    pendulum += velocity * dt;
    charm.rotation.z = pendulum;
    scarf.rotation.set(-.12 - .21 * bounce - .085 * wave,
      -.24 * stride + .035 * wave, .10 + .18 * pendulum + .058 * wave - .12 * hop);
  };
}
