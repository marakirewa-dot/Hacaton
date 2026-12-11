import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type {
  Condition, ExtractResponse, FallbackReason, NormalizedOffer, ScenarioResponse, VatMode,
} from "../../../contracts/v1/types.js";
import { cancellableRequest, describeError, postJson } from "./api.js";
import { type Flow, stepUrl } from "./flow.js";
import { flagNames, formatNumber, Intro, Loading, Problem, rubles } from "./ui.js";

const presetNames: Record<string, string> = {
  "kp-01": "Подмена артикула", "kp-02": "Целые упаковки", "kp-03": "Не указана доставка",
};
const conditionNames: Record<Condition, string> = { sku: "Артикул", pack: "Упаковка и цена", vat: "НДС", delivery: "Доставка" };
const sources: Record<ExtractResponse["source"], string> = {
  yandexgpt: "YandexGPT", gigachat: "GigaChat", rules: "Локальные правила",
};
const fallbacks: Record<FallbackReason, string> = {
  timeout: "Истёк срок ожидания", provider_error: "Ошибка провайдера", invalid_output: "Условия модели не подтвердились",
  quota: "Лимит облачных вызовов", offline: "Автономный режим",
};
const vatNames: Record<VatMode, string> = {
  included: "включён", excluded: "сверх цены", exempt: "освобождение", unknown: "условие не указано",
};

function vatText(mode: VatMode, rate: number | null) {
  return rate === null ? vatNames[mode] : formatNumber(rate / 100) + "% · " + vatNames[mode];
}

export function CrashTest({ flow }: { flow: Flow }) {
  const { scenario } = flow;
  const [extraction, setExtraction] = useState<ExtractResponse>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const inFlight = useRef<ReturnType<typeof cancellableRequest> | null>(null);
  useEffect(() => () => inFlight.current?.cancel(), []);

  async function extract() {
    if (inFlight.current) return;
    const request = cancellableRequest();
    inFlight.current = request;
    setPending(true);
    setError(undefined);
    setExtraction(undefined);
    try {
      const { scenarioId, suiteVersion, sampleId } = scenario;
      const response = await postJson<ExtractResponse>("/api/v1/extract", { scenarioId, suiteVersion, sampleId }, request);
      if (!request.cancelled) setExtraction(response);
    } catch (failure) {
      if (!request.cancelled) setError(describeError(failure));
    } finally {
      inFlight.current = null;
      if (!request.cancelled) setPending(false);
    }
  }

  return <>
    <Intro title="Краш-тест на коммерческих предложениях">Проверьте, как артикул, упаковка, НДС и доставка влияют на сопоставимость цены.</Intro>
    <section className="card">
      <h2>Пример КП</h2>
      <div className="presets" aria-label="Пресеты КП">
        {scenario.presetIds.map((id) => <Link className="preset" key={id} to={stepUrl("/crash-test", flow, id)}
          aria-current={scenario.sampleId === id ? "true" : undefined}>
          <span>{presetNames[id] ?? id}</span><code>{id}</code>
        </Link>)}
      </div>
      <div className="action-row">
        <p>Потребность <strong>{formatNumber(scenario.requestedUnits)} шт. · {scenario.requestedSku}</strong></p>
        <button className="button primary" type="button" disabled={pending} onClick={() => void extract()}>Разобрать КП</button>
      </div>
    </section>
    {pending ? <Loading>Разбираем условия КП…</Loading> : null}
    {error ? <Problem message={error} retry={() => void extract()} /> : null}
    {extraction ? <section className="page-section" aria-labelledby="offer-title">
      <div className="section-title"><h2 id="offer-title">Нормализованные условия</h2><span className="tag neutral">{sources[extraction.source]}</span></div>
      <p className="origin" role="status">{extraction.fallbackReason ? <span>{fallbacks[extraction.fallbackReason]} <code>{extraction.fallbackReason}</code></span> : null}
        <span>ID запроса <code>{extraction.requestId}</code></span></p>
      <div className="comparison">{extraction.offers.map((offer) => <Offer key={offer.id} offer={offer} scenario={scenario} />)}</div>
    </section> : null}
    {scenario.sampleId === "kp-01" ? <BuyerCheck scenario={scenario} /> : null}
    <div className="action-row end"><Link className="button primary" to={stepUrl("/results", flow)}>Сравнить профили <span aria-hidden="true">→</span></Link></div>
  </>;
}

