/* FollowUp – Datenschicht: Schema und alle SQL-Abfragen (SQLite über sql.js). Die einzige Datei mit SQL.
   Jede Backend-Methode ist hier eine Funktion fn(db, …args); packages/store-local/backend-local.js macht daraus das
   asynchrone Backend. Eine Datei ist genau ein Board. Muster: vendor/nonotes/packages/data/db.js. */
(function (global) {
  'use strict';

  const R = global.FollowUpRules;
  const fail = R.fail;

  const SCHEMA = 4; // 4 (v0.4.0): Termin und Bahn je Karte, Personen, Bahnen (Swimlanes), Verlauf; 2 (v0.2.0): columns.parent_id – eine Spalte mit zwei Unterstatus; 3 (v0.3.0): columns.contract – Vertrag zum Übergang
  const APP = 'followup';

  const DDL = [
    `CREATE TABLE meta (
       key   TEXT PRIMARY KEY,
       value TEXT
     )`,
    `CREATE TABLE columns (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       parent_id  INTEGER REFERENCES columns(id),
       name       TEXT    NOT NULL,
       position   INTEGER NOT NULL,
       wip_limit  INTEGER,
       is_done    INTEGER NOT NULL DEFAULT 0,
       contract   TEXT,
       created_at TEXT    NOT NULL
     )`,
    `CREATE TABLE cards (
       id          INTEGER PRIMARY KEY AUTOINCREMENT,
       column_id   INTEGER NOT NULL REFERENCES columns(id),
       position    INTEGER NOT NULL,
       title       TEXT    NOT NULL,
       description TEXT    NOT NULL DEFAULT '',
       due_date    TEXT,
       swimlane_id INTEGER REFERENCES swimlanes(id),
       created_at  TEXT    NOT NULL,
       updated_at  TEXT    NOT NULL
     )`,
    'CREATE INDEX cards_column ON cards(column_id, position)',
  ];

  // Schema 4: auch für die Anhebung älterer Dateien (IF NOT EXISTS)
  const DDL_4 = [
    `CREATE TABLE IF NOT EXISTS swimlanes (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       name       TEXT    NOT NULL,
       position   INTEGER NOT NULL,
       created_at TEXT    NOT NULL
     )`,
    `CREATE TABLE IF NOT EXISTS people (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       name       TEXT    NOT NULL,
       position   INTEGER NOT NULL,
       created_at TEXT    NOT NULL
     )`,
    `CREATE TABLE IF NOT EXISTS card_people (
       card_id   INTEGER NOT NULL REFERENCES cards(id),
       person_id INTEGER NOT NULL REFERENCES people(id),
       PRIMARY KEY (card_id, person_id)
     )`,
    `CREATE TABLE IF NOT EXISTS history (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       at         TEXT    NOT NULL,
       author     TEXT    NOT NULL DEFAULT '',
       action     TEXT    NOT NULL,
       card_id    INTEGER,
       card_title TEXT,
       data       TEXT
     )`,
    'CREATE INDEX IF NOT EXISTS history_card ON history(card_id, id)',
  ];
  const HISTORY_MAX = 5000; // ältere Zeilen des Verlaufs fallen weg

  let clock = () => new Date().toISOString();
  let authorOf = () => '';
  /** now: eine feste Uhr (Tests); author: wer ändert, für den Verlauf (die Hülle nennt «Dein Name» dieses Browsers). */
  function configure(options) {
    const o = options || {};
    if (typeof o.now === 'function') clock = o.now;
    if (typeof o.author === 'function') authorOf = o.author;
  }

  // ---------- Wer ruft: ein Mensch über die Oberfläche oder ein Agent über den Werkzeugkatalog ----------
  // Für einen Agenten gelten die Regeln des Boards hart: er kann Verträge weder bestätigen noch ändern noch umgehen, und er
  // ändert keine Limiten und keine Struktur. Das steht hier, in der Datenschicht, damit es für jeden Weg gilt (WebMCP in der
  // Seite, MCP-Programm auf dem Rechner) und kein Werkzeug es vergessen kann.

  let actor = null; // { agent: true, name } während eines Aufrufs eines Agenten, sonst null

  /** Führt fn als dieser Aufrufer aus (synchron, wie alle Funktionen hier). actor: { agent: true, name: wer im Verlauf steht }. */
  function withActor(who, fn) {
    const before = actor;
    actor = who || null;
    try { return fn(); } finally { actor = before; }
  }

  const isAgent = () => !!(actor && actor.agent);

  /** Was nur ein Mensch darf: die Regeln des Boards ändern. action nennt es für die Meldung. */
  function humansOnly(action) {
    if (isAgent()) throw fail('AGENT_NOT_ALLOWED', { aktion: action });
  }

  // ---------- kleine Helfer ----------

  function selectAll(db, sql, params) {
    const stmt = db.prepare(sql);
    try {
      if (params) stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally { stmt.free(); }
  }
  function selectOne(db, sql, params) { return selectAll(db, sql, params)[0] || null; }
  function scalar(db, sql, params) {
    const row = selectOne(db, sql, params);
    return row ? row[Object.keys(row)[0]] : null;
  }
  function lastId(db) { return scalar(db, 'SELECT last_insert_rowid() AS id'); }

  /** Alles oder nichts. */
  function transaction(db, fn) {
    db.run('BEGIN');
    try {
      const result = fn();
      db.run('COMMIT');
      return result;
    } catch (e) {
      try { db.run('ROLLBACK'); } catch (e2) { /* schon zurückgerollt */ }
      throw e;
    }
  }

  function getMeta(db, key) { return scalar(db, 'SELECT value FROM meta WHERE key = ?', [key]); }
  function setMeta(db, key, value) {
    db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value == null ? null : String(value)]);
  }

  function newId() {
    const c = global.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    return 'b-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  // ---------- Anlegen, Öffnen, Prüfen ----------

  /** Ein neues, leeres Board. */
  function create(SQL, options) {
    const o = options || {};
    const db = new SQL.Database();
    db.run('PRAGMA foreign_keys = ON');
    transaction(db, () => {
      for (const sql of DDL_4.slice(0, 1)) db.run(sql); // swimlanes vor cards (Fremdschlüssel)
      for (const sql of DDL) db.run(sql);
      for (const sql of DDL_4) db.run(sql);
      setMeta(db, 'app', APP);
      setMeta(db, 'schema', SCHEMA);
      setMeta(db, 'board_id', newId());
      setMeta(db, 'board_name', R.cleanName(o.name));
      setMeta(db, 'wip_mode', 'warn');
      setMeta(db, 'created_at', clock());
    });
    db.run(`PRAGMA user_version = ${SCHEMA}`);
    return db;
  }

  const MAGIC = 'SQLite format 3\u0000';
  function isSqlite(bytes) {
    if (!bytes || bytes.length < 100) return false;
    for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC.charCodeAt(i)) return false;
    return true;
  }

  /** Öffnet die Bytes einer Board-Datei. Fremde, beschädigte oder zu neue Dateien werden mit einer Fehlerkennung abgelehnt;
   *  es entsteht dann keine Datenbank (nichts wird überschrieben). */
  function open(SQL, bytes) {
    if (!isSqlite(bytes)) throw fail('NOT_SQLITE_FILE');
    let db;
    try { db = new SQL.Database(bytes); }
    catch (e) { throw fail('NOT_SQLITE_FILE'); }
    try {
      let tables;
      try { tables = selectAll(db, "SELECT name FROM sqlite_master WHERE type = 'table'").map(r => r.name); }
      catch (e) { throw fail('NOT_SQLITE_FILE'); }
      if (!['meta', 'columns', 'cards'].every(t => tables.includes(t)) || getMeta(db, 'app') !== APP) throw fail('NOT_FOLLOWUP_FILE');
      const version = Number(scalar(db, 'PRAGMA user_version')) || Number(getMeta(db, 'schema')) || 0;
      if (version > SCHEMA) throw fail('SCHEMA_TOO_NEW', { version, unterstuetzt: SCHEMA });
      upgrade(db, version);
      db.run('PRAGMA foreign_keys = ON');
      return db;
    } catch (e) {
      db.close();
      throw e;
    }
  }

  /** Hebt ein älteres Schema an; jede Version hat hier ihren Schritt. Geschrieben wird die Datei erst mit der nächsten Änderung. */
  function upgrade(db, from) {
    if (from === SCHEMA) return;
    transaction(db, () => {
      // 1 → 2: Unterstatus. Eine Spalte mit parent_id liegt unter einer anderen; Karten liegen nur in Spalten ohne Unterstatus.
      if (from < 2 && !selectAll(db, 'PRAGMA table_info(columns)').some(c => c.name === 'parent_id')) {
        db.run('ALTER TABLE columns ADD COLUMN parent_id INTEGER REFERENCES columns(id)');
      }
      // 2 → 3: Vertrag zum Übergang je Spalte (JSON: { rules, confirm })
      if (from < 3 && !selectAll(db, 'PRAGMA table_info(columns)').some(c => c.name === 'contract')) {
        db.run('ALTER TABLE columns ADD COLUMN contract TEXT');
      }
      // 3 → 4: Termin und Bahn je Karte, Personen, Bahnen, Verlauf
      if (from < 4) {
        for (const sql of DDL_4) db.run(sql);
        const cols = selectAll(db, 'PRAGMA table_info(cards)').map(c => c.name);
        if (!cols.includes('due_date')) db.run('ALTER TABLE cards ADD COLUMN due_date TEXT');
        if (!cols.includes('swimlane_id')) db.run('ALTER TABLE cards ADD COLUMN swimlane_id INTEGER REFERENCES swimlanes(id)');
      }
      setMeta(db, 'schema', SCHEMA);
    });
    db.run(`PRAGMA user_version = ${SCHEMA}`);
  }

  // ---------- Verlauf ----------

  /** Schreibt eine Zeile in den Verlauf: action (Kennung wie 'card.move'), die Karte (Zeile aus cards oder null), data (Angaben
   *  für den Text, JSON). Die Oberfläche macht daraus den Satz in ihrer Sprache. */
  function log(db, action, card, data) {
    db.run('INSERT INTO history (at, author, action, card_id, card_title, data) VALUES (?, ?, ?, ?, ?, ?)',
      [clock(), R.cleanName(actor && actor.name ? actor.name : authorOf()), action, card ? card.id : null, card ? card.title : null, data ? JSON.stringify(data) : null]);
    db.run('DELETE FROM history WHERE id <= (SELECT MAX(id) FROM history) - ?', [HISTORY_MAX]);
  }

  /** Der Verlauf, das Neueste zuerst: [{ id, at, author, action, cardId, cardTitle, data }]. options: cardId (nur diese Karte),
   *  limit (Vorgabe 200, höchstens 1000), before (nur Zeilen mit kleinerer id: zum Weiterblättern). */
  function listHistory(db, options) {
    const o = options || {};
    const limit = Math.max(1, Math.min(1000, Number.isInteger(Number(o.limit)) && Number(o.limit) > 0 ? Number(o.limit) : 200));
    const where = [];
    const params = [];
    if (o.cardId != null) { where.push('card_id = ?'); params.push(Number(o.cardId)); }
    if (o.before != null) { where.push('id < ?'); params.push(Number(o.before)); }
    return selectAll(db, `SELECT * FROM history ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, params.concat(limit))
      .map(r => {
        let data = null;
        try { data = r.data ? JSON.parse(r.data) : null; } catch (e) { data = null; }
        return { id: r.id, at: r.at, author: r.author || '', action: r.action, cardId: r.card_id, cardTitle: r.card_title, data };
      });
  }

  /** Die Bytes der Datei. sql.js öffnet die Datenbank dabei neu; die Fremdschlüssel-Prüfung muss danach wieder an. */
  function exportBytes(db) {
    const bytes = db.export();
    db.run('PRAGMA foreign_keys = ON');
    return bytes;
  }

  // ---------- Board ----------
  // Spalten stehen in einer Ebene (parent_id leer) nebeneinander. Eine unterteilte Spalte hat genau zwei Unterstatus: Spalten mit
  // ihrer id als parent_id. Karten liegen nur in «Blättern»: gewöhnlichen Spalten und Unterstatus.

  const COLS = 'id, parent_id, name, position, wip_limit, is_done, contract';

  /** Der Vertrag einer Zeile aus columns (JSON) oder null. */
  function contractOf(row) {
    if (!row.contract) return null;
    try { return R.cleanContract(JSON.parse(row.contract)); } catch (e) { return null; }
  }

  function wipMode(db) {
    const m = getMeta(db, 'wip_mode');
    return R.WIP_MODES.includes(m) ? m : 'warn';
  }

  function topRows(db) { return selectAll(db, `SELECT ${COLS} FROM columns WHERE parent_id IS NULL ORDER BY position, id`); }
  function subRows(db, parentId) { return selectAll(db, `SELECT ${COLS} FROM columns WHERE parent_id = ? ORDER BY position, id`, [parentId]); }

  /** Alle Spalten, in denen Karten liegen können, von links nach rechts, mit ihrer Bezeichnung (label). */
  function leafRows(db) {
    const out = [];
    for (const top of topRows(db)) {
      const subs = subRows(db, top.id);
      if (subs.length) for (const sub of subs) out.push(Object.assign(sub, { label: R.leafLabel(top.name, sub.name) }));
      else out.push(Object.assign(top, { label: top.name }));
    }
    return out;
  }

  function toCard(row, people) {
    return { id: row.id, columnId: row.column_id, position: row.position, title: row.title, description: row.description,
      checklist: R.checklist(row.description), dueDate: row.due_date || null, swimlaneId: row.swimlane_id == null ? null : row.swimlane_id,
      people: people || [], createdAt: row.created_at, updatedAt: row.updated_at };
  }

  /** Die Personen jeder Karte: Map Karte → [id…], in der Reihenfolge der Personen des Boards. */
  function peopleByCard(db, cardId) {
    const rows = selectAll(db, `SELECT cp.card_id, cp.person_id FROM card_people cp JOIN people p ON p.id = cp.person_id
      ${cardId == null ? '' : 'WHERE cp.card_id = ?'} ORDER BY p.position, p.id`, cardId == null ? undefined : [cardId]);
    const map = new Map();
    for (const r of rows) { if (!map.has(r.card_id)) map.set(r.card_id, []); map.get(r.card_id).push(r.person_id); }
    return map;
  }

  function publicCard(db, id) {
    const row = cardRow(db, id);
    return toCard(row, peopleByCard(db, row.id).get(row.id) || []);
  }

  function listPeople(db) {
    return selectAll(db, 'SELECT id, name, position FROM people ORDER BY position, id').map(r => ({ id: r.id, name: r.name, position: r.position, initials: R.initials(r.name) }));
  }

  function listSwimlanes(db) {
    return selectAll(db, 'SELECT id, name, position FROM swimlanes ORDER BY position, id').map(r => ({ id: r.id, name: r.name, position: r.position }));
  }

  function toColumn(row, cards, subs, parent) {
    const own = cards || [];
    const count = subs && subs.length ? subs.reduce((n, s) => n + s.count, 0) : own.length;
    const wipLimit = row.wip_limit == null ? null : row.wip_limit;
    return {
      id: row.id, parentId: row.parent_id == null ? null : row.parent_id, name: row.name, position: row.position,
      wipLimit, isDone: parent ? !!parent.is_done : !!row.is_done, count, wipState: R.wipState(count, wipLimit),
      contract: subs && subs.length ? null : contractOf(row), cards: own, subs: subs || [],
    };
  }

  function getBoard(db) {
    const assigned = peopleByCard(db);
    const cards = selectAll(db, 'SELECT * FROM cards ORDER BY column_id, position, id').map(r => toCard(r, assigned.get(r.id) || []));
    const of = id => cards.filter(c => c.columnId === id);
    const columns = topRows(db).map(row => {
      const subs = subRows(db, row.id).map(sub => toColumn(sub, of(sub.id), null, row));
      return toColumn(row, subs.length ? [] : of(row.id), subs, null);
    });
    return {
      id: getMeta(db, 'board_id'),
      name: getMeta(db, 'board_name') || '',
      schema: SCHEMA,
      wipMode: wipMode(db),
      structureFrom: getMeta(db, 'structure_from') || '',
      structureAt: getMeta(db, 'structure_at') || '',
      people: listPeople(db),
      swimlanes: listSwimlanes(db),
      columns,
    };
  }

  function setBoardName(db, name) {
    setMeta(db, 'board_name', R.cleanName(name));
    return getMeta(db, 'board_name');
  }

  function setWipMode(db, mode) {
    humansOnly('change how WIP limits are handled');
    if (!R.WIP_MODES.includes(mode)) throw fail('INVALID_WIP_MODE');
    setMeta(db, 'wip_mode', mode);
    return mode;
  }

  /** columns zählt die Spalten nebeneinander (ohne Unterstatus). */
  function counts(db) {
    return { columns: scalar(db, 'SELECT COUNT(*) AS n FROM columns WHERE parent_id IS NULL'), cards: scalar(db, 'SELECT COUNT(*) AS n FROM cards') };
  }

  // ---------- Spalten ----------

  function columnRow(db, id) {
    const row = selectOne(db, `SELECT ${COLS} FROM columns WHERE id = ?`, [Number(id)]);
    if (!row) throw fail('COLUMN_NOT_FOUND');
    return row;
  }

  /** Eine Spalte, in der Karten liegen können; eine unterteilte Spalte ist keine (COLUMN_IS_SPLIT). */
  function leafRow(db, id) {
    const row = columnRow(db, id);
    if (subRows(db, row.id).length) throw fail('COLUMN_IS_SPLIT', { spalte: row.name });
    return row;
  }

  function labelOf(db, row) {
    return row.parent_id == null ? row.name : R.leafLabel(columnRow(db, row.parent_id).name, row.name);
  }

  function publicColumn(db, id) {
    const row = columnRow(db, id);
    const parent = row.parent_id == null ? null : columnRow(db, row.parent_id);
    const subs = subRows(db, row.id).map(sub => toColumn(sub, new Array(cardCount(db, sub.id)), null, row));
    const col = toColumn(row, subs.length ? [] : new Array(cardCount(db, row.id)), subs, parent);
    delete col.cards;
    for (const s of col.subs) delete s.cards;
    return col;
  }

  function cardCount(db, columnId) { return scalar(db, 'SELECT COUNT(*) AS n FROM cards WHERE column_id = ?', [columnId]); }

  function renumberColumns(db, ids) {
    ids.forEach((id, i) => db.run('UPDATE columns SET position = ? WHERE id = ?', [i, id]));
  }

  function renumberCards(db, columnId, ids) {
    ids.forEach((id, i) => db.run('UPDATE cards SET column_id = ?, position = ? WHERE id = ?', [columnId, i, id]));
  }

  function cardIds(db, columnId) {
    return selectAll(db, 'SELECT id FROM cards WHERE column_id = ? ORDER BY position, id', [columnId]).map(r => r.id);
  }

  function insertColumn(db, parentId, name, position, wip, done, now, contract) {
    db.run('INSERT INTO columns (parent_id, name, position, wip_limit, is_done, contract, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [parentId, name, position, wip, done ? 1 : 0, contract ? JSON.stringify(contract) : null, now]);
    return lastId(db);
  }

  /** Eine neue Spalte ganz rechts (nie ein Unterstatus: die entstehen mit splitColumn). */
  function createColumn(db, data) {
    const d = data || {};
    const name = R.cleanName(d.name);
    if (!name) throw fail('NAME_REQUIRED');
    const wip = R.cleanWipLimit(d.wipLimit);
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM columns WHERE parent_id IS NULL');
    const id = insertColumn(db, null, name, position, wip, d.isDone, clock());
    log(db, 'column.create', null, { name });
    return publicColumn(db, id);
  }

  /** Ändert Name, Limite oder «erledigt». Bei einem Unterstatus gilt «erledigt» der Spalte; isDone wird dort nicht gesetzt. */
  function updateColumn(db, id, patch) {
    const row = columnRow(db, id);
    const p = patch || {};
    let name = row.name;
    if ('name' in p) {
      name = R.cleanName(p.name);
      if (!name) throw fail('NAME_REQUIRED');
    }
    const wip = 'wipLimit' in p ? R.cleanWipLimit(p.wipLimit) : row.wip_limit;
    if (wip !== row.wip_limit) humansOnly('change a WIP limit');
    const done = 'isDone' in p && row.parent_id == null ? (p.isDone ? 1 : 0) : row.is_done;
    db.run('UPDATE columns SET name = ?, wip_limit = ?, is_done = ? WHERE id = ?', [name, wip, done, row.id]);
    if (name !== row.name) log(db, 'column.rename', null, { from: labelOf(db, row), to: name });
    if (wip !== row.wip_limit) log(db, 'column.wip', null, { name: labelOf(db, columnRow(db, row.id)), from: row.wip_limit, to: wip });
    return publicColumn(db, row.id);
  }

  /** Stellt die Spalte an die Stelle index (0 = ganz links) unter ihresgleichen: Spalten unter Spalten, ein Unterstatus
   *  unter den Unterstatus seiner Spalte. */
  function moveColumn(db, id, index) {
    const row = columnRow(db, id);
    const siblings = row.parent_id == null ? topRows(db) : subRows(db, row.parent_id);
    const ids = siblings.map(r => r.id).filter(x => x !== row.id);
    const n = Number(index);
    const at = Math.max(0, Math.min(ids.length, index != null && Number.isInteger(n) ? n : ids.length));
    ids.splice(at, 0, row.id);
    transaction(db, () => renumberColumns(db, ids));
    return publicColumn(db, row.id);
  }

  /** Unterteilt eine Spalte in zwei Unterstatus: subs = [{ name, wipLimit }, { name, wipLimit }]. Die Karten der Spalte kommen
   *  in den ersten. Die Limite der Spalte gilt weiter, für beide zusammen. */
  function splitColumn(db, id, subs) {
    humansOnly('split a column');
    const row = columnRow(db, id);
    if (row.parent_id != null) throw fail('SUB_NOT_SPLITTABLE');
    if (subRows(db, row.id).length) throw fail('ALREADY_SPLIT', { spalte: row.name });
    const list = Array.isArray(subs) ? subs : [];
    if (list.length !== R.SUB_COUNT) throw fail('NAME_REQUIRED');
    const clean = list.map(x => {
      const name = R.cleanName(x && x.name);
      if (!name) throw fail('NAME_REQUIRED');
      return { name, wipLimit: R.cleanWipLimit(x.wipLimit) };
    });
    transaction(db, () => {
      const now = clock();
      // der Vertrag der Spalte regelt den Eintritt: er geht an den linken Unterstatus
      const ids = clean.map((x, i) => insertColumn(db, row.id, x.name, i, x.wipLimit, false, now, i === 0 ? contractOf(row) : null));
      db.run('UPDATE columns SET contract = NULL WHERE id = ?', [row.id]);
      renumberCards(db, ids[0], cardIds(db, row.id));
      log(db, 'column.split', null, { name: row.name, subs: clean.map(x => x.name) });
    });
    return publicColumn(db, row.id);
  }

  /** Hebt die Unterteilung auf: die Karten beider Unterstatus liegen wieder in der Spalte, die des linken zuerst. */
  function unsplitColumn(db, id) {
    humansOnly('remove the split of a column');
    const row = columnRow(db, id);
    const subs = subRows(db, row.id);
    if (!subs.length) throw fail('NOT_SPLIT', { spalte: row.name });
    transaction(db, () => {
      renumberCards(db, row.id, subs.flatMap(s => cardIds(db, s.id)));
      db.run('UPDATE columns SET contract = ? WHERE id = ?', [subs[0].contract || null, row.id]); // der Vertrag des linken regelt wieder den Eintritt
      for (const s of subs) db.run('DELETE FROM columns WHERE id = ?', [s.id]);
      log(db, 'column.unsplit', null, { name: row.name });
    });
    return publicColumn(db, row.id);
  }

  /** Löscht eine Spalte samt ihren Unterstatus. Hat sie Karten, braucht es moveCardsTo: die Karten kommen ans Ende jener
   *  Spalte (eine gewöhnliche Spalte oder ein Unterstatus ausserhalb der gelöschten). Ein Unterstatus allein lässt sich nicht
   *  löschen (SUB_NOT_DELETABLE): dafür die Unterteilung aufheben. */
  function deleteColumn(db, id, moveCardsTo) {
    humansOnly('delete a column');
    const row = columnRow(db, id);
    if (row.parent_id != null) throw fail('SUB_NOT_DELETABLE');
    const subs = subRows(db, row.id);
    const own = subs.length ? subs.map(s => s.id) : [row.id];
    const mine = own.flatMap(c => cardIds(db, c));
    let target = null;
    if (mine.length) {
      if (moveCardsTo == null || Number(moveCardsTo) === row.id || own.includes(Number(moveCardsTo))) throw fail('COLUMN_NOT_EMPTY', { spalte: row.name });
      target = leafRow(db, moveCardsTo);
    }
    transaction(db, () => {
      if (target) renumberCards(db, target.id, cardIds(db, target.id).concat(mine));
      for (const s of subs) db.run('DELETE FROM columns WHERE id = ?', [s.id]);
      db.run('DELETE FROM columns WHERE id = ?', [row.id]);
      renumberColumns(db, topRows(db).map(r => r.id));
      log(db, 'column.delete', null, { name: row.name, moved: mine.length, to: target ? labelOf(db, target) : '' });
    });
    return { deleted: row.id, moved: mine.length };
  }

  /** Setzt den Vertrag zum Übergang einer Spalte oder eines Unterstatus: { rules: [Regel…], confirm: [Punkt…] }; null oder
   *  leer nimmt ihn weg. Eine unterteilte Spalte trägt keinen (COLUMN_IS_SPLIT): Karten kommen in ihre Unterstatus. */
  function setContract(db, id, contract) {
    humansOnly('change a transition contract');
    const row = leafRow(db, id);
    const clean = R.cleanContract(contract);
    db.run('UPDATE columns SET contract = ? WHERE id = ?', [clean ? JSON.stringify(clean) : null, row.id]);
    log(db, clean ? 'column.contract' : 'column.contract.remove', null, { name: labelOf(db, row) });
    return publicColumn(db, row.id);
  }

  // ---------- Karten ----------

  function cardRow(db, id) {
    const row = selectOne(db, 'SELECT * FROM cards WHERE id = ?', [Number(id)]);
    if (!row) throw fail('CARD_NOT_FOUND');
    return row;
  }

  /** Im Modus «durchsetzen»: Platz in der Spalte und, bei einem Unterstatus, in seiner Spalte über beide zusammen. Eine Karte,
   *  die aus dem anderen Unterstatus derselben Spalte kommt (fromColumnId), ändert deren Summe nicht. */
  function checkWip(db, column, fromColumnId) {
    const mode = wipMode(db);
    if (!R.wipAllows(cardCount(db, column.id), column.wip_limit, mode)) {
      throw fail('WIP_LIMIT', { spalte: labelOf(db, column), limite: column.wip_limit });
    }
    if (column.parent_id == null) return;
    const from = fromColumnId == null ? null : columnRow(db, fromColumnId);
    if (from && from.parent_id === column.parent_id) return;
    const parent = columnRow(db, column.parent_id);
    const total = subRows(db, parent.id).reduce((n, s) => n + cardCount(db, s.id), 0);
    if (!R.wipAllows(total, parent.wip_limit, mode)) throw fail('WIP_LIMIT', { spalte: parent.name, limite: parent.wip_limit });
  }

  /** Was der Vertrag der Spalte columnId von dieser Karte verlangt: { needed, column, auto: [{ rule, ok }], confirm: [Text…], ok }.
   *  needed ist false, wenn die Karte schon dort liegt oder die Spalte keinen Vertrag hat. Ändert nichts. */
  function checkMove(db, id, columnId) {
    const card = cardRow(db, id);
    const target = leafRow(db, columnId);
    const contract = target.id === card.column_id ? null : contractOf(target);
    const result = R.checkContract(contract, card);
    return { needed: !!contract, column: labelOf(db, target), auto: result.auto, confirm: result.confirm, ok: result.ok };
  }

  const CONTRACT_ERRORS = { description: 'CONTRACT_DESCRIPTION', checklist: 'CONTRACT_CHECKLIST', checklist_done: 'CONTRACT_CHECKLIST_DONE' };

  /** Der Vertrag der Zielspalte: die geprüften Regeln müssen erfüllt, die übrigen Punkte bestätigt sein (options.confirmed). */
  function enforceContract(db, card, target, options) {
    const contract = contractOf(target);
    if (!contract) return;
    const result = R.checkContract(contract, card);
    const failed = result.auto.find(a => !a.ok);
    if (failed) throw fail(CONTRACT_ERRORS[failed.rule], { spalte: labelOf(db, target) });
    // Punkte zum Bestätigen bestätigt ein Mensch: für einen Agenten ist die Spalte zu, was immer er mitgibt
    if (result.confirm.length && isAgent()) throw fail('CONTRACT_AGENT', { spalte: labelOf(db, target), punkte: result.confirm.join(' · ') });
    if (result.confirm.length && !(options && options.confirmed === true)) throw fail('CONTRACT_CONFIRM', { spalte: labelOf(db, target) });
  }

  function swimlaneRow(db, id) {
    const row = selectOne(db, 'SELECT id, name, position FROM swimlanes WHERE id = ?', [Number(id)]);
    if (!row) throw fail('SWIMLANE_NOT_FOUND');
    return row;
  }
  const swimlaneName = (db, id) => (id == null ? '' : (selectOne(db, 'SELECT name FROM swimlanes WHERE id = ?', [id]) || { name: '' }).name);

  /** Die Personen einer Karte setzen: ids ersetzt die Zuteilung. Ergibt { added, removed } als Namen (für den Verlauf). */
  function setCardPeople(db, cardId, ids) {
    const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(Number))];
    const all = new Map(selectAll(db, 'SELECT id, name FROM people').map(r => [r.id, r.name]));
    for (const id of wanted) if (!all.has(id)) throw fail('PERSON_NOT_FOUND');
    const have = selectAll(db, 'SELECT person_id FROM card_people WHERE card_id = ?', [cardId]).map(r => r.person_id);
    const added = wanted.filter(id => !have.includes(id));
    const removed = have.filter(id => !wanted.includes(id));
    for (const id of removed) db.run('DELETE FROM card_people WHERE card_id = ? AND person_id = ?', [cardId, id]);
    for (const id of added) db.run('INSERT INTO card_people (card_id, person_id) VALUES (?, ?)', [cardId, id]);
    return { added: added.map(id => all.get(id)), removed: removed.map(id => all.get(id)) };
  }

  /** Eine neue Karte zuunterst in der Spalte. data: { title, description, dueDate, swimlaneId, people: [id…] }. */
  function createCard(db, columnId, data) {
    const column = leafRow(db, columnId);
    const d = data || {};
    const title = R.cleanTitle(d.title);
    if (!title) throw fail('TITLE_REQUIRED');
    const due = R.cleanDate(d.dueDate);
    const lane = d.swimlaneId == null || d.swimlaneId === '' ? null : swimlaneRow(db, d.swimlaneId).id;
    // ein Mensch legt Karten überall an; ein Agent käme so am Vertrag vorbei (löschen und im Ziel neu anlegen)
    if (isAgent() && contractOf(column)) throw fail('CONTRACT_AGENT_CREATE', { spalte: labelOf(db, column) });
    checkWip(db, column, null);
    return transaction(db, () => {
      const now = clock();
      const position = cardCount(db, column.id);
      db.run('INSERT INTO cards (column_id, position, title, description, due_date, swimlane_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [column.id, position, title, String(d.description == null ? '' : d.description), due, lane, now, now]);
      const id = lastId(db);
      if (d.people) setCardPeople(db, id, d.people);
      log(db, 'card.create', { id, title }, { column: labelOf(db, column) });
      return publicCard(db, id);
    });
  }

  /** Ändert die genannten Felder einer Karte: title, description, dueDate ('JJJJ-MM-TT' oder null), swimlaneId (oder null),
   *  people ([id…], ersetzt die Zuteilung). Jede Änderung steht im Verlauf. */
  function updateCard(db, id, patch) {
    const row = cardRow(db, id);
    const p = patch || {};
    let title = row.title;
    if ('title' in p) {
      title = R.cleanTitle(p.title);
      if (!title) throw fail('TITLE_REQUIRED');
    }
    const description = 'description' in p ? String(p.description == null ? '' : p.description) : row.description;
    const due = 'dueDate' in p ? R.cleanDate(p.dueDate) : row.due_date || null;
    const lane = 'swimlaneId' in p ? (p.swimlaneId == null || p.swimlaneId === '' ? null : swimlaneRow(db, p.swimlaneId).id) : (row.swimlane_id == null ? null : row.swimlane_id);
    return transaction(db, () => {
      const card = { id: row.id, title };
      let changed = false;
      if (title !== row.title) { changed = true; log(db, 'card.title', card, { from: row.title, to: title }); }
      if (description !== row.description) { changed = true; log(db, 'card.description', card, { checklist: R.checklist(description) }); }
      if (due !== (row.due_date || null)) { changed = true; log(db, 'card.due', card, { from: row.due_date || null, to: due }); }
      if (lane !== (row.swimlane_id == null ? null : row.swimlane_id)) { changed = true; log(db, 'card.swimlane', card, { from: swimlaneName(db, row.swimlane_id), to: swimlaneName(db, lane) }); }
      if ('people' in p) {
        const delta = setCardPeople(db, row.id, p.people);
        if (delta.added.length || delta.removed.length) { changed = true; log(db, 'card.people', card, delta); }
      }
      if (changed) db.run('UPDATE cards SET title = ?, description = ?, due_date = ?, swimlane_id = ?, updated_at = ? WHERE id = ?', [title, description, due, lane, clock(), row.id]);
      return publicCard(db, row.id);
    });
  }

  /** Verschiebt eine Karte in die Spalte columnId (eine gewöhnliche Spalte oder ein Unterstatus). options:
   *  - swimlaneId: die Bahn, in die sie kommt (null: ohne Bahn); fehlt die Angabe, bleibt sie in ihrer Bahn.
   *  - beforeId: vor diese Karte der Zielspalte; sonst index: die Stelle unter den Karten der Zielspalte in derselben Bahn
   *    (gezählt ohne die Karte selbst); ohne beides ans Ende ihrer Bahn.
   *  - confirmed: true bestätigt die Punkte des Vertrags der Zielspalte.
   *  Im Modus «durchsetzen» lehnt eine volle Spalte ab (WIP_LIMIT); innerhalb derselben Spalte gilt die Limite nicht. Hat die
   *  Zielspalte einen Vertrag, muss die Karte ihn erfüllen (CONTRACT_…). */
  function moveCard(db, id, columnId, index, options) {
    const row = cardRow(db, id);
    const target = leafRow(db, columnId);
    const o = options || {};
    const from = row.swimlane_id == null ? null : row.swimlane_id;
    const lane = 'swimlaneId' in o ? (o.swimlaneId == null || o.swimlaneId === '' ? null : swimlaneRow(db, o.swimlaneId).id) : from;
    const same = target.id === row.column_id;
    if (!same) {
      checkWip(db, target, row.column_id);
      enforceContract(db, row, target, o);
    }
    transaction(db, () => {
      const all = selectAll(db, 'SELECT id, swimlane_id FROM cards WHERE column_id = ? ORDER BY position, id', [target.id]).filter(c => c.id !== row.id);
      const cell = all.filter(c => (c.swimlane_id == null ? null : c.swimlane_id) === lane);
      const n = Number(index);
      let anchor = null; // die Karte, vor die sie kommt
      if (o.beforeId != null && all.some(c => c.id === Number(o.beforeId))) anchor = Number(o.beforeId);
      else if (o.beforeId == null && index != null && Number.isInteger(n) && cell[Math.max(0, n)]) anchor = cell[Math.max(0, n)].id;
      let at = all.length;
      if (anchor != null) at = all.findIndex(c => c.id === anchor);
      else if (cell.length) at = all.findIndex(c => c.id === cell[cell.length - 1].id) + 1; // hinter die letzte Karte ihrer Bahn
      const ids = all.map(c => c.id);
      ids.splice(at, 0, row.id);
      renumberCards(db, target.id, ids);
      if (lane !== from) {
        db.run('UPDATE cards SET swimlane_id = ? WHERE id = ?', [lane, row.id]);
        log(db, 'card.swimlane', row, { from: swimlaneName(db, from), to: swimlaneName(db, lane) });
      }
      if (!same) {
        renumberCards(db, row.column_id, cardIds(db, row.column_id));
        log(db, 'card.move', row, { from: labelOf(db, columnRow(db, row.column_id)), to: labelOf(db, target) });
      }
      if (!same || lane !== from) db.run('UPDATE cards SET updated_at = ? WHERE id = ?', [clock(), row.id]);
    });
    return publicCard(db, row.id);
  }

  function deleteCard(db, id) {
    const row = cardRow(db, id);
    transaction(db, () => {
      db.run('DELETE FROM card_people WHERE card_id = ?', [row.id]);
      db.run('DELETE FROM cards WHERE id = ?', [row.id]);
      renumberCards(db, row.column_id, cardIds(db, row.column_id));
      log(db, 'card.delete', row, { column: labelOf(db, columnRow(db, row.column_id)) });
    });
    return { deleted: row.id };
  }

  // ---------- Personen ----------

  function personRow(db, id) {
    const row = selectOne(db, 'SELECT id, name, position FROM people WHERE id = ?', [Number(id)]);
    if (!row) throw fail('PERSON_NOT_FOUND');
    return row;
  }
  const publicPerson = row => ({ id: row.id, name: row.name, position: row.position, initials: R.initials(row.name) });

  function createPerson(db, data) {
    const name = R.cleanName(data && data.name);
    if (!name) throw fail('NAME_REQUIRED');
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM people');
    db.run('INSERT INTO people (name, position, created_at) VALUES (?, ?, ?)', [name, position, clock()]);
    return publicPerson(personRow(db, lastId(db)));
  }

  function updatePerson(db, id, patch) {
    const row = personRow(db, id);
    const name = R.cleanName(patch && patch.name);
    if (!name) throw fail('NAME_REQUIRED');
    db.run('UPDATE people SET name = ? WHERE id = ?', [name, row.id]);
    return publicPerson(personRow(db, row.id));
  }

  /** Löscht eine Person; ihre Karten bleiben, ohne sie. */
  function deletePerson(db, id) {
    const row = personRow(db, id);
    const cards = scalar(db, 'SELECT COUNT(*) AS n FROM card_people WHERE person_id = ?', [row.id]);
    transaction(db, () => {
      db.run('DELETE FROM card_people WHERE person_id = ?', [row.id]);
      db.run('DELETE FROM people WHERE id = ?', [row.id]);
      selectAll(db, 'SELECT id FROM people ORDER BY position, id').forEach((r, i) => db.run('UPDATE people SET position = ? WHERE id = ?', [i, r.id]));
    });
    return { deleted: row.id, cards };
  }

  // ---------- Bahnen (Swimlanes): Zeilen quer über alle Spalten ----------

  function renumberSwimlanes(db, ids) { ids.forEach((id, i) => db.run('UPDATE swimlanes SET position = ? WHERE id = ?', [i, id])); }

  function createSwimlane(db, data) {
    const name = R.cleanName(data && data.name);
    if (!name) throw fail('NAME_REQUIRED');
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM swimlanes');
    db.run('INSERT INTO swimlanes (name, position, created_at) VALUES (?, ?, ?)', [name, position, clock()]);
    const row = swimlaneRow(db, lastId(db));
    log(db, 'swimlane.create', null, { name });
    return { id: row.id, name: row.name, position: row.position };
  }

  function updateSwimlane(db, id, patch) {
    const row = swimlaneRow(db, id);
    const name = R.cleanName(patch && patch.name);
    if (!name) throw fail('NAME_REQUIRED');
    db.run('UPDATE swimlanes SET name = ? WHERE id = ?', [name, row.id]);
    return { id: row.id, name, position: row.position };
  }

  /** Stellt die Bahn an die Stelle index (0 = zuoberst). */
  function moveSwimlane(db, id, index) {
    const row = swimlaneRow(db, id);
    const ids = listSwimlanes(db).map(r => r.id).filter(x => x !== row.id);
    const n = Number(index);
    ids.splice(Math.max(0, Math.min(ids.length, index != null && Number.isInteger(n) ? n : ids.length)), 0, row.id);
    transaction(db, () => renumberSwimlanes(db, ids));
    const now = swimlaneRow(db, row.id);
    return { id: now.id, name: now.name, position: now.position };
  }

  /** Löscht eine Bahn; ihre Karten bleiben in ihren Spalten, ohne Bahn. */
  function deleteSwimlane(db, id) {
    const row = swimlaneRow(db, id);
    const cards = scalar(db, 'SELECT COUNT(*) AS n FROM cards WHERE swimlane_id = ?', [row.id]);
    transaction(db, () => {
      db.run('UPDATE cards SET swimlane_id = NULL WHERE swimlane_id = ?', [row.id]);
      db.run('DELETE FROM swimlanes WHERE id = ?', [row.id]);
      renumberSwimlanes(db, listSwimlanes(db).map(r => r.id));
      log(db, 'swimlane.delete', null, { name: row.name, cards });
    });
    return { deleted: row.id, cards };
  }

  // ---------- Struktur: die Spalten eines Boards (mit ihren Unterstatus) ohne seine Karten ----------

  const limitOf = row => (row.wip_limit == null ? null : row.wip_limit);

  /** Die Struktur dieses Boards: Name, Umgang mit WIP-Limiten, Spalten in ihrer Reihenfolge mit ihren Unterstatus. Keine Karten. */
  function getStructure(db) {
    return {
      format: R.STRUCTURE_FORMAT,
      name: getMeta(db, 'board_name') || '',
      wipMode: wipMode(db),
      columns: topRows(db).map(r => ({
        name: r.name, wipLimit: limitOf(r), isDone: !!r.is_done, contract: subRows(db, r.id).length ? null : contractOf(r),
        subs: subRows(db, r.id).map(s => ({ name: s.name, wipLimit: limitOf(s), contract: contractOf(s) })),
      })),
    };
  }

  /** Ersetzt die Spalten dieses Boards durch die einer Struktur (aus einem anderen Board). Die eigenen Karten bleiben:
   *  mapping nennt für jede bestehende Spalte, die Karten tragen kann (gewöhnliche Spalten und Unterstatus), die Stelle der
   *  neuen in FollowUpRules.structureLeaves(structure) ({ <id>: <Stelle> }). Fehlt eine Zuordnung, geschieht nichts
   *  (MAPPING_INCOMPLETE). Die Karten behalten ihre Reihenfolge: zuerst die der linken bestehenden Spalte. Limiten halten die
   *  Übernahme nicht auf; überfüllte Spalten nennt das Ergebnis. */
  function applyStructure(db, structure, mapping) {
    humansOnly('replace the structure of the board');
    const s = R.cleanStructure(structure);
    const leaves = R.structureLeaves(s);
    const oldTop = topRows(db);
    const existing = leafRows(db);
    const map = R.checkMapping(existing, s, mapping);
    return transaction(db, () => {
      const now = clock();
      const base = oldTop.length; // neue Spalten vorerst hinter den alten, damit die Reihenfolge eindeutig bleibt
      const topIds = [];
      const leafIds = [];
      s.columns.forEach((c, i) => {
        const id = insertColumn(db, null, c.name, base + i, c.wipLimit, c.isDone, now, c.contract);
        topIds.push(id);
        if (c.subs.length) c.subs.forEach((x, j) => leafIds.push(insertColumn(db, id, x.name, j, x.wipLimit, false, now, x.contract)));
        else leafIds.push(id);
      });
      const lists = leafIds.map(() => []);
      let moved = 0;
      for (const col of existing) {
        const ids = cardIds(db, col.id);
        moved += ids.length;
        lists[map[col.id]].push(...ids);
      }
      leafIds.forEach((id, i) => renumberCards(db, id, lists[i]));
      for (const col of existing) if (col.parent_id != null) db.run('DELETE FROM columns WHERE id = ?', [col.id]);
      for (const col of oldTop) db.run('DELETE FROM columns WHERE id = ?', [col.id]);
      renumberColumns(db, topIds);
      setMeta(db, 'wip_mode', s.wipMode);
      setMeta(db, 'structure_from', s.name);
      setMeta(db, 'structure_at', now);
      const over = [];
      s.columns.forEach((c, i) => {
        const mine = leaves.map((l, k) => (l.column === i ? k : -1)).filter(k => k >= 0);
        if (c.subs.length && R.wipState(mine.reduce((n, k) => n + lists[k].length, 0), c.wipLimit) === 'over') over.push(c.name);
        for (const k of mine) if (R.wipState(lists[k].length, leaves[k].wipLimit) === 'over') over.push(leaves[k].label);
      });
      log(db, 'structure.apply', null, { from: s.name, columns: topIds.length, moved });
      return { columns: topIds.length, replaced: oldTop.length, moved, over };
    });
  }

  global.FollowUpDB = {
    SCHEMA, APP, configure, withActor, create, open, isSqlite, exportBytes,
    getBoard, setBoardName, setWipMode, counts,
    createColumn, updateColumn, moveColumn, deleteColumn, splitColumn, unsplitColumn, setContract,
    createCard, updateCard, moveCard, deleteCard, checkMove,
    createPerson, updatePerson, deletePerson, createSwimlane, updateSwimlane, moveSwimlane, deleteSwimlane, listHistory,
    getStructure, applyStructure,
  };
})(typeof window !== 'undefined' ? window : globalThis);
