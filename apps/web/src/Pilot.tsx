import { useRef, useState } from "react";
import type {
  CandidateResult, EvaluateResponse, JuniorArtifact, PilotKind, PilotResponse, ScenarioResponse,
} from "../../../contracts/v1/types.js";
import examples from "../../../contracts/v1/examples.json";
import { describeError, healthRequestId, postJson, useEvaluation, useJson } from "./api.js";
import { evaluationInput, type Flow, overrideLabels, scenarioUrl, versionOf } from "./flow.js";
import { formatNumber, Intro, Loading, PoolPanel, Problem, ProfileComparison, rubles, StopPanel } from "./ui.js";

const pendingIds = new Map<string, Promise<string>>();
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const demoArtifact = examples.evaluate.response.pilotBrief.juniorArtifact;
const demoSource = examples.scenario.sources.find((line) => line.id === demoArtifact.sourceId)?.text;
type DisplayArtifact = Pick<JuniorArtifact, "sampleId" | "sourceId" | "requestedSku" | "observedSku"> & {
  mentorReview: Pick<JuniorArtifact["mentorReview"], "comment">;
};

async function newSubmissionId(): Promise<string> {
  const browserCrypto = window.crypto;
  if (typeof browserCrypto?.randomUUID === "function") return browserCrypto.randomUUID();
  if (typeof browserCrypto?.getRandomValues === "function") {
    const bytes = browserCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  }
  const id = await healthRequestId();
  if (!id || !uuidV4.test(id)) throw new Error("Не удалось получить ID заявки. Повторите отправку.");
  return id;
}

function submissionId(draft: string): Promise<string> {
  const key = "hacaton-pilot:" + draft;
  try {
    const saved = sessionStorage.getItem(key);
    if (saved) return Promise.resolve(saved);
  } catch { /* The in-memory ID still covers retries in this view. */ }
  const pending = pendingIds.get(key);
  if (pending) return pending;
  const request = Promise.resolve().then(newSubmissionId).then((uuid) => {
    try {
      sessionStorage.setItem(key, uuid);
      pendingIds.delete(key);
    } catch { /* Keep the resolved ID in memory if storage is unavailable. */ }
    return uuid;
  }, (error: unknown) => {
    pendingIds.delete(key);
    throw error;
  });
  pendingIds.set(key, request);
  return request;
}

export function Pilot({ flow }: { flow: Flow }) {
  const resource = useEvaluation(flow);
  return <>
    <Intro title="Паспорт проверки">Сохраните расчёт с версией набора, объёмом и параметрами калибровки.</Intro>
    {resource.status === "loading" ? <Loading /> : null}
    {resource.status === "error" ? <Problem message={resource.message} retry={resource.retry} /> : null}
    {resource.status === "ready" ? <Passport key={resource.data.reportPath} flow={flow} report={resource.data} /> : null}
  </>;
}

function Passport({ flow, report }: { flow: Flow; report: EvaluateResponse }) {
  const profileId = report.eligibleCandidateId ?? report.poolPreview?.profileId;
  const studio = report.candidates.find((candidate) => candidate.id === profileId);
  const kind = report.eligibleCandidateId !== null ? "shadow_pilot" : "pooled_interest";
  const { pilotBrief } = report;
  const { scenario } = flow;
  const hasExample = scenario.scenarioId === examples.scenario.scenarioId && scenario.presetIds.includes(demoArtifact.sampleId);
  return <>
    <section className="card report-summary">
      <div className="action-row">
        <div><h2>Параметры отчёта</h2><p>{formatNumber(report.monthlyPackages)} пакетов в месяц · {formatNumber(report.totalCases)} синтетических кейсов</p></div>
        <Share reportPath={report.reportPath} />
      </div>
      <dl className="report-params">
        <div><dt>Сценарий</dt><dd><code>{report.scenarioId}</code></dd></div>
        <div><dt>Набор</dt><dd><code>{report.suiteVersion}</code></dd></div>
        <div><dt>Скоринг</dt><dd><code>{report.scoringVersion}</code></dd></div>
        <div><dt>Ручная проверка</dt><dd>{formatNumber(scenario.assumptions.manualMinutes)} мин. на пакет</dd></div>
        <div><dt>Проверка с ИИ</dt><dd>{formatNumber(scenario.assumptions.reviewMinutes)} мин. на пакет</dd></div>
        <div><dt>{overrideLabels.laborHourKop}</dt><dd>{rubles(report.effectiveAssumptions.laborHourKop)}</dd></div>
        <div><dt>{overrideLabels.monthlyTcoKop}</dt><dd>{rubles(report.monthlyTcoKop)}</dd></div>
        <div><dt>{overrideLabels.criticalLossKop}</dt><dd>{rubles(report.effectiveAssumptions.criticalLossKop)}</dd></div>
        <div><dt>{overrideLabels.ordinaryLossKop}</dt><dd>{rubles(report.effectiveAssumptions.ordinaryLossKop)}</dd></div>
        <div><dt>{overrideLabels.setupBudgetKop}</dt><dd>{rubles(report.setupBudgetKop)}</dd></div>
      </dl>
    </section>
    <ProfileComparison candidates={report.candidates} />
    <div className="comparison">
      {studio ? <Studio candidate={studio} /> : null}
      <section className="card">
        <h2>{pilotBrief ? pilotBrief.pilotDays + " дней теневого пилота" : "Условия теневого пилота"}</h2>
        {pilotBrief ? <p>Ответственный — {pilotBrief.ownerRole.toLocaleLowerCase("ru")}. Закупщик сверяет каждый результат с КП.</p>
          : <p>По этому расчёту теневой пилот не одобрен. Условия приёмки действуют для будущего 14-дневного пилота.</p>}
        <ul className="check-list">
          <li>Кейсов от {scenario.gates.minCases}, из них критичных от {scenario.gates.minCriticalCases}.</li>
          <li>Точность от {formatNumber(scenario.gates.minAccuracyBps / 100)}%, критичных пропусков до {scenario.gates.maxCriticalMisses}.</li>
          <li>Положительный эффект после расходов. Решения по закупкам принимает сотрудник.</li>
        </ul>
      </section>
    </div>
    {pilotBrief ? <Artifact artifact={pilotBrief.juniorArtifact}
      sourceUrl={scenarioUrl({ ...versionOf(scenario), sampleId: pilotBrief.juniorArtifact.sampleId })} />
      : hasExample ? <Artifact artifact={demoArtifact} /> : null}
    {pilotBrief ? null : <div className="comparison">
      <StopPanel checklist={report.manualChecklist} />
      {report.poolPreview ? <PoolPanel pool={report.poolPreview} /> : null}
    </div>}
    {profileId ? <Application flow={flow} reportPath={report.reportPath} kind={kind} profileId={profileId} /> : null}
  </>;
}

