# Architektur

FollowUp ist gebaut wie SteeringBoard und NoNotes: Pakete mit klaren Abhängigkeiten und eine **Ausprägung**, die daraus die
auslieferbare Version zusammensetzt. Heute gibt es eine, die **lokale** (alles im Browser, ein Board je SQLite-Datei). Was
allgemein ist, kommt aus dem **Kern**: NoNotes als Git-Submodul unter `vendor/nonotes/`, gepinnt auf v4.8.0, hier nie geändert. Markdown-Engine und Editor kommen aus dem Paket **NoNotes-editor** (MIT), einer
devDependency auf einen Tag, die der Build wie den Kern kopiert (`js/nonotes/`, `css/editor.css`).
Wo der Kern Namen oder Schlüssel fest vorgibt, liegt eine angepasste Kopie in diesem Repository (Liste: `tools/SYNC.md`).

```
packages/
  core/         reine Logik ohne Datenbank und ohne Oberfläche: Backend-Schnittstelle (backend.js), Regeln (rules.js:
                WIP-Limiten, Struktur, Zuordnung bestehender Spalten, Checkliste im Text, Verträge, Termine, Suche und Filter),
                Bau-Hilfen (templates.js: mitgelieferte Strukturen, Board-Check), Export (export.js: Markdown, CSV)
  agent/        catalog.js: Werkzeugkatalog für KI-Agenten (FollowUpAgent), spricht nur mit dem Backend
  data/         db.js: Schema und alle SQL-Abfragen (SQLite über sql.js); spricht nur SQL
  store-local/  nur für die lokale Ausprägung: Backend über db.js (backend-local.js), Hülle (local-shell.js: Speichern,
                Datei, Browser-Kopie, Änderungen von aussen, Sicherungen), Persistenz (storage.js: IndexedDB, File System Access)
  ui/           index.html (Vorlage), app.js (Start, Menü, Statusleiste, Leisten), board-view.js (Spalten, Karten, Ziehen,
                Tastatur, Bahnen quer, Filter), dialogs.js (Spalte, Karte mit dem Editor, Vertrag, Personen, Bahnen, Verlauf,
                Export, Board, Strukturen, Board-Check), print.js (Druckdokument), components.js (Bausteine), board.css
  embed/        embed.js: die Board-Ansicht in einer fremden Seite (FollowUpEmbed.mount, docs/EMBED.md), Daten vom Gastgeber;
                demo.html/demo.js: ein Gastgeber mit einem Backend im Speicher (auch die Testseite)
editions/
  local/        edition.json (Skripte, Hilfeabschnitt, Dateien), edition.js, version.js, help-storage.html,
                agent/followup-mcp.cjs (MCP-Programm für Agenten auf dem eigenen Rechner, Kopie des Kerns)
lang/           en.js: ergänzt das englische Paket des Kerns; Deutsch (Schweiz) ist die Ausgangssprache
tools/          build.cjs (Bau), embed.cjs (der Ordner embed/ zum Einbetten), package.cjs (ZIP), SYNC.md (Kopien des Kerns)
embed/          erzeugt von tools/embed.cjs und eingecheckt: followup-embed.js und followup-embed.css für Gastgeber, die
                FollowUp als Git-Abhängigkeit nehmen (package.json «files» liefert nur diesen Ordner aus)
.github/        workflows/package.yml: ZIP und Release (ohne Tests)
test/           core.cjs (ohne Browser), app.cjs (Abläufe im Browser gegen dist/), lib.cjs
vendor/nonotes/ der Kern (Submodul, nur lesen); daraus auch sql.js
```

## Abhängigkeiten

Der Test «Schichten» in `test/core.cjs` prüft diese Regeln im Quelltext:

- `core` kennt weder `data` noch Speicher noch Dokument.
- `ui` kennt nur das **Backend** (`FollowUpBackend`, [BACKEND.md](BACKEND.md)) und die **Hülle**. Kein SQL, keine IndexedDB,
  keine Dateien, kein `innerHTML`.
