(() => {
  'use strict';
  const copy = {
    ru: ['Экспорт данных','Импорт данных','Заменить текущие данные выбранной резервной копией? Перед заменой будет сохранена локальная копия.', 'Экспорт подготовлен','Импорт завершён. Google Drive приостановлен; подключите его повторно для согласования.', 'Ошибка: ', 'Хранилище ещё не готово', 'Несовместимая или повреждённая резервная копия'],
    uk: ['Експорт даних','Імпорт даних','Замінити поточні дані вибраною резервною копією? Перед заміною буде збережено локальну копію.', 'Експорт підготовлено','Імпорт завершено. Google Drive призупинено; підключіть його повторно для узгодження.', 'Помилка: ', 'Сховище ще не готове', 'Несумісна або пошкоджена резервна копія'],
    en: ['Export data','Import data','Replace current data with this backup? A local backup will be saved first.', 'Export prepared','Import complete. Google Drive is paused; reconnect to reconcile data.', 'Error: ', 'Storage is not ready', 'Incompatible or invalid backup']
  };
  const text = () => copy[document.documentElement.lang] || copy.ru;
  const $ = id => document.getElementById(id);
  const status = value => { $('backupStatus').textContent = value; };
  const ready = () => { if (!window.rhythmData) throw new Error(text()[6]); return window.rhythmData; };
  function validate(data, environment) {
    const fail = () => { throw new Error(text()[7]); };
    if (!data || data.format !== 'my-rhythm' || data.schemaVersion !== 1 || data.environment !== environment || !Number.isFinite(Date.parse(data.createdAt))) fail();
    const state = data.state;
    if (!state || typeof state !== 'object' || Array.isArray(state)) fail();
    for (const key of ['tasks','purchases','ideas','dateEvents','goals','areas','topics']) {
      if (!Array.isArray(state[key])) fail();
      const ids = new Set();
      for (const item of state[key]) {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || ids.has(item.id)) fail();
        ids.add(item.id);
        if (typeof item[['areas','topics'].includes(key) ? 'name' : 'title'] !== 'string') fail();
      }
    }
    if (!state.profile || !Array.isArray(state.profile.workDays) || !state.dates || !Array.isArray(state.dates.countries) || !Array.isArray(state.enabledSystems)) fail();
    if (!['ru','uk','en'].includes(state.language)) fail();
    // Reject prototype keys at every depth before normalization/merging.
    const inspect = value => { if (!value || typeof value !== 'object') return; for (const key of Object.keys(value)) { if (['__proto__','constructor','prototype'].includes(key)) fail(); inspect(value[key]); } };
    inspect(state);
    return state;
  }
  const envelope = state => ({ format: 'my-rhythm', schemaVersion: 1, environment: ready().environment, createdAt: new Date().toISOString(), state });
  function download(data, prefix) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `${prefix}-${data.environment}-${data.createdAt.replace(/[:.]/g,'-')}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const label = () => { $('backupExport').textContent = text()[0]; $('backupImport').textContent = text()[1]; };
  new MutationObserver(label).observe(document.documentElement,{attributes:true,attributeFilter:['lang']}); label();
  $('backupExport').addEventListener('click', async () => {
    try { const data = ready(); if (!await data.flush()) throw new Error('Local save failed'); download(envelope(data.read()), 'my-rhythm'); status(text()[3]); }
    catch(error) { status(text()[5]+error.message); }
  });
  $('backupImport').addEventListener('click', () => { $('backupFile').value=''; $('backupFile').click(); });
  $('backupFile').addEventListener('change', async () => {
    const file = $('backupFile').files[0]; if (!file) return;
    $('backupImport').disabled = true;
    try {
      const data = ready();
      if (file.size > 25 * 1024 * 1024) throw new Error(text()[7]);
      const state = validate(JSON.parse(await file.text()), data.environment);
      if (!confirm(text()[2])) return;
      await window.rhythmDrive?.pauseForImport();
      if (!await data.flush()) throw new Error('Local save failed');
      const before = data.read(), expected = JSON.stringify(before), backup = envelope(before);
      // Durable backup is mandatory: a quota error aborts import before replacement.
      localStorage.setItem(`my-rhythm-before-import:${data.environment}:${Date.now()}`, JSON.stringify(backup));
      download(backup,'my-rhythm-before-import');
      await data.replace(state, expected);
      status(text()[4]);
    } catch(error) { status(text()[5]+error.message); }
    finally { $('backupImport').disabled = false; }
  });
})();
