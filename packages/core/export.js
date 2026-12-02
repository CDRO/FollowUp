/* FollowUp – Export eines Boards als Text, ohne Datenbank und ohne Oberfläche: Markdown (lesbar, mit Beschreibungen) und CSV
   (eine Zeile je Karte, für Tabellenprogramme). Beide nehmen das Board aus getBoard(); cards(board) ist die flache Liste
   dahinter (auch für den Druck). Die Beschriftungen folgen der Sprache der Oberfläche. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const R = global.FollowUpRules;

  /** Ein Datum 'JJJJ-MM-TT' in der Schreibweise der Sprache. */
  function formatDate(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(I18n.locale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  }

  /** Alle Karten des Boards von links nach rechts, je Spalte von oben nach unten:
   *  [{ card, column, sub, lane (Bezeichnung «Spalte › Unterstatus»), isDone, swimlane (Name oder ''), people: [Name…], tags: [Name…] }]. */
  function cards(board) {
    const names = new Map(board.people.map(p => [p.id, p.name]));
    const tagNames = new Map((board.tags || []).map(x => [x.id, x.name]));
    const lanes = new Map(board.swimlanesOn === false ? [] : board.swimlanes.map(s => [s.id, s.name])); // ausgeschaltete Bahnen stehen nicht im Export
    const out = [];
    for (const col of board.columns) {
      for (const lane of (col.subs.length ? col.subs : [col])) {
        for (const card of lane.cards) {
          out.push({ card, column: col.name, sub: lane === col ? '' : lane.name, lane: lane === col ? col.name : R.leafLabel(col.name, lane.name), isDone: col.isDone,
            swimlane: card.swimlaneId == null ? '' : lanes.get(card.swimlaneId) || '', people: card.people.map(id => names.get(id)).filter(Boolean), tags: (card.tags || []).map(id => tagNames.get(id)).filter(Boolean) });
        }
      }
    }
    return out;
  }

  /** Name einer Priorität in der Sprache der Oberfläche. */
  function priorityName(id) {
    const t = I18n.t;
    return ({ critical: t('Kritisch'), high: t('Hoch'), normal: t('Normal'), low: t('Niedrig') })[id] || id;
  }

  /** Die Angaben einer Karte in einer Zeile: Priorität, Blockiert, Termin, Personen, Bahn, Checkliste (nur was es gibt). */
  function metaLine(entry) {
    const t = I18n.t;
    const parts = [];
    if (entry.card.priority && entry.card.priority !== R.PRIORITY_DEFAULT) parts.push(t('Priorität: {prioritaet}', { prioritaet: priorityName(entry.card.priority) }));
    if (entry.card.blocked != null) parts.push(entry.card.blocked ? t('Blockiert: {grund}', { grund: entry.card.blocked }) : t('Blockiert'));
    if (entry.card.dueDate) parts.push(t('Termin {datum}', { datum: formatDate(entry.card.dueDate) }));
    if (entry.people.length) parts.push(t('Personen: {namen}', { namen: entry.people.join(', ') }));
    if (entry.tags.length) parts.push(t('Tags: {namen}', { namen: entry.tags.join(', ') }));
    if (entry.swimlane) parts.push(t('Bahn: {bahn}', { bahn: entry.swimlane }));
    if (entry.card.estimate != null || entry.card.spent) parts.push(entry.card.estimate != null ? t('Erfasst {erfasst} von {schaetzung}', { erfasst: R.formatDuration(entry.card.spent || 0), schaetzung: R.formatDuration(entry.card.estimate) }) : t('Erfasst {erfasst}', { erfasst: R.formatDuration(entry.card.spent || 0) }));
    if (entry.card.checklist.total) parts.push(t('Checkliste: {erledigt} von {alle} erledigt', { erledigt: entry.card.checklist.done, alle: entry.card.checklist.total }));
    return parts.join(' · ');
  }

  /** Das Board als Markdown: je Spalte ein Abschnitt, je Unterstatus ein Unterabschnitt, je Karte Titel, Angaben, Beschreibung. */
  function toMarkdown(board) {
    const t = I18n.t;
    const all = cards(board);
    const out = [`# ${board.name || t('Unbenanntes Board')}`, ''];
    const limit = c => (c.wipLimit == null ? '' : ' ' + t('(höchstens {n})', { n: c.wipLimit }));
    const writeLane = (lane, label, level) => {
      const mine = all.filter(e => e.lane === label);
      if (!mine.length) { out.push(`_${t('Keine Karten.')}_`, ''); return; }
      for (const e of mine) {
        out.push(`${'#'.repeat(level)} ${e.card.title}`, '');
        const meta = metaLine(e);
        if (meta) out.push(`_${meta}_`, '');
        if (e.card.description.trim()) out.push(e.card.description.trim(), '');
      }
      void lane;
    };
    for (const col of board.columns) {
      out.push(`## ${col.name}${limit(col)}`, '');
      if (col.subs.length) {
        for (const sub of col.subs) {
          out.push(`### ${sub.name}${limit(sub)}`, '');
          writeLane(sub, R.leafLabel(col.name, sub.name), 4);
        }
      } else writeLane(col, col.name, 3);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  }

  function csvField(value) {
    const s = String(value == null ? '' : value);
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** Das Board als CSV: eine Zeile je Karte, Strichpunkt als Trennzeichen (so öffnet es Excel in der Schweiz und in Deutschland
   *  direkt), Datumsangaben als JJJJ-MM-TT, davor die Marke für UTF-8. */
  function toCsv(board) {
    const t = I18n.t;
    const head = [t('Karte'), t('Spalte'), t('Unterstatus'), t('Bahn'), t('Priorität'), t('Blockiert'), t('Termin'), t('Personen'), t('Tags'), t('Checkliste erledigt'), t('Checkliste Punkte'),
      t('Beschreibung'), t('Angelegt'), t('Geändert'), t('Begonnen'), t('Abgeschlossen'), t('Schätzung (Minuten)'), t('Erfasst (Minuten)')];
    const rows = cards(board).map(e => [e.card.title, e.column, e.sub, e.swimlane, priorityName(e.card.priority), e.card.blocked == null ? '' : (e.card.blocked || t('Ja')), e.card.dueDate || '', e.people.join(', '), e.tags.join(', '),
      e.card.checklist.total ? e.card.checklist.done : '', e.card.checklist.total || '', e.card.description, e.card.createdAt, e.card.updatedAt, e.card.startedAt || '', e.card.finishedAt || '', e.card.estimate != null ? e.card.estimate : '', e.card.spent || '']);
    return '﻿' + [head].concat(rows).map(r => r.map(csvField).join(';')).join('\r\n') + '\r\n';
  }

  /** Dateiname aus dem Namen des Boards. */
  function fileName(board, extension) {
    const name = (board.name || 'Board').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Board';
    return `${name}.${extension}`;
  }

  global.FollowUpExport = { cards, metaLine, priorityName, formatDate, toMarkdown, toCsv, fileName };
})(typeof window !== 'undefined' ? window : globalThis);
