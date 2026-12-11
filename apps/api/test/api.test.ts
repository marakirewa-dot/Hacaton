import assert from "node:assert/strict";
import { Writable } from "node:stream";
import test from "node:test";
import type { TestContext } from "node:test";
import { loadSuites } from "@hacaton/eval";
import { overrideKeys } from "../../../contracts/v1/types.js";
import type { EvaluateResponse, ExtractResponse, OverrideKey, Overrides, PilotResponse, ScenarioResponse } from "../../../contracts/v1/types.js";
import { buildApp } from "../src/app.js";
import { InMemoryReceiptStore } from "../src/receipts.js";
import type { ReceiptStore } from "../src/receipts.js";
import { schemas } from "../src/schemas.js";
import { examples, offline } from "./support.js";

type App = ReturnType<typeof buildApp>;

function appFor(t: TestContext, options: Parameters<typeof buildApp>[0] = {}): App {
  const app = buildApp({ logger: false, llm: offline, ...options });
  t.after(() => app.close());
  return app;
}

function checkError(response: Awaited<ReturnType<App["inject"]>>, status: number, code: string) {
  assert.equal(response.statusCode, status);
  const data = response.json();
  assert.ok(schemas.error(data));
  assert.equal(data.code, code);
  assert.ok(data.requestId);
}

function capturePilotLogs() {
  const requestIds: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString().trim().split("\n")) {
        const event = JSON.parse(line) as Record<string, unknown>;
        if (event.event === "pilot_request_received" && typeof event.requestId === "string") requestIds.push(event.requestId);
      }
      done();
    },
  });
  return { requestIds, stream };
}

async function followReport(app: App, path: string): Promise<EvaluateResponse> {
  const url = new URL(path, "http://127.0.0.1");
  const shell = await app.inject({ url: url.pathname + url.search });
  assert.equal(shell.statusCode, 200);
  assert.match(shell.body, /id="root"/);

  const [, route, scenarioId, suiteVersion, scoringVersion] = url.pathname.split("/");
  assert.equal(route, "report");
  assert.ok(scenarioId && suiteVersion && scoringVersion);
  const query = new URLSearchParams({ scenarioId, suiteVersion, scoringVersion });
  const scenario = await app.inject({ url: `/api/v1/scenario?${query}` });
  assert.equal(scenario.statusCode, 200);
  assert.equal(scenario.json<ScenarioResponse>().suiteVersion, suiteVersion);
  const overrides: Partial<Record<OverrideKey, number>> = {};
  for (const key of overrideKeys) {
    const raw = url.searchParams.get(key);
    if (raw !== null) overrides[key] = Number(raw);
  }
  const input = {
    scenarioId, suiteVersion, scoringVersion, monthlyPackages: Number(url.searchParams.get("volume")),
    ...(Object.keys(overrides).length ? { overrides } : {}),
  };
  assert.ok(schemas.evaluateRequest(input));
  const evaluated = await app.inject({ method: "POST", url: "/api/v1/evaluate", payload: input });
  assert.equal(evaluated.statusCode, 200);
  return evaluated.json<EvaluateResponse>();
}

test("all documented JSON examples satisfy their strict schemas", () => {
  const sample = examples;
  assert.ok(schemas.scenario(sample.scenario));
  assert.ok(schemas.extractRequest(sample.extract.request));
  assert.ok(schemas.extract(sample.extract.response));
  assert.ok(schemas.benchmarkReference(sample.benchmark.reference));
  assert.ok(schemas.benchmarkAnswer(sample.benchmark.candidateAnswer));
  assert.ok(schemas.evaluateRequest(sample.evaluate.request));
  assert.ok(schemas.evaluate(sample.evaluate.response));
  assert.ok(schemas.evaluateRequest(sample.evaluate.poolBoundary.request));
  for (const flow of [sample.pilot.shadow, sample.pilot.pool]) {
    assert.ok(schemas.pilotRequest(flow.request));
    assert.ok(schemas.pilot(flow.response));
  }
  assert.equal(schemas.benchmarkAnswer({ ...sample.benchmark.candidateAnswer, price: 10 }), false);
});

test("overrides require at least one key in TypeScript and over HTTP", () => {
  // @ts-expect-error An empty object must not satisfy Overrides.
  const empty: Overrides = {};
  const one: Overrides = { setupBudgetKop: 0 };
  assert.equal(schemas.evaluateRequest({ ...examples.evaluate.request, overrides: empty }), false);
  assert.equal(schemas.evaluateRequest({ ...examples.evaluate.request, overrides: one }), true);
});

