const message = new URLSearchParams(location.search).get('message') || '';
// The native shell supplies a localized status, never HTML or a progress percentage.
document.documentElement.lang = /[\u0400-\u04ff]/u.test(message) ? 'ru' : 'en';
document.getElementById('status').textContent = message;
