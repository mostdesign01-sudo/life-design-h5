import * as THREE from "three";
import { createWorld, buildTraveler, surfaceRadius, POLE, SUN, R } from "./world.js";
import { dirAt, shared } from "./geo.js";
import {
  loadLifeState, saveLifeState, loadPlanetState, savePlanetState,
  markCompleted, classifyProblem, coreProblemSignature, requestCoreProblemCoach, getSavedCoreProblemCoach, storeCoreProblemCoach, dashboardItems, hasRiskSignal, SUPPORT_TEXT
} from "./state.js";
import { createSound } from "./sound.js";
import { turnCamera, createMotes } from "./motion.js";
import { createTwilight } from "./twilight.js";
import { createLetter, postSpot } from "./letter.js";
import { editions, preparePrint } from "./postcard.js";
import { createActing } from "./acting.js";

const SCORE_SCENES = {
  spring: {
    key: "health",
    kicker: "泉水 · 健康",
    title: "这周，身体还好吗？",
    story: "想想这几晚的睡眠，和早晨醒来时的精神。",
    observation: ["泉水有些浑了", "水面泛起涟漪", "泉水清得见底"],
    reactions: [
      "今晚，能不能给自己留半小时，早点躺下休息？",
      "最近做了哪件小事，让身体舒服了一点？",
      "最近哪个小习惯让你精神很好？\n明天也给它留点时间吧。"
    ]
  },
  workshop: {
    key: "work",
    kicker: "工坊 · 工作",
    title: "工作让你有成就感吗？",
    story: "忙完一天，有哪一刻觉得自己的付出很值得？",
    observation: ["风叶转得有点急", "风叶正迎风转动", "风叶慢了下来"],
    reactions: [
      "如果今天能少扛一件事，你想放下哪一件？",
      "忙完这一周，哪个瞬间值得再来一次？",
      "想起一件做得很漂亮的事了吗？\n给当时的自己留句夸奖吧。"
    ]
  },
  bench: {
    key: "play",
    kicker: "晚霞长椅 · 娱乐",
    title: "最近，玩得开心吗？",
    story: "上次只因为喜欢就去做一件事，是什么时候？",
    observation: ["云层遮住了太阳", "阳光透过了云层", "晚霞铺满了天空"],
    reactions: [
      "有没有一件一直想做的趣事，被你留给了「下次」？",
      "下次再有一小段空闲，你想怎么过？",
      "把这份快乐记下来吧。\n下次忙起来，也给它留个位置。"
    ]
  },
  lanterns: {
    key: "love",
    kicker: "双生灯 · 爱",
    title: "最近，感觉被爱着吗？",
    story: "想起一个人，最近有没有彼此惦记的时刻？",
    reactions: [
      "此刻，你最希望谁能坐在身旁，听你说说话？",
      "最近一次看着手机笑起来，是读到了谁的消息？",
      "想想最近那次被人理解的瞬间。\n对方说了什么，或是做了什么？"
    ]
  }
};

const QUESTS = [
  { id: "spring", name: "泉水", sub: "健康" },
  { id: "workshop", name: "工坊", sub: "工作" },
  { id: "bench", name: "晚霞长椅", sub: "娱乐" },
  { id: "lanterns", name: "双生灯", sub: "爱" },
  { id: "vine", name: "缠绕藤", sub: "核心困扰" },
  { id: "sign", name: "星球日记", sub: "明信片" }
];

const SCORE_IDS = ["spring", "workshop", "bench", "lanterns"];
const FULL_URL = "./index.html";
// Shown on the postcard so a viewer can find the planet; the path without protocol reads cleaner.
const SHARE_HOST = location.protocol === "https:" && location.hostname === "mostdesign01-sudo.github.io"
  ? `${location.host}${location.pathname}`
  : null;

const els = {
  canvas: document.getElementById("scene"),
  labels: document.getElementById("labels"),
  questCard: document.getElementById("questCard"),
  questHead: document.getElementById("questHead"),
  questList: document.getElementById("questList"),
  questTitle: document.getElementById("questTitle"),
  questCount: document.getElementById("questCount"),
  questProgress: document.getElementById("questProgress"),
  routeDock: document.getElementById("routeDock"),
  routeNext: document.getElementById("routeNext"),
  routeStatus: document.getElementById("routeStatus"),
  freeExplore: document.getElementById("freeExploreBtn"),
  overviewBtn: document.getElementById("overviewBtn"),
  soundBtn: document.getElementById("soundBtn"),
  hint: document.getElementById("hint"),
  interactBtn: document.getElementById("interactBtn"),
  joystick: document.getElementById("joystick"),
  joystickKnob: document.getElementById("joystickKnob"),
  sheet: document.getElementById("sheet"),
  sheetBody: document.getElementById("sheetBody"),
  sheetBackdrop: document.getElementById("sheetBackdrop"),
  intro: document.getElementById("intro"),
  startBtn: document.getElementById("startBtn"),
  loading: document.getElementById("loading"),
  toast: document.getElementById("toast")
};

let life = loadLifeState();
const planet = loadPlanetState();

let world;
try {
  world = createWorld(els.canvas);
} catch (error) {
  console.error(error);
  els.loading.innerHTML = '<p>这颗星球在你的设备上没能点亮。</p><p><a href="./index.html" style="color:#fff">先去完整问卷</a></p>';
  throw error;
}
const { scene, camera, objects, farPlanets } = world;
const traveler = buildTraveler();
scene.add(traveler.group);
const letter = createLetter(scene,traveler,objects);
els.canvas.addEventListener("webglcontextlost", event => {
  event.preventDefault();
  els.loading.classList.remove("is-hidden");
  els.loading.innerHTML = '<p>画面中断了。</p><button class="btn btn-primary" type="button" id="reloadPlanet">点一下重新点亮</button>';
  document.getElementById("reloadPlanet")?.addEventListener("click", () => location.reload());
});
const sound = createSound();
// Start fetching the display face early; the postcard canvas draws with it.
document.fonts?.load('600 32px "Planet Serif"');
// Traveler reactions, as the clock time each one started.
const react = { hop: -10, land: -10, glance: 0 };
let clockNow = 0;

const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();

function tangentToward(from, to, out = new THREE.Vector3()) {
  out.copy(to).sub(tmpV.copy(from).multiplyScalar(to.dot(from)));
  return out.lengthSq() < 1e-8 ? out.set(0, 0, 0) : out.normalize();
}

function reproject(v, up) {
  v.sub(tmpV.copy(up).multiplyScalar(v.dot(up)));
  if (v.lengthSq() < 1e-8) v.set(1, 0, 0).sub(tmpV.copy(up).multiplyScalar(up.x));
  return v.normalize();
}

const player = {
  dir: POLE.clone(),
  facing: tangentToward(POLE, objects.sign.dir),
  speed: 0,
  phase: 0
};
const camForward = player.facing.clone();

// Camera state: a viewing direction, a look-at point and how many world units fit vertically
// on screen at the look-at point, each smoothed toward a per-mode target. The perspective camera
// is placed at whatever distance gives that framing, with a fairly long lens so the planet keeps
// a diorama feel without fisheye distortion.
const FOV = 34;
const cam = {
  mode: "intro",
  dir: new THREE.Vector3(),
  look: new THREE.Vector3(),
  up: new THREE.Vector3(0, 1, 0),
  view: 18,
  zoom: 1,
  focusId: null,
  offset: 0
};
// Intro and overview: an isometric-style view of the whole planet.
const orbit = {
  yaw: 0,
  pitch: 0.5,
  scale: 1
};

function orbitDirection(out) {
  return out.set(
    Math.cos(orbit.pitch) * Math.sin(orbit.yaw),
    Math.sin(orbit.pitch),
    Math.cos(orbit.pitch) * Math.cos(orbit.yaw)
  );
}

// Fit `height` world units vertically, but never fewer than `minWidth` across on narrow screens.
function viewHeightFor(height, minWidth) {
  const aspect = window.innerWidth / window.innerHeight;
  return Math.max(height, minWidth / aspect);
}

function distanceFor(height) {
  return height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
}

function applyView(cameraToSet, aspect) {
  cameraToSet.fov = FOV;
  cameraToSet.aspect = aspect;
  cameraToSet.updateProjectionMatrix();
}

// Frame the village above the spring and fit the globe into the space left by the journal.
const coverDirection = dirAt(31, 65);
const coverUp = dirAt(90, 210);
const skyWindow = els.intro.querySelector(".sky-window");
const coverFrame = { view: 0, offset: 0, offsetX: 0 };
function measureCover() {
  const h = window.innerHeight;
  const w = window.innerWidth;
  const rect = skyWindow.getBoundingClientRect();
  const size = Math.max(1, Math.min(rect.width, rect.height));
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2 + size * .025;
  skyWindow.style.setProperty("--orbit", size + "px");
  coverFrame.view = 11.96 * h / size;
  coverFrame.offset = h / 2 - cy;
  coverFrame.offsetX = w / 2 - cx;
  world.frameSky(cx / w, 1 - cy / h, w / size, h / size);
  if (cam.mode === "intro") {
    cam.view = coverFrame.view;
    cam.offset = coverFrame.offset;
    cam.offsetX = coverFrame.offsetX;
  }
}
cam.dir.copy(coverDirection);
cam.up.copy(coverUp);
measureCover();
new ResizeObserver(measureCover).observe(skyWindow);

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const motes = createMotes(scene, objects, reduceMotion);
const input = { x: 0, y: 0, keys: new Set() };
let autoTarget = null;
let walkWaypoints = null;
let sheetState = null;
let lastNearId = null;

// ---------- life state <-> world ----------

function isDone(id) {
  if (SCORE_IDS.includes(id)) return planet.visited.includes(id) || life.completed.includes("dashboard");
  if (id === "vine") return life.completed.includes("coreProblem");
  if (id === "sign") return life.completed.includes("dashboard");
  return false;
}

function syncWorld(preview = {}) {
  const d = { ...life.answers.dashboard, ...preview };
  const p = life.problem;
  world.setTargets({
    health: Number(d.health ?? 5) / 10,
    work: Number(d.work ?? 5) / 10,
    play: Number(d.play ?? 5) / 10,
    love: Number(d.love ?? 5) / 10,
    problem: p ? 1 : 0,
    gravity: p ? p.gravity / 100 : 0,
    designable: p ? p.designable / 100 : 0
  });
}

function persist() {
  saveLifeState(life);
  savePlanetState(planet);
  renderQuests();
}

// ---------- HUD ----------

function renderQuests() {
  const done = QUESTS.filter(q => isDone(q.id)).length;
  els.questTitle.textContent = planet.code;
  els.questHead.setAttribute("aria-label", `星球 ${planet.code}，已走过 ${done} 站，查看路线`);
  els.questCount.textContent = `${done} / ${QUESTS.length}`;
  els.questList.innerHTML = QUESTS.map((q, i) => `
    <li class="${isDone(q.id) ? "is-done" : ""}" data-station="${q.id}">
      <button type="button" data-goto="${q.id}">
        <span class="quest-dot">${isDone(q.id) ? "✓" : i + 1}</span>
        <span>${q.name}</span>
        <span class="quest-sub">${q.sub}</span>
      </button>
    </li>
  `).join("");
  const next = nextQuest();
  if (next) els.questList.querySelector(`[data-station="${next.id}"]`).classList.add("is-current");
  els.questProgress.innerHTML = QUESTS.map(q => `<span data-station="${q.id}" class="${isDone(q.id) ? "is-done" : ""}"></span>`).join("");
  els.routeDock.hidden = false;
  els.routeStatus.textContent = next ? `下一站 · ${next.sub}` : "已走完六站";
  els.routeNext.textContent = next ? `去${next.name}` : "看明信片";
  const diaryWritten = isDone("sign");
  const diaryReady = diaryPrerequisites().length === 0;
  world.setDiaryReady(diaryReady, diaryWritten);
  labelEls.forEach(label => {
    label.el.classList.toggle("is-done", !label.far && isDone(label.id));
    label.el.classList.toggle("is-next", !label.far && label.id === next?.id);
    if (label.id === "sign") {
      label.el.classList.toggle("is-locked", !diaryReady);
      label.el.querySelector("small").textContent = diaryReady ? "明信片" : "最后一站";
    }
  });
}