- `agent` (der Werkzeugkatalog) kennt nur das Backend: keine Datenbank, kein Dokument, kein Speicher.
- `store-local` ist die einzige Stelle, die `data`, `initSqlJs`, IndexedDB und die File System Access API kennt.
- Jede Datei für den Browser ist eine IIFE mit genau einer globalen Variable `FollowUp…`. Werkzeuge und Tests sind CommonJS
  (`.cjs`). Keine Bibliotheken ausser sql.js, kein Bündler, kein Übersetzer. `index.html` hat keine Skripte und keine Ereignisse
  im Markup.
- Jeder sichtbare Text läuft über `t()`/`tn()`/`N_()` oder steht im Markup (`translateDom`); der deutsche Text ist der Schlüssel,
  `lang/en.js` übersetzt jeden (geprüft in beiden Tests).

## Eine Datei, ein Board

Eine SQLite-Datei enthält genau ein Board (Tabellen `meta`, `columns`, `cards`; Schema in `PRAGMA user_version`, heute 2; eine
Datei mit älterem Schema hebt `FollowUpDB.open` an, eine mit neuerem lehnt es ab). Die Seite hat
immer genau ein Board offen. Ein weiteres Board ist eine weitere Datei: «Neues Board…» oder «Board-Datei öffnen…» ersetzt das
offene in der Seite (seine Datei bleibt; lag es nur im Browser, wird gefragt und eine Sicherung behalten).

## Unterteilte Spalten

Eine Spalte hat keinen oder genau zwei **Unterstatus** (etwa «Doing» mit «In Progress» und «Ready»). In der Datei sind das zwei
Zeilen in `columns` mit `parent_id` = ihre Spalte; sie haben Name und WIP-Limite wie eine Spalte. Karten liegen nur in **Bahnen**:
gewöhnlichen Spalten und Unterstatus. Eine unterteilte Spalte trägt selbst keine Karten, ihre Limite gilt für beide Unterstatus
zusammen (beim Wechsel zwischen ihren Unterstatus ändert sich die Summe nicht, darum hält sie ihn nie auf).

Die Ansicht (`board-view.js`) zeichnet eine unterteilte Spalte doppelt so breit: ein Kopf, darunter die zwei Unterstatus
nebeneinander, getrennt durch eine gestrichelte senkrechte Linie. Ziehen, Tastatur (`Alt` + Pfeile gehen von Bahn zu Bahn) und
«Karte hinzufügen» arbeiten auf Bahnen (`[data-lane]`). Überall, wo eine Bahn gewählt wird (Karte verschieben, Karten einer
gelöschten Spalte, Zuordnung bei der Struktur), heisst ein Unterstatus «Spalte › Unterstatus» (`FollowUpRules.leafLabel`).

## Karte: Markdown und Checkliste

Die Beschreibung einer Karte ist Markdown. Der Kartendialog (`dialogs.js`) bettet `NoNotesEditor.create` ein: ohne Text beginnt
er im Schreiben, mit Text in der Vorschau; Personen `@kürzel`, Fragen und Entscheide, Bilder und Verweise `[[…]]` sind aus. Der
Editor speichert nicht selbst: «Speichern» schreibt Titel und Text über `updateCard`; Esc mit Änderungen fragt, bevor etwas
verworfen wird. Eine **Checkliste** ist kein eigenes Feld, sondern steht im Text (`- [ ] Punkt`); in der Vorschau hakt man ab.
`FollowUpRules.checklist(text)` zählt die Punkte (wie `NoNotesTasks`, ohne Zeilen in Codeblöcken), `getBoard` gibt sie je Karte
als `checklist: { total, done }` – das Board zeigt «☑ 2/5», der Vertrag prüft damit.

## Verträge zum Übergang

