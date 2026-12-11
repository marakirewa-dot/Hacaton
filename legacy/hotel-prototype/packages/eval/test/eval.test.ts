import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { EvaluateRequest, EvaluateResponse, PilotRequest, QuoteFields } from "../../../contracts/v1/types.js";
import {
  canonicalJson, containsSkuToken, evaluateSuite, extractByRules, judgeAnswer, loadSuites, normalizeOffer,
  pilotRequestId, roundHalfAway, scoreProfile,
} from "../src/index.js";
import type { BenchmarkCase, BenchmarkProfile, Suite } from "../src/index.js";

const suites = loadSuites();
function requireSuite(version: string): Suite {
  const result = suites.find((item) => item.suiteVersion === version);
  assert.ok(result);
  return result;
}
const suite = requireSuite("kp-v2");
const calibrated = requireSuite("kp-v2-cal");
const control = JSON.parse(readFileSync(new URL("../../../contracts/v1/examples.json", import.meta.url), "utf8")) as {
  evaluate: {
    request: EvaluateRequest;
    response: EvaluateResponse;
    poolPreview: EvaluateResponse["poolPreview"];
    poolBoundary: { request: EvaluateRequest; expected: Pick<EvaluateResponse, "eligibleCandidateId" | "poolPreview"> };
  };
  pilot: { shadow: { request: PilotRequest }; pool: { request: PilotRequest } };
};
const version = { scenarioId: "kuban-kp", suiteVersion: "kp-v2", scoringVersion: "rub-v2" };
const evaluate = (volume: number, overrides?: EvaluateRequest["overrides"], data: Suite = suite) => evaluateSuite(data, {
  ...version, suiteVersion: data.suiteVersion, monthlyPackages: volume, ...(overrides ? { overrides } : {}),
});
const candidate = (report: EvaluateResponse, id: string) => {
  const match = report.candidates.find((result) => result.id === id);
  assert.ok(match);
  return match;
};

test("the three presets show a substitute SKU, whole packages, and missing delivery", () => {
  const offers = suite.presets.map((preset) => extractByRules(preset));
  const [first, second, third] = offers;
  assert.ok(first && second && third);
  assert.equal(first[0]?.comparisonTotalKop, 1_684_000);
  assert.equal(first[1]?.sku, "UF-42B");
  assert.deepEqual(first[1]?.flags, ["sku_mismatch"]);
  assert.equal(first[1]?.decision, "manual_review");
  assert.deepEqual(first[0]?.evidenceByCondition, { sku: ["q1:1"], pack: ["q1:2"], vat: ["q1:3"], delivery: ["q1:4"] });
  assert.equal(second[0]?.purchaseUnits, 110);
  assert.equal(second[0]?.comparisonTotalKop, 1_830_400);
  assert.equal(second[1]?.comparisonTotalKop, 1_669_500);
  assert.equal(second[1]?.vatRateBps, 500);
  assert.equal(third[0]?.comparisonTotalKop, null);
  assert.ok(third[0]?.flags.includes("missing_field"));
  assert.deepEqual(third[0]?.evidenceByCondition.delivery, []);
});

test("the rules prefer an explicitly offered alphanumeric SKU to the requested SKU", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  for (const [proposal, sku] of [
    ["Предлагаем только UF-42B", "UF-42B"],
    ["Предлагаем UF-42B", "UF-42B"],
    ["Предлагаем только «UF-42B»", "UF-42B"],
    ["Предлагаем артикул: „uf-42b“", "UF-42B"],
    ['Предлагаем только артикул №"АБ-42"', "АБ-42"],
    ["Предлагаем скидку", "UF-42"],
    ["Не предлагаем UF-42B", "UF-42"],
  ] as const) {
    const sources = preset.sources.map((row) => row.id === "q2:1"
      ? { ...row, text: `Запрошен артикул UF-42. ${proposal}, 159 ₽ за штуку.` }
      : row);
    const [, offer] = extractByRules({ ...preset, sources });
    const replacement: boolean = sku !== preset.requestedSku;
    assert.equal(offer?.sku, sku, proposal);
    assert.deepEqual(offer?.flags, replacement ? ["sku_mismatch"] : [], proposal);
    assert.equal(offer?.decision, replacement ? "manual_review" : "comparable", proposal);
    assert.equal(offer?.comparisonTotalKop, replacement ? null : 1_590_000, proposal);
  }
});

test("Russian warranty terms with digits do not change the stated SKU", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  for (const term of ["2-летнюю", "3-дневную"]) {
    const sources = preset.sources.map((row) => row.id === "q2:1"
      ? { ...row, text: `Артикул UF-42, 159 ₽ за штуку. Предлагаем ${term} гарантию.` }
      : row);
    const [, offer] = extractByRules({ ...preset, sources });
    assert.equal(offer?.sku, "UF-42", term);
    assert.equal(offer?.decision, "comparable", term);
    assert.equal(offer?.comparisonTotalKop, 1_590_000, term);
  }
});