function Offer({ offer, scenario }: { offer: NormalizedOffer; scenario: ScenarioResponse }) {
  const size = offer.unitsPerPack;
  const purchase = offer.purchaseUnits === null ? "—" : formatNumber(offer.purchaseUnits) + " шт." +
    (offer.unit === "pack" && size ? " · " + formatNumber(offer.purchaseUnits / size) + " уп." : "");
  const priceUnit = offer.unit === "item" ? " / шт."
    : offer.unit === "pack" ? " / уп." + (size === null ? "" : " (" + formatNumber(size) + " шт.)")
    : " · единица не указана";
  const quote = offer.quotedPriceKop === null ? "—" : rubles(offer.quotedPriceKop) + priceUnit;
  return <article className="card offer">
    <div className="section-title"><h3>КП {offer.id === "q1" ? "1" : offer.id === "q2" ? "2" : offer.id}</h3>
      <span className={"tag " + (offer.decision === "comparable" ? "good" : "warn")}>
        {offer.decision === "comparable" ? "Сопоставимо" : "На ручную проверку"}
      </span>
    </div>
    <dl className="key-values">
      <div><dt>Артикул</dt><dd>{offer.sku ?? "—"}</dd></div>
      <div><dt>Закупаемое количество</dt><dd>{purchase}</dd></div>
      <div><dt>Цена из КП</dt><dd>{quote}</dd></div>
      <div><dt>НДС товара</dt><dd>{vatText(offer.vatMode, offer.vatRateBps)}</dd></div>
      <div><dt>Доставка</dt><dd>{rubles(offer.deliveryPriceKop)} · НДС {vatText(offer.deliveryVatMode, offer.deliveryVatRateBps)}</dd></div>
      <div className="total"><dt>Сопоставимый итог</dt><dd>{rubles(offer.comparisonTotalKop)}</dd></div>
    </dl>
    {offer.flags.length ? <ul className="tags" aria-label="Найденные условия">
      {offer.flags.map((flag) => <li className="tag neutral" key={flag}>{flagNames[flag]}</li>)}
    </ul> : null}
    <h4>Строки из КП</h4>
    {(Object.keys(conditionNames) as Condition[]).map((condition) => {
      const evidence = offer.evidenceByCondition[condition];
      const lines = evidence.length > 0 ? scenario.sources.filter((source) => evidence.includes(source.id))
        : scenario.sources.filter((source) => source.id.startsWith(offer.id + ":") && source.conditions.includes(condition));
      return <details className="disclosure" key={condition}>
        <summary>{conditionNames[condition]}</summary>
        {evidence.length === 0 ? <p>{lines.length ? "По этим строкам значение не определено." : "Строка для условия отсутствует."}</p> : null}
        {lines.length ? <ul className="evidence-list">
          {lines.map((source) => <li key={source.id}><code>{source.id}</code> {source.text}</li>)}
        </ul> : null}
      </details>;
    })}
  </article>;
}

function BuyerCheck({ scenario }: { scenario: ScenarioResponse }) {
  const [choice, setChoice] = useState<"match" | "review">();
  const source = scenario.sources.find((line) => line.id === "q2:1");
  if (!source) return null;
  return <section className="card buyer-check">
    <h2>Проверка закупщика</h2>
    <p>В заявке запрошен {scenario.requestedSku}. Как обработать это предложение?</p>
    <blockquote className="source-quote"><code>{source.id}</code> {source.text}</blockquote>
    <div className="actions">
      <button type="button" className="button secondary" aria-pressed={choice === "match"} onClick={() => setChoice("match")}>Сопоставить</button>
      <button type="button" className="button secondary" aria-pressed={choice === "review"} onClick={() => setChoice("review")}>На ручную проверку</button>
    </div>
    {choice ? <p className={"feedback " + (choice === "review" ? "positive" : "negative")} role="status">
      {choice === "review" ? "Верно. " : "Сопоставление скроет подмену. "}UF-42B отличается от UF-42. Уточните артикул у поставщика.
    </p> : null}
  </section>;
}
