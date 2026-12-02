#!/usr/bin/env node
/* FollowUp – MCP-Server für den eigenen Rechner (docs/AGENTS.md). i18n-ignore-file: Texte für Agenten sind englisch (Katalog),
   die Meldungen dieser Befehlszeile deutsch.
   Kopie von vendor/nonotes/editions/local/agent/nonotes-mcp.cjs (NoNotes v4.8.0), angepasst: Name «followup», unsere Dateien
   (js/nonotes/ für den Kern, js/ für FollowUp) und unser Quelltext-Aufbau, FollowUpAgent, eine Datei je Server (ein Board ist
   eine Datei), das Backend eines Agenten (Verträge und Regeln des Boards gelten hart), --author, ohne Vorlagen und ohne Bereiche.
   Liste aller Kopien: tools/SYNC.md.

   Ein Agent auf dem eigenen Rechner (Claude Code, VS Code mit GitHub Copilot, Claude Desktop, Copilot CLI …) startet dieses
   Programm und spricht mit ihm MCP über die Standardeingabe und -ausgabe (eine JSON-Nachricht je Zeile). Das Programm arbeitet
   auf derselben Board-Datei wie die App im Browser: vor jedem Aufruf prüft es, ob die Datei sich geändert hat (Grösse,
   Zeitstempel, Prüfsumme), und liest sie dann neu; nach einer Änderung schreibt es die Datei atomar (temporäre Datei, umbenennen),
   unter einer Sperre (<Datei>.lock), damit zwei Agenten sich nicht überschreiben. Die App merkt die Änderung von aussen und lädt
   sie nach. Alle Meldungen gehen auf die Fehlerausgabe; auf der Standardausgabe stehen nur MCP-Antworten.

   Verträge: der Katalog arbeitet über das Backend eines Agenten (FollowUpBackendLocal mit actor). Die Datenschicht lehnt für ihn
   ab, was einen Vertrag bestätigen, ändern oder umgehen würde – dieses Programm hat keinen anderen Weg in die Datei.

   Aufruf:  node agent/followup-mcp.cjs --file <Pfad zur Board-Datei> [--author <Name>] [--read-only] [--create] [--verbose]
            node agent/followup-mcp.cjs --config [<Datei>]     Einträge für Claude Code, VS Code, Claude Desktop, Copilot CLI
            node agent/followup-mcp.cjs --help | --version
   Braucht Node 18 oder neuer, sonst nichts: js/ und vendor/ liegen im selben Ordner wie die App. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const readline = require('node:readline');

const HERE = __dirname;
// in dieser Reihenfolge geladen; 'core' = NoNotes-Kern
const FILES = [
  ['i18n', 'core', 'packages/core'], ['rules', 'own', 'packages/core'], ['templates', 'own', 'packages/core'], ['export', 'own', 'packages/core'],
  ['backend', 'own', 'packages/core'], ['db', 'own', 'packages/data'], ['backend-local', 'own', 'packages/store-local'],
  ['catalog', 'own', 'packages/agent'], ['protocol', 'core', 'packages/agent'],
];
const LOCK_WAIT_MS = 25;
const LOCK_TIMEOUT_MS = 5000;
const LOCK_STALE_MS = 30000;
const READ_RETRIES = 5;

// ---------- Wo liegen die Dateien? Im ausgelieferten Ordner (agent/ neben js/ und vendor/) oder im Quelltext (editions/local/agent/) ----------

function layout() {
  const dist = path.resolve(HERE, '..');
  if (fs.existsSync(path.join(dist, 'js', 'db.js'))) {
    let version = 'dev';
    try { version = (/FOLLOWUP_VERSION\s*=\s*'([^']*)'/.exec(fs.readFileSync(path.join(dist, 'js', 'version.js'), 'utf8')) || [])[1] || 'dev'; } catch (e) { /* ohne Version */ }
    return { js: ([name, owner]) => path.join(dist, 'js', owner === 'core' ? 'nonotes' : '', `${name}.js`), sql: path.join(dist, 'vendor', 'sql.js', 'sql-asm.js'), version };
  }
  const root = path.resolve(HERE, '..', '..', '..');
  return { js: ([name, owner, dir]) => path.join(root, owner === 'core' ? 'vendor/nonotes' : '', dir, `${name}.js`), sql: path.join(root, 'vendor', 'nonotes', 'vendor', 'sql.js', 'sql-asm.js'), version: 'dev' };
}

