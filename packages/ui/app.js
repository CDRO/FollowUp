/* FollowUp – Start der Seite: verbindet Hülle (Ausprägung) und Oberfläche, führt Menü, Statusleiste, Leisten und Sprache.
   Die Oberfläche kennt nur das Backend (FollowUpBackend-Vertrag) und die Hülle. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const { t, tn } = I18n;
  const UI = global.FollowUpUI;
  const Dialogs = global.FollowUpDialogs;
  const el = UI.el;
  const $ = id => document.getElementById(id);

  let shell = null;
  let backend = null;
  let board = null;
  let noteTimer = null;
  let filter = { q: '', person: null, due: '' }; // Suche und Filter: gelten für die Ansicht und den Druck, nicht für die Daten
  const banners = new Map();

  // ---------- Statusleiste, Leisten ----------

  function setStatus(text, state) {
    const node = $('status');
    node.textContent = text;
    node.dataset.state = state || '';
  }

  function drawState() {
    if (!shell) return;
    const s = shell.state();
    const storage = $('storageInfo');
    const label = s.connected ? t('Datei: {datei}', { datei: s.fileName })
      : s.pending ? t('Datei: {datei} (nicht verbunden)', { datei: s.fileName })
      : s.hasStore ? t('Nur in diesem Browser') : t('Kein Speicher: Änderungen gehen beim Schliessen verloren');
    storage.querySelector('.label').textContent = label;
    storage.classList.toggle('connected', s.connected);
    storage.classList.toggle('pending', !s.connected);
    storage.title = s.connected ? t('Das Board wird in diese Datei geschrieben und liegt zusätzlich als Kopie im Browser ({speicher}).', { speicher: s.store })
      : t('Das Board liegt als Kopie im Browser ({speicher}). Mit «Board ▾ › Board-Datei anlegen…» kommt es in eine Datei.', { speicher: s.store });
    if (noteTimer && (s.error || s.conflict)) { clearTimeout(noteTimer); noteTimer = null; } // das Wichtige verdrängt die kurze Meldung
    if (!noteTimer) {
      if (s.error) setStatus(t('Nicht gespeichert'), 'error');
      else if (s.saving) setStatus(t('Speichert …'), 'saving');
      else if (s.conflict) setStatus(t('Wartet auf deine Wahl'), 'error');
      else if (s.unsaved) setStatus(s.pending ? t('Im Browser gespeichert, noch nicht in der Datei') : t('Ungespeichert'), 'dirty');
      else setStatus(t('Gespeichert'), '');
    }
    $('disconnectBtn').hidden = !(s.connected || s.pending);
    $('createFileBtn').hidden = !s.fileSupported;
    document.body.dataset.saved = String(!s.saving && !s.unsaved && !s.error);
    drawFileHint(s);
  }

  /** Hinweis, solange ein Board mit Inhalt nur im Browser liegt. */
  function drawFileHint(s) {
    const wanted = !!board && board.columns.length > 0 && !s.connected && !s.pending && s.fileSupported && !sessionHas('followup.nofile.dismissed');
    if (!wanted) { hideBanner('nofile'); return; }
    if (banners.has('nofile')) return;
    showBanner('nofile', t('Dieses Board liegt nur in diesem Browser. Lege eine Datei an, damit es auf deinem Gerät liegt und du es weitergeben kannst.'), [
      { label: t('Board-Datei anlegen…'), run: () => shell.createFile() },
      { label: t('Später'), run: () => { sessionSet('followup.nofile.dismissed'); hideBanner('nofile'); } },
    ]);
  }

  function sessionHas(key) { try { return global.sessionStorage.getItem(key) === '1'; } catch (e) { return false; } }
  function sessionSet(key) { try { global.sessionStorage.setItem(key, '1'); } catch (e) { /* egal */ } }

  function showBanner(id, text, actions, kind) {
    hideBanner(id);
    const node = el('div', { class: 'banner' + (kind === 'error' ? ' banner-error' : ''), role: kind === 'error' ? 'alert' : 'status', 'data-banner': id },
      el('span', { text }),
      el('div', { class: 'actions' }, (actions || []).map(a => el('button', { type: 'button', class: 'small', text: a.label, on: { click: () => guard(a.run) } }))));
    banners.set(id, node);
    $('banners').append(node);
  }

  function hideBanner(id) {
    const node = banners.get(id);
    if (node) { node.remove(); banners.delete(id); }
  }

  /** Kurze Meldung in der Statusleiste; danach wieder der Speicherzustand. */
  function notify(text, state) {
    clearTimeout(noteTimer);
    setStatus(text, state || '');
    noteTimer = setTimeout(() => { noteTimer = null; drawState(); }, state === 'error' ? 6000 : 3500);
  }

  /** Führt eine Handlung aus; ein Fehler erscheint in der Statusleiste. */
  async function guard(fn) {
    try { return await fn(); }
    catch (e) {
      notify(UI.errorText(e), 'error');
      return undefined;
    }
  }

  // ---------- Board ----------

  async function refresh(focus) {
    board = await backend.getBoard();
    const name = board.name || t('Unbenanntes Board');
    $('boardName').textContent = name;
    document.title = `${name} – FollowUp`;
    const cards = board.columns.reduce((n, c) => n + c.count, 0);
    $('counts').textContent = `${tn('{n} Spalte', '{n} Spalten', board.columns.length)} · ${tn('{n} Karte', '{n} Karten', cards)}`;
    drawFilter();
    const seen = global.FollowUpBoardView.render($('board'), board, viewCtx, focus, { filter });
    const active = global.FollowUpRules.filterActive(filter);
    $('filterCount').textContent = active ? t('{n} von {alle} Karten', { n: seen.shown, alle: seen.total }) : '';
    $('filterResetBtn').hidden = !active;
    $('filterbar').classList.toggle('filter-active', active);
    drawState();
  }

  /** Die Filterleiste nach dem Board: die Liste der Personen, die gewählten Werte. Eine gelöschte Person fällt aus dem Filter. */
  function drawFilter() {
    $('filterbar').hidden = !board.columns.length;
    if (typeof filter.person === 'number' && !board.people.some(p => p.id === filter.person)) filter.person = null;
    const select = $('filterPerson');
    select.replaceChildren(
      el('option', { value: '', text: t('Alle Personen') }),
      ...board.people.map(p => el('option', { value: p.id, text: p.name })),
      el('option', { value: 'none', text: t('Ohne Person') }));
    select.value = filter.person == null ? '' : String(filter.person);
    $('filterDue').value = filter.due;
    if ($('searchInput').value !== filter.q && document.activeElement !== $('searchInput')) $('searchInput').value = filter.q;
  }

  function setupFilter() {
    const apply = () => guard(() => refresh());
    $('searchInput').addEventListener('input', () => { filter.q = $('searchInput').value; apply(); });
    $('searchInput').addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && $('searchInput').value) { ev.preventDefault(); $('searchInput').value = ''; filter.q = ''; apply(); }
    });
    $('filterPerson').addEventListener('change', () => { const v = $('filterPerson').value; filter.person = v === '' ? null : v === 'none' ? 'none' : Number(v); apply(); });
    $('filterDue').addEventListener('change', () => { filter.due = $('filterDue').value; apply(); });
    $('filterResetBtn').addEventListener('click', () => { filter = { q: '', person: null, due: '' }; $('searchInput').value = ''; apply(); });
  }

  /** Eine Änderung am Board: ausführen, neu zeichnen, Fokus setzen. Nach einem Fehler bleibt die Eingabe im Feld
   *  «Karte hinzufügen» stehen (focus.keep), damit nichts Getipptes verloren geht. */
  async function act(fn, focus) {
    let failed = false;
    try { await fn(); }
    catch (e) { failed = true; notify(UI.errorText(e), 'error'); }
    await refresh(failed && focus ? Object.assign({}, focus, { keep: true }) : focus);
  }

  const dialogCtx = { get backend() { return backend; }, get shell() { return shell; } };

  async function pickStructure() {
    const picked = await shell.readStructureFile();
    if (!picked) return;
    const result = await Dialogs.applyStructure(dialogCtx, board, picked);
    if (!result) return;
    await refresh();
    const parts = [tn('{n} Spalte', '{n} Spalten', result.columns), tn('{n} Karte zugeordnet', '{n} Karten zugeordnet', result.moved)];
    notify(result.over.length
      ? t('Struktur übernommen: {teile}. Über der Limite: {spalten}.', { teile: parts.join(', '), spalten: result.over.join(', ') })
      : t('Struktur übernommen: {teile}.', { teile: parts.join(', ') }));
  }

  /** Eine mitgelieferte Struktur für das offene Board: wählen, bestehende Spalten zuordnen, übernehmen. */
  async function pickTemplate() {
    const picked = await Dialogs.pickTemplate();
    if (!picked) return;
    const result = await Dialogs.applyStructure(dialogCtx, board, picked);
    if (!result) return;
    await refresh();
    notify(t('Struktur übernommen: {teile}.', { teile: [tn('{n} Spalte', '{n} Spalten', result.columns), tn('{n} Karte zugeordnet', '{n} Karten zugeordnet', result.moved)].join(', ') }));
  }

  const viewCtx = {
    get backend() { return backend; },
    act,
    // verschieben über eine Spaltengrenze: der Vertrag der Zielspalte gilt (Dialogs.moveCard fragt nach, wo etwas zu bestätigen ist)
    moveCard: (id, laneId, options) => act(() => Dialogs.moveCard(dialogCtx, id, laneId, options), { card: id }),
    editContract: (lane, parent) => guard(async () => {
      await Dialogs.contract(dialogCtx, lane, parent ? global.FollowUpRules.leafLabel(parent.name, lane.name) : lane.name);
      await refresh({ column: lane.id });
    }),
    pickTemplate: () => guard(pickTemplate),
    openCard: card => guard(async () => {
      const result = await Dialogs.card(dialogCtx, card, board);
      await refresh(result && !result.deleted ? { card: card.id } : undefined);
    }),
    deleteCard: card => guard(async () => {
      if (!(await UI.confirm(t('Die Karte «{karte}» löschen?', { karte: card.title }), t('Löschen'), { danger: true, title: t('Karte löschen') }))) return;
      await act(() => backend.deleteCard(card.id));
    }),
    editColumn: col => guard(async () => { if (await Dialogs.column(dialogCtx, col)) await refresh({ column: col.id }); }),
    deleteColumn: col => guard(async () => { if (await Dialogs.deleteColumn(dialogCtx, col, board)) await refresh(); else await refresh({ column: col.id }); }),
    splitColumn: col => guard(async () => {
      const done = await Dialogs.split(dialogCtx, col);
      await refresh(done ? { add: done.subs[0].id } : { column: col.id });
    }),
    unsplitColumn: col => guard(async () => { await Dialogs.unsplit(dialogCtx, col); await refresh({ column: col.id }); }),
    addColumn: () => guard(async () => {
      const created = await Dialogs.column(dialogCtx, null);
      if (created) await refresh({ add: created.id });
    }),
    simpleStart: () => act(() => backend.applyStructure(Dialogs.simpleStructure(), {})),
    pickStructure: () => guard(pickStructure),
  };

  // ---------- Menü, Tasten, Sprache ----------

  function setupMenu() {
    const menuBtn = $('menuBtn');
    const menu = $('menu');
    menuBtn.addEventListener('click', () => UI.toggleMenu(menuBtn, menu));
    const item = (id, fn) => $(id).addEventListener('click', () => { UI.closeMenus(); guard(fn); });
    item('newBoardBtn', async () => { if (await Dialogs.newBoard(dialogCtx)) notify(t('Neues Board angelegt.')); });
    item('structureBtn', pickStructure);
    item('templateBtn', pickTemplate);
    item('reviewBtn', () => Dialogs.review(dialogCtx, board));
    item('downloadStructureBtn', () => shell.downloadStructure());
    item('peopleBtn', async () => { await Dialogs.people(dialogCtx); await refresh(); });
    item('swimlanesBtn', async () => { await Dialogs.swimlanes(dialogCtx); await refresh(); });
    item('historyBtn', () => Dialogs.history(dialogCtx));
    item('printBtn', () => global.FollowUpPrint.print(board, { filter }));
    item('exportBtn', () => Dialogs.exportBoard(dialogCtx, board));
    item('settingsBtn', async () => { if (await Dialogs.settings(dialogCtx, board)) await refresh(); });
    item('createFileBtn', async () => { if (await shell.createFile()) notify(t('Das Board liegt jetzt in der Datei «{datei}».', { datei: shell.state().fileName })); });
    item('openFileBtn', async () => { if (await shell.openFile()) notify(t('Board geöffnet.')); });
    item('disconnectBtn', async () => { await shell.disconnect(); notify(t('Dateiverbindung getrennt. Das Board liegt weiter im Browser.')); });
    item('downloadBtn', () => shell.downloadCopy());
    item('backupsBtn', () => Dialogs.backups(dialogCtx));
    item('helpBtn', openHelp);
    $('addColumnBtn').addEventListener('click', viewCtx.addColumn);
    $('boardNameBtn').addEventListener('click', () => guard(async () => { if (await Dialogs.settings(dialogCtx, board)) await refresh(); }));
    $('helpCloseBtn').addEventListener('click', () => $('helpDialog').close());
  }

  function openHelp() {
    const dlg = $('helpDialog');
    if (!dlg.open) dlg.showModal();
  }

  function setupKeys() {
    document.addEventListener('keydown', ev => {
      if (ev.key === 'F1') { ev.preventDefault(); openHelp(); return; }
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (ev.key === 'p' || ev.key === 'P') && board && !document.querySelector('dialog[open]')) {
        ev.preventDefault(); // Ctrl+P druckt das Board als Dokument, nicht die Seite, wie sie ist
        guard(() => global.FollowUpPrint.print(board, { filter }));
        return;
      }
      const typing = ev.target instanceof HTMLElement && ev.target.closest('input, textarea, select, dialog');
      if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === '/') { ev.preventDefault(); $('searchInput').focus(); $('searchInput').select(); return; }
      if (ev.key === 'n' || ev.key === 'N') {
        const input = document.querySelector('[data-lane] .add-card input');
        if (input) { ev.preventDefault(); input.focus(); }
      }
    });
  }

  function setupLanguage() {
    const list = I18n.available();
    const row = $('langRow');
    if (list.length < 2) return;
    const select = $('langSelect');
    select.replaceChildren(...list.map(p => el('option', { value: p.code, text: p.name, selected: p.code === I18n.language() })));
    select.addEventListener('change', () => guard(async () => {
      await shell.flush();
      I18n.setLanguage(select.value, true);
      global.location.reload();
    }));
    row.hidden = false;
  }

  // ---------- Agent des Browsers (WebMCP) ----------

  /** Meldet die Werkzeuge der Seite beim Agenten des Browsers an, wo der Browser WebMCP kennt. Der Katalog arbeitet über das
   *  Backend eines Agenten: Verträge und Regeln des Boards gelten für ihn hart. Nach einer Änderung zeichnet die Seite neu. */
  async function attachAgent() {
    const WebMcp = global.NoNotesWebMcp;
    if (!WebMcp || !WebMcp.available()) return;
    const catalog = global.FollowUpAgent.create(shell.agentBackend(), {});
    const attached = await WebMcp.attach({
      catalog,
      onChange: async () => { await refresh(); notify(t('Ein Agent hat das Board geändert.')); },
      log: (...m) => global.console.warn(...m),
    });
    if (!attached.attached) return;
    const info = $('agentInfo');
    info.textContent = tn('Agent: {n} Werkzeug', 'Agent: {n} Werkzeuge', attached.tools.length);
    info.title = t('Der Agent dieses Browsers kann das Board lesen und Karten bearbeiten. Verträge, Limiten und die Struktur bleiben bei dir.');
    info.hidden = false;
  }

  // ---------- Start ----------

  function bootError(e) {
    const box = $('bootError');
    $('bootErrorText').textContent = UI.errorText(e);
    box.hidden = false;
    $('app').hidden = true;
    document.body.dataset.ready = 'error';
  }

  async function boot() {
    I18n.init();
    I18n.translateDom(document.body);
    $('version').textContent = global.FOLLOWUP_VERSION && global.FOLLOWUP_VERSION !== 'dev' ? global.FOLLOWUP_VERSION : '';
    const host = {
      onState: drawState,
      renderAll: () => guard(() => refresh()),
      showBanner, hideBanner, notify,
      confirm: (text, okLabel) => UI.confirm(text, okLabel, { danger: true }),
    };
    try {
      shell = global.FollowUpEdition.createShell(host);
      backend = await shell.start();
      const missing = global.FollowUpBackend.missing(backend);
      if (missing.length) throw new Error('Backend ohne: ' + missing.join(', ')); // i18n-ignore
      setupMenu();
      setupKeys();
      setupFilter();
      setupLanguage();
      $('app').hidden = false;
      await refresh();
      await attachAgent().catch(e => global.console.warn('WebMCP', e));
      document.body.dataset.ready = 'true';
    } catch (e) { bootError(e); }
  }

  global.FollowUpApp = { boot, refresh: () => refresh(), state: () => (shell ? shell.state() : null), flush: () => shell.flush() };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