Jede Bahn (Spalte oder Unterstatus) kann einen Vertrag tragen (`columns.contract`, JSON): `rules` prüft FollowUp selbst
(`description`, `checklist`, `checklist_done`; `FollowUpRules.checkContract`), `confirm` sind freie Punkte, die die Person beim
Verschieben bestätigt. Durchgesetzt wird im Backend: `moveCard` in eine andere Bahn lehnt mit `CONTRACT_…` ab, solange eine Regel
nicht erfüllt ist oder `{ confirmed: true }` fehlt. Die Oberfläche fragt vorher `checkMove` und zeigt, wo etwas zu bestätigen ist,
einen Dialog mit den Punkten (`FollowUpDialogs.moveCard`: ziehen, `Alt` + Pfeile und der Kartendialog gehen alle da durch). Ein
Vertrag gilt für das Hineinschieben, nicht für das Anlegen, und gehört zur Struktur: er wird mit ihr übernommen.

Seit v0.15.0 (Schema 8) gelten vorwärts die Verträge aller Spalten bis zum Ziel, auch der übersprungenen (Backlog → Umsetzung
verlangt den Vertrag von «Bereit» mit); rückwärts nur der des Ziels. «Nicht überspringen» und «nicht rückwärts» fragt nur die
Zielspalte. Eine Ausstiegsspalte (`columns.is_exit`, z. B. «Abgebrochen»; ein Unterstatus folgt seiner Spalte) verlangt nur ihren
eigenen Vertrag. `contractCheck` liefert die Stationen als `steps`; der Dialog gruppiert die Punkte zum Bestätigen je Spalte.
Ein Agent, der anlegt, wird geprüft, als käme die Karte von ganz links.

## Das eigene Kanban bauen

`packages/core/templates.js` liefert fünf Strukturen (`list`, in der Sprache der Oberfläche) und den Board-Check (`review(board)`
→ Hinweise mit Kennung: `OVER`, `NO_DONE`, `NO_WIP`, `SPLIT`, `NO_CONTRACT` …; reine Funktion). Eine mitgelieferte Struktur geht
denselben Weg wie die eines anderen Boards (Zuordnung, `applyStructure`). `shell.downloadStructure()` schreibt das offene Board
ohne Karten in eine Datei, die sich als Vorlage weitergeben lässt.

## Termine, Personen, Bahnen quer

Eine Karte hat wahlweise einen Termin (`cards.due_date`) und ist Personen zugeteilt (`people`, `card_people`).
`FollowUpRules.dueState(termin, heute, erledigt)` sagt, wie dringend er ist (`overdue`, `today`, `soon`, `later`; in einer
Erledigt-Spalte `done`); «heute» ist das Datum des Geräts.

**Bahnen** (`swimlanes`, `cards.swimlane_id`) sind Zeilen quer über alle Spalten. Hat das Board welche, zeichnet `board-view.js` ein
Raster statt nebeneinander stehender Spalten: das Board ist ein CSS-Grid mit einer Rasterspalte je Bahn der Spalten und je Bahn quer
zwei Zeilen (Titel, Felder); jede Spalte ist ein Element über alle Zeilen mit `subgrid`, so bleiben Kopf, Rahmen und Ziehen der
Spalte wie ohne Bahnen, und die Felder einer Bahn stehen in allen Spalten auf einer Höhe. Karten ohne Bahn stehen in der letzten
Zeile «Ohne Bahn». Ein Feld trägt `data-lane` (Spalte oder Unterstatus) und `data-swimlane`. Limiten zählen je Spalte über alle
Bahnen; die Stelle einer Karte zählt unter den Karten ihrer Spalte in derselben Bahn (`moveCard` mit `swimlaneId`, `beforeId`).
Bahnen gehören nicht zur Struktur.

