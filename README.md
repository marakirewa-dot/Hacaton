# Код внедрения

## [Навигатор решений для бизнеса](apps/navigator/)

[Открыть работающий сайт](https://rtyujbvb.ru/) · [Инструкция и настройка модели](apps/navigator/README.md)

Помощник собирает бриф, подбирает исполнителей из каталога АЦРКК и принимает заявки. Встроенные сценарии работают локально. Для разбора сложной задачи и подготовки плана проверки можно подключить DeepSeek через Yandex AI Studio.

Для запуска нужны Node.js 22.13+ и npm. Выполните в корне репозитория

~~~sh
cd apps/navigator
npm ci
npm test
npm start
~~~

Откройте [http://127.0.0.1:4173](http://127.0.0.1:4173/). Для демонстрации по кнопкам ключ не требуется.

---

## Краш-тест подрядчиков для отеля · m2-v3

Ниже приведена документация самостоятельного прототипа для закупок. Команды для него выполняются из корня репозитория.

Краш-тест ИИ-подрядчиков для закупок отеля. Интерфейс ведёт от карточки каталога АЦРКК до расчёта эффекта и тестовой заявки. Синтетические КП, профили A/B и правила расчёта закреплены в [спецификации v3](docs/solution_and_plan.md).

## Запуск

Нужны Node.js 22.12.0 или выше и npm. Команды выполняются из корня репозитория.

```powershell
npm install --cache .npm-cache
npx --cache .npm-cache browserslist
npm run typecheck
npm run build
npm test
$env:LLM_DISABLED = '1'
npm run start
```

Сервер слушает порт `8080` или `PORT`. Fastify обслуживает API и собранный интерфейс с одного origin. При отсутствии `apps/web/dist/index.html` сервер использует `apps/api/public`. `GET /healthz` отдаёт ревизию из `REVISION`. В режиме `LLM_DISABLED=1` весь путь от сценария до квитанции работает локально.

Пока собранный сервер запущен с `LLM_DISABLED=1`, выполните сквозную проверку.

```powershell
node ops/smoke.mjs http://127.0.0.1:8080
```

Скрипт проверяет SPA, статику и доступность активного сценария. Три пресета, результаты на 100 и 10 пакетах и обе квитанции сверяются на версиях `kp-v2/rub-v2` из контрольных примеров. Web-сборка применяет общий `.browserslistrc` в Autoprefixer и `@vitejs/plugin-legacy`. Для разработки интерфейса запустите `npm run dev -w @hacaton/web` при работающем локальном API на порту 8080.

Для стенда с подключёнными моделями используйте `node ops/smoke.mjs <URL> --live` или задайте `SMOKE_MODE=live`. Как минимум один из трёх разборов должен получить проверенный результат YandexGPT или GigaChat. Причины перехода к локальным правилам для остальных пресетов выводятся в журнал.

`TRUST_PROXY` принимает `true`, `false`, целое число или IP/CIDR. В текущей версии Fastify одного числа переходов недостаточно для доверия к заголовкам прокси. За HTTPS-прокси задайте IP/CIDR доверенного прокси или передайте `buildApp({ trustProxy })`. Тогда Fastify учитывает протокол прокси и выставляет `Secure` для cookie сессии. [Настройка Fastify trustProxy](https://fastify.dev/docs/latest/Reference/Server/#trustproxy)

## Контракты и версии

- `contracts/v1/` содержит JSON Schema, TS-типы и контрольные примеры.
- `GET /api/v1/scenario` принимает `scenarioId`, `suiteVersion`, `scoringVersion` и `sampleId`. Для `POST /api/v1/extract` передаются ID сценария, набора и пресета.
- `POST /api/v1/evaluate` возвращает `reportPath`. Клиент читает три идентификатора из пути, объём и overrides из query, затем повторяет запрос оценки. Fastify отдаёт SPA-оболочку по клиентским маршрутам.
- Наборы `kp-v2` и `kp-v2-cal` используют один закрытый эталон. Калибровка 6/4 минуты живёт в отдельном манифесте. `ACTIVE_SUITE_VERSION` управляет сценарием по умолчанию. Явный `suiteVersion` выбирает сохранённый набор, а явный `scoringVersion` проверяет пару версий.
- `POST /api/v1/pilot-request` принимает тестовый пилот или интерес к пулу. Регистр `submissionId` приводится к нижнему перед вычислением квитанции. Повтор того же запроса возвращает прежний `requestId`.

Калибровка вводится в рублях и передаётся в API целыми копейками. Паспорт показывает трудозатраты и результаты обоих профилей. Для выбранного исполнителя видны статус PSR 60d и проверка формата ответа. В этой же вкладке клиент хранит `submissionId` в `sessionStorage` по ссылке отчёта, профилю и типу заявки, чтобы повтор после сбоя или перезагрузки был идемпотентным. При отсутствии Web Crypto используется серверный UUID из заголовка `HEAD /healthz`.

## Хранилища

В одноконтейнерном MVP без внешней БД хранилища локальны для экземпляра. `InMemoryReceiptStore` держит до 4096 квитанций и вытесняет самую раннюю запись при заполнении. Обнаружение конфликтов по `submissionId` действует для сохранённых записей.

`buildApp({ receiptStore, quotaStore })` принимает общие хранилища. Операция `ReceiptStore.putIfAbsent` должна атомарно вставлять запись или возвращать уже принятую квитанцию. `QuotaStore.take` атомарно учитывает лимиты окна и выдаёт освобождаемый слот. Его также можно передать в `createExtractor`. Межэкземплярный лимит опирается на облачный ответ 429 или подключённый общий `QuotaStore`.

Повторная выдача сохранённой квитанции восстанавливает событие `pilot_request_received` после сбоя записи. Каждый экземпляр дедуплицирует последние 4096 ID, а при объединении журналов события учитываются по уникальному `requestId`.

## LLM

| Настройка | Назначение |
| --- | --- |
| `YANDEX_API_KEY` и `YANDEX_FOLDER_ID` | YandexGPT Pro 5.1. `YANDEXGPT_URL` заменяет адрес для локальных заглушек. |
| `GIGACHAT_AUTH_KEY` | Серверный ключ OAuth. `GIGACHAT_SCOPE` и `GIGACHAT_MODEL` переопределяют `GIGACHAT_API_PERS` и `GigaChat-2-Max`. |
| `GIGACHAT_TOKEN_URL` и `GIGACHAT_URL` | Адреса OAuth и извлечения. HTTP разрешён на loopback для тестов. |
| `NODE_EXTRA_CA_CERTS` | Путь к PEM-файлу корневого сертификата НУЦ Минцифры. Передаётся при запуске Node.js. |
| `LLM_SESSION_LIMIT`, `LLM_INSTANCE_LIMIT`, `LLM_MAX_CONCURRENCY` | Лимиты на минуту для сессии и экземпляра и предел одновременных запросов. По умолчанию 12, 120 и 4. |

На YandexGPT отводится до 4 секунд из общего бюджета 7 секунд. Запрос ждёт общий OAuth-токен только в пределах своего остатка времени. Общий запрос токена имеет собственный таймаут. Ответ 401 очищает отвергнутый токен из кэша, а следующий вызов получает новый. При недоступности обоих сервисов расчёт выполняют локальные правила. Автотесты проверяют ответы провайдеров на loopback, обновление OAuth и включённую проверку TLS с тестовым сертификатом.

## Контейнер и Yandex Cloud

```powershell
docker build --platform linux/amd64 -t hacaton:m2-v3 .
docker run --rm -p 8080:8080 -e LLM_DISABLED=1 hacaton:m2-v3
```

Dockerfile собирает интерфейс и API на Node.js 22. Образ передаёт Node.js корневой сертификат НУЦ Минцифры через `NODE_EXTRA_CA_CERTS` и сохраняет проверку TLS. В `ops/certs/russian-trusted-root-ca.pem` находится публичный сертификат из инструкции Сбера. [Сертификаты GigaChat](https://developers.sber.ru/docs/ru/gigachat/certificates) · [Источник PEM](https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt)

Загрузите образ в Container Registry и создайте контейнер в каталоге текущего профиля `yc`. Для ревизии выделите сервисный аккаунт с `container-registry.images.puller` на реестре и `lockbox.payloadViewer` на секрете. Для ключа YandexGPT нужна роль `ai.languageModels.user` и область `yc.ai.foundationModels.execute`. Версия секрета Lockbox содержит ключи `YANDEX_API_KEY` и `GIGACHAT_AUTH_KEY`. [Права на реестр](https://yandex.cloud/en/docs/serverless-containers/quickstart/container) · [Lockbox для контейнеров](https://yandex.cloud/ru/docs/lockbox/operations/serverless/containers)

| Переменная для скрипта | Значение |
| --- | --- |
| `YC_CONTAINER_NAME` | Имя существующего Serverless Container |
| `YC_IMAGE` | Адрес версии образа в Container Registry |
| `YC_SERVICE_ACCOUNT_ID` | ID сервисного аккаунта ревизии |
| `YC_LOCKBOX_SECRET_ID`, `YC_LOCKBOX_VERSION_ID` | ID секрета и закреплённой версии |
| `YANDEX_FOLDER_ID` | ID каталога проекта YandexGPT |
| `GIGACHAT_SCOPE` | Область OAuth, по умолчанию `GIGACHAT_API_PERS` |
| `REVISION` | Значение для `/healthz`. При пустой переменной берётся digest или явный тег образа. Для `latest` и образа без тега берётся короткий SHA `HEAD`, при его отсутствии используется `latest` |

`bash ops/deploy-yc.sh` или `./ops/deploy-yc.ps1` выпускает ревизию с `--execution-timeout 20s` и `--concurrency 16`, включает публичный вызов и выводит URL контейнера. После публикации проверьте `/healthz`, запустите smoke в режиме `--live` и откройте прямую ссылку отчёта в приватном окне. Тот же образ можно запустить на резервном VPS в РФ за HTTPS-прокси. [Параметры ревизии](https://yandex.cloud/ru/docs/cli/cli-ref/serverless/cli-ref/container/revision/deploy) · [Публичный контейнер](https://yandex.cloud/ru/docs/serverless-containers/operations/container-public)
