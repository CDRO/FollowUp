#!/usr/bin/env node
/* FollowUp – Tests im Browser gegen das gebaute dist/FollowUp über file:// (Playwright, Chromium).
   FOLLOWUP_CHROMIUM=/pfad/zu/chrome nutzt ein vorhandenes Chromium. Jeder Abschnitt hat einen frischen Browser-Kontext. */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { ROOT, assert, section, run } = require('./lib.cjs');

const INDEX = path.join(ROOT, 'dist', 'FollowUp', 'index.html');
const URL = pathToFileURL(INDEX).href;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'followup-test-'));

// Board-Dateien für die Tests entstehen in Node mit derselben Datenschicht.
globalThis.window = globalThis;
for (const f of ['vendor/nonotes/packages/core/i18n.js', 'packages/core/rules.js', 'packages/data/db.js']) require(path.join(ROOT, f));
const initSqlJs = require(path.join(ROOT, 'vendor/nonotes/vendor/sql.js/sql-asm.js'));
const DB = globalThis.FollowUpDB;
let SQL;
let browser;

/** Schreibt eine Board-Datei: columns = [{ name, wipLimit, isDone, cards: [Titel] }]. */
function boardFile(fileName, name, columns, wipMode) {
  const db = DB.create(SQL, { name });
  for (const c of columns) {
    const col = DB.createColumn(db, c);
    for (const title of c.cards || []) DB.createCard(db, col.id, { title });
  }
  if (wipMode) DB.setWipMode(db, wipMode);
  const file = path.join(TMP, fileName);
  fs.writeFileSync(file, Buffer.from(DB.exportBytes(db)));
  db.close();
  return file;
}

/** Die File System Access API im Speicher: window.__fs.files[name] = { bytes, modified }, .next nennt die Datei des nächsten
    Dialogs, .writes zählt, .writeOutside(name, bytes) spielt ein anderes Programm. Solche Handles lassen sich nicht in
    IndexedDB merken; die Seite behält sie für die Sitzung. */
function fileSystemStub() {
  const fsx = { files: {}, next: 'Board.sqlite', writes: 0, seq: 1 };
  window.__fs = fsx;
  const handles = {};
  const handle = name => handles[name] || (handles[name] = {
    kind: 'file', name,
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    getFile: async () => { const f = fsx.files[name] || { bytes: new Uint8Array(), modified: 0 }; return new File([f.bytes], name, { lastModified: f.modified }); },
    createWritable: async () => {
      const chunks = [];
      return {
        write: async d => { chunks.push(new Uint8Array(d)); },
        close: async () => {
          const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
          let o = 0;
          for (const c of chunks) { out.set(c, o); o += c.length; }
          fsx.files[name] = { bytes: out, modified: ++fsx.seq * 1000 };
          fsx.writes++;
        },
        abort: async () => {},
      };
    },
  });
  fsx.writeOutside = (name, bytes) => { fsx.files[name] = { bytes: new Uint8Array(bytes), modified: ++fsx.seq * 1000 }; };
  window.showSaveFilePicker = async o => handle(fsx.next || o.suggestedName);
  window.showOpenFilePicker = async () => [handle(fsx.next)];
}

async function open(options) {
  const o = options || {};
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: o.locale || 'de-CH', acceptDownloads: true });
  if (o.files) await context.addInitScript(fileSystemStub);
  else await context.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await ready(page);
  return { context, page, errors, close: async () => { assert.deepEqual(errors, [], 'Fehler in der Konsole'); await context.close(); } };
}

async function ready(page) {
  await page.waitForFunction(() => document.body.dataset.ready !== 'false');
  assert.equal(await page.evaluate(() => document.body.dataset.ready), 'true', await page.locator('#bootErrorText').textContent());
}
const saved = page => page.waitForFunction(() => document.body.dataset.saved === 'true');
const status = page => page.locator('#status').textContent();

/** Das Board, wie man es sieht: [{ name, wip, state, cards: [Titel] }]. */
const seen = page => page.evaluate(() => [...document.querySelectorAll('.column')].map(c => ({
  name: c.querySelector('.column-name').textContent,
  wip: c.querySelector('.wip').textContent,
  state: c.dataset.wipState,
  cards: [...c.querySelectorAll('.card-title')].map(x => x.textContent),
})));
const short = async page => Object.fromEntries((await seen(page)).map(c => [c.name, c.cards]));
const column = (page, name) => page.locator('.column', { has: page.locator('.column-name', { hasText: new RegExp(`^${name}$`) }) });
const card = (page, title) => page.locator('.card', { hasText: title });
const dialog = page => page.locator('dialog[open]').last();

async function addCard(page, col, title) {
  const input = column(page, col).locator('.add-card input');
  await input.fill(title);
  await input.press('Enter');
  await card(page, title).waitFor();
}

async function addColumn(page, name, wip, done) {
  await page.click('#addColumnBtn');
  const d = dialog(page);
  await d.locator('input[name=name]').fill(name);
  if (wip != null) await d.locator('input[name=wip]').fill(String(wip));
  if (done) await d.locator('input[name=done]').check();
  await d.locator('button[type=submit]').click();
  await column(page, name).waitFor();
}

async function columnMenu(page, col, item) {
  await column(page, col).locator('.column-head .column-menu-btn').click();
  await page.locator('.popup-menu button', { hasText: item }).click();
}

/** Wählt im nächsten Dateidialog (gewöhnliches Dateifeld) diese Datei. */
async function choose(page, file, trigger) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), trigger()]);
  await chooser.setFiles(file);
}

const menu = async (page, id) => { await page.click('#menuBtn'); await page.click('#' + id); };

// ---------- Abschnitte ----------

section('Start: leeres Board, einfaches Kanban, Karten, bleibt nach dem Neuladen', async () => {
  const s = await open();
  const { page } = s;
  assert.equal(await page.locator('.empty-state h2').textContent(), 'Dieses Board hat noch keine Spalten.');
  assert.equal(await page.locator('#boardName').textContent(), 'Unbenanntes Board');
  assert.match(await page.locator('#version').textContent(), /^v\d+\.\d+\.\d+/);
  await page.click('#emptySimpleBtn');
  assert.deepEqual((await seen(page)).map(c => [c.name, c.wip, c.state]), [['Zu erledigen', '0', 'none'], ['In Arbeit', '0 / 3', 'ok'], ['Erledigt', '0', 'none']]);
  await addCard(page, 'Zu erledigen', 'Offerte schreiben');
  // die Todo-Liste: nach Enter bleibt der Fokus im Feld, die nächste Karte folgt sofort
  await page.keyboard.type('Rechnung prüfen');
  await page.keyboard.press('Enter');
  await card(page, 'Rechnung prüfen').waitFor();
  assert.deepEqual(await short(page), { 'Zu erledigen': ['Offerte schreiben', 'Rechnung prüfen'], 'In Arbeit': [], 'Erledigt': [] });
  assert.equal(await page.locator('#counts').textContent(), '3 Spalten · 2 Karten');
  await saved(page);
  assert.equal(await status(page), 'Gespeichert');
  assert.equal(await page.locator('#storageInfo .label').textContent(), 'Nur in diesem Browser');

  await page.reload();
  await ready(page);
  assert.deepEqual(await short(page), { 'Zu erledigen': ['Offerte schreiben', 'Rechnung prüfen'], 'In Arbeit': [], 'Erledigt': [] });
  await s.close();
});

