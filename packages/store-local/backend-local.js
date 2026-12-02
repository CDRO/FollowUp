/* FollowUp – lokales Backend: SQLite im Browser (sql.js) über packages/data/db.js. Kopie von
   vendor/nonotes/packages/store-local/backend-local.js (NoNotes v4.8.0), angepasst: unsere Namen, kein Sonderfall titleIndex,
   die Angabe actor für das Backend eines Agenten. Die Datenbank wird über getDb() geholt, weil die Hülle sie austauschen kann. */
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
        // actor (wahlweise): { agent: true, name } – das Backend eines Agenten; db.js setzt für ihn die Regeln des Boards hart durch
        const result = options.actor ? DB.withActor(options.actor, () => fn(getDb(), ...args)) : fn(getDb(), ...args);
        if (mutating && onChange) onChange(name);
        return result;
      };
    }
    return backend;
  }

  global.FollowUpBackendLocal = { create };
})(typeof window !== 'undefined' ? window : globalThis);
