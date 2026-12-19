#!/usr/bin/env node
/* FollowUp – Tests ohne Browser: Regeln, Datenschicht (sql.js in Node), Backend-Vertrag, Schichten, Sprachpaket. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ROOT, assert, section, run, throwsCode } = require('./lib.cjs');

// Die Browser-Dateien sind IIFEs auf window; in Node ist das globalThis.
globalThis.window = globalThis;
for (const f of ['vendor/nonotes/packages/core/i18n.js', 'packages/core/rules.js', 'packages/core/templates.js', 'packages/core/export.js', 'packages/core/backend.js', 'packages/data/db.js',
  'packages/store-local/backend-local.js', 'packages/agent/catalog.js']) {
  require(path.join(ROOT, f));
}
const initSqlJs = require(path.join(ROOT, 'vendor/nonotes/vendor/sql.js/sql-asm.js'));
const R = globalThis.FollowUpRules;
const DB = globalThis.FollowUpDB;
const B = globalThis.FollowUpBackend;

let SQL;
const names = db => DB.getBoard(db).columns.map(c => c.name);
const titles = (db, name) => DB.getBoard(db).columns.find(c => c.name === name).cards.map(c => c.title);

/** Board mit drei Spalten und Karten: Offen (a, b), In Arbeit (c), Fertig (d). */
function sample(name) {
  const db = DB.create(SQL, { name: name || 'Muster' });
  const offen = DB.createColumn(db, { name: 'Offen' });
  const arbeit = DB.createColumn(db, { name: 'In Arbeit', wipLimit: 2 });
  const fertig = DB.createColumn(db, { name: 'Fertig', isDone: true });
  DB.createCard(db, offen.id, { title: 'a' });
  DB.createCard(db, offen.id, { title: 'b' });
  DB.createCard(db, arbeit.id, { title: 'c' });
  DB.createCard(db, fertig.id, { title: 'd' });
  return { db, offen, arbeit, fertig };
}

section('Regeln: Limiten und Eingaben', () => {
  assert.equal(R.cleanWipLimit(''), null);
  assert.equal(R.cleanWipLimit('3'), 3);
  for (const bad of [0, -1, 1.5, 'x', 1000]) throwsCode(() => R.cleanWipLimit(bad), 'INVALID_WIP');
  assert.equal(R.wipState(1, null), 'none');
  assert.equal(R.wipState(1, 2), 'ok');
  assert.equal(R.wipState(2, 2), 'full');
  assert.equal(R.wipState(3, 2), 'over');
  assert.equal(R.wipAllows(2, 2, 'warn'), true);
  assert.equal(R.wipAllows(2, 2, 'block'), false);
  assert.equal(R.wipAllows(1, 2, 'block'), true);
  assert.equal(R.cleanName('  Zu \n erledigen  '), 'Zu erledigen');
});

section('Regeln: Struktur und Zuordnung', () => {
  const s = R.cleanStructure({ name: 'Vorlage', columns: [{ name: 'Backlog' }, { name: 'Offen', wipLimit: 3 }, { name: 'Erledigt', isDone: true }] });
  assert.deepEqual(s.columns.map(c => c.name), ['Backlog', 'Offen', 'Erledigt']);
  assert.equal(s.wipMode, 'warn');
  throwsCode(() => R.cleanStructure({ columns: [] }), 'STRUCTURE_EMPTY');
  throwsCode(() => R.cleanStructure({}), 'STRUCTURE_INVALID');
  throwsCode(() => R.cleanStructure({ columns: [{ name: ' ' }] }), 'STRUCTURE_INVALID');
  const existing = [{ id: 7, name: 'offen', cards: 4 }, { id: 8, name: 'Review', cards: 1 }, { id: 9, name: 'X', cards: 0 }, { id: 10, name: 'Y', cards: 2 }];
  // gleicher Name gewinnt, sonst dieselbe Stelle, sonst die letzte
  assert.deepEqual(R.suggestMapping(existing, s), { 7: 1, 8: 1, 9: 2, 10: 2 });
  throwsCode(() => R.checkMapping(existing, s, { 7: 1, 8: 0, 9: 2 }), 'MAPPING_INCOMPLETE');
  throwsCode(() => R.checkMapping(existing, s, { 7: 1, 8: 5, 9: 2, 10: 0 }), 'MAPPING_INCOMPLETE');
  throwsCode(() => R.checkMapping(existing, s, { 7: 1, 8: '', 9: 2, 10: 0 }), 'MAPPING_INCOMPLETE');
  assert.deepEqual(R.checkMapping(existing, s, { 7: '1', 8: 0, 9: 2, 10: 0 }), { 7: 1, 8: 0, 9: 2, 10: 0 });
  const preview = R.previewMapping(existing, s, { 7: 1, 8: 0, 9: 2, 10: 0 });
  assert.deepEqual(preview.map(p => p.cards), [3, 4, 0]);
  assert.equal(preview[1].state, 'over');
});

section('Datenschicht: Board, Spalten, Karten', () => {
  const { db, offen, arbeit, fertig } = sample();
  let board = DB.getBoard(db);
  assert.equal(board.name, 'Muster');
  assert.equal(board.schema, DB.SCHEMA);
  assert.match(board.id, /.{8,}/);
  assert.deepEqual(names(db), ['Offen', 'In Arbeit', 'Fertig']);
  assert.deepEqual(DB.counts(db), { columns: 3, cards: 4 });
  assert.equal(board.columns[2].isDone, true);

  throwsCode(() => DB.createColumn(db, { name: '  ' }), 'NAME_REQUIRED');
  throwsCode(() => DB.createCard(db, offen.id, { title: '' }), 'TITLE_REQUIRED');
  throwsCode(() => DB.createCard(db, 999, { title: 'x' }), 'COLUMN_NOT_FOUND');
  throwsCode(() => DB.updateCard(db, 999, { title: 'x' }), 'CARD_NOT_FOUND');

  DB.moveColumn(db, fertig.id, 0);
  assert.deepEqual(names(db), ['Fertig', 'Offen', 'In Arbeit']);
  DB.moveColumn(db, fertig.id, 99);
  assert.deepEqual(names(db), ['Offen', 'In Arbeit', 'Fertig']);
  assert.deepEqual(DB.getBoard(db).columns.map(c => c.position), [0, 1, 2]);

  const a = DB.getBoard(db).columns[0].cards[0];
  DB.moveCard(db, a.id, offen.id, 1); // innerhalb der Spalte
  assert.deepEqual(titles(db, 'Offen'), ['b', 'a']);
  DB.moveCard(db, a.id, arbeit.id, 0); // in eine andere Spalte, an den Anfang
  assert.deepEqual(titles(db, 'Offen'), ['b']);
  assert.deepEqual(titles(db, 'In Arbeit'), ['a', 'c']);
  assert.equal(DB.getBoard(db).columns[1].wipState, 'full');
  DB.moveCard(db, a.id, fertig.id); // ohne Stelle: ans Ende
  assert.deepEqual(titles(db, 'Fertig'), ['d', 'a']);

  const updated = DB.updateCard(db, a.id, { title: ' A neu ', description: 'Zeile 1\nZeile 2' });
  assert.equal(updated.title, 'A neu');
  assert.equal(updated.description, 'Zeile 1\nZeile 2');
  DB.updateColumn(db, arbeit.id, { name: 'Doing', wipLimit: '' });
  assert.equal(DB.getBoard(db).columns[1].wipLimit, null);
  throwsCode(() => DB.updateColumn(db, arbeit.id, { wipLimit: 0 }), 'INVALID_WIP');

  throwsCode(() => DB.deleteColumn(db, fertig.id), 'COLUMN_NOT_EMPTY');
  assert.deepEqual(DB.deleteColumn(db, fertig.id, offen.id), { deleted: fertig.id, moved: 2 });
  assert.deepEqual(titles(db, 'Offen'), ['b', 'd', 'A neu']);
  DB.deleteCard(db, a.id);
  assert.deepEqual(DB.getBoard(db).columns[0].cards.map(c => c.position), [0, 1]);
  DB.setBoardName(db, 'Neu');
  assert.equal(DB.getBoard(db).name, 'Neu');
  db.close();
});

section('Datenschicht: WIP-Limiten hinweisen und durchsetzen', () => {
  const { db, offen, arbeit } = sample();
  // hinweisen (Vorgabe): die Limite hält nichts auf, die Spalte meldet ihren Zustand
  DB.createCard(db, arbeit.id, { title: 'e' });
  DB.createCard(db, arbeit.id, { title: 'f' });
  assert.equal(DB.getBoard(db).columns[1].wipState, 'over');
  // durchsetzen: weder anlegen noch hineinschieben, hinaus und innerhalb geht
  DB.setWipMode(db, 'block');
  throwsCode(() => DB.setWipMode(db, 'egal'), 'INVALID_WIP_MODE');
  const err = throwsCode(() => DB.createCard(db, arbeit.id, { title: 'g' }), 'WIP_LIMIT');
  assert.deepEqual(err.params, { spalte: 'In Arbeit', limite: 2 });
  const b = DB.getBoard(db).columns[0].cards[1];
  throwsCode(() => DB.moveCard(db, b.id, arbeit.id, 0), 'WIP_LIMIT');
  assert.deepEqual(titles(db, 'Offen'), ['a', 'b'], 'ein abgelehnter Zug ändert nichts');
  const c = DB.getBoard(db).columns[1].cards[0];
  DB.moveCard(db, c.id, arbeit.id, 2);
  assert.deepEqual(titles(db, 'In Arbeit'), ['e', 'f', 'c']);
  DB.moveCard(db, c.id, offen.id);
  DB.moveCard(db, DB.getBoard(db).columns[1].cards[0].id, offen.id);
  DB.moveCard(db, b.id, arbeit.id); // wieder Platz
  assert.equal(DB.getBoard(db).columns[1].wipState, 'full');
  db.close();
});

section('Datenschicht: Datei schreiben, öffnen, ablehnen', () => {
  const { db } = sample('Rundreise');
  const bytes = DB.exportBytes(db);
  assert.ok(DB.isSqlite(bytes));
  const again = DB.open(SQL, bytes);
  assert.deepEqual(DB.getBoard(again), DB.getBoard(db));
  again.close();

  throwsCode(() => DB.open(SQL, new Uint8Array(300)), 'NOT_SQLITE_FILE');
  throwsCode(() => DB.open(SQL, new TextEncoder().encode('Hallo'.repeat(50))), 'NOT_SQLITE_FILE');
  const fremd = new SQL.Database();
  fremd.run('CREATE TABLE notes (id INTEGER)');
  throwsCode(() => DB.open(SQL, fremd.export()), 'NOT_FOLLOWUP_FILE');
  db.run('PRAGMA user_version = 99');
  const err = throwsCode(() => DB.open(SQL, DB.exportBytes(db)), 'SCHEMA_TOO_NEW');
  assert.deepEqual(err.params, { version: 99, unterstuetzt: DB.SCHEMA });
  db.close();
});

section('Struktur übernehmen: leeres Board', () => {
  const { db: quelle } = sample('Vorlage');
  const structure = DB.getStructure(quelle);
  assert.deepEqual(structure, { format: 4, name: 'Vorlage', wipMode: 'warn', columns: [
    { name: 'Offen', wipLimit: null, isDone: false, contract: null, subs: [], isBacklog: true }, { name: 'In Arbeit', wipLimit: 2, isDone: false, contract: null, subs: [] },
    { name: 'Fertig', wipLimit: null, isDone: true, contract: null, subs: [] }] });
  assert.ok(!JSON.stringify(structure).includes('"title"'), 'die Struktur trägt keine Karten');

  const ziel = DB.create(SQL, { name: 'Neu' });
  const result = DB.applyStructure(ziel, JSON.parse(JSON.stringify(structure)), {});
  assert.deepEqual(result, { columns: 3, replaced: 0, moved: 0, over: [] });
  assert.deepEqual(names(ziel), ['Offen', 'In Arbeit', 'Fertig']);
  assert.equal(DB.counts(ziel).cards, 0, 'keine Karte kommt mit');
  const board = DB.getBoard(ziel);
  assert.equal(board.columns[1].wipLimit, 2);
  assert.equal(board.columns[2].isDone, true);
  assert.equal(board.structureFrom, 'Vorlage');
  assert.equal(board.name, 'Neu', 'der eigene Name bleibt');
  assert.equal(DB.counts(quelle).cards, 4, 'die Quelle bleibt, wie sie war');
  quelle.close(); ziel.close();
});

section('Struktur übernehmen: bestehende Spalten zuordnen', () => {
  const { db, offen, arbeit, fertig } = sample('Ziel');
  DB.createCard(db, arbeit.id, { title: 'e' });
  const structure = { name: 'Team-Vorlage', wipMode: 'block', columns: [
    { name: 'Eingang' }, { name: 'Umsetzung', wipLimit: 2 }, { name: 'Abnahme', wipLimit: 1 }, { name: 'Fertig', isDone: true }] };

  // ohne vollständige Zuordnung geschieht nichts
  throwsCode(() => DB.applyStructure(db, structure, { [offen.id]: 0, [arbeit.id]: 1 }), 'MAPPING_INCOMPLETE');
  assert.deepEqual(names(db), ['Offen', 'In Arbeit', 'Fertig']);
  throwsCode(() => DB.applyStructure(db, { columns: [] }, {}), 'STRUCTURE_EMPTY');

  // Offen und In Arbeit landen beide in «Umsetzung»: erst die Karten der linken Spalte
  const result = DB.applyStructure(db, structure, { [offen.id]: 1, [arbeit.id]: 1, [fertig.id]: 3 });
  assert.deepEqual(result, { columns: 4, replaced: 3, moved: 5, over: ['Umsetzung'] });
  assert.deepEqual(names(db), ['Eingang', 'Umsetzung', 'Abnahme', 'Fertig']);
  assert.deepEqual(titles(db, 'Eingang'), []);
  assert.deepEqual(titles(db, 'Umsetzung'), ['a', 'b', 'c', 'e']);
  assert.deepEqual(titles(db, 'Fertig'), ['d']);
  const board = DB.getBoard(db);
  assert.deepEqual(board.columns.map(c => c.position), [0, 1, 2, 3]);
  assert.deepEqual(board.columns[1].cards.map(c => c.position), [0, 1, 2, 3]);
  assert.equal(board.columns[1].wipState, 'over');
  assert.equal(board.wipMode, 'block', 'der Umgang mit Limiten gehört zur Struktur');
  assert.equal(board.structureFrom, 'Team-Vorlage');
  assert.equal(DB.counts(db).cards, 5, 'keine Karte geht verloren');
  // und die Datei bleibt gültig
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again), board);
  again.close(); db.close();
});

section('Regeln: Struktur mit Unterstatus', () => {
  const s = R.cleanStructure({ name: 'V', columns: [
    { name: 'Todo' }, { name: 'Doing', wipLimit: 3, subs: [{ name: ' In Progress ', wipLimit: '2' }, { name: 'Ready' }] }, { name: 'Done', isDone: true }] });
  assert.deepEqual(s.columns[1].subs, [{ name: 'In Progress', wipLimit: 2, contract: null }, { name: 'Ready', wipLimit: null, contract: null }]);
  assert.deepEqual(s.columns[0].subs, []);
  for (const subs of [[{ name: 'nur einer' }], [{ name: 'a' }, { name: 'b' }, { name: 'c' }], [{ name: 'a' }, { name: ' ' }]]) {
    throwsCode(() => R.cleanStructure({ columns: [{ name: 'X', subs }] }), 'STRUCTURE_INVALID');
  }
  throwsCode(() => R.cleanStructure({ columns: [{ name: 'X', subs: [{ name: 'a', wipLimit: 0 }, { name: 'b' }] }] }), 'INVALID_WIP');
  const leaves = R.structureLeaves(s);
  assert.deepEqual(leaves.map(l => l.label), ['Todo', 'Doing › In Progress', 'Doing › Ready', 'Done']);
  assert.deepEqual(leaves.map(l => [l.column, l.sub]), [[0, null], [1, 0], [1, 1], [2, null]]);
  // Vorschlag: ganze Bezeichnung, sonst Name des Unterstatus, sonst die Stelle
  const existing = [{ id: 1, name: 'Ready', label: 'Arbeit › Ready', cards: 2 }, { id: 2, name: 'In Progress', label: 'Doing › In Progress', cards: 2 }, { id: 3, name: 'Fertig', label: 'Fertig', cards: 1 }];
  assert.deepEqual(R.suggestMapping(existing, s), { 1: 2, 2: 1, 3: 2 });
  throwsCode(() => R.checkMapping(existing, s, { 1: 2, 2: 1, 3: 4 }), 'MAPPING_INCOMPLETE');
  assert.equal(throwsCode(() => R.checkMapping(existing, s, { 1: 2, 3: 0 }), 'MAPPING_INCOMPLETE').params.spalte, 'Doing › In Progress');
  // Vorschau: die Limite der Spalte zählt über beide Unterstatus
  const preview = R.previewMapping(existing, s, { 1: 2, 2: 1, 3: 3 });
  assert.deepEqual(preview.map(p => [p.label, p.cards, p.state, p.parentState]), [
    ['Todo', 0, 'none', 'none'], ['Doing › In Progress', 2, 'full', 'over'], ['Doing › Ready', 2, 'none', 'over'], ['Done', 1, 'none', 'none']]);
});

section('Unterteilte Spalte: unterteilen, Karten, Limiten, aufheben', () => {
  const { db, offen, arbeit, fertig } = sample(); // Offen (a, b), In Arbeit (c) Limite 2, Fertig (d)
  throwsCode(() => DB.splitColumn(db, arbeit.id, [{ name: 'A' }]), 'NAME_REQUIRED');
  throwsCode(() => DB.splitColumn(db, arbeit.id, [{ name: 'A' }, { name: '' }]), 'NAME_REQUIRED');
  throwsCode(() => DB.splitColumn(db, arbeit.id, [{ name: 'A', wipLimit: -1 }, { name: 'B' }]), 'INVALID_WIP');
  const split = DB.splitColumn(db, arbeit.id, [{ name: 'In Progress', wipLimit: 1 }, { name: 'Ready' }]);
  assert.deepEqual(split.subs.map(s => [s.name, s.wipLimit, s.position, s.parentId, s.count]), [['In Progress', 1, 0, arbeit.id, 1], ['Ready', null, 1, arbeit.id, 0]]);
  const [prog, ready] = split.subs;
  let col = DB.getBoard(db).columns[1];
  assert.deepEqual([col.cards, col.count, col.wipState, col.subs[0].cards.map(c => c.title), col.subs[0].wipState], [[], 1, 'ok', ['c'], 'full'], 'die Karten kommen in den linken Unterstatus');
  assert.deepEqual(DB.counts(db), { columns: 3, cards: 4 }, 'Unterstatus zählen nicht als Spalten');
  throwsCode(() => DB.splitColumn(db, arbeit.id, [{ name: 'A' }, { name: 'B' }]), 'ALREADY_SPLIT');
  throwsCode(() => DB.splitColumn(db, ready.id, [{ name: 'A' }, { name: 'B' }]), 'SUB_NOT_SPLITTABLE');
  throwsCode(() => DB.deleteColumn(db, ready.id), 'SUB_NOT_DELETABLE');
  throwsCode(() => DB.unsplitColumn(db, offen.id), 'NOT_SPLIT');
  assert.equal(throwsCode(() => DB.createCard(db, arbeit.id, { title: 'x' }), 'COLUMN_IS_SPLIT').params.spalte, 'In Arbeit');
  const a = DB.getBoard(db).columns[0].cards[0];
  throwsCode(() => DB.moveCard(db, a.id, arbeit.id), 'COLUMN_IS_SPLIT');

  // hinweisen: nichts hält auf; die Spalte zählt beide Unterstatus gegen ihre Limite 2
  DB.moveCard(db, a.id, ready.id);
  DB.createCard(db, ready.id, { title: 'e' });
  col = DB.getBoard(db).columns[1];
  assert.deepEqual([col.count, col.wipState, col.subs[1].cards.map(c => c.title)], [3, 'over', ['a', 'e']]);

  // durchsetzen: der volle Unterstatus lehnt ab, die volle Spalte auch – ausser beim Wechsel zwischen ihren Unterstatus
  DB.setWipMode(db, 'block');
  const b = DB.getBoard(db).columns[0].cards[0];
  let err = throwsCode(() => DB.moveCard(db, b.id, prog.id), 'WIP_LIMIT');
  assert.deepEqual(err.params, { spalte: 'In Arbeit › In Progress', limite: 1 });
  err = throwsCode(() => DB.moveCard(db, b.id, ready.id), 'WIP_LIMIT');
  assert.deepEqual(err.params, { spalte: 'In Arbeit', limite: 2 });
  throwsCode(() => DB.createCard(db, ready.id, { title: 'f' }), 'WIP_LIMIT');
  const c = DB.getBoard(db).columns[1].subs[0].cards[0];
  DB.moveCard(db, c.id, ready.id, 0); // In Progress → Ready: die Summe bleibt
  assert.deepEqual(DB.getBoard(db).columns[1].subs.map(s => s.cards.map(x => x.title)), [[], ['c', 'a', 'e']]);
  DB.moveCard(db, c.id, prog.id);     // und zurück: In Progress hat Platz
  DB.setWipMode(db, 'warn');

  // Unterstatus bearbeiten und tauschen
  assert.equal(DB.updateColumn(db, ready.id, { name: 'Bereit', wipLimit: 5, isDone: true }).isDone, false, '«erledigt» sagt die Spalte');
  DB.moveColumn(db, ready.id, 0);
  assert.deepEqual(DB.getBoard(db).columns[1].subs.map(s => [s.name, s.position]), [['Bereit', 0], ['In Progress', 1]]);
  assert.deepEqual(names(db), ['Offen', 'In Arbeit', 'Fertig'], 'die Spalten bleiben, wo sie sind');
  DB.moveColumn(db, arbeit.id, 0);
  assert.deepEqual(names(db), ['In Arbeit', 'Offen', 'Fertig']);
  assert.deepEqual(DB.getBoard(db).columns[0].subs.map(s => s.name), ['Bereit', 'In Progress']);

  // die Struktur nennt die Unterstatus; die Datei übersteht Schreiben und Öffnen
  assert.deepEqual(DB.getStructure(db).columns[0], { name: 'In Arbeit', wipLimit: 2, isDone: false, contract: null,
    subs: [{ name: 'Bereit', wipLimit: 5, contract: null }, { name: 'In Progress', wipLimit: 1, contract: null }] });
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again), DB.getBoard(db));
  again.close();

  // löschen: ein Unterstatus der Spalte selbst ist kein Ziel, eine unterteilte Spalte auch nicht
  throwsCode(() => DB.deleteColumn(db, arbeit.id), 'COLUMN_NOT_EMPTY');
  throwsCode(() => DB.deleteColumn(db, arbeit.id, ready.id), 'COLUMN_NOT_EMPTY');
  throwsCode(() => DB.deleteColumn(db, fertig.id, arbeit.id), 'COLUMN_IS_SPLIT');
  DB.deleteColumn(db, fertig.id, prog.id); // Karten in einen Unterstatus
  assert.deepEqual(DB.getBoard(db).columns[0].subs[1].cards.map(x => x.title), ['c', 'd']);

  // aufheben: die Karten beider liegen wieder in der Spalte, die des linken zuerst
  const merged = DB.unsplitColumn(db, arbeit.id);
  assert.deepEqual([merged.subs, merged.count, merged.wipLimit], [[], 4, 2]);
  assert.deepEqual(titles(db, 'In Arbeit'), ['a', 'e', 'c', 'd']);
  assert.deepEqual(DB.getBoard(db).columns[0].cards.map(x => x.position), [0, 1, 2, 3]);
  DB.splitColumn(db, arbeit.id, [{ name: 'X' }, { name: 'Y' }]);
  assert.deepEqual(DB.deleteColumn(db, arbeit.id, offen.id), { deleted: arbeit.id, moved: 4 }, 'löscht die Spalte samt Unterstatus');
  assert.deepEqual(DB.getBoard(db).columns.map(x => [x.name, x.position, x.count]), [['Offen', 0, 5]]);
  db.close();
});

