/* FollowUp – die Board-Ansicht: Spalten nebeneinander, Karten darin, Ziehen mit der Maus, Bewegen mit der Tastatur.
   render(container, board, ctx, focus, view) zeichnet das ganze Board neu und gibt { shown, total } zurück (Karten nach dem Filter).
   ctx: { backend, act(fn, focus), moveCard(id, laneId, options), openCard, deleteCard, editColumn, editContract, editSwimlane, deleteColumn,
   splitColumn, unsplitColumn, addColumn, simpleStart, pickTemplate, pickStructure }; view: { filter, today }.

   Für einen Gastgeber, der FollowUp einbettet (packages/embed/embed.js, docs/EMBED.md), dazu wahlweise im ctx:
   - can: { addCard, moveCard, deleteCard, editColumns } – was die Ansicht anbietet (fehlt ein Eintrag, gilt er).
   - renderCard(card, { lane, board, column }) → Knoten oder null: der Inhalt der Karte (die Hülle mit Tastatur und Ziehen bleibt).
   - renderColumnHead(column, { board, parent }) → Knoten oder null: kommt in den Kopf der Spalte oder des Unterstatus.

   Eine unterteilte Spalte zeigt ihre zwei Unterstatus nebeneinander unter einem Kopf, getrennt durch eine gestrichelte Linie.
   Karten liegen in «Bahnen» der Spalten: gewöhnlichen Spalten und Unterstatus.

   Hat das Board Bahnen quer (Swimlanes), wird es ein Raster: oben die Köpfe der Spalten, darunter je Bahn eine Zeile mit einem
   Feld je Spalte, zuletzt «Ohne Bahn». Ein Feld, in das Karten kommen, trägt data-lane (Spalte oder Unterstatus) und im Raster
   data-swimlane (leer: ohne Bahn).

   Tastatur auf einer Karte: Enter öffnet, Pfeile wechseln die Karte, Alt+Pfeile verschieben sie, Entf löscht (mit Frage). */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const { t, tn } = I18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const el = UI.el;

  let drag = null; // { type: 'card' | 'column', id }
  const can = (ctx, what) => !ctx.can || ctx.can[what] !== false;
  /** Was ein Gastgeber in den Kopf einer Spalte legt (renderColumnHead); ein Fehler dort lässt die Spalte stehen. */
  function headExtra(ctx, col, extra) {
    if (typeof ctx.renderColumnHead !== 'function') return null;
    let node = null;
    try { node = ctx.renderColumnHead(col, extra); } catch (e) { global.console.warn(e); }
    return node && typeof node === 'object' && 'nodeType' in node ? el('span', { class: 'column-extra' }, node) : null;
  }

  /** Die Bahnen der Spalten von links nach rechts: gewöhnliche Spalten und die Unterstatus der unterteilten. */
  function lanes(board) {
    return board.columns.flatMap(c => (c.subs.length ? c.subs : [c]));
  }

  function clearMarks(container) {
    for (const n of container.querySelectorAll('.drop-marker')) n.remove();
    for (const n of container.querySelectorAll('.drop-before, .drop-after, .drop-target')) n.classList.remove('drop-before', 'drop-after', 'drop-target');
  }

  /** Die Karte, vor die eine gezogene Karte käme (null: ans Ende), nach der Höhe des Zeigers. */
  function cardBefore(list, y, draggedId) {
    const cards = [...list.querySelectorAll('.card')].filter(c => Number(c.dataset.id) !== draggedId);
    return cards.find(c => { const r = c.getBoundingClientRect(); return y <= r.top + r.height / 2; }) || null;
  }

  /** Zähler einer Spalte: gegen die Limite zählen die Karten ohne die der Bahnen, die nicht zählen (Expedite); die stehen als «+n». */
  function wipText(col) {
    if (col.wipLimit == null) return String(col.count);
    const extra = col.count - col.counted;
    return `${col.counted} / ${col.wipLimit}` + (extra > 0 ? ` +${extra}` : '');
  }

  function wipTitle(col) {
    const n = col.counted;
    if (col.wipLimit == null) return tn('{n} Karte', '{n} Karten', col.count);
    const extra = col.count - col.counted;
    const more = extra > 0 ? ' ' + tn('(dazu {n} Karte, die nicht gegen die Limite zählt)', '(dazu {n} Karten, die nicht gegen die Limite zählen)', extra) : '';
    if (col.wipState === 'over') return t('{n} Karten, WIP-Limite {limite} überschritten', { n, limite: col.wipLimit }) + more;
    return t('{n} von höchstens {limite} Karten', { n, limite: col.wipLimit }) + more;
  }

  function wipBadge(col) {
    return el('span', { class: 'wip', 'data-state': col.wipState, title: wipTitle(col), text: wipText(col) });
  }

  /** Erste Textzeile einer Beschreibung für die Karte: ohne Punkte der Checkliste und ohne Markdown-Zeichen. */
  function excerpt(text) {
    const line = String(text || '').split('\n').map(s => s.trim())
      .find(s => s && !/^(?:[-*+]|\d+[.)])\s+\[[ xX]\]/.test(s) && !/^(```|~~~|[-=*_]{3,}$|\|)/.test(s)) || '';
    const plain = line.replace(/^(#{1,6}|>|[-*+]|\d+[.)])\s+/, '').replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|==|`)/g, '').replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\s|$)/g, '$1$2').trim();
    return plain.length > 140 ? plain.slice(0, 139) + '…' : plain;
  }

  /** Ein Datum 'JJJJ-MM-TT' in der Schreibweise der Sprache; kurz: ohne Jahr, wenn es das laufende ist. */
  function formatDate(iso, short, today) {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const sameYear = short && today && today.slice(0, 4) === iso.slice(0, 4);
    const options = sameYear ? { day: '2-digit', month: '2-digit', timeZone: 'UTC' } : { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' };
    return new Intl.DateTimeFormat(I18n.locale(), options).format(date);
  }

  function dueTitle(state, iso) {
    const date = formatDate(iso);
    if (state === 'overdue') return t('Termin {datum}: überfällig', { datum: date });
    if (state === 'today') return t('Termin {datum}: heute', { datum: date });
    return t('Termin {datum}', { datum: date });
  }

  /** Marke «Vertrag» im Kopf einer Bahn: zeigt, dass der Eintritt geregelt ist; der Titel nennt die Punkte. */
  function contractMark(lane, ctx) {
    if (!lane.contract) return null;
    const lines = global.FollowUpDialogs.contractLines(lane.contract, ctx.lanes);
    if (!can(ctx, 'editColumns')) return el('span', { class: 'contract-mark contract-mark-static', title: t('Vertrag: {punkte}', { punkte: lines.join(' · ') }), text: '§' });
    return el('button', { type: 'button', class: 'contract-mark ghost small', title: t('Vertrag: {punkte}', { punkte: lines.join(' · ') }),
      'aria-label': t('Vertrag von «{spalte}» bearbeiten', { spalte: lane.name }), text: '§', on: { click: () => ctx.editContract(lane) } });
  }

  const hostSelector = (laneId, swimlaneId, grid) => `[data-lane="${Number(laneId)}"]` + (grid ? `[data-swimlane="${swimlaneId == null ? '' : Number(swimlaneId)}"]` : '');
  const hostKey = node => `${node.dataset.lane}|${node.dataset.swimlane || ''}`;

  function render(container, board, ctx, focus, view) {
    const v = view || {};
    const today = v.today || R.isoDate();
    const grid = board.swimlanes.length > 0 && board.swimlanesOn !== false;
    const state = {
      container, board, ctx, grid, today, shown: 0, total: 0,
      names: Object.fromEntries(board.people.map(p => [p.id, p.name])),
      tagNames: Object.fromEntries((board.tags || []).map(x => [x.id, x.name])),
      tags: new Map((board.tags || []).map(x => [x.id, x])),
      people: new Map(board.people.map(p => [p.id, p])),
      filter: R.cleanFilter(v.filter),
      all: lanes(board),
      rows: grid ? board.swimlanes.concat([{ id: null, name: t('Ohne Bahn') }]) : [{ id: null, name: '' }],
      soon: new Map(board.swimlanesOn === false ? [] : board.swimlanes.map(x => [x.id, x.dueWarnDays])), // «bald» je Bahn quer
    };
    ctx.lanes = global.FollowUpDialogs.laneList(board);
    const scroll = { left: container.scrollLeft, top: container.scrollTop,
      tops: new Map([...container.querySelectorAll('[data-lane]')].map(c => [hostKey(c), c.querySelector('.cards').scrollTop])) };
    // Angefangene Eingaben in «Karte hinzufügen» überstehen das Neuzeichnen (auch wenn es von aussen kommt); nur das Feld, aus
    // dem eben eine Karte entstand (focus.add ohne keep), wird leer.
    const drafts = new Map([...container.querySelectorAll('[data-lane]')].map(c => [hostKey(c), c.querySelector('.add-card input').value]));
    if (focus && focus.add != null && !focus.keep) drafts.delete(`${Number(focus.add)}|${focus.swimlane == null ? '' : Number(focus.swimlane)}`);
    const active = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.add-card') : null;
    const typing = active && container.contains(active) ? { key: hostKey(active.closest('[data-lane]')), at: document.activeElement.selectionStart } : null;

    container.replaceChildren();
    container.classList.toggle('board-empty', !board.columns.length);
    container.classList.toggle('board-lanes', grid && board.columns.length > 0);
    container.style.gridTemplateColumns = '';
    container.style.gridTemplateRows = '';
    if (!board.columns.length && !can(ctx, 'editColumns')) {
      container.append(el('div', { class: 'empty-state' }, el('h2', { text: t('Dieses Board hat noch keine Spalten.') })));
      return { shown: 0, total: 0 };
    }
    if (!board.columns.length) {
      container.append(el('div', { class: 'empty-state' },
        el('h2', { text: t('Dieses Board hat noch keine Spalten.') }),
        el('p', { text: t('Beginne mit einer einfachen Aufteilung, baue deine eigene oder übernimm die Struktur eines anderen Boards.') }),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'primary', id: 'emptySimpleBtn', text: t('Einfaches Kanban anlegen'), on: { click: ctx.simpleStart } }),
          el('button', { type: 'button', id: 'emptyTemplateBtn', text: t('Struktur wählen…'), on: { click: ctx.pickTemplate } }),
          el('button', { type: 'button', id: 'emptyColumnBtn', text: t('Eigene Spalte anlegen…'), on: { click: ctx.addColumn } }),
          el('button', { type: 'button', id: 'emptyStructureBtn', text: t('Struktur übernehmen…'), on: { click: ctx.pickStructure } }))));
      return { shown: 0, total: 0 };
    }
    if (grid) {
      container.style.gridTemplateColumns = `repeat(${state.all.length}, var(--col-w))`;
      container.style.gridTemplateRows = `auto auto repeat(${state.rows.length}, auto max-content)`; // max-content: eine Zeile ist so hoch wie ihre vollste Zelle, auch wenn das Board höher wird als das Fenster
    }
    let leaf = 0;
    board.columns.forEach((col, colIndex) => {
      const node = columnNode(state, col, colIndex);
      const width = col.subs.length || 1;
      if (grid) { node.style.gridColumn = `${leaf + 1} / span ${width}`; node.style.gridRow = '1 / -1'; }
      leaf += width;
      container.append(node);
    });
    if (grid) {
      state.rows.forEach((row, k) => {
        const count = state.all.reduce((n, lane) => n + lane.cards.filter(c => c.swimlaneId === row.id).length, 0);
        const D = global.FollowUpDialogs;
        const labels = D.laneList(board);
        const title = el('div', { class: 'swimlane-title' + (row.id == null ? ' swimlane-none' : ''), 'data-swimlane': row.id == null ? '' : row.id, 'data-color': row.color || null },
          el('h2', { class: 'swimlane-name', text: row.name }), el('span', { class: 'swimlane-count', text: tn('{n} Karte', '{n} Karten', count) }),
          row.id != null && row.wipLimit != null ? el('span', { class: 'wip swimlane-wip', 'data-state': row.wipState, title: t('{n} von höchstens {limite} Karten dieser Bahn in Arbeit', { n: row.count, limite: row.wipLimit }), text: `${row.count} / ${row.wipLimit}` }) : null,
          row.id != null && row.ignoresWip ? el('span', { class: 'swimlane-flag', title: t('Karten dieser Bahn zählen nicht gegen die Limiten der Spalten'), text: t('ohne Spaltenlimite') }) : null,
          row.id != null && row.contract && !can(ctx, 'editColumns') ? el('span', { class: 'contract-mark contract-mark-static', title: t('Regeln der Bahn: {punkte}', { punkte: D.contractLines(row.contract, labels).join(' · ') }), text: '§' }) : null,
          row.id != null && row.contract && can(ctx, 'editColumns') ? el('button', { type: 'button', class: 'contract-mark ghost small', title: t('Regeln der Bahn: {punkte}', { punkte: D.contractLines(row.contract, labels).join(' · ') }),
            'aria-label': t('Regeln der Bahn «{bahn}» bearbeiten', { bahn: row.name }), text: '§', on: { click: () => ctx.editSwimlane(row) } }) : null);
        title.style.gridRow = String(3 + 2 * k);
        container.append(title);
      });
    }

    container.scrollLeft = scroll.left;
    container.scrollTop = scroll.top;
    for (const c of container.querySelectorAll('[data-lane]')) {
      const top = scroll.tops.get(hostKey(c));
      if (top) c.querySelector('.cards').scrollTop = top;
      const draft = drafts.get(hostKey(c));
      if (draft) c.querySelector('.add-card input').value = draft;
    }
    const result = { shown: state.shown, total: state.total };
    let node = null;
    if (focus && focus.card != null) node = container.querySelector(`.card[data-id="${Number(focus.card)}"]`);
    else if (focus && focus.add != null) node = container.querySelector(`${hostSelector(focus.add, focus.swimlane, grid)} .add-card input`);
    else if (focus && focus.column != null) node = container.querySelector(`[data-menu-of="${Number(focus.column)}"]`);
    else if (!focus && typing) { // wer gerade tippt, tippt weiter
      node = [...container.querySelectorAll('[data-lane]')].find(c => hostKey(c) === typing.key);
      node = node ? node.querySelector('.add-card input') : null;
      if (node) { node.focus(); try { node.setSelectionRange(typing.at, typing.at); } catch (e) { /* ohne Auswahl */ } }
      return result;
    }
    if (node) node.focus();
    return result;
  }

  /** Der Knopf ⋯ einer Spalte oder eines Unterstatus mit seinem Menü. */
  function menuButton(col, label, items) {
    const button = el('button', {
      type: 'button', class: 'ghost small column-menu-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-menu-of': col.id,
      'aria-label': label, text: '⋯', on: { click: () => UI.popupMenu(button, items()) },
    });
    return el('div', { class: 'menu column-menu' }, button);
  }

  /** Füllt ein Feld (host) mit der Liste der Karten einer Bahn der Spalte – im Raster nur die der Bahn quer (row) – und dem Feld
   *  «Karte hinzufügen»; host nimmt gezogene Karten an. */
  function fillHost(state, lane, row, host) {
    const { container, ctx, grid } = state;
    const mine = grid ? lane.cards.filter(c => c.swimlaneId === row.id) : lane.cards;
    const cards = mine.filter(c => R.matchCard(c, state.filter, { today: state.today, isDone: lane.isDone, names: state.names, tagNames: state.tagNames, soonDays: state.soon.get(c.swimlaneId) }));
    state.total += mine.length;
    state.shown += cards.length;
    const where = grid && row.id != null ? t('Karten in «{spalte}», Bahn «{bahn}»', { spalte: lane.name, bahn: row.name }) : t('Karten in «{spalte}»', { spalte: lane.name });
    const list = el('ol', { class: 'cards', role: 'list', 'aria-label': where },
      cards.map((card, cardIndex) => cardNode(state, lane, row, cards, card, cardIndex)));
    const input = el('input', { type: 'text', maxlength: 300, autocomplete: 'off', placeholder: t('Karte hinzufügen…'), 'aria-label': t('Neue Karte in «{spalte}»', { spalte: lane.name }), 'aria-keyshortcuts': 'Enter Shift+Enter Tab Shift+Tab', title: t('Enter: Karte anlegen · Shift+Enter: anlegen und öffnen · Shift+Tab, Tab: zu den Karten') });
    const form = el('form', { class: 'add-card', hidden: !can(ctx, 'addCard'), on: { submit: ev => {
      ev.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      ctx.act(() => ctx.backend.createCard(lane.id, { title, swimlaneId: grid ? row.id : null }), { add: lane.id, swimlane: row.id });
    } } }, input);
    // Tastatur im Feld: Shift+Enter legt an und öffnet die Karte; Shift+Tab geht auf die unterste Karte dieser Spalte, Tab auf die
    // oberste der nächsten (dann weiter mit den Pfeilen); im leeren Feld führen auch die Pfeile zu den Karten.
    input.addEventListener('keydown', ev => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
      const laneIndex = state.all.indexOf(lane);
      const hostOf = li => (state.all[li] ? container.querySelector(hostSelector(state.all[li].id, row.id, grid)) : null);
      const cardsOf = li => { const h = hostOf(li); return h ? [...h.querySelectorAll('.card')] : []; };
      const go = (li, pick) => {
        const h = hostOf(li);
        if (!h) return false;
        const list = cardsOf(li);
        const next = list.length ? pick(list) : h.querySelector('.add-card input');
        if (!next) return false;
        next.focus();
        return true;
      };
      if (ev.key === 'Enter' && ev.shiftKey) {
        ev.preventDefault();
        const title = input.value.trim();
        if (title) ctx.createAndOpen(lane.id, { title, swimlaneId: grid ? row.id : null }, { add: lane.id, swimlane: row.id });
        return;
      }
      if (ev.key === 'Tab') {
        const done = ev.shiftKey ? (cardsOf(laneIndex).length ? go(laneIndex, l => l[l.length - 1]) : false) : go(laneIndex + 1, l => l[0]);
        if (done) ev.preventDefault();
        return;
      }
      if (input.value !== '' || ev.shiftKey) return;
      let moved = false;
      if (ev.key === 'ArrowUp') moved = cardsOf(laneIndex).length ? go(laneIndex, l => l[l.length - 1]) : false;
      else if (ev.key === 'ArrowLeft') moved = go(laneIndex - 1, l => l[l.length - 1]);
      else if (ev.key === 'ArrowRight') moved = go(laneIndex + 1, l => l[l.length - 1]);
      if (moved) ev.preventDefault();
    });

    host.dataset.lane = lane.id;
    if (grid) host.dataset.swimlane = row.id == null ? '' : row.id;
    const target = ev => { const before = cardBefore(list, ev.clientY, drag.id); return before; };
    host.addEventListener('dragover', ev => {
      if (!drag || drag.type !== 'card' || !can(ctx, 'moveCard')) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      clearMarks(container);
      const before = target(ev);
      const marker = el('li', { class: 'drop-marker', 'aria-hidden': 'true' });
      if (before) list.insertBefore(marker, before); else list.append(marker);
      host.classList.add('drop-target');
    });
    host.addEventListener('drop', ev => {
      if (!drag || drag.type !== 'card' || !can(ctx, 'moveCard')) return;
      ev.preventDefault();
      const d = drag;
      const before = target(ev);
      drag = null;
      clearMarks(container);
      const options = { beforeId: before ? Number(before.dataset.id) : null };
      if (grid) options.swimlaneId = row.id;
      ctx.moveCard(d.id, lane.id, options);
    });
    host.append(list, form);
  }

  /** Die Felder einer Bahn der Spalte: ohne Bahnen quer ist die Bahn selbst das Feld, im Raster je Bahn quer eines. */
  function laneFields(state, lane, node, firstRow) {
    if (!state.grid) { fillHost(state, lane, state.rows[0], node); return; }
    state.rows.forEach((row, k) => {
      const cell = el('div', { class: 'lane-cell' });
      cell.style.gridRow = String(firstRow + 2 * k);
      fillHost(state, lane, row, cell);
      node.append(cell);
    });
  }

  function columnNode(state, col, colIndex) {
    const { container, board, ctx, grid } = state;
    const columns = board.columns;
    const split = col.subs.length > 0;
    const move = delta => ctx.act(() => ctx.backend.moveColumn(col.id, colIndex + delta), { column: col.id });
    const menu = menuButton(col, t('Menü der Spalte «{spalte}»', { spalte: col.name }), () => [
      { label: t('Bearbeiten…'), run: () => ctx.editColumn(col) },
      split ? { label: t('Unterteilung aufheben'), run: () => ctx.unsplitColumn(col) } : { label: t('Unterteilen…'), run: () => ctx.splitColumn(col) },
      split ? null : { label: t('Vertrag…'), run: () => ctx.editContract(col) },
      split ? null : { label: t('Nach Priorität ordnen'), disabled: col.count < 2, run: () => ctx.act(() => ctx.backend.sortColumnByPriority(col.id), { column: col.id }) },
      { label: t('Nach links'), disabled: colIndex === 0, run: () => move(-1) },
      { label: t('Nach rechts'), disabled: colIndex === columns.length - 1, run: () => move(1) },
      { label: t('Löschen…'), danger: true, run: () => ctx.deleteColumn(col) },
    ].filter(Boolean));

    const columnsEditable = can(ctx, 'editColumns');
    const header = el('header', { class: 'column-head', draggable: columnsEditable ? 'true' : 'false', title: columnsEditable ? t('Ziehen, um die Spalte zu verschieben') : null },
      el('h2', { class: 'column-name', text: col.name }),
      col.isBacklog ? el('span', { class: 'backlog-mark', title: t('Ideensammlung (Backlog): was hier liegt, ist noch nicht begonnen'), text: t('Backlog') }) : null,
      col.isDone ? el('span', { class: 'done-mark', title: t('Erledigt-Spalte'), 'aria-label': t('Erledigt-Spalte'), text: '✓' }) : null,
      col.isExit ? el('span', { class: 'exit-mark', title: t('Ausstieg: hier gilt nur der Vertrag dieser Spalte'), 'aria-label': t('Ausstieg'), text: '⇥' }) : null,
      split ? null : contractMark(col, ctx),
      headExtra(ctx, col, { board, parent: null }),
      wipBadge(col),
      columnsEditable ? menu : null);

    const section = el('section', { class: 'column' + (split ? ' column-split' : ''), 'data-id': col.id, 'data-wip-state': col.wipState, 'data-color': col.color || null, 'aria-label': col.name }, header);
    if (split) {
      section.append(el('div', { class: 'subcolumns' }, col.subs.map((sub, subIndex) => {
        const subMenu = menuButton(sub, t('Menü des Unterstatus «{status}»', { status: sub.name }), () => [
          { label: t('Bearbeiten…'), run: () => ctx.editColumn(sub) },
          { label: t('Vertrag…'), run: () => ctx.editContract(sub, col) },
          { label: t('Nach Priorität ordnen'), disabled: sub.count < 2, run: () => ctx.act(() => ctx.backend.sortColumnByPriority(sub.id), { column: sub.id }) },
          { label: subIndex === 0 ? t('Nach rechts') : t('Nach links'), run: () => ctx.act(() => ctx.backend.moveColumn(sub.id, 1 - subIndex), { column: sub.id }) },
          { label: t('Unterteilung aufheben'), run: () => ctx.unsplitColumn(col) },
        ]);
        const node = el('div', { class: 'subcolumn', 'data-id': sub.id, 'data-wip-state': sub.wipState, role: 'group', 'aria-label': t('{spalte}, Unterstatus {status}', { spalte: col.name, status: sub.name }) },
          el('div', { class: 'sub-head' }, el('h3', { class: 'sub-name', text: sub.name }), contractMark(sub, { lanes: ctx.lanes, can: ctx.can, editContract: lane => ctx.editContract(lane, col) }), headExtra(ctx, sub, { board, parent: col }), wipBadge(sub), columnsEditable ? subMenu : null));
        if (grid) node.style.gridColumn = String(subIndex + 1);
        laneFields(state, sub, node, 3); // im Unterstatus beginnt das Raster bei seinem Kopf (Zeile 2 des Boards)
        return node;
      })));
    } else {
      laneFields(state, col, section, 4);
    }

    header.addEventListener('dragstart', ev => {
      drag = { type: 'column', id: col.id };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', col.name);
      section.classList.add('dragging');
    });
    header.addEventListener('dragend', () => { drag = null; section.classList.remove('dragging'); clearMarks(container); });

    const after = ev => { const r = section.getBoundingClientRect(); return ev.clientX >= r.left + r.width / 2; };
    section.addEventListener('dragover', ev => {
      if (!drag || drag.type !== 'column') return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      clearMarks(container);
      if (drag.id !== col.id) section.classList.add(after(ev) ? 'drop-after' : 'drop-before');
    });
    section.addEventListener('drop', ev => {
      if (!drag || drag.type !== 'column') return;
      ev.preventDefault();
      const d = drag;
      drag = null;
      clearMarks(container);
      if (d.id === col.id) return;
      const without = columns.map(c => c.id).filter(id => id !== d.id);
      const index = without.indexOf(col.id) + (after(ev) ? 1 : 0);
      ctx.act(() => ctx.backend.moveColumn(d.id, index), { column: d.id });
    });
    return section;
  }

  function cardNode(state, lane, row, cards, card, cardIndex) {
    const { container, ctx, grid, all } = state;
    const laneIndex = all.indexOf(lane);
    const D = global.FollowUpDialogs;
    const text = excerpt(card.description);
    const due = R.dueState(card.dueDate, state.today, lane.isDone, state.soon.get(card.swimlaneId));
    const people = card.people.map(id => state.people.get(id)).filter(Boolean);
    const mark = D.PRIORITY_MARKS[card.priority];
    const tags = (card.tags || []).map(id => state.tags.get(id)).filter(Boolean);
    const meta = [
      card.key ? el('span', { class: 'card-key', title: t('Schlüssel der Karte'), text: card.key }) : null,
      card.blocked != null ? el('span', { class: 'card-blocked', title: card.blocked ? t('Blockiert: {grund}', { grund: card.blocked }) : t('Blockiert'), text: card.blocked ? t('Blockiert: {grund}', { grund: card.blocked }) : t('Blockiert') }) : null,
      card.checklist.total ? el('span', { class: 'card-checklist', 'data-done': String(card.checklist.done === card.checklist.total),
        title: t('Checkliste: {erledigt} von {alle} erledigt', { erledigt: card.checklist.done, alle: card.checklist.total }),
        text: `☑ ${card.checklist.done}/${card.checklist.total}` }) : null,
      card.dueDate ? el('span', { class: 'card-due', 'data-state': due, title: dueTitle(due, card.dueDate), text: formatDate(card.dueDate, true, state.today) }) : null,
      (state.board.timeTracking || state.board.estimates) && (card.spent || card.estimate != null) ? el('span', { class: 'card-time', 'data-over': String(card.estimate != null && card.spent > card.estimate),
        title: card.estimate != null ? t('Erfasst {erfasst} von {schaetzung}', { erfasst: R.formatDuration(card.spent), schaetzung: R.formatDuration(card.estimate) }) : t('Erfasst {erfasst}', { erfasst: R.formatDuration(card.spent) }),
        text: '⏱ ' + (card.estimate != null ? `${R.formatDuration(card.spent)} / ${R.formatDuration(card.estimate)}` : R.formatDuration(card.spent)) }) : null,
      card.comments ? el('span', { class: 'card-comments-count', title: tn('{n} Kommentar', '{n} Kommentare', card.comments), text: '💬 ' + card.comments }) : null,
      card.aging ? el('span', { class: 'card-aging', title: tn('Seit {n} Tag in dieser Spalte', 'Seit {n} Tagen in dieser Spalte', card.age), text: tn('{n} Tag', '{n} Tage', card.age) }) : null,
      people.length ? el('span', { class: 'card-people', 'aria-label': t('Personen: {namen}', { namen: people.map(p => p.name).join(', ') }) },
        people.map(p => el('span', { class: 'person-badge' + (p.overloaded ? ' person-over' : ''), title: p.overloaded ? t('{name}: {n} Karten in Arbeit, über der Limite je Person', { name: p.name, n: p.load }) : p.name, 'data-person': p.id, 'data-card-color': p.color, text: p.initials }))) : null,
    ].filter(Boolean);
    const node = el('li', { class: 'card' + (card.blocked != null ? ' card-is-blocked' : ''), tabindex: '0', draggable: can(ctx, 'moveCard') ? 'true' : 'false', 'data-id': card.id, 'data-priority': card.priority,
      'data-card-color': R.cardColor(card, state.board) || null, 'aria-keyshortcuts': 'Enter Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Delete' },
      el('span', { class: 'card-head' },
        mark ? el('span', { class: 'card-priority', 'data-priority': card.priority, title: t('Priorität: {prioritaet}', { prioritaet: D.priorityName(card.priority) }), 'aria-label': t('Priorität: {prioritaet}', { prioritaet: D.priorityName(card.priority) }), text: mark }) : null,
        el('span', { class: 'card-title', text: card.title })),
      tags.length ? el('span', { class: 'card-tags', 'aria-label': t('Tags: {namen}', { namen: tags.map(x => x.name).join(', ') }) },
        tags.map(x => el('span', { class: 'card-tag', 'data-tag': x.id, 'data-card-color': x.color || null, text: x.name }))) : null,
      text ? el('span', { class: 'card-text', text }) : null,
      meta.length ? el('span', { class: 'card-meta' }, meta) : null);

    // ein Gastgeber kann den Inhalt der Karte selbst zeichnen; Tastatur, Ziehen und Öffnen bleiben bei der Ansicht
    if (typeof ctx.renderCard === 'function') {
      let custom = null;
      try { custom = ctx.renderCard(card, { lane, board: state.board, column: lane }); } catch (e) { global.console.warn(e); }
      if (custom && typeof custom === 'object' && 'nodeType' in custom) { node.replaceChildren(custom); node.classList.add('card-custom'); }
    }
    node.addEventListener('click', () => ctx.openCard(card));
    node.addEventListener('dragstart', ev => {
      drag = { type: 'card', id: card.id };
      ev.stopPropagation();
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', card.title);
      node.classList.add('dragging');
    });
    node.addEventListener('dragend', () => { drag = null; node.classList.remove('dragging'); clearMarks(container); });

    const host = li => (all[li] ? container.querySelector(hostSelector(all[li].id, row.id, grid)) : null);
    const focusCard = (li, index) => {
      const target = host(li);
      if (!target) return;
      const list = target.querySelectorAll('.card');
      const next = list.length ? list[Math.max(0, Math.min(list.length - 1, index))] : target.querySelector('.add-card input');
      if (next) next.focus();
    };
    node.addEventListener('keydown', ev => {
      if (ev.target !== node || ev.ctrlKey || ev.metaKey) return;
      const key = ev.key;
      if (key === 'Enter' || key === 'F2') { ev.preventDefault(); ctx.openCard(card); return; }
      if (key === 'Delete') { if (can(ctx, 'deleteCard')) { ev.preventDefault(); ctx.deleteCard(card); } return; }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
      ev.preventDefault();
      if (ev.altKey) {
        if (!can(ctx, 'moveCard')) return;
        // innerhalb des Felds: vor die sichtbare Karte darüber, oder hinter die darunter (vor die übernächste)
        if (key === 'ArrowUp' && cardIndex > 0) ctx.moveCard(card.id, lane.id, { beforeId: cards[cardIndex - 1].id });
        else if (key === 'ArrowDown' && cardIndex < cards.length - 1) ctx.moveCard(card.id, lane.id, { beforeId: cards[cardIndex + 2] ? cards[cardIndex + 2].id : null });
        else if (key === 'ArrowLeft' && laneIndex > 0) ctx.moveCard(card.id, all[laneIndex - 1].id, {});
        else if (key === 'ArrowRight' && laneIndex < all.length - 1) ctx.moveCard(card.id, all[laneIndex + 1].id, {});
        return;
      }
      if (key === 'ArrowUp') focusCard(laneIndex, cardIndex - 1);
      else if (key === 'ArrowDown') { if (cardIndex < cards.length - 1) focusCard(laneIndex, cardIndex + 1); else host(laneIndex).querySelector('.add-card input').focus(); }
      else if (key === 'ArrowLeft') focusCard(laneIndex - 1, cardIndex);
      else focusCard(laneIndex + 1, cardIndex);
    });
    return node;
  }

  /** Ein Verschieben, das eine Regel des Boards verweigert hat (FollowUpBackend.isMoveRefusal): löst am Board (container) das
   *  Ereignis «followup:move-refused» aus (bubbles, cancelable; detail: { code, params, message, card: { id, key, title },
   *  from, to: { id, name }, swimlaneId }), dann before(detail) (Erweiterungen, Gastgeber; false sagt ab), und zeigt, wenn
   *  niemand abgesagt hat (preventDefault), die Meldung unten links. Gibt detail zurück. */
  function moveRefused(container, board, error, cardId, laneId, options, before) {
    const list = global.FollowUpDialogs.laneList(board);
    const all = lanes(board);
    const card = all.flatMap(l => l.cards).find(c => c.id === cardId) || null;
    const lane = id => { const hit = list.find(l => l.id === id); return hit ? { id, name: hit.label } : { id, name: '' }; };
    const detail = {
      code: error.code, params: Object.assign({}, error.params), message: UI.errorText(error),
      card: card ? { id: card.id, key: card.key || null, title: card.title } : { id: cardId, key: null, title: '' },
      from: card ? lane(card.columnId) : null, to: lane(laneId),
      swimlaneId: options && 'swimlaneId' in options ? options.swimlaneId : card ? card.swimlaneId : null,
    };
    let shown = container.dispatchEvent(new CustomEvent('followup:move-refused', { detail, bubbles: true, cancelable: true }));
    if (typeof before === 'function') { try { if (before(detail) === false) shown = false; } catch (e) { global.console.warn(e); } }
    if (shown) {
      UI.toast(detail.message, { kind: 'error', title: detail.card.title ? t('«{karte}» nicht verschoben', { karte: detail.card.title }) : t('Karte nicht verschoben') });
    }
    return detail;
  }

  global.FollowUpBoardView = { render, lanes, formatDate, moveRefused };
})(window);
