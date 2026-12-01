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

Eine Datei ist genau ein Board. Schema 2 (`PRAGMA user_version = 2`; Schema 1 von v0.1.0 wird beim Öffnen angehoben):

| Tabelle | Spalten |
| --- | --- |
| `meta` | `key`, `value` – `app` (`followup`), `schema`, `board_id`, `board_name`, `wip_mode` (`warn` \| `block`), `created_at`, `structure_from`, `structure_at` |
| `columns` | `id`, `parent_id` (leer = Spalte; sonst Unterstatus dieser Spalte, seit Schema 2), `name`, `position` (0 = links), `wip_limit` (leer = keine), `is_done`, `created_at` |
| `cards` | `id`, `column_id`, `position` (0 = oben), `title`, `description`, `created_at`, `updated_at` |

Stellen (`position`) sind lückenlos ab 0 und werden nach jeder Änderung neu gezählt; Spalten zählen unter sich, die
Unterstatus einer Spalte ebenso (0 = links, 1 = rechts).

**Unterteilte Spalte:** eine Spalte hat keinen oder genau zwei Unterstatus. Ein Unterstatus ist eine Zeile in `columns` mit
`parent_id`; er hat Name und Limite wie eine Spalte. Karten liegen nur in **Bahnen**: gewöhnlichen Spalten und Unterstatus. Eine
unterteilte Spalte trägt selbst keine Karten; ihre Limite gilt für beide Unterstatus zusammen.

## Methoden

### Board

- `getBoard()` → `{ id, name, schema, wipMode, structureFrom, structureAt, columns: [{ id, parentId, name, position, wipLimit, isDone, count, wipState, cards: [{ id, columnId, position, title, description, createdAt, updatedAt }], subs: [] }] }`.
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

### Karten

- `createCard(columnId, { title, description })` → die Karte, zuunterst; `columnId` ist eine Bahn (sonst `COLUMN_IS_SPLIT`).
  `TITLE_REQUIRED`, `COLUMN_NOT_FOUND`; im Modus `block` `WIP_LIMIT`, wenn die Bahn voll ist oder, bei einem Unterstatus, seine
  Spalte über beide zusammen.
- `updateCard(id, { title, description })` – nur die genannten Felder. `CARD_NOT_FOUND`, `TITLE_REQUIRED`.
- `moveCard(id, columnId, index)` – in die Spalte an die Stelle `index` (ohne Angabe: ans Ende; gezählt ohne die Karte selbst).
  Im Modus `block` lehnt eine volle andere Bahn ab (`WIP_LIMIT`), ebenso die volle Spalte eines Unterstatus – ausser die Karte
  kommt aus deren anderem Unterstatus. Innerhalb derselben Bahn gilt die Limite nicht.
- `deleteCard(id)` → `{ deleted }`.

### Struktur

Die **Struktur** eines Boards sind seine Spalten ohne Karten:
`{ format: 2, name, wipMode, columns: [{ name, wipLimit, isDone, subs: [{ name, wipLimit }, { name, wipLimit }] }] }` (`subs` leer
oder zwei). Ihre Bahnen in der Reihenfolge von links nach rechts gibt `FollowUpRules.structureLeaves(structure)`
(`[{ label, name, wipLimit, column, sub }]`, `label` eines Unterstatus: «Spalte › Unterstatus»).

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
| `WIP_LIMIT` | Die Spalte ist voll, die Limite wird durchgesetzt (`params.spalte`, `params.limite`). |
| `STRUCTURE_INVALID` | Die Struktur lässt sich nicht lesen. |
| `STRUCTURE_EMPTY` | Die Struktur hat keine Spalten. |
| `MAPPING_INCOMPLETE` | Eine bestehende Spalte hat keine (gültige) neue Spalte (`params.spalte`). |

## Die Hülle

`FollowUpEdition.createShell(host)` gibt die Hülle der Ausprägung. Die Oberfläche ruft: `start()` → Backend, `state()`
(`fileSupported`, `connected`, `fileName`, `pending`, `store`, `hasStore`, `saving`, `unsaved`, `conflict`, `error`), `flush()`,
`createFile()`, `openFile()`, `newBoard(name, structure?)`, `disconnect()`, `reconnect()`, `downloadCopy()`,
`readStructureFile()` → `{ fileName, structure, sameBoard }` oder `null`, `listBackups()`, `downloadBackup(id)`.
Die Hülle ruft über `host`: `onState()`, `renderAll()`, `showBanner(id, text, actions, kind)`, `hideBanner(id)`,
`confirm(text, okLabel)`, `notify(text)`.