test("the extract schema ties the comparison total to the offer decision", () => {
  const response = examples.extract.response;
  const [comparable, manual] = response.offers;
  assert.ok(comparable && manual);
  assert.equal(schemas.extract({ ...response, offers: [{ ...comparable, comparisonTotalKop: null }, manual] }), false);
  assert.equal(schemas.extract({ ...response, offers: [{ ...comparable, comparisonTotalKop: -1 }, manual] }), false);
  assert.equal(schemas.extract({ ...response, offers: [comparable, { ...manual, comparisonTotalKop: 123 }] }), false);
  assert.equal(schemas.extract({ ...response, offers: [{ ...comparable, comparisonTotalKop: 0 }, manual] }), true);
});

test("health and scenario expose versioned presets while keeping benchmark data on the server", async (t) => {
  const app = appFor(t, { revision: "m1-test" });
  const health = await app.inject({ url: "/healthz" });
  assert.equal(health.statusCode, 200);
  assert.deepEqual(health.json(), { status: "ok", revision: "m1-test" });
  const response = await app.inject({ url: "/api/v1/scenario" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), examples.scenario);
  const selected = await app.inject({ url: "/api/v1/scenario?scenarioId=kuban-kp&suiteVersion=kp-v2&scoringVersion=rub-v2&sampleId=kp-02" });
  assert.equal(selected.json<ScenarioResponse>().requestedUnits, 105);
  assert.equal(JSON.stringify(response.json()).includes("bench-021"), false);
  checkError(await app.inject({ url: "/fixtures/kuban-kp/kp-v2/reference.json" }), 404, "not_found");
});

test("HEAD health supplies a fresh UUID for browsers without Web Crypto", async (t) => {
  const app = appFor(t);
  const first = await app.inject({ method: "HEAD", url: "/healthz" });
  const second = await app.inject({ method: "HEAD", url: "/healthz" });
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(first.headers["cache-control"], "no-store");
  assert.match(String(first.headers["x-hacaton-request-id"]), uuidV4);
  assert.match(String(second.headers["x-hacaton-request-id"]), uuidV4);
  assert.notEqual(first.headers["x-hacaton-request-id"], second.headers["x-hacaton-request-id"]);
});

test("all known client routes open the shell while unknown API and static routes keep their 404", async (t) => {
  const app = appFor(t);
  for (const url of ["/", "/conditions", "/crash-test", "/results", "/pilot", "/report/preview", examples.evaluate.response.reportPath]) {
    const response = await app.inject({ url });
    assert.equal(response.statusCode, 200, url);
    assert.match(response.headers["content-type"] ?? "", /text\/html/);
    assert.match(response.body, /id="root"/);
  }
  for (const url of ["/api/v1/missing", "/assets/missing.js", "/report/missing.js", "/unknown"]) {
    checkError(await app.inject({ url }), 404, "not_found");
  }
});

test("a report link restores overrides after reload and remains identical when a calibrated suite is activated", async (t) => {
  const original = appFor(t, { activeSuiteVersion: "kp-v2" });
  const scored = await original.inject({ method: "POST", url: "/api/v1/evaluate", payload: examples.evaluate.request });
  assert.equal(scored.statusCode, 200);
  const old = scored.json<EvaluateResponse>();
  assert.deepEqual(old, examples.evaluate.response);
  assert.deepEqual(await followReport(original, old.reportPath), old);

  const next = appFor(t, { activeSuiteVersion: "kp-v2-cal" });
  const latest = (await next.inject({ url: "/api/v1/scenario" })).json<ScenarioResponse>();
  assert.equal(latest.suiteVersion, "kp-v2-cal");
  assert.deepEqual([latest.assumptions.manualMinutes, latest.assumptions.reviewMinutes], [6, 4]);
  const reprised = await followReport(next, old.reportPath);
  assert.deepEqual(reprised, old);
  assert.equal(reprised.candidates.find(({ id }) => id === "b")?.netMonthlyKop, 1_135_000);
  const recalibrated = await followReport(next, old.reportPath.replace("/kp-v2/", "/kp-v2-cal/"));
  assert.equal(recalibrated.candidates.find(({ id }) => id === "b")?.netMonthlyKop, -65_000);
  assert.equal(recalibrated.setupBudgetKop, 1_000_000);
});

