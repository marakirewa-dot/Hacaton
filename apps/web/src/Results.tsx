import { useEffect, useRef } from "react";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import { useEvaluation } from "./api.js";
import { type Flow, parseVolume, resultsVolume, stepUrl, type VolumeDraft } from "./flow.js";
import { formatNumber, Intro, Loading, PoolPanel, Problem, ProfileComparison, StopPanel, VolumeControl } from "./ui.js";

export function Results({ flow, draft, setDraft }: {
  flow: Flow; draft: VolumeDraft | undefined; setDraft: (draft: VolumeDraft) => void;
}) {
  const [search, setSearch] = useSearchParams();
  const { key } = useLocation();
  const navigationType = useNavigationType();
  const editing = useRef(false);
  useEffect(() => {
    if (navigationType === "POP") editing.current = false;
  }, [key, navigationType]);
  const volume = resultsVolume(flow.volume, draft);
  const parsedVolume = parseVolume(volume);
  const resource = useEvaluation(flow);
  const current = parsedVolume === flow.volume && resource.status === "ready" ? resource.data : null;

  function changeVolume(value: string, preset = false) {
    const parsed = parseVolume(value);
    const pending = draft?.base === flow.volume ? draft.committed : flow.volume;
    setDraft({ base: flow.volume, committed: parsed ?? pending, value });
    if (parsed !== undefined && (parsed !== flow.volume || pending !== flow.volume)) {
      const next = new URLSearchParams(search);
      next.set("volume", String(parsed));
      const replace = parsed === flow.volume || (!preset && editing.current);
      editing.current = !preset;
      setSearch(next, { replace });
    }
  }

  return <>
    <Intro title="Точность и финансовый эффект">Оценка двух демо-профилей на одинаковых синтетических кейсах.</Intro>
    <section className="card result-controls" aria-label="Объём для сравнения" onBlur={() => { editing.current = false; }}>
      <VolumeControl value={volume} onChange={changeVolume} onPreset={(value) => changeVolume(value, true)} errorId="results-volume-error" />
      {current ? <p>{formatNumber(current.totalCases)} кейсов · {formatNumber(current.criticalCases)} критичных</p> : null}
    </section>
    {parsedVolume === undefined ? <p className="status-panel" role="status">Сравнение и паспорт доступны после ввода допустимого объёма.</p> : null}
    {parsedVolume !== undefined && (parsedVolume !== flow.volume || resource.status === "loading")
      ? <Loading>Пересчитываем эффект…</Loading> : null}
    {parsedVolume === flow.volume && resource.status === "error" ? <Problem message={resource.message} retry={resource.retry} /> : null}
    {current ? <>
      <ProfileComparison candidates={current.candidates} />
      {current.eligibleCandidateId === null ? <div className="comparison">
        <StopPanel checklist={current.manualChecklist} />
        {current.poolPreview ? <PoolPanel pool={current.poolPreview}
          action={<Link className="button secondary" to={stepUrl("/pilot", flow)}>Заявка в совместный пул АЦРКК</Link>} /> : null}
      </div> : null}
      <div className="action-row end"><Link className="button primary" to={stepUrl("/pilot", flow)}>Открыть паспорт <span aria-hidden="true">→</span></Link></div>
    </> : null}
  </>;
}
