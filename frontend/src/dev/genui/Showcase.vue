<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'

import GenUiResponse from '@/components/chat/GenUiResponse.vue'
import { createTranslator, locale, setLocale } from '@/i18n'

import { fallbackFixtures, galleryText, replaySnapshots } from './fixtures'

// Only the workbench controls are localized here. The example transcript is assistant data;
// the messages inside GenUiResponse still use the Studio's production locales.
const t = createTranslator({
  en: {
    eyebrow: 'Studio development · Assistant preview',
    title: 'GenUI Showcase',
    intro: 'One assistant message, all registered components. Try the controls, step through incoming chunks, or inspect rejected fences. No project, provider or backend is used.',
    theme: 'Use {theme} theme', light: 'light', dark: 'dark', switchLanguage: 'Русский',
    navigation: 'Showcase sections',
    gallery: 'Component gallery', galleryHint: 'A completed response with prose, an ordinary code fence and three independent GenUI blocks.',
    replay: 'Chunk replay', replayHint: 'Advance snapshots by hand. After the card appears, change Testers before advancing again to check that local edits survive.',
    restart: 'Restart replay', next: 'Next chunk', step: 'Chunk {index} of {total}: {stage}',
    draft: 'Suggested draft (not sent):',
    stages: {
      0: 'prose', 1: 'split opener', 2: 'recognized fence, partial body', 3: 'split closer',
      4: 'complete fence, live controls', 5: 'trailing prose', 6: 'later fallback and end of reply',
    },
    fallbacks: 'Fallbacks', fallbackHint: 'Rejected or interrupted blocks show notices instead of raw JSON. Each case below is a separate response.',
    cases: {
      malformed: 'Malformed JSON', 'unknown-version': 'Unsupported version', 'invalid-document': 'Invalid component',
      'over-budget': 'Payload over the byte limit', unclosed: 'Unclosed fence at end of reply', cancelled: 'Reply cancelled midway',
    },
  },
  ru: {
    eyebrow: 'Разработка Studio · Просмотр ответа ассистента',
    title: 'Демонстрация GenUI',
    intro: 'Одно сообщение ассистента со всеми зарегистрированными компонентами. Попробуйте элементы управления, загрузку по частям и обработку неверных блоков. Проект, провайдер и сервер не используются.',
    theme: 'Тема: {theme}', light: 'светлая', dark: 'тёмная', switchLanguage: 'English',
    navigation: 'Разделы демонстрации',
    gallery: 'Галерея компонентов', galleryHint: 'Завершённый ответ с текстом, обычным блоком кода и тремя независимыми блоками GenUI.',
    replay: 'Загрузка по частям', replayHint: 'Добавляйте фрагменты вручную. Когда появится карточка, измените Testers перед добавлением следующего фрагмента, чтобы проверить сохранение локальных правок.',
    restart: 'Начать заново', next: 'Следующий фрагмент', step: 'Фрагмент {index} из {total}: {stage}',
    draft: 'Предложенный черновик (не отправлен):',
    stages: {
      0: 'текст', 1: 'незаконченная открывающая строка', 2: 'блок распознан, получена часть данных',
      3: 'незаконченная закрывающая строка', 4: 'блок завершён, элементы доступны', 5: 'текст после блока',
      6: 'уведомление о другом блоке и конец ответа',
    },
    fallbacks: 'Неверные блоки', fallbackHint: 'Вместо исходного JSON показаны уведомления. Каждый пример ниже — отдельный ответ.',
    cases: {
      malformed: 'Некорректный JSON', 'unknown-version': 'Неподдерживаемая версия', 'invalid-document': 'Недопустимый компонент',
      'over-budget': 'Превышен размер данных в байтах', unclosed: 'Незакрытый блок в конце ответа', cancelled: 'Получение ответа отменено',
    },
  },
})