section('Struktur übernehmen: mit Unterstatus auf beiden Seiten', () => {
  const { db, offen, arbeit, fertig } = sample('Ziel');
  const [prog, ready] = DB.splitColumn(db, arbeit.id, [{ name: 'In Progress' }, { name: 'Ready' }]).subs;
  DB.createCard(db, ready.id, { title: 'r' });
  const structure = { name: 'Vorlage', columns: [
    { name: 'Eingang' }, { name: 'Bau', wipLimit: 3, subs: [{ name: 'Aktiv', wipLimit: 1 }, { name: 'Wartet' }] }, { name: 'Fertig', isDone: true }] };
  // jede Bahn braucht ein Ziel: die Unterstatus, nicht ihre Spalte
  const err = throwsCode(() => DB.applyStructure(db, structure, { [offen.id]: 0, [arbeit.id]: 1, [fertig.id]: 3 }), 'MAPPING_INCOMPLETE');
  assert.equal(err.params.spalte, 'In Arbeit › In Progress');
  const result = DB.applyStructure(db, structure, { [offen.id]: 1, [prog.id]: 1, [ready.id]: 2, [fertig.id]: 3 });
  assert.deepEqual(result, { columns: 3, replaced: 3, moved: 5, over: ['Bau', 'Bau › Aktiv'] });
  const board = DB.getBoard(db);
  assert.deepEqual(board.columns.map(c => [c.name, c.position, c.count, c.cards.length]), [['Eingang', 0, 0, 0], ['Bau', 1, 4, 0], ['Fertig', 2, 1, 1]]);
  assert.deepEqual(board.columns[1].subs.map(s => [s.name, s.wipLimit, s.cards.map(c => c.title)]), [['Aktiv', 1, ['a', 'b', 'c']], ['Wartet', null, ['r']]]);
  assert.equal(DB.counts(db).cards, 5, 'keine Karte geht verloren');
  assert.equal(DB.counts(db).columns, 3, 'die alten Spalten und Unterstatus sind weg');
  // und wieder in eine Struktur ohne Unterstatus
  const flat = DB.applyStructure(db, { columns: [{ name: 'Alles' }] }, Object.fromEntries(R.structureLeaves(DB.getStructure(db)).map((l, i) => [DB.getBoard(db).columns.flatMap(c => (c.subs.length ? c.subs : [c]))[i].id, 0])));
  assert.deepEqual([flat.columns, flat.moved], [1, 5]);
  assert.deepEqual(titles(db, 'Alles'), ['a', 'b', 'c', 'r', 'd']);
  db.close();
});

section('Schema 2 (v0.2.0) wird beim Öffnen angehoben', () => {
  const old = new SQL.Database();
  old.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE columns (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES columns(id), name TEXT NOT NULL, position INTEGER NOT NULL, wip_limit INTEGER, is_done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, column_id INTEGER NOT NULL REFERENCES columns(id), position INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    INSERT INTO meta VALUES ('app', 'followup'), ('schema', '2'), ('board_id', 'alt-2'), ('board_name', 'v0.2.0');
    INSERT INTO columns (parent_id, name, position, wip_limit, is_done, created_at) VALUES (NULL, 'Doing', 0, 3, 0, 'x'), (1, 'In Progress', 0, NULL, 0, 'x'), (1, 'Ready', 1, 2, 0, 'x');
    INSERT INTO cards (column_id, position, title, description, created_at, updated_at) VALUES (3, 0, 'a', '- [x] eins
- [ ] zwei', 'x', 'x');
    PRAGMA user_version = 2;`);
  const db = DB.open(SQL, old.export());
  old.close();
  const col = DB.getBoard(db).columns[0];
  assert.equal(DB.getBoard(db).schema, DB.SCHEMA);
  assert.deepEqual(col.subs.map(x => [x.name, x.wipLimit, x.contract, x.cards.map(c => [c.title, c.checklist])]), [['In Progress', null, null, []], ['Ready', 2, null, [['a', { total: 2, done: 1 }]]]]);
  db.close();
});

section('Schema 1 (v0.1.0) wird beim Öffnen angehoben', () => {
  const old = new SQL.Database();
  old.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE columns (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL, wip_limit INTEGER, is_done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, column_id INTEGER NOT NULL REFERENCES columns(id), position INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    INSERT INTO meta VALUES ('app', 'followup'), ('schema', '1'), ('board_id', 'alt-1'), ('board_name', 'Altes Board'), ('wip_mode', 'block');
    INSERT INTO columns (name, position, wip_limit, is_done, created_at) VALUES ('Offen', 0, NULL, 0, 'x'), ('Doing', 1, 2, 0, 'x');
    INSERT INTO cards (column_id, position, title, created_at, updated_at) VALUES (1, 0, 'a', 'x', 'x'), (2, 0, 'b', 'x', 'x');
    PRAGMA user_version = 1;`);
  const db = DB.open(SQL, old.export());
  old.close();
  const board = DB.getBoard(db);
  assert.deepEqual([board.id, board.name, board.schema, board.wipMode], ['alt-1', 'Altes Board', DB.SCHEMA, 'block']);
  assert.deepEqual(board.columns.map(c => [c.name, c.wipLimit, c.parentId, c.subs.length, c.cards.map(x => x.title)]), [['Offen', null, null, 0, ['a']], ['Doing', 2, null, 0, ['b']]]);
  DB.splitColumn(db, 2, [{ name: 'In Progress' }, { name: 'Ready' }]);
  DB.setContract(db, 1, { rules: ['description'], confirm: ['Geprüft'] }); // Schema 3: Verträge
  const again = DB.open(SQL, DB.exportBytes(db)); // die geschriebene Datei trägt das neue Schema
  assert.deepEqual(DB.getBoard(again).columns[0].contract, { rules: ['description'], confirm: ['Geprüft'] });
  assert.deepEqual(DB.getBoard(again).columns[1].subs.map(s => s.cards.map(x => x.title)), [['b'], []]);
  again.close(); db.close();
});

section('Checkliste im Text: zählt wie das Paket nonotes-editor', () => {
  const editor = require(path.join(ROOT, 'node_modules/nonotes-editor/files.cjs'));
  for (const f of editor.engine) require(f.file); // labels, Sprachen, Engine: ohne DOM
  const texts = ['', 'nur Text', '- [ ] a\n- [x] b\n* [X] c\n1. [ ] d\n2) [x] e', '  - [ ] eingerückt\n- [] kein Punkt\n-[ ] auch nicht\n- [ ]',
    'Vorher\n```\n- [ ] im Code\n```\n- [x] danach', '~~~\n- [ ] im Code\n```\n- [ ] immer noch\n~~~\n- [ ] draussen', '# Titel\n\n- [x] eins\n\nText\n\n- [ ] zwei'];
  for (const text of texts.filter(x => !/```|~~~/.test(x))) {
    const ours = R.checklist(text);
    const theirs = globalThis.NoNotesTasks.parse(text);
    assert.deepEqual(ours, { total: theirs.length, done: theirs.filter(x => x.done).length }, JSON.stringify(text));
  }
  // Abweichung mit Absicht: Zeilen in Codeblöcken sind in der Vorschau keine Kästchen und zählen hier nicht (das Paket zählt sie)
  assert.deepEqual(R.checklist(texts[4]), { total: 1, done: 1 });
  assert.deepEqual(R.checklist(texts[5]), { total: 1, done: 0 });
  assert.deepEqual(R.checklist('- [ ] a\n- [x] b\n* [X] c\n1. [ ] d\n2) [x] e'), { total: 5, done: 3 });
  assert.deepEqual(R.checklist(null), { total: 0, done: 0 });
});

section('Verträge: Regeln', () => {
  assert.equal(R.cleanContract(null), null);
  assert.equal(R.cleanContract({ rules: ['unbekannt'], confirm: [' ', ''] }), null);
  assert.deepEqual(R.cleanContract({ rules: ['checklist_done', 'egal', 'description'], confirm: [' Geprüft  von B ', 'Geprüft von B', '', 'Abgenommen'] }),
    { rules: ['description', 'checklist_done'], confirm: ['Geprüft von B', 'Abgenommen'] });
  assert.equal(R.cleanContract({ confirm: Array.from({ length: 30 }, (x, i) => 'Punkt ' + i) }).confirm.length, R.CONFIRM_MAX);
  const BASIC = ['description', 'checklist', 'checklist_done'];
  const all = { rules: BASIC, confirm: ['ok?'] };
  const run = description => R.checkContract(all, { description }).auto.map(a => a.ok);
  assert.deepEqual(run(''), [false, false, true]);
  assert.deepEqual(run('  \n'), [false, false, true]);
  assert.deepEqual(run('Text'), [true, false, true]);
  assert.deepEqual(run('- [ ] a\n- [x] b'), [true, true, false]);
  assert.deepEqual(run('- [x] a\n- [x] b'), [true, true, true]);
  assert.deepEqual(R.checkContract(all, { description: '- [x] a' }), { auto: BASIC.map(rule => ({ rule, ok: true })), confirm: ['ok?'], ok: true });
  assert.deepEqual(R.checkContract(null, { description: '' }), { auto: [], confirm: [], ok: true });
  // die Struktur trägt Verträge; eine unterteilte Spalte selbst keinen
  const s = R.cleanStructure({ columns: [{ name: 'A', contract: { rules: ['description'] } },
    { name: 'B', contract: { rules: ['checklist'] }, subs: [{ name: 'x' }, { name: 'y', contract: { confirm: ['Fertig?'] } }] }] });
  assert.deepEqual(s.columns.map(c => c.contract), [{ rules: ['description'], confirm: [] }, null]);
  assert.deepEqual(R.structureLeaves(s).map(l => l.contract), [{ rules: ['description'], confirm: [] }, null, { rules: [], confirm: ['Fertig?'] }]);
});

section('Verträge beim Überspringen: vorwärts alle bis zum Ziel, rückwärts das Ziel, Ausstieg nur der eigene', () => {
  const db = DB.create(SQL, { name: 'Sprung' });
  const backlog = DB.createColumn(db, { name: 'Backlog' });
  const bereit = DB.createColumn(db, { name: 'Bereit' });
  const umsetzung = DB.createColumn(db, { name: 'Umsetzung' });
  const erledigt = DB.createColumn(db, { name: 'Erledigt', isDone: true });
  const abgebrochen = DB.createColumn(db, { name: 'Abgebrochen', isExit: true });
  DB.setContract(db, bereit.id, { rules: ['description', 'no_skip'], confirm: ['Verstanden'] });
  DB.setContract(db, umsetzung.id, { rules: ['min_people'].map(rule => ({ rule, n: 1 })) });
  DB.setContract(db, erledigt.id, { confirm: ['Abgenommen'] });
  DB.setContract(db, abgebrochen.id, { confirm: ['Grund notiert'] });
  assert.deepEqual(DB.getBoard(db).columns.map(c => c.isExit), [false, false, false, false, true]);
  const anna = DB.createPerson(db, { name: 'Anna' });
  const x = DB.createCard(db, backlog.id, { title: 'x' });

  // Backlog → Umsetzung: auch der Vertrag von Bereit gilt; «nicht überspringen» von Bereit fragt nur, wer in Bereit eintritt
  let check = DB.checkMove(db, x.id, umsetzung.id);
  assert.deepEqual(check.steps.map(st => [st.column, st.auto.map(a => `${a.rule}:${a.ok}`), st.confirm]),
    [['Bereit', ['description:false'], ['Verstanden']], ['Umsetzung', ['min_people:false'], []]]);
  assert.equal(throwsCode(() => DB.moveCard(db, x.id, umsetzung.id), 'CONTRACT_DESCRIPTION').params.spalte, 'Bereit');
  DB.updateCard(db, x.id, { description: 'Beschrieben' });
  assert.equal(throwsCode(() => DB.moveCard(db, x.id, umsetzung.id), 'CONTRACT_PEOPLE').params.spalte, 'Umsetzung');
  DB.updateCard(db, x.id, { people: [anna.id] });
  throwsCode(() => DB.moveCard(db, x.id, umsetzung.id), 'CONTRACT_CONFIRM'); // «Verstanden» von Bereit
  DB.moveCard(db, x.id, umsetzung.id, null, { confirmed: true });

  // rückwärts: nur der Vertrag des Ziels (hier mit «nicht überspringen», das rückwärts nicht greift)
  check = DB.checkMove(db, x.id, bereit.id);
  assert.deepEqual(check.steps.map(st => st.column), ['Bereit']);
  // in die Ausstiegsspalte: nur ihr eigener Vertrag, nicht der von Erledigt
  check = DB.checkMove(db, x.id, abgebrochen.id);
  assert.deepEqual([check.steps.map(st => st.column), check.confirm], [['Abgebrochen'], ['Grund notiert']]);
  DB.moveCard(db, x.id, abgebrochen.id, null, { confirmed: true });
  // eine Karte ohne alles kommt aus dem Backlog direkt in den Ausstieg
  const y = DB.createCard(db, backlog.id, { title: 'y' });
  DB.moveCard(db, y.id, abgebrochen.id, null, { confirmed: true });

  // anlegen: ein Mensch legt überall an (wie bisher); für einen Agenten zählt, als käme die Karte von ganz links
  DB.createCard(db, umsetzung.id, { title: 'neu' });
  DB.createCard(db, abgebrochen.id, { title: 'gleich abgebrochen' });

  // die Struktur nimmt den Ausstieg mit; das Häkchen gilt nur für Spalten, nicht für Unterstatus
  const structure = DB.getStructure(db);
  assert.deepEqual(structure.columns.map(c => !!c.isExit), [false, false, false, false, true]);
  assert.equal(R.cleanStructure(structure).columns[4].isExit, true);
  const [l] = DB.splitColumn(db, abgebrochen.id, [{ name: 'L' }, { name: 'R' }]).subs;
  DB.updateColumn(db, l.id, { isExit: false });
  assert.equal(DB.getBoard(db).columns[4].subs[0].isExit, true, 'ein Unterstatus folgt seiner Spalte');
  assert.deepEqual(DB.listHistory(db).filter(h => h.action === 'column.exit').length, 0, 'beim Anlegen kein Eintrag');
  DB.updateColumn(db, bereit.id, { isExit: true });
  assert.deepEqual(DB.listHistory(db).filter(h => h.action === 'column.exit').map(h => h.data.name), ['Bereit']);
});

section('Schema 7 (v0.14.0) wird beim Öffnen angehoben: Ausstieg', () => {
  const db7 = DB.create(SQL, { name: 'Sieben' });
  DB.createColumn(db7, { name: 'A' });
  const raw = new SQL.Database(DB.exportBytes(db7));
  raw.run('ALTER TABLE columns DROP COLUMN is_exit');
  raw.run('PRAGMA user_version = 7');
  raw.run("UPDATE meta SET value = '7' WHERE key = 'schema'");
  const bytes = raw.export();
  raw.close();
  const db = DB.open(SQL, bytes);
  const board = DB.getBoard(db);
  assert.deepEqual([board.schema, board.columns.map(c => c.isExit)], [8, [false]]);
  DB.updateColumn(db, board.columns[0].id, { isExit: true });
  assert.equal(DB.getBoard(DB.open(SQL, DB.exportBytes(db))).columns[0].isExit, true);
});

section('Verträge: Karten verschieben', () => {
  const { db, offen, arbeit, fertig } = sample(); // Offen (a, b), In Arbeit (c), Fertig (d)
  const [a, b] = DB.getBoard(db).columns[0].cards;
  assert.equal(DB.setContract(db, arbeit.id, { rules: ['description', 'checklist_done'], confirm: [] }).contract.rules.length, 2);
  DB.setContract(db, fertig.id, { rules: [], confirm: ['Abgenommen', 'Dokumentiert'] });
  assert.deepEqual(DB.getBoard(db).columns.map(c => !!c.contract), [false, true, true]);

  // was der Vertrag verlangt, ohne etwas zu ändern
  const autoArbeit = [{ rule: 'description', ok: false, column: 'In Arbeit' }, { rule: 'checklist_done', ok: true, column: 'In Arbeit' }];
  assert.deepEqual(DB.checkMove(db, a.id, arbeit.id), { needed: true, column: 'In Arbeit', auto: autoArbeit, confirm: [], steps: [{ column: 'In Arbeit', auto: autoArbeit, confirm: [] }], ok: false, swimlane: '' });
  assert.equal(DB.checkMove(db, a.id, offen.id).needed, false, 'in der eigenen Spalte gilt kein Vertrag');
  assert.equal(throwsCode(() => DB.moveCard(db, a.id, arbeit.id), 'CONTRACT_DESCRIPTION').params.spalte, 'In Arbeit');
  assert.deepEqual(titles(db, 'Offen'), ['a', 'b'], 'die Karte bleibt, wo sie ist');
  DB.updateCard(db, a.id, { description: 'Beschrieben\n- [ ] offen' });
  throwsCode(() => DB.moveCard(db, a.id, arbeit.id), 'CONTRACT_CHECKLIST_DONE');
  DB.updateCard(db, a.id, { description: 'Beschrieben\n- [x] erledigt' });
  DB.moveCard(db, a.id, arbeit.id, 0);
  assert.deepEqual(titles(db, 'In Arbeit'), ['a', 'c']);
  DB.moveCard(db, a.id, arbeit.id, 1); // innerhalb der Spalte: kein Vertrag
  DB.createCard(db, arbeit.id, { title: 'neu' }); // anlegen: der Vertrag gilt für das Verschieben

  // Punkte, die die Person bestätigt
  assert.deepEqual(DB.checkMove(db, a.id, fertig.id), { needed: true, column: 'Fertig', swimlane: '', auto: [], confirm: ['Abgenommen', 'Dokumentiert'], steps: [{ column: 'Fertig', auto: [], confirm: ['Abgenommen', 'Dokumentiert'] }], ok: true });
  throwsCode(() => DB.moveCard(db, a.id, fertig.id), 'CONTRACT_CONFIRM');
  throwsCode(() => DB.moveCard(db, a.id, fertig.id, null, { confirmed: 'ja' }), 'CONTRACT_CONFIRM');
  DB.moveCard(db, a.id, fertig.id, null, { confirmed: true });
  assert.deepEqual(titles(db, 'Fertig'), ['d', 'a']);
  DB.moveCard(db, a.id, offen.id); // zurück in eine Spalte ohne Vertrag

  // unterteilen: der Vertrag der Spalte regelt den Eintritt und geht an den linken Unterstatus; aufheben bringt ihn zurück
  const [links, rechts] = DB.splitColumn(db, arbeit.id, [{ name: 'L' }, { name: 'R' }]).subs;
  assert.deepEqual([DB.getBoard(db).columns[1].contract, links.contract.rules, rechts.contract], [null, ['description', 'checklist_done'], null]);
  throwsCode(() => DB.setContract(db, arbeit.id, { rules: ['description'] }), 'COLUMN_IS_SPLIT');
  DB.setContract(db, rechts.id, { rules: ['checklist'], confirm: [] });
  // direkt nach R: der Vertrag von L, durch den die Karte hindurchgeht, gilt auch
  assert.equal(throwsCode(() => DB.moveCard(db, b.id, rechts.id), 'CONTRACT_DESCRIPTION').params.spalte, 'In Arbeit › L');
  DB.updateCard(db, b.id, { description: 'b beschrieben' });
  assert.equal(throwsCode(() => DB.moveCard(db, b.id, rechts.id), 'CONTRACT_CHECKLIST').params.spalte, 'In Arbeit › R');
  DB.unsplitColumn(db, arbeit.id);
  assert.deepEqual(DB.getBoard(db).columns[1].contract, { rules: ['description', 'checklist_done'], confirm: [] });
  assert.equal(DB.setContract(db, arbeit.id, { rules: [], confirm: [] }).contract, null, 'ein leerer Vertrag ist keiner');

  // die Struktur nimmt Verträge mit; die Übernahme selbst hält kein Vertrag auf
  DB.setContract(db, arbeit.id, { rules: ['description'], confirm: ['Bereit?'] });
  const structure = DB.getStructure(db);
  assert.deepEqual(structure.columns.map(c => c.contract), [null, { rules: ['description'], confirm: ['Bereit?'] }, { rules: [], confirm: ['Abgenommen', 'Dokumentiert'] }]);
  const ziel = DB.create(SQL, { name: 'Ziel' });
  const x = DB.createColumn(ziel, { name: 'Alt' });
  DB.createCard(ziel, x.id, { title: 'ohne Beschreibung' });
  DB.applyStructure(ziel, structure, { [x.id]: 1 });
  assert.deepEqual(DB.getBoard(ziel).columns.map(c => [c.name, c.count, c.contract && c.contract.confirm]), [['Offen', 0, null], ['In Arbeit', 1, ['Bereit?']], ['Fertig', 0, ['Abgenommen', 'Dokumentiert']]]);
  const again = DB.open(SQL, DB.exportBytes(ziel));
  assert.deepEqual(DB.getBoard(again), DB.getBoard(ziel));
  again.close(); ziel.close(); db.close();
});

section('Mitgelieferte Strukturen und Board-Check', () => {
  const T = globalThis.FollowUpTemplates;
  const list = T.list();
  assert.deepEqual(list.map(x => x.id), ['todo', 'simple', 'personal', 'flow', 'software']);
  for (const x of list) {
    assert.ok(x.name && x.description, x.id);
    assert.deepEqual(R.cleanStructure(x.structure), x.structure, `${x.id} ist eine gültige Struktur`);
    assert.equal(x.structure.columns.filter(c => c.isDone).length, 1, `${x.id} hat genau einen Abschluss`);
    const db = DB.create(SQL, { name: x.name });
    assert.equal(DB.applyStructure(db, x.structure, {}).columns, x.structure.columns.length);
    assert.deepEqual(DB.getStructure(db).columns, x.structure.columns, `${x.id} übersteht die Datenbank`);
    const hints = T.review(DB.getBoard(db));
    assert.equal(hints.filter(h => h.level === 'warn').length, 0, `${x.id}: der Board-Check warnt nicht vor einer mitgelieferten Struktur`);
    db.close();
  }
  assert.deepEqual(T.get('simple').structure.columns.map(c => [c.name, c.wipLimit, c.isDone]), [['Zu erledigen', null, false], ['In Arbeit', 3, false], ['Erledigt', null, true]]);
  assert.ok(T.get('flow').structure.columns.some(c => c.subs.length === 2) && R.structureLeaves(T.get('flow').structure).some(l => l.contract));
  assert.equal(T.get('gibt-es-nicht'), null);

  const codes = db => T.review(DB.getBoard(db)).map(h => h.code);
  const leer = DB.create(SQL, {});
  assert.deepEqual(codes(leer), ['EMPTY']);
  const a = DB.createColumn(leer, { name: 'Liste' });
  DB.createColumn(leer, { name: 'liste' });
  assert.deepEqual(codes(leer), ['NO_DONE', 'NO_WIP', 'DUPLICATE']);
  leer.close();
  void a;
  const { db, arbeit, fertig } = sample(); // In Arbeit: Limite 2, Fertig: erledigt
  assert.deepEqual(codes(db), ['NO_CONTRACT']);
  DB.setContract(db, fertig.id, { confirm: ['Abgenommen'] });
  assert.deepEqual(T.review(DB.getBoard(db)).map(h => [h.level, h.code]), [['ok', 'FINE']]);
  DB.createCard(db, arbeit.id, { title: 'x' });
  DB.createCard(db, arbeit.id, { title: 'y' });
  const over = T.review(DB.getBoard(db));
  assert.deepEqual(over.map(h => [h.level, h.code]), [['warn', 'OVER']]);
  assert.equal(over[0].text, '«In Arbeit» ist über der WIP-Limite (3 von 2). Erst abschliessen, dann Neues beginnen.');
  DB.moveColumn(db, fertig.id, 0);
  assert.ok(codes(db).includes('DONE_NOT_LAST'));
  db.close();
});

section('Regeln: Termine, Kürzel, Suche und Filter', () => {
  assert.equal(R.cleanDate(''), null);
  assert.equal(R.cleanDate(null), null);
  assert.equal(R.cleanDate(' 2026-12-31 '), '2026-12-31');
  assert.equal(R.cleanDate('2028-02-29'), '2028-02-29');
  for (const bad of ['31.12.2026', '2026-13-01', '2026-02-30', '2027-02-29', '2026-1-1', 'morgen', 20261231]) throwsCode(() => R.cleanDate(bad), 'INVALID_DATE');
  assert.equal(R.isoDate(new Date(2026, 11, 1, 23, 59)), '2026-12-01', 'das Datum des Geräts, nicht UTC');
  assert.equal(R.addDays('2026-12-28', 7), '2027-01-04');
  const today = '2026-12-01';
  assert.deepEqual(['', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-08', '2026-12-09'].map(d => R.dueState(d || null, today, false)), ['none', 'overdue', 'today', 'soon', 'soon', 'later']);
  assert.equal(R.dueState('2026-11-30', today, true), 'done', 'in einer Erledigt-Spalte ist nichts überfällig');
  assert.deepEqual(['Anna Keller', 'beat', 'Zoë  de la Cruz', 'X', ''].map(R.initials), ['AK', 'BE', 'ZD', 'X', '?']);

  assert.deepEqual(R.cleanFilter(null), { q: '', person: null, tag: null, due: '', priority: '', blocked: false });
  assert.deepEqual(R.cleanFilter({ q: '  zwei   Wörter ', person: '3', due: 'week' }), { q: 'zwei Wörter', person: 3, tag: null, due: 'week', priority: '', blocked: false });
  assert.deepEqual(R.cleanFilter({ person: 'none', due: 'egal' }), { q: '', person: 'none', tag: null, due: '', priority: '', blocked: false });
  assert.equal(R.filterActive({}), false);
  assert.equal(R.filterActive({ due: 'has' }), true);
  const ctx = { today, isDone: false, names: { 1: 'Anna Keller', 2: 'Beat Meier' } };
  const card = { title: 'Offerte schreiben', description: 'Für Kunde **Alpha**\n- [ ] Preise', dueDate: '2026-11-30', people: [1] };
  const hit = f => R.matchCard(card, f, ctx);
  assert.deepEqual([hit({}), hit({ q: 'offerte' }), hit({ q: 'ALPHA preise' }), hit({ q: 'anna' }), hit({ q: 'offerte beta' }), hit({ q: 'beat' })], [true, true, true, true, false, false]);
  assert.deepEqual([hit({ person: 1 }), hit({ person: 2 }), hit({ person: 'none' })], [true, false, false]);
  assert.equal(R.matchCard({ title: 'x', people: [] }, { person: 'none' }, ctx), true);
  assert.deepEqual(['overdue', 'today', 'week', 'has', 'none'].map(due => hit({ due })), [true, false, true, true, false]);
  assert.equal(R.matchCard(card, { due: 'overdue' }, Object.assign({}, ctx, { isDone: true })), false);
  assert.deepEqual(['overdue', 'week', 'has', 'none'].map(due => R.matchCard({ title: 'ohne', people: [] }, { due }, ctx)), [false, false, false, true]);
  assert.equal(hit({ q: 'offerte', person: 1, due: 'overdue' }), true, 'alle Angaben müssen passen');
  assert.equal(hit({ q: 'offerte', person: 2, due: 'overdue' }), false);
});

section('Termine und Personen auf Karten', () => {
  const { db, offen } = sample();
  const [a, b] = DB.getBoard(db).columns[0].cards;
  assert.deepEqual([a.dueDate, a.swimlaneId, a.people], [null, null, []]);
  const anna = DB.createPerson(db, { name: ' Anna  Keller ' });
  const beat = DB.createPerson(db, { name: 'Beat Meier' });
  assert.deepEqual([anna.name, anna.position, anna.initials, anna.load, anna.overloaded], ['Anna Keller', 0, 'AK', 0, false]);
  throwsCode(() => DB.createPerson(db, { name: ' ' }), 'NAME_REQUIRED');
  assert.deepEqual(DB.getBoard(db).people.map(p => [p.name, p.initials, p.position]), [['Anna Keller', 'AK', 0], ['Beat Meier', 'BM', 1]]);

  let card = DB.updateCard(db, a.id, { dueDate: '2026-12-24', people: [beat.id, anna.id, beat.id] });
  assert.deepEqual([card.dueDate, card.people], ['2026-12-24', [anna.id, beat.id]], 'in der Reihenfolge der Personen des Boards');
  throwsCode(() => DB.updateCard(db, a.id, { dueDate: '24.12.2026' }), 'INVALID_DATE');
  throwsCode(() => DB.updateCard(db, a.id, { people: [999] }), 'PERSON_NOT_FOUND');
  assert.deepEqual(DB.getBoard(db).columns[0].cards[0].people, [anna.id, beat.id], 'ein abgelehntes Ändern ändert nichts');
  card = DB.updateCard(db, a.id, { title: 'A', dueDate: null, people: [anna.id] });
  assert.deepEqual([card.title, card.dueDate, card.people], ['A', null, [anna.id]]);
  const neu = DB.createCard(db, offen.id, { title: 'mit allem', dueDate: '2027-01-15', people: [beat.id] });
  assert.deepEqual([neu.dueDate, neu.people], ['2027-01-15', [beat.id]]);
  throwsCode(() => DB.createCard(db, offen.id, { title: 'x', dueDate: 'nie' }), 'INVALID_DATE');

  assert.equal(DB.updatePerson(db, anna.id, { name: 'Anna K.' }).initials, 'AK');
  throwsCode(() => DB.updatePerson(db, 999, { name: 'x' }), 'PERSON_NOT_FOUND');
  assert.deepEqual(DB.deletePerson(db, anna.id), { deleted: anna.id, cards: 1 });
  assert.deepEqual(DB.getBoard(db).columns[0].cards.map(c => [c.title, c.people]), [['A', []], [b.title, []], ['mit allem', [beat.id]]]);
  assert.deepEqual(DB.getBoard(db).people.map(p => [p.name, p.position]), [['Beat Meier', 0]]);
  DB.deleteCard(db, neu.id); // löscht auch die Zuteilung
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again), DB.getBoard(db));
  again.close(); db.close();
});

section('Bahnen quer (Swimlanes)', () => {
  const { db, offen, arbeit } = sample(); // Offen (a, b), In Arbeit (c) Limite 2, Fertig (d)
  const [a, b] = DB.getBoard(db).columns[0].cards;
  const alpha = DB.createSwimlane(db, { name: 'Kunde Alpha' });
  const intern = DB.createSwimlane(db, { name: 'Intern' });
  throwsCode(() => DB.createSwimlane(db, { name: '' }), 'NAME_REQUIRED');
  assert.deepEqual(DB.getBoard(db).swimlanes.map(x => [x.id, x.name, x.position]), [[alpha.id, 'Kunde Alpha', 0], [intern.id, 'Intern', 1]]);
  const cell = (colName, lane) => DB.getBoard(db).columns.find(c => c.name === colName).cards.filter(c => c.swimlaneId === lane).map(c => c.title);

  // neue Karten in einer Bahn; bestehende ohne Bahn
  DB.createCard(db, offen.id, { title: 'x', swimlaneId: alpha.id });
  const y = DB.createCard(db, offen.id, { title: 'y', swimlaneId: alpha.id });
  const z = DB.createCard(db, offen.id, { title: 'z', swimlaneId: intern.id });
  throwsCode(() => DB.createCard(db, offen.id, { title: 'q', swimlaneId: 999 }), 'SWIMLANE_NOT_FOUND');
  assert.deepEqual([cell('Offen', null), cell('Offen', alpha.id), cell('Offen', intern.id)], [['a', 'b'], ['x', 'y'], ['z']]);

  // in eine Bahn schieben: die Stelle zählt unter den Karten dieser Bahn
  DB.moveCard(db, a.id, offen.id, 1, { swimlaneId: alpha.id });
  assert.deepEqual(cell('Offen', alpha.id), ['x', 'a', 'y']);
  DB.moveCard(db, a.id, offen.id, 0);            // ohne Angabe bleibt die Karte in ihrer Bahn
  assert.deepEqual(cell('Offen', alpha.id), ['a', 'x', 'y']);
  DB.moveCard(db, a.id, offen.id, null);         // ohne Stelle: ans Ende ihrer Bahn
  assert.deepEqual(cell('Offen', alpha.id), ['x', 'y', 'a']);
  DB.moveCard(db, a.id, offen.id, null, { beforeId: y.id }); // vor eine bestimmte Karte
  assert.deepEqual(cell('Offen', alpha.id), ['x', 'a', 'y']);
  DB.moveCard(db, b.id, offen.id, null, { swimlaneId: intern.id, beforeId: z.id });
  assert.deepEqual([cell('Offen', null), cell('Offen', intern.id)], [[], ['b', 'z']]);
  assert.deepEqual(DB.getBoard(db).columns[0].cards.map(c => c.position), [0, 1, 2, 3, 4], 'die Stellen der Spalte bleiben lückenlos');

  // in eine andere Spalte: die Bahn bleibt; Limiten zählen je Spalte über alle Bahnen
  DB.moveCard(db, a.id, arbeit.id);
  assert.deepEqual([cell('In Arbeit', null), cell('In Arbeit', alpha.id)], [['c'], ['a']]);
  assert.equal(DB.getBoard(db).columns[1].wipState, 'full');
  DB.setWipMode(db, 'block');
  throwsCode(() => DB.moveCard(db, z.id, arbeit.id, null, { swimlaneId: intern.id }), 'WIP_LIMIT');
  DB.moveCard(db, a.id, arbeit.id, null, { swimlaneId: intern.id }); // die Bahn wechseln in der vollen Spalte geht
  assert.deepEqual(cell('In Arbeit', intern.id), ['a']);
  DB.setWipMode(db, 'warn');
  assert.equal(DB.updateCard(db, a.id, { swimlaneId: null }).swimlaneId, null);
  throwsCode(() => DB.moveCard(db, a.id, arbeit.id, null, { swimlaneId: 999 }), 'SWIMLANE_NOT_FOUND');

  // ordnen, umbenennen, löschen: die Karten bleiben in ihren Spalten, ohne Bahn
  DB.moveSwimlane(db, intern.id, 0);
  assert.deepEqual(DB.getBoard(db).swimlanes.map(s => [s.name, s.position]), [['Intern', 0], ['Kunde Alpha', 1]]);
  assert.equal(DB.updateSwimlane(db, alpha.id, { name: 'Alpha AG' }).name, 'Alpha AG');
  assert.deepEqual(DB.deleteSwimlane(db, alpha.id), { deleted: alpha.id, cards: 2 });
  assert.deepEqual([DB.getBoard(db).swimlanes.map(s => s.name), cell('Offen', null), cell('Offen', intern.id)], [['Intern'], ['x', 'y'], ['b', 'z']]);
  assert.ok(!('swimlanes' in DB.getStructure(db)), 'Bahnen gehören nicht zur Struktur');
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again), DB.getBoard(db));
  again.close(); db.close();
});

section('Verlauf', () => {
  let tick = 0;
  DB.configure({ now: () => new Date(Date.UTC(2026, 11, 1, 10, 0, tick++)).toISOString(), author: () => '  Tina  Muster ' });
  try {
    const db = DB.create(SQL, { name: 'Verlauf' });
    const offen = DB.createColumn(db, { name: 'Offen' });
    const arbeit = DB.createColumn(db, { name: 'In Arbeit', wipLimit: 2 });
    const anna = DB.createPerson(db, { name: 'Anna' });
    const lane = DB.createSwimlane(db, { name: 'Alpha' });
    const a = DB.createCard(db, offen.id, { title: 'a' });
    const b = DB.createCard(db, offen.id, { title: 'b' });
    DB.updateCard(db, a.id, { title: 'A', description: '- [x] eins\n- [ ] zwei', dueDate: '2026-12-24', people: [anna.id] });
    DB.updateCard(db, a.id, { title: 'A' }); // nichts geändert: keine Zeile
    DB.moveCard(db, a.id, offen.id, 1);      // umordnen in der Spalte: keine Zeile
    DB.moveCard(db, a.id, arbeit.id, null, { swimlaneId: lane.id });
    DB.updateCard(db, a.id, { dueDate: null, people: [] });
    DB.updateColumn(db, arbeit.id, { name: 'Doing', wipLimit: 3 });
    DB.splitColumn(db, arbeit.id, [{ name: 'L' }, { name: 'R' }]);
    DB.setContract(db, offen.id, { rules: ['description'] });
    DB.deleteCard(db, b.id);
    DB.unsplitColumn(db, arbeit.id);
    DB.deleteColumn(db, arbeit.id, offen.id);
    DB.applyStructure(db, { name: 'Vorlage', columns: [{ name: 'Neu' }] }, { [offen.id]: 0 });

    const all = DB.listHistory(db).reverse();
    assert.deepEqual(all.map(r => r.action), ['column.create', 'column.create', 'swimlane.create', 'card.create', 'card.create',
      'card.title', 'card.description', 'card.due', 'card.people', 'card.swimlane', 'card.move', 'card.due', 'card.people',
      'column.rename', 'column.wip', 'column.split', 'column.contract', 'card.delete', 'column.unsplit', 'column.delete', 'structure.apply']);
    assert.ok(all.every(r => r.author === 'Tina Muster' && /^2026-12-01T10:/.test(r.at)));
    const of = action => all.filter(r => r.action === action).map(r => r.data);
    assert.deepEqual(of('card.title'), [{ from: 'a', to: 'A' }]);
    assert.deepEqual(of('card.description'), [{ checklist: { total: 2, done: 1 } }]);
    assert.deepEqual(of('card.due'), [{ from: null, to: '2026-12-24' }, { from: '2026-12-24', to: null }]);
    assert.deepEqual(of('card.people'), [{ added: ['Anna'], removed: [] }, { added: [], removed: ['Anna'] }]);
    assert.deepEqual(of('card.swimlane'), [{ from: '', to: 'Alpha' }]);
    assert.deepEqual(of('card.move').map(d => [d.from, d.to]), [['Offen', 'In Arbeit']]);
    assert.deepEqual(of('column.rename'), [{ from: 'In Arbeit', to: 'Doing' }]);
    assert.deepEqual(of('column.wip'), [{ name: 'Doing', from: 2, to: 3 }]);
    assert.deepEqual(of('column.delete'), [{ name: 'Doing', moved: 1, to: 'Offen' }]);
    assert.deepEqual(of('structure.apply'), [{ from: 'Vorlage', columns: 1, moved: 1 }]);
    const moved = all.find(r => r.action === 'card.move');
    assert.deepEqual([moved.cardId, moved.cardTitle], [a.id, 'A'], 'die Zeile kennt Karte und Titel');

    // nur eine Karte; begrenzen und weiterblättern; der Verlauf einer gelöschten Karte bleibt
    assert.deepEqual(DB.listHistory(db, { cardId: a.id }).map(r => r.action), ['card.people', 'card.due', 'card.move', 'card.swimlane', 'card.people', 'card.due', 'card.description', 'card.title', 'card.create']);
    assert.deepEqual(DB.listHistory(db, { cardId: b.id }).map(r => [r.action, r.cardTitle]), [['card.delete', 'b'], ['card.create', 'b']]);
    const first = DB.listHistory(db, { limit: 5 });
    assert.equal(first.length, 5);
    const next = DB.listHistory(db, { limit: 5, before: first[4].id });
    assert.deepEqual(first.concat(next).map(r => r.id), DB.listHistory(db, { limit: 10 }).map(r => r.id));
    const again = DB.open(SQL, DB.exportBytes(db));
    assert.equal(DB.listHistory(again).length, all.length, 'der Verlauf liegt in der Datei');
    again.close(); db.close();
  } finally { DB.configure({ now: () => new Date().toISOString(), author: () => '' }); }
});

section('Export: Markdown und CSV', () => {
  const X = globalThis.FollowUpExport;
  const { db, arbeit } = sample('Export "Test"');
  const anna = DB.createPerson(db, { name: 'Anna Keller' });
  const lane = DB.createSwimlane(db, { name: 'Alpha' });
  const [a] = DB.getBoard(db).columns[0].cards;
  DB.updateCard(db, a.id, { description: 'Erste Zeile\n\n- [x] eins\n- [ ] zwei; mit "Zeichen"', dueDate: '2026-12-24', people: [anna.id], swimlaneId: lane.id });
  DB.splitColumn(db, arbeit.id, [{ name: 'In Progress', wipLimit: 1 }, { name: 'Ready' }]);
  const board = DB.getBoard(db);

  const flat = X.cards(board);
  assert.deepEqual(flat.map(e => [e.card.title, e.lane, e.column, e.sub, e.swimlane, e.people, e.isDone]), [
    ['a', 'Offen', 'Offen', '', 'Alpha', ['Anna Keller'], false], ['b', 'Offen', 'Offen', '', '', [], false],
    ['c', 'In Arbeit › In Progress', 'In Arbeit', 'In Progress', '', [], false], ['d', 'Fertig', 'Fertig', '', '', [], true]]);
  assert.equal(X.fileName(board, 'md'), 'Export Test.md');

  const md = X.toMarkdown(board);
  assert.ok(md.startsWith('# Export "Test"\n\n## Offen\n\n### a\n\n_Termin 24.12.2026 · Personen: Anna Keller · Bahn: Alpha · Checkliste: 1 von 2 erledigt_\n\nErste Zeile\n\n- [x] eins\n- [ ] zwei; mit "Zeichen"\n\n### b\n\n'), md);
  assert.ok(md.includes('## In Arbeit (höchstens 2)\n\n### In Progress (höchstens 1)\n\n#### c\n\n### Ready\n\n_Keine Karten._\n\n## Fertig\n\n### d\n'), md);

  const csv = X.toCsv(board);
  assert.equal(csv.charCodeAt(0), 0xFEFF, 'die Marke für UTF-8 steht davor');
  const rows = csv.slice(1).split('\r\n');
  assert.equal(rows[0], 'Karte;Spalte;Unterstatus;Bahn;Priorität;Blockiert;Termin;Personen;Tags;Checkliste erledigt;Checkliste Punkte;Beschreibung;Angelegt;Geändert;Begonnen;Abgeschlossen;Schätzung (Minuten);Erfasst (Minuten);ID');
  assert.ok(csv.includes('a;Offen;;Alpha;Normal;;2026-12-24;Anna Keller;;1;2;"Erste Zeile\n\n- [x] eins\n- [ ] zwei; mit ""Zeichen""";'), csv);
  assert.ok(rows.some(r => r.startsWith('c;In Arbeit;In Progress;;Normal;;;;;;;;')), 'leere Felder bleiben leer');
  assert.equal(csv.match(/\r\n/g).length, 5, 'eine Kopfzeile und vier Karten');
  db.close();
});

section('Schema 3 (v0.3.0) wird beim Öffnen angehoben', () => {
  const old = new SQL.Database();
  old.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE columns (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES columns(id), name TEXT NOT NULL, position INTEGER NOT NULL, wip_limit INTEGER, is_done INTEGER NOT NULL DEFAULT 0, contract TEXT, created_at TEXT NOT NULL);
    CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, column_id INTEGER NOT NULL REFERENCES columns(id), position INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    INSERT INTO meta VALUES ('app', 'followup'), ('schema', '3'), ('board_id', 'alt-3'), ('board_name', 'v0.3.0');
    INSERT INTO columns (name, position, contract, created_at) VALUES ('Offen', 0, NULL, 'x'), ('Fertig', 1, '{"rules":["description"],"confirm":[]}', 'x');
    INSERT INTO cards (column_id, position, title, description, created_at, updated_at) VALUES (1, 0, 'a', 'Text', 'x', 'x');
    PRAGMA user_version = 3;`);
  const db = DB.open(SQL, old.export());
  old.close();
  const board = DB.getBoard(db);
  assert.deepEqual([board.schema, board.people, board.swimlanes], [DB.SCHEMA, [], []]);
  assert.deepEqual(board.columns[0].cards.map(c => [c.title, c.dueDate, c.swimlaneId, c.people]), [['a', null, null, []]]);
  assert.deepEqual(DB.listHistory(db), [], 'der Verlauf beginnt leer');
  const p = DB.createPerson(db, { name: 'Anna' });
  const lane = DB.createSwimlane(db, { name: 'Alpha' });
  DB.updateCard(db, 1, { dueDate: '2026-12-24', people: [p.id], swimlaneId: lane.id });
  DB.moveCard(db, 1, 2); // der Vertrag von v0.3.0 gilt weiter
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again).columns[1].cards.map(c => [c.dueDate, c.swimlaneId, c.people]), [['2026-12-24', lane.id, [p.id]]]);
  assert.ok(DB.listHistory(again).length >= 4);
  again.close(); db.close();
});