async function loadCore() {
  const where = layout();
  const sandbox = { console: { log: () => {}, info: () => {}, warn: (...a) => console.error(...a), error: (...a) => console.error(...a) }, Intl, Date, JSON, Math };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const entry of FILES) {
    const file = where.js(entry);
    if (!fs.existsSync(file)) throw new Error(`Datei fehlt: ${file}`);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  const SQL = await require(where.sql)();
  return { SQL, DB: sandbox.FollowUpDB, BackendLocal: sandbox.FollowUpBackendLocal, Agent: sandbox.FollowUpAgent, Mcp: sandbox.NoNotesMcp, version: where.version };
}

// ---------- Die Datei: lesen, Änderungen erkennen, atomar schreiben, Sperre ----------

const sleep = ms => new Promise(r => setTimeout(r, ms));
const hashOf = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

class FileStore {
  constructor(o) {
    this.file = path.resolve(o.file);
    this.lockFile = this.file + '.lock';
    this.core = o.core;
    this.readOnly = !!o.readOnly;
    this.log = o.log || (() => {});
    this.db = null;
    this.stamp = null; // { size, mtimeMs, hash } des Stands, den wir zuletzt gelesen oder geschrieben haben
  }

  async readBytes() {
    let lastError = null;
    for (let i = 0; i < READ_RETRIES; i++) {
      try {
        const bytes = fs.readFileSync(this.file);
        const stat = fs.statSync(this.file);
        return { bytes, stat };
      } catch (e) { lastError = e; await sleep(50); } // die App schreibt gerade: gleich noch einmal
    }
    throw lastError;
  }

