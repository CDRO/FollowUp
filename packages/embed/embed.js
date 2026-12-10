/* FollowUp – das Board eingebettet in eine fremde Seite (docs/EMBED.md). Ein Gastgeber (etwa Cockpit) lädt die Dateien aus embed/
   (npm run embed) und ruft

     const view = FollowUpEmbed.mount(element, { backend, can, renderCard, renderColumnHead, onCardOpen, onMoveRefused, cardLink, language, theme, accent });

   element bekommt die Klasse fu-embed; das Stylesheet embed/followup-embed.css gilt nur darin, Dialoge und Menüs erscheinen
   ebenfalls darin. backend braucht mindestens getBoard(); was es sonst kann, bestimmt zusammen mit can, was die Ansicht anbietet:
   - addCard   (createCard)   Feld «Karte hinzufügen»
   - moveCard  (moveCard)     Ziehen und Alt+Pfeile; mit checkMove gilt der Vertrag der Zielspalte wie im Board
   - deleteCard (deleteCard)  Entf auf einer Karte
   - editColumns              Spaltenmenü, Ziehen der Spalten, Verträge; nur wenn can.editColumns === true und das Backend die
                              Methoden der Spalten hat (Vorgabe: aus)
   getBoard() darf ein schlankes Board liefern ({ name, columns: [{ id, name, cards: [{ id, title }] }] }); normalize() ergänzt die
   übrigen Felder des Vertrags (docs/BACKEND.md) mit Vorgaben. Ids von Spalten und Karten sind ganze Zahlen; key (für Links) ist
   frei, sonst <cardPrefix>-<id> oder die Id.

   Rückgabe: { ready (Promise), refresh(), openCard(keyOrId), setTheme(theme), board(), destroy() }. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const { t } = I18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const C = global.FollowUpColors;

  const COLUMN_METHODS = ['createColumn', 'updateColumn', 'deleteColumn', 'moveColumn'];
  const mounted = new Set();

  // ---------- Board mit Vorgaben ----------

  function normalizeCard(raw, lane, index, prefix) {
    const card = Object.assign({
      columnId: lane.id, position: index, title: '', description: '', checklist: null, dueDate: null, swimlaneId: null,
      people: [], tags: [], priority: 'normal', blocked: null, color: null, age: 0, aging: false,
    }, raw);
    if (!card.checklist) card.checklist = R.checklist(card.description || '');
    if (!card.key) card.key = prefix ? R.cardKey(prefix, card.id) : String(card.id);
    return card;
  }

  function normalizeLane(raw, prefix, parent) {
    const lane = Object.assign({ parentId: parent ? parent.id : null, wipLimit: null, isDone: false, color: null, contract: null }, raw);
    lane.subs = parent ? [] : (raw.subs || []).map(sub => normalizeLane(sub, prefix, lane));
    lane.cards = lane.subs.length ? [] : (raw.cards || []).map((c, i) => normalizeCard(c, lane, i, prefix));
    if (lane.count == null) lane.count = lane.subs.length ? lane.subs.reduce((n, s) => n + s.count, 0) : lane.cards.length;
    if (lane.counted == null) lane.counted = lane.count;
    if (!lane.wipState) lane.wipState = R.wipState(lane.counted, lane.wipLimit);
    return lane;
  }

  /** Ergänzt ein Board, wie es ein Gastgeber liefert, zu dem, was die Ansicht erwartet. */
  function normalize(raw) {
    const board = Object.assign({
      id: '', name: '', wipMode: 'warn', accent: null, cardColors: 'manual', personWip: null, agingDays: null, swimlanesOn: true,
      timeTracking: false, estimates: false, cardPrefix: '',
    }, raw);
    board.people = (raw.people || []).map((p, i) => Object.assign({ position: i, initials: R.initials(p.name || ''), color: null, load: 0, overloaded: false }, p));
    board.tags = (raw.tags || []).map((x, i) => Object.assign({ position: i, color: null, count: 0 }, x));
    board.swimlanes = (raw.swimlanes || []).map((x, i) => {
      const lane = Object.assign({ position: i, color: null, wipLimit: null, ignoresWip: false, dueWarnDays: null, contract: null, count: 0 }, x);
      if (!lane.wipState) lane.wipState = R.wipState(lane.count, lane.wipLimit);
      return lane;
    });
    board.columns = (raw.columns || []).map((col, i) => Object.assign(normalizeLane(col, board.cardPrefix, null), { position: col.position == null ? i : col.position }));
    return board;
  }

  // ---------- Farben ----------

  /** Die Grundfarben stehen in followup-embed.css (tools/embed.cjs); hier nur die Hauptfarbe eines Boards, ohne Spezifität
   *  (:where), damit der Gastgeber jede Variable mit .fu-embed { --accent: … } überschreiben kann. */
  const scopeRoot = css => css.replace(/:root(\[[^\]]*\])/g, ':where(.fu-embed$1)');
  const accentCss = (id, scope) => scopeRoot(C.accentCss(id, global.NoNotesPalette)).replace(/:where\(\.fu-embed/g, `:where(${scope}`);

  function schemeOf(theme) {
    if (theme === 'light' || theme === 'dark') return theme;
    const q = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;
    return q && q.matches ? 'dark' : 'light';
  }

  // ---------- Einbetten ----------

  let seq = 0;

  function mount(element, options) {
    if (!element || element.nodeType !== 1) throw new Error('FollowUpEmbed.mount: element fehlt');
    const o = Object.assign({}, options);
    const backend = o.backend;
    if (!backend || typeof backend.getBoard !== 'function') throw new Error('FollowUpEmbed.mount: backend.getBoard() fehlt');
    // die Sprache der Ansicht; das lang der Seite des Gastgebers bleibt, das Element bekommt das eigene
    const hostLang = document.documentElement.getAttribute('lang');
    if (o.language) I18n.setLanguage(I18n.match(o.language) || I18n.SOURCE, false);
    const language = I18n.language();
    if (hostLang == null) document.documentElement.removeAttribute('lang'); else document.documentElement.setAttribute('lang', hostLang);
    element.lang = language;

    const id = 'fu-embed-' + (++seq);
    element.classList.add('fu-embed');
    element.dataset.fuEmbed = id;
    const has = name => typeof backend[name] === 'function';
    const wanted = o.can || {};
    const can = {
      addCard: wanted.addCard !== false && has('createCard'),
      moveCard: wanted.moveCard !== false && has('moveCard'),
      deleteCard: wanted.deleteCard !== false && has('deleteCard'),
      editColumns: wanted.editColumns === true && COLUMN_METHODS.every(has),
    };
    const accentStyle = document.createElement('style');
    document.head.append(accentStyle);
    const media = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;
    const applyScheme = () => { element.dataset.theme = schemeOf(o.theme); element.style.colorScheme = element.dataset.theme; };
    applyScheme();
    const onScheme = () => { if (!o.theme || o.theme === 'auto') applyScheme(); };
    if (media && media.addEventListener) media.addEventListener('change', onScheme);

    const container = UI.el('div', { class: 'board', role: 'region', 'aria-label': t('Board') });
    const status = UI.el('div', { class: 'fu-embed-status', role: 'status', 'aria-live': 'polite' });
    element.replaceChildren(container, status);

    let board = null;
    let alive = true;
    let statusTimer = null;
    const notify = (text, kind) => {
      clearTimeout(statusTimer);
      status.textContent = text;
      status.dataset.kind = kind || '';
      statusTimer = setTimeout(() => { status.textContent = ''; }, kind === 'error' ? 6000 : 3500);
      if (kind === 'error' && typeof o.onError === 'function') o.onError(text);
    };
    const guard = async fn => {
      try { return await fn(); }
      catch (e) { notify(UI.errorText(e), 'error'); return undefined; }
    };
    const withOverlay = fn => async (...args) => { UI.setOverlayHost(element); return fn(...args); };

    async function refresh(focus) {
      if (!alive) return;
      board = normalize(await backend.getBoard());
      if (!alive) return;
      accentStyle.textContent = accentCss(o.accent || board.accent, `[data-fu-embed="${id}"]`);
      UI.setOverlayHost(element);
      global.FollowUpBoardView.render(container, board, ctx, focus, { filter: o.filter });
    }
    async function act(fn, focus) {
      let failed = false;
      try { await fn(); }
      catch (e) { failed = true; notify(UI.errorText(e), 'error'); }
      await refresh(failed && focus ? Object.assign({}, focus, { keep: true }) : focus);
    }

    const dialogCtx = { backend, shell: null, cardLink: typeof o.cardLink === 'function' ? o.cardLink : null };
    const findCard = keyOrId => {
      if (!board) return null;
      const cards = global.FollowUpBoardView.lanes(board).flatMap(l => l.cards);
      const n = typeof keyOrId === 'number' ? keyOrId : R.cardNumber(String(keyOrId));
      return cards.find(c => c.key === keyOrId) || (n == null ? null : cards.find(c => c.id === n)) || null;
    };
    const ctx = {
      backend, can, act,
      renderCard: typeof o.renderCard === 'function' ? o.renderCard : null,
      renderColumnHead: typeof o.renderColumnHead === 'function' ? o.renderColumnHead : null,
      openCard: withOverlay((card, opts) => guard(async () => {
        if (typeof o.onCardOpen === 'function') { await o.onCardOpen(card, { board, refresh: () => refresh({ card: card.id }) }); return; }
        if (!has('updateCard')) return;
        const result = await global.FollowUpDialogs.card(dialogCtx, card, board, opts);
        await refresh(result && result.split ? { card: result.split[0] } : result && !result.deleted ? { card: card.id } : undefined);
      })),
      createAndOpen: (laneId, data, focus) => guard(async () => {
        let created = null;
        await act(async () => { created = await backend.createCard(laneId, data); }, focus);
        if (created) await ctx.openCard(findCard(created.id) || created, { describe: true });
      }),
      // verweigert eine Regel das Verschieben: Ereignis «followup:move-refused» am Element, onMoveRefused, dann die Meldung unten links
      moveCard: withOverlay((cardId, laneId, opts) => act(async () => {
        try {
          await (has('checkMove') ? global.FollowUpDialogs.moveCard(dialogCtx, cardId, laneId, opts) : backend.moveCard(cardId, laneId, opts || {}));
        } catch (e) {
          if (!global.FollowUpBackend.isMoveRefusal(e)) throw e;
          global.FollowUpBoardView.moveRefused(container, board, e, cardId, laneId, opts,
            typeof o.onMoveRefused === 'function' ? detail => o.onMoveRefused(detail) : null);
        }
      }, { card: cardId })),
      deleteCard: withOverlay(card => guard(async () => {
        if (!(await UI.confirm(t('Die Karte «{karte}» löschen?', { karte: card.title }), t('Löschen'), { danger: true, title: t('Karte löschen') }))) return;
        await act(() => backend.deleteCard(card.id));
      })),
      editColumn: withOverlay(col => guard(async () => { if (await global.FollowUpDialogs.column(dialogCtx, col)) await refresh({ column: col.id }); })),
      editContract: withOverlay((lane, parent) => guard(async () => {
        await global.FollowUpDialogs.contract(dialogCtx, lane, parent ? R.leafLabel(parent.name, lane.name) : lane.name);
        await refresh({ column: lane.id });
      })),
      editSwimlane: () => {},
      deleteColumn: withOverlay(col => guard(async () => { await global.FollowUpDialogs.deleteColumn(dialogCtx, col, board); await refresh(); })),
      splitColumn: withOverlay(col => guard(async () => { const done = await global.FollowUpDialogs.split(dialogCtx, col); await refresh(done ? { add: done.subs[0].id } : { column: col.id }); })),
      unsplitColumn: withOverlay(col => guard(async () => { await global.FollowUpDialogs.unsplit(dialogCtx, col); await refresh({ column: col.id }); })),
      addColumn: withOverlay(() => guard(async () => { const created = await global.FollowUpDialogs.column(dialogCtx, null); if (created) await refresh({ add: created.id }); })),
      simpleStart: () => act(() => backend.applyStructure(global.FollowUpDialogs.simpleStructure(), {})),
      pickTemplate: () => {},
      pickStructure: () => {},
    };

    const view = {
      /** Neu laden und zeichnen, etwa nachdem sich die Daten beim Gastgeber geändert haben. */
      refresh: () => guard(() => refresh()),
      /** Öffnet eine Karte nach Schlüssel («FU-12») oder Id; false, wenn es sie nicht gibt. */
      openCard: async keyOrId => {
        if (!board) await refresh();
        const card = findCard(keyOrId);
        if (!card) { notify(t('Die Karte «{schluessel}» gibt es in diesem Board nicht.', { schluessel: String(keyOrId) }), 'error'); return false; }
        await ctx.openCard(card);
        return true;
      },
      /** Fassung wechseln: 'light', 'dark' oder 'auto' (wie das System). */
      setTheme: theme => { o.theme = theme; applyScheme(); },
      /** Das Board, wie es zuletzt gezeichnet wurde (mit den Vorgaben). */
      board: () => board,
      destroy: () => {
        alive = false;
        clearTimeout(statusTimer);
        if (media && media.removeEventListener) media.removeEventListener('change', onScheme);
        accentStyle.remove();
        element.replaceChildren();
        element.classList.remove('fu-embed');
        delete element.dataset.fuEmbed;
        delete element.dataset.theme;
        element.removeAttribute('lang');
        element.style.colorScheme = '';
        mounted.delete(view);
        UI.setOverlayHost(null);
      },
      ready: null,
    };
    mounted.add(view);
    view.ready = guard(() => refresh());
    return view;
  }

  global.FollowUpEmbed = { mount, normalize, VERSION: global.FOLLOWUP_EMBED_VERSION || '' };
})(typeof window !== 'undefined' ? window : globalThis);