// ---------- v0.5.0: KI-Agenten ----------

const BL = globalThis.FollowUpBackendLocal;
const AG = globalThis.FollowUpAgent;

/** Ein Board mit Verträgen, dazu das Backend eines Menschen und das eines Agenten auf derselben Datenbank.
 *  Backlog (a, b) · Bereit [Beschreibung nötig] · Abnahme [Checkliste erledigt, «Abgenommen»] · Erledigt [«Dokumentiert»]. */
async function agentBoard() {
  const db = DB.create(SQL, { name: 'Agent' });
  const human = BL.create({ getDb: () => db });
  const agent = BL.create({ getDb: () => db, actor: { agent: true, name: AG.actorName('Tina Muster') } });
  const backlog = await human.createColumn({ name: 'Backlog' });
  const bereit = await human.createColumn({ name: 'Bereit', wipLimit: 2 });
  const abnahme = await human.createColumn({ name: 'Abnahme' });
  const erledigt = await human.createColumn({ name: 'Erledigt', isDone: true });
  await human.setContract(bereit.id, { rules: ['description'] });
  await human.setContract(abnahme.id, { rules: ['checklist_done'], confirm: ['Abgenommen'] });
  await human.setContract(erledigt.id, { confirm: ['Dokumentiert'] });
  const a = await human.createCard(backlog.id, { title: 'a' });
  const b = await human.createCard(backlog.id, { title: 'b', description: 'Text\n- [x] fertig' });
  return { db, human, agent, backlog, bereit, abnahme, erledigt, a, b };
}

const rejects = async (promise, code) => {
  let err = null;
  try { await promise; } catch (e) { err = e; }
  assert.ok(err, `erwartet: Fehler ${code}`);
  assert.equal(err.code, code);
  return err;
};

section('Agent: das Backend setzt Verträge und Regeln des Boards durch', async () => {
  const { db, human, agent, backlog, bereit, abnahme, erledigt, a, b } = await agentBoard();
  const where = async id => (await human.getBoard()).columns.find(c => c.cards.some(x => x.id === id)).name;

  // geprüfte Regeln gelten wie für Menschen; sind sie erfüllt, darf der Agent schieben
  await rejects(agent.moveCard(a.id, bereit.id), 'CONTRACT_DESCRIPTION');
  await agent.updateCard(a.id, { description: 'Jetzt beschrieben' });
  await agent.moveCard(a.id, bereit.id);
  assert.equal(await where(a.id), 'Bereit');

  // Punkte zum Bestätigen: für den Agenten immer zu, was immer er mitgibt
  const e1 = await rejects(agent.moveCard(b.id, erledigt.id), 'CONTRACT_AGENT');
  assert.deepEqual(e1.params, { spalte: 'Erledigt', punkte: 'Abgenommen · Dokumentiert' }, 'übersprungen: auch die Punkte von «Abnahme»');
  await rejects(agent.moveCard(b.id, erledigt.id, null, { confirmed: true }), 'CONTRACT_AGENT');
  await rejects(agent.moveCard(b.id, abnahme.id, null, { confirmed: true }), 'CONTRACT_AGENT');
  await rejects(agent.moveCard(a.id, abnahme.id, null, { confirmed: true }), 'CONTRACT_AGENT'); // ohne Checkliste gilt «erledigt» als erfüllt, die Bestätigung fehlt
  assert.equal(await where(b.id), 'Backlog', 'die Karte bleibt, wo sie ist');
  // der Mensch bestätigt
  await rejects(human.moveCard(b.id, erledigt.id), 'CONTRACT_CONFIRM');
  await human.moveCard(b.id, erledigt.id, null, { confirmed: true });
  assert.equal(await where(b.id), 'Erledigt');
  await agent.moveCard(b.id, backlog.id); // hinaus in eine Spalte ohne Vertrag geht

  // jeder Umweg ist zu: anlegen im Ziel, Vertrag ändern, Limite ändern, Struktur ändern
  assert.deepEqual((await rejects(agent.createCard(erledigt.id, { title: 'neu im Ziel' }), 'CONTRACT_AGENT_CREATE')).params, { spalte: 'Erledigt' });
  await rejects(agent.createCard(bereit.id, { title: 'x', description: 'auch mit erfüllter Regel' }), 'CONTRACT_AGENT_CREATE');
  const forbidden = [
    () => agent.setContract(erledigt.id, null),
    () => agent.setContract(erledigt.id, { rules: [], confirm: [] }),
    () => agent.setWipMode('block'),
    () => agent.updateColumn(bereit.id, { wipLimit: 99 }),
    () => agent.updateColumn(bereit.id, { wipLimit: null }),
    () => agent.splitColumn(erledigt.id, [{ name: 'A' }, { name: 'B' }]),
    () => agent.deleteColumn(erledigt.id, backlog.id),
    () => agent.deleteColumn(backlog.id, erledigt.id), // löschen schöbe Karten ohne Prüfung in die Spalte mit Vertrag
    () => agent.applyStructure({ columns: [{ name: 'Alles' }] }, Object.fromEntries([backlog, bereit, abnahme, erledigt].map(c => [c.id, 0]))),
  ];
  for (const call of forbidden) await rejects(call(), 'AGENT_NOT_ALLOWED');
  await human.splitColumn(backlog.id, [{ name: 'L' }, { name: 'R' }]);
  await rejects(agent.unsplitColumn(backlog.id), 'AGENT_NOT_ALLOWED');
  await human.unsplitColumn(backlog.id);
  const board = await human.getBoard();
  assert.deepEqual(board.columns.map(c => [c.name, c.wipLimit, !!c.contract, c.count]), [['Backlog', null, false, 1], ['Bereit', 2, true, 1], ['Abnahme', null, true, 0], ['Erledigt', null, true, 0]], 'nichts davon hat das Board verändert');
  assert.equal(board.wipMode, 'warn');

  // was ein Agent darf: Karten bearbeiten, eine Spalte ohne Regeln anlegen, umbenennen, Personen und Bahnen anlegen
  const neu = await agent.createColumn({ name: 'Ideen' });
  await agent.updateColumn(neu.id, { name: 'Einfälle' });
  await agent.updateColumn(bereit.id, { name: 'Bereit', wipLimit: 2 }); // dieselbe Limite ist keine Änderung
  await agent.createPerson({ name: 'Anna' });
  await agent.createSwimlane({ name: 'Alpha' });
  // die neue Spalte steht ganz rechts: anlegen verlangt die Verträge aller Spalten davor, ausser sie ist ein Ausstieg – das setzt der Mensch
  await rejects(agent.createCard(neu.id, { title: 'frei' }), 'CONTRACT_AGENT_CREATE');
  await rejects(agent.updateColumn(neu.id, { isExit: true }), 'AGENT_NOT_ALLOWED');
  await rejects(agent.createColumn({ name: 'Weg', isExit: true }), 'AGENT_NOT_ALLOWED');
  await human.updateColumn(neu.id, { isExit: true });
  await agent.createCard(neu.id, { title: 'frei' });

  // die Limite im Modus «durchsetzen» gilt auch für ihn
  await human.setWipMode('block');
  await human.createCard(backlog.id, { title: 'c', description: 'x' });
  await human.createCard(backlog.id, { title: 'd', description: 'x' });
  const [, c, d] = (await human.getBoard()).columns[0].cards;
  await agent.moveCard(c.id, bereit.id);
  await rejects(agent.moveCard(d.id, bereit.id), 'WIP_LIMIT');

  // im Verlauf steht der Agent als Agent, der Mensch nicht
  const history = await human.listHistory({ limit: 200 });
  const by = action => [...new Set(history.filter(r => r.action === action).map(r => r.author))];
  assert.ok(history.some(r => r.author === 'Tina Muster (Agent)' && r.action === 'card.move'));
  assert.deepEqual(by('column.contract'), [''], 'Verträge hat nur der Mensch gesetzt');
  assert.equal(AG.actorName(''), 'Agent');
  assert.equal(AG.actorName('  Tina   Muster '), 'Tina Muster (Agent)');
  db.close();
});

