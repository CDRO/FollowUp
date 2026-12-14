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
    const exit = el('input', { type: 'checkbox', name: 'exit', checked: !!(col && col.isExit) });
    const color = sub ? null : swatches('color', 'accent', col ? col.color : null, t('Farbe'));
    return UI.dialog({
      title: sub ? t('Unterstatus bearbeiten') : col ? t('Spalte bearbeiten') : t('Neue Spalte'),
      submitLabel: col ? t('Speichern') : t('Anlegen'),
      body: [
        UI.field(t('Name'), name),
        UI.field(t('WIP-Limite'), wip, split
          ? t('Höchstens so viele Karten gleichzeitig in beiden Unterstatus zusammen. Leer: keine Limite.')
          : t('Höchstens so viele Karten gleichzeitig in dieser Spalte. Leer: keine Limite.')),
        sub ? null : UI.option(done, t('Erledigt-Spalte'), t('Karten in dieser Spalte gelten als erledigt.')),
        sub ? null : UI.option(exit, t('Ausstieg'), t('Wer hierher verschiebt, muss nur den Vertrag dieser Spalte erfüllen, nicht die der übersprungenen Spalten (z. B. «Abgebrochen»).')),
        color ? color.node : null,
      ],
      onSubmit: async () => {
        const data = { name: name.value, wipLimit: wipValue(wip) };
        if (!sub) { data.isDone = done.checked; data.isExit = exit.checked; data.color = color.value(); }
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

  // ---------- Prioritäten, Farben ----------

  const PRIORITY_NAMES = { critical: () => t('Kritisch'), high: () => t('Hoch'), normal: () => t('Normal'), low: () => t('Niedrig') };
  const priorityName = p => (PRIORITY_NAMES[p] || PRIORITY_NAMES.normal)();
  /** Zeichen einer Priorität: Form statt Farbe, damit die Farbe der Karte frei bleibt. Normal hat keines. */
  const PRIORITY_MARKS = { critical: '▲▲', high: '▲', normal: '', low: '▽' };

  const accentName = id => global.NoNotesPalette.name(id);
  function cardColorName(id) {
    const hit = (global.NoNotesMarkdown.HIGHLIGHTS || []).find(h => h.id === id);
    return hit ? global.NoNotesI18n.t(hit.name) : id; // i18n-dynamic: die Namen der Hervorhebungen
  }

  /** Eine Farbwahl als Reihe von Punkten (Radio): kind 'accent' (die acht Hauptfarben) oder 'card' (die 16 Kartenfarben),
   *  dazu «keine». Ergibt { node, value() }. */
  function swatches(name, kind, current, legend) {
    const list = kind === 'card' ? R.CARD_COLORS : R.ACCENTS;
    const attr = kind === 'card' ? 'data-card-color' : 'data-color';
    const labelOf = kind === 'card' ? cardColorName : accentName;
    const make = (id, title) => {
      const input = el('input', { type: 'radio', name, value: id, checked: (current || '') === id, 'aria-label': title });
      const props = { class: 'swatch' + (id ? '' : ' swatch-none'), title };
      if (id) props[attr] = id;
      return [input, el('label', props, input, el('span', { class: 'swatch-dot', 'aria-hidden': 'true' }))];
    };
    const items = [make('', t('Keine Farbe'))].concat(list.map(id => make(id, labelOf(id))));
    const node = el('fieldset', { class: 'dialog-fieldset swatches', 'data-kind': kind }, el('legend', { text: legend }), el('div', { class: 'swatch-row' }, items.map(x => x[1])));
    return { node, value: () => { const hit = items.find(x => x[0].checked); return hit && hit[0].value ? hit[0].value : null; } };
  }

  // ---------- Vertrag zum Übergang ----------

  /** Eine Regel in Worten, mit ihrem Wert. r: der Name oder { rule, n, priority }. */
  function ruleLabel(r) {
    const x = typeof r === 'string' ? { rule: r } : r;
    switch (x.rule) {
      case 'description': return t('Die Karte hat eine Beschreibung');
      case 'checklist': return t('Die Karte hat eine Checkliste');
      case 'checklist_done': return t('Alle Punkte der Checkliste sind erledigt');
      case 'min_people': return tn('Mindestens {n} Person ist zugeteilt', 'Mindestens {n} Personen sind zugeteilt', x.n);
      case 'due_set': return t('Die Karte hat einen Termin');
      case 'due_not_past': return t('Der Termin liegt nicht in der Vergangenheit');
      case 'due_min_days': return tn('Der Termin liegt mindestens {n} Tag voraus', 'Der Termin liegt mindestens {n} Tage voraus', x.n);
      case 'min_priority': return t('Die Priorität ist mindestens «{prioritaet}»', { prioritaet: priorityName(x.priority) });
      case 'no_skip': return t('Die Karte überspringt keine Spalte');
      case 'no_backward': return t('Die Karte geht nicht zurück nach links');
      default: return String(x.rule);
    }
  }

  /** Beschriftung einer Regel im Editor, wo ihr Wert in einem Feld daneben steht. */
  const RULE_EDIT_LABELS = {
    min_people: () => t('Mindestens so viele Personen sind zugeteilt:'),
    due_min_days: () => t('Der Termin liegt mindestens so viele Tage voraus:'),
    min_priority: () => t('Die Priorität ist mindestens:'),
  };

  /** Der Vertrag in Worten, je Punkt eine Zeile (für Hinweise und die Vorschau einer Struktur). lanes (wahlweise): Bahnen des
   *  Boards, um «ab Spalte» zu nennen. */
  function contractLines(c, lanes) {
    if (!c) return [];
    const from = id => { const hit = id == null ? null : (lanes || []).find(l => l.id === id); return hit ? ' ' + t('(ab «{spalte}»)', { spalte: hit.label }) : ''; };
    return c.rules.map(r => ruleLabel(r) + from(typeof r === 'string' ? null : r.from)).concat(c.confirm.map(x => x + from(c.confirmFrom)));
  }

  /** Die Regeln eines Vertrags zum Ankreuzen. lanes: für den Vertrag einer Bahn quer die Bahnen der Spalten – jede Regel bekommt
   *  dann «gilt ab Spalte». Ergibt { node, value() → Regeln }. */
  function rulesEditor(current, lanes) {
    const have = new Map((current || []).map(r => [R.ruleName(r), typeof r === 'string' ? { rule: r } : r]));
    const rows = R.CONTRACT_RULES.map(rule => {
      const now = have.get(rule);
      const box = el('input', { type: 'checkbox', name: 'rule', value: rule, checked: !!now });
      let param = null;
      if (R.RULE_NUMBERS[rule]) param = el('input', { type: 'number', name: 'n-' + rule, min: R.RULE_NUMBERS[rule][0], max: R.RULE_NUMBERS[rule][1], step: 1, value: now && now.n ? String(now.n) : (rule === 'min_people' ? '2' : '3'), 'aria-label': ruleLabel({ rule, n: 2 }) });
      if (rule === 'min_priority') param = el('select', { name: 'priority-' + rule, 'aria-label': t('Priorität') }, ['critical', 'high', 'normal'].map(p => el('option', { value: p, text: priorityName(p), selected: (now ? now.priority : 'high') === p })));
      const from = lanes ? el('select', { name: 'from-' + rule, class: 'rule-from', 'aria-label': t('Gilt ab Spalte') },
        el('option', { value: '', text: t('überall') }), lanes.map(l => el('option', { value: l.id, text: t('ab «{spalte}»', { spalte: l.label }), selected: !!now && now.from === l.id }))) : null;
      if (param) param.addEventListener('input', () => { box.checked = true; });
      const node = el('div', { class: 'rule-row' }, el('label', { class: 'rule-main' }, box, el('span', { text: RULE_EDIT_LABELS[rule] ? RULE_EDIT_LABELS[rule]() : ruleLabel(rule) })), param, from);
      return { rule, box, param, from, node };
    });
    return {
      node: el('fieldset', { class: 'dialog-fieldset rules-editor' }, el('legend', { text: t('FollowUp prüft') }), rows.map(r => r.node)),
      value: () => rows.filter(r => r.box.checked).map(r => {
        const out = { rule: r.rule };
        if (R.RULE_NUMBERS[r.rule]) out.n = Number(r.param.value);
        if (r.rule === 'min_priority') out.priority = r.param.value;
        if (r.from && r.from.value !== '') out.from = Number(r.from.value);
        return out;
      }),
    };
  }

  /** Vertrag einer Spalte oder eines Unterstatus bearbeiten: Regeln, die FollowUp prüft, und Punkte, die man bestätigt. */
  async function contract(ctx, lane, label) {
    const current = lane.contract || { rules: [], confirm: [] };
    const rules = rulesEditor(current.rules, null);
    const confirmText = el('textarea', { name: 'confirm', rows: 4, placeholder: t('Zum Beispiel: Von einer zweiten Person geprüft') });
    confirmText.value = current.confirm.join('\n');
    return UI.dialog({
      title: t('Vertrag von «{spalte}»', { spalte: label }),
      lead: t('Der Vertrag hält fest, was eine Karte erfüllen muss, um in diese Spalte zu kommen. Ohne erfüllten Vertrag lässt sie sich nicht hineinschieben.'),
      className: 'contract-edit',
      body: [
        rules.node,
        UI.field(t('Beim Verschieben zu bestätigen'), confirmText, t('Ein Punkt pro Zeile. Wer eine Karte in die Spalte schiebt, hakt jeden Punkt ab.')),
      ],
      extra: lane.contract ? [{ label: t('Vertrag entfernen'), danger: true, run: () => ctx.backend.setContract(lane.id, null) }] : [],
      onSubmit: () => ctx.backend.setContract(lane.id, { rules: rules.value(), confirm: confirmText.value.split('\n') }),
    });
  }

  /** Eine Bahn quer bearbeiten: Name, Farbe, ihre Limiten und ihr Vertrag. Der Vertrag gilt zusätzlich zu dem der Spalte für
   *  die Karten dieser Bahn; jede Regel gilt überall oder erst ab einer Spalte. */
  async function swimlane(ctx, lane, board) {
    const lanes = laneList(board);
    const current = lane.contract || { rules: [], confirm: [] };
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: lane.name, autocomplete: 'off' });
    const color = swatches('color', 'accent', lane.color, t('Farbe'));
    const wip = wipInput('wip', lane.wipLimit);
    const ignores = el('input', { type: 'checkbox', name: 'ignoresWip', checked: lane.ignoresWip });
    const warn = el('input', { type: 'number', name: 'dueWarnDays', min: 1, max: 365, step: 1, inputmode: 'numeric', value: lane.dueWarnDays != null ? String(lane.dueWarnDays) : '' });
    const rules = rulesEditor(current.rules, lanes);
    const confirmText = el('textarea', { name: 'confirm', rows: 3, placeholder: t('Zum Beispiel: Mit der Kundin abgesprochen') });
    confirmText.value = current.confirm.join('\n');
    const confirmFrom = el('select', { name: 'confirmFrom', 'aria-label': t('Gilt ab Spalte') }, el('option', { value: '', text: t('überall') }),
      lanes.map(l => el('option', { value: l.id, text: t('ab «{spalte}»', { spalte: l.label }), selected: current.confirmFrom === l.id })));
    return UI.dialog({
      title: t('Bahn «{bahn}»', { bahn: lane.name }),
      wide: true,
      className: 'swimlane-dialog',
      body: [
        el('div', { class: 'card-fields' }, UI.field(t('Name'), name), color.node),
        el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Limiten') }),
          el('div', { class: 'limit-row' },
            UI.field(t('WIP-Limite der Bahn'), wip, t('Höchstens so viele Karten dieser Bahn gleichzeitig in Arbeit (ohne die erste Spalte und Erledigt-Spalten). Leer: keine.')),
            UI.field(t('Termin gilt als «bald»'), warn, t('So viele Tage vor dem Termin wird die Karte markiert. Leer: sieben.'))),
          UI.option(ignores, t('Zählt nicht gegen die Limiten der Spalten'), t('Karten dieser Bahn dürfen in eine volle Spalte (Expedite).'))),
        el('p', { class: 'dialog-lead', text: t('Der Vertrag der Bahn gilt zusätzlich zum Vertrag der Spalte, für die Karten dieser Bahn.') }),
        rules.node,
        el('div', { class: 'confirm-row' }, UI.field(t('Beim Verschieben zu bestätigen'), confirmText, t('Ein Punkt pro Zeile.')), UI.field(t('Gilt ab Spalte'), confirmFrom)),
      ],
      onSubmit: async () => {
        await ctx.backend.updateSwimlane(lane.id, { name: name.value, color: color.value(), wipLimit: wipValue(wip), ignoresWip: ignores.checked, dueWarnDays: warn.value.trim() === '' ? null : warn.value.trim() });
        return ctx.backend.setSwimlaneContract(lane.id, { rules: rules.value(), confirm: confirmText.value.split('\n'), confirmFrom: confirmFrom.value === '' ? null : Number(confirmFrom.value) });
      },
    });
  }

  /** Verschiebt eine Karte und hält dabei die Verträge ein (der Zielspalte, vorwärts auch der übersprungenen Spalten, und der Bahn
   *  quer): nicht erfüllte Regeln melden sich als Fehler, die übrigen Punkte bestätigt die Person in einem Dialog, je Spalte
   *  gruppiert, wenn mehrere etwas verlangen. Ergibt die Karte oder null (abgebrochen). */
  async function moveCard(ctx, cardId, columnId, options) {
    const o = options || {}; // { beforeId, swimlaneId }: wohin in der Spalte, siehe moveCard im Backend
    const check = await ctx.backend.checkMove(cardId, columnId, 'swimlaneId' in o ? { swimlaneId: o.swimlaneId } : {});
    if (!check.needed || !check.ok || !check.confirm.length) return ctx.backend.moveCard(cardId, columnId, null, o); // nicht erfüllt: das Backend nennt die Regel
    const boxes = [];
    const box = text => { const b = el('input', { type: 'checkbox', name: 'confirm' }); boxes.push(b); return el('li', null, el('label', { class: 'option compact' }, b, el('span', { text }))); };
    const steps = (check.steps || []).filter(s => s.auto.length || s.confirm.length);
    const swimAuto = check.auto.filter(a => a.swimlane);
    const swimConfirm = check.confirm.filter(x => !steps.some(s => s.confirm.includes(x)));
    const grouped = steps.length > 1;
    const items = grouped
      ? [...steps.map(s => [el('li', { class: 'contract-step', text: s.column }),
          s.auto.map(a => el('li', { class: 'contract-auto', text: '✓ ' + ruleLabel(a) })), s.confirm.map(box)]),
        swimAuto.length || swimConfirm.length ? [el('li', { class: 'contract-step', text: check.swimlane }),
          swimAuto.map(a => el('li', { class: 'contract-auto', text: '✓ ' + ruleLabel(a) })), swimConfirm.map(box)] : []]
      : [check.auto.map(a => el('li', { class: 'contract-auto', text: '✓ ' + ruleLabel(a) })), check.confirm.map(box)];
    return UI.dialog({
      title: grouped ? t('Verträge bis «{spalte}»', { spalte: check.column })
        : t('Vertrag von «{spalte}»', { spalte: check.auto.every(a => a.swimlane) && check.swimlane && !check.auto.length ? check.swimlane : steps.length ? steps[0].column : check.column }),
      lead: t('Bestätige jeden Punkt, um die Karte zu verschieben.'),
      submitLabel: t('Verschieben'),
      className: 'contract-dialog',
      body: [el('ul', { class: 'contract-list' }, items.flat(Infinity))],
      onSubmit: async () => {
        if (!boxes.every(b => b.checked)) throw new Error(t('Bitte jeden Punkt bestätigen.'));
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
  /** options.describe: der Fokus kommt gleich in die Beschreibung (nach Shift+Enter beim Anlegen). */
  async function card(ctx, c, board, options) {
    setupEditor();
    const title = el('input', { type: 'text', name: 'title', maxlength: R.TITLE_MAX, value: c.title, autocomplete: 'off' });
    const columnSelect = el('select', { name: 'column' }, laneList(board).map(l => el('option', { value: l.id, text: l.label, selected: l.id === c.columnId })));
    const due = el('input', { type: 'date', name: 'due', value: c.dueDate || '' });
    const priority = el('select', { name: 'priority' }, R.PRIORITIES.map(p => el('option', { value: p, text: priorityName(p), selected: c.priority === p })));
    const blocked = el('input', { type: 'checkbox', name: 'blocked', checked: c.blocked != null });
    const reason = el('input', { type: 'text', name: 'blockedReason', maxlength: R.NAME_MAX, value: c.blocked || '', placeholder: t('Grund, zum Beispiel: wartet auf Antwort'), 'aria-label': t('Grund') });
    reason.addEventListener('input', () => { if (reason.value.trim()) blocked.checked = true; });
    const blockedNow = () => (blocked.checked ? reason.value.replace(/\s+/g, ' ').trim() : null);
    const color = swatches('cardColor', 'card', c.color, t('Farbe'));
    const colorHint = board.cardColors === 'manual' ? null : el('p', { class: 'hint', text: t('Dieses Board färbt Karten automatisch (Board-Einstellungen); die Farbe hier gilt, wenn «von Hand» gewählt ist.') });
    const swimlane = board.swimlanes.length && board.swimlanesOn !== false ? el('select', { name: 'swimlane' },
      board.swimlanes.map(x => el('option', { value: x.id, text: x.name, selected: x.id === c.swimlaneId })),
      el('option', { value: '', text: t('Ohne Bahn'), selected: c.swimlaneId == null })) : null;
    const people = board.people.map(p => [p, el('input', { type: 'checkbox', name: 'person', value: p.id, checked: c.people.includes(p.id) })]);
    const chosenPeople = () => people.filter(([, box]) => box.checked).map(([p]) => p.id);
    const peopleField = el('fieldset', { class: 'dialog-fieldset card-people-field' },
      el('legend', { text: t('Personen') }),
      people.length ? el('div', { class: 'person-choices' }, people.map(([p, box]) => el('label', { class: 'person-choice' }, box, el('span', { class: 'person-badge', 'aria-hidden': 'true', text: p.initials }), el('span', { text: p.name }))))
        : el('p', { class: 'hint', text: t('Noch keine Personen. «Board ▾ › Personen…» legt sie an.') }));
    // Tags: ankreuzen oder gleich hier einen neuen anlegen
    const tagBoxes = [];
    const tagList = el('div', { class: 'tag-choices' });
    const addTagChoice = (tag, checked) => {
      const box = el('input', { type: 'checkbox', name: 'tag', value: tag.id, checked });
      tagBoxes.push([tag, box]);
      tagList.append(el('label', { class: 'tag-choice' }, box, el('span', { class: 'card-tag', 'data-card-color': tag.color || null, text: tag.name })));
    };
    for (const tag of board.tags || []) addTagChoice(tag, (c.tags || []).includes(tag.id));
    const chosenTags = () => tagBoxes.filter(([, box]) => box.checked).map(([tag]) => tag.id);
    const newTag = el('input', { type: 'text', name: 'newTag', maxlength: R.NAME_MAX, autocomplete: 'off', placeholder: t('Neuer Tag…'), 'aria-label': t('Neuer Tag') });
    const tagError = el('span', { class: 'tag-error', role: 'alert' });
    const createTag = async () => {
      tagError.textContent = '';
      const name = newTag.value.trim();
      if (!name) return;
      const known = tagBoxes.find(([tag]) => tag.name.toLowerCase() === name.toLowerCase());
      if (known) { known[1].checked = true; newTag.value = ''; return; }
      try { addTagChoice(await ctx.backend.createTag({ name }), true); newTag.value = ''; }
      catch (e) { tagError.textContent = UI.errorText(e); }
    };
    newTag.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); createTag(); } });
    const tagField = el('fieldset', { class: 'dialog-fieldset card-tags-field' }, el('legend', { text: t('Tags') }), tagList,
      el('div', { class: 'tag-new' }, newTag, el('button', { type: 'button', class: 'small', text: t('Anlegen'), on: { click: createTag } })), tagError);
    // Schätzung (wenn das Board sie hat) und Beginn, Abschluss
    const estimate = board.estimates ? el('input', { type: 'text', name: 'estimate', value: c.estimate != null ? R.formatDuration(c.estimate) : '', placeholder: t('zum Beispiel 1d 4h'), autocomplete: 'off' }) : null;
    const dateTime = iso => (iso ? new Intl.DateTimeFormat(global.NoNotesI18n.locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '');
    const flow = el('dl', { class: 'card-flow' },
      el('dt', { text: t('Begonnen') }), el('dd', { 'data-flow': 'started', text: c.startedAt ? dateTime(c.startedAt) : t('noch in der Ideensammlung') }),
      c.finishedAt ? el('dt', { text: t('Abgeschlossen') }) : null, c.finishedAt ? el('dd', { 'data-flow': 'finished', text: dateTime(c.finishedAt) }) : null);
    // Kommentare und Arbeit: erst wenn die Karte aus der Ideensammlung gezogen wurde
    const commentList = el('ol', { class: 'comment-list' });
    const timeSum = el('p', { class: 'time-sum', hidden: !(board.timeTracking || board.estimates) });
    const drawSum = () => {
      const est = c.estimate != null ? R.formatDuration(c.estimate) : null;
      timeSum.textContent = est ? t('Erfasst {erfasst} von {schaetzung}', { erfasst: R.formatDuration(c.spent || 0), schaetzung: est }) : t('Erfasst {erfasst}', { erfasst: R.formatDuration(c.spent || 0) });
      timeSum.dataset.over = String(c.estimate != null && (c.spent || 0) > c.estimate);
    };
    const commentText = el('textarea', { name: 'comment', rows: 3, placeholder: board.timeTracking ? t('Kommentar … (eine Zeile «/protocol 1h 30m Testlauf» erfasst Arbeit)') : t('Kommentar …') });
    const spent = el('input', { type: 'text', name: 'spent', placeholder: t('zum Beispiel 1h 30m'), autocomplete: 'off', 'aria-label': t('Zeit') });
    const spentOn = el('input', { type: 'date', name: 'spentOn', value: R.isoDate(), max: R.isoDate(), 'aria-label': t('Datum') });
    const workRow = el('div', { class: 'work-row', hidden: true }, UI.field(t('Zeit'), spent), UI.field(t('Datum'), spentOn));
    const commentError = el('p', { class: 'comment-error', role: 'alert' });
    let working = false;
    const workBtn = board.timeTracking ? el('button', { type: 'button', class: 'small', name: 'workToggle', text: t('Arbeit protokollieren'), on: { click: () => {
      working = !working;
      workRow.hidden = !working;
      workBtn.setAttribute('aria-pressed', String(working));
      postBtn.textContent = working ? t('Arbeit speichern') : t('Kommentieren');
      if (working) spent.focus();
    } } }) : null;
    async function drawComments() {
      const list = await ctx.backend.listComments(c.id);
      commentList.replaceChildren(...(list.length ? list.map(x => el('li', { class: 'comment', 'data-comment': x.id },
        el('div', { class: 'comment-head' }, el('strong', { text: x.author || t('Ohne Namen') }), el('span', { text: dateTime(x.at) }),
          el('button', { type: 'button', class: 'ghost small comment-delete', title: t('Kommentar löschen'), 'aria-label': t('Kommentar löschen'), text: '×', on: { click: () => removeComment(x) } })),
        x.body ? el('p', { class: 'comment-body', text: x.body }) : null,
        x.time.length ? el('ul', { class: 'comment-time' }, x.time.map(e => el('li', { 'data-minutes': e.minutes },
          el('span', { class: 'time-chip', text: (e.minutes < 0 ? '−' : '') + R.formatDuration(Math.abs(e.minutes)) }),
          el('span', { text: global.FollowUpExport.formatDate(e.spentOn) }), e.note ? el('span', { text: e.note }) : null))) : null))
        : [el('li', { class: 'hint', text: t('Noch keine Kommentare.') })]));
      drawSum();
    }
    async function removeComment(x) {
      if (!(await UI.confirm(x.time.length ? t('Diesen Kommentar löschen? Die mit ihm erfasste Arbeit fällt weg.') : t('Diesen Kommentar löschen?'), t('Löschen'), { danger: true, title: t('Kommentar löschen') }))) return;
      try { const r = await ctx.backend.deleteComment(x.id); c.spent = r.spent; await drawComments(); }
      catch (e) { commentError.textContent = UI.errorText(e); }
    }
    const postBtn = el('button', { type: 'button', class: 'primary small', name: 'postComment', text: t('Kommentieren'), on: { click: async () => {
      commentError.textContent = '';
      try {
        const r = await ctx.backend.addComment(c.id, commentText.value, working ? { spent: spent.value, spentOn: spentOn.value || null } : {});
        c.spent = r.spent;
        // eine Zeile /estimate hat die Schätzung gesetzt: das Feld zeigt sie; sonst bleibt, was im Feld steht
        if (r.estimate !== c.estimate && estimate) estimate.value = r.estimate != null ? R.formatDuration(r.estimate) : '';
        c.estimate = r.estimate;
        commentText.value = '';
        spent.value = '';
        if (working) workBtn.click();
        await drawComments();
      } catch (e) { commentError.textContent = UI.errorText(e); }
    } } });
    commentText.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); postBtn.click(); } });
    const commentsBox = el('section', { class: 'card-comments', 'aria-label': t('Kommentare') },
      el('h3', { text: t('Kommentare') }), timeSum,
      c.startedAt ? [commentList, commentText, workRow, el('div', { class: 'comment-actions' }, workBtn, postBtn, el('span', { class: 'hint', text: t('Ctrl+Enter') })), commentError]
        : el('p', { class: 'hint', text: t('Kommentare gibt es, sobald die Karte aus der Ideensammlung gezogen ist.') }));
    if (c.startedAt) drawComments().catch(e => { commentError.textContent = UI.errorText(e); });
    else drawSum();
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
    /** Teilen aus dem Dialog: zuerst speichern, dann die Teile wählen; danach schliesst sich der Dialog. */
    async function splitFromDialog(n) {
      const saved = await saveCard();
      if (!saved) return undefined;
      const done = await splitCard(ctx, Object.assign({}, c, saved), n);
      return done ? { split: done.cards.map(x => x.id) } : undefined;
    }
    /** Speichert die Karte, wie sie im Dialog steht (auch vor dem Teilen). Ergibt die Karte oder undefined (Vertrag nicht bestätigt). */
    async function saveCard() {
      // erst den Text sichern: der Vertrag der Zielspalte prüft die Karte, wie sie jetzt ist
      if (due.value === '' && due.validity && due.validity.badInput) throw R.fail('INVALID_DATE');
      const patch = { title: title.value, description: ed.get(), dueDate: due.value || null, people: chosenPeople(), tags: chosenTags(), priority: priority.value, blocked: blockedNow(), color: color.value() };
      if (estimate) patch.estimate = estimate.value.trim() || null;
      const saved = await ctx.backend.updateCard(c.id, patch);
      Object.assign(c, { title: saved.title, description: saved.description, dueDate: saved.dueDate, people: saved.people, tags: saved.tags, priority: saved.priority, blocked: saved.blocked, color: saved.color, estimate: saved.estimate });
      const target = Number(columnSelect.value);
      const lane = swimlane ? (swimlane.value === '' ? null : Number(swimlane.value)) : c.swimlaneId;
      if (target !== c.columnId || lane !== c.swimlaneId) {
        // Spalte oder Bahn wechseln: über das Verschieben, damit die Verträge gelten und ihre Punkte bestätigt werden können
        const moved = await moveCard(ctx, c.id, target, lane !== c.swimlaneId ? { swimlaneId: lane } : {});
        if (!moved) return undefined; // Vertrag nicht bestätigt: der Dialog bleibt offen
        Object.assign(c, { columnId: moved.columnId, swimlaneId: moved.swimlaneId });
      }
      return saved;
    }
    // Schlüssel der Karte und ein Link auf sie (die Ausprägung baut ihn: ctx.cardLink; eingebettet etwa die Seite des Gastgebers)
    const linkState = el('span', { class: 'hint card-link-state', 'aria-live': 'polite' });
    const link = c.key && ctx.cardLink ? ctx.cardLink(c) : null;
    const keyRow = c.key ? el('p', { class: 'card-key-row' },
      el('span', { class: 'card-key-label', text: t('Schlüssel') }), el('code', { class: 'card-key-value', text: c.key }),
      link ? el('button', { type: 'button', class: 'small', name: 'copyLink', text: t('Link kopieren'), on: { click: async () => {
        try { await global.navigator.clipboard.writeText(link); linkState.textContent = t('Link kopiert.'); }
        catch (e) { linkState.textContent = t('Kopieren geht hier nicht. Der Link: {link}', { link }); }
      } } }) : null, linkState) : null;
    const dialogDone = UI.dialog({
      title: c.key ? t('Karte {schluessel}', { schluessel: c.key }) : t('Karte'),
      wide: true,
      className: 'card-dialog',
      isDirty: () => !!ed && (ed.get() !== c.description || title.value !== c.title || (due.value || null) !== c.dueDate || !same(chosenPeople(), c.people) || !same(chosenTags(), c.tags || [])
        || priority.value !== c.priority || blockedNow() !== c.blocked || color.value() !== c.color
        || (!!estimate && estimate.value.trim() !== (c.estimate != null ? R.formatDuration(c.estimate) : ''))
        || (!!swimlane && (swimlane.value === '' ? null : Number(swimlane.value)) !== c.swimlaneId)),
      onClose: () => { if (ed) ed.destroy(); },
      body: [
        keyRow,
        el('div', { class: 'card-fields' }, UI.field(t('Titel'), title), UI.field(t('Spalte'), columnSelect)),
        cardGrid(
          [peopleField, tagField,
            el('fieldset', { class: 'dialog-fieldset blocked-field' }, el('legend', { text: t('Blockiert') }),
              el('div', { class: 'blocked-row' }, el('label', { class: 'person-choice' }, blocked, el('span', { text: t('Diese Karte ist blockiert') })), reason)),
            el('div', { class: 'color-field' }, color.node, colorHint)],
          [UI.field(t('Priorität'), priority), UI.field(t('Termin'), due), estimate ? UI.field(t('Schätzung'), estimate) : null, swimlane ? UI.field(t('Bahn'), swimlane) : null, flow]),
        el('div', { class: 'dialog-field' }, el('span', { text: t('Beschreibung') }), host, progress),
        commentsBox,
        historyBox,
      ],
      extra: [{
        label: t('Teilen'), run: () => splitFromDialog(2),
      }, {
        label: t('Aufteilen…'), run: () => splitFromDialog(null),
      }, {
        label: t('Löschen…'), danger: true,
        run: async () => {
          if (!(await UI.confirm(t('Die Karte «{karte}» löschen?', { karte: c.title }), t('Löschen'), { danger: true, title: t('Karte löschen') }))) return undefined;
          await ctx.backend.deleteCard(c.id);
          return { deleted: c.id };
        },
      }],
      onSubmit: saveCard,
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
    if (options && options.describe) ed.focus();
    else if (!c.description.trim()) title.focus();
    return dialogDone;
  }

  /** Die Felder des Kartendialogs in Zeilen: je Zeile links ein Feld, rechts eines, beide unten bündig – so stehen etwa der Grund
   *  für «Blockiert» und die Schätzung auf einer Linie. left und right: Felder (null fällt weg); fehlt rechts eines, bleibt die
   *  Stelle leer. */
  function cardGrid(left, right) {
    const l = left.filter(Boolean);
    const r = right.filter(Boolean);
    const cells = [];
    for (let i = 0; i < Math.max(l.length, r.length); i++) {
      cells.push(l[i] || el('div', { class: 'card-grid-gap', 'aria-hidden': 'true' }));
      cells.push(r[i] || el('div', { class: 'card-grid-gap', 'aria-hidden': 'true' }));
    }
    return el('div', { class: 'card-grid' }, cells);
  }

  /** Teilen einer Karte: n = 2 («Teilen») oder null («Aufteilen…»: die Zahl wird gefragt). Die Titel lassen sich anpassen; die
   *  Vorschau zeigt, wie sich eine Schätzung verteilt. Ergibt { cards } oder null. */
  async function splitCard(ctx, c, n) {
    const count = el('input', { type: 'number', name: 'parts', min: 2, max: 20, step: 1, value: String(n || 3), inputmode: 'numeric' });
    const list = el('ol', { class: 'split-titles' });
    const share = el('p', { class: 'hint split-share' });
    const base = c.title.replace(/\s*\(\d+\/\d+\)$/, '');
    let inputs = [];
    const draw = () => {
      const k = Math.max(2, Math.min(20, Number(count.value) || 2));
      const old = inputs.map(x => x.value);
      inputs = Array.from({ length: k }, (_, i) => el('input', { type: 'text', name: 'part', maxlength: R.TITLE_MAX, value: old[i] != null && old[i] !== `${base} (${i + 1}/${old.length})` ? old[i] : `${base} (${i + 1}/${k})`, 'aria-label': t('Titel von Teil {n}', { n: i + 1 }) }));
      list.replaceChildren(...inputs.map(x => el('li', null, x)));
      if (c.estimate != null) {
        const each = Math.floor(c.estimate / k);
        share.textContent = t('Die Schätzung {schaetzung} wird verteilt: {erste} für die erste Karte, {andere} für jede weitere. Erfasste Arbeit und Kommentare bleiben bei der ersten.', { schaetzung: R.formatDuration(c.estimate), erste: R.formatDuration(c.estimate - each * (k - 1)), andere: R.formatDuration(each) });
      } else share.textContent = t('Jede Karte bekommt Beschreibung, Termin, Priorität, Personen und Tags. Erfasste Arbeit und Kommentare bleiben bei der ersten.');
    };
    count.addEventListener('input', draw);
    draw();
    return UI.dialog({
      title: n ? t('Karte teilen') : t('Karte aufteilen'),
      lead: t('Aus «{karte}» werden mehrere Karten in derselben Spalte.', { karte: c.title }),
      submitLabel: n ? t('Teilen') : t('Aufteilen'),
      className: 'split-dialog',
      body: [n ? null : UI.field(t('In wie viele Karten?'), count), list, share],
      onSubmit: () => ctx.backend.splitCard(c.id, inputs.map(x => x.value)),
    });
  }

  /** Eine Datei aus der Zeit vor v0.10.0 ohne Spalte «Backlog»: welche Spalte ist die Ideensammlung? Ergibt true, wenn gewählt. */
  async function askBacklog(ctx, board) {
    const open = board.columns.filter(col => !col.isDone);
    if (!open.length) return false;
    const choice = el('select', { name: 'backlog' }, open.map((col, i) => el('option', { value: col.id, text: col.name, selected: i === 0 })));
    return UI.dialog({
      title: t('Welche Spalte ist die Ideensammlung?'),
      lead: t('Seit dieser Version hält FollowUp fest, wann eine Karte begonnen und wann sie abgeschlossen wurde. Begonnen ist sie, sobald sie aus der Ideensammlung (dem Backlog) kommt. Welche Spalte ist das auf diesem Board? Ändern lässt es sich später in den Einstellungen des Boards.'),
      submitLabel: t('Festlegen'),
      cancelLabel: t('Später'),
      className: 'backlog-dialog',
      body: [UI.field(t('Ideensammlung (Backlog)'), choice)],
      onSubmit: async () => { await ctx.backend.setBacklogColumn(Number(choice.value)); return true; },
    });
  }

  // ---------- Verlauf ----------

  const dueText = iso => (iso ? global.FollowUpExport.formatDate(iso) : t('kein Termin'));
  const laneText = name => name || t('Ohne Bahn');

  /** Der Satz zu einer Zeile des Verlaufs, in der Sprache der Oberfläche. */
  const HISTORY_TEXT = {
    'card.create': d => (d.splitFrom ? t('angelegt in «{spalte}», geteilt aus «{karte}»', { spalte: d.column, karte: d.splitFrom }) : t('angelegt in «{spalte}»', { spalte: d.column })),
    'card.move': d => t('verschoben von «{von}» nach «{nach}»', { von: d.from, nach: d.to }),
    'card.swimlane': d => t('Bahn gewechselt von «{von}» nach «{nach}»', { von: laneText(d.from), nach: laneText(d.to) }),
    'card.title': d => t('umbenannt von «{von}» in «{nach}»', { von: d.from, nach: d.to }),
    'card.description': d => (d.checklist && d.checklist.total ? t('Beschreibung geändert (Checkliste {erledigt} von {alle})', { erledigt: d.checklist.done, alle: d.checklist.total }) : t('Beschreibung geändert')),
    'card.due': d => t('Termin geändert von {von} auf {nach}', { von: dueText(d.from), nach: dueText(d.to) }),
    'card.people': d => [d.added && d.added.length ? t('zugeteilt: {namen}', { namen: d.added.join(', ') }) : '', d.removed && d.removed.length ? t('nicht mehr zugeteilt: {namen}', { namen: d.removed.join(', ') }) : ''].filter(Boolean).join('; '),
    'card.tags': d => [d.added && d.added.length ? t('Tag dazu: {namen}', { namen: d.added.join(', ') }) : '', d.removed && d.removed.length ? t('Tag weg: {namen}', { namen: d.removed.join(', ') }) : ''].filter(Boolean).join('; '),
    'tag.create': d => t('Tag «{tag}» angelegt', { tag: d.name }),
    'tag.rename': d => t('Tag «{von}» umbenannt in «{nach}»', { von: d.from, nach: d.to }),
    'tag.delete': d => t('Tag «{tag}» gelöscht', { tag: d.name }),
    'card.comment': () => t('kommentiert'),
    'card.comment.delete': d => (d.minutes ? t('Kommentar gelöscht (mit {zeit} Arbeit)', { zeit: R.formatDuration(d.minutes) }) : t('Kommentar gelöscht')),
    'card.time': d => (d.minutes < 0 ? t('Arbeit abgezogen: {zeit}', { zeit: R.formatDuration(-d.minutes) }) : t('Arbeit erfasst: {zeit}', { zeit: R.formatDuration(d.minutes) })) + (d.note ? ' – ' + d.note : ''),
    'card.estimate': d => t('Schätzung geändert von {von} auf {nach}', { von: d.from != null ? R.formatDuration(d.from) : t('keine'), nach: d.to != null ? R.formatDuration(d.to) : t('keine') }),
    'card.split': d => tn('geteilt in {n} Karte', 'geteilt in {n} Karten', (d.parts || []).length),
    'board.backlog': d => t('Ideensammlung ist jetzt «{spalte}»', { spalte: d.name }),
    'board.prefix': d => t('Kürzel der Karten: «{alt}» → «{neu}»', { alt: d.from, neu: d.to }),
    'board.import': d => t('Aus CSV importiert: {neu} neu, {geaendert} geändert', { neu: d.created, geaendert: d.updated }),
    'card.delete': d => t('gelöscht aus «{spalte}»', { spalte: d.column }),
    'column.create': d => t('Spalte «{spalte}» angelegt', { spalte: d.name }),
    'column.rename': d => t('Spalte «{von}» umbenannt in «{nach}»', { von: d.from, nach: d.to }),
    'column.wip': d => t('WIP-Limite von «{spalte}» geändert von {von} auf {nach}', { spalte: d.name, von: d.from == null ? t('keine') : d.from, nach: d.to == null ? t('keine') : d.to }),
    'column.split': d => t('Spalte «{spalte}» unterteilt in {namen}', { spalte: d.name, namen: (d.subs || []).join(', ') }),
    'column.unsplit': d => t('Unterteilung von «{spalte}» aufgehoben', { spalte: d.name }),
    'column.delete': d => (d.moved ? t('Spalte «{spalte}» gelöscht, {n} Karten nach «{nach}» verschoben', { spalte: d.name, n: d.moved, nach: d.to }) : t('Spalte «{spalte}» gelöscht', { spalte: d.name })),
    'column.contract': d => t('Vertrag von «{spalte}» geändert', { spalte: d.name }),
    'column.contract.remove': d => t('Vertrag von «{spalte}» entfernt', { spalte: d.name }),
    'column.exit': d => t('«{spalte}» ist ein Ausstieg', { spalte: d.name }),
    'column.exit.remove': d => t('«{spalte}» ist kein Ausstieg mehr', { spalte: d.name }),
    'structure.apply': d => t('Struktur von «{quelle}» übernommen ({n} Spalten)', { quelle: d.from || '?', n: d.columns }),
    'card.priority': d => t('Priorität geändert von «{von}» auf «{nach}»', { von: priorityName(d.from), nach: priorityName(d.to) }),
    'card.blocked': d => (d.reason ? t('blockiert: {grund}', { grund: d.reason }) : t('blockiert')),
    'card.unblocked': () => t('nicht mehr blockiert'),
    'column.sort': d => t('«{spalte}» nach Priorität geordnet', { spalte: d.name }),
    'swimlane.wip': d => t('WIP-Limite der Bahn «{bahn}» geändert von {von} auf {nach}', { bahn: d.name, von: d.from == null ? t('keine') : d.from, nach: d.to == null ? t('keine') : d.to }),
    'swimlanes.off': () => t('Bahnen ausgeschaltet'),
    'swimlanes.on': () => t('Bahnen eingeschaltet'),
    'swimlane.contract': d => t('Regeln der Bahn «{bahn}» geändert', { bahn: d.name }),
    'swimlane.contract.remove': d => t('Regeln der Bahn «{bahn}» entfernt', { bahn: d.name }),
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
        return el('li', { 'data-id': item.id }, input, spec.mark ? spec.mark(item) : null,
          spec.move ? el('button', { type: 'button', class: 'small ghost', title: t('Nach oben'), 'aria-label': t('Nach oben'), disabled: i === 0, text: '↑', on: { click: () => run(() => spec.move(item.id, i - 1)) } }) : null,
          spec.move ? el('button', { type: 'button', class: 'small ghost', title: t('Nach unten'), 'aria-label': t('Nach unten'), disabled: i === items.length - 1, text: '↓', on: { click: () => run(() => spec.move(item.id, i + 1)) } }) : null,
          spec.edit ? el('button', { type: 'button', class: 'small', text: spec.editLabel, on: { click: () => run(() => spec.edit(item)) } }) : null,
          el('button', { type: 'button', class: 'small danger', text: t('Löschen'), on: { click: () => run(() => spec.remove(item)) } }));
      }) : [el('li', { class: 'hint', text: spec.empty })]));
    };
    const add = () => run(async () => { await spec.create(name.value); name.value = ''; name.focus(); });
    name.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } });
    await draw();
    const head = spec.head ? await spec.head(run) : null;
    return UI.dialog({
      title: spec.title, lead: spec.lead, cancelLabel: t('Schliessen'), onSubmit: null,
      body: [head, list, el('div', { class: 'manage-add' }, name, el('button', { type: 'button', text: spec.addLabel, on: { click: add } })), error],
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

  /** Tags des Boards: Stichworte mit Farbe, beliebig viele je Karte. */
  async function tags(ctx) {
    return manageList({
      title: t('Tags'),
      lead: t('Tags sind Stichworte für Karten, zum Beispiel «Bug», «Kunde» oder «Idee». Eine Karte kann mehrere tragen; die Leiste über dem Board filtert danach.'),
      addLabel: t('Tag anlegen'), placeholder: t('Name des Tags'), empty: t('Noch keine Tags.'),
      list: async () => (await ctx.backend.getBoard()).tags,
      create: n => ctx.backend.createTag({ name: n }),
      rename: (id, n) => ctx.backend.updateTag(id, { name: n }),
      move: (id, index) => ctx.backend.moveTag(id, index),
      editLabel: t('Farbe…'),
      edit: async item => {
        const color = swatches('tagColor', 'card', item.color, t('Farbe'));
        await UI.dialog({ title: t('Tag «{tag}»', { tag: item.name }), className: 'tag-dialog', body: [color.node], onSubmit: () => ctx.backend.updateTag(item.id, { color: color.value() }) });
      },
      remove: async item => { if (await UI.confirm(tn('Den Tag «{name}» löschen? {n} Karte verliert ihn.', 'Den Tag «{name}» löschen? {n} Karten verlieren ihn.', item.count, { name: item.name }), t('Löschen'), { danger: true, title: t('Tag löschen') })) await ctx.backend.deleteTag(item.id); },
      mark: item => el('span', { class: 'card-tag', 'data-card-color': item.color || null, text: tn('{n} Karte', '{n} Karten', item.count) }),
    });
  }

  /** Bahnen des Boards: Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. */
  async function swimlanes(ctx) {
    return manageList({
      title: t('Bahnen'),
      lead: t('Bahnen teilen das Board in Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. Karten ohne Bahn stehen zuunterst. Eine Bahn kann eigene Limiten und Regeln haben (Expedite, Fixed Date).'),
      head: async run => {
        const on = el('input', { type: 'checkbox', name: 'swimlanesOn', checked: (await ctx.backend.getBoard()).swimlanesOn !== false });
        on.addEventListener('change', () => run(() => ctx.backend.setBoardSettings({ swimlanesOn: on.checked })));
        return UI.option(on, t('Bahnen verwenden'), t('Ausgeschaltet zeigt das Board eine einzige Zeile. Zuteilung, Regeln und Limiten der Bahnen bleiben gespeichert, gelten aber nicht, bis du die Bahnen wieder einschaltest.'));
      },
      addLabel: t('Bahn anlegen'), placeholder: t('Name der Bahn'), empty: t('Noch keine Bahnen: das Board hat eine einzige Zeile.'),
      list: async () => (await ctx.backend.getBoard()).swimlanes,
      create: n => ctx.backend.createSwimlane({ name: n }),
      rename: (id, n) => ctx.backend.updateSwimlane(id, { name: n }),
      move: (id, index) => ctx.backend.moveSwimlane(id, index),
      editLabel: t('Farbe, Limiten, Regeln…'),
      edit: async item => { const board = await ctx.backend.getBoard(); await swimlane(ctx, board.swimlanes.find(x => x.id === item.id), board); },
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

  /** Karten aus einer CSV ins offene Board: Beispiel herunterladen, Datei wählen, Vorschau (was entsteht, was sich ändert, welche
   *  Zeilen nicht gehen), dann importieren. Ergibt den Bericht von importCards oder null. */
  async function importCsv(ctx, board) {
    const X = global.FollowUpExport;
    let parsed = null;
    let chosen = '';
    const preview = el('div', { class: 'import-preview', 'aria-live': 'polite' },
      el('p', { class: 'hint', text: t('Noch keine Datei gewählt.') }));
    const lineText = err => (err.line ? t('Zeile {n}: {grund}', { n: err.line, grund: UI.errorText(err) }) : UI.errorText(err));
    const names = list => list.join(', ');
    async function draw() {
      const lines = [];
      const report = parsed.rows.length ? await ctx.backend.previewImport(parsed.rows) : { created: 0, updated: 0, unchanged: 0, columns: [], people: [], tags: [], swimlanes: [], errors: [] };
      const errors = parsed.errors.concat(report.errors).sort((a, b) => (a.line || 0) - (b.line || 0));
      lines.push(el('p', { class: 'import-file', text: t('Datei: {datei}', { datei: chosen }) }));
      const facts = [
        tn('{n} neue Karte', '{n} neue Karten', report.created),
        tn('{n} Karte wird geändert', '{n} Karten werden geändert', report.updated),
      ];
      if (report.unchanged) facts.push(tn('{n} Karte bleibt gleich', '{n} Karten bleiben gleich', report.unchanged));
      lines.push(el('p', { class: 'import-summary', text: facts.join(' · ') }));
      const made = [];
      if (report.columns.length) made.push(el('li', { text: t('Neue Spalten: {namen}', { namen: names(report.columns) }) }));
      if (report.people.length) made.push(el('li', { text: t('Neue Personen: {namen}', { namen: names(report.people) }) }));
      if (report.tags.length) made.push(el('li', { text: t('Neue Tags: {namen}', { namen: names(report.tags) }) }));
      if (report.swimlanes.length) made.push(el('li', { text: t('Neue Bahnen: {namen}', { namen: names(report.swimlanes) }) }));
      if (parsed.ignored.length) made.push(el('li', { text: t('Nicht verwendete Spalten der Datei: {namen}', { namen: names(parsed.ignored) }) }));
      if (made.length) lines.push(el('ul', { class: 'import-made' }, made));
      if (errors.length) {
        lines.push(el('p', { class: 'import-errors-head', text: tn('{n} Zeile wird nicht übernommen:', '{n} Zeilen werden nicht übernommen:', errors.length) }));
        lines.push(el('ul', { class: 'import-errors' }, errors.slice(0, 50).map(e => el('li', { text: lineText(e) })),
          errors.length > 50 ? el('li', { text: '…' }) : null));
      }
      preview.replaceChildren(...lines);
      return report;
    }
    const value = await UI.dialog({
      title: t('Karten aus CSV importieren'),
      lead: t('Eine Zeile je Karte, mit Überschriften wie im CSV-Export. Zeilen mit einer ID aus diesem Board ändern die Karte (auch die Spalte), alle anderen werden neue Karten. Fehlende Spalten, Personen, Tags und Bahnen werden angelegt. Vor dem Import siehst du, was geschieht.'),
      submitLabel: t('Importieren'),
      wide: true,
      className: 'import-dialog',
      body: [preview],
      extra: [
        { label: t('Datei wählen…'), run: async () => {
          const file = await ctx.shell.readTextFile('.csv,.txt');
          if (!file) return undefined;
          chosen = file.fileName;
          parsed = X.fromCsv(file.text, board);
          await draw();
          return undefined;
        } },
        { label: t('Beispiel-CSV herunterladen'), run: () => { ctx.shell.downloadText(t('FollowUp-Beispiel.csv'), X.sampleCsv(board), 'text/csv;charset=utf-8'); return undefined; } },
      ],
      onSubmit: async () => {
        if (!parsed) throw new Error(t('Bitte zuerst eine CSV-Datei wählen.'));
        if (!parsed.rows.length) throw new Error(t('In der Datei ist keine Zeile, die sich übernehmen lässt.'));
        const report = await ctx.backend.importCards(parsed.rows);
        // Zeilen, die schon beim Lesen nicht gingen, zählen mit
        return Object.assign(report, { errors: parsed.errors.concat(report.errors) });
      },
    });
    return value;
  }

  // ---------- Board ----------

  async function settings(ctx, board) {
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: board.name, autocomplete: 'off', placeholder: t('Unbenanntes Board') });
    const warn = el('input', { type: 'radio', name: 'wipMode', value: 'warn', checked: board.wipMode !== 'block' });
    const block = el('input', { type: 'radio', name: 'wipMode', value: 'block', checked: board.wipMode === 'block' });
    const author = el('input', { type: 'text', name: 'author', maxlength: R.NAME_MAX, value: ctx.shell.author(), autocomplete: 'name' });
    const meNow = ctx.shell.me ? ctx.shell.me() : null;
    const self = board.people.length ? el('select', { name: 'me', on: { change: () => { const p = board.people.find(x => String(x.id) === self.value); if (p) author.value = p.name; } } },
      [el('option', { value: '', text: t('– niemand gewählt –') })].concat(board.people.map(p => el('option', { value: String(p.id), text: p.name, selected: p.id === meNow })))) : null;
    const accent = swatches('accent', 'accent', board.accent, t('Hauptfarbe des Boards'));
    accent.node.querySelector('.swatch-none').hidden = true; // ein Board hat immer eine Hauptfarbe
    const COLOR_MODES = { manual: () => t('von Hand (je Karte)'), swimlane: () => t('nach Bahn'), priority: () => t('nach Priorität'), person: () => t('nach Person'), tag: () => t('nach Tag') };
    const cardColors = el('select', { name: 'cardColors' }, R.CARD_COLOR_MODES.map(m => el('option', { value: m, text: COLOR_MODES[m](), selected: board.cardColors === m })));
    const count = (inputName, value, max) => el('input', { type: 'number', name: inputName, min: 1, max, step: 1, inputmode: 'numeric', value: value != null ? String(value) : '' });
    const backlog = el('select', { name: 'backlog' }, board.columns.filter(col => !col.isDone).map(col => el('option', { value: col.id, text: col.name, selected: col.id === board.backlogColumn })));
    const timeTracking = el('input', { type: 'checkbox', name: 'timeTracking', checked: !!board.timeTracking });
    const estimates = el('input', { type: 'checkbox', name: 'estimates', checked: !!board.estimates });
    const prefix = el('input', { type: 'text', name: 'cardPrefix', maxlength: 6, value: board.cardPrefix || '', autocomplete: 'off', spellcheck: 'false', class: 'prefix-input' });
    const personWip = count('personWip', board.personWip, 99);
    const agingDays = count('agingDays', board.agingDays, 365);
    return UI.dialog({
      title: t('Board-Einstellungen'),
      wide: true,
      body: [
        el('div', { class: 'card-fields' }, UI.field(t('Name des Boards'), name),
          UI.field(t('Kürzel der Karten'), prefix, t('Vor der Nummer jeder Karte, etwa «{schluessel}». Links finden die Karte auch nach einer Änderung.', { schluessel: `${board.cardPrefix || 'FU'}-12` }))),
        self ? el('div', { class: 'card-fields' },
          UI.field(t('Das bin ich'), self, t('Wer du in diesem Board bist. Erinnerungen kommen dann nur für deine Karten und Karten ohne Person. Gilt für diesen Browser.')),
          UI.field(t('Dein Name'), author, t('Steht im Verlauf neben deinen Änderungen. Gilt für diesen Browser, nicht für das Board.')))
          : UI.field(t('Dein Name'), author, t('Steht im Verlauf neben deinen Änderungen. Gilt für diesen Browser, nicht für das Board.')),
        el('div', { class: 'card-fields' }, accent.node, UI.field(t('Karten einfärben'), cardColors, t('Die Farbe einer Karte: von Hand gewählt oder aus Bahn, Priorität oder Person abgeleitet.'))),
        el('div', { class: 'limit-row' },
          UI.field(t('Limite je Person'), personWip, t('Höchstens so viele Karten je Person gleichzeitig in Arbeit. Leer: keine.')),
          UI.field(t('Karte liegt lange'), agingDays, t('Ab so vielen Tagen in derselben Spalte wird eine Karte in Arbeit markiert. Leer: aus.'))),
        board.columns.length ? UI.field(t('Ideensammlung (Backlog)'), backlog, t('Was hier und links davon liegt, ist noch nicht begonnen. Kommt eine Karte heraus, gilt sie als begonnen; in einer Erledigt-Spalte als abgeschlossen.')) : null,
        el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Arbeit und Zeit') }),
          UI.option(timeTracking, t('Arbeit protokollieren'), t('Kommentare können Arbeit mit Zeit erfassen: die Schaltfläche «Arbeit protokollieren» oder eine Zeile «/protocol 1h 30m Testlauf».')),
          UI.option(estimates, t('Zeitschätzungen'), t('Jede Karte kann eine Schätzung tragen, zum Beispiel 1d 4h (ein Tag hat 8 Stunden, eine Woche 5 Tage).'))),
        el('fieldset', { class: 'dialog-fieldset' },
          el('legend', { text: t('WIP-Limiten') }),
          UI.option(warn, t('Hinweisen'), t('Eine überfüllte Spalte wird rot. Karten lassen sich trotzdem hineinlegen.')),
          UI.option(block, t('Durchsetzen'), t('In eine volle Spalte kommt keine weitere Karte.'))),
      ],
      onSubmit: async () => {
        ctx.shell.setAuthor(author.value);
        if (self && ctx.shell.setMe) ctx.shell.setMe(self.value || null);
        await ctx.backend.setBoardName(name.value);
        await ctx.backend.setWipMode(block.checked ? 'block' : 'warn');
        if (board.columns.length && Number(backlog.value) !== board.backlogColumn) await ctx.backend.setBacklogColumn(Number(backlog.value));
        await ctx.backend.setBoardSettings({ accent: accent.value() || board.accent, cardColors: cardColors.value, personWip: personWip.value.trim() === '' ? null : personWip.value.trim(), agingDays: agingDays.value.trim() === '' ? null : agingDays.value.trim(), timeTracking: timeTracking.checked, estimates: estimates.checked, cardPrefix: prefix.value });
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
      lead: t('Das neue Board kommt zu den bestehenden dazu; das offene bleibt und ist über den Namen oben wieder zu erreichen. Es liegt zuerst nur in diesem Browser.'),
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
    opened: () => t('gespeicherter Stand beim Öffnen'),
    periodic: () => t('gespeicherter Stand, alle 30 Minuten'),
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

  global.FollowUpDialogs = { simpleStructure, structureChips, laneList, contractLines, column, split, unsplit, contract, swimlane, moveCard, deleteColumn, card, history, people, tags, swimlanes, splitCard, askBacklog, exportBoard, importCsv, settings, priorityName, PRIORITY_MARKS, ruleLabel, swatches, accentName, newBoard, pickTemplate, review, applyStructure, backups };
})(window);
