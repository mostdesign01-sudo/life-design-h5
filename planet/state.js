// Shares progress with index.html: same localStorage key and the same state shape,
// so answers given on the planet show up in the full questionnaire and report.
const STORAGE_KEY = "lifeDesignH5StateV1";
const PLANET_KEY = "lifeDesignPlanetV1";
const AI_ENDPOINT_STORAGE_KEY = "lifeDesignAiEndpointV1";
const DEFAULT_AI_ENDPOINT = globalThis.location?.origin === "http://127.0.0.1:8787"
  ? "http://127.0.0.1:8787/api/analyze-life-design"
  : "https://api.mostdesign.cn/api/analyze-life-design";
const AI_USER_STORAGE_KEY = "lifeDesignAnonymousUserV1";

// Plain signals of hopelessness or self-harm; the same list is in index.html and server/index.js.
// When one appears the planet shows help lines itself, so they are there even if the AI can't be reached.
const RISK_PATTERN = /自杀|轻生|不想活|活不下去|活着没(?:有)?意思|活着没(?:有)?意义|结束(?:自己的)?生命|想死|去死|死了算了|不如死|自残|自伤|割腕|跳楼(?!价)|伤害自己/;
export const SUPPORT_TEXT = "如果你现在很难受，或有伤害自己的念头，可以先联系一个信任的人，或拨打全国心理援助热线 12356、北京心理危机研究与干预中心 010-82951332（24 小时）。有紧急危险时，请立刻拨打 110 或 120。";

export function hasRiskSignal(value) {
  return RISK_PATTERN.test(typeof value === "string" ? value : JSON.stringify(value || ""));
}

// Must match the order of `steps` in index.html.
const STEP_ORDER = ["dashboard", "coreProblem", "reverseConsent", "reverseTuesday", "workview", "lifeview", "flow", "energy", "anchor", "odyssey"];

const initialState = {
  currentStepId: "dashboard",
  mode: "input",
  answers: {
    dashboard: { health: 5, work: 5, play: 5, love: 5, note: "" }
  },
  completed: [],
  feedback: {},
  aiCoach: {},
  problem: null,
  reportGeneratedAt: null
};

export const dashboardItems = [
  { key: "health", label: "健康", color: "#1f9c8c" },
  { key: "work", label: "工作", color: "#3476d9" },
  { key: "play", label: "娱乐", color: "#e0a02a" },
  { key: "love", label: "爱", color: "#e0475a" }
];

function readJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // Private mode or full storage: the planet still works for this visit.
  }
}

export function loadLifeState() {
  return normalizeLifeState(readJSON(STORAGE_KEY));
}

function normalizeLifeState(parsed) {
  if (!parsed) return structuredClone(initialState);
  const dashboard = { ...initialState.answers.dashboard };
  for (const { key } of dashboardItems) {
    const raw = parsed.answers?.dashboard?.[key];
    const value = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
    if (Number.isFinite(value)) dashboard[key] = Math.max(0, Math.min(10, Math.round(value)));
  }
  if (typeof parsed.answers?.dashboard?.note === "string") dashboard.note = parsed.answers.dashboard.note;
  return {
    ...structuredClone(initialState),
    ...parsed,
    answers: {
      ...(parsed.answers || {}),
      dashboard
    },
    completed: Array.isArray(parsed.completed) ? parsed.completed : [],
    feedback: parsed.feedback || {},
    aiCoach: parsed.aiCoach || {}
  };
}

export function saveLifeState(state) {
  writeJSON(STORAGE_KEY, state);
}

export function loadPlanetState() {
  const parsed = readJSON(PLANET_KEY) || {};
  const planet = {
    // Each visitor gets their own planet number, shown on the HUD and the postcard.
    code: typeof parsed.code === "string" ? parsed.code : `LD-${String(Math.floor(Math.random() * 9000) + 1000)}`,
    visited: Array.isArray(parsed.visited) ? parsed.visited : []
  };
  if (!parsed.code) writeJSON(PLANET_KEY, planet);
  return planet;
}

export function savePlanetState(planet) {
  writeJSON(PLANET_KEY, planet);
}

export function markCompleted(state, stepId) {
  if (!state.completed.includes(stepId)) state.completed.push(stepId);
  // Move the questionnaire's resume point past steps finished here, never backwards.
  let moved = false;
  while (STEP_ORDER.indexOf(state.currentStepId) <= 1 && state.completed.includes(state.currentStepId)) {
    state.currentStepId = STEP_ORDER[STEP_ORDER.indexOf(state.currentStepId) + 1];
    moved = true;
  }
  if (moved) state.mode = "input";
}

