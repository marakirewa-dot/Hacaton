import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import type { ValidateFunction } from "ajv";
import type {
  BenchmarkAnswer, BenchmarkReference, ErrorResponse, EvaluateRequest, EvaluateResponse, ExtractRequest,
  ExtractResponse, HealthResponse, PilotRequest, PilotResponse, ScenarioQuery, ScenarioResponse,
} from "../../../contracts/v1/types.js";
import type { ModelExtraction } from "@hacaton/eval";

const schemaRoot = new URL("../../../contracts/v1/", import.meta.url);
const schemaId = "https://hacaton.example/contracts/v1/";

function readSchema(name: string): { definitions: Record<string, object> } {
  return JSON.parse(readFileSync(new URL(`${name}.schema.json`, schemaRoot), "utf8")) as { definitions: Record<string, object> };
}

const ajv = new Ajv({ strict: true, coerceTypes: false, removeAdditional: false });
const extract = readSchema("extract");
for (const name of ["common", "scenario", "benchmark-answer", "evaluate", "pilot-request"]) ajv.addSchema(readSchema(name));
ajv.addSchema(extract);

function contract<T>(name: string, definition: string): ValidateFunction<T> {
  return ajv.compile<T>({ $ref: `${schemaId}${name}.schema.json#/definitions/${definition}` });
}

const extraction = extract.definitions.modelOutput;
if (!extraction) throw new Error("Missing provider extraction schema");
export const providerSchema = extraction;

export const schemas = {
  scenarioQuery: contract<ScenarioQuery>("scenario", "query"),
  scenario: contract<ScenarioResponse>("scenario", "response"),
  extractRequest: contract<ExtractRequest>("extract", "request"),
  extract: contract<ExtractResponse>("extract", "response"),
  modelExtraction: contract<ModelExtraction>("extract", "modelOutput"),
  evaluateRequest: contract<EvaluateRequest>("evaluate", "request"),
  evaluate: contract<EvaluateResponse>("evaluate", "response"),
  pilotRequest: contract<PilotRequest>("pilot-request", "request"),
  pilot: contract<PilotResponse>("pilot-request", "response"),
  benchmarkAnswer: contract<BenchmarkAnswer>("benchmark-answer", "answer"),
  benchmarkReference: contract<BenchmarkReference>("benchmark-answer", "reference"),
  error: contract<ErrorResponse>("common", "error"),
  health: contract<HealthResponse>("common", "health"),
};
