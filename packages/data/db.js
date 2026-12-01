/* FollowUp – Datenschicht: Schema und alle SQL-Abfragen (SQLite über sql.js). Die einzige Datei mit SQL.
   Jede Backend-Methode ist hier eine Funktion fn(db, …args); packages/store-local/backend-local.js macht daraus das
   asynchrone Backend. Eine Datei ist genau ein Board. Muster: vendor/nonotes/packages/data/db.js. */
(function (global) {
  'use strict';

  const R = global.FollowUpRules;
  const fail = R.fail;

  const SCHEMA = 3; // 2 (v0.2.0): columns.parent_id – eine Spalte mit zwei Unterstatus; 3 (v0.3.0): columns.contract – Vertrag zum Übergang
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
       created_at  TEXT    NOT NULL,
       updated_at  TEXT    NOT NULL
     )`,
    'CREATE INDEX cards_column ON cards(column_id, position)',
  ];

  let clock = () => new Date().toISOString();
  /** Für Tests: eine feste Uhr. */
  function configure(options) { if (options && typeof options.now === 'function') clock = options.now; }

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
      for (const sql of DDL) db.run(sql);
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
      setMeta(db, 'schema', SCHEMA);
    });
    db.run(`PRAGMA user_version = ${SCHEMA}`);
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

  function toCard(row) {
    return { id: row.id, columnId: row.column_id, position: row.position, title: row.title, description: row.description,
      checklist: R.checklist(row.description), createdAt: row.created_at, updatedAt: row.updated_at };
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
    const cards = selectAll(db, 'SELECT * FROM cards ORDER BY column_id, position, id').map(toCard);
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
      columns,
    };
  }

  function setBoardName(db, name) {
    setMeta(db, 'board_name', R.cleanName(name));
    return getMeta(db, 'board_name');
  }

  function setWipMode(db, mode) {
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
    return publicColumn(db, insertColumn(db, null, name, position, wip, d.isDone, clock()));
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
    const done = 'isDone' in p && row.parent_id == null ? (p.isDone ? 1 : 0) : row.is_done;
    db.run('UPDATE columns SET name = ?, wip_limit = ?, is_done = ? WHERE id = ?', [name, wip, done, row.id]);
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
    });
    return publicColumn(db, row.id);
  }

  /** Hebt die Unterteilung auf: die Karten beider Unterstatus liegen wieder in der Spalte, die des linken zuerst. */
  function unsplitColumn(db, id) {
    const row = columnRow(db, id);
    const subs = subRows(db, row.id);
    if (!subs.length) throw fail('NOT_SPLIT', { spalte: row.name });
    transaction(db, () => {
      renumberCards(db, row.id, subs.flatMap(s => cardIds(db, s.id)));
      db.run('UPDATE columns SET contract = ? WHERE id = ?', [subs[0].contract || null, row.id]); // der Vertrag des linken regelt wieder den Eintritt
      for (const s of subs) db.run('DELETE FROM columns WHERE id = ?', [s.id]);
    });
    return publicColumn(db, row.id);
  }

  /** Löscht eine Spalte samt ihren Unterstatus. Hat sie Karten, braucht es moveCardsTo: die Karten kommen ans Ende jener
   *  Spalte (eine gewöhnliche Spalte oder ein Unterstatus ausserhalb der gelöschten). Ein Unterstatus allein lässt sich nicht
   *  löschen (SUB_NOT_DELETABLE): dafür die Unterteilung aufheben. */
  function deleteColumn(db, id, moveCardsTo) {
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
    });
    return { deleted: row.id, moved: mine.length };
  }

  /** Setzt den Vertrag zum Übergang einer Spalte oder eines Unterstatus: { rules: [Regel…], confirm: [Punkt…] }; null oder
   *  leer nimmt ihn weg. Eine unterteilte Spalte trägt keinen (COLUMN_IS_SPLIT): Karten kommen in ihre Unterstatus. */
  function setContract(db, id, contract) {
    const row = leafRow(db, id);
    const clean = R.cleanContract(contract);
    db.run('UPDATE columns SET contract = ? WHERE id = ?', [clean ? JSON.stringify(clean) : null, row.id]);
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
    if (result.confirm.length && !(options && options.confirmed === true)) throw fail('CONTRACT_CONFIRM', { spalte: labelOf(db, target) });
  }

  function createCard(db, columnId, data) {
    const column = leafRow(db, columnId);
    const d = data || {};
    const title = R.cleanTitle(d.title);
    if (!title) throw fail('TITLE_REQUIRED');
    checkWip(db, column, null);
    const now = clock();
    const position = cardCount(db, column.id);
    db.run('INSERT INTO cards (column_id, position, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [column.id, position, title, String(d.description == null ? '' : d.description), now, now]);
    return toCard(cardRow(db, lastId(db)));
  }

  function updateCard(db, id, patch) {
    const row = cardRow(db, id);
    const p = patch || {};
    let title = row.title;
    if ('title' in p) {
      title = R.cleanTitle(p.title);
      if (!title) throw fail('TITLE_REQUIRED');
    }
    const description = 'description' in p ? String(p.description == null ? '' : p.description) : row.description;
    if (title === row.title && description === row.description) return toCard(row);
    db.run('UPDATE cards SET title = ?, description = ?, updated_at = ? WHERE id = ?', [title, description, clock(), row.id]);
    return toCard(cardRow(db, row.id));
  }

  /** Verschiebt eine Karte in die Spalte columnId (eine gewöhnliche Spalte oder ein Unterstatus) an die Stelle index (ohne
   *  Angabe: ans Ende). Im Modus «durchsetzen» lehnt eine volle Spalte ab (WIP_LIMIT); innerhalb derselben Spalte gilt die
   *  Limite nicht. Hat die Zielspalte einen Vertrag, muss die Karte ihn erfüllen (CONTRACT_…); Punkte, die die Person
   *  bestätigt, gelten mit options = { confirmed: true } als bestätigt (sonst CONTRACT_CONFIRM). */
  function moveCard(db, id, columnId, index, options) {
    const row = cardRow(db, id);
    const target = leafRow(db, columnId);
    const same = target.id === row.column_id;
    if (!same) {
      checkWip(db, target, row.column_id);
      enforceContract(db, row, target, options);
    }
    transaction(db, () => {
      const ids = cardIds(db, target.id).filter(x => x !== row.id);
      const n = Number(index);
      const at = index == null || !Number.isInteger(n) ? ids.length : Math.max(0, Math.min(ids.length, n));
      ids.splice(at, 0, row.id);
      renumberCards(db, target.id, ids);
      if (!same) {
        renumberCards(db, row.column_id, cardIds(db, row.column_id));
        db.run('UPDATE cards SET updated_at = ? WHERE id = ?', [clock(), row.id]);
      }
    });
    return toCard(cardRow(db, row.id));
  }

  function deleteCard(db, id) {
    const row = cardRow(db, id);
    transaction(db, () => {
      db.run('DELETE FROM cards WHERE id = ?', [row.id]);
      renumberCards(db, row.column_id, cardIds(db, row.column_id));
    });
    return { deleted: row.id };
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
      return { columns: topIds.length, replaced: oldTop.length, moved, over };
    });
  }

  global.FollowUpDB = {
    SCHEMA, APP, configure, create, open, isSqlite, exportBytes,
    getBoard, setBoardName, setWipMode, counts,
    createColumn, updateColumn, moveColumn, deleteColumn, splitColumn, unsplitColumn, setContract,
    createCard, updateCard, moveCard, deleteCard, checkMove,
    getStructure, applyStructure,
  };
})(typeof window !== 'undefined' ? window : globalThis);
