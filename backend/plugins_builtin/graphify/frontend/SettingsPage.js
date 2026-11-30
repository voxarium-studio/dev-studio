/**
 * Graphify — the code graph the Studio keeps for the project, and when it is rebuilt.
 *
 * Plain ES module loaded at runtime: `vue`, the API client, `action`, `onEvent` and the
 * Studio's own `ModelSelector` come through the factory, and it is one file because the host appends `?token=` to this URL
 * (a relative import from here would resolve without it). Controls use the public
 * Material 3 CSS classes (§7).
 *
 * Everything on the page comes from the plugin's own backend through two actions —
 * `status` for the picture, `index` / `cancel` to change it — and the `plugin.event`
 * stream keeps the picture current while an extract runs.
 */

const PLUGIN_ID = 'graphify'

/**
 * The page's own words (§6.4), English first. A plugin cannot add keys to the Studio's locale
 * files, so they live here and `i18n.translator` follows the Studio's language. What the
 * backend says — reasons, log lines, hints, paths, commands — is shown as written.
 */
const MESSAGES = {
  en: {
    intro:
      'A knowledge graph of the code and the documents: the code from the local AST with no model or key, ' +
      'the documents read through the agent CLI you choose — Claude Code, Codex or Qwen Code. Search it from the rail ' +
      '(Ctrl+K); agents are told to ' +
      'query it before grepping — the wording is under Settings → Agent prompts → Code graph.',
    loading: 'Loading…',
    fields: {
      executable: {
        label: 'Executable',
        hint: 'The graphify command — a name on PATH or an absolute path',
      },
      path: {
        label: 'Scan path',
        hint: 'What to index, relative to the agent launch root',
      },
      indexOnOpen: {
        label: 'Index when the project opens',
        hint: 'Runs once per opening, in the background, after the Studio is up',
      },
      indexOnTaskDone: {
        label: 'Re-index when a task finishes',
        hint: 'Each move to Done rebuilds the graph, incrementally, so the next task sees the change',
      },
      documents: {
        label: 'Index the documents too',
        hint:
          'After the code, a second pass reads the Documents section (.voxarium_studio/docs) through the agent CLI chosen ' +
          'below (Claude Code, Codex or Qwen Code) on your own subscription into a graph of its own, merged with the code’s for agents and ' +
          'search. Pictures, PDFs, YAML and HTML are left out. Only changed documents are read; the rest come from the cache.',
      },
      documentsModel: {
        label: 'Documents backend and model',
        backend: 'Documents backend',
        model: 'Documents model ID',
        hint:
          'The agent CLI that reads them and its model. Claude Code defaults to haiku; Codex and Qwen Code use the model ' +
          'their CLI is configured with. Something else… takes any model id',
      },
      documentsLanguage: {
        label: 'Labels language',
        hint: 'Use the document’s language or translate labels into English and keep the originals in parentheses.',
        source: 'Document language',
        english: 'English',
      },
    },
    index: {
      title: 'Index',
      notOnPath: '{executable} is not on PATH',
      install: 'Install it with {command}, or set the executable below.',
      launchRoot: 'Launch root',
      launchRootWhere: 'Settings → AI agents → Launch root',
      code: 'Code',
      codeHow: 'Local AST — no model, no key',
      documents: 'Documents',
      documentsWhat: 'The Documents section — {dir} — into a graph of its own, then merged with the code’s',
      documentsReadSource: 'Read through {backend} at {cli}, model {model}; labels in each document’s own language — {rule}',
      documentsReadEnglish: 'Read through {backend} at {cli}, model {model}; labels in English — {rule}',
      defaultModel: 'the CLI’s default model',
      ruleMemory: 'the rule is {memory}',
      ruleEndpoint: 'the rule is sent with every request through the Studio’s local endpoint',
      extraNeeded: 'graphify needs its openai extra: {command}',
      cliMissing: '{command} is not on PATH — {hint}. Documents are skipped until it is.',
      documentsOff: 'Not indexed — switch it on below.',
      graph: 'Graph',
      merged: 'Code and documents merged — what agents and the search field read',
      nodes: { one: '{count} node', other: '{count} nodes' },
      edges: { one: '{count} edge', other: '{count} edges' },
      communities: { one: '{count} community', other: '{count} communities' },
      // The node kinds the plugin's backend counts (`_node_kind`); anything else is `kindOther`.
      kinds: {
        class: { one: '{count} class', other: '{count} classes' },
        function: { one: '{count} function', other: '{count} functions' },
        symbol: { one: '{count} symbol', other: '{count} symbols' },
        note: { one: '{count} note', other: '{count} notes' },
        document: { one: '{count} document', other: '{count} documents' },
        paper: { one: '{count} paper', other: '{count} papers' },
        concept: { one: '{count} concept', other: '{count} concepts' },
      },
      kindOther: { one: '{count} {kind}', other: '{count} {kind}s' },
      written: 'Written {time}',
      writtenAtCommit: 'Written {time} · commit {commit}',
      notBuilt: 'Not built yet.',
      lastRun: 'Last run',
      running: 'Running since {time} — {reason}',
      failed: 'Failed {time}',
      finished: 'Finished {time} — {reason}',
      neverRan: 'Has not run yet in this session.',
      queued: 'One more run queued: {reason}',
      documentsRead: 'Documents: read and merged into the graph.',
      documentsSkipped: 'Documents: skipped — {reason}.',
      documentsDisabled: 'Documents: off.',
      buttonsHint:
        'Index now re-reads only what changed; Rebuild all re-reads every file — for a graph gone stale under a refactor.',
      indexNow: 'Index now',
      indexing: 'Indexing…',
      indexingPercent: 'Indexing… {percent}%',
      progressUnknown: 'Progress is unknown.',
      cancel: 'Cancel',
      rebuildAll: 'Rebuild all',
      refresh: 'Refresh',
      reset: 'Reset',
    },
    reset: {
      title: 'Reset the whole index?',
      body:
        'This removes {dir} entirely — the code graph, the documents graph, the merged graph, the manifests and ' +
        'every cache — and indexes everything again from scratch. Every document is read through the chosen agent CLI ' +
        'again, which costs time and your subscription’s quota. Index now and Rebuild all keep the caches; use those unless ' +
        'the graph is wrong in a way they do not fix.',
      bodyRunning:
        'This removes {dir} entirely — the code graph, the documents graph, the merged graph, the manifests and ' +
        'every cache — and indexes everything again from scratch. Every document is read through the chosen agent CLI ' +
        'again, which costs time and your subscription’s quota. The indexing running now is stopped first. Index now and ' +
        'Rebuild all keep the caches; use those unless the graph is wrong in a way they do not fix.',
      confirm: 'Yes, remove it all and start over',
      cancel: 'Cancel',
    },
    settings: {
      title: 'Settings',
      save: 'Save',
      saving: 'Saving…',
      savedAt: 'Saved at {time}',
    },
  },
  ru: {
    intro:
      'Граф знаний по коду и документам: код разбирается локально по AST — без модели и ключа, документы ' +
      'читаются через выбранный агентский CLI — Claude Code, Codex или Qwen Code. Искать по графу можно из боковой ' +
      'панели (Ctrl+K); агентам предписано ' +
      'обращаться к нему, прежде чем искать через grep, — формулировка в разделе Настройки → Промпты агентов → Граф кода.',
    loading: 'Загрузка…',
    fields: {
      executable: {
        label: 'Исполняемый файл',
        hint: 'Команда graphify — имя в PATH или абсолютный путь',
      },
      path: {
        label: 'Путь сканирования',
        hint: 'Что индексировать, относительно корня запуска агентов',
      },
      indexOnOpen: {
        label: 'Индексировать при открытии проекта',
        hint: 'Один раз при каждом открытии, в фоне, когда Studio уже запущена',
      },
      indexOnTaskDone: {
        label: 'Переиндексировать при завершении задачи',
        hint: 'Каждый переход в «Готово» инкрементально перестраивает граф, чтобы следующая задача видела изменения',
      },
      documents: {
        label: 'Индексировать и документы',
        hint:
          'После кода второй проход читает раздел «Документы» (.voxarium_studio/docs) через агентский CLI, выбранный ниже ' +
          '(Claude Code, Codex или Qwen Code), по вашей собственной подписке и строит из него отдельный граф, который объединяется с графом кода ' +
          'для агентов и поиска. Картинки, PDF, YAML и HTML пропускаются. Читаются только изменённые документы, ' +
          'остальные берутся из кэша.',
      },
      documentsModel: {
        label: 'Бэкенд и модель для документов',
        backend: 'Бэкенд для документов',
        model: 'Идентификатор модели для документов',
        hint:
          'Агентский CLI, который их читает, и его модель. У Claude Code по умолчанию haiku; Codex и Qwen Code берут модель ' +
          'из настроек своего CLI. «Другая…» принимает любой идентификатор',
      },
      documentsLanguage: {
        label: 'Язык меток',
        hint: 'Использовать язык документа или перевести метки на английский, сохранив оригиналы в скобках.',
        source: 'Язык документа',
        english: 'Английский',
      },
    },
    index: {
      title: 'Индекс',
      notOnPath: '{executable} не найден в PATH',
      install: 'Установите его командой {command} или укажите исполняемый файл ниже.',
      launchRoot: 'Корень запуска',
      launchRootWhere: 'Настройки → ИИ-агенты → Корень запуска',
      code: 'Код',
      codeHow: 'Локальный AST — без модели и ключа',
      documents: 'Документы',
      documentsWhat: 'Раздел «Документы» — {dir} — индексируется в отдельный граф, который затем объединяется с графом кода',
      documentsReadSource: 'Читаются через {backend} ({cli}), модель {model}; метки на языке самого документа — {rule}',
      documentsReadEnglish: 'Читаются через {backend} ({cli}), модель {model}; метки на английском — {rule}',
      defaultModel: 'по умолчанию из настроек CLI',
      ruleMemory: 'правило записано в {memory}',
      ruleEndpoint: 'правило передаётся с каждым запросом через локальный эндпоинт Studio',
      extraNeeded: 'graphify нужен дополнительный пакет openai: {command}',
      cliMissing: '{command} не найден в PATH — {hint}. Пока его нет, документы пропускаются.',
      documentsOff: 'Не индексируются — включите ниже.',
      graph: 'Граф',
      merged: 'Код и документы объединены — этот граф читают агенты и поиск',
      nodes: { one: '{count} узел', few: '{count} узла', many: '{count} узлов', other: '{count} узла' },
      edges: { one: '{count} связь', few: '{count} связи', many: '{count} связей', other: '{count} связи' },
      communities: {
        one: '{count} сообщество',
        few: '{count} сообщества',
        many: '{count} сообществ',
        other: '{count} сообщества',
      },
      kinds: {
        class: { one: '{count} класс', few: '{count} класса', many: '{count} классов', other: '{count} класса' },
        function: { one: '{count} функция', few: '{count} функции', many: '{count} функций', other: '{count} функции' },
        symbol: { one: '{count} символ', few: '{count} символа', many: '{count} символов', other: '{count} символа' },
        note: { one: '{count} заметка', few: '{count} заметки', many: '{count} заметок', other: '{count} заметки' },
        document: {
          one: '{count} документ',
          few: '{count} документа',
          many: '{count} документов',
          other: '{count} документа',
        },
        paper: { one: '{count} статья', few: '{count} статьи', many: '{count} статей', other: '{count} статьи' },
        concept: { one: '{count} понятие', few: '{count} понятия', many: '{count} понятий', other: '{count} понятия' },
      },
      kindOther: { other: '{kind}: {count}' },
      written: 'Записан {time}',
      writtenAtCommit: 'Записан {time} · коммит {commit}',
      notBuilt: 'Ещё не построен.',
      lastRun: 'Последний запуск',
      running: 'Выполняется с {time} — {reason}',
      failed: 'Завершился с ошибкой {time}',
      finished: 'Завершился {time} — {reason}',
      neverRan: 'В этой сессии запусков ещё не было.',
      queued: 'В очереди ещё один запуск: {reason}',
      documentsRead: 'Документы: прочитаны и объединены с графом.',
      documentsSkipped: 'Документы: пропущены — {reason}.',
      documentsDisabled: 'Документы: выключены.',
      buttonsHint:
        '«Индексировать» перечитывает только изменённое; «Перестроить всё» перечитывает все файлы — на случай, когда граф устарел после рефакторинга.',
      indexNow: 'Индексировать',
      indexing: 'Индексация…',
      indexingPercent: 'Индексация… {percent}%',
      progressUnknown: 'Степень готовности неизвестна.',
      cancel: 'Отменить',
      rebuildAll: 'Перестроить всё',
      refresh: 'Обновить',
      reset: 'Сбросить',
    },
    reset: {
      title: 'Сбросить весь индекс?',
      body:
        'Это полностью удалит {dir} — граф кода, граф документов, объединённый граф, манифесты и все кэши — и ' +
        'проиндексирует всё с нуля. Каждый документ снова будет прочитан через выбранный агентский CLI — это займёт время и ' +
        'израсходует квоту вашей подписки. «Индексировать» и «Перестроить всё» сохраняют кэши — пользуйтесь ими, ' +
        'если только граф не испорчен так, что они этого не исправят.',
      bodyRunning:
        'Это полностью удалит {dir} — граф кода, граф документов, объединённый граф, манифесты и все кэши — и ' +
        'проиндексирует всё с нуля. Каждый документ снова будет прочитан через выбранный агентский CLI — это займёт время и ' +
        'израсходует квоту вашей подписки. Идущая сейчас индексация сначала будет остановлена. «Индексировать» и ' +
        '«Перестроить всё» сохраняют кэши — пользуйтесь ими, если только граф не испорчен так, что они этого не исправят.',
      confirm: 'Да, удалить всё и начать заново',
      cancel: 'Отмена',
    },
    settings: {
      title: 'Настройки',
      save: 'Сохранить',
      saving: 'Сохранение…',
      savedAt: 'Сохранено в {time}',
    },
  },
}

