import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingHttpHeaders, RequestListener, ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { ServerOptions as TlsOptions } from "node:https";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { generate } from "selfsigned";
import { loadSuites } from "@hacaton/eval";
import type { ModelExtraction } from "@hacaton/eval";
import type { ExtractResponse } from "../../../contracts/v1/types.js";
import { buildApp } from "../src/app.js";
import { readLlmSettings } from "../src/config.js";
import type { LlmSettings } from "../src/config.js";
import { ModelQuota } from "../src/quota.js";
import { schemas } from "../src/schemas.js";
import { examples, quota } from "./support.js";

interface Event {
  path: string;
  body: string;
  headers: IncomingHttpHeaders;
}

type Stub = (event: Event, response: ServerResponse) => void;

async function providerServer(t: TestContext, handle: Stub, tls?: TlsOptions) {
  const events: Event[] = [];
  const listener: RequestListener = (request, response) => {
    request.setEncoding("utf8");
    let body = "";
    request.on("data", (chunk: string) => { body += chunk; });
    request.on("end", () => {
      const event = { path: request.url ?? "", body, headers: request.headers };
      events.push(event);
      handle(event, response);
    });
  };
  const server = tls ? createTlsServer(tls, listener) : createServer(listener);
  t.after(() => new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  }));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return { url: `${tls ? "https" : "http"}://127.0.0.1:${address.port}`, events };
}

function replyJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

function structuredQuotes(): ModelExtraction {
  const text = new Map(examples.scenario.sources.map((row) => [row.id, row.text]));
  return {
    offers: examples.extract.response.offers.map(({ decision, flags, comparisonTotalKop, purchaseUnits, evidenceByCondition, ...terms }) => {
      const clips = (ids: string[]) => ids.map((sourceId) => {
        const quote = text.get(sourceId);
        assert.ok(quote);
        return { sourceId, quote };
      });
      return {
        ...terms, evidenceByCondition: {
          sku: clips(evidenceByCondition.sku), pack: clips(evidenceByCondition.pack),
          vat: clips(evidenceByCondition.vat), delivery: clips(evidenceByCondition.delivery),
        },
      };
    }),
  };
}

function shortQuotes(): ModelExtraction {
  const parsed = structuredQuotes();
  const [first, second] = parsed.offers;
  assert.ok(first && second);
  first.evidenceByCondition = {
    sku: [{ sourceId: "q1:1", quote: "UF-42" }],
    pack: [{ sourceId: "q1:2", quote: "1 200 ₽" }, { sourceId: "q1:2", quote: "10 шт." }],
    vat: [{ sourceId: "q1:3", quote: "НДС 22%" }, { sourceId: "q1:3", quote: "сверх цены" }],
    delivery: [{ sourceId: "q1:4", quote: "2 200 ₽" }],
  };
  second.evidenceByCondition = {
    sku: [{ sourceId: "q2:1", quote: "UF-42B" }],
    pack: [{ sourceId: "q2:1", quote: "159 ₽" }],
    vat: [{ sourceId: "q2:2", quote: "22%" }],
    delivery: [{ sourceId: "q2:3", quote: "Доставка включена" }],
  };
  return parsed;
}

function modelReply(response: ServerResponse, data: ModelExtraction = structuredQuotes()) {
  replyJson(response, 200, { choices: [{ message: { content: JSON.stringify(data) } }] });
}

function settings(base: string): LlmSettings {
  return {
    disabled: false,
    quota,
    yandex: { url: `${base}/yandex`, apiKey: "test-yandex-key", folderId: "test-folder" },
    gigachat: { url: `${base}/giga`, tokenUrl: `${base}/oauth`, authKey: "test-giga-key", scope: "GIGACHAT_API_PERS", model: "GigaChat-2-Max" },
  };
}

function appFor(t: TestContext, options: Parameters<typeof buildApp>[0]) {
  const app = buildApp({ logger: false, ...options });
  t.after(() => app.close());
  return app;
}