Seit v0.6.0 ist eine Bahn eine **Serviceklasse**: Sie trägt eine Farbe, eine eigene Limite (`wip_limit`: Karten «in Arbeit»),
`ignores_wip` (ihre Karten zählen nicht gegen Spaltenlimiten), `due_warn_days` und einen eigenen Vertrag (`contract`), dessen
Regeln je «ab Spalte» gelten (`from`). `db.js` prüft ihn in `contractCheck` zusammen mit dem Vertrag der Spalte, wenn eine Karte
die Spalte oder die Bahn wechselt. «In Arbeit» (`workLaneIds`) sind alle Spalten ausser der ersten und den Erledigt-Spalten; darauf
beziehen sich die Limite der Bahn, die Limite je Person (`meta.person_wip`) und das Alter einer Karte (`cards.entered_at`,
`meta.aging_days`). `meta.swimlanes_off` schaltet die Bahnen als Ganzes aus: das Board zeichnet eine Zeile, Regeln und Limiten der
Bahnen ruhen, die Zuteilung bleibt.

## Prioritäten, Farben, Darstellung, Erweiterungen

Eine Karte hat eine **Priorität** (`cards.priority`: `critical`, `high`, `normal`, `low`), kann **blockiert** sein
(`cards.blocked`: der Grund) und eine **Farbe** tragen (`cards.color`). `FollowUpRules.cardColor(card, board)` sagt, welche Farbe
sie zeigt: die eigene oder eine aus Bahn, Priorität oder Person (`meta.card_colors`).

Farben sind Daten, das Stylesheet dazu entsteht zur Laufzeit: `packages/core/colors.js` (`FollowUpColors`, ohne Dokument) kennt
die Grundfarben beider Fassungen, die 16 Füllungen der Karten, rechnet Kontraste (WCAG) und schreibt CSS; `packages/ui/theme.js`
(`FollowUpTheme`) setzt `data-theme="light|dark"` am Wurzelelement und das Stylesheet `#followupTheme` aus drei Teilen:
Grundfarben, Hauptfarbe des Boards (`meta.accent`, aus der Palette des Kerns `NoNotesPalette`), gewähltes Theme. Elemente tragen
nur Kennungen (`data-color` an Spalten und Bahnen, `data-card-color` an Karten und Kürzeln); `board.css` benutzt die Variablen
`--c-accent`, `--c-ink`, `--c-tint` und `--card-fill`. Die Schrift einer farbigen Karte bleibt `--text`, blasse Angaben sind
dunkler gemischt. Fassung, Theme und eingeschaltete Erweiterungen gelten je Browser (`localStorage`), nicht je Board.
Bewegt ein Theme seinen Hintergrund (`motion`), legt `packages/ui/motion.js` (`FollowUpMotion`) eine feste Ebene `.board-motion`
genau hinter das Board und macht das Board durchsichtig (`board-moving`); Ebenen aus CSS laufen mit der Web Animations API,
gezeichnete auf einem Canvas. Der Schalter «Bewegung» gilt je Browser (`followup.theme.motion`), ohne Wahl folgt er
`prefers-reduced-motion`; beim Drucken ist die Ebene weg. Die Werte eines Themes sind sein Standard; eigene Werte aus
«Bewegung anpassen…» (`followup.theme.motion.params`, nur Schlüssel aus `controls`) liegen darüber. Ein Theme mit `crash`
(`packages/ui/crash.js`, von `theme.js` beim Wählen gestellt) zeigt zu einer zufälligen Zeit einen blauen Bildschirm über allem
(`inert` auf dem Rest, Tasten bis auf Neuladen abgefangen); solange ein Dialog offen ist, ein Feld den Fokus hat oder gezogen
wird, wartet er.

**Erweiterungen** (`docs/PLUGINS.md`): `packages/core/plugins.js` (Kopie des Kerns) lädt Skripte aus `plugins/`; `app.js` gibt
jeder einen kleinen Kontext (Themes, Ereignisse, `getBoard`, `notify`). Die 53 Themes sind die Erweiterung `plugins/themes.js`;
jedes Theme wird beim Anbieten geprüft (`validateTheme`: nur Hex-Farben, Hintergrund nur aus Verläufen und eingebettetem SVG,
Lesbarkeit).

