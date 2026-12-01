# FollowUp

FollowUp ist ein Kanban-basiertes Task-Verwaltungssystem: von der einfachsten Todo-Liste bis zur Projektverwaltung mit
WIP-Limiten. Es läuft als **eine lokale HTML-Seite** im Browser und speichert **ein Board je SQLite-Datei** auf dem eigenen
Gerät. Kein Server, keine Installation, nichts verlässt das Gerät.

Technisch steht FollowUp auf derselben Grundlage wie SteeringBoard und NoNotes: reines HTML, CSS und JavaScript ohne Framework
und ohne Bündler, SQLite über sql.js, der NoNotes-Kern als Git-Submodul.

## Stand: v0.1.0 «Fundament»

- **Board, Spalten, Karten:** Spalten anlegen, benennen, ordnen (Menü oder ziehen), löschen; Karten im Feld unten in der Spalte
  anlegen (Titel, Enter), öffnen, beschreiben, mit der Maus ziehen oder mit `Alt` + Pfeilen verschieben.
- **WIP-Limiten** je Spalte: der Spaltenkopf zeigt Stand und Limite, eine überfüllte Spalte wird rot. Je Board wählbar:
  *hinweisen* oder *durchsetzen* (in eine volle Spalte kommt keine Karte).
- **Ein Board je Datei:** «Board ▾ › Board-Datei anlegen…» legt die `.sqlite`-Datei an; danach schreibt FollowUp jede Änderung
  hinein (Chrome, Edge). Zusätzlich liegt das offene Board als Kopie im Browser. Ändert ein anderes Programm die Datei, wird neu
  geladen; bei gleichzeitigen eigenen Änderungen wird gefragt, nie ungefragt überschrieben.
- **Struktur eines anderen Boards übernehmen:** Spalten, Limiten und der Umgang mit Limiten kommen aus einer anderen Board-Datei,
  **ohne deren Karten**. Hat das eigene Board schon Spalten, wird jede bestehende Spalte einer neuen zugeordnet; dorthin kommen
  ihre Karten. Ohne vollständige Zuordnung wird nichts übernommen, keine Karte geht verloren. Auch ein neues Board kann so
  beginnen («Board ▾ › Neues Board…»).
- Deutsch (Schweiz) und Englisch, hell und dunkel, Hilfe mit `F1`.

Noch nicht gebaut (folgt in eigenen Paketen, siehe `docs/plan/README.md`): Checklisten, Markdown-Editor, Verträge zum Übergang
zwischen Spalten, Hilfen zum Bau des eigenen Kanbans.

## Benutzen

`dist/FollowUp/index.html` im Browser öffnen (Doppelklick). Der Ordner `dist/FollowUp` ist alles, was es braucht; er lässt sich
kopieren und weitergeben.

## Entwickeln

```bash
git submodule update --init   # einmal nach dem Klonen (vendor/nonotes)
npm run build                 # dist/FollowUp
npm test                      # Build, dann test/core.cjs (ohne Browser) und test/app.cjs (Playwright, Chromium, file://)
```

`FOLLOWUP_TEST_ONLY=Struktur node test/app.cjs` lässt nur passende Abschnitte laufen, `FOLLOWUP_CHROMIUM=/pfad/zu/chrome` nutzt
ein vorhandenes Chromium. Aufbau: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), Datenmodell und Methoden:
[docs/BACKEND.md](docs/BACKEND.md).

## Lizenz

MIT, siehe [LICENSE](LICENSE). Fremdbestandteile: [NOTICE](NOTICE).
