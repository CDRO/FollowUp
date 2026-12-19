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
  const fsx = { files: {}, next: 'Board.sqlite', writes: 0, seq: 1, delay: 0, hang: false, failWrites: 0 };
  const wait = async () => { if (fsx.hang) await new Promise(() => {}); if (fsx.delay) await new Promise(r => setTimeout(r, fsx.delay)); };
  window.__fs = fsx;
  const handles = {};
  const handle = name => handles[name] || (handles[name] = {
    kind: 'file', name,
    isSameEntry: async other => !!other && other.name === name,
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    getFile: async () => { await wait(); const f = fsx.files[name] || { bytes: new Uint8Array(), modified: 0 }; return new File([f.bytes], name, { lastModified: f.modified }); },
    createWritable: async () => {
      await wait();
      if (fsx.failWrites > 0) { fsx.failWrites--; throw new DOMException('Die Datei ist gerade nicht erreichbar', 'NoModificationAllowedError'); }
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
  if (o.init) await context.addInitScript(o.init);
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
/** Ein verweigertes Verschieben: wartet auf die Meldung unten links mit diesem Text (oder einem Teil davon) und schliesst sie. */
async function refused(page, text, part) {
  const hit = await page.waitForFunction(([w, p]) => [...document.querySelectorAll('.toasts .toast-error')].find(n => {
    const x = n.querySelector('.toast-text').textContent;
    return p ? x.includes(w) : x === w;
  }) || null, [text, !!part]);
  await hit.asElement().$eval('.toast-close', b => b.click());
}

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

/** Wählt einen Eintrag der Menüleiste: öffnet das Menü, in dem er steht («Board ▾», «Datei ▾», «Ansicht ▾»), und klickt ihn. */
const menu = async (page, id) => {
  const button = await page.evaluate(x => document.getElementById(x).closest('.menu').querySelector('button[aria-haspopup]').id, id);
  await page.click('#' + button);
  await page.click('#' + id);
};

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
  assert.equal(await status(page), 'Die Spalte «In Arbeit» ist voll (WIP-Limite 2).', 'anlegen ist kein Verschieben: die Statusleiste');
  assert.equal(await column(page, 'In Arbeit').locator('.add-card input').inputValue(), 'd');
  // hineinziehen abgelehnt, hinaus geht
  await addCard(page, 'Zu erledigen', 'x');
  await card(page, 'x').dragTo(column(page, 'In Arbeit').locator('.cards'));
  await refused(page, 'ist voll', true);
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
  await refused(page, 'Die Spalte «In Arbeit › Ready» ist voll (WIP-Limite 1).');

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

  // nicht erfüllt: die Karte bleibt, die Meldung unten links nennt den Grund (ziehen und Tastatur)
  await card(page, 'a').dragTo(column(page, 'In Arbeit').locator('.cards'));
  await refused(page, 'Vertrag von «In Arbeit»: Die Karte braucht eine Beschreibung.');
  assert.deepEqual(await short(page), { 'Zu erledigen': ['a', 'b'], 'In Arbeit': [], 'Erledigt': [] });
  await card(page, 'b').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await refused(page, 'braucht eine Beschreibung', true);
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
  await refused(page, 'Vertrag von «Erledigt»: Alle Punkte der Checkliste müssen erledigt sein.');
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
  await refused(page, 'Vertrag von «Bereit»: Die Karte braucht eine Beschreibung.');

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
  await column(page, 'Analyse').waitFor(); // als weiteres Board: nichts wird ersetzt, niemand wird gefragt
  assert.deepEqual((await seen(page)).map(c => c.name), ['Backlog', 'Analyse', 'Entwicklung', 'Test', 'Ausgeliefert']);
  assert.equal(await page.locator('.column-split').count(), 2);
  await s.close();
});

// ---------- v0.4.0: Termine, Personen, Bahnen, Suche und Filter, Verlauf, Drucken, Export ----------

const R = globalThis.FollowUpRules;
const TODAY = R.isoDate();
const YESTERDAY = R.addDays(TODAY, -1);
const IN_3_DAYS = R.addDays(TODAY, 3);
const IN_30_DAYS = R.addDays(TODAY, 30);

/** Legt über den Dialog Einträge an (Personen, Bahnen): Menüpunkt, Namen. */
async function manage(page, menuId, names) {
  await menu(page, menuId);
  const d = dialog(page);
  for (const name of names) {
    await d.locator('input[name=newName]').fill(name);
    await d.locator('input[name=newName]').press('Enter');
    await d.locator('.manage-list input[type=text]').last().waitFor();
    await page.waitForFunction(n => [...document.querySelectorAll('dialog[open] .manage-list input[type=text]')].some(i => i.value === n), name);
  }
  return d;
}
const closeDialog = d => d.locator('button', { hasText: 'Schliessen' }).click();

/** Öffnet eine Karte, setzt Felder, speichert. fields: { due, people: [Namen], swimlane, description }. */
async function editCard(page, title, fields) {
  await card(page, title).click();
  const d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  if ('due' in fields) await d.locator('input[name=due]').fill(fields.due);
  for (const name of fields.people || []) await d.locator('.person-choice', { hasText: name }).locator('input').check();
  if (fields.swimlane) await d.locator('select[name=swimlane]').selectOption({ label: fields.swimlane });
  if (fields.description) await d.locator('.nn-editor textarea').first().fill(fields.description);
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open].card-dialog').waitFor({ state: 'detached' });
}

section('Termine und Personen: im Kartendialog setzen, auf der Karte sehen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  for (const t of ['Offerte', 'Rechnung']) await addCard(page, 'Zu erledigen', t);
  await addCard(page, 'Erledigt', 'Alt');

  // ohne Personen: der Kartendialog sagt, wo sie entstehen
  await card(page, 'Offerte').click();
  assert.match(await dialog(page).locator('.card-people-field .hint').textContent(), /Noch keine Personen/);
  await dialog(page).locator('button', { hasText: 'Abbrechen' }).click();

  let d = await manage(page, 'peopleBtn', ['Anna Keller', 'Beat Meier']);
  await d.locator('input[name=newName]').fill('  ');
  await d.locator('button', { hasText: 'Person anlegen' }).click();
  assert.equal(await d.locator('.form-error').first().textContent(), 'Bitte einen Namen eingeben.');
  await closeDialog(d);

  await editCard(page, 'Offerte', { due: YESTERDAY, people: ['Anna Keller', 'Beat Meier'] });
  await card(page, 'Offerte').locator('.card-due').waitFor();
  assert.equal(await card(page, 'Offerte').locator('.card-due').getAttribute('data-state'), 'overdue');
  assert.match(await card(page, 'Offerte').locator('.card-due').getAttribute('title'), /überfällig$/);
  assert.deepEqual(await card(page, 'Offerte').locator('.person-badge').allTextContents(), ['AK', 'BM']);
  assert.equal(await card(page, 'Offerte').locator('.person-badge').first().getAttribute('title'), 'Anna Keller');
  await editCard(page, 'Rechnung', { due: TODAY, people: ['Beat Meier'] });
  assert.equal(await card(page, 'Rechnung').locator('.card-due').getAttribute('data-state'), 'today');
  await editCard(page, 'Alt', { due: YESTERDAY });
  assert.equal(await card(page, 'Alt').locator('.card-due').getAttribute('data-state'), 'done', 'in einer Erledigt-Spalte ist nichts überfällig');

  // der Dialog zeigt den Stand wieder; ein geänderter Termin allein zählt als Änderung (Esc fragt)
  await card(page, 'Offerte').click();
  d = dialog(page);
  assert.equal(await d.locator('input[name=due]').inputValue(), YESTERDAY);
  assert.deepEqual(await d.locator('input[name=person]').evaluateAll(l => l.map(x => x.checked)), [true, true]);
  await d.locator('input[name=due]').fill(IN_30_DAYS);
  await page.keyboard.press('Escape');
  assert.equal(await dialog(page).locator('.dialog-lead').textContent(), 'Die Änderungen verwerfen?');
  await dialog(page).locator('button[type=submit]').click(); // verwerfen
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await card(page, 'Offerte').locator('.card-due').getAttribute('data-state'), 'overdue');

  // umbenennen und löschen: die Karten folgen
  await menu(page, 'peopleBtn');
  d = dialog(page);
  await d.locator('.manage-list input[type=text]').first().fill('Anna Zeller');
  await d.locator('.manage-list input[type=text]').first().press('Tab');
  await d.locator('.manage-list li').nth(1).locator('button', { hasText: 'Löschen' }).click();
  await dialog(page).locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open] .manage-list li').length === 1);
  await closeDialog(d);
  await page.waitForFunction(() => document.querySelectorAll('.person-badge').length === 1);
  assert.deepEqual([await page.locator('.person-badge').textContent(), await page.locator('.person-badge').getAttribute('title')], ['AZ', 'Anna Zeller']);

  await saved(page);
  await page.reload();
  await ready(page);
  assert.deepEqual(await page.locator('.card-due').evaluateAll(l => l.map(x => x.dataset.state)), ['overdue', 'today', 'done']);
  await s.close();
});

section('Bahnen quer: ein Raster über alle Spalten', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  for (const t of ['a', 'b']) await addCard(page, 'Zu erledigen', t);
  assert.equal(await page.locator('.board-lanes').count(), 0);
  await closeDialog(await manage(page, 'swimlanesBtn', ['Kunde Alpha', 'Intern']));
  await page.locator('.board-lanes').waitFor();
  assert.deepEqual(await page.locator('.swimlane-name').allTextContents(), ['Kunde Alpha', 'Intern', 'Ohne Bahn']);
  assert.deepEqual(await page.locator('.swimlane-count').allTextContents(), ['0 Karten', '0 Karten', '2 Karten'], 'bestehende Karten stehen ohne Bahn zuunterst');

  const cell = (col, lane) => column(page, col).locator(`[data-swimlane="${lane}"]`);
  const cells = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.lane-cell')].map(c => [
    c.closest('.column').querySelector('.column-name').textContent + '|' + (document.querySelector(`.swimlane-title[data-swimlane="${c.dataset.swimlane}"] .swimlane-name`).textContent),
    [...c.querySelectorAll('.card-title')].map(x => x.textContent)]).filter(([, cards]) => cards.length)));
  const lanes = await page.evaluate(() => [...document.querySelectorAll('.swimlane-title')].map(x => x.dataset.swimlane));

  // Karten in einem Feld anlegen; der Fokus bleibt im Feld
  const input = cell('Zu erledigen', lanes[0]).locator('.add-card input');
  await input.fill('x');
  await input.press('Enter');
  await cell('Zu erledigen', lanes[0]).locator('.card', { hasText: 'x' }).waitFor();
  await page.keyboard.type('y');
  await page.keyboard.press('Enter');
  await cell('Zu erledigen', lanes[0]).locator('.card', { hasText: 'y' }).waitFor();
  assert.deepEqual(await cells(), { 'Zu erledigen|Kunde Alpha': ['x', 'y'], 'Zu erledigen|Ohne Bahn': ['a', 'b'] });

  // das Raster: die Felder einer Bahn stehen in allen Spalten auf einer Höhe, der Titel reicht über alle Spalten
  const look = await page.evaluate(() => {
    const tops = lane => [...document.querySelectorAll(`.lane-cell[data-swimlane="${lane}"]`)].map(c => Math.round(c.getBoundingClientRect().top));
    const lanes = [...document.querySelectorAll('.swimlane-title')].map(x => x.dataset.swimlane);
    const title = document.querySelector('.swimlane-title').getBoundingClientRect();
    const first = document.querySelector('.column:first-of-type').getBoundingClientRect();
    const last = [...document.querySelectorAll('.column')].pop().getBoundingClientRect();
    return { aligned: lanes.every(l => new Set(tops(l)).size === 1), ordered: tops(lanes[0])[0] < tops(lanes[1])[0] && tops(lanes[1])[0] < tops(lanes[2])[0],
      spans: Math.abs(title.left - first.left) < 2 && Math.abs(title.right - last.right) < 2 };
  });
  assert.deepEqual(look, { aligned: true, ordered: true, spans: true });

  // ziehen: in eine andere Bahn derselben Spalte, in eine andere Spalte und Bahn; die Limite zählt je Spalte über alle Bahnen
  await card(page, 'a').dragTo(cell('Zu erledigen', lanes[1]).locator('.cards'));
  await cell('Zu erledigen', lanes[1]).locator('.card', { hasText: 'a' }).waitFor();
  await card(page, 'x').dragTo(cell('In Arbeit', lanes[1]).locator('.cards'));
  await cell('In Arbeit', lanes[1]).locator('.card', { hasText: 'x' }).waitFor();
  await card(page, 'b').dragTo(card(page, 'x'), { targetPosition: { x: 30, y: 4 } }); // vor «x»
  await page.waitForFunction(() => document.querySelectorAll('.column:nth-of-type(2) .card').length === 2);
  assert.deepEqual(await cells(), { 'Zu erledigen|Kunde Alpha': ['y'], 'Zu erledigen|Intern': ['a'], 'In Arbeit|Intern': ['b', 'x'] });
  assert.equal((await seen(page))[1].wip, '2 / 3');

  // Tastatur: Alt+Pfeile bleiben in der Bahn
  await card(page, 'y').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await cell('In Arbeit', lanes[0]).locator('.card', { hasText: 'y' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.querySelector('.card-title').textContent), 'y');
  // der Kartendialog wechselt die Bahn
  await editCard(page, 'y', { swimlane: 'Ohne Bahn' });
  await cell('In Arbeit', '').locator('.card', { hasText: 'y' }).waitFor();
  assert.deepEqual(await cells(), { 'Zu erledigen|Intern': ['a'], 'In Arbeit|Intern': ['b', 'x'], 'In Arbeit|Ohne Bahn': ['y'] });

  // mit einer unterteilten Spalte: jeder Unterstatus hat sein Feld je Bahn
  await columnMenu(page, 'In Arbeit', 'Unterteilen');
  await dialog(page).locator('button[type=submit]').click();
  await page.locator('.subcolumn').first().waitFor();
  assert.equal(await page.locator('.subcolumn .lane-cell').count(), 6);
  assert.deepEqual(await page.locator(`.subcolumn:first-of-type [data-swimlane="${lanes[1]}"] .card-title`).allTextContents(), ['b', 'x']);
  const split = await page.evaluate(lane => {
    const [l, r] = [...document.querySelectorAll(`.subcolumn [data-swimlane="${lane}"]`)].map(c => c.getBoundingClientRect());
    const other = document.querySelector(`.column:first-of-type [data-swimlane="${lane}"]`).getBoundingClientRect();
    return Math.abs(l.top - r.top) < 1 && Math.abs(l.top - other.top) < 1 && r.left >= l.right - 1;
  }, lanes[1]);
  assert.ok(split, 'die Felder der Unterstatus stehen nebeneinander auf der Höhe ihrer Bahn');

  // ordnen und löschen: ohne Bahnen ist das Board wieder eine Zeile, die Karten bleiben
  await saved(page);
  await page.reload();
  await ready(page);
  await menu(page, 'swimlanesBtn');
  const d = dialog(page);
  await d.locator('.manage-list li').nth(1).locator('button', { hasText: '↑' }).click();
  await page.waitForFunction(() => document.querySelector('dialog[open] .manage-list input').value === 'Intern');
  for (let i = 0; i < 2; i++) {
    await d.locator('.manage-list li').first().locator('button', { hasText: 'Löschen' }).click();
    await dialog(page).locator('button[type=submit]').click();
    await page.waitForFunction(n => document.querySelectorAll('dialog[open] .manage-list li[data-id]').length === n, 1 - i);
  }
  await closeDialog(d);
  await page.locator('.board-lanes').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.swimlane-title').count(), 0);
  assert.deepEqual((await seen(page)).map(c => [c.name, c.cards.slice().sort()]), [['Zu erledigen', ['a']], ['In Arbeit', ['b', 'x', 'y']], ['Erledigt', []]]);
  await s.close();
});

