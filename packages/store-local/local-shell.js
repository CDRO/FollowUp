/* FollowUp – lokale Hülle: alles, was zur Ausprägung «lokal» gehört. Muster: vendor/nonotes/packages/store-local/local-shell.js
   (Speichern in Browser-Kopie und Datei, Wiederverbinden, Änderungen von aussen, Tabs), neu geschrieben für «eine Datei = ein Board».

   - Backend beschaffen (start): Browser-Kopie laden oder ein leeres Board anlegen, gemerkte Datei wieder verbinden.
   - Sichern: 600 ms nach der letzten Änderung in die Browser-Kopie (IndexedDB) und, falls verbunden, in die Datei.
   - Datensicherheit: vor jedem Schreiben der Datei wird ihr Inhalt mit dem verglichen, was diese Seite zuletzt gelesen oder
     geschrieben hat (Prüfsumme). Ist sie anders, wird nicht überschrieben, sondern gefragt. Was sich nicht öffnen lässt,
     ersetzt nie das offene Board. Vor jedem Ersetzen bleibt eine Sicherung im Browser.
   - Ein anderes Board lesen, um seine Struktur zu übernehmen (readStructureFile): nur lesen, die Datei bleibt, wie sie ist.

   Die Oberfläche gibt über host nur Rückrufe: onState(), renderAll(), showBanner(id, text, actions, kind), hideBanner(id),
   confirm(text, okLabel) → Promise<boolean>, notify(text). */