async function extract(app: ReturnType<typeof buildApp>, session = "demo-one") {
  const result = await app.inject({
    method: "POST",
    url: "/api/v1/extract",
    headers: { "x-session-id": session },
    remoteAddress: "192.0.2.10",
    payload: examples.extract.request,
  });
  assert.equal(result.statusCode, 200);
  const data = result.json<ExtractResponse>();
  assert.ok(schemas.extract(data));
  return data;
}

const fakeTime = Date.UTC(2026, 11, 11, 10);
const minute = 60_000;

function backupStub(): Stub {
  let issued = 0;
  return (event, response) => {
    if (event.path === "/yandex") {
      replyJson(response, 503, { error: "test for temporary provider failure" });
    } else if (event.path === "/oauth") {
      issued++;
      replyJson(response, 200, { access_token: `test-access-${issued}`, expires_at: fakeTime + (30 + (issued - 1) * 31) * minute });
    } else {
      modelReply(response);
    }
  };
}

test("Yandex uses its documented model and project headers and returns verified live fields", async (t) => {
  const stub = await providerServer(t, (_event, response) => modelReply(response));
  const app = appFor(t, { llm: settings(stub.url) });
  const live = await extract(app);
  assert.deepEqual({ ...live, requestId: "req-01" }, examples.extract.response);
  assert.notEqual(live.requestId, "req-01");
  assert.deepEqual(stub.events.map(({ path }) => path), ["/yandex"]);
  const call = stub.events[0];
  assert.ok(call);
  assert.equal(call.headers.authorization, "Api-Key test-yandex-key");
  assert.equal(call.headers["openai-project"], "test-folder");
  const body = JSON.parse(call.body);
  assert.equal(body.model, "gpt://test-folder/yandexgpt-5.1");
  assert.equal(body.response_format.type, "json_schema");
  assert.ok(body.response_format.json_schema.schema.required.includes("offers"));
});

test("valid model JSON with a clipped SKU prefix is rejected against the source token", async (t) => {
  const forged = structuredQuotes();
  const offer = forged.offers[1];
  assert.ok(offer);
  offer.sku = "UF-42";
  offer.evidenceByCondition.sku = [{ sourceId: "q2:1", quote: "Артикул UF-42" }];
  assert.ok(schemas.modelExtraction(forged));
  const stub = await providerServer(t, (_event, response) => modelReply(response, forged));
  const result = await extract(appFor(t, { llm: settings(stub.url) }));
  assert.equal(result.source, "rules");
  assert.equal(result.fallbackReason, "invalid_output");
  assert.equal(result.offers[1]?.sku, "UF-42B");
  assert.equal(result.offers[1]?.decision, "manual_review");
  assert.deepEqual(result.offers[1]?.flags, ["sku_mismatch"]);
  assert.deepEqual(stub.events.map(({ path }) => path), ["/yandex"]);
});

test("short literal excerpts verify SKU, packaging, price, VAT and delivery from their cited lines", async (t) => {
  const parsed = shortQuotes();
  assert.ok(schemas.modelExtraction(parsed));
  const stub = await providerServer(t, (_event, response) => modelReply(response, parsed));
  const result = await extract(appFor(t, { llm: settings(stub.url) }));
  assert.equal(result.source, "yandexgpt");
  assert.equal(result.fallbackReason, null);
  assert.deepEqual(result.offers, examples.extract.response.offers);
});