section('Suche und Filter', async () => {
  const s = await open();
  const { page } = s;
  assert.ok(await page.locator('#filterbar').isHidden(), 'ohne Spalten keine Filterleiste');
  await page.click('#emptySimpleBtn');
  await closeDialog(await manage(page, 'peopleBtn', ['Anna Keller', 'Beat Meier']));
  for (const t of ['Offerte Alpha', 'Rechnung Beta', 'Website']) await addCard(page, 'Zu erledigen', t);
  await addCard(page, 'In Arbeit', 'Logo');
  await editCard(page, 'Offerte Alpha', { due: YESTERDAY, people: ['Anna Keller'], description: 'Preise für **Kunde Müller**' });
  await editCard(page, 'Rechnung Beta', { due: IN_3_DAYS, people: ['Beat Meier'] });
  await editCard(page, 'Logo', { due: IN_30_DAYS, people: ['Anna Keller'] });
  const shown = () => page.locator('.card-title').allTextContents();
  const count = () => page.locator('#filterCount').textContent();
  assert.equal(await count(), '');
  assert.ok(await page.locator('#filterResetBtn').isHidden());

  // suchen: «/» setzt den Cursor ins Feld; Titel, Beschreibung und Personen, jedes Wort muss vorkommen
  await page.locator('#board').click({ position: { x: 1100, y: 400 } });
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'searchInput');
  await page.keyboard.type('rech');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  assert.deepEqual([await shown(), await count()], [['Rechnung Beta'], '1 von 4 Karten']);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'searchInput', 'beim Tippen bleibt der Cursor im Suchfeld');
  await page.fill('#searchInput', 'müller preise');
  await page.waitForFunction(() => document.querySelector('.card-title').textContent === 'Offerte Alpha');
  await page.fill('#searchInput', 'anna');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 2);
  assert.deepEqual(await shown(), ['Offerte Alpha', 'Logo']);
  // der Filter blendet nur aus: Zähler und Limiten rechnen mit allen Karten
  assert.deepEqual((await seen(page)).map(c => c.wip), ['3', '1 / 3', '0']);
  assert.equal(await page.locator('#counts').textContent(), '3 Spalten · 4 Karten');
  await page.locator('#searchInput').press('Escape'); // leert die Suche
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 4);

  // nach Person und Termin; beides zusammen
  await page.selectOption('#filterPerson', { label: 'Beat Meier' });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  assert.deepEqual(await shown(), ['Rechnung Beta']);
  await page.selectOption('#filterPerson', { label: 'Ohne Person' });
  await page.waitForFunction(() => document.querySelector('.card-title').textContent === 'Website');
  await page.selectOption('#filterPerson', { label: 'Alle Personen' });
  const due = async value => { await page.selectOption('#filterDue', value); await page.waitForFunction(v => document.getElementById('filterDue').value === v && document.getElementById('filterbar').classList.contains('filter-active') === (v !== ''), value); return shown(); };
  assert.deepEqual(await due('overdue'), ['Offerte Alpha']);
  assert.deepEqual(await due('week'), ['Offerte Alpha', 'Rechnung Beta']);
  assert.deepEqual(await due('has'), ['Offerte Alpha', 'Rechnung Beta', 'Logo']);
  assert.deepEqual(await due('none'), ['Website']);
  await due('has');
  await page.selectOption('#filterPerson', { label: 'Anna Keller' });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 2);
  assert.deepEqual([await shown(), await count()], [['Offerte Alpha', 'Logo'], '2 von 4 Karten']);

  // mit Filter verschieben: die ausgeblendeten Karten bleiben, wo sie sind
  await card(page, 'Logo').dragTo(column(page, 'Zu erledigen').locator('.cards'));
  await page.waitForFunction(() => document.querySelectorAll('.column:first-child .card').length === 2);
  await page.click('#filterResetBtn');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 4);
  assert.deepEqual([await count(), await page.inputValue('#searchInput'), await page.inputValue('#filterDue')], ['', '', '']);
  assert.deepEqual((await short(page))['Zu erledigen'].slice().sort(), ['Logo', 'Offerte Alpha', 'Rechnung Beta', 'Website']);
  // eine gelöschte Person fällt aus dem Filter
  await page.selectOption('#filterPerson', { label: 'Beat Meier' });
  await menu(page, 'peopleBtn');
  await dialog(page).locator('.manage-list li').nth(1).locator('button', { hasText: 'Löschen' }).click();
  await dialog(page).locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open] .manage-list li').length === 1);
  await closeDialog(dialog(page));
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 4);
  assert.equal(await page.inputValue('#filterPerson'), '');
  await s.close();
});

section('Verlauf: des Boards und der Karte', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  // «Dein Name» steht neben den Änderungen
  await menu(page, 'settingsBtn');
  await dialog(page).locator('input[name=author]').fill('Tina Muster');
  await dialog(page).locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await closeDialog(await manage(page, 'peopleBtn', ['Anna Keller']));
  await addCard(page, 'Zu erledigen', 'Offerte');
  await addCard(page, 'Zu erledigen', 'Rechnung');
  await editCard(page, 'Offerte', { due: '2026-12-24', people: ['Anna Keller'], description: '- [x] eins\n- [ ] zwei' });
  await card(page, 'Offerte').dragTo(column(page, 'In Arbeit').locator('.cards'));
  await column(page, 'In Arbeit').locator('.card', { hasText: 'Offerte' }).waitFor();
  await card(page, 'Rechnung').focus();
  await page.keyboard.press('Delete');
  await dialog(page).locator('button[type=submit]').click();
  await card(page, 'Rechnung').waitFor({ state: 'detached' });

  await menu(page, 'historyBtn');
  let d = dialog(page);
  await d.locator('.history-item').first().waitFor();
  const lines = await d.locator('.history-what').allTextContents();
  assert.deepEqual(lines, [
    'Rechnung: gelöscht aus «Zu erledigen»',
    'Offerte: verschoben von «Zu erledigen» nach «In Arbeit»',
    'Offerte: zugeteilt: Anna Keller',
    'Offerte: Termin geändert von kein Termin auf 24.12.2026',
    'Offerte: Beschreibung geändert (Checkliste 1 von 2)',
    'Rechnung: angelegt in «Zu erledigen»',
    'Offerte: angelegt in «Zu erledigen»',
    'Struktur von «Einfaches Kanban» übernommen (3 Spalten)',
  ]);
  const when = await d.locator('.history-when').allTextContents();
  assert.ok(when.slice(0, 7).every(w => / · Tina Muster$/.test(w)), when.join('|'));
  assert.ok(!/Tina/.test(when[7]), 'vor «Dein Name» steht niemand');
  await d.locator('input[type=search]').fill('rechnung');
  assert.equal(await d.locator('.history-item').count(), 2);
  await closeDialog(d);

  // der Verlauf einer Karte in ihrem Dialog
  await card(page, 'Offerte').click();
  d = dialog(page);
  await d.locator('.card-history summary').click();
  await d.locator('.card-history .history-item').first().waitFor();
  assert.deepEqual(await d.locator('.card-history .history-what').allTextContents(), [
    'verschoben von «Zu erledigen» nach «In Arbeit»', 'zugeteilt: Anna Keller', 'Termin geändert von kein Termin auf 24.12.2026',
    'Beschreibung geändert (Checkliste 1 von 2)', 'angelegt in «Zu erledigen»']);
  await d.locator('button', { hasText: 'Abbrechen' }).click();

  // der Verlauf liegt in der Datei
  await saved(page);
  await page.reload();
  await ready(page);
  await menu(page, 'historyBtn');
  await dialog(page).locator('.history-item').first().waitFor();
  assert.equal(await dialog(page).locator('.history-item').count(), 8);
  await closeDialog(dialog(page));
  await s.close();
});

section('Drucken und Export', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await menu(page, 'settingsBtn');
  await dialog(page).locator('input[name=name]').fill('Projekt Alpha');
  await dialog(page).locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Projekt Alpha');
  await closeDialog(await manage(page, 'peopleBtn', ['Anna Keller']));
  await addCard(page, 'Zu erledigen', 'Offerte');
  await addCard(page, 'Zu erledigen', 'Website');
  await addCard(page, 'In Arbeit', 'Logo');
  await editCard(page, 'Offerte', { due: YESTERDAY, people: ['Anna Keller'], description: '## Preise\n\n- [x] rechnen\n- [ ] senden\n\n<script>window.__xss = 1</script>' });
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  assert.ok(await page.locator('#printRoot').isHidden(), 'auf dem Bildschirm ist das Druckdokument verborgen');

  // drucken ohne Beschreibungen: eine Zeile je Karte, nach Spalten
  await menu(page, 'printBtn');
  let d = dialog(page);
  assert.equal(await d.locator('.dialog-lead').textContent(), 'Gedruckt werden alle Karten, nach Spalten geordnet.');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => window.__printed === 1);
  await page.emulateMedia({ media: 'print' });
  assert.ok(await page.locator('#printRoot').isVisible());
  assert.ok(await page.locator('#app').isHidden(), 'auf dem Papier steht nur das Dokument');
  assert.equal(await page.locator('#printRoot h1').textContent(), 'Projekt Alpha');
  assert.match(await page.locator('#printRoot .print-head p').textContent(), /· 3 Karten$/);
  assert.deepEqual(await page.locator('#printRoot h2').allTextContents(), ['Zu erledigen', 'In Arbeit (höchstens 3)', 'Erledigt']);
  assert.deepEqual(await page.locator('#printRoot .print-title').allTextContents(), ['Offerte', 'Website', 'Logo']);
  assert.match(await page.locator('#printRoot .print-meta').first().textContent(), /^Termin \d\d\.\d\d\.\d{4} · Personen: Anna Keller · Checkliste: 1 von 2 erledigt · überfällig$/);
  assert.equal(await page.locator('#printRoot .print-empty').textContent(), 'Keine Karten.');
  assert.equal(await page.locator('#printRoot .print-description').count(), 0);
  await page.emulateMedia({ media: 'screen' });

  // mit Beschreibungen und Filter (Ctrl+P): gezeichnetes Markdown, nur was der Filter zeigt
  await page.fill('#searchInput', 'offerte');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  await page.locator('#board').click({ position: { x: 1100, y: 500 } });
  await page.keyboard.press('Control+p');
  d = dialog(page);
  assert.equal(await d.locator('.dialog-lead').textContent(), 'Gedruckt werden die Karten, die der Filter zeigt, nach Spalten geordnet.');
  await d.locator('input[name=descriptions]').check();
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => window.__printed === 2);
  await page.emulateMedia({ media: 'print' });
  assert.deepEqual(await page.locator('#printRoot .print-title').allTextContents(), ['Offerte']);
  assert.match(await page.locator('#printRoot .print-head p').textContent(), /gefiltert: 1 von 3 Karten$/);
  assert.equal(await page.locator('#printRoot .print-description h2').textContent(), 'Preise');
  assert.equal(await page.locator('#printRoot .print-description input[type=checkbox]').count(), 2);
  assert.equal(await page.locator('#printRoot script').count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  await page.emulateMedia({ media: 'screen' });

  // Export: alle Karten, unabhängig vom Filter
  await menu(page, 'exportBtn');
  let [download] = await Promise.all([page.waitForEvent('download'), dialog(page).locator('button[type=submit]').click()]);
  assert.equal(download.suggestedFilename(), 'Projekt Alpha.md');
  const mdFile = path.join(TMP, 'export.md');
  await download.saveAs(mdFile);
  const md = fs.readFileSync(mdFile, 'utf8');
  assert.ok(md.startsWith('# Projekt Alpha\n\n## Zu erledigen\n\n### Offerte\n\n_Termin '), md);
  assert.ok(md.includes('Personen: Anna Keller · Checkliste: 1 von 2 erledigt_\n\n## Preise\n\n- [x] rechnen\n- [ ] senden'), md);
  assert.ok(md.includes('### Website\n\n## In Arbeit (höchstens 3)\n\n### Logo\n\n## Erledigt\n\n_Keine Karten._\n'), md);
  await menu(page, 'exportBtn');
  await dialog(page).locator('input[value=csv]').check();
  [download] = await Promise.all([page.waitForEvent('download'), dialog(page).locator('button[type=submit]').click()]);
  assert.equal(download.suggestedFilename(), 'Projekt Alpha.csv');
  const csvFile = path.join(TMP, 'export.csv');
  await download.saveAs(csvFile);
  const csv = fs.readFileSync(csvFile, 'utf8');
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  const rows = csv.slice(1).split('\r\n').filter(Boolean);
  assert.equal(rows.length, 4);
  assert.equal(rows[0], 'Karte;Spalte;Unterstatus;Bahn;Priorität;Blockiert;Termin;Personen;Tags;Checkliste erledigt;Checkliste Punkte;Beschreibung;Angelegt;Geändert;Begonnen;Abgeschlossen;Schätzung (Minuten);Erfasst (Minuten);ID');
  assert.ok(csv.includes(`Offerte;Zu erledigen;;;Normal;;${YESTERDAY};Anna Keller;;1;2;"## Preise`), csv);
  await s.close();
});

// ---------- v0.5.0: WebMCP ----------

/** Ein Nachbau der WebMCP-Schnittstelle des Browsers: die Seite meldet ihre Werkzeuge an, der Test ruft sie wie ein Agent. */
function webMcpStub() {
  const tools = [];
  window.__webmcp = { tools, call: async (name, input) => { const tool = tools.find(t => t.name === name); if (!tool) throw new Error('kein Werkzeug ' + name); return tool.execute(input); } };
  Object.defineProperty(document, 'modelContext', { configurable: true, value: {
    registerTool: async def => { tools.push(def); },
    unregisterTool: async name => { const i = tools.findIndex(t => t.name === name); if (i >= 0) tools.splice(i, 1); },
  } });
}

section('WebMCP: der Agent des Browsers arbeitet auf dem Board, Verträge gelten', async () => {
  // ohne WebMCP im Browser passiert nichts
  const plain = await open();
  assert.ok(await plain.page.locator('#agentInfo').isHidden());
  await plain.close();

  const s = await open({ init: webMcpStub });
  const { page } = s;
  const agent = (name, input) => page.evaluate(([n, i]) => window.__webmcp.call(n, i), [name, input || {}]);
  await page.locator('#agentInfo').waitFor();
  assert.equal(await page.locator('#agentInfo').textContent(), 'Agent: 19 Werkzeuge');
  const tools = await page.evaluate(() => window.__webmcp.tools.map(t => ({ name: t.name, readOnly: t.annotations.readOnlyHint, destructive: t.annotations.destructiveHint })));
  assert.equal(tools.length, 19);
  assert.ok(!tools.some(t => /contract|limit|split_column|structure/i.test(t.name)), 'kein Werkzeug ändert die Regeln des Boards');
  assert.deepEqual(tools.filter(t => t.destructive).map(t => t.name), ['delete_card']);

  // der Mensch richtet das Board ein: Vertrag von «Erledigt» mit Checkliste und einem Punkt zum Bestätigen
  await page.click('#emptySimpleBtn');
  await menu(page, 'settingsBtn');
  await dialog(page).locator('input[name=author]').fill('Tina');
  await dialog(page).locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await columnMenu(page, 'Erledigt', 'Vertrag');
  let d = dialog(page);
  await d.locator('input[value=checklist_done]').check();
  await d.locator('textarea[name=confirm]').fill('Abgenommen');
  await d.locator('button[type=submit]').click();
  await column(page, 'Erledigt').locator('.contract-mark').waitFor();

  // der Agent liest und legt eine Karte an: die Seite zeichnet neu und sagt es
  let r = await agent('get_overview');
  assert.match(r.content[0].text, /\[lane (\d+)\] Erledigt — 0 cards — done column — contract: all checklist items must be done; a person confirms: "Abgenommen"/);
  const lanes = Object.fromEntries(r.structuredContent.lanes.map(l => [l.name, l.lane_id]));
  r = await agent('create_card', { lane_id: lanes['Zu erledigen'], title: 'Vom Agenten', description: 'Auftrag\n\n- [ ] prüfen' });
  assert.equal(r.isError, undefined, r.content[0].text);
  const id = r.structuredContent.id;
  await card(page, 'Vom Agenten').waitFor();
  assert.equal(await status(page), 'Ein Agent hat das Board geändert.');
  assert.equal(await card(page, 'Vom Agenten').locator('.card-checklist').textContent(), '☑ 0/1');

  // Vertrag: erst die Checkliste, dann bleibt die Bestätigung eines Menschen – der Agent kommt nicht daran vorbei
  r = await agent('move_card', { card_id: id, lane_id: lanes['Erledigt'] });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.error.code, 'CONTRACT_CHECKLIST_DONE');
  assert.match(r.content[0].text, /Not met: all checklist items must be done/);
  await agent('check_item', { card_id: id, index: 1 });
  await page.waitForFunction(() => document.querySelector('.card-checklist').textContent === '☑ 1/1');
  r = await agent('move_card', { card_id: id, lane_id: lanes['Erledigt'] });
  assert.equal(r.structuredContent.error.code, 'CONTRACT_AGENT');
  assert.match(r.content[0].text, /only a person can confirm: "Abgenommen"\. An agent cannot confirm them/);
  assert.deepEqual(r.structuredContent.error.items_a_person_must_confirm, ['Abgenommen']);
  r = await agent('move_card', { card_id: id, lane_id: lanes['Erledigt'], confirmed: true });
  assert.equal(r.structuredContent.error.code, 'INVALID_INPUT');
  r = await agent('create_card', { lane_id: lanes['Erledigt'], title: 'direkt ins Ziel' });
  assert.equal(r.structuredContent.error.code, 'CONTRACT_AGENT_CREATE');
  assert.deepEqual(await short(page), { 'Zu erledigen': ['Vom Agenten'], 'In Arbeit': [], 'Erledigt': [] });
  // in eine Spalte ohne Vertrag darf er schieben
  r = await agent('move_card', { card_id: id, lane_id: lanes['In Arbeit'] });
  assert.equal(r.isError, undefined, r.content[0].text);
  await column(page, 'In Arbeit').locator('.card', { hasText: 'Vom Agenten' }).waitFor();

  // der Mensch bestätigt in der App und schiebt
  await card(page, 'Vom Agenten').dragTo(column(page, 'Erledigt').locator('.cards'));
  d = dialog(page);
  await d.locator('input[name=confirm]').check();
  await d.locator('button[type=submit]').click();
  await column(page, 'Erledigt').locator('.card', { hasText: 'Vom Agenten' }).waitFor();

  // im Verlauf steht, wer was war
  await menu(page, 'historyBtn');
  await dialog(page).locator('.history-item').first().waitFor();
  const rows = await dialog(page).locator('.history-item').evaluateAll(l => l.map(x => [x.querySelector('.history-when').textContent.split(' · ')[1] || '', x.querySelector('.history-what').textContent]));
  assert.deepEqual(rows.slice(0, 4), [
    ['Tina', 'Vom Agenten: verschoben von «In Arbeit» nach «Erledigt»'],
    ['Tina (Agent)', 'Vom Agenten: verschoben von «Zu erledigen» nach «In Arbeit»'],
    ['Tina (Agent)', 'Vom Agenten: Beschreibung geändert (Checkliste 1 von 1)'],
    ['Tina (Agent)', 'Vom Agenten: angelegt in «Zu erledigen»'],
  ]);
  await dialog(page).locator('button', { hasText: 'Schliessen' }).click();

  // was der Agent geändert hat, ist gespeichert
  await saved(page);
  await page.reload();
  await ready(page);
  assert.deepEqual(await short(page), { 'Zu erledigen': [], 'In Arbeit': [], 'Erledigt': ['Vom Agenten'] });
  await s.close();
});

