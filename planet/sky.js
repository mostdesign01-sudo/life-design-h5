import * as THREE from "three";
import { FullScreenQuad } from "../vendor/three-addons/postprocessing/Pass.js";
import { R, SUN, POLE, NOISE_GLSL, randomDir } from "./geo.js";
import { cloudTexture } from "./look.js";

// Clouds are painted once into a panorama (R: cloud field, G: how much of it faces the sun,
// B: where clouds are allowed, thick near the horizon and thin overhead). The sky reads it every
// frame with a moving threshold, so the same field can be a few fair-weather puffs or a full overcast.
function bakeClouds(renderer) {
  const target = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false });
  target.texture.wrapS = THREE.RepeatWrapping;
  target.texture.wrapT = THREE.ClampToEdgeWrapping;
  target.texture.minFilter = THREE.LinearFilter;
  target.texture.magFilter = THREE.LinearFilter;
  target.texture.generateMipmaps = false;
  const material = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN.clone() } },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uSun;
      varying vec2 vUv;
      ${NOISE_GLSL}
      float field(vec3 d) {
        // Stretched sideways so the shapes come out as banks and streaks rather than round blobs.
        vec3 p = vec3(d.x, d.y * 2.6, d.z) * 2.3 + vec3(3.1, 1.7, 5.3);
        float f = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          f += a * vnoise(p);
          p = p * 2.03 + vec3(1.7, 9.2, 4.1);
          a *= 0.5;
        }
        return f;
      }
      void main() {
        float lon = (vUv.x - 0.5) * 6.2831853;
        float lat = (vUv.y - 0.5) * 3.1415927;
        vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
        float f = field(d);
        vec3 toSun = normalize(uSun - d * dot(uSun, d) + vec3(0.0, 0.35, 0.0));
        float lit = clamp(0.5 + (f - field(normalize(d + toSun * 0.05))) * 7.0, 0.0, 1.0);
        float band = smoothstep(-0.2, 0.0, d.y) * (1.0 - 0.75 * smoothstep(0.3, 0.85, d.y));
        gl_FragColor = vec4(f, lit, band, 1.0);
      }
    `
  });
  const quad = new FullScreenQuad(material);
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  quad.render(renderer);
  renderer.setRenderTarget(previous);
  material.dispose();
  return target.texture;
}

const hex = value => new THREE.Color(value);

// Three moods, picked by the play score: overcast when there is no time for joy, a fair day in the
// middle, and a full evening glow at the top.
const MOODS = {
  dull: {
    top: hex("#8e96a8"), mid: hex("#b9bec9"), horizon: hex("#c9ccd4"), bottom: hex("#d6d5d8"),
    cloudLit: hex("#e2e3e8"), cloudShade: hex("#8f95a6"), glow: hex("#e6e2dc"), sun: hex("#f3efe6"),
    cover: 0.38, glowAmount: 0.2, sunAmount: 0.0, sunPower: 1.0,
    light: hex("#e9edf5"), lightPower: 1.15, skyLight: hex("#dfe6f2"), groundLight: hex("#8e9a84"), ambient: 1.25
  },
  day: {
    top: hex("#6481a8"), mid: hex("#a2b4cb"), horizon: hex("#f3d6b5"), bottom: hex("#eed8c5"),
    cloudLit: hex("#f8f2e8"), cloudShade: hex("#bbc2d1"), glow: hex("#ffe1a8"), sun: hex("#fff3d6"),
    cover: 0.58, glowAmount: 0.55, sunAmount: 1.0, sunPower: 2.4,
    // The shadow side is lit by this ambient alone, so its colour is the colour of every shadow:
    // a soft violet-blue against the warm sun, as in a painted storybook.
    light: hex("#ffdca8"), lightPower: 2.2, skyLight: hex("#b9b6f0"), groundLight: hex("#7888b0"), ambient: 0.92
  },
  dusk: {
    top: hex("#8782a5"), mid: hex("#e2a899"), horizon: hex("#efac82"), bottom: hex("#eac2a9"),
    cloudLit: hex("#efb38d"), cloudShade: hex("#967989"), glow: hex("#ff8438"), sun: hex("#ffb060"),
    cover: 0.55, glowAmount: 0.85, sunAmount: 1.0, sunPower: 2.8,
    light: hex("#ffb878"), lightPower: 2.45, skyLight: hex("#d2a8e4"), groundLight: hex("#866c9a"), ambient: 0.88
  }
};

export function buildSky(renderer) {
  const uniforms = {
    uTop: { value: MOODS.day.top.clone() },
    // The sky still works without the painted panorama or before its first decode.
    uPaint: { value: null },
    uPaintMix: { value: 0 },
    uShot: { value: new THREE.Vector4(-1, 0, 0, 0) },
    uMeteor: { value: new THREE.Vector3(.6,.9,-1) },
    uFraming: { value: new THREE.Vector2(.5,.5) },
    uSkyUp: { value: new THREE.Vector3(0, 1, 0) },
    uMid: { value: MOODS.day.mid.clone() },
    uHorizon: { value: MOODS.day.horizon.clone() },
    uBottom: { value: MOODS.day.bottom.clone() },
    uSunDir: { value: SUN.clone() },
    // The disc stays at the real sun elevation so the bench stop keeps its sunset; the intro
    // camera looks down too steeply to fit a disc in frame, but the warm glow around the sun
    // direction (uGlow) does reach into the intro's sky band from the flipped yaw.
    uSunColor: { value: MOODS.day.sun.clone() },
    uSunPower: { value: 3 },
    uSunAmount: { value: 1 },
    // Cosine of the sun disc's angular radius, and how soft its edge is.
    uSunSize: { value: 0.9991 },
    uSunSoft: { value: 0.0003 },
    uGlowColor: { value: MOODS.day.glow.clone() },
    uGlow: { value: 0.7 },
    uCloudMap: { value: bakeClouds(renderer) },
    uCloudLit: { value: MOODS.day.cloudLit.clone() },
    uCloudShade: { value: MOODS.day.cloudShade.clone() },
    uCover: { value: 0.53 },
    uCloudShift: { value: 0 },
    uVivid: { value: 1 },
    uCoverPage: { value: 0 },
    uSeat: { value: 0 },
    uAspect: { value: 1 },
    uFrame: { value: new THREE.Vector4(0.5, 0.5, 1, 1) }
  };
  const painting = new THREE.TextureLoader().load(
    new URL("../assets/sky/afterglow.webp", import.meta.url).href,
    () => { uniforms.uPaintMix.value = 1; },
    undefined,
    () => { uniforms.uPaintMix.value = 0; }
  );
  painting.wrapS = THREE.MirroredRepeatWrapping;
  painting.colorSpace = THREE.SRGBColorSpace;
  uniforms.uPaint.value = painting;
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      varying vec4 vClip;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClip = gl_Position;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uSkyUp, uTop, uMid, uHorizon, uBottom, uSunDir, uSunColor, uGlowColor, uCloudLit, uCloudShade;
      uniform float uSunPower, uSunAmount, uSunSize, uSunSoft, uGlow, uCover, uCloudShift, uVivid, uCoverPage;
      uniform sampler2D uCloudMap;
      uniform vec4 uFrame, uShot;
      uniform vec2 uFraming;
      uniform vec3 uMeteor;
      uniform sampler2D uPaint;
      uniform float uPaintMix;
      uniform float uSeat, uAspect;

      // A sky chart centered on the actual globe, independent of phone aspect ratio.
      float stars(vec2 p) {
        vec2 cell = floor(p);
        vec3 r = fract(cell.xyx * vec3(.1031, .1030, .0973));
        r += dot(r, r.yzx + 33.33);
        vec3 seed = fract((r.xxy + r.yzz) * r.zyx);
        float dist = length(fract(p) - .15 - .70 * seed.xy);
        return (1.0 - smoothstep(.0, .035 + .048 * seed.z, dist)) * pow(seed.z, 5.0);
      }
      vec3 evening(vec2 uv) {
        vec2 p = (uv - uFrame.xy) * uFrame.zw;
        float h = p.y + .07 * p.x;
        vec3 night = vec3(.044, .060, .090);
        vec3 blue = mix(vec3(.050, .075, .12), vec3(.118, .19, .25), 1.0 - smoothstep(.2, .7, h));
        vec3 air = mix(blue, vec3(.55, .34, .32), 1.0 - smoothstep(.03, .39, h));
        air = mix(air, vec3(.98, .56, .29), 1.0 - smoothstep(.0, .20, abs(h)));
        vec3 bank = texture2D(uCloudMap, vec2(.35 + p.x * .28 + uCloudShift, .56 + h * .62)).rgb;
        float mist = smoothstep(.40, .66, bank.r) * (1.0 - smoothstep(.10, .50, abs(h)));
        air = mix(air, mix(vec3(.18,.17,.29), vec3(.96,.73,.51), bank.g), mist * .82);
        float edge = length(vec2(p.x, min(h, 0.) * .91));
        float windowLight = (1.0 - smoothstep(.09, .56, -h)) * (1.0 - smoothstep(.39, .745, edge));
        air = mix(vec3(dot(air, vec3(.24,.6,.16))) * vec3(.78,.89,1.), air, uVivid);
        air = mix(air, air * vec3(1.23,.82,.75), smoothstep(.55,.85,uGlow));
        vec3 col = mix(night, air, windowLight);
        col += vec3(1.,.85,.59) * (stars(p*16.)*.55 + stars(p*33.+8.)*.23) * smoothstep(.08,.53,h);
        return col;
      }
      // Project the far paint around the actual lens. Its vanishing point follows
      // film offsets; the nearer clouds and wind use separate, faster clocks.
      vec3 paintSky(vec2 view, vec3 ray, vec3 fallback) {
        float night = uShot.z;
        float clock = max(uShot.x,0.);
        float watch = step(0.,uShot.x);
        float blue = smoothstep(.57,.99,clock);
        float playSun = smoothstep(.05,.85,uSunAmount);
        float warm = max(.04, smoothstep(.53,.86,uGlow));
        float low = uFraming.y;
        float spare = max(.24, 1.-low);
        float rise = (view.y-low)/spare;
        float dx = (view.x-uFraming.x)*uAspect;
        float band = .13 + .76 * rise + uShot.y * .09;
        float lane = mix(.41 + .19*ray.x + .17*ray.z, .58, uSeat);
        float pan = lane + dx * min(.89,.32/spare) + .013 * sin(uCloudShift * 68.);
        vec2 sampleAt = vec2(pan, clamp(band + .019*dx, .003, .997));
        vec3 p = texture2D(uPaint, sampleAt).rgb;
        vec3 cloud = texture2D(uCloudMap, vec2(.66*pan+uCloudShift, .21+rise*.25)).rgb;
        float farLight = smoothstep(.43,.62,cloud.r) * smoothstep(.32,.66, rise);
        p = p * vec3(1.,1.,.92) + vec3(.036,.032,.043) + farLight*vec3(.047,.034,.042);
        float l = dot(p, vec3(.2126,.7152,.0722));
        vec3 oc = vec3(.18,.225,.32) + l*vec3(.57,.57,.55) + cloud.r*.08;
        vec3 day = mix(p, vec3(.225,.455,.74) + vec3(.61,.46,.24)*l, .43);
        vec3 dusk = mix(p, vec3(.255,.11,.25) + p*vec3(1.,.82,.54), .35);
        p = mix(day, dusk, warm);
        p = mix(oc, p, smoothstep(.26,.98,uVivid));
        p = mix(p, day*vec3(.62,1.04,1.19), uShot.y*.56);
        vec3 late = vec3(.019,.029,.085) + pow(max(p,vec3(.0)),vec3(1.18))*vec3(.39,.27,.54);
        late = mix(late,vec3(.012,.02,.047)+p*vec3(.043,.109,.25),blue);
        p = mix(p, late, night);
        p += vec3(.16,.06,.02)*smoothstep(.1,.4,clock)*(1.-smoothstep(.44,.86,clock))*exp(-8.*abs(.32-rise));
        p += vec3(1.,.8,.52)*stars(vec2(pan,band*.52)*63.)*night*.82;
        // The bench has its own solar disc and a glancing orange halo.
        float sunY = mix(.30, .48-.56*clock,watch);
        vec2 sunOffset = vec2(dx+min(.219,.218*uAspect),view.y-(low + spare*sunY));
        float radius = length(sunOffset);
        float size = min(.052, min(.098*uAspect,spare*.113));
        playSun *= 1.-smoothstep(.42,.66,clock);
        float flare = exp(-radius/max(.035,size*1.85));
        p += vec3(.98,.36,.032)*flare*playSun*uSeat;
        p += vec3(.25,.085,.01)*exp(-max(0., radius-size)*44.)*playSun*uSeat;
        p += vec3(.31,.085,.0)*exp(-abs(sunOffset.y)*140.-abs(sunOffset.x)*8.)*playSun*uSeat;
        p = mix(p,vec3(1.,.984,.68),playSun*uSeat*(1.-smoothstep(.96*size,size,radius)));
        // Distant cloud line below the curvature falls into mist.
        p = mix(p, mix(vec3(.475,.43,.553),vec3(.08,.082,.18),night),
                .86*(1.-smoothstep(-.5,.02,rise)));
        if (watch > .5) {
          // Stars emerge at their own thresholds. Travel is in angular units.
          vec2 q = vec2(dx,view.y);
          float air = smoothstep(.38,.77,view.y);
          float mist = texture2D(uCloudMap,q*vec2(.54,.33)+vec2(.3,.18)).r;
          float river = exp(-abs(q.x-.48*q.y+.35+mist*.20)*7.);
          float lights = stars(q*24.+3.)*1.8 + stars(q*63.)*.87;
          p += (lights*vec3(1.,.86,.61) + vec3(.085,.10,.19)*river*mist*mist)
              * smoothstep(.48,.96,clock) * air;
          vec2 moon = vec2(dx-min(.19,.245*uAspect),view.y-.721);
          float mr = min(.031,uAspect*.067);
          float arc = (1.-smoothstep(mr-.001,mr,length(moon)))
                      * smoothstep(mr*.95,mr,length(moon+vec2(.44,-.26)*mr));
          p += vec3(.98,.88,.55)*(arc+.19*exp(-length(moon)*22.))*blue;
          if (uMeteor.z >= 0. && uMeteor.z < 1.) {
            float t = uMeteor.z;
            vec2 dir = normalize(vec2(-1.,-.48));
            vec2 point = (view - uMeteor.xy)*vec2(uAspect,1.);
            float len = min(.57,.80*uAspect);
            vec2 delta = point-dir*len*t;
            float along = dot(delta,-dir);
            float crossDist = abs(dot(delta, vec2(dir.y,-dir.x)));
            float trail = step(0.,along)*exp(-along*20.-crossDist*664.);
            float glow = exp(-length(delta)*142.);
            p += vec3(1.,.81,.43)*(trail*1.65+glow*2.1+exp(-crossDist*165.-abs(along)*18.)*.28)
                 *smoothstep(.0,.14,t)*(1.-smoothstep(.55,1.,t));
          }
        }
        return mix(fallback,p, mix(.94,.995,blue));
      }
      vec3 coverSky(vec2 uv, vec3 fallback) {
        vec2 p = (uv-uFrame.xy)*uFrame.zw;
        float y = p.y+.062*p.x;
        vec3 cloud = texture2D(uPaint, vec2(.5+p.x*.70+uCloudShift*.57,clamp(.352+y*.86,.003,.998))).rgb;
        vec3 velvet = vec3(.027,.041,.079);
        vec3 panel = mix(velvet, vec3(.041,.059,.125), smoothstep(-.58,.35,y));
        float fading = smoothstep(-.434,-.195,y)*(1.-smoothstep(.29,.72,y));
        float border = 1.-smoothstep(.57,.945,abs(p.x));
        vec3 horizon = vec3(.029,.04,.077) + cloud * vec3(.99,.88,.79);
        panel = mix(panel,horizon,fading*border);
        float dust = stars(p*20.) + stars(p*46.+5.)*.38;
        panel += vec3(1.,.78,.52)*dust*.59*smoothstep(.01,.45,y);
        return mix(fallback,panel,.93);
      }
      varying vec3 vDir;
      varying vec4 vClip;
      void main() {
        vec3 d = normalize(vDir);
        float h = dot(d, uSkyUp);
        // Shift the gradient far enough down that the thin band of sky the cameras see shows
        // horizon warmth near the limb and real blue above it, instead of the pale bottom haze.
        float hz = h + 0.42;
        vec3 col = mix(uHorizon, uMid, smoothstep(-0.06, 0.20, hz));
        col = mix(col, uTop, smoothstep(0.20, 0.58, hz));
        col = mix(col, uBottom, 1.0 - smoothstep(-0.30, -0.06, hz));
        float s = max(dot(d, uSunDir), 0.0);
        // Warm air around the sun. Blended toward a colour rather than added, so facing the sun
        // gives a deeper sky instead of a white one.
        col = mix(col, uGlowColor, pow(s, 4.0) * 0.8 * uGlow);

        vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5 + uCloudShift, asin(clamp(h, -1.0, 1.0)) / 3.1415927 + 0.5);
        vec3 c = texture2D(uCloudMap, uv).rgb;
        float dens = smoothstep(uCover, uCover + 0.13, c.r) * c.b;
        float thin = dens * (1.0 - dens) * 4.0;
        vec3 cloud = mix(uCloudShade, uCloudLit, c.g);
        // Clouds near the sun take its colour, and their thin edges light up.
        cloud = mix(cloud, uGlowColor * 1.08, pow(s, 2.5) * 0.65 * uGlow);
        cloud += uSunColor * thin * pow(s, 8.0) * 0.35 * uSunAmount;
        col = mix(col, cloud, dens * 0.82);

        float disc = smoothstep(uSunSize - uSunSoft, uSunSize + uSunSoft, s) * (1.0 - dens * 0.85);
        col += uSunColor * pow(s, 220.0) * 0.5 * uSunAmount * (1.0 - dens * 0.6);
        col = mix(col, uSunColor * uSunPower, disc * uSunAmount);

        float g = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(g) * vec3(0.9, 0.92, 0.98), col, 0.35 + 0.65 * uVivid);
        // The local horizon can fall below the sky dome's cloud belt on the far slope.
        // Fade in a high, wind-streaked layer there instead of a solid patch of ground haze.
        vec2 screen = vClip.xy / vClip.w;
        if (h < -.22 && uCoverPage < .999 && uSeat < .999) {
          vec2 bank = texture2D(uCloudMap, screen * vec2(.17,.31) + vec2(.45+uCloudShift,.35)).rg;
          vec3 layer = mix(uHorizon, uTop, smoothstep(.06,1.05,screen.y));
          layer = mix(layer, mix(uCloudShade,uCloudLit,bank.g), .72 * smoothstep(.42,.64,bank.r));
          col = mix(col, layer, .92 * (1. - smoothstep(-.56,-.22,h)));
        }
        // The seated view faces the setting sun. Keep its disc just above the local horizon.
        if (uSeat > .001) {
          vec2 delta = screen - vec2(-.42, .51);
          float r = length(delta * vec2(max(uAspect, 1.), max(1./uAspect, 1.)));
          vec3 gold = vec3(1.,.58,.23);
          float bands = texture2D(uCloudMap, screen * vec2(.16,.38) + vec2(.42+uCloudShift,.36)).r;
          float lit = smoothstep(.32, .62, bands);
          vec3 sunset = mix(uMid, uTop, smoothstep(.33,.99,screen.y));
          sunset = mix(sunset, uGlowColor, .62 * (1.0 - smoothstep(.18,.72,screen.y)));
          sunset = mix(sunset, mix(uCloudShade, uCloudLit, lit), .46 * lit);
          sunset += gold * .48 * exp(-r * 4.) * uSunAmount;
          sunset = mix(sunset, vec3(1.,.96,.67), (1.0 - smoothstep(.108,.115,r)) * uSunAmount);
          col = mix(col, sunset, uSeat);
        }
        vec2 view = .5 + .5 * screen;
        if (uPaintMix > .001 && uCoverPage < .999) col = mix(col, paintSky(view,d,col), uPaintMix);
        if (uCoverPage > .001) {
          vec3 cover = evening(view);
          if (uPaintMix > .001) cover = mix(cover, coverSky(view,cover), uPaintMix);
          col = mix(col, cover, uCoverPage);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), material);
  sky.renderOrder = -1;
  sky.frustumCulled = false;

  const mixed = {
    light: new THREE.Color(), skyLight: new THREE.Color(), groundLight: new THREE.Color(),
    lightPower: 1, ambient: 1, vivid: 1, glow: 0
  };
  const tmp = new THREE.Color();

  // Blend the three moods for a play score in 0..1 and write the result into the sky's uniforms.
  // Returns the matching light colours so the ground is always lit by the sky above it.
  function setMood(play, time) {
    const vivid = THREE.MathUtils.smoothstep(play, 0.1, 0.55);
    const glow = THREE.MathUtils.smoothstep(play, 0.68, 1);
    const blend = key => tmp.copy(MOODS.dull[key]).lerp(MOODS.day[key], vivid).lerp(MOODS.dusk[key], glow);
    const blendNumber = key => THREE.MathUtils.lerp(THREE.MathUtils.lerp(MOODS.dull[key], MOODS.day[key], vivid), MOODS.dusk[key], glow);
    uniforms.uTop.value.copy(blend("top"));
    uniforms.uMid.value.copy(blend("mid"));
    uniforms.uHorizon.value.copy(blend("horizon"));
    uniforms.uBottom.value.copy(blend("bottom"));
    uniforms.uCloudLit.value.copy(blend("cloudLit"));
    uniforms.uCloudShade.value.copy(blend("cloudShade"));
    uniforms.uGlowColor.value.copy(blend("glow"));
    uniforms.uSunColor.value.copy(blend("sun"));
    uniforms.uCover.value = blendNumber("cover");
    uniforms.uGlow.value = blendNumber("glowAmount");
    uniforms.uSunAmount.value = blendNumber("sunAmount");
    uniforms.uSunPower.value = blendNumber("sunPower");
    uniforms.uVivid.value = 0.25 + 0.75 * vivid;
    uniforms.uCloudShift.value = time * 0.0004;
    mixed.light.copy(blend("light"));
    mixed.skyLight.copy(blend("skyLight"));
    mixed.groundLight.copy(blend("groundLight"));
    mixed.lightPower = blendNumber("lightPower");
    mixed.ambient = blendNumber("ambient");
    mixed.vivid = vivid;
    mixed.glow = glow;
    return mixed;
  }

  return { sky, uniforms, setMood };
}

// A sea of painted puffs far below the planet: it floats above the weather.
export function buildCloudSea(rand) {
  const group = new THREE.Group();
  const materials = [3, 17, 29, 41].map(seed => new THREE.SpriteMaterial({
    map: cloudTexture(seed), transparent: true, depthWrite: false, fog: false, color: 0xffffff
  }));
  for (let i = 0; i < 44; i += 1) {
    const angle = rand() * Math.PI * 2;
    const radius = 7 + Math.pow(rand(), 0.6) * 80;
    const s = 9 + rand() * 13 + radius * 0.09;
    const sprite = new THREE.Sprite(materials[i % materials.length]);
    sprite.position.set(Math.cos(angle) * radius, -R - 3.4 - rand() * 3 - radius * 0.045, Math.sin(angle) * radius);
    sprite.scale.set(s, s * 0.62, 1);
    group.add(sprite);
  }
  return { group, materials };
}

// Drifting glow motes (fireflies) or fluff, with a per-point phase for twinkle.
export function buildMotes(rand, { count, color, size, minLift, maxLift, speed, opacity }) {
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    let d = randomDir(rand);
    if (d.dot(POLE) < 0.1) d = d.add(POLE).normalize();
    const r = R + minLift + rand() * (maxLift - minLift);
    positions.set([d.x * r, d.y * r, d.z * r], i * 3);
    phases[i] = rand() * Math.PI * 2;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uSize: { value: size },
      uSpeed: { value: speed },
      uOpacity: { value: opacity },
      uPixelRatio: { value: 1 }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uSize, uSpeed, uPixelRatio;
      attribute float aPhase;
      varying float vA;
      void main() {
        float t = uTime * uSpeed;
        vec3 p = position + vec3(sin(t * 0.7 + aPhase), cos(t * 0.9 + aPhase * 1.3), sin(t * 0.8 + aPhase * 0.7)) * 0.25;
        vA = 0.55 + 0.45 * sin(uTime * 2.2 + aPhase * 6.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * uPixelRatio / -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}
