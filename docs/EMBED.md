# FollowUp einbetten

Eine andere Anwendung (der **Gastgeber**, etwa Cockpit) kann die Board-Ansicht von FollowUp in ihre eigene Seite setzen. Die
Daten liefert der Gastgeber über ein Backend; FollowUp zeichnet Spalten und Karten, nimmt Ziehen und Tastatur an und ruft das
Backend auf. Es gibt keine Datenschicht, keine SQLite-Datei, keine Hülle und kein Menü von FollowUp.

## Einbinden

FollowUp als Git-Abhängigkeit auf einen Tag:

```json
"dependencies": { "followup": "github:CDRO/FollowUp#v0.14.0" }
```

`package.json` von FollowUp liefert nur den Ordner `embed/` aus (`"files": ["embed/"]`). Den kopiert der Build des Gastgebers
an seinen Platz:

```
node_modules/followup/embed/followup-embed.js    alle Skripte der Ansicht in einer Datei (etwa 0,8 MB, nicht verkleinert)
node_modules/followup/embed/followup-embed.css   das Stylesheet, gilt nur in .fu-embed
node_modules/followup/embed/LICENSE, NOTICE, nonotes-editor-LICENSE.txt   gehören beim Weitergeben dazu
```

```html
<link rel="stylesheet" href="followup/followup-embed.css">
<div id="board" style="height: 600px"></div>
<script src="followup/followup-embed.js"></script>
<script src="mein-gastgeber.js"></script>
```

```js
const view = FollowUpEmbed.mount(document.getElementById('board'), {
  backend,                                   // Pflicht: mindestens getBoard()
  renderCard: (card, { lane, board }) => …,  // wahlweise: der Inhalt der Karte (Knoten oder null)
  renderColumnHead: (column, { board, parent }) => …,  // wahlweise: ein Knoten in den Kopf der Spalte
  onCardOpen: (card, { board, refresh }) => …,         // wahlweise: eigene Ansicht der Karte statt des Dialogs von FollowUp
  cardLink: card => 'https://cockpit…/#card=' + card.key,   // wahlweise: Link «Link kopieren» im Dialog der Karte
  can: { addCard: true, moveCard: true, deleteCard: true, editColumns: false },
  language: 'de',                            // wahlweise: 'de' oder 'en'; sonst die gespeicherte Wahl oder der Browser
  theme: 'auto',                             // 'light', 'dark' oder 'auto' (wie das System)
  accent: 'green',                           // wahlweise: eine der acht Hauptfarben (FollowUpRules.ACCENTS)
  filter: { q: '', person: null },           // wahlweise: Filter wie in FollowUp (FollowUpRules.cleanFilter)
  onMoveRefused: detail => …,                // wahlweise: eine Regel hat ein Verschieben verweigert; false: keine Meldung von FollowUp
  onError: text => …,                        // wahlweise: Fehlermeldungen (erscheinen auch unten im Element)
});
await view.ready;
view.refresh();          // neu laden, wenn sich die Daten beim Gastgeber geändert haben
view.openCard('CP-12');  // Karte nach Schlüssel oder Id öffnen (für Links); false, wenn es sie nicht gibt
view.setTheme('dark');
view.board();            // das zuletzt gezeichnete Board
view.destroy();          // alles entfernen
```

Das Element bekommt die Klasse `fu-embed`, `data-theme` und `lang`; sein Inhalt gehört FollowUp. Es braucht eine Höhe (das Board
rollt darin waagrecht und je Spalte senkrecht). Dialoge (Karte, Löschen, Vertrag) und Menüs erscheinen im Element. Das `lang`
der Seite bleibt, wie es ist.

## Backend

Das Backend ist ein Objekt mit asynchronen Methoden wie in [BACKEND.md](BACKEND.md); ein Fehler ist ein abgelehntes Promise
mit `Error` (mit einem `code` aus [BACKEND.md](BACKEND.md) erscheint der Text von FollowUp, sonst `message`). Was es kann, bestimmt mit `can`, was die Ansicht anbietet:

| Methode | Ohne sie |
| --- | --- |
| `getBoard()` | Pflicht |
| `createCard(columnId, { title, swimlaneId })` → Karte | kein Feld «Karte hinzufügen» |
| `moveCard(id, columnId, { beforeId, swimlaneId })` | kein Ziehen, kein Alt+Pfeil |
| `checkMove(id, columnId, { swimlaneId })` | Verträge der Spalten werden beim Verschieben nicht geprüft (dann ruft FollowUp `moveCard` direkt) |
| `deleteCard(id)` | Entf löscht nicht |
| `updateCard`, `listComments`, `listHistory` … | ohne `onCardOpen` und ohne `updateCard` öffnet ein Klick nichts |
| `createColumn`, `updateColumn`, `deleteColumn`, `moveColumn` | nur mit `can.editColumns === true`: Spaltenmenü, Ziehen der Spalten, Verträge |

`getBoard()` darf ein **schlankes Board** liefern; `FollowUpEmbed.normalize` ergänzt die übrigen Felder mit Vorgaben:

```js
{ name: 'Cockpit', cardPrefix: 'CP',
  columns: [
    { id: 1, name: 'Eingang', cards: [{ id: 3, title: 'Offerte prüfen', priority: 'high' }] },
    { id: 2, name: 'In Arbeit', wipLimit: 2, cards: [] },
    { id: 5, name: 'Erledigt', isDone: true, cards: [] },
  ] }
```