// ---------- v0.6.0 ----------

const rgb = hex => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
/** Kontrast (WCAG) zwischen Schrift und Grund eines Elements, wie der Browser sie zeichnet. grund: Selektor des Elements mit der Fläche. */
const contrastOf = (locator, ground) => locator.evaluate((node, groundSel) => {
  const parse = s => s.match(/[\d.]+/g).slice(0, 3).map(Number);
  const lum = c => { const [r, g, b] = c.map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const probe = document.createElement('canvas').getContext('2d');
  const solid = css => { probe.fillStyle = '#000'; probe.fillStyle = css; probe.fillRect(0, 0, 1, 1); return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3); }; // rechnet color-mix aus
  const a = lum(solid(getComputedStyle(node).color)), b = lum(solid(getComputedStyle(node.closest(groundSel)).backgroundColor));
  void parse;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}, ground);

section('Prioritäten, Blockiert und Farben: auf der Karte, im Filter, in den Einstellungen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  for (const t of ['eins', 'zwei', 'drei']) await addCard(page, 'Zu erledigen', t);
  assert.equal(await card(page, 'eins').getAttribute('data-priority'), 'normal');
  assert.equal(await card(page, 'eins').locator('.card-priority').count(), 0, 'Normal bleibt ohne Zeichen');

  // im Dialog der Karte: Priorität, blockiert mit Grund, Farbe
  await card(page, 'drei').click();
  let d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  await d.locator('select[name=priority]').selectOption('critical');
  await d.locator('input[name=blocked]').check();
  await d.locator('input[name=blockedReason]').fill('wartet auf Lieferant');
  assert.equal(await d.locator('.swatches[data-kind=card] .swatch').count(), 17, 'sechzehn Farben und «keine»');
  await d.locator('.swatch[data-card-color=rot] input').check({ force: true });
  await d.locator('.nn-editor textarea').first().fill('Text, der auf der farbigen Karte lesbar bleiben muss.');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open].card-dialog').waitFor({ state: 'detached' });
  const c = card(page, 'drei');
  assert.deepEqual([await c.getAttribute('data-priority'), await c.getAttribute('data-card-color')], ['critical', 'rot']);
  assert.equal(await c.locator('.card-priority').textContent(), '▲▲');
  assert.equal(await c.locator('.card-priority').getAttribute('title'), 'Priorität: Kritisch');
  assert.equal(await c.locator('.card-blocked').textContent(), 'Blockiert: wartet auf Lieferant');
  assert.equal(await c.evaluate(n => getComputedStyle(n).backgroundColor), rgb('#fad6d6'));
  for (const part of ['.card-title', '.card-text']) assert.ok(await contrastOf(c.locator(part), '.card') >= 4.5, `${part} ist auf der farbigen Karte lesbar`);
  await editPriority(page, 'zwei', 'high');
  await editPriority(page, 'eins', 'low');
  assert.deepEqual(await page.locator('.card-priority').allTextContents(), ['▽', '▲', '▲▲']);

  // nach Priorität ordnen
  await columnMenu(page, 'Zu erledigen', 'Nach Priorität ordnen');
  await page.waitForFunction(() => document.querySelector('.card .card-title').textContent === 'drei');
  assert.deepEqual(await short(page), { 'Zu erledigen': ['drei', 'zwei', 'eins'], 'In Arbeit': [], 'Erledigt': [] });

  // Filter: Priorität und «nur blockierte»
  await page.selectOption('#filterPriority', 'high');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  assert.equal(await page.locator('#filterCount').textContent(), '1 von 3 Karten');
  await page.click('#filterResetBtn');
  await page.check('#filterBlocked');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  assert.deepEqual(await page.locator('.card-title').allTextContents(), ['drei']);
  await page.click('#filterResetBtn');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 3);

  // Board-Einstellungen: Hauptfarbe und «Karten einfärben nach Priorität»
  await menu(page, 'settingsBtn');
  d = dialog(page);
  await d.locator('.swatch[data-color=teal] input').check({ force: true });
  await d.locator('select[name=cardColors]').selectOption('priority');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === 'rgb(15, 118, 110)');
  assert.equal(await page.locator('#addColumnBtn').evaluate(n => getComputedStyle(n).backgroundColor), rgb('#0f766e'));
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.card')].map(n => n.dataset.cardColor || '')), ['rot', 'orange', 'grau']);

  // eine Spalte bekommt eine Farbe
  await columnMenu(page, 'In Arbeit', 'Bearbeiten');
  d = dialog(page);
  await d.locator('.swatch[data-color=violet] input').check({ force: true });
  await d.locator('button[type=submit]').click();
  await page.locator('.column[data-color=violet]').waitFor();
  assert.equal(await column(page, 'In Arbeit').locator('.column-name').evaluate(n => getComputedStyle(n).color), rgb('#7c3aed'));

  // bleibt nach dem Neuladen; der Verlauf nennt es
  await saved(page);
  await page.reload();
  await ready(page);
  assert.equal(await card(page, 'drei').locator('.card-blocked').textContent(), 'Blockiert: wartet auf Lieferant');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()), 'rgb(15, 118, 110)');
  await menu(page, 'historyBtn');
  const texts = await dialog(page).locator('.history-what').allTextContents();
  for (const t of ['blockiert: wartet auf Lieferant', 'Priorität geändert von «Normal» auf «Kritisch»', '«Zu erledigen» nach Priorität geordnet']) assert.ok(texts.some(x => x.includes(t)), `Verlauf: ${t}\n${texts.join('\n')}`);
  await s.close();
});

async function editPriority(page, title, value) {
  await card(page, title).click();
  const d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  await d.locator('select[name=priority]').selectOption(value);
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open].card-dialog').waitFor({ state: 'detached' });
}

section('Bahnen: Regeln und Limiten je Bahn, Bahnen ausschalten', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await closeDialog(await manage(page, 'peopleBtn', ['Anna Keller', 'Beat Meier']));
  let d = await manage(page, 'swimlanesBtn', ['Expedite', 'Fixer Termin']);
  assert.equal(await d.locator('input[name=swimlanesOn]').isChecked(), true);

  // Expedite: rot, höchstens eine Karte in Arbeit, ab «In Arbeit» mindestens zwei Personen
  await d.locator('.manage-list li').nth(0).locator('button', { hasText: 'Farbe, Limiten, Regeln' }).click();
  let e = page.locator('dialog[open].swimlane-dialog');
  await e.locator('.swatch[data-color=red] input').check({ force: true });
  await e.locator('input[name=wip]').fill('1');
  await e.locator('input[name=ignoresWip]').check();
  await e.locator('input[name=rule][value=min_people]').check();
  await e.locator('input[name=n-min_people]').fill('2');
  await e.locator('select[name=from-min_people]').selectOption({ label: 'ab «In Arbeit»' });
  await e.locator('button[type=submit]').click();
  await e.waitFor({ state: 'detached' });
  // Fixer Termin: ab «In Arbeit» braucht die Karte einen Termin
  await d.locator('.manage-list li').nth(1).locator('button', { hasText: 'Farbe, Limiten, Regeln' }).click();
  e = page.locator('dialog[open].swimlane-dialog');
  await e.locator('input[name=rule][value=due_set]').check();
  await e.locator('select[name=from-due_set]').selectOption({ label: 'ab «In Arbeit»' });
  await e.locator('button[type=submit]').click();
  await e.waitFor({ state: 'detached' });
  await closeDialog(d);
  await page.locator('.board-lanes').waitFor();

  const lanes = await page.evaluate(() => [...document.querySelectorAll('.swimlane-title')].map(x => x.dataset.swimlane));
  const title = i => page.locator(`.swimlane-title[data-swimlane="${lanes[i]}"]`);
  const cell = (col, i) => column(page, col).locator(`[data-swimlane="${lanes[i]}"]`);
  assert.equal(await title(0).getAttribute('data-color'), 'red');
  assert.equal(await title(0).locator('.swimlane-wip').textContent(), '0 / 1');
  assert.equal(await title(0).locator('.swimlane-flag').textContent(), 'ohne Spaltenlimite');
  assert.equal(await title(0).locator('.contract-mark').getAttribute('title'), 'Regeln der Bahn: Mindestens 2 Personen sind zugeteilt (ab «In Arbeit»)');
  assert.equal(await title(1).locator('.contract-mark').getAttribute('title'), 'Regeln der Bahn: Die Karte hat einen Termin (ab «In Arbeit»)');
  assert.ok(await contrastOf(title(0).locator('.swimlane-name'), '.swimlane-title') >= 4.5, 'der Name der farbigen Bahn ist lesbar');

  const add = async (i, text) => {
    const input = cell('Zu erledigen', i).locator('.add-card input');
    await input.fill(text);
    await input.press('Enter');
    await card(page, text).waitFor();
  };
  await add(0, 'Server');
  await add(1, 'Messe');
  const refusedMove = async (text, why) => {
    await card(page, text).focus();
    await page.keyboard.press('Alt+ArrowRight');
    await refused(page, why);
    assert.equal(await cell('Zu erledigen', text === 'Server' ? 0 : 1).locator('.card', { hasText: text }).count(), 1, 'die Karte bleibt, wo sie ist');
  };
  await refusedMove('Server', 'Vertrag von «Expedite»: Der Karte müssen mindestens 2 Personen zugeteilt sein.');
  await refusedMove('Messe', 'Vertrag von «Fixer Termin»: Die Karte braucht einen Termin.');
  // erfüllt: dann geht es
  await editCard(page, 'Server', { people: ['Anna Keller', 'Beat Meier'] });
  await card(page, 'Server').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await cell('In Arbeit', 0).locator('.card', { hasText: 'Server' }).waitFor();
  assert.equal(await title(0).locator('.swimlane-wip').getAttribute('data-state'), 'full');
  await editCard(page, 'Messe', { due: '2099-12-24' });
  await card(page, 'Messe').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await cell('In Arbeit', 1).locator('.card', { hasText: 'Messe' }).waitFor();
  // die Bahn im Dialog wechseln heisst ihre Regeln erfüllen: die Meldung steht im Dialog, die Karte bleibt
  await card(page, 'Messe').click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  await d.locator('select[name=swimlane]').selectOption({ label: 'Expedite' });
  await d.locator('button[type=submit]').click();
  await d.locator('.form-error', { hasText: 'mindestens 2 Personen' }).waitFor();
  await d.locator('button', { hasText: 'Abbrechen' }).click();
  await dialog(page).locator('button', { hasText: 'Verwerfen' }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await cell('In Arbeit', 1).locator('.card', { hasText: 'Messe' }).waitFor();
  // der Klick auf § öffnet die Regeln der Bahn
  await title(0).locator('.contract-mark').click();
  e = page.locator('dialog[open].swimlane-dialog');
  assert.equal(await e.locator('input[name=n-min_people]').inputValue(), '2');
  assert.equal(await e.locator('input[name=rule][value=min_people]').isChecked(), true);
  await e.locator('button', { hasText: 'Abbrechen' }).click();

  // Bahnen ausschalten: eine einzige Zeile, kein Feld «Bahn», keine Regeln; wieder ein: alles wie zuvor
  await menu(page, 'swimlanesBtn');
  d = dialog(page);
  await d.locator('input[name=swimlanesOn]').uncheck();
  await closeDialog(d);
  await page.locator('.board-lanes').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.swimlane-title').count(), 0);
  assert.deepEqual(await short(page), { 'Zu erledigen': [], 'In Arbeit': ['Server', 'Messe'], 'Erledigt': [] });
  await addCard(page, 'Zu erledigen', 'frei');
  await card(page, 'frei').click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  assert.equal(await d.locator('select[name=swimlane]').count(), 0);
  await d.locator('button', { hasText: 'Abbrechen' }).click();
  await menu(page, 'swimlanesBtn');
  d = dialog(page);
  assert.equal(await d.locator('input[name=swimlanesOn]').isChecked(), false);
  assert.equal(await d.locator('.manage-list li').count(), 2, 'die Bahnen sind noch da');
  await d.locator('input[name=swimlanesOn]').check();
  await closeDialog(d);
  await page.locator('.board-lanes').waitFor();
  assert.equal(await cell('In Arbeit', 0).locator('.card', { hasText: 'Server' }).count(), 1, 'die Karten liegen wieder in ihren Bahnen');
  assert.equal(await title(0).locator('.contract-mark').count(), 1);
  await s.close();
});

section('Tags: anlegen, einer Karte geben, auf der Karte sehen, filtern', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  for (const t of ['eins', 'zwei', 'drei']) await addCard(page, 'Zu erledigen', t);
  assert.equal(await page.locator('#filterTagField').isHidden(), true, 'ohne Tags kein Filter danach');

  // Tags des Boards: anlegen, färben
  let d = await manage(page, 'tagsBtn', ['Bug', 'Kunde']);
  await d.locator('.manage-list li').nth(0).locator('button', { hasText: 'Farbe' }).click();
  const e = page.locator('dialog[open].tag-dialog');
  await e.locator('.swatch[data-card-color=rot] input').check({ force: true });
  await e.locator('button[type=submit]').click();
  await e.waitFor({ state: 'detached' });
  await d.locator('.manage-list li').nth(0).locator('.card-tag[data-card-color=rot]').waitFor();
  // ein Name nur einmal
  await d.locator('input[name=newName]').fill('bug');
  await d.locator('input[name=newName]').press('Enter');
  await d.locator('.form-error', { hasText: 'Den Tag «bug» gibt es schon.' }).waitFor();
  await d.locator('input[name=newName]').fill('');
  await closeDialog(d);

  // im Dialog der Karte: ankreuzen und gleich einen neuen anlegen
  await card(page, 'eins').click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  await d.locator('.tag-choice', { hasText: 'Bug' }).locator('input').check();
  await d.locator('input[name=newTag]').fill('Idee');
  await d.locator('input[name=newTag]').press('Enter');
  await d.locator('.tag-choice', { hasText: 'Idee' }).waitFor();
  assert.equal(await d.locator('.tag-choice', { hasText: 'Idee' }).locator('input').isChecked(), true);
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open].card-dialog').waitFor({ state: 'detached' });
  assert.deepEqual(await card(page, 'eins').locator('.card-tag').allTextContents(), ['Bug', 'Idee']);
  assert.equal(await card(page, 'eins').locator('.card-tag').first().getAttribute('data-card-color'), 'rot');
  assert.equal(await card(page, 'eins').locator('.card-tag').first().evaluate(n => getComputedStyle(n).backgroundColor), rgb('#fad6d6'));
  assert.ok(await contrastOf(card(page, 'eins').locator('.card-tag').first(), '.card-tag') >= 4.5, 'der Tag ist lesbar');
  await card(page, 'zwei').click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  await d.locator('.tag-choice', { hasText: 'Kunde' }).locator('input').check();
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open].card-dialog').waitFor({ state: 'detached' });

  // Filter und Suche
  assert.equal(await page.locator('#filterTagField').isHidden(), false);
  assert.deepEqual(await page.locator('#filterTag option').allTextContents(), ['Alle Tags', 'Bug', 'Kunde', 'Idee', 'Ohne Tag']);
  await page.selectOption('#filterTag', { label: 'Bug' });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  assert.deepEqual(await page.locator('.card-title').allTextContents(), ['eins']);
  await page.selectOption('#filterTag', { label: 'Ohne Tag' });
  await page.waitForFunction(() => document.querySelector('.card .card-title').textContent === 'drei');
  await page.click('#filterResetBtn');
  await page.fill('#searchInput', 'kunde');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  assert.deepEqual(await page.locator('.card-title').allTextContents(), ['zwei']);
  await page.click('#filterResetBtn');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 3);

  // Karten nach Tag einfärben; Verlauf; einen Tag löschen
  await menu(page, 'settingsBtn');
  d = dialog(page);
  await d.locator('select[name=cardColors]').selectOption('tag');
  await d.locator('button[type=submit]').click();
  await page.locator('.card[data-card-color=rot]').waitFor();
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.card')].map(n => n.dataset.cardColor || '')), ['rot', '', '']);
  await menu(page, 'historyBtn');
  const texts = await dialog(page).locator('.history-what').allTextContents();
  for (const t of ['eins: Tag dazu: Bug, Idee', 'Tag «Idee» angelegt']) assert.ok(texts.some(x => x.includes(t)), `Verlauf: ${t}\n${texts.join('\n')}`);
  await closeDialog(dialog(page));
  await menu(page, 'tagsBtn');
  d = dialog(page);
  assert.deepEqual(await d.locator('.manage-list .card-tag').allTextContents(), ['1 Karte', '1 Karte', '1 Karte']);
  await d.locator('.manage-list li').nth(0).locator('button', { hasText: 'Löschen' }).click();
  await dialog(page).locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open] .manage-list li').length === 2);
  await closeDialog(d);
  await page.waitForFunction(() => document.querySelectorAll('.card-tag').length === 2);
  assert.deepEqual(await card(page, 'eins').locator('.card-tag').allTextContents(), ['Idee']);
  await saved(page);
  await page.reload();
  await ready(page);
  assert.deepEqual(await page.locator('.card-tag').allTextContents(), ['Idee', 'Kunde']);
  await s.close();
});