test("the API returns the pool-limit example, the reviewed row, and PSR status", async (t) => {
  const app = appFor(t);
  const boundary = examples.evaluate.poolBoundary;
  const response = await app.inject({ method: "POST", url: "/api/v1/evaluate", payload: boundary.request });
  const data = response.json<EvaluateResponse>();
  assert.equal(response.statusCode, 200);
  assert.deepEqual({ eligibleCandidateId: data.eligibleCandidateId, poolPreview: data.poolPreview }, boundary.expected);
  const normal = await followReport(app, examples.evaluate.response.reportPath);
  const artifact = normal.pilotBrief?.juniorArtifact;
  assert.ok(artifact);
  const row = examples.scenario.sources.find(({ id }) => id === artifact.sourceId);
  assert.ok(row?.text.includes(artifact.observedSku));
  assert.match(artifact.mentorReview.comment, /Подмена/);
  assert.equal(normal.candidates[1]?.psr60d.label, "нет наблюдений (демо)");
  assert.equal(normal.candidates[1]?.responsePreview.formatValidation, "passed");
});

test("an explicit old suite works for GET and extract after the active scoring version changes", async (t) => {
  const suiteData = loadSuites().map((suite) => suite.suiteVersion === "kp-v2-cal"
    ? { ...suite, scoringVersion: "rub-next" }
    : suite);
  const app = appFor(t, { suiteData, activeSuiteVersion: "kp-v2-cal" });
  const latest = await app.inject({ url: "/api/v1/scenario" });
  assert.equal(latest.statusCode, 200);
  assert.equal(latest.json<ScenarioResponse>().scoringVersion, "rub-next");
  const old = await app.inject({ url: "/api/v1/scenario?suiteVersion=kp-v2" });
  assert.equal(old.statusCode, 200);
  assert.deepEqual(old.json(), examples.scenario);
  const explicit = await app.inject({ url: "/api/v1/scenario?suiteVersion=kp-v2&scoringVersion=rub-v2" });
  assert.deepEqual(explicit.json(), examples.scenario);
  checkError(await app.inject({ url: "/api/v1/scenario?suiteVersion=kp-v2&scoringVersion=rub-next" }), 409, "version_mismatch");
  checkError(await app.inject({ url: "/api/v1/scenario?scoringVersion=rub-v2" }), 409, "version_mismatch");
  const extraction = await app.inject({ method: "POST", url: "/api/v1/extract", payload: examples.extract.request });
  assert.equal(extraction.statusCode, 200);
  assert.deepEqual(extraction.json<ExtractResponse>().offers, examples.extract.response.offers);
});

test("shadow and pool submissions return their published IDs and log once per concurrent replay", async (t) => {
  const { requestIds, stream } = capturePilotLogs();
  const app = appFor(t, { logger: { level: "info", stream } });
  const send = (payload: object) => app.inject({ method: "POST", url: "/api/v1/pilot-request", payload });
  const shadow = examples.pilot.shadow;
  const reversed = Object.fromEntries(Object.entries(shadow.request).reverse());
  for (const response of await Promise.all([send(shadow.request), send(reversed)])) {
    assert.equal(response.statusCode, 202);
    assert.deepEqual(response.json<PilotResponse>(), shadow.response);
  }
  const pool = await send(examples.pilot.pool.request);
  assert.equal(pool.statusCode, 202);
  assert.deepEqual(pool.json(), examples.pilot.pool.response);
  checkError(await send({ ...shadow.request, monthlyPackages: 101 }), 409, "submission_conflict");
  checkError(await send({ ...shadow.request, monthlyPackages: 10, submissionId: "9d7c6fee-5b63-4d4d-b045-b60cb50f7560" }), 409, "not_eligible");
  checkError(await send({ ...examples.pilot.pool.request, monthlyPackages: 100, submissionId: "9d7c6fee-5b63-4d4d-b045-b60cb50f7561" }), 409, "not_eligible");
  assert.deepEqual(requestIds, [
    shadow.response.requestId, examples.pilot.pool.response.requestId,
  ]);
});