els.questHead.addEventListener("click", () => {
  const collapsed = els.questCard.classList.toggle("is-collapsed");
  els.questHead.setAttribute("aria-expanded", String(!collapsed));
});

els.routeNext.addEventListener("click", () => {
  const next = nextQuest();
  if (next) goTo(next.id);
  else openDiary();
});

els.questList.addEventListener("click", event => {
  const button = event.target.closest("[data-goto]");
  if (button) {
    if (compactHud.matches) fitQuestList();
    goTo(button.dataset.goto);
  }
});

const compactHud = matchMedia("(max-width: 520px), (max-height: 540px)");
function fitQuestList() {
  els.questCard.classList.toggle("is-collapsed", compactHud.matches);
  els.questHead.setAttribute("aria-expanded", String(!compactHud.matches));
}
compactHud.addEventListener("change", fitQuestList);
fitQuestList();

const labelEls = [
  ...QUESTS.map(q => ({ id: q.id, text: q.name, sub: q.sub, far: false })),
  ...farPlanets.map(p => ({ id: p.id, text: `${p.name} · 筹建中`, far: true }))
].map(item => {
  const el = document.createElement("div");
  el.className = `obj-label${item.far ? " is-far" : ""}`;
  el.textContent = item.text;
  el.dataset.station = item.id;
  if (item.sub) {
    const sub = document.createElement("small");
    sub.textContent = item.sub;
    el.appendChild(sub);
  }
  els.labels.appendChild(el);
  return { ...item, el };
});

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("is-visible");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => els.toast.classList.remove("is-visible"), 2600);
}

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// ---------- sheet ----------

// For objects framed from the front, where the traveler should stand so it doesn't block the view.
function standSpot(obj) {
  if (obj?.id === "sign") return postSpot(obj, R);
  if (!obj?.front) return null;
  const side = new THREE.Vector3().crossVectors(obj.dir, obj.front).normalize();
  const t = obj.front.clone().multiplyScalar(0.45).add(side).normalize();
  const dist = obj.reach + 0.05;
  return obj.dir.clone().multiplyScalar(Math.cos(dist)).addScaledVector(t, Math.sin(dist)).normalize();
}

function seatOnBench() {
  if (!player.sitting && !replay) sound.sit();
  player.sitting = true;
  player.dir.copy(objects.bench.dir);
}

function standFromBench() {
  if (!player.sitting) return;
  player.sitting = false;
  traveler.legs.forEach(leg => { leg.rotation.z = 0; });
  traveler.arms.forEach(arm => { arm.rotation.z = 0; });
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(objects.bench.parts[0].quaternion);
  const od = objects.bench.dir;
  const away = front.sub(od.clone().multiplyScalar(front.dot(od))).normalize();
  const dist = objects.bench.reach + 0.08;
  player.dir.copy(od).multiplyScalar(Math.cos(dist)).addScaledVector(away, Math.sin(dist)).normalize();
  player.facing.copy(tangentToward(player.dir, od));
  camForward.copy(player.facing);
}

function openSheet(state, html) {
  cancelFinale();
  state.returnFocus = sheetState?.returnFocus || document.activeElement;
  sheetState = state;
  document.body.classList.add("has-sheet");
  input.keys.clear();
  els.sheet.dataset.station = state.focusId || "";
  if (state.focusId !== "bench") player.sitting = false;
  if (state.focusId === "bench") {
    player.standTarget = null;
    player.standTime = 0;
    seatOnBench();
  } else {
    player.standTarget = standSpot(objects[state.focusId]);
    // A returning visitor can open a card directly from the cover or from
    // anywhere on the planet. Start this shot at the post, not mid-route.
    if (state.focusId === "sign" && player.dir.angleTo(objects.sign.dir) > objects.sign.reach + .025) {
      player.dir.copy(player.standTarget);
      tangentToward(player.dir, objects.sign.dir, player.facing);
      player.standTarget = null;
      player.speed = 0;
      reproject(camForward,player.dir);
    }
    player.standTime = 2.5;
  }
  player.lookTarget = objects[state.focusId]?.dir || null;
  els.sheetBody.innerHTML = html;
  els.sheet.scrollTop = 0;
  if (!els.sheet.classList.contains("is-open")) sound.open();
  els.sheet.classList.add("is-open");
  els.sheetBackdrop.classList.add("is-open");
  els.sheet.focus({ preventScroll: true });
  els.interactBtn.hidden = true;
  autoTarget = null;
  if (state.focusId) {
    cam.mode = "focus";
    cam.focusId = state.focusId;
  }
}

function closeSheet() {
  stopReplay();
  if (!sheetState) return;
  const state = sheetState;
  sheetState = null;
  document.body.classList.remove("has-sheet");
  els.sheet.classList.remove("is-open");
  if (state.returnFocus instanceof HTMLElement && state.returnFocus !== document.body) {
    state.returnFocus.focus({ preventScroll: true });
  }
  els.sheetBackdrop.classList.remove("is-open");
  if (cam.mode === "focus") cam.mode = "follow";
  if (state.focusId === "bench") standFromBench();
  if (state.sending) world.setDiaryReady(true,true);
  const personal = els.sheetBody.querySelector("#noteBack p");
  if (personal) personal.textContent = "";
  player.delivering = -1;
  if (state.onClose) state.onClose();
}

els.sheetBackdrop.addEventListener("click", closeSheet);
els.sheet.querySelector(".sheet-close").addEventListener("click", closeSheet);
const stationStep = new MutationObserver(() => {
  els.sheet.scrollTop = 0;
  const kicker = els.sheetBody.querySelector(".sheet-kicker");
  els.sheet.classList.toggle("is-print", !!els.sheetBody.querySelector(".postcard-wrap"));
  const index = QUESTS.findIndex(q => q.id === sheetState?.focusId);
  if (kicker && index >= 0) {
    kicker.dataset.step = String(index + 1).padStart(2, "0") + " / 06";
    if (!kicker.querySelector("svg")) kicker.insertAdjacentHTML("afterbegin", stationIcon(sheetState.focusId));
  }
  if (sheetState && document.activeElement === document.body) els.sheet.focus({ preventScroll: true });
});
stationStep.observe(els.sheetBody, { childList: true });
document.addEventListener("keydown", event => {
  if (!sheetState) return;
  if (event.key === "Escape") {
    event.preventDefault();
    if (els.sheetBody.querySelector(".postcard-wrap.is-letter")) {
      sheetState.actions.read();
      els.sheetBody.querySelector(".read-note").focus({preventScroll:true});
    } else closeSheet();
    return;
  }
  if (event.key !== "Tab") return;
  const controls = [...els.sheet.querySelectorAll('button:not([disabled]), a[href], textarea:not([disabled]), input:not([disabled]), summary, #noteBack:not([hidden])')]
    .filter(el => el.getClientRects().length);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first) { event.preventDefault(); return; }
  if (!controls.includes(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
});

els.sheetBody.addEventListener("click", event => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (!action || !sheetState) return;
  if (action === "close") closeSheet();
  else if (action === "goto") {
    const id = event.target.closest("[data-action]").dataset.id;
    closeSheet();
    goTo(id);
  } else sheetState.actions?.[action]?.(event);
});

// A reply to the coach question saves as it is typed, in the state shared with the questionnaire.
els.sheetBody.addEventListener("input", event => {
  const stepId = event.target.dataset?.followup;
  if (!stepId) return;
  life.answers.followups = life.answers.followups || {};
  life.answers.followups[stepId] = {
    question: life.aiCoach?.[stepId]?.result?.question || "",
    answer: event.target.value.trim(),
    answeredAt: new Date().toISOString()
  };
  saveLifeState(life);
  // A reply that raises a signal swaps the card for the help lines straight away.
  if (hasRiskSignal(event.target.value)) showProblemResult(false);
});

function scoreBand(score) {
  return score <= 3 ? 0 : score <= 6 ? 1 : 2;
}

function openScore(id) {
  const scene = SCORE_SCENES[id];
  const descriptionFor = score => scene.observation?.[scoreBand(score)]
    ?? (score ? `灯串亮起了 ${score} 盏灯` : "灯串还没亮起");
  const saved = Number(life.answers.dashboard[scene.key] ?? 5);
  let value = saved;
  let confirmed = false;
  const visited = isDone(id);

  const render = () => `
    <div class="sheet-kicker">${scene.kicker}</div>
    ${id === "bench" ? '<button class="sit-link" type="button" data-action="linger">坐一会儿</button>' : ""}
    <h2 class="sheet-title" id="sheetTitle">${scene.title}</h2>
    <p class="sheet-story">${scene.story}</p>
    <div class="score-row">
      <input type="range" min="0" max="10" step="1" value="${value}" id="scoreInput" aria-label="${scene.title}">
      <span class="score-num" id="scoreNum" aria-hidden="true">${value}</span>
      <div class="score-scale"><span>0</span><span class="score-observation" id="observation"></span><span>10</span></div>
    </div>
    <div class="sheet-actions">
      <button class="btn btn-ghost" type="button" data-action="close">稍后再答</button>
      <button class="btn btn-primary" type="button" data-action="confirm">${visited ? "更新分数" : "记下这一刻"}</button>
    </div>
  `;

  openSheet({
    focusId: id,
    actions: {
      linger() { twilight.show(); },
      confirm() {
        confirmed = true;
        if (value !== saved) invalidateCoach();
        life.answers.dashboard[scene.key] = value;
        if (!planet.visited.includes(id)) planet.visited.push(id);
        persist();
        syncWorld();
        celebrate(id, value);
        els.sheetBody.innerHTML = `
          ${postmark(value)}
          <div class="sheet-kicker">${scene.kicker}</div>
          <h2 class="sheet-title" id="sheetTitle">${descriptionFor(value)}</h2>
          <p class="reaction">${scene.reactions[scoreBand(value)]}</p>
          <div class="sheet-actions">
            <button class="btn btn-primary" type="button" data-action="next">${nextQuestLabel()}</button>
          </div>
        `;
      },
      next() {
        closeSheet();
        const next = nextQuest();
        if (next) goTo(next.id);
      }
    },
    onClose() {
      if (!confirmed) syncWorld();
    }
  }, render());

  const range = document.getElementById("scoreInput");
  // The filled part of the track shows the amount, not just a dot.
  const paintTrack = () => {
    range.style.setProperty("--fill", `${value * 10}%`);
    const description = descriptionFor(value);
    document.getElementById("observation").textContent = description;
    range.setAttribute("aria-valuetext", `${value} 分，${description}`);
  };
  paintTrack();
  range.addEventListener("input", () => {
    value = Number(range.value);
    paintTrack();
    document.getElementById("scoreNum").textContent = value;
    syncWorld({ [scene.key]: value });
  });
}

function nextQuest() {
  return QUESTS.find(q => !isDone(q.id));
}

function nextQuestLabel() {
  const next = nextQuest();
  if (!next) return "回到星球";
  return {
    spring:"去泉边听水", workshop:"循着风声去工坊", bench:"去长椅看晚霞",
    lanterns:"沿着灯火走", vine:"去看看缠绕藤", sign:"去邮筒寄信"
  }[next.id];
}

// Ink impressions use the same engraved symbols as the four public marks
// on the postcard. A reaction card is created only after the score is saved.
function stationIcon(id) {
  const icon = document.querySelectorAll(".intro-stops svg")[SCORE_IDS.indexOf(id)];
  if (icon) return icon.outerHTML;
  const path = id === "vine"
    ? "M8 28Q21 21 22 8M17 19C9 20 4 15 4 7Q17 7 17 19ZM20 15Q20 4 29 3Q30 13 20 15ZM14 23Q22 15 29 21Q20 29 14 23Z"
    : "M3 7H29V25H3ZM3 8L16 18L29 8M4 24L12 15M28 24L20 15";
  return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${path}"/></svg>`;
}

function postmark(value) {
  return `<span class="ink-stamp"><span>${value} 分</span>
    <svg viewBox="0 0 35 19" aria-hidden="true"><path d="M0 3C13 11 19 -3 34 3M0 9C13 17 19 3 34 9M0 15C13 23 19 9 34 15"/></svg>
  </span>`;
}