section('Spalten: anlegen, bearbeiten, ordnen, löschen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptyColumnBtn');
  let d = dialog(page);
  await d.locator('button[type=submit]').click(); // ohne Namen
  assert.equal(await d.locator('.form-error').textContent(), 'Bitte einen Namen eingeben.');
  await d.locator('input[name=name]').fill('Backlog');
  await d.locator('input[name=wip]').fill('0');
  await d.locator('button[type=submit]').click();
  assert.match(await d.locator('.form-error').textContent(), /WIP-Limite/);
  await d.locator('input[name=wip]').fill('');
  await d.locator('button[type=submit]').click();
  await column(page, 'Backlog').waitFor();
  await addColumn(page, 'Umsetzung', 2);
  await addColumn(page, 'Fertig', null, true);
  assert.deepEqual((await seen(page)).map(c => `${c.name} ${c.wip}`), ['Backlog 0', 'Umsetzung 0 / 2', 'Fertig 0']);
  assert.equal(await column(page, 'Fertig').locator('.done-mark').count(), 1);

  await columnMenu(page, 'Umsetzung', 'Bearbeiten');
  d = dialog(page);
  await d.locator('input[name=name]').fill('In Arbeit');
  await d.locator('input[name=wip]').fill('4');
  await d.locator('button[type=submit]').click();
  await column(page, 'In Arbeit').waitFor();
  assert.equal((await seen(page))[1].wip, '0 / 4');

  await columnMenu(page, 'Fertig', 'Nach links');
  assert.deepEqual((await seen(page)).map(c => c.name), ['Backlog', 'Fertig', 'In Arbeit']);
  await columnMenu(page, 'Backlog', 'Nach rechts');
  assert.deepEqual((await seen(page)).map(c => c.name), ['Fertig', 'Backlog', 'In Arbeit']);
  // ziehen: «Fertig» ganz nach rechts
  await column(page, 'Fertig').locator('.column-head').dragTo(column(page, 'In Arbeit'), { targetPosition: { x: 280, y: 20 } });
  await page.waitForFunction(() => document.querySelector('.column:last-child .column-name').textContent === 'Fertig');
  assert.deepEqual((await seen(page)).map(c => c.name), ['Backlog', 'In Arbeit', 'Fertig']);

  await addCard(page, 'Backlog', 'eins');
  await addCard(page, 'Backlog', 'zwei');
  await columnMenu(page, 'Backlog', 'Löschen');
  d = dialog(page);
  assert.match(await d.locator('.dialog-lead').textContent(), /enthält 2 Karten/);
  await d.locator('select[name=target]').selectOption({ label: 'Fertig' });
  await d.locator('button[type=submit]').click();
  await column(page, 'Backlog').waitFor({ state: 'detached' });
  assert.deepEqual(await short(page), { 'In Arbeit': [], 'Fertig': ['eins', 'zwei'] });
  await columnMenu(page, 'In Arbeit', 'Löschen'); // leer: nur eine Frage
  await dialog(page).locator('button[type=submit]').click();
  await column(page, 'In Arbeit').waitFor({ state: 'detached' });
  assert.deepEqual((await seen(page)).map(c => c.name), ['Fertig']);
  await s.close();
});

section('Karten: öffnen, ändern, ziehen, Tastatur, löschen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  for (const title of ['a', 'b', 'c']) await addCard(page, 'Zu erledigen', title);

  await card(page, 'b').click();
  let d = dialog(page);
  await d.locator('input[name=title]').fill('b neu');
  await d.locator('.nn-editor textarea').first().fill('Erste Zeile\nZweite Zeile');
  await d.locator('select[name=column]').selectOption({ label: 'In Arbeit' });
  await d.locator('button[type=submit]').click();
  await column(page, 'In Arbeit').locator('.card', { hasText: 'b neu' }).waitFor();
  assert.equal(await card(page, 'b neu').locator('.card-text').textContent(), 'Erste Zeile');
  assert.deepEqual(await short(page), { 'Zu erledigen': ['a', 'c'], 'In Arbeit': ['b neu'], 'Erledigt': [] });
  assert.ok(await card(page, 'b neu').evaluate(n => n === document.activeElement), 'der Fokus steht wieder auf der Karte');

  // ziehen: «a» nach «In Arbeit»; über der oberen Hälfte von «b neu» losgelassen kommt sie davor
  await card(page, 'a').dragTo(card(page, 'b neu'), { targetPosition: { x: 40, y: 4 } });
  await page.waitForFunction(() => document.querySelectorAll('.column:nth-child(2) .card').length === 2);
  assert.deepEqual(await short(page), { 'Zu erledigen': ['c'], 'In Arbeit': ['a', 'b neu'], 'Erledigt': [] });
  // ziehen in eine leere Spalte
  await card(page, 'c').dragTo(column(page, 'Erledigt').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.column:nth-child(3) .card').length === 1);

  // Tastatur: Alt+Pfeile verschieben, der Fokus bleibt auf der Karte
  await card(page, 'a').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await page.waitForFunction(() => document.querySelector('.column:nth-child(2) .card:last-child .card-title').textContent === 'a');
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForFunction(() => document.querySelectorAll('.column:nth-child(3) .card').length === 2);
  assert.deepEqual(await short(page), { 'Zu erledigen': [], 'In Arbeit': ['b neu'], 'Erledigt': ['c', 'a'] });
  assert.equal(await page.evaluate(() => document.activeElement.querySelector('.card-title').textContent), 'a');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement.querySelector('.card-title').textContent), 'c');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.querySelector('.card-title').textContent), 'b neu');

  // löschen: Entf fragt, Enter öffnet und löscht über den Dialog
  await page.keyboard.press('Delete');
  await dialog(page).locator('button[type=submit]').click();
  await card(page, 'b neu').waitFor({ state: 'detached' });
  await card(page, 'c').focus();
  await page.keyboard.press('Enter');
  await dialog(page).locator('button', { hasText: 'Löschen…' }).click();
  await dialog(page).locator('button[type=submit]').click();
  await card(page, 'c').waitFor({ state: 'detached' });
  assert.deepEqual(await short(page), { 'Zu erledigen': [], 'In Arbeit': [], 'Erledigt': ['a'] });

  // N: neue Karte in der ersten Spalte; Titel nie als Markup
  await page.keyboard.press('Escape');
  await page.locator('#board').click({ position: { x: 1200, y: 600 } });
  await page.keyboard.press('n');
  await page.keyboard.type('<img src=x onerror=alert(1)> <b>fett</b>');
  await page.keyboard.press('Enter');
  await page.locator('.column:first-child .card').waitFor();
  assert.equal(await page.locator('.card img, .card b').count(), 0);
  await s.close();
});

