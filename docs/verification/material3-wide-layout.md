# VS-250 · Large / Extra Large и боковая навигация Studio

## Что изменилось

Класс определяется **шириной viewport в CSS px**, а не разрешением монитора, шириной панели или DPR. До 1200 px общая поверхность сохраняет отступ 8 px, в **Large (1200–1599)** — 16 px, в **Extra Large (от 1600)** — 24 px. Ограничение ширины выбирает содержимое, а не оболочка: холсты, графы, доски и рабочие панели используют свою колонку полностью; описания и чаты сохраняют меру строки, а формы не разрастаются вместе со списком. Вторая панель появляется там, где есть данные для сравнения, и только если обе панели помещаются.

Следовали [Material 3: Large & Extra Large](https://m3.material.io/foundations/layout/breakpoints/large-extra-large), [Navigation rail](https://m3.material.io/components/navigation-rail/guidelines) и [порогам классов окна](https://developer.android.com/reference/androidx/window/core/layout/WindowSizeClass). Адаптация Studio сохраняет компактный drawer для большого числа разделов, явный переключатель и прежние сохраняемые режимы `labels` / `icons` (`auto` читается как `labels`). Кнопка с именем следующего действия, `aria-expanded` и `aria-controls` стоит **над** поиском вне прокрутки. Поиск сохраняет своё место и сочетание клавиш, если подключён хотя бы один провайдер.

§5.3: меняется внутренняя раскладка project renderer, а не жизненный цикл вкладок или их проектная привязка. Начало полосы вкладок измеряется от левой кромки страницы, **не** от нового внутреннего отступа. §7: сохранены общая рабочая поверхность, существующие токены темы и назначение фоновых ролей; изменён порядок органов навигации (теперь переключатель → поиск).

Порядок кнопок, ширина свёрнутого рейла и границы широких окон закреплены в [§7 спецификации](../voxarium-studio-dev-spec.md). Контракт §5.3 не изменился.

## Матрица маршрутов

Перечень сверен с `frontend/src/router/index.ts` и манифестами встроенных плагинов с `frontend.pages`. Строки без кадра фиксируют проверку собственного ограничения в исходнике; состояние пустой страницы не выдаётся за проверку реальных данных.

| Маршрут | Использование ширины и оставленные ограничения |
| --- | --- |
| `/` | Перенаправление в Explorer. В desktop пустое окно с выбором проекта принадлежит shell (§5.3), не этой сетке. |
| `/explorer` | Дерево, таблица файлов и предпросмотр: рабочие панели растут в доступном месте; размеры боковой панели и компактное переключение не менялись. |
| `/pipelines` | Каталог шире, число карточек в строке зависит от их количества и доступного места. Форма добавления остаётся ограниченной. |
| `/pipelines/:id` | Редактор, включая панели нод, настроек и логи: размеры вспомогательных панелей ограничены, остаток получает холст; узкий режим остаётся зависимым от его контейнера. |
| `/producer` | Существующие реальные панели плана/чата и живых задач. Закреплённая колонка ограничена 360–580 px, вторая использует остаток; длинные блоки сообщений не растягиваются. Узкий режим сохраняет переключатель «чат / задачи». |
| `/tasks` | Полноширинная рабочая доска; колонки и карточки сохраняют ограничения и свою прокрутку. `?assign=` и детали задачи не создают дополнительную колонку. |
| `/teams` | Оргсхема занимает остаток между рабочими панелями; формы состава и назначения ограничены собственной шириной, компактные переключатели сохраняются. |
| `/statistics` | Парные метрики (токены / стоимость) и графики используют свободное место; при недостатке ширины колонки складываются. |
| `/documents[?path=…]` | Дерево и оглавление остаются вспомогательными панелями. Абзацы редактора ограничены 75ch на широком экране, таблицы, код и медиа могут пользоваться более широкой колонкой; ведущая кромка не меняется при вставке блока. |
| `/documents/graph` | Полноширинный граф; панель настроек графа имеет собственные пределы. |
| `/chats` | Список и переписка; длинные текстовые блоки ограничены, код и таблицы не ограничены мерой абзаца. На узком экране сохраняется переход между списком и открытым чатом. |
| `/automations` | В Large каталог расширяется. В Extra Large правила и уведомления показаны рядом с журналом c записями; если записей нет или панели не помещаются, порядок остаётся вертикальным. Диалог редактирования не растянут. |
| `/vcs` | Статус и diff используют более широкий контейнер; выбор системы и комментарий к коммиту ограничены. |
| `/memory` | Список даёт больше места идентификаторам и действиям; описания и форма создания ограничены, исходник записи может использовать ширину списка. |
| `/skills` | Шире каталог и редактор SKILL.md; описания и форма создания ограничены. |
| `/mcp` | Список серверов, маршрутизация и редактор исходного JSON используют более широкую колонку; форма подключения ограничена. |
| `/plugins` | Реестр встроенных и установленных плагинов: сетка карточек подстраивается под число записей и ширину; композиция карточки зависит от ширины самой карточки. |
| `/project-settings` | Ограниченная форма и существующее оглавление секций; не дублируются настройки приложения. |
| `/settings` | Существующая форма ограниченной ширины с оглавлением; дополнительная пустая колонка не добавлена. |
| `/remote-ai` | Каталог регистраций и ресурсов получает больше места; формы и текст переписки ограничены. |
| `/plugins/graphify/settings` | При наличии данных об индексе и настроек — сопоставимые панели в Extra Large. Одна колонка при узком окне, загрузке или отсутствии данных. |
| `/plugins/hunyuan3d/settings` | Настройки и диагностика окружения сохраняют общую форму ограниченной ширины; широкая поверхность не растягивает её поля и подсказки. |
| `/plugins/unreal/settings` | Путь, параметры соединения и диагностика остаются в читаемой форме, без искусственной пустой колонки. |
| Другие зарегистрированные страницы плагинов / отсутствующий модуль | Монтируются на ту же поверхность; размеры содержимого контролирует плагин, сообщение об отсутствующем модуле ограничено. Previewers и рендереры узлов не создают маршруты — они используют рабочую область Explorer / Pipeline Editor. |
| Неизвестный маршрут | Компактное сообщение и возврат к Studio; не растягивается в каталог. |

## Проверка

Визуальные прогоны используют production-сборку frontend и синтетические данные; приложение с диска не устанавливалось, живой backend не использовался.

| Проверка | Наблюдение |
| --- | --- |
| Automations, переход в Large | [1199](material3-wide-layout-evidence/automations-1199.png) → [1200](material3-wide-layout-evidence/automations-1200.png): отступ 8 → 16 px; каталог 768 → 956 px, журнал остаётся внизу. |
| Automations, переход в Extra Large | [1599](material3-wide-layout-evidence/automations-1599.png) → [1600](material3-wide-layout-evidence/automations-1600.png): отступ 16 → 24 px, журнал переносится вправо (746 + 533 CSS px). На [1920](material3-wide-layout-evidence/automations-1920.png) обе панели растут; [без записей](material3-wide-layout-evidence/automations-no-history-1920.png) второй колонки нет. |
| Характерные рабочие страницы | [Producer 1920](material3-wide-layout-evidence/producer-1920.png) / [переключатель задач 390](material3-wide-layout-evidence/producer-tasks-390.png), [список Pipelines](material3-wide-layout-evidence/pipeline-catalog-1920.png), [холст 1920](material3-wide-layout-evidence/pipeline-editor-1920.png) / [390](material3-wide-layout-evidence/pipeline-editor-390.png), [Documents с таблицей](material3-wide-layout-evidence/document-with-table-1920.png): табличная область ≈1023 CSS px, абзац ≈736 CSS px. |
| Реестр и встроенные страницы плагинов | [Карточки плагинов](material3-wide-layout-evidence/plugin-catalog-1920.png), [Graphify 1920](material3-wide-layout-evidence/graphify-1920.png), [Unreal 390](material3-wide-layout-evidence/unreal-390.png), [Hunyuan3D 1920](material3-wide-layout-evidence/hunyuan3d-1920.png). Загружались настоящие JS-модули; API подменён. |
| Рейл при прокрутке | Список прокручен на 675 CSS px, y переключателя остаётся 52. Мышью закрыли и вновь открыли рейл; Enter и Space оставляют фокус на той же кнопке и меняют имя, `aria-expanded` и подписи. [Свёрнут с видимым фокусом](material3-wide-layout-evidence/rail-keyboard-icons.png) / [развёрнут](material3-wide-layout-evidence/rail-keyboard-labels.png) / [светлый, RU](material3-wide-layout-evidence/rail-keyboard-icons-ru-light.png): цель 48×48 CSS px, поиск минимум 56×48, измеренные пункты не меньше 48×48; выбранный пункт отмечен и имеет `aria-current="page"`. Tab → [поиск](material3-wide-layout-evidence/rail-search-keyboard.png), Enter открыл, Escape закрыл. Перезагрузка сохраняет режим, записанный в фикстуру API. |
| Компактная навигация | [390 CSS px: открытый drawer](material3-wide-layout-evidence/compact-drawer-390.png). Открытие мышью и Enter, Escape возвращает фокус на кнопку Navigation. |
| Нативный Electron, стык вкладок и реальный zoom | 14/14. При 100% начало вкладок и страницы — x=192 в labels, x=80 в [icons](material3-wide-layout-evidence/desktop-icons-after-click.png). При 125% на 749/750 DIP — соответственно 599/600 CSS px: x=0 с drawer и x=192 с постоянным рейлом. При 1500/2000 DIP — 1200/1600 CSS px и 16/24 px отступа; [кадр 1600 CSS px при 125%](material3-wide-layout-evidence/desktop-labels-1600-zoom125.png). Нативный вид во всех замерах начинается на 44 DIP, renderer не пересоздавался. |

**Автоматизация:** 5968/5968 frontend-тестов, `npm --prefix frontend run typecheck` и отдельная Vite-сборка прошли. Chrome: 8 сценариев основной проверки в EN/dark и повтор в RU/light, плюс 3 сценария редакторов и плагинов, без ошибок JS и запросов вне фикстуры. [Замеры Chromium](material3-wide-layout-evidence/chromium-observations.json), [дополнительные маршруты](material3-wide-layout-evidence/routes-observations.json) и [нативные замеры Electron](material3-wide-layout-evidence/desktop-measurements.json). Проверены раскладка и ввод; живой запуск pipeline, автоматизаций и AI не входил в прогон.

### Повторить без запущенного Studio

Из корня репозитория. Нужны имеющиеся зависимости frontend, локальный Chrome (или `CHROME_BIN`) и тестовый Electron из `desktop/node_modules`. [Сценарии и фикстуры](material3-wide-layout-evidence/replay.zip) распаковываются только в temp:

```powershell
$t = Join-Path (Get-Location).Path '.voxarium_studio\temp\TASK-250'
Expand-Archive docs/verification/material3-wide-layout-evidence/replay.zip -DestinationPath $t -Force
$env:TEMP = $t; $env:TMP = $t; $env:NODE_COMPILE_CACHE = "$t\node-compile-cache"
Push-Location frontend
node node_modules/vite/bin/vite.js build --outDir "$t\replay-build" --emptyOutDir
Pop-Location
node "$t\wide-harness\capture.mjs" "$t\replay-build" "$t\replay-chrome"
node "$t\route-probe\capture.mjs" "$t\replay-build" "$t\replay-routes"
$env:VXS_SEAM_STATIC = "$t\replay-build"; $env:VXS_SEAM_OUT = "$t\replay-electron"
$electron = (Resolve-Path 'desktop/node_modules/electron/dist/electron.exe').Path
(Start-Process -FilePath $electron -ArgumentList ('"' + $t + '\native-seam.cjs"') -WindowStyle Hidden -Wait -PassThru).ExitCode
```

Chromium использует свой loopback-ответчик в отдельном профиле; его пробы 125% эмулируют эффективную ширину и DPR. Нативная проверка использует `WebContentsView`, реальные IPC и `setZoomFactor(1.25)`, но перехватывает сеть внутри процесса, не запускает backend и не использует профиль установленной Studio.