function supportHTML(coach = {}) {
  return `
    <div class="coach is-support">
      <p><strong>${escapeHTML(coach.headline || "先照顾好你自己")}</strong></p>
      <p>${escapeHTML(coach.reflection || "你写下的话里有很重的东西。人生设计可以先放一放，此刻你的感受更重要，你不需要一个人扛着。")}</p>
      <p>${escapeHTML(SUPPORT_TEXT)}</p>
      <p class="coach-hint">如果这只是一句随口的话，可以忽略这段，继续往下走。</p>
    </div>
  `;
}

// Help lines lead the sheet: from the AI when it judged this a moment for support, otherwise from the
// page's own check, so they show even when the AI can't be reached.
function supportFor(coach) {
  if (coach?.result?.safety === "support") return supportHTML(coach.result);
  return hasRiskSignal([life.answers.coreProblem, life.answers.followups?.coreProblem?.answer]) ? supportHTML() : "";
}

function coachHTML(coach) {
  if (!coach) return "";
  if (coach.status === "loading") {
    return `<div class="coach" role="status"><span class="coach-label">AI 关键追问</span><p>星球在整理你的回答。你也可以先去下一站。</p></div>`;
  }
  // When the AI can't be reached, leave it out: the fixed feedback above stands on its own.
  if (coach.exhaustedOn) return `<p class="coach-hint" role="status">今天的 AI 追问已用完，明天可以再来。</p>`;
  if (coach.status === "error") return "";
  const c = coach.result || {};
  if (c.safety === "support") return "";
  const followup = life.answers.followups?.coreProblem;
  const reply = followup?.question === c.question ? followup.answer || "" : "";
  return `
    <div class="coach">
      <span class="coach-label">AI 关键追问</span>
      <p><strong>${escapeHTML(c.headline || "值得停一下")}</strong></p>
      ${c.reflection ? `<p>${escapeHTML(c.reflection)}</p>` : ""}
      ${c.question ? `<p><strong>追问：</strong>${escapeHTML(c.question)}</p>` : ""}
      ${c.prototype ? `<p><strong>试一试：</strong>${escapeHTML(c.prototype)}</p>` : ""}
      ${c.watchout ? `<p><strong>提醒：</strong>${escapeHTML(c.watchout)}</p>` : ""}
      ${c.question ? `
      <div class="coach-reply">
        <label for="followupInput">回答这个追问（选填）</label>
        <textarea id="followupInput" data-followup="coreProblem" maxlength="400" placeholder="想到什么写什么，一两句也行。后面的追问和 AI 深度蓝图会接着这条线往下想。">${escapeHTML(reply)}</textarea>
        <span class="coach-hint">自动保存</span>
      </div>` : ""}
    </div>
  `;
}

function openProblem() {
  const existing = life.answers.coreProblem || "";
  openSheet({
    focusId: "vine",
    actions: {
      submit() {
        const text = document.getElementById("problemInput").value.trim();
        if (text.length < 4) {
          document.getElementById("problemWarn").textContent = "再写一点，至少 4 个字就好。";
          return;
        }
        if (text !== life.answers.coreProblem) invalidateCoach();
        life.answers.coreProblem = text;
        life.problem = classifyProblem(text);
        markCompleted(life, "coreProblem");
        persist();
        syncWorld();
        celebrate("vine", 7);
        showProblemResult(false);
      }
    }
  }, `
    <div class="sheet-kicker">缠绕藤 · 心事</div>
    <h2 class="sheet-title" id="sheetTitle">最近，什么事缠着你？</h2>
    <p class="sheet-story">挑一件放不下的事，写下它发生的那一刻。</p>
    <textarea aria-describedby="problemWarn" id="problemInput" maxlength="500" aria-label="此刻的困扰" placeholder="比如，明明想早点回家，快下班时却又接下了新任务。">${escapeHTML(existing)}</textarea>
    <p class="sheet-warn" role="alert" id="problemWarn"></p>
    <div class="sheet-actions is-sticky">
      <button class="btn btn-ghost" type="button" data-action="close">再想想</button>
      <button class="btn btn-primary" type="button" data-action="submit">${existing ? "重新看看" : "种下它"}</button>
    </div>
  `);
}

let pendingCoach = null;

function invalidateCoach() {
  pendingCoach = null;
  delete life.aiCoach.coreProblem;
  if (life.answers.followups) delete life.answers.followups.coreProblem;
}

function showProblemResult(requestCoach) {
  const actionsHTML = `
    <div class="sheet-actions">
      <button class="btn btn-ghost" type="button" data-action="rewrite">改写</button>
      <button class="btn btn-primary" type="button" data-action="next">${nextQuestLabel()}</button>
    </div>
  `;
  // In that moment the support card stands alone, without the vine's analysis.
  const render = coach => supportFor(coach) ? `
    <div class="sheet-kicker">缠绕藤 · 心事</div>
    <h2 class="sheet-title" id="sheetTitle">先停一下。</h2>
    ${supportFor(coach)}
    ${actionsHTML}
  ` : `
    <div class="sheet-kicker">缠绕藤 · 心事</div>
    <h2 class="sheet-title" id="sheetTitle">藤蔓旁，长出了新芽</h2>
    <p class="reaction">有些事还得等一等。\n眼下，你愿意先试哪一小步？</p>
    ${coachHTML(coach)}
    ${!coach || (coach.status === "error" && !coach.exhaustedOn) ? `
      <details class="coach coach-invite" ${coach?.status === "error" ? "open" : ""}>
        <summary>想再聊一句吗？ <span>AI 追问</span></summary>
        <p class="coach-hint">点击「帮我理一理」或重试，会把四项评分和这段心事发送给 AI。请勿填写姓名等个人信息。</p>
        ${coach?.status === "error" ? '<p class="coach-hint" role="status">这次没有拿到 AI 反馈，可以重试或继续。</p>' : ""}
        <button class="btn btn-ghost" type="button" data-action="askCoach">${coach?.status === "error" ? "重试 AI 追问" : "帮我理一理"}</button>
      </details>` : ""}
    ${actionsHTML}
  `;
  const actions = {
    askCoach() { showProblemResult(true); },
    rewrite() {
      closeSheet();
      openProblem();
    },
    next() {
      closeSheet();
      const next = nextQuest();
      if (next) goTo(next.id);
    }
  };
  if (sheetState) {
    sheetState.actions = actions;
  } else {
    openSheet({ focusId: "vine", actions }, "");
  }
  const signature = coreProblemSignature(life);
  const existing = getSavedCoreProblemCoach(life);
  if (pendingCoach?.signature === signature) {
    sheetState.coachRequest = pendingCoach;
    els.sheetBody.innerHTML = render({ status: "loading" });
    return;
  }
  if (!requestCoach || existing?.status === "done") {
    els.sheetBody.innerHTML = render(existing);
    return;
  }

  // A visitor can leave for the diary and return before the same request finishes.
  const request = { signature };
  pendingCoach = request;
  sheetState.coachRequest = request;
  els.sheetBody.innerHTML = render({ status: "loading" });
  requestCoreProblemCoach(life).then(coach => {
    if (pendingCoach !== request) return;
    pendingCoach = null;
    if (storeCoreProblemCoach(coach)) {
      // Keep subsequent diary saves from overwriting a reply received in the background.
      life.aiCoach.coreProblem = getSavedCoreProblemCoach(loadLifeState()) || coach;
    } else if (sheetState?.coachRequest === request) {
      life = loadLifeState();
    }
    if (sheetState?.coachRequest === request) {
      els.sheetBody.innerHTML = render(getSavedCoreProblemCoach(life));
      els.sheet.scrollTop = 0;
    }
  });
}

function sortedScores() {
  const d = life.answers.dashboard;
  return dashboardItems.map(item => ({ ...item, score: Number(d[item.key] ?? 5) })).sort((a, b) => a.score - b.score);
}

function diaryPrerequisites() {
  // Returning questionnaire users and previously issued postcards keep access.
  if (isDone("sign")) return [];
  return QUESTS.filter(q => q.id !== "sign" && !isDone(q.id)).map(q => q.id);
}

function openDiary() {
  const missing = diaryPrerequisites();
  if (missing.length) {
    const names = missing.map(id => QUESTS.find(q => q.id === id).name).join("、");
    openSheet({ focusId: "sign" }, `
      <div class="sheet-kicker">星球日记</div>
      <h2 class="sheet-title" id="sheetTitle">这封信还缺几处风景</h2>
      <p class="sheet-story">先去看看${names}，星球的样子才完整。</p>
      <div class="sheet-actions">
        <button class="btn btn-ghost" type="button" data-action="close">好</button>
        <button class="btn btn-primary" type="button" data-action="goto" data-id="${missing[0]}">带我去${QUESTS.find(q => q.id === missing[0]).name}</button>
      </div>
    `);
    return;
  }
  if (life.completed.includes("dashboard") && !openDiary.editing) {
    showPostcard();
    return;
  }
  openDiary.editing = false;
  const sorted = sortedScores();
  const low = sorted[0];
  const tiedLow = low.score === sorted[1].score;
  // When nothing is low there is no red light to name: ask what is worth keeping instead.
  const bright = low.score >= 7;
  openSheet({
    focusId: "sign", composing:true,
    actions: {
      submit() {
        const note = document.getElementById("noteInput").value.trim();
        if (note.length < 4) {
          document.getElementById("noteWarn").textContent = "写给自己的一句话，至少 4 个字。";
          return;
        }
        const first = !life.completed.includes("dashboard");
        life.answers.dashboard.note = note;
        markCompleted(life, "dashboard");
        persist();
        if (reduceMotion.matches) {
          sheetState.composing=false;
          celebrate("sign",9);
          showPostcard();
          return;
        }
        // Save immediately. The animation is cancellable and never controls
        // persistence or whether the visitor can retrieve the postcard.
        sheetState.composing=false;
        world.setDiaryReady(true,false);
        sheetState.sending = {first, elapsed:0};
        sheetState.actions = {};
        els.sheetBody.innerHTML = `
          <div class="sheet-kicker">星球日记</div>
          <h2 class="sheet-title" id="sheetTitle" role="status">寄给明天的你</h2>
          <p class="reaction">信封上盖好了邮戳。\n那句悄悄话，留在背面。</p>
          <div class="sheet-actions"><button type="button" class="btn btn-primary" data-action="finish">直接看明信片</button></div>`;
        sheetState.actions.finish = () => { world.setDiaryReady(true,true); delete sheetState.sending; showPostcard(); };
        sound.post();
      }
    }
  }, `
    <div class="sheet-kicker">星球日记</div>
    <h2 class="sheet-title" id="sheetTitle">${bright ? "最想留住哪一刻？" : `给明天的自己写封信`}</h2>
    <p class="sheet-story">${bright
      ? "写下今天的一件小事，留给明天的自己。"
      : tiedLow ? "明天，想留一点时间给自己做什么？"
      : `你给「${low.label}」打了 ${low.score} 分。明天，想为自己做点什么？`}</p>
    <textarea aria-describedby="noteWarn" id="noteInput" aria-label="写给自己的星球日记" placeholder="${bright ? "比如，傍晚散步时，遇见了一只肯让我摸头的小猫。" : "比如，明天吃完晚饭，去河边走十分钟。"}">${escapeHTML(life.answers.dashboard.note || "")}</textarea>
    <p class="sheet-warn" role="alert" id="noteWarn"></p>
    <p class="privacy-line">这句话留在背面，分享时只发正面。</p>
    <div class="sheet-actions">
      <button class="btn btn-ghost" type="button" data-action="close">稍后</button>
      <button class="btn btn-primary" type="button" data-action="submit">投进邮筒</button>
    </div>
  `);
}

