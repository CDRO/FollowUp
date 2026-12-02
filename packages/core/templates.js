/* FollowUp – Hilfen zum Bau des eigenen Kanbans, ohne Datenbank und ohne Oberfläche:
   - mitgelieferte Strukturen (list): von der Todo-Liste bis zum Board mit Puffern, Limiten und Verträgen;
   - der Board-Check (review): Hinweise zu einem Board, wie es ist (fehlende Limiten, überfüllte Spalten, kein Abschluss …).
   Die Texte sind deutsch (Schlüssel) und werden beim Aufruf übersetzt. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const N_ = I18n.N_;
  const R = global.FollowUpRules;

  const col = (name, more) => Object.assign({ name, wipLimit: null, isDone: false, contract: null, subs: [] }, more || {});
  const sub = (name, more) => Object.assign({ name, wipLimit: null, contract: null }, more || {});

  /** Jede Struktur: id, name, description (wofür sie taugt), build(t) → Spalten in der Sprache der Oberfläche. */
  const TEMPLATES = [
    {
      id: 'todo', name: N_('Todo-Liste'),
      description: N_('Zwei Spalten: was offen ist und was erledigt ist. Der einfachste Anfang.'),
      build: t => [col(t('Offen')), col(t('Erledigt'), { isDone: true })],
    },
    {
      id: 'simple', name: N_('Einfaches Kanban'),
      description: N_('Drei Spalten mit einer Limite für das, was gleichzeitig in Arbeit ist.'),
      build: t => [col(t('Zu erledigen')), col(t('In Arbeit'), { wipLimit: 3 }), col(t('Erledigt'), { isDone: true })],
    },
    {
      id: 'personal', name: N_('Persönliche Planung'),
      description: N_('Vom Vorrat über die Woche zum Tag: wenig für heute, damit es fertig wird.'),
      build: t => [col(t('Irgendwann')), col(t('Diese Woche'), { wipLimit: 7 }), col(t('Heute'), { wipLimit: 3 }), col(t('Erledigt'), { isDone: true })],
    },
    {
      id: 'flow', name: N_('Kanban mit Puffer und Verträgen'),
      description: N_('Für ein Team: ein begrenzter Vorrat «Bereit», Arbeit mit Übergabe an die Abnahme, Verträge für Eintritt und Abschluss.'),
      build: t => [
        col(t('Backlog')),
        col(t('Bereit'), { wipLimit: 5, contract: { rules: ['description'], confirm: [t('Klein genug für wenige Tage')] } }),
        col(t('Umsetzung'), { wipLimit: 4, subs: [sub(t('In Arbeit')), sub(t('Bereit zur Abnahme'), { contract: { rules: ['checklist_done'], confirm: [] } })] }),
        col(t('Abnahme'), { wipLimit: 2 }),
        col(t('Erledigt'), { isDone: true, contract: { rules: [], confirm: [t('Abgenommen')] } }),
      ],
    },
    {
      id: 'software', name: N_('Software-Entwicklung'),
      description: N_('Analyse, Entwicklung und Test, je mit einem Puffer «Bereit» für die nächste Stufe, mit Definition of Ready und Definition of Done.'),
      build: t => [
        col(t('Backlog')),
        col(t('Analyse'), { wipLimit: 3, subs: [sub(t('In Arbeit'), { contract: { rules: ['description'], confirm: [] } }), sub(t('Bereit'), { contract: { rules: ['checklist'], confirm: [t('Akzeptanzkriterien sind beschrieben')] } })] }),
        col(t('Entwicklung'), { wipLimit: 4, subs: [sub(t('In Arbeit')), sub(t('Bereit'), { contract: { rules: [], confirm: [t('Code ist reviewt'), t('Automatische Tests sind grün')] } })] }),
        col(t('Test'), { wipLimit: 3 }),
        col(t('Ausgeliefert'), { isDone: true, contract: { rules: ['checklist_done'], confirm: [t('Abgenommen')] } }),
      ],
    },
  ];

  /** Die mitgelieferten Strukturen: [{ id, name, description, structure }] in der Sprache der Oberfläche. */
  function list() {
    return TEMPLATES.map(x => ({
      id: x.id, name: I18n.t(x.name), description: I18n.t(x.description), // i18n-dynamic
      structure: R.cleanStructure({ name: I18n.t(x.name), wipMode: 'warn', columns: x.build(I18n.t) }), // i18n-dynamic
    }));
  }

  function get(id) { return list().find(x => x.id === id) || null; }

  // ---------- Board-Check ----------

  const LONG_COLUMN = 12; // ab so vielen Karten ohne Limite lohnt sich eine
  const MANY_COLUMNS = 8;

  /** Hinweise zu einem Board (aus getBoard): [{ level: 'warn' | 'tip' | 'ok', code, text }]. Reine Funktion. */
  function review(board) {
    const t = I18n.t;
    const out = [];
    const add = (level, code, text) => out.push({ level, code, text });
    const columns = board.columns;
    const lanes = columns.flatMap(c => (c.subs.length ? c.subs.map(s => Object.assign({}, s, { label: R.leafLabel(c.name, s.name) })) : [Object.assign({}, c, { label: c.name })]));
    if (!columns.length) {
      add('tip', 'EMPTY', t('Das Board hat noch keine Spalten. Beginne mit einer mitgelieferten Struktur und passe sie an.'));
      return out;
    }
    for (const c of [...columns.filter(x => x.subs.length), ...lanes]) {
      if (c.wipState === 'over') add('warn', 'OVER', t('«{spalte}» ist über der WIP-Limite ({n} von {limite}). Erst abschliessen, dann Neues beginnen.', { spalte: c.label || c.name, n: c.count, limite: c.wipLimit }));
    }
    const last = columns[columns.length - 1];
    const done = columns.filter(c => c.isDone);
    if (!done.length) add('tip', 'NO_DONE', t('Keine Spalte ist als «Erledigt-Spalte» markiert. Markiere die letzte Spalte, damit klar ist, wo die Arbeit endet.'));
    else if (!last.isDone) add('tip', 'DONE_NOT_LAST', t('Die Erledigt-Spalte «{spalte}» steht nicht am Schluss. Ein Board liest sich von links (offen) nach rechts (erledigt).', { spalte: done[0].name }));
    const middle = columns.filter((c, i) => i > 0 && !c.isDone);
    const unlimited = middle.filter(c => c.wipLimit == null && !(c.subs.length && c.subs.every(s => s.wipLimit != null)));
    if (middle.length && unlimited.length === middle.length) {
      add('tip', 'NO_WIP', t('Keine Spalte zwischen Vorrat und Abschluss hat eine WIP-Limite. Eine Limite für die Arbeit, die gleichzeitig läuft, ist der Kern von Kanban.'));
    } else {
      for (const c of unlimited) if (c.count >= LONG_COLUMN) add('tip', 'LONG', t('«{spalte}» hat {n} Karten und keine Limite. Eine Limite hält die Spalte überschaubar.', { spalte: c.name, n: c.count }));
    }
    if (columns.length === 2 && columns[0].count >= LONG_COLUMN) add('tip', 'ADD_DOING', t('Die Liste wird lang. Eine Spalte «In Arbeit» mit einer Limite zeigt, woran gerade gearbeitet wird.'));
    if (columns.length > MANY_COLUMNS) add('tip', 'MANY', t('Das Board hat {n} Spalten. Prüfe, ob sich Schritte zusammenlegen oder als Unterstatus einer Spalte führen lassen.', { n: columns.length }));
    if (columns.length >= 4 && !columns.some(c => c.subs.length)) add('tip', 'SPLIT', t('Wartet Arbeit zwischen zwei Schritten? Unterteile eine Spalte in «In Arbeit» und «Bereit», damit man sieht, was auf den nächsten Schritt wartet.'));
    if (columns.length >= 3 && !lanes.some(l => l.contract)) add('tip', 'NO_CONTRACT', t('Keine Spalte hat einen Vertrag. Ein Vertrag hält fest, was eine Karte erfüllen muss, um in eine Spalte zu kommen (Definition of Ready, Definition of Done).'));
    const names = columns.map(c => c.name.toLowerCase());
    const twice = columns.find((c, i) => names.indexOf(c.name.toLowerCase()) !== i);
    if (twice) add('warn', 'DUPLICATE', t('Der Name «{spalte}» kommt mehrmals vor. Eindeutige Namen vermeiden Missverständnisse.', { spalte: twice.name }));
    if (!out.length) add('ok', 'FINE', t('Nichts aufgefallen: Limiten, Abschluss und Verträge sind gesetzt.'));
    return out;
  }

  global.FollowUpTemplates = { list, get, review };
})(typeof window !== 'undefined' ? window : globalThis);
