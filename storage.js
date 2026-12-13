/* Native IndexedDB snapshot storage. No UI or domain dependencies. */
(() => {
  'use strict';
  const DB_VERSION = 1;
  const SCHEMA_VERSION = 1;
  const STORE = 'snapshots';
  const KEY = 'state';
  const LEGACY_KEY = 'moi-ritm-state-v1';
  class StorageConflictError extends Error {
    constructor() { super('State changed in another tab. Reload before saving.'); this.name = 'StorageConflictError'; }
  }
  function create({ environment }) {
    if (!['develop', 'production'].includes(environment)) throw new Error('Explicit storage environment required');
    let db;
    let revision = 0;
    const name = `my-rhythm-${environment}`;
    function open() {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, DB_VERSION);
        request.onupgradeneeded = event => {
          // Add future version steps here: if (event.oldVersion < 2) { ... }
          if (event.oldVersion < 1) request.result.createObjectStore(STORE);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Database upgrade blocked by another tab'));
        request.onsuccess = () => {
          db = request.result;
          db.onversionchange = () => { db.close(); db = null; };
          resolve();
        };
      });
    }
    function transaction(mode, action) {
      return new Promise((resolve, reject) => {
        if (!db) return reject(new Error('Database unavailable; reload the application'));
        const tx = db.transaction(STORE, mode);
        let result;
        let failure;
        tx.oncomplete = () => resolve(result);
        tx.onabort = tx.onerror = () => reject(failure || tx.error || new Error('Database transaction failed'));
        try { action(tx.objectStore(STORE), value => { result = value; }, error => { failure = error; tx.abort(); }); }
        catch (error) { failure = error; tx.abort(); }
      });
    }
    async function load() {
      await open();
      let record = await transaction('readonly', (store, done) => {
        const request = store.get(KEY); request.onsuccess = () => done(request.result);
      });
      if (!record) {
        // A failed legacy read/parse must never become an empty overwrite.
        const raw = localStorage.getItem(LEGACY_KEY);
        const legacy = raw === null ? null : JSON.parse(raw);
        if (legacy !== null && (typeof legacy !== 'object' || Array.isArray(legacy))) throw new Error('Invalid legacy state');
        record = await transaction('readwrite', (store, done) => {
          const request = store.get(KEY);
          request.onsuccess = () => {
            if (request.result) return done(request.result);
            const initial = { schemaVersion: SCHEMA_VERSION, revision: 0, state: legacy, migratedFromLocalStorage: raw !== null, initializedAt: Date.now() };
            store.put(initial, KEY); done(initial);
          };
        });
      }
      if (record.schemaVersion !== SCHEMA_VERSION) throw new Error('Unsupported state schema version');
      revision = record.revision;
      return record.state;
    }
    async function save(state) {
      const snapshot = structuredClone(state);
      const expected = revision;
      const next = await transaction('readwrite', (store, done, abort) => {
        const request = store.get(KEY);
        request.onsuccess = () => {
          const current = request.result;
          if (!current || current.revision !== expected) return abort(new StorageConflictError());
          const record = { ...current, state: snapshot, revision: expected + 1, updatedAt: Date.now() };
          store.put(record, KEY); done(record.revision);
        };
      });
      revision = next;
      return next;
    }
    return { load, save, close: () => db?.close(), name };
  }
  globalThis.RhythmStorage = { create, DB_VERSION, SCHEMA_VERSION, StorageConflictError };
})();