(function (global) {
  'use strict';

  const { t } = global.NoNotesI18n;
  const SAVE_DELAY = 600;
  const WATCH_INTERVAL = 4000;

  /** Prüfsumme über Bytes (FNV-1a, 32 Bit) mit der Länge: erkennt, ob eine Datei noch den bekannten Stand hat. */
  function hashBytes(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16) + ':' + bytes.length;
  }

  function create(host) {
    const S = global.FollowUpStorage;
    const DB = global.FollowUpDB;
    const store = S.browserStore;
    const FA = S.fileAccess;
    const AREA = S.MAIN_AREA;
    const tabId = Math.random().toString(36).slice(2);

    let SQL = null;
    let db = null;
    let handle = null;      // verbundene Datei (Schreibrecht erteilt)
    let pending = null;     // gemerkte Datei, die noch einen Klick braucht
    let fileHash = null;    // Prüfsumme des Dateiinhalts, den diese Seite zuletzt gelesen oder geschrieben hat
    let unsaved = false;    // Änderungen, die noch nicht in der Browser-Kopie liegen
    let dirty = false;      // die Browser-Kopie ist der Datei voraus
    let saving = false;
    let error = '';
    let conflict = false;   // Datei von aussen geändert, hier Ungespeichertes: wartet auf eine Wahl
    let timer = null;
    let chain = Promise.resolve();
    let channel = null;
    let input = null;

    const AUTHOR_KEY = 'followup.author';
    /** «Dein Name» dieses Browsers: steht im Verlauf neben den Änderungen. */
    function author() { try { return global.localStorage.getItem(AUTHOR_KEY) || ''; } catch (e) { return ''; } }
    function setAuthor(name) { try { global.localStorage.setItem(AUTHOR_KEY, String(name || '').trim().slice(0, 80)); } catch (e) { /* gilt dann für nichts */ } }
    DB.configure({ author });

    const backend = global.FollowUpBackendLocal.create({ getDb: () => db, onChange });

    /** Das Backend für einen Agenten in der Seite (WebMCP): dieselbe Datenbank, dasselbe Sichern, aber als Agent – die
     *  Datenschicht setzt für ihn Verträge und Regeln des Boards hart durch, und im Verlauf steht «<Dein Name> (Agent)». */
    function agentBackend() {
      const actor = { agent: true, get name() { return global.FollowUpAgent.actorName(author()); } };
      return global.FollowUpBackendLocal.create({ getDb: () => db, onChange, actor });
    }
    const changed = () => { if (host.onState) host.onState(); };
    const fileBacked = () => !!(handle || pending);
    const syncRecord = mirrorHash => ({ fileHash, mirrorHash, dirty: dirty && fileBacked(), at: new Date().toISOString() });

    function onChange() {
      unsaved = true;
      if (fileBacked()) dirty = true;
      changed();
      clearTimeout(timer);
      timer = setTimeout(() => { flush(); }, SAVE_DELAY);
    }

    /** Sichert jetzt (Browser-Kopie und Datei), nacheinander mit allem, was schon läuft. */
    function flush() {
      clearTimeout(timer);
      timer = null;
      chain = chain.then(saveNow, saveNow);
      return chain;
    }

    async function saveNow() {
      if (!db || (!unsaved && !(dirty && handle && !conflict))) return;
      saving = true;
      changed();
      try {
        const bytes = DB.exportBytes(db);
        const mirrorHash = hashBytes(bytes);
        if (unsaved) {
          unsaved = false;
          await store.saveDb(bytes, AREA, syncRecord(mirrorHash));
          if (channel) channel.postMessage({ type: 'saved', tab: tabId });
        }
        if (handle && dirty && !conflict) await writeFile(bytes, mirrorHash);
        error = '';
        host.hideBanner('save');
      } catch (e) {
        error = e && e.message ? String(e.message) : t('Unbekannter Fehler');
        host.showBanner('save', t('Speichern fehlgeschlagen: {grund}', { grund: error }), [{ label: t('Erneut versuchen'), run: () => { unsaved = true; return flush(); } }], 'error');
      } finally {
        saving = false;
        changed();
      }
    }

    /** Schreibt die Datei, wenn sie noch den bekannten Stand hat. Sonst: fragen (Konflikt). */
    async function writeFile(bytes, mirrorHash) {
      if (fileHash !== null) {
        const current = await FA.read(handle);
        if (hashBytes(current) !== fileHash) { showConflict(); return; }
      }
      await FA.write(handle, bytes, { verify: true });
      fileHash = mirrorHash;
      dirty = false;
      await store.saveSync(AREA, syncRecord(mirrorHash));
    }

    function showConflict() {
      conflict = true;
      host.showBanner('external', t('Die Datei «{datei}» wurde von aussen geändert, und hier gibt es Änderungen, die noch nicht in der Datei stehen.', { datei: handle.name }), [
        { label: t('Datei laden'), run: () => resolveConflict(false) },
        { label: t('Meine Fassung speichern'), run: () => resolveConflict(true) },
      ], 'error');
    }

    /** keepMine: die Datei mit dem offenen Board überschreiben; sonst die Datei laden (das offene Board bleibt als Sicherung). */
    async function resolveConflict(keepMine) {
      const bytes = await FA.read(handle);
      if (keepMine) {
        await backupBytes(bytes, 'file-overwritten');
        fileHash = hashBytes(bytes);
        conflict = false;
        dirty = true;
        host.hideBanner('external');
        await flush();
        return;
      }
      const next = DB.open(SQL, bytes); // lässt sich die Datei nicht öffnen, bleibt alles, wie es ist
      await backupCurrent('replaced-by-file');
      replaceDb(next);
      fileHash = hashBytes(bytes);
      conflict = false;
      dirty = false;
      unsaved = false;
      await store.saveDb(bytes, AREA, syncRecord(fileHash));
      host.hideBanner('external');
      host.renderAll();
      changed();
    }

    function replaceDb(next) {
      if (db && db !== next) { try { db.close(); } catch (e) { /* schon zu */ } }
      db = next;
    }

    function isEmpty() {
      const c = DB.counts(db);
      return c.columns === 0 && c.cards === 0;
    }

    async function backupBytes(bytes, reason) {
      try { await store.addBackup(AREA, bytes, { reason, notes: null, hash: hashBytes(bytes) }); } catch (e) { /* ohne IndexedDB keine Sicherung */ }
    }

    async function backupCurrent(reason) {
      if (!db || isEmpty()) return;
      const bytes = DB.exportBytes(db);
      try { await store.addBackup(AREA, bytes, { reason, notes: DB.counts(db).cards, hash: hashBytes(bytes) }); } catch (e) { /* ohne IndexedDB keine Sicherung */ }
    }

    // ---------- Start ----------

    async function start() {
      await store.detect();
      if (typeof global.initSqlJs !== 'function') throw new Error(t('SQLite (sql.js) wurde nicht geladen.'));
      SQL = await global.initSqlJs();
      const copy = await store.loadDb(AREA);
      const sync = await store.loadSync(AREA);
      if (copy) {
        db = DB.open(SQL, copy); // eine Kopie, die sich nicht öffnen lässt, stoppt den Start: nichts wird überschrieben
        fileHash = sync && sync.fileHash != null ? sync.fileHash : null;
        dirty = !!(sync && sync.dirty);
      } else {
        db = DB.create(SQL, { name: '' });
      }
      const remembered = FA.supported ? await store.loadHandle(AREA) : null;
      if (remembered) {
        let permission = 'prompt';
        try { permission = await FA.permission(remembered, false); } catch (e) { permission = 'prompt'; }
        if (permission === 'granted') {
          try { await attach(remembered, !!copy); }
          catch (e) { pending = remembered; showReconnect(e); }
        } else {
          pending = remembered;
          showReconnect(null);
        }
      } else {
        dirty = false;
      }
      listen();
      return backend;
    }

    function showReconnect(e) {
      const text = e
        ? t('Die Datei «{datei}» liess sich nicht lesen: {grund}', { datei: pending.name, grund: global.FollowUpBackend.errorText(e) })
        : t('Dieses Board gehört zur Datei «{datei}». Der Browser braucht einen Klick, um wieder in die Datei zu schreiben.', { datei: pending.name });
      host.showBanner('reconnect', text, [{ label: t('Mit Datei verbinden'), run: reconnect }], e ? 'error' : '');
    }

    /** Verbindet eine Datei, die zu diesem Board gehört. Die Browser-Kopie gewinnt nur, wenn sie der Datei voraus ist. */
    async function attach(h, hasCopy) {
      const bytes = await FA.read(h);
      const hash = hashBytes(bytes);
      if (hasCopy && dirty) {
        handle = h;
        pending = null;
        if (fileHash !== null && hash !== fileHash) { showConflict(); return; }
        await flush();
        return;
      }
      if (fileHash === null || hash !== fileHash) {
        const next = DB.open(SQL, bytes);
        replaceDb(next);
        await store.saveDb(bytes, AREA, { fileHash: hash, mirrorHash: hash, dirty: false });
      }
      handle = h;
      pending = null;
      fileHash = hash;
      dirty = false;
      unsaved = false;
    }

    async function reconnect() {
      if (!pending) return;
      const h = pending;
      const permission = await FA.permission(h, true);
      if (permission !== 'granted') return;
      await attach(h, true);
      host.hideBanner('reconnect');
      host.renderAll();
      changed();
    }

    // ---------- Änderungen von aussen und aus anderen Tabs ----------

    function listen() {
      if (typeof global.BroadcastChannel === 'function') {
        channel = new global.BroadcastChannel('followup');
        channel.onmessage = ev => { if (ev.data && ev.data.type === 'saved' && ev.data.tab !== tabId) reloadFromCopy(); };
      }
      global.addEventListener('focus', () => { checkExternal(); });
      global.document.addEventListener('visibilitychange', () => {
        if (global.document.visibilityState === 'hidden') flush(); else checkExternal();
      });
      global.addEventListener('pagehide', () => { flush(); });
      global.setInterval(() => { if (global.document.visibilityState === 'visible') checkExternal(); }, WATCH_INTERVAL);
    }

    /** Ein anderer Tab hat gespeichert: seine Fassung übernehmen, solange hier nichts offen ist. */
    async function reloadFromCopy() {
      if (unsaved || saving) return;
      try {
        const copy = await store.loadDb(AREA);
        if (!copy) return;
        const sync = await store.loadSync(AREA);
        replaceDb(DB.open(SQL, copy));
        if (sync) { fileHash = sync.fileHash != null ? sync.fileHash : null; dirty = !!sync.dirty && fileBacked(); }
        host.renderAll();
        changed();
      } catch (e) { /* die eigene Fassung bleibt */ }
    }

    /** Hat ein anderes Programm die Datei geändert? Ohne eigene offene Änderungen still neu laden. */
    async function checkExternal() {
      if (!handle || unsaved || dirty || saving || conflict) return;
      try {
        const bytes = await FA.read(handle);
        const hash = hashBytes(bytes);
        if (hash === fileHash || unsaved || dirty) return;
        const next = DB.open(SQL, bytes);
        replaceDb(next);
        fileHash = hash;
        await store.saveDb(bytes, AREA, syncRecord(hash));
        host.hideBanner('watch');
        host.renderAll();
        host.notify(t('Die Datei wurde von aussen geändert und neu geladen.'));
        changed();
      } catch (e) {
        host.showBanner('watch', t('Die Datei «{datei}» liess sich nicht lesen: {grund}', { datei: handle.name, grund: global.FollowUpBackend.errorText(e) }), [], 'error');
      }
    }

    // ---------- Dateien ----------

    function suggestedName() {
      const name = (DB.getBoard(db).name || 'Board').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Board';
      return name + '.sqlite';
    }

    /** Datei über ein gewöhnliches Dateifeld wählen (nur lesen; geht in jedem Browser). Ohne Wahl: null. */
    function pickWithInput() {
      if (!input) {
        input = global.document.createElement('input');
        input.type = 'file';
        input.id = 'followupFileInput';
        input.accept = '.sqlite,.sqlite3,.db';
        input.hidden = true;
        global.document.body.appendChild(input);
      }
      return new Promise(resolve => {
        input.value = '';
        input.onchange = () => resolve(input.files && input.files[0] ? input.files[0] : null);
        input.oncancel = () => resolve(null);
        input.click();
      });
    }

    const aborted = e => e && e.name === 'AbortError';

    /** Vor dem Ersetzen: ein Board, das nur im Browser liegt, nicht ohne Frage ersetzen. */
    async function mayReplace() {
      if (fileBacked() || isEmpty()) return true;
      return host.confirm(
        t('Das offene Board liegt nur in diesem Browser, nicht in einer Datei. Es wird ersetzt; eine Sicherung bleibt unter «Board ▾ › Sicherungen…».'),
        t('Ersetzen'));
    }

    /** Legt die Datei des Boards an und verbindet sie. Ohne File System Access API: eine Kopie herunterladen. */
    async function createFile() {
      if (!FA.supported) { downloadCopy(); return false; }
      let h;
      try { h = await FA.pickNew(suggestedName()); }
      catch (e) { if (aborted(e)) return false; throw e; }
      await flush();
      const bytes = DB.exportBytes(db);
      await FA.write(h, bytes, { verify: true });
      handle = h;
      pending = null;
      conflict = false;
      fileHash = hashBytes(bytes);
      dirty = false;
      try { await store.saveHandle(h, AREA); } catch (e) { /* gilt dann für diese Sitzung */ }
      await store.saveDb(bytes, AREA, syncRecord(fileHash));
      host.hideBanner('reconnect');
      host.hideBanner('external');
      changed();
      return true;
    }

    /** Öffnet ein anderes Board aus seiner Datei und verbindet sie (wo der Browser das kann). */
    async function openFile() {
      let h = null;
      let bytes;
      if (FA.supported) {
        try { h = await FA.pickExisting(); }
        catch (e) { if (aborted(e)) return false; throw e; }
        bytes = await FA.read(h);
      } else {
        const file = await pickWithInput();
        if (!file) return false;
        bytes = await S.readFileInput(file);
      }
      const next = DB.open(SQL, bytes); // fremd, beschädigt, zu neu: Fehler, das offene Board bleibt
      if (!(await mayReplace())) { next.close(); return false; }
      await flush();
      await backupCurrent('opened-other');
      replaceDb(next);
      handle = h;
      pending = null;
      conflict = false;
      fileHash = h ? hashBytes(bytes) : null;
      dirty = false;
      unsaved = false;
      if (h) { try { await store.saveHandle(h, AREA); } catch (e) { /* gilt dann für diese Sitzung */ } }
      else await store.clearHandle(AREA);
      await store.saveDb(bytes, AREA, syncRecord(hashBytes(bytes)));
      for (const id of ['reconnect', 'external', 'watch', 'save']) host.hideBanner(id);
      if (channel) channel.postMessage({ type: 'saved', tab: tabId });
      host.renderAll();
      changed();
      return true;
    }

    /** Ein neues Board, leer oder mit einer Struktur (Spalten ohne Karten). Es liegt zuerst nur im Browser. */
    async function newBoard(name, structure) {
      const next = DB.create(SQL, { name });
      try { if (structure) DB.applyStructure(next, structure, {}); }
      catch (e) { next.close(); throw e; }
      if (!(await mayReplace())) { next.close(); return false; }
      await flush();
      await backupCurrent('new-board');
      replaceDb(next);
      handle = null;
      pending = null;
      conflict = false;
      fileHash = null;
      dirty = false;
      unsaved = false;
      await store.clearHandle(AREA);
      const bytes = DB.exportBytes(db);
      await store.saveDb(bytes, AREA, syncRecord(hashBytes(bytes)));
      for (const id of ['reconnect', 'external', 'watch', 'save']) host.hideBanner(id);
      if (channel) channel.postMessage({ type: 'saved', tab: tabId });
      host.renderAll();
      changed();
      return true;
    }

    /** Trennt die Datei. Das Board bleibt im Browser, die Datei auf der Platte. */
    async function disconnect() {
      await flush();
      handle = null;
      pending = null;
      conflict = false;
      fileHash = null;
      dirty = false;
      await store.clearHandle(AREA);
      await store.saveSync(AREA, syncRecord(null));
      for (const id of ['reconnect', 'external', 'watch']) host.hideBanner(id);
      changed();
    }

    function downloadCopy() {
      S.download(DB.exportBytes(db), suggestedName());
    }

    /** Lädt einen Text als Datei herunter (Export als Markdown oder CSV). */
    function downloadText(fileName, text, type) {
      S.download(new TextEncoder().encode(text), fileName, type || 'text/plain;charset=utf-8');
    }

    /** Lädt das Board ohne seine Karten herunter: eine Board-Datei nur mit der Struktur, zum Weitergeben als Vorlage. */
    function downloadStructure() {
      const structure = DB.getStructure(db);
      const copy = DB.create(SQL, { name: structure.name });
      try {
        DB.applyStructure(copy, structure, {});
        S.download(DB.exportBytes(copy), suggestedName().replace(/\.sqlite$/, '') + ' (' + t('Struktur') + ').sqlite');
      } finally { copy.close(); }
    }

    /** Liest die Struktur eines anderen Boards aus seiner Datei: { fileName, structure, sameBoard } oder null ohne Wahl.
     *  Die Datei wird nur gelesen; ihre Karten kommen nicht mit. */
    async function readStructureFile() {
      const file = await pickWithInput();
      if (!file) return null;
      const other = DB.open(SQL, await S.readFileInput(file));
      try {
        const structure = DB.getStructure(other);
        if (!structure.name) structure.name = file.name.replace(/\.(sqlite3?|db)$/i, '');
        return { fileName: file.name, structure, sameBoard: DB.getBoard(other).id === DB.getBoard(db).id };
      } finally { other.close(); }
    }

    async function listBackups() { return store.listBackups(AREA); }

    async function downloadBackup(id) {
      const bytes = await store.loadBackup(AREA, id);
      if (!bytes) return false;
      S.download(bytes, t('Sicherung') + ' ' + suggestedName());
      return true;
    }

    /** Zustand für Statusleiste und Menü. */
    function state() {
      return {
        fileSupported: FA.supported,
        connected: !!handle,
        fileName: handle ? handle.name : pending ? pending.name : '',
        pending: !!pending,
        store: store.label(),
        hasStore: !!store.backend,
        saving,
        unsaved: unsaved || (dirty && fileBacked()),
        conflict,
        error,
      };
    }

    return {
      start, backend, agentBackend, state, flush, reconnect,
      createFile, openFile, newBoard, disconnect, downloadCopy, downloadStructure, downloadText, author, setAuthor,
      readStructureFile, listBackups, downloadBackup,
    };
  }

  global.FollowUpLocalShell = { create, hashBytes };
})(typeof window !== 'undefined' ? window : globalThis);