section('WIP-Limiten: hinweisen und durchsetzen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await columnMenu(page, 'In Arbeit', 'Bearbeiten');
  await dialog(page).locator('input[name=wip]').fill('2');
  await dialog(page).locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('.column:nth-child(2) .wip').textContent === '0 / 2');
  for (const title of ['a', 'b']) await addCard(page, 'In Arbeit', title);
  assert.deepEqual((await seen(page))[1], { name: 'In Arbeit', wip: '2 / 2', state: 'full', cards: ['a', 'b'] });
  await addCard(page, 'In Arbeit', 'c'); // hinweisen: geht, die Spalte wird rot
  assert.equal((await seen(page))[1].state, 'over');
  assert.equal((await seen(page))[1].wip, '3 / 2');
  assert.match(await column(page, 'In Arbeit').locator('.wip').getAttribute('title'), /überschritten/);

  await menu(page, 'settingsBtn');
  let d = dialog(page);
  await d.locator('input[name=name]').fill('Mein Board');
  await d.locator('input[value=block]').check();
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Mein Board');
  assert.equal(await page.title(), 'Mein Board – FollowUp');

  // durchsetzen: anlegen abgelehnt, die Eingabe bleibt stehen
  const input = column(page, 'In Arbeit').locator('.add-card input');
  await input.fill('d');
  await input.press('Enter');
  await page.waitForFunction(() => document.getElementById('status').dataset.state === 'error');
  assert.equal(await status(page), 'Die Spalte «In Arbeit» ist voll (WIP-Limite 2).');
  assert.equal(await column(page, 'In Arbeit').locator('.add-card input').inputValue(), 'd');
  // hineinziehen abgelehnt, hinaus geht
  await addCard(page, 'Zu erledigen', 'x');
  await card(page, 'x').dragTo(column(page, 'In Arbeit').locator('.cards'));
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('ist voll'));
  assert.deepEqual((await short(page))['Zu erledigen'], ['x']);
  await card(page, 'a').dragTo(column(page, 'Erledigt').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.column:nth-child(3) .card').length === 1);
  await card(page, 'b').dragTo(column(page, 'Erledigt').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.column:nth-child(3) .card').length === 2);
  // im Dialog: die Limite lehnt ab, der Dialog bleibt offen
  await card(page, 'x').dragTo(column(page, 'In Arbeit').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.column:nth-child(2) .card').length === 2);
  await card(page, 'a').click();
  d = dialog(page);
  await d.locator('select[name=column]').selectOption({ label: 'In Arbeit' });
  await d.locator('button[type=submit]').click();
  assert.equal(await d.locator('.form-error').textContent(), 'Die Spalte «In Arbeit» ist voll (WIP-Limite 2).');
  await d.locator('button', { hasText: 'Abbrechen' }).click();
  await s.close();
});

section('Unterteilte Spalte: zwei Unterstatus unter einem Kopf', async () => {
  const vorlage = boardFile('Vorlage-Sub.sqlite', 'Vorlage', [{ name: 'Eingang' }, { name: 'Doing', wipLimit: 4 }, { name: 'Fertig', isDone: true }]);
  { // die Vorlage bekommt ihre Unterteilung über die Datenschicht
    const db = DB.open(SQL, new Uint8Array(fs.readFileSync(vorlage)));
    DB.splitColumn(db, DB.getBoard(db).columns[1].id, [{ name: 'In Progress', wipLimit: 2 }, { name: 'Ready' }]);
    fs.writeFileSync(vorlage, Buffer.from(DB.exportBytes(db)));
    db.close();
  }
  const s = await open();
  const { page } = s;
  const sub = name => page.locator('.subcolumn', { has: page.locator('.sub-name', { hasText: new RegExp(`^${name}$`) }) });
  const subs = () => page.evaluate(() => [...document.querySelectorAll('.subcolumn')].map(n => ({
    name: n.querySelector('.sub-name').textContent, wip: n.querySelector('.wip').textContent, state: n.dataset.wipState,
    cards: [...n.querySelectorAll('.card-title')].map(x => x.textContent) })));
  await page.click('#emptySimpleBtn');
  for (const t of ['a', 'b']) await addCard(page, 'In Arbeit', t);
  await addCard(page, 'Zu erledigen', 'x');

  // unterteilen: Namen und Limiten je Unterstatus; die Karten kommen in den linken
  await columnMenu(page, 'In Arbeit', 'Unterteilen');
  let d = dialog(page);
  assert.match(await d.locator('.dialog-lead').textContent(), /Ihre 2 Karten kommen in den linken/);
  assert.deepEqual([await d.locator('input[name=nameA]').inputValue(), await d.locator('input[name=nameB]').inputValue()], ['In Arbeit', 'Bereit']);
  await d.locator('input[name=nameA]').fill('In Progress');
  await d.locator('input[name=nameB]').fill('');
  await d.locator('button[type=submit]').click();
  assert.equal(await d.locator('.form-error').textContent(), 'Bitte einen Namen eingeben.');
  await d.locator('input[name=nameB]').fill('Ready');
  await d.locator('input[name=wipA]').fill('2');
  await d.locator('button[type=submit]').click();
  await sub('Ready').waitFor();
  assert.deepEqual(await subs(), [{ name: 'In Progress', wip: '2 / 2', state: 'full', cards: ['a', 'b'] }, { name: 'Ready', wip: '0', state: 'none', cards: [] }]);
  assert.deepEqual((await seen(page)).map(c => `${c.name} ${c.wip}`), ['Zu erledigen 1', 'In Arbeit 2 / 3', 'Erledigt 0'], 'der Kopf zählt beide Unterstatus');
  assert.equal(await page.locator('#counts').textContent(), '3 Spalten · 3 Karten');

  // optisch: beide unter einem Kopf, nebeneinander, getrennt durch eine gestrichelte senkrechte Linie
  const look = await page.evaluate(() => {
    const col = document.querySelector('.column-split');
    const [l, r] = [...col.querySelectorAll('.subcolumn')].map(n => n.getBoundingClientRect());
    const head = col.querySelector('.column-head').getBoundingClientRect();
    const plain = document.querySelector('.column:not(.column-split)').getBoundingClientRect();
    const cs = getComputedStyle(col.querySelector('.subcolumns'), '::before'); // die Trennlinie: gerade, in der Mitte, von oben bis unten
    const box = col.querySelector('.subcolumns').getBoundingClientRect();
    return { below: l.top >= head.bottom - 1 && r.top >= head.bottom - 1, side: Math.abs(l.top - r.top) < 1 && r.left >= l.right - 1,
      inside: l.left >= head.left - 1 && r.right <= head.right + 1, double: Math.round(col.getBoundingClientRect().width / plain.width),
      line: [cs.borderLeftStyle, parseFloat(cs.borderLeftWidth) > 0, Math.abs(parseFloat(cs.left) - box.width / 2) < 1, parseFloat(cs.height) > box.height - 20] };
  });
  assert.deepEqual(look, { below: true, side: true, inside: true, double: 2, line: ['dashed', true, true, true] });

  // Karten: anlegen im Unterstatus, ziehen zwischen den Unterstatus und von aussen, Tastatur über alle Bahnen
  const input = sub('Ready').locator('.add-card input');
  await input.fill('r');
  await input.press('Enter');
  await sub('Ready').locator('.card', { hasText: 'r' }).waitFor();
  await card(page, 'a').dragTo(sub('Ready').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.subcolumn:nth-child(2) .card').length === 2);
  await card(page, 'x').dragTo(sub('In Progress').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.subcolumn:nth-child(1) .card').length === 2);
  assert.deepEqual((await subs()).map(x => [x.name, x.wip, x.state, x.cards]), [['In Progress', '2 / 2', 'full', ['b', 'x']], ['Ready', '2', 'none', ['r', 'a']]]);
  assert.deepEqual((await seen(page))[1], { name: 'In Arbeit', wip: '4 / 3', state: 'over', cards: ['b', 'x', 'r', 'a'] });
  await card(page, 'x').focus();
  await page.keyboard.press('Alt+ArrowLeft');  // In Progress → Zu erledigen
  await page.waitForFunction(() => document.querySelectorAll('.column:first-child .card').length === 1);
  await page.keyboard.press('Alt+ArrowRight'); // zurück in den linken Unterstatus
  await page.keyboard.press('Alt+ArrowRight'); // weiter in den rechten
  await page.waitForFunction(() => document.querySelectorAll('.subcolumn:nth-child(2) .card').length === 3);
  await page.keyboard.press('Alt+ArrowRight'); // und in die nächste Spalte
  await page.waitForFunction(() => document.querySelectorAll('.column:last-child .card').length === 1);
  assert.equal(await page.evaluate(() => document.activeElement.querySelector('.card-title').textContent), 'x');

  // der Kartendialog nennt die Unterstatus mit ihrer Spalte
  await card(page, 'x').click();
  d = dialog(page);
  assert.deepEqual(await d.locator('select[name=column] option').allTextContents(), ['Zu erledigen', 'In Arbeit › In Progress', 'In Arbeit › Ready', 'Erledigt']);
  await d.locator('select[name=column]').selectOption({ label: 'In Arbeit › In Progress' });
  await d.locator('button[type=submit]').click();
  await sub('In Progress').locator('.card', { hasText: 'x' }).waitFor();

  // Unterstatus bearbeiten (ohne «Erledigt-Spalte») und tauschen
  await sub('Ready').locator('.column-menu-btn').click();
  await page.locator('.popup-menu button', { hasText: 'Bearbeiten' }).click();
  d = dialog(page);
  assert.equal(await d.locator('h2').textContent(), 'Unterstatus bearbeiten');
  assert.equal(await d.locator('input[name=done]').count(), 0);
  await d.locator('input[name=wip]').fill('1');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('.subcolumn:nth-child(2) .wip').textContent === '2 / 1');
  assert.equal((await subs())[1].state, 'over');
  await sub('Ready').locator('.column-menu-btn').click();
  await page.locator('.popup-menu button', { hasText: 'Nach links' }).click();
  await page.waitForFunction(() => document.querySelector('.subcolumn:nth-child(1) .sub-name').textContent === 'Ready');
  assert.deepEqual((await seen(page)).map(c => c.name), ['Zu erledigen', 'In Arbeit', 'Erledigt']);

  // durchsetzen: der volle Unterstatus lehnt ab
  await menu(page, 'settingsBtn');
  await dialog(page).locator('input[value=block]').check();
  await dialog(page).locator('button[type=submit]').click();
  await addCard(page, 'Zu erledigen', 'y');
  await card(page, 'y').dragTo(sub('Ready').locator('.cards'));
  await page.waitForFunction(() => document.getElementById('status').dataset.state === 'error');
  assert.equal(await status(page), 'Die Spalte «In Arbeit › Ready» ist voll (WIP-Limite 1).');

  await saved(page);
  await page.reload();
  await ready(page);
  assert.deepEqual((await subs()).map(x => [x.name, x.cards]), [['Ready', ['r', 'a']], ['In Progress', ['b', 'x']]]);

  // Struktur übernehmen: jede Bahn wird zugeordnet, Ziele sind die Unterstatus der Vorlage
  await choose(page, vorlage, () => menu(page, 'structureBtn'));
  d = dialog(page);
  await d.locator('.map-table').waitFor();
  const rows = d.locator('.map-table tbody tr');
  assert.deepEqual(await rows.locator('th .map-name').allTextContents(), ['Zu erledigen', 'In Arbeit › Ready', 'In Arbeit › In Progress', 'Erledigt']);
  assert.deepEqual(await rows.nth(0).locator('option').allTextContents(), ['Bitte wählen…', 'Eingang', 'Doing › In Progress', 'Doing › Ready', 'Fertig']);
  // Vorschlag: gleicher Name des Unterstatus
  assert.deepEqual(await rows.locator('select').evaluateAll(list => list.map(x => x.selectedOptions[0].textContent)), ['Eingang', 'Doing › Ready', 'Doing › In Progress', 'Fertig']);
  assert.deepEqual(await d.locator('.structure-chips .chip').allTextContents(),
    ['Eingang · 1 Karte', 'Doing › In Progress · 2 Karten (höchstens 2)', 'Doing › Ready · 2 Karten', 'Fertig · 0 Karten']);
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('.column-split .column-name').textContent === 'Doing');
  assert.deepEqual((await subs()).map(x => [x.name, x.wip, x.cards]), [['In Progress', '2 / 2', ['b', 'x']], ['Ready', '2', ['r', 'a']]]);
  assert.deepEqual((await seen(page)).map(c => `${c.name} ${c.wip}`), ['Eingang 1', 'Doing 4 / 4', 'Fertig 0']);

  // aufheben: die Karten beider liegen wieder in der Spalte; löschen nimmt eine unterteilte Spalte samt Unterstatus
  await columnMenu(page, 'Doing', 'Unterteilung aufheben');
  await dialog(page).locator('button[type=submit]').click();
  await page.locator('.column-split').waitFor({ state: 'detached' });
  assert.deepEqual(await short(page), { 'Eingang': ['y'], 'Doing': ['b', 'x', 'r', 'a'], 'Fertig': [] });
  await columnMenu(page, 'Doing', 'Unterteilen');
  await dialog(page).locator('button[type=submit]').click();
  await page.locator('.column-split').waitFor();
  await columnMenu(page, 'Eingang', 'Löschen');
  d = dialog(page);
  assert.deepEqual(await d.locator('select[name=target] option').allTextContents(), ['Doing › In Arbeit', 'Doing › Bereit', 'Fertig']);
  await d.locator('select[name=target]').selectOption({ label: 'Doing › Bereit' });
  await d.locator('button[type=submit]').click();
  await column(page, 'Eingang').waitFor({ state: 'detached' });
  await columnMenu(page, 'Doing', 'Löschen');
  d = dialog(page);
  assert.deepEqual(await d.locator('select[name=target] option').allTextContents(), ['Fertig']);
  await d.locator('button[type=submit]').click();
  await page.locator('.column-split').waitFor({ state: 'detached' });
  assert.deepEqual(await short(page), { 'Fertig': ['b', 'x', 'r', 'a', 'y'] });
  await s.close();
});

section('Karte: Markdown-Editor, Checkliste im Text', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'Website');
  await card(page, 'Website').click();
  let d = dialog(page);
  // ohne Beschreibung beginnt der Editor im Schreiben; Toolleiste und Darstellungen des Pakets nonotes-editor sind da
  await d.locator('.nn-editor').waitFor();
  const body = d.locator('.nn-editor textarea').first();
  assert.ok(await body.isVisible());
  assert.ok(await d.locator('.nn-editor [data-cmd=bold]').isVisible());
  assert.ok(await d.locator('.nn-editor [data-cmd=wiki]').isHidden(), 'Verweise auf Notizen gibt es hier nicht');
  assert.equal(await d.locator('.checklist-progress').textContent(), 'Checkliste: eine Zeile «- [ ] Punkt» je Schritt');
  await body.fill('# Texte **neu**\n\nStartseite schreiben.\n\n- [x] Entwurf\n- [ ] Korrektur\n- [ ] Freigabe\n\n<script>window.__xss = 1</script> <img src=x onerror="window.__xss = 2">');
  assert.equal(await d.locator('.checklist-progress').textContent(), 'Checkliste: 1 von 3 erledigt');
  await d.locator('button[type=submit]').click();
  await page.locator('.card-checklist').waitFor();
  assert.equal(await page.locator('.card-checklist').textContent(), '☑ 1/3');
  assert.equal(await card(page, 'Website').locator('.card-text').textContent(), 'Texte neu', 'die Karte zeigt die erste Textzeile ohne Markdown-Zeichen');

  // mit Beschreibung öffnet die Vorschau: gezeichnetes Markdown, die Punkte lassen sich abhaken
  await card(page, 'Website').click();
  d = dialog(page);
  const preview = d.locator('.nn-editor .preview, .nn-editor .md').first();
  await d.locator('.nn-editor h1').waitFor();
  assert.equal(await d.locator('.nn-editor h1').textContent(), 'Texte neu');
  assert.equal(await d.locator('.nn-editor h1 strong').textContent(), 'neu');
  assert.equal(await d.locator('.nn-editor script, .nn-editor img[onerror]').count(), 0, 'Markdown wird sicher gezeichnet');
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  const boxes = d.locator('.nn-editor li.task input[type=checkbox]');
  assert.equal(await boxes.count(), 3);
  assert.deepEqual(await boxes.evaluateAll(list => list.map(x => x.checked)), [true, false, false]);
  await boxes.nth(1).check();
  await page.waitForFunction(() => document.querySelector('.checklist-progress').textContent === 'Checkliste: 2 von 3 erledigt');
  void preview;

  // Esc mit Änderungen: erst fragen, nichts geht ungefragt verloren
  await page.keyboard.press('Escape');
  const ask = dialog(page);
  assert.equal(await ask.locator('.dialog-lead').textContent(), 'Die Änderungen verwerfen?');
  await ask.locator('button', { hasText: 'Abbrechen' }).click();
  assert.equal(await page.locator('dialog[open].card-dialog').count(), 1, 'der Kartendialog ist noch da');
  await page.locator('dialog[open].card-dialog button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('.card-checklist').textContent === '☑ 2/3');
  assert.equal(await page.locator('.card-checklist').getAttribute('data-done'), 'false');
  assert.equal(await page.locator('.nn-editor').count(), 0, 'der Editor ist abgebaut');

  await saved(page);
  await page.reload();
  await ready(page);
  assert.equal(await page.locator('.card-checklist').textContent(), '☑ 2/3');
  await s.close();
});

