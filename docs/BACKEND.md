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

Eine Datei ist genau ein Board. Schema 1 (`PRAGMA user_version = 1`):

| Tabelle | Spalten |
| --- | --- |
| `meta` | `key`, `value` – `app` (`followup`), `schema`, `board_id`, `board_name`, `wip_mode` (`warn` \| `block`), `created_at`, `structure_from`, `structure_at` |
| `columns` | `id`, `name`, `position` (0 = links), `wip_limit` (leer = keine), `is_done`, `created_at` |
| `cards` | `id`, `column_id`, `position` (0 = oben), `title`, `description`, `created_at`, `updated_at` |

Stellen (`position`) sind lückenlos ab 0 und werden nach jeder Änderung neu gezählt.

## Methoden

### Board

- `getBoard()` → `{ id, name, schema, wipMode, structureFrom, structureAt, columns: [{ id, name, position, wipLimit, isDone, wipState, cards: [{ id, columnId, position, title, description, createdAt, updatedAt }] }] }`.
  `wipState`: `none` (keine Limite), `ok`, `full` (genau erreicht), `over`.
- `setBoardName(name)` → der bereinigte Name (leer ist erlaubt: «Unbenanntes Board»).
- `setWipMode(mode)` – `warn` (hinweisen: eine überfüllte Spalte wird rot) oder `block` (durchsetzen: in eine volle Spalte kommt
  keine Karte). Sonst `INVALID_WIP_MODE`.
- `counts()` → `{ columns, cards }`.

### Spalten

- `createColumn({ name, wipLimit, isDone })` → die Spalte, ganz rechts. `NAME_REQUIRED`, `INVALID_WIP`.
- `updateColumn(id, { name, wipLimit, isDone })` – nur die genannten Felder. Eine Limite unter dem Stand ist erlaubt (die Spalte
  ist dann `over`). `COLUMN_NOT_FOUND`, `NAME_REQUIRED`, `INVALID_WIP`.
- `moveColumn(id, index)` – an die Stelle `index` (0 = ganz links, zu gross = ganz rechts).
- `deleteColumn(id, moveCardsTo)` → `{ deleted, moved }`. Hat die Spalte Karten, braucht es `moveCardsTo`: die Karten kommen ans
  Ende jener Spalte. Sonst `COLUMN_NOT_EMPTY`.

### Karten

- `createCard(columnId, { title, description })` → die Karte, zuunterst. `TITLE_REQUIRED`, `COLUMN_NOT_FOUND`; im Modus `block`
  `WIP_LIMIT`, wenn die Spalte voll ist.
- `updateCard(id, { title, description })` – nur die genannten Felder. `CARD_NOT_FOUND`, `TITLE_REQUIRED`.
- `moveCard(id, columnId, index)` – in die Spalte an die Stelle `index` (ohne Angabe: ans Ende; gezählt ohne die Karte selbst).
  Im Modus `block` lehnt eine volle andere Spalte ab (`WIP_LIMIT`); innerhalb derselben Spalte gilt die Limite nicht.
- `deleteCard(id)` → `{ deleted }`.

### Struktur

Die **Struktur** eines Boards sind seine Spalten ohne Karten: `{ format: 1, name, wipMode, columns: [{ name, wipLimit, isDone }] }`.

- `getStructure()` → die Struktur dieses Boards.
- `applyStructure(structure, mapping)` → `{ columns, replaced, moved, over }`. Ersetzt die Spalten dieses Boards durch die der
  Struktur (aus einem anderen Board) und übernimmt `wipMode`. Die eigenen Karten bleiben: `mapping` nennt für **jede** bestehende
  Spalte die Stelle der neuen Spalte, in die ihre Karten kommen (`{ <id der bestehenden Spalte>: <Stelle in structure.columns> }`).
  Fehlt eine Zuordnung, geschieht nichts (`MAPPING_INCOMPLETE`). Kommen mehrere bestehende Spalten in dieselbe neue, stehen die
  Karten der linken zuerst. Limiten halten die Übernahme nicht auf; `over` nennt die Spalten, die danach überfüllt sind. Ein Board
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