test("combined SKU excerpts and a punctuated VAT rate substantiate the live extraction", async (t) => {
  const parsed = shortQuotes();
  const [first] = parsed.offers;
  assert.ok(first);
  first.evidenceByCondition.sku = [{ sourceId: "q1:1", quote: "Артикул" }, { sourceId: "q1:5", quote: "UF-42." }];
  first.evidenceByCondition.vat = [{ sourceId: "q1:3", quote: "НДС — 22% сверх цены" }];
  assert.ok(schemas.modelExtraction(parsed));

  const suiteData = loadSuites().map((suite) => ({
    ...suite,
    presets: suite.presets.map((preset) => preset.id !== "kp-01" ? preset : {
      ...preset,
      sources: preset.sources.flatMap((row) => {
        if (row.id === "q1:1") return [{ ...row, text: "Артикул" }, { ...row, id: "q1:5", text: "UF-42." }];
        if (row.id === "q1:3") return [{ ...row, text: "НДС — 22% сверх цены товара." }];
        return [row];
      }),
    }),
  }));
  const stub = await providerServer(t, (_event, response) => modelReply(response, parsed));
  const result = await extract(appFor(t, { llm: settings(stub.url), suiteData }));
  assert.equal(result.source, "yandexgpt");
  assert.equal(result.offers[0]?.sku, "UF-42");
  assert.deepEqual(result.offers[0]?.evidenceByCondition.sku, ["q1:1", "q1:5"]);
  assert.equal(result.offers[0]?.comparisonTotalKop, 1_684_000);
});

test("a clipped SKU in a substitute line cannot borrow a whole token from another line", async (t) => {
  const replies = ["Артикул", "Артикул UF-42."].map((quote) => {
    const parsed = shortQuotes();
    const [first] = parsed.offers;
    assert.ok(first);
    first.evidenceByCondition.sku = [{ sourceId: "q1:1", quote }, { sourceId: "q1:5", quote: "UF-42" }];
    assert.ok(schemas.modelExtraction(parsed));
    return parsed;
  });
  const suiteData = loadSuites().map((suite) => ({
    ...suite,
    presets: suite.presets.map((preset) => preset.id !== "kp-01" ? preset : {
      ...preset,
      sources: [...preset.sources, { id: "q1:5", conditions: ["sku" as const], text: "Возможная замена UF-42B." }],
    }),
  }));
  let call = 0;
  const stub = await providerServer(t, (_event, response) => modelReply(response, replies[call++]));
  const app = appFor(t, { llm: settings(stub.url), suiteData });
  for (const reply of replies) {
    const result = await extract(app);
    assert.equal(result.source, "rules", reply.offers[0]?.evidenceByCondition.sku[0]?.quote);
    assert.equal(result.fallbackReason, "invalid_output");
    assert.deepEqual(result.offers[0]?.evidenceByCondition.sku, ["q1:1"]);
  }
});

test("SKU citations need an occurrence that preserves both token boundaries on a mixed SKU line", async (t) => {
  const cases = [
    { sku: "UF-42", quotes: ["Предлагаем только UF-42"], source: "rules" },
    { sku: "UF-42B", quotes: ["UF-42B", "Предлагаем только UF-42"], source: "rules" },
    { sku: "UF-42B", quotes: ["UF-42B", "F-42B"], source: "rules" },
    { sku: "UF-42B", quotes: ["UF-42B"], source: "yandexgpt" },
  ] as const;
  const replies = cases.map(({ sku, quotes }) => {
    const parsed = shortQuotes();
    const second = parsed.offers[1];
    assert.ok(second);
    second.sku = sku;
    second.evidenceByCondition.sku = quotes.map((quote) => ({ sourceId: "q2:1", quote }));
    assert.ok(schemas.modelExtraction(parsed));
    return parsed;
  });
  const suiteData = loadSuites().map((suite) => ({
    ...suite,
    presets: suite.presets.map((preset) => preset.id !== "kp-01" ? preset : {
      ...preset,
      sources: preset.sources.map((row) => row.id === "q2:1" ? {
        ...row, text: "Старая серия UF-42BX. Запрошен артикул UF-42. Предлагаем только UF-42B, 159 ₽ за штуку.",
      } : row),
    }),
  }));
  let call = 0;
  const stub = await providerServer(t, (_event, response) => modelReply(response, replies[call++]));
  const app = appFor(t, { llm: settings(stub.url), suiteData });
  for (const { quotes, source } of cases) {
    const result = await extract(app);
    assert.equal(result.source, source, quotes.join(" + "));
    assert.equal(result.fallbackReason, source === "rules" ? "invalid_output" : null);
    assert.equal(result.offers[1]?.sku, "UF-42B");
    assert.deepEqual(result.offers[1]?.flags, ["sku_mismatch"]);
    assert.equal(result.offers[1]?.decision, "manual_review");
    assert.equal(result.offers[1]?.comparisonTotalKop, null);
  }
});

