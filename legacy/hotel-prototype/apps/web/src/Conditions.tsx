import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { OverrideKey } from "../../../contracts/v1/types.js";
import { asOverrides, type Flow, overrideLabels, parseRubles, parseVolume, stepUrl } from "./flow.js";
import { formatNumber, Intro, VolumeControl } from "./ui.js";

const fields = ["laborHourKop", "monthlyTcoKop", "criticalLossKop", "ordinaryLossKop", "setupBudgetKop"] as const;

export function Conditions({ flow }: { flow: Flow }) {
  const { assumptions, gates } = flow.scenario;
  const navigate = useNavigate();
  const [volume, setVolume] = useState(String(flow.volume));
  const [rubles, setRubles] = useState<Record<OverrideKey, string>>(() => ({
    laborHourKop: String((flow.overrides?.laborHourKop ?? assumptions.laborHourKop) / 100),
    monthlyTcoKop: String((flow.overrides?.monthlyTcoKop ?? assumptions.monthlyTcoKop) / 100),
    criticalLossKop: String((flow.overrides?.criticalLossKop ?? assumptions.criticalLossKop) / 100),
    ordinaryLossKop: String((flow.overrides?.ordinaryLossKop ?? assumptions.ordinaryLossKop) / 100),
    setupBudgetKop: String((flow.overrides?.setupBudgetKop ?? assumptions.setupBudgetKop) / 100),
  }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const count = parseVolume(volume);
    if (count === undefined) return;
    const values: Partial<Record<OverrideKey, number>> = {};
    for (const field of fields) {
      const kopecks = parseRubles(rubles[field]);
      if (kopecks === undefined) return;
      if (kopecks !== assumptions[field] || flow.overrides?.[field] !== undefined) values[field] = kopecks;
    }
    const overrides = asOverrides(values);
    navigate(stepUrl("/crash-test", { scenario: flow.scenario, volume: count, ...(overrides ? { overrides } : {}) }));
  }

  return <>
    <Intro title="Условия закупки">Один пакет — это все предложения поставщиков по одной позиции закупки.</Intro>
    <div className="split-layout">
      <form className="card settings" onSubmit={submit}>
        <h2>Калибровка расчёта</h2>
        <VolumeControl value={volume} onChange={setVolume} errorId="conditions-volume-error" />
        <div className="field-grid">
          {fields.map((field) => {
            const invalid = parseRubles(rubles[field]) === undefined;
            return <label className="field" key={field}>
              <span>{overrideLabels[field]}, ₽</span>
              <input inputMode="decimal" type="text" value={rubles[field]} aria-invalid={invalid}
                aria-describedby={invalid ? field + "-error" : undefined}
                onChange={(event) => setRubles({ ...rubles, [field]: event.target.value })} />
              {invalid ? <span className="field-error" id={field + "-error"}>От 0 до 10 млн ₽. До двух знаков после запятой.</span> : null}
            </label>;
          })}
        </div>
        <button className="button primary" type="submit" disabled={parseVolume(volume) === undefined ||
          fields.some((field) => parseRubles(rubles[field]) === undefined)}>К разбору КП <span aria-hidden="true">→</span></button>
      </form>
      <div className="card-stack">
        <section className="card">
          <h2>База для сравнения</h2>
          <dl className="key-values">
            <div><dt>Ручная проверка</dt><dd>{formatNumber(assumptions.manualMinutes)} мин.</dd></div>
            <div><dt>С ИИ и проверкой сотрудника</dt><dd>{formatNumber(assumptions.reviewMinutes)} мин.</dd></div>
          </dl>
          <p>Сравниваем полную цену с НДС и доставкой без налогового вычета <code>gross_no_deduction</code>.</p>
        </section>
        <section className="card">
          <h2>Пороги пилота</h2>
          <dl className="key-values">
            <div><dt>Кейсов</dt><dd>от {formatNumber(gates.minCases)}</dd></div>
            <div><dt>Критичных кейсов</dt><dd>от {formatNumber(gates.minCriticalCases)}</dd></div>
            <div><dt>Точность</dt><dd>от {formatNumber(gates.minAccuracyBps / 100)}%</dd></div>
            <div><dt>Критичных пропусков</dt><dd>до {formatNumber(gates.maxCriticalMisses)}</dd></div>
            <div><dt>Эффект в месяц</dt><dd>выше 0 ₽</dd></div>
          </dl>
        </section>
      </div>
    </div>
  </>;
}
