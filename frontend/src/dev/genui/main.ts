// Served by Vite at /genui-showcase.html in development. Not an SPA route or a build input.
if (import.meta.env.DEV) {
  void Promise.all([
    import('vue'),
    import('@/i18n'),
    import('./Showcase.vue'),
    import('allo-font/allo.css'),
    import('@/styles/index.css'),
  ]).then(async ([{ createApp }, { setLocale }, { default: Showcase }]) => {
    const query = new URLSearchParams(location.search)
    document.documentElement.dataset.theme = query.get('theme') === 'light' ? 'light' : 'dark'
    await setLocale(query.get('lang') === 'ru' ? 'ru' : 'en', false)
    createApp(Showcase).mount('#app')
  })
}
