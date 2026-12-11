import { maximumMonthlyPackages, overrideKeys } from "../../../contracts/v1/types.js";
import type {
  Assumptions, CandidateResult, EvaluateRequest, EvaluateResponse, PoolPreview, ReasonCode,
} from "../../../contracts/v1/types.js";
import type { BenchmarkProfile, Suite } from "./contracts.js";
import { scoreProfile } from "./benchmark.js";
import { roundHalfAway } from "./money.js";

const poolMembers = 3;

function compareId(left: { id: string }, right: { id: string }): number {
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function monthlyLabor(assumptions: Assumptions, volume: number) {
  const hourlyCost = BigInt(assumptions.laborHourKop) * BigInt(volume);
  return {
    manual: roundHalfAway(hourlyCost * BigInt(assumptions.manualMinutes), 60n),
    review: roundHalfAway(hourlyCost * BigInt(assumptions.reviewMinutes), 60n),
  };
}

function lossAt(
  candidate: { criticalMisses: number; ordinaryErrors: number },
  cases: number,
  assumptions: Assumptions,
  volume: number,
): number {
  const critical = BigInt(candidate.criticalMisses) * BigInt(assumptions.criticalLossKop);
  const ordinary = BigInt(candidate.ordinaryErrors) * BigInt(assumptions.ordinaryLossKop);
  return roundHalfAway(BigInt(volume) * (critical + ordinary), BigInt(cases));
}

function assessCandidate(
  profile: BenchmarkProfile,
  suite: Suite,
  assumptions: Assumptions,
  volume: number,
  labor: ReturnType<typeof monthlyLabor>,
  criticalCases: number,
): CandidateResult {
  const score = scoreProfile(suite.cases, profile);
  const total = suite.cases.length;
  const loss = total === 0 ? null : lossAt(score, total, assumptions, volume);
  const net = loss === null ? null : labor.manual - labor.review - assumptions.monthlyTcoKop - loss;
  const reasons: ReasonCode[] = [];
  const evidenceSufficient = total > 0 && total >= suite.gates.minCases && criticalCases >= suite.gates.minCriticalCases;
  if (evidenceSufficient) {
    if (score.criticalMisses > suite.gates.maxCriticalMisses) reasons.push("critical_miss");
    if (score.correct * 10_000 < suite.gates.minAccuracyBps * total) reasons.push("accuracy_below_floor");
    if (net !== null && net <= 0) reasons.push("non_positive_effect");
  } else {
    reasons.push("insufficient_sample");
  }
  const decision = evidenceSufficient ? reasons.length === 0 ? "shadow_pilot" : "stop" : "insufficient_evidence";
  const sample = profile.answers.find((answer) => answer.caseId === profile.previewCaseId) ?? null;
  return {
    id: profile.id,
    displayName: profile.displayName,
    ...score,
    accuracyBps: total === 0 ? null : roundHalfAway(BigInt(score.correct) * 10_000n, BigInt(total)),
    projectedLossKop: loss,
    netMonthlyKop: net,
    paybackMonths: decision === "shadow_pilot" && net !== null && net > 0
      ? roundHalfAway(BigInt(assumptions.setupBudgetKop) * 100n, BigInt(net)) / 100
      : null,
    decision,
    reasonCodes: reasons,
    psr60d: { status: "no_observations", label: "нет наблюдений (демо)", eligibleLaunches: 0, rateBps: null },
    responsePreview: { sample, formatValidation: sample ? "passed" : "failed" },
  };
}

function breakEven(
  candidate: CandidateResult, total: number, assumptions: Assumptions, tcoKop: number,
): number | null {
  for (let volume = 0; volume <= maximumMonthlyPackages; volume++) {
    const { manual, review } = monthlyLabor(assumptions, volume);
    if (manual - review - tcoKop - lossAt(candidate, total, assumptions, volume) > 0) return volume;
  }
  return null;
}

function calculatePool(candidates: CandidateResult[], total: number, assumptions: Assumptions): PoolPreview | null {
  const sharedTco = assumptions.monthlyTcoKop;
  const share = Math.ceil(sharedTco / poolMembers);
  const possible = candidates.flatMap((candidate) => {
    if (candidate.reasonCodes.length !== 1 || candidate.reasonCodes[0] !== "non_positive_effect") return [];
    if (candidate.netMonthlyKop === null) return [];
    const net = candidate.netMonthlyKop + sharedTco - share;
    return net > 0 ? [{ id: candidate.id, candidate, soloNet: candidate.netMonthlyKop, net }] : [];
  });
  const winner = possible.sort((left, right) => right.net - left.net || compareId(left, right))[0];
  if (!winner) return null;
  const profile = winner.candidate;
  const poolMin = breakEven(profile, total, assumptions, share);
  if (poolMin === null) throw new Error("Positive pool effect must have a volume within the scenario range");
  return {
    profileId: profile.id,
    memberCount: poolMembers,
    sharedMonthlyTcoKop: sharedTco,
    tcoShareKop: share,
    soloNetMonthlyKop: winner.soloNet,
    poolNetMonthlyKop: winner.net,
    soloBreakEvenPackages: breakEven(profile, total, assumptions, sharedTco),
    poolBreakEvenPackages: poolMin,
    hypothesis: true,
  };
}

function reportPath(request: EvaluateRequest): string {
  const query = new URLSearchParams({ volume: String(request.monthlyPackages) });
  for (const key of overrideKeys) {
    const value = request.overrides?.[key];
    if (value !== undefined) query.set(key, String(value));
  }
  return `/report/${request.scenarioId}/${request.suiteVersion}/${request.scoringVersion}?${query}`;
}

export function evaluateSuite(suite: Suite, request: EvaluateRequest): EvaluateResponse {
  const assumptions = { ...suite.assumptions, ...request.overrides };
  const total = suite.cases.length;
  const critical = suite.cases.filter(({ reference }) => reference.criticalFlags.length > 0).length;
  const volume = request.monthlyPackages;
  const labor = monthlyLabor(assumptions, volume);
  const candidates = suite.profiles.map((profile) => assessCandidate(profile, suite, assumptions, volume, labor, critical)).sort(compareId);
  const eligible = candidates
    .filter((candidate) => candidate.decision === "shadow_pilot")
    .sort((left, right) => (right.netMonthlyKop ?? 0) - (left.netMonthlyKop ?? 0) || compareId(left, right))[0];
  return {
    scenarioId: suite.scenarioId,
    suiteVersion: suite.suiteVersion,
    scoringVersion: suite.scoringVersion,
    dataKind: "synthetic",
    predictionsOrigin: "synthetic_profiles",
    totalCases: total,
    criticalCases: critical,
    monthlyPackages: volume,
    manualCostKop: labor.manual,
    reviewCostKop: labor.review,
    monthlyTcoKop: assumptions.monthlyTcoKop,
    setupBudgetKop: assumptions.setupBudgetKop,
    effectiveAssumptions: {
      laborHourKop: assumptions.laborHourKop,
      criticalLossKop: assumptions.criticalLossKop,
      ordinaryLossKop: assumptions.ordinaryLossKop,
    },
    candidates,
    eligibleCandidateId: eligible?.id ?? null,
    poolPreview: eligible ? null : calculatePool(candidates, total, assumptions),
    pilotBrief: eligible
      ? { candidateId: eligible.id, pilotDays: 14, ownerRole: "Владелец закупок", gates: suite.gates, juniorArtifact: suite.juniorArtifact }
      : null,
    manualChecklist: suite.manualChecklist,
    reportPath: reportPath(request),
  };
}
