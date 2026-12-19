# FollowUp

FollowUp ist ein Kanban-basiertes Task-Verwaltungssystem: von der einfachsten Todo-Liste bis zur Projektverwaltung mit
WIP-Limiten. Es läuft als **eine lokale HTML-Seite** im Browser und speichert **ein Board je SQLite-Datei** auf dem eigenen
Gerät. Kein Server, keine Installation, nichts verlässt das Gerät.

Technisch steht FollowUp auf derselben Grundlage wie SteeringBoard und NoNotes: reines HTML, CSS und JavaScript ohne Framework
und ohne Bündler, SQLite über sql.js, der NoNotes-Kern als Git-Submodul.

## Stand: v0.18.0

- **Board, Spalten, Karten:** Spalten anlegen, benennen, ordnen (Menü oder ziehen), löschen; Karten im Feld unten in der Spalte
  anlegen (Titel, Enter), öffnen, beschreiben, mit der Maus ziehen oder mit `Alt` + Pfeilen verschieben.
- **Unterteilte Spalten:** eine Spalte lässt sich in zwei Unterstatus teilen (etwa «Doing» in «In Progress» und «Ready»). Sie
  stehen nebeneinander unter dem Kopf der Spalte, getrennt durch eine gestrichelte Linie, und verhalten sich wie Spalten; jeder
  kann eine eigene WIP-Limite haben oder keine, die Limite der Spalte gilt für beide zusammen.
- **Karten mit Markdown und Checkliste:** die Beschreibung schreibt man im Editor von NoNotes (Toolleiste, Vorschau, Tabellen,
  Hervorheben). Eine Checkliste steht direkt im Text (`- [ ] Punkt`), wird in der Vorschau abgehakt, und die Karte zeigt auf dem
  Board den Stand (☑ 2/5).
- **Termine und Personen:** eine Karte kann einen Termin haben (überfällig wird rot, ausser in einer Erledigt-Spalte) und einer
  oder mehreren Personen des Boards zugeteilt sein; die Karte zeigt Termin und Kürzel.
- **Bahnen quer (Swimlanes):** das Board als Raster, je Bahn eine Zeile über alle Spalten (je Projekt, Kunde, Dringlichkeit);
  Karten zieht man von Bahn zu Bahn wie von Spalte zu Spalte.
- **Prioritäten:** vier feste Stufen (Kritisch, Hoch, Normal, Niedrig), auf der Karte als Zeichen und Balken, im Filter, im
  Export; «Nach Priorität ordnen» je Spalte. Dazu **blockiert** mit Grund und das **Alter** einer Karte in ihrer Spalte.
- **Regeln und Limiten je Bahn (Serviceklassen):** eine Bahn trägt eigene Regeln zusätzlich zum Vertrag der Spalte, jede ab
  einer gewählten Spalte – in «Expedite» mindestens zwei Personen, in «Fixer Termin» ein Termin; dazu Termin nicht vergangen
  oder N Tage voraus, Mindestpriorität, keine Spalte überspringen, nicht zurück. Eine Bahn kann eine eigene Limite haben, von
  den Spaltenlimiten ausgenommen sein und früher vor dem Termin warnen; das Board kennt eine Limite je Person. Bahnen lassen
  sich als Ganzes ausschalten und wieder einschalten.
- **Farben:** Hauptfarbe des Boards (die acht Farben von NoNotes), Farbe je Spalte und Bahn, sechzehn Kartenfarben – von Hand
  oder nach Bahn, Priorität, Person. Die Schrift behält ihre Farbe; der Kontrast jeder Farbe ist geprüft.
- **Darstellung und Themes:** Hell, Dunkel oder wie das System; 53 Themes mit Hintergrund für das Board. Die Themes sind eine
  **Erweiterung**, die sich ausschalten lässt; eigene Erweiterungen und Themes beschreibt [docs/PLUGINS.md](docs/PLUGINS.md). Die Erweiterung
  «Theme-Wechsler» wechselt in einem Intervall zwischen Themes und blendet weich über; Knöpfe unten rechts über der Statusleiste wechseln von Hand, halten an und zeigen den Namen des Themes mit der verbleibenden Zeit.
  Sechzehn Themes bewegen Teile ihres Hintergrunds langsam; «Bewegung anpassen…» unter «Darstellung» stellt Tempo und Art je Theme
  selbst ein, der Haken «Bewegung» schaltet alles aus. Retro-Desktop stürzt irgendwann zum Spass ab (ein blauer Bildschirm wie 1992,
  nie über offenem Text); Neuladen der Seite hilft.
- **Ideensammlung, Kommentare, Arbeit:** eine Spalte ist der Backlog; jede Karte hält fest, wann sie daraus gezogen und wann sie
  abgeschlossen wurde. Begonnene Karten lassen sich kommentieren; je Board einschaltbar sind Zeiterfassung («Arbeit
  protokollieren», auch `/protocol 1h 30m` im Kommentar wie bei GitLab) und Zeitschätzungen. Eine Karte lässt sich in 2 oder N
  Karten teilen, die Schätzung wird verteilt.
