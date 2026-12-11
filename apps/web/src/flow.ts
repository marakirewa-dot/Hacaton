import { matchPath } from "react-router-dom";
import { maximumMonthlyPackages, overrideKeys } from "../../../contracts/v1/types.js";
import type {
  EvaluateRequest, Overrides, OverrideKey, ScenarioQuery, ScenarioResponse, Version,
} from "../../../contracts/v1/types.js";

export type Step = "/" | "/conditions" | "/crash-test" | "/results" | "/pilot";
export interface Flow {
  scenario: ScenarioResponse;
  volume: number;
  overrides?: Overrides;
}

export interface VolumeDraft {
  base: number;
  committed: number;
  value: string;
}

export const steps: readonly { path: Step; title: string }[] = [
  { path: "/", title: "Каталог" },
  { path: "/conditions", title: "Условия" },
  { path: "/crash-test", title: "Краш-тест" },
  { path: "/results", title: "Результат" },
  { path: "/pilot", title: "Паспорт" },
];

export const overrideLabels: Record<OverrideKey, string> = {
  laborHourKop: "Стоимость часа",
  monthlyTcoKop: "Эксплуатация в месяц",
  criticalLossKop: "Критичная ошибка",
  ordinaryLossKop: "Обычная ошибка",
  setupBudgetKop: "Разовое внедрение",
};

const versionKeys = ["scenarioId", "suiteVersion", "scoringVersion"] as const;
export const maximumKop = 1_000_000_000;

function intInRange(raw: string, limit: number): number | undefined {
  if (!/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value <= limit ? value : undefined;
}

export function parseVolume(value: string): number | undefined {
  return intInRange(value.trim(), maximumMonthlyPackages);
}

export function resultsVolume(volume: number, draft: VolumeDraft | undefined) {
  return draft && (draft.base === volume || draft.committed === volume) ? draft.value : String(volume);
}

export function reconcileVolumeDraft(volume: number, draft: VolumeDraft | undefined): VolumeDraft | undefined {
  if (!draft) return undefined;
  if (draft.committed !== volume) return draft.base === volume ? draft : undefined;
  if (draft.value === String(volume)) return undefined;
  return draft.base === volume ? draft : { ...draft, base: volume };
}

export function parseRubles(value: string): number | undefined {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim().replace(/[ \u00a0\u202f]/g, ""));
  if (!match) return undefined;
  const kopecks = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(kopecks) && kopecks <= maximumKop ? kopecks : undefined;
}

export function asOverrides(values: Partial<Record<OverrideKey, number>>): Overrides | undefined {
  return Object.keys(values).length ? values as Overrides : undefined;
}

export function readLocation(pathname: string, search: string) {
  const params = new URLSearchParams(search);
  const report = matchPath("/report/:scenarioId/:suiteVersion/:scoringVersion", pathname);
  const scenarioQuery: ScenarioQuery = {};
  for (const key of versionKeys) {
    const value = report?.params[key] ?? params.get(key);
    if (value !== null && value !== undefined) scenarioQuery[key] = value;
  }
  const sampleId = params.get("sampleId");
  if (pathname === "/crash-test" && sampleId !== null) scenarioQuery.sampleId = sampleId;
  const volumeParam = params.get("volume");
  const volume = volumeParam === null ? undefined : intInRange(volumeParam, maximumMonthlyPackages);
  let error = volumeParam !== null && volume === undefined ? "Объём в ссылке должен быть целым числом от 0 до 10 000." : null;
  const rawOverrides: Partial<Record<OverrideKey, number>> = {};
  for (const name of overrideKeys) {
    const raw = params.get(name);
    if (raw === null) continue;
    const value = intInRange(raw, maximumKop);
    if (value === undefined) error = "Калибровка в ссылке должна задаваться целыми копейками.";
    else rawOverrides[name] = value;
  }
  return { scenarioQuery, volume, overrides: asOverrides(rawOverrides), error };
}

export function scenarioUrl(query: ScenarioQuery = {}): string {
  const params = new URLSearchParams();
  for (const key of [...versionKeys, "sampleId"] as const) {
    const value = query[key];
    if (value !== undefined) params.set(key, value);
  }
  const search = params.toString();
  return search ? "/api/v1/scenario?" + search : "/api/v1/scenario";
}

export function versionOf(scenario: ScenarioResponse): Version {
  const { scenarioId, suiteVersion, scoringVersion } = scenario;
  return { scenarioId, suiteVersion, scoringVersion };
}

export function evaluationInput(flow: Flow): EvaluateRequest {
  return {
    ...versionOf(flow.scenario), monthlyPackages: flow.volume,
    ...(flow.overrides ? { overrides: flow.overrides } : {}),
  };
}

export function stepUrl(step: Step, flow: Flow | null, sampleId?: string): string {
  if (!flow) return step;
  const params = new URLSearchParams({ ...versionOf(flow.scenario), volume: String(flow.volume) });
  for (const key of overrideKeys) {
    const value = flow.overrides?.[key];
    if (value !== undefined) params.set(key, String(value));
  }
  if (step === "/crash-test" && sampleId) params.set("sampleId", sampleId);
  return step + "?" + params.toString();
}
