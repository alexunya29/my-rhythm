(() => {
  const environment = document.currentScript.dataset.storageEnvironment;
  let prompt;
  const button = document.getElementById('installButton');
  const labels = {
    ru: ['Установить приложение', 'Доступно обновление. Применить сейчас? Вкладки приложения будут перезагружены.'],
    uk: ['Встановити застосунок', 'Доступне оновлення. Застосувати зараз? Вкладки застосунку буде перезавантажено.'],
    en: ['Install app', 'An update is available. Apply now? App tabs will reload.']
  };
  const text = () => labels[document.documentElement.lang] || labels.ru;
  const label = () => { button.textContent = text()[0]; };
  label();
  new MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); prompt = event; button.hidden = false; });
  button.addEventListener('click', async () => {
    if (!prompt) return;
    await prompt.prompt(); await prompt.userChoice; prompt = null; button.hidden = true;
  });
  window.addEventListener('appinstalled', () => { prompt = null; button.hidden = true; });
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  let refreshing = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    if (!window.rhythmFlushStorage || !await window.rhythmFlushStorage()) { refreshing = false; return; }
    location.reload();
  });
  navigator.serviceWorker.register(`./sw.js?environment=${environment}`, { scope: './', updateViaCache: 'none' }).then(registration => {
    const offer = () => {
      if (registration.waiting && navigator.serviceWorker.controller && confirm(text()[1])) registration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
    };
    offer();
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'installed') offer(); });
    });
  }).catch(error => console.error('PWA registration failed', error));
})();
