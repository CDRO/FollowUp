/* FollowUp – lokale Hülle: alles, was zur Ausprägung «lokal» gehört. Muster: vendor/nonotes/packages/store-local/local-shell.js
   (Speichern in Browser-Kopie und Datei, Wiederverbinden, Änderungen von aussen, Tabs), neu geschrieben für «eine Datei = ein Board».

   - Backend beschaffen (start): Browser-Kopie laden oder ein leeres Board anlegen, gemerkte Datei wieder verbinden.
   - Sichern: 600 ms nach der letzten Änderung in die Browser-Kopie (IndexedDB) und, falls verbunden, in die Datei.
   - Datensicherheit: vor jedem Schreiben der Datei wird ihr Inhalt mit dem verglichen, was diese Seite zuletzt gelesen oder
     geschrieben hat (Prüfsumme). Ist sie anders, wird nicht überschrieben, sondern gefragt. Was sich nicht öffnen lässt,
     ersetzt nie das offene Board. Vor jedem Ersetzen bleibt eine Sicherung im Browser.
   - Mehrere Boards nebeneinander (boards, switchBoard, newBoard, openFile, removeBoard): jedes ein Bereich des Browser-
     Speichers mit eigener Kopie, eigener Datei und eigenen Sicherungen; das Board eines Tabs steht in seiner Adresse (#b=…).
   - Verbindungsstabilität: jeder Datei-Aufruf hat eine Zeitgrenze (storage.js); ein gescheitertes Speichern wird still
     wiederholt, dann mit ruhiger Leiste; eine Datei, die nicht antwortet, wird von selbst wieder verbunden; gearbeitet wird
     so lange in der Kopie im Browser. Dazu die rollende Sicherung und der Halt bei Massenverlust.
   - Ein anderes Board lesen, um seine Struktur zu übernehmen (readStructureFile): nur lesen, die Datei bleibt, wie sie ist.

   Die Oberfläche gibt über host nur Rückrufe: onState(), renderAll(), showBanner(id, text, actions, kind), hideBanner(id),
   confirm(text, okLabel) → Promise<boolean>, notify(text). */
