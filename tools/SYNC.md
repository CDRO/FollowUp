# Kopien von Dateien des NoNotes-Kerns

FollowUp nutzt den NoNotes-Kern zur Laufzeit aus dem Submodul `vendor/nonotes/` (nie geändert, gepinnt auf **v4.8.0**). Die
Dateien unten sind **Kopien**, weil das Original Namen, Pfade oder Schlüssel fest vorgibt. Wird das Submodul angehoben: jedes
Original mit seiner Kopie vergleichen, Änderungen übernehmen, die Version hier und im Kopf der Kopie nachführen. `test/core.cjs`
(Abschnitt «Schichten») prüft, dass es beide Dateien jeder Zeile gibt.

| Kopie | Original (in `vendor/nonotes/`) | Kern | Änderungen |
| --- | --- | --- | --- |
| `packages/store-local/storage.js` | `packages/store-local/storage.js` | v4.8.0 | IndexedDB `followup`, localStorage-Präfix `followup.`, global `FollowUpStorage`, Dateityp «FollowUp-Board (SQLite)», `FOLLOWUP_READ_CHUNK`, `window` oder `globalThis`. Sonst Zeile für Zeile gleich (auch die Bereiche, die FollowUp nicht nutzt): `diff` zeigt nur diese Stellen. |
| `packages/store-local/backend-local.js` | `packages/store-local/backend-local.js` | v4.8.0 | Unsere Namen; kein Sonderfall `titleIndex`. |
| `tools/build.cjs` | `tools/build.cjs` | v4.8.0 | Präfix `@nonotes/`; Dateien des Kerns nach `js/nonotes/`, seine Sprachpakete nach `lang/nonotes/` vor dem eigenen Paket; `vendor/nonotes/vendor/**` nach `vendor/**`; `FOLLOWUP_VERSION` aus `package.json`; Ausgabe `dist/FollowUp`; `LICENSE` geht mit; ohne Erweiterungen, Vorlagen und `nonotes-editor`. |
| `.editorconfig` | `.editorconfig` | v4.8.0 | keine |
| `.gitattributes` | `.gitattributes` | v4.8.0 | keine |
| `.gitignore` | `.gitignore` | v4.8.0 | keine |

Muster (übernommen, nicht Datei für Datei kopiert): `packages/core/backend.js` (Form von `METHODS`, `MUTATING`, `ERRORS`,
`registerErrors`, `errorText`, `missing`), `packages/data/db.js` (`open` mit Prüfung, `selectAll`/`selectOne`/`scalar`, `fail`,
`exportBytes`), `packages/store-local/local-shell.js` (Sichern in Kopie und Datei, Wiederverbinden, Vergleich vor dem Schreiben,
`BroadcastChannel`; ohne Bereiche und ohne Zusammenführen), `packages/ui/app.js` (Start, Menü, Status, Startfehler).

Zur Laufzeit direkt aus dem Kern: `packages/core/i18n.js` (`NoNotesI18n`), `packages/ui/app.css`, `lang/de.js`, `lang/en.js`,
`vendor/sql.js/`.