test("uppercase and lowercase submission IDs return the same published receipt", async (t) => {
  const app = appFor(t);
  const { request, response } = examples.pilot.shadow;
  for (const submissionId of [request.submissionId.toUpperCase(), request.submissionId]) {
    const accepted = await app.inject({
      method: "POST", url: "/api/v1/pilot-request", payload: { ...request, submissionId },
    });
    assert.equal(accepted.statusCode, 202);
    assert.deepEqual(accepted.json<PilotResponse>(), response);
  }
});

test("two API instances sharing a ReceiptStore resolve concurrent conflicts atomically", async (t) => {
  const receiptStore = new InMemoryReceiptStore();
  const apps = [appFor(t, { receiptStore }), appFor(t, { receiptStore })];
  const requests = [examples.pilot.shadow.request, { ...examples.pilot.shadow.request, monthlyPackages: 101 }];
  const responses = await Promise.all(apps.map((app, index) => {
    const payload = requests[index];
    assert.ok(payload);
    return app.inject({ method: "POST", url: "/api/v1/pilot-request", payload });
  }));
  const winner = responses.findIndex((response) => response.statusCode === 202);
  assert.notEqual(winner, -1);
  const accepted = responses[winner];
  const otherApp = apps[1 - winner];
  const conflict = responses[1 - winner];
  const winningRequest = requests[winner];
  assert.ok(accepted && otherApp && conflict && winningRequest);
  checkError(conflict, 409, "submission_conflict");
  const replay = await otherApp.inject({ method: "POST", url: "/api/v1/pilot-request", payload: winningRequest });
  assert.equal(replay.statusCode, 202);
  assert.deepEqual(replay.json(), accepted.json());
});

test("another instance logs a receipt saved by an async write that failed after inserting it", async (t) => {
  const persisted = new InMemoryReceiptStore();
  const receiptStore: ReceiptStore = {
    async get(submissionId) {
      return persisted.get(submissionId);
    },
    async putIfAbsent(submissionId, record) {
      const saved = persisted.putIfAbsent(submissionId, record);
      if (saved.inserted) throw new Error("simulated failure after receipt persistence");
      return saved;
    },
  };
  const { requestIds, stream } = capturePilotLogs();
  const options = { receiptStore, logger: { level: "info", stream } };
  const initial = appFor(t, options);
  const recovering = appFor(t, options);
  const { request, response } = examples.pilot.shadow;
  const submit = (app: App, payload = request) => app.inject({ method: "POST", url: "/api/v1/pilot-request", payload });

  checkError(await submit(initial), 500, "internal_error");
  assert.deepEqual(persisted.get(request.submissionId)?.receipt, response);
  checkError(await submit(recovering, { ...request, monthlyPackages: 101 }), 409, "submission_conflict");
  assert.deepEqual(requestIds, []);

  for (const replay of await Promise.all([submit(recovering), submit(recovering)])) {
    assert.equal(replay.statusCode, 202);
    assert.deepEqual(replay.json(), response);
  }
  assert.deepEqual(requestIds, [response.requestId]);
});

test("the in-memory receipt store evicts its oldest record at capacity", () => {
  const store = new InMemoryReceiptStore(1);
  const shadow = { digest: "shadow", receipt: examples.pilot.shadow.response };
  const pool = { digest: "pool", receipt: examples.pilot.pool.response };
  assert.deepEqual(store.putIfAbsent("first", shadow), { inserted: true, record: shadow });
  assert.deepEqual(store.putIfAbsent("first", pool), { inserted: false, record: shadow });
  store.putIfAbsent("second", pool);
  assert.equal(store.get("first"), undefined);
  assert.deepEqual(store.get("second"), pool);
});

test("a trusted HTTPS proxy makes the session cookie Secure", async (t) => {
  const request = {
    method: "POST" as const,
    url: "/api/v1/extract",
    remoteAddress: "127.0.0.1",
    headers: { "x-forwarded-proto": "https" },
    payload: examples.extract.request,
  };
  const trusted = await appFor(t, { trustProxy: "loopback" }).inject(request);
  assert.equal(trusted.statusCode, 200);
  assert.match(String(trusted.headers["set-cookie"]), /hacaton_session=.*; Secure$/);
  const direct = await appFor(t, { trustProxy: false }).inject(request);
  assert.equal(direct.statusCode, 200);
  assert.match(String(direct.headers["set-cookie"]), /hacaton_session=/);
  assert.doesNotMatch(String(direct.headers["set-cookie"]), /; Secure\b/);
});