**Tags** (seit v0.7.0; `tags`, `card_tags`) sind Stichworte des Boards mit Name und Farbe (eine der 16 Kartenfarben), beliebig
viele je Karte. Die Karte zeigt sie als Marken über dem Text; Filter, Suche, Export und Verlauf kennen sie, und «Karten
einfärben nach Tag» nimmt den ersten farbigen Tag.

## Suche und Filter

Die Leiste über dem Board hält den Filter `{ q, person, due }` in `app.js` (nur in der Seite, nicht in der Datei).
`FollowUpRules.matchCard` entscheidet je Karte; die Ansicht zeichnet nur passende Karten, Zähler und Limiten rechnen mit allen. Weil
ausgeblendete Karten fehlen, nennt die Ansicht beim Verschieben die Karte, vor die es geht (`beforeId`), keine Stelle. Der Druck
nimmt denselben Filter, der Export nicht.

## Verlauf

Jede ändernde Funktion in `db.js` schreibt in derselben Transaktion eine Zeile nach `history` (`log`: Kennung wie `card.move`,
Karte mit Titel, Angaben als JSON, Zeitpunkt, «Dein Name» aus `shell.author()`). Die Tabelle hält die letzten 5000 Zeilen. Den Satz
bildet die Oberfläche (`HISTORY_TEXT` in `dialogs.js`), so liest sich ein Verlauf in jeder Sprache. Umordnen innerhalb einer Spalte
steht nicht darin.

## Drucken und Export

`print.js` baut aus dem Board ein Dokument in `#printRoot` (Spalten als Abschnitte, je Karte Titel und Angaben, wahlweise die
Beschreibung, gezeichnet von `NoNotesMarkdown`) und ruft `window.print()`; `@media print` zeigt nur dieses Dokument. `Ctrl+P` geht
denselben Weg. `packages/core/export.js` macht aus dem Board Markdown und CSV (Strichpunkt, UTF-8 mit Marke, Datum `JJJJ-MM-TT`);
die Hülle lädt den Text herunter (`downloadText`).

Der **CSV-Import** geht den umgekehrten Weg: die Hülle liest die Datei (`readTextFile`), `FollowUpExport.fromCsv` macht daraus
Zeilen (Überschriften wie im Export, deutsch oder in der Sprache der Oberfläche; Strichpunkt, Komma oder Tab), und das Backend
übernimmt sie mit `importCards` – alles in einer Transaktion, jede Zeile als Sicherungspunkt (`transaction` innerhalb einer
Transaktion), damit eine Zeile, die gegen eine Regel verstösst, allein wegfällt. `previewImport` tut dasselbe und nimmt alles
zurück: daraus kommt die Vorschau. Die `ID` im Export ist der Anfang der Kennung des Boards und die Nummer der Karte; nur eine ID
dieses Boards ändert eine bestehende Karte.

## KI-Agenten

Der Werkzeugkatalog (`packages/agent/catalog.js`, [AGENTS.md](AGENTS.md)) beschreibt das Board als Werkzeuge und führt sie über
das Backend aus. Zwei Wege benutzen ihn: in der Seite meldet `NoNotesWebMcp` (Kern) ihn beim Agenten des Browsers an
(`attachAgent` in `app.js`, mit `shell.agentBackend()`); auf dem Rechner spricht `agent/followup-mcp.cjs` mit `NoNotesMcp` (Kern)
MCP über die Standardeingabe und arbeitet auf der Board-Datei (lesen bei jeder Änderung von aussen, atomar schreiben unter einer
Sperre).

**Die Regeln des Boards gelten für Agenten hart, und zwar in der Datenschicht.** Das Backend eines Agenten
(`FollowUpBackendLocal.create({ actor: { agent: true, name } })`) ruft jede Funktion in `FollowUpDB.withActor`; `db.js` lehnt
für ihn ab, was einen Vertrag bestätigen (`CONTRACT_AGENT`), umgehen (`CONTRACT_AGENT_CREATE`) oder ändern würde, ebenso
Limiten und Struktur (`humansOnly` → `AGENT_NOT_ALLOWED`). Der Katalog bietet solche Werkzeuge nicht an, kennt kein Feld zum
Bestätigen und erklärt jede Ablehnung so, dass der Agent weiss, was fehlt. Weil die Prüfung nicht im Katalog steht, kann kein
Werkzeug sie vergessen und kein Weg sie auslassen.

