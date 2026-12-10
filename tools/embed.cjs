#!/usr/bin/env node
/* FollowUp – die Dateien zum Einbetten (docs/EMBED.md): schreibt den Ordner embed/ im Repository, damit ein Gastgeber FollowUp als
   Git-Abhängigkeit auf einen Tag nehmen kann, ohne Submodul und ohne npm install bei uns.

     embed/followup-embed.js    alle Skripte, die die Board-Ansicht braucht, in der Reihenfolge der Seite hintereinander (nur
                                kopiert, nichts übersetzt): Sprachen, Sprachpakete Deutsch und Englisch, das Paket nonotes-editor,
                                Palette, Regeln, Farben, Vorlagen, Export, Vertrag des Backends, Bausteine, Dialoge, Board-Ansicht,
                                packages/embed/embed.js. Ohne Datenschicht (sql.js), Speicher, Hülle, App, Agenten, Erweiterungen.
     embed/followup-embed.css   app.css des Kerns, editor.css und board.css, jede Regel auf .fu-embed beschränkt: :root, html und
                                body werden zu :where(.fu-embed) (ohne Spezifität, der Gastgeber überschreibt jede Variable),
                                jeder andere Selektor bekommt .fu-embed davor; @property und die Überblendung der Themes fallen weg.
     embed/LICENSE, NOTICE, nonotes-editor-LICENSE.txt, README.md

   Aufruf: node tools/embed.cjs [--out embed] [--check]   (--check: nichts schreiben, nur melden, ob embed/ aktuell ist) */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const NONOTES = path.join(ROOT, 'vendor', 'nonotes');

function editorPackage() {
  let file;
  try { file = require.resolve('nonotes-editor', { paths: [ROOT] }); }
  catch (e) { throw new Error('Das Paket nonotes-editor fehlt: npm install'); }
  return require(file);
}

/** Die Skripte in der Reihenfolge, in der sie laden müssen (wie in packages/ui/index.html). */
function scripts(editor) {
  const nn = p => path.join(NONOTES, p);
  const own = p => path.join(ROOT, p);
  return [
    nn('packages/core/i18n.js'),
    nn('lang/de.js'), nn('lang/en.js'), own('lang/en.js'),
    ...editor.scripts.map(x => x.file),
    nn('packages/core/palette.js'),
    own('packages/core/rules.js'), own('packages/core/colors.js'), own('packages/core/templates.js'), own('packages/core/export.js'),
    own('packages/core/backend.js'),
    own('packages/ui/components.js'), own('packages/ui/dialogs.js'), own('packages/ui/board-view.js'),
    own('packages/embed/embed.js'),
  ];
}

// ---------- CSS auf .fu-embed beschränken ----------

const SCOPE = '.fu-embed';

/** Zerlegt CSS in Regeln: { prelude, body } (body: Text in den Klammern) oder { statement } (etwa @import …;). Kommentare fallen weg. */
function parse(css) {
  const out = [];
  let i = 0, start = 0;
  const n = css.length;
  const skipString = q => { i++; while (i < n && css[i] !== q) { if (css[i] === '\\') i++; i++; } i++; };
  let prelude = '';
  while (i < n) {
    const ch = css[i];
    if (ch === '/' && css[i + 1] === '*') { const end = css.indexOf('*/', i + 2); prelude += css.slice(start, i); i = end < 0 ? n : end + 2; start = i; continue; }
    if (ch === '"' || ch === "'") { skipString(ch); continue; }
    if (ch === ';' && !prelude.trim() && css.slice(start, i).trim().startsWith('@')) { out.push({ statement: css.slice(start, i + 1).trim() }); i++; start = i; continue; }
    if (ch === '{') {
      prelude += css.slice(start, i);
      let depth = 1; i++; const bodyStart = i;
      while (i < n && depth) {
        const c = css[i];
        if (c === '/' && css[i + 1] === '*') { const end = css.indexOf('*/', i + 2); i = end < 0 ? n : end + 2; continue; }
        if (c === '"' || c === "'") { skipString(c); continue; }
        if (c === '{') depth++; else if (c === '}') depth--;
        i++;
      }
      out.push({ prelude: prelude.replace(/\s+/g, ' ').trim(), body: css.slice(bodyStart, i - 1) });
      prelude = ''; start = i; continue;
    }
    i++;
  }
  return out;
}

