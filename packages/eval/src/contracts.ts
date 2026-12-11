import type {
  Assumptions, BenchmarkAnswer, BenchmarkReference, EvidenceByCondition, Gates,
  JuniorArtifact, QuoteFields, SourceLine, Version,
} from "../../../contracts/v1/types.js";

export interface Preset {
  id: string;
  requestedSku: string;
  requestedUnits: number;
  sources: SourceLine[];
}

export interface EvidenceClip {
  sourceId: string;
  quote: string;
}

export type ModelQuote = QuoteFields & { evidenceByCondition: EvidenceByCondition<EvidenceClip> };

export interface ModelExtraction {
  offers: ModelQuote[];
}

export interface BenchmarkCase {
  requestedSku: string;
  requestedUnits: number;
  offer: QuoteFields;
  reference: BenchmarkReference;
  criticalExplanation?: string;
}

export interface BenchmarkProfile {
  id: string;
  displayName: string;
  previewCaseId: string;
  answers: BenchmarkAnswer[];
}

export interface SuiteManifest extends Version {
  dataVersion: string;
  referenceSha256: string;
  defaultSampleId: string;
  defaultMonthlyPackages: number;
  comparisonMode: "gross_no_deduction";
  assumptions: Assumptions;
  gates: Gates;
  juniorArtifact: JuniorArtifact;
  manualChecklist: string[];
}

export interface SuiteData {
  presets: Preset[];
  cases: BenchmarkCase[];
  profiles: BenchmarkProfile[];
}

export type Suite = SuiteManifest & SuiteData;
