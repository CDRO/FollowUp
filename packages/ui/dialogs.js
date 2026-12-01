/* FollowUp – Dialoge: Spalte, Karte, Board, neues Board, Struktur übernehmen (mit Zuordnung der bestehenden Spalten),
   Sicherungen. Jeder Dialog spricht nur mit dem Backend und der Hülle (ctx.backend, ctx.shell). */
(function (global) {
  'use strict';

  const { t, tn } = global.NoNotesI18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const el = UI.el;

  /** Die Struktur «Einfaches Kanban»: der schnellste Start von der Todo-Liste zum Board. */
  function simpleStructure() {
    return { name: t('Einfaches Kanban'), wipMode: 'warn', columns: [
      { name: t('Zu erledigen'), wipLimit: null, isDone: false },
      { name: t('In Arbeit'), wipLimit: 3, isDone: false },
      { name: t('Erledigt'), wipLimit: null, isDone: true },
    ] };
  }

  function columnLabel(c) {
    return c.wipLimit == null ? c.name : t('{name} (höchstens {n})', { name: c.name, n: c.wipLimit });
  }

  /** Die Spalten einer Struktur als Reihe von Marken. */
  function structureChips(structure) {
    return el('ol', { class: 'structure-chips', 'aria-label': t('Spalten der Struktur') },
      structure.columns.map(c => el('li', { class: c.isDone ? 'chip chip-done' : 'chip', text: columnLabel(c) })));
  }

  // ---------- Spalte ----------

  async function column(ctx, col) {
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: col ? col.name : '', autocomplete: 'off' });
    const wip = el('input', { type: 'number', name: 'wip', min: 1, max: 999, step: 1, inputmode: 'numeric', value: col && col.wipLimit != null ? String(col.wipLimit) : '' });
    const done = el('input', { type: 'checkbox', name: 'done', checked: !!(col && col.isDone) });
    return UI.dialog({
      title: col ? t('Spalte bearbeiten') : t('Neue Spalte'),
      submitLabel: col ? t('Speichern') : t('Anlegen'),
      body: [
        UI.field(t('Name'), name),
        UI.field(t('WIP-Limite'), wip, t('Höchstens so viele Karten gleichzeitig in dieser Spalte. Leer: keine Limite.')),
        UI.option(done, t('Erledigt-Spalte'), t('Karten in dieser Spalte gelten als erledigt.')),
      ],
      onSubmit: async () => {
        const data = { name: name.value, wipLimit: wip.value.trim(), isDone: done.checked };
        if (wip.value === '' && wip.validity && wip.validity.badInput) throw R.fail('INVALID_WIP');
        return col ? ctx.backend.updateColumn(col.id, data) : ctx.backend.createColumn(data);
      },
    });
  }

  async function deleteColumn(ctx, col, board) {
    const others = board.columns.filter(c => c.id !== col.id);
    const count = col.cards.length;
    if (!count) {
      const ok = await UI.confirm(t('Die leere Spalte «{spalte}» löschen?', { spalte: col.name }), t('Löschen'), { danger: true, title: t('Spalte löschen') });
      return ok ? ctx.backend.deleteColumn(col.id) : null;
    }
    if (!others.length) {
      await UI.dialog({ title: t('Spalte löschen'), lead: t('Die Spalte «{spalte}» enthält Karten und ist die einzige Spalte. Lege zuerst eine andere Spalte an oder lösche die Karten.', { spalte: col.name }), cancelLabel: t('Schliessen'), onSubmit: null });
      return null;
    }
    const target = el('select', { name: 'target' }, others.map(c => el('option', { value: c.id, text: c.name })));
    return UI.dialog({
      title: t('Spalte löschen'),
      lead: tn('Die Spalte «{spalte}» enthält {n} Karte. Wohin soll sie?', 'Die Spalte «{spalte}» enthält {n} Karten. Wohin sollen sie?', count, { spalte: col.name }),
      submitLabel: t('Karten verschieben und Spalte löschen'),
      danger: true,
      body: [UI.field(t('Karten verschieben nach'), target)],
      onSubmit: () => ctx.backend.deleteColumn(col.id, Number(target.value)),
    });
  }

  // ---------- Karte ----------

  async function card(ctx, c, board) {
    const title = el('input', { type: 'text', name: 'title', maxlength: R.TITLE_MAX, value: c.title, autocomplete: 'off' });
    const description = el('textarea', { name: 'description', rows: 8 });
    description.value = c.description;
    const columnSelect = el('select', { name: 'column' }, board.columns.map(col => el('option', { value: col.id, text: col.name, selected: col.id === c.columnId })));
    return UI.dialog({
      title: t('Karte'),
      body: [UI.field(t('Titel'), title), UI.field(t('Beschreibung'), description), UI.field(t('Spalte'), columnSelect)],
      extra: [{
        label: t('Löschen…'), danger: true,
        run: async () => {
          if (!(await UI.confirm(t('Die Karte «{karte}» löschen?', { karte: c.title }), t('Löschen'), { danger: true, title: t('Karte löschen') }))) return undefined;
          await ctx.backend.deleteCard(c.id);
          return { deleted: c.id };
        },
      }],
      onSubmit: async () => {
        const target = Number(columnSelect.value);
        // erst verschieben: lehnt die Limite ab, bleibt der Dialog mit allen Eingaben offen
        if (target !== c.columnId) await ctx.backend.moveCard(c.id, target);
        return ctx.backend.updateCard(c.id, { title: title.value, description: description.value });
      },
    });
  }

  // ---------- Board ----------

  async function settings(ctx, board) {
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: board.name, autocomplete: 'off', placeholder: t('Unbenanntes Board') });
    const warn = el('input', { type: 'radio', name: 'wipMode', value: 'warn', checked: board.wipMode !== 'block' });
    const block = el('input', { type: 'radio', name: 'wipMode', value: 'block', checked: board.wipMode === 'block' });
    return UI.dialog({
      title: t('Board-Einstellungen'),
      body: [
        UI.field(t('Name des Boards'), name),
        el('fieldset', { class: 'dialog-fieldset' },
          el('legend', { text: t('WIP-Limiten') }),
          UI.option(warn, t('Hinweisen'), t('Eine überfüllte Spalte wird rot. Karten lassen sich trotzdem hineinlegen.')),
          UI.option(block, t('Durchsetzen'), t('In eine volle Spalte kommt keine weitere Karte.'))),
      ],
      onSubmit: async () => {
        await ctx.backend.setBoardName(name.value);
        await ctx.backend.setWipMode(block.checked ? 'block' : 'warn');
        return true;
      },
    });
  }

  /** Neues Board: leer, als einfaches Kanban oder mit der Struktur eines anderen Boards (aus dessen Datei, ohne Karten). */
  async function newBoard(ctx) {
    let fromFile = null;
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, autocomplete: 'off', placeholder: t('Unbenanntes Board') });
    const radio = (value, checked) => el('input', { type: 'radio', name: 'start', value, checked });
    const simple = radio('simple', true);
    const empty = radio('empty', false);
    const file = radio('file', false);
    const chosen = el('div', { class: 'structure-chosen' });
    const pick = el('button', { type: 'button', class: 'small', text: t('Board-Datei wählen…'), on: { click: async () => {
      try {
        const picked = await ctx.shell.readStructureFile();
        if (!picked) return;
        R.cleanStructure(picked.structure); // ein Board ohne Spalten hat keine Struktur
        fromFile = picked;
        file.checked = true;
        chosen.replaceChildren(el('p', { class: 'hint', text: t('Struktur von «{board}» ({datei}):', { board: picked.structure.name, datei: picked.fileName }) }), structureChips(picked.structure));
      } catch (e) { chosen.replaceChildren(el('p', { class: 'hint form-error', text: UI.errorText(e) })); }
    } } });
    return UI.dialog({
      title: t('Neues Board'),
      lead: t('Ein Board ist eine Datei. Das neue Board ersetzt das offene in dieser Seite; dessen Datei bleibt, wie sie ist.'),
      submitLabel: t('Board anlegen'),
      body: [
        UI.field(t('Name des Boards'), name),
        el('fieldset', { class: 'dialog-fieldset' },
          el('legend', { text: t('Womit beginnen?') }),
          UI.option(simple, t('Einfaches Kanban'), t('Zu erledigen · In Arbeit · Erledigt')),
          UI.option(empty, t('Leer'), t('Ohne Spalten; du baust die Struktur selbst.')),
          UI.option(file, t('Struktur eines anderen Boards'), t('Übernimmt Spalten und Limiten aus einer Board-Datei, ohne deren Karten.')),
          el('div', { class: 'suboption' }, pick),
          chosen),
      ],
      onSubmit: async () => {
        if (file.checked && !fromFile) throw new Error(t('Bitte zuerst eine Board-Datei wählen.'));
        const structure = file.checked ? fromFile.structure : simple.checked ? simpleStructure() : null;
        const done = await ctx.shell.newBoard(name.value, structure);
        return done ? true : undefined;
      },
    });
  }

  // ---------- Struktur übernehmen ----------

  /** Übernimmt die Struktur eines anderen Boards in das offene. Hat das offene Board Spalten, wird jede einer neuen Spalte
   *  zugeordnet: dorthin kommen ihre Karten. picked: { fileName, structure, sameBoard } aus shell.readStructureFile(). */
  async function applyStructure(ctx, board, picked) {
    const structure = R.cleanStructure(picked.structure);
    const existing = board.columns.map(c => ({ id: c.id, name: c.name, cards: c.cards.length }));
    const suggestion = R.suggestMapping(existing, structure);
    const preview = el('ol', { class: 'structure-chips', 'aria-label': t('Spalten nach der Übernahme') });
    const selects = new Map();
    const mapping = () => Object.fromEntries([...selects].map(([id, sel]) => [id, sel.value]));
    const drawPreview = () => {
      preview.replaceChildren(...R.previewMapping(existing, structure, mapping()).map(p => {
        const count = tn('{n} Karte', '{n} Karten', p.cards);
        const text = p.wipLimit == null ? `${p.name} · ${count}` : t('{name} · {karten} (höchstens {n})', { name: p.name, karten: count, n: p.wipLimit });
        return el('li', { class: 'chip' + (p.state === 'over' ? ' chip-over' : ''), 'data-state': p.state, text });
      }));
    };
    const rows = existing.map(col => {
      const sel = el('select', { 'data-existing': col.id, 'aria-label': t('Neue Spalte für «{spalte}»', { spalte: col.name }), on: { change: drawPreview } },
        el('option', { value: '', text: t('Bitte wählen…') }),
        structure.columns.map((c, i) => el('option', { value: i, text: c.name, selected: suggestion[col.id] === i })));
      selects.set(col.id, sel);
      return el('tr', null,
        el('th', { scope: 'row' }, el('span', { class: 'map-name', text: col.name }), el('small', { text: tn('{n} Karte', '{n} Karten', col.cards) })),
        el('td', { class: 'map-arrow', 'aria-hidden': 'true', text: '→' }),
        el('td', null, sel));
    });
    drawPreview();
    const body = [];
    if (picked.sameBoard) body.push(el('p', { class: 'hint', text: t('Hinweis: Die gewählte Datei ist dieses Board selbst (ein anderer Stand).') }));
    if (existing.length) {
      body.push(
        el('p', { class: 'dialog-lead', text: t('Die neuen Spalten ersetzen die bestehenden. Wähle für jede bestehende Spalte, in welche neue Spalte ihre Karten kommen.') }),
        el('table', { class: 'map-table' },
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: t('Bestehende Spalte') }), el('th', { 'aria-hidden': 'true' }), el('th', { scope: 'col', text: t('Neue Spalte') }))),
          el('tbody', null, rows)),
        el('p', { class: 'map-preview-title', text: t('Ergebnis') }));
    } else {
      body.push(el('p', { class: 'dialog-lead', text: t('Das Board hat noch keine Spalten. Es bekommt diese:') }));
    }
    body.push(preview, el('p', { class: 'hint', text: t('Übernommen werden Spalten, Limiten und der Umgang mit Limiten. Die Karten des anderen Boards kommen nicht mit.') }));
    return UI.dialog({
      title: t('Struktur von «{board}» übernehmen', { board: structure.name || picked.fileName }),
      wide: true,
      submitLabel: t('Struktur übernehmen'),
      body,
      onSubmit: () => ctx.backend.applyStructure(structure, mapping()),
    });
  }

  // ---------- Sicherungen ----------

  const REASONS = {
    'opened-other': () => t('vor dem Öffnen eines anderen Boards'),
    'new-board': () => t('vor einem neuen Board'),
    'replaced-by-file': () => t('vor dem Laden der geänderten Datei'),
    'file-overwritten': () => t('Stand der Datei vor dem Überschreiben'),
  };

  async function backups(ctx) {
    const list = await ctx.shell.listBackups();
    const fmt = new Intl.DateTimeFormat(global.NoNotesI18n.locale(), { dateStyle: 'medium', timeStyle: 'short' });
    const items = list.map(b => el('li', null,
      el('span', { text: `${fmt.format(new Date(b.at))} – ${REASONS[b.reason] ? REASONS[b.reason]() : b.reason}` }),
      el('button', { type: 'button', class: 'small', text: t('Herunterladen'), on: { click: () => ctx.shell.downloadBackup(b.id) } })));
    return UI.dialog({
      title: t('Sicherungen'),
      lead: t('Bevor ein Board in dieser Seite ersetzt wird, bleibt sein letzter Stand hier im Browser (höchstens fünf). Eine Sicherung ist eine Board-Datei: herunterladen und mit «Board-Datei öffnen…» öffnen.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      body: [items.length ? el('ul', { class: 'backup-list' }, items) : el('p', { class: 'hint', text: t('Noch keine Sicherungen.') })],
    });
  }

  global.FollowUpDialogs = { simpleStructure, structureChips, column, deleteColumn, card, settings, newBoard, applyStructure, backups };
})(window);
