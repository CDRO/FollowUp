#!/usr/bin/env node
/* FollowUp – Build einer Ausprägung. Kopie von vendor/nonotes/tools/build.cjs (NoNotes v4.8.0), angepasst und gekürzt:
   Präfix @nonotes/ (Submodul vendor/nonotes), Dateien des Kerns nach js/nonotes/, seine Sprachpakete nach lang/nonotes/ (vor
   dem eigenen Paket derselben Sprache), vendor/nonotes/vendor/** nach vendor/**, FOLLOWUP_VERSION, Ausgabe dist/FollowUp,
   LICENSE geht mit; die Dateien des Pakets nonotes-editor (seine files.cjs) nach js/nonotes/ und css/, seine Lizenz nach
   js/nonotes/nonotes-editor-LICENSE.txt, gefunden mit require.resolve von unserer Wurzel; ohne Erweiterungen und Vorlagen-Ordner.
   Liste aller Kopien: tools/SYNC.md.

   Es wird nichts übersetzt oder gebündelt: Dateien werden kopiert, die Verweise in der index.html auf die flache Struktur
   umgeschrieben.

   Aufruf:  node tools/build.cjs [--edition local | --edition-dir <Ordner>] [--version v0.1.0] [--out dist/FollowUp]

   Die Seite ist eine Vorlage (packages/ui/index.html) mit fünf Platzhaltern:
     <!-- NONOTES-EDITOR-SCRIPTS --> die Skripte des Pakets nonotes-editor (Markdown-Engine und Editor, MIT, devDependency) in der
                                     Reihenfolge seiner files.cjs
     <!-- NONOTES-EDITOR-STYLES -->  sein Stylesheet (editor.css, nach app.css des Kerns, vor board.css)
     <!-- EDITION-SCRIPTS -->        die Skripte der Ausprägung (sql.js, Datenschicht, Speicher, Hülle)
     <!-- EDITION-HELP-STORAGE -->   der Abschnitt «Wo liegt mein Board?» der Hilfe
     <!-- LANG-PACKS -->             die Sprachpakete: Deutsch (Ausgangssprache, aus dem Kern) und je Datei in lang/ erst das
                                     Paket des Kerns, dann das eigene
   Eine Ausprägung ist ein Ordner mit edition.json:
     { "id": "local",
       "scripts": ["@nonotes/vendor/sql.js/sql-asm.js", "@core/packages/data/db.js", "edition.js"],
       "helpStorage": "help-storage.html",
       "files": ["agent/followup-mcp.cjs"],                     Dateien des Ordners, die ins Ergebnis kommen
       "copy": { "js/nonotes/protocol.js": "@nonotes/packages/agent/protocol.js" },   weitere Dateien: Ziel → Quelle
       "include": ["README.md", "NOTICE", "LICENSE", "docs", "vendor/sql.js"] }
   @nonotes/ = vendor/nonotes, @core/ = Wurzel dieses Projekts, sonst relativ zum Ordner der Ausprägung.

   Ergebnis, genau das, was im ZIP liegt:  index.html  css/  js/  lang/  vendor/  agent/  docs/  README.md  NOTICE  LICENSE */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const NONOTES = path.join(ROOT, 'vendor', 'nonotes');
const TEMPLATE = path.join(ROOT, 'packages', 'ui', 'index.html');

function parseArgs(argv) {
  const args = { edition: 'local', editionDir: null, version: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--edition') args.edition = argv[++i];
    else if (a === '--edition-dir') args.editionDir = path.resolve(argv[++i]);
    else if (a === '--version') args.version = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else throw new Error(`Unbekannte Option: ${a}`);
  }
  return args;
}

function copy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

const posix = p => p.split(path.sep).join('/');

/** Das Paket nonotes-editor: seine Dateiliste (files.cjs), gefunden von unserer Wurzel aus. */
function editorPackage() {
  let file;
  try { file = require.resolve('nonotes-editor', { paths: [ROOT] }); }
  catch (e) { throw new Error('Das Paket nonotes-editor fehlt: npm install'); }
  return require(file);
}

