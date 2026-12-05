import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { requestCoreProblemCoach, getSavedCoreProblemCoach } from "../planet/state.js";

const fresh = () => ({
  answers: { dashboard: {health: 5, work: 6, play: 4, love: 7, note: "这段日记不应上传"}, coreProblem: "想有一段完整的创作时间" },
  aiCoach: {}, problem: {gravity: 70, designable: 30}
});
globalThis.localStorage = { getItem: () => "https://example.com/api/analyze-life-design" };

test("preview sends only four scores and the concern and can reuse a matching success", async () => {
  const state = fresh();
  const originalFetch = globalThis.fetch;
  let count = 0;
  globalThis.fetch = async (url, req) => {
    count++;
    assert.equal(url, "https://example.com/api/coach-step");
    assert.ok(req.signal instanceof AbortSignal);
    const body = JSON.parse(req.body);
    assert.deepEqual(body.answers, {
      dashboard: {health: 5, work: 6, play: 4, love: 7},
      coreProblem: state.answers.coreProblem
    });
    assert.ok(!("problemRadar" in body));
    return new Response(JSON.stringify({ coach: { question:"哪段时间值得先留出来？", prototype:"试一次 30 分钟。"} }));
  };
  try {
    const result = await requestCoreProblemCoach(state);
    assert.equal(result.status, "done");
    state.aiCoach.coreProblem = result;
    assert.equal(await requestCoreProblemCoach(state), result);
    assert.equal(count, 1);
    state.answers.dashboard.note = "更新的本地日记";
    assert.equal(getSavedCoreProblemCoach(state), result);
    state.answers.dashboard.work = 7;
    assert.equal(getSavedCoreProblemCoach(state), undefined);
  } finally { globalThis.fetch = originalFetch; }
});

test("incomplete or offline output is not presented as a personalized card", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ coach: { question:"只有问题" } }));
    assert.equal((await requestCoreProblemCoach(fresh())).status, "error");
    globalThis.fetch = async () => { throw new TypeError("offline"); };
    assert.equal((await requestCoreProblemCoach(fresh())).status, "error");
  } finally { globalThis.fetch = originalFetch; }
});

test("guided route, manual exploration, opt-in and static fallback are present", () => {
  const html = readFileSync(new URL("../planet.html", import.meta.url), "utf8");
  const main = readFileSync(new URL("../planet/main.js", import.meta.url), "utf8");
  assert.match(html, /id="startBtn"[^>]*>带我去第一站/);
  assert.match(html, /id="freeExploreBtn"[^>]*>自由探索/);
  assert.match(html, /class="fallback-entry" href=".\/index.html"/);
  assert.match(main, /showProblemResult\(false\);/);
  assert.match(main, /askCoach\(\) \{ showProblemResult\(true\); \}/);
  assert.doesNotMatch(main, /成老藤|function radarHTML/);
});
