# VS-244 · Независимая приёмка Material 3 Expressive

**Актуальный вердикт (целевой повтор 25.11.2026): B1/C1/C2/D1 пройдены.** Исходные дефекты не воспроизвелись на свежей Vite-сборке текущего дерева поверх `53072eb1` (`index-OlbWPEER.js`), с синтетическими REST/WS/IPC. A, E и прочие критерии заново не прогонялись; первичный отчёт и его доказательства сохранены ниже.

## Целевой повтор B1/C1/C2/D1

| Пункт | Результат после исправлений |
| --- | --- |
| B1 | **Пройдено.** В каждом из двух прогонов все 6 переходов popup↔dock сохранили первую видимую строку (отклонение внутри неё ≤0,68 px), те же DOM-узлы, черновик и фокус в composer. В 599×760 RU/reduce сохранился и абсолютный `scrollTop`; на 1440×900 перенос текста меняет координату, но не место чтения. [Замеры B1](material3-expressive-evidence/B1-recheck-results.json) · [replay](material3-expressive-evidence/B1-recheck.cjs). |
| C1 | **Пройдено.** В EN/dark 1440×900 и RU/light 599×760 два нажатия Enter с интервалом 54–70 мс дали **один** IPC на попытку (задержка ответа 553–560 мс). При отказе — ошибка, ни одного диалога, фокус остаётся на Open project. Повтор с клавиатуры без ручного перевода фокуса открывает один диалог и фокусирует «Отмена»; Escape/Cancel возвращают фокус на Open project. [Замеры C1](material3-expressive-evidence/C1-recheck.json) · [replay](material3-expressive-evidence/C1-recheck.cjs). |
| C2 | **Пройдено: 8/8 в каждом из двух прогонов.** При ответе через 649–675 мс Save Unreal возвращает фокус на Save и после 200, и после 503; если пользователь ушёл клавиатурой на Transport, фокус остаётся там. После Create 503 фокус возвращается на Create или остаётся на Auto-start, если пользователь перешёл туда. При 201 диалог закрывается и фокус возвращается на FAB, в том числе если выбранный Auto-start исчез вместе с диалогом. Во время ожидания фокус временно на панели Create / `BODY` у Save. [Замеры C2](material3-expressive-evidence/C2-recheck-measurements.json) · [replay](material3-expressive-evidence/C2-recheck-replay.cjs). |
| D1 | **Пройдено.** При отказе PUT 503 и в течение задержанной сверки GET (363–407 мс) подтверждённое on сохранилось во всех 179 замеренных кадрах: `aria-checked=true`, центр бегунка 36 px, Ø24 px. Один PUT и один контрольный GET; повторные Space/Enter не дублировали запись. Фокус остался на switch или, после Tab, на Advanced до и после ответа. [Замеры D1](material3-expressive-evidence/D1-recheck-measurements.json) · [кадр до сверки](material3-expressive-evidence/D1-recheck-reconciling.png) · [replay](material3-expressive-evidence/D1-recheck-replay.cjs). |

