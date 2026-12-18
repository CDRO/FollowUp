/* FollowUp – Start der Seite: verbindet Hülle (Ausprägung) und Oberfläche, führt Menü, Statusleiste, Leisten und Sprache.
   Die Oberfläche kennt nur das Backend (FollowUpBackend-Vertrag) und die Hülle. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const { t, tn } = I18n;
  const UI = global.FollowUpUI;
  const Dialogs = global.FollowUpDialogs;
  const Theme = global.FollowUpTheme;
  const Plugins = global.FollowUpPlugins;
  const el = UI.el;
  const $ = id => document.getElementById(id);

  let shell = null;
  let backend = null;
  let board = null;
  let noteTimer = null;
  let pluginsReady = false;
  const pluginSettings = new Map(); // Kennung → Funktion, die die Einstellungen der Erweiterung öffnet (ctx.settings)
  let filter = { q: '', person: null, tag: null, due: '', priority: '', blocked: false }; // Suche und Filter: gelten für die Ansicht und den Druck, nicht für die Daten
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
      : t('Das Board liegt als Kopie im Browser ({speicher}). Mit «Datei ▾ › Board-Datei anlegen…» kommt es in eine Datei.', { speicher: s.store });
    if (noteTimer && (s.error || s.conflict || s.held)) { clearTimeout(noteTimer); noteTimer = null; } // das Wichtige verdrängt die kurze Meldung
    if (!noteTimer) {
      if (s.held) setStatus(t('Nicht gespeichert: bitte entscheiden (Leiste oben)'), 'error');
      else if (s.retrying) setStatus(s.connected ? t('Im Browser gespeichert, noch nicht in der Datei – wird weiter versucht') : t('Noch nicht gespeichert – wird weiter versucht'), 'dirty');
      else if (s.error) setStatus(t('Nicht gespeichert'), 'error');
      else if (s.saving) setStatus(t('Speichert …'), 'saving');
      else if (s.conflict) setStatus(t('Wartet auf deine Wahl'), 'error');
      else if (s.unsaved) setStatus(s.pending ? t('Im Browser gespeichert, noch nicht in der Datei') : t('Ungespeichert'), 'dirty');
      else setStatus(t('Gespeichert'), '');
    }
    $('disconnectBtn').hidden = !(s.connected || s.pending);
    $('createFileBtn').hidden = !s.fileSupported;
    document.body.dataset.saved = String(!s.saving && !s.unsaved && !s.error && !s.retrying && !s.held);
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
    global.FollowUpTheme.setAccent(board.accent);
    drawFilter();
    const seen = global.FollowUpBoardView.render($('board'), board, viewCtx, focus, { filter });
    emit('board:rendered', { board });
    maybeAskBacklog();
    if (wantedCard) setTimeout(openWantedCard, 0);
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
    if (typeof filter.tag === 'number' && !board.tags.some(x => x.id === filter.tag)) filter.tag = null;
    const tagSelect = $('filterTag');
    tagSelect.replaceChildren(
      el('option', { value: '', text: t('Alle Tags') }),
      ...board.tags.map(x => el('option', { value: x.id, text: x.name })),
      el('option', { value: 'none', text: t('Ohne Tag') }));
    tagSelect.value = filter.tag == null ? '' : String(filter.tag);
    $('filterTagField').hidden = !board.tags.length;
    $('filterDue').value = filter.due;
    $('filterPriority').value = filter.priority;
    $('filterBlocked').checked = filter.blocked;
    if ($('searchInput').value !== filter.q && document.activeElement !== $('searchInput')) $('searchInput').value = filter.q;
  }

  function setupFilter() {
    const apply = () => guard(() => refresh());
    $('searchInput').addEventListener('input', () => { filter.q = $('searchInput').value; apply(); });
    $('searchInput').addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && $('searchInput').value) { ev.preventDefault(); $('searchInput').value = ''; filter.q = ''; apply(); }
    });
    $('filterPerson').addEventListener('change', () => { const v = $('filterPerson').value; filter.person = v === '' ? null : v === 'none' ? 'none' : Number(v); apply(); });
    $('filterTag').addEventListener('change', () => { const v = $('filterTag').value; filter.tag = v === '' ? null : v === 'none' ? 'none' : Number(v); apply(); });
    $('filterDue').addEventListener('change', () => { filter.due = $('filterDue').value; apply(); });
    $('filterPriority').addEventListener('change', () => { filter.priority = $('filterPriority').value; apply(); });
    $('filterBlocked').addEventListener('change', () => { filter.blocked = $('filterBlocked').checked; apply(); });
    $('filterResetBtn').addEventListener('click', () => { filter = { q: '', person: null, tag: null, due: '', priority: '', blocked: false }; $('searchInput').value = ''; apply(); });
  }

  /** Eine Änderung am Board: ausführen, neu zeichnen, Fokus setzen. Nach einem Fehler bleibt die Eingabe im Feld
   *  «Karte hinzufügen» stehen (focus.keep), damit nichts Getipptes verloren geht. */
  async function act(fn, focus) {
    let failed = false;
    try { await fn(); }
    catch (e) { failed = true; notify(UI.errorText(e), 'error'); }
    await refresh(failed && focus ? Object.assign({}, focus, { keep: true }) : focus);
  }

  /** Ein Link auf eine Karte: diese Seite mit dem Board und dem Schlüssel der Karte (#b=…&card=FU-12). */
  const cardLink = c => global.location.href.split('#')[0] + '#b=' + encodeURIComponent(shell.state().boardId) + '&card=' + encodeURIComponent(c.key);
  const dialogCtx = { get backend() { return backend; }, get shell() { return shell; }, cardLink };

  // ---------- Link auf eine Karte ----------
  // Steht in der Adresse ein Schlüssel (#b=…&card=FU-12), öffnet sich die Karte, sobald ihr Board gezeichnet ist. Die Hülle schreibt
  // die Adresse danach wieder auf das Board allein.
  let wantedCard = null;
  const hashParam = name => { const m = new RegExp(`[#&]${name}=([^&]*)`).exec(global.location.hash || ''); return m ? decodeURIComponent(m[1]) : null; };
  function noteWantedCard() {
    const key = hashParam('card');
    if (key) wantedCard = { key, board: hashParam('b') };
  }
  function openWantedCard() {
    if (!wantedCard || !board) return;
    if (wantedCard.board && shell.state().boardId !== wantedCard.board) return; // das Board wird noch gewechselt
    const { key } = wantedCard;
    wantedCard = null;
    const n = global.FollowUpRules.cardNumber(key);
    const hit = n == null ? null : global.FollowUpBoardView.lanes(board).flatMap(l => l.cards).find(c => c.id === n);
    if (hit) viewCtx.openCard(hit);
    else notify(t('Die Karte «{schluessel}» gibt es in diesem Board nicht.', { schluessel: key }), 'error');
  }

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
    // Shift+Enter in «Karte hinzufügen»: anlegen und gleich öffnen, der Fokus in der Beschreibung
    createAndOpen: (laneId, data, focus) => guard(async () => {
      let created = null;
      await act(async () => { created = await backend.createCard(laneId, data); }, focus);
      if (created) await viewCtx.openCard(created, { describe: true });
    }),
    // verschieben über eine Spaltengrenze: der Vertrag der Zielspalte gilt (Dialogs.moveCard fragt nach, wo etwas zu bestätigen ist)
    // verweigert eine Regel das Verschieben, erscheint die Meldung unten links und das Ereignis «card:move-refused» (Erweiterungen)
    moveCard: (id, laneId, options) => act(async () => {
      try { await Dialogs.moveCard(dialogCtx, id, laneId, options); }
      catch (e) {
        if (!global.FollowUpBackend.isMoveRefusal(e)) throw e;
        global.FollowUpBoardView.moveRefused($('board'), board, e, id, laneId, options, detail => { emit('card:move-refused', detail); });
      }
    }, { card: id }),
    editContract: (lane, parent) => guard(async () => {
      await Dialogs.contract(dialogCtx, lane, parent ? global.FollowUpRules.leafLabel(parent.name, lane.name) : lane.name);
      await refresh({ column: lane.id });
    }),
    pickTemplate: () => guard(pickTemplate),
    editSwimlane: lane => guard(async () => { await Dialogs.swimlane(dialogCtx, lane, board); await refresh(); }),
    openCard: (card, options) => guard(async () => {
      const result = await Dialogs.card(dialogCtx, card, board, options);
      await refresh(result && result.split ? { card: result.split[0] } : result && !result.deleted ? { card: card.id } : undefined);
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

  // ---------- Darstellung (Fassung, Theme) und Erweiterungen ----------

  const KEY_PLUGINS = 'followup.plugins';
  const DEFAULT_PLUGINS = ['themes.js']; // die mitgelieferten Themes sind eingeschaltet, bis die Person sie ausschaltet

  function chosenPlugins() {
    try {
      const raw = global.localStorage.getItem(KEY_PLUGINS);
      const list = raw == null ? DEFAULT_PLUGINS : JSON.parse(raw);
      return Array.isArray(list) ? list.filter(f => typeof f === 'string' && Plugins.cleanFile(f)) : DEFAULT_PLUGINS.slice();
    } catch (e) { return DEFAULT_PLUGINS.slice(); }
  }
  function storePlugins(list) {
    try { global.localStorage.setItem(KEY_PLUGINS, JSON.stringify(list)); } catch (e) { /* gilt dann für die Sitzung */ }
  }

  /** Was eine Erweiterung von der App bekommt (docs/PLUGINS.md). Schnittstelle 1: nur Neues kommt dazu. */
  function pluginContext(entry) {
    return {
      api: Plugins.API,
      id: entry.id,
      version: global.FOLLOWUP_VERSION,
      language: () => I18n.language(),
      themes: {
        add: list => Theme.add(entry.id, list),
        remove: () => Theme.removeOwner(entry.id),
        list: () => Theme.list().map(x => ({ id: x.id, label: x.label, scheme: x.scheme })),
        active: () => (Theme.active() ? Theme.active().id : null),
        choose: (id, options) => Theme.choose(id, options),
        onChange: fn => Theme.onChange(fn),
      },
      storage: {
        get: key => { try { const raw = global.localStorage.getItem(`followup.plugin.${entry.id}.${key}`); return raw == null ? null : JSON.parse(raw); } catch (e) { return null; } },
        set: (key, value) => { try { if (value == null) global.localStorage.removeItem(`followup.plugin.${entry.id}.${key}`); else global.localStorage.setItem(`followup.plugin.${entry.id}.${key}`, JSON.stringify(value)); } catch (e) { /* gilt dann für die Sitzung */ } },
      },
      settings: fn => { if (typeof fn === 'function') pluginSettings.set(entry.id, fn); else pluginSettings.delete(entry.id); },
      ui: { el, dialog: UI.dialog, field: UI.field, option: UI.option, confirm: UI.confirm },
      on: (event, fn) => Plugins.on(entry.id, event, fn),
      getBoard: () => backend.getBoard(),
      notify: text => notify(String(text)),
    };
  }

  function emit(event, data) {
    if (pluginsReady) Plugins.emit(event, data).catch(e => global.console.warn(e));
  }

  /** Die Datei im Ordner plugins/, die die Erweiterung mit dieser Kennung bringt (aus dem Verzeichnis oder schon geladen). */
  function pluginFile(id) {
    const known = Plugins.available().find(a => a.id === id) || Plugins.all().find(p => p.id === id);
    return known ? known.file : null;
  }
  /** Kennungen, die die Erweiterung in dieser Datei braucht (requires). */
  function pluginNeeds(file) {
    const loaded = Plugins.all().find(p => p.file === file);
    if (loaded && loaded.def) return Plugins.requiresOf(loaded.def);
    const listed = Plugins.available().find(a => a.file === file);
    return listed ? listed.requires || [] : [];
  }
  /** Die gewählten Dateien so, dass jede nach dem kommt, was sie braucht; was fehlt, kommt dazu. */
  function withNeeds(files) {
    const out = [];
    const add = (file, seen) => {
      if (out.includes(file) || seen.includes(file)) return;
      for (const id of pluginNeeds(file)) { const dep = pluginFile(id); if (dep) add(dep, seen.concat([file])); }
      out.push(file);
    };
    for (const f of files) add(f, []);
    return out;
  }

  async function startPlugins() {
    const chosen = withNeeds(chosenPlugins());
    await Plugins.loadAll(chosen);
    await Plugins.activateAll(pluginContext);
    pluginsReady = true;
    emit('ready', { board });
  }

  /** Schaltet eine Erweiterung ein oder aus. Ein: was sie braucht (requires), kommt zuerst mit. Aus: was sie braucht hat,
   *  geht mit aus. Ergibt ihren Eintrag. */
  async function setPlugin(file, on) {
    if (on) {
      for (const id of pluginNeeds(file)) { const dep = pluginFile(id); if (dep && dep !== file && !pluginOn(dep)) await setPlugin(dep, true); }
    } else {
      const entry = Plugins.all().find(p => p.file === file);
      const id = entry && entry.id ? entry.id : (Plugins.available().find(a => a.file === file) || {}).id;
      if (id) for (const other of chosenPlugins()) if (other !== file && pluginNeeds(other).includes(id)) await setPlugin(other, false);
    }
    const list = chosenPlugins().filter(f => f !== file);
    if (on) list.push(file);
    storePlugins(list);
    let entry = Plugins.all().find(p => p.file === file);
    if (on) {
      if (!entry) { entry = await Plugins.load(file); await Plugins.activateAll(pluginContext); }
      else await Plugins.activate(entry, pluginContext);
    } else if (entry) {
      Plugins.disable(entry);
      if (entry.id) { Theme.removeOwner(entry.id); pluginSettings.delete(entry.id); }
    }
    return Plugins.all().find(p => p.file === file) || null;
  }
  const pluginOn = file => { const e = Plugins.all().find(p => p.file === file); return !!e && (e.status === 'active' || e.status === 'loaded' || e.fixed); };

  function pluginState(entry) {
    if (!entry) return '';
    if (entry.status === 'error') return t('Fehler: {grund}', { grund: entry.error });
    if (entry.status === 'off' && entry.needsReload) return t('Ausgeschaltet; ganz weg ist sie nach dem Neuladen der Seite.');
    if (entry.error) return t('Fehler: {grund}', { grund: entry.error });
    return '';
  }

  async function pluginsDialog() {
    const list = el('div', { class: 'plugin-list' });
    const draw = () => {
      const loaded = Plugins.all();
      const known = Plugins.available();
      for (const p of loaded) if (!known.some(k => k.file === p.file)) known.push({ file: p.file, name: p.name, description: p.description, version: p.version });
      const chosen = chosenPlugins();
      list.replaceChildren(...(known.length ? known.map(k => {
        const entry = loaded.find(p => p.file === k.file);
        const fixed = !!(entry && entry.fixed);
        const box = el('input', { type: 'checkbox', checked: fixed || chosen.includes(k.file), disabled: fixed, 'data-plugin': k.file });
        box.addEventListener('change', () => guard(async () => { await setPlugin(k.file, box.checked); draw(); }));
        const state = pluginState(entry);
        const names = id => { const a = known.find(x => x.id === id); return a ? a.name : id; };
        const needs = (k.requires && k.requires.length ? k.requires : (entry && entry.def ? Plugins.requiresOf(entry.def) : []));
        const opener = entry && entry.id && entry.status === 'active' ? pluginSettings.get(entry.id) : null;
        return el('div', { class: 'plugin-row' }, el('label', { class: 'option plugin-option' }, box, el('span', null,
          el('span', { class: 'plugin-name', text: (entry && entry.valid ? entry.name : k.name) + (k.version ? ' ' + k.version : '') }),
          (entry && entry.valid ? entry.description : k.description) ? el('small', { text: entry && entry.valid ? entry.description : k.description }) : null,
          el('small', { class: 'plugin-file', text: fixed ? t('{datei} (fest eingebaut)', { datei: k.file }) : k.file }),
          needs.length ? el('small', { class: 'plugin-needs', text: t('Braucht: {namen}. Wird mit eingeschaltet; ohne sie geht auch diese aus.', { namen: needs.map(names).join(', ') }) }) : null,
          state ? el('small', { class: 'form-error', text: state }) : null)),
          opener ? el('button', { type: 'button', class: 'small', 'data-settings': entry.id, text: t('Einstellungen…'), on: { click: () => guard(async () => { await opener(); }) } }) : null);
      }) : [el('p', { class: 'hint', text: t('Im Ordner «plugins» liegt keine Erweiterung.') })]));
    };
    draw();
    const file = el('input', { type: 'text', placeholder: 'meine-erweiterung.js', 'aria-label': t('Dateiname im Ordner «plugins»'), autocomplete: 'off' });
    const add = el('button', { type: 'button', class: 'small', text: t('Laden'), on: { click: () => guard(async () => {
      const name = Plugins.cleanFile(file.value);
      if (!name) { notify(t('Bitte den Namen einer .js-Datei im Ordner «plugins» eingeben.')); return; }
      await setPlugin(name, true);
      file.value = '';
      draw();
    }) } });
    await UI.dialog({
      title: t('Erweiterungen'),
      lead: t('Eine Erweiterung ist eine Skriptdatei im Ordner «plugins» neben der App. Sie läuft mit allen Rechten der Seite und kann das Board lesen: Schalte nur ein, was du kennst. Die Wahl gilt für diesen Browser.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      body: [list, el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Weitere Datei laden') }), el('div', { class: 'manage-add' }, file, add))],
    });
  }

  async function appearanceDialog() {
    const modeNames = { system: t('Wie das System'), light: t('Hell'), dark: t('Dunkel') };
    const modes = Theme.MODES.map(m => {
      const input = el('input', { type: 'radio', name: 'themeMode', value: m, checked: Theme.mode() === m });
      input.addEventListener('change', () => { if (input.checked) Theme.setMode(m); });
      return el('label', { class: 'mode-choice' }, input, el('span', { text: modeNames[m] }));
    });
    const gallery = el('div', { class: 'theme-gallery', role: 'radiogroup', 'aria-label': t('Theme') });
    const hint = el('p', { class: 'hint theme-hint' });
    const tile = (id, label, colors, background, scheme) => {
      const input = el('input', { type: 'radio', name: 'themeId', value: id, checked: (Theme.active() ? Theme.active().id : '') === id, 'aria-label': label });
      input.addEventListener('change', () => { if (input.checked) { Theme.choose(id || null); drawHint(); } });
      const preview = el('span', { class: 'theme-preview', 'aria-hidden': 'true' },
        el('span', { class: 'theme-preview-col' }, el('span', { class: 'theme-preview-card' }), el('span', { class: 'theme-preview-card theme-preview-accent' })),
        el('span', { class: 'theme-preview-col' }, el('span', { class: 'theme-preview-card' })));
      if (colors) {
        preview.style.background = background || colors.bg;
        preview.style.backgroundColor = colors.bg;
        for (const col of preview.querySelectorAll('.theme-preview-col')) col.style.background = colors.column;
        for (const card of preview.querySelectorAll('.theme-preview-card')) { card.style.background = colors.panel; card.style.borderColor = colors.border; }
        preview.querySelector('.theme-preview-accent').style.background = colors.accent;
      }
      return el('label', { class: 'theme-tile' + (id ? '' : ' theme-none'), 'data-theme-id': id, 'data-scheme': scheme || null }, input, preview, el('span', { class: 'theme-name', text: label }));
    };
    function drawHint() {
      const active = Theme.active();
      hint.textContent = active
        ? (active.scheme === 'dark' ? t('Dieses Theme ist dunkel; «Hell / Dunkel» gilt wieder, wenn kein Theme gewählt ist.') : t('Dieses Theme ist hell; «Hell / Dunkel» gilt wieder, wenn kein Theme gewählt ist.'))
        : (Theme.list().length ? t('Ein Theme setzt die Farben und den Hintergrund des Boards. Die Farben der Karten, Spalten und Bahnen bleiben.')
          : t('Themes kommen aus der Erweiterung «Themes»: «Ansicht ▾ › Erweiterungen…».'));
      for (const m of modes) m.querySelector('input').disabled = !!active;
      drawMotion();
    }
    const moving = el('input', { type: 'checkbox', name: 'themeMotion', checked: global.FollowUpMotion.enabled() });
    moving.addEventListener('change', () => { global.FollowUpMotion.setEnabled(moving.checked); drawMotion(); });
    const tune = el('button', { type: 'button', class: 'motion-tune', text: t('Bewegung anpassen…'), on: { click: () => {
      // «Darstellung» geht zu, damit die Vorschau auf dem Board zu sehen ist
      const theme = Theme.active();
      if (!theme || !theme.motion) return;
      const open = tune.closest('dialog');
      if (open) open.close();
      motionDialog(theme);
    } } });
    function drawMotion() {
      const theme = Theme.active();
      tune.disabled = !(theme && theme.motion && (theme.motion.controls || []).length && moving.checked);
    }
    const themes = Theme.list();
    const plain = global.FollowUpColors.BASE[Theme.mode() === 'dark' ? 'dark' : 'light'];
    gallery.replaceChildren(tile('', t('Kein Theme'), Object.assign({ column: global.FollowUpColors.mix(plain.panel, plain.bg, 0.55) }, plain), '', null), ...themes.map(x => tile(x.id, x.label, x.resolved, x.background, x.scheme)));
    drawHint();
    await UI.dialog({
      title: t('Darstellung'),
      lead: t('Gilt für diesen Browser. Die Hauptfarbe und die Farben der Karten gehören zum Board und stehen in den Board-Einstellungen.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      wide: true,
      body: [el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Hell / Dunkel') }), el('div', { class: 'mode-row' }, modes)),
        el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Theme') }), gallery, hint,
          UI.option(moving, t('Bewegung'), t('Manche Themes bewegen Teile ihres Hintergrunds, langsam und leise. Ohne Haken steht alles still; ist im System «Bewegung reduzieren» gesetzt, ist er zuerst aus.')),
          el('div', { class: 'motion-tune-row' }, tune))],
    });
  }

  /** Die Bewegung eines Themes selbst einstellen: die Regler des Themes, die Vorschau gleich auf dem Board, «Standard». Gilt
   *  für dieses Theme in diesem Browser (FollowUpMotion.setUserParams). */
  async function motionDialog(theme) {
    const Motion = global.FollowUpMotion;
    const lang = global.NoNotesI18n.language().toLowerCase();
    const local = (de, other) => (other && (other[lang] || other[lang.split('-')[0]])) || de;
    const defaults = Object.assign({}, theme.motion.params);
    let draft = Motion.paramsOf(theme);
    const preview = () => Motion.apply(theme, { params: draft });
    const show = (c, v) => {
      const n = Number(v);
      const digits = Number(c.step) < .1 ? 2 : Number(c.step) < 1 ? 1 : 0;
      return (digits ? n.toFixed(digits) : String(Math.round(n))) + (c.unit || '');
    };
    const fields = el('div', { class: 'motion-controls' });
    function draw() {
      fields.replaceChildren(...theme.motion.controls.map((c, i) => {
        const id = 'motionCtl' + i;
        const label = local(c.label, c.labels);
        if (c.type === 'select') {
          const select = el('select', { id, name: c.key }, c.options.map(([v, de, other]) => el('option', { value: String(v), text: local(de, other), selected: String(v) === String(draft[c.key]) })));
          select.addEventListener('change', () => { const o = c.options.find(x => String(x[0]) === select.value); draft = Object.assign({}, draft, { [c.key]: o ? o[0] : select.value }); preview(); });
          return el('div', { class: 'motion-control' }, el('label', { for: id, text: label }), select);
        }
        const out = el('output', { for: id, text: show(c, draft[c.key]) });
        const slider = el('input', { type: 'range', id, name: c.key, min: String(c.min), max: String(c.max), step: String(c.step), value: String(draft[c.key]) });
        slider.addEventListener('input', () => { draft = Object.assign({}, draft, { [c.key]: Number(slider.value) }); out.textContent = show(c, slider.value); preview(); });
        return el('div', { class: 'motion-control' }, el('label', { for: id }, el('span', { text: label }), out), slider);
      }));
    }
    draw();
    const saved = await UI.dialog({
      title: t('Bewegung von «{name}»', { name: (Theme.list().find(x => x.id === theme.id) || theme).label || theme.name }),
      lead: t('Gilt für dieses Theme in diesem Browser. Was du verschiebst, siehst du gleich auf dem Board.'),
      className: 'motion-dialog',
      body: fields,
      extra: [{ label: t('Standard'), run: () => { draft = Object.assign({}, defaults); draw(); preview(); } }],
      onSubmit: () => { Motion.setUserParams(theme, draft); return true; },
    });
    if (!saved) Motion.apply(theme);
  }

  // ---------- Menü, Tasten, Sprache ----------

  function setupMenu() {
    // die Menüleiste: jedes Menü ist ein Knopf mit seinem Feld
    for (const node of document.querySelectorAll('.menubar .menu')) {
      const button = node.querySelector('button[aria-haspopup]');
      const panel = node.querySelector('.menu-panel');
      button.addEventListener('click', () => UI.toggleMenu(button, panel));
    }
    $('boardNameBtn').addEventListener('click', () => guard(boardMenu));
    const item = (id, fn) => $(id).addEventListener('click', () => { UI.closeMenus(); guard(fn); });
    item('newBoardBtn', newBoard);
    item('structureBtn', pickStructure);
    item('templateBtn', pickTemplate);
    item('reviewBtn', () => Dialogs.review(dialogCtx, board));
    item('downloadStructureBtn', () => shell.downloadStructure());
    item('peopleBtn', async () => { await Dialogs.people(dialogCtx); await refresh(); });
    item('tagsBtn', async () => { await Dialogs.tags(dialogCtx); await refresh(); });
    item('swimlanesBtn', async () => { await Dialogs.swimlanes(dialogCtx); await refresh(); });
    item('historyBtn', () => Dialogs.history(dialogCtx));
    item('printBtn', () => global.FollowUpPrint.print(board, { filter }));
    item('exportBtn', () => Dialogs.exportBoard(dialogCtx, board));
    item('importCsvBtn', async () => {
      const report = await Dialogs.importCsv(dialogCtx, board);
      if (!report) return;
      await refresh();
      notify(t('Import: {neu}, {geaendert}.', { neu: tn('{n} neue Karte', '{n} neue Karten', report.created), geaendert: tn('{n} Karte geändert', '{n} Karten geändert', report.updated) })
        + (report.errors.length ? ' ' + tn('{n} Zeile nicht übernommen.', '{n} Zeilen nicht übernommen.', report.errors.length) : ''), report.errors.length ? 'error' : undefined);
    });
    item('settingsBtn', async () => { if (await Dialogs.settings(dialogCtx, board)) await refresh(); });
    item('createFileBtn', async () => { if (await shell.createFile()) notify(t('Das Board liegt jetzt in der Datei «{datei}».', { datei: shell.state().fileName })); });
    item('openFileBtn', openBoardFile);
    item('disconnectBtn', async () => { await shell.disconnect(); notify(t('Dateiverbindung getrennt. Das Board liegt weiter im Browser.')); });
    item('downloadBtn', () => shell.downloadCopy());
    item('backupsBtn', () => Dialogs.backups(dialogCtx));
    item('appearanceBtn', appearanceDialog);
    item('remindersBtn', remindersDialog);
    item('pluginsBtn', pluginsDialog);
    $('helpBtn').addEventListener('click', openHelp);
    $('addColumnBtn').addEventListener('click', viewCtx.addColumn);
    $('helpCloseBtn').addEventListener('click', () => $('helpDialog').close());
  }

  // ---------- Ideensammlung: bei einer älteren Datei einmal je Sitzung fragen ----------

  const askedBacklog = new Set();
  function maybeAskBacklog() {
    if (!board || board.backlogColumn != null || !board.columns.some(c => !c.isDone) || askedBacklog.has(board.id) || document.querySelector('dialog[open]')) return;
    askedBacklog.add(board.id);
    global.setTimeout(() => guard(async () => { if (await Dialogs.askBacklog(dialogCtx, board)) await refresh(); }), 0);
  }

  // ---------- Erinnerungen an fällige Karten ----------

  let reminders = null;
  async function remindersDialog() {
    const r = reminders;
    const s = r.settings();
    const on = el('input', { type: 'checkbox', name: 'remindersOn', checked: s.on });
    const days = el('input', { type: 'number', name: 'remindersDays', min: 0, max: 30, step: 1, value: String(s.days), inputmode: 'numeric' });
    const mine = el('input', { type: 'radio', name: 'remindersScope', value: 'mine', checked: s.scope === 'mine' });
    const all = el('input', { type: 'radio', name: 'remindersScope', value: 'all', checked: s.scope === 'all' });
    const who = shell.author();
    const state = el('p', { class: 'hint reminders-permission' });
    const allow = el('button', { type: 'button', class: 'small', name: 'remindersAllow', text: t('Mitteilungen erlauben'), on: { click: async () => { await r.request(); drawPermission(); } } });
    function drawPermission() {
      const p = r.permission();
      allow.hidden = p !== 'default';
      state.textContent = p === 'granted' ? t('Mitteilungen des Systems sind erlaubt.')
        : p === 'denied' ? t('Der Browser hat Mitteilungen für diese Seite gesperrt; die Erinnerung erscheint als Leiste in der Seite. Erlauben lässt es sich in den Einstellungen der Website im Browser.')
          : p === 'unsupported' ? t('Dieser Browser kennt keine Mitteilungen; die Erinnerung erscheint als Leiste in der Seite, solange FollowUp offen ist.')
            : t('Erlaubst du Mitteilungen, meldet sich FollowUp auch, wenn die Seite im Hintergrund ist. Sonst erscheint eine Leiste in der Seite.');
    }
    drawPermission();
    const changed = await UI.dialog({
      title: t('Erinnerungen'),
      lead: t('An Karten erinnern, deren Termin naht – für dich, in diesem Browser, aus allen Boards hier. Jede Karte meldet sich höchstens einmal am Tag; erledigte nicht.'),
      submitLabel: t('Speichern'),
      className: 'reminders-dialog',
      body: [
        UI.option(on, t('An fällige Karten erinnern')),
        UI.field(t('Wie viele Tage im Voraus'), days, t('0: am Tag selbst. Überfällige Karten melden sich in jedem Fall.')),
        el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Welche Karten') }),
          UI.option(mine, t('Meine Karten'), who ? t('Karten, denen «{name}» zugeteilt ist («Dein Name» in den Einstellungen des Boards).', { name: who }) : t('Dafür braucht es «Dein Name» in den Einstellungen des Boards, und die Karte muss einer Person mit diesem Namen zugeteilt sein.')),
          UI.option(all, t('Alle Karten'), t('Jede fällige Karte jedes Boards in diesem Browser.'))),
        el('p', { class: 'hint' }, t('Hast du in einem Board unter «Das bin ich» eine Person gewählt, kommen aus diesem Board nur ihre Karten und Karten ohne Person.')),
        el('div', { class: 'manage-add' }, allow), state,
      ],
      onSubmit: () => {
        const n = Number(days.value);
        if (!Number.isInteger(n) || n < 0 || n > 30) throw new Error(t('Bitte eine ganze Zahl von 0 bis 30 Tagen.'));
        return { on: on.checked, days: n, scope: all.checked ? 'all' : 'mine' };
      },
    });
    if (changed) await r.save(changed);
  }

  // ---------- Mehrere Boards: Auswahl am Namen, verwalten ----------

  const newBoard = async () => { if (await Dialogs.newBoard(dialogCtx)) notify(t('Neues Board angelegt.')); };
  const openBoardFile = async () => { if (await shell.openFile()) notify(t('Board geöffnet.')); };
  const boardLabel = b => b.name || t('Unbenanntes Board');

  /** Die Auswahl am Namen des Boards: alle Boards dieses Browsers, dazu neu anlegen, öffnen, verwalten. */
  async function boardMenu() {
    const button = $('boardNameBtn');
    if (button.getAttribute('aria-expanded') === 'true') { UI.closeMenus(); return; }
    const list = await shell.boards();
    const panel = el('div', { class: 'menu-panel board-list', role: 'menu', id: 'boardList' },
      list.map((b, index) => el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(b.current), class: 'board-item' + (b.current ? ' current' : ''), 'data-board': b.id,
        on: { click: () => { UI.closeMenus(); guard(async () => { if (!b.current) await shell.switchBoard(b.id); }); } } },
        el('span', { class: 'board-check', 'aria-hidden': 'true', text: b.current ? '✓' : '' }),
        el('span', { class: 'board-item-name', text: boardLabel(b) }),
        index < 9 ? el('span', { class: 'key', text: `Alt+${index + 1}` }) : null,
        b.fileName ? el('span', { class: 'board-item-file', text: b.fileName }) : null)),
      el('div', { class: 'sep', role: 'separator' }),
      el('button', { type: 'button', role: 'menuitem', id: 'switchNewBtn', text: t('Neues Board…'), on: { click: () => { UI.closeMenus(); guard(newBoard); } } }),
      el('button', { type: 'button', role: 'menuitem', id: 'switchOpenBtn', text: t('Board-Datei öffnen…'), on: { click: () => { UI.closeMenus(); guard(openBoardFile); } } }),
      el('button', { type: 'button', role: 'menuitem', id: 'manageBoardsBtn', text: t('Boards verwalten…'), on: { click: () => { UI.closeMenus(); guard(manageBoards); } } }));
    button.parentNode.append(panel);
    UI.toggleMenu(button, panel, true);
  }

  /** «Boards verwalten»: ordnen, eine Kopie herunterladen, aus diesem Browser entfernen. */
  async function manageBoards() {
    const list = el('ul', { class: 'manage-list board-manage' });
    const error = el('p', { class: 'hint form-error', role: 'alert' });
    const run = async fn => {
      error.textContent = '';
      try { await fn(); } catch (e) { error.textContent = UI.errorText(e); }
      await draw();
    };
    const remove = async b => {
      const text = b.fileName
        ? t('Das Board «{board}» aus diesem Browser entfernen? Seine Datei «{datei}» bleibt, wo sie ist; mit «Board-Datei öffnen…» kommt es zurück.', { board: boardLabel(b), datei: b.fileName })
        : t('Das Board «{board}» entfernen? Es liegt nur in diesem Browser und in keiner Datei: Es ist danach weg, mit seinen Sicherungen. Lade vorher eine Kopie herunter, wenn du es behalten willst.', { board: boardLabel(b) });
      if (await UI.confirm(text, t('Entfernen'), { danger: true, title: t('Board entfernen') })) await shell.removeBoard(b.id);
    };
    const draw = async () => {
      const items = await shell.boards();
      list.replaceChildren(...items.map((b, i) => el('li', { 'data-board': b.id },
        el('span', { class: 'board-manage-name' }, el('strong', { text: boardLabel(b) }),
          el('small', { text: b.current ? (b.fileName ? t('offen · Datei: {datei}', { datei: b.fileName }) : t('offen · nur in diesem Browser')) : (b.fileName ? t('Datei: {datei}', { datei: b.fileName }) : t('Nur in diesem Browser')) })),
        el('button', { type: 'button', class: 'small ghost', title: t('Nach oben'), 'aria-label': t('Nach oben'), disabled: i === 0, text: '↑', on: { click: () => run(() => shell.moveBoard(b.id, i - 1)) } }),
        el('button', { type: 'button', class: 'small ghost', title: t('Nach unten'), 'aria-label': t('Nach unten'), disabled: i === items.length - 1, text: '↓', on: { click: () => run(() => shell.moveBoard(b.id, i + 1)) } }),
        el('button', { type: 'button', class: 'small', text: t('Kopie herunterladen'), on: { click: () => run(() => shell.downloadBoard(b.id)) } }),
        el('button', { type: 'button', class: 'small danger', text: t('Entfernen'), disabled: items.length < 2, title: items.length < 2 ? t('Das letzte Board bleibt.') : null, on: { click: () => run(() => remove(b)) } }))));
    };
    await draw();
    await UI.dialog({
      title: t('Boards verwalten'),
      lead: t('Die Boards dieses Browsers. Jedes hat seine eigene Kopie im Browser, seine eigene Datei und seine eigenen Sicherungen. Umbenannt wird ein Board in seinen Einstellungen.'),
      cancelLabel: t('Schliessen'), onSubmit: null, wide: true,
      body: [list, error],
    });
    await refresh();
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
      // Alt+1 … 9: das Board an dieser Stelle der Auswahl; Alt+0: die Auswahl öffnen (über ev.code, unabhängig vom Tastaturlayout)
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !document.querySelector('dialog[open]')) {
        const digit = /^(?:Digit|Numpad)([0-9])$/.exec(ev.code || '');
        if (digit) {
          ev.preventDefault();
          UI.closeMenus();
          guard(async () => {
            if (digit[1] === '0') { await boardMenu(); return; }
            const target = (await shell.boards())[Number(digit[1]) - 1];
            if (target && !target.current) await shell.switchBoard(target.id);
          });
          return;
        }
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
    noteWantedCard(); // vor der Hülle: sie schreibt die Adresse auf das Board allein
    global.addEventListener('hashchange', () => { noteWantedCard(); if (wantedCard) setTimeout(openWantedCard, 0); });
    I18n.init();
    Theme.init();
    I18n.translateDom(document.body);
    $('version').textContent = global.FOLLOWUP_VERSION && global.FOLLOWUP_VERSION !== 'dev' ? global.FOLLOWUP_VERSION : '';
    const host = {
      onState: drawState,
      renderAll: () => guard(async () => { await refresh(); emit('board:replaced', { board }); }),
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
      await startPlugins().catch(e => global.console.warn('Erweiterungen', e)); // i18n-ignore
      reminders = global.FollowUpReminders.create({ shell, showBanner, hideBanner, switchBoard: id => guard(() => shell.switchBoard(id)) });
      reminders.start();
      await attachAgent().catch(e => global.console.warn('WebMCP', e));
      document.body.dataset.ready = 'true';
    } catch (e) { bootError(e); }
  }

  global.FollowUpApp = { boot, refresh: () => refresh(), reminderList: () => (reminders ? reminders.due() : Promise.resolve([])), state: () => (shell ? shell.state() : null), flush: () => shell.flush() };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