// `label` and `hint` are message keys, resolved while rendering so they follow the language.
const FIELDS = [
  {
    key: 'executable',
    label: 'fields.executable.label',
    hint: 'fields.executable.hint',
    placeholder: 'graphify',
  },
  {
    key: 'path',
    label: 'fields.path.label',
    hint: 'fields.path.hint',
    placeholder: '.',
  },
]

const TOGGLES = [
  {
    key: 'index_on_open',
    label: 'fields.indexOnOpen.label',
    hint: 'fields.indexOnOpen.hint',
  },
  {
    key: 'index_on_task_done',
    label: 'fields.indexOnTaskDone.label',
    hint: 'fields.indexOnTaskDone.hint',
  },
  {
    key: 'documents',
    label: 'fields.documents.label',
    hint: 'fields.documents.hint',
  },
]

/**
 * The agent CLIs the documents pass can read through: Claude Code by graphify's own `claude-cli`
 * backend, Codex and Qwen Code by `--backend openai` against the local OpenAI-compatible endpoint
 * the Studio runs for the length of the pass. An empty `documents_backend` means Claude Code, so
 * a config saved before the choice existed keeps its `documents_model` as a Claude model.
 */
const DOCUMENT_BACKENDS = ['claude_code', 'codex', 'qwen']
const BACKEND_LABELS = { claude_code: 'Claude Code', codex: 'Codex', qwen: 'Qwen Code' }