function Share({ reportPath }: { reportPath: string }) {
  const input = useRef<HTMLInputElement>(null);
  const url = new URL(reportPath, window.location.origin).href;
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Ссылка скопирована.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setMessage("Скопируйте выделенную ссылку.");
    }
  }
  return <div className="share">
    <button className="button secondary" type="button" onClick={() => void copy()}>Копировать ссылку</button>
    <input ref={input} className="share-url" readOnly aria-label="Прямая ссылка на отчёт" value={url} />
    {message ? <span className="field-note" role="status">{message}</span> : null}
  </div>;
}

function Studio({ candidate }: { candidate: CandidateResult }) {
  return <section className="card studio">
    <h2>{candidate.displayName}</h2>
    <dl className="key-values">
      <div><dt>PSR 60d</dt><dd>{candidate.psr60d.label}</dd></div>
      <div><dt>Проверка формата</dt><dd>{candidate.responsePreview.formatValidation === "passed" ? "JSON Schema пройдена" : "Формат отклонён"}</dd></div>
    </dl>
    <details className="disclosure"><summary>Превью JSON-ответа студии</summary>
      <pre className="json-preview">{JSON.stringify(candidate.responsePreview.sample, null, 2)}</pre>
    </details>
  </section>;
}

function Artifact({ artifact, sourceUrl }: { artifact: DisplayArtifact; sourceUrl?: string }) {
  const [expanded, setExpanded] = useState(false);
  return <section className="card artifact">
    <h2>Работа молодого специалиста</h2>
    <p>{sourceUrl ? "" : "Учебный пример из публичного контракта. "}Специалист сверил запрошенный {artifact.requestedSku}
      {" с "}{artifact.observedSku} и направил КП на ручную проверку.</p>
    <details className="disclosure" onToggle={(event) => { if (event.currentTarget.open) setExpanded(true); }}>
      <summary>Строка {artifact.sourceId} и комментарий наставника</summary>
      {sourceUrl ? (expanded ? <ArtifactSource id={artifact.sourceId} url={sourceUrl} /> : null)
        : <SourceQuote id={artifact.sourceId} text={demoSource} />}
      <p><strong>Наставник</strong> {artifact.mentorReview.comment}</p>
    </details>
  </section>;
}

function ArtifactSource({ id, url }: { id: string; url: string }) {
  const source = useJson<ScenarioResponse>(url);
  if (source.status === "loading") return <Loading>Загружаем строку КП…</Loading>;
  if (source.status === "error") return <Problem message={source.message} retry={source.retry} />;
  return <SourceQuote id={id} text={source.data.sources.find((line) => line.id === id)?.text} />;
}

function SourceQuote({ id, text }: { id: string; text: string | undefined }) {
  return <blockquote className="source-quote"><code>{id}</code> {text ?? "Строка в наборе не найдена."}</blockquote>;
}

function Application({ flow, reportPath, profileId, kind }: { flow: Flow; reportPath: string; profileId: string; kind: PilotKind }) {
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [receipt, setReceipt] = useState<PilotResponse>();
  async function submit() {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setError(undefined);
    try {
      setReceipt(await postJson<PilotResponse>("/api/v1/pilot-request", {
        ...evaluationInput(flow), profileId, kind,
        submissionId: await submissionId(JSON.stringify([reportPath, profileId, kind])),
      }));
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  return <section className="card application">
    <div className="action-row">
      <div><h2>{kind === "shadow_pilot" ? "Заявка на теневой пилот" : "Заявка в совместный пул АЦРКК"}</h2>
        <p>Демонстрационная заявка без контактных данных.</p></div>
      <button className="button primary" type="button" disabled={pending || receipt !== undefined} onClick={() => void submit()}>
        {pending ? "Отправляем…" : "Отправить тестовую заявку"}
      </button>
    </div>
    {error ? <p className="field-error" role="alert">{error}</p> : null}
    {receipt ? <p className="receipt" role="status">Заявка принята · <code>{receipt.requestId}</code></p> : null}
  </section>;
}