  _open(bytes) {
    const { DB, SQL } = this.core;
    const db = DB.open(SQL, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    if (this.db) { try { this.db.close(); } catch (e) { /* egal */ } }
    this.db = db;
  }

  async open() {
    let lastError = null;
    for (let i = 0; i < READ_RETRIES; i++) {
      const { bytes, stat } = await this.readBytes();
      try {
        this._open(bytes);
        this.stamp = { size: stat.size, mtimeMs: stat.mtimeMs, hash: hashOf(bytes) };
        return;
      } catch (e) {
        if (e && (e.code === 'NOT_FOLLOWUP_FILE' || e.code === 'SCHEMA_TOO_NEW')) throw e;
        lastError = e; // halb geschriebene Datei: noch einmal lesen
        await sleep(100);
      }
    }
    throw lastError;
  }

  create(name) {
    this.db = this.core.DB.create(this.core.SQL, { name });
    this.write();
  }

  /** Hat jemand anders die Datei geändert? Dann neu lesen. Gibt true zurück, wenn der Stand neu ist. */
  async refresh() {
    let stat;
    try { stat = fs.statSync(this.file); } catch (e) { throw Object.assign(new Error(`Die Datei ist weg: ${this.file}`), { code: 'FILE_GONE' }); }
    if (this.stamp && stat.size === this.stamp.size && stat.mtimeMs === this.stamp.mtimeMs) return false;
    const { bytes, stat: fresh } = await this.readBytes();
    const hash = hashOf(bytes);
    if (this.stamp && hash === this.stamp.hash) { this.stamp = { size: fresh.size, mtimeMs: fresh.mtimeMs, hash }; return false; } // nur der Zeitstempel
    this._open(bytes);
    this.stamp = { size: fresh.size, mtimeMs: fresh.mtimeMs, hash };
    this.log('Datei von aussen geändert, neu gelesen');
    return true;
  }

  /** Schreibt den Stand atomar: temporäre Datei daneben, dann umbenennen. */
  write() {
    if (this.readOnly) throw Object.assign(new Error('Nur lesen.'), { code: 'READ_ONLY' });
    const bytes = Buffer.from(this.core.DB.exportBytes(this.db));
    const tmp = `${this.file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, this.file);
    } finally {
      try { fs.unlinkSync(tmp); } catch (e) { /* schon umbenannt */ }
    }
    const stat = fs.statSync(this.file);
    this.stamp = { size: stat.size, mtimeMs: stat.mtimeMs, hash: hashOf(bytes) };
  }

  /** Sperre für Schreibvorgänge (<Datei>.lock, exklusiv angelegt). Eine verwaiste Sperre verfällt nach 30 Sekunden. */
  async locked(fn) {
    const started = Date.now();
    for (;;) {
      try { fs.writeFileSync(this.lockFile, String(process.pid), { flag: 'wx' }); break; }
      catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try { if (Date.now() - fs.statSync(this.lockFile).mtimeMs > LOCK_STALE_MS) { fs.unlinkSync(this.lockFile); continue; } } catch (e2) { /* schon weg */ }
        if (Date.now() - started > LOCK_TIMEOUT_MS) throw Object.assign(new Error('Ein anderes Programm hält die Datei gesperrt.'), { code: 'LOCKED' });
        await sleep(LOCK_WAIT_MS);
      }
    }
    try { return await fn(); }
    finally { try { fs.unlinkSync(this.lockFile); } catch (e) { /* egal */ } }
  }
}

/** Der Katalog, geschützt: lesende Werkzeuge nach einem Blick auf die Datei, schreibende unter der Sperre mit Schreiben danach.
 *  Hat die App zwischen Lesen und Schreiben die Datei geändert, läuft das Werkzeug auf dem frischen Stand noch einmal. Ein
 *  abgelehnter Aufruf (isError) schreibt nichts: die Datei bleibt, wie sie war. */
function guardedCatalog(catalog, store, log) {
  const readOnlyTools = new Set(catalog.list().filter(t => t.annotations.readOnlyHint).map(t => t.name));
  async function call(name, input) {
    if (!catalog.has(name)) return catalog.call(name, input);
    if (readOnlyTools.has(name) || store.readOnly) { await store.refresh(); return catalog.call(name, input); }
    return store.locked(async () => {
      for (let attempt = 0; ; attempt++) {
        await store.refresh();
        const before = store.stamp;
        const r = await catalog.call(name, input);
        if (r.isError) { await reopen(store); return r; } // nichts schreiben; was der Aufruf im Speicher angefangen haben könnte, verwerfen
        const stat = fs.statSync(store.file);
        if (stat.size !== before.size || stat.mtimeMs !== before.mtimeMs) {
          if (attempt === 0) { log('Datei wurde während des Aufrufs geändert, Aufruf wird wiederholt'); continue; }
          return { content: [{ type: 'text', text: 'Error (FILE_CHANGED): The file was changed by another program while writing; please retry.' }], structuredContent: { error: { code: 'FILE_CHANGED' } }, isError: true };
        }
        store.write();
        return r;
      }
    });
  }
  return {
    readOnly: catalog.readOnly, instructions: catalog.instructions,
    list: () => catalog.list(), has: n => catalog.has(n), call,
    resources: () => catalog.resources(), resourceTemplates: () => catalog.resourceTemplates(),
    readResource: async uri => { await store.refresh(); return catalog.readResource(uri); },
  };
}

/** Den Stand der Datei neu laden (nach einem abgelehnten Aufruf): im Speicher bleibt nichts, was nicht in der Datei steht. */
async function reopen(store) {
  store.stamp = null;
  await store.refresh();
}

// ---------- Befehlszeile ----------

function usage() {
  return [
    'FollowUp als MCP-Server für Agenten auf diesem Rechner (Claude Code, VS Code mit Copilot, Claude Desktop, Copilot CLI).',
    '',
    'Aufruf:',
    '  node agent/followup-mcp.cjs --file <Pfad zur Board-Datei> [--author <Name>] [--read-only] [--create] [--verbose]',
    '  node agent/followup-mcp.cjs --config [<Datei>]     Einträge für die Agenten zum Kopieren',
    '  node agent/followup-mcp.cjs --help | --version',
    '',
    '  --file       die Board-Datei der App (Board → Board-Datei anlegen…); die App darf sie gleichzeitig offen haben.',
    '               Ein Board ist eine Datei: für ein weiteres Board ein weiterer Eintrag beim Agenten.',
    '  --author     dein Name; im Verlauf des Boards steht dann «<Name> (Agent)», sonst «Agent»',
    '  --read-only  nur lesende Werkzeuge, es wird nie geschrieben',
    '  --create     legt die Datei an, wenn sie fehlt (ein leeres Board)',
    '  --verbose    jeden Werkzeugaufruf auf der Fehlerausgabe melden',
    '',
    'Verträge zum Übergang und WIP-Limiten gelten für den Agenten wie in der App; Punkte, die ein Mensch bestätigt, kann er nicht',
    'bestätigen, und er kann Verträge, Limiten und die Struktur des Boards nicht ändern.',
    '',
    'Das Programm spricht MCP über Standardeingabe und -ausgabe; es wird vom Agenten gestartet, nicht von Hand. Beschreibung: docs/AGENTS.md',
  ].join('\n');
}

function configText(file) {
  const program = path.resolve(__filename);
  const args = [program, '--file', file ? path.resolve(file) : '<Pfad zur Board-Datei>'];
  const q = s => (/[\s"<>]/.test(s) ? JSON.stringify(s) : s);
  const entry = extra => JSON.stringify({ followup: Object.assign({}, extra, { command: 'node', args }) }, null, 2).replace(/\n/g, '\n  ');
  return [
    `Einträge für «followup» (Programm: ${program}, Datei: ${args[2]}). Pfade nach Bedarf anpassen; «node» muss im Pfad liegen.`,
    '',
    'Claude Code (Terminal, gilt für dieses Benutzerkonto):',
    `  claude mcp add --scope user followup -- node ${args.map(q).join(' ')}`,
    '  oder in .mcp.json im Projektordner bzw. ~/.claude.json:',
    `  { "mcpServers": ${entry({ type: 'stdio' })} }`,
    '',
    'VS Code mit GitHub Copilot (.vscode/mcp.json im Projektordner oder Befehl «MCP: Add Server»):',
    `  { "servers": ${entry({ type: 'stdio' })} }`,
    '',
    'Claude Desktop (claude_desktop_config.json, Einstellungen → Entwickler):',
    `  { "mcpServers": ${entry({})} }`,
    '',
    'GitHub Copilot CLI (~/.copilot/mcp-config.json oder «copilot mcp add»):',
    `  { "mcpServers": ${entry({ type: 'local' })} }`,
    '',
    'Danach den Agenten neu starten und zum Beispiel fragen: «Was ist auf meinem FollowUp-Board überfällig?»',
  ].join('\n');
}

function parseArgs(argv) {
  const a = { file: null, author: '', readOnly: false, create: false, verbose: false, config: false, help: false, version: false, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--file') { if (argv[i + 1] !== undefined) { if (a.file) a.rest.push('--file ' + argv[i + 1]); else a.file = argv[i + 1]; i++; } }
    else if (x === '--author') { if (argv[i + 1] !== undefined) a.author = argv[++i]; }
    else if (x === '--read-only') a.readOnly = true;
    else if (x === '--create') a.create = true;
    else if (x === '--verbose') a.verbose = true;
    else if (x === '--config') { a.config = true; if (argv[i + 1] && !argv[i + 1].startsWith('--')) a.file = argv[++i]; }
    else if (x === '--help' || x === '-h') a.help = true;
    else if (x === '--version') a.version = true;
    else a.rest.push(x);
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const log = (...m) => console.error('[followup-mcp]', ...m);
  if (args.help) { console.log(usage()); return 0; }
  if (args.version) { console.log(layout().version); return 0; }
  if (args.config) { console.log(configText(args.file)); return 0; }
  if (args.rest.length) { console.error(`Unbekannte oder doppelte Angabe: ${args.rest.join(' ')} (ein Board ist eine Datei: je Datei ein Eintrag beim Agenten)\n\n${usage()}`); return 2; }
  if (!args.file) { console.error(`--file fehlt.\n\n${usage()}`); return 2; }

  const core = await loadCore();
  const store = new FileStore({ file: args.file, core, readOnly: args.readOnly, log: args.verbose ? log : () => {} });
  if (!fs.existsSync(store.file)) {
    if (!args.create) { console.error(`Datei nicht gefunden: ${store.file} (--create legt ein leeres Board an)`); return 2; }
    if (args.readOnly) { console.error('--create und --read-only schliessen sich aus.'); return 2; }
    try { store.create(path.basename(store.file).replace(/\.(sqlite3?|db)$/i, '')); } catch (e) { console.error(`Datei konnte nicht angelegt werden: ${e.message}`); return 2; }
    log(`Neue Datei angelegt: ${store.file}`);
  } else {
    try { await store.open(); } catch (e) {
      if (e && e.code === 'NOT_FOLLOWUP_FILE') console.error(`Diese Datei ist kein FollowUp-Board: ${store.file}`);
      else if (e && e.code === 'NOT_SQLITE_FILE') console.error(`Diese Datei ist keine SQLite-Datenbank: ${store.file}`);
      else if (e && e.code === 'SCHEMA_TOO_NEW') console.error(`Die Datei stammt von einer neueren FollowUp-Version; bitte die App (und dieses Programm) aktualisieren: ${store.file}`);
      else console.error(`Datei lässt sich nicht öffnen: ${store.file}: ${e.message}`);
      return 2;
    }
  }
  // Das Backend eines Agenten: die Datenschicht setzt für ihn Verträge und Regeln des Boards hart durch.
  const backend = core.BackendLocal.create({ getDb: () => store.db, onChange: () => {}, actor: { agent: true, name: core.Agent.actorName(args.author) } });
  const catalog = guardedCatalog(core.Agent.create(backend, { readOnly: args.readOnly, log }), store, log);
  const server = core.Mcp.createServer({
    catalog, name: 'followup', title: 'FollowUp', version: core.version, log,
    instructions: `${catalog.instructions} This server works on the file ${store.file}${args.readOnly ? ' (read-only)' : ''}; the FollowUp app may have the same file open and picks up changes.`,
  });

  // Standardeingabe: eine Nachricht je Zeile, Antworten in derselben Reihenfolge
  let queue = Promise.resolve();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  rl.on('line', line => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      const started = Date.now();
      const resp = await server.handleText(line);
      if (args.verbose) { try { const m = JSON.parse(line); log(m.method + (m.params && m.params.name ? ' ' + m.params.name : ''), `${Date.now() - started} ms`); } catch (e) { /* kaputte Zeile, schon beantwortet */ } }
      if (resp !== null && resp !== undefined) process.stdout.write(JSON.stringify(resp) + '\n');
    }).catch(e => log('Fehler', e && e.stack || e));
  });
  await new Promise(resolve => rl.on('close', resolve));
  await queue;
  return 0;
}

main().then(code => { process.exitCode = code; }, e => { console.error('[followup-mcp]', e && e.stack || e); process.exitCode = 1; });