// Advance with game time. Tab switches and slow frames must never skip
// the moment when the letter goes through the slot.
function updateLetter(dt,time) {
  let delivery = -1;
  const sending = sheetState?.sending;
  if (sending && !document.hidden) {
    sending.elapsed += dt;
    delivery = sending.elapsed;
    if (delivery >= .76 && !sending.landed) {
      sending.landed=true;
      motes.emit("sign",time);
      world.setDiaryReady(true,true);
    }
    if (delivery >= 1.24 || reduceMotion.matches) {
      delete sheetState.sending;
      if (sending.first) finale();
      else showPostcard();
      delivery = -1;
    }
  }
  const id = cam.mode==="focus" && !replay?.wide ? cam.focusId : null;
  if (replay && id==="sign") delivery = Math.max(0,replay.elapsed % SHOT_SECONDS - .92);
  player.delivering = delivery;
  const writing = id==="sign" && (sheetState?.composing || sheetState?.sending || replay);
  player.writing = !!writing;
  const posted = !writing && (id==="sign" || (isDone("sign") && !replay));
  letter.update(id,time,reduceMotion.matches,posted,delivery,cam.mode==="follow");
}

// Walking the full loop earns a look at the whole planet before the postcard arrives.
let finaleTimer;
function cancelFinale() {
  clearTimeout(finaleTimer);
  cam.spinUntil = 0;
  document.body.classList.remove("is-finale");
}
function finale() {
  closeSheet();
  if (reduceMotion.matches) { showPostcard(); return; }
  setOverview();
  cam.spinUntil = clockNow + 3.2;
  document.body.classList.add("is-finale");
  els.routeNext.focus({ preventScroll: true });
  finaleTimer = setTimeout(() => {
    if (sheetState || cam.mode !== "overview") return;
    setFollow();
    showPostcard();
  }, 3200);
}

function postcardFile(url) {
  try {
    const bin = atob(url.split(",")[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], "我的小星球.png", { type: "image/png" });
  } catch (error) {
    return null;
  }
}

function showPostcard() {
  let url, print;
  try {
    print = capturePostcard();
    url = print();
  } catch {
    openSheet({ focusId: "sign", actions: { retry: showPostcard } }, `
      <div class="sheet-kicker">星球日记</div>
      <h2 class="sheet-title" id="sheetTitle">明信片暂时没画好。</h2>
      <p class="sheet-story">可以再试一次，也可以带着这次的回答继续。</p>
      <div class="sheet-actions">
        <button class="btn btn-primary" type="button" data-action="retry">重新生成</button>
        <a class="btn btn-ghost" href="${FULL_URL}">继续旅程</a>
      </div>`);
    return;
  }
  // All styles share the same exposure. The visitor can try another layout
  // without recapturing the world, changing their answers or reading the diary.
  const touch = window.matchMedia?.("(pointer: coarse)").matches;
  let file = touch ? postcardFile(url) : null;
  const canShare = Boolean(file && navigator.share && navigator.canShare?.({files:[file]}));
  const note = life.answers.dashboard.note;
  const canRead = typeof note === "string" && !!note.trim();
  const styles = Object.entries(editions);
  let selected = "paper";
  const frontHelp = () => selected === "view"
    ? "只保存风景，不含文字和分数。"
    : (touch ? "长按可保存。" : "") + "只分享正面的风景和分数。";
  const caption = () => selected === "view"
    ? "我的小星球，纯风景" : editions[selected] + "明信片，含星球和四项分数";
  const html = `
    <h2 id="sheetTitle" class="postal-heading">寄给明天的你</h2>
    <div class="postcard-wrap">
      <img src="${url}" alt="${caption()}" width="1080" height="1440">
      <article id="noteBack" hidden tabindex="0" aria-label="写在背面的私人日记">
        <div class="letterhead"><span>星球邮局</span><i aria-hidden="true">${stationIcon("sign")}</i></div>
        <h3>明天的我，</h3><p></p><footer>今天的我</footer>
      </article>
    </div>
    <div class="card-toolbar">
      <div class="print-options" role="group" aria-label="明信片版式">
        ${styles.map(([id, label]) => `
        <button type="button" data-action="edition" data-paper="${id}" aria-pressed="${selected===id}">${label}</button>`).join("")}
      </div>
      ${canRead ? `<button type="button" class="read-note" data-action="read" aria-expanded="false" aria-controls="noteBack">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10V5h5M4 10a8.5 8.5 0 0 1 16 0M20 14v5h-5M20 14a8.5 8.5 0 0 1-16 0"/></svg><span>翻面读信</span>
      </button>` : ""}
    </div>
    <p data-print-help role="status">${frontHelp()}</p>
    <div class="print-actions">
      ${canShare
        ? '<button class="btn btn-primary" type="button" data-action="share">分享明信片</button>'
        : `<a class="btn btn-primary" href="${url}" download="我的小星球-信纸.png">保存明信片</a>`}
      <button class="btn btn-ghost" type="button" data-action="replay">
        <svg viewBox="0 0 14 16" fill="currentColor" aria-hidden="true"><path d="M2 1.6Q1 1 1 2.5V13.5Q1 15 2 14.4L13 8.8Q14.3 8 13 7.2Z"/></svg>重看旅程
      </button>
    </div>
    <div class="card-links">
      <button class="btn-text" type="button" data-action="edit">${canRead?"改写日记":"写封信"}</button>
      <button class="btn-text" type="button" data-action="close">回到星球</button>
      <a class="btn-text" href="${FULL_URL}">继续问卷</a>
    </div>
  `;
  // The back is DOM text only. Never paint it onto a shareable image.
  function readSide(back) {
    const wrap = els.sheetBody.querySelector(".postcard-wrap");
    const button = els.sheetBody.querySelector(".read-note");
    if (!button || !wrap) return;
    const paper = wrap.querySelector("article");
    paper.querySelector("p").textContent = back ? note : "";
    paper.hidden = !back;
    wrap.classList.toggle("is-letter",back);
    wrap.querySelector("img").setAttribute("aria-hidden",String(back));
    button.setAttribute("aria-expanded",String(back));
    button.querySelector("span").textContent = back ? "翻回正面" : "翻面读信";
    els.sheetBody.querySelector("[data-print-help]").textContent = back
      ? "写给自己的话，不会出现在分享图里。" : frontHelp();
    if (back) paper.scrollTop=0;
  }
  function choose(key) {
    if (!Object.hasOwn(editions,key)) return;
    readSide(false);
    if (selected === key) return;
    const data = print(key);
    const nextFile = canShare ? postcardFile(data) : null;
    if (canShare && !nextFile) {
      showToast("暂时无法切换，可以长按当前图片保存。");
      return;
    }
    selected = key;
    file = nextFile;
    const root = els.sheetBody;
    const img = root.querySelector(".postcard-wrap img");
    img.src = data;
    img.alt = caption();
    const link = root.querySelector("[download]");
    if (link) {
      link.href = data;
      link.download = "我的小星球-" + editions[selected] + ".png";
    }
    root.querySelectorAll("[data-paper]").forEach(el =>
      el.setAttribute("aria-pressed",String(el.dataset.paper === selected)));
    root.querySelector("[data-print-help]").textContent = frontHelp();
    if (!reduceMotion.matches) img.animate?.([{opacity:.6}, {opacity:1}], {duration:210});
  }
  const actions = {
    read() { readSide(els.sheetBody.querySelector("#noteBack").hidden); },
    edition(event) { choose(event.target.closest("[data-paper]").dataset.paper); },
    replay() { readSide(false); startReplay(); },
    edit() {
      closeSheet();
      openDiary.editing = true;
      openDiary();
    },
    share() {
      readSide(false);
      navigator.share({ files: [file], title: "我的小星球" }).catch(error => {
        if (error.name !== "AbortError") showToast("可以长按明信片保存到相册。");
      });
    }
  };
  if (sheetState) {
    sheetState.actions = actions;
    els.sheetBody.innerHTML = html;
  } else {
    openSheet({ focusId: "sign", actions }, html);
  }
}

// Replay is a live rendering of the six landmarks. Only the public scores select
// the captions. Keep the postcard mounted, with exactly the same file and scroll.
const reel = document.getElementById("reel");
const reelExit = document.getElementById("reelExit");
const reelCaption = document.getElementById("reelCaption");
const reelIndex = document.getElementById("reelIndex");
const reelFade = document.getElementById("reelFade");
const reelProgress = document.getElementById("reelProgress");
const SHOT_SECONDS = 2.9;
const SHOT_COUNT = QUESTS.length + 1; // Six stops and one wide shot to match the card.
const verses = {
  spring: ["在泉边，我先歇了歇", "我在泉边，听了一会儿水声", "泉水很清，我看见了自己"],
  workshop: ["风很急，我也可以慢一点", "风吹过工坊，今天收工了", "工坊里，有我喜欢做的事"],
  bench: ["云还没散，我放下了背包", "我把背包放下，坐到风里", "我放下背包，看完了一场落日"],
  lanterns: ["一只萤火虫，落在我手心", "灯亮起来，我想起了一个人", "隔着夜色，有人也在想我"],
  vine: ["在打结的地方，长出了新芽"],
  sign: ["我把今天，寄给明天的自己"]
};
let replay = null;

// Clear foreground props that intersect the frame in portrait. Record only
// visible groups so an interrupted shot restores exactly what it hid.
const offscreen = {
  spring: ["sign", "workshop"], workshop: ["spring"], bench: ["lanterns"],
  lanterns: ["sign", "spring"], vine: ["workshop"], sign: ["vine"]
};
function frameReplay(id) {
  replay.hiddenProps?.forEach(group => { group.visible = true; });
  if (!id) { replay.hiddenProps = null; return; }
  const groups = offscreen[id].flatMap(key => objects[key].parts);
  if (id === "spring" || id === "workshop") groups.push(...world.cottages);
  replay.hiddenProps = groups.filter(group => group.visible);
  replay.hiddenProps.forEach(group => { group.visible = false; });
}

function startReplay() {
  if (replay || !sheetState) return;
  replay = {
    elapsed: 0, index: -1, cue: false,
    focusId: cam.focusId, forward: camForward.clone(),
    pose: { ...player, dir: player.dir.clone(), facing: player.facing.clone() }
  };
  document.body.classList.add("is-replay");
  reel.hidden = false;
  reelExit.focus({ preventScroll: true });
  els.sheet.inert = true;
  updateReplay(0);
}

function stopReplay() {
  if (!replay) return;
  standFromBench();
  const { dir, facing, ...pose } = replay.pose;
  Object.assign(player, pose);
  player.dir.copy(dir);
  player.facing.copy(facing);
  camForward.copy(replay.forward);
  cam.focusId = replay.focusId;
  frameReplay();
  replay = null;
  motes.stop();
  reel.hidden = true;
  els.sheet.inert = false;
  document.body.classList.remove("is-replay");
  els.sheet.querySelector('[data-action="replay"]')?.focus({ preventScroll: true });
  // Jump back to the postcard's framing instead of orbiting across the globe.
  updatePlayer(0, clockNow);
  updateBenchGaze(true);
  updateCamera(0, clockNow, true);
}

