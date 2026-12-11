import { readFileSync } from "node:fs";
import type {
  BenchmarkAnswer, BenchmarkReference, EvaluateRequest, EvaluateResponse, ExtractRequest, ExtractResponse,
  PilotRequest, PilotResponse, ScenarioResponse,
} from "../../../contracts/v1/types.js";
import type { LlmSettings } from "../src/config.js";

export const examples = JSON.parse(readFileSync(new URL("../../../contracts/v1/examples.json", import.meta.url), "utf8")) as {
  scenario: ScenarioResponse;
  extract: { request: ExtractRequest; response: ExtractResponse };
  benchmark: { reference: BenchmarkReference; candidateAnswer: BenchmarkAnswer };
  evaluate: {
    request: EvaluateRequest;
    response: EvaluateResponse;
    poolPreview: EvaluateResponse["poolPreview"];
    poolBoundary: { request: EvaluateRequest; expected: Pick<EvaluateResponse, "eligibleCandidateId" | "poolPreview"> };
  };
  pilot: {
    shadow: { request: PilotRequest; response: PilotResponse };
    pool: { request: PilotRequest; response: PilotResponse };
  };
};

export const quota = { sessionLimit: 12, instanceLimit: 120, concurrency: 4 };
export const offline: LlmSettings = { disabled: true, quota };