test("a SKU citation can omit an OEM prefix attached to the article label", async (t) => {
  const parsed = shortQuotes();
  const second = parsed.offers[1];
  assert.ok(second);
  second.evidenceByCondition.sku = [{ sourceId: "q2:1", quote: "артикул UF-42B" }];
  const suiteData = loadSuites().map((suite) => ({
    ...suite,
    presets: suite.presets.map((preset) => preset.id !== "kp-01" ? preset : {
      ...preset,
      sources: preset.sources.map((row) => row.id === "q2:1" ? {
        ...row, text: "OEM-артикул UF-42B, 159 ₽ за штуку.",
      } : row),
    }),
  }));
  const stub = await providerServer(t, (_event, response) => modelReply(response, parsed));
  const result = await extract(appFor(t, { llm: settings(stub.url), suiteData }));
  assert.equal(result.source, "yandexgpt");
  assert.equal(result.fallbackReason, null);
  assert.equal(result.offers[1]?.sku, "UF-42B");
  assert.deepEqual(result.offers[1]?.evidenceByCondition.sku, ["q2:1"]);
});

test("adjacent packaging and price excerpts remain separate when packaging is quoted first", async (t) => {
  const parsed = shortQuotes();
  const [first] = parsed.offers;
  assert.ok(first);
  first.evidenceByCondition.pack = [
    { sourceId: "q1:2", quote: "за упаковку из 10" },
    { sourceId: "q1:2", quote: "1 200 ₽" },
  ];
  assert.ok(schemas.modelExtraction(parsed));

  const stub = await providerServer(t, (_event, response) => modelReply(response, parsed));
  const result = await extract(appFor(t, { llm: settings(stub.url) }));
  assert.equal(result.source, "yandexgpt");
  assert.equal(result.offers[0]?.comparisonTotalKop, 1_684_000);
});

test("a matching first VAT rate cannot substantiate a conflicting later rate", async (t) => {
  const parsed = shortQuotes();
  const [first] = parsed.offers;
  assert.ok(first);
  assert.equal(first.vatRateBps, 2200);
  first.evidenceByCondition.vat = [
    { sourceId: "q1:3", quote: "НДС 22%" },
    { sourceId: "q1:3", quote: "2% сверх цены" },
  ];
  assert.ok(schemas.modelExtraction(parsed));

  const stub = await providerServer(t, (_event, response) => modelReply(response, parsed));
  const result = await extract(appFor(t, { llm: settings(stub.url) }));
  assert.equal(result.source, "rules");
  assert.equal(result.fallbackReason, "invalid_output");
});

test("reference lines and short excerpts normalize NBSP, extra spaces and typographic hyphens", async (t) => {
  const parsed = shortQuotes();
  const [first, second] = parsed.offers;
  assert.ok(first && second);
  first.evidenceByCondition.pack = [{ sourceId: "q1:2", quote: " 1\u00a0200   ₽ " }];
  second.evidenceByCondition.sku = [{ sourceId: "q2:1", quote: "UF–42B" }];
  const texts = new Map([
    ["q1:1", "Артикул UF‑42."],
    ["q1:2", "1\u202f200\u00a0₽ за упаковку из 10 шт."],
    ["q2:1", "Артикул UF—42B, 159\u00a0₽ за штуку."],
  ]);
  const suiteData = loadSuites().map((suite) => ({
    ...suite,
    presets: suite.presets.map((preset) => preset.id !== "kp-01" ? preset : {
      ...preset,
      sources: preset.sources.map((row) => ({ ...row, text: texts.get(row.id) ?? row.text })),
    }),
  }));
  const stub = await providerServer(t, (_event, response) => modelReply(response, parsed));
  const result = await extract(appFor(t, { llm: settings(stub.url), suiteData }));
  assert.equal(result.source, "yandexgpt");
  assert.deepEqual(result.offers, examples.extract.response.offers);
});