function updateReplay(dt) {
  if (!replay || document.hidden) return;
  replay.elapsed += dt;
  const index = Math.floor(replay.elapsed / SHOT_SECONDS);
  if (index >= SHOT_COUNT) return stopReplay();
  const local = replay.elapsed - index * SHOT_SECONDS;
  const edge = Math.min(local, SHOT_SECONDS - local);
  reelFade.style.opacity = reduceMotion.matches ? "0" : 1 - THREE.MathUtils.smoothstep(edge, 0, .34);
  reelProgress.style.transform = `scaleX(${(reduceMotion.matches ? index + 1 : replay.elapsed / SHOT_SECONDS) / SHOT_COUNT})`;
  if (index === QUESTS.length) {
    if (!replay.wide) {
      replay.wide = true;
      frameReplay();
      player.dir.copy(POLE);
      player.lookTarget = objects.spring.dir;
      tangentToward(player.dir, player.lookTarget, player.facing);
      reelIndex.textContent = "星球邮局";
      reelCaption.textContent = "明天见。";
      world.frameSky(.5, .59, Math.max(1, innerWidth / innerHeight), Math.max(1, innerHeight / innerWidth));
    }
    return;
  }
  const { id, name } = QUESTS[index];
  const scene = SCORE_SCENES[id];
  const score = scene ? Number(life.answers.dashboard[scene.key] ?? 5) : 0;
  if (replay.index !== index) {
    standFromBench();
    motes.stop();
    frameReplay(id);
    replay.index = index;
    replay.cue = false;
    cam.focusId = id;
    const obj = objects[id];
    player.standTarget = null;
    player.lookTarget = obj.dir;
    player.speed = 0;
    if (id === "bench") seatOnBench();
    else {
      const dist = obj.reach + .05;
      const spot = standSpot(obj) || obj.dir.clone().multiplyScalar(Math.cos(dist))
        .addScaledVector(tangentToward(obj.dir, POLE), Math.sin(dist));
      player.dir.copy(spot);
      tangentToward(player.dir, obj.dir, player.facing);
    }
    reelIndex.textContent = `0${index + 1} / 06　${name}`;
    reelCaption.textContent = verses[id][scoreBand(score)];
  }
  if (!replay.cue && local >= (id === "sign" ? .92 : .4)) {
    replay.cue = true;
    motes.emit(id, clockNow);
    if (id === "sign") sound.post();
    else {
      if (id === "bench") sound.sit();
      sound.reply(id, score);
    }
  }
}
reelExit.addEventListener("click", stopReplay);
document.addEventListener("keydown", event => {
  if (!replay) return;
  event.stopImmediatePropagation();
  if (event.key === "Escape") { event.preventDefault(); stopReplay(); }
  else if (event.key === "Tab") { event.preventDefault(); reelExit.focus(); }
}, true);

function openFarPlanet(p) {
  openSheet({}, `
    <div class="sheet-kicker">${p.name} · 筹建中</div>
    <h2 class="sheet-title" id="sheetTitle">下一站：${p.sub}</h2>
    <p class="sheet-story">这颗星球还在建造。它对应完整问卷里的「${p.sub}」部分，你现在就可以先去那里回答，进度会和这颗星球共用。</p>
    <div class="sheet-actions">
      <button class="btn btn-ghost" type="button" data-action="close">回到星球</button>
      <a class="btn btn-primary" href="${FULL_URL}">去完整问卷</a>
    </div>
  `);
}

function openObject(id) {
  if (SCORE_SCENES[id]) openScore(id);
  else if (id === "vine") {
    if (life.completed.includes("coreProblem") && life.problem) showProblemResult(false);
    else openProblem();
  } else if (id === "sign") openDiary();
}

function goTo(id) {
  walkWaypoints = null;
  if (cam.mode === "intro" || cam.mode === "overview") setFollow();
  const obj = objects[id];
  if (!obj) return;
  player.groundTarget = null;
  if (player.dir.angleTo(obj.dir) <= obj.reach + 0.02) {
    openObject(id);
    return;
  }
  autoTarget = id;
}

// ---------- postcard ----------

// One phrase per dashboard item for its best and worst state; the postcard title pairs the brightest
// spot with the one still waiting, so every card reads differently.
const CARD_PHRASES = {
  health: ["泉水泛着涟漪", "泉水映着云"],
  work: ["风车转得有些急", "风车慢了下来"],
  play: ["晚霞还在路上", "晚霞铺满了天"],
  love: ["灯火还在等你", "灯火连成一串"]
};

function cardTitle() {
  const sorted = sortedScores();
  const high = sorted[sorted.length - 1];
  const low = sorted[0];
  if (high.score - low.score < 2) return high.score >= 6 ? ["此刻的小星球，", "四处都有光"] : ["我的小星球，", "在慢慢攒力气"];
  if (high.score <= 4) return ["给这颗星球", "一点休息的时间"];
  if (low.score >= 7) return ["小小的星球", "处处都有光"];
  return [`${CARD_PHRASES[high.key][1]}，`, CARD_PHRASES[low.key][0]];
}

// Render a portrait directly from the user's world. Only the public score fields enter the graphic.
function makePostcard(linkText = SHARE_HOST, style = "paper") {
  return capturePostcard(linkText)(style);
}

function capturePostcard(linkText = SHARE_HOST) {
  const W = 1080, H = 1440;
  const shotCam = camera.clone();
  shotCam.clearViewOffset();
  shotCam.position.copy(coverDirection).multiplyScalar(distanceFor(15.5 * H / W));
  shotCam.up.copy(coverUp);
  shotCam.lookAt(0, 0, 0);
  applyView(shotCam, W / H);
  shotCam.setViewOffset(W, H, 0, -20, W, H);
  // Pose on the central path for the print, then resume exactly where the visitor was.
  const { position, quaternion } = traveler.group;
  const from = position.clone();
  const facing = quaternion.clone();
  const forward = tangentToward(POLE, objects.spring.dir);
  const side = new THREE.Vector3().crossVectors(POLE, forward);
  let card;
  motes.stop();
  const hidden = [letter.card, letter.fly].filter(m=>m.visible);
  hidden.forEach(m=>m.visible=false);
  try {
    position.copy(POLE).multiplyScalar(surfaceRadius(POLE) - .01);
    quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, POLE, forward));
    card = world.snapshot(shotCam, W, H);
  } finally {
    position.copy(from);
    quaternion.copy(facing);
    hidden.forEach(m=>m.visible=true);
  }
  const icons = document.querySelectorAll(".intro-stops svg path");
  return preparePrint(card, {
    title: cardTitle(), code: planet.code, linkText,
    marks: dashboardItems.map(({key, label}, i) => ({
      label, score: Number(life.answers.dashboard[key]), icon: icons[i].getAttribute("d")
    }))
  });
}

// Every confirmed answer gets a visible and audible result on its object, and the traveler hops.
function celebrate(id, score) {
  if (!reduceMotion.matches) {
    world.celebrate(id);
    if (id !== "bench" && id !== "sign") react.hop = clockNow;
    motes.emit(id, clockNow);
  }
  sound.reply(id, score);
}

// ---------- camera modes ----------

function setFollow() {
  cancelFinale();
  document.body.classList.remove("is-intro");
  if (cam.mode === "intro") {
    // Landing: hold wide for a beat, then dive, and squash the traveler on touchdown.
    cam.dive = reduceMotion.matches ? -10 : clockNow;
    react.land = cam.dive + 1.15;
    // Land facing the first unvisited stop, with the camera behind, so the next step is in view.
    const first = objects[nextQuest()?.id];
    if (first) {
      const face = tangentToward(player.dir, first.dir);
      if (face.lengthSq() > 0.5) {
        player.facing.copy(face);
        camForward.copy(face);
      }
    }
    if (!reduceMotion.matches) {
      document.body.classList.add("is-landing");
      sound.whoosh();
      setTimeout(() => document.body.classList.remove("is-landing"), 1300);
    }
  }
  cam.mode = "follow";
  document.body.classList.remove("is-overview");
  els.overviewBtn.textContent = "看全貌";
  els.intro.classList.add("is-hidden");
}

function setOverview() {
  closeSheet();
  cam.mode = "overview";
  document.body.classList.add("is-overview");
  autoTarget = null;
  const p = player.dir.clone().add(SUN.clone().multiplyScalar(0.2)).normalize();
  orbit.yaw = Math.atan2(p.x, p.z);
  orbit.pitch = THREE.MathUtils.clamp(Math.asin(p.y), 0.35, 0.8);
  els.overviewBtn.textContent = "回到地面";
}

function renderSoundButton() {
  els.soundBtn.textContent = sound.muted ? "声音 关" : "声音 开";
  els.soundBtn.setAttribute("aria-pressed", String(!sound.muted));
}

els.soundBtn.addEventListener("click", () => {
  sound.start();
  sound.toggleMute();
  renderSoundButton();
});
renderSoundButton();

if (new URLSearchParams(location.search).get("host") === "xhs") {
  document.documentElement.classList.add("in-host");
}

els.overviewBtn.addEventListener("click", () => {
  if (cam.mode === "overview") setFollow();
  else setOverview();
});

// A returning visitor is recognised: the intro says where they left off instead of explaining again.
function renderIntro() {
  const done = QUESTS.filter(q => isDone(q.id)).length;
  els.intro.querySelector(".intro-index").textContent = planet.code;
  if (!done) return;
  const next = nextQuest();
  els.intro.querySelector(".intro-kicker").textContent = "欢迎回来";
  els.intro.querySelector("p").innerHTML = next
    ? `已经走过 ${done} 站，下一站是${next.name}。<br>上次走过的路，星球还记得。`
    : life.answers.dashboard.note?.trim()
      ? "邮筒里，有一张你寄来的明信片。<br>翻到背面，读读那天留给自己的话。"
      : "你的小星球还在这里。<br>重看那天的风景，或给自己写一封信。";
  els.startBtn.textContent = next ? "接着走" : "看明信片";
  els.intro.querySelector("small").textContent = next ? "沿着上次的小路继续走" : "6 个小站都走过了 · 随时可以改";
}

// The sheet is pinned to the bottom of the layout viewport; on iOS the keyboard covers that edge
// without resizing it, so lift the sheet by the keyboard's height while one is up.
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fitSheet = () => {
    const keyboard = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    els.sheet.classList.toggle("keyboard-open", keyboard > 80);
    els.sheet.style.bottom = keyboard > 80 ? `${keyboard}px` : "";
    els.sheet.style.maxHeight = keyboard > 80 ? `${Math.max(0, vv.height - 12)}px` : "";
  };
  vv.addEventListener("resize", fitSheet);
  vv.addEventListener("scroll", fitSheet);
}

function land(guided) {
  const keyboard = document.activeElement?.matches(":focus-visible");
  sound.start();
  setFollow();
  if (guided && new URLSearchParams(location.search).get("walk") === "workshop") {
    player.dir.copy(dirAt(31, 265));
    tangentToward(player.dir, objects.workshop.dir, camForward);
    player.facing.copy(camForward);
    goTo("workshop");
    walkWaypoints = [dirAt(31, 247), dirAt(33, 227), dirAt(33, 206)];
    return;
  }
  els.hint.style.opacity = guided || !nextQuest() ? "0" : "1";
  const next = nextQuest();
  if (guided && !next) {
    els.routeNext.focus({ preventScroll: true });
    showPostcard();
  } else if (guided) {
    if (keyboard) els.routeNext.focus({ preventScroll: true });
    goTo(next.id);
  } else {
    if (keyboard) els.questHead.focus({ preventScroll: true });
  }
}
els.startBtn.addEventListener("click", () => land(true));
els.freeExplore.addEventListener("click", () => land(false));

// Measure the space left for both subjects, including the host app and software keyboard.
const sideSheet = matchMedia("(min-width: 900px) and (min-aspect-ratio: 6/5), (max-height: 550px) and (min-width: 620px)");
function focusInsets() {
  if (replay) return { top: Math.max(12, els.questCard.parentElement.offsetTop), bottom: innerHeight * .21, right: 0 };
  if (!sheetState) return { top: 0, bottom: 0, right: 0 };
  const top = Math.max(12, els.questCard.parentElement.offsetTop);
  if (els.sheet.classList.contains("is-print")) return { top, bottom: 0, right: 0 };
  if (sideSheet.matches) return { top, bottom: 0, right: innerWidth - els.sheet.offsetLeft };
  return { top, bottom: innerHeight - els.sheet.offsetTop, right: 0 };
}
const desired = { dir: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(), view: 18 };
// Camera elevation above the ground plane: the classic isometric angle, a little steeper.
const ELEVATION = THREE.MathUtils.degToRad(20);

