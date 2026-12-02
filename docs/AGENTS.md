# KI-Agenten: Werkzeuge für den Agenten des Browsers, Claude Code, Copilot und andere

FollowUp beschreibt sein Board als **Werkzeuge für Agenten**: «Übersicht», «Karten suchen», «Karte verschieben», «Punkt abhaken».
Ein Agent, der Werkzeuge aufrufen kann, liest und bearbeitet damit das Board, ohne die Oberfläche zu bedienen. Der Standard dafür
heisst MCP (Model Context Protocol); im Browser heisst die dazugehörige Schnittstelle WebMCP. Die Technik kommt aus dem
NoNotes-Kern (`webmcp.js`, `protocol.js`), der Werkzeugkatalog ist der von FollowUp (`packages/agent/catalog.js`).

## Zwei Wege, ein Katalog

| Weg | Für wen | Stand |
| --- | --- | --- |
| **WebMCP in der Seite** | den Agenten des Browsers (zum Beispiel Gemini in Chrome, Copilot in Edge) | gebaut und getestet gegen einen Nachbau der Schnittstelle (`document.modelContext.registerTool`). Kennt der Browser WebMCP, meldet die Seite ihre Werkzeuge beim Start an; die Statusleiste zeigt «Agent: 16 Werkzeuge». Ohne WebMCP im Browser passiert nichts. Gegen einen echten Browser-Agenten ist es nicht geprüft. |
| **Programm auf dem eigenen Rechner** (`agent/followup-mcp.cjs`) | Agenten, die lokale Programme starten: Claude Code, VS Code mit GitHub Copilot, Claude Desktop, Copilot CLI | gebaut und getestet (MCP über Standardeingabe und -ausgabe). Arbeitet auf derselben Board-Datei wie die App. Braucht Node 18 oder neuer. |

Beide benutzen denselben Katalog über die Backend-Schnittstelle (`docs/BACKEND.md`). Was ein Agent im Browser kann, kann er über
das Programm auch – und umgekehrt nicht mehr.

## Die Regeln des Boards gelten für Agenten hart

Ein Agent arbeitet mit Karten. Die Regeln des Boards gehören den Menschen, denen es gehört. Das setzt nicht der Katalog durch,
sondern die Datenschicht (`packages/data/db.js`, `withActor`): der Katalog bekommt das Backend eines Agenten, und für dieses
Backend lehnt jede betroffene Funktion ab. Es gibt für einen Agenten keinen anderen Weg an die Daten.

| Was | Für einen Agenten |
| --- | --- |
| Karte in eine Spalte mit **Vertrag** schieben | Die geprüften Regeln (Beschreibung, Checkliste, Checkliste erledigt) müssen erfüllt sein, wie in der App. Der Agent kann sie erfüllen (`update_card`, `check_item`) und es wieder versuchen. |
| Vertrag mit **Punkten zum Bestätigen** («Abgenommen») | Immer abgelehnt (`CONTRACT_AGENT`): diese Punkte bestätigt ein Mensch. Es gibt kein Feld, mit dem der Agent sie bestätigen könnte; die Karte schiebt ein Mensch in der App. |
| Karte **anlegen** in einer Spalte mit Vertrag | Abgelehnt (`CONTRACT_AGENT_CREATE`): sonst käme er mit «löschen und im Ziel neu anlegen» am Vertrag vorbei. Er legt sie in einer Spalte ohne Vertrag an und verschiebt sie. |
| Vertrag ändern oder entfernen, WIP-Limite ändern, Umgang mit Limiten ändern | Abgelehnt (`AGENT_NOT_ALLOWED`). |
| Spalte unterteilen, Unterteilung aufheben, Spalte löschen, Struktur übernehmen | Abgelehnt (`AGENT_NOT_ALLOWED`): dabei wandern Karten ohne Prüfung des Vertrags. |
| **WIP-Limite** im Modus «durchsetzen» | Gilt wie in der App (`WIP_LIMIT`), ebenso die Limite einer Bahn quer (`SWIMLANE_WIP`) und die Limite je Person (`PERSON_WIP`). |
| **Regeln einer Bahn quer** (Serviceklasse: mindestens N Personen, Termin gesetzt, Termin nicht vergangen oder N Tage voraus, Mindestpriorität, keine Spalte überspringen, nicht zurück) | Gelten wie der Vertrag der Spalte (`CONTRACT_PEOPLE`, `CONTRACT_DUE`, `CONTRACT_DUE_PAST`, `CONTRACT_DUE_DAYS`, `CONTRACT_PRIORITY`, `CONTRACT_NO_SKIP`, `CONTRACT_NO_BACKWARD`). Der Agent kann sie erfüllen (Personen zuteilen, Termin setzen); die Meldung nennt die Bahn. |
| Karte aus einer Bahn mit Regeln **herausnehmen** oder in eine andere legen | Abgelehnt (`AGENT_NOT_ALLOWED`): die Bahn ist die Klasse der Karte; wer sie wechselt, wählt die Regeln. |
| Karte **anlegen**, wo der Vertrag einer Bahn gilt | Abgelehnt (`CONTRACT_AGENT_CREATE`), wie bei einer Spalte mit Vertrag. Links von der Spalte, ab der die Regel gilt, geht es. |
| Regeln oder Limiten einer Bahn ändern, Bahn löschen, Bahnen aus- oder einschalten, Einstellungen des Boards (Limite je Person, Farben) | Abgelehnt (`AGENT_NOT_ALLOWED`). Name und Farbe einer Bahn sind keine Regel. |

