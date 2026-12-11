import type { BenchmarkAnswer, BenchmarkReference, CriticalMissDetail, QuoteFlag } from "../../../contracts/v1/types.js";
import type { BenchmarkCase, BenchmarkProfile } from "./contracts.js";

export type BenchmarkJudgment =
  | { kind: "correct" }
  | { kind: "critical"; flag: QuoteFlag }
  | { kind: "ordinary"; reason: "price_mismatch" | "decision_mismatch" | "flags_mismatch" };

export function judgeAnswer(reference: BenchmarkReference, answer: BenchmarkAnswer): BenchmarkJudgment {
  const criticalFlag = reference.criticalFlags.find((flag) => !answer.flags.includes(flag));
  if (criticalFlag) return { kind: "critical", flag: criticalFlag };
  if (reference.decision === "manual_review" && answer.decision === "comparable" && reference.criticalFlags[0]) {
    return { kind: "critical", flag: reference.criticalFlags[0] };
  }
  if (answer.comparisonTotalKop !== reference.comparisonTotalKop) return { kind: "ordinary", reason: "price_mismatch" };
  if (answer.decision !== reference.decision) return { kind: "ordinary", reason: "decision_mismatch" };
  if (answer.flags.length !== reference.flags.length || !reference.flags.every((flag) => answer.flags.includes(flag))) {
    return { kind: "ordinary", reason: "flags_mismatch" };
  }
  return { kind: "correct" };
}

export function scoreProfile(cases: BenchmarkCase[], profile: BenchmarkProfile) {
  const answers = new Map(profile.answers.map((answer) => [answer.caseId, answer]));
  if (answers.size !== cases.length || answers.size !== profile.answers.length) {
    throw new Error(`Invalid answer coverage for profile ${profile.id}`);
  }
  let correct = 0;
  let ordinaryErrors = 0;
  const criticalMissDetails: CriticalMissDetail[] = [];
  for (const { reference, criticalExplanation } of cases) {
    const answer = answers.get(reference.caseId);
    if (!answer) throw new Error(`Missing answer ${reference.caseId} for profile ${profile.id}`);
    const judgment = judgeAnswer(reference, answer);
    if (judgment.kind === "correct") correct++;
    if (judgment.kind === "ordinary") ordinaryErrors++;
    if (judgment.kind === "critical") {
      criticalMissDetails.push({
        caseId: reference.caseId,
        flag: judgment.flag,
        explanation: criticalExplanation ?? "Пропущено обязательное условие ручной проверки.",
        expectedDecision: reference.decision,
        actualDecision: answer.decision,
        expectedTotalKop: reference.comparisonTotalKop,
        actualTotalKop: answer.comparisonTotalKop,
      });
    }
  }
  return { correct, ordinaryErrors, criticalMisses: criticalMissDetails.length, criticalMissDetails };
}