test("short excerpts cannot substantiate a clipped token or a different quoted price", async (t) => {
  const clipped = shortQuotes();
  const wrongAmount = shortQuotes();
  const editedSku = clipped.offers[1];
  const editedAmount = wrongAmount.offers[0];
  assert.ok(editedSku && editedAmount);
  editedSku.evidenceByCondition.sku = [{ sourceId: "q2:1", quote: "UF-42" }];
  editedAmount.quotedPriceKop = 20_000;
  editedAmount.evidenceByCondition.pack = [{ sourceId: "q1:2", quote: "200 ₽" }];
  const cases = [clipped, wrongAmount];
  let call = 0;
  const stub = await providerServer(t, (_event, response) => modelReply(response, cases[call++]));
  const app = appFor(t, { llm: settings(stub.url) });
  for (const parsed of cases) {
    assert.ok(schemas.modelExtraction(parsed));
    const result = await extract(app);
    assert.equal(result.source, "rules");
    assert.equal(result.fallbackReason, "invalid_output");
  }
});

for (const { condition, sourceId, quote, name } of [
  { condition: "pack", sourceId: "q1:2", quote: "200 ₽", name: "a clipped product price" },
  { condition: "vat", sourceId: "q1:3", quote: "цены", name: "a VAT excerpt without a rate or mode" },
  { condition: "delivery", sourceId: "q1:4", quote: "200 ₽", name: "a clipped delivery price" },
] as const) {
  test("rejects " + name + " even when the extracted offer is correct", async (t) => {
    const parsed = shortQuotes();
    const offer = parsed.offers[0];
    assert.ok(offer);
    assert.equal(offer.quotedPriceKop, 120_000);
    offer.evidenceByCondition[condition] = [{ sourceId, quote }];
    assert.ok(schemas.modelExtraction(parsed));

    const stub = await providerServer(t, (_event, response) => modelReply(response, parsed));
    const result = await extract(appFor(t, { llm: settings(stub.url) }));
    assert.equal(result.source, "rules");
    assert.equal(result.fallbackReason, "invalid_output");
    assert.deepEqual(result.offers, examples.extract.response.offers);
  });
}

test("a 503 triggers GigaChat with a cold OAuth cache, reuses tokens, and refreshes an expired token", async (t) => {
  let now = fakeTime;
  const stub = await providerServer(t, backupStub());
  const app = appFor(t, { llm: settings(stub.url), extractor: { now: () => now } });
  const started = performance.now();
  for (const session of ["first", "cached"]) {
    const response = await extract(app, session);
    assert.equal(response.source, "gigachat");
    assert.equal(response.fallbackReason, null);
  }
  now += 31 * minute;
  assert.equal((await extract(app, "expired")).source, "gigachat");
  assert.ok(performance.now() - started < 7_000);
  assert.deepEqual(stub.events.map(({ path }) => path), [
    "/yandex", "/oauth", "/giga", "/yandex", "/giga", "/yandex", "/oauth", "/giga",
  ]);
  assert.deepEqual(stub.events.filter(({ path }) => path === "/giga").map(({ headers }) => headers.authorization), [
    "Bearer test-access-1", "Bearer test-access-1", "Bearer test-access-2",
  ]);
  const oauth = stub.events.find(({ path }) => path === "/oauth");
  const model = stub.events.find(({ path }) => path === "/giga");
  assert.ok(oauth && model);
  assert.equal(oauth.headers.authorization, "Basic test-giga-key");
  assert.match(String(oauth.headers.rquid), /^[0-9a-f]{8}-[0-9a-f-]{27}$/);
  assert.equal(new URLSearchParams(oauth.body).get("scope"), "GIGACHAT_API_PERS");
  const body = JSON.parse(model.body);
  assert.equal(body.response_format.type, "json_schema");
  assert.equal(body.response_format.strict, true);
  assert.ok(body.response_format.schema.required.includes("offers"));
  assert.equal(body.response_format.json_schema, undefined);
});

