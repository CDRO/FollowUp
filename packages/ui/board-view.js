/* FollowUp – die Board-Ansicht: Spalten nebeneinander, Karten darin, Ziehen mit der Maus, Bewegen mit der Tastatur.
   render(container, board, ctx, focus) zeichnet das ganze Board neu; ctx: { backend, act(fn, focus, keepText), openCard, deleteCard, editColumn,
   deleteColumn, addColumn, simpleStart, pickStructure }. Jede Änderung läuft über ctx.act (Fehler in die Statusleiste, neu zeichnen).

   Tastatur auf einer Karte: Enter öffnet, Pfeile wechseln die Karte, Alt+Pfeile verschieben sie, Entf löscht (mit Frage). */
(function (global) {
  'use strict';

  const { t, tn } = global.NoNotesI18n;
  const UI = global.FollowUpUI;
  const el = UI.el;

  let drag = null; // { type: 'card' | 'column', id }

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
    const n = col.cards.length;
    return col.wipLimit == null ? String(n) : `${n} / ${col.wipLimit}`;
  }

  function wipTitle(col) {
    const n = col.cards.length;
    if (col.wipLimit == null) return tn('{n} Karte', '{n} Karten', n);
    if (col.wipState === 'over') return t('{n} Karten, WIP-Limite {limite} überschritten', { n, limite: col.wipLimit });
    return t('{n} von höchstens {limite} Karten', { n, limite: col.wipLimit });
  }

  function excerpt(text) {
    const line = String(text || '').split('\n').map(s => s.trim()).find(Boolean) || '';
    return line.length > 140 ? line.slice(0, 139) + '…' : line;
  }

  function render(container, board, ctx, focus) {
    const scroll = { left: container.scrollLeft, tops: new Map([...container.querySelectorAll('.column')].map(c => [c.dataset.id, c.querySelector('.cards').scrollTop])) };
    container.replaceChildren();
    container.classList.toggle('board-empty', !board.columns.length);
    if (!board.columns.length) {
      container.append(el('div', { class: 'empty-state' },
        el('h2', { text: t('Dieses Board hat noch keine Spalten.') }),
        el('p', { text: t('Beginne mit einer einfachen Aufteilung, baue deine eigene oder übernimm die Struktur eines anderen Boards.') }),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'primary', id: 'emptySimpleBtn', text: t('Einfaches Kanban anlegen'), on: { click: ctx.simpleStart } }),
          el('button', { type: 'button', id: 'emptyColumnBtn', text: t('Eigene Spalte anlegen…'), on: { click: ctx.addColumn } }),
          el('button', { type: 'button', id: 'emptyStructureBtn', text: t('Struktur übernehmen…'), on: { click: ctx.pickStructure } }))));
      return;
    }
    const columns = board.columns;
    columns.forEach((col, colIndex) => container.append(columnNode(container, board, col, colIndex, ctx)));

    container.scrollLeft = scroll.left;
    for (const c of container.querySelectorAll('.column')) {
      const top = scroll.tops.get(c.dataset.id);
      if (top) c.querySelector('.cards').scrollTop = top;
    }
    if (focus && focus.card != null) {
      const node = container.querySelector(`.card[data-id="${Number(focus.card)}"]`);
      if (node) node.focus();
    } else if (focus && focus.add != null) {
      const node = container.querySelector(`.column[data-id="${Number(focus.add)}"] .add-card input`);
      if (node) node.focus();
    } else if (focus && focus.column != null) {
      const node = container.querySelector(`.column[data-id="${Number(focus.column)}"] .column-menu-btn`);
      if (node) node.focus();
    }
  }

  function columnNode(container, board, col, colIndex, ctx) {
    const columns = board.columns;
    const list = el('ol', { class: 'cards', role: 'list', 'aria-label': t('Karten in «{spalte}»', { spalte: col.name }) },
      col.cards.map((card, cardIndex) => cardNode(container, board, col, colIndex, card, cardIndex, ctx)));

    const menuBtn = el('button', {
      type: 'button', class: 'ghost small column-menu-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      'aria-label': t('Menü der Spalte «{spalte}»', { spalte: col.name }), text: '⋯',
      on: { click: () => UI.popupMenu(menuBtn, [
        { label: t('Bearbeiten…'), run: () => ctx.editColumn(col) },
        { label: t('Nach links'), disabled: colIndex === 0, run: () => ctx.act(() => ctx.backend.moveColumn(col.id, colIndex - 1), { column: col.id }) },
        { label: t('Nach rechts'), disabled: colIndex === columns.length - 1, run: () => ctx.act(() => ctx.backend.moveColumn(col.id, colIndex + 1), { column: col.id }) },
        { label: t('Löschen…'), danger: true, run: () => ctx.deleteColumn(col) },
      ]) },
    });

    const header = el('header', { class: 'column-head', draggable: 'true', title: t('Ziehen, um die Spalte zu verschieben') },
      el('h2', { class: 'column-name', text: col.name }),
      col.isDone ? el('span', { class: 'done-mark', title: t('Erledigt-Spalte'), 'aria-label': t('Erledigt-Spalte'), text: '✓' }) : null,
      el('span', { class: 'wip', 'data-state': col.wipState, title: wipTitle(col), text: wipText(col) }),
      el('div', { class: 'menu column-menu' }, menuBtn));

    const input = el('input', { type: 'text', maxlength: 300, autocomplete: 'off', placeholder: t('Karte hinzufügen…'), 'aria-label': t('Neue Karte in «{spalte}»', { spalte: col.name }) });
    const form = el('form', { class: 'add-card', on: { submit: ev => {
      ev.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      ctx.act(() => ctx.backend.createCard(col.id, { title }), { add: col.id }, title);
    } } }, input);

    const section = el('section', { class: 'column', 'data-id': col.id, 'data-wip-state': col.wipState, 'aria-label': col.name }, header, list, form);

    header.addEventListener('dragstart', ev => {
      drag = { type: 'column', id: col.id };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', col.name);
      section.classList.add('dragging');
    });
    header.addEventListener('dragend', () => { drag = null; section.classList.remove('dragging'); clearMarks(container); });

    section.addEventListener('dragover', ev => {
      if (!drag) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      clearMarks(container);
      if (drag.type === 'card') {
        const { before } = cardIndexAt(list, ev.clientY, drag.id);
        const marker = el('li', { class: 'drop-marker', 'aria-hidden': 'true' });
        if (before) list.insertBefore(marker, before); else list.append(marker);
        section.classList.add('drop-target');
      } else if (drag.id !== col.id) {
        const r = section.getBoundingClientRect();
        section.classList.add(ev.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
      }
    });
    section.addEventListener('drop', ev => {
      if (!drag) return;
      ev.preventDefault();
      const d = drag;
      drag = null;
      clearMarks(container);
      if (d.type === 'card') {
        const { index } = cardIndexAt(list, ev.clientY, d.id);
        ctx.act(() => ctx.backend.moveCard(d.id, col.id, index), { card: d.id });
      } else if (d.id !== col.id) {
        const r = section.getBoundingClientRect();
        const after = ev.clientX >= r.left + r.width / 2;
        const without = columns.map(c => c.id).filter(id => id !== d.id);
        ctx.act(() => ctx.backend.moveColumn(d.id, without.indexOf(col.id) + (after ? 1 : 0)), { column: d.id });
      }
    });
    return section;
  }

  function cardNode(container, board, col, colIndex, card, cardIndex, ctx) {
    const columns = board.columns;
    const text = excerpt(card.description);
    const node = el('li', { class: 'card', tabindex: '0', draggable: 'true', 'data-id': card.id, 'aria-keyshortcuts': 'Enter Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Delete' },
      el('span', { class: 'card-title', text: card.title }),
      text ? el('span', { class: 'card-text', text }) : null);

    node.addEventListener('click', () => ctx.openCard(card));
    node.addEventListener('dragstart', ev => {
      drag = { type: 'card', id: card.id };
      ev.stopPropagation();
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', card.title);
      node.classList.add('dragging');
    });
    node.addEventListener('dragend', () => { drag = null; node.classList.remove('dragging'); clearMarks(container); });

    const focusCard = (ci, index) => {
      const target = columns[ci];
      if (!target) return;
      const c = target.cards[Math.max(0, Math.min(target.cards.length - 1, index))];
      const next = c ? container.querySelector(`.card[data-id="${c.id}"]`) : container.querySelector(`.column[data-id="${target.id}"] .add-card input`);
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
        if (key === 'ArrowUp' && cardIndex > 0) ctx.act(() => ctx.backend.moveCard(card.id, col.id, cardIndex - 1), keep);
        else if (key === 'ArrowDown' && cardIndex < col.cards.length - 1) ctx.act(() => ctx.backend.moveCard(card.id, col.id, cardIndex + 1), keep);
        else if (key === 'ArrowLeft' && colIndex > 0) ctx.act(() => ctx.backend.moveCard(card.id, columns[colIndex - 1].id), keep);
        else if (key === 'ArrowRight' && colIndex < columns.length - 1) ctx.act(() => ctx.backend.moveCard(card.id, columns[colIndex + 1].id), keep);
        return;
      }
      if (key === 'ArrowUp') focusCard(colIndex, cardIndex - 1);
      else if (key === 'ArrowDown') { if (cardIndex < col.cards.length - 1) focusCard(colIndex, cardIndex + 1); else container.querySelector(`.column[data-id="${col.id}"] .add-card input`).focus(); }
      else if (key === 'ArrowLeft') focusCard(colIndex - 1, cardIndex);
      else focusCard(colIndex + 1, cardIndex);
    });
    return node;
  }

  global.FollowUpBoardView = { render };
})(window);