- **Erinnerungen:** an fällige Karten, je Browser und Person, wie viele Tage im Voraus; als Mitteilung des Systems oder Leiste. Mit «Das bin ich» (Board-Einstellungen) wählst du, welche Person des Boards du bist; dann kommen aus diesem Board nur deine Karten und Karten ohne Person.
- **Tags:** Stichworte des Boards mit Farbe, beliebig viele je Karte; im Dialog der Karte ankreuzen oder gleich neu anlegen,
  auf der Karte sichtbar, im Filter, in Suche, Export und Verlauf; Karten lassen sich nach Tag einfärben.
- **Suche und Filter:** die Leiste über dem Board sucht in Titel, Beschreibung, Personen und Tags und filtert nach Person, Tag,
  Termin, Priorität und «blockiert».
- **Verlauf:** was sich auf dem Board und an jeder Karte geändert hat, mit «Dein Name»; er liegt in der Board-Datei.
- **Drucken und Export:** das Board als Dokument nach Spalten (wahlweise mit Beschreibungen, so wie der Filter es zeigt), als
  Markdown-Datei oder als Tabelle (CSV). **CSV-Import** mit Vorschau und Beispiel-CSV: neue Karten, und Zeilen mit der ID aus dem
  Export ändern ihre Karte (auch die Spalte); fehlende Spalten, Personen, Tags und Bahnen werden angelegt.
- **Tastatur beim Anlegen:** `Shift+Enter` legt die Karte an und öffnet sie zum Beschreiben; `Shift+Tab`/`Tab` führen aus dem
  Feld zu den Karten, weiter mit den Pfeilen.
- **KI-Agenten:** das Board als Werkzeuge für Agenten – für den Agenten des Browsers (WebMCP) direkt in der Seite und für
  Agenten auf dem eigenen Rechner (Claude Code, VS Code mit Copilot, Claude Desktop) über `agent/followup-mcp.cjs` auf der
  Board-Datei. Verträge, Limiten und die Struktur gelten für Agenten hart: sie können sie weder bestätigen noch ändern noch
  umgehen. Beschreibung: [docs/AGENTS.md](docs/AGENTS.md).
- **Verträge zum Übergang:** je Spalte oder Unterstatus, was eine Karte erfüllen muss, um hineinzukommen. FollowUp prüft
  Beschreibung und Checkliste selbst; weitere Punkte (Definition of Ready, Definition of Done) bestätigt, wer die Karte schiebt.
  Ohne erfüllten Vertrag bleibt die Karte, wo sie ist. Wer Spalten überspringt, erfüllt auch deren Verträge; eine Spalte
  «Ausstieg» (z. B. «Abgebrochen») verlangt nur ihren eigenen.
- **Hilfen zum Bau des eigenen Kanbans:** fünf mitgelieferte Strukturen von der Todo-Liste bis zum Team-Board mit Puffern,
  Limiten und Verträgen; «Board prüfen…» mit Hinweisen zum Aufbau; «Struktur ohne Karten herunterladen» als Vorlage zum Weitergeben.
- **WIP-Limiten** je Spalte: der Spaltenkopf zeigt Stand und Limite, eine überfüllte Spalte wird rot. Je Board wählbar:
  *hinweisen* oder *durchsetzen* (in eine volle Spalte kommt keine Karte).
- **Mehrere Boards:** der Name des Boards oben ist die Auswahl: zwischen Boards wechseln, ein neues anlegen, eine Board-Datei
  dazu öffnen, die Liste verwalten. Jedes Board hat seine eigene Datei und seine eigenen Sicherungen; jeder Tab zeigt sein
  eigenes Board (`#b=…` in der Adresse). Die Menüleiste teilt die Befehle in «Board ▾», «Datei ▾» und «Ansicht ▾».
- **Stabil auch auf dem Netzlaufwerk:** antwortet die Datei nicht, arbeitet man in der Kopie im Browser weiter; das Speichern
  wird still wiederholt und die Datei von selbst wieder verbunden. Dazu eine rollende Sicherung und ein Halt, bevor fast alle
  Karten auf einmal verschwinden. `Alt` + `1` … `9` wechselt das Board.
- **Ein Board je Datei:** «Datei ▾ › Board-Datei anlegen…» legt die `.sqlite`-Datei an; danach schreibt FollowUp jede Änderung
  hinein (Chrome, Edge). Zusätzlich liegt das offene Board als Kopie im Browser. Ändert ein anderes Programm die Datei, wird neu
  geladen; bei gleichzeitigen eigenen Änderungen wird gefragt, nie ungefragt überschrieben.
- **Struktur eines anderen Boards übernehmen:** Spalten samt Unterstatus, Limiten, Verträge und der Umgang mit Limiten kommen aus einer anderen Board-Datei,
  **ohne deren Karten**. Hat das eigene Board schon Spalten, wird jede bestehende Spalte (und jeder Unterstatus) einer neuen zugeordnet; dorthin kommen
  ihre Karten. Ohne vollständige Zuordnung wird nichts übernommen, keine Karte geht verloren. Auch ein neues Board kann so
  beginnen («Datei ▾ › Neues Board…»).