test("two simultaneous fallbacks on cold start share a single OAuth request", async (t) => {
  const stub = await providerServer(t, backupStub());
  const app = appFor(t, { llm: settings(stub.url), extractor: { now: () => fakeTime } });
  const results = await Promise.all([extract(app, "parallel-one"), extract(app, "parallel-two")]);
  assert.ok(results.every(({ source }) => source === "gigachat"));
  assert.equal(stub.events.filter(({ path }) => path === "/oauth").length, 1);
});

test("an OAuth waiter timing out does not cancel the shared token needed by a later waiter", async (t) => {
  let sawOAuth: () => void = () => {};
  const oauthStarted = new Promise<void>((resolve) => { sawOAuth = resolve; });
  let yandexCalls = 0;
  const stub = await providerServer(t, (event, response) => {
    if (event.path === "/yandex") {
      if (++yandexCalls === 1) setTimeout(() => replyJson(response, 503, {}), 420);
      else replyJson(response, 503, {});
    } else if (event.path === "/oauth") {
      sawOAuth();
      setTimeout(() => replyJson(response, 200, { access_token: "shared-oauth-token" }), 170);
    } else {
      modelReply(response);
    }
  });
  const app = appFor(t, {
    llm: settings(stub.url), extractor: { totalTimeoutMs: 520, primaryTimeoutMs: 485 },
  });
  const short = extract(app, "short-waiter");
  await Promise.race([oauthStarted, short.then(() => { throw new Error("OAuth was not reached"); })]);
  const long = extract(app, "later-waiter");
  const [expired, completed] = await Promise.all([short, long]);
  assert.equal(expired.source, "rules");
  assert.equal(expired.fallbackReason, "timeout");
  assert.equal(completed.source, "gigachat");
  assert.equal(completed.fallbackReason, null);
  assert.equal(stub.events.filter(({ path }) => path === "/oauth").length, 1);
});

test("GigaChat 401 invalidates its cached token and the next request obtains a new token", async (t) => {
  let issued = 0;
  const stub = await providerServer(t, (event, response) => {
    if (event.path === "/yandex") replyJson(response, 503, {});
    else if (event.path === "/oauth") replyJson(response, 200, { access_token: "token-" + ++issued });
    else if (event.headers.authorization === "Bearer token-1") replyJson(response, 401, {});
    else modelReply(response);
  });
  const app = appFor(t, { llm: settings(stub.url), extractor: { now: () => fakeTime } });
  const rejected = await extract(app);
  assert.equal(rejected.source, "rules");
  assert.equal(rejected.fallbackReason, "provider_error");
  const refreshed = await extract(app);
  assert.equal(refreshed.source, "gigachat");
  assert.deepEqual(stub.events.filter(({ path }) => path === "/giga").map(({ headers }) => headers.authorization), [
    "Bearer token-1", "Bearer token-2",
  ]);
  assert.equal(issued, 2);
});

