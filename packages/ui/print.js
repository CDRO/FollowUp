/* FollowUp – Drucken: baut aus dem Board ein Dokument für das Papier (in #printRoot) und ruft den Druckdialog des Browsers.
   Auf dem Bildschirm ist das Dokument verborgen; beim Drucken zeigt die Seite nur es (board.css, @media print).
   Gedruckt wird, was der Filter zeigt: je Spalte ein Abschnitt, je Karte Titel und Angaben, wahlweise mit Beschreibung.
   Die Beschreibung zeichnet nur NoNotesMarkdown (Paket nonotes-editor). */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const { t, tn } = I18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const X = global.FollowUpExport;
  const el = UI.el;

  /** Zeichnet Markdown in ein Element: die Ausgabe von NoNotesMarkdown ist sicheres Markup (kein Skript, geprüfte Adressen). */
  function markdownNode(text) {
    const node = el('div', { class: 'md print-description' });
    node.insertAdjacentHTML('afterbegin', global.NoNotesMarkdown.render(text, { interactiveTasks: false }));
    return node;
  }

  /** Baut das Dokument. options: { descriptions: Beschreibungen mitdrucken, filter, today }. Ergibt die Zahl der Karten. */
  function build(root, board, options) {
    const o = options || {};
    const today = o.today || R.isoDate();
    const names = Object.fromEntries(board.people.map(p => [p.id, p.name]));
    const all = X.cards(board).filter(e => R.matchCard(e.card, o.filter, { today, isDone: e.isDone, names }));
    const filtered = R.filterActive(o.filter);
    const stamp = new Intl.DateTimeFormat(I18n.locale(), { dateStyle: 'long' }).format(new Date());
    const cardNode = e => {
      const state = R.dueState(e.card.dueDate, today, e.isDone);
      const meta = X.metaLine(e) + (state === 'overdue' ? ' · ' + t('überfällig') : '');
      return el('li', { class: 'print-card', 'data-due': state },
        el('span', { class: 'print-title', text: e.card.title }),
        meta ? el('span', { class: 'print-meta', text: meta }) : null,
        o.descriptions && e.card.description.trim() ? markdownNode(e.card.description) : null);
    };
    const lane = (label, limit, level, mine) => el('section', { class: 'print-lane' },
      el(level, { text: limit == null ? label : t('{name} (höchstens {n})', { name: label, n: limit }) }),
      mine.length ? el('ul', { class: 'print-cards' }, mine.map(cardNode)) : el('p', { class: 'print-empty', text: t('Keine Karten.') }));
    root.replaceChildren(
      el('header', { class: 'print-head' },
        el('h1', { text: board.name || t('Unbenanntes Board') }),
        el('p', { text: filtered ? t('Stand {datum} · gefiltert: {n} von {alle} Karten', { datum: stamp, n: all.length, alle: X.cards(board).length })
          : `${t('Stand {datum}', { datum: stamp })} · ${tn('{n} Karte', '{n} Karten', all.length)}` })),
      ...board.columns.map(col => el('section', { class: 'print-column' },
        col.subs.length
          ? [el('h2', { text: col.wipLimit == null ? col.name : t('{name} (höchstens {n})', { name: col.name, n: col.wipLimit }) }),
            col.subs.map(sub => lane(sub.name, sub.wipLimit, 'h3', all.filter(e => e.lane === R.leafLabel(col.name, sub.name))))]
          : lane(col.name, col.wipLimit, 'h2', all.filter(e => e.lane === col.name)))));
    return all.length;
  }

  /** Fragt, ob die Beschreibungen mit sollen, baut das Dokument und druckt. */
  async function print(board, options) {
    const o = options || {};
    const descriptions = el('input', { type: 'checkbox', name: 'descriptions' });
    const filtered = R.filterActive(o.filter);
    const go = await UI.dialog({
      title: t('Board drucken'),
      lead: filtered ? t('Gedruckt werden die Karten, die der Filter zeigt, nach Spalten geordnet.') : t('Gedruckt werden alle Karten, nach Spalten geordnet.'),
      submitLabel: t('Drucken…'),
      body: [UI.option(descriptions, t('Mit Beschreibungen'), t('Unter jeder Karte steht ihr Text mit der Checkliste. Ohne: eine Zeile je Karte.'))],
      onSubmit: () => ({ descriptions: descriptions.checked }),
    });
    if (!go) return false;
    build(document.getElementById('printRoot'), board, Object.assign({}, o, go));
    global.print();
    return true;
  }

  global.FollowUpPrint = { build, print };
})(window);
