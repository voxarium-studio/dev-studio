# VS-244 · E — вкладки desktop и прогресс Graphify

Проверка от 25.11.2026, текущее рабочее дерево поверх `53072eb`. Критерии: [dev-spec §7](../../voxarium-studio-dev-spec.md#7-система-стилизации--темизации) и [аудит E](../material3-expressive-audit.md#порядок-реализации-и-критерии-приёмки). **E1 и E2 прошли в пределах replay:** два прогона по 93/93, [тесты main/IPC](E-native-owner-tests.tap) — 201/201, [целевые тесты frontend](E-frontend-tests.log) — 75/75. [Сценарий](E-replay.cjs) и [сырые данные с SHA-256 источников](E-results.json).

## E1 · Desktop shell

Настоящие `main.ts` → `DesktopShell` → `ProjectTabStrip` в Electron 45.1.0 / Chromium 156.0.8078.49. 900×740 CSS px, 11 синтетических вкладок, тёмная тема, forced colors и reduce; вместо IPC — заглушка на той же границе. Ожидаемое и фактическое:

| Сценарий | Ожидалось | Измерено |
|---|---|---|
| Swipe с неактивной вкладки | Нативная прокрутка; без активации или запуска переноса | Trusted touch с `t2` (660, 24), `pan-x`; `scrollLeft` 0 → 345 px при максимуме 2488 px, активна `t0`, `pointercancel` без `click`, 0 команд. Зоны drop пересчитаны: `t0,t1,t2` → `t1,t2,t3`. |
| Tap после swipe | Выбирает вкладку, не запуская мышиный перенос | Trusted click `t3`, единственная команда `activateTab(t3)`. |
| Клик левой кнопкой | После снятия drag lease активирует вкладку | `beginDrag(t4) → cancelDrag → activateTab(t4)`. |
| Движение мыши за пределы вкладки | Захват держится до отпускания, renderer не активирует и не коммитит перенос | Точка (123, 24) → (163, 99), 85 px: подтверждены `gotpointercapture`, `pointerup` по `t3` вне кнопки и `lostpointercapture`; одна команда `beginDrag(t3)`, активна прежняя `t4`. Escape снял оставленный фикстурой lease. `app-region`: полоска и кнопка `no-drag`, внешняя область `drag`. |
| Клавиатура | Достигает краёв, сохраняет старые команды | End → `t10` и 2488 px, ArrowRight → `t0`, ArrowLeft → `t10`, Home → `t0` и 0 px; фокус виден (2 px). Ctrl+Shift+Right переставил `t0` с индекса 0 на 1, Shift+F10 сфокусировал её detach, Enter послал `detachTab(t0)`. [Видимый фокус на последней вкладке](E-shell-end-forced-reduce.png). |

Владельцы: [ProjectTabStrip.vue](../../../frontend/src/components/layout/ProjectTabStrip.vue) (touch, pointer capture, клавиатура и геометрия), [tabs.ts](../../../frontend/src/desktop/tabs.ts) (lease и блокировка click), [tab-drag.cjs](../../../desktop/tab-drag.cjs) и [tabs.cjs](../../../desktop/tabs.cjs) (native terminal и commit). Прогон main/IPC проверил в том числе перенос того же view в другое окно, отвязку в новое окно, порог, авторизацию и отказ/rollback. Это тесты реального main-кода с синтетическим native terminal, не физический перенос мышью между HWND.

## E2 · Graphify

Хост зарегистрировал и импортировал байты настоящего `SettingsPage.js` через штатный plugin loader. Начальный статус получен по REST, далее переданы `plugin.event` `index` с 0, 42, 100 и отсутствующим `percent`. Данные синтетические; трек 592×4 CSS px, заливка 0 / 248.625 / 592 px во всех режимах, CSS transition `0s`, без анимаций. В unknown нет fill и `aria-valuenow`, есть центральная статическая метка 12×4 px и видимый текст `Progress is unknown.`; в Chromium AX есть имя `Indexing…` и описание, числового значения нет. В 0/42/100 AX отдаёт соответствующее число.

| Режим | Трек / заливка или метка | Контраст заливки и метки с треком | Контур |
|---|---|---:|---|
| Светлая, обычная | RGB 220,220,220 / sRGB .182,.119,.274 | 10.98:1 | — |
| Тёмная, обычная | RGB 71,71,71 / sRGB .872,.826,.938 | 6.47:1 | — |
| Светлая, forced colors + reduce | Canvas RGB 255,255,255 / Highlight RGB 55,0,110 | 15.13:1 | 1 px CanvasText RGB 0,0,0 |
| Тёмная, forced colors + reduce | Canvas RGB 0,0,0 / Highlight RGB 26,235,255 | 14.37:1 | 1 px CanvasText RGB 255,255,255 |

Снимки forced colors + reduce: светлая [42%](E-graphify-light-forced-reduce-42.png) и [unknown](E-graphify-light-forced-reduce-unknown.png); тёмная [42%](E-graphify-dark-forced-reduce-42.png) и [unknown](E-graphify-dark-forced-reduce-unknown.png). Владельцы: [controls.css](../../../frontend/src/styles/controls.css) (роли системных цветов, контур, метка) и [SettingsPage.js](../../../backend/plugins_builtin/graphify/frontend/SettingsPage.js) (значение, текст и AX). Расхождений с E1/E2 в проверенных режимах не найдено.

## Повтор без backend

Из корня проекта, с уже имеющимися `frontend/node_modules` и Electron из `desktop/node_modules`:

```powershell
$qa = Join-Path (Get-Location) '.voxarium_studio\temp\TASK-244\E'
New-Item -ItemType Directory -Force -Path $qa | Out-Null
$env:TEMP = $qa; $env:TMP = $qa; $env:VXS_E_OUT = $qa
$env:VXS_E_REPO = (Get-Location).Path
$env:VXS_E_STATIC = Join-Path $qa 'static'
$replay = (Resolve-Path 'docs/verification/material3-expressive-evidence/E-replay.cjs').Path
$electron = (Resolve-Path 'desktop/node_modules/electron/dist/electron.exe').Path
Push-Location frontend
node node_modules/vite/bin/vite.js build --outDir "$env:VXS_E_STATIC" --emptyOutDir
$build = $LASTEXITCODE
Pop-Location
if ($build -ne 0) { throw "Vite: $build" }
$p = Start-Process -FilePath $electron -ArgumentList ('"' + $replay + '"') -WindowStyle Hidden -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "Replay: $($p.ExitCode); see E-results.json" }
node --test desktop/test/tab-drag.test.cjs desktop/test/tab-drag-ipc.test.cjs desktop/test/tabs.test.cjs desktop/test/tabs-ipc.test.cjs
Push-Location frontend
node node_modules/vitest/vitest.mjs run --no-cache src/DesktopShell.spec.ts src/desktop/tabs.spec.ts src/components/layout/ProjectTabStrip.spec.ts src/styles/material-foundations.spec.ts
Pop-Location
```

Electron использует новый профиль, перехватывает HTTP(S) внутри процесса и подменяет WebSocket; ни backend Studio, ни индексатор не запускались. Запросы двух внешних шрифтов заблокированы; используются локальные шрифты/резервы. Без данных пользователя, установленной сборки, физического touch, нативного перетаскивания между окнами и ручной проверки со скринридером. Цвета — эмуляция Chromium, а не все системные палитры Windows; Graphify пройден в EN на одном viewport. Splash и прогресс нод не проверялись: аудит исключает их из E2.