section('Verträge zum Übergang: geprüfte Regeln und bestätigte Punkte', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'a');
  await addCard(page, 'Zu erledigen', 'b');

  // Vertrag der Spalte «In Arbeit»: Beschreibung nötig; «Erledigt»: Checkliste erledigt und zwei Punkte zum Bestätigen
  await columnMenu(page, 'In Arbeit', 'Vertrag');
  let d = dialog(page);
  assert.equal(await d.locator('h2').textContent(), 'Vertrag von «In Arbeit»');
  await d.locator('input[value=description]').check();
  await d.locator('button[type=submit]').click();
  await column(page, 'In Arbeit').locator('.contract-mark').waitFor();
  assert.equal(await column(page, 'In Arbeit').locator('.contract-mark').getAttribute('title'), 'Vertrag: Die Karte hat eine Beschreibung');
  await columnMenu(page, 'Erledigt', 'Vertrag');
  d = dialog(page);
  await d.locator('input[value=checklist_done]').check();
  await d.locator('textarea[name=confirm]').fill('Abgenommen\n\n  Dokumentiert  ');
  await d.locator('button[type=submit]').click();
  await column(page, 'Erledigt').locator('.contract-mark').waitFor();
  assert.equal(await column(page, 'Erledigt').locator('.contract-mark').getAttribute('title'), 'Vertrag: Alle Punkte der Checkliste sind erledigt · Abgenommen · Dokumentiert');

  // nicht erfüllt: die Karte bleibt, die Statusleiste nennt den Grund (ziehen und Tastatur)
  await card(page, 'a').dragTo(column(page, 'In Arbeit').locator('.cards'));
  await page.waitForFunction(() => document.getElementById('status').dataset.state === 'error');
  assert.equal(await status(page), 'Vertrag von «In Arbeit»: Die Karte braucht eine Beschreibung.');
  assert.deepEqual(await short(page), { 'Zu erledigen': ['a', 'b'], 'In Arbeit': [], 'Erledigt': [] });
  await card(page, 'b').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('braucht eine Beschreibung'));
  assert.deepEqual((await short(page))['Zu erledigen'], ['a', 'b']);

  // im Kartendialog: beschreiben und in einem Zug verschieben – der Vertrag prüft die Karte, wie sie gespeichert wird
  await card(page, 'a').click();
  d = dialog(page);
  await d.locator('.nn-editor textarea').first().fill('Text dazu\n- [ ] ein Punkt');
  await d.locator('select[name=column]').selectOption({ label: 'In Arbeit' });
  await d.locator('button[type=submit]').click();
  await column(page, 'In Arbeit').locator('.card', { hasText: 'a' }).waitFor();

  // «Erledigt»: erst die Checkliste, dann die Punkte bestätigen
  await card(page, 'a').dragTo(column(page, 'Erledigt').locator('.cards'));
  await page.waitForFunction(() => document.getElementById('status').textContent === 'Vertrag von «Erledigt»: Alle Punkte der Checkliste müssen erledigt sein.');
  await card(page, 'a').click();
  d = dialog(page);
  await d.locator('.nn-editor li.task input[type=checkbox]').check();
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('.card-checklist').dataset.done === 'true');
  await card(page, 'a').dragTo(column(page, 'Erledigt').locator('.cards'));
  d = dialog(page);
  await d.locator('.contract-list').waitFor();
  assert.equal(await d.locator('h2').textContent(), 'Vertrag von «Erledigt»');
  assert.deepEqual(await d.locator('.contract-list li').allTextContents(), ['✓ Alle Punkte der Checkliste sind erledigt', 'Abgenommen', 'Dokumentiert']);
  await d.locator('input[name=confirm]').first().check();
  await d.locator('button[type=submit]').click();
  assert.equal(await d.locator('.form-error').textContent(), 'Bitte jeden Punkt bestätigen.');
  assert.deepEqual((await short(page))['Erledigt'], []);
  await d.locator('button', { hasText: 'Abbrechen' }).click(); // abgebrochen: nichts verschoben
  assert.deepEqual((await short(page))['In Arbeit'], ['a']);
  await card(page, 'a').dragTo(column(page, 'Erledigt').locator('.cards'));
  d = dialog(page);
  for (const box of await d.locator('input[name=confirm]').all()) await box.check();
  await d.locator('button[type=submit]').click();
  await column(page, 'Erledigt').locator('.card', { hasText: 'a' }).waitFor();
  // zurück in eine Spalte ohne Vertrag geht frei; neue Karten entstehen überall
  await card(page, 'a').dragTo(column(page, 'Zu erledigen').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.column:first-child .card').length === 2);
  await addCard(page, 'Erledigt', 'direkt angelegt');

  // der Vertrag bleibt in der Datei, entfernen nimmt ihn weg
  await saved(page);
  await page.reload();
  await ready(page);
  assert.equal(await page.locator('.contract-mark').count(), 2);
  await column(page, 'In Arbeit').locator('.contract-mark').click(); // die Marke öffnet den Vertrag
  d = dialog(page);
  assert.ok(await d.locator('input[value=description]').isChecked());
  await d.locator('button', { hasText: 'Vertrag entfernen' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.contract-mark').length === 1);
  await card(page, 'b').dragTo(column(page, 'In Arbeit').locator('.cards'));
  await column(page, 'In Arbeit').locator('.card', { hasText: 'b' }).waitFor();
  await s.close();
});

section('Das eigene Kanban bauen: mitgelieferte Strukturen, Board-Check, Struktur ohne Karten', async () => {
  const s = await open();
  const { page } = s;
  // leeres Board: der Board-Check rät zum Anfang; die Galerie zeigt die Strukturen mit ihren Spalten
  await menu(page, 'reviewBtn');
  assert.deepEqual(await dialog(page).locator('.review-item').evaluateAll(list => list.map(x => x.dataset.code)), ['EMPTY']);
  await dialog(page).locator('button', { hasText: 'Schliessen' }).click();
  await page.click('#emptyTemplateBtn');
  let d = dialog(page);
  assert.deepEqual(await d.locator('.template-name').allTextContents(), ['Todo-Liste', 'Einfaches Kanban', 'Persönliche Planung', 'Kanban mit Puffer und Verträgen', 'Software-Entwicklung']);
  await d.locator('.template-option', { hasText: 'Todo-Liste' }).locator('input').check();
  await d.locator('button[type=submit]').click();
  await dialog(page).locator('button[type=submit]').click(); // ohne bestehende Spalten: nur bestätigen
  await column(page, 'Offen').waitFor();
  assert.deepEqual((await seen(page)).map(c => c.name), ['Offen', 'Erledigt']);
  for (const t of ['a', 'b', 'c']) await addCard(page, 'Offen', t);
  await addCard(page, 'Erledigt', 'd');

  // von der Todo-Liste zum Kanban mit Puffer: bestehende Spalten zuordnen, Unterstatus und Verträge kommen mit
  await menu(page, 'templateBtn');
  d = dialog(page);
  await d.locator('.template-option', { hasText: 'Kanban mit Puffer und Verträgen' }).locator('input').check();
  assert.match(await d.locator('.template-option', { hasText: 'Kanban mit Puffer' }).locator('.chip', { hasText: 'Umsetzung' }).textContent(), /In Arbeit ┊ Bereit zur Abnahme/);
  await d.locator('button[type=submit]').click();
  d = dialog(page);
  await d.locator('.map-table').waitFor();
  assert.equal(await d.locator('h2').textContent(), 'Struktur von «Kanban mit Puffer und Verträgen» übernehmen');
  const rows = d.locator('.map-table tbody tr');
  assert.deepEqual(await rows.locator('select').evaluateAll(list => list.map(x => x.selectedOptions[0].textContent)), ['Backlog', 'Erledigt']);
  await d.locator('button[type=submit]').click();
  await page.locator('.column-split').waitFor();
  assert.deepEqual((await seen(page)).map(c => `${c.name} ${c.wip}`), ['Backlog 3', 'Bereit 0 / 5', 'Umsetzung 0 / 4', 'Abnahme 0 / 2', 'Erledigt 1']);
  assert.deepEqual(await page.locator('.sub-name').allTextContents(), ['In Arbeit', 'Bereit zur Abnahme']);
  assert.equal(await page.locator('.contract-mark').count(), 3);
  // der Vertrag der Struktur gilt sofort
  await card(page, 'a').dragTo(column(page, 'Bereit').locator('.cards'));
  await page.waitForFunction(() => document.getElementById('status').textContent === 'Vertrag von «Bereit»: Die Karte braucht eine Beschreibung.');

  // Board-Check: nichts zu bemängeln; mit einer überfüllten Spalte eine Warnung
  await menu(page, 'reviewBtn');
  assert.deepEqual(await dialog(page).locator('.review-item').evaluateAll(list => list.map(x => x.dataset.code)), ['FINE']);
  await dialog(page).locator('button', { hasText: 'Schliessen' }).click();
  for (const t of ['x', 'y', 'z']) await addCard(page, 'Abnahme', t);
  await menu(page, 'reviewBtn');
  d = dialog(page);
  assert.deepEqual(await d.locator('.review-item').evaluateAll(list => list.map(x => [x.dataset.code, x.className.includes('review-warn')])), [['OVER', true]]);
  assert.match(await d.locator('.review-item').textContent(), /«Abnahme» ist über der WIP-Limite \(3 von 2\)/);
  await d.locator('button', { hasText: 'Schliessen' }).click();

  // Struktur ohne Karten herunterladen: eine Board-Datei als Vorlage
  const [download] = await Promise.all([page.waitForEvent('download'), menu(page, 'downloadStructureBtn')]);
  assert.equal(download.suggestedFilename(), 'Board (Struktur).sqlite');
  const file = path.join(TMP, 'Struktur.sqlite');
  await download.saveAs(file);
  const db = DB.open(SQL, new Uint8Array(fs.readFileSync(file)));
  assert.deepEqual(DB.counts(db), { columns: 5, cards: 0 });
  const structure = DB.getStructure(db);
  assert.deepEqual(structure.columns.map(c => [c.name, c.wipLimit, c.subs.map(x => x.name)]), [['Backlog', null, []], ['Bereit', 5, []], ['Umsetzung', 4, ['In Arbeit', 'Bereit zur Abnahme']], ['Abnahme', 2, []], ['Erledigt', null, []]]);
  assert.deepEqual(structure.columns[1].contract, { rules: ['description'], confirm: ['Klein genug für wenige Tage'] });
  db.close();

  // «Neues Board» bietet dieselben Strukturen
  await menu(page, 'newBoardBtn');
  d = dialog(page);
  assert.equal(await d.locator('.template-option').count(), 5);
  assert.ok(await d.locator('input[value=simple]').isChecked());
  await d.locator('input[name=name]').fill('Team');
  await d.locator('input[value=software]').check();
  await d.locator('button[type=submit]').click();
  await dialog(page).locator('button[type=submit]').click(); // das offene Board liegt nur im Browser
  await column(page, 'Analyse').waitFor();
  assert.deepEqual((await seen(page)).map(c => c.name), ['Backlog', 'Analyse', 'Entwicklung', 'Test', 'Ausgeliefert']);
  assert.equal(await page.locator('.column-split').count(), 2);
  await s.close();
});

section('Struktur übernehmen: leeres Board bekommt die Spalten, keine Karten', async () => {
  const vorlage = boardFile('Vorlage.sqlite', 'Team-Vorlage', [
    { name: 'Eingang', cards: ['fremd 1', 'fremd 2'] }, { name: 'Umsetzung', wipLimit: 2, cards: ['fremd 3'] }, { name: 'Abnahme', wipLimit: 1 }, { name: 'Fertig', isDone: true }], 'block');
  const before = fs.readFileSync(vorlage);
  const s = await open();
  const { page } = s;
  await choose(page, vorlage, () => page.click('#emptyStructureBtn'));
  const d = dialog(page);
  assert.equal(await d.locator('h2').textContent(), 'Struktur von «Team-Vorlage» übernehmen');
  assert.equal(await d.locator('.map-table').count(), 0, 'ohne bestehende Spalten keine Zuordnung');
  assert.deepEqual(await d.locator('.structure-chips .chip').allTextContents(), ['Eingang · 0 Karten', 'Umsetzung · 0 Karten (höchstens 2)', 'Abnahme · 0 Karten (höchstens 1)', 'Fertig · 0 Karten']);
  await d.locator('button[type=submit]').click();
  await column(page, 'Abnahme').waitFor();
  assert.deepEqual((await seen(page)).map(c => `${c.name} ${c.wip}`), ['Eingang 0', 'Umsetzung 0 / 2', 'Abnahme 0 / 1', 'Fertig 0']);
  assert.equal(await page.locator('.card').count(), 0, 'keine Karte des anderen Boards kommt mit');
  assert.equal(await status(page), 'Struktur übernommen: 4 Spalten, 0 Karten zugeordnet.');
  assert.equal(await page.locator('#boardName').textContent(), 'Unbenanntes Board', 'der eigene Name bleibt');
  assert.ok(before.equals(fs.readFileSync(vorlage)), 'die Quelldatei bleibt, wie sie ist');
  // der Umgang mit Limiten gehört zur Struktur: «durchsetzen» ist übernommen
  for (const t of ['eins']) await addCard(page, 'Abnahme', t);
  const input = column(page, 'Abnahme').locator('.add-card input');
  await input.fill('zwei');
  await input.press('Enter');
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('ist voll'));
  await s.close();
});