section('Agent: Werkzeugkatalog', async () => {
  const { db, human, agent, backlog, bereit, abnahme, erledigt, a, b } = await agentBoard();
  const catalog = AG.create(agent, { now: () => new Date(2026, 11, 1, 12, 0) });
  const call = async (name, input) => catalog.call(name, input);
  const text = r => r.content[0].text;
  const ok = async (name, input) => { const r = await call(name, input); assert.ok(!r.isError, text(r)); return r; };
  const bad = async (name, input, code) => { const r = await call(name, input); assert.ok(r.isError, `erwartet: ${code}, bekam: ${text(r)}`); assert.equal(r.structuredContent.error.code, code); assert.ok(text(r).startsWith(`Error (${code}): `)); return r; };

  // die Werkzeuge: keines, das eine Regel des Boards ändert; Namen englisch; löschen als destruktiv markiert
  const tools = catalog.list();
  assert.deepEqual(tools.map(t => t.name), ['get_overview', 'list_cards', 'get_card', 'get_history', 'review_board', 'export_board',
    'create_card', 'update_card', 'append_to_card', 'check_item', 'move_card', 'delete_card', 'create_column', 'rename_lane', 'create_person', 'add_comment', 'split_card', 'create_tag', 'create_swimlane']);
  assert.ok(!tools.some(t => /contract|limit|split_column|structure|template|wip/i.test(t.name)));
  assert.deepEqual(tools.filter(t => t.annotations.readOnlyHint).map(t => t.name), ['get_overview', 'list_cards', 'get_card', 'get_history', 'review_board', 'export_board']);
  assert.deepEqual(tools.filter(t => t.annotations.destructiveHint).map(t => t.name), ['delete_card']);
  assert.ok(tools.every(t => t.inputSchema.type === 'object' && t.inputSchema.additionalProperties === false && t.description.length > 20));
  assert.match(catalog.instructions, /cannot confirm, change or bypass a contract/);

  // lesen
  let r = await ok('get_overview');
  assert.match(text(r), /\[lane \d+\] Erledigt — 0 cards — done column — contract: a person confirms: "Dokumentiert"/);
  assert.deepEqual(r.structuredContent.lanes.map(l => [l.name, l.cards, l.wip_limit, !!l.contract]), [['Backlog', 2, null, false], ['Bereit', 0, 2, true], ['Abnahme', 0, null, true], ['Erledigt', 0, null, true]]);
  assert.deepEqual(r.structuredContent.lanes[2].contract, { checked_rules: [{ rule: 'checklist_done', meaning: 'all checklist items must be done' }], items_a_person_confirms: ['Abgenommen'] });
  r = await ok('list_cards', { query: 'text fertig' });
  assert.deepEqual(r.structuredContent.items.map(i => [i.title, i.lane, i.checklist]), [['b', 'Backlog', { total: 1, done: 1 }]]);
  r = await ok('get_card', { card_id: String(b.id) }); // Zahlen als Text werden verstanden
  assert.deepEqual(r.structuredContent.checklist_items, [{ index: 1, text: 'fertig', done: true }]);
  assert.equal(r.structuredContent.description, 'Text\n- [x] fertig');

  // Vertrag nicht erfüllt: die Meldung sagt, was fehlt und was der Agent tun kann
  r = await bad('move_card', { card_id: a.id, lane_id: bereit.id }, 'CONTRACT_DESCRIPTION');
  assert.equal(text(r), 'Error (CONTRACT_DESCRIPTION): The card cannot be moved into "Bereit": the transition contract is not met. Not met: the card must have a description. Fix the card (update_card, append_to_card, check_item) and try again.');
  assert.deepEqual(r.structuredContent.error.unmet_rules, [{ rule: 'description', meaning: 'the card must have a description' }]);
  assert.equal(r.structuredContent.error.can_agent_resolve, true);
  await ok('append_to_card', { card_id: a.id, text: 'Beschreibung\n\n- [ ] eins\n- [ ] zwei' });
  r = await ok('move_card', { card_id: a.id, lane_id: bereit.id });
  assert.equal(r.structuredContent.lane, 'Bereit');

  // geprüfte Regel und Punkte für Menschen zusammen: erst das eine, dann das andere – und kein Weg daran vorbei
  r = await bad('move_card', { card_id: a.id, lane_id: abnahme.id }, 'CONTRACT_CHECKLIST_DONE');
  assert.match(text(r), /Not met: all checklist items must be done\. Fix the card .* After that, the contract also has items that only a person can confirm: "Abgenommen"\. An agent cannot confirm them and there is no way around it: tell the user which items are open and ask them to move the card in the FollowUp app\.$/);
  assert.deepEqual([r.structuredContent.error.items_a_person_must_confirm, r.structuredContent.error.can_agent_resolve], [['Abgenommen'], false]);
  await ok('check_item', { card_id: a.id, index: 1 });
  r = await ok('check_item', { card_id: a.id, index: 2 });
  assert.match(text(r), /^Done: "zwei" — checklist 2\/2/);
  await bad('check_item', { card_id: a.id, index: 3 }, 'CHECKLIST_ITEM_NOT_FOUND');
  r = await bad('move_card', { card_id: a.id, lane_id: abnahme.id }, 'CONTRACT_AGENT');
  assert.equal(text(r), 'Error (CONTRACT_AGENT): The card cannot be moved into "Abnahme": the transition contract is not met. The contract has items that only a person can confirm: "Abgenommen". An agent cannot confirm them and there is no way around it: tell the user which items are open and ask them to move the card in the FollowUp app.');
  // ein erfundenes Feld zum Bestätigen gibt es nicht
  for (const extra of [{ confirmed: true }, { confirm: ['Abgenommen'] }, { options: { confirmed: true } }]) {
    r = await bad('move_card', Object.assign({ card_id: a.id, lane_id: abnahme.id }, extra), 'INVALID_INPUT');
    assert.match(text(r), /unknown field/);
  }
  r = await bad('create_card', { lane_id: erledigt.id, title: 'direkt ins Ziel' }, 'CONTRACT_AGENT_CREATE');
  assert.match(text(r), /Create the card in a lane where no contract applies .* and move it with move_card, which checks the contract\.$/);
  assert.deepEqual((await human.getBoard()).columns.map(c => c.count), [1, 1, 0, 0], 'keine Karte ist am Vertrag vorbeigekommen');

  // schreiben, wo es erlaubt ist
  r = await ok('create_card', { lane_id: backlog.id, title: 'Neu', due_date: '2026-11-30', description: '- [ ] x' });
  const neu = r.structuredContent.id;
  assert.deepEqual([r.structuredContent.due, r.structuredContent.checklist], ['overdue', { total: 1, done: 0 }]);
  const p = (await ok('create_person', { name: 'Anna' })).structuredContent;
  const lane = (await ok('create_swimlane', { name: 'Alpha' })).structuredContent;
  r = await ok('update_card', { card_id: neu, title: 'Neu 2', people: [p.id], swimlane_id: lane.id, due_date: null });
  assert.deepEqual([r.structuredContent.title, r.structuredContent.people, r.structuredContent.swimlane, r.structuredContent.due_date], ['Neu 2', [{ id: p.id, name: 'Anna' }], { id: lane.id, name: 'Alpha' }, null]);
  await bad('update_card', { card_id: neu, description: 'alt', base_updated_at: '2020-01-01T00:00:00.000Z' }, 'CARD_CONFLICT');
  await bad('update_card', { card_id: neu }, 'INVALID_INPUT');
  await bad('update_card', { card_id: neu, due_date: '31.12.2026' }, 'INVALID_DATE');
  await bad('update_card', { card_id: neu, people: [999] }, 'PERSON_NOT_FOUND');
  r = await ok('list_cards', { person_id: p.id });
  assert.deepEqual(r.structuredContent.items.map(i => i.title), ['Neu 2']);
  r = await ok('move_card', { card_id: neu, lane_id: backlog.id, before_card_id: b.id, swimlane_id: null });
  assert.equal(r.structuredContent.swimlane, null);
  const col = (await ok('create_column', { name: 'Ideen' })).structuredContent;
  await ok('rename_lane', { lane_id: col.lane_id, name: 'Einfälle' });
  r = await ok('delete_card', { card_id: neu });
  await bad('get_card', { card_id: neu }, 'CARD_NOT_FOUND');
  await bad('move_card', { card_id: a.id, lane_id: 999 }, 'COLUMN_NOT_FOUND');
  await bad('nicht_da', {}, 'UNKNOWN_TOOL');
  await bad('create_card', { title: 'ohne Bahn' }, 'INVALID_INPUT');

  // unterteilte Spalte: Karten liegen in den Unterstatus
  await human.splitColumn(col.lane_id, [{ name: 'L' }, { name: 'R' }]);
  r = await bad('create_card', { lane_id: col.lane_id, title: 'x' }, 'COLUMN_IS_SPLIT');
  assert.match(text(r), /Use the lane_id of one of its sub-statuses/);
  r = await ok('get_overview');
  assert.ok(r.structuredContent.lanes.some(l => l.name === 'Einfälle › L'));

  // die Limite, wenn sie durchgesetzt wird
  await human.setWipMode('block');
  await human.updateColumn(bereit.id, { wipLimit: 1 });
  r = await bad('move_card', { card_id: b.id, lane_id: bereit.id }, 'WIP_LIMIT');
  assert.match(text(r), /is full \(WIP limit 1\) and the board enforces limits\. .* you cannot change the limit\.$/);

  // Verlauf, Board-Check, Export, Ressourcen
  r = await ok('get_history', { card_id: a.id });
  assert.ok(r.structuredContent.items.some(i => i.action === 'card.move' && i.by === 'Tina Muster (Agent)'));
  assert.ok((await ok('review_board')).structuredContent.hints.length >= 1);
  assert.ok(text(await ok('export_board')).startsWith('# Agent\n\n## Backlog'));
  assert.ok(text(await ok('export_board', { format: 'csv' })).startsWith('Karte;Spalte;'));
  assert.deepEqual(catalog.resources().map(x => x.uri), ['followup://overview']);
  assert.match((await catalog.readResource('followup://overview')).text, /^Board: Agent/);
  assert.match((await catalog.readResource(`followup://card/${a.id}`)).text, /^# a\n\n_\[card \d+\] a — in "Bereit"/);

  // nur lesen: die schreibenden Werkzeuge gibt es nicht
  const readOnly = AG.create(agent, { readOnly: true });
  assert.deepEqual(readOnly.list().map(t => t.name), ['get_overview', 'list_cards', 'get_card', 'get_history', 'review_board', 'export_board']);
  assert.equal((await readOnly.call('create_card', { lane_id: backlog.id, title: 'x' })).structuredContent.error.code, 'UNKNOWN_TOOL');
  db.close();
});

// ---------- Das MCP-Programm: über die Standardeingabe, wie ein Agent es startet ----------

const { spawn, spawnSync } = require('node:child_process');
const os = require('node:os');
const MCP_SOURCE = path.join(ROOT, 'editions/local/agent/followup-mcp.cjs');
const MCP_DIST = path.join(ROOT, 'dist/FollowUp/agent/followup-mcp.cjs');

/** Startet das Programm, schickt die Nachrichten (eine je Zeile) und gibt die Antworten nach id zurück. */
function mcp(program, args, messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [program, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let errText = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { errText += d; });
    child.on('error', reject);
    child.on('close', code => {
      try {
        const byId = {};
        for (const line of out.split('\n').filter(Boolean)) { const m = JSON.parse(line); byId[m.id] = m; }
        resolve({ code, byId, stderr: errText });
      } catch (e) { reject(new Error(`keine MCP-Antwort: ${out}\n${errText}`)); }
    });
    for (const m of messages) child.stdin.write(JSON.stringify(m) + '\n');
    child.stdin.end();
  });
}
const toolCall = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args || {} } });
const INIT = { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } };

/** Schreibt eine Board-Datei mit Vertrag: Offen (a) · Fertig [Checkliste erledigt, «Abgenommen»]. */
function contractFile(dir) {
  const db = DB.create(SQL, { name: 'MCP' });
  const offen = DB.createColumn(db, { name: 'Offen' });
  const fertig = DB.createColumn(db, { name: 'Fertig', isDone: true });
  DB.setContract(db, fertig.id, { rules: ['checklist_done'], confirm: ['Abgenommen'] });
  const a = DB.createCard(db, offen.id, { title: 'a', description: '- [ ] offen' });
  const file = path.join(dir, 'Board.sqlite');
  fs.writeFileSync(file, Buffer.from(DB.exportBytes(db)));
  db.close();
  return { file, offen: offen.id, fertig: fertig.id, a: a.id };
}
const boardOf = file => { const db = DB.open(SQL, new Uint8Array(fs.readFileSync(file))); try { return { board: DB.getBoard(db), history: DB.listHistory(db) }; } finally { db.close(); } };

