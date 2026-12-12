import * as THREE from "three";
import { leaveSeat, sitTraveler } from "./seat.js";
import { surfaceRadius } from "./geo.js";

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

// Sample a point on a rigid limb before the scene matrices update. Use the
// local transforms directly so contact doesn't trigger a tree traversal.
const contact = new THREE.Vector3();
function groundGap({ body, group }, limb, x, y, z) {
  contact.set(x, y, z).multiply(limb.scale).applyQuaternion(limb.quaternion).add(limb.position)
    .multiply(body.scale).applyQuaternion(body.quaternion).add(body.position)
    .applyQuaternion(group.quaternion).add(group.position);
  return contact.length() - surfaceRadius(contact.normalize());
}

function bootGap(traveler, leg, angle) {
  // Move smoothly between heel and toe as the sole rolls through horizontal.
  const toe = smoothstep(angle, -.04, .04);
  return traveler.body.name === "body"
    ? groundGap(traveler, leg, Math.sign(leg.position.x) * .016, -.3745, -.053 + .178 * toe)
    : groundGap(traveler, leg, 0, -.395, -.04 + .12 * toe);
}

function plantOnGlobe(traveler, swing, gait, hop) {
  const { legs, arms, body } = traveler;
  // Leave a small margin for the facets of the rendered ground and preserve
  // the full jump. Just three surface samples per frame, regardless of mesh size.
  const support = Math.min(bootGap(traveler, legs[0], swing), bootGap(traveler, legs[1], -swing));
  const target = .145 * hop - .003;
  body.position.y += clamp(target - support, -.04, .04);

  // Raise or lower the entire shoulder so the fingers stay on the grip.
  // Restore the bind height first, including on the first frame off the bench.
  const arm = arms[1];
  const glb = body.name === "body";
  arm.position.y = glb ? .701 : .7 - traveler.drop;
  const tip = glb ? groundGap(traveler, arm, .118, -.699, .096)
    : groundGap(traveler, arm, .02, -.65, .044);
  const correction = (target - tip) / (body.scale.y * cos(body.rotation.x));
  // During the airborne part of a step let the stick swing clear.
  arm.position.y += clamp(correction, -.023 * (1 - gait), .025);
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
    if (!sitting) leaveSeat(traveler);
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
          // Raise a cupped hand, wait for the firefly and lower it again.
          const cup = smoothstep(t,.14,.97)*(1-smoothstep(t,2.12,3.08));
          targetReach = 1.32 * cup * idle;
          targetPitch += .08 * cup;
          break;
        case "vine":
          targetTilt -= .14 * notice;
          targetLean += .34 * slope + .09 * notice;
          break;
        case "sign": // glance from the page to the light
          targetPitch -= .47 * notice;
          const slip = Math.max(player.delivering ?? -1,0);
          targetReach = player.writing ? (.89 + .41*smoothstep(slip,0,.44))*(1-smoothstep(slip,.68,1.18)) : .33*notice;
          targetLean += .16*smoothstep(slip,.04,.48)*(1-smoothstep(slip,.73,1.18));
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
    if (!sitting) {
      legs[0].rotation.set(swing - lean, 0, 0);
      legs[1].rotation.set(-swing - lean, 0, 0);
      arms[0].rotation.set(-swing * .72 - reach - .28 * hop, 0, -.12 * reach);
      // The walking stick is part of the right hand mesh. Limit its arc so
      // the tip doesn't swing up behind the traveler or through the ground.
      // Move the tip slightly ahead of the boots as the shoulder drops.
      // The shorter stand-in has a straight staff with a longer reach.
      const bend = smoothstep(lean, .14, .37);
      const plant = body.name === "body" ? .12 * bend - .30 * swing
        : .205 + .05 * bend + .06 * gait - .18 * swing;
      arms[1].rotation.set(-lean - plant - .09 * hop, 0, .035 * gait);
      plantOnGlobe(traveler, swing, gait, hop);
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
    if (sitting) sitTraveler(traveler,object.parts[0],time,notice,still);
  };
}