section('Struktur übernehmen: bestehende Spalten zuordnen', async () => {
  const vorlage = boardFile('Vorlage2.sqlite', 'Team-Vorlage', [
    { name: 'Eingang', cards: ['fremd'] }, { name: 'Umsetzung', wipLimit: 2 }, { name: 'Abnahme', wipLimit: 1 }, { name: 'Erledigt', isDone: true }]);
  const leer = boardFile('Leer.sqlite', 'Ohne Spalten', []);
  const fremd = path.join(TMP, 'fremd.sqlite');
  { const x = new SQL.Database(); x.run('CREATE TABLE notes (id INTEGER)'); fs.writeFileSync(fremd, Buffer.from(x.export())); x.close(); }
  const text = path.join(TMP, 'text.sqlite');
  fs.writeFileSync(text, 'kein SQLite '.repeat(40));

  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  for (const t of ['a', 'b']) await addCard(page, 'Zu erledigen', t);
  for (const t of ['c', 'd']) await addCard(page, 'In Arbeit', t);
  await addCard(page, 'Erledigt', 'e');
  const start = await short(page);

  // Dateien, die keine Struktur hergeben: Meldung, das Board bleibt
  for (const [file, message] of [[fremd, 'Diese SQLite-Datei stammt nicht von FollowUp.'], [text, 'Diese Datei ist keine SQLite-Datenbank.']]) {
    await choose(page, file, () => menu(page, 'structureBtn'));
    await page.waitForFunction(m => document.getElementById('status').textContent === m, message);
    assert.equal(await page.locator('dialog[open]').count(), 0);
  }
  await choose(page, leer, () => menu(page, 'structureBtn'));
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('keine Spalten'));
  assert.deepEqual(await short(page), start);

  await choose(page, vorlage, () => menu(page, 'structureBtn'));
  const d = dialog(page);
  await d.locator('.map-table').waitFor();
  const rows = d.locator('.map-table tbody tr');
  assert.deepEqual(await rows.locator('th .map-name').allTextContents(), ['Zu erledigen', 'In Arbeit', 'Erledigt']);
  assert.deepEqual(await rows.locator('th small').allTextContents(), ['2 Karten', '2 Karten', '1 Karte']);
  // Vorschlag: gleicher Name («Erledigt»), sonst dieselbe Stelle
  const chosen = () => rows.locator('select').evaluateAll(list => list.map(sel => sel.selectedOptions[0].textContent));
  assert.deepEqual(await chosen(), ['Eingang', 'Umsetzung', 'Erledigt']);
  const chips = () => d.locator('.structure-chips .chip').allTextContents();
  assert.deepEqual(await chips(), ['Eingang · 2 Karten', 'Umsetzung · 2 Karten (höchstens 2)', 'Abnahme · 0 Karten (höchstens 1)', 'Erledigt · 1 Karte']);

  // ohne vollständige Zuordnung keine Übernahme
  await rows.nth(1).locator('select').selectOption('');
  await d.locator('button[type=submit]').click();
  assert.equal(await d.locator('.form-error').textContent(), 'Bitte für die Spalte «In Arbeit» wählen, in welche neue Spalte ihre Karten kommen.');
  assert.deepEqual(await short(page), start, 'nichts geändert');

  // «Zu erledigen» und «In Arbeit» beide nach «Umsetzung»: die Vorschau zeigt die überfüllte Spalte
  await rows.nth(0).locator('select').selectOption({ label: 'Umsetzung' });
  await rows.nth(1).locator('select').selectOption({ label: 'Umsetzung' });
  assert.deepEqual(await chips(), ['Eingang · 0 Karten', 'Umsetzung · 4 Karten (höchstens 2)', 'Abnahme · 0 Karten (höchstens 1)', 'Erledigt · 1 Karte']);
  assert.equal(await d.locator('.chip-over').count(), 1);
  await d.locator('button[type=submit]').click();
  await column(page, 'Umsetzung').waitFor();
  assert.deepEqual(await short(page), { 'Eingang': [], 'Umsetzung': ['a', 'b', 'c', 'd'], 'Abnahme': [], 'Erledigt': ['e'] });
  assert.equal((await seen(page))[1].state, 'over');
  assert.equal(await status(page), 'Struktur übernommen: 4 Spalten, 5 Karten zugeordnet. Über der Limite: Umsetzung.');
  assert.ok(!(await page.locator('.card-title').allTextContents()).includes('fremd'), 'die Karte der Vorlage kommt nicht mit');

  await saved(page);
  await page.reload();
  await ready(page);
  assert.deepEqual(await short(page), { 'Eingang': [], 'Umsetzung': ['a', 'b', 'c', 'd'], 'Abnahme': [], 'Erledigt': ['e'] });
  await s.close();
});