/** Teilt eine Selektorliste an den Kommas der obersten Ebene. */
function splitList(sel) {
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && !depth) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Ein Selektor, beschränkt auf eingebettete Boards. scheme ('dark'): die Regel stand in @media (prefers-color-scheme: dark) und
 *  gilt nun, wenn das Element data-theme="dark" trägt (mount setzt es immer, nach der Wahl des Gastgebers oder dem System). */
function scopeSelector(sel, scheme) {
  const me = SCOPE + (scheme ? `[data-theme="${scheme}"]` : '');
  const where = sel.match(/^:where\(\s*:root\s*\)(.*)$/);
  if (where) return `:where(${me})${where[1]}`;
  const root = sel.match(/^(?::root|html|body)((?:[.:[][^\s>+~]*)?)(.*)$/);
  if (root && /^($|[\s>+~])/.test(root[2])) {
    const [, compound, rest] = root;
    return `:where(${me}${compound || ''})` + rest;
  }
  if (sel === '*') return `${me}, ${me} *`;
  return `${me} ${sel}`;
}

function scopeRules(rules, scheme) {
  let out = '';
  for (const r of rules) {
    if (r.statement) continue; // @import, @charset: kommen in den Dateien nicht vor und gehören nicht ins eingebettete Blatt
    const p = r.prelude;
    if (/^@property\b/.test(p)) continue; // meldet Farbvariablen global an: nicht in einer fremden Seite
    const dark = p.match(/^@media \(prefers-color-scheme: (dark|light)\)$/);
    if (dark) { out += scopeRules(parse(r.body), dark[1]); continue; }
    if (/^@(media|supports|container|layer)\b/.test(p)) { const inner = scopeRules(parse(r.body), scheme); if (inner.trim()) out += `${p} {\n${inner}}\n`; continue; }
    if (/^@/.test(p)) { out += `${p} {${r.body}}\n`; continue; } // @keyframes, @font-face, @page
    const list = splitList(p).filter(s => !/theme-fad/.test(s));
    if (!list.length) continue;
    const scoped = [...new Set(list.map(s => scopeSelector(s, scheme)))];
    // html, body werden beide zu :where(.fu-embed): einmal genügt
    out += `${scoped.join(', ')} {${r.body.replace(/\s+/g, ' ').replace(/^ | $/g, '')}}\n`;
  }
  return out;
}

function scopeCss(css) { return scopeRules(parse(css)); }

/** Die Farben beider Fassungen aus packages/core/colors.js (was theme.js in der App als #followupTheme setzt), auf .fu-embed. */
function colorCss() {
  const vm = require('node:vm');
  const box = { console };
  box.window = box; box.globalThis = box;
  vm.createContext(box);
  for (const f of [path.join(NONOTES, 'packages/core/i18n.js'), path.join(NONOTES, 'packages/core/palette.js'), path.join(ROOT, 'packages/core/rules.js'), path.join(ROOT, 'packages/core/colors.js')]) {
    vm.runInContext(fs.readFileSync(f, 'utf8'), box, { filename: f });
  }
  return box.FollowUpColors.baseCss(box.NoNotesPalette).replace(/:root(\[[^\]]*\])/g, `:where(${SCOPE}$1)`);
}

// ---------- Ausgabe ----------

