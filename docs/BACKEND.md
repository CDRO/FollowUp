# Backend

Alles, was die Oberfläche mit Daten tut, läuft über ein **Backend**: ein Objekt mit asynchronen Methoden
(`packages/core/backend.js`, `FollowUpBackend.METHODS`). Die lokale Ausprägung setzt jede Methode in `packages/data/db.js` als
`fn(db, …args)` um; `packages/store-local/backend-local.js` macht daraus das asynchrone Backend und meldet ändernde Aufrufe
(`MUTATING`) an die Hülle, die dann speichert. Der Test «Backend-Vertrag» in `test/core.cjs` prüft, dass diese Datei jede Methode
und jede Fehlerkennung nennt.

Regeln: alle Methoden sind asynchron; Rückgaben sind einfache, JSON-taugliche Daten; ein Fehler ist ein abgelehntes Promise mit
`Error`, einem Feld `code` und, wo die Meldung Platzhalter hat, `params`. `FollowUpBackend.errorText(e)` gibt den Text in der
Sprache der Oberfläche.

## Daten

Eine Datei ist genau ein Board. Schema 4 (`PRAGMA user_version = 4`; ältere Schemas werden beim Öffnen angehoben: 1 von v0.1.0,
2 von v0.2.0, 3 von v0.3.0):

| Tabelle | Spalten |
| --- | --- |
| `meta` | `key`, `value` – `app` (`followup`), `schema`, `board_id`, `board_name`, `wip_mode` (`warn` \| `block`), `created_at`, `structure_from`, `structure_at` |
| `columns` | `id`, `parent_id` (leer = Spalte; sonst Unterstatus dieser Spalte, seit Schema 2), `name`, `position` (0 = links), `wip_limit` (leer = keine), `is_done`, `contract` (JSON `{ rules, confirm }` oder leer, seit Schema 3), `created_at` |
| `cards` | `id`, `column_id`, `position` (0 = oben), `title`, `description` (Markdown; Checkliste als Zeilen `- [ ] Punkt`), `due_date` (`JJJJ-MM-TT` oder leer), `swimlane_id` (leer = ohne Bahn), `created_at`, `updated_at` |
| `people` | `id`, `name`, `position` – die Personen des Boards (seit Schema 4) |
| `card_people` | `card_id`, `person_id` – wem eine Karte zugeteilt ist |
| `swimlanes` | `id`, `name`, `position` (0 = zuoberst) – Bahnen quer über alle Spalten |
| `history` | `id`, `at`, `author`, `action`, `card_id`, `card_title`, `data` (JSON) – der Verlauf, höchstens die letzten 5000 Zeilen |

Stellen (`position`) sind lückenlos ab 0 und werden nach jeder Änderung neu gezählt; Spalten zählen unter sich, die
Unterstatus einer Spalte ebenso (0 = links, 1 = rechts).

**Unterteilte Spalte:** eine Spalte hat keinen oder genau zwei Unterstatus. Ein Unterstatus ist eine Zeile in `columns` mit
`parent_id`; er hat Name und Limite wie eine Spalte. Karten liegen nur in **Bahnen**: gewöhnlichen Spalten und Unterstatus. Eine
unterteilte Spalte trägt selbst keine Karten; ihre Limite gilt für beide Unterstatus zusammen.

## Methoden

### Board

- `getBoard()` → `{ id, name, schema, wipMode, structureFrom, structureAt, people: [{ id, name, position, initials }], swimlanes: [{ id, name, position }], columns: [{ id, parentId, name, position, wipLimit, isDone, count, wipState, contract, cards: [{ id, columnId, position, title, description, checklist: { total, done }, dueDate, swimlaneId, people: [id…], createdAt, updatedAt }], subs: [] }] }`.
  `contract` ist `{ rules, confirm }` oder `null`; `checklist` zählt die Punkte `- [ ] …` der Beschreibung (`FollowUpRules.checklist`).
  `subs` ist leer oder nennt die zwei Unterstatus in derselben Form (mit `parentId`, eigenen `cards`, `isDone` der Spalte); eine
  unterteilte Spalte hat `cards: []`, ihr `count` ist die Summe. `wipState` gegen `count`: `none` (keine Limite), `ok`, `full`
  (genau erreicht), `over`.