let lastShot = "intro";
let cutTime = -10;
function updateCamera(dt, time, snap = false) {
  const inset = focusInsets();
  const up = player.dir;
  const base = tmpV.copy(up).multiplyScalar(surfaceRadius(up));
  if (twilight.active) {
    const n = objects.bench.dir;
    const swing = reduceMotion.matches ? 0 : Math.sin(twilight.time*.21)*.092;
    const away = tangentToward(n, SUN).negate().applyAxisAngle(n,-.47+swing+twilight.position*.18);
    const angle = .141;
    desired.dir.copy(n).multiplyScalar(Math.sin(angle)).addScaledVector(away, Math.cos(angle));
    desired.up.copy(n);
    desired.look.copy(n).multiplyScalar(R+1.02);
    desired.view = Math.max(3.38, Math.min(5.6, 2.5*innerHeight/innerWidth));
  } else if (replay?.wide) {
    const t = reduceMotion.matches ? .5 : THREE.MathUtils.smoothstep(replay.elapsed % SHOT_SECONDS, 0, SHOT_SECONDS);
    desired.dir.copy(coverDirection).applyAxisAngle(POLE, (t - .5) * .18);
    desired.look.set(0, 0, 0);
    desired.up.copy(coverUp);
    desired.view = viewHeightFor(14.8, 12.2) * (.86 + .16 * t);
  } else if (cam.mode === "intro") {
    desired.dir.copy(coverDirection).applyAxisAngle(POLE, reduceMotion.matches ? 0 : Math.sin(time * 0.16) * 0.09);
    desired.look.set(0, 0, 0);
    desired.up.copy(coverUp);
    desired.view = coverFrame.view;
  } else if (cam.mode === "overview") {
    if (time < (cam.spinUntil ?? 0)) orbit.yaw += dt * .32 * Math.sin(Math.PI * (cam.spinUntil - time) / 3.2);
    orbitDirection(desired.dir);
    desired.look.set(0, 0, 0);
    desired.up.set(0, 1, 0);
    desired.view = viewHeightFor(12.5 * orbit.scale, 12.8 * orbit.scale);
  } else if (cam.mode === "focus" && objects[cam.focusId]) {
    const obj = objects[cam.focusId];
    const od = obj.dir;
    const objPos = od.clone().multiplyScalar(R);
    let away;
    if (obj.id === "bench") {
      // Keep the seat and sky in frame regardless of the direction of approach.
      away = tangentToward(od, SUN).negate().applyAxisAngle(od, -0.56);
    } else if (obj.id === "sign") {
      away = new THREE.Vector3(-.54,0,.842).normalize().applyQuaternion(obj.parts[0].quaternion);
    } else if (obj.front) {
      // The traveler steps to one side (see standSpot); the camera swings to the other.
      const side = new THREE.Vector3().crossVectors(od, obj.front).normalize();
      const angle = replay && obj.id === "workshop" ? .47 : .75;
      away = obj.front.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, -Math.sin(angle)).normalize();
    } else {
      away = tangentToward(od, player.dir);
      if (away.lengthSq() < 0.5) away.copy(camForward).negate();
      // Look from the far side, slightly off-axis, so the traveler stands facing the object in frame.
      away.applyAxisAngle(od, 2.4);
    }
    // The bench is about the sky, so that stop looks up from low down and lets the sky fill the frame.
    const elevation = obj.id === "bench" ? THREE.MathUtils.degToRad(7)
      : obj.id === "workshop" ? THREE.MathUtils.degToRad(replay ? 14 : 19)
      : obj.id === "spring" ? THREE.MathUtils.degToRad(replay ? 25 : 28)
      : obj.id === "lanterns" || obj.id === "sign" ? THREE.MathUtils.degToRad(14) : ELEVATION;
    desired.dir.copy(od).multiplyScalar(Math.sin(elevation)).addScaledVector(away, Math.cos(elevation));
    desired.look.copy(objPos).addScaledVector(od, (obj.id === "bench" ? 1.4 : 0.5) * obj.focus);
    desired.up.copy(od);
    // Frame the object and the traveler together: aim between them and widen to fit both.
    const travelerPos = traveler.group.position;
    // Only when the traveler is actually standing nearby; otherwise frame the object alone.
    const near = travelerPos.distanceTo(objPos) < 2.6;
    const gap = near ? travelerPos.distanceTo(objPos) : 0;
    if (near) {
      const weight = replay && obj.front ? (obj.id === "lanterns" ? .42 : .36) : .3;
      desired.look.lerp(tmpV.copy(travelerPos).addScaledVector(od, 0.5), weight);
    }
    const freeH = Math.max(96, innerHeight - inset.bottom - inset.top);
    const freeW = innerWidth - inset.right;
    const fit = Math.max(2.9 * obj.focus, gap * 1.7 + 1.15);
    desired.view = Math.max(fit * 1.08 * innerHeight / freeW, fit * .97 * innerHeight / freeH);
    if (replay) {
      const t = reduceMotion.matches ? .5 : THREE.MathUtils.smoothstep(replay.elapsed % SHOT_SECONDS, 0, SHOT_SECONDS);
      desired.dir.applyAxisAngle(od, (t - .5) * (obj.id === "bench" ? .14 : .3));
      const scale = obj.id === "lanterns" ? 1.025 : obj.id === "spring" || obj.id === "workshop" ? .934 : 1;
      desired.view *= scale - t * .104;
    }
    if (obj.id==="sign" && !reduceMotion.matches && (sheetState?.sending || replay)) {
      const age = replay ? replay.elapsed % SHOT_SECONDS : sheetState.sending.elapsed;
      const k = THREE.MathUtils.smootherstep(age,0,.57);
      desired.view *= 1 - k*.32;
      desired.look.lerp(objPos.clone().addScaledVector(od,.68),k*.18);
    }
    const punch = (time - react.hop) / 0.6;
    if (punch > 0 && punch < 1) desired.view *= 1 - Math.sin(punch * Math.PI) * 0.08;
  } else {
    const approachingMill = autoTarget === "workshop";
    const elevation = THREE.MathUtils.degToRad(approachingMill ? 15 : 27);
    desired.dir.copy(up).multiplyScalar(Math.sin(elevation)).addScaledVector(camForward, -Math.cos(elevation));
    // Look past the traveler's shoulder so the roof and its sign stay in view.
    desired.dir.applyAxisAngle(up, approachingMill ? 0.36 : 0.24);
    desired.look.copy(base).addScaledVector(up, approachingMill ? 0.77 : 0.65).addScaledVector(camForward, approachingMill ? 1.1 : 0.86);
    desired.up.copy(up);
    desired.view = viewHeightFor(4.15 * cam.zoom, 3.7 * cam.zoom);
  }
  // Dive: a short anticipation (the wide view eases out a little), then a slower, smooth descent.
  const diveT = time - (cam.dive ?? -10);
  if (!cam.landed && cam.dive >= 0 && diveT >= 1.15) {
    cam.landed = true;
    if (diveT < 1.6) sound.land();
  }
  if (diveT < 0.3 && cam.mode === "follow") {
    desired.dir.copy(cam.dir);
    desired.look.set(0, 0, 0);
    desired.up.copy(coverUp);
    desired.view = coverFrame.view * 1.06;
  }
  const atMill = (cam.mode === "follow" && autoTarget === "workshop")
    || (cam.mode === "focus" && cam.focusId === "workshop");
  world.setVillageHorizon(atMill, replay || snap || reduceMotion.matches ? 10 : dt);
  // A director (used by the promo renderer) may take over the framing; it gets the same smoothing.
  if (cam.director) cam.director(desired, time);
  // Ramp into a new shot, then track its moving target with exponential damping.
  // Never queue tweens: a second tap can redirect the lens on the next frame.
  const shot = cam.mode === "focus" ? cam.focusId
    : cam.mode === "follow" && diveT < .3 ? "hold" : cam.mode;
  if (shot !== lastShot) { lastShot = shot; cutTime = time; }
  const instant = !cam.director && (snap || replay || reduceMotion.matches);
  const onBench = shot === "bench" || benchGaze > .03;
  const approach = THREE.MathUtils.smoothstep(time - cutTime + dt, 0, onBench ? .48 : .32);
  const rate = onBench ? 2.15 : cam.mode === "follow" && diveT > 1.55 ? 7 : 4.3;
  const k = instant ? 1 : 1 - Math.exp(-dt * (cam.director ? cam.directorRate ?? 3 : rate * approach));
  if (cam.director) {
    cam.dir.lerp(desired.dir, k).normalize();
    cam.up.lerp(desired.up, k).normalize();
  } else turnCamera(cam, desired, k);
  cam.look.lerp(desired.look, k);
  cam.view += (desired.view - cam.view) * k;
  camera.position.copy(cam.look).addScaledVector(cam.dir, distanceFor(cam.view));
  // Keep the lens outside the planet while it travels between modes.
  if (camera.position.length() < R + 0.5) camera.position.setLength(R + 0.5);
  camera.up.copy(cam.up);
  camera.lookAt(cam.look);
  applyView(camera, window.innerWidth / window.innerHeight);
  // While a sheet is open, shift the projection so the scene centres in the space above it.
  const onCover = cam.mode === "intro" || shot === "hold";
  const targetOffset = twilight.active ? 0 : onCover ? coverFrame.offset : sheetState ? (inset.bottom - inset.top) / 2 : 0;
  const shift = instant ? 1 : 1 - Math.exp(-dt * 6);
  cam.offset += (targetOffset - cam.offset) * shift;
  cam.offsetX += ((twilight.active ? 0 : onCover ? coverFrame.offsetX : inset.right / 2) - cam.offsetX) * shift;
  world.setNearCull(cam.mode === "focus" && !replay?.wide ? cam.dir : null, cam.look, cam.focusId === "workshop" ? traveler.group.position : null);
  if (Math.abs(cam.offset) > 0.5 || Math.abs(cam.offsetX) > 0.5) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.setViewOffset(w, h, cam.offsetX, cam.offset, w, h);
  } else if (camera.view?.enabled) {
    camera.clearViewOffset();
  }
}

// ---------- player ----------

function resolveCollisions() {
  world.blockers.forEach(b => {
    if (player.sitting && b.dir === objects.bench.dir) return;
    const angle = player.dir.angleTo(b.dir);
    if (angle < b.radius) {
      const t = tangentToward(b.dir, player.dir);
      if (t.lengthSq() < 0.5) return;
      player.dir.copy(b.dir).multiplyScalar(Math.cos(b.radius)).addScaledVector(t, Math.sin(b.radius)).normalize();
    }
  });
}

function movePlayer(moveDir, distance) {
  const axis = new THREE.Vector3().crossVectors(player.dir, moveDir);
  if (axis.lengthSq() < 1e-8) return;
  axis.normalize();
  tmpQ.setFromAxisAngle(axis, distance / R);
  player.dir.applyQuaternion(tmpQ).normalize();
  camForward.applyQuaternion(tmpQ);
  player.facing.applyQuaternion(tmpQ);
  resolveCollisions();
  reproject(camForward, player.dir);
  reproject(player.facing, player.dir);
}

const moveDir = new THREE.Vector3();
const right = new THREE.Vector3();

const poseTraveler = createActing(traveler, player, react, reduceMotion);
const previousDir = new THREE.Vector3();
const turnSide = new THREE.Vector3();

// A signed arc also turns correctly when the new heading is exactly behind us.
function turnTraveler(toward, amount) {
  if (toward.lengthSq() < .5) return;
  turnSide.crossVectors(player.dir, player.facing);
  const angle = Math.atan2(turnSide.dot(toward), player.facing.dot(toward));
  player.facing.applyAxisAngle(player.dir, angle * amount);
  reproject(player.facing, player.dir);
}

