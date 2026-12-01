/* FollowUp – Dialoge: Spalte, Karte, Board, neues Board, Struktur übernehmen (mit Zuordnung der bestehenden Spalten),
   Sicherungen. Jeder Dialog spricht nur mit dem Backend und der Hülle (ctx.backend, ctx.shell). */
(function (global) {
  'use strict';

  const { t, tn } = global.NoNotesI18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const el = UI.el;

  const T = global.FollowUpTemplates;

  /** Die Struktur «Einfaches Kanban»: der schnellste Start von der Todo-Liste zum Board. */
  function simpleStructure() { return T.get('simple').structure; }

  function columnLabel(c) {
    return c.wipLimit == null ? c.name : t('{name} (höchstens {n})', { name: c.name, n: c.wipLimit });
  }

  /** Die Spalten einer Struktur als Reihe von Marken; eine unterteilte Spalte nennt ihre Unterstatus. */
  function structureChips(structure) {
    return el('ol', { class: 'structure-chips', 'aria-label': t('Spalten der Struktur') },
      structure.columns.map(c => {
        const lines = contractLines(c.contract).concat((c.subs || []).flatMap(x => contractLines(x.contract).map(line => `${x.name}: ${line}`)));
        return el('li', { class: c.isDone ? 'chip chip-done' : 'chip', title: lines.length ? t('Vertrag: {punkte}', { punkte: lines.join(' · ') }) : null },
          columnLabel(c), c.subs && c.subs.length ? el('span', { class: 'chip-subs', text: c.subs.map(columnLabel).join(' ┊ ') }) : null,
          lines.length ? el('span', { class: 'chip-contract', 'aria-hidden': 'true', text: '§' }) : null);
      }));
  }

  /** Die Bahnen eines Boards mit ihrer Bezeichnung: gewöhnliche Spalten und Unterstatus («Doing › Ready»). */
  function laneList(board) {
    return board.columns.flatMap(c => (c.subs.length
      ? c.subs.map(sub => ({ id: sub.id, name: sub.name, label: R.leafLabel(c.name, sub.name), cards: sub.count, top: c.id }))
      : [{ id: c.id, name: c.name, label: c.name, cards: c.count, top: c.id }]));
  }

  function wipInput(name, value) {
    return el('input', { type: 'number', name, min: 1, max: 999, step: 1, inputmode: 'numeric', value: value != null ? String(value) : '' });
  }

  function wipValue(input) {
    if (input.value === '' && input.validity && input.validity.badInput) throw R.fail('INVALID_WIP');
    return input.value.trim();
  }

  // ---------- Spalte ----------

  /** Spalte anlegen oder bearbeiten; auch für einen Unterstatus (dann ohne «Erledigt-Spalte»: das sagt seine Spalte). */
  async function column(ctx, col) {
    const sub = !!(col && col.parentId != null);
    const split = !!(col && col.subs && col.subs.length);
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: col ? col.name : '', autocomplete: 'off' });
    const wip = wipInput('wip', col ? col.wipLimit : null);
    const done = el('input', { type: 'checkbox', name: 'done', checked: !!(col && col.isDone) });
    return UI.dialog({
      title: sub ? t('Unterstatus bearbeiten') : col ? t('Spalte bearbeiten') : t('Neue Spalte'),
      submitLabel: col ? t('Speichern') : t('Anlegen'),
      body: [
        UI.field(t('Name'), name),
        UI.field(t('WIP-Limite'), wip, split
          ? t('Höchstens so viele Karten gleichzeitig in beiden Unterstatus zusammen. Leer: keine Limite.')
          : t('Höchstens so viele Karten gleichzeitig in dieser Spalte. Leer: keine Limite.')),
        sub ? null : UI.option(done, t('Erledigt-Spalte'), t('Karten in dieser Spalte gelten als erledigt.')),
      ],
      onSubmit: async () => {
        const data = { name: name.value, wipLimit: wipValue(wip) };
        if (!sub) data.isDone = done.checked;
        return col ? ctx.backend.updateColumn(col.id, data) : ctx.backend.createColumn(data);
      },
    });
  }

  /** Unterteilt eine Spalte in zwei Unterstatus, jeder mit eigenem Namen und eigener Limite (oder keiner). */
  async function split(ctx, col) {
    const nameA = el('input', { type: 'text', name: 'nameA', maxlength: R.NAME_MAX, value: t('In Arbeit'), autocomplete: 'off' });
    const nameB = el('input', { type: 'text', name: 'nameB', maxlength: R.NAME_MAX, value: t('Bereit'), autocomplete: 'off' });
    const wipA = wipInput('wipA', null);
    const wipB = wipInput('wipB', null);
    const side = (legend, name, wip) => el('fieldset', { class: 'dialog-fieldset split-side' },
      el('legend', { text: legend }), UI.field(t('Name'), name), UI.field(t('WIP-Limite'), wip));
    return UI.dialog({
      title: t('Spalte «{spalte}» unterteilen', { spalte: col.name }),
      lead: col.count
        ? tn('Die Spalte bekommt zwei Unterstatus nebeneinander. Ihre {n} Karte kommt in den linken.', 'Die Spalte bekommt zwei Unterstatus nebeneinander. Ihre {n} Karten kommen in den linken.', col.count)
        : t('Die Spalte bekommt zwei Unterstatus nebeneinander.'),
      submitLabel: t('Unterteilen'),
      body: [
        el('div', { class: 'split-sides' }, side(t('Linker Unterstatus'), nameA, wipA), side(t('Rechter Unterstatus'), nameB, wipB)),
        el('p', { class: 'hint', text: col.wipLimit == null
          ? t('Jeder Unterstatus kann eine eigene WIP-Limite haben oder keine.')
          : t('Jeder Unterstatus kann eine eigene WIP-Limite haben oder keine. Die Limite der Spalte ({n}) gilt weiter für beide zusammen.', { n: col.wipLimit }) }),
      ],
      onSubmit: () => ctx.backend.splitColumn(col.id, [{ name: nameA.value, wipLimit: wipValue(wipA) }, { name: nameB.value, wipLimit: wipValue(wipB) }]),
    });
  }

  async function unsplit(ctx, col) {
    const ok = await UI.confirm(
      t('Die Unterteilung von «{spalte}» aufheben? Die Karten beider Unterstatus bleiben in der Spalte; die Namen und Limiten der Unterstatus entfallen.', { spalte: col.name }),
      t('Unterteilung aufheben'), { title: t('Unterteilung aufheben') });
    return ok ? ctx.backend.unsplitColumn(col.id) : null;
  }

  async function deleteColumn(ctx, col, board) {
    const others = laneList(board).filter(l => l.top !== col.id);
    const count = col.count;
    if (!count) {
      const ok = await UI.confirm(t('Die leere Spalte «{spalte}» löschen?', { spalte: col.name }), t('Löschen'), { danger: true, title: t('Spalte löschen') });
      return ok ? ctx.backend.deleteColumn(col.id) : null;
    }
    if (!others.length) {
      await UI.dialog({ title: t('Spalte löschen'), lead: t('Die Spalte «{spalte}» enthält Karten und ist die einzige Spalte. Lege zuerst eine andere Spalte an oder lösche die Karten.', { spalte: col.name }), cancelLabel: t('Schliessen'), onSubmit: null });
      return null;
    }
    const target = el('select', { name: 'target' }, others.map(l => el('option', { value: l.id, text: l.label })));
    return UI.dialog({
      title: t('Spalte löschen'),
      lead: tn('Die Spalte «{spalte}» enthält {n} Karte. Wohin soll sie?', 'Die Spalte «{spalte}» enthält {n} Karten. Wohin sollen sie?', count, { spalte: col.name }),
      submitLabel: t('Karten verschieben und Spalte löschen'),
      danger: true,
      body: [UI.field(t('Karten verschieben nach'), target)],
      onSubmit: () => ctx.backend.deleteColumn(col.id, Number(target.value)),
    });
  }

  // ---------- Vertrag zum Übergang ----------

  const RULE_LABELS = {
    description: () => t('Die Karte hat eine Beschreibung'),
    checklist: () => t('Die Karte hat eine Checkliste'),
    checklist_done: () => t('Alle Punkte der Checkliste sind erledigt'),
  };

  /** Der Vertrag in Worten, je Punkt eine Zeile (für Hinweise und die Vorschau einer Struktur). */
  function contractLines(c) {
    return c ? c.rules.map(r => RULE_LABELS[r]()).concat(c.confirm) : [];
  }

  /** Vertrag einer Spalte oder eines Unterstatus bearbeiten: Regeln, die FollowUp prüft, und Punkte, die man bestätigt. */
  async function contract(ctx, lane, label) {
    const current = lane.contract || { rules: [], confirm: [] };
    const boxes = R.CONTRACT_RULES.map(rule => [rule, el('input', { type: 'checkbox', name: 'rule', value: rule, checked: current.rules.includes(rule) })]);
    const confirmText = el('textarea', { name: 'confirm', rows: 5, placeholder: t('Zum Beispiel: Von einer zweiten Person geprüft') });
    confirmText.value = current.confirm.join('\n');
    return UI.dialog({
      title: t('Vertrag von «{spalte}»', { spalte: label }),
      lead: t('Der Vertrag hält fest, was eine Karte erfüllen muss, um in diese Spalte zu kommen. Ohne erfüllten Vertrag lässt sie sich nicht hineinschieben.'),
      body: [
        el('fieldset', { class: 'dialog-fieldset' },
          el('legend', { text: t('FollowUp prüft') }),
          boxes.map(([rule, box]) => el('label', { class: 'option compact' }, box, el('span', { text: RULE_LABELS[rule]() })))),
        UI.field(t('Beim Verschieben zu bestätigen'), confirmText, t('Ein Punkt pro Zeile. Wer eine Karte in die Spalte schiebt, hakt jeden Punkt ab.')),
      ],
      extra: lane.contract ? [{ label: t('Vertrag entfernen'), danger: true, run: () => ctx.backend.setContract(lane.id, null) }] : [],
      onSubmit: () => ctx.backend.setContract(lane.id, { rules: boxes.filter(([, box]) => box.checked).map(([rule]) => rule), confirm: confirmText.value.split('\n') }),
    });
  }

  /** Verschiebt eine Karte und hält dabei den Vertrag der Zielspalte ein: nicht erfüllte Regeln melden sich als Fehler, die
   *  übrigen Punkte bestätigt die Person in einem Dialog. Ergibt die Karte oder null (abgebrochen). */
  async function moveCard(ctx, cardId, columnId, options) {
    const o = options || {}; // { beforeId, swimlaneId }: wohin in der Spalte, siehe moveCard im Backend
    const check = await ctx.backend.checkMove(cardId, columnId);
    if (!check.needed || !check.ok || !check.confirm.length) return ctx.backend.moveCard(cardId, columnId, null, o); // nicht erfüllt: das Backend nennt die Regel
    const boxes = check.confirm.map(text => [text, el('input', { type: 'checkbox', name: 'confirm' })]);
    return UI.dialog({
      title: t('Vertrag von «{spalte}»', { spalte: check.column }),
      lead: t('Bestätige jeden Punkt, um die Karte zu verschieben.'),
      submitLabel: t('Verschieben'),
      className: 'contract-dialog',
      body: [el('ul', { class: 'contract-list' },
        check.auto.map(a => el('li', { class: 'contract-auto', text: '✓ ' + RULE_LABELS[a.rule]() })),
        boxes.map(([text, box]) => el('li', null, el('label', { class: 'option compact' }, box, el('span', { text })))))],
      onSubmit: async () => {
        if (!boxes.every(([, box]) => box.checked)) throw new Error(t('Bitte jeden Punkt bestätigen.'));
        return ctx.backend.moveCard(cardId, columnId, null, Object.assign({}, o, { confirmed: true }));
      },
    });
  }

  // ---------- Karte ----------

  let editorReady = false;
  /** Der Editor des Pakets nonotes-editor mit unseren Einstellungen (einmal je Seite). */
  function setupEditor() {
    if (editorReady) return;
    editorReady = true;
    global.NoNotesEditor.configure({ storagePrefix: 'followup', embeds: 'off' });
  }

  /** Karte öffnen: Titel, Spalte und die Beschreibung als Markdown im Editor (Checklisten sind Aufgaben «- [ ] …» im Text). */
  async function card(ctx, c, board) {
    setupEditor();
    const title = el('input', { type: 'text', name: 'title', maxlength: R.TITLE_MAX, value: c.title, autocomplete: 'off' });
    const columnSelect = el('select', { name: 'column' }, laneList(board).map(l => el('option', { value: l.id, text: l.label, selected: l.id === c.columnId })));
    const due = el('input', { type: 'date', name: 'due', value: c.dueDate || '' });
    const swimlane = board.swimlanes.length ? el('select', { name: 'swimlane' },
      board.swimlanes.map(x => el('option', { value: x.id, text: x.name, selected: x.id === c.swimlaneId })),
      el('option', { value: '', text: t('Ohne Bahn'), selected: c.swimlaneId == null })) : null;
    const people = board.people.map(p => [p, el('input', { type: 'checkbox', name: 'person', value: p.id, checked: c.people.includes(p.id) })]);
    const chosenPeople = () => people.filter(([, box]) => box.checked).map(([p]) => p.id);
    const peopleField = el('fieldset', { class: 'dialog-fieldset card-people-field' },
      el('legend', { text: t('Personen') }),
      people.length ? el('div', { class: 'person-choices' }, people.map(([p, box]) => el('label', { class: 'person-choice' }, box, el('span', { class: 'person-badge', 'aria-hidden': 'true', text: p.initials }), el('span', { text: p.name }))))
        : el('p', { class: 'hint', text: t('Noch keine Personen. «Board ▾ › Personen…» legt sie an.') }));
    const historyBox = el('details', { class: 'card-history' }, el('summary', { text: t('Verlauf dieser Karte') }), el('ul', { class: 'history-list' }));
    historyBox.addEventListener('toggle', async () => {
      if (!historyBox.open || historyBox.dataset.loaded) return;
      historyBox.dataset.loaded = '1';
      try { historyBox.querySelector('ul').replaceChildren(...historyItems(await ctx.backend.listHistory({ cardId: c.id, limit: 100 }), false)); }
      catch (e) { historyBox.querySelector('ul').replaceChildren(el('li', { class: 'form-error', text: UI.errorText(e) })); }
    });
    const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
    const host = el('div', { class: 'card-editor' });
    const progress = el('span', { class: 'checklist-progress' });
    const drawProgress = text => {
      const list = R.checklist(text);
      progress.textContent = list.total ? t('Checkliste: {erledigt} von {alle} erledigt', { erledigt: list.done, alle: list.total }) : t('Checkliste: eine Zeile «- [ ] Punkt» je Schritt');
      progress.dataset.done = String(list.total > 0 && list.done === list.total);
    };
    drawProgress(c.description);
    let ed = null;
    const dialogDone = UI.dialog({
      title: t('Karte'),
      wide: true,
      className: 'card-dialog',
      isDirty: () => !!ed && (ed.get() !== c.description || title.value !== c.title || (due.value || null) !== c.dueDate || !same(chosenPeople(), c.people)
        || (!!swimlane && (swimlane.value === '' ? null : Number(swimlane.value)) !== c.swimlaneId)),
      onClose: () => { if (ed) ed.destroy(); },
      body: [
        el('div', { class: 'card-fields' }, UI.field(t('Titel'), title), UI.field(t('Spalte'), columnSelect)),
        el('div', { class: 'card-fields card-fields-more' }, peopleField, el('div', { class: 'card-side' }, UI.field(t('Termin'), due), swimlane ? UI.field(t('Bahn'), swimlane) : null)),
        el('div', { class: 'dialog-field' }, el('span', { text: t('Beschreibung') }), host, progress),
        historyBox,
      ],
      extra: [{
        label: t('Löschen…'), danger: true,
        run: async () => {
          if (!(await UI.confirm(t('Die Karte «{karte}» löschen?', { karte: c.title }), t('Löschen'), { danger: true, title: t('Karte löschen') }))) return undefined;
          await ctx.backend.deleteCard(c.id);
          return { deleted: c.id };
        },
      }],
      onSubmit: async () => {
        // erst den Text sichern: der Vertrag der Zielspalte prüft die Karte, wie sie jetzt ist
        if (due.value === '' && due.validity && due.validity.badInput) throw R.fail('INVALID_DATE');
        const patch = { title: title.value, description: ed.get(), dueDate: due.value || null, people: chosenPeople() };
        if (swimlane) patch.swimlaneId = swimlane.value === '' ? null : Number(swimlane.value);
        const saved = await ctx.backend.updateCard(c.id, patch);
        Object.assign(c, { title: saved.title, description: saved.description, dueDate: saved.dueDate, people: saved.people, swimlaneId: saved.swimlaneId });
        const target = Number(columnSelect.value);
        if (target !== c.columnId) {
          const moved = await moveCard(ctx, c.id, target, {});
          if (!moved) return undefined; // Vertrag nicht bestätigt: der Dialog bleibt offen
        }
        return saved;
      },
    });
    // der Editor braucht sein Element in der Seite: der Dialog steht jetzt
    ed = global.NoNotesEditor.create(host, {
      value: c.description,
      kind: 'followup-card',
      mode: c.description.trim() ? 'preview' : 'edit',
      remember: false,
      people: false,
      questionKinds: false,
      onInput: text => drawProgress(text),
      confirm: (text, opts) => UI.confirm(text, opts && opts.okLabel),
      showMenu: (items, x, y) => UI.contextMenu(items, x, y),
      onError: e => { progress.textContent = UI.errorText(e); },
    });
    if (!c.description.trim()) title.focus();
    return dialogDone;
  }

  // ---------- Verlauf ----------

  const dueText = iso => (iso ? global.FollowUpExport.formatDate(iso) : t('kein Termin'));
  const laneText = name => name || t('Ohne Bahn');

  /** Der Satz zu einer Zeile des Verlaufs, in der Sprache der Oberfläche. */
  const HISTORY_TEXT = {
    'card.create': d => t('angelegt in «{spalte}»', { spalte: d.column }),
    'card.move': d => t('verschoben von «{von}» nach «{nach}»', { von: d.from, nach: d.to }),
    'card.swimlane': d => t('Bahn gewechselt von «{von}» nach «{nach}»', { von: laneText(d.from), nach: laneText(d.to) }),
    'card.title': d => t('umbenannt von «{von}» in «{nach}»', { von: d.from, nach: d.to }),
    'card.description': d => (d.checklist && d.checklist.total ? t('Beschreibung geändert (Checkliste {erledigt} von {alle})', { erledigt: d.checklist.done, alle: d.checklist.total }) : t('Beschreibung geändert')),
    'card.due': d => t('Termin geändert von {von} auf {nach}', { von: dueText(d.from), nach: dueText(d.to) }),
    'card.people': d => [d.added && d.added.length ? t('zugeteilt: {namen}', { namen: d.added.join(', ') }) : '', d.removed && d.removed.length ? t('nicht mehr zugeteilt: {namen}', { namen: d.removed.join(', ') }) : ''].filter(Boolean).join('; '),
    'card.delete': d => t('gelöscht aus «{spalte}»', { spalte: d.column }),
    'column.create': d => t('Spalte «{spalte}» angelegt', { spalte: d.name }),
    'column.rename': d => t('Spalte «{von}» umbenannt in «{nach}»', { von: d.from, nach: d.to }),
    'column.wip': d => t('WIP-Limite von «{spalte}» geändert von {von} auf {nach}', { spalte: d.name, von: d.from == null ? t('keine') : d.from, nach: d.to == null ? t('keine') : d.to }),
    'column.split': d => t('Spalte «{spalte}» unterteilt in {namen}', { spalte: d.name, namen: (d.subs || []).join(', ') }),
    'column.unsplit': d => t('Unterteilung von «{spalte}» aufgehoben', { spalte: d.name }),
    'column.delete': d => (d.moved ? t('Spalte «{spalte}» gelöscht, {n} Karten nach «{nach}» verschoben', { spalte: d.name, n: d.moved, nach: d.to }) : t('Spalte «{spalte}» gelöscht', { spalte: d.name })),
    'column.contract': d => t('Vertrag von «{spalte}» geändert', { spalte: d.name }),
    'column.contract.remove': d => t('Vertrag von «{spalte}» entfernt', { spalte: d.name }),
    'structure.apply': d => t('Struktur von «{quelle}» übernommen ({n} Spalten)', { quelle: d.from || '?', n: d.columns }),
    'swimlane.create': d => t('Bahn «{bahn}» angelegt', { bahn: d.name }),
    'swimlane.delete': d => t('Bahn «{bahn}» gelöscht', { bahn: d.name }),
  };

  /** Zeilen des Verlaufs als Listenpunkte; withCard: den Titel der Karte nennen (im Verlauf des ganzen Boards). */
  function historyItems(rows, withCard) {
    if (!rows.length) return [el('li', { class: 'hint', text: t('Noch nichts im Verlauf.') })];
    const fmt = new Intl.DateTimeFormat(global.NoNotesI18n.locale(), { dateStyle: 'medium', timeStyle: 'short' });
    return rows.map(r => {
      const make = HISTORY_TEXT[r.action];
      const text = make ? make(r.data || {}) : r.action;
      return el('li', { class: 'history-item', 'data-action': r.action },
        el('span', { class: 'history-when', text: fmt.format(new Date(r.at)) + (r.author ? ' · ' + r.author : '') }),
        el('span', { class: 'history-what' }, withCard && r.cardTitle ? el('strong', { text: r.cardTitle + ': ' }) : null, text));
    });
  }

  /** Verlauf des Boards: was sich geändert hat, das Neueste zuerst, mit Suche und «Weitere laden». */
  async function history(ctx) {
    const PAGE = 100;
    let rows = await ctx.backend.listHistory({ limit: PAGE });
    const list = el('ul', { class: 'history-list' });
    const search = el('input', { type: 'search', name: 'q', placeholder: t('Im Verlauf suchen…'), 'aria-label': t('Im Verlauf suchen') });
    const more = el('button', { type: 'button', class: 'small', text: t('Weitere laden') });
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const items = historyItems(rows, true);
      list.replaceChildren(...(q ? items.filter(li => li.textContent.toLowerCase().includes(q)) : items));
    };
    search.addEventListener('input', draw);
    more.hidden = rows.length < PAGE;
    more.addEventListener('click', async () => {
      const next = await ctx.backend.listHistory({ limit: PAGE, before: rows[rows.length - 1].id });
      rows = rows.concat(next);
      more.hidden = next.length < PAGE;
      draw();
    });
    draw();
    return UI.dialog({
      title: t('Verlauf'),
      wide: true,
      className: 'history-dialog',
      lead: t('Was sich auf diesem Board geändert hat, das Neueste zuerst. Der Verlauf liegt in der Board-Datei.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      body: [search, list, more],
    });
  }

  // ---------- Personen, Bahnen ----------

  /** Eine Liste zum Verwalten (Personen, Bahnen): anlegen, umbenennen, ordnen, löschen. Jede Änderung gilt sofort.
   *  spec: { title, lead, addLabel, placeholder, list() → [{ id, name }], create(name), rename(id, name), remove(item), move(id, index) }. */
  async function manageList(spec) {
    const list = el('ul', { class: 'manage-list' });
    const error = el('p', { class: 'hint form-error', role: 'alert' });
    const name = el('input', { type: 'text', name: 'newName', maxlength: R.NAME_MAX, autocomplete: 'off', placeholder: spec.placeholder, 'aria-label': spec.addLabel });
    const run = async fn => {
      error.textContent = '';
      try { await fn(); } catch (e) { error.textContent = UI.errorText(e); }
      await draw();
    };
    const draw = async () => {
      const items = await spec.list();
      list.replaceChildren(...(items.length ? items.map((item, i) => {
        const input = el('input', { type: 'text', maxlength: R.NAME_MAX, value: item.name, 'aria-label': t('Name') });
        input.addEventListener('change', () => run(() => spec.rename(item.id, input.value)));
        return el('li', { 'data-id': item.id }, input,
          spec.move ? el('button', { type: 'button', class: 'small ghost', title: t('Nach oben'), 'aria-label': t('Nach oben'), disabled: i === 0, text: '↑', on: { click: () => run(() => spec.move(item.id, i - 1)) } }) : null,
          spec.move ? el('button', { type: 'button', class: 'small ghost', title: t('Nach unten'), 'aria-label': t('Nach unten'), disabled: i === items.length - 1, text: '↓', on: { click: () => run(() => spec.move(item.id, i + 1)) } }) : null,
          el('button', { type: 'button', class: 'small danger', text: t('Löschen'), on: { click: () => run(() => spec.remove(item)) } }));
      }) : [el('li', { class: 'hint', text: spec.empty })]));
    };
    const add = () => run(async () => { await spec.create(name.value); name.value = ''; name.focus(); });
    name.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } });
    await draw();
    return UI.dialog({
      title: spec.title, lead: spec.lead, cancelLabel: t('Schliessen'), onSubmit: null,
      body: [list, el('div', { class: 'manage-add' }, name, el('button', { type: 'button', text: spec.addLabel, on: { click: add } })), error],
    });
  }

  /** Personen des Boards: wer Karten zugeteilt bekommen kann. */
  async function people(ctx) {
    return manageList({
      title: t('Personen'),
      lead: t('Wer auf diesem Board arbeitet. Eine Karte kann einer oder mehreren Personen zugeteilt sein.'),
      addLabel: t('Person anlegen'), placeholder: t('Name der Person'), empty: t('Noch keine Personen.'),
      list: async () => (await ctx.backend.getBoard()).people,
      create: n => ctx.backend.createPerson({ name: n }),
      rename: (id, n) => ctx.backend.updatePerson(id, { name: n }),
      remove: async item => { if (await UI.confirm(t('«{name}» löschen? Die Karten bleiben, ohne diese Person.', { name: item.name }), t('Löschen'), { danger: true, title: t('Person löschen') })) await ctx.backend.deletePerson(item.id); },
    });
  }

  /** Bahnen des Boards: Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. */
  async function swimlanes(ctx) {
    return manageList({
      title: t('Bahnen'),
      lead: t('Bahnen teilen das Board in Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. Karten ohne Bahn stehen zuunterst.'),
      addLabel: t('Bahn anlegen'), placeholder: t('Name der Bahn'), empty: t('Noch keine Bahnen: das Board hat eine einzige Zeile.'),
      list: async () => (await ctx.backend.getBoard()).swimlanes,
      create: n => ctx.backend.createSwimlane({ name: n }),
      rename: (id, n) => ctx.backend.updateSwimlane(id, { name: n }),
      move: (id, index) => ctx.backend.moveSwimlane(id, index),
      remove: async item => { if (await UI.confirm(t('Die Bahn «{name}» löschen? Ihre Karten bleiben in ihren Spalten, ohne Bahn.', { name: item.name }), t('Löschen'), { danger: true, title: t('Bahn löschen') })) await ctx.backend.deleteSwimlane(item.id); },
    });
  }

  // ---------- Export ----------

  /** Board als Datei: Markdown (lesbar, mit Beschreibungen) oder CSV (eine Zeile je Karte). */
  async function exportBoard(ctx, board) {
    const X = global.FollowUpExport;
    const md = el('input', { type: 'radio', name: 'format', value: 'md', checked: true });
    const csv = el('input', { type: 'radio', name: 'format', value: 'csv' });
    return UI.dialog({
      title: t('Board exportieren'),
      lead: t('Exportiert werden alle Karten des Boards, unabhängig vom Filter. Die Board-Datei selbst gibt «Kopie herunterladen (.sqlite)».'),
      submitLabel: t('Exportieren'),
      body: [el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Format') }),
        UI.option(md, t('Markdown (.md)'), t('Ein lesbares Dokument: je Spalte ein Abschnitt, je Karte Titel, Angaben und Beschreibung.')),
        UI.option(csv, t('Tabelle (.csv)'), t('Eine Zeile je Karte mit Spalte, Bahn, Termin, Personen und Checkliste; für Excel und andere Tabellenprogramme.')))],
      onSubmit: () => {
        if (csv.checked) ctx.shell.downloadText(X.fileName(board, 'csv'), X.toCsv(board), 'text/csv;charset=utf-8');
        else ctx.shell.downloadText(X.fileName(board, 'md'), X.toMarkdown(board), 'text/markdown;charset=utf-8');
        return true;
      },
    });
  }

  // ---------- Board ----------

  async function settings(ctx, board) {
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: board.name, autocomplete: 'off', placeholder: t('Unbenanntes Board') });
    const warn = el('input', { type: 'radio', name: 'wipMode', value: 'warn', checked: board.wipMode !== 'block' });
    const block = el('input', { type: 'radio', name: 'wipMode', value: 'block', checked: board.wipMode === 'block' });
    const author = el('input', { type: 'text', name: 'author', maxlength: R.NAME_MAX, value: ctx.shell.author(), autocomplete: 'name' });
    return UI.dialog({
      title: t('Board-Einstellungen'),
      body: [
        UI.field(t('Name des Boards'), name),
        UI.field(t('Dein Name'), author, t('Steht im Verlauf neben deinen Änderungen. Gilt für diesen Browser, nicht für das Board.')),
        el('fieldset', { class: 'dialog-fieldset' },
          el('legend', { text: t('WIP-Limiten') }),
          UI.option(warn, t('Hinweisen'), t('Eine überfüllte Spalte wird rot. Karten lassen sich trotzdem hineinlegen.')),
          UI.option(block, t('Durchsetzen'), t('In eine volle Spalte kommt keine weitere Karte.'))),
      ],
      onSubmit: async () => {
        ctx.shell.setAuthor(author.value);
        await ctx.backend.setBoardName(name.value);
        await ctx.backend.setWipMode(block.checked ? 'block' : 'warn');
        return true;
      },
    });
  }

  /** Die mitgelieferten Strukturen als Auswahl: je eine Zeile mit Name, Zweck und den Spalten. Ergibt { nodes, chosen() }. */
  function templateChoice(name, preselect) {
    const entries = T.list().map(x => [x, el('input', { type: 'radio', name, value: x.id, checked: x.id === preselect })]);
    const nodes = entries.map(([x, radio]) => el('label', { class: 'option template-option' }, radio,
      el('span', null, el('span', { class: 'template-name', text: x.name }), el('small', { text: x.description }), structureChips(x.structure))));
    return { nodes, chosen: () => { const hit = entries.find(([, radio]) => radio.checked); return hit ? hit[0] : null; } };
  }

  /** Neues Board: mit einer mitgelieferten Struktur, leer oder mit der Struktur eines anderen Boards (aus dessen Datei, ohne Karten). */
  async function newBoard(ctx) {
    let fromFile = null;
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, autocomplete: 'off', placeholder: t('Unbenanntes Board') });
    const templates = templateChoice('start', 'simple');
    const empty = el('input', { type: 'radio', name: 'start', value: 'empty' });
    const file = el('input', { type: 'radio', name: 'start', value: 'file' });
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
      wide: true,
      lead: t('Ein Board ist eine Datei. Das neue Board ersetzt das offene in dieser Seite; dessen Datei bleibt, wie sie ist.'),
      submitLabel: t('Board anlegen'),
      body: [
        UI.field(t('Name des Boards'), name),
        el('fieldset', { class: 'dialog-fieldset template-list' },
          el('legend', { text: t('Womit beginnen?') }),
          templates.nodes,
          UI.option(empty, t('Leer'), t('Ohne Spalten; du baust die Struktur selbst.')),
          UI.option(file, t('Struktur eines anderen Boards'), t('Übernimmt Spalten, Limiten und Verträge aus einer Board-Datei, ohne deren Karten.')),
          el('div', { class: 'suboption' }, pick),
          chosen),
      ],
      onSubmit: async () => {
        if (file.checked && !fromFile) throw new Error(t('Bitte zuerst eine Board-Datei wählen.'));
        const template = templates.chosen();
        const structure = file.checked ? fromFile.structure : empty.checked ? null : template.structure;
        const done = await ctx.shell.newBoard(name.value, structure);
        return done ? true : undefined;
      },
    });
  }

  /** Eine mitgelieferte Struktur wählen (für das offene Board). Ergibt { fileName, structure, sameBoard } wie readStructureFile oder null. */
  async function pickTemplate() {
    const templates = templateChoice('template', 'simple');
    return UI.dialog({
      title: t('Mitgelieferte Struktur wählen'),
      wide: true,
      lead: t('Jede Struktur lässt sich danach frei anpassen: Spalten, Unterstatus, Limiten und Verträge.'),
      submitLabel: t('Weiter'),
      body: [el('fieldset', { class: 'dialog-fieldset template-list' }, el('legend', { class: 'sr-only', text: t('Mitgelieferte Strukturen') }), templates.nodes)],
      onSubmit: () => ({ fileName: '', structure: templates.chosen().structure, sameBoard: false }),
    });
  }

  /** Board-Check: Hinweise zum Aufbau des offenen Boards. */
  async function review(ctx, board) {
    const marks = { warn: '!', tip: '→', ok: '✓' };
    const items = T.review(board).map(h => el('li', { class: 'review-item review-' + h.level, 'data-code': h.code },
      el('span', { class: 'review-mark', 'aria-hidden': 'true', text: marks[h.level] }), el('span', { text: h.text })));
    return UI.dialog({
      title: t('Board prüfen'),
      lead: t('Hinweise zum Aufbau dieses Boards. Nichts wird geändert.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      body: [el('ul', { class: 'review-list' }, items)],
    });
  }

  // ---------- Struktur übernehmen ----------

  /** Übernimmt die Struktur eines anderen Boards in das offene. Hat das offene Board Spalten, wird jede einer neuen Spalte
   *  zugeordnet: dorthin kommen ihre Karten. picked: { fileName, structure, sameBoard } aus shell.readStructureFile(). */
  async function applyStructure(ctx, board, picked) {
    const structure = R.cleanStructure(picked.structure);
    const existing = laneList(board);
    const leaves = R.structureLeaves(structure);
    const suggestion = R.suggestMapping(existing, structure);
    const preview = el('ol', { class: 'structure-chips', 'aria-label': t('Spalten nach der Übernahme') });
    const selects = new Map();
    const mapping = () => Object.fromEntries([...selects].map(([id, sel]) => [id, sel.value]));
    const drawPreview = () => {
      preview.replaceChildren(...R.previewMapping(existing, structure, mapping()).map(p => {
        const count = tn('{n} Karte', '{n} Karten', p.cards);
        const text = p.wipLimit == null ? `${p.label} · ${count}` : t('{name} · {karten} (höchstens {n})', { name: p.label, karten: count, n: p.wipLimit });
        const over = p.state === 'over' || p.parentState === 'over';
        return el('li', { class: 'chip' + (over ? ' chip-over' : ''), 'data-state': over ? 'over' : p.state, text });
      }));
    };
    const rows = existing.map(col => {
      const sel = el('select', { 'data-existing': col.id, 'aria-label': t('Neue Spalte für «{spalte}»', { spalte: col.label }), on: { change: drawPreview } },
        el('option', { value: '', text: t('Bitte wählen…') }),
        leaves.map((l, i) => el('option', { value: i, text: l.label, selected: suggestion[col.id] === i })));
      selects.set(col.id, sel);
      return el('tr', null,
        el('th', { scope: 'row' }, el('span', { class: 'map-name', text: col.label }), el('small', { text: tn('{n} Karte', '{n} Karten', col.cards) })),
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
    body.push(preview, el('p', { class: 'hint', text: t('Übernommen werden Spalten, Unterstatus, Limiten, Verträge und der Umgang mit Limiten. Karten kommen keine mit.') }));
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

  global.FollowUpDialogs = { simpleStructure, structureChips, laneList, contractLines, column, split, unsplit, contract, moveCard, deleteColumn, card, history, people, swimlanes, exportBoard, settings, newBoard, pickTemplate, review, applyStructure, backups };
})(window);
