import { useEffect, useState } from "react";
import { Link, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import type { ScenarioResponse } from "../../../contracts/v1/types.js";
import { useJson } from "./api.js";
import { Catalog } from "./Catalog.js";
import { Conditions } from "./Conditions.js";
import { CrashTest } from "./CrashTest.js";
import { type Flow, parseVolume, readLocation, reconcileVolumeDraft, resultsVolume, scenarioUrl, steps, stepUrl, type VolumeDraft } from "./flow.js";
import { Pilot } from "./Pilot.js";
import { Results } from "./Results.js";
import { Loading, Problem } from "./ui.js";

export function App() {
  const { pathname, search } = useLocation();
  const location = readLocation(pathname, search);
  const active = pathname.startsWith("/report/") ? "/pilot" : pathname;
  return <>
    <header className="site-header">
      <div className="container brand-row">
        <Link className="brand" to="/">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>Код внедрения</span>
        </Link>
        <span className="header-caption">Краш-тест для закупок</span>
      </div>
    </header>
    {location.error ? <main className="container main"><Problem message={location.error} /></main>
      : <ScenarioRoutes active={active} location={location} />}
  </>;
}

function ScenarioRoutes({ active, location }: { active: string; location: ReturnType<typeof readLocation> }) {
  const [draft, setDraft] = useState<VolumeDraft>();
  const { key } = useLocation();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (navigationType === "POP") setDraft(undefined);
  }, [key, navigationType]);
  const resource = useJson<ScenarioResponse>(scenarioUrl(location.scenarioQuery));
  const scenario = resource.status === "ready" ? resource.data : null;
  const flow: Flow | null = scenario ? {
    scenario,
    volume: location.volume ?? scenario.defaultMonthlyPackages,
    ...(location.overrides ? { overrides: location.overrides } : {}),
  } : null;
  const volume = flow?.volume;
  useEffect(() => {
    if (active !== "/results") setDraft(undefined);
    else if (volume !== undefined) setDraft((current) => reconcileVolumeDraft(volume, current));
  }, [active, volume]);
  const passportBlocked = active === "/results" && flow && parseVolume(resultsVolume(flow.volume, draft)) !== flow.volume;
  return <>
    <div className="step-bar">
      <nav className="container step-nav" aria-label="Экраны краш-теста">
        {steps.map(({ path, title }) => path === "/pilot" && passportBlocked
          ? <span className="step-disabled" aria-disabled="true" key={path}>{title}</span>
          : <Link key={path} to={stepUrl(path, flow, flow?.scenario.sampleId)}
            aria-current={active === path ? "step" : undefined}>{title}</Link>)}
      </nav>
    </div>
    <main className="container main">
      {resource.status === "error" ? <Problem message={resource.message} retry={resource.retry} /> : null}
      {resource.status === "loading" ? <Loading /> : null}
      {flow ? <Routes>
        <Route path="/" element={<Catalog flow={flow} />} />
        <Route path="/conditions" element={<Conditions key={JSON.stringify([flow.scenario.scenarioId,
          flow.scenario.suiteVersion, flow.scenario.scoringVersion, flow.volume, flow.overrides])} flow={flow} />} />
        <Route path="/crash-test" element={<CrashTest key={JSON.stringify([flow.scenario.scenarioId,
          flow.scenario.suiteVersion, flow.scenario.sampleId])} flow={flow} />} />
        <Route path="/results" element={<Results flow={flow} draft={draft} setDraft={setDraft} />} />
        <Route path="/pilot" element={<Pilot flow={flow} />} />
        <Route path="/report/:scenarioId/:suiteVersion/:scoringVersion" element={<Pilot flow={flow} />} />
        <Route path="*" element={<Problem message="Страница не найдена." />} />
      </Routes> : null}
    </main>
  </>;
}
