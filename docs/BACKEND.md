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

- `getBoard()` → `{ id, name, schema, wipMode, accent, cardColors, personWip, agingDays, swimlanesOn, timeTracking, estimates, backlogColumn, cardPrefix, structureFrom, structureAt, people: [{ id, name, position, initials, color, load, overloaded }], tags: [{ id, name, color, position, count }], swimlanes: [{ id, name, position, color, wipLimit, ignoresWip, dueWarnDays, contract, count, wipState }], columns: [{ id, parentId, name, position, wipLimit, isDone, isExit, color, count, counted, wipState, contract, cards: [{ id, key, columnId, position, title, description, checklist: { total, done }, dueDate, swimlaneId, people: [id…], tags: [id…], priority, blocked, color, enteredAt, age, aging, createdAt, updatedAt }], subs: [] }] }`.
  `priority` ist `critical`, `high`, `normal` oder `low`; `blocked` ist `null` (nicht blockiert) oder der Grund (auch leer); `color` einer Karte eine der 16 Farben (`FollowUpRules.CARD_COLORS`) oder `null`, die einer Spalte oder Bahn eine der acht Hauptfarben (`FollowUpRules.ACCENTS`) oder `null`; welche Farbe eine Karte zeigt, gibt `FollowUpRules.cardColor(card, board)` nach `cardColors`. `age` sind die Tage seit `enteredAt` (dem Wechsel in ihre Spalte), `aging` ist `true` ab `agingDays`, für Karten in Arbeit. `counted` einer Spalte sind ihre Karten ohne die der Bahnen mit `ignoresWip`; dagegen rechnet `wipState`. `count` einer Bahn und `load` einer Person zählen die Karten **in Arbeit**: in allen Spalten ausser der ersten und den Erledigt-Spalten; `overloaded` heisst über `personWip`.
  Seit Schema 7 trägt jede Karte dazu `startedAt` (zum ersten Mal aus der Ideensammlung), `finishedAt` (in einer Erledigt-Spalte; wieder hinaus: `null`), `estimate` (Minuten oder `null`), `spent` (erfasste Minuten) und `comments` (Zahl der Kommentare mit Text); jede Spalte `isBacklog`. `backlogColumn` ist die Spalte der Ideensammlung oder `null` (eine Datei aus der Zeit vor v0.10.0 ohne Spalte «Backlog»: die Oberfläche fragt).
  `contract` ist `{ rules, confirm }` oder `null`; `checklist` zählt die Punkte `- [ ] …` der Beschreibung (`FollowUpRules.checklist`).
  `subs` ist leer oder nennt die zwei Unterstatus in derselben Form (mit `parentId`, eigenen `cards`, `isDone` der Spalte); eine
  unterteilte Spalte hat `cards: []`, ihr `count` ist die Summe. `wipState` gegen `counted`: `none` (keine Limite), `ok`, `full`
  (genau erreicht), `over`.
- `setBoardName(name)` → der bereinigte Name (leer ist erlaubt: «Unbenanntes Board»).
- `setWipMode(mode)` – `warn` (hinweisen: eine überfüllte Spalte wird rot) oder `block` (durchsetzen: in eine volle Spalte kommt
  keine Karte). Sonst `INVALID_WIP_MODE`.
