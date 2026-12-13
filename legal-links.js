(() => {
  const copy = {
    ru: ['Мой ритм — личный планировщик задач и времени с локальным хранением и необязательной синхронизацией Google Drive.', 'Конфиденциальность', 'Условия использования'],
    uk: ['Мій ритм — особистий планувальник завдань і часу з локальним зберіганням та необов’язковою синхронізацією Google Drive.', 'Приватність', 'Умови використання'],
    en: ['My Rhythm is a personal task and time planner with local storage and optional Google Drive synchronization.', 'Privacy Policy', 'Terms of Use']
  };
  function update() {
    const lang = copy[document.documentElement.lang] ? document.documentElement.lang : 'ru';
    document.getElementById('appDescription').textContent = copy[lang][0];
    ['privacy', 'terms'].forEach((name, i) => { const link = document.getElementById(`${name}Link`); link.textContent = copy[lang][i + 1]; link.href = `${name}.html?lang=${lang}`; });
  }
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] }); update();
})();
