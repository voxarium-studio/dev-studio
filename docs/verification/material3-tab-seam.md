# VS-246 · Стык вкладок проектов с боковой навигацией

**Результат:** на странице Producer начало полосы и её декоративного левого плеча совпадает с границей постоянной колонки навигации. В компактном режиме постоянной колонки нет. Воспроизведение в Windows / Electron 45.1.0 / Chromium 156.0.8078.49: **35/35 проверок** итоговой сборки, без ошибок renderer или незамапленных запросов в replay.

## Исходный дефект

Полоса начиналась после логотипа на **x=48 CSS px**, не учитывая фактически занятые навигацией **192 px** в режиме labels. Первая кнопка была на x=56, активное плечо шириной 8 px — на x=48: заливка заходила на 144 px в колонку навигации. Общий верхний бордер `body.desktop-project` заполнял ещё 8 CSS px под нативной границей цветом поверхности страницы, в том числе **над rail**, создавая тёмную полосу. При zoom 125% добавлялось несовпадение: CSS-низ шапки находился на y=55 DIP, а нативный WebContentsView начинался на y=44 DIP.

В исправленной сборке геометрия `.vxs-main` измерена внутри реального project renderer и передана оболочке по идентификатору активной вкладки. Постоянная ширина rail отличается от ширины открытого overlay; оболочка не получает проектные данные. На тёмном кадре цвет x=24 через нативную границу (y=43/44) был `#2c374e → #131313`; стал `#2c374e → #2b364e` (тот же градиент с округлением). Над страницей при x=250 после исправления остаётся `#131313 → #131313`.

| Режим / CSS-ширина | x границы страницы | x начала полосы / плеча: до → после | x кнопки: до → после |
| --- | ---: | ---: | ---: |
| Labels, 1600, тёмная / светлая | 192 | 48 → 192 | 56 → 200 |
| Icons, 1600, тёмная | 48 | 48 → 48 | 56 → 56 |
| Auto, 1600, светлая; свёрнут / наложен | 48 | 48 → 48 | 56 → 56 |
| Labels, 600, 100% и 125% | 192 | 48 → 192 | 56 → 200 |
| Labels, 599, 100% и 125% | 0 | 48 → 0 | 56 → 8 |
| Labels, 720, 125% (900 DIP) | 192 | 48 → 192 | 56 → 200 |

X измерен для layout-колонки `.vxs-main` и видимой области `.project-tab-strip__tabs` в CSS px; оба renderer в каждом сценарии имеют одинаковый zoom. При 125% граница labels находится на **240 DIP**; низ шапки и верх нативного вида совпадают на **44 DIP** (до — 55/44). При 599 начальная точка страницы и полосы — x=0; штатный внутренний отступ поверхности и кнопки — 8 px, не зарезервированная колонка. 599/600 прошли при фактической ширине обоих renderer; CDP-эмуляция не понадобилась.

## Кадры и взаимодействия

| Сценарий | Доказательство |
| --- | --- |
| Producer + labels, тёмная тема; полный кадр | [Исходный кадр](material3-tab-seam-evidence/electron-45/before-original-labels-dark-wide.png), [контроль «до»](material3-tab-seam-evidence/electron-45/before-labels-dark-wide.png), [после](material3-tab-seam-evidence/electron-45/after-labels-dark-wide.png) |
| Светлая тема и icons | Labels: [до](material3-tab-seam-evidence/electron-45/before-labels-light-wide.png) / [после](material3-tab-seam-evidence/electron-45/after-labels-light-wide.png); icons: [до](material3-tab-seam-evidence/electron-45/before-icons-dark-wide.png) / [после](material3-tab-seam-evidence/electron-45/after-icons-dark-wide.png) |
| Auto overlay | [Свёрнуто](material3-tab-seam-evidence/electron-45/after-auto-light-wide.png) → [раскрыто](material3-tab-seam-evidence/electron-45/after-auto-light-hover.png): панель 48 → 192 px, x страницы и полосы остаётся 48 px |
| 600/599 и компактный drawer | [600](material3-tab-seam-evidence/electron-45/after-labels-dark-600.png), [599](material3-tab-seam-evidence/electron-45/after-labels-dark-599.png), [открытый drawer](material3-tab-seam-evidence/electron-45/after-labels-dark-599-drawer.png); положение страницы не меняется |
| 125%, системные оконные контролы | [720 до](material3-tab-seam-evidence/electron-45/before-labels-dark-zoom125.png) / [после](material3-tab-seam-evidence/electron-45/after-labels-dark-zoom125.png), [600](material3-tab-seam-evidence/electron-45/after-labels-dark-600-zoom125.png), [599](material3-tab-seam-evidence/electron-45/after-labels-dark-599-zoom125.png) |
| Меню проектов | [Открыто](material3-tab-seam-evidence/electron-45/after-shell-picker.png): нулевая высота нативного вида; Escape возвратил ту же страницу и тот же renderer |
| Восемь вкладок, клавиатура и detach | [End: прокрутка и видимый фокус](material3-tab-seam-evidence/electron-45/after-many-keyboard-end.png); Home вернул первую вкладку и `scrollLeft=0`. Клик активировал вторую, drag переупорядочил вкладки, Shift+F10 → Enter [отделил Producer](material3-tab-seam-evidence/electron-45/after-detached-producer.png) с тем же WebContentsView и документом |

