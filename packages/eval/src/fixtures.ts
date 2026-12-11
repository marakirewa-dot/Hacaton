import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import type { BenchmarkCase, BenchmarkProfile, Preset, Suite, SuiteData, SuiteManifest } from "./contracts.js";

function json<T>(url: URL): T {
  return JSON.parse(readFileSync(url, "utf8")) as T;
}

function loadSuiteData(dataRoot: URL, hash: string): SuiteData {
  const raw = readFileSync(new URL("reference.json", dataRoot), "utf8").replace(/\r\n/g, "\n");
  if (createHash("sha256").update(raw).digest("hex") !== hash) {
    throw new Error(`Unexpected reference checksum in ${dataRoot.pathname}`);
  }
  const profilesRoot = new URL("profiles/", dataRoot);
  const profiles = readdirSync(profilesRoot).filter((file) => file.endsWith(".json")).sort()
    .map((file) => json<BenchmarkProfile>(new URL(file, profilesRoot)));
  return {
    cases: JSON.parse(raw) as BenchmarkCase[],
    presets: json<Preset[]>(new URL("presets.json", dataRoot)),
    profiles,
  };
}

export function loadSuites(fixturesRoot = new URL("../../../fixtures/", import.meta.url)): Suite[] {
  const suites: Suite[] = [];
  for (const scenario of readdirSync(fixturesRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    const scenarioRoot = new URL(`${scenario.name}/`, fixturesRoot);
    for (const directory of readdirSync(scenarioRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
      const manifest = json<SuiteManifest>(new URL(`${directory.name}/manifest.json`, scenarioRoot));
      if (manifest.scenarioId !== scenario.name || manifest.suiteVersion !== directory.name
        || !/^[a-z0-9][a-z0-9-]*$/.test(manifest.dataVersion)) {
        throw new Error(`Invalid fixture manifest: ${scenario.name}/${directory.name}`);
      }
      const dataRoot = new URL(`${manifest.dataVersion}/`, scenarioRoot);
      suites.push({ ...manifest, ...loadSuiteData(dataRoot, manifest.referenceSha256) });
    }
  }
  return suites;
}
