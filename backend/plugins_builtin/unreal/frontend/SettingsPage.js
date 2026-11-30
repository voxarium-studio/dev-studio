/**
 * Unreal Engine settings for local game builds and editor connections (§9.5).
 *
 * Plain ES module loaded at runtime: `vue` and the API client come through the factory,
 * and it is one file because the host appends `?token=` to this URL (a relative import
 * from here would resolve without it). Controls use the public Material 3 CSS classes (§7).
 */

const PLUGIN_ID = 'unreal'

/**
 * The page's own words (§6.4), English first. A plugin cannot add keys to the Studio's locale
 * files, so they live here and `i18n.translator` follows the Studio's language. Unreal's own
 * names — its plugins, its settings, its menu paths — stay as the editor spells them, and so
 * do node descriptions, which come from the manifest.
 */
const MESSAGES = {
  en: {
    intro: 'Choose the Unreal project, engine installation and editor connection for pipeline nodes.',
    loading: 'Loading…',
    fields: {
      project: {
        label: 'Project file',
        hint: 'Default .uproject for pipeline nodes. You can choose a different project on each Build node.',
      },
      engineRoot: {
        label: 'Engine installation',
        hint: 'Build uses this installation to compile and package the game. Leave blank to use the installation containing the editor executable.',
      },
      editorCmd: { label: 'Editor executable', hint: 'Path to UnrealEditor-Cmd for headless editor runs' },
      commandHost: { label: 'Callback address', hint: 'Address the editor dials back on for remote execution' },
    },
    connection: {
      title: 'Connection',
      transport: 'Transport',
      transportHint: 'auto uses a running editor if available, otherwise runs headless. ' +
        'remote requires a running editor. commandlet always runs headless.',
      save: 'Save',
      saving: 'Saving…',
      savedAt: 'Saved at {time}',
      noProject: 'No default project file selected',
    },
    firstRun: {
      title: 'Running scripts and importing assets',
      enablePlugin: 'Enable the {plugin} in your Unreal project.',
      remoteExecution:
        'For the {transport} transport, also tick {setting} under Project Settings → Plugins → Python. It is off by default.',
      formats:
        'Unreal imports FBX, OBJ, glTF, Alembic, USD, textures and audio — not the {vox}/{stl} the sample pipeline ' +
        'produces. Convert first.',
    },
    nodes: 'Nodes',
  },
  ru: {
    intro: 'Выберите проект Unreal, установку движка и способ подключения узлов к редактору.',
    loading: 'Загрузка…',
    fields: {
      project: {
        label: 'Файл проекта',
        hint: 'Файл .uproject по умолчанию для узлов пайплайна. В каждом узле Build можно выбрать другой проект.',
      },
      engineRoot: {
        label: 'Каталог движка',
        hint: 'Из этого каталога Build запускает компиляцию и упаковку игры. Если поле пустое, каталог определяется по пути к редактору.',
      },
      editorCmd: {
        label: 'Исполняемый файл редактора',
        hint: 'Путь к UnrealEditor-Cmd для запуска редактора без интерфейса',
      },
      commandHost: {
        label: 'Адрес обратного подключения',
        hint: 'Адрес, по которому редактор подключается обратно при удалённом выполнении',
      },
    },
    connection: {
      title: 'Подключение',
      transport: 'Транспорт',
      transportHint: 'auto использует запущенный редактор, а если его нет, работает без интерфейса. ' +
        'remote требует запущенного редактора. commandlet всегда работает без интерфейса.',
      save: 'Сохранить',
      saving: 'Сохранение…',
      savedAt: 'Сохранено в {time}',
      noProject: 'Файл проекта по умолчанию не выбран',
    },
    firstRun: {
      title: 'Запуск скриптов и импорт ассетов',
      enablePlugin: 'Включите {plugin} в своём проекте Unreal.',
      remoteExecution:
        'Для транспорта {transport} также отметьте {setting} в Project Settings → Plugins → Python. По умолчанию эта ' +
        'опция выключена.',
      formats:
        'Unreal импортирует FBX, OBJ, glTF, Alembic, USD, текстуры и звук, но не {vox}/{stl}, которые создаёт ' +
        'пайплайн из примера. Сначала сконвертируйте их.',
    },
    nodes: 'Узлы',
  },
}