for (const [label, program] of [['Quelltext', MCP_SOURCE], ['gebauter Ordner', MCP_DIST]]) {
  section(`MCP-Programm (${label}): Werkzeuge, Verträge, die Datei`, async () => {
    if (!fs.existsSync(program)) throw new Error(`${program} fehlt: zuerst npm run build`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'followup-mcp-'));
    try {
      const f = contractFile(dir);
      const before = fs.readFileSync(f.file);

      // lesen und ein abgelehnter Zug: die Datei bleibt Byte für Byte, wie sie war
      let r = await mcp(program, ['--file', f.file, '--author', 'Tina'], [INIT, { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        toolCall(2, 'get_overview'), toolCall(3, 'move_card', { card_id: f.a, lane_id: f.fertig }),
        toolCall(4, 'move_card', { card_id: f.a, lane_id: f.fertig, confirmed: true }), toolCall(5, 'create_card', { lane_id: f.fertig, title: 'direkt' })]);
      assert.equal(r.code, 0, r.stderr);
      assert.deepEqual([r.byId[0].result.serverInfo.name, r.byId[0].result.protocolVersion], ['followup', '2025-06-18']);
      assert.match(r.byId[0].result.instructions, /cannot confirm, change or bypass a contract/);
      const names = r.byId[1].result.tools.map(t => t.name);
      assert.equal(names.length, 19);
      assert.ok(!names.some(n => /contract|limit|split_column|structure/i.test(n)), 'kein Werkzeug ändert die Regeln des Boards');
      assert.match(r.byId[2].result.content[0].text, /contract: all checklist items must be done; a person confirms: "Abgenommen"/);
      assert.equal(r.byId[3].result.isError, true);
      assert.equal(r.byId[3].result.structuredContent.error.code, 'CONTRACT_CHECKLIST_DONE');
      assert.match(r.byId[3].result.content[0].text, /Not met: all checklist items must be done/);
      assert.equal(r.byId[4].result.structuredContent.error.code, 'INVALID_INPUT');
      assert.equal(r.byId[5].result.structuredContent.error.code, 'CONTRACT_AGENT_CREATE');
      assert.ok(before.equals(fs.readFileSync(f.file)), 'abgelehnte Aufrufe schreiben nichts');
      assert.ok(!fs.existsSync(f.file + '.lock'), 'keine Sperre bleibt liegen');

      // die Regel erfüllen: geschrieben; die Bestätigung eines Menschen bleibt nötig
      r = await mcp(program, ['--file', f.file, '--author', 'Tina'], [toolCall(1, 'check_item', { card_id: f.a, index: 1 }),
        toolCall(2, 'move_card', { card_id: f.a, lane_id: f.fertig }), toolCall(3, 'append_to_card', { card_id: f.a, text: 'Notiz des Agenten' })]);
      assert.equal(r.byId[1].result.isError, undefined, JSON.stringify(r.byId[1]));
      assert.equal(r.byId[2].result.structuredContent.error.code, 'CONTRACT_AGENT');
      assert.match(r.byId[2].result.content[0].text, /only a person can confirm: "Abgenommen"/);
      let now = boardOf(f.file);
      assert.deepEqual(now.board.columns.map(c => [c.name, c.cards.map(x => [x.title, x.checklist.done])]), [['Offen', [['a', 1]]], ['Fertig', []]], 'die Karte ist nicht am Vertrag vorbeigekommen');
      assert.match(now.board.columns[0].cards[0].description, /- \[x\] offen\n\nNotiz des Agenten$/);
      assert.ok(now.history.length >= 2 && now.history.slice(0, 2).every(h => h.author === 'Tina (Agent)'), 'im Verlauf steht der Agent');

      // der Mensch schiebt in der App (hier: über die Datenschicht) – das Programm liest die geänderte Datei beim nächsten Aufruf neu
      const db = DB.open(SQL, new Uint8Array(fs.readFileSync(f.file)));
      DB.moveCard(db, f.a, f.fertig, null, { confirmed: true });
      fs.writeFileSync(f.file, Buffer.from(DB.exportBytes(db)));
      db.close();
      r = await mcp(program, ['--file', f.file], [toolCall(1, 'list_cards', { lane_id: f.fertig })]);
      assert.deepEqual(r.byId[1].result.structuredContent.items.map(i => i.title), ['a']);

      // nur lesen; Hilfe, Version, fehlende Datei
      r = await mcp(program, ['--file', f.file, '--read-only'], [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }, toolCall(2, 'delete_card', { card_id: f.a })]);
      assert.equal(r.byId[1].result.tools.length, 6);
      assert.ok(r.byId[2].error || r.byId[2].result.isError, 'ein schreibendes Werkzeug gibt es im Lesemodus nicht');
      assert.ok(before.length > 0 && boardOf(f.file).board.columns[1].cards.length === 1, 'und die Karte ist noch da');
      const help = spawnSync(process.execPath, [program, '--help'], { encoding: 'utf8' });
      assert.equal(help.status, 0);
      assert.match(help.stdout, /--file .*\n.*\n  --author/s);
      const config = spawnSync(process.execPath, [program, '--config', f.file], { encoding: 'utf8' });
      assert.match(config.stdout, /claude mcp add --scope user followup -- node .*followup-mcp\.cjs --file .*Board\.sqlite/);
      const missing = spawnSync(process.execPath, [program, '--file', path.join(dir, 'fehlt.sqlite')], { encoding: 'utf8' });
      assert.equal(missing.status, 2);
      assert.match(missing.stderr, /Datei nicht gefunden/);
      const foreign = path.join(dir, 'fremd.sqlite');
      fs.writeFileSync(foreign, 'kein SQLite '.repeat(40));
      assert.equal(spawnSync(process.execPath, [program, '--file', foreign], { encoding: 'utf8' }).status, 2);
      // --create legt ein leeres Board an, das die App öffnet
      const fresh = path.join(dir, 'Neu.sqlite');
      r = await mcp(program, ['--file', fresh, '--create'], [toolCall(1, 'create_column', { name: 'Offen' }), toolCall(2, 'create_card', { lane_id: 1, title: 'erste Karte' })]);
      assert.equal(r.byId[2].result.isError, undefined);
      assert.deepEqual(boardOf(fresh).board.columns.map(c => [c.name, c.cards.map(x => x.title)]), [['Offen', ['erste Karte']]]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}

section('Backend-Vertrag', () => {
  for (const name of B.METHODS) assert.equal(typeof DB[name], 'function', `db.js fehlt ${name}`);
  for (const name of B.MUTATING) assert.ok(B.METHODS.includes(name), `${name} ist keine Methode`);
  const doc = fs.readFileSync(path.join(ROOT, 'docs/BACKEND.md'), 'utf8');
  for (const name of B.METHODS) assert.ok(doc.includes('`' + name + '('), `docs/BACKEND.md beschreibt ${name} nicht`);
  for (const code of Object.keys(B.ERRORS)) assert.ok(doc.includes('`' + code + '`'), `docs/BACKEND.md nennt ${code} nicht`);
  assert.equal(B.errorText(R.fail('WIP_LIMIT', { spalte: 'X', limite: 2 })), 'Die Spalte «X» ist voll (WIP-Limite 2).');
});

// ---------- v0.6.0: Prioritäten, Regeln und Limiten der Bahnen, Farben, Themes ----------

for (const f of ['vendor/nonotes/packages/core/palette.js', 'packages/core/colors.js']) require(path.join(ROOT, f));
const C = globalThis.FollowUpColors;

section('Regeln: Prioritäten, Farben, Regeln eines Vertrags', () => {
  assert.deepEqual(R.PRIORITIES, ['critical', 'high', 'normal', 'low']);
  assert.deepEqual(R.PRIORITIES.map(R.priorityRank), [0, 1, 2, 3]);
  assert.equal(R.cleanPriority(''), 'normal');
  assert.equal(R.cleanPriority('high'), 'high');
  throwsCode(() => R.cleanPriority('dringend'), 'INVALID_PRIORITY');
  assert.equal(R.cleanColor('', R.ACCENTS), null);
  assert.equal(R.cleanColor('teal', R.ACCENTS), 'teal');
  throwsCode(() => R.cleanColor('teal', R.CARD_COLORS), 'INVALID_COLOR');
  assert.equal(R.CARD_COLORS.length, 16);
  assert.equal(R.ACCENTS.length, 8);
  assert.ok(Object.values(R.ACCENT_TO_CARD).every(c => R.CARD_COLORS.includes(c)));

  // Regeln mit Angaben; «gilt ab Spalte» gibt es nur im Vertrag einer Bahn quer
  const raw = { rules: ['description', { rule: 'min_people', n: '2', from: 3 }, { rule: 'min_priority', priority: 'high' }, { rule: 'due_min_days' }, { rule: 'min_people', n: 0 }, 'unbekannt'], confirm: [' A ', ''], confirmFrom: 4 };
  assert.deepEqual(R.cleanContract(raw), { rules: ['description', { rule: 'min_people', n: 2 }, { rule: 'min_priority', priority: 'high' }], confirm: ['A'] });
  assert.deepEqual(R.cleanContract(raw, { swimlane: true }), { rules: ['description', { rule: 'min_people', n: 2, from: 3 }, { rule: 'min_priority', priority: 'high' }], confirm: ['A'], confirmFrom: 4 });
  assert.equal(R.cleanContract({ rules: [{ rule: 'due_min_days' }], confirm: [] }), null, 'eine Regel ohne ihre Zahl fällt weg');

  const c = R.cleanContract({ rules: [{ rule: 'min_people', n: 2, from: 11 }, 'due_set', 'due_not_past', { rule: 'due_min_days', n: 3 }, { rule: 'min_priority', priority: 'high' }, 'no_skip', 'no_backward'], confirm: ['ok'], confirmFrom: 12 }, { swimlane: true });
  const ctx = { today: '2026-12-02', fromIndex: 0, toIndex: 2, indexOf: id => ({ 10: 0, 11: 1, 12: 2 })[id] };
  const failed = r => r.auto.filter(a => !a.ok).map(a => a.rule);
  const all = R.checkContract(c, { description: '', dueDate: null, people: [1], priority: 'normal' }, ctx);
  assert.deepEqual(failed(all), ['min_people', 'due_set', 'due_not_past', 'due_min_days', 'min_priority', 'no_skip']);
  assert.deepEqual([all.confirm, all.ok], [['ok'], false]);
  // eine Spalte weiter, alles erfüllt bis auf «drei Tage voraus»; die Bestätigung gilt erst ab der dritten Spalte
  const near = R.checkContract(c, { description: '', dueDate: '2026-12-04', people: [1, 2], priority: 'critical' }, Object.assign({}, ctx, { toIndex: 1 }));
  assert.deepEqual([failed(near), near.confirm], [['due_min_days'], []]);
  assert.deepEqual(failed(R.checkContract(c, { description: '', dueDate: '2026-12-01', people: [1, 2], priority: 'high' }, Object.assign({}, ctx, { toIndex: 1 }))), ['due_not_past', 'due_min_days']);
  // zurück nach links, vor die Spalte, ab der «zwei Personen» gilt: die Regel fehlt in der Prüfung
  const back = R.checkContract(c, { description: '', dueDate: '2026-12-05', people: [], priority: 'high' }, Object.assign({}, ctx, { fromIndex: 2, toIndex: 0 }));
  assert.deepEqual([back.auto.some(a => a.rule === 'min_people'), failed(back)], [false, ['no_backward']]);

  // Farbe einer Karte je Einstellung des Boards
  const board = { swimlanes: [{ id: 1, color: 'red' }, { id: 2, color: null }], people: [{ id: 5, color: 'cyan' }, { id: 6, color: 'pink' }] };
  const card = { color: 'gelb', swimlaneId: 1, priority: 'critical', people: [6, 5] };
  assert.equal(R.cardColor(card, Object.assign({ cardColors: 'manual' }, board)), 'gelb');
  assert.equal(R.cardColor(card, Object.assign({ cardColors: 'swimlane' }, board)), 'rot');
  assert.equal(R.cardColor(Object.assign({}, card, { swimlaneId: 2 }), Object.assign({ cardColors: 'swimlane' }, board)), null);
  assert.equal(R.cardColor(card, Object.assign({ cardColors: 'priority' }, board)), 'rot');
  assert.equal(R.cardColor(Object.assign({}, card, { priority: 'normal' }), Object.assign({ cardColors: 'priority' }, board)), null);
  assert.equal(R.cardColor(card, Object.assign({ cardColors: 'person' }, board)), 'cyan', 'die erste Person in der Reihenfolge des Boards');

  // «bald» je Bahn; Filter nach Priorität und «blockiert»
  assert.deepEqual([R.dueState('2026-12-10', '2026-12-02', false), R.dueState('2026-12-10', '2026-12-02', false, 14)], ['later', 'soon']);
  const m = (cardData, filter) => R.matchCard(Object.assign({ title: 't', description: '', people: [], dueDate: null, priority: 'normal', blocked: null }, cardData), R.cleanFilter(filter), { today: '2026-12-02', names: {} });
  assert.deepEqual([m({ priority: 'high' }, { priority: 'high' }), m({}, { priority: 'high' }), m({ blocked: '' }, { blocked: true }), m({}, { blocked: true })], [true, false, true, false]);
  assert.equal(R.filterActive(R.cleanFilter({ blocked: true })), true);
});

section('Prioritäten, Blockiert, Farben und Alter von Karten', () => {
  const { db, offen, arbeit } = sample();
  let now = '2026-12-02T08:00:00.000Z';
  DB.configure({ now: () => now });
  try {
    const e = DB.createCard(db, offen.id, { title: 'e', priority: 'critical', color: 'rot' });
    assert.deepEqual([e.priority, e.color, e.blocked, e.age, e.aging], ['critical', 'rot', null, 0, false]);
    throwsCode(() => DB.createCard(db, offen.id, { title: 'x', priority: 'sofort' }), 'INVALID_PRIORITY');
    throwsCode(() => DB.updateCard(db, e.id, { color: 'teal' }), 'INVALID_COLOR');
    const [a, b] = DB.getBoard(db).columns[0].cards;
    assert.equal(a.priority, 'normal', 'die Vorgabe');
    DB.updateCard(db, b.id, { priority: 'high' });
    DB.updateCard(db, a.id, { priority: 'low', blocked: 'wartet auf Lieferant' });
    assert.equal(DB.getBoard(db).columns[0].cards[0].blocked, 'wartet auf Lieferant');
    DB.updateCard(db, b.id, { blocked: true });
    assert.equal(DB.getBoard(db).columns[0].cards[1].blocked, '', 'blockiert ohne Grund');
    DB.updateCard(db, b.id, { blocked: null });
    assert.equal(DB.getBoard(db).columns[0].cards[1].blocked, null);

    // nach Priorität ordnen: die dringendsten zuoberst, gleiche behalten ihre Reihenfolge
    const f = DB.createCard(db, offen.id, { title: 'f' });
    assert.deepEqual(titles(db, 'Offen'), ['a', 'b', 'e', 'f']);
    DB.sortColumnByPriority(db, offen.id);
    assert.deepEqual(titles(db, 'Offen'), ['e', 'b', 'f', 'a']);
    const actions = DB.listHistory(db).map(h => h.action);
    for (const x of ['card.priority', 'card.blocked', 'card.unblocked', 'column.sort']) assert.ok(actions.includes(x), `im Verlauf: ${x}`);

    // Alter: Tage seit dem Wechsel in die Spalte; markiert ab der Einstellung des Boards
    // (markiert wird nur «in Arbeit»: nicht in der ersten Spalte, nicht in Erledigt)
    DB.setBoardSettings(db, { agingDays: 3 });
    DB.moveCard(db, f.id, arbeit.id);
    now = '2026-12-06T08:00:00.000Z';
    const aged = () => { const board = DB.getBoard(db); return [board.columns[0].cards.find(c => c.id === e.id), board.columns[1].cards.find(c => c.id === f.id)].map(c => c && [c.age, c.aging]); };
    assert.deepEqual(aged(), [[4, false], [4, true]]);
    DB.updateCard(db, f.id, { title: 'f neu' });
    assert.deepEqual(aged()[1], [4, true], 'eine Änderung an der Karte setzt das Alter nicht zurück');
    DB.moveCard(db, e.id, arbeit.id);
    const moved = DB.getBoard(db).columns[1].cards.find(c => c.id === e.id);
    assert.deepEqual([moved.age, moved.aging], [0, false], 'in der neuen Spalte beginnt die Zeit neu');
    DB.setBoardSettings(db, { agingDays: null });
    assert.ok(DB.getBoard(db).columns[1].cards.every(c => !c.aging));

    // Einstellungen des Boards und Farben von Spalten
    assert.deepEqual(DB.setBoardSettings(db, { accent: 'teal', cardColors: 'priority', personWip: '2' }), { accent: 'teal', cardColors: 'priority', personWip: 2, agingDays: null, swimlanesOn: true, timeTracking: false, estimates: false, cardPrefix: 'MUS' });
    throwsCode(() => DB.setBoardSettings(db, { cardColors: 'bunt' }), 'INVALID_COLOR');
    throwsCode(() => DB.setBoardSettings(db, { accent: 'rosa' }), 'INVALID_COLOR');
    throwsCode(() => DB.setBoardSettings(db, { personWip: 0 }), 'INVALID_NUMBER');
    assert.equal(DB.updateColumn(db, offen.id, { color: 'violet' }).color, 'violet');
    const again = DB.open(SQL, DB.exportBytes(db));
    const board = DB.getBoard(again);
    assert.deepEqual([board.accent, board.cardColors, board.personWip, board.columns[0].color], ['teal', 'priority', 2, 'violet']);
    assert.equal(R.cardColor(board.columns[1].cards.find(c => c.id === e.id), board), 'rot');
    again.close();
  } finally {
    DB.configure({ now: () => new Date().toISOString() });
    db.close();
  }
});

/** Ein Board mit Serviceklassen: Backlog, Bereit, Doing (höchstens 1), Erledigt; Bahnen Expedite (ab «Bereit» zwei Personen,
 *  höchstens eine Karte in Arbeit, zählt nicht gegen Spaltenlimiten), Fixer Termin (ab «Bereit» ein Termin), Standard. */
function classBoard() {
  const db = DB.create(SQL, { name: 'Klassen' });
  const [backlog, bereit, doing, erledigt] = [{ name: 'Backlog' }, { name: 'Bereit' }, { name: 'Doing', wipLimit: 1 }, { name: 'Erledigt', isDone: true }].map(c => DB.createColumn(db, c));
  const expedite = DB.createSwimlane(db, { name: 'Expedite', color: 'red' });
  const fix = DB.createSwimlane(db, { name: 'Fixer Termin' });
  const standard = DB.createSwimlane(db, { name: 'Standard' });
  DB.updateSwimlane(db, expedite.id, { wipLimit: 1, ignoresWip: true });
  DB.setSwimlaneContract(db, expedite.id, { rules: [{ rule: 'min_people', n: 2, from: bereit.id }] });
  DB.setSwimlaneContract(db, fix.id, { rules: [{ rule: 'due_set', from: bereit.id }] });
  const [anna, beat] = ['Anna', 'Beat'].map(name => DB.createPerson(db, { name }));
  return { db, backlog, bereit, doing, erledigt, expedite, fix, standard, anna, beat };
}

section('Bahnen quer: Regeln je Serviceklasse', () => {
  const { db, backlog, bereit, doing, expedite, fix, standard, anna, beat } = classBoard();
  const lanes = DB.getBoard(db).swimlanes;
  assert.deepEqual(lanes.map(s => [s.name, s.color, s.wipLimit, s.ignoresWip, s.contract && s.contract.rules]), [
    ['Expedite', 'red', 1, true, [{ rule: 'min_people', n: 2, from: bereit.id }]], ['Fixer Termin', null, null, false, [{ rule: 'due_set', from: bereit.id }]], ['Standard', null, null, false, null]]);

  // im Backlog gilt noch nichts: die Regeln gelten ab «Bereit»
  const x = DB.createCard(db, backlog.id, { title: 'Server', swimlaneId: expedite.id, people: [anna.id] });
  const f = DB.createCard(db, backlog.id, { title: 'Messe', swimlaneId: fix.id });
  const s = DB.createCard(db, backlog.id, { title: 'Normal', swimlaneId: standard.id });

  // Expedite: mindestens zwei Personen, um nach «Bereit» zu kommen
  const check = DB.checkMove(db, x.id, bereit.id);
  assert.deepEqual([check.needed, check.swimlane, check.ok, check.auto], [true, 'Expedite', false, [{ rule: 'min_people', ok: false, n: 2, swimlane: 'Expedite' }]]);
  assert.deepEqual(throwsCode(() => DB.moveCard(db, x.id, bereit.id), 'CONTRACT_PEOPLE').params, { spalte: 'Expedite', n: 2, prioritaet: undefined });
  throwsCode(() => DB.moveCard(db, x.id, doing.id), 'CONTRACT_PEOPLE'); // auch weiter rechts
  DB.updateCard(db, x.id, { people: [anna.id, beat.id] });
  DB.moveCard(db, x.id, bereit.id);

  // Fixer Termin: ohne Termin nicht nach «Bereit»
  throwsCode(() => DB.moveCard(db, f.id, bereit.id), 'CONTRACT_DUE');
  DB.updateCard(db, f.id, { dueDate: '2027-01-15' });
  DB.moveCard(db, f.id, bereit.id);
  // Standard: keine Regel
  assert.equal(DB.checkMove(db, s.id, bereit.id).needed, false);
  DB.moveCard(db, s.id, bereit.id);

  // die Bahn wechseln heisst die Regeln der neuen Bahn erfüllen: beim Verschieben und beim Bearbeiten
  throwsCode(() => DB.moveCard(db, s.id, bereit.id, null, { swimlaneId: expedite.id }), 'CONTRACT_PEOPLE');
  throwsCode(() => DB.updateCard(db, s.id, { swimlaneId: fix.id }), 'CONTRACT_DUE');
  DB.updateCard(db, s.id, { swimlaneId: fix.id, dueDate: '2027-02-01' }); // im selben Schritt erfüllt
  assert.equal(DB.getBoard(db).columns[1].cards.find(c => c.id === s.id).swimlaneId, fix.id);
  // anlegen darf ein Mensch überall, wie bei den Verträgen der Spalten: der Vertrag gilt für den Übergang
  DB.createCard(db, bereit.id, { title: 'neu', swimlaneId: fix.id });

  // Vertrag der Spalte und Vertrag der Bahn gelten zusammen; Punkte zum Bestätigen ab einer Spalte
  DB.setContract(db, doing.id, { rules: ['description'] });
  DB.setSwimlaneContract(db, fix.id, { rules: [{ rule: 'due_set', from: bereit.id }, { rule: 'due_not_past', from: doing.id }], confirm: ['Termin mit Kundin bestätigt'], confirmFrom: doing.id });
  DB.updateCard(db, f.id, { dueDate: '2020-01-01' });
  const both = DB.checkMove(db, f.id, doing.id);
  assert.deepEqual(both.auto.map(a => [a.rule, a.ok, a.swimlane || '']), [['description', false, ''], ['due_set', true, 'Fixer Termin'], ['due_not_past', false, 'Fixer Termin']]);
  assert.deepEqual(both.confirm, ['Termin mit Kundin bestätigt']);
  assert.equal(throwsCode(() => DB.moveCard(db, f.id, doing.id), 'CONTRACT_DESCRIPTION').params.spalte, 'Doing');
  DB.updateCard(db, f.id, { description: 'Text' });
  assert.equal(throwsCode(() => DB.moveCard(db, f.id, doing.id), 'CONTRACT_DUE_PAST').params.spalte, 'Fixer Termin');
  DB.updateCard(db, f.id, { dueDate: '2099-01-01' });
  throwsCode(() => DB.moveCard(db, f.id, doing.id), 'CONTRACT_CONFIRM');
  DB.moveCard(db, f.id, doing.id, null, { confirmed: true });

  // Reihenfolge: keine Spalte überspringen, nicht zurück
  DB.setSwimlaneContract(db, standard.id, { rules: ['no_skip', 'no_backward'] });
  const n = DB.createCard(db, backlog.id, { title: 'Schritt', swimlaneId: standard.id, description: 'Text' });
  throwsCode(() => DB.moveCard(db, n.id, doing.id), 'CONTRACT_NO_SKIP');
  DB.moveCard(db, n.id, bereit.id);
  throwsCode(() => DB.moveCard(db, n.id, backlog.id), 'CONTRACT_NO_BACKWARD');
  // Priorität und Tage voraus
  DB.setSwimlaneContract(db, standard.id, { rules: [{ rule: 'min_priority', priority: 'high' }, { rule: 'due_min_days', n: 5 }] });
  assert.equal(throwsCode(() => DB.moveCard(db, n.id, backlog.id), 'CONTRACT_DUE_DAYS').params.n, 5);
  DB.updateCard(db, n.id, { dueDate: '2099-01-01' });
  assert.equal(throwsCode(() => DB.moveCard(db, n.id, backlog.id), 'CONTRACT_PRIORITY').params.prioritaet, 'high');
  DB.updateCard(db, n.id, { priority: 'critical' });
  DB.moveCard(db, n.id, backlog.id);
  DB.setSwimlaneContract(db, standard.id, null);
  assert.equal(DB.getBoard(db).swimlanes[2].contract, null);
  const actions = DB.listHistory(db).map(h => h.action);
  assert.ok(actions.includes('swimlane.contract') && actions.includes('swimlane.contract.remove') && actions.includes('swimlane.wip'));
  db.close();
});

section('Limiten: je Bahn, je Person, Bahn ohne Spaltenlimite', () => {
  const { db, backlog, bereit, doing, erledigt, expedite, standard, anna, beat } = classBoard();
  DB.setWipMode(db, 'block');
  const mk = (title, lane, people, col) => DB.createCard(db, (col || backlog).id, { title, swimlaneId: lane ? lane.id : null, people: people || [] });
  const s1 = mk('s1', standard), s2 = mk('s2', standard);
  const x1 = mk('x1', expedite, [anna.id, beat.id]), x2 = mk('x2', expedite, [anna.id, beat.id]);

  // Doing fasst eine Karte; Expedite fährt daran vorbei und zählt nicht
  DB.moveCard(db, s1.id, doing.id);
  throwsCode(() => DB.moveCard(db, s2.id, doing.id), 'WIP_LIMIT');
  DB.moveCard(db, x1.id, doing.id);
  let col = DB.getBoard(db).columns[2];
  assert.deepEqual([col.count, col.counted, col.wipState], [2, 1, 'full']);

  // die Bahn hat ihre eigene Limite: eine Karte in Arbeit (alles ausser der ersten Spalte und Erledigt)
  assert.deepEqual(throwsCode(() => DB.moveCard(db, x2.id, bereit.id), 'SWIMLANE_WIP').params, { bahn: 'Expedite', limite: 1 });
  let lane = DB.getBoard(db).swimlanes[0];
  assert.deepEqual([lane.count, lane.wipState], [1, 'full']);
  DB.moveCard(db, x1.id, erledigt.id);
  assert.equal(DB.getBoard(db).swimlanes[0].count, 0, 'erledigt zählt nicht mehr');
  DB.moveCard(db, x2.id, bereit.id);
  // eine Karte in Arbeit in die volle Bahn wechseln geht nicht, im Backlog schon
  throwsCode(() => DB.updateCard(db, s1.id, { swimlaneId: expedite.id, people: [anna.id, beat.id] }), 'SWIMLANE_WIP');
  DB.updateCard(db, s2.id, { swimlaneId: expedite.id });
  DB.updateCard(db, s2.id, { swimlaneId: standard.id });
  // die Bahn verlassen, die nicht zählt: dann zählt die Karte gegen die Limite der Spalte
  DB.moveCard(db, x2.id, doing.id);
  throwsCode(() => DB.updateCard(db, x2.id, { swimlaneId: standard.id }), 'WIP_LIMIT');

  // Limite je Person: höchstens zwei Karten in Arbeit
  DB.setBoardSettings(db, { personWip: 2 });
  DB.updateCard(db, s1.id, { people: [anna.id] });
  let people = DB.getBoard(db).people;
  assert.deepEqual(people.map(p => [p.name, p.load, p.overloaded]), [['Anna', 2, false], ['Beat', 1, false]]);
  const s3 = mk('s3', standard, [anna.id]);
  assert.deepEqual(throwsCode(() => DB.moveCard(db, s3.id, bereit.id), 'PERSON_WIP').params, { person: 'Anna', limite: 2 });
  throwsCode(() => DB.updateCard(db, s2.id, { people: [anna.id] }) && DB.moveCard(db, s2.id, bereit.id), 'PERSON_WIP');
  const s4 = mk('s4', standard, [], bereit);
  throwsCode(() => DB.updateCard(db, s4.id, { people: [anna.id] }), 'PERSON_WIP'); // zuteilen einer Karte in Arbeit
  DB.updateCard(db, s4.id, { people: [beat.id] });
  throwsCode(() => DB.createCard(db, bereit.id, { title: 'neu', people: [anna.id] }), 'PERSON_WIP');
  // im Modus «hinweisen» wird nichts abgelehnt, die Person ist als überlastet markiert
  DB.setWipMode(db, 'warn');
  DB.moveCard(db, s3.id, bereit.id);
  people = DB.getBoard(db).people;
  assert.deepEqual(people.map(p => [p.name, p.load, p.overloaded]), [['Anna', 3, true], ['Beat', 2, false]]);
  assert.ok(people.every(p => R.CARD_COLORS.includes(p.color)), 'jede Person hat eine Farbe');
  throwsCode(() => DB.updateSwimlane(db, expedite.id, { wipLimit: 0 }), 'INVALID_WIP');
  throwsCode(() => DB.updateSwimlane(db, expedite.id, { dueWarnDays: 'x' }), 'INVALID_NUMBER');
  throwsCode(() => DB.updateSwimlane(db, expedite.id, { color: 'rot' }), 'INVALID_COLOR');
  db.close();
});

section('Bahnen ausschalten: Regeln und Limiten ruhen, nichts geht verloren', async () => {
  const { db, backlog, bereit, doing, expedite, fix, anna } = classBoard();
  DB.setWipMode(db, 'block');
  const x = DB.createCard(db, backlog.id, { title: 'Server', swimlaneId: expedite.id, people: [anna.id] });
  const x2 = DB.createCard(db, backlog.id, { title: 'Zweite', swimlaneId: expedite.id });
  const f = DB.createCard(db, backlog.id, { title: 'Messe', swimlaneId: fix.id });
  throwsCode(() => DB.moveCard(db, x.id, bereit.id), 'CONTRACT_PEOPLE');
  assert.equal(DB.getBoard(db).swimlanesOn, true);
  assert.equal(DB.setBoardSettings(db, { swimlanesOn: false }).swimlanesOn, false);
  // keine Regel, keine Limite der Bahn; die Karten behalten ihre Bahn
  assert.equal(DB.checkMove(db, x.id, bereit.id).needed, false);
  DB.moveCard(db, x.id, bereit.id);
  DB.moveCard(db, x2.id, bereit.id); // die Limite der Bahn (1) ruht
  DB.moveCard(db, f.id, doing.id);
  // «zählt nicht gegen Spaltenlimiten» ruht auch: Doing (höchstens 1) ist voll
  assert.deepEqual(throwsCode(() => DB.moveCard(db, x.id, doing.id), 'WIP_LIMIT').params, { spalte: 'Doing', limite: 1 });
  let board = DB.getBoard(db);
  assert.deepEqual([board.swimlanesOn, board.swimlanes.length, board.columns[2].counted, board.columns[1].cards.map(c => c.swimlaneId)], [false, 3, 1, [expedite.id, expedite.id]]);
  assert.equal(R.cardColor(board.columns[1].cards[0], Object.assign({}, board, { cardColors: 'swimlane' })), null);
  assert.ok(!globalThis.FollowUpExport.toMarkdown(board).includes('Bahn:'), 'der Export nennt keine Bahn');
  // ein Agent schaltet nicht um und nimmt auch jetzt keine Karte aus einer Bahn mit Regeln
  const agent = BL.create({ getDb: () => db, actor: { agent: true, name: 'Agent' } });
  await rejects(agent.setBoardSettings({ swimlanesOn: true }), 'AGENT_NOT_ALLOWED');
  await rejects(agent.updateCard(x.id, { swimlaneId: null }), 'AGENT_NOT_ALLOWED');
  // bleibt über das Speichern; wieder eingeschaltet gelten Regeln und Limiten wie zuvor
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.equal(DB.getBoard(again).swimlanesOn, false);
  DB.setBoardSettings(again, { swimlanesOn: true });
  board = DB.getBoard(again);
  assert.deepEqual([board.swimlanesOn, board.swimlanes[0].count, board.swimlanes[0].wipState, board.swimlanes[0].contract.rules.length], [true, 2, 'over', 1]);
  DB.moveCard(again, x.id, backlog.id);
  throwsCode(() => DB.moveCard(again, x.id, bereit.id), 'SWIMLANE_WIP'); // die Limite kommt vor dem Vertrag
  DB.moveCard(again, x2.id, backlog.id);
  throwsCode(() => DB.moveCard(again, x.id, bereit.id), 'CONTRACT_PEOPLE');
  assert.deepEqual(DB.listHistory(again).map(h => h.action).filter(a => a.startsWith('swimlanes.')), ['swimlanes.on', 'swimlanes.off']);
  again.close(); db.close();
});

section('Schema 4 (v0.5.0) wird beim Öffnen angehoben', () => {
  const old = new SQL.Database();
  old.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE columns (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES columns(id), name TEXT NOT NULL, position INTEGER NOT NULL, wip_limit INTEGER, is_done INTEGER NOT NULL DEFAULT 0, contract TEXT, created_at TEXT NOT NULL);
    CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, column_id INTEGER NOT NULL REFERENCES columns(id), position INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', due_date TEXT, swimlane_id INTEGER REFERENCES swimlanes(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX cards_column ON cards(column_id, position);
    CREATE TABLE swimlanes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE card_people (card_id INTEGER NOT NULL REFERENCES cards(id), person_id INTEGER NOT NULL REFERENCES people(id), PRIMARY KEY (card_id, person_id));
    CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, card_id INTEGER, card_title TEXT, data TEXT);
    CREATE INDEX history_card ON history(card_id, id);
    INSERT INTO meta VALUES ('app', 'followup'), ('schema', '4'), ('board_id', 'b4'), ('board_name', 'Alt'), ('wip_mode', 'block'), ('created_at', 'x');
    INSERT INTO columns (name, position, wip_limit, contract, created_at) VALUES ('Offen', 0, NULL, NULL, 'x'), ('Fertig', 1, 1, '{"rules":["description"],"confirm":["Abgenommen"]}', 'x');
    INSERT INTO swimlanes (name, position, created_at) VALUES ('Alpha', 0, 'x');
    INSERT INTO people (name, position, created_at) VALUES ('Anna', 0, 'x');
    INSERT INTO cards (column_id, position, title, description, due_date, swimlane_id, created_at, updated_at) VALUES (1, 0, 'a', 'Text', '2026-12-24', 1, '2026-11-01T08:00:00.000Z', '2026-11-20T08:00:00.000Z');
    INSERT INTO card_people VALUES (1, 1);
    PRAGMA user_version = 4;`);
  const db = DB.open(SQL, old.export());
  old.close();
  const board = DB.getBoard(db);
  assert.deepEqual([board.schema, board.accent, board.cardColors, board.personWip, board.agingDays], [DB.SCHEMA, 'blue', 'manual', null, null]);
  assert.deepEqual(board.swimlanes.map(s => [s.name, s.color, s.wipLimit, s.ignoresWip, s.dueWarnDays, s.contract]), [['Alpha', null, null, false, null, null]]);
  const [a] = board.columns[0].cards;
  assert.deepEqual([a.title, a.priority, a.blocked, a.color, a.enteredAt, a.dueDate, a.swimlaneId, a.people], ['a', 'normal', null, null, '2026-11-20T08:00:00.000Z', '2026-12-24', 1, [1]]);
  assert.equal(board.columns[0].color, null);
  assert.deepEqual(board.columns[1].contract, { rules: ['description'], confirm: ['Abgenommen'] }, 'der Vertrag von v0.5.0 gilt weiter');
  // und alles Neue lässt sich schreiben
  DB.updateCard(db, a.id, { priority: 'high', blocked: 'x', color: 'blau' });
  DB.updateSwimlane(db, 1, { color: 'teal', wipLimit: 2 });
  DB.setSwimlaneContract(db, 1, { rules: ['due_set'] });
  DB.moveCard(db, a.id, 2, null, { confirmed: true });
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again).columns[1].cards.map(c => [c.priority, c.blocked, c.color]), [['high', 'x', 'blau']]);
  again.close(); db.close();
});

section('Erweiterung «Theme-Wechsler»: braucht «Themes», steht so im Verzeichnis', () => {
  let def = null;
  globalThis.FollowUpPlugins = { API: 1, register: d => { def = d; } };
  try {
    delete require.cache[path.join(ROOT, 'plugins/theme-wechsler.js')];
    require(path.join(ROOT, 'plugins/theme-wechsler.js'));
  } finally { delete globalThis.FollowUpPlugins; }
  assert.deepEqual([def.id, def.api, def.requires, typeof def.activate, typeof def.deactivate], ['theme-rotation', 1, ['themes'], 'function', 'function']);
  assert.ok(def.names.en && def.descriptions.en, 'englischer Name und Text');
  // der Build schreibt die Abhängigkeit ins Verzeichnis: der Dialog kennt sie, ohne die Datei zu laden
  const built = path.join(ROOT, 'dist/FollowUp/plugins/plugins.js');
  if (fs.existsSync(built)) {
    const catalog = JSON.parse('[' + fs.readFileSync(built, 'utf8').split('FollowUpPlugins.catalog([')[1].split(']);')[0] + ']');
    assert.deepEqual(catalog.map(x => [x.file, x.id, x.requires || []]), [['theme-wechsler.js', 'theme-rotation', ['themes']], ['themes.js', 'themes', []]]);
  }
  // Verhalten (Uhr, Balken, Knöpfe): im Browser, test/app.cjs «Theme-Wechsler: Knöpfe über der Statusleiste»
});

section('Farben: jede Kartenfarbe bleibt lesbar, in beiden Fassungen', () => {
  for (const scheme of ['light', 'dark']) {
    const base = C.BASE[scheme];
    for (const color of R.CARD_COLORS) {
      const fill = C.cardFill(color, scheme);
      assert.ok(C.contrast(base.text, fill) >= 4.5, `${scheme}/${color}: Schrift auf der Karte ${C.contrast(base.text, fill).toFixed(2)}`);
      const faint = C.mix(base.text, fill, C.CARD_MUTED_MIX);
      assert.ok(C.contrast(faint, fill) >= 4.5, `${scheme}/${color}: blasse Angaben auf der Karte ${C.contrast(faint, fill).toFixed(2)}`);
    }
    for (const id of R.ACCENTS) {
      const v = globalThis.NoNotesPalette[scheme](id);
      assert.ok(C.contrast(base.text, v.tint) >= 4.5, `${scheme}/${id}: Schrift auf dem Titel einer Bahn`);
      assert.ok(C.contrast(v.ink, base.panel) >= 3, `${scheme}/${id}: Name einer farbigen Spalte`);
    }
  }
  const css = C.baseCss(globalThis.NoNotesPalette);
  assert.ok(css.includes(':root[data-theme="dark"] [data-card-color="rot"] { --card-fill: #421f1f; }'), css.slice(0, 300));
  assert.equal(C.accentCss('blue', globalThis.NoNotesPalette), '', 'die Vorgabe braucht kein Stylesheet');
  assert.ok(C.accentCss('teal', globalThis.NoNotesPalette).includes('--accent: #0f766e;'));
});

section('Erweiterung «Themes»: 53 geprüfte Themes; unlesbare und fremde Inhalte werden abgelehnt', () => {
  let def = null;
  const themes = [];
  globalThis.FollowUpPlugins = { API: 1, register: d => { def = d; } };
  try {
    delete require.cache[path.join(ROOT, 'plugins/themes.js')];
    require(path.join(ROOT, 'plugins/themes.js'));
  } finally { delete globalThis.FollowUpPlugins; }
  assert.deepEqual([def.id, def.api, typeof def.activate], ['themes', 1, 'function']);
  def.activate({ themes: { add: list => { themes.push(...list); return []; } } });
  assert.equal(themes.length, 53, `${themes.length} Themes`);
  assert.deepEqual(['computer', 'cyberpunk', 'sonnensystem', 'unterwasser', 'meeresgrund', 'outrun'].map(id => (themes.find(x => x.id === id) || {}).scheme), ['dark', 'dark', 'dark', 'dark', 'dark', 'dark']);
  // ein Hintergrund bettet Bilder ein und verweist auch darin auf nichts (kein url(#…) im SVG: die Prüfung liesse es nicht zu)
  assert.ok(themes.find(x => x.id === 'marmor').background.includes('use'), 'Marmor: die Adern laufen über die Kanten weiter');
  assert.ok(themes.find(x => x.id === 'mondschein').background.includes('feGaussianBlur'), 'Mondschein: weichgezeichnet im Bild selbst');
  assert.equal(new Set(themes.map(x => x.id)).size, themes.length, 'jede Kennung einmal');
  assert.ok(themes.filter(x => x.scheme === 'light').length >= 8 && themes.filter(x => x.scheme === 'dark').length >= 8, 'helle und dunkle');
  for (const theme of themes) {
    assert.equal(C.validateTheme(theme), null, `Theme ${theme.id}`);
    assert.ok(theme.background, `Theme ${theme.id} hat einen Hintergrund für das Board`);
    assert.ok(theme.names && theme.names.en, `Theme ${theme.id} hat einen englischen Namen`);
    const c = C.themeColors(theme);
    for (const color of R.CARD_COLORS) assert.ok(C.contrast(c.text, C.cardFill(color, theme.scheme)) >= 4.5, `Theme ${theme.id}: Schrift auf Karte ${color}`);
    assert.ok(C.contrast(c['accent-contrast'], c.accent) >= 4.5, `Theme ${theme.id}: Schrift auf der Hauptfarbe`);
    const css = C.themeCss(theme);
    assert.ok(css.startsWith(`:root[data-theme="${theme.scheme}"] {`) && css.includes('.board { background: '), `Theme ${theme.id}: Stylesheet`);
    assert.doesNotMatch(css, /https?:|@import|<|expression/i, `Theme ${theme.id}: nichts aus dem Netz`);
  }
  // Absturz (D104): nur Retro-Desktop hat einen blauen Bildschirm; seine Farben sind Tokens in board.css und gut lesbar
  assert.deepEqual(themes.filter(x => x.crash).map(x => [x.id, x.crash.min, x.crash.max]), [['retro-desktop', 150, 86400]]);
  const crashCss = fs.readFileSync(path.join(ROOT, 'packages/ui/board.css'), 'utf8');
  const token = name => (crashCss.match(new RegExp(`--crash-${name}:\\s*(#[0-9a-f]{6})`, 'i')) || [])[1];
  assert.ok(C.contrast(token('text'), token('bg')) >= 4.5 && C.contrast(token('title-text'), token('title-bg')) >= 4.5, 'Absturz: Schrift auf dem blauen Bildschirm lesbar');
  // Bewegung (D101): nur die Themes aus der Durchsicht; jede baut sich, lädt nichts aus dem Netz, und ihre Zeichnung läuft
  const moving = themes.filter(x => x.motion).map(x => [x.id, x.motion.kind]);
  assert.deepEqual(moving.sort(), [['cyberpunk', 'pan'], ['galaxie', 'pan'], ['graphit', 'ripple'], ['hacker', 'elements'], ['kosmos', 'elements'], ['kupfer', 'ripple'], ['meeresgrund', 'elements'], ['mitternacht', 'pan'], ['nordlicht', 'elements'], ['outrun', 'depth'], ['sonnensystem', 'elements'], ['synthwave', 'elements'], ['terminal', 'pan'], ['tiefsee', 'elements'], ['unterwasser', 'pan'], ['wabe', 'ripple']]);
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : () => ({}), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 132; } };
  try {
    for (const theme of themes.filter(x => x.motion)) {
      assert.equal(typeof theme.motion.build, 'function', `Theme ${theme.id}: build`);
      // jeder Wert hat seinen Regler und jeder Regler seinen Wert; der Standard liegt im Bereich des Reglers (D103)
      assert.deepEqual(theme.motion.controls.map(c => c.key).sort(), Object.keys(theme.motion.params).sort(), `Theme ${theme.id}: Regler`);
      for (const c of theme.motion.controls) {
        assert.ok(c.label && c.labels && c.labels.en, `Theme ${theme.id}: ${c.key} mit englischem Text`);
        const v = theme.motion.params[c.key];
        if (c.type === 'range') assert.ok(v >= c.min && v <= c.max, `Theme ${theme.id}: ${c.key} = ${v} im Bereich`);
        else assert.ok(c.options.some(o => o[0] === v && o[2] && o[2].en), `Theme ${theme.id}: ${c.key} = ${v} ist eine Möglichkeit`);
      }
      for (const params of [theme.motion.params, Object.assign({}, theme.motion.params, { shape: 'linear', mode: 'fix', road: 'off', origin: 'custom', ox: 10, oy: 90 })]) {
        const built = theme.motion.build(params);
        assert.ok(built.layers.length >= 1, `Theme ${theme.id}: mindestens eine Ebene`);
        assert.doesNotMatch(JSON.stringify(built), /https?:|@import|<script|javascript:/i, `Theme ${theme.id}: Bewegung lädt nichts aus dem Netz`);
        for (const layer of built.layers) if (layer.draw) for (const t of [0, 3.3, 31, 95]) layer.draw(ctx, 900, 600, t);
      }
    }
  } finally { delete globalThis.Image; }
  assert.deepEqual(themes.find(x => x.id === 'terminal').motion.params, { speed: 10, angle: 45, mode: 'turn', turn: 30 }, 'Terminal: die Werte aus der Durchsicht');
  const ok = { id: 'probe', name: 'Probe', scheme: 'light', colors: { bg: '#ffffff', panel: '#ffffff', text: '#111111' } };
  assert.equal(C.validateTheme(ok), null);
  const bad = patch => C.validateTheme(Object.assign({}, ok, patch));
  assert.match(bad({ colors: { bg: '#ffffff', panel: '#ffffff', text: '#999999' } }), /not readable/);
  assert.match(bad({ scheme: 'dark' }), /not readable/, 'dunkle Schrift auf den dunklen Karten');
  assert.match(bad({ colors: { bg: '#fff', panel: '#fff', text: 'black' } }), /hex colour/);
  assert.match(bad({ colors: { bg: '#fff', panel: '#fff', text: '#111', glow: '#fff' } }), /unknown colour/);
  assert.match(bad({ background: 'url(https://example.org/bild.png)' }), /never an address/);
  assert.match(bad({ background: 'red; } body { display: none' }), /not allowed/);
  // im eingebetteten SVG darf ein Verweis auf ein eigenes Element stehen (Filter, Verlauf), eine Adresse nie
  assert.equal(bad({ background: 'url("data:image/svg+xml,%3Csvg%3E%3Ccircle%20filter%3D\'url(%23soft)\'%2F%3E%3C%2Fsvg%3E")' }), null);
  assert.match(bad({ background: 'url("data:image/svg+xml,%3Csvg%3E%3Cimage%20href%3D\'x\'%20filter%3D\'url(https%3A%2F%2Fexample.org%2Ff.svg%23a)\'%2F%3E%3C%2Fsvg%3E")' }), /never an address/);
  assert.match(bad({ background: 'url(//example.org/a.png)' }), /never an address/);
  assert.match(bad({ id: 'X' }), /id is missing or invalid/);
  assert.match(bad({ scheme: 'bunt' }), /scheme/);
});

section('Agent: Regeln und Limiten der Bahnen gelten hart', async () => {
  const { db, backlog, bereit, doing, expedite, fix, standard, anna, beat } = classBoard();
  const human = BL.create({ getDb: () => db });
  const agent = BL.create({ getDb: () => db, actor: { agent: true, name: AG.actorName('Tina Muster') } });
  const x = await human.createCard(backlog.id, { title: 'Server', swimlaneId: expedite.id, people: [anna.id] });
  const f = await human.createCard(backlog.id, { title: 'Messe', swimlaneId: fix.id });

  // die Regel der Bahn gilt; erfüllt der Agent sie, darf er schieben
  assert.deepEqual((await rejects(agent.moveCard(x.id, bereit.id), 'CONTRACT_PEOPLE')).params, { spalte: 'Expedite', n: 2, prioritaet: undefined });
  await rejects(agent.moveCard(f.id, bereit.id), 'CONTRACT_DUE');
  // Umwege: die Karte aus der Bahn nehmen, direkt im Ziel anlegen, Regeln oder Limiten ändern, die Bahn löschen
  for (const [what, call] of [
    ['aus der Bahn nehmen (verschieben)', () => agent.moveCard(x.id, bereit.id, null, { swimlaneId: null })],
    ['in eine andere Bahn (verschieben)', () => agent.moveCard(x.id, bereit.id, null, { swimlaneId: standard.id })],
    ['aus der Bahn nehmen (bearbeiten)', () => agent.updateCard(x.id, { swimlaneId: null })],
    ['in eine andere Bahn (bearbeiten)', () => agent.updateCard(f.id, { swimlaneId: standard.id })],
    ['Regeln der Bahn ändern', () => agent.setSwimlaneContract(expedite.id, null)],
    ['Limite der Bahn ändern', () => agent.updateSwimlane(expedite.id, { wipLimit: null })],
    ['Bahn von Spaltenlimiten ausnehmen', () => agent.updateSwimlane(standard.id, { ignoresWip: true })],
    ['Warnfrist ändern', () => agent.updateSwimlane(fix.id, { dueWarnDays: 30 })],
    ['Bahn löschen', () => agent.deleteSwimlane(expedite.id)],
    ['Einstellungen des Boards ändern', () => agent.setBoardSettings({ personWip: null })],
  ]) {
    const e = await rejects(call(), 'AGENT_NOT_ALLOWED');
    assert.ok(e.params.aktion, what);
  }
  // ein Agent legt keine Karte dort an, wo ein Vertrag gilt, auch der einer Bahn: links davon schon
  assert.deepEqual((await rejects(agent.createCard(bereit.id, { title: 'direkt', swimlaneId: fix.id, dueDate: '2099-01-01' }), 'CONTRACT_AGENT_CREATE')).params, { spalte: 'Bereit' });
  await rejects(agent.createCard(doing.id, { title: 'direkt', swimlaneId: expedite.id, people: [anna.id, beat.id] }), 'CONTRACT_AGENT_CREATE');
  await agent.deleteCard((await agent.createCard(backlog.id, { title: 'links', swimlaneId: fix.id })).id);
  await agent.deleteCard((await agent.createCard(bereit.id, { title: 'ohne Regeln', swimlaneId: standard.id })).id);
  const lanes = (await human.getBoard()).swimlanes;
  assert.deepEqual(lanes.map(s => [s.name, s.wipLimit, s.ignoresWip, !!s.contract]), [['Expedite', 1, true, true], ['Fixer Termin', null, false, true], ['Standard', null, false, false]], 'nichts hat sich geändert');
  // Name und Farbe einer Bahn sind keine Regel
  await agent.updateSwimlane(standard.id, { name: 'Standard', color: 'green' });
  // Punkte zum Bestätigen in der Bahn: für den Agenten zu
  await human.setSwimlaneContract(fix.id, { rules: [{ rule: 'due_set', from: bereit.id }], confirm: ['Termin bestätigt'], confirmFrom: bereit.id });
  await agent.updateCard(f.id, { dueDate: '2099-01-01' });
  assert.deepEqual((await rejects(agent.moveCard(f.id, bereit.id, null, { confirmed: true }), 'CONTRACT_AGENT')).params, { spalte: 'Fixer Termin', punkte: 'Termin bestätigt' });
  await human.moveCard(f.id, bereit.id, null, { confirmed: true });

  // der Katalog erklärt die Ablehnung so, dass der Agent weiss, was fehlt
  const catalog = AG.create(agent, {});
  const moved = await catalog.call('move_card', { card_id: x.id, lane_id: bereit.id });
  assert.equal(moved.isError, true);
  assert.equal(moved.content[0].text, 'Error (CONTRACT_PEOPLE): The card cannot be moved into "Bereit" in the swimlane "Expedite": the transition contract is not met. Not met: at least 2 people must be assigned to the card (rule of the swimlane "Expedite"). Fix the card (update_card, append_to_card, check_item) and try again.');
  assert.deepEqual(moved.structuredContent.error.unmet_rules, [{ rule: 'min_people', n: 2, meaning: 'at least 2 people must be assigned to the card (rule of the swimlane "Expedite")' }]);
  assert.equal(moved.structuredContent.error.can_agent_resolve, true);
  const out = await catalog.call('update_card', { card_id: x.id, swimlane_id: null });
  assert.match(out.content[0].text, /^Error \(AGENT_NOT_ALLOWED\): Not allowed for an agent: move a card out of a swimlane that has rules\./);
  // er richtet es: zweite Person, Priorität, blockiert; dann geht es
  const fixed = await catalog.call('update_card', { card_id: x.id, people: [anna.id, beat.id], priority: 'critical', blocked: true, blocked_reason: 'waiting for the vendor' });
  assert.equal(fixed.isError, undefined, fixed.content[0].text);
  assert.deepEqual([fixed.structuredContent.priority, fixed.structuredContent.blocked, fixed.structuredContent.blocked_reason], ['critical', true, 'waiting for the vendor']);
  assert.match(fixed.content[0].text, /priority critical — BLOCKED: waiting for the vendor/);
  assert.equal((await catalog.call('move_card', { card_id: x.id, lane_id: bereit.id })).isError, undefined);
  assert.equal((await catalog.call('update_card', { card_id: x.id, blocked: false, color: 'rot' })).structuredContent.blocked, false);
  assert.equal((await catalog.call('update_card', { card_id: x.id, priority: 'urgent' })).isError, true, 'unbekannte Priorität: das Schema lehnt ab');

  // Limiten: Bahn und Person, mit Erklärung
  await human.setWipMode('block');
  const x2 = await human.createCard(backlog.id, { title: 'Zweite', swimlaneId: expedite.id, people: [anna.id, beat.id] });
  const full = await catalog.call('move_card', { card_id: x2.id, lane_id: bereit.id });
  assert.match(full.content[0].text, /^Error \(SWIMLANE_WIP\): The swimlane "Expedite" is full: at most 1 of its cards may be in progress/);
  assert.deepEqual([full.structuredContent.error.swimlane, full.structuredContent.error.wip_limit], ['Expedite', 1]);
  await human.setBoardSettings({ personWip: 1 });
  const s = await human.createCard(backlog.id, { title: 'Normal', swimlaneId: standard.id, people: [anna.id] });
  const busy = await catalog.call('move_card', { card_id: s.id, lane_id: doing.id });
  assert.match(busy.content[0].text, /^Error \(PERSON_WIP\): Anna already has 1 cards in progress, which is the limit per person/);

  // Übersicht und Suche nennen Regeln, Limiten, Priorität und «blockiert»
  const o = (await catalog.call('get_overview', {})).structuredContent;
  assert.deepEqual([o.limit_per_person, o.swimlanes_enabled], [1, true]);
  assert.deepEqual(o.swimlanes[0], { id: expedite.id, name: 'Expedite', cards_in_progress: 1, wip_limit: 1, wip_state: 'full', exempt_from_lane_limits: true,
    rules: { checked_rules: [{ rule: 'min_people', n: 2, from_lane_id: bereit.id, meaning: 'at least 2 people must be assigned to the card' }], items_a_person_confirms: [] } });
  assert.match((await catalog.call('get_overview', {})).content[0].text, /\[swimlane \d+\] Expedite — 1 of at most 1 cards in progress — its cards do not count against lane limits — rules: at least 2 people must be assigned to the card \(from lane \d+ onward\)/);
  await catalog.call('update_card', { card_id: s.id, blocked: true });
  assert.deepEqual((await catalog.call('list_cards', { blocked: true })).structuredContent.items.map(i => i.title), ['Normal']);
  assert.deepEqual((await catalog.call('list_cards', { priority: 'critical' })).structuredContent.items.map(i => i.title), ['Server']);
  const names = catalog.list().map(tool => tool.name);
  for (const n of ['set_swimlane_contract', 'update_swimlane', 'set_board_settings', 'delete_swimlane']) assert.ok(!names.includes(n), `kein Werkzeug ${n}`);
  db.close();
});

// ---------- v0.7.0: Tags ----------

section('Tags: anlegen, zuteilen, filtern, löschen', async () => {
  const { db, offen, arbeit } = sample();
  const bug = DB.createTag(db, { name: '  Bug ', color: 'rot' });
  const kunde = DB.createTag(db, { name: 'Kunde' });
  assert.deepEqual([bug, kunde], [{ id: bug.id, name: 'Bug', color: 'rot', position: 0, count: 0 }, { id: kunde.id, name: 'Kunde', color: null, position: 1, count: 0 }]);
  throwsCode(() => DB.createTag(db, { name: ' ' }), 'NAME_REQUIRED');
  assert.deepEqual(throwsCode(() => DB.createTag(db, { name: 'bug' }), 'TAG_EXISTS').params, { tag: 'bug' });
  throwsCode(() => DB.createTag(db, { name: 'x', color: 'teal' }), 'INVALID_COLOR');
  throwsCode(() => DB.updateTag(db, kunde.id, { name: 'BUG' }), 'TAG_EXISTS');
  throwsCode(() => DB.updateTag(db, 99, { name: 'x' }), 'TAG_NOT_FOUND');
  assert.equal(DB.updateTag(db, bug.id, { name: 'bug' }).name, 'bug', 'der eigene Name in anderer Schreibweise geht');
  DB.updateTag(db, bug.id, { name: 'Bug' });

  // Karten: Tags setzen ersetzt die Liste; die Reihenfolge ist die des Boards
  const [a, b] = DB.getBoard(db).columns[0].cards;
  assert.deepEqual(a.tags, []);
  assert.deepEqual(DB.updateCard(db, a.id, { tags: [kunde.id, bug.id, kunde.id] }).tags, [bug.id, kunde.id]);
  throwsCode(() => DB.updateCard(db, b.id, { tags: [99] }), 'TAG_NOT_FOUND');
  const e = DB.createCard(db, arbeit.id, { title: 'e', tags: [kunde.id] });
  assert.deepEqual(e.tags, [kunde.id]);
  DB.updateCard(db, a.id, { title: 'a neu' });
  assert.deepEqual(DB.getBoard(db).columns[0].cards[0].tags, [bug.id, kunde.id], 'ohne Angabe bleiben die Tags');
  assert.deepEqual(DB.getBoard(db).tags.map(x => [x.name, x.count]), [['Bug', 1], ['Kunde', 2]]);
  DB.updateCard(db, a.id, { tags: [bug.id] });

  // ordnen
  DB.moveTag(db, kunde.id, 0);
  assert.deepEqual(DB.getBoard(db).tags.map(x => [x.name, x.position]), [['Kunde', 0], ['Bug', 1]]);
  DB.moveTag(db, kunde.id, 5);
  assert.deepEqual(DB.getBoard(db).tags.map(x => x.name), ['Bug', 'Kunde']);

  // Filter und Suche; Farbe der Karte nach Tag
  const board = DB.getBoard(db);
  const tagNames = Object.fromEntries(board.tags.map(x => [x.id, x.name]));
  const all = board.columns.flatMap(c => c.cards);
  const hits = filter => all.filter(c => R.matchCard(c, filter, { today: '2026-12-02', names: {}, tagNames })).map(c => c.title);
  assert.deepEqual([hits({ tag: bug.id }), hits({ tag: kunde.id }), hits({ tag: 'none' }), hits({ q: 'kunde' }), hits({ q: 'bug neu' })], [['a neu'], ['e'], ['b', 'c', 'd'], ['e'], ['a neu']]);
  assert.deepEqual(R.cleanFilter({ tag: '3' }).tag, 3);
  assert.equal(R.filterActive(R.cleanFilter({ tag: 'none' })), true);
  DB.updateCard(db, e.id, { tags: [kunde.id, bug.id] });
  const colored = Object.assign(DB.getBoard(db), { cardColors: 'tag' });
  assert.deepEqual(colored.columns.flatMap(c => c.cards).map(c => R.cardColor(c, colored)), ['rot', null, null, 'rot', null], 'der erste farbige Tag gibt die Farbe');
  DB.setBoardSettings(db, { cardColors: 'tag' });

  // Export und Verlauf
  const X = globalThis.FollowUpExport;
  assert.ok(X.toMarkdown(DB.getBoard(db)).includes('_Tags: Bug, Kunde_'), X.toMarkdown(DB.getBoard(db)));
  assert.ok(X.toCsv(DB.getBoard(db)).includes('e;In Arbeit;;;Normal;;;;Bug, Kunde;'));
  const history = DB.listHistory(db);
  assert.deepEqual(history.filter(h => h.action === 'card.tags').map(h => [h.cardTitle, h.data]).reverse(), [
    ['a', { added: ['Kunde', 'Bug'], removed: [] }], ['a neu', { added: [], removed: ['Kunde'] }], ['e', { added: ['Bug'], removed: [] }]]);
  for (const x of ['tag.create', 'tag.rename']) assert.ok(history.some(h => h.action === x), x);

  // löschen: die Karten bleiben, ohne den Tag; eine Karte löschen räumt ihre Zuteilung
  assert.deepEqual(DB.deleteTag(db, bug.id), { deleted: bug.id, cards: 2 });
  assert.deepEqual(DB.getBoard(db).columns.flatMap(c => c.cards).map(c => c.tags), [[], [], [], [kunde.id], []]);
  assert.deepEqual(DB.getBoard(db).tags.map(x => [x.name, x.position, x.count]), [['Kunde', 0, 1]]);
  DB.deleteCard(db, e.id);
  assert.equal(DB.getBoard(db).tags[0].count, 0);
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again).tags.map(x => x.name), ['Kunde']);
  again.close();

  // Agent: sieht Tags, legt einen an, setzt und filtert sie
  const agent = BL.create({ getDb: () => db, actor: { agent: true, name: 'Agent' } });
  const catalog = AG.create(agent, {});
  const made = await catalog.call('create_tag', { name: 'Idee', color: 'gelb' });
  assert.equal(made.content[0].text, `Added [tag ${made.structuredContent.id}] Idee`);
  assert.match((await catalog.call('create_tag', { name: 'idee' })).content[0].text, /^Error \(TAG_EXISTS\): A tag with this name already exists/);
  const o = await catalog.call('get_overview', {});
  assert.deepEqual(o.structuredContent.tags.map(x => [x.name, x.color, x.cards]), [['Kunde', null, 0], ['Idee', 'gelb', 0]]);
  assert.match(o.content[0].text, /Tags: \[tag \d+\] Kunde, \[tag \d+\] Idee/);
  const card = await catalog.call('create_card', { lane_id: offen.id, title: 'Vorschlag', tags: [made.structuredContent.id] });
  assert.match(card.content[0].text, /#Idee/);
  assert.deepEqual(card.structuredContent.tags, [{ id: made.structuredContent.id, name: 'Idee' }]);
  assert.deepEqual((await catalog.call('update_card', { card_id: card.structuredContent.id, tags: [kunde.id, made.structuredContent.id] })).structuredContent.tags.map(x => x.name), ['Kunde', 'Idee']);
  assert.deepEqual((await catalog.call('list_cards', { tag_id: kunde.id })).structuredContent.items.map(i => i.title), ['Vorschlag']);
  assert.deepEqual((await catalog.call('list_cards', { query: 'idee' })).structuredContent.items.map(i => i.title), ['Vorschlag']);
  assert.match((await catalog.call('update_card', { card_id: card.structuredContent.id, tags: [999] })).content[0].text, /^Error \(TAG_NOT_FOUND\)/);
  db.close();
});

section('Schema 5 (v0.6.0) wird beim Öffnen angehoben', () => {
  const old = new SQL.Database();
  old.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE columns (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES columns(id), name TEXT NOT NULL, position INTEGER NOT NULL, wip_limit INTEGER, is_done INTEGER NOT NULL DEFAULT 0, contract TEXT, color TEXT, created_at TEXT NOT NULL);
    CREATE TABLE swimlanes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL, color TEXT, wip_limit INTEGER, ignores_wip INTEGER NOT NULL DEFAULT 0, due_warn_days INTEGER, contract TEXT, created_at TEXT NOT NULL);
    CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, column_id INTEGER NOT NULL REFERENCES columns(id), position INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', due_date TEXT, swimlane_id INTEGER REFERENCES swimlanes(id), priority TEXT NOT NULL DEFAULT 'normal', blocked TEXT, color TEXT, entered_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX cards_column ON cards(column_id, position);
    CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE card_people (card_id INTEGER NOT NULL REFERENCES cards(id), person_id INTEGER NOT NULL REFERENCES people(id), PRIMARY KEY (card_id, person_id));
    CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, card_id INTEGER, card_title TEXT, data TEXT);
    CREATE INDEX history_card ON history(card_id, id);
    INSERT INTO meta VALUES ('app', 'followup'), ('schema', '5'), ('board_id', 'b5'), ('board_name', 'Alt'), ('wip_mode', 'warn'), ('accent', 'teal'), ('created_at', 'x');
    INSERT INTO columns (name, position, color, created_at) VALUES ('Offen', 0, 'violet', 'x');
    INSERT INTO swimlanes (name, position, color, wip_limit, contract, created_at) VALUES ('Expedite', 0, 'red', 1, '{"rules":[{"rule":"min_people","n":2}],"confirm":[]}', 'x');
    INSERT INTO cards (column_id, position, title, swimlane_id, priority, blocked, color, entered_at, created_at, updated_at) VALUES (1, 0, 'a', 1, 'high', 'wartet', 'blau', 'x', 'x', 'x');
    PRAGMA user_version = 5;`);
  const db = DB.open(SQL, old.export());
  old.close();
  const board = DB.getBoard(db);
  assert.deepEqual([board.schema, board.accent, board.tags, board.columns[0].color, board.swimlanes[0].wipLimit, board.swimlanes[0].contract.rules], [DB.SCHEMA, 'teal', [], 'violet', 1, [{ rule: 'min_people', n: 2 }]]);
  assert.deepEqual(board.columns[0].cards.map(c => [c.title, c.priority, c.blocked, c.color, c.tags]), [['a', 'high', 'wartet', 'blau', []]]);
  const tag = DB.createTag(db, { name: 'Neu', color: 'gruen' });
  DB.updateCard(db, 1, { tags: [tag.id] });
  const again = DB.open(SQL, DB.exportBytes(db));
  assert.deepEqual(DB.getBoard(again).columns[0].cards[0].tags, [tag.id]);
  again.close(); db.close();
});

// ---------- v0.10.0: Ideensammlung, Kommentare, Arbeit, Schätzung, Teilen ----------

section('Regeln: Zeitangaben und Befehle wie GitLab', () => {
  assert.equal(R.parseDuration('30m'), 30);
  assert.equal(R.parseDuration('1h 30m'), 90);
  assert.equal(R.parseDuration('1d'), 8 * 60, 'ein Tag hat 8 Stunden');
  assert.equal(R.parseDuration('1w'), 5 * 8 * 60, 'eine Woche hat 5 Tage');
  assert.equal(R.parseDuration('1mo'), 4 * 5 * 8 * 60, 'ein Monat hat 4 Wochen');
  assert.equal(R.parseDuration('1W 2D 3H 4M'), 2400 + 960 + 180 + 4, 'Gross und klein');
  assert.equal(R.parseDuration(''), null);
  assert.equal(R.parseDuration(90), 90);
  assert.equal(R.parseDuration('-1h 30m', { negative: true }), -90, 'das Minus gilt für die ganze Angabe');
  for (const bad of ['1x', '1.5h', 'h', '-1h', '1h abc', 0, -5]) throwsCode(() => R.parseDuration(bad), 'INVALID_DURATION');
  assert.deepEqual([0, 30, 90, 480, 750, 2400, 2490, -15].map(R.formatDuration), ['0m', '30m', '1h 30m', '1d', '1d 4h 30m', '1w', '1w 1h 30m', '-15m']);

  const p = R.parseCommands('Testlauf durchgeführt\n/protocol 1h 30m 2026-12-01 Review mit Kundin\n  /spend -15m\n/spend_time 2h\n/estimate 1d 4h\n/estimate_time 2d\n/remove_estimate\n/remove_time_spent\nnoch Text\n/ignoriert bleibt Text', '2026-12-02');
  assert.equal(p.body, 'Testlauf durchgeführt\nnoch Text\n/ignoriert bleibt Text');
  assert.deepEqual(p.commands.map(c => [c.kind, c.minutes, c.spentOn, c.note]), [
    ['spend', 90, '2026-12-01', 'Review mit Kundin'], ['spend', -15, null, ''], ['spend', 120, null, ''],
    ['estimate', 720, undefined, undefined], ['estimate', 960, undefined, undefined], ['remove_estimate', undefined, undefined, undefined], ['remove_spent', undefined, undefined, undefined]]);
  assert.deepEqual(throwsCode(() => R.parseCommands('/protocol', '2026-12-02'), 'INVALID_COMMAND').params, { zeile: '/protocol' });
  throwsCode(() => R.parseCommands('/estimate 1d heute', '2026-12-02'), 'INVALID_COMMAND');
  throwsCode(() => R.parseCommands('/remove_estimate 1h', '2026-12-02'), 'INVALID_COMMAND');
  throwsCode(() => R.parseCommands('/protocol 1h 2026-02-30', '2026-12-02'), 'INVALID_DATE');
  assert.deepEqual(throwsCode(() => R.parseCommands('/protocol 1h 2026-12-03', '2026-12-02'), 'TIME_FUTURE').params, { datum: '2026-12-03' });

  // Struktur: genau eine Ideensammlung; ältere Strukturen: die erste Spalte
  const s3 = R.cleanStructure({ format: 3, columns: [{ name: 'A' }, { name: 'B' }] });
  assert.deepEqual(s3.columns.map(c => !!c.isBacklog), [true, false]);
  const s4 = R.cleanStructure({ columns: [{ name: 'Ideen' }, { name: 'Backlog', isBacklog: true }, { name: 'C', isBacklog: true }] });
  assert.deepEqual([s4.format, s4.columns.map(c => !!c.isBacklog)], [4, [false, true, false]]);
});

/** Ein Board mit Ideensammlung: Ideen, Backlog (Ideensammlung), Doing (höchstens 3), Erledigt. */
function flowBoard() {
  const db = DB.create(SQL, { name: 'Fluss' });
  const [ideen, backlog, doing, erledigt] = [{ name: 'Ideen' }, { name: 'Backlog' }, { name: 'Doing', wipLimit: 3 }, { name: 'Erledigt', isDone: true }].map(c => DB.createColumn(db, c));
  DB.setBacklogColumn(db, backlog.id);
  return { db, ideen, backlog, doing, erledigt };
}

section('Ideensammlung: Begonnen und Abgeschlossen je Karte', () => {
  let now = '2026-12-01T08:00:00.000Z';
  DB.configure({ now: () => now });
  try {
    // ein leeres Board: die erste Spalte ist die Ideensammlung, bis eine andere gewählt wird
    const empty = DB.create(SQL, { name: 'Leer' });
    const first = DB.createColumn(empty, { name: 'Zu tun' });
    DB.createColumn(empty, { name: 'Fertig', isDone: true });
    assert.equal(DB.getBoard(empty).backlogColumn, first.id);
    assert.deepEqual(DB.getBoard(empty).columns.map(c => c.isBacklog), [true, false]);
    empty.close();

    const { db, ideen, backlog, doing, erledigt } = flowBoard();
    assert.equal(DB.getBoard(db).backlogColumn, backlog.id);
    const a = DB.createCard(db, ideen.id, { title: 'a' });
    assert.deepEqual([a.startedAt, a.finishedAt], [null, null]);
    now = '2026-12-01T09:00:00.000Z';
    DB.moveCard(db, a.id, backlog.id);
    assert.equal(DB.getBoard(db).columns[1].cards[0].startedAt, null, 'in der Ideensammlung ist sie nicht begonnen');
    now = '2026-12-02T10:00:00.000Z';
    DB.moveCard(db, a.id, doing.id);
    const started = () => DB.getBoard(db).columns.flatMap(c => c.cards).find(c => c.id === a.id);
    assert.equal(started().startedAt, '2026-12-02T10:00:00.000Z');
    now = '2026-12-03T10:00:00.000Z';
    DB.moveCard(db, a.id, backlog.id); // zurück: der Beginn bleibt
    DB.moveCard(db, a.id, doing.id);
    assert.equal(started().startedAt, '2026-12-02T10:00:00.000Z');
    now = '2026-12-04T10:00:00.000Z';
    DB.moveCard(db, a.id, erledigt.id);
    assert.equal(started().finishedAt, '2026-12-04T10:00:00.000Z');
    DB.moveCard(db, a.id, doing.id); // wieder hinaus: nicht mehr abgeschlossen
    assert.equal(started().finishedAt, null);
    // direkt in Arbeit angelegt: gleich begonnen; in Erledigt: begonnen und abgeschlossen
    const b = DB.createCard(db, doing.id, { title: 'b' });
    const c = DB.createCard(db, erledigt.id, { title: 'c' });
    assert.deepEqual([b.startedAt, b.finishedAt, c.startedAt, c.finishedAt], [now, null, now, now]);
    // «in Arbeit» richtet sich nach der Ideensammlung: die Limite je Person zählt Ideen und Backlog nicht
    DB.setBoardSettings(db, { agingDays: 1 });
    assert.equal(DB.getBoard(db).columns[0].cards.length, 0);
    // die Ideensammlung ist keine Erledigt-Spalte, nur ein Mensch wählt sie
    throwsCode(() => DB.setBacklogColumn(db, erledigt.id), 'BACKLOG_DONE');
    assert.ok(DB.listHistory(db).some(h => h.action === 'board.backlog'));
    // eine gelöschte Ideensammlung: die erste übrige Spalte
    const leer = DB.createColumn(db, { name: 'Leer' });
    DB.setBacklogColumn(db, leer.id);
    DB.deleteColumn(db, leer.id);
    assert.equal(DB.getBoard(db).backlogColumn, ideen.id);
    // die Struktur trägt die Ideensammlung mit
    DB.setBacklogColumn(db, backlog.id);
    const structure = DB.getStructure(db);
    assert.deepEqual(structure.columns.map(x => !!x.isBacklog), [false, true, false, false]);
    const ziel = DB.create(SQL, { name: 'Ziel' });
    DB.applyStructure(ziel, structure, {});
    assert.equal(DB.getBoard(ziel).columns.find(x => x.isBacklog).name, 'Backlog');
    ziel.close();
    // Verlauf: card.move trägt die Kennungen der Spalten
    assert.ok(DB.listHistory(db).filter(h => h.action === 'card.move').every(h => Number.isInteger(h.data.fromId) && Number.isInteger(h.data.toId)));
    db.close();
  } finally { DB.configure({ now: () => new Date().toISOString() }); }
});

/** Eine Datei mit Schema 6 (v0.7.0 bis v0.9.1): Spalten nach Wahl, je eine Karte, dazu der Verlauf der Karten. */
function schema6File(columns) {
  const old = new SQL.Database();
  old.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE columns (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES columns(id), name TEXT NOT NULL, position INTEGER NOT NULL, wip_limit INTEGER, is_done INTEGER NOT NULL DEFAULT 0, contract TEXT, color TEXT, created_at TEXT NOT NULL);
    CREATE TABLE swimlanes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL, color TEXT, wip_limit INTEGER, ignores_wip INTEGER NOT NULL DEFAULT 0, due_warn_days INTEGER, contract TEXT, created_at TEXT NOT NULL);
    CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, column_id INTEGER NOT NULL REFERENCES columns(id), position INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', due_date TEXT, swimlane_id INTEGER REFERENCES swimlanes(id), priority TEXT NOT NULL DEFAULT 'normal', blocked TEXT, color TEXT, entered_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX cards_column ON cards(column_id, position);
    CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE card_people (card_id INTEGER NOT NULL REFERENCES cards(id), person_id INTEGER NOT NULL REFERENCES people(id), PRIMARY KEY (card_id, person_id));
    CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, card_id INTEGER, card_title TEXT, data TEXT);
    CREATE INDEX history_card ON history(card_id, id);
    CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT, position INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE card_tags (card_id INTEGER NOT NULL REFERENCES cards(id), tag_id INTEGER NOT NULL REFERENCES tags(id), PRIMARY KEY (card_id, tag_id));
    INSERT INTO meta VALUES ('app', 'followup'), ('schema', '6'), ('board_id', 'b6'), ('board_name', 'Alt'), ('wip_mode', 'warn'), ('created_at', 'x');
    PRAGMA user_version = 6;`);
  columns.forEach((c, i) => {
    old.run('INSERT INTO columns (name, position, is_done, created_at) VALUES (?, ?, ?, ?)', [c.name, i, c.done ? 1 : 0, 'x']);
    old.run("INSERT INTO cards (column_id, position, title, entered_at, created_at, updated_at) VALUES (?, 0, ?, '2026-11-20T08:00:00.000Z', '2026-11-01T08:00:00.000Z', '2026-11-20T08:00:00.000Z')", [i + 1, 'Karte ' + c.name]);
  });
  // die Karte in der dritten Spalte kam am 10.11. aus der ersten Spalte
  old.run("INSERT INTO history (at, action, card_id, card_title, data) VALUES ('2026-11-01T08:00:00.000Z', 'card.create', 3, 'x', ?), ('2026-11-10T08:00:00.000Z', 'card.move', 3, 'x', ?)",
    [JSON.stringify({ column: columns[0].name }), JSON.stringify({ from: columns[0].name, to: columns[1].name })]);
  const bytes = old.export();
  old.close();
  return bytes;
}

