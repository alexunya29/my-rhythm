/* Optional cloud transport. IndexedDB remains the authoritative local store. */
(() => {
  'use strict';
  const CLIENT_ID = '915244587957-nbl0lpigfoefafpcsroue4l6bvbh3i23.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const $ = id => document.getElementById(id);
  let token = '', expires = 0, fileId = '', baseline = '', busy = false, client, timer, generation = 0;
  let gisPromise;
  let importPaused = false;
  window.rhythmDrive = { pauseForImport: async () => {
    importPaused = true;
    while (busy) await new Promise(resolve => setTimeout(resolve, 50));
    status('Импорт: автосинхронизация приостановлена. Переподключите Drive для согласования.');
  } };
  const status = text => { $('driveStatus').textContent = text; };
  const ready = () => { if (!window.rhythmData) throw new Error('Локальное хранилище ещё не готово'); return window.rhythmData; };
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
    return value;
  }
  async function hash(value) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical(value))));
    return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
  }
  const baseKey = () => `my-rhythm-drive-base:shared:${fileId}`;
  function mark(value) { baseline = value; localStorage.setItem(baseKey(), value); }
  async function request(url, options = {}) {
    if (!token || Date.now() >= expires) { token = ''; throw new Error('Требуется повторное подключение Google Drive'); }
    const response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, ...options.headers }, signal: AbortSignal.timeout(30000) });
    if (response.status === 401) { token = ''; expires = 0; throw new Error('Срок авторизации истёк. Подключите Google Drive повторно.'); }
    if (response.status === 412) throw new Error('Конфликт: облачный файл изменён. Ничего не перезаписано.');
    if (!response.ok) throw new Error(`Google Drive: HTTP ${response.status}`);
    return response;
  }
  async function list(q) {
    const params = new URLSearchParams({ q, fields: 'files(id,name),nextPageToken', pageSize: '100' });
    const result = await (await request(`${API}?${params}`)).json();
    if (result.nextPageToken || result.files.length > 1) throw new Error('Найдено несколько облачных копий. Синхронизация остановлена; проверьте папку My Rhythm.');
    return result.files[0];
  }
  async function createFile(metadata, content) {
    if (content === undefined) return (await request(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(metadata) })).json();
    const boundary = `rhythm_${crypto.randomUUID()}`;
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${metadata.mimeType || 'application/json'}\r\n\r\n${typeof content === 'string' ? content : JSON.stringify(content)}\r\n--${boundary}--`;
    return (await request(`${UPLOAD}?uploadType=multipart`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body })).json();
  }
  function envelope(state) { return { format: 'my-rhythm', schemaVersion: 1, state }; }
  async function discover() {
    let root = await list("trashed=false and 'root' in parents and mimeType='application/vnd.google-apps.folder' and name='My Rhythm'");
    if (!root) root = await createFile({ name: 'My Rhythm', parents: ['root'], mimeType: 'application/vnd.google-apps.folder' });
    const readmeText = 'My Rhythm — резервные копии / application backups\n\nRU: state.json внутри этой папки содержит полное состояние планировщика: задачи, покупки, идеи, цели, даты и настройки. Облачная копия единая для всех версий приложения. Не изменяйте и не удаляйте файл вручную: это может нарушить синхронизацию. Используйте экспорт/импорт приложения. Не публикуйте личные данные в GitHub.\n\nEN: state.json in this folder contains the complete planner state: tasks, purchases, ideas, goals, dates and settings. All app versions share this cloud copy. Manual editing or deletion may disrupt synchronization. Use app export/import tools. Never publish private data to GitHub.\n';
    const readme = await list(`trashed=false and name='README.txt' and '${root.id}' in parents`);
    if (!readme) await createFile({ name: 'README.txt', parents: [root.id], mimeType: 'text/plain' }, readmeText);
    else {
      const current = await request(`${API}/${encodeURIComponent(readme.id)}?alt=media`);
      const etag = current.headers.get('ETag');
      if (await current.text() !== readmeText && etag) await request(`${UPLOAD}/${encodeURIComponent(readme.id)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'text/plain; charset=UTF-8', 'If-Match': etag }, body: readmeText });
    }
    let file = await list(`trashed=false and name='state.json' and '${root.id}' in parents`);
    const legacyFolder = await list(`trashed=false and '${root.id}' in parents and mimeType='application/vnd.google-apps.folder' and name='develop'`);
    const legacy = legacyFolder && await list(`trashed=false and name='state.json' and '${legacyFolder.id}' in parents`);
    if (file && legacy) throw new Error('В My Rhythm и develop найдены две копии state.json. Перенос остановлен без перезаписи; сохраните и согласуйте обе копии.');
    if (!file && legacy) {
      const content = await (await request(`${API}/${encodeURIComponent(legacy.id)}?alt=media`)).json();
      if (content.format !== 'my-rhythm' || content.schemaVersion !== 1 || !content.state) throw new Error('Несовместимый старый файл Drive');
      // Move the existing ID, preserving content and revisions. Never delete or recreate it.
      await request(`${API}/${encodeURIComponent(legacy.id)}?addParents=${root.id}&removeParents=${legacyFolder.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      file = legacy;
    }
    let created = false;
    if (!file) {
      if (!await ready().flush()) throw new Error('Локальные данные не сохранены');
      const state = ready().read();
      file = await createFile({ name: 'state.json', mimeType: 'application/json', parents: [root.id] }, envelope(state));
      fileId = file.id; mark(await hash(state)); created = true;
    }
    fileId = file.id;
    baseline = localStorage.getItem(baseKey()) || '';
    return created;
  }
  async function synchronize(first = false) {
    if (busy || !token || importPaused) return;
    if (!navigator.onLine) { status('Офлайн — данные сохраняются локально'); return; }
    busy = true;
    const session = generation;
    try {
      if (!navigator.locks) throw new Error('Для безопасной синхронизации нужен браузер с Web Locks (Chrome/Edge).');
      await navigator.locks.request('my-rhythm-drive:shared', async () => {
        if (session !== generation) return;
        if (!await ready().flush()) throw new Error('Не удалось сохранить локальные изменения');
        if (!fileId && await discover()) { status('Папка и облачная копия созданы'); return; }
        const snapshot = ready().read(), expected = JSON.stringify(snapshot), localHash = await hash(snapshot);
        const response = await request(`${API}/${encodeURIComponent(fileId)}?alt=media`);
        const etag = response.headers.get('ETag');
        const remote = await response.json();
        if (remote.format !== 'my-rhythm' || remote.schemaVersion !== 1 || !remote.state) throw new Error('Несовместимый облачный файл');
        const remoteHash = await hash(remote.state);
        if (session !== generation) return;
        if (localHash === remoteHash) { mark(localHash); status('Данные синхронизированы'); return; }
        if (!baseline) {
          status('Найдены облачные данные. Для восстановления подтвердите замену локальной копии.');
          if (first && confirm('Восстановить данные Google Drive на этом устройстве? Текущие локальные данные будут сохранены в отдельную резервную копию.')) {
            localStorage.setItem(`my-rhythm-before-restore:${ready().environment}:${Date.now()}`, expected);
            await ready().replace(remote.state, expected); mark(remoteHash); status('Облачные данные восстановлены');
          }
          return;
        }
        if (localHash !== baseline && remoteHash !== baseline) throw new Error('Конфликт: данные изменились и здесь, и в облаке. Автоматическая перезапись отключена.');
        if (remoteHash !== baseline) {
          await ready().replace(remote.state, expected); mark(remoteHash); status('Изменения загружены из Google Drive'); return;
        }
        if (!etag) throw new Error('Google Drive не предоставил ETag. Безопасная запись остановлена.');
        await request(`${UPLOAD}/${encodeURIComponent(fileId)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': etag }, body: JSON.stringify(envelope(snapshot)) });
        mark(localHash); status('Изменения отправлены в Google Drive');
      });
    } catch (error) { console.error('Drive sync:', error); status(error.message); }
    finally { busy = false; }
  }
  function loadGIS() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    if (!navigator.onLine) return Promise.reject(new Error('Для подключения Google нужен интернет'));
    if (!gisPromise) gisPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = 'https://accounts.google.com/gsi/client'; script.async = true;
      script.onload = resolve; script.onerror = () => { gisPromise = null; script.remove(); reject(new Error('Не удалось загрузить Google Identity Services')); };
      document.head.append(script);
    });
    return gisPromise;
  }
  // Load on demand, then require a fresh click to preserve the popup user gesture.
  $('driveConnect').addEventListener('click', () => {
    try {
      ready();
      if (!window.google?.accounts?.oauth2) { loadGIS().then(() => status('Google готов. Нажмите «Подключить Google Drive» ещё раз.')).catch(error => status(error.message)); return; }
      generation++; importPaused = false; token = ''; fileId = ''; baseline = ''; clearInterval(timer);
      client = google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE,
        error_callback: error => status(`Авторизация отменена: ${error.type}`),
        callback: result => {
          if (result.error || !google.accounts.oauth2.hasGrantedAllScopes(result, SCOPE)) { status('Доступ Google Drive не предоставлен'); return; }
          token = result.access_token; expires = Date.now() + (Number(result.expires_in) - 60) * 1000;
          $('driveSync').hidden = false; $('driveDisconnect').hidden = false;
          synchronize(true); timer = setInterval(() => synchronize(), 60000);
        }
      });
      client.requestAccessToken({ prompt: 'select_account' });
    } catch (error) { status(error.message); }
  });
  $('driveSync').addEventListener('click', () => synchronize(true));
  $('driveDisconnect').addEventListener('click', () => {
    generation++; clearInterval(timer); const oldToken = token; token = ''; expires = 0; fileId = ''; baseline = ''; client = null;
    $('driveSync').hidden = true; $('driveDisconnect').hidden = true; status('Аккаунт отключён. Локальные и облачные данные сохранены.');
    if (oldToken) google.accounts.oauth2.revoke(oldToken, () => {});
  });
  window.addEventListener('online', () => synchronize());
})();