- `setBoardSettings({ accent, cardColors, personWip, agingDays, swimlanesOn, timeTracking, estimates, cardPrefix })` → dieselben Felder; nur die genannten werden gesetzt. `cardPrefix`: das Kürzel der Schlüssel (`INVALID_PREFIX`); jede Karte hat den Schlüssel `<Kürzel>-<id>` (`key`, etwa `FU-12`), die Nummer vergibt die Datei nie zweimal. Ein neues Board bekommt das Kürzel aus seinem Namen; ältere Dateien ohne Kürzel leiten es aus dem Namen ab, bis eines gesetzt ist. Links finden eine Karte über die Nummer (`FollowUpRules.cardNumber`), auch wenn sich das Kürzel ändert. `timeTracking`: Arbeit mit Zeit protokollieren; `estimates`: Zeitschätzungen für Karten. `swimlanesOn: false` schaltet die Bahnen quer aus: Zuteilung, Regeln und Limiten der Bahnen bleiben gespeichert, gelten aber nicht (kein Vertrag einer Bahn, kein `SWIMLANE_WIP`, `ignoresWip` wirkt nicht), bis sie wieder eingeschaltet sind; `getBoard` nennt `swimlanesOn`. `accent`: Hauptfarbe des Boards (eine der `ACCENTS`), `cardColors`: wonach Karten eingefärbt werden (`manual`, `swimlane`, `priority`, `person`, `tag`: der erste farbige Tag), `personWip`: höchstens so viele Karten in Arbeit je Person (oder `null`), `agingDays`: ab so vielen Tagen in einer Spalte gilt eine Karte als liegengeblieben (oder `null`). `INVALID_COLOR`, `INVALID_NUMBER`.
- `counts()` → `{ columns, cards }` (`columns` ohne Unterstatus).
- `setBacklogColumn(id)` → die Spalte. Wählt die **Ideensammlung** (bei einem Unterstatus seine Spalte; keine Erledigt-Spalte: `BACKLOG_DONE`). Was dort und links davon liegt, ist nicht begonnen; Karten, die schon weiter sind, bekommen `startedAt` aus dem Verlauf. Ein neues Board bekommt sie mit seiner ersten Spalte oder aus der Struktur; wird sie gelöscht, wird es die erste übrige Spalte.

### Spalten