section('Schema 6 (v0.9.1) wird beim Öffnen angehoben: Ideensammlung', () => {
  // eine Spalte heisst «Backlog»: sie ist die Ideensammlung, Beginn und Abschluss kommen aus dem Verlauf
  let db = DB.open(SQL, schema6File([{ name: 'Backlog' }, { name: 'Doing' }, { name: 'Review' }, { name: 'Erledigt', done: true }]));
  let board = DB.getBoard(db);
  assert.deepEqual([board.schema, board.backlogColumn, board.timeTracking, board.estimates], [8, 1, false, false]);
  const cards = board.columns.map(c => c.cards[0]);
  assert.deepEqual(cards.map(c => [c.startedAt, c.finishedAt, c.estimate, c.spent, c.comments]), [
    [null, null, null, 0, 0],
    ['2026-11-20T08:00:00.000Z', null, null, 0, 0], // ohne Verlauf: der Eintritt in die Spalte
    ['2026-11-10T08:00:00.000Z', null, null, 0, 0], // aus dem Verlauf: die Verschiebung aus der Ideensammlung
    ['2026-11-20T08:00:00.000Z', '2026-11-20T08:00:00.000Z', null, 0, 0]]);
  // Kommentare und Arbeit gehen gleich
  DB.setBoardSettings(db, { timeTracking: true });
  DB.addComment(db, cards[1].id, 'geht\n/protocol 1h');
  let again = DB.open(SQL, DB.exportBytes(db));
  assert.equal(DB.getBoard(again).columns[1].cards[0].spent, 60);
  again.close(); db.close();

  // keine Spalte heisst «Backlog»: offen, bis jemand wählt; dann kommen die Angaben aus dem Verlauf
  db = DB.open(SQL, schema6File([{ name: 'Ideen' }, { name: 'Doing' }, { name: 'Review' }, { name: 'Erledigt', done: true }]));
  board = DB.getBoard(db);
  assert.deepEqual([board.backlogColumn, board.columns.map(c => c.isBacklog)], [null, [false, false, false, false]]);
  assert.deepEqual(board.columns.map(c => c.cards[0].startedAt), [null, null, null, '2026-11-20T08:00:00.000Z'].map((x, i) => (i === 3 ? null : x)));
  assert.equal(board.columns[3].cards[0].finishedAt, '2026-11-20T08:00:00.000Z', 'abgeschlossen hängt nicht von der Ideensammlung ab');
  DB.setBacklogColumn(db, 1);
  board = DB.getBoard(db);
  assert.deepEqual(board.columns.map(c => c.cards[0].startedAt), [null, '2026-11-20T08:00:00.000Z', '2026-11-10T08:00:00.000Z', '2026-11-20T08:00:00.000Z']);
  db.close();
});

