import type { Preset, Suite } from "@hacaton/eval";
import type { ScenarioQuery, ScenarioResponse } from "../../../contracts/v1/types.js";
import { ApiError, validOutput } from "./protocol.js";
import { schemas } from "./schemas.js";

export function scenarioResponse(suite: Suite, preset: Preset): ScenarioResponse {
  return {
    scenarioId: suite.scenarioId,
    suiteVersion: suite.suiteVersion,
    scoringVersion: suite.scoringVersion,
    dataKind: "synthetic",
    comparisonMode: suite.comparisonMode,
    sampleId: preset.id,
    presetIds: suite.presets.map((entry) => entry.id),
    requestedSku: preset.requestedSku,
    requestedUnits: preset.requestedUnits,
    candidateIds: suite.profiles.map((profile) => profile.id),
    defaultMonthlyPackages: suite.defaultMonthlyPackages,
    assumptions: suite.assumptions,
    gates: suite.gates,
    sources: preset.sources,
  };
}

export function createCatalog(suites: Suite[], activeSuiteVersion: string) {
  const active = suites.find((suite) => suite.scenarioId === "kuban-kp" && suite.suiteVersion === activeSuiteVersion);
  if (!active) throw new Error("Active fixture suite is unavailable");
  for (const suite of suites) {
    for (const preset of suite.presets) validOutput(schemas.scenario, scenarioResponse(suite, preset));
    for (const entry of suite.cases) {
      validOutput(schemas.benchmarkReference, entry.reference);
      if (!entry.reference.criticalFlags.every((flag) => entry.reference.flags.includes(flag))) {
        throw new Error("A critical flag must exist in the reference flags");
      }
    }
    for (const profile of suite.profiles) {
      for (const answer of profile.answers) validOutput(schemas.benchmarkAnswer, answer);
    }
  }

  return function select(query: ScenarioQuery): { suite: Suite; preset: Preset } {
    const scenarioId = query.scenarioId ?? active.scenarioId;
    const scoped = suites.filter((suite) => suite.scenarioId === scenarioId);
    if (scoped.length === 0) throw new ApiError(404, "scenario_not_found");
    const suiteVersion = query.suiteVersion ?? active.suiteVersion;
    const scoringVersion = query.scoringVersion ?? (query.suiteVersion === undefined ? active.scoringVersion : undefined);
    const suite = scoped.find((entry) => entry.suiteVersion === suiteVersion
      && (scoringVersion === undefined || entry.scoringVersion === scoringVersion));
    if (!suite) throw new ApiError(409, "version_mismatch");
    const preset = suite.presets.find((entry) => entry.id === (query.sampleId ?? suite.defaultSampleId));
    if (!preset) throw new ApiError(404, "sample_not_found");
    return { suite, preset };
  };
}