const theme = ref(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
const nextTheme = computed(() => theme.value === 'light' ? 'dark' : 'light')
const step = ref(0)
const attempt = ref(0)
const galleryDraft = ref('')
const replayDraft = ref('')
const finalStep = replaySnapshots.length - 1

watchEffect(() => { document.documentElement.dataset.theme = theme.value })
watchEffect(() => { document.title = t('title') })

function restart() {
  step.value = 0
  replayDraft.value = ''
  attempt.value++
}
</script>

<template>
  <main class="showcase">
    <header class="showcase-header">
      <div>
        <p class="showcase-eyebrow">{{ t('eyebrow') }}</p>
        <h1>{{ t('title') }}</h1>
      </div>
      <p class="showcase-description">{{ t('intro') }}</p>
      <div class="showcase-controls">
        <button class="vxs-btn vxs-btn--outlined" type="button" data-test="theme" @click="theme = nextTheme">
          {{ t('theme', { theme: t(nextTheme) }) }}
        </button>
        <button
          class="vxs-btn vxs-btn--outlined" type="button" data-test="language"
          :lang="locale === 'en' ? 'ru' : 'en'" @click="setLocale(locale === 'en' ? 'ru' : 'en', false)"
        >{{ t('switchLanguage') }}</button>
      </div>
      <nav class="showcase-controls showcase-nav" :aria-label="t('navigation')">
        <a href="#gallery">{{ t('gallery') }}</a>
        <a href="#replay">{{ t('replay') }}</a>
        <a href="#fallbacks">{{ t('fallbacks') }}</a>
      </nav>
    </header>

    <section id="gallery" class="showcase-section" aria-labelledby="gallery-title">
      <h2 id="gallery-title">{{ t('gallery') }}</h2>
      <p class="showcase-description">{{ t('galleryHint') }}</p>
      <div class="showcase-response">
        <GenUiResponse :text="galleryText" can-suggest-message @user-action="galleryDraft = $event.text" />
        <div role="status" data-test="gallery-draft">
          <p v-if="galleryDraft" class="showcase-draft">{{ t('draft') }} {{ galleryDraft }}</p>
        </div>
      </div>
    </section>

    <section id="replay" class="showcase-section" aria-labelledby="replay-title">
      <h2 id="replay-title">{{ t('replay') }}</h2>
      <p class="showcase-description">{{ t('replayHint') }}</p>
      <div class="showcase-controls">
        <button class="vxs-btn vxs-btn--outlined" type="button" data-test="replay-restart" @click="restart">
          {{ t('restart') }}
        </button>
        <button
          class="vxs-btn vxs-btn--tonal" type="button" data-test="replay-next"
          :aria-disabled="step === finalStep" @click="step < finalStep && step++"
        >{{ t('next') }}</button>
      </div>
      <p role="status" class="showcase-description" data-test="replay-step">
        {{ t('step', { index: step + 1, total: replaySnapshots.length, stage: t(`stages.${step}`) }) }}
      </p>
      <div class="showcase-response">
        <GenUiResponse
          :key="attempt" :text="replaySnapshots[step]" :streaming="step < finalStep"
          can-suggest-message @user-action="replayDraft = $event.text"
        />
        <div role="status" data-test="replay-draft">
          <p v-if="replayDraft" class="showcase-draft">{{ t('draft') }} {{ replayDraft }}</p>
        </div>
      </div>
    </section>

    <section id="fallbacks" class="showcase-section" aria-labelledby="fallback-title">
      <h2 id="fallback-title">{{ t('fallbacks') }}</h2>
      <p class="showcase-description">{{ t('fallbackHint') }}</p>
      <div class="showcase-cases">
        <div v-for="fixture in fallbackFixtures" :key="fixture.id" :data-test="fixture.id" class="showcase-response">
          <h3>{{ t(`cases.${fixture.id}`) }}</h3>
          <GenUiResponse :text="fixture.text" :cancelled="fixture.id === 'cancelled'" />
        </div>
      </div>
    </section>
  </main>
</template>

<style>
body:has(.showcase) {
  overflow: auto;
  background: var(--vxs-bg-canvas);
}
</style>

<style scoped>
.showcase {
  inline-size: min(100%, 68rem);
  margin-inline: auto;
  padding: clamp(1rem, 4vw, 2.5rem);
  display: grid;
  gap: var(--vxs-space-6);
}
.showcase-header, .showcase-section, .showcase-cases {
  display: grid;
  gap: var(--vxs-space-3);
  min-inline-size: 0;
}
.showcase-header { padding-block: var(--vxs-space-4); }
.showcase-section { scroll-margin-block-start: var(--vxs-space-4); }
.showcase h1, .showcase h2, .showcase h3 { margin: 0; line-height: 1.2; }
.showcase h1 { font-size: clamp(2rem, 4vw, 3.25rem); font-weight: 650; }
.showcase h2 { font-size: 1.5rem; font-weight: 620; }
.showcase-response > h3 { font-size: 1rem; font-weight: 620; margin-block-end: var(--vxs-space-2); }
.showcase-eyebrow, .showcase-description { margin: 0; color: var(--vxs-text-secondary); }
.showcase-eyebrow { color: var(--vxs-control-primary); font-weight: 600; }
.showcase-description { max-inline-size: 65ch; }
.showcase-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--vxs-space-2) var(--vxs-space-3);
}
.showcase-nav a {
  color: var(--vxs-control-primary);
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
.showcase-response {
  min-inline-size: 0;
  padding: clamp(0.75rem, 2.8vw, 1.25rem);
  border: 1px solid var(--vxs-border);
  border-radius: var(--vxs-radius-lg);
  background: var(--vxs-bg-inset);
}
.showcase-draft {
  margin: var(--vxs-space-3) 0 0;
  padding: var(--vxs-space-3);
  border-radius: var(--vxs-radius-md);
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  overflow-wrap: anywhere;
}
</style>