section('Kommentare und Arbeit: erst nach der Ideensammlung, wie GitLab', () => {
  let now = '2026-12-02T08:00:00.000Z';
  DB.configure({ now: () => now, author: () => 'Anna' });
  try {
    const { db, backlog, doing } = flowBoard();
    const a = DB.createCard(db, backlog.id, { title: 'a' });
    assert.deepEqual(throwsCode(() => DB.addComment(db, a.id, 'zu früh'), 'COMMENT_BACKLOG').params, { karte: 'a' });
    DB.moveCard(db, a.id, doing.id);
    // ohne Zeiterfassung und Schätzungen: nur Text
    const first = DB.addComment(db, a.id, '  Erster Gedanke  ');
    assert.deepEqual([first.comment.body, first.comment.author, first.comment.time, first.spent, first.estimate], ['Erster Gedanke', 'Anna', [], 0, null]);
    throwsCode(() => DB.addComment(db, a.id, 'Test\n/protocol 1h'), 'TIME_TRACKING_OFF');
    throwsCode(() => DB.addComment(db, a.id, '/estimate 1d'), 'ESTIMATES_OFF');
    throwsCode(() => DB.updateCard(db, a.id, { estimate: '1d' }), 'ESTIMATES_OFF');
    throwsCode(() => DB.addComment(db, a.id, '   '), 'COMMENT_EMPTY');
    assert.equal(DB.listComments(db, a.id).length, 1, 'eine Ablehnung schreibt nichts');

    DB.setBoardSettings(db, { timeTracking: true, estimates: true });
    const r = DB.addComment(db, a.id, 'Testlauf durchgeführt\n/protocol 1h 30m Unit-Tests\n/protocol 45m 2026-12-01 Review\n/estimate 1d');
    assert.deepEqual([r.comment.body, r.comment.time.map(x => [x.minutes, x.spentOn, x.note]), r.spent, r.estimate],
      ['Testlauf durchgeführt', [[90, '2026-12-02', 'Unit-Tests'], [45, '2026-12-01', 'Review']], 135, 480]);
    // die Schaltfläche «Arbeit protokollieren»: Zeit und Datum neben dem Text
    const w = DB.addComment(db, a.id, 'Review mit Beat', { spent: '30m', spentOn: '2026-11-30' });
    assert.deepEqual([w.comment.body, w.comment.time.map(x => [x.minutes, x.spentOn]), w.spent], ['Review mit Beat', [[30, '2026-11-30']], 165]);
    throwsCode(() => DB.addComment(db, a.id, 'morgen', { spent: '1h', spentOn: '2026-12-03' }), 'TIME_FUTURE');
    throwsCode(() => DB.addComment(db, a.id, 'x', { spent: '1x' }), 'INVALID_DURATION');
    // abziehen, nicht unter null
    assert.equal(DB.addComment(db, a.id, '/protocol -15m korrigiert').spent, 150);
    assert.deepEqual(throwsCode(() => DB.addComment(db, a.id, '/spend -10h'), 'TIME_NEGATIVE').params, { erfasst: '2h 30m' });
    // nur die Schätzung: kein Kommentar
    const e = DB.addComment(db, a.id, '/estimate 2d');
    assert.deepEqual([e.comment, e.estimate], [null, 960]);
    let card = DB.getBoard(db).columns[2].cards[0];
    assert.deepEqual([card.spent, card.estimate, card.comments], [150, 960, 3], 'gezählt werden Kommentare mit Text');
    // Schätzung im Feld der Karte
    assert.equal(DB.updateCard(db, a.id, { estimate: '1d 4h' }).estimate, 720);
    assert.equal(DB.updateCard(db, a.id, { estimate: null }).estimate, null);
    throwsCode(() => DB.updateCard(db, a.id, { estimate: 'bald' }), 'INVALID_DURATION');
    // /remove_time_spent zieht alles ab
    assert.equal(DB.addComment(db, a.id, 'neu anfangen\n/remove_time_spent').spent, 0);
    // einen Kommentar löschen nimmt seine Arbeit mit
    DB.addComment(db, a.id, '/protocol 2h');
    const list = DB.listComments(db, a.id);
    assert.equal(list.length, 6);
    assert.deepEqual(DB.deleteComment(db, list[5].id), { deleted: list[5].id, spent: 0 });
    throwsCode(() => DB.deleteComment(db, 999), 'COMMENT_NOT_FOUND');
    const actions = DB.listHistory(db, { cardId: a.id }).map(h => h.action);
    for (const x of ['card.comment', 'card.time', 'card.estimate', 'card.comment.delete']) assert.ok(actions.includes(x), x);
    // eine gelöschte Karte nimmt Kommentare und Arbeit mit
    DB.deleteCard(db, a.id);
    const again = DB.open(SQL, DB.exportBytes(db));
    assert.equal(DB.getBoard(again).columns.flatMap(c => c.cards).length, 0);
    again.close();
    db.close();
  } finally { DB.configure({ now: () => new Date().toISOString(), author: () => '' }); }
});