**Как повторить.** Из корня с имеющимися Node, Chromium и Playwright Core; переменные `PLAYWRIGHT_MODULE` и `CHROME_BIN` — как в [первичном прогоне](#как-повторить-и-границы-проверки).

```powershell
$repo = (Get-Location).Path
$qa = Join-Path $repo '.voxarium_studio\temp\TASK-244\recheck'
$ev = Join-Path $repo 'docs\verification\material3-expressive-evidence'
New-Item -ItemType Directory -Force $qa | Out-Null
$env:TEMP = $qa; $env:TMP = $qa
npm.cmd --prefix frontend run build:only -- --outDir "$qa\static"
if ($LASTEXITCODE -ne 0) { throw "Vite: $LASTEXITCODE" }
node "$ev\B1-recheck.cjs" "$repo" "$qa\static" "$qa\B1-repeat"
node "$ev\C1-recheck.cjs" "$qa\static" "$qa\C1-repeat"
node "$ev\C2-recheck-replay.cjs" "$qa\static" "$qa\C2-repeat"
node "$ev\D1-recheck-replay.cjs" "$qa\static" "$qa\D1-repeat"
```

Использовались реальные Vue-компоненты и модуль Unreal. Смена фокуса проверялась клавиатурой в текущем представлении; навигация на другую страницу во время запроса, нативный IPC Electron, физический ввод и установленная Studio не проверялись. Backend не запускался.

## Первичный прогон A–E (до исправлений)

**Вердикт: VS-243 принят не полностью.** Область — только A–E из [аудита](material3-expressive-audit.md#порядок-реализации-и-критерии-приёмки) и [§7 спецификации](../voxarium-studio-dev-spec.md#локальные-изменения-движения-и-ввода-vs-243). Прогон 25.11.2026, текущее рабочее дерево поверх `53072eb1` (включая незакоммиченный VS-243); проверялась сборка исходников, не установленная Studio.

## Вердикт по критериям

| Пункт | Результат |
| --- | --- |
| A | **Пройдено по движению.** Live reduce отключает декоративную геометрию, оглавление прокручивает без анимации, граф прекращает autofit и сохраняет ручной drag/pan. У оглавления замечено отдельное расхождение `aria-current`, одинаковое в обоих режимах. |
| B | **Частично.** Переход обратим, панель одна; обычные циклы и 599↔600 сохраняют черновик, прокрутку и фокус. Скрытая панель сразу исключается из Tab/hit/доступных диалогов; reduce оставляет fade 90 мс. **Дефект B1:** докирование и возврат сбрасывают прокрутку. |
| C | **Частично.** Морфинг и неподвижная область попадания подтверждены у всех трёх кнопок. Пустой shell дублирует IPC при быстром повторе; у Save и Create есть потери фокуса после ответа. |
| D | **Частично.** Геометрия, движение и размер touch-цели у обоих switch подтверждены. Tasks проходит запросы и ARIA; Remote AI временно отдаёт ложный off в ARIA после отказа. |
| E | **Пройдено в replay.** В Electron свайп с вкладки прокрутил ленту на 345 px, не меняя выбор; tap активировал, мышь сохранила захват, клавиатура достигла обоих краёв. Graphify: 0/42/100 без tween, unknown без числа. |

## A · Press, оглавление и Docs Graph

- Disclosure не масштабируется под мышью и Space, слой нажатия и фокус видимы, поворот шеврона сохранён. Для legacy press CSS-проба на живом элементе дала scale 0,97→none независимо при `aria-disabled` и reduce. Live reduce убрал сдвиг строки +2 px, подъём плитки −2 px, drag-scale 1,02 и рост порта 1,35, не затронув выделение, координаты и обводку валидного drop target.
- Для клика/Enter в оглавлении наблюдались `smooth → instant → smooth` без перезагрузки; в reduce сразу достигнут `scrollTop=160`. На открытом Docs Graph камера при fit менялась в 5 из 5 кадров, в reduce оставалась на одном положении за 27 отсчётов (216 мс), при возврате full motion снова менялась. При смене режима во время drag камера не перескочила, при отпускании дополнительного fit нет; ручной pan +40/+27 px сохранился.
- **Оглавление, отдельно от движения:** открыть синтетический Handbook и выбрать `Review checklist` кликом/Enter. Ожидалось, что выбранный заголовок станет текущим после прокрутки; `aria-current` остаётся у предыдущего и в full, и в reduce: цель на 31,67 px ниже верха скроллера, порог подсветки — 24 px. Владельцы: [BlockEditor.vue](../../frontend/src/components/docs/BlockEditor.vue#L656), [DocSidePanel.vue](../../frontend/src/components/docs/DocSidePanel.vue#L54). Это не сбой выбора smooth/instant; происхождение расхождения по версиям не проверялось.
- [Замеры A](material3-expressive-evidence/A-observed.json), [replay](material3-expressive-evidence/A-replay.cjs), [оглавление RU/150%](material3-expressive-evidence/A-docs-outline-ru-zoom150.png), [drag в reduce](material3-expressive-evidence/A-docs-graph-drag-reduce.png). Нативный указатель над графом — браузерный ввод, drop-зоны доски — синтетические DOM-события без записи.

## B · Обратимость и докирование

- **Живой переход.** 1440×900, EN, dark, fine: два клика через 13 мс не дали видимого провала (`opacity=1`); через 43,8 мс Escape → Space новый переход взял начальную opacity **0,2242**, а не 0 (первый кадр 0,5662; scale 0,969→0,983). Через 96,7 мс клик развернул переход от **0,0218** (первый кадр 0,4003). Измерены DOM-события, кадры rAF и начальные значения CSS Transition из Web Animations API.
- **Доступность и сохранность.** Уже до конца fade закрытый слой имел `inert`, `aria-hidden=true`, `pointer-events:none`; попадание в середину проходило мимо, доступных диалогов 0, Tab шёл вне панели. После Escape фокус на кнопке, после открытия — в composer. При быстром цикле узлы панели, composer и transcript совпадали по идентичности; введённый черновик и `scrollTop=217` оставались. Запись в REST не происходила.
- **Reduce / breakpoint.** 599×760, RU, light, coarse, размер текста 21 px (150% от 14): Escape → touch-tap через 46,4 мс разворачивал fade от 0,6299 без scale; после завершения fade открытие закономерно начиналось от 0. Смена media на открытой панели меняла переход без перезагрузки. При 599→600→599 ширина панели 583→384→583 CSS px, опора в full motion менялась с верхнего правого угла на угол у кнопки и обратно; `scrollTop=217`, черновик, фокус и DOM сохранялись. В доке в обоих режимах — ни transition с ненулевой длительностью, ни animation.
- **B1 — прокрутка при dock/undock.** Открыть синтетический чат с длинным transcript, прокрутить в середину, нажать «Открыть страницу чатов» в popup. Затем прокрутить докированный transcript и вернуться назад к popup. **Ожидалось:** читать с прежнего места в обоих направлениях (с допустимым перерасчётом при переносе строк). **Фактически:** при докировании `217→0`, при возврате `271→0`, на 1440 EN/dark/fine и 599 RU/light/coarse; запаса на прокрутку оставалось >2500 px, узлы не пересоздались, черновик и фокус пережили перенос. Владельцы: [ChatWidget.vue](../../frontend/src/components/chat/ChatWidget.vue#L453) (Teleport) и [ConversationPanel.vue](../../frontend/src/components/teams/ConversationPanel.vue#L260) (контейнер transcript); измерение не устанавливает внутреннюю причину сброса.
- **Доказательства:** [замеры B](material3-expressive-evidence/B-measurements.json), [replay](material3-expressive-evidence/B-replay.cjs); визуальная тройка [открыт](material3-expressive-evidence/B-1-open.png) → [закрытие, 40 мс](material3-expressive-evidence/B-2-closing-40ms.png) → [возврат, 28 мс](material3-expressive-evidence/B-3-reopened-28ms.png). Для этих PNG CSS-переход поставлен на паузу в указанных точках; числовой прогон выше выполнен с живым временем.

## C · Три основных действия

- **Create task, Open project пустого shell, Save Unreal.** В 1440×960 EN/dark/fine радиус 20→8→20 px, в 360×720 RU/light/coarse при zoom 150% — 24→8→24 px. На узком варианте во всех трёх живых rAF-сериях есть кадр **14,38 px**; на широком у Create и Save — 12,78 и 12,71 px. Краевые точки hit-test, текст и фокус при удержании не смещались; высота кнопок 40/48 CSS px, контраст текста при press 7,97–11,26:1. Отпускание снаружи, touch cancel, Space, blur и быстрый повтор проверены. В reduce и disabled/busy там, где эти состояния реально устанавливаются, морфинга нет. Create и Save не дублировали REST при задержке/503.
- **C1 — повторный IPC.** В пустом shell задержать ответ `setMenuOpen(true)` на 550 мс и нажать Enter на Open project дважды через ≈45 мс. **Ожидалось:** один вызов до ответа. **Фактически:** два вызова bridge, один диалог; двойного открытия проекта не наблюдалось. Владельцы: [DesktopShell.vue](../../frontend/src/DesktopShell.vue#L29) и [tabs.ts](../../frontend/src/desktop/tabs.ts#L203).
- **C2 — фокус после ответа.** Клавиатурой активировать Save Unreal, задержать ответ, затем вернуть успех или 503; повторить с Create при 503. **Ожидалось:** фокус возвращается к доступной команде либо явно переносится к сообщению о результате. **Фактически:** Save снова доступна, но фокус в `BODY`; после отказа Create фокус на контейнере диалога, не на команде или ошибке. При успехе Create возвращает фокус на FAB. Владельцы: [Unreal SettingsPage.js](../../backend/plugins_builtin/unreal/frontend/SettingsPage.js#L168), [TaskComposerDialog.vue](../../frontend/src/components/teams/TaskComposerDialog.vue#L409) и [ModalDialog.vue](../../frontend/src/components/ui/ModalDialog.vue).
- [Отпущена](material3-expressive-evidence/C-open-rest.png) → [промежуточная форма](material3-expressive-evidence/C-open-intermediate.png) → [удерживается](material3-expressive-evidence/C-open-pressed.png) — Open project (средний кадр зафиксирован на 10 мс для читаемости); [незамороженные замеры C/D](material3-expressive-evidence/C-D-observations.zip).

## D · Switch Tasks и Remote AI

- Трек 52×32 CSS px, один бегунок: Ø16↔24 px, центр 17↔36 px от начала; пример промежуточного кадра — центр 26,7 px и Ø20,1 px. Удержание до Ø28 px, быстрый повтор меняет направление без скачка, reduce меняет положение и размер сразу. Coarse hit target 163,31×48 (Tasks) и 52×48 (Remote AI); CDP touch у верхнего края срабатывает, соседний Refresh не перекрыт. За действие один PATCH/PUT даже под задержкой/отказом; контрольное чтение Remote AI — GET, не повторная запись.
- **D1 — недостоверный off и потеря фокуса.** В Project Settings включить Remote AI в fixture; нажать Space для выключения; вернуть 503 на PUT без изменения сервера и задержать контрольный GET. **Ожидалось:** последнее подтверждённое on (или нейтральный статус до сверки) и доступный клавиатурный фокус. **Фактически:** до ответа PUT ещё `aria-checked=true`, между 503 и GET — `false` (бегунок уходит на 17 px / Ø16), потом снова true; фокус после запроса в `BODY`. Tasks сохранял подтверждённое состояние и фокус. Владелец: [RemoteAiAccessSettings.vue](../../frontend/src/components/settings/RemoteAiAccessSettings.vue#L45). Кадры: [ожидание PUT, on](material3-expressive-evidence/D-host-pending-on.png) → [ожидание GET, ложный off](material3-expressive-evidence/D-host-reread-off.png).

## E · Вкладки Electron и Graphify

- **E1:** в реальном renderer Electron при 900×740, 11 вкладках и подменённом bridge: `scrollLeft 0→345`, без `click` и команд на swipe; tap — одна активация. Левый drag на 85 px отправил `beginDrag` и удержал pointer capture за границей вкладки до отпускания. End/Home достигли последней/первой вкладки, стрелки работали по кругу, фокус видим, клавиатурные reorder/detach отправили команды. Коммит переноса принадлежит main: отдельно 201/201 тестов native owner/IPC с синтетическим terminal, не перенос между реальными окнами.
- **E2:** настоящий Graphify получил синтетические события plugin WS. В светлой и тёмной теме, отдельно в обычном режиме и одновременно forced colors + reduce: трек 592 px, заливка 0/248,625/592 px; unknown — статическая метка 12×4 px и видимая строка, в AX имя и описание без значения. Контраст Highlight с Canvas в forced colors 15,13:1 / 14,37:1; видим контур CanvasText в 1 px. [Кадры, замеры и повтор E](material3-expressive-evidence/E-readme.md). Electron: два прогона по 93/93; профильные тесты E в Vitest — 75/75.

## Как повторить и границы проверки

Из корня репозитория, с имеющимися Node, зависимостями frontend, Playwright Core и Chrome, без установки. Для A–D:

```powershell
$repo = (Get-Location).Path
$qa = Join-Path $repo '.voxarium_studio\temp\TASK-244'
$ev = Join-Path $repo 'docs\verification\material3-expressive-evidence'
New-Item -ItemType Directory -Force $qa | Out-Null
$env:TEMP = $qa; $env:TMP = $qa
$env:PLAYWRIGHT_MODULE = Join-Path $repo '.scratch\context-reader-check\node_modules\playwright-core'
$env:CHROME_BIN = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
Push-Location frontend
npm.cmd run build:only -- --outDir "$qa\static"
$build = $LASTEXITCODE
Pop-Location
if ($build -ne 0) { throw "Vite: $build" }
node "$ev\A-replay.cjs" "$qa\static" "$qa\A-repeat"
node "$ev\B-replay.cjs" "$repo" "$qa\static" "$qa\B-repeat"
node "$ev\C-D-replay.cjs" "$qa\static" "$qa\CD-repeat"
```

В переменных допустимы другие уже имеющиеся Chromium и Playwright Core; в прогоне A–D использован Chromium 158. [Повтор E в Electron](material3-expressive-evidence/E-readme.md#повтор-без-backend). При повторе смотреть на измеренные состояния и вложенные проверки: успешное завершение replay не означает отсутствия дефектов.

Сборка SPA — Vite production в TASK-244, не поверх статических файлов установленного приложения. Проверялись реальные компоненты и JS-модули Unreal/Graphify, но REST/WS, данные и Electron bridge в replay заменены синтетическими ответами; внешние запросы шрифтов блокировались. Dev/prod backend и установленная Studio оставлены нетронутыми. Дополнительный набор из семи профильных файлов Vitest — **146/146**; он дополняет браузерные замеры, но не отменяет найденные расхождения.

Матрица выборочная, не декартово произведение: от широких 1440×900 / 1440×960 до 360 CSS px; EN/RU, dark/light, fine/coarse, full/reduce. Проверялись сценарии 150% с кеглем 21 px либо с реальным zoom движка (различено в замерах). Touch, motion preference, forced colors и AX проверены средствами движка; физический touchscreen/pen, реальные палитры ОС, скринридер, системный file picker, физический перенос между окнами и обновление установленной Studio не проверялись. Реальные записи чата, задач, Remote, Unreal и индексация не запускались.