(function (global) {
  'use strict';

  const { t } = global.NoNotesI18n;
  const SAVE_DELAY = 600;
  const WATCH_INTERVAL = 4000;
  // Wiederholen (Muster: NoNotes 4.6.0): scheitert das Speichern, wird still wiederholt; nach QUIET_TRIES Versuchen mit einer
  // ruhigen Leiste, dann alle 30 Sekunden. FOLLOWUP_RETRY_MS (nur Tests) verkürzt die Wartezeiten.
  const RETRY_MS = [500, 1000, 2000, 4000, 8000, 30000];
  const QUIET_TRIES = 5;
  const retryWaits = () => (Array.isArray(global.FOLLOWUP_RETRY_MS) && global.FOLLOWUP_RETRY_MS.length >= 6 ? global.FOLLOWUP_RETRY_MS : RETRY_MS);
  const RECONNECT_MS = () => Number(global.FOLLOWUP_RECONNECT_MS) || 15000; // eine Datei, die nicht antwortet, wird so oft wieder gefragt
  const BACKUP_EVERY_MS = 30 * 60 * 1000; // rollende Sicherung des gespeicherten Stands höchstens alle 30 Minuten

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
    const TAB_KEY = 'followup.board'; // das Board dieses Tabs (sessionStorage)
    let area = S.MAIN_AREA;  // Kennung des offenen Boards
    const handles = new Map();  // Kennung → Datei-Handle dieser Sitzung (auch wo der Browser es sich nicht merken kann)
    let reg = null;          // Verzeichnis der Boards { list: [{ id, name, createdAt }], last }; null, solange es nur eines gibt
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
    let retry = null;        // { n, timer, bar }: das Speichern wird wiederholt
    let reconnectTimer = null; // die gemerkte Datei antwortet nicht: wieder fragen
    let watching = false;    // ein Blick in die Datei läuft (nie zwei zugleich)
    let baseBytes = null;    // der zuletzt gespeicherte Stand (für die rollende Sicherung und «Gespeicherten Stand laden»)
    let baseCards = 0;       // Karten im gespeicherten Stand (Halt bei Massenverlust)
    let backupAt = 0;        // wann zuletzt rollend gesichert wurde
    let held = false;        // Halt bei Massenverlust: gespeichert wird erst nach einer Entscheidung
    let allowShrink = false; // «Trotzdem speichern»: gilt bis zum nächsten gelungenen Speichern

    const AUTHOR_KEY = 'followup.author';
    /** «Dein Name» dieses Browsers: steht im Verlauf neben den Änderungen. */
    function author() { try { return global.localStorage.getItem(AUTHOR_KEY) || ''; } catch (e) { return ''; } }
    function setAuthor(name) { try { global.localStorage.setItem(AUTHOR_KEY, String(name || '').trim().slice(0, 80)); } catch (e) { /* gilt dann für nichts */ } }
    DB.configure({ author });

    const ME_KEY = 'followup.me';
    /** «Das bin ich»: welche Person des Boards dieser Browser ist, je Board ({ Board-Kennung: Personen-Id }). Nur hier, nicht im Board. */
    function meMap() { try { const v = JSON.parse(global.localStorage.getItem(ME_KEY)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }
    function me(boardId) { const id = Number(meMap()[boardId == null ? area : boardId]); return Number.isInteger(id) && id > 0 ? id : null; }
    function setMe(personId, boardId) {
      const map = meMap(); const key = boardId == null ? area : boardId; const id = Number(personId);
      if (Number.isInteger(id) && id > 0) map[key] = id; else delete map[key];
      try { global.localStorage.setItem(ME_KEY, JSON.stringify(map)); } catch (e) { /* gilt dann für nichts */ }
    }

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
      if (!db || held || (!unsaved && !(dirty && handle && !conflict))) return;
      // Halt bei Massenverlust (Muster: NoNotes 4.4.0): fast alle gespeicherten Karten wären weg
      if (unsaved && !allowShrink && massLoss()) { holdSave(); return; }
      saving = true;
      changed();
      let failure = null;
      try {
        const bytes = DB.exportBytes(db);
        const mirrorHash = hashBytes(bytes);
        if (unsaved) {
          await rollingBackup(); // der gespeicherte Stand vor dem ersten Überschreiben nach dem Öffnen, danach alle 30 Minuten
          unsaved = false;
          try { await store.saveDb(bytes, area, syncRecord(mirrorHash)); }
          catch (e) { unsaved = true; throw Object.assign(e, { where: 'mirror' }); }
          baseBytes = bytes;
          baseCards = DB.counts(db).cards;
          allowShrink = false;
          if (channel) channel.postMessage({ type: 'saved', tab: tabId, area });
        }
        if (handle && dirty && !conflict) {
          try { await writeFile(bytes, mirrorHash); }
          catch (e) { throw Object.assign(e, { where: 'file' }); }
        }
        error = '';
        saveSucceeded();
        await noteName();
      } catch (e) {
        failure = e;
      } finally {
        saving = false;
        changed();
      }
      if (failure) saveFailed(failure);
    }

    /** Das Speichern ist gescheitert: still wiederholen, nach fünf Versuchen mit ruhiger Leiste, dann alle 30 Sekunden. Was in
     *  die Datei soll, liegt dabei schon in der Kopie im Browser (ausser die Kopie selbst liess sich nicht schreiben). */
    function saveFailed(e) {
      global.console.warn('Speichern', e && e.where, e); // i18n-ignore
      const r = retry || (retry = { n: 0, timer: null, bar: false });
      r.n++;
      clearTimeout(r.timer);
      const waits = retryWaits();
      const reason = global.FollowUpBackend.errorText(e);
      error = reason;
      if (r.n <= QUIET_TRIES) { r.timer = setTimeout(retryNow, waits[r.n - 1]); changed(); return; }
      r.bar = true;
      const text = e && e.where === 'mirror'
        ? t('Noch nicht gespeichert – wird weiter versucht. {grund}', { grund: reason })
        : t('Noch nicht in der Datei «{datei}» – wird weiter versucht. Deine Änderungen liegen in der Kopie im Browser. {grund}', { datei: handle ? handle.name : '', grund: reason });
      host.showBanner('save', text, [{ label: t('Jetzt erneut versuchen'), run: retryNow }, { label: t('Kopie herunterladen'), run: downloadCopy }], 'error');
      r.timer = setTimeout(retryNow, waits[QUIET_TRIES]);
      changed();
    }
    function retryNow() {
      if (!retry) return undefined;
      clearTimeout(retry.timer);
      retry.timer = null;
      return flush();
    }
    function saveSucceeded() {
      if (retry) clearTimeout(retry.timer);
      retry = null;
      host.hideBanner('save');
    }
    /** Ein Wechsel oder eine Entscheidung übernimmt: nicht mehr wiederholen. */
    function stopRetry() {
      if (retry) clearTimeout(retry.timer);
      retry = null;
      host.hideBanner('save');
    }

    // ---------- Rollende Sicherung, Halt bei Massenverlust (Muster: NoNotes 4.4.0) ----------

    async function rollingBackup() {
      const now = Date.now();
      if (backupAt && now - backupAt < BACKUP_EVERY_MS) return;
      const first = !backupAt;
      backupAt = now;
      if (baseBytes && baseBytes.length && baseCards > 0) {
        try { await store.addBackup(area, baseBytes, { reason: first ? 'opened' : 'periodic', notes: baseCards, hash: hashBytes(baseBytes) }); } catch (e) { /* ohne IndexedDB keine Sicherung */ }
      }
    }

    /** Wären fast alle gespeicherten Karten weg? Gespeichert sind mindestens 3, übrig blieben weniger als ein Viertel. */
    function massLoss() {
      return baseCards >= 3 && DB.counts(db).cards < baseCards / 4;
    }
    function holdSave() {
      if (held) return;
      held = true;
      stopRetry();
      host.showBanner('hold', t('Fast alle Karten wären weg: gespeichert sind {alt}, jetzt wären es {neu}. Gespeichert wird erst nach deiner Entscheidung.', { alt: baseCards, neu: DB.counts(db).cards }), [
        { label: t('Gespeicherten Stand laden'), run: loadStored },
        { label: t('Trotzdem speichern'), run: saveAnyway },
      ], 'error');
      changed();
    }
    async function loadStored() {
      const next = DB.open(SQL, baseBytes);
      replaceDb(next);
      held = false;
      unsaved = false;
      host.hideBanner('hold');
      host.renderAll();
      changed();
    }
    async function saveAnyway() {
      held = false;
      allowShrink = true;
      host.hideBanner('hold');
      await flush();
    }

    /** Schreibt die Datei, wenn sie noch den bekannten Stand hat. Sonst: fragen (Konflikt). */
    async function writeFile(bytes, mirrorHash) {
      const h = handle;
      const forArea = area;
      if (fileHash !== null) {
        const current = await FA.read(h);
        if (handle !== h || area !== forArea) return;
        if (hashBytes(current) !== fileHash) { showConflict(); return; }
      }
      await FA.write(h, bytes, { verify: true });
      if (handle !== h || area !== forArea) return;
      fileHash = mirrorHash;
      dirty = false;
      await store.saveSync(forArea, syncRecord(mirrorHash));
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
      await store.saveDb(bytes, area, syncRecord(fileHash));
      baseBytes = bytes;
      baseCards = DB.counts(db).cards;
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
      try { await store.addBackup(area, bytes, { reason, notes: null, hash: hashBytes(bytes) }); } catch (e) { /* ohne IndexedDB keine Sicherung */ }
    }

    async function backupCurrent(reason) {
      if (!db || isEmpty()) return;
      const bytes = DB.exportBytes(db);
      try { await store.addBackup(area, bytes, { reason, notes: DB.counts(db).cards, hash: hashBytes(bytes) }); } catch (e) { /* ohne IndexedDB keine Sicherung */ }
    }

    // ---------- Start ----------

    async function start() {
      await store.detect();
      if (typeof global.initSqlJs !== 'function') throw new Error(t('SQLite (sql.js) wurde nicht geladen.'));
      SQL = await global.initSqlJs();
      reg = await store.loadAreas();
      // das gewünschte Board zuerst; lässt es sich nicht öffnen, das nächste (nichts wird überschrieben), mit einem Hinweis.
      // Gibt es nur eines, stoppt der Start wie bisher.
      const wanted = wantedArea();
      const order = [wanted].concat(areas().map(a => a.id).filter(id => id !== wanted));
      let failed = null;
      for (const id of order) {
        let loaded;
        try { loaded = await readArea(id); }
        catch (e) { if (order.length === 1) throw e; failed = failed || { id, e }; continue; }
        await enter(loaded);
        break;
      }
      if (!db) throw failed.e;
      if (failed) {
        const entry = areas().find(a => a.id === failed.id);
        host.showBanner('board-open', t('Das Board «{board}» liess sich nicht öffnen: {grund}', { board: (entry && entry.name) || failed.id, grund: global.FollowUpBackend.errorText(failed.e) }), [], 'error');
      }
      listen();
      return backend;
    }

    function showReconnect(e) {
      const text = e && S.isTimeout(e)
        ? t('Die Datei «{datei}» antwortet nicht (Netzlaufwerk nicht erreichbar?). Du arbeitest in der Kopie im Browser; sie wird mit der Datei abgeglichen, sobald diese wieder antwortet.', { datei: pending.name })
        : e ? t('Die Datei «{datei}» liess sich nicht lesen: {grund}. Du arbeitest in der Kopie im Browser; es wird weiter versucht.', { datei: pending.name, grund: global.FollowUpBackend.errorText(e) })
          : t('Dieses Board gehört zur Datei «{datei}». Der Browser braucht einen Klick, um wieder in die Datei zu schreiben.', { datei: pending.name });
      host.showBanner('reconnect', text, [{ label: e ? t('Jetzt erneut versuchen') : t('Mit Datei verbinden'), run: reconnect }], e ? 'error' : '');
    }

    /** Die gemerkte Datei ist freigegeben, antwortet aber nicht (Netzlaufwerk weg, Netzwechsel): alle 15 Sekunden und bei
     *  Netz-Ereignissen wieder fragen, ohne Klick. Gelingt es, wird abgeglichen wie beim Start (Muster: SteeringBoard NW2). */
    function autoReconnect() {
      stopReconnect();
      reconnectTimer = global.setInterval(tryReconnect, RECONNECT_MS());
    }
    function stopReconnect() {
      if (reconnectTimer != null) global.clearInterval(reconnectTimer);
      reconnectTimer = null;
    }
    let reconnecting = false;
    async function tryReconnect() {
      if (!pending || reconnecting || saving) return;
      reconnecting = true;
      const h = pending;
      const forArea = area;
      try {
        if (await FA.permission(h, false) !== 'granted') return;
        await flush(); // was offen ist, liegt zuerst in der Kopie
        if (area !== forArea || pending !== h) return;
        await attach(h, true);
        stopReconnect();
        host.hideBanner('reconnect');
        host.renderAll();
        host.notify(t('Die Datei «{datei}» ist wieder verbunden.', { datei: h.name }));
        changed();
      } catch (e) { /* antwortet noch nicht: der nächste Versuch kommt */ }
      finally { reconnecting = false; }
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
        await store.saveDb(bytes, area, { fileHash: hash, mirrorHash: hash, dirty: false });
        baseBytes = bytes;
        baseCards = DB.counts(next).cards;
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
      stopReconnect();
      host.hideBanner('reconnect');
      host.renderAll();
      changed();
    }

    // ---------- Änderungen von aussen und aus anderen Tabs ----------

    function listen() {
      if (typeof global.BroadcastChannel === 'function') {
        channel = new global.BroadcastChannel('followup');
        channel.onmessage = ev => {
          const m = ev.data;
          if (!m || m.tab === tabId) return;
          if (m.type === 'saved' && (m.area || S.MAIN_AREA) === area) reloadFromCopy();
          if (m.type === 'boards') reloadDirectory();
        };
      }
      global.addEventListener('focus', () => { checkExternal(); tryReconnect(); });
      global.addEventListener('online', () => { tryReconnect(); retryNow(); });
      global.addEventListener('hashchange', () => { const id = wantedArea(); if (id !== area) switchBoard(id).catch(e => host.notify(global.FollowUpBackend.errorText(e))); });
      global.document.addEventListener('visibilitychange', () => {
        if (global.document.visibilityState === 'hidden') flush(); else checkExternal();
      });
      global.addEventListener('pagehide', () => { flush(); });
      global.setInterval(() => { if (global.document.visibilityState === 'visible') checkExternal(); }, WATCH_INTERVAL);
    }

    /** Ein anderer Tab hat gespeichert: seine Fassung übernehmen, solange hier nichts offen ist. */
    async function reloadFromCopy() {
      if (unsaved || saving) return;
      const forArea = area;
      try {
        const copy = await store.loadDb(forArea);
        if (!copy) return;
        const sync = await store.loadSync(forArea);
        if (area !== forArea || unsaved || saving) return; // inzwischen gewechselt oder geändert: die Kopie gehört nicht mehr hierher
        replaceDb(DB.open(SQL, copy));
        baseBytes = copy;
        baseCards = DB.counts(db).cards;
        if (sync) { fileHash = sync.fileHash != null ? sync.fileHash : null; dirty = !!sync.dirty && fileBacked(); }
        host.renderAll();
        changed();
      } catch (e) { /* die eigene Fassung bleibt */ }
    }

    /** Hat ein anderes Programm die Datei geändert? Ohne eigene offene Änderungen still neu laden. */
    async function checkExternal() {
      if (!handle || unsaved || dirty || saving || conflict || watching || held) return;
      watching = true;
      const h = handle;
      const forArea = area;
      // Der Blick in die Datei dauert; inzwischen kann das Board gewechselt haben. Sein Ergebnis gilt nur dem Board, für das
      // er begonnen wurde – sonst landete der Inhalt dieser Datei im neu geöffneten Board.
      const stale = () => handle !== h || area !== forArea;
      try {
        const bytes = await FA.read(h);
        if (stale()) return;
        host.hideBanner('watch');
        const hash = hashBytes(bytes);
        if (hash === fileHash || unsaved || dirty) return;
        const next = DB.open(SQL, bytes);
        if (stale()) { next.close(); return; }
        replaceDb(next);
        fileHash = hash;
        baseBytes = bytes;
        baseCards = DB.counts(next).cards;
        await store.saveDb(bytes, area, syncRecord(hash));
        host.renderAll();
        host.notify(t('Die Datei wurde von aussen geändert und neu geladen.'));
        changed();
      } catch (e) {
        if (stale()) return;
        host.showBanner('watch', S.isTimeout(e)
          ? t('Die Datei «{datei}» antwortet nicht (Netzlaufwerk nicht erreichbar?). Du kannst weiterarbeiten: Änderungen liegen in der Kopie im Browser und kommen in die Datei, sobald sie wieder antwortet.', { datei: h.name })
          : t('Die Datei «{datei}» liess sich nicht lesen: {grund}', { datei: h.name, grund: global.FollowUpBackend.errorText(e) }), [], 'error');
      } finally { watching = false; }
    }

    // ---------- Dateien ----------

    function suggestedName() {
      const name = (DB.getBoard(db).name || 'Board').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Board';
      return name + '.sqlite';
    }

    /** Datei über ein gewöhnliches Dateifeld wählen (nur lesen; geht in jedem Browser). Ohne Wahl: null. */
    function pickWithInput(accept) {
      if (!input) {
        input = global.document.createElement('input');
        input.type = 'file';
        input.id = 'followupFileInput';
        input.hidden = true;
        global.document.body.appendChild(input);
      }
      input.accept = accept || '.sqlite,.sqlite3,.db';
      return new Promise(resolve => {
        input.value = '';
        input.onchange = () => resolve(input.files && input.files[0] ? input.files[0] : null);
        input.oncancel = () => resolve(null);
        input.click();
      });
    }

    const aborted = e => e && e.name === 'AbortError';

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
      handles.set(area, h);
      try { await store.saveHandle(h, area); } catch (e) { /* gilt dann für diese Sitzung */ }
      await store.saveDb(bytes, area, syncRecord(fileHash));
      host.hideBanner('reconnect');
      host.hideBanner('external');
      changed();
      return true;
    }

    /** Öffnet ein Board aus seiner Datei als weiteres Board und verbindet sie (wo der Browser das kann). Ist die Datei schon
     *  als Board offen, wird dorthin gewechselt. Nur ein leeres, unbenanntes Board ohne Datei wird dabei ersetzt. */
    async function openFile() {
      let h = null;
      let bytes;
      if (FA.supported) {
        try { h = await FA.pickExisting(); }
        catch (e) { if (aborted(e)) return false; throw e; }
        const known = await boardOfFile(h);
        if (known) { await switchBoard(known); return true; }
        bytes = await FA.read(h);
      } else {
        const file = await pickWithInput();
        if (!file) return false;
        bytes = await S.readFileInput(file);
      }
      const next = DB.open(SQL, bytes); // fremd, beschädigt, zu neu: Fehler, das offene Board bleibt
      if (!pristine()) {
        await addBoard(next, bytes, DB.getBoard(next).name || (h ? h.name.replace(/\.(sqlite3?|db)$/i, '') : ''), h);
        host.renderAll();
        changed();
        return true;
      }
      await flush();
      replaceDb(next);
      handle = h;
      pending = null;
      conflict = false;
      fileHash = h ? hashBytes(bytes) : null;
      dirty = false;
      unsaved = false;
      if (h) { handles.set(area, h); try { await store.saveHandle(h, area); } catch (e) { /* gilt dann für diese Sitzung */ } }
      else { handles.delete(area); await store.clearHandle(area); }
      await store.saveDb(bytes, area, syncRecord(hashBytes(bytes)));
      baseBytes = bytes;
      baseCards = DB.counts(db).cards;
      held = false;
      stopRetry();
      stopReconnect();
      for (const id of ['reconnect', 'external', 'watch', 'save', 'hold']) host.hideBanner(id);
      if (channel) channel.postMessage({ type: 'saved', tab: tabId, area });
      await noteName();
      host.renderAll();
      changed();
      return true;
    }

    /** Ein neues Board, leer oder mit einer Struktur (Spalten ohne Karten), als weiteres Board. Es liegt zuerst nur im
     *  Browser. Nur ein leeres, unbenanntes Board ohne Datei wird dabei ersetzt. */
    async function newBoard(name, structure) {
      const next = DB.create(SQL, { name });
      try { if (structure) DB.applyStructure(next, structure, {}); }
      catch (e) { next.close(); throw e; }
      if (!pristine()) {
        await addBoard(next, DB.exportBytes(next), DB.getBoard(next).name, null);
        host.renderAll();
        changed();
        return true;
      }
      await flush();
      replaceDb(next);
      handle = null;
      pending = null;
      conflict = false;
      fileHash = null;
      dirty = false;
      unsaved = false;
      handles.delete(area);
      await store.clearHandle(area);
      const bytes = DB.exportBytes(db);
      await store.saveDb(bytes, area, syncRecord(hashBytes(bytes)));
      baseBytes = bytes;
      baseCards = DB.counts(db).cards;
      held = false;
      stopRetry();
      stopReconnect();
      for (const id of ['reconnect', 'external', 'watch', 'save', 'hold']) host.hideBanner(id);
      if (channel) channel.postMessage({ type: 'saved', tab: tabId, area });
      await noteName();
      host.renderAll();
      changed();
      return true;
    }

    // ---------- Mehrere Boards (Muster: die Bereiche von NoNotes) ----------
    // Jedes Board ist ein Bereich des Browser-Speichers (storage.js): eigene Kopie, eigene gemerkte Datei, eigene Sicherungen.
    // Das Verzeichnis nennt sie in ihrer Reihenfolge; solange es nur das erste Board gibt, wird keines geschrieben.
    // Welches Board ein Tab zeigt, steht in seiner Adresse (#b=<kennung>), sonst gilt das zuletzt benutzte.

    /** Die gemerkte Datei eines Boards: die dieser Sitzung, sonst die aus dem Browser-Speicher. */
    async function rememberedHandle(id) {
      if (handles.has(id)) return handles.get(id);
      if (!FA.supported) return null;
      try { return (await store.loadHandle(id)) || null; } catch (e) { return null; }
    }

    const boardName = () => (db ? DB.getBoard(db).name : '');
    const areas = () => (reg ? reg.list : [{ id: S.MAIN_AREA, name: boardName(), createdAt: null }]);
    const pristine = () => isEmpty() && !fileBacked() && !boardName();

    function ensureDirectory() {
      if (!reg) reg = { list: [{ id: S.MAIN_AREA, name: boardName(), createdAt: null }], last: area };
      return reg;
    }
    async function saveDirectory() {
      if (!reg) return;
      reg.last = area;
      await store.saveAreas(reg);
      if (channel) channel.postMessage({ type: 'boards', tab: tabId });
    }
    /** Der Name des offenen Boards steht auch im Verzeichnis (für die Auswahl); hier wird er nachgeführt. */
    async function noteName() {
      if (!reg) return;
      const entry = reg.list.find(a => a.id === area);
      if (!entry || entry.name === boardName()) return;
      entry.name = boardName();
      try { await saveDirectory(); } catch (e) { /* die Auswahl zeigt dann den alten Namen */ }
    }

    /** Kennung aus der Adresse (#b=…), sonst die dieses Tabs, sonst die zuletzt benutzte, sonst das erste Board. */
    function wantedArea() {
      const list = areas();
      const fromHash = (/[#&]b=([^&]*)/.exec(global.location.hash || '') || [])[1];
      const byHash = fromHash ? S.findArea(list, decodeURIComponent(fromHash)) : null;
      if (byHash) return byHash.id;
      let tab = null;
      try { tab = global.sessionStorage.getItem(TAB_KEY); } catch (e) { tab = null; }
      if (tab && list.some(a => a.id === tab)) return tab;
      if (reg && reg.last && list.some(a => a.id === reg.last)) return reg.last;
      return list[0].id;
    }
    function noteAddress() {
      try { global.sessionStorage.setItem(TAB_KEY, area); } catch (e) { /* gilt dann für die Adresse */ }
      const want = reg && reg.list.length > 1 ? '#b=' + encodeURIComponent(area) : '';
      if ((global.location.hash || '') === want) return;
      try { global.history.replaceState(null, '', global.location.pathname + global.location.search + want); } catch (e) { /* file:// ohne Verlauf */ }
    }

    /** Liest ein Board aus dem Browser-Speicher, ohne etwas am offenen zu ändern. Was sich nicht öffnen lässt, wirft. */
    async function readArea(id) {
      const copy = await store.loadDb(id);
      const sync = await store.loadSync(id);
      const next = copy ? DB.open(SQL, copy) : DB.create(SQL, { name: '' });
      return { id, db: next, hasCopy: !!copy, bytes: copy || null, fileHash: copy && sync && sync.fileHash != null ? sync.fileHash : null, dirty: !!(copy && sync && sync.dirty),
        remembered: await rememberedHandle(id) };
    }

    /** Macht ein gelesenes Board zum offenen und verbindet seine gemerkte Datei (oder bittet um den Klick dafür). */
    async function enter(loaded) {
      stopRetry();
      stopReconnect();
      for (const id of ['reconnect', 'external', 'watch', 'save', 'hold']) host.hideBanner(id);
      replaceDb(loaded.db);
      area = loaded.id;
      held = false;
      allowShrink = false;
      backupAt = 0;
      baseBytes = loaded.bytes;
      baseCards = DB.counts(loaded.db).cards;
      handle = null;
      pending = null;
      conflict = false;
      error = '';
      unsaved = false;
      fileHash = loaded.fileHash;
      dirty = loaded.dirty;
      const remembered = loaded.remembered;
      if (remembered) {
        let permission = 'prompt';
        try { permission = await FA.permission(remembered, false); } catch (e) { permission = 'prompt'; }
        if (permission === 'granted') {
          try { await attach(remembered, loaded.hasCopy); }
          catch (e) { pending = remembered; showReconnect(e); autoReconnect(); }
        } else {
          pending = remembered;
          showReconnect(null);
        }
      } else {
        dirty = false;
      }
      noteAddress();
    }

    /** Die Boards dieses Browsers in ihrer Reihenfolge: [{ id, name, current, fileName }]. */
    async function boards() {
      const out = [];
      for (const a of areas()) {
        const current = a.id === area;
        let fileName = '';
        if (current) fileName = handle ? handle.name : pending ? pending.name : '';
        else { const h = await rememberedHandle(a.id); fileName = h ? h.name : ''; }
        out.push({ id: a.id, name: current ? boardName() : a.name || '', current, fileName });
      }
      return out;
    }

    /** Wechselt zu einem anderen Board. Das offene wird zuerst gesichert; lässt sich das andere nicht öffnen, bleibt das offene. */
    async function switchBoard(id) {
      if (id === area) return true;
      if (!areas().some(a => a.id === id)) return false;
      await flush();
      const loaded = await readArea(id);
      await enter(loaded);
      try { await saveDirectory(); } catch (e) { /* «zuletzt benutzt» bleibt dann beim alten */ }
      host.renderAll();
      changed();
      return true;
    }

    /** Ein weiteres Board anlegen: seine Kopie schreiben, ins Verzeichnis eintragen, dorthin wechseln. */
    async function addBoard(next, bytes, name, h) {
      await flush();
      ensureDirectory();
      const id = S.newAreaId(name || 'board', reg.list);
      const hash = hashBytes(bytes);
      await store.saveDb(bytes, id, { fileHash: h ? hash : null, mirrorHash: hash, dirty: false });
      if (h) { handles.set(id, h); try { await store.saveHandle(h, id); } catch (e) { /* gilt dann für diese Sitzung */ } }
      reg.list.push({ id, name: name || '', createdAt: new Date().toISOString() });
      for (const b of ['reconnect', 'external', 'watch', 'save']) host.hideBanner(b);
      stopRetry();
      stopReconnect();
      host.hideBanner('hold');
      replaceDb(next);
      area = id;
      held = false;
      allowShrink = false;
      backupAt = 0;
      baseBytes = bytes;
      baseCards = DB.counts(next).cards;
      handle = h || null;
      pending = null;
      conflict = false;
      error = '';
      unsaved = false;
      dirty = false;
      fileHash = h ? hash : null;
      await saveDirectory();
      noteAddress();
    }

    /** Karten mit Termin aus allen Boards dieses Browsers (das offene, wie es jetzt ist; die übrigen aus ihrer Kopie):
     *  [{ boardId, boardName, cardId, title, dueDate, done, people: [Name…], peopleIds: [Id…], me: Personen-Id | null }]. me: «Das bin ich»
     *  dieses Browsers für das Board, wenn die Person dort noch besteht. Ein Board, das sich nicht lesen lässt, fehlt. */
    async function dueCards() {
      const out = [];
      for (const a of areas()) {
        let other = null;
        try {
          const source = a.id === area ? db : (other = DB.open(SQL, await store.loadDb(a.id)));
          if (!source) continue;
          const board = DB.getBoard(source);
          const names = new Map(board.people.map(p => [p.id, p.name]));
          const mine = me(a.id);
          const self = mine != null && names.has(mine) ? mine : null;
          for (const col of board.columns) {
            for (const lane of (col.subs.length ? col.subs : [col])) {
              for (const c of lane.cards) if (c.dueDate) out.push({ boardId: a.id, boardName: board.name, cardId: c.id, title: c.title, dueDate: c.dueDate, done: col.isDone, people: c.people.map(id => names.get(id)).filter(Boolean), peopleIds: c.people.slice(), me: self });
            }
          }
        } catch (e) { /* dieses Board fehlt dann */ }
        finally { if (other) { try { other.close(); } catch (e) { /* schon zu */ } } }
      }
      return out;
    }

    /** Entfernt ein Board aus diesem Browser: Kopie, gemerkte Datei und Sicherungen. Eine Datei auf der Platte bleibt.
     *  Das letzte Board lässt sich nicht entfernen. War es das offene, wird das erste andere geöffnet. */
    async function removeBoard(id) {
      const list = areas();
      if (list.length < 2 || !list.some(a => a.id === id)) return false;
      ensureDirectory();
      if (id === area) {
        const other = reg.list.find(a => a.id !== id);
        const loaded = await readArea(other.id); // erst wenn das andere offen ist, geht dieses weg
        clearTimeout(timer);
        timer = null;
        await chain.catch(() => {});
        unsaved = false;
        await enter(loaded);
      }
      await store.removeArea(id);
      handles.delete(id);
      reg.list = reg.list.filter(a => a.id !== id);
      await saveDirectory();
      noteAddress();
      host.renderAll();
      changed();
      return true;
    }

    /** Stellt ein Board an die Stelle index der Auswahl (0 = zuoberst). */
    async function moveBoard(id, index) {
      ensureDirectory();
      const entry = reg.list.find(a => a.id === id);
      if (!entry) return false;
      const rest = reg.list.filter(a => a.id !== id);
      rest.splice(Math.max(0, Math.min(rest.length, Number(index) || 0)), 0, entry);
      reg.list = rest;
      await saveDirectory();
      changed();
      return true;
    }

    /** Lädt ein Board dieses Browsers als Datei herunter (auch eines, das gerade nicht offen ist). */
    async function downloadBoard(id) {
      if (id === area) { downloadCopy(); return true; }
      const entry = areas().find(a => a.id === id);
      const bytes = entry ? await store.loadDb(id) : null;
      if (!bytes) return false;
      S.download(bytes, ((entry.name || 'Board').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Board') + '.sqlite');
      return true;
    }

    /** Ist diese Datei schon als Board offen? Ergibt seine Kennung oder null. */
    async function boardOfFile(h) {
      if (!h || typeof h.isSameEntry !== 'function') return null;
      for (const a of areas()) {
        let other = null;
        if (a.id === area) other = handle || pending;
        else other = await rememberedHandle(a.id);
        try { if (other && await h.isSameEntry(other)) return a.id; } catch (e) { /* dann gilt sie als andere Datei */ }
      }
      return null;
    }

    /** Das Verzeichnis hat sich in einem anderen Tab geändert. Gibt es das eigene Board nicht mehr, öffnet sich das erste. */
    async function reloadDirectory() {
      reg = await store.loadAreas();
      if (!areas().some(a => a.id === area)) {
        clearTimeout(timer);
        timer = null;
        unsaved = false;
        try { await enter(await readArea(areas()[0].id)); host.renderAll(); } catch (e) { /* das offene bleibt sichtbar */ }
      }
      noteAddress();
      changed();
    }

    /** Trennt die Datei. Das Board bleibt im Browser, die Datei auf der Platte. */
    async function disconnect() {
      await flush();
      stopReconnect();
      stopRetry();
      handle = null;
      pending = null;
      conflict = false;
      fileHash = null;
      dirty = false;
      handles.delete(area);
      await store.clearHandle(area);
      await store.saveSync(area, syncRecord(null));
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
    /** Eine Textdatei wählen und lesen (etwa eine CSV für den Import): { fileName, text } oder null. Die Datei bleibt, wie sie ist. */
    async function readTextFile(accept) {
      const file = await pickWithInput(accept || '.csv,.txt');
      if (!file) return null;
      const bytes = await S.readFileInput(file);
      return { fileName: file.name, text: new TextDecoder('utf-8').decode(bytes) };
    }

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

    async function listBackups() { return store.listBackups(area); }

    async function downloadBackup(id) {
      const bytes = await store.loadBackup(area, id);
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
        boardId: area,
        boardCount: areas().length,
        hasStore: !!store.backend,
        saving,
        unsaved: unsaved || (dirty && fileBacked()),
        conflict,
        error,
        retrying: !!retry,
        held,
      };
    }

    return {
      start, backend, agentBackend, state, flush, reconnect,
      createFile, openFile, newBoard, disconnect, downloadCopy, downloadStructure, downloadText, author, setAuthor, me, setMe,
      readStructureFile, readTextFile, listBackups, downloadBackup,
      boards, switchBoard, removeBoard, moveBoard, downloadBoard, dueCards,
    };
  }

  global.FollowUpLocalShell = { create, hashBytes };
})(typeof window !== 'undefined' ? window : globalThis);