section('Eine Karte teilen: Schätzung verteilt, Arbeit und Kommentare bleiben', async () => {
  const { db, backlog, doing } = flowBoard();
  DB.setBoardSettings(db, { timeTracking: true, estimates: true });
  const anna = DB.createPerson(db, { name: 'Anna' });
  const tag = DB.createTag(db, { name: 'Bug' });
  DB.createCard(db, doing.id, { title: 'davor' });
  const a = DB.createCard(db, doing.id, { title: 'Gross', description: 'Text\n- [ ] eins', dueDate: '2026-12-24', priority: 'high', people: [anna.id], tags: [tag.id] });
  DB.createCard(db, doing.id, { title: 'danach' });
  DB.updateCard(db, a.id, { estimate: '1d 1m' }); // 481 Minuten
  DB.addComment(db, a.id, 'Angefangen\n/protocol 1h');
  throwsCode(() => DB.splitCard(db, a.id, ['nur eine']), 'SPLIT_COUNT');
  throwsCode(() => DB.splitCard(db, a.id, ['a', ' ']), 'TITLE_REQUIRED');
  throwsCode(() => DB.splitCard(db, a.id, Array.from({ length: 21 }, (_, i) => 'x' + i)), 'SPLIT_COUNT');
  // die Limite von Doing (3) gilt im Modus «durchsetzen»: drei Karten liegen schon dort
  DB.setWipMode(db, 'block');
  throwsCode(() => DB.splitCard(db, a.id, ['Teil 1', 'Teil 2']), 'WIP_LIMIT');
  assert.equal(DB.getBoard(db).columns[2].cards.length, 3, 'nichts geteilt');
  DB.setWipMode(db, 'warn');
  const r = DB.splitCard(db, a.id, ['Teil 1', 'Teil 2', 'Teil 3']);
  assert.deepEqual(r.cards.map(c => [c.title, c.estimate, c.spent, c.description, c.dueDate, c.priority, c.people, c.tags, !!c.startedAt]), [
    ['Teil 1', 161, 60, 'Text\n- [ ] eins', '2026-12-24', 'high', [anna.id], [tag.id], true],
    ['Teil 2', 160, 0, 'Text\n- [ ] eins', '2026-12-24', 'high', [anna.id], [tag.id], true],
    ['Teil 3', 160, 0, 'Text\n- [ ] eins', '2026-12-24', 'high', [anna.id], [tag.id], true]]);
  assert.equal(r.cards[0].id, a.id, 'die erste ist die Karte selbst');
  assert.deepEqual(titles(db, 'Doing'), ['davor', 'Teil 1', 'Teil 2', 'Teil 3', 'danach'], 'direkt hinter der Karte');
  assert.equal(DB.listComments(db, a.id).length, 1);
  assert.equal(DB.listComments(db, r.cards[1].id).length, 0);
  // ohne Schätzung bleibt sie leer
  const b = DB.createCard(db, backlog.id, { title: 'ohne' });
  assert.deepEqual(DB.splitCard(db, b.id, ['x', 'y']).cards.map(c => c.estimate), [null, null]);
  const h = DB.listHistory(db).find(x => x.action === 'card.split');
  assert.deepEqual(h.data, { from: 'ohne', parts: ['x', 'y'], estimate: null });

  // ein Agent: kommentiert und erfasst Arbeit wie ein Mensch; teilt nicht, wo ein Vertrag gilt; löscht keine Kommentare
  const human = BL.create({ getDb: () => db });
  const agent = BL.create({ getDb: () => db, actor: { agent: true, name: AG.actorName('Tina') } });
  await agent.addComment(a.id, 'vom Agenten\n/protocol 30m Tests gelaufen');
  const list = await human.listComments(a.id);
  assert.deepEqual([list[1].author, list[1].time[0].minutes], ['Tina (Agent)', 30]);
  await rejects(agent.deleteComment(list[0].id), 'AGENT_NOT_ALLOWED');
  await rejects(agent.setBacklogColumn(doing.id), 'AGENT_NOT_ALLOWED');
  await rejects(agent.setBoardSettings({ timeTracking: false }), 'AGENT_NOT_ALLOWED');
  await human.setContract(doing.id, { rules: ['description'] });
  await rejects(agent.splitCard(a.id, ['p', 'q']), 'CONTRACT_AGENT_CREATE');
  await human.splitCard(a.id, ['p', 'q']); // ein Mensch darf
  // Werkzeuge
  const catalog = AG.create(agent, {});
  const out = await catalog.call('add_comment', { card_id: r.cards[1].id, text: 'Hälfte erledigt\n/protocol 1h 30m 2026-12-01 Implementierung' });
  assert.equal(out.isError, undefined, out.content[0].text);
  assert.match(out.content[0].text, /^Commented \[card \d+\] — logged 1h 30m — time 1h 30m of 2h 40m$/);
  const card = await catalog.call('get_card', { card_id: r.cards[1].id });
  assert.deepEqual(card.structuredContent.comment_list.map(c => [c.text, c.time.map(x => [x.spent, x.on, x.note])]), [['Hälfte erledigt', [['1h 30m', '2026-12-01', 'Implementierung']]]]);
  assert.match(card.content[0].text, /time 1h 30m of 2h 40m/);
  assert.equal(card.structuredContent.started_at != null, true);
  const early = await catalog.call('add_comment', { card_id: b.id, text: 'zu früh' });
  assert.match(early.content[0].text, /^Error \(COMMENT_BACKLOG\): The card is still in the backlog/);
  const o = (await catalog.call('get_overview', {})).structuredContent;
  assert.deepEqual([o.backlog_lane_id, o.logs_work, o.estimates], [backlog.id, true, true]);
  const split = await catalog.call('split_card', { card_id: r.cards[2].id, titles: ['Teil 3a', 'Teil 3b'] });
  assert.equal(split.isError, true, 'in Doing gilt jetzt ein Vertrag');
  db.close();
});

// ---------- Schlüssel der Karten ----------

section('Schlüssel der Karten: Kürzel und Nummer, ändern, Links über die Nummer', () => {
  assert.deepEqual(['Follow Up', 'Projekt Alpha Beta Gamma Delta', 'Marketing', 'Über 2 Ämter', '', '!!'].map(R.prefixFromName), ['FU', 'PABG', 'MAR', 'UA', 'K', 'K']);
  assert.equal(R.cleanPrefix(' fu2 '), 'FU2');
  for (const bad of ['', '2FU', 'F-U', 'ABCDEFG', 'Ä']) throwsCode(() => R.cleanPrefix(bad), 'INVALID_PREFIX');
  assert.deepEqual(['FU-12', 'fu-12', '#12', '12', ' XY-7 ', 'FU-', 'FU-12a', 'ABCDEFG-1'].map(R.cardNumber), [12, 12, 12, 12, 7, null, null, null]);

  const db = DB.create(SQL, { name: 'Follow Up' });
  const col = DB.createColumn(db, { name: 'Offen' });
  const a = DB.createCard(db, col.id, { title: 'a' });
  const b = DB.createCard(db, col.id, { title: 'b' });
  assert.deepEqual([a.key, b.key, DB.getBoard(db).cardPrefix], [`FU-${a.id}`, `FU-${b.id}`, 'FU']);
  // gelöscht: die Nummer kommt nicht wieder
  DB.deleteCard(db, b.id);
  const c = DB.createCard(db, col.id, { title: 'c' });
  assert.ok(c.id > b.id, 'eine Nummer wird nie zweimal vergeben');
  // umbenennen ändert das Kürzel nicht; setzen schon, mit Verlauf
  DB.setBoardName(db, 'Ganz anders');
  assert.equal(DB.getBoard(db).cardPrefix, 'FU');
  DB.setBoardSettings(db, { cardPrefix: 'ops' });
  assert.equal(DB.getBoard(db).columns[0].cards[0].key, `OPS-${a.id}`);
  assert.deepEqual(DB.listHistory(db).filter(h => h.action === 'board.prefix').map(h => h.data), [{ from: 'FU', to: 'OPS' }]);
  throwsCode(() => DB.setBoardSettings(db, { cardPrefix: '1x' }), 'INVALID_PREFIX');
  // eine ältere Datei ohne Kürzel leitet es aus dem Namen ab
  db.run("DELETE FROM meta WHERE key = 'card_prefix'");
  assert.equal(DB.getBoard(db).cardPrefix, 'GA');
  db.close();
});

// ---------- CSV-Import ----------

section('CSV lesen: Trennzeichen, Anführungszeichen, Überschriften, Werte', () => {
  const X = globalThis.FollowUpExport;
  const { db } = sample('CSV');
  const board = DB.getBoard(db);
  assert.deepEqual(X.parseCsv('﻿a;b\r\n"x;1";"Zeile\nzwei ""zitiert"""\r\n\r\n;\n').map(r => [r.line, r.fields]),
    [[1, ['a', 'b']], [2, ['x;1', 'Zeile\nzwei "zitiert"']]], 'leere Zeilen fallen weg, Zeilen zählen ab der Datei');
  assert.deepEqual(X.parseCsv('a,b\n1,2').map(r => r.fields), [['a', 'b'], ['1', '2']], 'Komma aus der ersten Zeile erkannt');
  assert.deepEqual(X.parseCsv('a\tb\n1\t2').map(r => r.fields), [['a', 'b'], ['1', '2']], 'Tab');

  const r = X.fromCsv('Titel;Spalte;Priorität;Termin;Personen;Tags;Blockiert;Schätzung;Farbe\n' +
    'Eins;Offen;hoch;31.12.2026;Anna, Beat;Bug;ja;1h 30m;rot\nZwei;;;;;;Wartet auf Kunde;90;\n;Offen;;;;;;;\nDrei;;sehr hoch;;;;;;\nVier;;;2026-02-30;;;;;\nFünf;;;;;;;2x;', board);
  assert.deepEqual(r.ignored, ['Farbe']);
  assert.deepEqual(r.rows.map(x => [x.line, x.title, x.column, x.priority, x.dueDate, x.people, x.tags, x.blocked, x.estimate]), [
    [2, 'Eins', 'Offen', 'high', '2026-12-31', ['Anna', 'Beat'], ['Bug'], '', 90],
    [3, 'Zwei', undefined, 'normal', null, [], [], 'Wartet auf Kunde', 90]]);
  assert.deepEqual(r.errors.map(e => [e.line, e.code]), [[4, 'TITLE_REQUIRED'], [5, 'INVALID_PRIORITY'], [6, 'INVALID_DATE'], [7, 'INVALID_DURATION']]);
  assert.deepEqual(X.fromCsv('', board).errors.map(e => e.code), ['CSV_EMPTY']);
  assert.deepEqual(X.fromCsv('Spalte;Termin\nOffen;', board).errors.map(e => e.code), ['CSV_NO_TITLE']);

  // die ID gilt nur mit der Kennung dieses Boards und für eine Karte, die es gibt
  const a = board.columns[0].cards[0];
  const ids = X.fromCsv(`Karte;ID\nx;${X.cardKey(board, a.id)}\ny;${X.cardKey({ id: 'ffffffff-0000' }, a.id)}\nz;${X.cardKey(board, 999)}\n;${X.cardKey(board, a.id)}`, board);
  assert.deepEqual(ids.rows.map(x => [x.title, x.id]), [['x', a.id], ['y', null], ['z', null], [undefined, a.id]], 'ohne Titel bleibt der Titel einer bestehenden Karte');
  db.close();
});

section('CSV-Import: neue und geänderte Karten, fehlende Spalten, Personen, Tags; Rundreise', () => {
  const X = globalThis.FollowUpExport;
  const { db, offen, arbeit } = sample('Import');
  DB.updateColumn(db, arbeit.id, { wipLimit: 3 });
  DB.setBoardSettings(db, { estimates: true });
  const board = DB.getBoard(db);
  const a = board.columns[0].cards.find(c => c.title === 'a');
  // eine Rundreise ohne Änderung ändert nichts
  const before = DB.exportBytes(db);
  const same = DB.importCards(db, X.fromCsv(X.toCsv(board), board).rows);
  assert.deepEqual([same.created, same.updated, same.unchanged, same.errors.length], [0, 0, 4, 0]);
  assert.equal(DB.listHistory(db).filter(h => h.action === 'board.import').length, 0);

  const csv = 'Karte;Spalte;Personen;Tags;Schätzung (Minuten);Priorität;ID\n' +
    `a geändert;In Arbeit;Anna Keller;Bug;120;Kritisch;${X.cardKey(board, a.id)}\n` +
    'neu 1;Review;Anna Keller, Beat Meier;Bug, Kunde;;;\n' +
    'neu 2;;;;;;\n';
  const parsed = X.fromCsv(csv, board);
  // die Vorschau ändert nichts
  const preview = DB.previewImport(db, parsed.rows);
  assert.deepEqual([preview.created, preview.updated, preview.columns, preview.people, preview.tags], [2, 1, ['Review'], ['Anna Keller', 'Beat Meier'], ['Bug', 'Kunde']]);
  assert.deepEqual(DB.exportBytes(db), before, 'die Vorschau lässt die Datei, wie sie war');

  const done = DB.importCards(db, parsed.rows);
  assert.deepEqual([done.created, done.updated, done.errors.length], [2, 1, 0]);
  assert.deepEqual(names(db), ['Offen', 'In Arbeit', 'Review', 'Fertig'], 'die neue Spalte kommt vor die Erledigt-Spalte');
  const after = DB.getBoard(db);
  const moved = after.columns[1].cards.find(c => c.id === a.id);
  assert.deepEqual([moved.title, moved.estimate, moved.priority, moved.people.map(id => after.people.find(p => p.id === id).name)], ['a geändert', 120, 'critical', ['Anna Keller']]);
  assert.deepEqual(titles(db, 'Review'), ['neu 1']);
  assert.deepEqual(titles(db, 'Offen'), ['b', 'neu 2'], 'ohne Spalte in die Ideensammlung');
  assert.equal(DB.listHistory(db).filter(h => h.action === 'board.import').length, 1);
  void offen;
  db.close();
});

section('CSV-Import: Regeln gelten je Zeile, der Rest wird übernommen; Agenten dürfen nicht', async () => {
  const X = globalThis.FollowUpExport;
  const { db, human, agent, bereit } = await agentBoard();
  await human.setWipMode('block');
  const board = await human.getBoard();
  const a = board.columns[0].cards[0];
  // Bereit hat Platz für 2 und verlangt eine Beschreibung: a ohne Beschreibung darf nicht hin; die dritte neue Karte passt nicht mehr
  const csv = 'Karte;Spalte;Personen;ID\n' + `a;Bereit;Neue Person;${X.cardKey(board, a.id)}\n` + 'n1;Bereit;;\nn2;Bereit;;\nn3;Bereit;;\n';
  const r = await human.importCards(X.fromCsv(csv, board).rows);
  assert.deepEqual([r.created, r.updated, r.errors.map(e => [e.line, e.code])], [2, 0, [[2, 'CONTRACT_DESCRIPTION'], [5, 'WIP_LIMIT']]]);
  assert.deepEqual(r.people, [], 'die Person der abgelehnten Zeile ist mit ihr zurückgenommen');
  assert.deepEqual((await human.getBoard()).people, []);
  assert.deepEqual((await human.getBoard()).columns.find(c => c.id === bereit.id).cards.map(c => c.title), ['n1', 'n2']);
  await rejects(agent.importCards([{ line: 2, title: 'x' }]), 'AGENT_NOT_ALLOWED');
  await rejects(agent.previewImport([{ line: 2, title: 'x' }]), 'AGENT_NOT_ALLOWED');
  db.close();
});

section('CSV-Import: Beispiel-CSV, Bahnen und Schätzungen nur, wenn eingeschaltet', () => {
  const X = globalThis.FollowUpExport;
  const { db } = sample('Beispiel');
  const board = DB.getBoard(db);
  const parsed = X.fromCsv(X.sampleCsv(board), board);
  assert.deepEqual([parsed.errors, parsed.ignored], [[], []]);
  const r = DB.importCards(db, parsed.rows);
  assert.deepEqual([r.created, r.errors.length, r.columns], [3, 0, []], 'das Beispiel nimmt die Spalten des Boards');
  const b = DB.getBoard(db);
  const first = b.columns[0].cards.find(c => c.title === 'Anforderungen sammeln');
  assert.deepEqual([first.priority, first.dueDate, first.estimate, first.checklist.total], ['high', '2027-01-15', null, 2], 'ohne Schätzungen im Board bleibt die Schätzung weg');
  assert.equal(b.columns[1].cards.find(c => c.title === 'Angebot prüfen').blocked, 'Wartet auf Rückmeldung');
  DB.setBoardSettings(db, { swimlanesOn: false });
  const lane = DB.importCards(db, [{ line: 2, title: 'mit Bahn', swimlane: 'Express' }]);
  assert.deepEqual([lane.created, lane.swimlanes], [1, []], 'ausgeschaltete Bahnen werden nicht angelegt');
  db.close();
});

// ---------- Quelltext: Schichten und Sprachpaket ----------

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const jsIn = dir => fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith('.js')).map(f => `${dir}/${f}`);

section('Schichten', () => {
  for (const f of jsIn('packages/core')) {
    // plugins.js (Kopie des Kerns) lädt die Skripte der Erweiterungen und braucht dafür das Dokument
    assert.doesNotMatch(read(f), f.endsWith('/plugins.js') ? /\b(indexedDB|FollowUpDB|FollowUpStorage|initSqlJs)\b/ : /\b(indexedDB|document\.|FollowUpDB|FollowUpStorage|initSqlJs)\b/, `${f}: core kennt weder Daten noch Speicher noch Dokument`);
  }
  for (const f of [...jsIn('packages/ui'), 'packages/embed/embed.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /\b(indexedDB|showOpenFilePicker|showSaveFilePicker|FollowUpDB|FollowUpStorage|initSqlJs)\b/, `${f}: die Oberfläche kennt nur Backend und Hülle`);
    assert.doesNotMatch(src, /\b(SELECT|INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b/, `${f}: kein SQL in der Oberfläche`);
    assert.doesNotMatch(src, /\.innerHTML\s*=/, `${f}: kein innerHTML`);
    // Markup aus Text nur an einer Stelle: die Ausgabe von NoNotesMarkdown für den Druck
    const html = [...src.matchAll(/insertAdjacentHTML\([^\n]*/g)].map(m => m[0]);
    assert.ok(html.every(line => f.endsWith('/print.js') && line.includes('NoNotesMarkdown.render(')), `${f}: Markup nur aus NoNotesMarkdown`);
  }
  assert.doesNotMatch(read('packages/data/db.js'), /\b(indexedDB|document\.|localStorage)\b/, 'db.js spricht nur SQL');
  // Der Werkzeugkatalog kennt nur das Backend: keine Datenbank, kein Dokument, kein Speicher
  for (const f of jsIn('packages/agent')) {
    assert.doesNotMatch(read(f), /\b(indexedDB|document\.|localStorage|FollowUpDB|FollowUpStorage|initSqlJs)\b/, `${f}: der Katalog kennt nur das Backend`);
    assert.doesNotMatch(read(f), /confirmed\s*:|confirmed\s*=/, `${f}: der Katalog bestätigt nie einen Vertrag`);
  }
  // Jede Browser-Datei ist eine IIFE mit genau einer globalen Variable FollowUp…
  for (const f of [...jsIn('packages/core'), ...jsIn('packages/data'), ...jsIn('packages/store-local'), ...jsIn('packages/ui'), ...jsIn('packages/agent'), 'packages/embed/embed.js', 'editions/local/edition.js']) {
    const globals = [...read(f).matchAll(/\bglobal\.(FollowUp\w+)\s*=[^=]/g)].map(m => m[1]);
    assert.equal(new Set(globals).size, 1, `${f}: genau eine globale Variable, gefunden: ${globals.join(', ') || 'keine'}`);
  }
  const html = read('packages/ui/index.html');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'index.html hat keine Skripte im Markup');
  assert.doesNotMatch(html, /\son[a-z]+="/, 'index.html hat keine Ereignisse im Markup');
  // Kopien des Kerns: beide Dateien jeder Zeile von tools/SYNC.md gibt es
  for (const m of read('tools/SYNC.md').matchAll(/^\| `([^`]+)` \| `([^`]+)` \|/gm)) {
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), `Kopie fehlt: ${m[1]}`);
    assert.ok(fs.existsSync(path.join(ROOT, 'vendor/nonotes', m[2])), `Original fehlt: vendor/nonotes/${m[2]}`);
  }
});

section('Eingebettet: embed/ ist aktuell, das Stylesheet gilt nur in .fu-embed', () => {
  const { execFileSync } = require('node:child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'tools/embed.cjs'), '--check'], { stdio: 'pipe' }); // wirft, wenn embed/ veraltet ist
  const { scopeSelector, scopeCss } = require(path.join(ROOT, 'tools/embed.cjs'));
  assert.equal(scopeSelector(':root'), ':where(.fu-embed)');
  assert.equal(scopeSelector('html'), ':where(.fu-embed)');
  assert.equal(scopeSelector(':where(:root)'), ':where(.fu-embed)');
  assert.equal(scopeSelector('body:not(.view-list) .layout'), ':where(.fu-embed:not(.view-list)) .layout');
  assert.equal(scopeSelector(':root[data-theme="dark"] [data-color="rot"]'), ':where(.fu-embed[data-theme="dark"]) [data-color="rot"]');
  assert.equal(scopeSelector('.card:hover'), '.fu-embed .card:hover');
  assert.equal(scopeSelector('bodyguard .x'), '.fu-embed bodyguard .x');
  assert.equal(scopeSelector('.swatch', 'dark'), '.fu-embed[data-theme="dark"] .swatch');
  const out = scopeCss('/* a { } */ :root { --a: 1; }\n@media (prefers-color-scheme: dark) { :root { --a: 2; } .x { color: red; } }\n@media print { .y, html { display: none; } }\n@property --a { syntax: "<color>"; inherits: true; initial-value: red; }\n:root.theme-fading { transition: none; }\n.u { background: url("data:image/svg+xml,%3Csvg%3E{}%3C/svg%3E"); }\n@keyframes spin { to { transform: rotate(1turn); } }');
  assert.match(out, /^:where\(\.fu-embed\) \{--a: 1;\}$/m);
  assert.match(out, /^:where\(\.fu-embed\[data-theme="dark"\]\) \{--a: 2;\}$/m);
  assert.match(out, /^\.fu-embed\[data-theme="dark"\] \.x \{color: red;\}$/m);
  assert.match(out, /@media print \{\n\.fu-embed \.y, :where\(\.fu-embed\) \{display: none;\}\n\}/);
  assert.match(out, /\.fu-embed \.u \{background: url\("data:image\/svg\+xml,%3Csvg%3E\{\}%3C\/svg%3E"\);\}/);
  assert.match(out, /@keyframes spin \{ to \{ transform: rotate\(1turn\); \} \}/);
  assert.doesNotMatch(out, /@property|theme-fading|prefers-color-scheme|a \{ \}/);
  // jede Regel des fertigen Blatts beginnt bei .fu-embed (ausser in @keyframes)
  const css = read('embed/followup-embed.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const loose = css.split('\n').filter(l => /\{/.test(l) && !/^(@media|@supports|@page)/.test(l))
    .flatMap(l => l.slice(0, l.indexOf('{')).split(/,(?![^()]*\))/).map(x => x.trim())).filter(x => x && !/^(:where\()?\.fu-embed/.test(x));
  assert.deepEqual(loose, [], 'Selektoren ausserhalb von .fu-embed');
  // nur die Teile, die die Ansicht braucht: keine Datenschicht, kein Speicher, keine Hülle, keine App
  const js = read('embed/followup-embed.js');
  for (const name of ['FollowUpDB', 'FollowUpStorage', 'FollowUpLocalShell', 'FollowUpApp', 'initSqlJs']) assert.doesNotMatch(js, new RegExp(`global\\.${name}\\s*=`), `${name} gehört nicht ins Einbetten`);
  assert.match(js, /global\.FollowUpEmbed = /);
  assert.match(js, /FOLLOWUP_EMBED_VERSION = "v\d+\.\d+\.\d+"/);
  for (const f of ['LICENSE', 'NOTICE', 'nonotes-editor-LICENSE.txt']) assert.ok(fs.existsSync(path.join(ROOT, 'embed', f)), `embed/${f}`);
  assert.deepEqual(JSON.parse(read('package.json')).files, ['embed/'], 'eine Git-Abhängigkeit bekommt nur embed/');
});

/** Alle Textschlüssel im Quelltext: t('…'), tn('…', '…'), N_('…'). */
function sourceKeys() {
  const keys = new Set();
  const files = [...jsIn('packages/core'), ...jsIn('packages/data'), ...jsIn('packages/store-local'), ...jsIn('packages/ui'), 'packages/embed/embed.js', 'editions/local/edition.js'];
  const lit = String.raw`'((?:[^'\\]|\\.)*)'`;
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|N_)\(\s*${lit}`, 'g'))) keys.add(m[1].replace(/\\'/g, "'"));
    for (const m of src.matchAll(new RegExp(String.raw`\btn\(\s*${lit}\s*,\s*${lit}`, 'g'))) keys.add(m[1].replace(/\\'/g, "'"));
  }
  return keys;
}

section('Sprachen: jeder Text im Quelltext ist englisch übersetzt', () => {
  const packs = {};
  globalThis.NoNotesI18n.extend = (code, messages) => { packs[code] = Object.assign(packs[code] || {}, messages); };
  globalThis.NoNotesI18n.register = (code, name, messages) => { packs[code] = Object.assign(packs[code] || {}, messages); };
  for (const f of ['vendor/nonotes/lang/en.js', 'lang/en.js']) {
    delete require.cache[path.join(ROOT, f)];
    require(path.join(ROOT, f));
  }
  const missing = [...sourceKeys()].filter(k => !packs.en[k]);
  assert.deepEqual(missing, [], 'ohne englischen Text in lang/en.js');
  for (const f of jsIn('packages/store-local').concat(jsIn('packages/ui'), jsIn('packages/core')).filter(f => !f.endsWith('/storage.js'))) { // storage.js ist eine Kopie des Kerns
    assert.doesNotMatch(read(f), /ß/, `${f}: Schweizer Schreibweise (ss)`);
  }
});

(async () => {
  SQL = await initSqlJs();
  process.exit(await run('core') ? 1 : 0);
})();