- `createColumn({ name, wipLimit, isDone, isExit })` → die Spalte (wie in `getBoard`, ohne `cards`), ganz rechts. `NAME_REQUIRED`, `INVALID_WIP`.
- `updateColumn(id, { name, wipLimit, isDone, isExit })` – nur die genannten Felder; `id` ist eine Spalte oder ein Unterstatus (dort
  bleiben `isDone` und `isExit` ohne Wirkung; `isExit` setzt nur ein Mensch, sonst `AGENT_NOT_ALLOWED`). Eine Limite unter dem Stand ist erlaubt (die Spalte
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
- `sortColumnByPriority(id)` → die Spalte. Ordnet die Karten einer Bahn (Spalte oder Unterstatus) nach Priorität, die dringendsten zuoberst; gleiche bleiben in ihrer Reihenfolge. `COLUMN_IS_SPLIT`.
- `setContract(id, { rules, confirm })` → die Spalte. Setzt den **Vertrag zum Übergang** einer Bahn (Spalte oder Unterstatus):
  `rules` sind Regeln, die FollowUp prüft (`description`: die Karte hat eine Beschreibung; `checklist`: sie hat eine Checkliste;
  `checklist_done`: alle Punkte der Checkliste sind erledigt; `min_people` mit `n`: mindestens so viele Personen sind zugeteilt;
  `due_set`: die Karte hat einen Termin; `due_not_past`: er liegt nicht in der Vergangenheit; `due_min_days` mit `n`: er liegt
  mindestens so viele Tage voraus; `min_priority` mit `priority`: die Priorität ist mindestens diese; `no_skip`: die Karte
  überspringt keine Bahn; `no_backward`: sie geht nicht zurück nach links). Eine Regel ist ihr Name oder `{ rule, n, priority }`. `confirm` sind bis zu 20 freie Punkte, die die Person beim
  Verschieben bestätigt. `null` oder ein leerer Vertrag nimmt ihn weg. Eine unterteilte Spalte trägt keinen (`COLUMN_IS_SPLIT`);
  beim Unterteilen geht der Vertrag an den linken Unterstatus, beim Aufheben kommt dessen Vertrag zurück.

### Karten

- `createCard(columnId, { title, description, dueDate, swimlaneId, people, tags, priority, color, blocked })` → die Karte, zuunterst; `columnId` ist eine Bahn (sonst `COLUMN_IS_SPLIT`).
  `TITLE_REQUIRED`, `COLUMN_NOT_FOUND`; im Modus `block` `WIP_LIMIT`, wenn die Bahn voll ist oder, bei einem Unterstatus, seine
  Spalte über beide zusammen; ebenso `SWIMLANE_WIP` und `PERSON_WIP`. `INVALID_PRIORITY`, `INVALID_COLOR`. Ein Vertrag gilt
  beim Anlegen nicht (für einen Agenten schon, siehe unten).
- `updateCard(id, { title, description, dueDate, swimlaneId, people, tags, priority, color, blocked })` – nur die genannten Felder: `tags` ersetzt die Tags der Karte (`TAG_NOT_FOUND`); `blocked` ist der Grund (Text, auch leer, oder `true`) oder `null`/`false`; `dueDate` ist `JJJJ-MM-TT`
  oder `null` (`INVALID_DATE`), `swimlaneId` eine Bahn oder `null` (`SWIMLANE_NOT_FOUND`), `people` ersetzt die Zuteilung
  (`PERSON_NOT_FOUND`). `CARD_NOT_FOUND`, `TITLE_REQUIRED`, `INVALID_PRIORITY`, `INVALID_COLOR`. Wechselt die Karte die Bahn quer,
  muss sie deren Vertrag erfüllen (`CONTRACT_…`, mit `confirmed: true` für Punkte zum Bestätigen); im Modus `block` gelten
  `WIP_LIMIT` (wenn sie dadurch gegen die Limite der Spalte zählt), `SWIMLANE_WIP` und, auch beim Zuteilen einer Person, `PERSON_WIP`.
- `moveCard(id, columnId, index, options)` – in die Spalte. `options.swimlaneId` nennt die Bahn quer, in die sie kommt (`null`:
  ohne Bahn; fehlt die Angabe, bleibt sie in ihrer). Die Stelle: `options.beforeId` (vor diese Karte der Zielspalte), sonst
  `index` unter den Karten der Zielspalte in derselben Bahn (gezählt ohne die Karte selbst), ohne beides ans Ende ihrer Bahn.
  Im Modus `block` lehnt eine volle andere Bahn ab (`WIP_LIMIT`), ebenso die volle Spalte eines Unterstatus – ausser die Karte
  kommt aus deren anderem Unterstatus. Innerhalb derselben Bahn gilt die Limite nicht. Karten einer Bahn quer mit `ignoresWip`
  zählen nicht und werden nie von `WIP_LIMIT` abgelehnt. Ebenfalls im Modus `block`: `SWIMLANE_WIP`, wenn die Bahn quer ihre
  Limite der Karten in Arbeit erreicht hat und die Karte neu in Arbeit kommt, und `PERSON_WIP`, wenn eine ihrer Personen dadurch
  über `personWip` käme.
- `deleteCard(id)` → `{ deleted }`.
- `checkMove(id, columnId, { swimlaneId })` → `{ needed, column, swimlane, auto: [{ rule, ok, n?, priority?, column?, swimlane? }], confirm: [Text…], steps: [{ column, auto, confirm }], ok }`. Was der Vertrag der Bahn
  `columnId` (vorwärts auch die Verträge der übersprungenen Bahnen, je eine Station in `steps`; in eine Ausstiegsspalte nur ihr eigener) und der Vertrag der Bahn quer (`swimlaneId`; ohne Angabe die der Karte) von dieser Karte verlangen, ohne etwas zu ändern. Regeln der Bahn quer tragen `swimlane` (ihren Namen). `needed` ist `false`, wenn kein Vertrag gilt oder die
  Karte schon dort liegt; `ok`, wenn alle geprüften Regeln erfüllt sind.

- `splitCard(id, titles)` → `{ cards }`. Teilt eine Karte in `titles.length` Karten (2 bis 20, sonst `SPLIT_COUNT`): die erste bleibt die Karte (mit dem ersten Titel), die übrigen kommen direkt dahinter in dieselbe Spalte und Bahn, mit Beschreibung, Termin, Priorität, Farbe, Blockiert, Personen, Tags und Beginn. Eine Schätzung wird gleichmässig verteilt (der Rest der Minuten bei der ersten); erfasste Arbeit und Kommentare bleiben bei der ersten. Limiten gelten wie beim Anlegen (`WIP_LIMIT`, `SWIMLANE_WIP`, `PERSON_WIP`). `TITLE_REQUIRED`.
- `updateCard` nimmt dazu `estimate` (`'1d 4h'`, Minuten oder `null`; `INVALID_DURATION`, ohne Schätzungen `ESTIMATES_OFF`).

### Import aus einer Tabelle (CSV)

Die Datei liest `FollowUpExport.fromCsv(text, board)` (Überschriften wie im CSV-Export, Strichpunkt, Komma oder Tab); daraus
entstehen die Zeilen für das Backend. Eine Zeile mit der `ID` einer Karte dieses Boards (aus dem Export: Anfang der Kennung des
Boards und Nummer der Karte) ändert diese Karte, jede andere wird eine neue. `FollowUpExport.sampleCsv(board)` ist die Beispiel-CSV.

- `importCards(rows)` → `{ created, updated, unchanged, columns, people, tags, swimlanes, errors }`. Alles in einer Transaktion;
  jede Zeile für sich: eine Zeile, die gegen eine Regel verstösst (Limiten, Verträge, Werte), bleibt weg und steht mit `line`,
  `code` und `params` in `errors`, der Rest gilt. Fehlende Spalten (vor den Erledigt-Spalten), Personen, Tags und Bahnen werden
  angelegt (`columns` … nennen die neuen); ein fehlender Unterstatus wird der erste. Ein Feld, das in der Datei fehlt, bleibt bei
  einer bestehenden Karte, wie es ist; neue Karten ohne Spalte kommen in die Ideensammlung. Höchstens 2000 Zeilen
  (`IMPORT_TOO_MANY`); ein Board ohne Spalte nimmt nur Zeilen mit Spalte (`IMPORT_NO_COLUMN`). Nur Menschen.
- `previewImport(rows)` → dasselbe, ohne etwas zu ändern (für die Vorschau).

### Kommentare und Arbeit

Kommentare gibt es, sobald eine Karte aus der Ideensammlung gezogen wurde. Zeitangaben haben das Format von GitLab: `mo` (4 Wochen),
`w` (5 Tage), `d` (8 Stunden), `h`, `m`, etwa `1d 4h 30m` (`FollowUpRules.parseDuration`, `formatDuration`).

- `addComment(cardId, text, { spent, spentOn })` → `{ comment, spent, estimate }`. Zeilen, die mit einem Befehl beginnen
  (`FollowUpRules.parseCommands`), wirken wie die «quick actions» von GitLab: `/protocol 1h 30m [JJJJ-MM-TT] [Beschreibung]`
  (auch `/spend`, `/spend_time`; ein Minus zieht ab) erfasst Arbeit, `/estimate 1d 4h` (auch `/estimate_time`) setzt die
  Schätzung, `/remove_estimate` nimmt sie weg, `/remove_time_spent` zieht alle erfasste Zeit ab. Der übrige Text ist der
  Kommentar. `spent` und `spentOn` erfassen Arbeit wie eine Zeile `/protocol` (die Schaltfläche «Arbeit protokollieren»).
  `comment` ist `{ id, cardId, at, author, body, time: [{ id, minutes, spentOn, note }] }` oder `null` (nur die Schätzung gesetzt).
  `COMMENT_BACKLOG`, `COMMENT_EMPTY`, `INVALID_COMMAND`, `INVALID_DURATION`, `TIME_FUTURE`, `TIME_NEGATIVE`, ohne
  Zeiterfassung `TIME_TRACKING_OFF`, ohne Schätzungen `ESTIMATES_OFF`.
- `listComments(cardId)` → die Kommentare, die ältesten zuerst, je mit der Arbeit, die mit ihm erfasst wurde.
- `deleteComment(id)` → `{ deleted, spent }`. Mit der Arbeit, die mit ihm erfasst wurde. `COMMENT_NOT_FOUND`.

### Personen

- `createPerson({ name })` → `{ id, name, position, initials }`. `NAME_REQUIRED`.
- `updatePerson(id, { name })` → die Person. `PERSON_NOT_FOUND`, `NAME_REQUIRED`.
- `deletePerson(id)` → `{ deleted, cards }`. Ihre Karten bleiben, ohne sie.

### Tags

Tags sind Stichworte des Boards mit Name und Farbe; eine Karte trägt beliebig viele. Ein Name kommt nur einmal vor (Gross- und
Kleinschreibung zählt nicht). Tags gehören nicht zur Struktur.

- `createTag({ name, color })` → `{ id, name, color, position, count }`, zuletzt. `color` ist eine der 16 Kartenfarben oder `null`.
  `NAME_REQUIRED`, `TAG_EXISTS`, `INVALID_COLOR`.
- `updateTag(id, { name, color })` → der Tag; nur die genannten Felder. `TAG_NOT_FOUND`, `NAME_REQUIRED`, `TAG_EXISTS`, `INVALID_COLOR`.
- `moveTag(id, index)` → der Tag, an der Stelle `index` (0 = zuerst).
- `deleteTag(id)` → `{ deleted, cards }`. Seine Karten bleiben, ohne ihn.

### Bahnen (Swimlanes)

Bahnen sind Zeilen quer über alle Spalten; jede Karte liegt in einer Bahn oder in keiner. Limiten der Spalten zählen je Spalte über alle Bahnen (ausser denen mit `ignoresWip`). Eine Bahn ist eine Serviceklasse: Sie kann eine Farbe, eine eigene Limite und einen eigenen Vertrag tragen.
Bahnen gehören nicht zur Struktur (`getStructure` nennt sie nicht).

- `createSwimlane({ name, color })` → die Bahn (wie in `getBoard`), zuunterst. `NAME_REQUIRED`, `INVALID_COLOR`.
- `updateSwimlane(id, { name, color, wipLimit, ignoresWip, dueWarnDays })` → die Bahn; nur die genannten Felder. `wipLimit`: höchstens so viele Karten dieser Bahn in Arbeit (oder `null`); `ignoresWip`: ihre Karten zählen nicht gegen die Limiten der Spalten (Expedite); `dueWarnDays`: so viele Tage vor dem Termin gilt er als «bald» (Vorgabe 7). `SWIMLANE_NOT_FOUND`, `NAME_REQUIRED`, `INVALID_COLOR`, `INVALID_WIP`, `INVALID_NUMBER`.
- `setSwimlaneContract(id, { rules, confirm, confirmFrom })` → die Bahn. Der **Vertrag der Bahn** gilt zusätzlich zum Vertrag der Spalte für die Karten dieser Bahn. Regeln wie bei `setContract`, jede mit `from` (Kennung einer Bahn von links nach rechts oder `null`): Die Regel gilt, wenn das Ziel diese Spalte oder eine rechts davon ist (`null`: überall). `confirmFrom` dasselbe für die Punkte zum Bestätigen. Geprüft wird, wenn die Karte die Spalte oder die Bahn quer wechselt. `null` nimmt ihn weg.
- `moveSwimlane(id, index)` – an die Stelle `index` (0 = zuoberst).
- `deleteSwimlane(id)` → `{ deleted, cards }`. Ihre Karten bleiben in ihren Spalten, ohne Bahn.

### Verlauf

- `listHistory({ cardId, limit, before })` → `[{ id, at, author, action, cardId, cardTitle, data }]`, das Neueste zuerst. `cardId`
  nur diese Karte; `limit` Vorgabe 200, höchstens 1000; `before` nur Zeilen mit kleinerer `id` (weiterblättern).

Jede ändernde Methode schreibt, was sie geändert hat. `action` und `data`: `card.create` `{ column }`, `card.move` `{ from, to }`,
`card.swimlane` `{ from, to }`, `card.title` `{ from, to }`, `card.description` `{ checklist }`, `card.due` `{ from, to }`,
`card.people` `{ added, removed }`, `card.tags` `{ added, removed }`, `tag.create` `{ name }`, `tag.rename` `{ from, to }`, `tag.delete` `{ name, cards }`, `card.delete` `{ column }`, `column.create` `{ name }`, `column.rename` `{ from, to }`,
`column.wip` `{ name, from, to }`, `column.split` `{ name, subs }`, `column.unsplit` `{ name }`, `column.delete` `{ name, moved, to }`,
`column.contract` / `column.contract.remove` `{ name }`, `structure.apply` `{ from, columns, moved }`, `swimlane.create` /
`swimlane.delete` `{ name }`, `card.priority` `{ from, to }`, `card.blocked` `{ reason }`, `card.unblocked`, `column.sort` `{ name }`,
`swimlanes.off` / `swimlanes.on`, `card.comment`, `card.comment.delete` `{ minutes }`, `card.time` `{ minutes, on, note }`,
`card.estimate` `{ from, to }`, `card.split` `{ from, parts, estimate }`, `board.backlog` `{ name }`; `card.move` trägt seit v0.10.0
auch `fromId` und `toId` (für Kennzahlen über den Fluss), `card.create` nach einem Teilen `splitFrom`, `swimlane.wip` `{ name, from, to }`, `swimlane.contract` / `swimlane.contract.remove` `{ name }`. Umordnen innerhalb einer Spalte steht nicht im Verlauf. `author` ist «Dein Name» des Browsers
(`shell.setAuthor`); den Satz dazu bildet die Oberfläche in ihrer Sprache.

**Verträge beim Verschieben:** `moveCard(id, columnId, index, { confirmed: true })` – kommt die Karte aus einer anderen Bahn und
hat das Ziel einen Vertrag, müssen die geprüften Regeln erfüllt sein (`CONTRACT_DESCRIPTION`, `CONTRACT_CHECKLIST`,
`CONTRACT_CHECKLIST_DONE`, `CONTRACT_PEOPLE`, `CONTRACT_DUE`, `CONTRACT_DUE_PAST`, `CONTRACT_DUE_DAYS`, `CONTRACT_PRIORITY`,
`CONTRACT_NO_SKIP`, `CONTRACT_NO_BACKWARD`) und, wo der Vertrag Punkte zum Bestätigen hat, `confirmed: true` mitkommen (`CONTRACT_CONFIRM`). Die
Limite wird vor dem Vertrag geprüft. Dazu kommt der Vertrag der Bahn quer (`setSwimlaneContract`); verlangt allein er etwas,
nennt `params.spalte` die Bahn quer. Für `createCard`, `deleteColumn`, `splitColumn` und `applyStructure` gilt kein Vertrag.

### Struktur

Die **Struktur** eines Boards sind seine Spalten ohne Karten:
`{ format: 4, name, wipMode, columns: [{ name, wipLimit, isDone, isBacklog?, isExit?, contract, subs: [{ name, wipLimit, contract }, { … }] }] }` (`subs`
leer oder zwei; `contract` wie bei `setContract` oder `null`; genau eine Spalte trägt `isBacklog: true`, in älteren Strukturen gilt die erste). Ihre Bahnen in der Reihenfolge von links nach rechts gibt `FollowUpRules.structureLeaves(structure)`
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

Die Kennungen, mit denen eine Regel des Boards ein Verschieben verweigert (Verträge, `WIP_LIMIT`, `SWIMLANE_WIP`, `PERSON_WIP`),
stehen in `FollowUpBackend.MOVE_REFUSALS` (`isMoveRefusal(e)`): die Oberfläche zeigt sie unten links und löst das Ereignis
`card:move-refused` aus ([PLUGINS.md](PLUGINS.md), [EMBED.md](EMBED.md)).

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
| `CONTRACT_PEOPLE` | Vertrag: der Karte sind zu wenige Personen zugeteilt (`params.spalte`, `params.n`). |
| `CONTRACT_DUE` | Vertrag: die Karte braucht einen Termin (`params.spalte`). |
| `CONTRACT_DUE_PAST` | Vertrag: der Termin liegt in der Vergangenheit (`params.spalte`). |
| `CONTRACT_DUE_DAYS` | Vertrag: der Termin liegt nicht weit genug voraus (`params.spalte`, `params.n`). |
| `CONTRACT_PRIORITY` | Vertrag: die Priorität der Karte ist zu tief (`params.spalte`, `params.prioritaet`). |
| `CONTRACT_NO_SKIP` | Vertrag: die Karte würde eine Bahn überspringen (`params.spalte`). |
| `CONTRACT_NO_BACKWARD` | Vertrag: die Karte ginge zurück nach links (`params.spalte`). |
| `SWIMLANE_WIP` | Die Bahn quer hat ihre Limite der Karten in Arbeit erreicht, die Limiten werden durchgesetzt (`params.bahn`, `params.limite`). |
| `PERSON_WIP` | Eine Person käme über die Limite je Person, die Limiten werden durchgesetzt (`params.person`, `params.limite`). |
| `INVALID_PRIORITY` | Die Priorität ist keine der vier Stufen. |
| `INVALID_COLOR` | Die Farbe gibt es nicht (oder `cardColors` ist unbekannt). |
| `INVALID_NUMBER` | Erwartet ist eine ganze Zahl ab 1 oder nichts. |
| `INVALID_DATE` | Der Termin ist kein Datum `JJJJ-MM-TT`. |
| `PERSON_NOT_FOUND` | Die Person gibt es nicht (mehr). |
| `TAG_NOT_FOUND` | Den Tag gibt es nicht (mehr). |
| `TAG_EXISTS` | Ein Tag mit diesem Namen besteht schon (`params.tag`). |
| `SWIMLANE_NOT_FOUND` | Die Bahn gibt es nicht (mehr). |
| `CONTRACT_AGENT` | Vertrag der Zielspalte hat Punkte zum Bestätigen: die bestätigt ein Mensch, kein Agent (`params.spalte`, `params.punkte`). |
| `CONTRACT_AGENT_CREATE` | Ein Agent legt keine Karte in einer Spalte mit Vertrag an (`params.spalte`). |
| `AGENT_NOT_ALLOWED` | Das darf nur ein Mensch: Vertrag, Limite, Umgang mit Limiten oder Struktur ändern (`params.aktion`). |
| `CHECKLIST_ITEM_NOT_FOUND` | Die Checkliste hat keinen Punkt mit dieser Nummer (`FollowUpRules.setChecklistItem`). |
| `WIP_LIMIT` | Die Spalte ist voll, die Limite wird durchgesetzt (`params.spalte`, `params.limite`). |
| `STRUCTURE_INVALID` | Die Struktur lässt sich nicht lesen. |
| `STRUCTURE_EMPTY` | Die Struktur hat keine Spalten. |
| `COMMENT_BACKLOG` | Die Karte liegt noch in der Ideensammlung; Kommentare erst danach (`params.karte`). |
| `COMMENT_EMPTY` | Weder Text noch Zeit. |
| `COMMENT_NOT_FOUND` | Den Kommentar gibt es nicht (mehr). |
| `TIME_TRACKING_OFF` | Das Board protokolliert keine Arbeit. |
| `ESTIMATES_OFF` | Das Board hat keine Zeitschätzungen. |
| `INVALID_DURATION` | Keine Zeitangabe (`params.angabe`). |
| `INVALID_COMMAND` | Eine Befehlszeile lässt sich nicht lesen (`params.zeile`). |
| `TIME_FUTURE` | Arbeit für ein Datum in der Zukunft (`params.datum`). |
| `TIME_NEGATIVE` | Abziehen ergäbe weniger als null (`params.erfasst`). |
| `SPLIT_COUNT` | Teilen in weniger als 2 oder mehr als 20 Karten (`params.max`). |
| `BACKLOG_DONE` | Eine Erledigt-Spalte kann nicht die Ideensammlung sein (`params.spalte`). |
| `INVALID_PREFIX` | Ein Kürzel der Karten mit anderen Zeichen als A–Z und Ziffern, zu lang oder nicht mit einem Buchstaben vorne. |
| `IMPORT_TOO_MANY` | Mehr Zeilen, als ein Import nimmt (`params.n`). |
| `IMPORT_NO_COLUMN` | Eine neue Karte ohne Spalte in einem Board ohne Spalten. |
| `CSV_EMPTY` | Die CSV-Datei ist leer (aus `FollowUpExport.fromCsv`). |
| `CSV_NO_TITLE` | Die CSV hat keine Spalte für den Titel (`params.spalte`). |
| `MAPPING_INCOMPLETE` | Eine bestehende Spalte hat keine (gültige) neue Spalte (`params.spalte`). |

## Das Backend eines Agenten

`FollowUpBackendLocal.create({ getDb, onChange, actor: { agent: true, name } })` gibt dasselbe Backend für einen Agenten
(`docs/AGENTS.md`); jede Methode läuft dann in `FollowUpDB.withActor(actor, …)`. Für einen Agenten gilt in der Datenschicht:

- `moveCard` in eine Bahn, deren Vertrag Punkte zum Bestätigen hat, wird immer abgelehnt (`CONTRACT_AGENT`), auch mit
  `{ confirmed: true }`; die geprüften Regeln gelten wie für Menschen.
- `createCard` in einer Bahn mit Vertrag wird abgelehnt (`CONTRACT_AGENT_CREATE`).
- `setContract`, `setSwimlaneContract`, `setWipMode`, `setBoardSettings`, `splitColumn`, `unsplitColumn`, `deleteColumn`,
  `deleteSwimlane`, `applyStructure`, `setBacklogColumn`, `importCards`, `previewImport`, `deleteComment`, `updateColumn` mit einer anderen Limite und `updateSwimlane` mit anderen Limiten
  (`wipLimit`, `ignoresWip`, `dueWarnDays`) werden abgelehnt (`AGENT_NOT_ALLOWED`).
- Die Regeln der Bahn quer gelten für ihn wie die der Spalte; `createCard` wird auch abgelehnt (`CONTRACT_AGENT_CREATE`), wenn
  für die neue Karte an dieser Stelle der Vertrag ihrer Bahn quer gilt. Eine Karte aus einer Bahn quer mit
  Vertrag herausnehmen (`moveCard` oder `updateCard` mit anderer `swimlaneId`) wird abgelehnt (`AGENT_NOT_ALLOWED`): die Bahn
  ist die Serviceklasse der Karte, und wer sie wechselt, wählt die Regeln.
- `splitCard` wird abgelehnt, wo für neue Karten ein Vertrag gilt (`CONTRACT_AGENT_CREATE`); Kommentare und Arbeit erfasst er
  wie ein Mensch.
- Im Verlauf steht `actor.name` als Autor.

## Die Hülle

`FollowUpEdition.createShell(host)` gibt die Hülle der Ausprägung. Die Oberfläche ruft: `start()` → Backend, `state()`
(`fileSupported`, `connected`, `fileName`, `pending`, `store`, `hasStore`, `saving`, `unsaved`, `conflict`, `error`, `retrying`, `held`,
`boardId`, `boardCount`), `flush()`,
`agentBackend()` (das Backend für den Agenten des Browsers),
`createFile()`, `openFile()`, `newBoard(name, structure?)`, `disconnect()`, `reconnect()`, `downloadCopy()`,
`downloadStructure()` (das Board ohne Karten als Datei), `downloadText(fileName, text, type)` (Export), `author()` /
`setAuthor(name)` («Dein Name» dieses Browsers für den Verlauf),
`readStructureFile()` → `{ fileName, structure, sameBoard }` oder `null`, `listBackups()`, `downloadBackup(id)`.

Mehrere Boards: `boards()` → `[{ id, name, current, fileName }]` in der Reihenfolge der Auswahl, `switchBoard(id)` (sichert
das offene, öffnet das andere; lässt es sich nicht öffnen, bleibt das offene), `removeBoard(id)` (Kopie, gemerkte Datei und
Sicherungen dieses Browsers; die Datei auf der Platte bleibt; das letzte Board bleibt), `moveBoard(id, index)`,
`downloadBoard(id)`. `newBoard` und `openFile` legen ein **weiteres** Board an und wechseln dorthin; nur ein leeres, unbenanntes
Board ohne Datei wird dabei ersetzt. `openFile` wechselt zu dem Board, wenn die Datei schon eines ist. Backend und
`agentBackend()` bleiben dieselben Objekte und arbeiten immer auf dem offenen Board.
Die Hülle ruft über `host`: `onState()`, `renderAll()`, `showBanner(id, text, actions, kind)`, `hideBanner(id)`,
`confirm(text, okLabel)`, `notify(text)`.