section('Darstellung und Erweiterungen: Hell, Dunkel, Themes, ausschaltbar', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'eins');
  const look = () => page.evaluate(() => ({ theme: document.documentElement.dataset.theme, id: document.documentElement.dataset.themeId || '',
    bg: getComputedStyle(document.body).backgroundColor, board: getComputedStyle(document.getElementById('board')).backgroundImage, text: getComputedStyle(document.body).color }));
  assert.deepEqual(await look(), { theme: 'light', id: '', bg: rgb('#f4f5f7'), board: 'none', text: rgb('#1c1e22') });
  assert.deepEqual(await page.evaluate(() => FollowUpPlugins.all().map(p => [p.id, p.status])), [['themes', 'active']]);

  // Dunkel: gilt sofort und bleibt nach dem Neuladen
  await menu(page, 'appearanceBtn');
  let d = dialog(page);
  assert.equal(await d.locator('.theme-tile').count(), 54, '«Kein Theme» und 53 Themes');
  for (const id of ['computer', 'cyberpunk']) assert.equal(await d.locator(`.theme-tile[data-theme-id=${id}]`).count(), 1);
  await d.locator('input[name=themeMode][value=dark]').check();
  assert.deepEqual(await look(), { theme: 'dark', id: '', bg: rgb('#101216'), board: 'none', text: rgb('#e7e9ee') });
  assert.ok(await contrastOf(card(page, 'eins').locator('.card-title'), '.card') >= 4.5);
  await closeDialog(d);
  await saved(page);
  await page.reload();
  await ready(page);
  assert.equal((await look()).theme, 'dark');

  // ein Theme: Farben und Hintergrund des Boards; seine Fassung gilt
  await menu(page, 'appearanceBtn');
  d = dialog(page);
  await d.locator('.theme-tile[data-theme-id=kork] input').check({ force: true });
  let now = await look();
  assert.deepEqual([now.theme, now.id], ['light', 'kork']);
  assert.notEqual(now.board, 'none', 'das Theme legt einen Hintergrund hinter das Board');
  assert.doesNotMatch(now.board, /url\("?https?:/, 'nichts aus dem Netz');
  assert.notEqual(now.bg, rgb('#f4f5f7'));
  assert.equal(await d.locator('input[name=themeMode][value=dark]').isDisabled(), true, 'das Theme bestimmt die Fassung');
  assert.ok(await contrastOf(card(page, 'eins').locator('.card-title'), '.card') >= 4.5);
  await d.locator('.theme-tile[data-theme-id=nordlicht] input').check({ force: true });
  assert.deepEqual([(await look()).theme, (await look()).id], ['dark', 'nordlicht']);
  await closeDialog(d);
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.documentElement.dataset.themeId === 'nordlicht');

  // die Erweiterung ausschalten: die Themes sind weg, das Board hat wieder die gewählte Fassung
  await menu(page, 'pluginsBtn');
  d = dialog(page);
  assert.deepEqual(await d.locator('.plugin-name').allTextContents(), ['Theme-Wechsler 1.3.0', 'Themes 1.5.0']);
  await d.locator('input[data-plugin="themes.js"]').uncheck();
  await page.waitForFunction(() => document.documentElement.dataset.themeId === '');
  now = await look();
  assert.deepEqual([now.theme, now.board], ['dark', 'none']);
  await closeDialog(d);
  await menu(page, 'appearanceBtn');
  d = dialog(page);
  assert.equal(await d.locator('.theme-tile').count(), 1);
  assert.match(await d.locator('.theme-hint').textContent(), /Themes kommen aus der Erweiterung «Themes»/);
  await d.locator('input[name=themeMode][value=light]').check();
  await closeDialog(d);
  await page.reload();
  await ready(page);
  assert.deepEqual(await page.evaluate(() => [FollowUpPlugins.all().length, FollowUpTheme.list().length, document.documentElement.dataset.theme]), [0, 0, 'light'], 'ausgeschaltet wird sie gar nicht geladen');
  // wieder einschalten: ohne Neuladen sind die Themes zurück
  await menu(page, 'pluginsBtn');
  d = dialog(page);
  await d.locator('input[data-plugin="themes.js"]').check();
  await page.waitForFunction(() => FollowUpTheme.list().length === 53);
  // eine Datei, die es nicht gibt, meldet sich als Fehler und stört nichts
  await d.locator('input[type=text]').fill('gibt-es-nicht.js');
  await d.locator('button', { hasText: 'Laden' }).click();
  await d.locator('.form-error', { hasText: 'Datei nicht gefunden' }).waitFor();
  await d.locator('input[data-plugin="gibt-es-nicht.js"]').click(); // ausschalten nimmt die kaputte Datei wieder aus der Liste
  await d.locator('input[data-plugin="gibt-es-nicht.js"]').waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('followup.plugins'))), ['themes.js']);
  await closeDialog(d);
  s.errors.length = 0; // der Browser meldet die fehlende Datei in der Konsole
  await s.close();
});

section('Theme-Wechsler: braucht «Themes», wechselt im Intervall, Einstellungen', async () => {
  // ein kurzes Intervall und zwei Themes, wie die Einstellungen des Wechslers sie speichern
  const s = await open({ init: () => { try { if (!localStorage.getItem('followup.plugin.theme-rotation.settings')) localStorage.setItem('followup.plugin.theme-rotation.settings', JSON.stringify({ interval: 1, order: 'sequence', themes: ['kork', 'nordlicht'] })); } catch (e) { /* ohne Speicher */ } } });
  const { page } = s;
  await page.click('#emptySimpleBtn');
  const themeId = () => page.evaluate(() => document.documentElement.dataset.themeId || '');
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('followup.plugins')));
  const box = (d, file) => d.locator(`input[data-plugin="${file}"]`);

  // «Themes» aus, dann den Wechsler ein: «Themes» kommt mit
  await menu(page, 'pluginsBtn');
  let d = dialog(page);
  assert.match(await d.locator('.plugin-row', { hasText: 'Theme-Wechsler' }).locator('.plugin-needs').textContent(), /^Braucht: Themes\./);
  await box(d, 'themes.js').uncheck();
  await page.waitForFunction(() => FollowUpTheme.list().length === 0);
  await box(d, 'theme-wechsler.js').check();
  await page.waitForFunction(() => FollowUpTheme.list().length === 53 && document.querySelector('button[data-settings="theme-rotation"]'));
  assert.equal(await box(d, 'themes.js').isChecked(), true, '«Themes» ist mit eingeschaltet');
  assert.deepEqual(await stored(), ['themes.js', 'theme-wechsler.js'], 'erst was gebraucht wird');
  // solange ein Dialog offen ist, wartet der Wechsel
  await page.waitForTimeout(1500);
  assert.equal(await themeId(), '');
  await closeDialog(d);

  // er wechselt der Reihe nach zwischen den gewählten Themes, mit Überblenden
  await page.waitForFunction(() => document.documentElement.dataset.themeId === 'kork');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-fade').trim()), '2000ms');
  await page.waitForFunction(() => document.documentElement.dataset.themeId === 'nordlicht');
  await page.waitForFunction(() => document.documentElement.dataset.themeId === 'kork');
  await addCard(page, 'Zu erledigen', 'bedienbar'); // während des Überblendens bleibt die Seite bedienbar

  // Einstellungen: Intervall, Reihenfolge, Themes; mindestens zwei
  await menu(page, 'pluginsBtn');
  d = dialog(page);
  await d.locator('button[data-settings="theme-rotation"]').click();
  const e = page.locator('dialog[open].rotation-dialog');
  assert.equal(await e.locator('input[name=rotationTheme]').count(), 53);
  assert.equal(await e.locator('input[name=rotationTheme]:checked').count(), 2);
  await e.locator('button', { hasText: 'Keine' }).click();
  await e.locator('button[type=submit]').click();
  await e.locator('.form-error', { hasText: 'mindestens zwei Themes' }).waitFor();
  await e.locator('button', { hasText: 'Nur dunkle' }).click();
  const dark = await e.locator('input[name=rotationTheme]:checked').count();
  assert.ok(dark >= 20 && dark < 52, `${dark} dunkle`);
  await e.locator('select[name=rotationInterval]').selectOption('300');
  await e.locator('input[name=rotationOrder][value=random]').check();
  await e.locator('button', { hasText: 'Jetzt wechseln' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.themeId !== 'kork');
  await e.locator('button[type=submit]').click();
  await e.waitFor({ state: 'detached' });
  const saved2 = await page.evaluate(() => JSON.parse(localStorage.getItem('followup.plugin.theme-rotation.settings')));
  assert.deepEqual([saved2.interval, saved2.order, saved2.themes.length], [300, 'random', dark]);

  // «Themes» ausschalten nimmt den Wechsler mit; nach dem Neuladen ist keiner von beiden geladen
  await box(d, 'themes.js').uncheck();
  await page.waitForFunction(() => FollowUpTheme.list().length === 0 && !document.querySelector('button[data-settings]'));
  assert.equal(await box(d, 'theme-wechsler.js').isChecked(), false);
  assert.deepEqual(await stored(), []);
  assert.equal(await d.locator('button[data-settings]').count(), 0);
  await closeDialog(d);
  // erst neu laden, wenn auch eine andere Seite die Wahl sieht: unter Last gab Chromium localStorage dieser Seite manchmal nicht
  // an die neu geladene weiter (sie sah noch nichts). Kommt die Wahl dort nicht an, setzt die zweite Seite sie (Grenze des
  // Browsers im Test, nicht der App: die Seite selbst hat sie gespeichert, siehe oben).
  assert.deepEqual(await stored(), []);
  const probe = await s.context.newPage();
  await probe.goto(URL);
  const seen = await probe.waitForFunction(() => localStorage.getItem('followup.plugins') === '[]', null, { timeout: 5000 }).then(() => true, () => false);
  if (!seen) await probe.evaluate(() => localStorage.setItem('followup.plugins', '[]'));
  await probe.close();
  await page.reload();
  await ready(page);
  assert.deepEqual(await page.evaluate(() => [FollowUpPlugins.all().length, document.documentElement.dataset.themeId || '']), [0, ''],
    await page.evaluate(() => JSON.stringify({ plugins: FollowUpPlugins.all().map(p => [p.file, p.status]), stored: localStorage.getItem('followup.plugins') })));
  // nur der Wechsler gewählt (etwa von Hand im Speicher): beim Start kommt «Themes» zuerst mit
  await page.evaluate(() => localStorage.setItem('followup.plugins', JSON.stringify(['theme-wechsler.js'])));
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => FollowUpPlugins.all().length === 2);
  assert.deepEqual(await page.evaluate(() => FollowUpPlugins.all().map(p => [p.id, p.status])), [['themes', 'active'], ['theme-rotation', 'active']]);
  await s.close();
});

section('Mehrere Boards: anlegen, wechseln, je Tab, verwalten, entfernen', async () => {
  const andere = boardFile('Zweites.sqlite', 'Aus Datei', [{ name: 'Eingang', cards: ['aus der Datei'] }]);
  const s = await open();
  const { page } = s;
  const switcher = async () => { await page.click('#boardNameBtn'); await page.locator('#boardList').waitFor(); return page.locator('#boardList'); };
  const names = async () => { const list = await switcher(); const out = await list.locator('.board-item').evaluateAll(n => n.map(x => [x.querySelector('.board-item-name').textContent, x.classList.contains('current')])); await page.keyboard.press('Escape'); return out; };
  const pick = async name => { const list = await switcher(); await list.locator('.board-item', { hasText: name }).click(); await page.waitForFunction(n => document.getElementById('boardName').textContent === n, name); };

  // die Menüleiste: drei kurze Menüs und die Hilfe
  assert.deepEqual(await page.locator('.menubar > .menu > button').allTextContents(), ['Board ▾', 'Datei ▾', 'Ansicht ▾']);
  assert.deepEqual(await page.locator('#menu button').evaluateAll(n => n.map(x => x.id)), ['settingsBtn', 'peopleBtn', 'tagsBtn', 'swimlanesBtn', 'structureBtn', 'templateBtn', 'reviewBtn', 'historyBtn']);
  assert.deepEqual(await page.locator('#viewMenu button').evaluateAll(n => n.map(x => x.id)), ['appearanceBtn', 'remindersBtn', 'pluginsBtn']);
  await page.click('#helpBtn');
  await page.locator('#helpDialog[open]').waitFor();
  await page.click('#helpCloseBtn');

  // ein Board; das erste, leere wird beim Anlegen benutzt, nicht daneben liegen gelassen
  assert.deepEqual(await names(), [['Unbenanntes Board', true]]);
  await menu(page, 'newBoardBtn');
  let d = dialog(page);
  assert.match(await d.locator('.dialog-lead').textContent(), /kommt zu den bestehenden dazu/);
  await d.locator('input[name=name]').fill('Privat');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Privat');
  assert.deepEqual(await names(), [['Privat', true]]);
  assert.equal(await page.evaluate(() => location.hash), '', 'mit einem Board steht nichts in der Adresse');
  await addCard(page, 'Zu erledigen', 'Einkaufen');

  // ein zweites Board kommt dazu, das erste bleibt
  const list = await switcher();
  await list.locator('#switchNewBtn').click();
  d = dialog(page);
  await d.locator('input[name=name]').fill('Kundenprojekt');
  await d.locator('input[value=software]').check();
  await d.locator('button[type=submit]').click();
  await column(page, 'Analyse').waitFor();
  assert.deepEqual(await names(), [['Privat', false], ['Kundenprojekt', true]]);
  assert.equal(await page.evaluate(() => location.hash), '#b=kundenprojekt');
  assert.equal(await page.title(), 'Kundenprojekt – FollowUp');
  await addCard(page, 'Backlog', 'Offerte');
  await saved(page);

  // wechseln: jedes Board hat seine Spalten und Karten
  await pick('Privat');
  assert.deepEqual(await short(page), { 'Zu erledigen': ['Einkaufen'], 'In Arbeit': [], 'Erledigt': [] });
  assert.equal(await page.evaluate(() => location.hash), '#b=main');
  await addCard(page, 'Zu erledigen', 'Steuern');
  await pick('Kundenprojekt'); // der Wechsel sichert zuerst
  assert.deepEqual((await short(page)).Backlog, ['Offerte']);

  // eine Board-Datei öffnen legt ein drittes dazu
  await choose(page, andere, async () => { const l = await switcher(); await l.locator('#switchOpenBtn').click(); });
  await card(page, 'aus der Datei').waitFor();
  assert.deepEqual(await names(), [['Privat', false], ['Kundenprojekt', false], ['Aus Datei', true]]);

  // umbenennen in den Einstellungen des Boards; die Auswahl zeigt den neuen Namen
  await menu(page, 'settingsBtn');
  d = dialog(page);
  await d.locator('input[name=name]').fill('Import');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Import');
  await saved(page);
  assert.deepEqual((await names()).map(x => x[0]), ['Privat', 'Kundenprojekt', 'Import']);

  // je Tab ein eigenes Board: die Adresse wählt es, ein zweiter Tab stört den ersten nicht
  const tab = await s.context.newPage();
  await tab.goto(URL + '#b=main');
  await ready(tab);
  assert.equal(await tab.locator('#boardName').textContent(), 'Privat');
  assert.deepEqual(await tab.locator('.card-title').allTextContents(), ['Einkaufen', 'Steuern']);
  assert.equal(await page.locator('#boardName').textContent(), 'Import');
  await tab.goto(URL + '#b=2'); // auch die Stelle in der Liste gilt
  await tab.reload();
  await ready(tab);
  assert.equal(await tab.locator('#boardName').textContent(), 'Kundenprojekt');
  // eine Änderung im anderen Tab an einem anderen Board lädt dieses nicht neu
  await addCard(tab, 'Backlog', 'aus dem zweiten Tab');
  await saved(tab);
  assert.equal(await page.locator('#boardName').textContent(), 'Import');
  assert.equal(await card(page, 'aus der Datei').count(), 1);
  await tab.close();

  // nach dem Neuladen: dasselbe Board; ohne Angabe das zuletzt benutzte
  await page.reload();
  await ready(page);
  assert.equal(await page.locator('#boardName').textContent(), 'Import');
  await pick('Kundenprojekt');
  assert.deepEqual((await short(page)).Backlog, ['Offerte', 'aus dem zweiten Tab']);

  // verwalten: ordnen, Kopie herunterladen, entfernen
  let l2 = await switcher();
  await l2.locator('#manageBoardsBtn').click();
  d = dialog(page);
  const rows = () => d.locator('.board-manage li strong').allTextContents();
  assert.deepEqual(await rows(), ['Privat', 'Kundenprojekt', 'Import']);
  await d.locator('.board-manage li').nth(2).locator('button', { hasText: '↑' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.board-manage li strong')[1].textContent === 'Import');
  const [download] = await Promise.all([page.waitForEvent('download'), d.locator('.board-manage li').nth(0).locator('button', { hasText: 'Kopie herunterladen' }).click()]);
  assert.equal(download.suggestedFilename(), 'Privat.sqlite');
  const copy = path.join(TMP, 'Privat-Kopie.sqlite');
  await download.saveAs(copy);
  const db = DB.open(SQL, new Uint8Array(fs.readFileSync(copy)));
  assert.deepEqual(DB.getBoard(db).columns[0].cards.map(x => x.title), ['Einkaufen', 'Steuern'], 'die Kopie eines Boards, das nicht offen ist');
  db.close();
  // entfernen fragt nach und sagt, was verloren geht; das offene Board entfernen öffnet ein anderes
  await d.locator('.board-manage li', { hasText: 'Kundenprojekt' }).locator('button', { hasText: 'Entfernen' }).click();
  const ask = dialog(page);
  assert.match(await ask.locator('.dialog-lead').textContent(), /liegt nur in diesem Browser und in keiner Datei/);
  await ask.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('.board-manage li').length === 2);
  assert.deepEqual(await rows(), ['Privat', 'Import']);
  await closeDialog(d);
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Privat');
  assert.deepEqual(await names(), [['Privat', true], ['Import', false]]);
  // das letzte Board bleibt
  l2 = await switcher();
  await l2.locator('#manageBoardsBtn').click();
  d = dialog(page);
  await d.locator('.board-manage li', { hasText: 'Import' }).locator('button', { hasText: 'Entfernen' }).click();
  await dialog(page).locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('.board-manage li').length === 1);
  assert.equal(await d.locator('.board-manage li button', { hasText: 'Entfernen' }).isDisabled(), true);
  await closeDialog(d);
  await page.reload();
  await ready(page);
  assert.equal(await page.locator('#boardName').textContent(), 'Privat');
  assert.deepEqual(await page.locator('.card-title').allTextContents(), ['Einkaufen', 'Steuern']);
  await s.close();
});