section('Neues Board mit der Struktur eines anderen, Kopie herunterladen, Sicherungen', async () => {
  const vorlage = boardFile('Vorlage3.sqlite', 'Redaktion', [{ name: 'Idee', cards: ['fremd'] }, { name: 'Entwurf', wipLimit: 3 }, { name: 'Publiziert', isDone: true }]);
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'bleibt in der Sicherung');
  await saved(page);

  await menu(page, 'newBoardBtn');
  let d = dialog(page);
  await d.locator('input[name=name]').fill('Blog');
  await d.locator('input[value=file]').check();
  await d.locator('button[type=submit]').click();
  assert.equal(await d.locator('.form-error').textContent(), 'Bitte zuerst eine Board-Datei wählen.');
  await choose(page, vorlage, () => d.locator('button', { hasText: 'Board-Datei wählen' }).click());
  await d.locator('.structure-chosen .chip').first().waitFor();
  assert.deepEqual(await d.locator('.structure-chosen .chip').allTextContents(), ['Idee', 'Entwurf (höchstens 3)', 'Publiziert']);
  await d.locator('button[type=submit]').click();
  // das offene Board liegt nur im Browser: nicht ohne Frage ersetzen
  const ask = dialog(page);
  assert.match(await ask.locator('.dialog-lead').textContent(), /liegt nur in diesem Browser/);
  await ask.locator('button[type=submit]').click();
  await column(page, 'Entwurf').waitFor();
  assert.equal(await page.locator('#boardName').textContent(), 'Blog');
  assert.deepEqual(await short(page), { 'Idee': [], 'Entwurf': [], 'Publiziert': [] });
  await addCard(page, 'Idee', 'Erster Beitrag');
  await saved(page);

  // Kopie herunterladen: eine gültige Board-Datei mit genau diesem Board
  const [download] = await Promise.all([page.waitForEvent('download'), menu(page, 'downloadBtn')]);
  assert.equal(download.suggestedFilename(), 'Blog.sqlite');
  const copy = path.join(TMP, 'Blog-Kopie.sqlite');
  await download.saveAs(copy);
  const db = DB.open(SQL, new Uint8Array(fs.readFileSync(copy)));
  assert.equal(DB.getBoard(db).name, 'Blog');
  assert.deepEqual(DB.getBoard(db).columns.map(c => [c.name, c.cards.map(x => x.title)]), [['Idee', ['Erster Beitrag']], ['Entwurf', []], ['Publiziert', []]]);
  db.close();

  // die Sicherung des ersetzten Boards
  await menu(page, 'backupsBtn');
  await page.locator('.backup-list li').first().waitFor();
  d = dialog(page);
  assert.equal(await d.locator('.backup-list li').count(), 1);
  assert.match(await d.locator('.backup-list li span').textContent(), /vor einem neuen Board/);
  const [backup] = await Promise.all([page.waitForEvent('download'), d.locator('.backup-list button').click()]);
  const backupFile = path.join(TMP, 'Sicherung.sqlite');
  await backup.saveAs(backupFile);
  const old = DB.open(SQL, new Uint8Array(fs.readFileSync(backupFile)));
  assert.deepEqual(DB.getBoard(old).columns[0].cards.map(x => x.title), ['bleibt in der Sicherung']);
  old.close();
  await d.locator('button', { hasText: 'Schliessen' }).click();

  // ohne File System Access API: «Board-Datei öffnen…» liest über das Dateifeld
  assert.ok(await page.locator('#createFileBtn').isHidden());
  await choose(page, backupFile, () => menu(page, 'openFileBtn'));
  await dialog(page).locator('button[type=submit]').click(); // wieder: nur im Browser, ersetzen?
  await card(page, 'bleibt in der Sicherung').waitFor();
  await s.close();
});