Minimize, maximize/restore и close прошли через настоящий IPC окна; кнопка свернуть в трей проверена с заглушкой действия `hide()`. CDP отправляет браузерный ввод, а проверка reorder передаёт терминальное событие в настоящий координатор drag через тестовый адаптер. Физический Win32 mouse hook, реальный системный трей, другие ОС и установленный Studio в этот прогон не входят.

## Как воспроизвести

[Проба](material3-tab-seam-evidence/electron-45/replay.cjs) использует production `createDesktopController`, native BrowserWindow, WebContentsView, preload и обработчики IPC. Старт приложения/бэкенда отключён: встроенный перехват `protocol.handle` и локальная заглушка WebSocket обслуживают синтетический Producer и восемь проектов. Запросы не доходят до живого порта, сетевого сервера или установленной Studio. Кадры собраны из двух реальных renderer Chromium одного окна, пиксель в пиксель по native bounds (offset 44 DIP), без вспомогательной HTML-страницы.

Исходный рабочий снимок сделан до изменений поверх `53072eb`. Контролируемое «до» использует этот же снимок с теми же `base.css` и `tokens.css`, что и «после», исключая параллельные изменения цветов и типографики. SHA-256 исходников, размеры, границы слоёв, RGB и результаты ввода находятся в [JSON «до»](material3-tab-seam-evidence/electron-45/before-measurements.json) и [JSON «после»](material3-tab-seam-evidence/electron-45/after-measurements.json).

Из корня проекта с установленными локальными зависимостями:

~~~powershell
$qa = Join-Path (Get-Location).Path '.voxarium_studio\temp\TASK-246\electron-seam'
New-Item -ItemType Directory -Force -Path $qa | Out-Null
$env:TEMP = $qa; $env:TMP = $qa
$env:VXS_SEAM_STATIC = Join-Path $qa 'static-after'
$env:VXS_SEAM_OUT = Join-Path $qa 'replay-after'
$env:VXS_SEAM_MODE = 'after'
$probe = (Resolve-Path 'docs/verification/material3-tab-seam-evidence/electron-45/replay.cjs').Path
$electron = (Resolve-Path 'desktop/node_modules/electron/dist/electron.exe').Path
Push-Location frontend
node node_modules/vite/bin/vite.js build --outDir "$env:VXS_SEAM_STATIC" --emptyOutDir
$build = $LASTEXITCODE
Pop-Location
if ($build -ne 0) { throw "Vite: $build" }
$p = Start-Process -FilePath $electron -ArgumentList ('"' + $probe + '"') -WindowStyle Hidden -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "Replay: $($p.ExitCode); см. measurements.json" }
~~~

Для сравнения с сохранённым исходным деревом соберите его в отдельный `outDir`, задайте этот каталог через `VXS_SEAM_STATIC`, корень исходного дерева через `VXS_SEAM_SOURCE`, новый `VXS_SEAM_OUT` и `VXS_SEAM_MODE=before`. В этом режиме probe записывает исходную геометрию без утверждений об исправленном стыке. Профильные проверки задачи: **90 frontend** и **246 desktop** тестов прошли; сборка Vite записана только в каталог задачи.