## Mehrere Boards

Eine Datei ist weiterhin genau ein Board; die Hülle führt aber mehrere Boards nebeneinander, nach dem Muster der Bereiche von
NoNotes. Jedes Board ist ein Bereich des Browser-Speichers (`storage.js`): eigene Kopie, eigene gemerkte Datei, eigener
Abgleich-Eintrag, eigene Sicherungen. Das erste Board (`main`) behält die bisherigen Schlüssel, weitere liegen unter
`area:<kennung>:…`; das Verzeichnis (`areas`: `{ list: [{ id, name, createdAt }], last }`) nennt sie in ihrer Reihenfolge und
wird erst geschrieben, wenn es ein zweites gibt.

- **Welches Board ein Tab zeigt:** die Adresse (`#b=<kennung>`, auch der Name als Kennung oder die Stelle 1 … 9), sonst der
  Sitzungsspeicher des Tabs, sonst das zuletzt benutzte. Nach einem Wechsel steht die Kennung in der Adresse (`replaceState`);
  `hashchange` wechselt ohne Neuladen. Mit einem einzigen Board bleibt die Adresse leer.
- **Wechsel** (`switchBoard`): das offene Board sichern, das andere lesen (`readArea`, ändert nichts), dann erst tauschen
  (`enter`): Datenbank, Datei, Prüfsummen, Leisten. Was sich nicht öffnen lässt, ersetzt das offene nie. Das Backend bleibt
  dasselbe Objekt (`getDb()`), so arbeiten Oberfläche, Erweiterungen und der Agent des Browsers immer auf dem offenen Board.
- **Neu und Öffnen** legen ein weiteres Board an; eine Datei, die schon ein Board ist (`isSameEntry`), wird angewählt.
- **Tabs:** Nachrichten auf dem Kanal `followup` tragen das Board (`{ type: 'saved', area }`); andere Boards ignorieren sie.
  `{ type: 'boards' }` meldet eine Änderung am Verzeichnis; gibt es das eigene Board nicht mehr, öffnet der Tab das erste.
- **Start:** lässt sich das gewünschte Board nicht öffnen, öffnet sich das nächste, mit einer Leiste, die das nennt.
- **Oberfläche:** der Name des Boards oben ist die Auswahl (alle Boards, «Neues Board…», «Board-Datei öffnen…», «Boards
  verwalten…»). Daneben die Menüleiste: «Board ▾» (das offene Board), «Datei ▾», «Ansicht ▾» und «?».

Das MCP-Programm für den eigenen Rechner dient weiterhin einer Board-Datei je Eintrag.

## Ideensammlung, Kommentare, Arbeit

Eine Spalte ist die **Ideensammlung** (`meta.backlog_column`, `setBacklogColumn`). `db.js` teilt die Spalten in Abschnitte
(`stages`: `backlog` für sie und alles links davon, `work`, `done`) und führt bei jedem Anlegen und Verschieben `cards.started_at`
(zum ersten Mal aus der Ideensammlung) und `cards.finished_at` (in einer Erledigt-Spalte) nach (`noteStage`). Dateien aus der
Zeit davor bekommen beides beim Öffnen oder beim Wählen der Ideensammlung aus dem Verlauf (`backfillStages`).