- `setBoardName(name)` → der bereinigte Name (leer ist erlaubt: «Unbenanntes Board»).
- `setWipMode(mode)` – `warn` (hinweisen: eine überfüllte Spalte wird rot) oder `block` (durchsetzen: in eine volle Spalte kommt
  keine Karte). Sonst `INVALID_WIP_MODE`.
- `counts()` → `{ columns, cards }` (`columns` ohne Unterstatus).

### Spalten

- `createColumn({ name, wipLimit, isDone })` → die Spalte (wie in `getBoard`, ohne `cards`), ganz rechts. `NAME_REQUIRED`, `INVALID_WIP`.
- `updateColumn(id, { name, wipLimit, isDone })` – nur die genannten Felder; `id` ist eine Spalte oder ein Unterstatus (dort
  bleibt `isDone` ohne Wirkung). Eine Limite unter dem Stand ist erlaubt (die Spalte
  ist dann `over`). `COLUMN_NOT_FOUND`, `NAME_REQUIRED`, `INVALID_WIP`.
- `moveColumn(id, index)` – an die Stelle `index` (0 = ganz links, zu gross = ganz rechts) unter ihresgleichen: ein Unterstatus
  tauscht so den Platz mit dem anderen.
- `deleteColumn(id, moveCardsTo)` → `{ deleted, moved }`. Löscht die Spalte samt Unterstatus. Hat sie Karten, braucht es
  `moveCardsTo` (eine Bahn ausserhalb der Spalte): die Karten kommen ans Ende. Sonst `COLUMN_NOT_EMPTY`; eine unterteilte Spalte
  als Ziel gibt `COLUMN_IS_SPLIT`; ein Unterstatus als `id` gibt `SUB_NOT_DELETABLE`.
- `splitColumn(id, [{ name, wipLimit }, { name, wipLimit }])` → die Spalte mit ihren zwei Unterstatus. Die Karten der Spalte
  kommen in den linken. `ALREADY_SPLIT`, `SUB_NOT_SPLITTABLE`, `NAME_REQUIRED`, `INVALID_WIP`.
- `unsplitColumn(id)` → die Spalte ohne Unterstatus. Die Karten beider liegen wieder in der Spalte, die des linken zuerst.
  `NOT_SPLIT`.
- `setContract(id, { rules, confirm })` → die Spalte. Setzt den **Vertrag zum Übergang** einer Bahn (Spalte oder Unterstatus):
  `rules` sind Regeln, die FollowUp prüft (`description`: die Karte hat eine Beschreibung; `checklist`: sie hat eine Checkliste;
  `checklist_done`: alle Punkte der Checkliste sind erledigt), `confirm` sind bis zu 20 freie Punkte, die die Person beim
  Verschieben bestätigt. `null` oder ein leerer Vertrag nimmt ihn weg. Eine unterteilte Spalte trägt keinen (`COLUMN_IS_SPLIT`);
  beim Unterteilen geht der Vertrag an den linken Unterstatus, beim Aufheben kommt dessen Vertrag zurück.

### Karten

- `createCard(columnId, { title, description, dueDate, swimlaneId, people })` → die Karte, zuunterst; `columnId` ist eine Bahn (sonst `COLUMN_IS_SPLIT`).
  `TITLE_REQUIRED`, `COLUMN_NOT_FOUND`; im Modus `block` `WIP_LIMIT`, wenn die Bahn voll ist oder, bei einem Unterstatus, seine
  Spalte über beide zusammen.
- `updateCard(id, { title, description, dueDate, swimlaneId, people })` – nur die genannten Felder: `dueDate` ist `JJJJ-MM-TT`
  oder `null` (`INVALID_DATE`), `swimlaneId` eine Bahn oder `null` (`SWIMLANE_NOT_FOUND`), `people` ersetzt die Zuteilung
  (`PERSON_NOT_FOUND`). `CARD_NOT_FOUND`, `TITLE_REQUIRED`.
