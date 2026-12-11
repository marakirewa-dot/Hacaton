import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const args = process.argv.slice(2);
const live = args.includes("--live") || process.env.SMOKE_MODE === "live";
const [target, ...extra] = args.filter((arg) => arg !== "--live");
assert.ok(!target?.startsWith("-") && extra.length === 0, "Usage: node ops/smoke.mjs [URL] [--live]");
const base = new URL(target ?? "http://127.0.0.1:8080");
const examples = JSON.parse(await readFile(new URL("../contracts/v1/examples.json", import.meta.url), "utf8"));

async function request(path, status, body) {
  const response = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(10_000),
    ...(body === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
  });
  assert.equal(response.status, status, `${path} HTTP status`);
  return response;
}

async function json(path, status = 200, body) {
  const response = await request(path, status, body);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/);
  return response.json();
}

const health = await json("/healthz");
assert.equal(health.status, "ok");
assert.ok(health.revision);

let assetPath;
for (const path of ["/", "/conditions", "/crash-test", "/results", "/pilot", examples.evaluate.response.reportPath]) {
  const page = await request(path, 200);
  assert.match(page.headers.get("content-type") ?? "", /^text\/html\b/);
  const html = await page.text();
  assert.match(html, /id="root"/, `${path} serves the React shell`);
  const script = html.match(/<script[^>]+type="module"[^>]+src="(\/assets\/[^" ]+\.js)"/);
  assert.ok(script, `${path} serves the built application`);
  assetPath ??= script[1];
  assert.equal(script[1], assetPath);
}
const asset = await request(assetPath, 200);
assert.match(asset.headers.get("content-type") ?? "", /javascript/);
await asset.arrayBuffer();
for (const path of ["/api/v1/missing", "/assets/missing.js"]) {
  assert.equal((await json(path, 404)).code, "not_found");
}
console.log(`OK health (${health.revision}), 6 SPA routes, built asset, and 2 expected 404s`);

const activeScenario = await json("/api/v1/scenario");
assert.ok(activeScenario.scenarioId && activeScenario.suiteVersion && activeScenario.scoringVersion, "Active scenario has a version");
assert.ok(Array.isArray(activeScenario.presetIds) && activeScenario.presetIds.includes(activeScenario.sampleId), "Active scenario has a preset");
const { scenarioId, suiteVersion, scoringVersion, sampleId } = examples.scenario;
const query = new URLSearchParams({ scenarioId, suiteVersion, scoringVersion, sampleId });
const scenario = await json(`/api/v1/scenario?${query}`);
assert.deepEqual(scenario, examples.scenario);
console.log(`OK active scenario (${activeScenario.suiteVersion}/${activeScenario.scoringVersion}) and pinned examples (${suiteVersion}/${scoringVersion})`);
const presetId = { scenarioId, suiteVersion };
const liveSources = new Set();
const liveFallbacks = [];
for (const sampleId of scenario.presetIds) {
  const extracted = await json("/api/v1/extract", 200, { ...presetId, sampleId });
  assert.equal(extracted.sampleId, sampleId);
  if (!live) {
    assert.equal(extracted.source, "rules");
    assert.equal(extracted.fallbackReason, "offline");
  } else if (extracted.source === "rules") {
    assert.ok(["timeout", "provider_error", "invalid_output", "quota"].includes(extracted.fallbackReason),
      `${sampleId}: unexpected live fallback ${extracted.fallbackReason}`);
    liveFallbacks.push(`${sampleId}=${extracted.fallbackReason}`);
  } else {
    assert.ok(["yandexgpt", "gigachat"].includes(extracted.source), `${sampleId}: unexpected extraction source`);
    assert.equal(extracted.fallbackReason, null);
    liveSources.add(extracted.source);
  }
  assert.ok(extracted.requestId);
  assert.deepEqual(extracted.offers.map((offer) => offer.comparisonTotalKop), {
    "kp-01": [1_684_000, null], "kp-02": [1_830_400, 1_669_500], "kp-03": [null, 1_590_000],
  }[sampleId]);
  const [first, second] = extracted.offers;
  if (sampleId === "kp-01") {
    assert.equal(second.sku, "UF-42B");
    assert.ok(second.flags.includes("sku_mismatch"));
  } else if (sampleId === "kp-02") {
    assert.equal(first.purchaseUnits, 110);
  } else {
    assert.ok(first.flags.includes("missing_field"));
  }
}
if (live) {
  assert.ok(liveSources.size > 0, `No preset received a live response (${liveFallbacks.join(", ")})`);
  console.log(`OK scenario and 3 presets in live mode (${[...liveSources].join(", ")})`);
  if (liveFallbacks.length) console.log(`Local fallbacks: ${liveFallbacks.join(", ")}`);
} else {
  console.log("OK scenario and 3 presets via local rules");
}

const soloReport = await json("/api/v1/evaluate", 200, examples.evaluate.request);
assert.deepEqual(soloReport, examples.evaluate.response);
const poolReport = await json("/api/v1/evaluate", 200, { scenarioId, suiteVersion, scoringVersion, monthlyPackages: 10 });
assert.equal(poolReport.eligibleCandidateId, null);
assert.deepEqual(poolReport.poolPreview, examples.evaluate.poolPreview);
console.log("OK evaluation at 100 and 10 packages and the pool thresholds");

for (const [kind, example] of Object.entries(examples.pilot)) {
  const receipt = await json("/api/v1/pilot-request", 202, example.request);
  assert.deepEqual(receipt, example.response);
  assert.deepEqual(await json("/api/v1/pilot-request", 202, example.request), receipt);
  console.log(`OK ${kind} and retry ${receipt.requestId}`);
}