Eine Ablehnung ist so formuliert, dass der Agent sie versteht und weiss, was er tun kann. Beispiel, `move_card` in «Erledigt»
(Vertrag: Checkliste erledigt, «Abgenommen»):

```
Error (CONTRACT_CHECKLIST_DONE): The card cannot be moved into "Erledigt": the transition contract is not met.
Not met: all checklist items must be done. Fix the card (update_card, append_to_card, check_item) and try again.
After that, the contract also has items that only a person can confirm: "Abgenommen". An agent cannot confirm them and there is
no way around it: tell the user which items are open and ask them to move the card in the FollowUp app.
```

Dazu strukturiert: `{ error: { code, message, lane, lane_id, unmet_rules: [{ rule, meaning }], items_a_person_must_confirm: […],
can_agent_resolve } }`. Die Anleitung, die der Katalog jedem Agenten mitgibt (`FollowUpAgent.INSTRUCTIONS`), sagt dasselbe vorab.

Im **Verlauf** steht jede Änderung eines Agenten als «<Dein Name> (Agent)» (ohne Namen «Agent»).

## Die Werkzeuge

Namen und Beschreibungen sind Englisch, weil Agenten sie lesen. Inhalte bleiben, wie sie auf dem Board stehen.

| Werkzeug | Tut |
| --- | --- |
| `get_overview` | Board, Bahnen (Spalten und Unterstatus) mit `lane_id`, Zahl der Karten, Limiten und Verträgen; Personen (mit Karten in Arbeit, Limite je Person) und Bahnen quer mit ihren Kennungen, Regeln und Limiten (und ob sie eingeschaltet sind); Zahl der überfälligen Karten |
| `list_cards` | Karten, gefiltert nach Text (Titel, Beschreibung, Personen), Bahn, Person, Tag, Bahn quer, Termin (`overdue`, `today`, `week`, `has`, `none`), Priorität, «blockiert» |
| `get_card` | eine Karte mit Beschreibung (Markdown), den Punkten der Checkliste mit Nummer, Termin, Personen, Bahn quer, `updated_at` |
| `get_history` | der Verlauf des Boards oder einer Karte |
| `review_board` | der Board-Check: Hinweise zum Aufbau |
| `export_board` | das Board als Markdown oder CSV |
| `create_card` | neue Karte zuunterst in einer Bahn, in der kein Vertrag gilt; mit Beschreibung, Termin, Personen, Tags, Bahn quer, Priorität, Farbe |
| `update_card` | Titel, Beschreibung, Termin, Personen, Tags, Priorität, blockiert (mit Grund), Farbe, Bahn quer; `base_updated_at` gegen gleichzeitige Änderungen (`CARD_CONFLICT`) |
| `append_to_card` | Text an die Beschreibung anhängen (der sicherste Schreibweg) |
| `check_item` | einen Punkt der Checkliste abhaken oder wieder öffnen |
| `move_card` | Karte in eine Bahn (und Bahn quer) schieben, ans Ende oder vor eine Karte; Limite und Vertrag gelten |
| `delete_card` | Karte löschen (als «destruktiv» markiert: ein Browser-Agent fragt nach) |
| `create_column`, `rename_lane` | neue Spalte ohne Limite und Vertrag; Spalte oder Unterstatus umbenennen |
| `add_comment` | Kommentar zu einer begonnenen Karte; Zeilen `/protocol 1h 30m [Datum] [Was]` (auch `/spend`) erfassen Arbeit, `/estimate 1d` setzt die Schätzung (wo das Board sie hat) |
| `split_card` | Karte in 2 bis 20 Karten teilen, mit Titeln; die Schätzung wird verteilt (nicht, wo ein Vertrag gilt) |
| `create_person`, `create_tag`, `create_swimlane` | Person, Tag (mit Farbe) oder Bahn quer anlegen |