/** Wohin eine Datei im Ergebnis kommt. */
function destOf(abs, editorRoot) {
  if (editorRoot && abs.startsWith(editorRoot + path.sep)) return 'js/nonotes/' + path.basename(abs);
  const rel = posix(path.relative(ROOT, abs));
  if (rel.startsWith('vendor/nonotes/vendor/')) return rel.slice('vendor/nonotes/'.length);
  if (rel.startsWith('vendor/nonotes/lang/')) return 'lang/nonotes/' + path.basename(abs);
  if (rel.startsWith('vendor/nonotes/')) return 'js/nonotes/' + path.basename(abs);
  if (rel.startsWith('lang/')) return rel;
  return 'js/' + path.basename(abs);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(path.join(NONOTES, 'packages', 'core', 'i18n.js'))) throw new Error('Der Kern fehlt: git submodule update --init');
  const version = args.version || 'v' + JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const editionDir = args.editionDir || path.join(ROOT, 'editions', args.edition);
  const manifestFile = path.join(editionDir, 'edition.json');
  if (!fs.existsSync(manifestFile)) throw new Error(`Ausprägung nicht gefunden (edition.json fehlt): ${editionDir}`);
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const templateDir = path.dirname(TEMPLATE);
  const out = path.resolve(ROOT, args.out || path.join('dist', 'FollowUp'));
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  let html = fs.readFileSync(TEMPLATE, 'utf8');
  const copied = new Map(); // Zielpfad → Quelle
  const place = (srcAbs, destRel) => {
    if (!fs.existsSync(srcAbs)) throw new Error(`Datei fehlt: ${path.relative(ROOT, srcAbs)}`);
    const prev = copied.get(destRel);
    if (prev && prev !== srcAbs) throw new Error(`Namenskonflikt im Ziel: ${destRel} aus ${path.relative(ROOT, prev)} und ${path.relative(ROOT, srcAbs)}`);
    copied.set(destRel, srcAbs);
    copy(srcAbs, path.join(out, destRel));
  };
  const fromTemplate = abs => posix(path.relative(templateDir, abs));
  const slot = (name, text) => {
    const marker = `<!-- ${name} -->`;
    if (html.split(marker).length !== 2) throw new Error(`Platzhalter ${marker} fehlt oder kommt mehrfach vor in ${path.relative(ROOT, TEMPLATE)}`);
    html = html.replace(marker, () => text);
  };
  const scriptTag = abs => `<script src="${fromTemplate(abs)}"></script>`;

  // Skripte der Ausprägung
  const resolveScript = src => (src.startsWith('@nonotes/') ? path.join(NONOTES, src.slice(9))
    : src.startsWith('@core/') ? path.join(ROOT, src.slice(6)) : path.resolve(editionDir, src));
  slot('EDITION-SCRIPTS', (manifest.scripts || []).map(src => scriptTag(resolveScript(src))).join('\n  '));

  // Paket nonotes-editor: Skripte und Stylesheet aus seiner Dateiliste
  const editor = editorPackage();
  slot('NONOTES-EDITOR-SCRIPTS', editor.scripts.map(x => scriptTag(x.file)).join('\n  '));
  slot('NONOTES-EDITOR-STYLES', editor.styles.map(x => `<link rel="stylesheet" href="${fromTemplate(x.file)}">`).join('\n  '));

  // Hilfeabschnitt «Datenablage»
  const helpFile = manifest.helpStorage ? path.join(editionDir, manifest.helpStorage) : null;
  if (helpFile && !fs.existsSync(helpFile)) throw new Error(`Hilfeabschnitt fehlt: ${helpFile}`);
  slot('EDITION-HELP-STORAGE', helpFile ? fs.readFileSync(helpFile, 'utf8').trim() : '');

  // Sprachpakete: Deutsch aus dem Kern (meldet nur die Ausgangssprache an), dann je eigene Datei erst das Paket des Kerns
  const langDir = path.join(ROOT, 'lang');
  const own = fs.existsSync(langDir) ? fs.readdirSync(langDir).filter(f => /^[a-z]{2,3}(-[A-Za-z]{2,4})?\.js$/.test(f)).sort() : [];
  const packs = [path.join(NONOTES, 'lang', 'de.js')];
  for (const f of own) {
    const core = path.join(NONOTES, 'lang', f);
    if (fs.existsSync(core) && !packs.includes(core)) packs.push(core);
    packs.push(path.join(langDir, f));
  }
  slot('LANG-PACKS', packs.map(scriptTag).join('\n  '));

  // Skripte und Stylesheets an ihren Platz, Verweise umschreiben
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
    const abs = path.resolve(templateDir, src);
    const dest = destOf(abs, editor.root);
    if (path.basename(abs) === 'version.js') {
      fs.mkdirSync(path.join(out, 'js'), { recursive: true });
      fs.writeFileSync(path.join(out, 'js', 'version.js'), `// Von tools/build.cjs gesetzt.\nwindow.FOLLOWUP_VERSION = '${version}';\n`);
      copied.set('js/version.js', abs);
    } else {
      place(abs, dest);
    }
    return `<script src="${dest}"></script>`;
  });
  html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) => {
    const abs = path.resolve(templateDir, href);
    const dest = 'css/' + path.basename(abs);
    place(abs, dest);
    return `<link rel="stylesheet" href="${dest}">`;
  });
  fs.writeFileSync(path.join(out, 'index.html'), html);

  // Weitere Dateien der Ausprägung und des Projekts
  for (const f of manifest.files || []) place(path.join(editionDir, f), f);
  // Weitere Dateien, die nicht in der Seite stehen (etwa das MCP-Protokoll des Kerns für agent/followup-mcp.cjs): Ziel → Quelle
  for (const [destRel, src] of Object.entries(manifest.copy || {})) place(resolveScript(src), destRel);
  const include = new Set(manifest.include || []);
  if (fs.existsSync(path.join(editor.root, 'LICENSE'))) place(path.join(editor.root, 'LICENSE'), 'js/nonotes/nonotes-editor-LICENSE.txt');
  for (const f of ['README.md', 'NOTICE', 'LICENSE']) if (include.has(f) && fs.existsSync(path.join(ROOT, f))) place(path.join(ROOT, f), f);
  const docsDir = path.join(ROOT, 'docs');
  if (include.has('docs') && fs.existsSync(docsDir)) for (const f of fs.readdirSync(docsDir).filter(f => f.endsWith('.md')).sort()) place(path.join(docsDir, f), `docs/${f}`);
  if (include.has('vendor/sql.js')) {
    const sqlDir = path.join(NONOTES, 'vendor', 'sql.js');
    for (const f of fs.readdirSync(sqlDir)) if (!/\.zip$/i.test(f)) place(path.join(sqlDir, f), `vendor/sql.js/${f}`);
  }

  // Verweise prüfen: jede in der index.html genannte Datei muss im Ziel liegen.
  for (const m of html.matchAll(/(?:src|href)="((?:js|css|lang|vendor)\/[^"]+)"/g)) {
    if (!fs.existsSync(path.join(out, m[1]))) throw new Error(`Verweis ohne Datei im Ziel: ${m[1]}`);
  }
  if (/<!-- [A-Z-]+ -->/.test(html)) throw new Error('In der index.html ist ein Platzhalter übrig');
  console.log(`Gebaut: ${path.relative(ROOT, out)} (Ausprägung ${manifest.id || args.edition}, Version ${version}, nonotes-editor ${editor.version}, ${copied.size} Dateien)`);
}

try { main(); } catch (e) { console.error('Build fehlgeschlagen:', e.message); process.exit(1); }