section('Datei: anlegen, schreiben, von aussen geändert, Konflikt', async () => {
  const s = await open({ files: true });
  const { page } = s;
  const fileBoard = () => page.evaluate(() => Array.from(window.__fs.files['Board.sqlite'].bytes));
  const titlesIn = bytes => { const db = DB.open(SQL, new Uint8Array(bytes)); const out = DB.getBoard(db).columns.flatMap(c => c.cards.map(x => x.title)); db.close(); return out; };
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'eins');
  await page.locator('[data-banner=nofile]').waitFor(); // Hinweis: liegt nur im Browser
  await page.locator('[data-banner=nofile] button', { hasText: 'Board-Datei anlegen' }).click();
  await page.waitForFunction(() => document.querySelector('#storageInfo .label').textContent === 'Datei: Board.sqlite');
  assert.equal(await page.locator('[data-banner=nofile]').count(), 0);
  assert.deepEqual(titlesIn(await fileBoard()), ['eins']);

  await addCard(page, 'Zu erledigen', 'zwei');
  await saved(page);
  assert.deepEqual(titlesIn(await fileBoard()), ['eins', 'zwei'], 'jede Änderung steht in der Datei');

  // ein anderes Programm ändert die Datei: ohne eigene offene Änderungen still neu laden
  const outside = name => { const f = boardFile('aussen.sqlite', name, [{ name: 'Von aussen', cards: ['fremde Karte'] }]); return Array.from(fs.readFileSync(f)); };
  await page.evaluate(bytes => window.__fs.writeOutside('Board.sqlite', bytes), outside('Aussen'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await card(page, 'fremde Karte').waitFor();
  assert.equal(await page.locator('#boardName').textContent(), 'Aussen');

  // von aussen geändert und hier Ungespeichertes: nichts wird ungefragt überschrieben
  await page.evaluate(bytes => window.__fs.writeOutside('Board.sqlite', bytes), outside('Aussen 2'));
  const writes = await page.evaluate(() => window.__fs.writes);
  await addCard(page, 'Von aussen', 'meine Karte');
  await page.locator('[data-banner=external]').waitFor();
  assert.equal(await page.evaluate(() => window.__fs.writes), writes, 'die Datei wurde nicht geschrieben');
  assert.equal(await status(page), 'Wartet auf deine Wahl');
  await page.locator('[data-banner=external] button', { hasText: 'Meine Fassung speichern' }).click();
  await page.locator('[data-banner=external]').waitFor({ state: 'detached' });
  await saved(page);
  assert.deepEqual(titlesIn(await fileBoard()), ['fremde Karte', 'meine Karte']);

  // und andersherum: die Datei laden, die eigene Fassung bleibt als Sicherung
  await page.evaluate(bytes => window.__fs.writeOutside('Board.sqlite', bytes), outside('Aussen 3'));
  await addCard(page, 'Von aussen', 'wird verworfen');
  await page.locator('[data-banner=external] button', { hasText: 'Datei laden' }).click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Aussen 3');
  assert.equal(await card(page, 'wird verworfen').count(), 0);
  await menu(page, 'backupsBtn');
  await page.locator('.backup-list li').first().waitFor();
  assert.match((await dialog(page).locator('.backup-list li span').allTextContents()).join('|'), /vor dem Laden der geänderten Datei/);
  await dialog(page).locator('button', { hasText: 'Schliessen' }).click();

  // trennen: die Datei bleibt, Änderungen gehen nur noch in den Browser
  await menu(page, 'disconnectBtn');
  await page.waitForFunction(() => document.querySelector('#storageInfo .label').textContent === 'Nur in diesem Browser');
  const after = await page.evaluate(() => window.__fs.writes);
  await addCard(page, 'Von aussen', 'nur im Browser');
  await saved(page);
  assert.equal(await page.evaluate(() => window.__fs.writes), after);

  // ein anderes Board öffnen: verbindet dessen Datei
  await page.evaluate(bytes => { window.__fs.writeOutside('Anderes.sqlite', bytes); window.__fs.next = 'Anderes.sqlite'; }, outside('Anderes Board'));
  await menu(page, 'openFileBtn');
  await dialog(page).locator('button[type=submit]').click(); // das offene liegt nur im Browser
  await page.waitForFunction(() => document.querySelector('#storageInfo .label').textContent === 'Datei: Anderes.sqlite');
  assert.equal(await page.locator('#boardName').textContent(), 'Anderes Board');
  await s.close();
});

section('Sprachen: Englisch vollständig, Wechsel bleibt', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'eins');
  // jeder deutsche Text der Seite (auch geöffnete Dialoge und die Hilfe) hat eine englische Fassung
  // jeder feste Text der Seite (Kopf, Menü, Hilfe, Startfehler) hat eine englische Fassung; die Texte aus dem Code prüft test/core.cjs
  const untranslated = await page.evaluate(() => ['.topbar', '#helpDialog', '#bootError'].flatMap(sel => NoNotesI18n.collect(document.querySelector(sel)))
    .filter(k => !NoNotesI18n.variants(k).length));
  assert.deepEqual(untranslated, []);

  await page.click('#menuBtn');
  await Promise.all([page.waitForEvent('load'), page.selectOption('#langSelect', 'en')]); // die Seite lädt in der neuen Sprache neu
  await ready(page);
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.equal(await page.locator('#addColumnBtn').textContent(), '+ Column');
  assert.equal(await page.locator('#menuBtn').textContent(), 'Board ▾');
  assert.equal(await page.locator('#counts').textContent(), '3 columns · 1 card');
  assert.equal(await column(page, 'Zu erledigen').locator('.add-card input').getAttribute('placeholder'), 'Add a card…');
  await page.click('#menuBtn');
  assert.equal(await page.locator('#structureBtn').textContent(), 'Take over structure from board file…');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F1');
  assert.equal(await page.locator('#helpDialog h3').first().textContent(), 'Board, columns, cards');
  // kein deutscher Rest in der Seite
  const german = await page.evaluate(() => document.body.innerText.split('\n').filter(l => /\b(und|der|die|das|nicht|Spalte|Karte|Datei)\b/.test(l) && !/Zu erledigen|In Arbeit|Erledigt/.test(l)));
  assert.deepEqual(german, []);
  await s.close();
});

(async () => {
  if (!fs.existsSync(INDEX)) { console.error('dist/FollowUp fehlt: zuerst npm run build'); process.exit(1); }
  SQL = await initSqlJs();
  browser = await chromium.launch(process.env.FOLLOWUP_CHROMIUM ? { executablePath: process.env.FOLLOWUP_CHROMIUM } : {});
  let failed = 1;
  try { failed = await run('app'); }
  finally {
    await browser.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  process.exit(failed ? 1 : 0);
})();