function updatePlayer(dt, time) {
  if (player.sitting) {
    player.speed = 0;
    poseTraveler(dt, time, objects.bench);
    updateNearby();
    return;
  }

  let ix = input.x;
  let iy = input.y;
  if (input.keys.has("KeyA") || input.keys.has("ArrowLeft")) ix -= 1;
  if (input.keys.has("KeyD") || input.keys.has("ArrowRight")) ix += 1;
  if (input.keys.has("KeyW") || input.keys.has("ArrowUp")) iy += 1;
  if (input.keys.has("KeyS") || input.keys.has("ArrowDown")) iy -= 1;
  if (input.keys.has("KeyQ")) rotateView(-dt * 1.8);
  if (input.keys.has("KeyE")) rotateView(dt * 1.8);
  const mag = Math.min(1, Math.hypot(ix, iy));
  const canMove = cam.mode === "follow" && !sheetState;
  let speed = 0;

  if (canMove && mag > 0.05) {
    autoTarget = null;
    player.groundTarget = null;
    right.crossVectors(camForward, player.dir);
    moveDir.copy(right).multiplyScalar(ix).addScaledVector(camForward, iy).normalize();
    speed = 2.0 * mag;
  } else if (sheetState && player.standTarget) {
    // Step aside while a sheet is open, then turn to face the object.
    player.standTime -= dt;
    if (player.dir.angleTo(player.standTarget) > (cam.focusId === "sign" ? .0003 : .01) && player.standTime > 0) {
      tangentToward(player.dir, player.standTarget, moveDir);
      if (cam.focusId === "sign") {
        // Walk around the post when approaching from the opposite side.
        // Aiming through its centre would leave the hand outside the slot.
        const post = objects.sign;
        const towardPost = tangentToward(player.dir, post.dir, right);
        const angle = player.dir.angleTo(post.dir);
        if (angle * R < .54 && moveDir.dot(towardPost) > .36) {
          right.crossVectors(player.dir, towardPost).normalize();
          if (right.dot(moveDir)<0) right.negate();
          moveDir.copy(right);
        }
      }
      speed = 1.5;
    } else {
      player.standTarget = null;
    }
  } else if (canMove && autoTarget && time - (cam.dive ?? -10) > .83) {
    const obj = objects[autoTarget];
    const onWalk = autoTarget === "workshop" && walkWaypoints;
    if (onWalk?.length && player.dir.angleTo(onWalk[0]) < 0.028) onWalk.shift();
    tangentToward(player.dir, onWalk?.[0] || obj.dir, moveDir);
    speed = onWalk ? 0.28 : 2.15;
    if (player.dir.angleTo(obj.dir) <= obj.reach) {
      const id = autoTarget;
      autoTarget = null;
      speed = 0;
      openObject(id);
      // The bench just set its own seated transform. Keep it on this very
      // frame instead of immediately snapping to a standing pose for one tick.
      if (player.sitting) {
        player.speed = 0;
        poseTraveler(dt, time, objects.bench);
        updateNearby();
        return;
      }
    } else {
      const lookAhead = onWalk ? tangentToward(player.dir, obj.dir) : moveDir;
      camForward.lerp(lookAhead, 1 - Math.exp(-dt * 1.5));
      reproject(camForward, player.dir);
    }
  } else if (canMove && player.groundTarget) {
    tangentToward(player.dir, player.groundTarget, moveDir);
    speed = 2.0;
    if (player.dir.angleTo(player.groundTarget) < 0.03) player.groundTarget = null;
  }

  if (sheetState && !player.standTarget && player.lookTarget) {
    turnTraveler(tangentToward(player.dir, player.lookTarget, right), 1 - Math.exp(-dt * 6));
  }

  let distance = 0;
  if (speed > 0) {
    previousDir.copy(player.dir);
    movePlayer(moveDir, Math.min(speed * dt, player.standTarget ? player.dir.angleTo(player.standTarget) * R : Infinity));
    distance = previousDir.angleTo(player.dir) * R;
    turnTraveler(tangentToward(previousDir, player.dir, right), 1 - Math.exp(-dt * 12));
    els.hint.style.opacity = "0";
  }
  // Drive the gait by actual surface travel after collision resolution. A
  // blocked traveler stops stepping instead of kicking up dust on the spot.
  const measured = dt > 0 ? Math.min(speed, distance / dt) : 0;
  player.speed += (measured - player.speed) * (1 - Math.exp(-dt * 14));
  const up = player.dir;
  tmpM.makeBasis(right.crossVectors(up, player.facing), up, player.facing);
  traveler.group.quaternion.setFromRotationMatrix(tmpM);
  traveler.group.position.copy(up).multiplyScalar(surfaceRadius(up) - .01);

  const phase = player.phase;
  const stepLength = .15 + .425 * Math.min(1, measured / 2.15);
  player.phase += Math.min(distance, speed * dt) * Math.PI / stepLength;
  if (measured > .35 && Math.sign(Math.cos(phase)) !== Math.sign(Math.cos(player.phase))) {
    if (!reduceMotion.matches) world.kickDust(traveler.group.position, player.dir);
    sound.step();
  }
  const target = cam.mode === "focus" && !replay?.wide ? objects[cam.focusId] : null;
  poseTraveler(dt, time, target);
  updateNearby();
}

function updateNearby() {
  if (cam.mode !== "follow" || sheetState || autoTarget) {
    els.interactBtn.hidden = true;
    lastNearId = null;
    return;
  }
  let best = null;
  let bestAngle = Infinity;
  Object.values(objects).forEach(obj => {
    const angle = player.dir.angleTo(obj.dir);
    if (angle < obj.reach + 0.12 && angle < bestAngle) {
      best = obj;
      bestAngle = angle;
    }
  });
  if (best?.id !== lastNearId) {
    lastNearId = best?.id || null;
    els.interactBtn.hidden = !best;
    if (best) els.interactBtn.textContent = `查看${QUESTS.find(q => q.id === best.id).name}`;
  }
}

els.interactBtn.addEventListener("click", () => {
  if (lastNearId) openObject(lastNearId);
});

function rotateView(angle) {
  if (cam.mode === "overview" || cam.mode === "intro") {
    orbit.yaw -= angle;
    return;
  }
  camForward.applyAxisAngle(player.dir, -angle);
  reproject(camForward, player.dir);
}

// ---------- labels ----------

const labelPos = new THREE.Vector3();

function occludedByPlanet(point) {
  const from = camera.position;
  const d = tmpV.copy(point).sub(from);
  const t = THREE.MathUtils.clamp(-from.dot(d) / d.lengthSq(), 0, 1);
  return from.clone().addScaledVector(d, t).length() < R * 0.98;
}

function updateLabels() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (twilight.active || sheetState || cam.mode === "intro") {
    labelEls.forEach(({ el }) => { el.style.opacity = "0"; });
    return;
  }
  const nextId = nextQuest()?.id;
  const panel = els.questCard.getBoundingClientRect();
  const bound = els.routeDock.hidden ? h : els.routeDock.getBoundingClientRect().top;
  const center = cam.mode === "overview" ? new THREE.Vector3().project(camera) : null;
  const candidates = labelEls.map(label => {
    const onMillWalk = autoTarget === "workshop" && walkWaypoints;
    let visible = !onMillWalk || label.id === "workshop";
    if (label.far) {
      const p = farPlanets.find(item => item.id === label.id);
      if (!p.group.visible) visible = false;
      labelPos.copy(p.group.position).add(new THREE.Vector3(0, p.r + 1.2, 0));
    } else {
      const obj = objects[label.id];
      labelPos.copy(obj.dir).multiplyScalar(R + obj.labelHeight);
      if (cam.mode === "follow" && label.id === lastNearId) visible = false;
    }
    if (visible && occludedByPlanet(labelPos)) visible = false;
    const projected = labelPos.clone().project(camera);
    if (projected.z > 1) visible = false;
    let sx = (projected.x * 0.5 + 0.5) * w;
    let sy = (-projected.y * 0.5 + 0.5) * h;
    // Offset labels radially in screen space, including after the globe rotates.
    // The anchor sits at the bottom of each label, so allow extra room below.
    if (center && !label.far) {
      const dx = (projected.x - center.x) * w * .5;
      const dy = (center.y - projected.y) * h * .5;
      const radius = Math.max(16,Math.hypot(dx,dy));
      const pad = label.el.offsetWidth * .5 + 6;
      sx = THREE.MathUtils.clamp(sx + dx/radius * 28, pad, w-pad);
      sy += dy/radius * 15 + Math.max(0,dy/radius) * label.el.offsetHeight;
    }
    // Keep labels clear of the HUD at the top and fully on screen; hide rather than clip.
    const half = label.el.offsetWidth * .5 + 5;
    const height = label.el.offsetHeight + 6;
    if (sx < half || sx > w - half || sy - height < panel.top + 46 || sy > bound - 5
      || (sx - half < panel.right && sy - height < panel.bottom)) visible = false;
    const rank = label.far ? 0
      : label.id === nextId ? 5
        : label.id === lastNearId ? 4
          : isDone(label.id) ? 1 : 3;
    return { label, visible, sx, sy, rank, half, height };
  });
  candidates.sort((a, b) => b.rank - a.rank);
  const placed = [];
  candidates.forEach(item => {
    if (item.visible && placed.some(other => Math.abs(other.sx - item.sx) < item.half + other.half
      && item.sy > other.sy - other.height && other.sy > item.sy - item.height)) {
      item.visible = false;
    }
    if (item.visible) placed.push(item);
    item.label.el.style.opacity = item.visible ? (item.label.el.classList.contains("is-locked") ? "0.95" : "1") : "0";
    if (item.visible) {
      item.label.el.style.transform = `translate(${item.sx}px, ${item.sy}px) translate(-50%, -100%)`;
    }
  });
}

// ---------- pointer / keyboard ----------

const raycaster = new THREE.Raycaster();
const hitList = [];
const hitOwner = new Map();
Object.values(objects).forEach(obj => obj.hit.forEach(mesh => { hitList.push(mesh); hitOwner.set(mesh, { type: "object", id: obj.id }); }));
farPlanets.forEach(p => p.hit.forEach(mesh => { hitList.push(mesh); hitOwner.set(mesh, { type: "far", planet: p }); }));

function handleTap(clientX, clientY) {
  // Labels stay pointer-events:none so dragging still rotates the view; hit-test their boxes here.
  let nearest = null;
  let gap = Infinity;
  for (const label of labelEls) {
    if (label.far || label.el.style.opacity === "0") continue;
    const r = label.el.getBoundingClientRect();
    // A 44px touch area without larger pills. Prefer a direct hit to
    // any neighbour's extended area when the two overlap.
    const dx = Math.abs(clientX - (r.left + r.right) / 2);
    const dy = Math.abs(clientY - (r.top + r.bottom) / 2);
    if (dx > Math.max(22, r.width / 2) || dy > Math.max(22, r.height / 2)) continue;
    const d = Math.hypot(Math.max(0, dx - r.width / 2), Math.max(0, dy - r.height / 2));
    if (d < gap) { nearest = label.id; gap = d; }
  }
  if (nearest) { goTo(nearest); return; }
  const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(hitList, false).find(item => {
    const owner = hitOwner.get(item.object);
    return owner.type === "object" || owner.planet.group.visible;
  });
  if (hit) {
    const owner = hitOwner.get(hit.object);
    if (owner.type === "object") goTo(owner.id);
    else openFarPlanet(owner.planet);
    return;
  }
  // Soft screen-space proximity: a near miss on a prop still counts as a tap on it.
  let best = null;
  let bestDist = 48;
  Object.values(objects).forEach(obj => {
    const p = obj.dir.clone().multiplyScalar(R + obj.labelHeight * 0.35).project(camera);
    if (p.z > 1) return;
    const sx = (p.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-p.y * 0.5 + 0.5) * window.innerHeight;
    const d = Math.hypot(sx - clientX, sy - clientY);
    if (d < bestDist) { best = obj; bestDist = d; }
  });
  if (best) {
    goTo(best.id);
    return;
  }
  // Analytic hit on the planet sphere: walk to that point.
  if (cam.mode !== "follow" || sheetState) return;
  const origin = raycaster.ray.origin;
  const dir = raycaster.ray.direction;
  const b = origin.dot(dir);
  const c = origin.lengthSq() - R * R;
  const disc = b * b - c;
  if (disc < 0) return;
  const t = -b - Math.sqrt(disc);
  if (t < 0) return;
  player.groundTarget = origin.clone().addScaledVector(dir, t).normalize();
  autoTarget = null;
}

const pointers = new Map();
let joystickId = null;
let stickCandidate = null;
let joystickOrigin = { x: 0, y: 0 };
let pinchStart = null;
const STICK_SLOP = 10;

function stickZone(event) {
  return event.pointerType !== "mouse"
    && cam.mode === "follow"
    && event.clientX < window.innerWidth * 0.45
    && event.clientY > window.innerHeight * 0.3;
}

function hideStick() {
  joystickId = null;
  stickCandidate = null;
  input.x = 0;
  input.y = 0;
  els.joystick.style.display = "none";
  els.joystickKnob.style.transform = "translate(0, 0)";
}