- `moveCard(id, columnId, index, options)` – in die Spalte. `options.swimlaneId` nennt die Bahn quer, in die sie kommt (`null`:
  ohne Bahn; fehlt die Angabe, bleibt sie in ihrer). Die Stelle: `options.beforeId` (vor diese Karte der Zielspalte), sonst
  `index` unter den Karten der Zielspalte in derselben Bahn (gezählt ohne die Karte selbst), ohne beides ans Ende ihrer Bahn.
  Im Modus `block` lehnt eine volle andere Bahn ab (`WIP_LIMIT`), ebenso die volle Spalte eines Unterstatus – ausser die Karte
  kommt aus deren anderem Unterstatus. Innerhalb derselben Bahn gilt die Limite nicht.
- `deleteCard(id)` → `{ deleted }`.
- `checkMove(id, columnId)` → `{ needed, column, auto: [{ rule, ok }], confirm: [Text…], ok }`. Was der Vertrag der Bahn
  `columnId` von dieser Karte verlangt, ohne etwas zu ändern. `needed` ist `false`, wenn die Bahn keinen Vertrag hat oder die
  Karte schon dort liegt; `ok`, wenn alle geprüften Regeln erfüllt sind.

### Personen

- `createPerson({ name })` → `{ id, name, position, initials }`. `NAME_REQUIRED`.
- `updatePerson(id, { name })` → die Person. `PERSON_NOT_FOUND`, `NAME_REQUIRED`.
- `deletePerson(id)` → `{ deleted, cards }`. Ihre Karten bleiben, ohne sie.

### Bahnen (Swimlanes)

Bahnen sind Zeilen quer über alle Spalten; jede Karte liegt in einer Bahn oder in keiner. Limiten zählen je Spalte über alle Bahnen.
Bahnen gehören nicht zur Struktur (`getStructure` nennt sie nicht).

- `createSwimlane({ name })` → `{ id, name, position }`, zuunterst. `NAME_REQUIRED`.
- `updateSwimlane(id, { name })` → die Bahn. `SWIMLANE_NOT_FOUND`, `NAME_REQUIRED`.
- `moveSwimlane(id, index)` – an die Stelle `index` (0 = zuoberst).
- `deleteSwimlane(id)` → `{ deleted, cards }`. Ihre Karten bleiben in ihren Spalten, ohne Bahn.

### Verlauf

- `listHistory({ cardId, limit, before })` → `[{ id, at, author, action, cardId, cardTitle, data }]`, das Neueste zuerst. `cardId`
  nur diese Karte; `limit` Vorgabe 200, höchstens 1000; `before` nur Zeilen mit kleinerer `id` (weiterblättern).

Jede ändernde Methode schreibt, was sie geändert hat. `action` und `data`: `card.create` `{ column }`, `card.move` `{ from, to }`,
`card.swimlane` `{ from, to }`, `card.title` `{ from, to }`, `card.description` `{ checklist }`, `card.due` `{ from, to }`,
`card.people` `{ added, removed }`, `card.delete` `{ column }`, `column.create` `{ name }`, `column.rename` `{ from, to }`,
`column.wip` `{ name, from, to }`, `column.split` `{ name, subs }`, `column.unsplit` `{ name }`, `column.delete` `{ name, moved, to }`,
`column.contract` / `column.contract.remove` `{ name }`, `structure.apply` `{ from, columns, moved }`, `swimlane.create` /
`swimlane.delete` `{ name }`. Umordnen innerhalb einer Spalte steht nicht im Verlauf. `author` ist «Dein Name» des Browsers
(`shell.setAuthor`); den Satz dazu bildet die Oberfläche in ihrer Sprache.

**Verträge beim Verschieben:** `moveCard(id, columnId, index, { confirmed: true })` – kommt die Karte aus einer anderen Bahn und
hat das Ziel einen Vertrag, müssen die geprüften Regeln erfüllt sein (`CONTRACT_DESCRIPTION`, `CONTRACT_CHECKLIST`,
`CONTRACT_CHECKLIST_DONE`) und, wo der Vertrag Punkte zum Bestätigen hat, `confirmed: true` mitkommen (`CONTRACT_CONFIRM`). Die
Limite wird vor dem Vertrag geprüft. Für `createCard`, `deleteColumn`, `splitColumn` und `applyStructure` gilt kein Vertrag.