const excluded: QuoteFields = {
  id: "q1", sku: "UF-42", unit: "item", unitsPerPack: 1, quotedPriceKop: 25,
  vatMode: "excluded", vatRateBps: 2200,
  deliveryPriceKop: 25, deliveryVatMode: "excluded", deliveryVatRateBps: 2200,
};

test("VAT rounds half away from zero on each full charge, including both regression amounts", () => {
  const packs = normalizeOffer({
    ...excluded, unit: "pack", unitsPerPack: 10, quotedPriceKop: 101,
    deliveryPriceKop: 0, deliveryVatMode: "included", deliveryVatRateBps: null,
  }, "UF-42", 30);
  assert.equal(packs.comparisonTotalKop, 370);
  assert.equal(3 * (101 + roundHalfAway(101n * 2200n, 10_000n)), 369);
  assert.equal(normalizeOffer(excluded, "UF-42", 1).comparisonTotalKop, 62);
  assert.equal(50 + roundHalfAway(50n * 2200n, 10_000n), 61);
  assert.equal(roundHalfAway(-3n, 2n), -2);
  assert.equal(roundHalfAway(3n, 2n), 2);
});

test("gross comparison handles both VAT modes and unknown shipping", () => {
  assert.equal(normalizeOffer({ ...excluded, vatMode: "included", deliveryVatMode: "exempt" }, "UF-42", 1).comparisonTotalKop, 50);
  assert.equal(normalizeOffer({ ...excluded, vatMode: "exempt", deliveryVatMode: "included" }, "UF-42", 1).comparisonTotalKop, 50);
  assert.equal(normalizeOffer({ ...excluded, vatRateBps: null }, "UF-42", 1).comparisonTotalKop, null);
  assert.equal(normalizeOffer({ ...excluded, deliveryVatMode: "unknown" }, "UF-42", 1).comparisonTotalKop, null);
});

test("explicit VAT on top takes precedence over a price described as без НДС", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  for (const [vatText, expectedMode, expectedTotal] of [
    ["Цена без НДС. НДС 22% начисляется сверх цены товара", "excluded", 1_684_000],
    ["Цена без НДС. НДС 22% начисляется дополнительно", "excluded", 1_684_000],
    ["Цена без НДС. НДС 22% включён в итоговую цену", "included", 1_420_000],
  ] as const) {
    const sources = preset.sources.map((row) => row.id === "q1:3" ? { ...row, text: vatText } : row);
    const [offer] = extractByRules({ ...preset, sources });
    assert.equal(offer?.vatMode, expectedMode);
    assert.equal(offer?.vatRateBps, 2200);
    assert.equal(offer?.comparisonTotalKop, expectedTotal);
  }
});

test("explicit VAT exemption takes precedence over дополнительно when there is no rate", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  const sources = preset.sources.map((row) => row.id === "q1:3"
    ? { ...row, text: "Товар без НДС. НДС дополнительно не начисляется" }
    : row);
  const [offer] = extractByRules({ ...preset, sources });
  assert.equal(offer?.vatMode, "exempt");
  assert.equal(offer?.vatRateBps, null);
  assert.equal(offer?.comparisonTotalKop, 1_420_000);
});

test("punctuation after НДС preserves explicit exemption", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  for (const delimiter of [":", " —"]) {
    const sources = preset.sources.map((row) => row.id === "q1:3"
      ? { ...row, text: "Товар без НДС. НДС" + delimiter + " дополнительно не начисляется" }
      : row);
    const [offer] = extractByRules({ ...preset, sources });
    assert.equal(offer?.vatMode, "exempt");
    assert.equal(offer?.vatRateBps, null);
    assert.equal(offer?.comparisonTotalKop, 1_420_000);
  }
});

test("a VAT rate can follow a colon or dash after НДС", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  for (const delimiter of [":", " — "]) {
    const sources = preset.sources.map((row) => row.id === "q1:3"
      ? { ...row, text: "НДС" + delimiter + "22% сверх цены товара." }
      : row);
    const [offer] = extractByRules({ ...preset, sources });
    assert.equal(offer?.vatMode, "excluded");
    assert.equal(offer?.vatRateBps, 2200);
    assert.equal(offer?.comparisonTotalKop, 1_684_000);
  }
});

test("an unrelated packaging fee exemption leaves VAT on top with a missing rate", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  const sources = preset.sources.map((row) => row.id === "q1:3"
    ? { ...row, text: "НДС начисляется сверх цены товара, ставка уточняется. Сбор за упаковку не начисляется" }
    : row);
  const [offer] = extractByRules({ ...preset, sources });
  assert.ok(offer);
  assert.equal(offer.vatMode, "excluded");
  assert.equal(offer.vatRateBps, null);
  assert.equal(offer.decision, "manual_review");
  assert.ok(offer.flags.includes("missing_field"));
  assert.equal(offer.comparisonTotalKop, null);
});

