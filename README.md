# FollowUp

FollowUp ist ein Kanban-basiertes Task-Verwaltungssystem: von der einfachsten Todo-Liste bis zur Projektverwaltung mit
WIP-Limiten. Es läuft als **eine lokale HTML-Seite** im Browser und speichert **ein Board je SQLite-Datei** auf dem eigenen
Gerät. Kein Server, keine Installation, nichts verlässt das Gerät.

Technisch steht FollowUp auf derselben Grundlage wie SteeringBoard und NoNotes: reines HTML, CSS und JavaScript ohne Framework
und ohne Bündler, SQLite über sql.js, der NoNotes-Kern als Git-Submodul.

## Stand: v0.2.0

- **Board, Spalten, Karten:** Spalten anlegen, benennen, ordnen (Menü oder ziehen), löschen; Karten im Feld unten in der Spalte
  anlegen (Titel, Enter), öffnen, beschreiben, mit der Maus ziehen oder mit `Alt` + Pfeilen verschieben.
- **Unterteilte Spalten:** eine Spalte lässt sich in zwei Unterstatus teilen (etwa «Doing» in «In Progress» und «Ready»). Sie
  stehen nebeneinander unter dem Kopf der Spalte, getrennt durch eine gestrichelte Linie, und verhalten sich wie Spalten; jeder
  kann eine eigene WIP-Limite haben oder keine, die Limite der Spalte gilt für beide zusammen.
- **WIP-Limiten** je Spalte: der Spaltenkopf zeigt Stand und Limite, eine überfüllte Spalte wird rot. Je Board wählbar:
  *hinweisen* oder *durchsetzen* (in eine volle Spalte kommt keine Karte).
- **Ein Board je Datei:** «Board ▾ › Board-Datei anlegen…» legt die `.sqlite`-Datei an; danach schreibt FollowUp jede Änderung
  hinein (Chrome, Edge). Zusätzlich liegt das offene Board als Kopie im Browser. Ändert ein anderes Programm die Datei, wird neu
  geladen; bei gleichzeitigen eigenen Änderungen wird gefragt, nie ungefragt überschrieben.
- **Struktur eines anderen Boards übernehmen:** Spalten samt Unterstatus, Limiten und der Umgang mit Limiten kommen aus einer anderen Board-Datei,
  **ohne deren Karten**. Hat das eigene Board schon Spalten, wird jede bestehende Spalte (und jeder Unterstatus) einer neuen zugeordnet; dorthin kommen
  ihre Karten. Ohne vollständige Zuordnung wird nichts übernommen, keine Karte geht verloren. Auch ein neues Board kann so
  beginnen («Board ▾ › Neues Board…»).
- Deutsch (Schweiz) und Englisch, hell und dunkel, Hilfe mit `F1`.

Noch nicht gebaut (folgt in eigenen Paketen, siehe `docs/plan/README.md`): Checklisten, Markdown-Editor, Verträge zum Übergang
zwischen Spalten, Hilfen zum Bau des eigenen Kanbans.

## Benutzen

Das ZIP eines Releases herunterladen (GitHub › Releases › `FollowUp-<Version>.zip`), in einen Ordner
entpacken und dort `index.html` im Browser öffnen (Doppelklick). Im ZIP liegen die Dateien direkt, ohne Ordner darum. Der
entpackte Ordner ist alles, was es braucht; er lässt sich kopieren und weitergeben.

Eine neue Version ersetzt den Ordner; die Boards liegen in ihren eigenen `.sqlite`-Dateien und bleiben, wie sie sind. Eine Datei
von v0.1.0 wird beim Öffnen auf das neue Schema angehoben; eine ältere App öffnet sie danach nicht mehr.

## Entwickeln

```bash
git submodule update --init   # einmal nach dem Klonen (vendor/nonotes)
npm run build                 # dist/FollowUp
npm run package               # dist/FollowUp-v<Version>.zip (der Inhalt von dist/FollowUp, entpackbar)
npm test                      # Build, dann test/core.cjs (ohne Browser) und test/app.cjs (Playwright, Chromium, file://)
```

## Release

Der Workflow `.github/workflows/package.yml` («Paketieren») baut das ZIP und legt das Release an, ohne Tests:

- **Tag:** `git tag v0.2.0 && git push origin v0.2.0` – Release `v0.2.0` mit `FollowUp-v0.2.0.zip`.
- **Von Hand:** GitHub › Actions › Paketieren › *Run workflow*, Feld «version» (`v0.2.0`, für einen Vorab-Stand `v0.3.0-rc1`):
  legt Tag und Release auf dem gewählten Stand an. Ohne Version entsteht nur das ZIP als Artefakt des Laufs.
- Ein Release, das es schon gibt, bekommt nur ein neues ZIP. Die Beschreibung entsteht aus den Commits.

Die Versionsnummer steht danach in der App (oben neben dem Namen). Vor einem Release `version` in `package.json` nachführen und
`npm test` laufen lassen – der Workflow prüft nichts. Dasselbe ZIP baut lokal `npm run package` (`dist/FollowUp-v<Version>.zip`).

`FOLLOWUP_TEST_ONLY=Struktur node test/app.cjs` lässt nur passende Abschnitte laufen, `FOLLOWUP_CHROMIUM=/pfad/zu/chrome` nutzt
ein vorhandenes Chromium. Aufbau: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), Datenmodell und Methoden:
[docs/BACKEND.md](docs/BACKEND.md).

## Lizenz

MIT, siehe [LICENSE](LICENSE). Fremdbestandteile: [NOTICE](NOTICE).