section('Mehrere Boards mit Dateien: jede Datei ihr Board, keine wird doppelt geöffnet', async () => {
  const s = await open({ files: true });
  const { page } = s;
  const fileTitles = name => page.evaluate(n => Array.from(window.__fs.files[n].bytes), name).then(bytes => { const db = DB.open(SQL, new Uint8Array(bytes)); const out = DB.getBoard(db).columns.flatMap(c => c.cards.map(x => x.title)); db.close(); return out; });
  const label = () => page.locator('#storageInfo .label').textContent();
  const pick = async name => { await page.click('#boardNameBtn'); await page.locator('#boardList .board-item', { hasText: name }).click(); await page.waitForFunction(n => document.getElementById('boardName').textContent === n, name); };
  await page.click('#emptySimpleBtn');
  await menu(page, 'settingsBtn');
  let d = dialog(page);
  await d.locator('input[name=name]').fill('Eins');
  await d.locator('button[type=submit]').click();
  await page.evaluate(() => { window.__fs.next = 'Eins.sqlite'; });
  await menu(page, 'createFileBtn');
  await page.waitForFunction(() => document.querySelector('#storageInfo .label').textContent === 'Datei: Eins.sqlite');
  await addCard(page, 'Zu erledigen', 'in Eins');
  await saved(page);

  // ein zweites Board mit eigener Datei
  await menu(page, 'newBoardBtn');
  d = dialog(page);
  await d.locator('input[name=name]').fill('Zwei');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Zwei');
  assert.equal(await label(), 'Nur in diesem Browser', 'ein neues Board liegt zuerst nur im Browser');
  await page.evaluate(() => { window.__fs.next = 'Zwei.sqlite'; });
  await menu(page, 'createFileBtn');
  await page.waitForFunction(() => document.querySelector('#storageInfo .label').textContent === 'Datei: Zwei.sqlite');
  await addCard(page, 'Zu erledigen', 'in Zwei');
  await saved(page);
  assert.deepEqual([await fileTitles('Eins.sqlite'), await fileTitles('Zwei.sqlite')], [['in Eins'], ['in Zwei']]);

  // wechseln: die Statusleiste nennt die Datei des Boards, Änderungen gehen in seine Datei
  await pick('Eins');
  assert.equal(await label(), 'Datei: Eins.sqlite');
  await addCard(page, 'Zu erledigen', 'noch eine');
  await saved(page);
  assert.deepEqual([await fileTitles('Eins.sqlite'), await fileTitles('Zwei.sqlite')], [['in Eins', 'noch eine'], ['in Zwei']]);
  // die Auswahl nennt die Datei je Board
  await page.click('#boardNameBtn');
  assert.deepEqual(await page.locator('#boardList .board-item-file').allTextContents(), ['Eins.sqlite', 'Zwei.sqlite']);
  await page.keyboard.press('Escape');

  // eine Datei, die schon als Board offen ist, wird nicht doppelt geöffnet: es wird dorthin gewechselt
  await page.evaluate(() => { window.__fs.next = 'Zwei.sqlite'; });
  await menu(page, 'openFileBtn');
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Zwei');
  await page.click('#boardNameBtn');
  assert.equal(await page.locator('#boardList .board-item').count(), 2);
  await page.keyboard.press('Escape');

  // ein Board mit Datei entfernen: die Datei bleibt
  await page.click('#boardNameBtn');
  await page.locator('#manageBoardsBtn').click();
  d = dialog(page);
  await d.locator('.board-manage li', { hasText: 'Zwei' }).locator('button', { hasText: 'Entfernen' }).click();
  const ask = dialog(page);
  assert.match(await ask.locator('.dialog-lead').textContent(), /Seine Datei «Zwei.sqlite» bleibt, wo sie ist/);
  await ask.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('.board-manage li').length === 1);
  await closeDialog(d);
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Eins');
  assert.deepEqual(await fileTitles('Zwei.sqlite'), ['in Zwei']);
  assert.equal(await label(), 'Datei: Eins.sqlite');
  await s.close();
});

section('Neues Board übernimmt nichts: ein Blick in die Datei, der beim Wechsel noch läuft, trifft das neue Board nicht', async () => {
  const s = await open({ files: true });
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await menu(page, 'settingsBtn');
  let d = dialog(page);
  await d.locator('input[name=name]').fill('Bestehend');
  await d.locator('button[type=submit]').click();
  await page.evaluate(() => { window.__fs.next = 'Bestehend.sqlite'; });
  await menu(page, 'createFileBtn');
  await page.waitForFunction(() => document.querySelector('#storageInfo .label').textContent === 'Datei: Bestehend.sqlite');
  for (const t of ['alt eins', 'alt zwei']) await addCard(page, 'Zu erledigen', t);
  await saved(page);

  // die Datei antwortet langsam; der Blick hinein beginnt (Fokus), und währenddessen entsteht das neue Board
  await page.evaluate(() => { window.__fs.delay = 1200; window.dispatchEvent(new Event('focus')); });
  await menu(page, 'newBoardBtn');
  d = dialog(page);
  await d.locator('input[name=name]').fill('Ganz neu');
  await d.locator('input[value=software]').check();
  await d.locator('button[type=submit]').click();
  await column(page, 'Analyse').waitFor();
  await page.waitForTimeout(2600); // der späte Blick ist zurück
  await page.evaluate(() => { window.__fs.delay = 0; });
  assert.equal(await page.locator('#boardName').textContent(), 'Ganz neu');
  assert.equal(await page.evaluate(() => location.hash), '#b=ganz-neu');
  assert.deepEqual((await seen(page)).map(c => c.name), ['Backlog', 'Analyse', 'Entwicklung', 'Test', 'Ausgeliefert']);
  assert.equal(await page.locator('.card').count(), 0, 'keine Karte des anderen Boards');
  await saved(page);
  await page.reload();
  await ready(page);
  assert.equal(await page.locator('#boardName').textContent(), 'Ganz neu');
  assert.equal(await page.locator('.card').count(), 0);
  // das bestehende Board ist unverändert, auch in seiner Datei
  await page.click('#boardNameBtn');
  await page.locator('#boardList .board-item', { hasText: 'Bestehend' }).click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Bestehend');
  s.errors.length = 0; // nach dem Neuladen kennt der Test-Speicher die Datei nicht mehr (Handles im Speicher)
  assert.deepEqual(await page.locator('.card-title').allTextContents(), ['alt eins', 'alt zwei']);
  await s.close();
});

section('Verbindung: Zeitgrenze, stilles Wiederholen, Arbeiten in der Kopie, Wiederverbinden', async () => {
  const s = await open({ files: true, init: () => { window.FOLLOWUP_FILE_TIMEOUT_MS = 300; window.FOLLOWUP_RETRY_MS = [60, 60, 60, 60, 60, 400]; window.FOLLOWUP_RECONNECT_MS = 300; } });
  const { page } = s;
  const titlesIn = name => page.evaluate(n => Array.from(window.__fs.files[n].bytes), name).then(bytes => { const db = DB.open(SQL, new Uint8Array(bytes)); const out = DB.getBoard(db).columns.flatMap(c => c.cards.map(x => x.title)); db.close(); return out; });
  await page.click('#emptySimpleBtn');
  await menu(page, 'createFileBtn');
  await page.waitForFunction(() => document.querySelector('#storageInfo .label').textContent === 'Datei: Board.sqlite');
  await addCard(page, 'Zu erledigen', 'eins');
  await saved(page);

  // zweimal scheitert das Schreiben: still wiederholt, ohne Leiste
  await page.evaluate(() => { window.__fs.failWrites = 2; });
  await addCard(page, 'Zu erledigen', 'zwei');
  await saved(page);
  assert.deepEqual(await titlesIn('Board.sqlite'), ['eins', 'zwei']);
  assert.equal(await page.locator('#banners .banner').count(), 0, 'keine Leiste für zwei stille Versuche');

  // die Datei antwortet nicht mehr (Netzlaufwerk weg): nach der Zeitgrenze geht es in der Kopie weiter, eine ruhige Leiste sagt es
  await page.evaluate(() => { window.__fs.hang = true; });
  await addCard(page, 'Zu erledigen', 'drei');
  await page.locator('#banners .banner', { hasText: 'wird weiter versucht' }).waitFor();
  assert.match(await page.locator('#banners .banner', { hasText: 'wird weiter versucht' }).textContent(), /Noch nicht in der Datei «Board.sqlite».*Deine Änderungen liegen in der Kopie im Browser.*antwortet nicht/);
  assert.match(await status(page), /noch nicht in der Datei/);
  await addCard(page, 'Zu erledigen', 'vier'); // weiterarbeiten geht
  assert.deepEqual(await titlesIn('Board.sqlite'), ['eins', 'zwei'], 'in der Datei steht der letzte gelungene Stand');
  // die Kopie im Browser hat alles: ein Neuladen verliert nichts, auch wenn die Datei weiter nicht antwortet
  // die Datei antwortet wieder: von selbst nachgezogen, die Leiste verschwindet
  await page.evaluate(() => { window.__fs.hang = false; });
  await page.locator('#banners .banner', { hasText: 'wird weiter versucht' }).waitFor({ state: 'detached' });
  await saved(page);
  assert.deepEqual(await titlesIn('Board.sqlite'), ['eins', 'zwei', 'drei', 'vier']);
  assert.equal(await status(page), 'Gespeichert');

  // «Jetzt erneut versuchen» und «Kopie herunterladen» stehen in der Leiste
  await page.evaluate(() => { window.__fs.hang = true; });
  await addCard(page, 'Zu erledigen', 'fünf');
  const bar = page.locator('#banners .banner', { hasText: 'wird weiter versucht' });
  await bar.waitFor();
  assert.deepEqual(await bar.locator('button').allTextContents(), ['Jetzt erneut versuchen', 'Kopie herunterladen']);
  const [download] = await Promise.all([page.waitForEvent('download'), bar.locator('button', { hasText: 'Kopie herunterladen' }).click()]);
  assert.equal(download.suggestedFilename(), 'Board.sqlite');
  await page.evaluate(() => { window.__fs.hang = false; });
  await bar.locator('button', { hasText: 'Jetzt erneut versuchen' }).click();
  await bar.waitFor({ state: 'detached' });
  await saved(page);
  assert.deepEqual(await titlesIn('Board.sqlite'), ['eins', 'zwei', 'drei', 'vier', 'fünf']);

  s.errors.length = 0; // die gescheiterten Versuche stehen als Warnung in der Konsole
  await s.close();
});

section('Halt bei Massenverlust und rollende Sicherung', async () => {
  const file = boardFile('Viele.sqlite', 'Viele', [{ name: 'Offen', cards: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] }]);
  const s = await open({ init: webMcpStub });
  const { page } = s;
  const agent = (name, input) => page.evaluate(([n, i]) => window.__webmcp.call(n, i), [name, input || {}]);
  await choose(page, file, () => menu(page, 'openFileBtn'));
  await card(page, 'h').waitFor();
  await saved(page);
  // ein Agent löscht in einem Zug fast alles: gespeichert wird erst nach einer Entscheidung
  const ids = (await agent('list_cards')).structuredContent.items.map(i => i.id);
  await page.evaluate(async list => { for (const id of list) await window.__webmcp.call('delete_card', { card_id: id }); }, ids.slice(0, 7));
  const bar = page.locator('#banners .banner', { hasText: 'Fast alle Karten wären weg' });
  await bar.waitFor();
  assert.match(await bar.textContent(), /gespeichert sind 8, jetzt wären es 1/);
  assert.equal(await status(page), 'Nicht gespeichert: bitte entscheiden (Leiste oben)');
  // ein Neuladen jetzt zeigt den gespeicherten Stand: nichts ging in die Kopie
  await page.reload();
  await ready(page);
  assert.equal(await page.locator('.card').count(), 8);
  // noch einmal, diesmal «Gespeicherten Stand laden»
  await page.evaluate(async list => { for (const id of list) await window.__webmcp.call('delete_card', { card_id: id }); }, ids.slice(0, 7));
  await bar.waitFor();
  await bar.locator('button', { hasText: 'Gespeicherten Stand laden' }).click();
  await bar.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 8);
  // und «Trotzdem speichern»
  await page.evaluate(async list => { for (const id of list) await window.__webmcp.call('delete_card', { card_id: id }); }, ids.slice(0, 7));
  await bar.waitFor();
  await bar.locator('button', { hasText: 'Trotzdem speichern' }).click();
  await bar.waitFor({ state: 'detached' });
  await saved(page);
  await page.reload();
  await ready(page);
  assert.deepEqual(await page.locator('.card-title').allTextContents(), ['h']);
  // rollende Sicherung: der gespeicherte Stand vor dem ersten Überschreiben nach dem Öffnen liegt bei den Sicherungen
  await menu(page, 'backupsBtn');
  await page.locator('.backup-list li').first().waitFor();
  assert.match((await dialog(page).locator('.backup-list li span').allTextContents()).join('|'), /gespeicherter Stand beim Öffnen/);
  const [backup] = await Promise.all([page.waitForEvent('download'), dialog(page).locator('.backup-list button').first().click()]);
  const backupFile = path.join(TMP, 'Rollend.sqlite');
  await backup.saveAs(backupFile);
  const old = DB.open(SQL, new Uint8Array(fs.readFileSync(backupFile)));
  assert.equal(DB.getBoard(old).columns[0].cards.length, 8, 'die Sicherung hat alle acht Karten');
  old.close();
  await s.close();
});

section('Tastatur beim Anlegen: Shift+Enter öffnet die neue Karte, Tab und Shift+Tab führen zu den Karten, dann die Pfeile', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'A1');
  await addCard(page, 'Zu erledigen', 'A2');
  await addCard(page, 'In Arbeit', 'B1');
  const focused = () => page.evaluate(() => { const a = document.activeElement; return a.classList.contains('card') ? a.querySelector('.card-title').textContent : a.closest('.add-card') ? 'Feld ' + a.closest('[data-lane]').querySelector('.add-card input').getAttribute('aria-label') : a.tagName; });
  const field = column(page, 'Zu erledigen').locator('.add-card input');
  await field.focus();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(), 'A2', 'Shift+Tab: die unterste Karte dieser Spalte');
  await page.keyboard.press('ArrowUp');
  assert.equal(await focused(), 'A1');
  await page.keyboard.press('ArrowRight');
  assert.equal(await focused(), 'B1');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(), 'Feld Neue Karte in «In Arbeit»', 'unter der letzten Karte: das Feld');
  await page.keyboard.press('ArrowUp');
  assert.equal(await focused(), 'B1', 'im leeren Feld führt ↑ zurück zur Karte');
  await field.focus();
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'B1', 'Tab: die oberste Karte der nächsten Spalte');
  await column(page, 'In Arbeit').locator('.add-card input').focus();
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Feld Neue Karte in «Erledigt»', 'eine Spalte ohne Karten: ihr Feld');
  // getippter Text bleibt: die Pfeile bewegen dann den Cursor
  await field.fill('abc');
  await field.press('ArrowLeft');
  assert.equal(await focused(), 'Feld Neue Karte in «Zu erledigen»');

  // Shift+Enter: anlegen und gleich öffnen, der Fokus in der Beschreibung
  await field.fill('Sofort beschreiben');
  await field.press('Shift+Enter');
  const d = dialog(page);
  await d.locator('input[name=title]').waitFor();
  assert.equal(await d.locator('input[name=title]').inputValue(), 'Sofort beschreiben');
  assert.equal(await page.evaluate(() => !!document.activeElement.closest('dialog') && document.activeElement.tagName), 'TEXTAREA');
  await page.keyboard.type('Gleich geschrieben');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.match(await card(page, 'Sofort beschreiben').locator('.card-text').textContent(), /Gleich geschrieben/);
  assert.equal(await field.inputValue(), '', 'das Feld ist wieder leer');
  await s.close();
});