- Ids von Spalten und Karten sind ganze Zahlen (Ziehen und Tastatur arbeiten mit ihnen).
- `key` einer Karte ist ihr Schlüssel für Links. Fehlt er, ist er `<cardPrefix>-<id>` (`CP-3`), ohne Kürzel die Id.
- Was eine Karte sonst haben kann (`description`, `dueDate`, `people`, `tags`, `priority`, `blocked`, `color`, `swimlaneId`),
  zeigt FollowUp wie im eigenen Board; die Checkliste zählt es aus der Beschreibung.
- Unterstatus (`subs`), Personen, Tags und Bahnen quer (`swimlanes`) wie in [BACKEND.md](BACKEND.md).

## Eigene Darstellung

- **`renderCard(card, { lane, board, column })`** gibt den Inhalt der Karte zurück, etwa Felder aus dem Cockpit. Die Hülle
  (`li.card` mit Fokus, Tastatur, Ziehen, Priorität am Rand, Kartenfarbe) bleibt bei FollowUp; gibt die Funktion `null` zurück
  oder wirft sie, zeigt FollowUp die Karte wie immer.
- **`renderColumnHead(column, { board, parent })`** legt einen Knoten zwischen Namen und Zähler in den Kopf jeder Spalte und
  jedes Unterstatus (`parent` ist dann die Spalte).
- **`onCardOpen(card, { board, refresh })`**: Klick, Enter und `openCard()` öffnen statt des Dialogs von FollowUp die Ansicht des
  Gastgebers; `refresh()` zeichnet danach neu.
- **Farben:** das Stylesheet setzt seine Variablen ohne Spezifität (`:where(.fu-embed)`), der Gastgeber überschreibt jede mit
  einer gewöhnlichen Regel, etwa `.fu-embed { --accent: #8a4b08; --radius: 4px; }` oder nur hell
  `.fu-embed[data-theme="light"] { … }`. Die Variablen: `--bg`, `--panel`, `--text`, `--muted`, `--border`, `--accent`,
  `--accent-contrast`, `--accent-ink`, `--danger`, `--ok`, `--warn`, `--hover`, `--active`, `--col-bg`, `--col-w`, `--radius`, `--shadow`.

## Verweigertes Verschieben

Lehnt das Backend ein Verschieben mit einer Kennung aus `FollowUpBackend.MOVE_REFUSALS` ab (Vertrag, `WIP_LIMIT`,
`SWIMLANE_WIP`, `PERSON_WIP`; Fehler mit `code` und `params` wie in [BACKEND.md](BACKEND.md)), bleibt die Karte, wo sie war, und:

1. Am Element geht das DOM-Ereignis `followup:move-refused` hinaus (es steigt auf und lässt sich absagen). `detail`:
   `{ code, params, message, card: { id, key, title }, from: { id, name }, to: { id, name }, swimlaneId }`.
2. `onMoveRefused(detail)` wird gerufen; gibt es `false` zurück, zeigt FollowUp keine Meldung.
3. Hat niemand abgesagt (`preventDefault()` oder `false`), erscheint unten links im Element eine Meldung, die nichts blockiert:
   ein Balken zeigt die verbleibende Zeit (8 Sekunden); mit der Maus darüber verschwindet er und die Meldung bleibt, bis × oder Esc
   sie schliesst.

```js
element.addEventListener('followup:move-refused', ev => {
  meinCockpit.melden(ev.detail.message, ev.detail.card.key);
  ev.preventDefault(); // dann zeigt FollowUp nichts
});
```

Andere Fehler beim Verschieben erscheinen wie bisher unten im Element (`onError`).

## Grenzen

- Das Stylesheet ist auf `.fu-embed` beschränkt; Regeln der Seite für `button`, `input` und Ähnliches können aber in das Element
  wirken, wo FollowUp nichts Eigenes setzt.
- Die Datei setzt die globalen Namen `NoNotesI18n`, `NoNotesEditor`, `NoNotesMarkdown`, `NoNotesTasks` … (Paket nonotes-editor)
  und `FollowUp…`. Lädt der Gastgeber nonotes-editor selbst, gilt die zuletzt geladene Fassung.
- Ein Board je Element; mehrere Elemente auf einer Seite gehen, ein Dialog erscheint im Element, in dem er geöffnet wurde.

## Für FollowUp

`tools/embed.cjs` erzeugt `embed/` (läuft mit `npm run build`; einzeln `npm run embed`) und ist eingecheckt, damit eine
Git-Abhängigkeit ohne Submodul und ohne `npm install` bei FollowUp auskommt. Der Test «Eingebettet» in `test/core.cjs` prüft,
dass `embed/` zum Quelltext passt und jede Regel des Stylesheets in `.fu-embed` liegt; der in `test/app.cjs` bettet das
Beispiel `packages/embed/demo.html` ein (eigene Karten, Kopf der Spalte, eigene Ansicht der Karte, Fassung, der Dialog von
FollowUp, `destroy`). Das Beispiel lässt sich direkt öffnen (`file://…/packages/embed/demo.html`, nach `npm run build`).