const LANGUAGES = [
  { value: 'source', label: 'fields.documentsLanguage.source' },
  { value: 'english', label: 'fields.documentsLanguage.english' },
]

export default function ({ vue, api, action, onEvent, settings, i18n, components }) {
  const { defineComponent, h, computed, nextTick, onMounted, onBeforeUnmount, ref } = vue
  const t = i18n.translator(MESSAGES)

  return defineComponent({
    name: 'GraphifySettingsPage',
    setup() {
      const values = ref({
        executable: '',
        path: '',
        index_on_open: true,
        index_on_task_done: true,
        documents: true,
        documents_backend: '',
        documents_model: '',
        documents_language: 'source',
      })
      const status = ref(null)
      /** `api.memberOptions()` — the picker's model list; null until it arrives, or if it fails. */
      const modelOptions = ref(null)
      const loading = ref(true)
      const settingsReady = ref(false)
      const saving = ref(false)
      /** When the last save landed — formatted while rendering, in the language on screen. */
      const savedAt = ref(null)
      const error = ref(null)
      const statusError = ref(null)
      const busy = ref(false)
      const refreshing = ref(false)
      const retryStatusButton = ref(null)
      const refreshButton = ref(null)
      /** The reset's warning is showing; the second click is the one that resets. */
      const confirmingReset = ref(false)
      const resetButton = ref(null)
      const resetCancel = ref(null)

      async function openReset() {
        confirmingReset.value = true
        await nextTick()
        resetCancel.value?.focus()
      }

      async function closeReset() {
        confirmingReset.value = false
        await nextTick()
        resetButton.value?.focus()
      }

      async function confirmReset() {
        confirmingReset.value = false
        const pending = invoke('reset')
        await nextTick()
        // The trigger is still focusable while the request is in flight.
        resetButton.value?.focus({ preventScroll: true })
        await pending
      }

      async function refresh(restoreRetryFocus = false) {
        if (refreshing.value) return
        refreshing.value = true
        statusError.value = null
        try {
          // Don't expose defaults as saved settings if the first read fails.
          // A status-only retry after a successful settings read keeps the loaded values.
          if (!settingsReady.value) {
            const stored = await settings.get()
            values.value = { ...values.value, ...stored }
            settingsReady.value = true
          }
          const snapshot = await action('status')
          const retry = retryStatusButton.value
          const moveFocus = restoreRetryFocus && retry && retry.ownerDocument.activeElement === retry
          status.value = snapshot
          return { moveFocus }
        } catch (cause) {
          statusError.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          refreshing.value = false
        }
      }

      async function refreshFromButton() {
        const previousError = error.value
        const result = await refresh(true)
        if (result && error.value === previousError) error.value = null
        // On success the Index card replaces the initial retry button.
        if (result?.moveFocus) {
          await nextTick()
          refreshButton.value?.focus({ preventScroll: true })
        }
      }

      let stop = null
      onMounted(async () => {
        await refresh()
        loading.value = false
        // Without the list the picker still offers the default and a typed id — not worth an error.
        api.memberOptions().then(
          (options) => (modelOptions.value = options),
          () => {},
        )
        stop = onEvent('plugin.event', (payload) => {
          if (payload && payload.plugin_id === PLUGIN_ID && payload.name === 'index') {
            if (status.value) status.value = { ...status.value, indexer: payload.data }
            // The graph on disk changed when a run finished; the counts come from a re-read.
            if (payload.data && !payload.data.running) void refresh()
          }
        })
      })
      onBeforeUnmount(() => {
        if (stop) stop()
      })

      async function save() {
        if (saving.value) return
        saving.value = true
        error.value = null
        try {
          // `settings.save` replaces the whole dict, so an empty value left out is a value
          // cleared: no backend is Claude Code, no model is the backend's default.
          const payload = {}
          for (const [key, value] of Object.entries(values.value)) {
            if (typeof value === 'boolean') payload[key] = value
            else if (String(value ?? '').trim()) payload[key] = String(value).trim()
          }
          await settings.save(payload)
          savedAt.value = new Date()
          await refresh()
        } catch (cause) {
          error.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          saving.value = false
        }
      }

      async function invoke(name, payload) {
        if (busy.value) return
        busy.value = true
        try {
          const indexer = await action(name, payload)
          if (status.value) status.value = { ...status.value, indexer }
        } catch (cause) {
          error.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          busy.value = false
        }
      }

      const indexer = computed(() => status.value?.indexer ?? null)
      const graph = computed(() => status.value?.graph ?? null)
      const installed = computed(() => Boolean(status.value?.resolved))

      const when = (seconds) => (seconds ? new Date(seconds * 1000).toLocaleString(i18n.locale.value) : '')

      // ---- pieces --------------------------------------------------------------

      const card = (title, children) =>
        h('section', { class: 'vxs-card rounded-lg p-4' }, [
          h('h2', { class: 'vxs-type-title mb-3' }, title),
          ...children,
        ])

      const supporting = (text, attrs = {}) =>
        h('div', { ...attrs, class: 'vxs-type-body text-muted' }, text)

      const badge = (label, tone = 'muted') =>
        h('span', {
          class: 'vxs-badge vxs-type-label',
          style: {
            display: 'inline-block',
            padding: '2px 8px',
            borderRadius: 'var(--vxs-radius-pill)',
            color: tone === 'error' ? 'var(--vxs-control-error)' : 'var(--vxs-text-muted)',
          },
        }, label)

      const mono = (text) =>
        h(
          'code',
          {
            style: {
              fontFamily: 'var(--vxs-font-mono)',
              color: 'var(--vxs-text-primary)',
            },
          },
          text,
        )

      const row = (label, content) =>
        h('div', { class: 'flex flex-wrap gap-x-4 gap-y-2 py-2' }, [
          h('div', { class: 'vxs-type-label min-w-0', style: { flex: '0 1 11rem' } }, label),
          h('div', { style: { minWidth: '0', flex: '1 1 15rem' } }, content),
        ])

      const button = (label, onClick, variant, attrs = {}) =>
        h(
          'button',
          {
            type: 'button',
            class: `vxs-btn min-w-0 max-w-full ${variant}`,
            ...attrs,
            onClick: attrs['aria-disabled'] ? undefined : onClick,
          },
          label,
        )

      const actionRowStyle = {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--vxs-space-3)',
        marginTop: 'var(--vxs-space-3)',
      }

      /** What the primary button says: the percent while a run is on, the verb otherwise. */
      const indexLabel = (running, progress) => {
        if (!running) return t('index.indexNow')
        return progress === undefined
          ? t('index.indexing')
          : t('index.indexingPercent', { percent: progress })
      }

      const input = (key, placeholder, attrs) =>
        h('input', {
          ...attrs,
          type: 'text',
          class: 'vxs-field',
          value: values.value[key] ?? '',
          placeholder,
          spellcheck: 'false',
          onInput: (event) => (values.value = { ...values.value, [key]: event.target.value }),
          style: { width: '100%', minWidth: '0', fontFamily: 'var(--vxs-font-mono)' },
        })

      // §7: stack the field below its help when the plugin column, not the viewport, is narrow.
      const fieldRow = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-center gap-x-4 gap-y-2 py-2'

      const field = (key, label, hint, control) => {
        const id = `graphify-setting-${key}`
        return h('div', { class: fieldRow }, [
          h('div', [
            h('label', { for: id, class: 'vxs-type-label' }, t(label)),
            supporting(t(hint), { id: `${id}-hint` }),
          ]),
          control({ id, 'aria-describedby': `${id}-hint` }),
        ])
      }

      /** The picker emits ('codex', '') on a backend switch, so a Claude model id is not carried over. */
      const chooseBackend = (backend, model) =>
        (values.value = { ...values.value, documents_backend: backend || 'claude_code', documents_model: model ?? '' })

      /** The documents backend and model, in the picker members, tasks and chats use; '' is the default. */
      const modelField = () =>
        h('div', { class: fieldRow }, [
          h('div', [
            h('div', { class: 'vxs-type-label' }, t('fields.documentsModel.label')),
            supporting(t('fields.documentsModel.hint'), { id: 'graphify-documents-model-hint' }),
          ]),
          // A Studio older than `runtime.components` (this file is served from disk, the SPA is
          // built) gets the plain id field rather than a page that fails to render.
          !components || !components.ModelSelector
            ? h('div', { style: {
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))',
                gap: 'var(--vxs-space-2)',
                minWidth: '0',
              } }, [
                h(
                  'select',
                  {
                    class: 'vxs-field',
                    'aria-label': t('fields.documentsModel.backend'),
                    'aria-describedby': 'graphify-documents-model-hint',
                    value: values.value.documents_backend || 'claude_code',
                    disabled: saving.value,
                    onChange: (event) => chooseBackend(event.target.value, ''),
                    style: { maxWidth: '100%' },
                  },
                  DOCUMENT_BACKENDS.map((id) => h('option', { value: id }, BACKEND_LABELS[id])),
                ),
                input('documents_model', (values.value.documents_backend || 'claude_code') === 'claude_code' ? 'haiku' : '', {
                  'aria-label': t('fields.documentsModel.model'),
                  'aria-describedby': 'graphify-documents-model-hint',
                }),
              ])
            : h('div', {
                role: 'group',
                'aria-label': t('fields.documentsModel.label'),
                'aria-describedby': 'graphify-documents-model-hint',
                style: { minWidth: '0' },
              }, [
                h(components.ModelSelector, {
                  backend: values.value.documents_backend || 'claude_code',
                  model: String(values.value.documents_model ?? ''),
                  options: modelOptions.value,
                  backends: DOCUMENT_BACKENDS,
                  label: t('fields.documentsModel.label'),
                  disabled: saving.value,
                  onChange: chooseBackend,
                }),
              ]),
        ])

      const toggle = (spec) =>
        h(
          'label',
          { class: 'vxs-choice flex cursor-pointer items-start gap-3 py-2' },
          [
            h('input', {
              type: 'checkbox',
              'aria-labelledby': `graphify-${spec.key}-label`,
              'aria-describedby': `graphify-${spec.key}-hint`,
              checked: values.value[spec.key] !== false,
              class: 'vxs-check mt-0.5',
              onChange: (event) => (values.value = { ...values.value, [spec.key]: event.target.checked }),
            }),
            h('div', [
              h('div', { id: `graphify-${spec.key}-label`, class: 'vxs-type-label' }, t(spec.label)),
              supporting(t(spec.hint), { id: `graphify-${spec.key}-hint` }),
            ]),
          ],
        )

      /** One kind's count, e.g. "3 classes"; a kind this page has no words for keeps its own name. */
      const kindLabel = (kind, count) =>
        Object.prototype.hasOwnProperty.call(MESSAGES.en.index.kinds, kind)
          ? t(`index.kinds.${kind}`, { count })
          : t('index.kindOther', { count, kind })

      // ---- the status card ---------------------------------------------------

      const statusFailure = () =>
        statusError.value === null
          ? null
          : h('p', { role: 'alert', style: { color: 'var(--vxs-control-error)', overflowWrap: 'anywhere' } }, statusError.value)

      const statusCard = () => {
        const s = status.value
        if (!s) {
          return card(t('index.title'), [
            refreshing.value ? supporting(t('loading'), { role: 'status' }) : null,
            statusFailure(),
            h('div', { style: actionRowStyle }, [
              button(t('index.refresh'), refreshFromButton, 'vxs-btn--outlined', {
                ref: retryStatusButton,
                'aria-disabled': refreshing.value || undefined,
                'aria-busy': refreshing.value || undefined,
              }),
            ]),
          ])
        }
        const g = graph.value
        const run = indexer.value
        const children = []
        children.push(statusFailure())

        children.push(
          row(
            'graphify',
            installed.value
              ? [mono(s.resolved)]
              : [
                  h('div', { style: { color: 'var(--vxs-control-error)' } }, t('index.notOnPath', { executable: s.executable })),
                  supporting(t('index.install', { command: s.install_hint })),
                ],
          ),
        )
        children.push(row(t('index.launchRoot'), [mono(s.launch_root), supporting(t('index.launchRootWhere'))]))
        children.push(row(t('index.code'), [mono(s.command.join(' ')), supporting(t('index.codeHow'))]))
        if (s.documents) {
          // An older backend reports Claude Code alone, under `claude` / `claude_hint`.
          const fresh = 'documents_cli' in s
          const cli = fresh ? s.documents_cli : s.claude
          const backendId = s.documents_backend || 'claude_code'
          children.push(
            row(t('index.documents'), [
              mono(s.documents_command.join(' ')),
              supporting(t('index.documentsWhat', { dir: s.documents_dir })),
              cli
                ? supporting(
                    t(s.documents_language === 'english' ? 'index.documentsReadEnglish' : 'index.documentsReadSource', {
                      backend: s.documents_backend_label || BACKEND_LABELS[backendId] || backendId,
                      cli,
                      model: s.documents_model || t('index.defaultModel'),
                      rule:
                        s.documents_endpoint || !s.documents_memory
                          ? t('index.ruleEndpoint')
                          : t('index.ruleMemory', { memory: s.documents_memory }),
                    }),
                  )
                : h(
                    'div',
                    { style: { color: 'var(--vxs-control-error)' } },
                    t('index.cliMissing', {
                      command: (fresh && s.documents_cli_command) || 'claude',
                      hint: (fresh ? s.documents_cli_hint : s.claude_hint) || '',
                    }),
                  ),
              s.documents_extra_hint ? supporting(t('index.extraNeeded', { command: s.documents_extra_hint })) : null,
            ]),
          )
        } else {
          children.push(row(t('index.documents'), [supporting(t('index.documentsOff'))]))
        }

        if (g && g.exists) {
          const parts = []
          if (typeof g.nodes === 'number') {
            parts.push(
              [
                t('index.nodes', { count: g.nodes }),
                t('index.edges', { count: g.edges }),
                t('index.communities', { count: g.communities }),
              ].join(' · '),
            )
          }
          const kinds = g.kinds
            ? Object.entries(g.kinds)
                .filter(([, count]) => count)
                .map(([kind, count]) => kindLabel(kind, count))
                .join(', ')
            : ''
          children.push(
            row(t('index.graph'), [
              mono(g.path),
              g.merged ? supporting(t('index.merged')) : null,
              parts.length ? h('div', { style: { marginTop: '2px' } }, parts.join(' ')) : null,
              kinds ? supporting(kinds) : null,
              supporting(
                g.built_at_commit
                  ? t('index.writtenAtCommit', { time: when(g.modified_at), commit: g.built_at_commit.slice(0, 7) })
                  : t('index.written', { time: when(g.modified_at) }),
              ),
            ]),
          )
        } else {
          children.push(row(t('index.graph'), [supporting(t('index.notBuilt')), supporting(g ? g.path : '')]))
        }

        if (run) {
          const state = run.running
            ? t('index.running', { time: when(run.started_at), reason: run.reason })
            : run.finished_at
              ? run.error
                ? t('index.failed', { time: when(run.finished_at) })
                : t('index.finished', { time: when(run.finished_at), reason: run.reason })
              : t('index.neverRan')
          const bits = [h('div', [badge(state, run.error && !run.running ? 'error' : 'muted')])]
          if (run.running && run.progress && run.progress.stage) {
            bits.push(supporting(run.progress.detail ? `${run.progress.stage} — ${run.progress.detail}` : run.progress.stage))
          }
          if (run.pending) bits.push(supporting(t('index.queued', { reason: run.pending })))
          if (run.error) bits.push(h('div', { style: { color: 'var(--vxs-control-error)' } }, run.error))
          const docs = run.documents
          if (docs && !run.running && run.finished_at) {
            if (docs.ran && !docs.error) bits.push(supporting(t('index.documentsRead')))
            else if (docs.skipped) bits.push(supporting(t('index.documentsSkipped', { reason: docs.skipped })))
            else if (!docs.enabled) bits.push(supporting(t('index.documentsDisabled')))
          }
          if (run.log && run.log.length) {
            bits.push(
              h(
                'pre',
                {
                  style: {
                    marginTop: 'var(--vxs-space-2)',
                    maxHeight: '14rem',
                    overflow: 'auto',
                    padding: '8px 10px',
                    borderRadius: 'var(--vxs-radius-md)',
                    background: 'var(--vxs-bg-inset)',
                    fontFamily: 'var(--vxs-font-mono)',
                    whiteSpace: 'pre-wrap',
                    color: 'var(--vxs-text-muted)',
                  },
                },
                run.log.join('\n'),
              ),
            )
          }
          children.push(row(t('index.lastRun'), bits))
        }

        const running = Boolean(run?.running)
        const percent = run?.progress?.percent
        const progress = Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : undefined
        children.push(supporting(t('index.buttonsHint')))
        children.push(
          h('div', { style: actionRowStyle }, [
            button(indexLabel(running, progress), () => invoke('index'), 'vxs-btn--filled', {
              'aria-disabled': busy.value || running || undefined,
              'aria-busy': busy.value || running || undefined,
              style: { minWidth: 'min(100%, 11rem)' },
            }),
            running
              ? button(t('index.cancel'), () => invoke('cancel'), 'vxs-btn--tonal', { disabled: busy.value })
              : button(t('index.rebuildAll'), () => invoke('index', { force: true }), 'vxs-btn--tonal', {
                  disabled: busy.value,
                }),
            button(t('index.refresh'), refreshFromButton, 'vxs-btn--outlined', {
              ref: refreshButton,
              'aria-disabled': busy.value || refreshing.value || undefined,
              'aria-busy': refreshing.value || undefined,
            }),
            // Apart from the others, at the far right: the one button here that destroys.
            button(t('index.reset'), openReset, 'vxs-btn--text vxs-btn--danger', {
              ref: resetButton,
              'aria-disabled': busy.value || confirmingReset.value || undefined,
              'aria-expanded': confirmingReset.value,
              'aria-controls': confirmingReset.value ? 'graphify-reset' : undefined,
              style: { marginLeft: 'auto' },
            }),
          ]),
        )
        if (running) {
          const unknown = progress === undefined
          children.push(h('div', {
            class: ['vxs-progress', { 'vxs-progress--unknown': unknown }],
            role: 'progressbar',
            'aria-label': t('index.indexing'),
            'aria-describedby': unknown ? 'graphify-index-progress-hint' : undefined,
            'aria-valuenow': progress,
            style: { marginTop: 'var(--vxs-space-2)' },
          }, unknown ? null : [
            h('span', { class: 'vxs-progress-fill', style: { width: `${progress}%` } }),
          ]))
          // Keep this text outside the progressbar: its children are presentational.
          if (unknown) children.push(supporting(t('index.progressUnknown'), {
            id: 'graphify-index-progress-hint',
            style: { marginTop: 'var(--vxs-space-1)' },
          }))
        }
        if (confirmingReset.value) {
          children.push(
            h(
              'div',
              {
                id: 'graphify-reset',
                class: 'vxs-dialog',
                role: 'alertdialog',
                'aria-labelledby': 'graphify-reset-title',
                'aria-describedby': 'graphify-reset-description',
                onKeydown: (event) => {
                  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
                  event.preventDefault()
                  event.stopPropagation()
                  void closeReset()
                },
                style: {
                  marginTop: 'var(--vxs-space-3)',
                  padding: 'var(--vxs-space-3) var(--vxs-space-4)',
                },
              },
              [
                h('h3', { id: 'graphify-reset-title', class: 'vxs-type-title' }, t('reset.title')),
                h(
                  'p',
                  { id: 'graphify-reset-description', style: { marginTop: '4px', overflowWrap: 'anywhere' } },
                  t(run && run.running ? 'reset.bodyRunning' : 'reset.body', {
                    dir: `${s.launch_root}\\graphify-out`,
                  }),
                ),
                h('div', { style: actionRowStyle }, [
                  button(t('reset.cancel'), closeReset, 'vxs-btn--outlined', { ref: resetCancel }),
                  button(t('reset.confirm'), confirmReset, 'vxs-btn--filled vxs-btn--danger', { disabled: busy.value }),
                ]),
              ],
            ),
          )
        }
        return card(t('index.title'), children)
      }

      // ---- the page ------------------------------------------------------------

      // §7: compare the live index and its settings on Extra Large windows.
      // Loading/error-only states keep one readable column.
      const page = (children, hasSettings) =>
        h('div', { class: 'h-full min-w-0 overflow-auto' }, [
          h('div', {
            class: ['vxs-plugin-settings vxs-page-compare vxs-type-body space-y-5 p-pane wrap-anywhere', {
              'has-supporting-pane': hasSettings,
            }],
          }, children),
        ])

      return () => {
        const hasSettings = !loading.value && !!status.value
        return page([
          h('header', { class: 'space-y-2' }, [
            h('h1', { class: 'vxs-type-headline' }, 'Graphify'),
            h('p', { class: 'vxs-page-prose vxs-type-body text-muted' }, t('intro')),
          ]),

          error.value
            ? h(
                'p',
                {
                  role: 'alert',
                  style: {
                    padding: '8px 12px',
                    borderRadius: 'var(--vxs-radius-md)',
                    border: '1px solid var(--vxs-border)',
                    color: 'var(--vxs-control-error)',
                  },
                },
                error.value,
              )
            : null,

          h('div', {
            class: ['vxs-page-compare-grid', { 'has-supporting-pane': hasSettings }],
          }, [
            loading.value ? supporting(t('loading'), { role: 'status' }) : statusCard(),

            hasSettings ? card(t('settings.title'), [
                ...FIELDS.map(({ key, label, hint, placeholder }) =>
                  field(key, label, hint, (attrs) => input(key, placeholder, attrs)),
                ),
                ...TOGGLES.map(toggle),
                values.value.documents !== false ? modelField() : null,
                values.value.documents !== false
                  ? field('documents_language', 'fields.documentsLanguage.label', 'fields.documentsLanguage.hint', (attrs) =>
                      h(
                        'select',
                        {
                          ...attrs,
                          class: 'vxs-field',
                          value: values.value.documents_language || 'source',
                          onChange: (event) =>
                            (values.value = { ...values.value, documents_language: event.target.value }),
                          style: { width: '100%', minWidth: '0' },
                        },
                        LANGUAGES.map((option) => h('option', { value: option.value }, t(option.label))),
                      ),
                    )
                  : null,
                h('div', { style: actionRowStyle }, [
                  button(saving.value ? t('settings.saving') : t('settings.save'), save, 'vxs-btn--filled', {
                    disabled: saving.value,
                    'aria-busy': saving.value || undefined,
                    style: { minWidth: 'min(100%, 11rem)' },
                  }),
                  supporting(
                    savedAt.value ? t('settings.savedAt', { time: savedAt.value.toLocaleTimeString(i18n.locale.value) }) : '',
                    { role: 'status' },
                  ),
                ]),
            ]) : null,
          ]),
        ], hasSettings)
      }
    },
  })
}
