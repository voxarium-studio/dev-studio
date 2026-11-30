/**
 * Settings page for the Hunyuan3D plugin — the worked example of the §9.3 page contract.
 *
 * Loaded at runtime as a plain ES module from `/api/plugins/hunyuan3d/assets/…`, so it has
 * no imports at all: `vue` and the API client arrive through the factory. A second Vue
 * instance would share no reactivity with the app, and a bare `vue` specifier cannot
 * resolve in the browser.
 *
 * Single file on purpose — the host appends `?token=` to this URL, and a relative
 * `import './helper.js'` from here would resolve without it and 401 in server mode.
 *
 * Every setting here is real. The two groups are not interchangeable:
 *
 *   `default_*`  becomes a port default in plugin.py, so it lands in a node's params and
 *                is therefore part of the §8.2 cache key — changing one re-runs the node.
 *   `hunyuan_*`  is transport: where and how Hunyuan3D is reached. Read by the node script
 *                at run time and deliberately outside the cache key, because the same
 *                model reached over a different URL is the same model.
 *
 * `face_count` moved across that line: it decimates the mesh, so it is a node default now.
 * The old `hunyuan_face_count` is still read as the fallback in plugin.py.
 */

const PLUGIN_ID = 'hunyuan3d'

/**
 * The page's own words (§6.4), English first. A plugin cannot add keys to the Studio's locale
 * files, so they live here and `i18n.translator` follows the Studio's language. What the
 * server's /health and the environment build report is shown as written, and so are option
 * values (`server`, `glb`, `cuda`), which are what the settings store.
 */