section('CSV-Import: Beispiel herunterladen, Vorschau, importieren, Export bearbeiten und wieder einlesen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'Bestehend');
  await menu(page, 'importCsvBtn');
  let d = dialog(page);
  const [download] = await Promise.all([page.waitForEvent('download'), d.locator('button', { hasText: 'Beispiel-CSV herunterladen' }).click()]);
  assert.equal(download.suggestedFilename(), 'FollowUp-Beispiel.csv');
  const sampleFile = path.join(TMP, 'beispiel.csv');
  await download.saveAs(sampleFile);
  assert.match(fs.readFileSync(sampleFile, 'utf8'), /^﻿Karte;Spalte;Unterstatus;Bahn;Priorität;Blockiert;Termin;Personen;Tags;Beschreibung;Schätzung \(Minuten\);ID\r\n/);
  // ohne Datei geht es nicht
  await d.locator('button[type=submit]').click();
  await d.locator('.form-error', { hasText: 'Bitte zuerst eine CSV-Datei wählen.' }).waitFor();
  await choose(page, sampleFile, () => d.locator('button', { hasText: 'Datei wählen…' }).click());
  await d.locator('.import-summary').waitFor();
  assert.equal(await d.locator('.import-summary').textContent(), '3 neue Karten · 0 Karten werden geändert');
  assert.match(await d.locator('.import-made').textContent(), /Neue Personen: Anna Keller, Beat Meier/);
  assert.equal(await page.locator('.card').count(), 1, 'die Vorschau ändert nichts');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await card(page, 'Idee ohne Details').waitFor();
  assert.deepEqual(await short(page), { 'Zu erledigen': ['Bestehend', 'Anforderungen sammeln', 'Idee ohne Details'], 'In Arbeit': ['Angebot prüfen'], 'Erledigt': [] });

  // Export, in der Tabelle bearbeiten (Spalte und Titel), wieder einlesen: dieselbe Karte ändert sich; dazu eine fehlerhafte Zeile
  await menu(page, 'exportBtn');
  await dialog(page).locator('input[value=csv]').check();
  const [exported] = await Promise.all([page.waitForEvent('download'), dialog(page).locator('button[type=submit]').click()]);
  const exportFile = path.join(TMP, 'rundreise.csv');
  await exported.saveAs(exportFile);
  const csv = fs.readFileSync(exportFile, 'utf8');
  const rows = csv.replace(/^﻿/, '').split('\r\n').filter(Boolean);
  const head = rows[0].split(';');
  const at = name => head.indexOf(name);
  const line = rows.find(r => r.startsWith('Bestehend;')).split(';');
  line[at('Karte')] = 'Bestehend, umbenannt';
  line[at('Spalte')] = 'Erledigt';
  const edited = path.join(TMP, 'bearbeitet.csv');
  fs.writeFileSync(edited, [head.join(';'), '"' + line[0] + '";' + line.slice(1).join(';'), 'Neu aus Tabelle;Prüfen', 'Falsch;;;;;;2026-13-45'].join('\n'));
  await menu(page, 'importCsvBtn');
  d = dialog(page);
  await choose(page, edited, () => d.locator('button', { hasText: 'Datei wählen…' }).click());
  await d.locator('.import-summary').waitFor();
  assert.equal(await d.locator('.import-summary').textContent(), '1 neue Karte · 1 Karte wird geändert');
  assert.match(await d.locator('.import-made').textContent(), /Neue Spalten: Prüfen/);
  assert.match(await d.locator('.import-errors').textContent(), /^Zeile 4: Dieses Datum gibt es nicht/);
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await card(page, 'Neu aus Tabelle').waitFor();
  assert.deepEqual(await short(page), { 'Zu erledigen': ['Anforderungen sammeln', 'Idee ohne Details'], 'In Arbeit': ['Angebot prüfen'], 'Prüfen': ['Neu aus Tabelle'], 'Erledigt': ['Bestehend, umbenannt'] });
  assert.match(await page.locator('#status').textContent(), /Import: 1 neue Karte, 1 Karte geändert\. 1 Zeile nicht übernommen\./);
  await s.close();
});

section('Schlüssel der Karten: auf der Karte, im Dialog, Link öffnet die Karte, Kürzel in den Einstellungen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await menu(page, 'settingsBtn');
  let d = dialog(page);
  assert.equal(await d.locator('input[name=cardPrefix]').inputValue(), 'K', 'ein Board ohne Namen: «K»');
  await d.locator('input[name=cardPrefix]').fill('fu');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await addCard(page, 'Zu erledigen', 'Erste');
  await addCard(page, 'Zu erledigen', 'Zweite');
  const key = await card(page, 'Zweite').locator('.card-key').textContent();
  assert.match(key, /^FU-\d+$/);
  await card(page, 'Zweite').click();
  d = dialog(page);
  assert.equal(await d.locator('h2').textContent(), `Karte ${key}`);
  assert.equal(await d.locator('.card-key-value').textContent(), key);
  assert.equal(await d.locator('a.card-link').count(), 0, 'der Link selbst steht nicht im Dialog');
  await s.context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await d.locator('button[name=copyLink]').click();
  await d.locator('.card-link-state').filter({ hasText: /\S/ }).waitFor();
  const state = await d.locator('.card-link-state').textContent();
  const link = state === 'Link kopiert.' ? await page.evaluate(() => navigator.clipboard.readText()) : state.replace(/^.*Der Link: /, '');
  assert.match(link, new RegExp(`#b=[^&]+&card=${key}$`));
  await d.locator('button', { hasText: 'Abbrechen' }).click();
  await saved(page);
  // der Link in einem neuen Tab öffnet die Karte; ein Schlüssel, den es nicht gibt, meldet sich
  const other = await s.context.newPage();
  await other.goto(link);
  await ready(other);
  await other.locator('dialog[open] h2', { hasText: `Karte ${key}` }).waitFor();
  assert.equal(await other.locator('dialog[open] input[name=title]').inputValue(), 'Zweite');
  await other.locator('dialog[open] button', { hasText: 'Abbrechen' }).click();
  await other.evaluate(() => { location.hash = '#card=FU-999'; });
  await other.locator('#status', { hasText: 'Die Karte «FU-999» gibt es in diesem Board nicht.' }).waitFor();
  await other.close();
  await s.close();
});

section('Tastatur: Alt+Zahl wechselt das Board', async () => {
  const s = await open();
  const { page } = s;
  const mk = async name => { await menu(page, 'newBoardBtn'); const d = dialog(page); await d.locator('input[name=name]').fill(name); await d.locator('button[type=submit]').click(); await page.waitForFunction(n => document.getElementById('boardName').textContent === n, name); };
  await mk('Eins'); await mk('Zwei'); await mk('Drei');
  await page.keyboard.press('Alt+1');
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Eins');
  await page.keyboard.press('Alt+3');
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Drei');
  await page.keyboard.press('Alt+2');
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Zwei');
  await page.keyboard.press('Alt+9'); // gibt es nicht: nichts geschieht
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#boardName').textContent(), 'Zwei');
  // auch aus einem Eingabefeld heraus; Alt+0 öffnet die Auswahl mit den Tasten daneben
  await page.focus('#searchInput');
  await page.keyboard.press('Alt+1');
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Eins');
  await page.keyboard.press('Alt+0');
  await page.locator('#boardList').waitFor();
  assert.deepEqual(await page.locator('#boardList .board-item .key').allTextContents(), ['Alt+1', 'Alt+2', 'Alt+3']);
  await page.keyboard.press('Escape');
  // in einem offenen Dialog wechselt nichts
  await menu(page, 'settingsBtn');
  await page.keyboard.press('Alt+2');
  await page.waitForTimeout(150);
  await dialog(page).locator('button', { hasText: 'Abbrechen' }).click();
  assert.equal(await page.locator('#boardName').textContent(), 'Eins');
  await s.close();
});

// ---------- v0.10.0 ----------

/** Öffnet die Karte, schreibt einen Kommentar (wahlweise mit Arbeit) und wartet, bis er in der Liste steht. */
async function comment(page, text, work) {
  const d = dialog(page);
  if (work) {
    if ((await d.locator('button[name=workToggle]').getAttribute('aria-pressed')) !== 'true') await d.locator('button[name=workToggle]').click();
    await d.locator('input[name=spent]').fill(work.spent);
    if (work.on) await d.locator('input[name=spentOn]').fill(work.on);
  }
  await d.locator('textarea[name=comment]').fill(text);
  await d.locator('button[name=postComment]').click();
  // geschrieben: das Feld ist leer und die Liste neu gezeichnet; abgelehnt: die Meldung steht da
  await page.waitForFunction(() => { const dlg = [...document.querySelectorAll('dialog[open]')].pop(); return dlg.querySelector('.comment-error').textContent || dlg.querySelector('textarea[name=comment]').value === ''; });
  await page.waitForTimeout(80);
}

section('Kommentare und Arbeit: erst nach der Ideensammlung, Zeit wie GitLab, Schätzung, Teilen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'Login prüfen');
  assert.equal(await column(page, 'Zu erledigen').locator('.backlog-mark').textContent(), 'Backlog', 'die erste Spalte ist die Ideensammlung');

  // in der Ideensammlung: noch keine Kommentare
  await card(page, 'Login prüfen').click();
  let d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  assert.equal(await d.locator('.card-comments .hint').textContent(), 'Kommentare gibt es, sobald die Karte aus der Ideensammlung gezogen ist.');
  assert.equal(await d.locator('[data-flow=started]').textContent(), 'noch in der Ideensammlung');
  assert.equal(await d.locator('input[name=estimate]').count(), 0, 'ohne Schätzungen kein Feld');
  await d.locator('button', { hasText: 'Abbrechen' }).click();

  // Einstellungen: Arbeit protokollieren und Zeitschätzungen einschalten, Dein Name
  await menu(page, 'settingsBtn');
  d = dialog(page);
  assert.equal(await d.locator('select[name=backlog] option:checked').textContent(), 'Zu erledigen');
  await d.locator('input[name=timeTracking]').check();
  await d.locator('input[name=estimates]').check();
  await d.locator('input[name=author]').fill('Anna');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });

  // aus der Ideensammlung gezogen: begonnen, Kommentare gehen
  await card(page, 'Login prüfen').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await column(page, 'In Arbeit').locator('.card', { hasText: 'Login prüfen' }).waitFor();
  await card(page, 'Login prüfen').click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  assert.match(await d.locator('[data-flow=started]').textContent(), /^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/);
  await d.locator('input[name=estimate]').fill('1d');
  await comment(page, 'Testlauf durchgeführt\n/protocol 1h 30m Unit-Tests');
  await comment(page, 'Review mit Beat', { spent: '45m' });
  assert.deepEqual(await d.locator('.comment .comment-body').allTextContents(), ['Testlauf durchgeführt', 'Review mit Beat']);
  assert.deepEqual(await d.locator('.comment-head strong').allTextContents(), ['Anna', 'Anna']);
  assert.deepEqual(await d.locator('.comment-time .time-chip').allTextContents(), ['1h 30m', '45m']);
  assert.equal(await d.locator('.comment-time li').first().locator('span').last().textContent(), 'Unit-Tests');
  // ein Fehler bleibt im Dialog, nichts wird geschrieben
  await comment(page, '/protocol 1h 2099-01-01');
  assert.equal(await d.locator('.comment-error').textContent(), 'Arbeit lässt sich nicht für ein Datum in der Zukunft erfassen (2099-01-01).');
  assert.equal(await d.locator('.comment').count(), 2);
  await comment(page, '/protocol drei Stunden');
  assert.match(await d.locator('.comment-error').textContent(), /^Diese Zeile lässt sich nicht lesen: «\/protocol drei Stunden»/);
  // das Feld «Schätzung» bleibt, was getippt wurde; Speichern setzt es
  assert.equal(await d.locator('input[name=estimate]').inputValue(), '1d');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open].card-dialog').waitFor({ state: 'detached' });
  const c = card(page, 'Login prüfen');
  assert.equal(await c.locator('.card-time').textContent(), '⏱ 2h 15m / 1d');
  assert.equal(await c.locator('.card-comments-count').textContent(), '💬 2');

  // /estimate im Kommentar setzt das Feld; über der Schätzung wird die Zeit rot
  await c.click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  await comment(page, '/estimate 2h');
  assert.equal(await d.locator('input[name=estimate]').inputValue(), '2h');
  assert.equal(await d.locator('.time-sum').textContent(), 'Erfasst 2h 15m von 2h');
  assert.equal(await d.locator('.time-sum').getAttribute('data-over'), 'true');
  await comment(page, '/estimate 1d 4h');
  // einen Kommentar löschen nimmt seine Arbeit mit
  await d.locator('.comment', { hasText: 'Review mit Beat' }).locator('.comment-delete').click();
  await dialog(page).locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open] .comment').length === 1);
  assert.equal(await d.locator('.time-sum').textContent(), 'Erfasst 1h 30m von 1d 4h');

  // teilen: in zwei, die Schätzung wird verteilt
  await d.locator('button', { hasText: /^Teilen$/ }).click();
  let sp = page.locator('dialog[open].split-dialog');
  assert.deepEqual(await sp.locator('input[name=part]').evaluateAll(n => n.map(x => x.value)), ['Login prüfen (1/2)', 'Login prüfen (2/2)']);
  assert.equal(await sp.locator('input[name=parts]').count(), 0, '«Teilen» fragt nicht nach der Zahl');
  assert.match(await sp.locator('.split-share').textContent(), /Die Schätzung 1d 4h wird verteilt: 6h für die erste Karte, 6h für jede weitere/);
  await sp.locator('input[name=part]').nth(1).fill('Login: Fehlerfälle');
  await sp.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await card(page, 'Login: Fehlerfälle').waitFor(); // das Board ist neu gezeichnet
  assert.deepEqual(await column(page, 'In Arbeit').locator('.card-title').allTextContents(), ['Login prüfen (1/2)', 'Login: Fehlerfälle']);
  assert.equal(await card(page, 'Login prüfen (1/2)').locator('.card-time').textContent(), '⏱ 1h 30m / 6h');
  assert.equal(await card(page, 'Login: Fehlerfälle').locator('.card-time').textContent(), '⏱ 0m / 6h');
  // aufteilen: die Zahl wird gefragt
  await card(page, 'Login: Fehlerfälle').click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  await d.locator('button', { hasText: 'Aufteilen…' }).click();
  sp = page.locator('dialog[open].split-dialog');
  await sp.locator('input[name=parts]').fill('4');
  await page.waitForFunction(() => document.querySelectorAll('dialog[open].split-dialog input[name=part]').length === 4);
  await sp.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await card(page, 'Login: Fehlerfälle (4/4)').waitFor();
  assert.equal(await column(page, 'In Arbeit').locator('.card').count(), 5);
  assert.equal(await card(page, 'Login: Fehlerfälle (4/4)').locator('.card-time').textContent(), '⏱ 0m / 1h 30m');

  // Verlauf und Export
  await menu(page, 'historyBtn');
  const texts = await dialog(page).locator('.history-what').allTextContents();
  for (const t of ['Arbeit erfasst: 1h 30m – Unit-Tests', 'Schätzung geändert von 1d auf 2h', 'geteilt in 2 Karten', 'kommentiert']) assert.ok(texts.some(x => x.includes(t)), `Verlauf: ${t}\n${texts.join('\n')}`);
  await closeDialog(dialog(page));
  await saved(page);
  await page.reload();
  await ready(page);
  assert.equal(await card(page, 'Login prüfen (1/2)').locator('.card-comments-count').textContent(), '💬 1');
  await s.close();
});

/** Eine Board-Datei mit Schema 6 (v0.9.1): Spalten ohne «Backlog», je eine Karte. */
function schema6Board(fileName, names) {
  const db = DB.create(SQL, { name: 'Alt' });
  names.forEach((name, i) => { const col = DB.createColumn(db, { name, isDone: i === names.length - 1 }); DB.createCard(db, col.id, { title: 'Karte ' + name }); });
  // auf Schema 6 zurück: ohne die neuen Spalten und Tabellen, ohne Ideensammlung
  db.run("DELETE FROM meta WHERE key = 'backlog_column'");
  db.run('DROP TABLE card_time'); db.run('DROP TABLE card_comments');
  db.run('UPDATE cards SET started_at = NULL, finished_at = NULL');
  db.run("UPDATE meta SET value = '6' WHERE key = 'schema'");
  db.run('PRAGMA user_version = 6');
  const file = path.join(TMP, fileName);
  fs.writeFileSync(file, Buffer.from(DB.exportBytes(db)));
  db.close();
  return file;
}

section('Ältere Datei ohne Spalte «Backlog»: FollowUp fragt nach der Ideensammlung', async () => {
  const file = schema6Board('Alt6.sqlite', ['Ideen', 'Doing', 'Review', 'Fertig']);
  const s = await open();
  const { page } = s;
  await choose(page, file, () => menu(page, 'openFileBtn'));
  const ask = page.locator('dialog[open].backlog-dialog');
  await ask.waitFor();
  assert.deepEqual(await ask.locator('select[name=backlog] option').allTextContents(), ['Ideen', 'Doing', 'Review'], 'keine Erledigt-Spalte');
  // später: in dieser Sitzung fragt es nicht mehr
  await ask.locator('button', { hasText: 'Später' }).click();
  await addCard(page, 'Ideen', 'neu');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  // nach dem Neuladen wieder; jetzt wählen
  await saved(page);
  await page.reload();
  await ready(page);
  await ask.waitFor();
  await ask.locator('select[name=backlog]').selectOption({ label: 'Doing' });
  await ask.locator('button[type=submit]').click();
  await ask.waitFor({ state: 'detached' });
  assert.equal(await column(page, 'Doing').locator('.backlog-mark').count(), 1);
  // eine Karte in «Review» ist schon begonnen: Kommentare gehen; in «Doing» noch nicht
  await card(page, 'Karte Review').click();
  let d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  assert.equal(await d.locator('textarea[name=comment]').count(), 1);
  await d.locator('button', { hasText: 'Abbrechen' }).click();
  await card(page, 'Karte Doing').click();
  d = dialog(page);
  await d.locator('.nn-editor').waitFor();
  assert.equal(await d.locator('textarea[name=comment]').count(), 0);
  await d.locator('button', { hasText: 'Abbrechen' }).click();
  await saved(page);
  await page.reload();
  await ready(page);
  await page.waitForTimeout(200);
  assert.equal(await page.locator('dialog[open]').count(), 0, 'gewählt: es fragt nicht mehr');
  // ändern in den Einstellungen
  await menu(page, 'settingsBtn');
  d = dialog(page);
  await d.locator('select[name=backlog]').selectOption({ label: 'Ideen' });
  await d.locator('button[type=submit]').click();
  await column(page, 'Ideen').locator('.backlog-mark').waitFor();
  await s.close();
});