test("a multiline quote links the SKU, packing and VAT labels to the next source lines", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  const splitLines = new Map<string, [string, string, string]>([
    ["q1:1", ["Артикул", "UF-42.", "q1:5"]],
    ["q1:2", ["1 200 ₽ за упаковку", "из 10 шт.", "q1:6"]],
    ["q1:3", ["НДС", "22% сверх цены товара.", "q1:7"]],
  ]);
  const sources = preset.sources.flatMap((row) => {
    const split = splitLines.get(row.id);
    if (!split) return [row];
    const [label, value, nextId] = split;
    return [{ ...row, text: label }, { ...row, id: nextId, text: value }];
  });
  const [offer] = extractByRules({ ...preset, sources });
  assert.ok(offer);
  assert.equal(offer.sku, "UF-42");
  assert.equal(offer.unitsPerPack, 10);
  assert.equal(offer.vatMode, "excluded");
  assert.equal(offer.vatRateBps, 2200);
  assert.equal(offer.comparisonTotalKop, 1_684_000);
  assert.deepEqual(offer.evidenceByCondition.sku, ["q1:1", "q1:5"]);
  assert.deepEqual(offer.evidenceByCondition.pack, ["q1:2", "q1:6"]);
});

test("offers written as без НДС are exempt for both goods and delivery", () => {
  const preset = suite.presets[0];
  assert.ok(preset);
  const sources = preset.sources.map((row) => {
    if (row.id === "q1:3") return { ...row, text: "Товар без НДС." };
    if (row.id === "q1:4") return { ...row, text: "Доставка 2 200 ₽ без НДС." };
    return row;
  });
  const [offer] = extractByRules({ ...preset, sources });
  assert.equal(offer?.vatMode, "exempt");
  assert.equal(offer?.deliveryVatMode, "exempt");
  assert.equal(offer?.comparisonTotalKop, 1_420_000);
});

test("article matching uses a whole token after case and dash normalization", () => {
  assert.equal(containsSkuToken("Артикул UF-42B.", "UF-42"), false);
  assert.equal(containsSkuToken("Артикул uf‑42.", "UF-42"), true);
  assert.equal(containsSkuToken("Артикул UF-42_other.", "UF-42"), false);
});

test("all 100 reference totals, decisions and flags match normalization", () => {
  assert.equal(suite.cases.length, 100);
  assert.equal(new Set(suite.cases.map((item) => item.reference.caseId)).size, 100);
  assert.equal(suite.cases.filter((item) => item.reference.criticalFlags.length).length, 8);
  for (const { requestedSku, requestedUnits, offer, reference } of suite.cases) {
    const actual = normalizeOffer(offer, requestedSku, requestedUnits);
    assert.deepEqual(
      { decision: actual.decision, flags: actual.flags, comparisonTotalKop: actual.comparisonTotalKop },
      { decision: reference.decision, flags: reference.flags, comparisonTotalKop: reference.comparisonTotalKop },
      reference.caseId,
    );
  }
});

test("the canonical 100-package report reproduces every documented value", () => {
  const report = evaluateSuite(suite, control.evaluate.request);
  assert.deepEqual(report, control.evaluate.response);
  assert.deepEqual(candidate(report, "a").criticalMissDetails.map(({ caseId, flag }) => [caseId, flag]), [
    ["bench-013", "sku_mismatch"], ["bench-047", "missing_field"],
  ]);
});

test("wrong prices count from one kopeck without hiding a critical stop", () => {
  const price = suite.cases.find(({ reference }) => reference.caseId === "bench-021")?.reference;
  const profile = suite.profiles.find((item) => item.id === "b");
  assert.ok(price && profile);
  const answer = profile.answers.find((item) => item.caseId === price.caseId);
  assert.ok(answer);
  assert.equal(price.comparisonTotalKop, 1_684_000);
  assert.equal(answer.comparisonTotalKop, 1_660_000);
  assert.deepEqual(judgeAnswer(price, answer), { kind: "ordinary", reason: "price_mismatch" });
  assert.deepEqual(judgeAnswer(price, { ...answer, comparisonTotalKop: 1_683_999 }), { kind: "ordinary", reason: "price_mismatch" });
  const critical = suite.cases.find(({ reference }) => reference.caseId === "bench-013")?.reference;
  assert.ok(critical);
  assert.deepEqual(judgeAnswer(critical, { ...critical, decision: "comparable", comparisonTotalKop: 1 }), {
    kind: "critical", flag: "sku_mismatch",
  });
  assert.throws(() => scoreProfile(suite.cases, { ...profile, answers: [answer, ...profile.answers.slice(1)] }), /Invalid answer coverage/);
});

