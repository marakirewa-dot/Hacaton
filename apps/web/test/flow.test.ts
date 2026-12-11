import assert from "node:assert/strict";
import test from "node:test";
import examples from "../../../contracts/v1/examples.json" with { type: "json" };
import type { ScenarioResponse } from "../../../contracts/v1/types.js";
import { type Flow, parseRubles, parseVolume, readLocation, reconcileVolumeDraft, resultsVolume, stepUrl } from "../src/flow.js";

test("readLocation takes pinned report versions from the path and preserves zero overrides", () => {
  const location = readLocation("/report/kuban-kp/kp-v2-cal/rub-v2",
    "?scenarioId=other&suiteVersion=kp-v2&scoringVersion=other&volume=0&laborHourKop=0&setupBudgetKop=1000005&sampleId=kp-02");
  assert.deepEqual(location, {
    scenarioQuery: { scenarioId: "kuban-kp", suiteVersion: "kp-v2-cal", scoringVersion: "rub-v2" },
    volume: 0, overrides: { laborHourKop: 0, setupBudgetKop: 1_000_005 }, error: null,
  });
});

test("readLocation restores presets on the crash test and rejects malformed calibration and volume", () => {
  assert.deepEqual(readLocation("/crash-test", "?sampleId=kp-03&volume=10000"), {
    scenarioQuery: { sampleId: "kp-03" }, volume: 10_000, overrides: undefined, error: null,
  });
  for (const badQuery of ["?volume=10001", "?volume=", "?ordinaryLossKop=1.5", "?monthlyTcoKop=1000000001"]) {
    assert.ok(readLocation("/results", badQuery).error, badQuery);
  }
});

test("parseRubles converts decimal rubles to integer kopecks within range", () => {
  assert.equal(parseRubles("1\u202f200,05"), 120_005);
  assert.equal(parseRubles(" 4.1 "), 410);
  assert.equal(parseRubles("0"), 0);
  assert.equal(parseRubles("10\u00a0000\u00a0000"), 1_000_000_000);
  for (const value of ["", "-1", "1,234", "1e3", "10 000 000,01"]) assert.equal(parseRubles(value), undefined, value);
});

test("parseVolume accepts only whole packages from zero through 10000", () => {
  assert.equal(parseVolume(" 0010 "), 10);
  assert.equal(parseVolume("0"), 0);
  assert.equal(parseVolume("10000"), 10_000);
  for (const value of ["", "10001", "-1", "1e2", "1.5"]) assert.equal(parseVolume(value), undefined, value);
});

test("committing a volume forgets its previous base so Back restores 100", () => {
  const draft = { base: 100, committed: 10, value: "10" };
  assert.equal(resultsVolume(100, reconcileVolumeDraft(100, draft)), "10");
  const committed = reconcileVolumeDraft(10, draft);
  assert.equal(committed, undefined);
  assert.equal(resultsVolume(10, committed), "10");
  assert.equal(resultsVolume(100, committed), "100");
});

test("committing a volume preserves an in-progress edit until navigation leaves that volume", () => {
  const draft = { base: 100, committed: 10, value: "10001" };
  const committed = reconcileVolumeDraft(10, draft);
  assert.deepEqual(committed, { base: 10, committed: 10, value: "10001" });
  assert.equal(resultsVolume(10, committed), "10001");
  assert.equal(resultsVolume(100, reconcileVolumeDraft(100, committed)), "100");
});

test("stepUrl keeps pinned versions, volume, and calibration across routes", () => {
  const flow: Flow = { scenario: examples.scenario as ScenarioResponse, volume: 0, overrides: { monthlyTcoKop: 0 } };
  assert.equal(stepUrl("/pilot", null), "/pilot");
  const crash = stepUrl("/crash-test", flow, "kp-02");
  const restored = readLocation("/crash-test", crash.slice(crash.indexOf("?")));
  assert.equal(restored.scenarioQuery.scenarioId, flow.scenario.scenarioId);
  assert.equal(restored.scenarioQuery.suiteVersion, flow.scenario.suiteVersion);
  assert.equal(restored.scenarioQuery.scoringVersion, flow.scenario.scoringVersion);
  assert.equal(restored.scenarioQuery.sampleId, "kp-02");
  assert.equal(restored.volume, 0);
  assert.deepEqual(restored.overrides, { monthlyTcoKop: 0 });
  assert.doesNotMatch(stepUrl("/pilot", flow, "kp-02"), /sampleId/);
});