/**
 * A message with markup inside it, as render children: each `{name}` becomes `slots[name]`
 * and the text around it stays text — what the app's `I18nT` does, for a render function.
 */
const rich = (text, slots) =>
  text
    .split(/\{(\w+)\}/)
    .map((part, index) =>
      index % 2 ? (Object.prototype.hasOwnProperty.call(slots, part) ? slots[part] : `{${part}}`) : part,
    )
    .filter((part) => part !== '')

// `label` and `hint` are message keys, resolved while rendering so they follow the language.
const FIELDS = [
  {
    key: 'project',
    label: 'fields.project.label',
    hint: 'fields.project.hint',
    placeholder: 'D:/Projects/MyGame/MyGame.uproject',
  },
  {
    key: 'engine_root',
    label: 'fields.engineRoot.label',
    hint: 'fields.engineRoot.hint',
    placeholder: 'C:/Program Files/Epic Games/UE_5.7',
  },
  {
    key: 'editor_cmd',
    label: 'fields.editorCmd.label',
    hint: 'fields.editorCmd.hint',
    placeholder: 'C:/Program Files/Epic Games/UE_5.4/Engine/Binaries/Win64/UnrealEditor-Cmd.exe',
  },
  {
    key: 'command_host',
    label: 'fields.commandHost.label',
    hint: 'fields.commandHost.hint',
    placeholder: '127.0.0.1',
  },
]

