/* FollowUp – Export eines Boards als Text, ohne Datenbank und ohne Oberfläche: Markdown (lesbar, mit Beschreibungen) und CSV
   (eine Zeile je Karte, für Tabellenprogramme); dazu das Lesen einer CSV für den Import (fromCsv) und eine Beispiel-CSV. Beide nehmen das Board aus getBoard(); cards(board) ist die flache Liste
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
      t('Beschreibung'), t('Angelegt'), t('Geändert'), t('Begonnen'), t('Abgeschlossen'), t('Schätzung (Minuten)'), t('Erfasst (Minuten)'), 'ID'];
    const rows = cards(board).map(e => [e.card.title, e.column, e.sub, e.swimlane, priorityName(e.card.priority), e.card.blocked == null ? '' : (e.card.blocked || t('Ja')), e.card.dueDate || '', e.people.join(', '), e.tags.join(', '),
      e.card.checklist.total ? e.card.checklist.done : '', e.card.checklist.total || '', e.card.description, e.card.createdAt, e.card.updatedAt, e.card.startedAt || '', e.card.finishedAt || '', e.card.estimate != null ? e.card.estimate : '', e.card.spent || '', cardKey(board, e.card.id)]);
    return '﻿' + [head].concat(rows).map(r => r.map(csvField).join(';')).join('\r\n') + '\r\n';
  }

  /** Die Kennung einer Karte in der CSV: der Anfang der Kennung des Boards und die Nummer der Karte («3f2a9c1b-12»). Nur eine
   *  Zeile mit der Kennung dieses Boards ändert beim Import eine bestehende Karte. */
  const boardPrefix = board => String(board.id || '').replace(/[^0-9a-z]/gi, '').slice(0, 8).toLowerCase();
  const cardKey = (board, id) => `${boardPrefix(board)}-${id}`;

  /** Eine CSV-Datei in Zeilen und Felder: Anführungszeichen, Zeilenumbrüche in Feldern, Strichpunkt, Komma oder Tab (aus der
   *  ersten Zeile erkannt), die Marke für UTF-8. Ergibt [{ line (Zeile in der Datei, ab 1), fields: [Text…] }]. */
  function parseCsv(text) {
    const src = String(text == null ? '' : text).replace(/^﻿/, '');
    const firstLine = src.split(/\r?\n/, 1)[0] || '';
    const outside = firstLine.replace(/"[^"]*"/g, '');
    const counts = [';', ',', '\t'].map(d => [d, outside.split(d).length - 1]).sort((a, b) => b[1] - a[1]);
    const sep = counts[0][1] > 0 ? counts[0][0] : ';';
    const out = [];
    let fields = [];
    let field = '';
    let quoted = false;
    let line = 1;
    let start = 1;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (quoted) {
        if (ch === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
        else { if (ch === '\n') line++; field += ch; }
      } else if (ch === '"' && field === '') quoted = true;
      else if (ch === sep) { fields.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        fields.push(field); out.push({ line: start, fields }); fields = []; field = ''; line++; start = line;
      } else field += ch;
    }
    if (field !== '' || fields.length) { fields.push(field); out.push({ line: start, fields }); }
    return out.filter(r => r.fields.some(f => f.trim() !== ''));
  }

  // Welche Überschrift welches Feld meint: deutsch, in der Sprache der Oberfläche und ein paar gängige Namen
  const HEADERS = {
    title: ['Karte', 'Titel', 'Title', 'Card'], column: ['Spalte', 'Column', 'Status'], sub: ['Unterstatus', 'Sub-status'], swimlane: ['Bahn', 'Swimlane'],
    priority: ['Priorität', 'Priority'], blocked: ['Blockiert', 'Blocked'], dueDate: ['Termin', 'Due date', 'Fällig'], people: ['Personen', 'People', 'Person'],
    tags: ['Tags', 'Tag'], description: ['Beschreibung', 'Description'], estimate: ['Schätzung (Minuten)', 'Schätzung', 'Estimate (minutes)', 'Estimate'], id: ['ID'],
  };
  const norm = v => String(v == null ? '' : v).trim().toLocaleLowerCase();
  function headerField(name) {
    const want = norm(name);
    for (const [field, labels] of Object.entries(HEADERS)) {
      if (labels.some(l => norm(l) === want || norm(I18n.t(l)) === want)) return field;
    }
    return null;
  }

  /** Eine Priorität aus der Tabelle: Name (deutsch oder in der Sprache der Oberfläche) oder Kennung; leer = Normal. */
  function readPriority(value) {
    const v = norm(value);
    if (!v) return R.PRIORITY_DEFAULT;
    const hit = R.PRIORITIES.find(id => v === id || v === norm(priorityName(id)) || v === norm({ critical: 'Kritisch', high: 'Hoch', normal: 'Normal', low: 'Niedrig' }[id]));
    if (!hit) throw R.fail('INVALID_PRIORITY');
    return hit;
  }
  /** Ein Termin: JJJJ-MM-TT oder TT.MM.JJJJ; leer = keiner. */
  function readDate(value) {
    const v = String(value || '').trim();
    if (!v) return null;
    const ch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v);
    return R.cleanDate(ch ? `${ch[3]}-${ch[2].padStart(2, '0')}-${ch[1].padStart(2, '0')}` : v);
  }
  const YES = ['ja', 'yes', 'x', 'true', '1', 'oui', 'sì'];
  const readList = value => String(value || '').split(/[,;]/).map(x => x.trim()).filter(Boolean);

  /** Eine CSV für den Import ins Board board (aus getBoard): Überschriften in der ersten Zeile, Feldnamen wie im Export.
   *  Ergibt { rows (für importCards), fields (erkannte Felder), ignored (unbekannte Überschriften), errors: [{ line, code, params }] }.
   *  Eine Spalte, die in der Datei fehlt, bleibt bei bestehenden Karten unverändert. Eine ID gilt nur, wenn sie von diesem Board
   *  stammt und die Karte noch besteht; sonst wird die Zeile eine neue Karte. */
  function fromCsv(text, board) {
    const table = parseCsv(text);
    const result = { rows: [], fields: [], ignored: [], errors: [] };
    if (!table.length) { result.errors.push({ line: null, code: 'CSV_EMPTY', params: null }); return result; }
    const head = table[0].fields.map(headerField);
    table[0].fields.forEach((name, i) => { if (!head[i] && name.trim()) result.ignored.push(name.trim()); });
    result.fields = [...new Set(head.filter(Boolean))];
    if (!head.includes('title')) { result.errors.push({ line: table[0].line, code: 'CSV_NO_TITLE', params: { spalte: I18n.t('Karte') } }); return result; }
    const prefix = boardPrefix(board);
    const known = new Set(cards(board).map(e => e.card.id));
    for (const rec of table.slice(1)) {
      const get = field => { const i = head.indexOf(field); return i < 0 ? undefined : (rec.fields[i] == null ? '' : rec.fields[i]); };
      try {
        const row = { line: rec.line, id: null };
        const id = norm(get('id'));
        const m = /^([0-9a-z]+)-(\d+)$/.exec(id);
        if (m && prefix && m[1] === prefix && known.has(Number(m[2]))) row.id = Number(m[2]);
        const title = get('title').trim();
        if (title) row.title = title; else if (row.id == null) throw R.fail('TITLE_REQUIRED');
        for (const f of ['column', 'sub']) { const v = get(f); if (v !== undefined && v.trim()) row[f] = v.trim(); }
        if (get('swimlane') !== undefined) row.swimlane = get('swimlane').trim();
        if (get('priority') !== undefined) row.priority = readPriority(get('priority'));
        if (get('blocked') !== undefined) { const v = get('blocked').trim(); row.blocked = !v ? null : (YES.includes(norm(v)) || norm(v) === norm(I18n.t('Ja')) ? '' : v); }
        if (get('dueDate') !== undefined) row.dueDate = readDate(get('dueDate'));
        if (get('people') !== undefined) row.people = readList(get('people'));
        if (get('tags') !== undefined) row.tags = readList(get('tags'));
        if (get('description') !== undefined) row.description = get('description').replace(/\r\n/g, '\n');
        if (get('estimate') !== undefined) {
          const v = get('estimate').trim();
          row.estimate = !v ? null : (/^\d+$/.test(v) ? R.parseDuration(Number(v)) : R.parseDuration(v));
        }
        result.rows.push(row);
      } catch (e) {
        if (!e || !e.code) throw e;
        result.errors.push({ line: rec.line, code: e.code, params: e.params || null });
      }
    }
    return result;
  }

  /** Eine Beispiel-CSV zum Ausfüllen: die Felder, die der Import kennt, und drei Karten; Spalten aus diesem Board, wo es sie gibt. */
  function sampleCsv(board) {
    const t = I18n.t;
    const tops = (board && board.columns || []).filter(c => !c.isDone);
    const first = (board && board.columns || []).find(c => c.isBacklog) || tops[0];
    const second = tops.find(c => c !== first);
    const col1 = first ? first.name : t('Backlog');
    const col2 = second ? second.name : t('In Arbeit');
    const head = [t('Karte'), t('Spalte'), t('Unterstatus'), t('Bahn'), t('Priorität'), t('Blockiert'), t('Termin'), t('Personen'), t('Tags'), t('Beschreibung'), t('Schätzung (Minuten)'), 'ID'];
    const rows = [
      [t('Anforderungen sammeln'), col1, '', '', priorityName('high'), '', '2027-01-15', 'Anna Keller', t('Planung'), t('Mit dem Team klären:') + '\n- [ ] ' + t('Ziele') + '\n- [ ] ' + t('Termine'), '240', ''],
      [t('Angebot prüfen'), col2, '', '', priorityName('normal'), t('Wartet auf Rückmeldung'), '', 'Beat Meier, Anna Keller', t('Einkauf'), '', '90', ''],
      [t('Idee ohne Details'), '', '', '', '', '', '', '', '', '', '', ''],
    ];
    return '﻿' + [head].concat(rows).map(r => r.map(csvField).join(';')).join('\r\n') + '\r\n';
  }

  /** Dateiname aus dem Namen des Boards. */
  function fileName(board, extension) {
    const name = (board.name || 'Board').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Board';
    return `${name}.${extension}`;
  }

  global.FollowUpExport = { cards, metaLine, priorityName, formatDate, toMarkdown, toCsv, fileName, parseCsv, fromCsv, sampleCsv, cardKey };
})(typeof window !== 'undefined' ? window : globalThis);