Dazu zwei **Ressourcen**: `followup://overview` und `followup://card/<id>` (die Karte als Markdown).

Jedes Werkzeug prüft seine Eingaben gegen ein Schema und meldet Fehler als Ergebnis (`isError`), nie als Absturz; unbekannte Felder
werden abgelehnt, Zahlen als Text («12») verstanden. Nicht angeboten sind: Dateien öffnen oder verbinden, ein neues Board,
Sicherungen, Drucken, Personen und Bahnen löschen.

## Das Programm für den eigenen Rechner

```bash
node agent/followup-mcp.cjs --config "C:\Boards\Projekt.sqlite"
```

zeigt die Einträge für Claude Code, VS Code, Claude Desktop und Copilot CLI zum Kopieren. Der Agent startet das Programm selbst:

```bash
node agent/followup-mcp.cjs --file <Board-Datei> [--author <Name>] [--read-only] [--create] [--verbose]
```

- `--file`: die Board-Datei («Datei ▾ › Board-Datei anlegen…»). Ein Board ist eine Datei; für ein weiteres Board ein weiterer
  Eintrag beim Agenten.
- `--author`: dein Name; im Verlauf steht dann «<Name> (Agent)».
- `--read-only`: nur die lesenden Werkzeuge. `--create`: legt ein leeres Board an, wenn die Datei fehlt.

Die App darf dieselbe Datei offen haben. Vor jedem Aufruf prüft das Programm, ob die Datei sich geändert hat, und liest sie neu;
nach einer Änderung schreibt es sie atomar (temporäre Datei, umbenennen) unter einer Sperre (`<Datei>.lock`). Die App merkt die
Änderung von aussen und lädt sie nach; hat sie selbst gerade Ungespeichertes, fragt sie, welche Fassung gilt. Ein abgelehnter
Aufruf schreibt nichts. Alle Meldungen gehen auf die Fehlerausgabe, auf der Standardausgabe stehen nur MCP-Antworten.

Das Programm braucht nur den Ordner der App (`js/`, `vendor/`): es lädt dieselbe Datenschicht wie die Seite.

## Für Entwickler

- Katalog: `FollowUpAgent.create(backend, { readOnly, now })` → `list()`, `call(name, input)`, `resources()`, `readResource(uri)`.
  Das Backend muss das eines Agenten sein: `FollowUpBackendLocal.create({ getDb, onChange, actor: { agent: true, name } })`; in der
  Seite gibt es `shell.agentBackend()`.
- Ein neues Werkzeug ist ein Eintrag in `TOOLS`. Ändert es etwas, das eine Regel des Boards berührt, gehört die Prüfung in
  `db.js` (`humansOnly`, `isAgent`), nicht in den Katalog.
- Tests: `test/core.cjs` («Agent: …», «MCP-Programm …») und `test/app.cjs` («WebMCP …»).