test("TLS verifies both endpoints and a container trusting its CA can switch after 503 with a stale token", async (t) => {
  const cert = await generate([{ name: "commonName", value: "localhost" }], {
    algorithm: "sha256",
    extensions: [
      { name: "basicConstraints", cA: true },
      { name: "keyUsage", keyCertSign: true, digitalSignature: true, keyEncipherment: true },
      { name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] },
    ],
  });
  const tls = await providerServer(t, backupStub(), { key: cert.private, cert: cert.cert });
  const plain = await providerServer(t, backupStub());
  const { gigachat } = settings(tls.url);
  assert.ok(gigachat);
  const base = { disabled: false, quota, gigachat };
  const noOAuthTrust = await extract(appFor(t, { llm: base }));
  assert.equal(noOAuthTrust.fallbackReason, "provider_error");
  assert.equal(tls.events.length, 0);
  const noApiTrust = await extract(appFor(t, {
    llm: { ...base, gigachat: { ...gigachat, tokenUrl: `${plain.url}/oauth` } },
    extractor: { now: () => fakeTime },
  }));
  assert.equal(noApiTrust.fallbackReason, "provider_error");
  assert.equal(tls.events.length, 0);
  assert.deepEqual(plain.events.map(({ path }) => path), ["/oauth"]);

  const directory = await mkdtemp(fileURLToPath(new URL("../../../.tls-test-", import.meta.url)));
  const caFile = join(directory, "local-ca.pem");
  await writeFile(caFile, cert.cert);
  t.after(async () => { await unlink(caFile); await rmdir(directory); });
  const source = `
    import { buildApp } from ${JSON.stringify(new URL("../src/app.ts", import.meta.url).href)};
    let now = ${fakeTime};
    const app = buildApp({ logger: false, llm: ${JSON.stringify(settings(tls.url))}, extractor: { now: () => now } });
    try {
      const outcomes = [];
      for (let index = 0; index < 2; index++) {
        const started = performance.now();
        const response = await app.inject({
          method: 'POST', url: '/api/v1/extract', payload: ${JSON.stringify(examples.extract.request)}
        });
        outcomes.push([response.statusCode, response.json().source, performance.now() - started < 7000]);
        now += 31 * 60000;
      }
      console.log(JSON.stringify(outcomes));
    } finally { await app.close(); }
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", source], {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    env: { ...process.env, NODE_EXTRA_CA_CERTS: caFile },
    timeout: 20_000,
  });
  assert.deepEqual(JSON.parse(stdout.trim()), [[200, "gigachat", true], [200, "gigachat", true]]);
  assert.deepEqual(tls.events.map(({ path }) => path), ["/yandex", "/oauth", "/giga", "/yandex", "/oauth", "/giga"]);
});

test("the total deadline includes both providers and OAuth before deterministic timeout fallback", async (t) => {
  const stub = await providerServer(t, (event, response) => {
    if (event.path === "/oauth") replyJson(response, 200, { access_token: "test-token" });
  });
  const app = appFor(t, {
    llm: settings(stub.url), extractor: { totalTimeoutMs: 480, primaryTimeoutMs: 120 },
  });
  const started = performance.now();
  const result = await extract(app);
  assert.equal(result.source, "rules");
  assert.equal(result.fallbackReason, "timeout");
  assert.ok(performance.now() - started < 1600);
  assert.deepEqual(stub.events.map(({ path }) => path), ["/yandex", "/oauth", "/giga"]);
});

test("two provider failures use rules, and provider 429 skips the backup", async (t) => {
  const stub = await providerServer(t, (event, response) => {
    if (event.path === "/oauth") replyJson(response, 200, { access_token: "test-token" });
    else replyJson(response, 503, { error: "provider down" });
  });
  const result = await extract(appFor(t, { llm: settings(stub.url) }));
  assert.equal(result.source, "rules");
  assert.equal(result.fallbackReason, "provider_error");
  assert.deepEqual(stub.events.map(({ path }) => path), ["/yandex", "/oauth", "/giga"]);
  const limited = await providerServer(t, (_event, response) => replyJson(response, 429, { error: "limit" }));
  const overflow = await extract(appFor(t, { llm: settings(limited.url) }));
  assert.equal(overflow.source, "rules");
  assert.equal(overflow.fallbackReason, "quota");
  assert.deepEqual(limited.events.map(({ path }) => path), ["/yandex"]);
});

test("a shared NAT address does not merge sessions and excess local quota remains a 200", async (t) => {
  const stub = await providerServer(t, (_event, response) => modelReply(response));
  const app = appFor(t, {
    llm: { ...settings(stub.url), quota: { sessionLimit: 1, instanceLimit: 2, concurrency: 1 } },
  });
  assert.equal((await extract(app, "hotel-one")).source, "yandexgpt");
  const excess = await extract(app, "hotel-one");
  assert.equal(excess.source, "rules");
  assert.equal(excess.fallbackReason, "quota");
  assert.equal((await extract(app, "hotel-two")).source, "yandexgpt");
  assert.equal((await extract(app, "hotel-three")).fallbackReason, "quota");
  assert.equal(stub.events.length, 2);
});

test("two API instances sharing a QuotaStore admit just one paid call", async (t) => {
  const stub = await providerServer(t, (_event, response) => modelReply(response));
  const quotaStore = new ModelQuota({ sessionLimit: 5, instanceLimit: 1, concurrency: 2 });
  const first = appFor(t, { llm: settings(stub.url), quotaStore });
  const second = appFor(t, { llm: settings(stub.url), extractor: { quotaStore } });
  assert.equal((await extract(first, "one")).source, "yandexgpt");
  const excess = await extract(second, "two");
  assert.equal(excess.source, "rules");
  assert.equal(excess.fallbackReason, "quota");
  assert.deepEqual(stub.events.map(({ path }) => path), ["/yandex"]);
});

test("concurrency rejects another live call while a slot is held and admits calls after release", async (t) => {
  let markStarted: (response: ServerResponse) => void = () => {};
  const started = new Promise<ServerResponse>((resolve) => { markStarted = resolve; });
  let calls = 0;
  const stub = await providerServer(t, (_event, response) => {
    if (++calls === 1) markStarted(response);
    else modelReply(response);
  });
  const app = appFor(t, { llm: { ...settings(stub.url), quota: { ...quota, concurrency: 1 } } });
  const first = extract(app, "holding");
  const liveResponse = await Promise.race([started, first.then(() => { throw new Error("Live request was not reached"); })]);
  const blocked = await extract(app, "blocked");
  assert.equal(blocked.source, "rules");
  assert.equal(blocked.fallbackReason, "quota");
  assert.equal(stub.events.length, 1);
  modelReply(liveResponse);
  assert.equal((await first).source, "yandexgpt");
  assert.equal((await extract(app, "next")).source, "yandexgpt");
  assert.equal(stub.events.length, 2);
});

test("a rejecting quota release preserves the successful live HTTP response", async (t) => {
  const stub = await providerServer(t, (_event, response) => modelReply(response));
  let releases = 0;
  const app = appFor(t, {
    llm: settings(stub.url),
    quotaStore: {
      take: () => async () => {
        releases++;
        throw new Error("simulated failure releasing quota");
      },
    },
  });
  const result = await extract(app);
  assert.equal(releases, 1);
  assert.equal(result.source, "yandexgpt");
  assert.equal(result.fallbackReason, null);
  assert.deepEqual(result.offers, examples.extract.response.offers);
});

test("an oversized POST is rejected before either provider and LLM_DISABLED never calls them", async (t) => {
  const stub = await providerServer(t, (_event, response) => modelReply(response));
  const app = appFor(t, { llm: settings(stub.url) });
  const oversized = await app.inject({
    method: "POST", url: "/api/v1/extract", payload: { ...examples.extract.request, padding: "A".repeat(16 * 1024) },
  });
  assert.equal(oversized.statusCode, 413);
  const error = oversized.json();
  assert.ok(schemas.error(error));
  assert.equal(error.code, "payload_too_large");
  const offline = appFor(t, {
    llm: readLlmSettings({
      LLM_DISABLED: "1", YANDEX_API_KEY: "test-yandex", YANDEX_FOLDER_ID: "test-folder", YANDEXGPT_URL: `${stub.url}/yandex`,
      GIGACHAT_AUTH_KEY: "test-giga", GIGACHAT_URL: `${stub.url}/giga`, GIGACHAT_TOKEN_URL: `${stub.url}/oauth`,
    }),
  });
  const fallback = await extract(offline);
  assert.equal(fallback.source, "rules");
  assert.equal(fallback.fallbackReason, "offline");
  assert.deepEqual(fallback.offers, examples.extract.response.offers);
  assert.equal(stub.events.length, 0);
});