- **Schlüssel der Karten:** jede Karte hat einen Schlüssel aus Kürzel und Nummer (`FU-12`), das Kürzel steht in den
  Board-Einstellungen. «Link kopieren» im Dialog der Karte gibt einen Link, der das Board öffnet und die Karte gleich dazu.
- **Einbetten:** andere Anwendungen setzen die Board-Ansicht mit `FollowUpEmbed.mount(…)` in ihre Seite und liefern die Daten
  selbst; Inhalt der Karten, Kopf der Spalten, Öffnen einer Karte und Farben lassen sich anpassen. Der Ordner `embed/` enthält
  dafür eine Skriptdatei und ein Stylesheet: [docs/EMBED.md](docs/EMBED.md).
- **Meldung bei verweigertem Verschieben:** verhindert ein Vertrag oder eine Limite das Verschieben, erscheint unten links eine
  Meldung mit dem Grund, die nach kurzer Zeit verschwindet (der Balken zeigt, wie lange noch); mit der Maus darüber bleibt sie.
  Erweiterungen und einbettende Anwendungen bekommen dazu ein Ereignis.
- Deutsch (Schweiz) und Englisch, hell und dunkel, Hilfe mit `F1`.

Was als Nächstes kommen kann, steht in `docs/plan/README.md`.

## Benutzen

Das ZIP eines Releases herunterladen (GitHub › Releases › `FollowUp-<Version>.zip`), in einen Ordner
entpacken und dort `index.html` im Browser öffnen (Doppelklick). Im ZIP liegen die Dateien direkt, ohne Ordner darum. Der
entpackte Ordner ist alles, was es braucht; er lässt sich kopieren und weitergeben.

Eine neue Version ersetzt den Ordner; die Boards liegen in ihren eigenen `.sqlite`-Dateien und bleiben, wie sie sind. Eine Datei
einer älteren Version wird beim Öffnen auf das neue Schema angehoben; eine ältere App öffnet sie danach nicht mehr.

**Online:** Dieselbe App läuft unter <https://cdro.github.io/FollowUp/> direkt im Browser, immer auf dem Stand von `main`. Auch
dort bleibt das Board auf dem eigenen Gerät: als Kopie im Browser und, wenn angelegt, in der eigenen `.sqlite`-Datei; es wird
nichts hochgeladen. Der Workflow `.github/workflows/pages.yml` baut und veröffentlicht die Seite; im Repository muss dafür
einmal «Settings › Pages › Source: GitHub Actions» gewählt sein.

## Entwickeln

```bash
git submodule update --init   # einmal nach dem Klonen (vendor/nonotes)
npm install                   # nonotes-editor (der Build kopiert seine Dateien) und Playwright für die Tests
npm run build                 # dist/FollowUp
npm run package               # dist/FollowUp-v<Version>.zip (der Inhalt von dist/FollowUp, entpackbar)
npm test                      # Build, dann test/core.cjs (ohne Browser) und test/app.cjs (Playwright, Chromium, file://)
```

## Automatisch mergen

Ein Pull Request aus einer Branch `claude/…` dieses Repositorys wird nach `main` gemergt, sobald GitHub ihn als mergebar
meldet (`.github/workflows/automerge.yml`); danach wird die Seite veröffentlicht. Andere PRs, Forks und Entwürfe bleiben unberührt.

## Release

Der Workflow `.github/workflows/package.yml` («Paketieren») baut das ZIP und legt das Release an, ohne Tests:

- **Tag:** `git tag v0.3.0 && git push origin v0.3.0` – Release `v0.3.0` mit `FollowUp-v0.3.0.zip`.
- **Von Hand:** GitHub › Actions › Paketieren › *Run workflow*, Feld «version» (`v0.3.0`, für einen Vorab-Stand `v0.4.0-rc1`):
  legt Tag und Release auf dem gewählten Stand an. Ohne Version entsteht nur das ZIP als Artefakt des Laufs.
- Ein Release, das es schon gibt, bekommt nur ein neues ZIP. Die Beschreibung entsteht aus den Commits.

Die Versionsnummer steht danach in der App (oben neben dem Namen). Vor einem Release `version` in `package.json` nachführen und
`npm test` laufen lassen – der Workflow prüft nichts. Dasselbe ZIP baut lokal `npm run package` (`dist/FollowUp-v<Version>.zip`).

`FOLLOWUP_TEST_ONLY=Struktur node test/app.cjs` lässt nur passende Abschnitte laufen, `FOLLOWUP_CHROMIUM=/pfad/zu/chrome` nutzt
ein vorhandenes Chromium. Aufbau: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), Datenmodell und Methoden:
[docs/BACKEND.md](docs/BACKEND.md), Werkzeuge für Agenten: [docs/AGENTS.md](docs/AGENTS.md), Einbetten in andere Anwendungen:
[docs/EMBED.md](docs/EMBED.md) (`npm run build` erzeugt auch `embed/`; den Ordner mit einchecken).

## Lizenz

MIT, siehe [LICENSE](LICENSE). Fremdbestandteile: [NOTICE](NOTICE).