**Kommentare** (`card_comments`) gibt es ab dem Beginn einer Karte. **Arbeit** (`card_time`: Minuten, Tag, Person, Notiz, der
Kommentar) und die **Schätzung** (`cards.estimate_minutes`) folgen GitLab: `FollowUpRules.parseCommands` liest Zeilen wie
`/protocol 1h 30m 2026-12-01 Review` oder `/estimate 1d 4h`, `parseDuration` und `formatDuration` das Zeitformat (1d = 8h,
1w = 5d). Beides lässt sich je Board ein- und ausschalten (`meta.time_tracking`, `meta.estimates`). **Teilen** (`splitCard`)
macht aus einer Karte 2 bis 20, mit verteilter Schätzung.

**Erinnerungen** (`packages/ui/reminders.js`, `FollowUpReminders`) gehören zum Browser, nicht zum Board: Einstellungen und das
«heute schon gemeldet» liegen in `localStorage`; die Hülle liefert die Karten mit Termin aus allen Boards (`dueCards`), gemeldet
wird über die `Notification`-Schnittstelle des Browsers oder als Leiste. «Das bin ich» (Board-Einstellungen, sobald es Personen
gibt) hält die Hülle je Browser und Board in `localStorage` (`me()`/`setMe()`); `dueCards` gibt dafür `peopleIds` und `me` mit,
und aus einem Board mit dieser Wahl kommen nur die Karten dieser Person und Karten ohne Person.

Kennzahlen sind vorbereitet, nicht gebaut: `docs/plan/metrics.md`.

## Verbindungsstabilität

Eine Board-Datei liegt oft auf einem Netzlaufwerk oder in einem synchronisierten Ordner. Was NoNotes (4.4.0, 4.6.0) und
SteeringBoard (NW2) dafür tun, gilt auch hier:

- **Zeitgrenze auf jedem Aufruf an einer Datei** (`storage.js`: `timed`, 8 s; `FILE_TIMEOUT`). Nach einem Netzwechsel hängt eine
  Verbindung ohne Fehler; ohne Grenze stünden Start und Speichern still. Eine Datei hat höchstens einen Schreibvorgang (`FILE_BUSY`).
- **Die Kopie im Browser zuerst.** Jede Änderung liegt nach 600 ms in der Kopie, erst dann geht sie in die Datei. Antwortet die
  Datei nicht, arbeitet man in der Kopie weiter.
- **Stilles Wiederholen** (`saveFailed`): ein gescheitertes Speichern wird nach 0.5, 1, 2, 4 und 8 s wiederholt, ohne Leiste;
  danach sagt eine ruhige Leiste, dass es noch nicht in der Datei steht, und es geht alle 30 s weiter («Jetzt erneut versuchen»,
  «Kopie herunterladen»). Auch das Ereignis `online` löst einen Versuch aus.
- **Von selbst wieder verbinden** (`autoReconnect`): eine freigegebene Datei, die beim Start nicht antwortet, hält den Start nicht
  auf; das Board öffnet sich aus der Kopie, und alle 15 s sowie bei Fokus und `online` wird wieder gefragt. Gelingt es, wird
  abgeglichen wie beim Start: ist nur die Kopie voraus, kommt sie in die Datei; wurde auch die Datei geändert, wird gefragt.
- **Nie blind überschreiben:** vor jedem Schreiben wird die Datei gelesen und verglichen; lässt sie sich nicht lesen, wird nicht
  geschrieben.
- **Ein Ergebnis gilt nur dem Board, für das es begonnen wurde.** Lesen und Schreiben dauern; wechselt inzwischen das Board,
  wird das späte Ergebnis verworfen (`stale` in `checkExternal`, `reloadFromCopy`, `writeFile`, `tryReconnect`).
- **Rollende Sicherung** (`rollingBackup`): der gespeicherte Stand vor dem ersten Überschreiben nach dem Öffnen und danach
  höchstens alle 30 Minuten, je Board höchstens fünf.
- **Halt bei Massenverlust** (`massLoss`): wären von mindestens drei gespeicherten Karten weniger als ein Viertel übrig, wird
  erst nach einer Entscheidung gespeichert («Gespeicherten Stand laden», «Trotzdem speichern»).

