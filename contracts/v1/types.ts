export type Condition = "sku" | "pack" | "vat" | "delivery";
export type VatMode = "included" | "excluded" | "exempt" | "unknown";
export type QuoteUnit = "pack" | "item";
export type QuoteDecision = "comparable" | "manual_review";
export type QuoteFlag = "pack_unit" | "vat_extra" | "delivery_extra" | "sku_mismatch" | "missing_field";
export type EligibilityDecision = "insufficient_evidence" | "stop" | "shadow_pilot";
export type ReasonCode = "insufficient_sample" | "critical_miss" | "accuracy_below_floor" | "non_positive_effect";
export type FallbackReason = "timeout" | "provider_error" | "invalid_output" | "quota" | "offline";
export type LiveSource = "yandexgpt" | "gigachat";

export interface Version {
  scenarioId: string;
  suiteVersion: string;
  scoringVersion: string;
}

export interface Assumptions {
  manualMinutes: number;
  reviewMinutes: number;
  laborHourKop: number;
  monthlyTcoKop: number;
  criticalLossKop: number;
  ordinaryLossKop: number;
  setupBudgetKop: number;
}

export type OverrideKey = Exclude<keyof Assumptions, "manualMinutes" | "reviewMinutes">;
type OverrideValues = Pick<Assumptions, OverrideKey>;
export type Overrides = {
  [Key in OverrideKey]: Partial<OverrideValues> & Pick<OverrideValues, Key>;
}[OverrideKey];

export const overrideKeys = [
  "criticalLossKop", "laborHourKop", "monthlyTcoKop", "ordinaryLossKop", "setupBudgetKop",
] as const satisfies readonly OverrideKey[];

export const maximumMonthlyPackages = 10_000;

export interface Gates {
  minCases: number;
  minCriticalCases: number;
  minAccuracyBps: number;
  maxCriticalMisses: number;
}

export interface SourceLine {
  id: string;
  conditions: Condition[];
  text: string;
}

export interface ScenarioQuery extends Partial<Version> {
  sampleId?: string;
}

export interface ScenarioResponse extends Version {
  dataKind: "synthetic";
  comparisonMode: "gross_no_deduction";
  sampleId: string;
  presetIds: string[];
  requestedSku: string;
  requestedUnits: number;
  candidateIds: string[];
  defaultMonthlyPackages: number;
  assumptions: Assumptions;
  gates: Gates;
  sources: SourceLine[];
}

export interface ExtractRequest extends Pick<Version, "scenarioId" | "suiteVersion"> {
  sampleId: string;
}

export interface QuoteFields {
  id: string;
  sku: string | null;
  unit: QuoteUnit | null;
  unitsPerPack: number | null;
  quotedPriceKop: number | null;
  vatMode: VatMode;
  vatRateBps: number | null;
  deliveryPriceKop: number | null;
  deliveryVatMode: VatMode;
  deliveryVatRateBps: number | null;
}

export type EvidenceByCondition<T> = Record<Condition, T[]>;

export interface NormalizedOffer extends QuoteFields {
  purchaseUnits: number | null;
  comparisonTotalKop: number | null;
  decision: QuoteDecision;
  flags: QuoteFlag[];
  evidenceByCondition: EvidenceByCondition<string>;
}

export type ExtractionOrigin =
  | { source: LiveSource; fallbackReason: null }
  | { source: "rules"; fallbackReason: FallbackReason };

export type ExtractResponse = ExtractRequest & ExtractionOrigin & {
  requestId: string;
  offers: NormalizedOffer[];
};

export interface BenchmarkAnswer {
  caseId: string;
  decision: QuoteDecision;
  flags: QuoteFlag[];
  comparisonTotalKop: number | null;
}

export interface BenchmarkReference extends BenchmarkAnswer {
  criticalFlags: QuoteFlag[];
}

export interface CriticalMissDetail {
  caseId: string;
  flag: QuoteFlag;
  explanation: string;
  expectedDecision: QuoteDecision;
  actualDecision: QuoteDecision;
  expectedTotalKop: number | null;
  actualTotalKop: number | null;
}

export interface CandidateResult {
  id: string;
  displayName: string;
  correct: number;
  accuracyBps: number | null;
  criticalMisses: number;
  ordinaryErrors: number;
  projectedLossKop: number | null;
  netMonthlyKop: number | null;
  paybackMonths: number | null;
  decision: EligibilityDecision;
  reasonCodes: ReasonCode[];
  criticalMissDetails: CriticalMissDetail[];
  psr60d: { status: "no_observations"; label: "нет наблюдений (демо)"; eligibleLaunches: 0; rateBps: null };
  responsePreview: { sample: BenchmarkAnswer | null; formatValidation: "passed" | "failed" };
}

export interface JuniorArtifact {
  id: string;
  sampleId: string;
  sourceId: string;
  requestedSku: string;
  observedSku: string;
  decision: "manual_review";
  mentorReview: { status: "accepted_demo"; comment: string };
}

export interface PilotBrief {
  candidateId: string;
  pilotDays: number;
  ownerRole: string;
  gates: Gates;
  juniorArtifact: JuniorArtifact;
}

export interface PoolPreview {
  profileId: string;
  memberCount: 3;
  sharedMonthlyTcoKop: number;
  tcoShareKop: number;
  soloNetMonthlyKop: number;
  poolNetMonthlyKop: number;
  soloBreakEvenPackages: number | null;
  poolBreakEvenPackages: number;
  hypothesis: true;
}

export interface EvaluateRequest extends Version {
  monthlyPackages: number;
  overrides?: Overrides;
}

export interface EvaluateResponse extends Version {
  dataKind: "synthetic";
  predictionsOrigin: "synthetic_profiles";
  totalCases: number;
  criticalCases: number;
  monthlyPackages: number;
  manualCostKop: number;
  reviewCostKop: number;
  monthlyTcoKop: number;
  setupBudgetKop: number;
  effectiveAssumptions: Pick<Assumptions, "laborHourKop" | "criticalLossKop" | "ordinaryLossKop">;
  candidates: CandidateResult[];
  eligibleCandidateId: string | null;
  poolPreview: PoolPreview | null;
  pilotBrief: PilotBrief | null;
  manualChecklist: string[];
  reportPath: string;
}

export type PilotKind = "shadow_pilot" | "pooled_interest";

export interface PilotRequest extends EvaluateRequest {
  profileId: string;
  submissionId: string;
  kind: PilotKind;
}

export interface PilotResponse {
  status: "accepted_demo";
  kind: PilotKind;
  requestId: string;
}

export type ErrorCode =
  | "invalid_json" | "invalid_request" | "payload_too_large"
  | "not_found" | "scenario_not_found" | "sample_not_found"
  | "version_mismatch" | "not_eligible" | "submission_conflict" | "internal_error";

export interface ErrorResponse {
  code: ErrorCode;
  requestId: string;
}

export interface HealthResponse {
  status: "ok";
  revision: string;
}
