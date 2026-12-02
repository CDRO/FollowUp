# Kopien von Dateien des NoNotes-Kerns

FollowUp nutzt den NoNotes-Kern zur Laufzeit aus dem Submodul `vendor/nonotes/` (nie geändert, gepinnt auf **v4.8.0**). Die
Dateien unten sind **Kopien**, weil das Original Namen, Pfade oder Schlüssel fest vorgibt. Wird das Submodul angehoben: jedes
Original mit seiner Kopie vergleichen, Änderungen übernehmen, die Version hier und im Kopf der Kopie nachführen. `test/core.cjs`
(Abschnitt «Schichten») prüft, dass es beide Dateien jeder Zeile gibt.

| Kopie | Original (in `vendor/nonotes/`) | Kern | Änderungen |
| --- | --- | --- | --- |
| `packages/store-local/storage.js` | `packages/store-local/storage.js` | v4.8.0 | Zeitgrenze auf jedem Aufruf an einer Datei (`timed`, `FILE_TIMEOUT`, `FOLLOWUP_FILE_TIMEOUT_MS`), höchstens ein Schreiben je Datei (`FILE_BUSY`), `isTimeout` – nach SteeringBoard NW2, Wunsch 21 an den Kern. IndexedDB `followup`, localStorage-Präfix `followup.`, global `FollowUpStorage`, Dateityp «FollowUp-Board (SQLite)», `FOLLOWUP_READ_CHUNK`, `window` oder `globalThis`. Sonst Zeile für Zeile gleich (auch die Bereiche, die FollowUp nicht nutzt): `diff` zeigt nur diese Stellen. |
| `packages/store-local/backend-local.js` | `packages/store-local/backend-local.js` | v4.8.0 | Unsere Namen; kein Sonderfall `titleIndex`. |
| `tools/build.cjs` | `tools/build.cjs` | v4.8.0 | Präfix `@nonotes/`; Dateien des Kerns nach `js/nonotes/`, seine Sprachpakete nach `lang/nonotes/` vor dem eigenen Paket; `vendor/nonotes/vendor/**` nach `vendor/**`; `FOLLOWUP_VERSION` aus `package.json`; Ausgabe `dist/FollowUp`; `LICENSE` geht mit; die Dateien von `nonotes-editor` (seine `files.cjs`) nach `js/nonotes/` und `css/`, gefunden mit `require.resolve` von unserer Wurzel; `plugins/` mit dem Verzeichnis der Erweiterungen (`pluginEntry`, `writePluginCatalog` mit `FollowUpPlugins`), ohne `--plugins` und ohne Vorlagen-Ordner. |
| `editions/local/agent/followup-mcp.cjs` | `editions/local/agent/nonotes-mcp.cjs` | v4.8.0 | Servername `followup`; unsere Dateiliste (`js/nonotes/` für den Kern, `js/` für FollowUp) und unser Quelltext-Aufbau; `FollowUpAgent`; eine Datei je Server (ohne Bereiche, ohne `--dir`); das Backend eines Agenten (`actor`) und `--author`; ohne Vorlagen und ohne Sicherung vor einer Umstellung; ein abgelehnter Aufruf liest die Datei neu. |
| `packages/core/plugins.js` | `packages/core/plugins.js` | v4.8.0 | Global `FollowUpPlugins`; Ereignisse `ready`, `board:replaced`, `board:rendered`; `requires` einer Erweiterung im Verzeichnis und `requiresOf`. Sonst wie das Original (das Feld `theme` von `register()` nutzt FollowUp nicht: Themes kommen über `ctx.themes.add`). |
| `.editorconfig` | `.editorconfig` | v4.8.0 | keine |
| `.gitattributes` | `.gitattributes` | v4.8.0 | keine |
| `.gitignore` | `.gitignore` | v4.8.0 | keine |

Muster (übernommen, nicht Datei für Datei kopiert): `packages/core/backend.js` (Form von `METHODS`, `MUTATING`, `ERRORS`,
`registerErrors`, `errorText`, `missing`), `packages/data/db.js` (`open` mit Prüfung, `selectAll`/`selectOne`/`scalar`, `fail`,
`exportBytes`), `packages/store-local/local-shell.js` (Sichern in Kopie und Datei, Wiederverbinden, Vergleich vor dem Schreiben,
`BroadcastChannel`; ohne Bereiche und ohne Zusammenführen), `packages/ui/app.js` (Start, Menü, Status, Startfehler),
`packages/agent/catalog.js` (aus dem Katalog des Kerns: Prüfung der Eingaben, `result`, `failure`, `call`, Ressourcen; eigene Werkzeuge).

**Paket, keine Kopie:** Markdown-Engine und Editor kommen aus **NoNotes-editor** (`nonotes-editor`, MIT, devDependency auf den Tag
v1.4.0, dieselbe Version wie NoNotes v4.8.0). `tools/build.cjs` kopiert seine Dateien unverändert; benutzt werden nur seine globalen
Namen (`NoNotesEditor` im Kartendialog). Beim Anheben: `npm install`, `npm test`, Tag in `package.json` und NOTICE nachführen.
`FollowUpRules.checklist` zählt Aufgaben wie `NoNotesTasks` (ausser in Codeblöcken); der Test «Checkliste im Text» vergleicht beide.

Zur Laufzeit direkt aus dem Kern: `packages/core/i18n.js` (`NoNotesI18n`), `packages/core/palette.js` (`NoNotesPalette`, die acht Hauptfarben), `packages/agent/webmcp.js` (`NoNotesWebMcp`),
`packages/agent/protocol.js` (`NoNotesMcp`, nur für das MCP-Programm), `packages/ui/app.css`, `lang/de.js`, `lang/en.js`,
`vendor/sql.js/`.