els.canvas.addEventListener("pointerdown", event => {
  if (cam.mode === "intro") return;
  try {
    els.canvas.setPointerCapture(event.pointerId);
  } catch (error) {
    // Synthetic or already-released pointers can't be captured; dragging still works without it.
  }
  const p = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, time: performance.now(), moved: 0 };
  pointers.set(event.pointerId, p);
  // A second finger means pinch or two-handed tap, never navigation.
  if (pointers.size > 1) pointers.forEach(pointer => { pointer.multi = true; });
  // Claim the corner, but don't walk yet: a tap that barely moves still has to open a label.
  if (joystickId === null && stickCandidate === null && stickZone(event)) {
    stickCandidate = event.pointerId;
    joystickOrigin = { x: event.clientX, y: event.clientY };
  }
  const held = new Set([joystickId, stickCandidate]);
  const touches = [...pointers.entries()].filter(([id]) => !held.has(id));
  if (touches.length === 2) {
    const [a, b] = touches.map(([, value]) => value);
    pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: cam.zoom, orbitScale: orbit.scale };
  }
});

els.canvas.addEventListener("pointermove", event => {
  const p = pointers.get(event.pointerId);
  if (!p) return;
  const dx = event.clientX - p.x;
  const dy = event.clientY - p.y;
  p.x = event.clientX;
  p.y = event.clientY;
  p.moved = Math.max(p.moved, Math.hypot(event.clientX - p.startX, event.clientY - p.startY));
  if (event.pointerId === stickCandidate && p.moved < STICK_SLOP) return;
  if (event.pointerId === stickCandidate) {
    joystickId = stickCandidate;
    stickCandidate = null;
    els.joystick.style.display = "block";
    els.joystick.style.left = `${joystickOrigin.x}px`;
    els.joystick.style.top = `${joystickOrigin.y}px`;
  }
  if (event.pointerId === joystickId) {
    if (p.moved < 10) return;
    const max = 50;
    let jx = event.clientX - joystickOrigin.x;
    let jy = event.clientY - joystickOrigin.y;
    const len = Math.hypot(jx, jy);
    const clamped = Math.min(len, max);
    const ux = len > 0 ? jx / len : 0;
    const uy = len > 0 ? jy / len : 0;
    els.joystickKnob.style.transform = `translate(${ux * clamped}px, ${uy * clamped}px)`;
    const mag = len <= STICK_SLOP ? 0 : (clamped - STICK_SLOP) / (max - STICK_SLOP);
    input.x = ux * mag;
    input.y = -uy * mag;
    return;
  }
  const held = new Set([joystickId, stickCandidate]);
  const others = [...pointers.entries()].filter(([id]) => !held.has(id));
  if (others.length === 2 && pinchStart) {
    const [a, b] = others.map(([, value]) => value);
    const ratio = pinchStart.dist / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
    cam.zoom = THREE.MathUtils.clamp(pinchStart.zoom * ratio, 0.6, 1.8);
    orbit.scale = THREE.MathUtils.clamp(pinchStart.orbitScale * ratio, 0.6, 1.5);
    return;
  }
  if (sheetState) return;
  rotateView(dx * 0.006);
  if (cam.mode === "overview" || cam.mode === "intro") {
    orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * 0.004, 0.05, 1.3);
  }
});

function endPointer(event) {
  const p = pointers.get(event.pointerId);
  pointers.delete(event.pointerId);
  if (event.pointerId === joystickId) {
    hideStick();
    return;
  }
  if (event.pointerId === stickCandidate) stickCandidate = null;
  if (pointers.size < 2) pinchStart = null;
  if (p && !p.multi && event.type === "pointerup" && p.moved < STICK_SLOP && performance.now() - p.time < 400 && !sheetState) {
    handleTap(event.clientX, event.clientY);
  }
}

els.canvas.addEventListener("pointerup", endPointer);
els.canvas.addEventListener("pointercancel", endPointer);

els.canvas.addEventListener("wheel", event => {
  event.preventDefault();
  if (cam.mode === "intro") return;
  const f = Math.exp(event.deltaY * 0.001);
  cam.zoom = THREE.MathUtils.clamp(cam.zoom * f, 0.6, 1.8);
  orbit.scale = THREE.MathUtils.clamp(orbit.scale * f, 0.6, 1.5);
}, { passive: false });

window.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.target.closest?.("textarea, input, [contenteditable]")) return;
  if (event.target.closest?.("button, a") && ["Space", "Enter"].includes(event.code)) return;
  if (event.code === "Escape") {
    closeSheet();
    return;
  }
  if ((event.code === "Enter" || event.code === "Space") && !sheetState) {
    if (cam.mode === "intro") {
      land(true);
    }
    else if (lastNearId) openObject(lastNearId);
    event.preventDefault();
    return;
  }
  if (!sheetState) input.keys.add(event.code);
});

window.addEventListener("keyup", event => input.keys.delete(event.code));
window.addEventListener("blur", () => input.keys.clear());

// The bench can be visited from the cover or while answering question three.
// Preserve both an unfinished slider value and the visitor's location.
let restState;
function placeAtDusk(enter) {
  coverPage = cam.mode === "intro" ? 1 : 0;
  world.setCoverPage(coverPage);
  world.setChapter(enter || cam.mode === "focus" ? "bench" : null,10);
  updateBenchGaze(true);
  updateCamera(0,clockNow,true);
  updatePlayer(0,clockNow);
  world.snap();
}
const twilight = createTwilight({
  world,sound,reduceMotion,
  toggle() { els.soundBtn.click(); },
  onEnter() {
    const score = document.getElementById("scoreInput");
    restState = {mode:cam.mode, id:cam.focusId, sitting:player.sitting, dir:player.dir.clone(),
      facing:player.facing.clone(), forward:camForward.clone(), preview:sheetState && score ? {play:Number(score.value)} : {}};
    input.keys.clear();
    cam.mode="focus";
    cam.focusId="bench";
    seatOnBench();
    syncWorld({play:9.4});
    placeAtDusk(true);
  },
  onLeave() {
    if (!restState.sitting) standFromBench();
    cam.mode=restState.mode;
    cam.focusId=restState.id;
    player.dir.copy(restState.dir);
    player.facing.copy(restState.facing);
    camForward.copy(restState.forward);
    syncWorld(restState.preview);
    restState=null;
    if (cam.mode==="intro") measureCover();
    placeAtDusk(false);
  },
  takePicture() {
    const portrait=camera.clone();
    portrait.clearViewOffset();
    applyView(portrait,9/16);
    portrait.position.copy(cam.look).addScaledVector(cam.dir,distanceFor(4.58));
    portrait.up.copy(cam.up);
    portrait.lookAt(cam.look);
    return world.snapshot(portrait,1080,1920,true).toDataURL("image/png");
  }
});

// ---------- loop ----------

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  world.setSize(w, h);
  measureCover();
}

window.addEventListener("resize", resize);
resize();

syncWorld();
world.snap();
renderQuests();
renderIntro();

const clock = new THREE.Clock();
let started = false;
let coverPage = 1;

// Measure the frame rate for a few seconds and step effects down on slower phones.
// `?quality=0|1|2` in the URL pins a level instead.
const requestedQuality = new URLSearchParams(location.search).get("quality");
const pinnedQuality = ["0", "1", "2"].includes(requestedQuality);
if (pinnedQuality) world.setQuality(Number(requestedQuality));

const perf = { frames: 0, time: 0, fastWindows: 0, ceiling: 2, promoted: false };

function resetWindow() {
  perf.frames = 0;
  perf.time = 0;
}

// Use sustained frame times to adjust effects. A failed promotion caps this session's tier.
function measure(dt, time) {
  if (pinnedQuality || time < 2.5) return;
  if (document.hidden || dt > 1) {
    resetWindow();
    perf.fastWindows = 0;
    return;
  }
  perf.frames++;
  perf.time += dt;
  if (perf.time < 3) return;
  const fps = perf.frames / perf.time;
  resetWindow();
  const level = world.quality;
  perf.fastWindows = fps > 52 ? perf.fastWindows + 1 : 0;
  if (fps < 40 && level > 0) {
    if (perf.promoted) perf.ceiling = level - 1;
    world.setQuality(fps < 24 ? 0 : level - 1);
    perf.promoted = false;
  } else if (perf.fastWindows >= 2 && level < perf.ceiling) {
    world.setQuality(level + 1);
    perf.promoted = true;
    perf.fastWindows = 0;
  }
}

const focusPoint = new THREE.Vector3();
let benchGaze = 0;
let benchGazeAt = performance.now();

function updateBenchGaze(snap = false) {
  const now = performance.now();
  // Wall time, capped, so a long frame still eases instead of freezing the handoff.
  const dt = Math.min(0.2, Math.max(0, (now - benchGazeAt) / 1000));
  benchGazeAt = now;
  const want = cam.mode === "focus" && cam.focusId === "bench" ? 1 : 0;
  if (snap || replay || reduceMotion.matches) benchGaze = want;
  benchGaze += (want - benchGaze) * (1 - Math.exp(-Math.max(dt, 0.001) * 1.35));
  if (Math.abs(want - benchGaze) < 0.001) benchGaze = want;
  world.setBenchGaze(benchGaze);
}

// Keep the tilt-shift band on whatever the camera is about: the traveler, the open object, or the planet.
function updateFocus() {
  if (cam.mode === "focus" && !replay?.wide && objects[cam.focusId]) focusPoint.copy(objects[cam.focusId].dir).multiplyScalar(R + 0.4);
  else if (cam.mode === "follow") focusPoint.copy(traveler.group.position).addScaledVector(player.dir, 0.5);
  else focusPoint.set(0, 0, 0);
  world.setFocus(THREE.MathUtils.clamp(focusPoint.project(camera).y * 0.5 + 0.5, 0.1, 0.9));
}

function updateSeeThrough() {
  if (!world.setSeeThrough) return;
  if (cam.mode !== "follow" || player.sitting) {
    world.setSeeThrough(0, 0, 0, 0);
    return;
  }
  const head = traveler.group.position.clone().addScaledVector(player.dir, 0.95);
  // Mesh shaders use vViewPosition = -mvPosition, so depth in front of the camera is positive.
  const viewZ = -head.clone().applyMatrix4(camera.matrixWorldInverse).z;
  const projected = head.project(camera);
  const size = world.renderer.getDrawingBufferSize(new THREE.Vector2());
  const cx = (projected.x * 0.5 + 0.5) * size.x;
  const cy = (projected.y * 0.5 + 0.5) * size.y;
  world.setSeeThrough(cx, cy, Math.max(size.x, size.y) * 0.16, viewZ);
}

function frame() {
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  const time = clock.elapsedTime;
  measure(rawDt, time);
  clockNow = time;
  twilight.advance(rawDt);
  updateReplay(Math.min(rawDt, .2));
  updateBenchGaze();
  const pageTarget = cam.mode === "intro" || cam.mode === "overview" ? 1 : 0;
  coverPage = reduceMotion.matches ? pageTarget : THREE.MathUtils.damp(coverPage, pageTarget, 3.4, dt);
  world.setCoverPage(replay?.wide ? 1 : coverPage);
  if (cam.mode === "overview") world.frameSky(.5, .5, Math.max(1, innerWidth / innerHeight), Math.max(1, innerHeight / innerWidth));
  world.setChapter(cam.mode === "focus" && !replay?.wide ? cam.focusId : null, replay || reduceMotion.matches ? 10 : dt);
  world.update(dt, time);
  sound.tick(twilight.active ? 1 - .74*twilight.position : Number(life.answers.dashboard.play ?? 5) / 10);
  updatePlayer(dt, time);
  updateLetter(dt,time);
  shared.uFeet.value.copy(traveler.group.position);
  updateCamera(dt, time);
  updateFocus();
  updateSeeThrough();
  motes.update(time, els.canvas.height);
  world.render(camera, time);
  updateLabels();
  if (!started) {
    started = true;
    els.loading.classList.add("is-hidden");
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Testing hook: lets automated checks drive the scene without pointer gestures.
window.__planet = { goTo, setOverview, setFollow, openObject, closeSheet, life: () => life, autoTarget: () => autoTarget, cam, player, traveler, world, makePostcard, orbitDirection, viewHeightFor };