### Struktur

Die **Struktur** eines Boards sind seine Spalten ohne Karten:
`{ format: 3, name, wipMode, columns: [{ name, wipLimit, isDone, contract, subs: [{ name, wipLimit, contract }, { … }] }] }` (`subs`
leer oder zwei; `contract` wie bei `setContract` oder `null`). Ihre Bahnen in der Reihenfolge von links nach rechts gibt `FollowUpRules.structureLeaves(structure)`
(`[{ label, name, wipLimit, contract, column, sub }]`, `label` eines Unterstatus: «Spalte › Unterstatus»).

- `getStructure()` → die Struktur dieses Boards.
- `applyStructure(structure, mapping)` → `{ columns, replaced, moved, over }`. Ersetzt die Spalten dieses Boards durch die der
  Struktur (aus einem anderen Board) und übernimmt `wipMode`. Die eigenen Karten bleiben: `mapping` nennt für **jede** bestehende
  Bahn die Stelle der neuen Bahn, in die ihre Karten kommen (`{ <id der bestehenden Bahn>: <Stelle in structureLeaves> }`).
  Fehlt eine Zuordnung, geschieht nichts (`MAPPING_INCOMPLETE`). Kommen mehrere bestehende Spalten in dieselbe neue, stehen die
  Karten der linken zuerst. Limiten halten die Übernahme nicht auf; `over` nennt die Spalten und Unterstatus, die danach überfüllt sind. Ein Board
  ohne Spalten braucht keine Zuordnung (`{}`). `STRUCTURE_INVALID`, `STRUCTURE_EMPTY`, `INVALID_WIP`.

Die Struktur eines anderen Boards liest die Hülle aus dessen Datei (`shell.readStructureFile()`): die Datei wird nur gelesen, ihre
Karten kommen nicht mit. Vorschlag, Prüfung und Vorschau der Zuordnung sind reine Funktionen in `packages/core/rules.js`
(`suggestMapping`, `checkMapping`, `previewMapping`).

## Fehlerkennungen