export function classifyProblem(text = "") {
  const gravityTerms = ["别人", "社会", "时代", "行业", "政策", "房价", "年龄", "学历", "家庭出身", "父母", "老板", "公司", "歧视", "不公平", "大环境", "经济", "市场", "无法", "不能改变", "没办法"];
  const designTerms = ["我如何", "怎么", "尝试", "选择", "行动", "学习", "联系", "测试", "改变", "计划", "作品", "面试", "转型", "沟通", "边界", "时间", "原型"];
  const countHits = terms => terms.reduce((sum, term) => sum + (text.includes(term) ? 1 : 0), 0);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const gravityHits = countHits(gravityTerms);
  const designHits = countHits(designTerms);
  let gravity = clamp(35 + gravityHits * 11 - designHits * 5, 15, 85);
  let designable = clamp(100 - gravity + designHits * 6, 20, 85);
  const total = gravity + designable;
  gravity = Math.round((gravity / total) * 100);
  designable = 100 - gravity;
  const label = gravity > designable
    ? "先别和这堵墙较劲。"
    : "可以先试一小步了。";
  return { gravity, designable, label };
}

function hashText(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function getAiUserId() {
  let id = localStorage.getItem(AI_USER_STORAGE_KEY);
  if (id) return id;
  const random = new Uint8Array(16);
  crypto.getRandomValues(random);
  id = `anon_${Array.from(random).map(value => value.toString(16).padStart(2, "0")).join("")}`;
  localStorage.setItem(AI_USER_STORAGE_KEY, id);
  return id;
}

function coachUrl() {
  let endpoint = DEFAULT_AI_ENDPOINT;
  try {
    endpoint = localStorage.getItem(AI_ENDPOINT_STORAGE_KEY) || DEFAULT_AI_ENDPOINT;
    const url = new URL(endpoint);
    url.pathname = "/api/coach-step";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch (error) {
    return "";
  }
}

// Same request index.html sends after the coreProblem step; the result is stored in
// state.aiCoach.coreProblem with the same signature so the questionnaire reuses it.
function coachDashboard(state) {
  return Object.fromEntries(["health", "work", "play", "love"].map(key => [key, state.answers.dashboard[key]]));
}

export function coreProblemSignature(state) {
  return hashText(JSON.stringify({ dashboard: coachDashboard(state), coreProblem: state.answers.coreProblem }));
}

export function getSavedCoreProblemCoach(state) {
  const saved = state.aiCoach.coreProblem;
  if (saved?.signature !== coreProblemSignature(state)) return undefined;
  if (saved.exhaustedOn && saved.exhaustedOn !== new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)) return undefined;
  return saved;
}

// An asynchronous result owns only one cache entry, not questionnaire progress.
export function storeCoreProblemCoach(coach) {
  const current = readJSON(STORAGE_KEY);
  if (!current || coreProblemSignature(normalizeLifeState(current)) !== coach.signature) return false;
  const existing = current.aiCoach?.coreProblem;
  if (existing?.signature === coach.signature && existing.status === "done") return true;
  writeJSON(STORAGE_KEY, { ...current, aiCoach: { ...current.aiCoach, coreProblem: coach } });
  return true;
}

export async function requestCoreProblemCoach(state) {
  const signature = coreProblemSignature(state);
  const existing = getSavedCoreProblemCoach(state);
  if (existing?.status === "done") return existing;
  const dashboard = coachDashboard(state);
  const input = { dashboard, coreProblem: state.answers.coreProblem };

  const url = coachUrl();
  if (!url) return { signature, status: "error", error: "AI 接口地址无效，已先保留固定反馈。" };
  try {
    const response = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(18000),
      headers: {
        "Content-Type": "application/json",
        "X-Life-Design-User": getAiUserId()
      },
      body: JSON.stringify({
        version: "life-design-h5-v1",
        stepId: "coreProblem",
        generatedAt: new Date().toISOString(),
        answers: input,
        // Nothing comes before this stop but the dashboard, which is already in the answers.
        context: { earlierAnswers: {}, earlierCoach: [] }
      })
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 402 && data.quota?.coachRemaining === 0) {
      return { signature, status: "error", exhaustedOn: data.quota.date, error: "今天的 AI 追问已用完，明天可以再来。" };
    }
    if (!response.ok) throw new Error(data.error || data.message || `接口返回 ${response.status}`);
    if (!data.coach || (data.coach.safety !== "support" && !["question", "prototype"].every(key => typeof data.coach[key] === "string" && data.coach[key].trim()))) {
      throw new Error("没有收到完整的 AI 追问");
    }
    return { signature, status: "done", result: data.coach, model: data.model || "", generatedAt: new Date().toISOString() };
  } catch (error) {
    const offline = error instanceof TypeError;
    return { signature, status: "error", error: offline ? "AI 追问暂时连不上，固定反馈不受影响，可以继续往下走。" : (error.message || "AI 关键追问暂时不可用，固定流程可以继续。") };
  }
}
