import { Link } from "react-router-dom";
import { type Flow, stepUrl } from "./flow.js";

export function Catalog({ flow }: { flow: Flow }) {
  return <>
    <section className="catalog-hero">
      <div className="hero-content">
        <p className="eyebrow">Каталог решений АЦРКК</p>
        <h1>Краш-тест ИИ для закупок</h1>
        <p className="hero-description">Сравните, как два профиля ИИ разбирают коммерческие предложения
          для отеля. Оцените цену ошибок до запуска пилота.</p>
        <Link className="button hero-button" to={stepUrl("/conditions", flow)}>Проверить для закупок <span aria-hidden="true">→</span></Link>
      </div>
      <div className="hero-data">
        <p>Проверка коммерческого предложения</p>
        <ul>
          <li>Точный артикул</li>
          <li>Штуки и упаковки</li>
          <li>НДС и доставка</li>
        </ul>
        <p className="hero-caption">Демонстрация на синтетических данных</p>
      </div>
    </section>
    <section className="card catalog-card">
      <div>
        <h2>Ассоциация цифрового развития Краснодарского края</h2>
        <p>Краш-тест дополняет карточку решения проверкой на задаче бизнеса. Результат можно сохранить и передать коллеге.</p>
      </div>
      <div className="catalog-links">
        <a href="https://digitalkuban.ru/" target="_blank" rel="noreferrer">Сайт АЦРКК <span aria-hidden="true">↗</span></a>
        <a href="https://ackk-landing.layero.app/" target="_blank" rel="noreferrer">Каталог решений <span aria-hidden="true">↗</span></a>
      </div>
    </section>
  </>;
}