function build(version) {
  const editor = editorPackage();
  const rel = abs => path.relative(ROOT, abs).split(path.sep).join('/').replace(/^node_modules\//, '');
  const header = `/* FollowUp ${version} – eingebettete Board-Ansicht (docs/EMBED.md). Von tools/embed.cjs erzeugt, nicht von Hand ändern.\n` +
    `   Enthält: FollowUp (MIT), den Kern NoNotes (Sprachen, Palette) und das Paket nonotes-editor ${editor.version} (MIT); Lizenzen in LICENSE,\n` +
    `   NOTICE und nonotes-editor-LICENSE.txt neben dieser Datei. */\n`;
  const js = header + `globalThis.FOLLOWUP_EMBED_VERSION = ${JSON.stringify(version)};\n` +
    scripts(editor).map(abs => `\n/* ---- ${rel(abs)} ---- */\n` + fs.readFileSync(abs, 'utf8').replace(/\s+$/, '') + '\n').join('');
  const sheets = [path.join(NONOTES, 'packages/ui/app.css'), ...editor.styles.map(x => x.file), path.join(ROOT, 'packages/ui/board.css')];
  const css = `/* FollowUp ${version} – Stylesheet der eingebetteten Board-Ansicht, nur innerhalb von .fu-embed. Von tools/embed.cjs erzeugt. */\n` +
    sheets.map(abs => `\n/* ---- ${rel(abs)} ---- */\n` + scopeCss(fs.readFileSync(abs, 'utf8'))).join('') +
    `\n/* ---- packages/core/colors.js: Grundfarben, Farben der Spalten, Bahnen und Karten je Fassung ---- */\n` + colorCss() +
    `\n/* ---- eingebettet ---- */\n` +
    `.fu-embed { display: flex; flex-direction: column; min-height: 0; position: relative; }\n` +
    `.fu-embed > .board { flex: 1; min-height: 0; }\n` +
    `.fu-embed > .fu-embed-status { position: absolute; left: 12px; bottom: 8px; max-width: calc(100% - 24px); font-size: 13px; padding: 2px 10px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border); color: var(--text); pointer-events: none; }\n` +
    `.fu-embed > .fu-embed-status:empty { display: none; }\n` +
    `.fu-embed > .toasts { position: absolute; left: 14px; bottom: 14px; }\n` +
    `.fu-embed > .fu-embed-status[data-kind="error"] { color: var(--danger); border-color: var(--danger); }\n`;
  const files = {
    'followup-embed.js': js,
    'followup-embed.css': css,
    'LICENSE': fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8'),
    'NOTICE': fs.readFileSync(path.join(ROOT, 'NOTICE'), 'utf8'),
    'nonotes-editor-LICENSE.txt': fs.readFileSync(path.join(editor.root, 'LICENSE'), 'utf8'),
    'README.md': `# FollowUp – eingebettet\n\nVon \`tools/embed.cjs\` erzeugt (FollowUp ${version}). Einbinden, Optionen und Backend: \`docs/EMBED.md\` im Repository.\n\n` +
      '```html\n<link rel="stylesheet" href="followup-embed.css">\n<script src="followup-embed.js"></script>\n<script>\n' +
      '  const view = FollowUpEmbed.mount(document.getElementById(\'board\'), { backend: meinBackend });\n</script>\n```\n',
  };
  return files;
}

function main() {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const outArg = argv.indexOf('--out');
  const out = path.resolve(ROOT, outArg >= 0 ? argv[outArg + 1] : 'embed');
  const version = 'v' + JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const files = build(version);
  if (check) {
    const stale = Object.entries(files).filter(([f, text]) => { const p = path.join(out, f); return !fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== text; }).map(([f]) => f);
    if (stale.length) { console.error(`embed/ ist nicht aktuell (${stale.join(', ')}): npm run embed`); process.exit(1); }
    console.log('embed/ ist aktuell.');
    return;
  }
  fs.mkdirSync(out, { recursive: true });
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(out, f), text);
  const kb = f => Math.round(Buffer.byteLength(files[f]) / 1024);
  console.log(`Eingebettet: ${path.relative(ROOT, out)} (FollowUp ${version}, followup-embed.js ${kb('followup-embed.js')} KB, followup-embed.css ${kb('followup-embed.css')} KB)`);
}

module.exports = { scopeCss, scopeSelector };
if (require.main === module) {
  try { main(); } catch (e) { console.error('Einbetten fehlgeschlagen:', e.message); process.exit(1); }
}