section('Erinnerungen an fällige Karten: je Browser, meine oder alle, Mitteilung oder Leiste', async () => {
  const today = new Date();
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const plus = n => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };
  // Mitteilungen im Speicher: window.__notes zählt, was gemeldet wurde
  const s = await open({ init: () => {
    window.__notes = [];
    window.Notification = class { constructor(title, o) { window.__notes.push({ title, body: o && o.body }); } close() {} };
    window.Notification.permission = localStorage.getItem('test.permission') || 'default';
    window.Notification.requestPermission = async () => { window.Notification.permission = 'granted'; localStorage.setItem('test.permission', 'granted'); return 'granted'; };
  } });
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await menu(page, 'settingsBtn');
  let d = dialog(page);
  await d.locator('input[name=author]').fill('Anna Keller');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await closeDialog(await manage(page, 'peopleBtn', ['Anna Keller', 'Beat Meier']));
  for (const t of ['morgen meins', 'morgen fremd', 'nächste Woche', 'gestern']) await addCard(page, 'Zu erledigen', t);
  await editCard(page, 'morgen meins', { due: plus(1), people: ['Anna Keller'] });
  await editCard(page, 'morgen fremd', { due: plus(1), people: ['Beat Meier'] });
  await editCard(page, 'nächste Woche', { due: plus(7), people: ['Anna Keller'] });
  await editCard(page, 'gestern', { due: plus(-1), people: ['Anna Keller'] });

  // einschalten: ohne erlaubte Mitteilungen erscheint die Leiste
  await menu(page, 'remindersBtn');
  d = dialog(page);
  assert.match(await d.locator('.reminders-permission').textContent(), /Erlaubst du Mitteilungen/);
  await d.locator('input[name=remindersOn]').check();
  await d.locator('input[name=remindersDays]').fill('2');
  await d.locator('button[type=submit]').click();
  const bar = page.locator('#banners .banner', { hasText: 'fällig' });
  await bar.waitFor();
  assert.match(await bar.textContent(), /^2 Karten sind fällig oder bald fällig: (morgen meins|gestern) \(.*\), (morgen meins|gestern)/);
  assert.doesNotMatch(await bar.textContent(), /fremd|nächste Woche/);
  assert.equal(await page.evaluate(() => window.__notes.length), 0);

  // Mitteilungen erlauben: nach dem Neuladen meldet jede Karte sich einmal, nicht zweimal am selben Tag
  await menu(page, 'remindersBtn');
  d = dialog(page);
  await d.locator('button[name=remindersAllow]').click();
  await page.waitForFunction(() => document.querySelector('dialog[open] .reminders-permission').textContent.includes('erlaubt'));
  await d.locator('button', { hasText: 'Abbrechen' }).click();
  await saved(page);
  // die Prüfung nach dem Speichern läuft asynchron und schreibt «gemeldet»: erst wenn sie fertig ist, löschen – sonst schreibt
  // sie es nach dem Löschen wieder, und nach dem Neuladen gilt alles als schon gemeldet
  await page.waitForFunction(() => localStorage.getItem('followup.reminders.sent') != null);
  await page.evaluate(() => localStorage.removeItem('followup.reminders.sent'));
  // Chromium schreibt localStorage unter file:// verzögert: geht es beim Neuladen verloren, setzt dieses Skript die
  // Einstellungen wieder (nur was fehlt; «gemeldet» bleibt aussen vor, damit der zweite Neuladen es noch sieht)
  const keep = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'followup.reminders.sent').map(k => [k, localStorage.getItem(k)])));
  await s.context.addInitScript(values => { for (const [k, v] of Object.entries(values)) if (localStorage.getItem(k) == null) localStorage.setItem(k, v); if (window.Notification && values['test.permission']) window.Notification.permission = values['test.permission']; }, keep);
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => window.__notes.length === 2);
  assert.deepEqual((await page.evaluate(() => window.__notes.map(n => n.title))).sort(), ['Fällig: morgen meins', 'Überfällig: gestern']);
  assert.match(await page.evaluate(() => window.__notes[0].body), /^Unbenanntes Board · Termin \d{2}\.\d{2}\.\d{4}$/);
  await page.reload();
  await ready(page);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__notes.length), 0, 'heute schon gemeldet');

  // alle Karten, aus allen Boards dieses Browsers
  await menu(page, 'remindersBtn');
  d = dialog(page);
  await d.locator('input[name=remindersScope][value=all]').check();
  await d.locator('input[name=remindersDays]').fill('7');
  await d.locator('button[type=submit]').click();
  await bar.waitFor();
  await page.waitForFunction(() => /4 Karten/.test(document.querySelector('#banners .banner').textContent));
  await menu(page, 'newBoardBtn');
  d = dialog(page);
  await d.locator('input[name=name]').fill('Zweites');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.getElementById('boardName').textContent === 'Zweites');
  const list = await page.evaluate(async () => (await window.FollowUpApp.reminderList()).map(c => c.title).sort());
  assert.deepEqual(list, ['gestern', 'morgen fremd', 'morgen meins', 'nächste Woche'], 'auch aus dem Board, das gerade nicht offen ist');
  await s.close();
});

section('«Das bin ich»: eine Person des Boards wählen, Erinnerungen nur für ihre Karten und Karten ohne Person', async () => {
  const d0 = new Date(); d0.setDate(d0.getDate() + 1);
  const tomorrow = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  // ohne Personen gibt es nur «Dein Name»
  await menu(page, 'settingsBtn');
  let d = dialog(page);
  assert.equal(await d.locator('select[name=me]').count(), 0);
  await d.locator('input[name=author]').fill('Anna Keller');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await closeDialog(await manage(page, 'peopleBtn', ['Anna Keller', 'Beat Meier']));
  for (const t of ['für Anna', 'für Beat', 'für niemand']) await addCard(page, 'Zu erledigen', t);
  await editCard(page, 'für Anna', { due: tomorrow, people: ['Anna Keller'] });
  await editCard(page, 'für Beat', { due: tomorrow, people: ['Beat Meier'] });
  await editCard(page, 'für niemand', { due: tomorrow });
  await page.evaluate(() => localStorage.setItem('followup.reminders', JSON.stringify({ on: true, days: 2, scope: 'all' })));
  const titles = () => page.evaluate(async () => (await window.FollowUpApp.reminderList()).map(c => c.title).sort());
  assert.deepEqual(await titles(), ['für Anna', 'für Beat', 'für niemand'], 'ohne Wahl: alle');

  // Beat wählen: «Dein Name» folgt, Erinnerungen nur für Beat und Karten ohne Person – auch bei «Alle Karten»
  await menu(page, 'settingsBtn');
  d = dialog(page);
  assert.equal(await d.locator('select[name=me]').inputValue(), '');
  await d.locator('select[name=me]').selectOption({ label: 'Beat Meier' });
  assert.equal(await d.locator('input[name=author]').inputValue(), 'Beat Meier');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.deepEqual(await titles(), ['für Beat', 'für niemand']);
  await page.evaluate(() => localStorage.setItem('followup.reminders', JSON.stringify({ on: true, days: 2, scope: 'mine' })));
  assert.deepEqual(await titles(), ['für Beat', 'für niemand'], 'auch bei «Meine Karten»');

  // bleibt im Browser, nicht im Board; zurück auf niemand: wieder nach «Dein Name»
  await saved(page);
  await page.reload();
  await ready(page);
  await menu(page, 'settingsBtn');
  d = dialog(page);
  assert.equal(await d.locator('select[name=me] option:checked').textContent(), 'Beat Meier');
  await d.locator('select[name=me]').selectOption('');
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.deepEqual(await titles(), ['für Beat']);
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
  await column(page, 'Entwurf').waitFor(); // das neue Board kommt dazu, das offene bleibt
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

  // das vorige Board ist nicht ersetzt, es steht daneben
  await page.click('#boardNameBtn');
  assert.deepEqual(await page.locator('#boardList .board-item-name').allTextContents(), ['Unbenanntes Board', 'Blog']);
  await page.locator('#boardList .board-item').first().click();
  await card(page, 'bleibt in der Sicherung').waitFor();

  // ohne File System Access API: «Board-Datei öffnen…» liest über das Dateifeld und legt ein weiteres Board dazu
  assert.ok(await page.locator('#createFileBtn').isHidden());
  await choose(page, copy, () => menu(page, 'openFileBtn'));
  await card(page, 'Erster Beitrag').waitFor();
  await page.click('#boardNameBtn');
  assert.equal(await page.locator('#boardList .board-item').count(), 3);
  await page.keyboard.press('Escape');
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
  const untranslated = await page.evaluate(() => ['.topbar', '#filterbar', '#helpDialog', '#bootError'].flatMap(sel => NoNotesI18n.collect(document.querySelector(sel)))
    .filter(k => !NoNotesI18n.variants(k).length));
  assert.deepEqual(untranslated, []);

  await page.click('#viewMenuBtn');
  await Promise.all([page.waitForEvent('load'), page.selectOption('#langSelect', 'en')]); // die Seite lädt in der neuen Sprache neu
  await ready(page);
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.equal(await page.locator('#addColumnBtn').textContent(), '+ Column');
  assert.deepEqual(await page.locator('.menubar > .menu > button').allTextContents(), ['Board ▾', 'File ▾', 'View ▾']);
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

section('Menü eines Unterstatus: ganz sichtbar, nicht von der unterteilten Spalte abgeschnitten', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn');
  await page.locator('.column').nth(1).locator('.column-menu-btn').first().click();
  await page.locator('.popup-menu button', { hasText: 'Unterteilen' }).click();
  await page.locator('dialog[open] button[type=submit]').click();
  await page.waitForSelector('.subcolumn');
  const subs = page.locator('.sub-head .column-menu-btn');
  for (let i = 0; i < 2; i++) {
    await subs.nth(i).click();
    const visible = await page.locator('.popup-menu:not([hidden])').evaluate(panel => [...panel.querySelectorAll('button')].map(x => {
      const r = x.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === x || x.contains(hit);
    }));
    assert.deepEqual(visible, visible.map(() => true), `Unterstatus ${i + 1}: jeder Punkt des Menüs ist zu sehen und klickbar`);
    await page.keyboard.press('Escape');
  }
  // ein Punkt des Menüs wirkt
  await subs.nth(1).click();
  await page.locator('.popup-menu button', { hasText: 'Nach links' }).click();
  await page.waitForFunction(() => document.querySelector('.subcolumn .sub-name').textContent === 'Bereit');
  await s.close();
});

section('Verträge beim Überspringen: alle Spalten bis zum Ziel, je Spalte bestätigt; der Ausstieg verlangt nur seinen', async () => {
  const s = await open();
  const { page } = s;
  await page.click('#emptySimpleBtn'); // Zu erledigen, In Arbeit, Erledigt
  const contract = async (col, rules, confirm) => {
    await columnMenu(page, col, 'Vertrag');
    const d = dialog(page);
    for (const r of rules) await d.locator(`input[value=${r}]`).check();
    await d.locator('textarea[name=confirm]').fill(confirm.join('\n'));
    await d.locator('button[type=submit]').click();
    await column(page, col).locator('.contract-mark').waitFor();
  };
  await contract('In Arbeit', ['description'], ['Verstanden']);
  await contract('Erledigt', [], ['Abgenommen']);
  // die Spalte «Abgebrochen» als Ausstieg
  await page.click('#addColumnBtn');
  let d = dialog(page);
  await d.locator('input[name=name]').fill('Abgebrochen');
  await d.locator('input[name=exit]').check();
  await d.locator('button[type=submit]').click();
  await column(page, 'Abgebrochen').locator('.exit-mark').waitFor();
  await addCard(page, 'Zu erledigen', 'a');
  await addCard(page, 'Zu erledigen', 'Zweite');

  // direkt nach Erledigt: der Vertrag von «In Arbeit» gilt auch
  await card(page, 'a').dragTo(column(page, 'Erledigt').locator('.cards'));
  await refused(page, 'Vertrag von «In Arbeit»: Die Karte braucht eine Beschreibung.');
  assert.deepEqual((await short(page))['Zu erledigen'], ['a', 'Zweite']);
  await editCard(page, 'a', { description: 'Beschrieben' });
  await card(page, 'a').dragTo(column(page, 'Erledigt').locator('.cards'));
  d = dialog(page);
  assert.equal(await d.locator('h2').first().textContent(), 'Verträge bis «Erledigt»');
  assert.deepEqual(await d.locator('.contract-list > li').evaluateAll(l => l.map(x => x.textContent.trim())),
    ['In Arbeit', '✓ Die Karte hat eine Beschreibung', 'Verstanden', 'Erledigt', 'Abgenommen']);
  await d.locator('input[name=confirm]').first().check();
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('dialog[open] .form-error').textContent.includes('bestätigen'));
  assert.equal(await dialog(page).count(), 1, 'jeder Punkt muss bestätigt sein');
  await d.locator('input[name=confirm]').nth(1).check();
  await d.locator('button[type=submit]').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.deepEqual((await short(page)).Erledigt, ['a']);

  // «Zweite» ohne Beschreibung in den Ausstieg: nichts verlangt
  await card(page, 'Zweite').dragTo(column(page, 'Abgebrochen').locator('.cards'));
  await column(page, 'Abgebrochen').locator('.card', { hasText: 'Zweite' }).waitFor();
  assert.equal(await dialog(page).count(), 0);
  await s.close();
});

section('Verschieben verweigert: Meldung unten links mit Balken, Maus darüber hält sie, Ereignis für Erweiterungen und Gastgeber', async () => {
  const s = await open();
  const { page } = s;
  await page.clock.install();
  await page.click('#emptySimpleBtn');
  await addCard(page, 'Zu erledigen', 'a');
  await columnMenu(page, 'In Arbeit', 'Vertrag');
  const d = dialog(page);
  await d.locator('input[value=description]').check();
  await d.locator('button[type=submit]').click();
  await column(page, 'In Arbeit').locator('.contract-mark').waitFor();
  // das Ereignis am Board (DOM, kann absagen) und für Erweiterungen (card:move-refused)
  await page.evaluate(() => {
    window.__refused = [];
    window.__plugin = [];
    document.addEventListener('followup:move-refused', ev => window.__refused.push(ev.detail));
    const emit = window.FollowUpPlugins.emit;
    window.FollowUpPlugins.emit = (event, data) => { if (event === 'card:move-refused') window.__plugin.push(data); return emit(event, data); };
  });
  await card(page, 'a').focus();
  await page.keyboard.press('Alt+ArrowRight');
  const toast = page.locator('.toasts .toast-error');
  await toast.waitFor();
  assert.equal(await toast.locator('.toast-title').textContent(), '«a» nicht verschoben');
  assert.equal(await toast.locator('.toast-text').textContent(), 'Vertrag von «In Arbeit»: Die Karte braucht eine Beschreibung.');
  assert.equal(await page.evaluate(() => document.activeElement.closest('.card') && document.activeElement.closest('.card').textContent.includes('a')), true, 'nichts blockiert: der Fokus bleibt auf der Karte');
  const detail = (await page.evaluate(() => window.__refused))[0];
  assert.equal(detail.code, 'CONTRACT_DESCRIPTION');
  assert.deepEqual([detail.card.title, detail.from.name, detail.to.name], ['a', 'Zu erledigen', 'In Arbeit']);
  assert.match(detail.card.key, /^K-\d+$/);
  assert.equal((await page.evaluate(() => window.__plugin))[0].code, 'CONTRACT_DESCRIPTION');
  // unten links, über der Statusleiste; der Balken zeigt die Zeit
  const box = await toast.boundingBox();
  const bar = await page.locator('.statusbar').boundingBox();
  assert.ok(box.x < 40 && box.y + box.height <= bar.y, 'unten links über der Statusleiste');
  assert.ok(await toast.locator('.toast-bar').isVisible());
  // ohne Maus verschwindet sie nach der Zeit
  await page.clock.runFor(8500);
  await toast.waitFor({ state: 'detached' });
  // mit der Maus darüber: kein Balken mehr, sie bleibt, bis × sie schliesst
  await card(page, 'a').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await toast.waitFor();
  await toast.hover();
  assert.equal(await toast.locator('.toast-bar').isVisible(), false);
  await page.mouse.move(600, 400);
  await page.clock.runFor(30000);
  assert.equal(await toast.count(), 1, 'bleibt nach der Zeit');
  await toast.locator('.toast-close').click();
  await toast.waitFor({ state: 'detached' });
  // wer absagt (preventDefault), bekommt keine Meldung; das Ereignis kam trotzdem
  await page.evaluate(() => document.addEventListener('followup:move-refused', ev => ev.preventDefault()));
  await card(page, 'a').focus();
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForFunction(() => window.__refused.length === 3);
  assert.equal(await page.locator('.toasts .toast').count(), 0);
  await s.close();
});