export default function ({ vue, api, settings, i18n }) {
  const { defineComponent, h, computed, nextTick, onBeforeUnmount, onMounted, ref } = vue
  const t = i18n.translator(MESSAGES)

  return defineComponent({
    name: 'UnrealSettingsPage',
    setup() {
      const values = ref({ project: '', engine_root: '', editor_cmd: '', command_host: '', transport: 'auto' })
      const loading = ref(true)
      const saving = ref(false)
      /** When the last save landed — formatted while rendering, in the language on screen. */
      const savedAt = ref(null)
      const error = ref(null)
      const nodeTypes = ref([])
      let stopSaveFocusWatch
      onBeforeUnmount(() => stopSaveFocusWatch?.())

      onMounted(async () => {
        try {
          const stored = await settings.get()
          values.value = { ...values.value, ...stored }
          nodeTypes.value = (await api.nodeTypes()).node_types.filter(
            (schema) => schema.plugin_id === PLUGIN_ID,
          )
        } catch (cause) {
          error.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          loading.value = false
        }
      })

      async function save(event) {
        if (saving.value) return
        const button = event.currentTarget
        const doc = button.ownerDocument
        let restoreFocus = doc.activeElement === button
        function onFocus(focusEvent) {
          if (focusEvent.target !== button) restoreFocus = false
        }
        if (restoreFocus) {
          doc.addEventListener('focusin', onFocus, true)
          stopSaveFocusWatch = () => doc.removeEventListener('focusin', onFocus, true)
        }
        saving.value = true
        error.value = null
        try {
          const payload = {}
          for (const [key, value] of Object.entries(values.value)) {
            if (String(value ?? '').trim()) payload[key] = value
          }
          await settings.save(payload)
          savedAt.value = new Date()
        } catch (cause) {
          error.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          saving.value = false
          // Native disabling can park focus on BODY. Don't reclaim it if the user moved on.
          if (restoreFocus && button.isConnected) {
            await nextTick()
            if (restoreFocus && button.isConnected && doc.activeElement === doc.body) {
              button.focus({ preventScroll: true })
            }
          }
          stopSaveFocusWatch?.()
          stopSaveFocusWatch = undefined
        }
      }

      const configured = computed(() => Boolean(String(values.value.project ?? '').trim()))

      const card = (title, children) =>
        h('section', { class: 'vxs-card rounded-lg p-4' }, [
          h('h2', { class: 'vxs-type-title mb-3' }, title),
          ...children,
        ])

      const input = (key, placeholder, attrs) =>
        h('input', {
          ...attrs,
          type: 'text',
          class: 'vxs-field w-full min-w-0 font-mono',
          value: values.value[key] ?? '',
          placeholder,
          spellcheck: 'false',
          onInput: (event) => (values.value = { ...values.value, [key]: event.target.value }),
        })

      // §7: stack the field below its help when the plugin column, not the viewport, is narrow.
      const fieldRow = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-center gap-x-4 gap-y-2 py-2'

      const field = (key, label, hint, control) => {
        const id = `unreal-setting-${key}`
        return h('div', { class: fieldRow }, [
          h('div', [
            h('label', { for: id, class: 'vxs-type-label' }, t(label)),
            h('div', { id: `${id}-hint`, class: 'vxs-type-body text-muted' }, t(hint)),
          ]),
          control({ id, 'aria-describedby': `${id}-hint` }),
        ])
      }

      const code = (text) => h('code', { style: { fontFamily: 'var(--vxs-font-mono)' } }, text)

      // §7: keep the page scrollable while the form and its introduction share one readable column.
      const page = (children) =>
        h('div', { class: 'h-full min-w-0 overflow-auto' }, [
          h('div', { class: 'vxs-type-body mx-auto max-w-2xl space-y-5 p-pane wrap-anywhere' }, children),
        ])

      return () =>
        page([
          h('header', { class: 'space-y-2' }, [
            h('h1', { class: 'vxs-type-headline' }, 'Unreal Engine'),
            h('p', { class: 'vxs-type-body text-muted' }, t('intro')),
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

          loading.value
            ? h('p', { class: 'vxs-type-body text-muted', role: 'status' }, t('loading'))
            : card(t('connection.title'), [
                ...FIELDS.map(({ key, label, hint, placeholder }) =>
                  field(key, label, hint, (attrs) => input(key, placeholder, attrs)),
                ),
                field('transport', 'connection.transport', 'connection.transportHint', (attrs) =>
                  h(
                    'select',
                    {
                      ...attrs,
                      class: 'vxs-field w-full min-w-0',
                      value: values.value.transport ?? 'auto',
                      onChange: (event) =>
                        (values.value = { ...values.value, transport: event.target.value }),
                    },
                    ['auto', 'remote', 'commandlet'].map((value) => h('option', { value }, value)),
                  ),
                ),
                h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--vxs-space-3)', marginTop: 'var(--vxs-space-3)' } }, [
                  h(
                    'button',
                    {
                      type: 'button',
                      disabled: saving.value,
                      'aria-busy': saving.value || undefined,
                      onClick: save,
                      class: 'vxs-btn vxs-btn--filled vxs-btn--shape-press max-w-full',
                      style: { minWidth: 'min(100%, 11rem)' },
                    },
                    saving.value ? t('connection.saving') : t('connection.save'),
                  ),
                  h('span', { class: 'vxs-type-body min-w-0 text-muted', role: 'status' },
                    savedAt.value ? t('connection.savedAt', { time: savedAt.value.toLocaleTimeString(i18n.locale.value) }) : ''),
                  !configured.value
                    ? h('span', { class: 'vxs-badge vxs-type-label min-w-0 rounded-full px-2 py-0.5 text-warning' },
                        t('connection.noProject'))
                    : null,
                ]),
              ]),

          card(t('firstRun.title'), [
            h(
              'ul',
              { class: 'vxs-type-body list-disc space-y-2 ps-5 text-muted' },
              [
                h('li', rich(t('firstRun.enablePlugin'), { plugin: h('b', 'Python Editor Script Plugin') })),
                h(
                  'li',
                  rich(t('firstRun.remoteExecution'), {
                    transport: code('remote'),
                    setting: h('b', 'Enable Remote Execution'),
                  }),
                ),
                h('li', rich(t('firstRun.formats'), { vox: code('.vox'), stl: code('.stl') })),
              ],
            ),
          ]),

          nodeTypes.value.length
            ? card(
                t('nodes'),
                nodeTypes.value.map((schema) =>
                  h('p', { style: { margin: '4px 0' } }, [
                    h('code', { style: { fontFamily: 'var(--vxs-font-mono)' } }, schema.id),
                    h('span', { style: { color: 'var(--vxs-text-muted)' } }, ` — ${schema.description}`),
                  ]),
                ),
              )
            : null,
        ])
    },
  })
}
