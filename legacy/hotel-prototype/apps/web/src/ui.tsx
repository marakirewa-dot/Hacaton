import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { CandidateResult, EligibilityDecision, PoolPreview, QuoteFlag, ReasonCode } from "../../../contracts/v1/types.js";
import { maximumMonthlyPackages } from "../../../contracts/v1/types.js";
import { parseVolume } from "./flow.js";

const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const month = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
export const formatNumber = (value: number) => number.format(value).replace(/^-/, "−");

export function rubles(kopecks: number | null, signed = false) {
  return kopecks === null ? "—" : (signed && kopecks > 0 ? "+" : "") + formatNumber(kopecks / 100) + " ₽";
}

function months(value: number | null) {
  return value === null ? "—" : month.format(value) + " мес.";
}

const decisionLabels: Record<EligibilityDecision, string> = {
  shadow_pilot: "Теневой пилот",
  insufficient_evidence: "Мало данных",
  stop: "Стоп",
};

export const flagNames: Record<QuoteFlag, string> = {
  pack_unit: "Цена за упаковку", vat_extra: "НДС сверх цены", delivery_extra: "Платная доставка",
  sku_mismatch: "Подмена артикула", missing_field: "Не хватает условий",
};

const reasons: Record<ReasonCode, string> = {
  insufficient_sample: "Мало кейсов", critical_miss: "Критичный пропуск",
  accuracy_below_floor: "Точность ниже порога", non_positive_effect: "Эффект в месяц ≤ 0 ₽",
};

export function ProfileComparison({ candidates }: { candidates: CandidateResult[] }) {
  return <div className="comparison results-comparison" role="group" aria-label="Профили A и B">
    {candidates.map((candidate) => <Candidate key={candidate.id} candidate={candidate} />)}
  </div>;
}

function Candidate({ candidate }: { candidate: CandidateResult }) {
  const net = candidate.netMonthlyKop;
  return <article className={"card candidate " + (candidate.decision === "shadow_pilot" ? "eligible" : "")}>
    <div className="section-title"><h2>{candidate.displayName}</h2>
      <span className={"tag " + (candidate.decision === "shadow_pilot" ? "good" : "warn")}>
        {decisionLabels[candidate.decision]}
      </span>
    </div>
    <dl className="metrics paired">
      <div><dt>Точность</dt><dd>{candidate.accuracyBps === null ? "—" : formatNumber(candidate.accuracyBps / 100) + "%"}</dd></div>
      <div><dt>Эффект в месяц</dt><dd className={net === null ? "" : net > 0 ? "positive" : net < 0 ? "negative" : ""}>{rubles(net, true)}</dd></div>
    </dl>
    <dl className="key-values candidate-facts">
      <div><dt>Критичные пропуски</dt><dd>{formatNumber(candidate.criticalMisses)}</dd></div>
      <div><dt>Обычные ошибки</dt><dd>{formatNumber(candidate.ordinaryErrors)}</dd></div>
      <div><dt>Окупаемость внедрения</dt><dd>{months(candidate.paybackMonths)}</dd></div>
      <div><dt>Потери от ошибок в месяц</dt><dd>{rubles(candidate.projectedLossKop)}</dd></div>
    </dl>
    {candidate.reasonCodes.length ? <ul className="tags" aria-label="Причины решения">
      {candidate.reasonCodes.map((code) => <li className="tag warn" key={code}>{reasons[code]}</li>)}
    </ul> : null}
    {candidate.criticalMissDetails.length ? <details className="disclosure misses">
      <summary>Разбор критичных пропусков ({candidate.criticalMissDetails.length})</summary>
      <ul className="miss-list">{candidate.criticalMissDetails.map((miss) => <li key={miss.caseId + ":" + miss.flag}>
        <p><code>{miss.caseId}</code> <strong>{flagNames[miss.flag]}</strong></p>
        <p>{miss.explanation}</p>
        <p>Ожидалось {miss.expectedDecision === "manual_review" ? "направление на ручную проверку" : "сопоставление"}.
          Ответ ИИ <strong>{miss.actualDecision === "comparable" ? "сопоставимо" : "ручная проверка"}</strong> · {rubles(miss.actualTotalKop)}.</p>
      </li>)}</ul>
    </details> : null}
  </article>;
}

export function Intro({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="page-intro"><h1>{title}</h1>{children ? <p>{children}</p> : null}</header>;
}

export function Loading({ children = "Загружаем данные…" }: { children?: ReactNode }) {
  return <div className="status-panel" role="status"><span className="spinner" aria-hidden="true" />{children}</div>;
}

export function Problem({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="status-panel problem" role="alert">
    <span>{message}</span>
    {retry ? <button className="button secondary" onClick={retry}>Повторить</button> : <Link className="button secondary" to="/">К каталогу</Link>}
  </div>;
}

export function VolumeControl({ value, onChange, onPreset = onChange, errorId }: {
  value: string; onChange: (value: string) => void; onPreset?: (value: string) => void; errorId?: string;
}) {
  const volume = parseVolume(value);
  return <div className="volume-control">
    <label className="field">
      <span>Пакетов в месяц</span>
      <input type="text" inputMode="numeric" value={value}
        aria-invalid={volume === undefined} aria-describedby={volume === undefined ? errorId : undefined}
        onChange={(event) => onChange(event.target.value)} />
    </label>
    <div className="quick-values" aria-label="Быстрые значения объёма">
      {[100, 10].map((count) => <button key={count} type="button" className="chip"
        aria-pressed={count === volume} onClick={() => onPreset(String(count))}>{count}</button>)}
    </div>
    {volume === undefined && errorId ? <p className="field-error" id={errorId}>
      Введите целое число от 0 до {formatNumber(maximumMonthlyPackages)}.
    </p> : null}
  </div>;
}

export function StopPanel({ checklist }: { checklist: string[] }) {
  return <section className="card stop-panel">
    <h2>Честный стоп</h2>
    <p>При этих параметрах самостоятельный пилот не проходит условия. Проверьте КП вручную.</p>
    <ul className="check-list">{checklist.map((line) => <li key={line}>{line}</li>)}</ul>
  </section>;
}

export function PoolPanel({ pool, action }: { pool: PoolPreview; action?: ReactNode }) {
  return <section className="card pool-panel">
    <div className="section-title"><h2>Совместный пул АЦРКК</h2><span className="tag neutral">Гипотеза</span></div>
    <p>Общие расходы {rubles(pool.sharedMonthlyTcoKop)} в месяц делятся между {pool.memberCount} участниками. Доля компании — {rubles(pool.tcoShareKop)}.</p>
    <dl className="metrics paired">
      <div><dt>Эффект в одиночку</dt><dd className="negative">{rubles(pool.soloNetMonthlyKop, true)}</dd></div>
      <div><dt>Эффект в пуле</dt><dd className="positive">{rubles(pool.poolNetMonthlyKop, true)}</dd></div>
      <div><dt>Порог в одиночку</dt><dd>{pool.soloBreakEvenPackages === null ? "выше 10 000" : formatNumber(pool.soloBreakEvenPackages)}</dd></div>
      <div><dt>Порог в пуле</dt><dd>{formatNumber(pool.poolBreakEvenPackages)}</dd></div>
    </dl>
    {action}
  </section>;
}