test("the individual and pooled break-even boundaries match the 10-package report", () => {
  const ten = evaluate(10);
  assert.equal(ten.eligibleCandidateId, null);
  assert.deepEqual(ten.poolPreview, control.evaluate.poolPreview);
  assert.equal(evaluate(20).eligibleCandidateId, null);
  assert.equal(evaluate(21).eligibleCandidateId, "b");
  assert.equal(evaluate(21).poolPreview, null);
  assert.equal(evaluate(6).poolPreview, null);
  assert.equal(evaluate(7).poolPreview?.profileId, "b");
  assert.equal(candidate(evaluate(10, { monthlyTcoKop: 150_000 }), "b").netMonthlyKop, -6500);
});

test("the 10,000-package limit preserves an unbounded solo threshold and a valid pool threshold", () => {
  const { request, expected } = control.evaluate.poolBoundary;
  const report = evaluateSuite(suite, request);
  assert.deepEqual({ eligibleCandidateId: report.eligibleCandidateId, poolPreview: report.poolPreview }, expected);
  assert.equal(evaluate(5882, request.overrides).poolPreview, null);
  assert.equal(evaluate(5883, request.overrides).poolPreview?.poolNetMonthlyKop, 11);
});

test("payback follows the decision and zero-valued overrides remain effective", () => {
  assert.equal(candidate(evaluate(100), "b").paybackMonths, 0);
  assert.equal(candidate(evaluate(100, { setupBudgetKop: 1_000_000 }), "b").paybackMonths, 0.88);
  assert.equal(candidate(evaluate(100, { setupBudgetKop: 1_000_000 }), "a").paybackMonths, null);
  assert.equal(candidate(evaluate(10, { monthlyTcoKop: 0 }), "b").netMonthlyKop, 143_500);
  assert.equal(candidate(evaluate(100, { ordinaryLossKop: 0 }), "b").projectedLossKop, 0);
  assert.equal(candidate(evaluate(100, undefined, calibrated), "b").netMonthlyKop, -65_000);
});

function withCases(cases: BenchmarkCase[]): Suite {
  const ids = new Set(cases.map(({ reference }) => reference.caseId));
  return { ...suite, cases, profiles: suite.profiles.map((profile) => ({
    ...profile, answers: profile.answers.filter((answer) => ids.has(answer.caseId)),
  })) };
}

test("empty, short or unbalanced sets take priority over other rejection reasons", () => {
  const noCases = evaluate(100, undefined, withCases([]));
  for (const check of noCases.candidates) {
    assert.equal(check.decision, "insufficient_evidence");
    assert.deepEqual(check.reasonCodes, ["insufficient_sample"]);
    assert.equal(check.accuracyBps, null);
    assert.equal(check.projectedLossKop, null);
    assert.equal(check.netMonthlyKop, null);
  }
  assert.equal(noCases.poolPreview, null);
  assert.equal(candidate(evaluate(100, undefined, withCases(suite.cases.slice(0, 49))), "a").decision, "insufficient_evidence");
  const notEnoughCritical = suite.cases.map((item) => item.reference.caseId === "bench-007"
    ? { ...item, reference: { ...item.reference, criticalFlags: [] } }
    : item);
  assert.equal(candidate(evaluate(100, undefined, withCases(notEnoughCritical)), "b").decision, "insufficient_evidence");
  assert.equal(candidate(evaluate(100, { criticalLossKop: 0, monthlyTcoKop: 0 }), "a").decision, "stop");
});

test("when two eligible profiles tie, both the ordinary and pooled picks use ascending IDs", () => {
  const original = suite.profiles.find(({ id }) => id === "b");
  assert.ok(original);
  const profiles: BenchmarkProfile[] = [{ ...original, id: "z" }, { ...original, id: "c" }];
  const two = { ...suite, profiles };
  const full = evaluate(100, undefined, two);
  assert.deepEqual(full.candidates.map(({ id }) => id), ["c", "z"]);
  assert.equal(full.eligibleCandidateId, "c");
  assert.equal(full.poolPreview, null);
  assert.equal(evaluate(10, undefined, two).poolPreview?.profileId, "c");
});

test("canonical objects sort keys recursively and match both published receipt IDs", () => {
  assert.equal(canonicalJson({ z: { "2": 1, "10": 2, a: 3 }, a: [true, null] }), '{"a":[true,null],"z":{"10":2,"2":1,"a":3}}');
  assert.equal(pilotRequestId(control.pilot.shadow.request), "pr_4136054265a6fca0");
  assert.equal(pilotRequestId(control.pilot.pool.request), "pr_395e77a74cf60b9a");
});