| Kennung | Bedeutung |
| --- | --- |
| `NOT_SQLITE_FILE` | Die Datei ist keine SQLite-Datenbank (oder beschädigt). |
| `NOT_FOLLOWUP_FILE` | Eine SQLite-Datei, aber kein FollowUp-Board. |
| `SCHEMA_TOO_NEW` | Das Board hat ein neueres Schema, als diese App versteht (`params.version`, `params.unterstuetzt`). |
| `NAME_REQUIRED` | Eine Spalte braucht einen Namen. |
| `TITLE_REQUIRED` | Eine Karte braucht einen Titel. |
| `INVALID_WIP` | Die WIP-Limite ist keine ganze Zahl von 1 bis 999. |
| `INVALID_WIP_MODE` | Unbekannter Umgang mit Limiten. |
| `COLUMN_NOT_FOUND` | Die Spalte gibt es nicht (mehr). |
| `CARD_NOT_FOUND` | Die Karte gibt es nicht (mehr). |
| `COLUMN_NOT_EMPTY` | Die Spalte hat Karten, und es ist nicht gesagt, wohin sie kommen (`params.spalte`). |
| `COLUMN_IS_SPLIT` | Die Spalte ist unterteilt; Karten liegen in ihren Unterstatus (`params.spalte`). |
| `ALREADY_SPLIT` | Die Spalte ist schon unterteilt (`params.spalte`). |
| `NOT_SPLIT` | Die Spalte ist nicht unterteilt (`params.spalte`). |
| `SUB_NOT_SPLITTABLE` | Ein Unterstatus lässt sich nicht weiter unterteilen. |
| `SUB_NOT_DELETABLE` | Ein Unterstatus lässt sich nicht einzeln löschen. |
| `CONTRACT_DESCRIPTION` | Vertrag der Zielspalte: die Karte braucht eine Beschreibung (`params.spalte`). |
| `CONTRACT_CHECKLIST` | Vertrag der Zielspalte: die Karte braucht eine Checkliste (`params.spalte`). |
| `CONTRACT_CHECKLIST_DONE` | Vertrag der Zielspalte: nicht alle Punkte der Checkliste sind erledigt (`params.spalte`). |
| `CONTRACT_CONFIRM` | Vertrag der Zielspalte: seine Punkte sind nicht bestätigt (`params.spalte`). |
| `INVALID_DATE` | Der Termin ist kein Datum `JJJJ-MM-TT`. |
| `PERSON_NOT_FOUND` | Die Person gibt es nicht (mehr). |
| `SWIMLANE_NOT_FOUND` | Die Bahn gibt es nicht (mehr). |
| `CONTRACT_AGENT` | Vertrag der Zielspalte hat Punkte zum Bestätigen: die bestätigt ein Mensch, kein Agent (`params.spalte`, `params.punkte`). |
| `CONTRACT_AGENT_CREATE` | Ein Agent legt keine Karte in einer Spalte mit Vertrag an (`params.spalte`). |
| `AGENT_NOT_ALLOWED` | Das darf nur ein Mensch: Vertrag, Limite, Umgang mit Limiten oder Struktur ändern (`params.aktion`). |
| `CHECKLIST_ITEM_NOT_FOUND` | Die Checkliste hat keinen Punkt mit dieser Nummer (`FollowUpRules.setChecklistItem`). |
| `WIP_LIMIT` | Die Spalte ist voll, die Limite wird durchgesetzt (`params.spalte`, `params.limite`). |
| `STRUCTURE_INVALID` | Die Struktur lässt sich nicht lesen. |
| `STRUCTURE_EMPTY` | Die Struktur hat keine Spalten. |
| `MAPPING_INCOMPLETE` | Eine bestehende Spalte hat keine (gültige) neue Spalte (`params.spalte`). |

## Das Backend eines Agenten

`FollowUpBackendLocal.create({ getDb, onChange, actor: { agent: true, name } })` gibt dasselbe Backend für einen Agenten
(`docs/AGENTS.md`); jede Methode läuft dann in `FollowUpDB.withActor(actor, …)`. Für einen Agenten gilt in der Datenschicht:

- `moveCard` in eine Bahn, deren Vertrag Punkte zum Bestätigen hat, wird immer abgelehnt (`CONTRACT_AGENT`), auch mit
  `{ confirmed: true }`; die geprüften Regeln gelten wie für Menschen.
- `createCard` in einer Bahn mit Vertrag wird abgelehnt (`CONTRACT_AGENT_CREATE`).
- `setContract`, `setWipMode`, `splitColumn`, `unsplitColumn`, `deleteColumn`, `applyStructure` und `updateColumn` mit einer
  anderen Limite werden abgelehnt (`AGENT_NOT_ALLOWED`).
- Im Verlauf steht `actor.name` als Autor.

## Die Hülle

`FollowUpEdition.createShell(host)` gibt die Hülle der Ausprägung. Die Oberfläche ruft: `start()` → Backend, `state()`
(`fileSupported`, `connected`, `fileName`, `pending`, `store`, `hasStore`, `saving`, `unsaved`, `conflict`, `error`), `flush()`,
`agentBackend()` (das Backend für den Agenten des Browsers),
`createFile()`, `openFile()`, `newBoard(name, structure?)`, `disconnect()`, `reconnect()`, `downloadCopy()`,
`downloadStructure()` (das Board ohne Karten als Datei), `downloadText(fileName, text, type)` (Export), `author()` /
`setAuthor(name)` («Dein Name» dieses Browsers für den Verlauf),
`readStructureFile()` → `{ fileName, structure, sameBoard }` oder `null`, `listBackups()`, `downloadBackup(id)`.
Die Hülle ruft über `host`: `onState()`, `renderAll()`, `showBanner(id, text, actions, kind)`, `hideBanner(id)`,
`confirm(text, okLabel)`, `notify(text)`.
