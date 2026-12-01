/* FollowUp – lokales Backend: SQLite im Browser (sql.js) über packages/data/db.js. Kopie von
   vendor/nonotes/packages/store-local/backend-local.js (NoNotes v4.8.0), angepasst: unsere Namen, kein Sonderfall titleIndex,
   Ergebnisse als Kopie (JSON-tauglich). Die Datenbank wird über getDb() geholt, weil die Hülle sie austauschen kann. */
(function (global) {
  'use strict';

  function create(options) {
    const DB = global.FollowUpDB;
    const C = global.FollowUpBackend;
    const getDb = options.getDb;
    const onChange = options.onChange;
    const backend = { id: 'local', capabilities: { files: true } };
    for (const name of C.METHODS) {
      const fn = DB[name];
      if (typeof fn !== 'function') throw new Error(`Backend-Methode ohne Entsprechung in db.js: ${name}`); // i18n-ignore
      const mutating = C.MUTATING.has(name);
      backend[name] = async (...args) => {
        const result = fn(getDb(), ...args);
        if (mutating && onChange) onChange(name);
        return result;
      };
    }
    return backend;
  }

  global.FollowUpBackendLocal = { create };
})(typeof window !== 'undefined' ? window : globalThis);
