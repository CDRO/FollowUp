#!/usr/bin/env node
/* FollowUp – Tests ohne Browser: Regeln, Datenschicht (sql.js in Node), Backend-Vertrag, Schichten, Sprachpaket. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ROOT, assert, section, run, throwsCode } = require('./lib.cjs');

// Die Browser-Dateien sind IIFEs auf window; in Node ist das globalThis.
globalThis.window = globalThis;
for (const f of ['vendor/nonotes/packages/core/i18n.js', 'packages/core/rules.js', 'packages/core/templates.js', 'packages/core/backend.js', 'packages/data/db.js']) {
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
  assert.equal(board.schema, 3);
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
  assert.deepEqual(err.params, { version: 99, unterstuetzt: 3 });
  db.close();
});

section('Struktur übernehmen: leeres Board', () => {
  const { db: quelle } = sample('Vorlage');
  const structure = DB.getStructure(quelle);
  assert.deepEqual(structure, { format: 3, name: 'Vorlage', wipMode: 'warn', columns: [
    { name: 'Offen', wipLimit: null, isDone: false, contract: null, subs: [] }, { name: 'In Arbeit', wipLimit: 2, isDone: false, contract: null, subs: [] },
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
  assert.equal(DB.getBoard(db).schema, 3);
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
  assert.deepEqual([board.id, board.name, board.schema, board.wipMode], ['alt-1', 'Altes Board', 3, 'block']);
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
  const all = { rules: R.CONTRACT_RULES, confirm: ['ok?'] };
  const run = description => R.checkContract(all, { description }).auto.map(a => a.ok);
  assert.deepEqual(run(''), [false, false, true]);
  assert.deepEqual(run('  \n'), [false, false, true]);
  assert.deepEqual(run('Text'), [true, false, true]);
  assert.deepEqual(run('- [ ] a\n- [x] b'), [true, true, false]);
  assert.deepEqual(run('- [x] a\n- [x] b'), [true, true, true]);
  assert.deepEqual(R.checkContract(all, { description: '- [x] a' }), { auto: R.CONTRACT_RULES.map(rule => ({ rule, ok: true })), confirm: ['ok?'], ok: true });
  assert.deepEqual(R.checkContract(null, { description: '' }), { auto: [], confirm: [], ok: true });
  // die Struktur trägt Verträge; eine unterteilte Spalte selbst keinen
  const s = R.cleanStructure({ columns: [{ name: 'A', contract: { rules: ['description'] } },
    { name: 'B', contract: { rules: ['checklist'] }, subs: [{ name: 'x' }, { name: 'y', contract: { confirm: ['Fertig?'] } }] }] });
  assert.deepEqual(s.columns.map(c => c.contract), [{ rules: ['description'], confirm: [] }, null]);
  assert.deepEqual(R.structureLeaves(s).map(l => l.contract), [{ rules: ['description'], confirm: [] }, null, { rules: [], confirm: ['Fertig?'] }]);
});

section('Verträge: Karten verschieben', () => {
  const { db, offen, arbeit, fertig } = sample(); // Offen (a, b), In Arbeit (c), Fertig (d)
  const [a, b] = DB.getBoard(db).columns[0].cards;
  assert.equal(DB.setContract(db, arbeit.id, { rules: ['description', 'checklist_done'], confirm: [] }).contract.rules.length, 2);
  DB.setContract(db, fertig.id, { rules: [], confirm: ['Abgenommen', 'Dokumentiert'] });
  assert.deepEqual(DB.getBoard(db).columns.map(c => !!c.contract), [false, true, true]);

  // was der Vertrag verlangt, ohne etwas zu ändern
  assert.deepEqual(DB.checkMove(db, a.id, arbeit.id), { needed: true, column: 'In Arbeit', auto: [{ rule: 'description', ok: false }, { rule: 'checklist_done', ok: true }], confirm: [], ok: false });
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
  assert.deepEqual(DB.checkMove(db, a.id, fertig.id), { needed: true, column: 'Fertig', auto: [], confirm: ['Abgenommen', 'Dokumentiert'], ok: true });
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

section('Backend-Vertrag', () => {
  for (const name of B.METHODS) assert.equal(typeof DB[name], 'function', `db.js fehlt ${name}`);
  for (const name of B.MUTATING) assert.ok(B.METHODS.includes(name), `${name} ist keine Methode`);
  const doc = fs.readFileSync(path.join(ROOT, 'docs/BACKEND.md'), 'utf8');
  for (const name of B.METHODS) assert.ok(doc.includes('`' + name + '('), `docs/BACKEND.md beschreibt ${name} nicht`);
  for (const code of Object.keys(B.ERRORS)) assert.ok(doc.includes('`' + code + '`'), `docs/BACKEND.md nennt ${code} nicht`);
  assert.equal(B.errorText(R.fail('WIP_LIMIT', { spalte: 'X', limite: 2 })), 'Die Spalte «X» ist voll (WIP-Limite 2).');
});

// ---------- Quelltext: Schichten und Sprachpaket ----------

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const jsIn = dir => fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith('.js')).map(f => `${dir}/${f}`);

section('Schichten', () => {
  for (const f of jsIn('packages/core')) {
    assert.doesNotMatch(read(f), /\b(indexedDB|document\.|FollowUpDB|FollowUpStorage|initSqlJs)\b/, `${f}: core kennt weder Daten noch Speicher noch Dokument`);
  }
  for (const f of jsIn('packages/ui')) {
    const src = read(f);
    assert.doesNotMatch(src, /\b(indexedDB|showOpenFilePicker|showSaveFilePicker|FollowUpDB|FollowUpStorage|initSqlJs)\b/, `${f}: die Oberfläche kennt nur Backend und Hülle`);
    assert.doesNotMatch(src, /\b(SELECT|INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b/, `${f}: kein SQL in der Oberfläche`);
    assert.doesNotMatch(src, /\.innerHTML\s*=/, `${f}: kein innerHTML`);
  }
  assert.doesNotMatch(read('packages/data/db.js'), /\b(indexedDB|document\.|localStorage)\b/, 'db.js spricht nur SQL');
  // Jede Browser-Datei ist eine IIFE mit genau einer globalen Variable FollowUp…
  for (const f of [...jsIn('packages/core'), ...jsIn('packages/data'), ...jsIn('packages/store-local'), ...jsIn('packages/ui'), 'editions/local/edition.js']) {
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

/** Alle Textschlüssel im Quelltext: t('…'), tn('…', '…'), N_('…'). */
function sourceKeys() {
  const keys = new Set();
  const files = [...jsIn('packages/core'), ...jsIn('packages/data'), ...jsIn('packages/store-local'), ...jsIn('packages/ui'), 'editions/local/edition.js'];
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
