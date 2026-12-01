/* FollowUp – Datenschicht: Schema und alle SQL-Abfragen (SQLite über sql.js). Die einzige Datei mit SQL.
   Jede Backend-Methode ist hier eine Funktion fn(db, …args); packages/store-local/backend-local.js macht daraus das
   asynchrone Backend. Eine Datei ist genau ein Board. Muster: vendor/nonotes/packages/data/db.js. */
(function (global) {
  'use strict';

  const R = global.FollowUpRules;
  const fail = R.fail;

  const SCHEMA = 1;
  const APP = 'followup';

  const DDL = [
    `CREATE TABLE meta (
       key   TEXT PRIMARY KEY,
       value TEXT
     )`,
    `CREATE TABLE columns (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       name       TEXT    NOT NULL,
       position   INTEGER NOT NULL,
       wip_limit  INTEGER,
       is_done    INTEGER NOT NULL DEFAULT 0,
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

  /** Hebt ein älteres Schema an. Heute gibt es nur Schema 1; jede weitere Version bekommt hier ihren Schritt. */
  function upgrade(db, from) {
    if (from === SCHEMA) return;
    setMeta(db, 'schema', SCHEMA);
    db.run(`PRAGMA user_version = ${SCHEMA}`);
  }

  /** Die Bytes der Datei. sql.js öffnet die Datenbank dabei neu; die Fremdschlüssel-Prüfung muss danach wieder an. */
  function exportBytes(db) {
    const bytes = db.export();
    db.run('PRAGMA foreign_keys = ON');
    return bytes;
  }

  // ---------- Board ----------

  function wipMode(db) {
    const m = getMeta(db, 'wip_mode');
    return R.WIP_MODES.includes(m) ? m : 'warn';
  }

  function columnRows(db) {
    return selectAll(db, 'SELECT id, name, position, wip_limit, is_done FROM columns ORDER BY position, id');
  }

  function toColumn(row) {
    return { id: row.id, name: row.name, position: row.position, wipLimit: row.wip_limit == null ? null : row.wip_limit, isDone: !!row.is_done };
  }

  function toCard(row) {
    return { id: row.id, columnId: row.column_id, position: row.position, title: row.title, description: row.description, createdAt: row.created_at, updatedAt: row.updated_at };
  }

  function getBoard(db) {
    const cards = selectAll(db, 'SELECT * FROM cards ORDER BY column_id, position, id').map(toCard);
    const columns = columnRows(db).map(row => {
      const col = toColumn(row);
      col.cards = cards.filter(c => c.columnId === col.id);
      col.wipState = R.wipState(col.cards.length, col.wipLimit);
      return col;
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

  function counts(db) {
    return { columns: scalar(db, 'SELECT COUNT(*) AS n FROM columns'), cards: scalar(db, 'SELECT COUNT(*) AS n FROM cards') };
  }

  // ---------- Spalten ----------

  function columnRow(db, id) {
    const row = selectOne(db, 'SELECT id, name, position, wip_limit, is_done FROM columns WHERE id = ?', [Number(id)]);
    if (!row) throw fail('COLUMN_NOT_FOUND');
    return row;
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

  function createColumn(db, data) {
    const d = data || {};
    const name = R.cleanName(d.name);
    if (!name) throw fail('NAME_REQUIRED');
    const wip = R.cleanWipLimit(d.wipLimit);
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM columns');
    db.run('INSERT INTO columns (name, position, wip_limit, is_done, created_at) VALUES (?, ?, ?, ?, ?)', [name, position, wip, d.isDone ? 1 : 0, clock()]);
    return toColumn(columnRow(db, lastId(db)));
  }

  function updateColumn(db, id, patch) {
    const row = columnRow(db, id);
    const p = patch || {};
    let name = row.name;
    if ('name' in p) {
      name = R.cleanName(p.name);
      if (!name) throw fail('NAME_REQUIRED');
    }
    const wip = 'wipLimit' in p ? R.cleanWipLimit(p.wipLimit) : row.wip_limit;
    const done = 'isDone' in p ? (p.isDone ? 1 : 0) : row.is_done;
    db.run('UPDATE columns SET name = ?, wip_limit = ?, is_done = ? WHERE id = ?', [name, wip, done, row.id]);
    return toColumn(columnRow(db, row.id));
  }

  /** Stellt die Spalte an die Stelle index (0 = ganz links). */
  function moveColumn(db, id, index) {
    const row = columnRow(db, id);
    const ids = columnRows(db).map(r => r.id).filter(x => x !== row.id);
    const at = Math.max(0, Math.min(ids.length, Number.isInteger(Number(index)) ? Number(index) : ids.length));
    ids.splice(at, 0, row.id);
    transaction(db, () => renumberColumns(db, ids));
    return toColumn(columnRow(db, row.id));
  }

  /** Löscht eine Spalte. Hat sie Karten, braucht es moveCardsTo: die Karten kommen ans Ende jener Spalte. */
  function deleteColumn(db, id, moveCardsTo) {
    const row = columnRow(db, id);
    const mine = cardIds(db, row.id);
    let target = null;
    if (mine.length) {
      if (moveCardsTo == null || Number(moveCardsTo) === row.id) throw fail('COLUMN_NOT_EMPTY', { spalte: row.name });
      target = columnRow(db, moveCardsTo);
    }
    transaction(db, () => {
      if (target) renumberCards(db, target.id, cardIds(db, target.id).concat(mine));
      db.run('DELETE FROM columns WHERE id = ?', [row.id]);
      renumberColumns(db, columnRows(db).map(r => r.id));
    });
    return { deleted: row.id, moved: mine.length };
  }

  // ---------- Karten ----------

  function cardRow(db, id) {
    const row = selectOne(db, 'SELECT * FROM cards WHERE id = ?', [Number(id)]);
    if (!row) throw fail('CARD_NOT_FOUND');
    return row;
  }

  function checkWip(db, column) {
    if (!R.wipAllows(cardCount(db, column.id), column.wip_limit, wipMode(db))) {
      throw fail('WIP_LIMIT', { spalte: column.name, limite: column.wip_limit });
    }
  }

  function createCard(db, columnId, data) {
    const column = columnRow(db, columnId);
    const d = data || {};
    const title = R.cleanTitle(d.title);
    if (!title) throw fail('TITLE_REQUIRED');
    checkWip(db, column);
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

  /** Verschiebt eine Karte in die Spalte columnId an die Stelle index (ohne Angabe: ans Ende). Im Modus «durchsetzen»
   *  lehnt eine volle Spalte ab (WIP_LIMIT); innerhalb derselben Spalte gilt die Limite nicht. */
  function moveCard(db, id, columnId, index) {
    const row = cardRow(db, id);
    const target = columnRow(db, columnId);
    const same = target.id === row.column_id;
    if (!same) checkWip(db, target);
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

  // ---------- Struktur: die Spalten eines Boards ohne seine Karten ----------

  /** Die Struktur dieses Boards: Name, Umgang mit WIP-Limiten, Spalten in ihrer Reihenfolge. Keine Karten. */
  function getStructure(db) {
    return {
      format: R.STRUCTURE_FORMAT,
      name: getMeta(db, 'board_name') || '',
      wipMode: wipMode(db),
      columns: columnRows(db).map(r => ({ name: r.name, wipLimit: r.wip_limit == null ? null : r.wip_limit, isDone: !!r.is_done })),
    };
  }

  /** Ersetzt die Spalten dieses Boards durch die einer Struktur (aus einem anderen Board). Die eigenen Karten bleiben:
   *  mapping nennt für jede bestehende Spalte die Stelle der neuen Spalte, in die ihre Karten kommen ({ <id>: <Stelle> }).
   *  Fehlt eine Zuordnung, geschieht nichts (MAPPING_INCOMPLETE). Die Karten behalten ihre Reihenfolge: zuerst die der
   *  linken bestehenden Spalte. Limiten halten die Übernahme nicht auf; überfüllte Spalten nennt das Ergebnis. */
  function applyStructure(db, structure, mapping) {
    const s = R.cleanStructure(structure);
    const existing = columnRows(db);
    const map = R.checkMapping(existing, s, mapping);
    return transaction(db, () => {
      const now = clock();
      const base = existing.length; // neue Spalten vorerst hinter den alten, damit die Reihenfolge eindeutig bleibt
      const newIds = s.columns.map((c, i) => {
        db.run('INSERT INTO columns (name, position, wip_limit, is_done, created_at) VALUES (?, ?, ?, ?, ?)', [c.name, base + i, c.wipLimit, c.isDone ? 1 : 0, now]);
        return lastId(db);
      });
      const lists = newIds.map(() => []);
      let moved = 0;
      for (const col of existing) {
        const ids = cardIds(db, col.id);
        moved += ids.length;
        lists[map[col.id]].push(...ids);
      }
      newIds.forEach((id, i) => renumberCards(db, id, lists[i]));
      for (const col of existing) db.run('DELETE FROM columns WHERE id = ?', [col.id]);
      renumberColumns(db, newIds);
      setMeta(db, 'wip_mode', s.wipMode);
      setMeta(db, 'structure_from', s.name);
      setMeta(db, 'structure_at', now);
      const over = s.columns.filter((c, i) => R.wipState(lists[i].length, c.wipLimit) === 'over').map(c => c.name);
      return { columns: newIds.length, replaced: existing.length, moved, over };
    });
  }

  global.FollowUpDB = {
    SCHEMA, APP, configure, create, open, isSqlite, exportBytes,
    getBoard, setBoardName, setWipMode, counts,
    createColumn, updateColumn, moveColumn, deleteColumn,
    createCard, updateCard, moveCard, deleteCard,
    getStructure, applyStructure,
  };
})(typeof window !== 'undefined' ? window : globalThis);
