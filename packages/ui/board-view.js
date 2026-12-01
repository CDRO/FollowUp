/* FollowUp – die Board-Ansicht: Spalten nebeneinander, Karten darin, Ziehen mit der Maus, Bewegen mit der Tastatur.
   render(container, board, ctx, focus) zeichnet das ganze Board neu; ctx: { backend, act(fn, focus), moveCard(id, laneId, index), openCard,
   deleteCard, editColumn, editContract, deleteColumn, splitColumn, unsplitColumn, addColumn, simpleStart, pickTemplate, pickStructure }. Jede Änderung läuft über ctx.act
   (Fehler in die Statusleiste, neu zeichnen).

   Eine unterteilte Spalte zeigt ihre zwei Unterstatus nebeneinander unter einem Kopf, getrennt durch eine gestrichelte Linie.
   Karten liegen in «Bahnen» ([data-lane]): gewöhnlichen Spalten und Unterstatus.

   Tastatur auf einer Karte: Enter öffnet, Pfeile wechseln die Karte, Alt+Pfeile verschieben sie, Entf löscht (mit Frage). */
(function (global) {
  'use strict';

  const { t, tn } = global.NoNotesI18n;
  const UI = global.FollowUpUI;
  const el = UI.el;

  let drag = null; // { type: 'card' | 'column', id }

  /** Die Bahnen eines Boards von links nach rechts: gewöhnliche Spalten und die Unterstatus der unterteilten. */
  function lanes(board) {
    return board.columns.flatMap(c => (c.subs.length ? c.subs : [c]));
  }

  function clearMarks(container) {
    for (const n of container.querySelectorAll('.drop-marker')) n.remove();
    for (const n of container.querySelectorAll('.drop-before, .drop-after, .drop-target')) n.classList.remove('drop-before', 'drop-after', 'drop-target');
  }

  /** Stelle in der Liste, an die eine gezogene Karte käme: gezählt ohne die gezogene Karte selbst. */
  function cardIndexAt(list, y, draggedId) {
    const cards = [...list.querySelectorAll('.card')].filter(c => Number(c.dataset.id) !== draggedId);
    let index = 0;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (y > r.top + r.height / 2) index++;
    }
    return { index, before: cards[index] || null };
  }

  function wipText(col) {
    return col.wipLimit == null ? String(col.count) : `${col.count} / ${col.wipLimit}`;
  }

  function wipTitle(col) {
    const n = col.count;
    if (col.wipLimit == null) return tn('{n} Karte', '{n} Karten', n);
    if (col.wipState === 'over') return t('{n} Karten, WIP-Limite {limite} überschritten', { n, limite: col.wipLimit });
    return t('{n} von höchstens {limite} Karten', { n, limite: col.wipLimit });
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

  /** Marke «Vertrag» im Kopf einer Bahn: zeigt, dass der Eintritt geregelt ist; der Titel nennt die Punkte. */
  function contractMark(lane, ctx) {
    if (!lane.contract) return null;
    const lines = global.FollowUpDialogs.contractLines(lane.contract);
    return el('button', { type: 'button', class: 'contract-mark ghost small', title: t('Vertrag: {punkte}', { punkte: lines.join(' · ') }),
      'aria-label': t('Vertrag von «{spalte}» bearbeiten', { spalte: lane.name }), text: '§', on: { click: () => ctx.editContract(lane) } });
  }

  const laneSelector = id => `[data-lane="${Number(id)}"]`;

  function render(container, board, ctx, focus) {
    const scroll = { left: container.scrollLeft, tops: new Map([...container.querySelectorAll('[data-lane]')].map(c => [c.dataset.lane, c.querySelector('.cards').scrollTop])) };
    // Angefangene Eingaben in «Karte hinzufügen» überstehen das Neuzeichnen (auch wenn es von aussen kommt); nur das Feld, aus
    // dem eben eine Karte entstand (focus.add ohne keep), wird leer.
    const drafts = new Map([...container.querySelectorAll('[data-lane]')].map(c => [c.dataset.lane, c.querySelector('.add-card input').value]));
    if (focus && focus.add != null && !focus.keep) drafts.delete(String(Number(focus.add)));
    const active = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.add-card') : null;
    const typing = active && container.contains(active) ? { lane: active.closest('[data-lane]').dataset.lane, at: document.activeElement.selectionStart } : null;
    container.replaceChildren();
    container.classList.toggle('board-empty', !board.columns.length);
    if (!board.columns.length) {
      container.append(el('div', { class: 'empty-state' },
        el('h2', { text: t('Dieses Board hat noch keine Spalten.') }),
        el('p', { text: t('Beginne mit einer einfachen Aufteilung, baue deine eigene oder übernimm die Struktur eines anderen Boards.') }),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'primary', id: 'emptySimpleBtn', text: t('Einfaches Kanban anlegen'), on: { click: ctx.simpleStart } }),
          el('button', { type: 'button', id: 'emptyTemplateBtn', text: t('Struktur wählen…'), on: { click: ctx.pickTemplate } }),
          el('button', { type: 'button', id: 'emptyColumnBtn', text: t('Eigene Spalte anlegen…'), on: { click: ctx.addColumn } }),
          el('button', { type: 'button', id: 'emptyStructureBtn', text: t('Struktur übernehmen…'), on: { click: ctx.pickStructure } }))));
      return;
    }
    const all = lanes(board);
    board.columns.forEach((col, colIndex) => container.append(columnNode(container, board, all, col, colIndex, ctx)));

    container.scrollLeft = scroll.left;
    for (const c of container.querySelectorAll('[data-lane]')) {
      const top = scroll.tops.get(c.dataset.lane);
      if (top) c.querySelector('.cards').scrollTop = top;
      const draft = drafts.get(c.dataset.lane);
      if (draft) c.querySelector('.add-card input').value = draft;
    }
    let node = null;
    if (focus && focus.card != null) node = container.querySelector(`.card[data-id="${Number(focus.card)}"]`);
    else if (focus && focus.add != null) node = container.querySelector(`${laneSelector(focus.add)} .add-card input`);
    else if (focus && focus.column != null) node = container.querySelector(`[data-menu-of="${Number(focus.column)}"]`);
    else if (!focus && typing) { // wer gerade tippt, tippt weiter
      node = container.querySelector(`${laneSelector(typing.lane)} .add-card input`);
      if (node) { node.focus(); try { node.setSelectionRange(typing.at, typing.at); } catch (e) { /* ohne Auswahl */ } }
      return;
    }
    if (node) node.focus();
  }

  /** Der Knopf ⋯ einer Spalte oder eines Unterstatus mit seinem Menü. */
  function menuButton(col, label, items) {
    const button = el('button', {
      type: 'button', class: 'ghost small column-menu-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-menu-of': col.id,
      'aria-label': label, text: '⋯', on: { click: () => UI.popupMenu(button, items()) },
    });
    return el('div', { class: 'menu column-menu' }, button);
  }

  /** Liste der Karten und das Feld «Karte hinzufügen» einer Bahn; host nimmt gezogene Karten an. */
  function laneBody(container, board, all, lane, host, ctx) {
    const laneIndex = all.indexOf(lane);
    const list = el('ol', { class: 'cards', role: 'list', 'aria-label': t('Karten in «{spalte}»', { spalte: lane.name }) },
      lane.cards.map((card, cardIndex) => cardNode(container, all, lane, laneIndex, card, cardIndex, ctx)));
    const input = el('input', { type: 'text', maxlength: 300, autocomplete: 'off', placeholder: t('Karte hinzufügen…'), 'aria-label': t('Neue Karte in «{spalte}»', { spalte: lane.name }) });
    const form = el('form', { class: 'add-card', on: { submit: ev => {
      ev.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      ctx.act(() => ctx.backend.createCard(lane.id, { title }), { add: lane.id });
    } } }, input);

    host.dataset.lane = lane.id;
    host.addEventListener('dragover', ev => {
      if (!drag || drag.type !== 'card') return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      clearMarks(container);
      const { before } = cardIndexAt(list, ev.clientY, drag.id);
      const marker = el('li', { class: 'drop-marker', 'aria-hidden': 'true' });
      if (before) list.insertBefore(marker, before); else list.append(marker);
      host.classList.add('drop-target');
    });
    host.addEventListener('drop', ev => {
      if (!drag || drag.type !== 'card') return;
      ev.preventDefault();
      const d = drag;
      drag = null;
      clearMarks(container);
      const { index } = cardIndexAt(list, ev.clientY, d.id);
      ctx.moveCard(d.id, lane.id, index);
    });
    return [list, form];
  }

  function columnNode(container, board, all, col, colIndex, ctx) {
    const columns = board.columns;
    const split = col.subs.length > 0;
    const move = (delta) => ctx.act(() => ctx.backend.moveColumn(col.id, colIndex + delta), { column: col.id });
    const menu = menuButton(col, t('Menü der Spalte «{spalte}»', { spalte: col.name }), () => [
      { label: t('Bearbeiten…'), run: () => ctx.editColumn(col) },
      split ? { label: t('Unterteilung aufheben'), run: () => ctx.unsplitColumn(col) } : { label: t('Unterteilen…'), run: () => ctx.splitColumn(col) },
      split ? null : { label: t('Vertrag…'), run: () => ctx.editContract(col) },
      { label: t('Nach links'), disabled: colIndex === 0, run: () => move(-1) },
      { label: t('Nach rechts'), disabled: colIndex === columns.length - 1, run: () => move(1) },
      { label: t('Löschen…'), danger: true, run: () => ctx.deleteColumn(col) },
    ].filter(Boolean));

    const header = el('header', { class: 'column-head', draggable: 'true', title: t('Ziehen, um die Spalte zu verschieben') },
      el('h2', { class: 'column-name', text: col.name }),
      col.isDone ? el('span', { class: 'done-mark', title: t('Erledigt-Spalte'), 'aria-label': t('Erledigt-Spalte'), text: '✓' }) : null,
      split ? null : contractMark(col, ctx),
      wipBadge(col),
      menu);

    const section = el('section', { class: 'column' + (split ? ' column-split' : ''), 'data-id': col.id, 'data-wip-state': col.wipState, 'aria-label': col.name }, header);
    if (split) {
      section.append(el('div', { class: 'subcolumns' }, col.subs.map((sub, subIndex) => {
        const subMenu = menuButton(sub, t('Menü des Unterstatus «{status}»', { status: sub.name }), () => [
          { label: t('Bearbeiten…'), run: () => ctx.editColumn(sub) },
          { label: t('Vertrag…'), run: () => ctx.editContract(sub, col) },
          { label: subIndex === 0 ? t('Nach rechts') : t('Nach links'), run: () => ctx.act(() => ctx.backend.moveColumn(sub.id, 1 - subIndex), { column: sub.id }) },
          { label: t('Unterteilung aufheben'), run: () => ctx.unsplitColumn(col) },
        ]);
        const node = el('div', { class: 'subcolumn', 'data-id': sub.id, 'data-wip-state': sub.wipState, role: 'group', 'aria-label': t('{spalte}, Unterstatus {status}', { spalte: col.name, status: sub.name }) },
          el('div', { class: 'sub-head' }, el('h3', { class: 'sub-name', text: sub.name }), contractMark(sub, { editContract: lane => ctx.editContract(lane, col) }), wipBadge(sub), subMenu));
        node.append(...laneBody(container, board, all, sub, node, ctx));
        return node;
      })));
    } else {
      section.append(...laneBody(container, board, all, col, section, ctx));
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

  function cardNode(container, all, lane, laneIndex, card, cardIndex, ctx) {
    const text = excerpt(card.description);
    const node = el('li', { class: 'card', tabindex: '0', draggable: 'true', 'data-id': card.id, 'aria-keyshortcuts': 'Enter Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Delete' },
      el('span', { class: 'card-title', text: card.title }),
      text ? el('span', { class: 'card-text', text }) : null,
      card.checklist.total ? el('span', { class: 'card-checklist', 'data-done': String(card.checklist.done === card.checklist.total),
        title: t('Checkliste: {erledigt} von {alle} erledigt', { erledigt: card.checklist.done, alle: card.checklist.total }),
        text: `☑ ${card.checklist.done}/${card.checklist.total}` }) : null);

    node.addEventListener('click', () => ctx.openCard(card));
    node.addEventListener('dragstart', ev => {
      drag = { type: 'card', id: card.id };
      ev.stopPropagation();
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', card.title);
      node.classList.add('dragging');
    });
    node.addEventListener('dragend', () => { drag = null; node.classList.remove('dragging'); clearMarks(container); });

    const addInput = id => container.querySelector(`${laneSelector(id)} .add-card input`);
    const focusCard = (li, index) => {
      const target = all[li];
      if (!target) return;
      const c = target.cards[Math.max(0, Math.min(target.cards.length - 1, index))];
      const next = c ? container.querySelector(`.card[data-id="${c.id}"]`) : addInput(target.id);
      if (next) next.focus();
    };
    node.addEventListener('keydown', ev => {
      if (ev.target !== node || ev.ctrlKey || ev.metaKey) return;
      const key = ev.key;
      if (key === 'Enter' || key === 'F2') { ev.preventDefault(); ctx.openCard(card); return; }
      if (key === 'Delete') { ev.preventDefault(); ctx.deleteCard(card); return; }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
      ev.preventDefault();
      if (ev.altKey) {
        const keep = { card: card.id };
        if (key === 'ArrowUp' && cardIndex > 0) ctx.act(() => ctx.backend.moveCard(card.id, lane.id, cardIndex - 1), keep);
        else if (key === 'ArrowDown' && cardIndex < lane.cards.length - 1) ctx.act(() => ctx.backend.moveCard(card.id, lane.id, cardIndex + 1), keep);
        else if (key === 'ArrowLeft' && laneIndex > 0) ctx.moveCard(card.id, all[laneIndex - 1].id);
        else if (key === 'ArrowRight' && laneIndex < all.length - 1) ctx.moveCard(card.id, all[laneIndex + 1].id);
        return;
      }
      if (key === 'ArrowUp') focusCard(laneIndex, cardIndex - 1);
      else if (key === 'ArrowDown') { if (cardIndex < lane.cards.length - 1) focusCard(laneIndex, cardIndex + 1); else addInput(lane.id).focus(); }
      else if (key === 'ArrowLeft') focusCard(laneIndex - 1, cardIndex);
      else focusCard(laneIndex + 1, cardIndex);
    });
    return node;
  }

  global.FollowUpBoardView = { render, lanes };
})(window);
