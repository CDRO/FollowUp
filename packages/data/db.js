/* FollowUp – Datenschicht: Schema und alle SQL-Abfragen (SQLite über sql.js). Die einzige Datei mit SQL.
   Jede Backend-Methode ist hier eine Funktion fn(db, …args); packages/store-local/backend-local.js macht daraus das
   asynchrone Backend. Eine Datei ist genau ein Board. Muster: vendor/nonotes/packages/data/db.js. */
(function (global) {
  'use strict';

  const R = global.FollowUpRules;
  const fail = R.fail;

  const SCHEMA = 8; // 8 (v0.15.0): Ausstiegsspalte (columns.is_exit); 7 (v0.10.0): Ideensammlung, Begonnen und Abgeschlossen, Schätzung je Karte, Kommentare, erfasste Arbeit; 6 (v0.7.0): Tags des Boards und je Karte; 5 (v0.6.0): Priorität, Blockiert, Farbe und Eintritt je Karte; Farbe je Spalte; Farbe, Limiten und Vertrag je Bahn; 4 (v0.4.0): Termin und Bahn je Karte, Personen, Bahnen (Swimlanes), Verlauf; 2 (v0.2.0): columns.parent_id – eine Spalte mit zwei Unterstatus; 3 (v0.3.0): columns.contract – Vertrag zum Übergang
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
       is_exit    INTEGER NOT NULL DEFAULT 0,
       contract   TEXT,
       color      TEXT,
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
       priority    TEXT    NOT NULL DEFAULT 'normal',
       blocked     TEXT,
       color       TEXT,
       entered_at  TEXT,
       started_at  TEXT,
       finished_at TEXT,
       estimate_minutes INTEGER,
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
       color         TEXT,
       wip_limit     INTEGER,
       ignores_wip   INTEGER NOT NULL DEFAULT 0,
       due_warn_days INTEGER,
       contract      TEXT,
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
  // Schema 6: Tags
  const DDL_6 = [
    `CREATE TABLE IF NOT EXISTS tags (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       name       TEXT    NOT NULL,
       color      TEXT,
       position   INTEGER NOT NULL,
       created_at TEXT    NOT NULL
     )`,
    `CREATE TABLE IF NOT EXISTS card_tags (
       card_id INTEGER NOT NULL REFERENCES cards(id),
       tag_id  INTEGER NOT NULL REFERENCES tags(id),
       PRIMARY KEY (card_id, tag_id)
     )`,
  ];
  // Schema 7: Kommentare und erfasste Arbeit je Karte
  const DDL_7 = [
    `CREATE TABLE IF NOT EXISTS card_comments (
       id      INTEGER PRIMARY KEY AUTOINCREMENT,
       card_id INTEGER NOT NULL REFERENCES cards(id),
       at      TEXT    NOT NULL,
       author  TEXT    NOT NULL DEFAULT '',
       body    TEXT    NOT NULL DEFAULT ''
     )`,
    'CREATE INDEX IF NOT EXISTS card_comments_card ON card_comments(card_id, id)',
    `CREATE TABLE IF NOT EXISTS card_time (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       card_id    INTEGER NOT NULL REFERENCES cards(id),
       comment_id INTEGER REFERENCES card_comments(id),
       at         TEXT    NOT NULL,
       author     TEXT    NOT NULL DEFAULT '',
       spent_on   TEXT    NOT NULL,
       minutes    INTEGER NOT NULL,
       note       TEXT    NOT NULL DEFAULT ''
     )`,
    'CREATE INDEX IF NOT EXISTS card_time_card ON card_time(card_id, id)',
  ];
  const SPLIT_MAX = 20; // so viele Karten höchstens aus einer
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

  /** Alles oder nichts. Innerhalb einer laufenden Transaktion (etwa beim Import) gilt es als Sicherungspunkt: misslingt der
   *  innere Teil, wird nur er zurückgenommen, und der Fehler geht an den äusseren. */
  const depth = new WeakMap();
  function transaction(db, fn) {
    const level = depth.get(db) || 0;
    const name = `sp${level}`;
    db.run(level ? `SAVEPOINT ${name}` : 'BEGIN');
    depth.set(db, level + 1);
    try {
      const result = fn();
      depth.set(db, level);
      db.run(level ? `RELEASE ${name}` : 'COMMIT');
      return result;
    } catch (e) {
      depth.set(db, level);
      try { db.run(level ? `ROLLBACK TO ${name}` : 'ROLLBACK'); if (level) db.run(`RELEASE ${name}`); } catch (e2) { /* schon zurückgerollt */ }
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
      for (const sql of DDL_6) db.run(sql);
      for (const sql of DDL_7) db.run(sql);
      setMeta(db, 'app', APP);
      setMeta(db, 'schema', SCHEMA);
      setMeta(db, 'board_id', newId());
      setMeta(db, 'board_name', R.cleanName(o.name));
      setMeta(db, 'card_prefix', R.prefixFromName(o.name)); // fest ab dem Anlegen: der Schlüssel einer Karte ändert sich nicht mit dem Namen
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
      // 7 → 8 (zuerst, weil die Schritte davor Spalten mit allen Feldern lesen): Ausstiegsspalte – in sie gilt nur ihr eigener Vertrag, nicht die der übersprungenen Spalten
      if (from < 8 && !selectAll(db, 'PRAGMA table_info(columns)').some(c => c.name === 'is_exit')) {
        db.run('ALTER TABLE columns ADD COLUMN is_exit INTEGER NOT NULL DEFAULT 0');
      }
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
      // 4 → 5: Priorität, Blockiert, Farbe und Eintritt in die Spalte je Karte; Farbe je Spalte; Farbe, Limiten und Vertrag je Bahn
      if (from < 5) {
        const add = (table, column, type) => { if (!selectAll(db, `PRAGMA table_info(${table})`).some(c => c.name === column)) db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`); };
        add('cards', 'priority', "TEXT NOT NULL DEFAULT 'normal'");
        add('cards', 'blocked', 'TEXT');
        add('cards', 'color', 'TEXT');
        add('cards', 'entered_at', 'TEXT');
        db.run('UPDATE cards SET entered_at = updated_at WHERE entered_at IS NULL'); // genauer wissen es ältere Dateien nicht
        add('columns', 'color', 'TEXT');
        add('swimlanes', 'color', 'TEXT');
        add('swimlanes', 'wip_limit', 'INTEGER');
        add('swimlanes', 'ignores_wip', 'INTEGER NOT NULL DEFAULT 0');
        add('swimlanes', 'due_warn_days', 'INTEGER');
        add('swimlanes', 'contract', 'TEXT');
      }
      // 5 → 6: Tags
      if (from < 6) for (const sql of DDL_6) db.run(sql);
      // 6 → 7: Ideensammlung (meta.backlog_column), Begonnen und Abgeschlossen, Schätzung, Kommentare, erfasste Arbeit. Heisst eine
      // Spalte «Backlog», ist sie die Ideensammlung; sonst fragt die Oberfläche beim Öffnen (getBoard: backlogColumn null).
      if (from < 7) {
        const add = (table, column, type) => { if (!selectAll(db, `PRAGMA table_info(${table})`).some(c => c.name === column)) db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`); };
        add('cards', 'started_at', 'TEXT');
        add('cards', 'finished_at', 'TEXT');
        add('cards', 'estimate_minutes', 'INTEGER');
        for (const sql of DDL_7) db.run(sql);
        const named = topRows(db).find(r => r.name.trim().toLowerCase() === 'backlog' && !r.is_done);
        if (named && getMeta(db, 'backlog_column') == null) setMeta(db, 'backlog_column', String(named.id));
        backfillStages(db, !!named);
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

  const COLS = 'id, parent_id, name, position, wip_limit, is_done, is_exit, contract, color';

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

  function toCard(row, people, tags) {
    return { id: row.id, columnId: row.column_id, position: row.position, title: row.title, description: row.description,
      checklist: R.checklist(row.description), dueDate: row.due_date || null, swimlaneId: row.swimlane_id == null ? null : row.swimlane_id,
      people: people || [], tags: tags || [], priority: R.PRIORITIES.includes(row.priority) ? row.priority : R.PRIORITY_DEFAULT,
      blocked: row.blocked == null ? null : row.blocked, color: row.color || null,
      estimate: row.estimate_minutes == null ? null : row.estimate_minutes, startedAt: row.started_at || null, finishedAt: row.finished_at || null,
      enteredAt: row.entered_at || row.updated_at, createdAt: row.created_at, updatedAt: row.updated_at };
  }

  /** Die Personen jeder Karte: Map Karte → [id…], in der Reihenfolge der Personen des Boards. */
  function peopleByCard(db, cardId) {
    const rows = selectAll(db, `SELECT cp.card_id, cp.person_id FROM card_people cp JOIN people p ON p.id = cp.person_id
      ${cardId == null ? '' : 'WHERE cp.card_id = ?'} ORDER BY p.position, p.id`, cardId == null ? undefined : [cardId]);
    const map = new Map();
    for (const r of rows) { if (!map.has(r.card_id)) map.set(r.card_id, []); map.get(r.card_id).push(r.person_id); }
    return map;
  }

  /** Eine Karte, wie getBoard sie gibt (mit Alter und Markierung «liegt lange»). */
  /** Die Tags jeder Karte: Map Karte → [id…], in der Reihenfolge der Tags des Boards. */
  function tagsByCard(db) {
    const map = new Map();
    for (const r of selectAll(db, 'SELECT ct.card_id, ct.tag_id FROM card_tags ct JOIN tags t ON t.id = ct.tag_id ORDER BY t.position, t.id')) {
      if (!map.has(r.card_id)) map.set(r.card_id, []);
      map.get(r.card_id).push(r.tag_id);
    }
    return map;
  }

  function publicCard(db, id) {
    const wanted = Number(id);
    for (const col of getBoard(db).columns) {
      for (const lane of (col.subs.length ? col.subs : [col])) {
        const card = lane.cards.find(c => c.id === wanted);
        if (card) return card;
      }
    }
    throw fail('CARD_NOT_FOUND');
  }

  const SWIM_COLS = 'id, name, position, color, wip_limit, ignores_wip, due_warn_days, contract';

  function swimlaneContractOf(row) {
    if (!row.contract) return null;
    try { return R.cleanContract(JSON.parse(row.contract), { swimlane: true }); } catch (e) { return null; }
  }

  /** Einstellungen des Boards aus meta. */
  function settings(db) {
    const count = key => { const n = Number(getMeta(db, key)); return Number.isInteger(n) && n > 0 ? n : null; };
    const accent = getMeta(db, 'accent');
    const mode = getMeta(db, 'card_colors');
    return { accent: R.ACCENTS.includes(accent) ? accent : R.ACCENTS[0], cardColors: R.CARD_COLOR_MODES.includes(mode) ? mode : 'manual',
      personWip: count('person_wip'), agingDays: count('aging_days'), swimlanesOn: lanesOn(db),
      timeTracking: getMeta(db, 'time_tracking') === '1', estimates: getMeta(db, 'estimates') === '1', cardPrefix: prefixOf(db) };
  }

  /** Das Kürzel der Schlüssel: gesetzt, sonst (ältere Dateien) aus dem Namen des Boards. */
  function prefixOf(db) {
    const v = getMeta(db, 'card_prefix');
    try { return v ? R.cleanPrefix(v) : R.prefixFromName(getMeta(db, 'board_name')); } catch (e) { return R.prefixFromName(getMeta(db, 'board_name')); }
  }

  /** Sind die Bahnen quer eingeschaltet? Ausgeschaltet bleiben Zuteilung, Regeln und Limiten gespeichert, gelten aber nicht:
   *  kein Vertrag einer Bahn, keine Limite einer Bahn, keine Bahn ausserhalb der Spaltenlimiten. */
  function lanesOn(db) { return getMeta(db, 'swimlanes_off') !== '1'; }

  /** Die Spalten, in denen «gearbeitet» wird: rechts der Ideensammlung, ohne die Erledigt-Spalten (ohne gewählte
   *  Ideensammlung: alle ausser der ersten). Darauf beziehen sich die Limite je Bahn quer, die Limite je Person und das Alter. */
  function workLaneIds(db) {
    const out = new Set();
    for (const [id, stage] of stages(db)) if (stage === 'work') out.add(id);
    return out;
  }

  /** Bahnen quer, deren Karten nicht gegen die Limite der Spalten zählen (Expedite). */
  function exemptSwimlanes(db) {
    if (!lanesOn(db)) return new Set();
    return new Set(selectAll(db, 'SELECT id FROM swimlanes WHERE ignores_wip = 1').map(r => r.id));
  }

  /** Zahl der Karten einer Spalte, die gegen ihre Limite zählen. */
  function countedCards(db, columnId) {
    if (!lanesOn(db)) return scalar(db, 'SELECT COUNT(*) AS n FROM cards WHERE column_id = ?', [columnId]);
    return scalar(db, 'SELECT COUNT(*) AS n FROM cards WHERE column_id = ? AND (swimlane_id IS NULL OR swimlane_id NOT IN (SELECT id FROM swimlanes WHERE ignores_wip = 1))', [columnId]);
  }

  function toColumn(row, cards, subs, parent, exempt) {
    const own = cards || [];
    const split = !!(subs && subs.length);
    const count = split ? subs.reduce((n, s) => n + s.count, 0) : own.length;
    const counted = split ? subs.reduce((n, s) => n + s.counted, 0) : own.filter(c => !(exempt && exempt.has(c.swimlaneId))).length;
    const wipLimit = row.wip_limit == null ? null : row.wip_limit;
    return {
      id: row.id, parentId: row.parent_id == null ? null : row.parent_id, name: row.name, position: row.position,
      wipLimit, isDone: parent ? !!parent.is_done : !!row.is_done, isExit: parent ? !!parent.is_exit : !!row.is_exit, count, counted, wipState: R.wipState(counted, wipLimit),
      color: (parent ? parent.color : row.color) || null, contract: split ? null : contractOf(row), cards: own, subs: subs || [],
    };
  }

  function getBoard(db) {
    const assigned = peopleByCard(db);
    const tagged = tagsByCard(db);
    const now = clock();
    const set = settings(db);
    const exempt = exemptSwimlanes(db);
    const work = workLaneIds(db);
    const spentBy = new Map(selectAll(db, 'SELECT card_id, SUM(minutes) AS n FROM card_time GROUP BY card_id').map(r => [r.card_id, r.n]));
    const commentsBy = new Map(selectAll(db, "SELECT card_id, COUNT(*) AS n FROM card_comments WHERE body <> '' GROUP BY card_id").map(r => [r.card_id, r.n]));
    const backlog = backlogId(db);
    const cards = selectAll(db, 'SELECT * FROM cards ORDER BY column_id, position, id').map(r => {
      const card = toCard(r, assigned.get(r.id) || [], tagged.get(r.id) || []);
      card.spent = spentBy.get(r.id) || 0;
      card.comments = commentsBy.get(r.id) || 0;
      card.age = R.daysBetween(card.enteredAt, now);
      card.aging = !!set.agingDays && work.has(card.columnId) && card.age >= set.agingDays;
      card.key = R.cardKey(set.cardPrefix, card.id);
      return card;
    });
    const of = id => cards.filter(c => c.columnId === id);
    const columns = topRows(db).map(row => {
      const subs = subRows(db, row.id).map(sub => toColumn(sub, of(sub.id), null, row, exempt));
      return Object.assign(toColumn(row, subs.length ? [] : of(row.id), subs, null, exempt), { isBacklog: row.id === backlog });
    });
    const working = cards.filter(c => work.has(c.columnId));
    const people = selectAll(db, 'SELECT id, name, position FROM people ORDER BY position, id').map(r => {
      const load = working.filter(c => c.people.includes(r.id)).length;
      return { id: r.id, name: r.name, position: r.position, initials: R.initials(r.name), color: R.CARD_COLORS[(r.position * 5 + 10) % R.CARD_COLORS.length],
        load, overloaded: !!set.personWip && load > set.personWip };
    });
    const swimlanes = selectAll(db, `SELECT ${SWIM_COLS} FROM swimlanes ORDER BY position, id`).map(r => {
      const count = working.filter(c => c.swimlaneId === r.id).length;
      const wipLimit = r.wip_limit == null ? null : r.wip_limit;
      return { id: r.id, name: r.name, position: r.position, color: r.color || null, wipLimit, ignoresWip: !!r.ignores_wip,
        dueWarnDays: r.due_warn_days == null ? null : r.due_warn_days, contract: swimlaneContractOf(r), count, wipState: R.wipState(count, wipLimit) };
    });
    return {
      id: getMeta(db, 'board_id'),
      name: getMeta(db, 'board_name') || '',
      schema: SCHEMA,
      wipMode: wipMode(db),
      accent: set.accent, cardColors: set.cardColors, personWip: set.personWip, agingDays: set.agingDays, swimlanesOn: set.swimlanesOn,
      timeTracking: set.timeTracking, estimates: set.estimates, backlogColumn: backlog, cardPrefix: set.cardPrefix,
      structureFrom: getMeta(db, 'structure_from') || '',
      structureAt: getMeta(db, 'structure_at') || '',
      people,
      tags: selectAll(db, 'SELECT id, name, color, position FROM tags ORDER BY position, id').map(r => ({ id: r.id, name: r.name, color: r.color || null, position: r.position,
        count: cards.filter(c => c.tags.includes(r.id)).length })),
      swimlanes,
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

  /** Einstellungen des Boards, nur die genannten: accent (Hauptfarbe), cardColors (wonach Karten gefärbt werden: manual,
   *  swimlane, priority, person), personWip (höchstens so viele Karten je Person gleichzeitig in Arbeit; null: keine Limite),
   *  agingDays (ab so vielen Tagen in einer Spalte wird eine Karte markiert; null: aus), swimlanesOn (Bahnen quer verwenden),
   *  timeTracking (Arbeit mit Zeit protokollieren), estimates (Zeitschätzungen für Karten). */
  function setBoardSettings(db, patch) {
    humansOnly('change the settings of the board');
    const p = patch || {};
    if ('accent' in p) setMeta(db, 'accent', R.cleanColor(p.accent, R.ACCENTS) || R.ACCENTS[0]);
    if ('cardColors' in p) {
      if (!R.CARD_COLOR_MODES.includes(p.cardColors)) throw fail('INVALID_COLOR');
      setMeta(db, 'card_colors', p.cardColors);
    }
    if ('personWip' in p) setMeta(db, 'person_wip', R.cleanCount(p.personWip, 99));
    if ('agingDays' in p) setMeta(db, 'aging_days', R.cleanCount(p.agingDays, 365));
    if ('timeTracking' in p) setMeta(db, 'time_tracking', p.timeTracking ? '1' : '0');
    if ('estimates' in p) setMeta(db, 'estimates', p.estimates ? '1' : '0');
    if ('cardPrefix' in p) {
      const from = prefixOf(db);
      const to = R.cleanPrefix(p.cardPrefix);
      setMeta(db, 'card_prefix', to);
      if (to !== from) log(db, 'board.prefix', null, { from, to });
    }
    if ('swimlanesOn' in p && !!p.swimlanesOn !== lanesOn(db)) {
      setMeta(db, 'swimlanes_off', p.swimlanesOn ? '0' : '1');
      log(db, p.swimlanesOn ? 'swimlanes.on' : 'swimlanes.off', null, {});
    }
    return settings(db);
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

  /** Eine Spalte oder ein Unterstatus, wie getBoard sie gibt, ohne die Karten. */
  function publicColumn(db, id) {
    const wanted = Number(id);
    const strip = col => { const out = Object.assign({}, col, { subs: col.subs.map(x => { const y = Object.assign({}, x); delete y.cards; return y; }) }); delete out.cards; return out; };
    for (const col of getBoard(db).columns) {
      if (col.id === wanted) return strip(col);
      const sub = col.subs.find(x => x.id === wanted);
      if (sub) return strip(sub);
    }
    throw fail('COLUMN_NOT_FOUND');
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

  function insertColumn(db, parentId, name, position, wip, done, now, contract, color, exit) {
    db.run('INSERT INTO columns (parent_id, name, position, wip_limit, is_done, is_exit, contract, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [parentId, name, position, wip, done ? 1 : 0, exit ? 1 : 0, contract ? JSON.stringify(contract) : null, color || null, now]);
    return lastId(db);
  }

  /** Eine neue Spalte ganz rechts (nie ein Unterstatus: die entstehen mit splitColumn). */
  function createColumn(db, data) {
    const d = data || {};
    const name = R.cleanName(d.name);
    if (!name) throw fail('NAME_REQUIRED');
    const wip = R.cleanWipLimit(d.wipLimit);
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM columns WHERE parent_id IS NULL');
    if (d.isExit) humansOnly('make an exit column');
    const id = insertColumn(db, null, name, position, wip, d.isDone, clock(), null, R.cleanColor(d.color, R.ACCENTS), d.isExit);
    // die erste Spalte eines leeren Boards ist die Ideensammlung (bis jemand eine andere wählt)
    if (position === 0 && !d.isDone && getMeta(db, 'backlog_column') == null) setMeta(db, 'backlog_column', String(id));
    log(db, 'column.create', null, { name });
    return publicColumn(db, id);
  }

  /** Ändert Name, Limite, «erledigt» oder «Ausstieg». Bei einem Unterstatus gelten beide der Spalte; isDone und isExit werden
   *  dort nicht gesetzt. Eine Ausstiegsspalte verlangt beim Eintritt nur ihren eigenen Vertrag (siehe contractCheck). */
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
    const exit = 'isExit' in p && row.parent_id == null ? (p.isExit ? 1 : 0) : row.is_exit;
    if (exit !== row.is_exit) humansOnly('change an exit column');
    const color = 'color' in p && row.parent_id == null ? R.cleanColor(p.color, R.ACCENTS) : row.color || null;
    db.run('UPDATE columns SET name = ?, wip_limit = ?, is_done = ?, is_exit = ?, color = ? WHERE id = ?', [name, wip, done, exit, color, row.id]);
    if (exit !== row.is_exit) log(db, exit ? 'column.exit' : 'column.exit.remove', null, { name: row.name });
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
      // war sie die Ideensammlung, wird es die erste übrige Spalte (die Einstellungen des Boards erlauben eine andere)
      if (getMeta(db, 'backlog_column') === String(row.id)) {
        const next = topRows(db).find(r => !r.is_done);
        if (next) setMeta(db, 'backlog_column', String(next.id)); else db.run("DELETE FROM meta WHERE key = 'backlog_column'");
      }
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

  function swimlaneRow(db, id) {
    const row = selectOne(db, `SELECT ${SWIM_COLS} FROM swimlanes WHERE id = ?`, [Number(id)]);
    if (!row) throw fail('SWIMLANE_NOT_FOUND');
    return row;
  }
  const swimlaneName = (db, id) => (id == null ? '' : (selectOne(db, 'SELECT name FROM swimlanes WHERE id = ?', [id]) || { name: '' }).name);
  const laneOf = value => (value == null ? null : value);

  /** Im Modus «durchsetzen»: Platz in der Spalte und, bei einem Unterstatus, in seiner Spalte über beide zusammen. Eine Karte,
   *  die aus dem anderen Unterstatus derselben Spalte kommt (fromColumnId), ändert deren Summe nicht. Karten einer Bahn quer,
   *  die nicht gegen die Limiten der Spalten zählt (swimlaneId, Expedite), kommen immer hinein. */
  function checkWip(db, column, fromColumnId, swimlaneId) {
    if (swimlaneId != null && exemptSwimlanes(db).has(swimlaneId)) return;
    const mode = wipMode(db);
    if (!R.wipAllows(countedCards(db, column.id), column.wip_limit, mode)) {
      throw fail('WIP_LIMIT', { spalte: labelOf(db, column), limite: column.wip_limit });
    }
    if (column.parent_id == null) return;
    const from = fromColumnId == null ? null : columnRow(db, fromColumnId);
    if (from && from.parent_id === column.parent_id) return;
    const parent = columnRow(db, column.parent_id);
    const total = subRows(db, parent.id).reduce((n, s) => n + countedCards(db, s.id), 0);
    if (!R.wipAllows(total, parent.wip_limit, mode)) throw fail('WIP_LIMIT', { spalte: parent.name, limite: parent.wip_limit });
  }

  /** Wechselt eine Karte in ihrer Spalte von einer Bahn, die nicht gegen die Limiten zählt, in eine, die zählt? Dann braucht
   *  sie Platz in der Spalte wie eine neue Karte. */
  function becomesCounted(db, fromSwimlane, toSwimlane) {
    const exempt = exemptSwimlanes(db);
    return fromSwimlane != null && exempt.has(fromSwimlane) && !(toSwimlane != null && exempt.has(toSwimlane));
  }

  /** Im Modus «durchsetzen»: die Limite der Bahn quer und die Limite je Person. Beide zählen die Karten «in Arbeit»
   *  (workLaneIds). card: die Zeile der Karte oder null (neu); swimlaneId und people: wie sie danach sind. */
  function checkWorkLimits(db, card, target, swimlaneId, people) {
    if (wipMode(db) !== 'block') return;
    const work = workLaneIds(db);
    if (!work.has(target.id)) return;
    const wasWorking = !!card && work.has(card.column_id);
    const ids = [...work];
    const marks = ids.map(() => '?').join(',');
    if (swimlaneId != null && lanesOn(db) && !(wasWorking && laneOf(card.swimlane_id) === swimlaneId)) {
      const lane = swimlaneRow(db, swimlaneId);
      if (lane.wip_limit != null) {
        const n = scalar(db, `SELECT COUNT(*) AS n FROM cards WHERE swimlane_id = ? AND column_id IN (${marks})`, [lane.id, ...ids]);
        if (n >= lane.wip_limit) throw fail('SWIMLANE_WIP', { bahn: lane.name, limite: lane.wip_limit });
      }
    }
    const limit = settings(db).personWip;
    if (limit) {
      const had = wasWorking ? new Set(selectAll(db, 'SELECT person_id FROM card_people WHERE card_id = ?', [card.id]).map(r => r.person_id)) : new Set();
      for (const personId of people || []) {
        if (had.has(personId)) continue; // zählt schon
        const n = scalar(db, `SELECT COUNT(*) AS n FROM card_people cp JOIN cards c ON c.id = cp.card_id WHERE cp.person_id = ? AND c.column_id IN (${marks})`, [personId, ...ids]);
        if (n >= limit) throw fail('PERSON_WIP', { person: (selectOne(db, 'SELECT name FROM people WHERE id = ?', [personId]) || { name: '?' }).name, limite: limit });
      }
    }
  }

  const CONTRACT_ERRORS = {
    description: 'CONTRACT_DESCRIPTION', checklist: 'CONTRACT_CHECKLIST', checklist_done: 'CONTRACT_CHECKLIST_DONE',
    min_people: 'CONTRACT_PEOPLE', due_set: 'CONTRACT_DUE', due_not_past: 'CONTRACT_DUE_PAST', due_min_days: 'CONTRACT_DUE_DAYS',
    min_priority: 'CONTRACT_PRIORITY', no_skip: 'CONTRACT_NO_SKIP', no_backward: 'CONTRACT_NO_BACKWARD',
  };

  /** Was eine Karte erfüllen muss, um in die Spalte target und die Bahn quer swimlaneId zu kommen: der Vertrag der Spalte (wenn
   *  sie die Spalte wechselt) und dazu der Vertrag der Bahn (wenn sie die Spalte oder die Bahn wechselt; seine Regeln gelten je
   *  «ab Spalte»). card: die Zeile der Karte oder null (neu); view: { description, dueDate, people, priority }, wie sie danach ist.
   *  Ergibt { needed, column, swimlane, auto: [{ rule, ok, n?, priority?, swimlane? }], confirm: [Text…], ok }. */
  function contractCheck(db, card, view, target, swimlaneId) {
    const leaves = leafRows(db);
    const index = new Map(leaves.map((l, i) => [l.id, i]));
    const toIndex = index.get(target.id);
    const laneChange = !card || target.id !== card.column_id;
    const swimChange = !card || laneOf(card.swimlane_id) !== swimlaneId;
    const fromIndex = card && laneChange ? index.get(card.column_id) : card ? toIndex : undefined;
    const ctx = { today: R.isoDate(new Date(clock())), fromIndex, toIndex, indexOf: id => index.get(id) };
    const out = { needed: false, column: labelOf(db, target), swimlane: '', auto: [], confirm: [], steps: [], ok: true };
    if (laneChange) {
      // vorwärts gelten die Verträge aller Spalten bis zum Ziel, auch der übersprungenen (eine neue Karte kommt von ganz links);
      // rückwärts und in eine Ausstiegsspalte nur der des Ziels. «Nicht überspringen» und «nicht rückwärts» betreffen nur den
      // Eintritt ins Ziel: eine Spalte, durch die die Karte nur hindurchgeht, fragt sie nicht.
      const start = card ? index.get(card.column_id) : -1;
      const exit = !!(target.parent_id == null ? target.is_exit : (columnRow(db, target.parent_id) || {}).is_exit);
      const path = !exit && toIndex > start ? leaves.slice(start + 1, toIndex + 1) : [target];
      for (const leaf of path) {
        const contract = contractOf(leaf);
        if (!contract) continue;
        const own = leaf.id === target.id ? contract : Object.assign({}, contract, { rules: contract.rules.filter(r => !['no_skip', 'no_backward'].includes(typeof r === 'string' ? r : r.rule)) });
        const r = R.checkContract(own, view, ctx);
        if (!r.auto.length && !r.confirm.length) continue;
        const column = labelOf(db, leaf);
        out.needed = true;
        out.auto.push(...r.auto.map(a => Object.assign(a, { column })));
        out.confirm.push(...r.confirm);
        out.steps.push({ column, auto: r.auto, confirm: r.confirm });
      }
    }
    if (swimlaneId != null && lanesOn(db) && (laneChange || swimChange)) {
      const lane = swimlaneRow(db, swimlaneId);
      const contract = swimlaneContractOf(lane);
      if (contract) {
        const r = R.checkContract(contract, view, ctx);
        if (r.auto.length || r.confirm.length) {
          out.needed = true;
          out.swimlane = lane.name;
          out.auto.push(...r.auto.map(a => Object.assign(a, { swimlane: lane.name })));
          out.confirm.push(...r.confirm.filter(x => !out.confirm.includes(x)));
        }
      }
    }
    out.ok = out.auto.every(a => a.ok);
    return out;
  }

  const viewOf = (db, row) => ({ description: row.description, dueDate: row.due_date || null, priority: row.priority,
    people: selectAll(db, 'SELECT person_id FROM card_people WHERE card_id = ?', [row.id]).map(r => r.person_id) });

  /** Was die Verträge von dieser Karte verlangen, wenn sie in die Spalte columnId kommt (options.swimlaneId: und in diese Bahn
   *  quer; ohne Angabe bleibt sie in ihrer): { needed, column, swimlane, auto, confirm, ok }. needed ist false, wenn kein
   *  Vertrag gilt. Ändert nichts. */
  function checkMove(db, id, columnId, options) {
    const card = cardRow(db, id);
    const target = leafRow(db, columnId);
    const o = options || {};
    const lane = 'swimlaneId' in o ? (o.swimlaneId == null || o.swimlaneId === '' ? null : swimlaneRow(db, o.swimlaneId).id) : laneOf(card.swimlane_id);
    return contractCheck(db, card, viewOf(db, card), target, lane);
  }

  /** Setzt die Verträge durch: die geprüften Regeln müssen erfüllt, die übrigen Punkte bestätigt sein (options.confirmed). */
  function enforceContract(db, check, options) {
    if (!check.needed) return;
    const failed = check.auto.find(a => !a.ok);
    if (failed) throw fail(CONTRACT_ERRORS[failed.rule], { spalte: failed.swimlane || failed.column || check.column, n: failed.n, prioritaet: failed.priority });
    const where = check.swimlane && !contractHasConfirm(check, false) ? check.swimlane : check.column;
    // Punkte zum Bestätigen bestätigt ein Mensch: für einen Agenten ist die Spalte zu, was immer er mitgibt
    if (check.confirm.length && isAgent()) throw fail('CONTRACT_AGENT', { spalte: where, punkte: check.confirm.join(' · ') });
    if (check.confirm.length && !(options && options.confirmed === true)) throw fail('CONTRACT_CONFIRM', { spalte: where });
  }
  // die Meldung nennt die Spalte; nur wenn allein die Bahn etwas verlangt, die Bahn
  const contractHasConfirm = check => check.auto.some(a => !a.swimlane) || !check.swimlane;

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

  /** Die Tags einer Karte setzen: ids ersetzt die Zuteilung. Ergibt { added, removed } als Namen (für den Verlauf). */
  function setCardTags(db, cardId, ids) {
    const wanted = wantedTags(db, ids);
    const all = new Map(selectAll(db, 'SELECT id, name FROM tags').map(r => [r.id, r.name]));
    const have = selectAll(db, 'SELECT tag_id FROM card_tags WHERE card_id = ?', [cardId]).map(r => r.tag_id);
    const added = wanted.filter(id => !have.includes(id));
    const removed = have.filter(id => !wanted.includes(id));
    for (const id of removed) db.run('DELETE FROM card_tags WHERE card_id = ? AND tag_id = ?', [cardId, id]);
    for (const id of added) db.run('INSERT INTO card_tags (card_id, tag_id) VALUES (?, ?)', [cardId, id]);
    return { added: added.map(id => all.get(id)), removed: removed.map(id => all.get(id)) };
  }
  const wantedTags = (db, ids) => {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))];
    for (const id of list) tagRow(db, id);
    return list;
  };

  const cleanBlocked = value => (value == null || value === false ? null : R.cleanName(value === true ? '' : value));
  const wantedPeople = (db, ids) => {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))];
    for (const id of list) personRow(db, id);
    return list;
  };

  /** Eine neue Karte zuunterst in der Spalte. data: { title, description, dueDate, swimlaneId, people: [id…], priority,
   *  blocked (Grund oder null), color }. Für Menschen gilt beim Anlegen kein Vertrag; ein Agent legt keine Karte an, wo ein
   *  Vertrag der Spalte oder der Bahn etwas verlangt. */
  function createCard(db, columnId, data) {
    const column = leafRow(db, columnId);
    const d = data || {};
    const title = R.cleanTitle(d.title);
    if (!title) throw fail('TITLE_REQUIRED');
    const due = R.cleanDate(d.dueDate);
    const lane = d.swimlaneId == null || d.swimlaneId === '' ? null : swimlaneRow(db, d.swimlaneId).id;
    const priority = R.cleanPriority(d.priority);
    const color = R.cleanColor(d.color, R.CARD_COLORS);
    const blocked = cleanBlocked(d.blocked);
    const people = wantedPeople(db, d.people);
    const tags = wantedTags(db, d.tags);
    const description = String(d.description == null ? '' : d.description);
    // ein Mensch legt Karten überall an; ein Agent käme so am Vertrag vorbei (löschen und im Ziel neu anlegen)
    if (isAgent() && contractCheck(db, null, { description, dueDate: due, people, priority }, column, lane).needed) {
      throw fail('CONTRACT_AGENT_CREATE', { spalte: labelOf(db, column) });
    }
    checkWip(db, column, null, lane);
    checkWorkLimits(db, null, column, lane, people);
    return transaction(db, () => {
      const now = clock();
      const position = cardCount(db, column.id);
      db.run('INSERT INTO cards (column_id, position, title, description, due_date, swimlane_id, priority, blocked, color, entered_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [column.id, position, title, description, due, lane, priority, blocked, color, now, now, now]);
      const id = lastId(db);
      if (people.length) setCardPeople(db, id, people);
      if (tags.length) setCardTags(db, id, tags);
      noteStage(db, id, column.id, now);
      log(db, 'card.create', { id, title }, { column: labelOf(db, column) });
      return publicCard(db, id);
    });
  }

  /** Ändert die genannten Felder einer Karte: title, description, dueDate ('JJJJ-MM-TT' oder null), swimlaneId (oder null),
   *  people ([id…], ersetzt die Zuteilung), tags ([id…], ersetzt die Tags), estimate ('1d 4h', Minuten oder null), priority, blocked (Grund als Text, '' ohne Grund, null: nicht blockiert), color.
   *  Wechselt die Karte die Bahn quer, gilt deren Vertrag (confirmed: true bestätigt seine Punkte). Jede Änderung steht im Verlauf. */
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
    const from = laneOf(row.swimlane_id);
    const lane = 'swimlaneId' in p ? (p.swimlaneId == null || p.swimlaneId === '' ? null : swimlaneRow(db, p.swimlaneId).id) : from;
    const priority = 'priority' in p ? R.cleanPriority(p.priority) : (R.PRIORITIES.includes(row.priority) ? row.priority : R.PRIORITY_DEFAULT);
    const color = 'color' in p ? R.cleanColor(p.color, R.CARD_COLORS) : row.color || null;
    const blocked = 'blocked' in p ? cleanBlocked(p.blocked) : (row.blocked == null ? null : row.blocked);
    const before = viewOf(db, row);
    const people = 'people' in p ? wantedPeople(db, p.people) : before.people;
    const tags = 'tags' in p ? wantedTags(db, p.tags) : null;
    const estimateBefore = row.estimate_minutes == null ? null : row.estimate_minutes;
    const estimate = 'estimate' in p ? R.parseDuration(p.estimate) : estimateBefore;
    if (estimate !== estimateBefore && estimate != null && !settings(db).estimates) throw fail('ESTIMATES_OFF');
    const column = columnRow(db, row.column_id);
    if (lane !== from) {
      // die Bahn quer ist die Klasse der Karte: wer sie wechselt, entscheidet, welche Regeln für sie gelten
      if (isAgent() && from != null && swimlaneContractOf(swimlaneRow(db, from))) throw fail('AGENT_NOT_ALLOWED', { aktion: 'move a card out of a swimlane that has rules' });
      enforceContract(db, contractCheck(db, row, { description, dueDate: due, people, priority }, column, lane), p);
      if (becomesCounted(db, from, lane)) checkWip(db, column, null, lane);
    }
    if (lane !== from || 'people' in p) checkWorkLimits(db, row, column, lane, people.filter(x => lane !== from || !before.people.includes(x)));
    return transaction(db, () => {
      const card = { id: row.id, title };
      let changed = false;
      if (title !== row.title) { changed = true; log(db, 'card.title', card, { from: row.title, to: title }); }
      if (description !== row.description) { changed = true; log(db, 'card.description', card, { checklist: R.checklist(description) }); }
      if (due !== (row.due_date || null)) { changed = true; log(db, 'card.due', card, { from: row.due_date || null, to: due }); }
      if (lane !== from) { changed = true; log(db, 'card.swimlane', card, { from: swimlaneName(db, from), to: swimlaneName(db, lane) }); }
      if (priority !== before.priority && !(before.priority == null && priority === R.PRIORITY_DEFAULT)) { changed = true; log(db, 'card.priority', card, { from: before.priority || R.PRIORITY_DEFAULT, to: priority }); }
      if (blocked !== (row.blocked == null ? null : row.blocked)) { changed = true; log(db, blocked == null ? 'card.unblocked' : 'card.blocked', card, blocked == null ? {} : { reason: blocked }); }
      if (color !== (row.color || null)) changed = true;
      if (estimate !== estimateBefore) { changed = true; log(db, 'card.estimate', card, { from: estimateBefore, to: estimate }); }
      if (tags) {
        const delta = setCardTags(db, row.id, tags);
        if (delta.added.length || delta.removed.length) { changed = true; log(db, 'card.tags', card, delta); }
      }
      if ('people' in p) {
        const delta = setCardPeople(db, row.id, people);
        if (delta.added.length || delta.removed.length) { changed = true; log(db, 'card.people', card, delta); }
      }
      if (changed) db.run('UPDATE cards SET title = ?, description = ?, due_date = ?, swimlane_id = ?, priority = ?, blocked = ?, color = ?, estimate_minutes = ?, updated_at = ? WHERE id = ?', [title, description, due, lane, priority, blocked, color, estimate, clock(), row.id]);
      return publicCard(db, row.id);
    });
  }

  /** Verschiebt eine Karte in die Spalte columnId (eine gewöhnliche Spalte oder ein Unterstatus). options:
   *  - swimlaneId: die Bahn, in die sie kommt (null: ohne Bahn); fehlt die Angabe, bleibt sie in ihrer Bahn.
   *  - beforeId: vor diese Karte der Zielspalte; sonst index: die Stelle unter den Karten der Zielspalte in derselben Bahn
   *    (gezählt ohne die Karte selbst); ohne beides ans Ende ihrer Bahn.
   *  - confirmed: true bestätigt die Punkte der Verträge.
   *  Im Modus «durchsetzen» lehnt eine volle Spalte ab (WIP_LIMIT), ebenso eine volle Bahn quer (SWIMLANE_WIP) und eine
   *  ausgelastete Person (PERSON_WIP); innerhalb derselben Spalte gilt die Limite der Spalte nicht. Verträge der Zielspalte und
   *  der Bahn muss die Karte erfüllen (CONTRACT_…). */
  function moveCard(db, id, columnId, index, options) {
    const row = cardRow(db, id);
    const target = leafRow(db, columnId);
    const o = options || {};
    const from = laneOf(row.swimlane_id);
    const lane = 'swimlaneId' in o ? (o.swimlaneId == null || o.swimlaneId === '' ? null : swimlaneRow(db, o.swimlaneId).id) : from;
    const same = target.id === row.column_id;
    if (!same || lane !== from) {
      if (isAgent() && lane !== from && from != null && swimlaneContractOf(swimlaneRow(db, from))) throw fail('AGENT_NOT_ALLOWED', { aktion: 'move a card out of a swimlane that has rules' });
      if (!same || becomesCounted(db, from, lane)) checkWip(db, target, same ? null : row.column_id, lane);
      const view = viewOf(db, row);
      checkWorkLimits(db, row, target, lane, view.people);
      enforceContract(db, contractCheck(db, row, view, target, lane), o);
    }
    transaction(db, () => {
      const all = selectAll(db, 'SELECT id, swimlane_id FROM cards WHERE column_id = ? ORDER BY position, id', [target.id]).filter(c => c.id !== row.id);
      const cell = all.filter(c => laneOf(c.swimlane_id) === lane);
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
        db.run('UPDATE cards SET entered_at = ? WHERE id = ?', [clock(), row.id]);
        noteStage(db, row.id, target.id, clock());
        // fromId/toId: für Kennzahlen (Fluss über die Zeit), auch wenn Spalten später umbenannt werden
        log(db, 'card.move', row, { from: labelOf(db, columnRow(db, row.column_id)), to: labelOf(db, target), fromId: row.column_id, toId: target.id });
      }
      if (!same || lane !== from) db.run('UPDATE cards SET updated_at = ? WHERE id = ?', [clock(), row.id]);
    });
    return publicCard(db, row.id);
  }

  function deleteCard(db, id) {
    const row = cardRow(db, id);
    transaction(db, () => {
      db.run('DELETE FROM card_people WHERE card_id = ?', [row.id]);
      db.run('DELETE FROM card_tags WHERE card_id = ?', [row.id]);
      db.run('DELETE FROM card_time WHERE card_id = ?', [row.id]);
      db.run('DELETE FROM card_comments WHERE card_id = ?', [row.id]);
      db.run('DELETE FROM cards WHERE id = ?', [row.id]);
      renumberCards(db, row.column_id, cardIds(db, row.column_id));
      log(db, 'card.delete', row, { column: labelOf(db, columnRow(db, row.column_id)) });
    });
    return { deleted: row.id };
  }

  /** Ordnet die Karten einer Spalte nach Priorität, die dringendste zuoberst; bei gleicher Priorität bleibt die Reihenfolge.
   *  Je Bahn quer für sich (die Stellen der Bahnen bleiben). */
  function sortColumnByPriority(db, columnId) {
    const column = leafRow(db, columnId);
    const rows = selectAll(db, 'SELECT id, priority, swimlane_id FROM cards WHERE column_id = ? ORDER BY position, id', [column.id]);
    const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => R.priorityRank(a.r.priority) - R.priorityRank(b.r.priority) || a.i - b.i).map(x => x.r);
    // je Bahn quer: die Karten der Bahn behalten ihre Plätze in der Spalte und tauschen nur untereinander
    const queues = new Map();
    for (const r of sorted) { const key = laneOf(r.swimlane_id); if (!queues.has(key)) queues.set(key, []); queues.get(key).push(r.id); }
    const ids = rows.map(r => queues.get(laneOf(r.swimlane_id)).shift());
    const moved = ids.filter((cardId, i) => cardId !== rows[i].id).length;
    transaction(db, () => {
      renumberCards(db, column.id, ids);
      if (moved) log(db, 'column.sort', null, { name: labelOf(db, column) });
    });
    return { column: column.id, moved };
  }

  // ---------- Personen ----------

  function personRow(db, id) {
    const row = selectOne(db, 'SELECT id, name, position FROM people WHERE id = ?', [Number(id)]);
    if (!row) throw fail('PERSON_NOT_FOUND');
    return row;
  }
  const publicPerson = (db, id) => getBoard(db).people.find(p => p.id === Number(id));

  function createPerson(db, data) {
    const name = R.cleanName(data && data.name);
    if (!name) throw fail('NAME_REQUIRED');
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM people');
    db.run('INSERT INTO people (name, position, created_at) VALUES (?, ?, ?)', [name, position, clock()]);
    return publicPerson(db, lastId(db));
  }

  function updatePerson(db, id, patch) {
    const row = personRow(db, id);
    const name = R.cleanName(patch && patch.name);
    if (!name) throw fail('NAME_REQUIRED');
    db.run('UPDATE people SET name = ? WHERE id = ?', [name, row.id]);
    return publicPerson(db, row.id);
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

  // ---------- Tags: Stichworte des Boards mit Farbe, beliebig viele je Karte ----------

  function tagRow(db, id) {
    const row = selectOne(db, 'SELECT id, name, color, position FROM tags WHERE id = ?', [Number(id)]);
    if (!row) throw fail('TAG_NOT_FOUND');
    return row;
  }
  const publicTag = (db, id) => getBoard(db).tags.find(x => x.id === Number(id));
  /** Ein Name kommt nur einmal vor (Gross- und Kleinschreibung zählt nicht). */
  function tagName(db, value, exceptId) {
    const name = R.cleanName(value);
    if (!name) throw fail('NAME_REQUIRED');
    if (selectAll(db, 'SELECT id, name FROM tags').some(r => r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase())) throw fail('TAG_EXISTS', { tag: name });
    return name;
  }

  function createTag(db, data) {
    const d = data || {};
    const name = tagName(db, d.name, null);
    const color = R.cleanColor(d.color, R.CARD_COLORS);
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM tags');
    db.run('INSERT INTO tags (name, color, position, created_at) VALUES (?, ?, ?, ?)', [name, color, position, clock()]);
    const id = lastId(db);
    log(db, 'tag.create', null, { name });
    return publicTag(db, id);
  }

  function updateTag(db, id, patch) {
    const row = tagRow(db, id);
    const p = patch || {};
    const name = 'name' in p ? tagName(db, p.name, row.id) : row.name;
    const color = 'color' in p ? R.cleanColor(p.color, R.CARD_COLORS) : row.color || null;
    db.run('UPDATE tags SET name = ?, color = ? WHERE id = ?', [name, color, row.id]);
    if (name !== row.name) log(db, 'tag.rename', null, { from: row.name, to: name });
    return publicTag(db, row.id);
  }

  /** An die Stelle index (0 = zuerst). */
  function moveTag(db, id, index) {
    const row = tagRow(db, id);
    const ids = selectAll(db, 'SELECT id FROM tags ORDER BY position, id').map(r => r.id).filter(x => x !== row.id);
    ids.splice(Math.max(0, Math.min(ids.length, Number(index) || 0)), 0, row.id);
    transaction(db, () => ids.forEach((tagId, i) => db.run('UPDATE tags SET position = ? WHERE id = ?', [i, tagId])));
    return publicTag(db, row.id);
  }

  /** Löscht einen Tag; seine Karten bleiben, ohne ihn. */
  function deleteTag(db, id) {
    const row = tagRow(db, id);
    const cards = scalar(db, 'SELECT COUNT(*) AS n FROM card_tags WHERE tag_id = ?', [row.id]);
    transaction(db, () => {
      db.run('DELETE FROM card_tags WHERE tag_id = ?', [row.id]);
      db.run('DELETE FROM tags WHERE id = ?', [row.id]);
      selectAll(db, 'SELECT id FROM tags ORDER BY position, id').forEach((r, i) => db.run('UPDATE tags SET position = ? WHERE id = ?', [i, r.id]));
      log(db, 'tag.delete', null, { name: row.name, cards });
    });
    return { deleted: row.id, cards };
  }

  // ---------- Bahnen (Swimlanes): Zeilen quer über alle Spalten ----------

  function renumberSwimlanes(db, ids) { ids.forEach((id, i) => db.run('UPDATE swimlanes SET position = ? WHERE id = ?', [i, id])); }
  const publicSwimlane = (db, id) => getBoard(db).swimlanes.find(s => s.id === Number(id));

  function createSwimlane(db, data) {
    const d = data || {};
    const name = R.cleanName(d.name);
    if (!name) throw fail('NAME_REQUIRED');
    const color = R.cleanColor(d.color, R.ACCENTS);
    const position = scalar(db, 'SELECT COALESCE(MAX(position), -1) + 1 AS p FROM swimlanes');
    db.run('INSERT INTO swimlanes (name, position, color, created_at) VALUES (?, ?, ?, ?)', [name, position, color, clock()]);
    const id = lastId(db);
    log(db, 'swimlane.create', null, { name });
    return publicSwimlane(db, id);
  }

  /** Ändert die genannten Angaben einer Bahn: name, color, wipLimit (höchstens so viele ihrer Karten gleichzeitig in Arbeit),
   *  ignoresWip (ihre Karten zählen nicht gegen die Limiten der Spalten), dueWarnDays (ein Termin gilt so viele Tage vorher als
   *  «bald»; null: sieben). Limiten und Regeln ändert nur ein Mensch. */
  function updateSwimlane(db, id, patch) {
    const row = swimlaneRow(db, id);
    const p = patch || {};
    let name = row.name;
    if ('name' in p) {
      name = R.cleanName(p.name);
      if (!name) throw fail('NAME_REQUIRED');
    }
    const color = 'color' in p ? R.cleanColor(p.color, R.ACCENTS) : row.color || null;
    const wip = 'wipLimit' in p ? R.cleanWipLimit(p.wipLimit) : row.wip_limit;
    const ignores = 'ignoresWip' in p ? (p.ignoresWip ? 1 : 0) : row.ignores_wip;
    const warn = 'dueWarnDays' in p ? R.cleanCount(p.dueWarnDays, 365) : row.due_warn_days;
    if (wip !== row.wip_limit || ignores !== row.ignores_wip || warn !== row.due_warn_days) humansOnly('change the limits of a swimlane');
    db.run('UPDATE swimlanes SET name = ?, color = ?, wip_limit = ?, ignores_wip = ?, due_warn_days = ? WHERE id = ?', [name, color, wip, ignores, warn, row.id]);
    if (wip !== row.wip_limit) log(db, 'swimlane.wip', null, { name, from: row.wip_limit, to: wip });
    return publicSwimlane(db, row.id);
  }

  /** Setzt den Vertrag einer Bahn quer: er gilt zusätzlich zum Vertrag der Spalte für die Karten dieser Bahn.
   *  { rules: [Regel | { rule, n, priority, from }…], confirm: [Punkt…], confirmFrom }; from und confirmFrom nennen die Spalte
   *  (oder den Unterstatus), ab der eine Regel gilt – ohne Angabe überall. null oder leer nimmt ihn weg. */
  function setSwimlaneContract(db, id, contract) {
    humansOnly('change the rules of a swimlane');
    const row = swimlaneRow(db, id);
    const clean = R.cleanContract(contract, { swimlane: true });
    db.run('UPDATE swimlanes SET contract = ? WHERE id = ?', [clean ? JSON.stringify(clean) : null, row.id]);
    log(db, clean ? 'swimlane.contract' : 'swimlane.contract.remove', null, { name: row.name });
    return publicSwimlane(db, row.id);
  }

  /** Stellt die Bahn an die Stelle index (0 = zuoberst). */
  function moveSwimlane(db, id, index) {
    const row = swimlaneRow(db, id);
    const ids = selectAll(db, 'SELECT id FROM swimlanes ORDER BY position, id').map(r => r.id).filter(x => x !== row.id);
    const n = Number(index);
    ids.splice(Math.max(0, Math.min(ids.length, index != null && Number.isInteger(n) ? n : ids.length)), 0, row.id);
    transaction(db, () => renumberSwimlanes(db, ids));
    return publicSwimlane(db, row.id);
  }

  /** Löscht eine Bahn; ihre Karten bleiben in ihren Spalten, ohne Bahn (und ohne deren Regeln: das entscheidet ein Mensch). */
  function deleteSwimlane(db, id) {
    humansOnly('delete a swimlane');
    const row = swimlaneRow(db, id);
    const cards = scalar(db, 'SELECT COUNT(*) AS n FROM cards WHERE swimlane_id = ?', [row.id]);
    transaction(db, () => {
      db.run('UPDATE cards SET swimlane_id = NULL WHERE swimlane_id = ?', [row.id]);
      db.run('DELETE FROM swimlanes WHERE id = ?', [row.id]);
      renumberSwimlanes(db, selectAll(db, 'SELECT id FROM swimlanes ORDER BY position, id').map(r => r.id));
      log(db, 'swimlane.delete', null, { name: row.name, cards });
    });
    return { deleted: row.id, cards };
  }

  // ---------- Struktur: die Spalten eines Boards (mit ihren Unterstatus) ohne seine Karten ----------

  const limitOf = row => (row.wip_limit == null ? null : row.wip_limit);

  // ---------- Ideensammlung (Backlog), Begonnen und Abgeschlossen ----------
  // Eine Spalte des Boards ist die Ideensammlung. Sie und alles links davon ist «noch nicht begonnen»; was rechts davon liegt und
  // keine Erledigt-Spalte ist, ist «in Arbeit». Jede Karte hält fest, wann sie zum ersten Mal aus der Ideensammlung kam
  // (started_at) und wann sie in eine Erledigt-Spalte kam (finished_at; wieder hinaus: leer).

  /** Die Spalte, die die Ideensammlung ist, oder null (eine Datei aus der Zeit vor v0.10.0, bei der noch niemand gewählt hat). */
  function backlogId(db) {
    const v = Number(getMeta(db, 'backlog_column'));
    return Number.isInteger(v) && topRows(db).some(r => r.id === v) ? v : null;
  }

  /** Abschnitt jeder Spalte, in der Karten liegen: Map Spalte → 'backlog' | 'work' | 'done'. Ohne gewählte Ideensammlung gilt
   *  die erste Spalte als solche (wie vor v0.10.0). */
  function stages(db) {
    const tops = topRows(db);
    const b = backlogId(db);
    const at = b == null ? 0 : tops.findIndex(r => r.id === b);
    const out = new Map();
    tops.forEach((top, i) => {
      const stage = top.is_done ? 'done' : i <= at ? 'backlog' : 'work';
      const subs = subRows(db, top.id);
      for (const lane of (subs.length ? subs : [top])) out.set(lane.id, stage);
    });
    return out;
  }

  /** Nach dem Anlegen oder Verschieben einer Karte: begonnen und abgeschlossen nachführen. */
  function noteStage(db, cardId, leafId, now) {
    const stage = stages(db).get(leafId);
    const row = selectOne(db, 'SELECT started_at, finished_at FROM cards WHERE id = ?', [cardId]);
    if (stage !== 'backlog' && !row.started_at) db.run('UPDATE cards SET started_at = ? WHERE id = ?', [now, cardId]);
    if (stage === 'done' && !row.finished_at) db.run('UPDATE cards SET finished_at = ? WHERE id = ?', [now, cardId]);
    if (stage !== 'done' && row.finished_at) db.run('UPDATE cards SET finished_at = NULL WHERE id = ?', [cardId]);
  }

  /** Für Karten, die schon aus der Ideensammlung sind, aber noch keinen Beginn haben (Dateien aus der Zeit vor v0.10.0): der
   *  Beginn aus dem Verlauf (die erste Verschiebung aus der Ideensammlung, sonst das Anlegen ausserhalb), sonst der Eintritt in
   *  die heutige Spalte. Abgeschlossen: der Eintritt in die Erledigt-Spalte. Bestehende Angaben bleiben. */
  function backfillStages(db, withStart) {
    const stage = stages(db);
    const pre = new Set(leafRows(db).filter(l => stage.get(l.id) === 'backlog').map(l => labelOf(db, l)));
    for (const c of selectAll(db, 'SELECT id, column_id, entered_at, created_at, started_at, finished_at FROM cards')) {
      const s = stage.get(c.column_id);
      if (withStart && s !== 'backlog' && !c.started_at) {
        let at = null;
        for (const r of selectAll(db, "SELECT at, action, data FROM history WHERE card_id = ? AND action IN ('card.create', 'card.move') ORDER BY id", [c.id])) {
          let d = {};
          try { d = JSON.parse(r.data || '{}') || {}; } catch (e) { d = {}; }
          if (r.action === 'card.create' && d.column && !pre.has(d.column)) { at = r.at; break; }
          if (r.action === 'card.move' && pre.has(d.from) && !pre.has(d.to)) { at = r.at; break; }
        }
        db.run('UPDATE cards SET started_at = ? WHERE id = ?', [at || c.entered_at || c.created_at, c.id]);
      }
      if (s === 'done' && !c.finished_at) db.run('UPDATE cards SET finished_at = ? WHERE id = ?', [c.entered_at || c.created_at, c.id]);
    }
  }

  /** Wählt die Ideensammlung: eine Spalte (bei einem Unterstatus seine Spalte). Karten, die schon weiter sind, bekommen ihren
   *  Beginn aus dem Verlauf. Nur ein Mensch: die Ideensammlung gehört zur Struktur. */
  function setBacklogColumn(db, id) {
    humansOnly('choose the backlog column');
    let row = columnRow(db, id);
    if (row.parent_id != null) row = columnRow(db, row.parent_id);
    if (row.is_done) throw fail('BACKLOG_DONE', { spalte: row.name });
    transaction(db, () => {
      setMeta(db, 'backlog_column', String(row.id));
      backfillStages(db, true);
      log(db, 'board.backlog', null, { name: row.name });
    });
    return publicColumn(db, row.id);
  }

  // ---------- Kommentare und Arbeit (Zeit) ----------

  const whoAmI = () => R.cleanName(actor && actor.name ? actor.name : authorOf());
  const spentOf = (db, cardId) => scalar(db, 'SELECT COALESCE(SUM(minutes), 0) AS n FROM card_time WHERE card_id = ?', [cardId]);

  function commentOf(db, id) {
    const r = selectOne(db, 'SELECT * FROM card_comments WHERE id = ?', [Number(id)]);
    if (!r) throw fail('COMMENT_NOT_FOUND');
    return { id: r.id, cardId: r.card_id, at: r.at, author: r.author || '', body: r.body,
      time: selectAll(db, 'SELECT id, minutes, spent_on, note FROM card_time WHERE comment_id = ? ORDER BY id', [r.id]).map(x => ({ id: x.id, minutes: x.minutes, spentOn: x.spent_on, note: x.note || '' })) };
  }

  /** Die Kommentare einer Karte, die ältesten zuerst, je mit der Arbeit, die mit ihm erfasst wurde. */
  function listComments(db, cardId) {
    const row = cardRow(db, cardId);
    return selectAll(db, 'SELECT id FROM card_comments WHERE card_id = ? ORDER BY id', [row.id]).map(r => commentOf(db, r.id));
  }

  /** Ein Kommentar zu einer Karte. Erst wenn die Karte aus der Ideensammlung gezogen wurde (COMMENT_BACKLOG). Zeilen, die mit
   *  einem Befehl beginnen (FollowUpRules.parseCommands: /protocol oder /spend, /estimate, /remove_estimate, /remove_time_spent),
   *  erfassen Arbeit oder setzen die Schätzung; der übrige Text ist der Kommentar. options: spent ('1h 30m' oder Minuten) und
   *  spentOn (JJJJ-MM-TT) erfassen Arbeit wie eine Zeile /protocol (die Schaltfläche «Arbeit protokollieren»).
   *  Ergibt { comment (oder null, wenn nur die Schätzung gesetzt wurde), spent, estimate }. */
  function addComment(db, cardId, text, options) {
    const row = cardRow(db, cardId);
    if (!row.started_at) throw fail('COMMENT_BACKLOG', { karte: row.title });
    const today = R.isoDate(new Date(clock()));
    const parsed = R.parseCommands(text, today);
    const o = options || {};
    if (o.spent != null && o.spent !== '') {
      const minutes = R.parseDuration(o.spent, { negative: true });
      const spentOn = o.spentOn ? R.cleanDate(o.spentOn) : null;
      if (spentOn && spentOn > today) throw fail('TIME_FUTURE', { datum: spentOn });
      parsed.commands.unshift({ kind: 'spend', minutes, spentOn, note: '', line: '' });
    }
    if (!parsed.body && !parsed.commands.length) throw fail('COMMENT_EMPTY');
    const set = settings(db);
    if (parsed.commands.some(c => c.kind === 'spend' || c.kind === 'remove_spent') && !set.timeTracking) throw fail('TIME_TRACKING_OFF');
    if (parsed.commands.some(c => c.kind === 'estimate' || c.kind === 'remove_estimate') && !set.estimates) throw fail('ESTIMATES_OFF');
    return transaction(db, () => {
      const now = clock();
      const who = whoAmI();
      const card = { id: row.id, title: row.title };
      let commentId = null;
      if (parsed.body || parsed.commands.some(c => c.kind === 'spend' || c.kind === 'remove_spent')) {
        db.run('INSERT INTO card_comments (card_id, at, author, body) VALUES (?, ?, ?, ?)', [row.id, now, who, parsed.body]);
        commentId = lastId(db);
      }
      let spent = spentOf(db, row.id);
      let estimate = row.estimate_minutes == null ? null : row.estimate_minutes;
      const addTime = (minutes, spentOn, note) => {
        db.run('INSERT INTO card_time (card_id, comment_id, at, author, spent_on, minutes, note) VALUES (?, ?, ?, ?, ?, ?, ?)', [row.id, commentId, now, who, spentOn, minutes, note || '']);
        spent += minutes;
        log(db, 'card.time', card, { minutes, on: spentOn, note: note || '' });
      };
      for (const c of parsed.commands) {
        if (c.kind === 'spend') {
          if (spent + c.minutes < 0) throw fail('TIME_NEGATIVE', { erfasst: R.formatDuration(spent) });
          addTime(c.minutes, c.spentOn || today, c.note);
        } else if (c.kind === 'remove_spent') {
          if (spent) addTime(-spent, today, '');
        } else if (c.kind === 'estimate' || c.kind === 'remove_estimate') {
          const next = c.kind === 'estimate' ? c.minutes : null;
          if (next !== estimate) {
            db.run('UPDATE cards SET estimate_minutes = ? WHERE id = ?', [next, row.id]);
            log(db, 'card.estimate', card, { from: estimate, to: next });
            estimate = next;
          }
        }
      }
      if (parsed.body) log(db, 'card.comment', card, {});
      db.run('UPDATE cards SET updated_at = ? WHERE id = ?', [now, row.id]);
      return { comment: commentId == null ? null : commentOf(db, commentId), spent, estimate };
    });
  }

  /** Löscht einen Kommentar mit der Arbeit, die mit ihm erfasst wurde. Nur ein Mensch. */
  function deleteComment(db, id) {
    humansOnly('delete a comment');
    const c = commentOf(db, id);
    const row = cardRow(db, c.cardId);
    transaction(db, () => {
      db.run('DELETE FROM card_time WHERE comment_id = ?', [c.id]);
      db.run('DELETE FROM card_comments WHERE id = ?', [c.id]);
      log(db, 'card.comment.delete', row, { minutes: c.time.reduce((n, x) => n + x.minutes, 0) });
    });
    return { deleted: c.id, spent: spentOf(db, row.id) };
  }

  // ---------- Eine Karte teilen ----------

  /** Teilt eine Karte in titles.length Karten (2 bis 20): die erste bleibt die Karte selbst (mit dem ersten Titel), die übrigen
   *  kommen direkt dahinter in dieselbe Spalte und Bahn, mit Beschreibung, Termin, Priorität, Farbe, Blockiert, Personen, Tags
   *  und Beginn der Karte. Eine Schätzung wird gleichmässig verteilt (der Rest der Minuten bei der ersten); erfasste Arbeit und
   *  Kommentare bleiben bei der Karte. Limiten gelten wie beim Anlegen; ein Agent teilt nicht, wo ein Vertrag gilt. */
  function splitCard(db, id, titles) {
    const row = cardRow(db, id);
    const list = (Array.isArray(titles) ? titles : []).map(x => R.cleanTitle(x));
    if (list.length < 2 || list.length > SPLIT_MAX) throw fail('SPLIT_COUNT', { max: SPLIT_MAX });
    if (list.some(x => !x)) throw fail('TITLE_REQUIRED');
    const column = columnRow(db, row.column_id);
    const lane = laneOf(row.swimlane_id);
    const view = viewOf(db, row);
    if (isAgent() && contractCheck(db, null, view, column, lane).needed) throw fail('CONTRACT_AGENT_CREATE', { spalte: labelOf(db, column) });
    const tags = selectAll(db, 'SELECT tag_id FROM card_tags WHERE card_id = ?', [row.id]).map(r => r.tag_id);
    return transaction(db, () => {
      const now = clock();
      const n = list.length;
      const est = row.estimate_minutes == null ? null : row.estimate_minutes;
      const share = est == null ? null : Math.floor(est / n);
      db.run('UPDATE cards SET title = ?, estimate_minutes = ?, updated_at = ? WHERE id = ?', [list[0], est == null ? null : est - share * (n - 1), now, row.id]);
      const order = cardIds(db, column.id);
      const created = [];
      for (let k = 1; k < n; k++) {
        checkWip(db, column, null, lane);
        checkWorkLimits(db, null, column, lane, view.people);
        db.run(`INSERT INTO cards (column_id, position, title, description, due_date, swimlane_id, priority, blocked, color, entered_at, started_at, finished_at, estimate_minutes, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [column.id, order.length + k, list[k], row.description, row.due_date || null, lane, view.priority || R.PRIORITY_DEFAULT, row.blocked == null ? null : row.blocked, row.color || null,
            row.entered_at || now, row.started_at || null, row.finished_at || null, share, now, now]);
        const newId = lastId(db);
        if (view.people.length) setCardPeople(db, newId, view.people);
        if (tags.length) setCardTags(db, newId, tags);
        log(db, 'card.create', { id: newId, title: list[k] }, { column: labelOf(db, column), splitFrom: row.title });
        created.push(newId);
      }
      const at = order.indexOf(row.id);
      renumberCards(db, column.id, order.slice(0, at + 1).concat(created, order.slice(at + 1)));
      log(db, 'card.split', { id: row.id, title: list[0] }, { from: row.title, parts: list, estimate: est });
      return { cards: [row.id].concat(created).map(x => publicCard(db, x)) };
    });
  }

  // ---------- Import aus einer Tabelle (CSV) ----------

  const IMPORT_MAX = 2000;
  const DRY_RUN = {};

  /** Karten aus einer Tabelle: rows = [{ line, id (Karte dieses Boards oder null), title, column, sub, swimlane, priority,
   *  blocked, dueDate, people: [Name…], tags: [Name…], description, estimate (Minuten) }]. Ein fehlendes Feld (undefined) bleibt
   *  bei einer bestehenden Karte, wie es ist. Mit id: die Karte wird geändert und, wenn Spalte, Unterstatus oder Bahn anders sind,
   *  verschoben – mit allen Regeln (Limiten, Verträge). Ohne id: eine neue Karte zuunterst. Fehlende Spalten (vor den
   *  Erledigt-Spalten), Personen, Tags und Bahnen werden angelegt; ein fehlender Unterstatus wird der erste. Eine Zeile, die gegen eine
   *  Regel verstösst, bleibt weg und steht in errors; der Rest gilt. Bahnen gelten nur, wenn sie eingeschaltet sind, Schätzungen nur,
   *  wenn das Board sie führt. Ergibt { created, updated, unchanged, columns, people, tags, swimlanes (je die neuen Namen), errors:
   *  [{ line, code, params }] }. options.dryRun: nur ausprobieren, nichts bleibt (previewImport). Nur Menschen. */
  function importCards(db, rows, options) {
    humansOnly('import cards');
    const list = Array.isArray(rows) ? rows : [];
    if (list.length > IMPORT_MAX) throw fail('IMPORT_TOO_MANY', { n: IMPORT_MAX });
    const report = { created: 0, updated: 0, unchanged: 0, columns: [], people: [], tags: [], swimlanes: [], errors: [] };
    const dry = !!(options && options.dryRun);
    const key = v => String(v == null ? '' : v).trim().toLocaleLowerCase();
    try {
      transaction(db, () => {
        const set = settings(db);
        const historyCount = () => scalar(db, 'SELECT COUNT(*) AS n FROM history');
        const findOrMake = (kind, name) => {
          const table = { people: 'people', tags: 'tags', swimlanes: 'swimlanes' }[kind];
          const hit = selectAll(db, `SELECT id, name FROM ${table}`).find(r => key(r.name) === key(name));
          if (hit) return hit.id;
          const made = kind === 'people' ? createPerson(db, { name }) : kind === 'tags' ? createTag(db, { name }) : createSwimlane(db, { name });
          report[kind].push(made.name);
          return made.id;
        };
        const column = name => {
          const hit = topRows(db).find(r => key(r.name) === key(name));
          if (hit) return hit;
          const made = createColumn(db, { name });
          const firstDone = topRows(db).findIndex(r => r.is_done);
          if (firstDone >= 0 && firstDone < topRows(db).length - 1) moveColumn(db, made.id, firstDone);
          report.columns.push(made.name);
          return columnRow(db, made.id);
        };
        const leaf = (top, subName) => {
          const subs = subRows(db, top.id);
          if (!subs.length) return top.id;
          const hit = subName ? subs.find(r => key(r.name) === key(subName)) : null;
          return (hit || subs[0]).id;
        };
        for (const raw of list) {
          const r = raw || {};
          const line = Number(r.line) || null;
          const before = historyCount();
          try {
            transaction(db, () => {
              const has = f => r[f] !== undefined;
              const existing = r.id != null ? selectOne(db, 'SELECT id, column_id, swimlane_id FROM cards WHERE id = ?', [Number(r.id)]) : null;
              const fields = {};
              if (has('title')) fields.title = r.title;
              if (has('description')) fields.description = r.description;
              if (has('dueDate')) fields.dueDate = r.dueDate || null;
              if (has('priority')) fields.priority = r.priority || R.PRIORITY_DEFAULT;
              if (has('blocked')) fields.blocked = r.blocked;
              if (has('people')) fields.people = (r.people || []).map(n => findOrMake('people', n));
              if (has('tags')) fields.tags = (r.tags || []).map(n => findOrMake('tags', n));
              const useLane = set.swimlanesOn && has('swimlane');
              if (useLane) fields.swimlaneId = r.swimlane ? findOrMake('swimlanes', r.swimlane) : null;
              const estimate = set.estimates && has('estimate') ? (r.estimate == null || r.estimate === '' ? null : `${r.estimate}m`) : undefined;
              let target = null;
              if (r.column) target = leaf(column(r.column), r.sub);
              else if (existing && r.sub) { const top = columnRow(db, existing.column_id); target = leaf(top.parent_id == null ? top : columnRow(db, top.parent_id), r.sub); }
              if (existing) {
                const patch = Object.assign({}, fields);
                delete patch.swimlaneId; // die Bahn wechselt mit dem Verschieben, nach den Regeln des Verschiebens
                if (estimate !== undefined) patch.estimate = estimate;
                updateCard(db, existing.id, patch);
                const laneTo = useLane ? fields.swimlaneId : laneOf(existing.swimlane_id);
                if ((target != null && target !== existing.column_id) || laneTo !== laneOf(existing.swimlane_id)) {
                  moveCard(db, existing.id, target != null ? target : existing.column_id, null, { swimlaneId: laneTo });
                }
                if (historyCount() !== before) report.updated++; else report.unchanged++;
              } else {
                if (target == null) {
                  const start = backlogId(db) || (topRows(db)[0] || {}).id;
                  if (start == null) throw fail('IMPORT_NO_COLUMN');
                  target = leaf(columnRow(db, start), null);
                }
                const card = createCard(db, target, fields);
                if (estimate) updateCard(db, card.id, { estimate });
                report.created++;
              }
            });
          } catch (e) {
            if (!e || !e.code) throw e;
            // was diese Zeile angelegt hätte, ist zurückgenommen
            report.errors.push({ line, code: e.code, params: e.params || null });
          }
        }
        // was nur eine misslungene Zeile anlegte, ist mit ihr zurückgenommen: die Listen nennen, was es jetzt gibt
        const now = {
          columns: new Set(topRows(db).map(x => x.name)), people: new Set(selectAll(db, 'SELECT name FROM people').map(x => x.name)),
          tags: new Set(selectAll(db, 'SELECT name FROM tags').map(x => x.name)), swimlanes: new Set(selectAll(db, 'SELECT name FROM swimlanes').map(x => x.name)),
        };
        for (const k of Object.keys(now)) report[k] = [...new Set(report[k])].filter(n => now[k].has(n));
        if (report.created || report.updated) log(db, 'board.import', null, { created: report.created, updated: report.updated, errors: report.errors.length });
        if (dry) throw DRY_RUN;
      });
    } catch (e) {
      if (e !== DRY_RUN) throw e;
    }
    return report;
  }

  /** Was importCards mit diesen Zeilen täte, ohne etwas zu ändern. */
  function previewImport(db, rows) { return importCards(db, rows, { dryRun: true }); }

  /** Die Struktur dieses Boards: Name, Umgang mit WIP-Limiten, Spalten in ihrer Reihenfolge mit ihren Unterstatus. Keine Karten. */
  function getStructure(db) {
    return {
      format: R.STRUCTURE_FORMAT,
      name: getMeta(db, 'board_name') || '',
      wipMode: wipMode(db),
      columns: topRows(db).map(r => {
        const col = { name: r.name, wipLimit: limitOf(r), isDone: !!r.is_done, contract: subRows(db, r.id).length ? null : contractOf(r),
          subs: subRows(db, r.id).map(s => ({ name: s.name, wipLimit: limitOf(s), contract: contractOf(s) })) };
        if (r.color) col.color = r.color; // nur wo gesetzt
        if (r.is_exit) col.isExit = true;
        if (r.id === backlogId(db)) col.isBacklog = true;
        return col;
      }),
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
        const id = insertColumn(db, null, c.name, base + i, c.wipLimit, c.isDone, now, c.contract, c.color, c.isExit);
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
      setMeta(db, 'backlog_column', String(topIds[Math.max(0, s.columns.findIndex(c => c.isBacklog))]));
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
    createCard, updateCard, moveCard, deleteCard, checkMove, sortColumnByPriority, setBoardSettings,
    createPerson, updatePerson, deletePerson, createTag, updateTag, moveTag, deleteTag, createSwimlane, updateSwimlane, setSwimlaneContract, moveSwimlane, deleteSwimlane, listHistory,
    getStructure, applyStructure, setBacklogColumn, importCards, previewImport, addComment, listComments, deleteComment, splitCard,
  };
})(typeof window !== 'undefined' ? window : globalThis);