Nicht übernommen: das Zusammenführen zweier Fassungen (NoNotes führt Notizen, SteeringBoard Zeilen und Texte zusammen); bei
einem Konflikt wählt man hier eine der beiden Fassungen, die andere bleibt als Sicherung. Ebenso nicht der Stoppschirm mit
mehreren Auswegen und der schnelle Nur-Lesen-Start mit Ladeanzeige.

## Hülle: Speichern und Datensicherheit

Die Hülle (`FollowUpLocalShell`) sichert 600 ms nach der letzten Änderung:

1. in die **Browser-Kopie** (IndexedDB, mit Abgleich-Eintrag `{ fileHash, mirrorHash, dirty }` in derselben Transaktion),
2. falls verbunden, in die **Datei**. Davor liest sie die Datei und vergleicht ihre Prüfsumme mit dem Stand, den diese Seite
   zuletzt gelesen oder geschrieben hat. Ist sie anders, wird nicht geschrieben: die Leiste «von aussen geändert» lässt wählen
   zwischen «Datei laden» (die eigene Fassung bleibt als Sicherung) und «Meine Fassung speichern» (der Stand der Datei bleibt als
   Sicherung).

Ohne eigene offene Änderungen wird eine von aussen geänderte Datei still neu geladen (beim Fokus und alle 4 s). Eine Datei, die
sich nicht öffnen lässt (kein SQLite, kein FollowUp-Board, neueres Schema), ersetzt nie das offene Board; lässt sich die
Browser-Kopie beim Start nicht öffnen, stoppt die Seite, ohne etwas zu schreiben. Nach dem Neustart braucht der Browser einen
Klick, um wieder in die Datei zu schreiben (Leiste «Mit Datei verbinden»); bis dahin liegen Änderungen in der Browser-Kopie und
kommen danach in die Datei. Mehrere Tabs gleichen sich über `BroadcastChannel` ab (der zuletzt gespeicherte Stand gilt).

Browser ohne File System Access API (Firefox, Safari) arbeiten mit der Browser-Kopie, «Kopie herunterladen» und «Board-Datei
öffnen…» über ein gewöhnliches Dateifeld.

## Struktur übernehmen

Die Struktur eines Boards sind seine Spalten ohne Karten (Name, Limite, Erledigt-Spalte, Unterstatus mit Name und Limite) und
der Umgang mit Limiten. Zugeordnet werden Bahnen: jede bestehende Bahn bekommt eine Bahn der neuen Struktur.

1. Die Hülle liest die andere Board-Datei über ein Dateifeld (`readStructureFile`): nur lesen, in jedem Browser.
2. Hat das offene Board Spalten, zeigt `dialogs.js` die Zuordnung: je bestehende Spalte eine Auswahl der neuen Spalten,
   vorbelegt (`FollowUpRules.suggestMapping`: gleicher Name, sonst dieselbe Stelle), mit Vorschau (`previewMapping`: Karten je
   neue Spalte, überfüllte Spalten rot).
3. `applyStructure(structure, mapping)` ersetzt in einer Transaktion die Spalten und hängt die Karten um. Ohne vollständige
   Zuordnung geschieht nichts.

## Bau

`tools/build.cjs` kopiert die Dateien nach `dist/FollowUp` und schreibt die Verweise der Vorlage auf die flache Struktur um
(`js/`, `js/nonotes/`, `css/`, `lang/`, `vendor/sql.js/`). Es wird nichts übersetzt oder gebündelt. Die Tests laufen gegen
dieses Ergebnis über `file://`.

`tools/package.cjs` baut und packt den Inhalt des Ergebnisses (ohne Ordner darum) in `dist/FollowUp-<Version>.zip`; das ZIP schreibt das
Skript selbst (zlib aus Node), ohne fremdes Programm. Der Workflow «Paketieren» ruft dasselbe Skript bei einem Tag `v*` oder von
Hand auf und hängt das ZIP an das GitHub-Release (README, Abschnitt «Release»).