test("TRUST_PROXY parses booleans, hop counts, IP addresses, and CIDRs", async (t) => {
  const previous = process.env.TRUST_PROXY;
  t.after(() => {
    if (previous === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previous;
  });
  const request = {
    method: "POST" as const, url: "/api/v1/extract", remoteAddress: "127.0.0.1",
    headers: { "x-forwarded-proto": "https" }, payload: examples.extract.request,
  };
  const cases = [
    [" true ", true], ["false", false], ["0", false], ["1", false],
    ["127.0.0.1", true], ["127.0.0.0/8", true], ["192.0.2.0/24", false],
  ] as const;
  for (const [value, secure] of cases) {
    process.env.TRUST_PROXY = value;
    const response = await appFor(t).inject(request);
    assert.equal(response.statusCode, 200, value);
    const cookie = String(response.headers["set-cookie"]);
    assert.match(cookie, /hacaton_session=/);
    assert.equal(/; Secure\b/.test(cookie), secure, value);
  }
  process.env.TRUST_PROXY = "true";
  const direct = await appFor(t, { trustProxy: false }).inject(request);
  assert.equal(direct.statusCode, 200);
  assert.doesNotMatch(String(direct.headers["set-cookie"]), /; Secure\b/);
});

test("malformed JSON, invalid shapes, unknown IDs and incompatible versions get JSON errors", async (t) => {
  const app = appFor(t);
  const submit = (payload: object) => app.inject({ method: "POST", url: "/api/v1/evaluate", payload });
  checkError(await app.inject({
    method: "POST", url: "/api/v1/evaluate", headers: { "content-type": "application/json" }, payload: "{",
  }), 400, "invalid_json");
  checkError(await submit({ ...examples.evaluate.request, extra: true }), 422, "invalid_request");
  checkError(await submit({ ...examples.evaluate.request, monthlyPackages: "100" }), 422, "invalid_request");
  checkError(await submit({ ...examples.evaluate.request, overrides: {} }), 422, "invalid_request");
  checkError(await submit({ ...examples.evaluate.request, overrides: { manualMinutes: 6 } }), 422, "invalid_request");
  checkError(await app.inject({ url: "/api/v1/scenario?unknown=1" }), 422, "invalid_request");
  checkError(await app.inject({ method: "POST", url: "/api/v1/pilot-request", payload: { ...examples.pilot.shadow.request, overrides: {} } }), 422, "invalid_request");
  checkError(await app.inject({ url: "/api/v1/scenario?scenarioId=unknown" }), 404, "scenario_not_found");
  checkError(await app.inject({ url: "/api/v1/scenario?sampleId=kp-99" }), 404, "sample_not_found");
  checkError(await submit({ ...examples.evaluate.request, scoringVersion: "rub-incompatible" }), 409, "version_mismatch");
});

test("an inconsistent internal benchmark produces a structured 500", async (t) => {
  const privateSuite = loadSuites().find(({ suiteVersion }) => suiteVersion === "kp-v2");
  assert.ok(privateSuite);
  const suiteData = [{ ...privateSuite, profiles: privateSuite.profiles.map((profile) => ({ ...profile, answers: [] })) }];
  const app = appFor(t, { suiteData });
  checkError(await app.inject({ method: "POST", url: "/api/v1/evaluate", payload: examples.evaluate.request }), 500, "internal_error");
});

test("an independent loopback server completes the offline route through a receipt", async (t) => {
  const app = appFor(t, { revision: "backup-test" });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  assert.deepEqual(await (await fetch(`${address}/healthz`)).json(), { status: "ok", revision: "backup-test" });
  const scenario = await fetch(`${address}/api/v1/scenario`);
  assert.equal(scenario.status, 200);
  const post = (url: string, value: unknown) => fetch(`${address}${url}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
  });
  const raw = await post("/api/v1/extract", examples.extract.request);
  assert.equal(raw.status, 200);
  const extracted = await raw.json() as ExtractResponse;
  assert.equal(extracted.source, "rules");
  assert.equal(extracted.fallbackReason, "offline");
  assert.deepEqual(extracted.offers, examples.extract.response.offers);
  const benchmark = await post("/api/v1/evaluate", examples.evaluate.request);
  assert.deepEqual(await benchmark.json(), examples.evaluate.response);
  const receipt = await post("/api/v1/pilot-request", examples.pilot.shadow.request);
  assert.equal(receipt.status, 202);
  assert.deepEqual(await receipt.json(), examples.pilot.shadow.response);
});