const MESSAGES = {
  en: {
    title: 'Hunyuan3D Settings',
    intro: 'Project defaults for the generation nodes, how Hunyuan3D is reached, and the plugin’s isolated environment.',
    loading: 'Loading…',
    save: 'Save',
    saving: 'Saving…',
    savedAt: 'Saved at {time}',
    defaults: {
      title: 'Node defaults',
      blurb:
        'Used when a node leaves the field unset. A value on the node always wins, and changing any of these re-runs cached nodes.',
      outputFormat: { label: 'Output format', hint: 'The server exports glb and obj; stl is converted from glb' },
      resolution: { label: 'Voxel resolution', hint: 'Voxelizer grid size, 8–200' },
      checkpoint: { label: 'Checkpoint', hint: 'Image → Mesh, local mode only; in server mode the server chooses' },
      mvCheckpoint: {
        label: 'Multi-view checkpoint',
        hint: 'Multiview → Mesh, local mode only. Its own repository — 2mv was never folded into 2.1',
      },
      steps: { label: 'Steps', hint: 'Flow-matching steps (5 draft, 30 normal)' },
      guidance: { label: 'Guidance', hint: 'Conditioning strength, 0–20' },
      octree: { label: 'Octree resolution', hint: 'Marching-cubes grid, 64–512. Lower it on an OOM' },
      numChunks: { label: 'Decode chunk size', hint: 'Volume-decoding batch. Lower it on an OOM' },
      faceCount: { label: 'Face count', hint: 'Decimation target before UV unwrapping' },
      removeBackground: { label: 'Remove background', hint: 'rembg first — the shape model segments by alpha' },
      texture: { label: 'Generate texture', hint: 'The PBR pass, 5–8x slower' },
      textureResolution: { label: 'Texture resolution', hint: 'Per-view diffusion resolution' },
      bakeViews: { label: 'Bake views', hint: '0 lets the server choose by card size. On 12 GB, do not set 6' },
    },
    connection: {
      blurb:
        'Where the model runs. These are not part of the result cache — the same checkpoint reached over a different URL is the same model.',
      mode: { label: 'Mode', hint: 'server calls the API server; local imports the model here' },
      serverUrl: {
        label: 'Server URL',
        hint: 'Base URL of the Hunyuan3D API server (run_server.bat defaults to 8081)',
      },
      transport: { label: 'Transport', hint: 'tasks queues and polls; sync holds one request open; auto probes' },
      pollInterval: { label: 'Poll interval', hint: 'Seconds between task status checks' },
      imagePath: {
        label: 'Send image by path',
        hint: 'auto sends a path when the server is on this machine, base64 otherwise',
      },
      apiKeyEnv: { label: 'API key env var', hint: 'Name of an env var to send as a bearer token; blank for none' },
      timeout: {
        label: 'Silence timeout',
        hint:
          'Seconds the server may say nothing before the node gives up. Not a limit on how long a generation may ' +
          'take — every answered status poll resets it.',
      },
      check: 'Check server',
      checking: 'Checking…',
      device: { label: 'Device', hint: 'torch device for both pipelines' },
      subfolder: { label: 'Checkpoint subfolder', hint: 'e.g. hunyuan3d-dit-v2-1; blank for the default' },
      mvSubfolder: { label: 'Multi-view subfolder', hint: 'e.g. hunyuan3d-dit-v2-mv; blank for the default' },
      texgenPath: { label: 'Texture checkpoint', hint: 'Blank reuses the shape checkpoint' },
    },
    health: {
      unknownDevice: 'unknown device',
      bakeViews: { one: 'picks {count} bake view', other: 'picks {count} bake views' },
      vram: 'VRAM {used}/{total} GB used — {server} GB this server, {others} GB other processes',
      texturesAvailable: {
        one: 'Textures available · {count} job queued',
        other: 'Textures available · {count} jobs queued',
      },
      texturesUnavailable: 'Textures unavailable: {reason}',
      mvUnavailable: 'Multi-view model unavailable: {reason}',
      mvAvailable: 'Multi-view model available · single-image runs use {model}',
      onCard: '{model} on the card',
      noReason: 'no reason given',
    },
    environment: {
      title: 'Isolated environment',
      blurb:
        'The generation nodes run out of process, in this plugin’s own venv. The Studio builds it by itself — when ' +
        'the plugin is enabled, and again after requirements.txt changes — and a node that needs it waits for the ' +
        'build. If the build fails, the nodes run on the Studio’s interpreter, which works but skips numpy. ' +
        'Hunyuan3D in server mode needs nothing more here; for local mode add torch and the model packages to ' +
        'requirements.txt — see the plugin’s README.',
      status: 'Status: {state}',
      unknown: 'unknown',
      ready: 'ready',
      building: 'building…',
      pending: 'waiting to build',
      failed: 'failed to build',
      retry: 'The Studio tries again the next time a generation node runs or requirements.txt changes.',
    },
  },
  ru: {
    title: 'Настройки Hunyuan3D',
    intro: 'Значения по умолчанию для узлов генерации в этом проекте, способ подключения к Hunyuan3D и изолированное окружение плагина.',
    loading: 'Загрузка…',
    save: 'Сохранить',
    saving: 'Сохранение…',
    savedAt: 'Сохранено в {time}',
    defaults: {
      title: 'Параметры узлов по умолчанию',
      blurb:
        'Применяются, когда поле на узле не заполнено. Значение, заданное на самом узле, всегда важнее, а после ' +
        'изменения любого из этих параметров закэшированные узлы выполнятся заново.',
      outputFormat: { label: 'Выходной формат', hint: 'Сервер экспортирует glb и obj; stl получается конвертацией из glb' },
      resolution: { label: 'Разрешение вокселей', hint: 'Размер сетки вокселизатора, 8–200' },
      checkpoint: {
        label: 'Чекпоинт',
        hint: 'Для Image → Mesh, только в локальном режиме; в серверном режиме его выбирает сервер',
      },
      mvCheckpoint: {
        label: 'Многоракурсный чекпоинт',
        hint: 'Для Multiview → Mesh, только в локальном режиме. Это отдельный репозиторий — 2mv так и не влили в 2.1',
      },
      steps: { label: 'Шаги', hint: 'Шаги flow matching (5 — черновик, 30 — обычное качество)' },
      guidance: { label: 'Guidance', hint: 'Сила обусловливания, 0–20' },
      octree: { label: 'Разрешение октодерева', hint: 'Сетка marching cubes, 64–512. Уменьшите при OOM' },
      numChunks: { label: 'Размер чанка декодирования', hint: 'Размер пакета при декодировании объёма. Уменьшите при OOM' },
      faceCount: { label: 'Число граней', hint: 'Сколько граней оставить при децимации перед UV-развёрткой' },
      removeBackground: { label: 'Удалять фон', hint: 'Сначала rembg — модель формы сегментирует по альфа-каналу' },
      texture: { label: 'Генерировать текстуру', hint: 'Проход PBR, в 5–8 раз медленнее' },
      textureResolution: { label: 'Разрешение текстуры', hint: 'Разрешение диффузии для каждого ракурса' },
      bakeViews: {
        label: 'Ракурсы запекания',
        hint: '0 — сервер выбирает сам, по объёму видеопамяти. На 12 ГБ не ставьте 6',
      },
    },
    connection: {
      blurb:
        'Где работает модель. Эти параметры не входят в кэш результатов: тот же чекпоинт, доступный по другому URL, — это та же модель.',
      mode: { label: 'Режим', hint: 'server обращается к API-серверу; local импортирует модель прямо здесь' },
      serverUrl: {
        label: 'URL сервера',
        hint: 'Базовый URL API-сервера Hunyuan3D (run_server.bat по умолчанию слушает порт 8081)',
      },
      transport: {
        label: 'Транспорт',
        hint: 'tasks ставит в очередь и опрашивает; sync держит открытым один запрос; auto проверяет сервер и выбирает сам',
      },
      pollInterval: { label: 'Интервал опроса', hint: 'Пауза между проверками статуса задачи, в секундах' },
      imagePath: {
        label: 'Передавать путь к изображению',
        hint: 'auto передаёт путь, если сервер на этой машине, иначе base64',
      },
      apiKeyEnv: {
        label: 'Переменная с ключом API',
        hint: 'Имя переменной окружения, значение которой отправляется как bearer-токен; пусто — без ключа',
      },
      timeout: {
        label: 'Тайм-аут молчания',
        hint:
          'Сколько секунд сервер может молчать, прежде чем узел сдастся. Это не ограничение длительности ' +
          'генерации — каждый отвеченный опрос статуса сбрасывает отсчёт.',
      },
      check: 'Проверить сервер',
      checking: 'Проверка…',
      device: { label: 'Устройство', hint: 'Устройство torch для обоих пайплайнов' },
      subfolder: { label: 'Подпапка чекпоинта', hint: 'Например, hunyuan3d-dit-v2-1; пусто — по умолчанию' },
      mvSubfolder: { label: 'Подпапка многоракурсной модели', hint: 'Например, hunyuan3d-dit-v2-mv; пусто — по умолчанию' },
      texgenPath: { label: 'Чекпоинт текстур', hint: 'Пусто — используется чекпоинт формы' },
    },
    health: {
      unknownDevice: 'неизвестное устройство',
      bakeViews: {
        one: 'по умолчанию {count} ракурс запекания',
        few: 'по умолчанию {count} ракурса запекания',
        many: 'по умолчанию {count} ракурсов запекания',
        other: 'по умолчанию {count} ракурса запекания',
      },
      vram: 'VRAM: занято {used}/{total} ГБ — {server} ГБ у этого сервера, {others} ГБ у других процессов',
      texturesAvailable: {
        one: 'Текстуры доступны · в очереди {count} задание',
        few: 'Текстуры доступны · в очереди {count} задания',
        many: 'Текстуры доступны · в очереди {count} заданий',
        other: 'Текстуры доступны · в очереди {count} задания',
      },
      texturesUnavailable: 'Текстуры недоступны: {reason}',
      mvUnavailable: 'Многоракурсная модель недоступна: {reason}',
      mvAvailable: 'Многоракурсная модель доступна · запуски по одному изображению используют {model}',
      onCard: '{model} на видеокарте',
      noReason: 'причина не указана',
    },
    environment: {
      title: 'Изолированное окружение',
      blurb:
        'Узлы генерации выполняются в отдельном процессе, в собственном venv плагина. Studio собирает его сама — при ' +
        'включении плагина и заново после изменения requirements.txt, — а узел, которому оно нужно, дожидается ' +
        'сборки. Если сборка не удалась, узлы используют интерпретатор Studio: это работает, но без numpy. ' +
        'Серверному режиму Hunyuan3D здесь больше ничего не нужно; для локального добавьте torch и пакеты ' +
        'модели в requirements.txt — см. README плагина.',
      status: 'Состояние: {state}',
      unknown: 'неизвестно',
      ready: 'готово',
      building: 'собирается…',
      pending: 'ждёт сборки',
      failed: 'не собралось',
      retry: 'Studio попробует снова при следующем запуске узла генерации или после изменения requirements.txt.',
    },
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

const FORMATS = ['stl', 'glb', 'obj']
const MODES = ['server', 'local']
const DEVICES = ['cuda', 'cpu', 'mps']
const TRANSPORTS = ['auto', 'tasks', 'sync']
const IMAGE_PATH_MODES = ['auto', 'always', 'never']
const TEXTURE_RESOLUTIONS = ['512', '768']

const DEFAULT_SERVER_URL = 'http://127.0.0.1:8081'

export default function ({ vue, api, settings, i18n, onEvent }) {
  const { defineComponent, h, computed, onBeforeUnmount, onMounted, ref } = vue
  const t = i18n.translator(MESSAGES)

  return defineComponent({
    name: 'Hunyuan3dSettingsPage',
    setup() {
      // Node defaults (cache-visible).
      const resolution = ref(64)
      const modelPath = ref('tencent/Hunyuan3D-2.1')
      const mvModelPath = ref('tencent/Hunyuan3D-2mv')
      const steps = ref(30)
      const guidance = ref(5)
      const octree = ref(256)
      const numChunks = ref(8000)
      const texture = ref(false)
      const textureResolution = ref('512')
      const maxNumView = ref(0)
      const faceCount = ref(40000)
      const removeBackground = ref(true)
      const outputFormat = ref('stl')

      // Hunyuan3D transport.
      const mode = ref('server')
      const serverUrl = ref(DEFAULT_SERVER_URL)
      const apiKeyEnv = ref('')
      const timeout = ref(1800)
      const transport = ref('auto')
      const pollInterval = ref(2)
      const imagePathMode = ref('auto')
      const subfolder = ref('')
      const mvSubfolder = ref('')
      const texgenPath = ref('')
      const device = ref('cuda')

      const loading = ref(true)
      const saving = ref(false)
      /** When the last save landed — formatted while rendering, in the language on screen. */
      const savedAt = ref(null)
      const error = ref(null)

      // Settings are stored as one document and PUT replaces it wholesale, so anything a
      // future version of this page does not know about is carried through rather than
      // silently dropped.
      const stored = ref({})

      const plugin = ref(null)
      // The Studio builds the environment by itself (spec §2.1, §9.4); this page only
      // follows it, so a build that starts or ends while it is open shows up here.
      const stopListening = onEvent('plugin.env', (payload) => {
        if (payload?.plugin?.id === PLUGIN_ID) plugin.value = payload.plugin
      })
      onBeforeUnmount(stopListening)

      // The server's own /health, fetched straight from the browser — it sends
      // `Access-Control-Allow-Origin: *`, and the Studio has no business proxying a
      // machine the node scripts talk to directly.
      const checking = ref(false)
      const health = ref(null)
      const healthError = ref(null)

      async function refreshPlugin() {
        const all = await api.plugins()
        plugin.value = all.find((entry) => entry.id === PLUGIN_ID) ?? null
      }

      const adopt = (value, target, guard) => {
        if (guard(value)) target.value = value
      }
      const isNumber = (value) => Number.isFinite(value)
      const oneOf = (options) => (value) => typeof value === 'string' && options.includes(value)
      const isText = (value) => typeof value === 'string'
      const isBool = (value) => typeof value === 'boolean'

      onMounted(async () => {
        try {
          const saved = await settings.get()
          stored.value = saved ?? {}

          adopt(saved.default_resolution, resolution, isNumber)
          adopt(saved.default_model_path, modelPath, isText)
          adopt(saved.default_mv_model_path, mvModelPath, isText)
          adopt(saved.default_steps, steps, isNumber)
          adopt(saved.default_guidance_scale, guidance, isNumber)
          adopt(saved.default_octree_resolution, octree, isNumber)
          adopt(saved.default_num_chunks, numChunks, isNumber)
          adopt(saved.default_texture, texture, isBool)
          adopt(String(saved.default_texture_resolution ?? ''), textureResolution, oneOf(TEXTURE_RESOLUTIONS))
          adopt(saved.default_max_num_view, maxNumView, isNumber)
          // Falls back to where this setting lived before it became a node default.
          adopt(saved.default_face_count ?? saved.hunyuan_face_count, faceCount, isNumber)
          adopt(saved.default_remove_background ?? saved.hunyuan_remove_background, removeBackground, isBool)
          adopt(saved.default_output_format, outputFormat, oneOf(FORMATS))

          adopt(saved.hunyuan_mode, mode, oneOf(MODES))
          adopt(saved.hunyuan_server_url, serverUrl, isText)
          adopt(saved.hunyuan_api_key_env, apiKeyEnv, isText)
          adopt(saved.hunyuan_timeout, timeout, isNumber)
          adopt(saved.hunyuan_transport, transport, oneOf(TRANSPORTS))
          adopt(saved.hunyuan_poll_interval, pollInterval, isNumber)
          adopt(saved.hunyuan_image_path, imagePathMode, oneOf(IMAGE_PATH_MODES))
          adopt(saved.hunyuan_subfolder, subfolder, isText)
          adopt(saved.hunyuan_mv_subfolder, mvSubfolder, isText)
          adopt(saved.hunyuan_texgen_path, texgenPath, isText)
          adopt(saved.hunyuan_device, device, oneOf(DEVICES))

          await refreshPlugin()
        } catch (cause) {
          error.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          loading.value = false
        }
      })

      async function save() {
        if (saving.value) return
        saving.value = true
        error.value = null
        try {
          await settings.save({
            ...stored.value,
            default_resolution: Number(resolution.value),
            default_model_path: String(modelPath.value).trim(),
            default_mv_model_path: String(mvModelPath.value).trim(),
            default_steps: Number(steps.value),
            default_guidance_scale: Number(guidance.value),
            default_octree_resolution: Number(octree.value),
            default_num_chunks: Number(numChunks.value),
            default_texture: Boolean(texture.value),
            default_texture_resolution: String(textureResolution.value),
            default_max_num_view: Number(maxNumView.value),
            default_face_count: Number(faceCount.value),
            default_remove_background: Boolean(removeBackground.value),
            default_output_format: outputFormat.value,

            hunyuan_mode: mode.value,
            hunyuan_server_url: String(serverUrl.value).trim(),
            hunyuan_api_key_env: String(apiKeyEnv.value).trim(),
            hunyuan_timeout: Number(timeout.value),
            hunyuan_transport: transport.value,
            hunyuan_poll_interval: Number(pollInterval.value),
            hunyuan_image_path: imagePathMode.value,
            hunyuan_subfolder: String(subfolder.value).trim(),
            hunyuan_mv_subfolder: String(mvSubfolder.value).trim(),
            hunyuan_texgen_path: String(texgenPath.value).trim(),
            hunyuan_device: device.value,
          })
          savedAt.value = new Date()
        } catch (cause) {
          error.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          saving.value = false
        }
      }

      async function checkServer() {
        if (checking.value) return
        checking.value = true
        health.value = null
        healthError.value = null
        try {
          const base = String(serverUrl.value).trim().replace(/\/+$/, '')
          const response = await fetch(`${base}/health`, { method: 'GET' })
          if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
          health.value = await response.json()
        } catch (cause) {
          healthError.value = cause instanceof Error ? cause.message : String(cause)
        } finally {
          checking.value = false
        }
      }

      const envState = computed(() => plugin.value?.env?.state ?? null)
      const envLabel = computed(() =>
        envState.value ? t(`environment.${envState.value}`) : t('environment.unknown'),
      )

      /** A figure in gigabytes, one decimal, in the language on screen (6.9 / 6,9). */
      const gb = (value) =>
        value.toLocaleString(i18n.locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

      /**
       * What /health said, as the two lines that actually decide a run: whether texturing
       * is possible at all, and how much of the card somebody else is holding. The server's
       * own README makes that gap the first thing to look at when a bake crawls.
       */
      const healthLines = computed(() => {
        const data = health.value
        if (!data) return []
        const lines = []
        const gpu = `${data.gpu_name ?? data.device ?? t('health.unknownDevice')} · vram_mode ${data.vram_mode ?? '?'}`
        lines.push(
          data.default_max_num_view ? `${gpu} · ${t('health.bakeViews', { count: data.default_max_num_view })}` : gpu,
        )
        if (Number.isFinite(data.vram_used_gb) && Number.isFinite(data.vram_total_gb)) {
          const others = Math.max(0, (data.vram_used_gb ?? 0) - (data.torch_reserved_gb ?? 0))
          lines.push(
            t('health.vram', {
              used: gb(data.vram_used_gb),
              total: gb(data.vram_total_gb),
              server: gb(data.torch_reserved_gb ?? 0),
              others: gb(others),
            }),
          )
        }
        lines.push(
          data.texture_available
            ? t('health.texturesAvailable', { count: data.queue_length ?? 0 })
            : t('health.texturesUnavailable', { reason: data.texture_unavailable_reason ?? t('health.noReason') }),
        )
        // What the Multiview → Mesh node depends on, and the one thing /health says that
        // this page cannot infer: the multi-view checkpoint is a separate ~4.6 GB download,
        // so a server without it refuses that node with a 409 rather than falling back.
        if (data.mv_available === false) {
          lines.push(t('health.mvUnavailable', { reason: data.mv_unavailable_reason ?? t('health.noReason') }))
        } else if (data.mv_available === true) {
          const available = t('health.mvAvailable', { model: data.default_shape_model ?? 'single' })
          lines.push(
            data.shape_model_on_gpu
              ? `${available} · ${t('health.onCard', { model: data.shape_model_on_gpu })}`
              : available,
          )
        }
        return lines
      })

      // §7: stack the field below its help when the plugin column, not the viewport, is narrow.
      const fieldRow = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-center gap-x-4 gap-y-2 py-2'

      const field = (key, control) => {
        const id = `hunyuan3d-setting-${key}`
        const choice = control.props.type === 'checkbox'
        const label = t(`${key}.label`)
        const hint = h('span', { id: `${id}-hint`, class: 'vxs-type-body block text-muted' }, t(`${key}.hint`))
        const namedControl = vue.cloneVNode(control, {
          id,
          'aria-labelledby': choice ? `${id}-label` : undefined,
          'aria-describedby': `${id}-hint`,
        })
        if (choice) {
          return h('label', { for: id, class: 'vxs-choice flex cursor-pointer items-start gap-4 py-2' }, [
            namedControl,
            h('span', [
              h('span', { id: `${id}-label`, class: 'vxs-type-label' }, label),
              hint,
            ]),
          ])
        }
        return h('div', { class: fieldRow }, [
          h('div', [
            h('label', { for: id, class: 'vxs-type-label' }, label),
            hint,
          ]),
          namedControl,
        ])
      }

      const number = (model, min, max, step) =>
        h('input', {
          type: 'number',
          min,
          max,
          step,
          value: model.value,
          onInput: (event) => (model.value = event.target.value),
          class: 'vxs-field w-full min-w-0 font-mono',
        })

      const text = (model, placeholder) =>
        h('input', {
          type: 'text',
          placeholder,
          value: model.value,
          onInput: (event) => (model.value = event.target.value),
          class: 'vxs-field w-full min-w-0 font-mono',
        })

      const select = (model, options) =>
        h(
          'select',
          {
            value: model.value,
            onChange: (event) => (model.value = event.target.value),
            class: 'vxs-field w-full min-w-0 font-mono',
          },
          options.map((option) => h('option', { value: option }, option)),
        )

      const checkbox = (model) =>
        h('input', {
          type: 'checkbox',
          checked: model.value,
          onChange: (event) => (model.value = event.target.checked),
          class: 'vxs-check mt-0.5',
        })

      const section = (title, blurb, children) =>
        h('section', { class: 'vxs-card rounded-lg p-4' }, [
          h('h2', { class: 'vxs-type-title mb-2' }, title),
          h('p', { class: 'vxs-type-body mb-3 text-muted' }, blurb),
          ...children,
        ])

      const saveRow = (announce = false) =>
        h('div', { class: 'mt-3 flex flex-wrap items-center gap-3' }, [
          h(
            'button',
            {
              type: 'button',
              class: 'vxs-btn vxs-btn--filled max-w-full',
              disabled: saving.value,
              'aria-busy': saving.value || undefined,
              onClick: save,
              style: { minWidth: 'min(100%, 11rem)' },
            },
            saving.value ? t('saving') : t('save'),
          ),
          h(
            'span',
            { class: 'vxs-type-body min-w-0 text-muted', role: announce ? 'status' : undefined },
            savedAt.value ? t('savedAt', { time: savedAt.value.toLocaleTimeString(i18n.locale.value) }) : '',
          ),
        ])

      // §7: keep the page scrollable while the form and its introduction share one readable column.
      const page = (children) =>
        h('div', { class: 'h-full min-w-0 overflow-auto' }, [
          h('div', { class: 'vxs-type-body mx-auto max-w-2xl space-y-5 p-pane wrap-anywhere' }, children),
        ])

      return () =>
        page([
          h('header', { class: 'space-y-2' }, [
            h('h1', { class: 'vxs-type-headline' }, t('title')),
            h('p', { class: 'vxs-type-body text-muted' }, t('intro')),
          ]),

          error.value
            ? h('p', { class: 'rounded-md border border-line px-3 py-2 text-danger', role: 'alert' }, error.value)
            : null,

          loading.value
            ? h('p', { class: 'vxs-type-body text-muted', role: 'status' }, t('loading'))
            : h('div', { class: 'space-y-5' }, [
                section(
                  t('defaults.title'),
                  t('defaults.blurb'),
                  [
                    field('defaults.outputFormat', select(outputFormat, FORMATS)),
                    field('defaults.resolution', number(resolution, 8, 200, 8)),
                    field('defaults.checkpoint', text(modelPath, 'tencent/Hunyuan3D-2.1')),
                    field('defaults.mvCheckpoint', text(mvModelPath, 'tencent/Hunyuan3D-2mv')),
                    field('defaults.steps', number(steps, 1, 100, 1)),
                    field('defaults.guidance', number(guidance, 0, 20, 0.5)),
                    field('defaults.octree', number(octree, 64, 512, 64)),
                    field('defaults.numChunks', number(numChunks, 1000, 200000, 1000)),
                    field('defaults.faceCount', number(faceCount, 1000, 500000, 1000)),
                    field('defaults.removeBackground', checkbox(removeBackground)),
                    field('defaults.texture', checkbox(texture)),
                    field('defaults.textureResolution', select(textureResolution, TEXTURE_RESOLUTIONS)),
                    field('defaults.bakeViews', number(maxNumView, 0, 9, 1)),
                    saveRow(true),
                  ],
                ),

                section(
                  'Hunyuan3D',
                  t('connection.blurb'),
                  [
                    field('connection.mode', select(mode, MODES)),

                    mode.value === 'server'
                      ? h('div', {}, [
                          field('connection.serverUrl', text(serverUrl, DEFAULT_SERVER_URL)),
                          field('connection.transport', select(transport, TRANSPORTS)),
                          field('connection.pollInterval', number(pollInterval, 0.5, 60, 0.5)),
                          field('connection.imagePath', select(imagePathMode, IMAGE_PATH_MODES)),
                          field('connection.apiKeyEnv', text(apiKeyEnv, 'HUNYUAN3D_API_KEY')),
                          field('connection.timeout', number(timeout, 30, 7200, 30)),

                          h('div', { class: 'mt-3 flex flex-wrap items-center gap-3' }, [
                            h(
                              'button',
                              {
                                type: 'button',
                                class: 'vxs-btn vxs-btn--outlined max-w-full',
                                disabled: checking.value,
                                'aria-busy': checking.value || undefined,
                                onClick: checkServer,
                                style: { minWidth: 'min(100%, 11rem)' },
                              },
                              checking.value ? t('connection.checking') : t('connection.check'),
                            ),
                            healthError.value
                              ? h('span', { class: 'vxs-type-body min-w-0 text-danger', role: 'alert' }, healthError.value)
                              : null,
                          ]),
                          h('div', { role: 'status' }, healthLines.value.length
                            ? h(
                                'pre',
                                {
                                  class: 'mt-2 rounded-md bg-inset p-3 font-mono whitespace-pre-wrap',
                                },
                                healthLines.value.join('\n'),
                              )
                            : null),
                        ])
                      : h('div', {}, [
                          field('connection.device', select(device, DEVICES)),
                          field('connection.subfolder', text(subfolder, '')),
                          field('connection.mvSubfolder', text(mvSubfolder, '')),
                          field('connection.texgenPath', text(texgenPath, '')),
                        ]),

                    saveRow(),
                  ],
                ),
              ]),

          section(t('environment.title'), t('environment.blurb'), [
            h(
              'p',
              { class: envState.value === 'failed' ? 'text-danger' : '' },
              rich(t('environment.status'), { state: h('span', { class: 'vxs-badge vxs-type-label inline-block rounded-full px-2' }, envLabel.value) }),
            ),
            envState.value === 'failed'
              ? [
                  plugin.value.env.error
                    ? h(
                        'pre',
                        {
                          class:
                            'mt-3 max-h-64 overflow-auto rounded-md bg-inset p-3 font-mono ' +
                            'whitespace-pre-wrap text-danger',
                        },
                        plugin.value.env.error,
                      )
                    : null,
                  h('p', { class: 'vxs-type-body mt-2 text-muted' }, t('environment.retry')),
                ]
              : null,
          ]),
        ])
    },
  })
}