section('Theme-Wechsler: Knöpfe unten rechts über der Statusleiste, Name mit Balken, anhalten, von Hand wechseln', async () => {
  const s = await open({ init: () => {
    if (!localStorage.getItem('followup.plugins')) {
      localStorage.setItem('followup.plugins', JSON.stringify(['themes.js', 'theme-wechsler.js']));
      localStorage.setItem('followup.plugin.theme-rotation.settings', JSON.stringify({ interval: 30, order: 'sequence', themes: ['nordlicht', 'sand', 'tiefsee'] }));
    }
  } });
  const { page } = s;
  await page.clock.install();
  await page.reload();
  await ready(page);
  const right = page.locator('.theme-rotation-controls.right');
  await right.waitFor();
  // alles in einer Gruppe unten rechts (seit 1.3.0, wie in Cockpit), über der Statusleiste, nicht darauf
  assert.equal(await page.locator('.theme-rotation-controls').count(), 1);
  assert.deepEqual(await right.locator('[data-rotation]').evaluateAll(n => n.map(b => b.dataset.rotation)), ['prev', 'pause', 'next']);
  const bar = await page.locator('.statusbar').boundingBox();
  const box = await right.boundingBox();
  assert.ok(box.y + box.height <= bar.y, 'über der Statusleiste');
  assert.ok(box.x + box.width > (page.viewportSize().width * .8), 'rechts');
  const themeId = () => page.evaluate(() => document.documentElement.dataset.themeId);
  const label = () => page.locator('.theme-rotation-name span').textContent();
  // von Hand: weiter und zurück; der Name folgt
  await page.click('[data-rotation="next"]');
  await page.waitForFunction(() => document.documentElement.dataset.themeId !== '');
  const first = await themeId();
  await page.click('[data-rotation="next"]');
  await page.waitForFunction(f => document.documentElement.dataset.themeId !== f, first);
  await page.click('[data-rotation="prev"]');
  await page.waitForFunction(f => document.documentElement.dataset.themeId === f, first);
  assert.ok((await label()).length > 0);
  // im Intervall: nach 30 Sekunden das nächste
  await page.clock.runFor(31000);
  await page.waitForFunction(f => document.documentElement.dataset.themeId !== f, first);
  // angehalten: die Zeit läuft, das Theme bleibt; das bleibt auch nach dem Neuladen
  await page.click('[data-rotation="pause"]');
  assert.equal(await page.locator('[data-rotation="pause"]').getAttribute('aria-pressed'), 'true');
  const held = await themeId();
  await page.clock.runFor(65000);
  assert.equal(await themeId(), held);
  await page.reload();
  await ready(page);
  await right.waitFor();
  assert.equal(await page.locator('[data-rotation="pause"]').getAttribute('aria-pressed'), 'true');
  await page.clock.runFor(65000);
  assert.equal(await themeId(), held);
  await s.close();
});

section('Bewegung: Themes mit Bewegung, Schalter «Bewegung», «Bewegung reduzieren» im System', async () => {
  const s = await open({ init: () => {
    if (!localStorage.getItem('followup.plugins')) localStorage.setItem('followup.plugins', JSON.stringify(['themes.js']));
  } });
  const { page } = s;
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => FollowUpTheme.list().length === 53);
  const state = () => page.evaluate(() => {
    const host = document.querySelector('.board-motion');
    return { moving: document.getElementById('board').classList.contains('board-moving'), shown: !!host && !host.hidden, layers: host ? host.querySelectorAll('.board-motion-layer').length : 0 };
  });
  // ein Theme mit Bewegung: die Ebenen liegen hinter dem Board, das Board ist durchsichtig
  await page.evaluate(() => FollowUpTheme.choose('tiefsee'));
  await page.waitForFunction(() => document.getElementById('board').classList.contains('board-moving'));
  assert.deepEqual(await state(), { moving: true, shown: true, layers: 2 });
  const host = await page.locator('.board-motion').boundingBox(), board = await page.locator('#board').boundingBox();
  assert.deepEqual([host.x, host.y, host.width, host.height].map(Math.round), [board.x, board.y, board.width, board.height].map(Math.round), 'genau hinter dem Board');
  // ein Theme ohne Bewegung: nichts bewegt sich
  await page.evaluate(() => FollowUpTheme.choose('sand'));
  await page.waitForFunction(() => !document.getElementById('board').classList.contains('board-moving'));
  assert.equal((await state()).shown, false);
  // der Schalter unter «Darstellung»: aus ist aus, auch nach dem Neuladen
  await page.evaluate(() => FollowUpTheme.choose('wabe'));
  await page.waitForFunction(() => document.getElementById('board').classList.contains('board-moving'));
  await menu(page, 'appearanceBtn');
  let d = dialog(page);
  const box = d.locator('input[name=themeMotion]');
  assert.equal(await box.isChecked(), true, 'ohne Wunsch des Systems zuerst an');
  await box.uncheck();
  await page.waitForFunction(() => !document.getElementById('board').classList.contains('board-moving'));
  assert.equal((await state()).shown, false);
  await closeDialog(d);
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.documentElement.dataset.themeId === 'wabe');
  assert.equal((await state()).moving, false);
  // «Bewegung reduzieren» im System: ohne eigene Wahl zuerst aus; wer den Haken setzt, bekommt sie trotzdem
  await page.evaluate(() => localStorage.removeItem('followup.theme.motion'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.documentElement.dataset.themeId === 'wabe');
  assert.equal((await state()).moving, false);
  await menu(page, 'appearanceBtn');
  d = dialog(page);
  assert.equal(await d.locator('input[name=themeMotion]').isChecked(), false);
  await d.locator('input[name=themeMotion]').check();
  await page.waitForFunction(() => document.getElementById('board').classList.contains('board-moving'));
  await closeDialog(d);
  // eigene Werte je Theme: «Bewegung anpassen…» zeigt die Regler des Themes; gespeichert wird nur, was vom Standard abweicht
  await menu(page, 'appearanceBtn');
  d = dialog(page);
  await d.locator('.motion-tune').click();
  const tune = page.locator('dialog.motion-dialog[open]');
  await tune.waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 1, '«Darstellung» ist zu: das Board ist die Vorschau');
  assert.match(await tune.locator('h2').textContent(), /Bewegung von «Wabe»/);
  assert.ok(await tune.locator('.motion-control').count() >= 10, 'alle Regler der Wabe');
  await tune.locator('input[name=pulse]').fill('5');
  await tune.locator('select[name=shape]').selectOption('radial');
  await tune.locator('button[type=submit]').click();
  await tune.waitFor({ state: 'detached' }).catch(() => tune.waitFor({ state: 'hidden' }));
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('followup.theme.motion.params'))), { wabe: { shape: 'radial', pulse: 5 } });
  assert.deepEqual(await page.evaluate(() => { const p = FollowUpMotion.paramsOf(FollowUpTheme.active()); return [p.pulse, p.shape, p.speed]; }), [5, 'radial', 100]);
  // «Standard» nimmt die eigenen Werte wieder weg; ungültige Werte im Speicher gelten nicht
  await menu(page, 'appearanceBtn');
  d = dialog(page);
  await d.locator('.motion-tune').click();
  await tune.waitFor();
  await tune.locator('button', { hasText: 'Standard' }).click();
  assert.equal(await tune.locator('input[name=pulse]').inputValue(), '3');
  await tune.locator('button[type=submit]').click();
  await page.waitForFunction(() => localStorage.getItem('followup.theme.motion.params') === null);
  assert.deepEqual(await page.evaluate(() => { localStorage.setItem('followup.theme.motion.params', JSON.stringify({ wabe: { pulse: 99, shape: 'spirale', nichts: 1 } })); return FollowUpMotion.userParams(FollowUpTheme.active()); }), { pulse: 6 });
  await page.evaluate(() => localStorage.removeItem('followup.theme.motion.params'));
  // ein fremdes Theme mit kaputter Bewegung wird abgelehnt
  assert.ok(await page.evaluate(() => !!FollowUpMotion.validate({ kind: 'tanz', build: () => ({}) }) && !!FollowUpMotion.validate({ kind: 'pan' }) && !!FollowUpMotion.validate({ kind: 'pan', build: () => ({}), controls: [{ key: 'speed', label: 'Tempo', type: 'range', min: 5, max: 1, step: 1 }] }) && FollowUpMotion.validate(null) === null));
  await s.close();
});

section('Absturz: Retro-Desktop zeigt wie zufällig einen blauen Bildschirm, der erst beim Neuladen geht, nie über offenem Text', async () => {
  const s = await open({ init: () => {
    if (!localStorage.getItem('followup.plugins')) localStorage.setItem('followup.plugins', JSON.stringify(['themes.js']));
  } });
  const { page } = s;
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => FollowUpTheme.list().length === 53);
  // das Theme hat 150 bis 86400 s; gewählt läuft eine Uhr, ein anderes Theme hält sie an
  await page.evaluate(() => FollowUpTheme.choose('retro-desktop'));
  assert.deepEqual(await page.evaluate(() => [FollowUpCrash.pending(), FollowUpCrash.shown()]), [true, false]);
  await page.evaluate(() => FollowUpTheme.choose('sand'));
  assert.equal(await page.evaluate(() => FollowUpCrash.pending()), false);
  // ein offener Dialog hält ihn auf: erst wenn er zu ist, kommt der Bildschirm
  await page.evaluate(() => FollowUpTheme.choose('retro-desktop'));
  await menu(page, 'appearanceBtn');
  await dialog(page).waitFor();
  await page.evaluate(() => FollowUpCrash.due());
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.crash-screen').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('.crash-screen').waitFor({ timeout: 5000 });
  const text = await page.locator('.crash-screen').innerText();
  assert.match(text, /Nur Neuladen der Seite entfernt diese Meldung/);
  assert.match(text, /Speicherabbild wird geschrieben: \d+ %/);
  // nichts geht mehr: Tasten bleiben hängen, das Board ist träge, ein anderes Theme nimmt ihn nicht weg
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.equal(await page.evaluate(() => document.getElementById('board').closest('[inert]') !== null), true);
  await page.evaluate(() => FollowUpTheme.choose('sand'));
  assert.equal(await page.locator('.crash-screen').count(), 1);
  // erst das Neuladen nimmt ihn weg; danach frühestens eine Woche später wieder (je Theme und Browser)
  const last = await page.evaluate(() => JSON.parse(localStorage.getItem('followup.theme.crash.last'))['retro-desktop']);
  assert.ok(Math.abs(last - Date.now()) < 60000);
  await page.reload();
  await ready(page);
  assert.equal(await page.locator('.crash-screen').count(), 0);
  await page.evaluate(() => FollowUpTheme.choose('retro-desktop'));
  await page.waitForFunction(() => FollowUpCrash.pending());
  assert.ok(await page.evaluate(last => FollowUpCrash.dueAt() >= last + 7 * 24 * 3600 * 1000, last));
  // ein fremdes Theme mit unmöglichen Zeiten wird abgelehnt
  assert.ok(await page.evaluate(() => !!FollowUpCrash.validate({ min: 5, max: 10 }) && !!FollowUpCrash.validate({ min: 100, max: 50 }) && !!FollowUpCrash.validate('bald') && FollowUpCrash.validate(null) === null && FollowUpCrash.validate({ min: 150, max: 86400 }) === null));
  await s.close();
});

section('Eingebettet: FollowUpEmbed.mount in einer fremden Seite (embed/, Beispiel packages/embed/demo.html)', async () => {
  const demo = pathToFileURL(path.join(ROOT, 'packages', 'embed', 'demo.html')).href;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-CH' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(demo + '#card=CP-7');
  await page.waitForSelector('.fu-embed .card');
  // ein schlankes Board ({ columns: [{ id, name, cards: [{ id, title }] }] }) mit Vorgaben; Schlüssel aus dem Kürzel
  assert.deepEqual(await page.locator('.fu-embed .card-key').allTextContents(), ['CP-3', 'CP-4', 'CP-7', 'CP-12']);
  // der Link #card=CP-7 öffnet die Karte in der Ansicht des Gastgebers (onCardOpen)
  await page.waitForFunction(() => !document.getElementById('detail').hidden);
  assert.equal(await page.locator('#detailKey').textContent(), 'CP-7');
  await page.click('#detailClose');
  // Kopf der Spalte: was der Gastgeber zeichnet; ohne editColumns kein Menü und kein Ziehen der Spalten
  assert.deepEqual(await page.locator('.fu-embed .column-extra .host-badge').allTextContents(), ['Σ 2', 'Σ 1', 'Σ 1']);
  assert.equal(await page.locator('.fu-embed .column-menu-btn').count(), 0);
  assert.equal(await page.locator('.fu-embed .column-head[draggable=true]').count(), 0);
  // das lang der Seite bleibt, das Element trägt die Sprache der Ansicht
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'de');
  assert.equal(await page.locator('#host').getAttribute('lang'), 'de');
  // anlegen, mit der Tastatur verschieben, öffnen, löschen: alles über das Backend des Gastgebers
  await page.locator('.fu-embed [data-lane="1"] .add-card input').fill('Neu im Cockpit');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.fu-embed .card').length === 5);
  await page.locator('.fu-embed .card', { hasText: 'Offerte prüfen' }).focus();
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForFunction(() => [...document.querySelectorAll('.fu-embed [data-lane="2"] .card-title')].some(n => n.textContent === 'Offerte prüfen'));
  assert.equal(await page.evaluate(() => document.activeElement.closest('.card').dataset.id), '3', 'der Fokus bleibt auf der verschobenen Karte');
  await page.locator('.fu-embed .card', { hasText: 'Neu im Cockpit' }).click();
  assert.equal(await page.locator('#detailKey').textContent(), 'CP-13');
  await page.locator('.fu-embed .card', { hasText: 'Neu im Cockpit' }).focus();
  await page.keyboard.press('Delete');
  const confirm = page.locator('#host dialog[open]');
  await confirm.waitFor();
  await confirm.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelectorAll('.fu-embed .card').length === 4);
  // «In Arbeit» ist voll: das Backend des Gastgebers verweigert (Fehler mit code aus BACKEND.md), Ereignis und Meldung im Element
  await page.evaluate(() => {
    window.__refused = [];
    document.getElementById('host').addEventListener('followup:move-refused', ev => window.__refused.push(ev.detail));
  });
  await page.locator('.fu-embed .card', { hasText: 'Sitzung vorbereiten' }).focus();
  await page.keyboard.press('Alt+ArrowLeft');
  const embToast = page.locator('#host .toasts .toast-error');
  await embToast.waitFor();
  assert.equal(await embToast.locator('.toast-text').textContent(), 'Die Spalte «In Arbeit» ist voll (WIP-Limite 2).');
  assert.deepEqual(await page.evaluate(() => [window.__refused[0].code, window.__refused[0].card.key, window.__refused[0].to.name]), ['WIP_LIMIT', 'CP-12', 'In Arbeit']);
  const eb = await embToast.boundingBox();
  const hb = await page.locator('#host').boundingBox();
  assert.ok(eb.x - hb.x < 40 && hb.y + hb.height - (eb.y + eb.height) < 40, 'unten links im Element');
  await embToast.locator('.toast-close').click();
  // eigene Karten: der Inhalt kommt vom Gastgeber, die Hülle (Tastatur, Ziehen) bleibt
  await page.check('#customCards');
  await page.waitForSelector('.fu-embed .card.card-custom .host-card');
  assert.equal(await page.locator('.fu-embed .card.card-custom[tabindex="0"][draggable="true"]').count(), 4);
  // Fassung: dunkel nach Wahl des Gastgebers; die Farben gelten nur im Element, die Seite behält ihre
  await page.selectOption('#theme', 'dark');
  assert.equal(await page.locator('#host').getAttribute('data-theme'), 'dark');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.fu-embed')).getPropertyValue('--bg').trim()), '#101216');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(250, 247, 240)');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.host-bar')).fontFamily), 'Georgia, serif', 'das Stylesheet greift nicht in die Seite');
  // der Gastgeber überschreibt Variablen auf .fu-embed (hier nur hell)
  await page.selectOption('#theme', 'light');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.fu-embed')).getPropertyValue('--accent').trim()), '#8a4b08');

  // ohne onCardOpen: der Dialog der Karte von FollowUp, im Element; ohne createCard kein Feld «Karte hinzufügen»
  await page.evaluate(() => {
    window.demoView.destroy();
    const cards = [{ id: 1, title: 'Eins', description: '' }];
    window.updates = [];
    window.second = window.FollowUpEmbed.mount(document.getElementById('host'), {
      language: 'en',
      backend: {
        getBoard: async () => ({ name: 'Zwei', cardPrefix: 'ZW', columns: [{ id: 10, name: 'Offen', cards: JSON.parse(JSON.stringify(cards)) }] }),
        updateCard: async (id, patch) => { window.updates.push(patch); Object.assign(cards[0], patch); return cards[0]; },
        listComments: async () => [], listHistory: async () => [],
      },
      cardLink: card => 'https://cockpit.example/#card=' + card.key,
    });
  });
  await page.waitForSelector('.fu-embed .card');
  assert.equal(await page.locator('.fu-embed .add-card:visible').count(), 0);
  assert.equal(await page.locator('#host').getAttribute('lang'), 'en');
  await page.locator('.fu-embed .card').click();
  const d = page.locator('#host dialog[open]');
  await d.waitFor();
  assert.equal(await d.locator('.card-key-value').textContent(), 'ZW-1');
  await d.locator('input[name=title]').fill('Eins geändert');
  await d.locator('button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('.fu-embed .card-title').textContent === 'Eins geändert');
  assert.equal(await page.evaluate(() => window.updates[0].title), 'Eins geändert');
  // destroy räumt auf
  await page.evaluate(() => window.second.destroy());
  assert.equal(await page.locator('#host').getAttribute('class'), 'host-board');
  assert.equal(await page.locator('#host *').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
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
