# Erweiterungen (Plugins) und Themes

Eine **Erweiterung** ist eine Skriptdatei im Ordner `plugins/` neben der App. FollowUp bringt zwei mit: `plugins/themes.js`,
53 Themes für das Board, und `plugins/theme-wechsler.js`, der in einem Intervall zwischen Themes wechselt (braucht «Themes»). Erweiterungen schaltet man unter **Ansicht ▾ › Erweiterungen…** ein und aus; die Wahl merkt sich der
Browser (`localStorage`, Schlüssel `followup.plugins`), sie gehört nicht zum Board. Ohne eigene Wahl ist `themes.js` eingeschaltet.

> Eine Erweiterung läuft mit allen Rechten der Seite: Sie kann das Board lesen und ändern. Die Board-Datei liefert nie
> Programmtext; Erweiterungen kommen nur aus dem Ordner der App. Schalte nur ein, was du kennst.

Der Lader ist der des NoNotes-Kerns (`packages/core/plugins.js`, eine Kopie mit dem Namen `FollowUpPlugins`); die Schnittstelle
der Erweiterungen ist die von FollowUp und kleiner als die von NoNotes.

## Drei Wege, wie eine Datei geladen wird

- Sie liegt in `plugins/` und ist im Dialog eingeschaltet. Der Build (`tools/build.cjs`) schreibt das Verzeichnis des Ordners
  (`FollowUpPlugins.catalog([...])`) vor `plugins/plugins.js`; daraus kennt der Dialog Name und Beschreibung, ohne die Datei zu laden.
- Ihr Name wird im Dialog eingegeben («Weitere Datei laden»): für eigene Dateien, die du in den entpackten Ordner legst.
- `plugins/plugins.js` nennt sie in `FollowUpPlugins.list([...])`: dann wird sie immer geladen, ohne Schalter.

Ausgeschaltet wird eine Erweiterung beim nächsten Start gar nicht geladen. Zur Laufzeit ausgeschaltet verliert sie ihre
Ereignisse und ihre Themes; hat sie kein `deactivate`, ist sie erst nach dem Neuladen ganz weg.

## Eine Erweiterung schreiben

```js
(function () {
  FollowUpPlugins.register({
    id: 'mein-plugin',            // a-z, 0-9, Bindestrich
    name: 'Mein Plugin',
    names: { en: 'My plugin' },   // optional, je Sprache
    version: '1.0.0',
    api: 1,                       // Schnittstellenversion; innerhalb von 1 kommt nur Neues dazu
    requires: ['themes'],         // optional: Kennungen der Erweiterungen, die diese braucht
    description: 'Was es tut.',
    descriptions: { en: 'What it does.' },
    activate(ctx) {
      ctx.on('board:rendered', ({ board }) => { /* … */ });
    },
    deactivate() { /* optional: aufräumen */ },
  });
})();
```

`ctx` (Schnittstelle 1):

| Feld | Bedeutung |
| --- | --- |
| `ctx.api`, `ctx.id`, `ctx.version` | Schnittstellenversion, Kennung der Erweiterung, Version der App. |
| `ctx.language()` | Sprache der Oberfläche (`de`, `en`). |
| `ctx.themes.add([theme, …])` → `[{ id, error }]` | Bietet Themes an; zurück kommen die abgelehnten mit dem Grund (Englisch). |
| `ctx.themes.remove()` | Nimmt die Themes dieser Erweiterung wieder weg. |
| `ctx.themes.list()` → `[{ id, label, scheme }]` | Alle Themes, die gerade angeboten werden (auch die anderer Erweiterungen). |
| `ctx.themes.active()` → Kennung oder `null` | Das gewählte Theme. |
| `ctx.themes.choose(id, { transition })` | Wählt ein Theme (`null`: keines). `transition` in Millisekunden blendet weich über (Farben und Hintergrund; die Seite bleibt dabei bedienbar); mit «Bewegung reduzieren» im System wechselt es hart. |
| `ctx.themes.onChange(fn)` | Ruft `fn`, wenn sich Fassung, Theme oder Hauptfarbe ändern. |
| `ctx.storage.get(key)` / `ctx.storage.set(key, wert)` | Eigene Einstellungen der Erweiterung in diesem Browser (JSON; `null` löscht). |
| `ctx.settings(fn)` | Meldet die Einstellungen an: der Dialog «Erweiterungen» zeigt dann «Einstellungen…» und ruft `fn`. |
| `ctx.ui` | Bausteine für einen eigenen Dialog: `el(tag, eigenschaften, …kinder)`, `dialog({ title, lead, body, submitLabel, onSubmit, extra })`, `field`, `option`, `confirm`. |
| `ctx.on(ereignis, fn)` → Funktion zum Abmelden | `ready` (`{ board }`, einmal nach dem Start), `board:rendered` (`{ board }`, nach jedem Zeichnen), `board:replaced` (`{ board }`, ein anderes Board wurde geöffnet oder neu geladen), `card:move-refused` (eine Regel des Boards hat ein Verschieben verweigert, siehe unten). |
| `await ctx.getBoard()` | Das Board wie `getBoard()` in `docs/BACKEND.md`. |
| `ctx.notify(text)` | Kurze Meldung in der Statusleiste. |

**Abhängigkeiten.** `requires` nennt die Kennungen der Erweiterungen, die eine Erweiterung braucht. Wer sie einschaltet,
schaltet diese mit ein (und lädt sie zuerst); wird eine davon ausgeschaltet, geht auch die abhängige aus. Der Build schreibt
`requires` ins Verzeichnis, so kennt der Dialog die Abhängigkeit, ohne die Datei zu laden. Beispiel: `plugins/theme-wechsler.js`.

Ein Fehler in einer Erweiterung trifft nur sie: Er steht im Dialog «Erweiterungen» und in der Konsole.

**Verweigertes Verschieben.** Verweigert eine Regel des Boards das Verschieben einer Karte (Vertrag einer Spalte oder Bahn,
WIP-Limite der Spalte, der Bahn oder einer Person; die Kennungen stehen in `FollowUpBackend.MOVE_REFUSALS`), zeigt FollowUp unten
links eine Meldung, die nichts blockiert: mit einem Balken für die verbleibende Zeit (8 Sekunden); fährt die Maus darüber oder
kommt der Fokus hinein, verschwindet der Balken und die Meldung bleibt, bis × oder Esc sie schliesst. Vorher gehen zwei Ereignisse
mit denselben Angaben hinaus:

```js
{ code: 'CONTRACT_DESCRIPTION', params: { spalte: 'In Arbeit' }, message: 'Vertrag von «In Arbeit»: …',
  card: { id: 12, key: 'FU-12', title: '…' }, from: { id: 1, name: 'Zu erledigen' }, to: { id: 2, name: 'In Arbeit' }, swimlaneId: null }
```

- `ctx.on('card:move-refused', detail => …)` für Erweiterungen (meldet nur, sagt nichts ab).
- Das DOM-Ereignis `followup:move-refused` am Board (`#board`, es steigt bis `document` auf), mit `detail` wie oben. Es lässt sich
  absagen: `ev.preventDefault()` unterdrückt die Meldung, wer selbst etwas zeigen will. Eingebettet kommt es am Element des
  Gastgebers an (`docs/EMBED.md`).

## Der Theme-Wechsler

`plugins/theme-wechsler.js` wechselt in einem Intervall zum nächsten Theme und blendet in zwei Sekunden weich über. Einschalten
unter **Ansicht ▾ › Erweiterungen…** («Themes» kommt mit), dann «Einstellungen…»: Intervall (30 Sekunden bis eine Stunde),
Reihenfolge (der Reihe nach oder zufällig) und welche Themes mitmachen (Schnellwahl: alle, nur helle, nur dunkle). Solange ein
Dialog offen ist, wartet der Wechsel. Die Einstellungen gelten für diesen Browser.

Seit 1.3.0 (wie in Cockpit) stehen alle Knöpfe unten rechts über der Statusleiste: der Name des Themes mit einem Balken, der
bis zum nächsten Wechsel schmaler wird, «vorheriges Theme», «anhalten/fortsetzen» und «nächstes Theme». Von Hand gewechselt
beginnt das Intervall neu. Angehalten (auch nach dem Neuladen) oder bei offenem Dialog steht der Balken und läuft danach mit
der Restzeit weiter.

## Themes

Ein Theme überschreibt die Farben der Oberfläche und legt einen Hintergrund hinter das Board. Gewählt wird es unter
**Ansicht ▾ › Darstellung…** (gilt für diesen Browser). Die Farben der Karten, Spalten und Bahnen und die Regeln der Lesbarkeit
bleiben.

```js
ctx.themes.add([{
  id: 'kork',
  name: 'Kork',
  names: { en: 'Cork' },
  scheme: 'light',                       // 'light' oder 'dark': welche Kartenfarben und Grundfarben dazu gelten
  colors: { bg: '#e9d8bd', panel: '#fbf5ea', text: '#33261a', accent: '#a23b16', column: '#f0e2cb' },
  background: 'radial-gradient(circle at 20% 30%, rgba(0,0,0,.06) 0 2px, transparent 3px), linear-gradient(#e9d8bd, #dcc7a4)',
}]);
```

- `colors`: Hex-Werte. Pflicht sind `bg` (Grund der Seite), `panel` (Karten, Dialoge) und `text`. Wahlweise `muted`, `border`,
  `hover`, `accent`, `accent-contrast` (Schrift auf der Hauptfarbe), `accent-ink` (Hauptfarbe als Schrift), `active`, `column`
  (Grund der Spalten), `danger`, `ok`, `warn`. Was fehlt, leitet FollowUp aus den drei Pflichtfarben ab.
- `background`: ein CSS-Hintergrund für das Board aus Verläufen und eingebetteten Bildern
  (`url("data:image/svg+xml,…")`, die Zeichen `<` und `>` als `%3C` und `%3E`). Adressen im Netz, `;`, `{`, `}` und `@import`
  werden abgelehnt: ein Theme lädt nichts nach und bringt kein eigenes CSS mit. Im eingebetteten SVG darf `url(#name)` auf ein
  eigenes Element verweisen (ein Filter zum Weichzeichnen, ein Verlauf).
- **Lesbarkeit wird geprüft** (`FollowUpColors.validateTheme`): `text` auf `bg`, `panel`, `column` und auf allen 16 Kartenfarben
  der Fassung mit Kontrast mindestens 4.5, die blasse Schrift mindestens 3, die Schrift auf der Hauptfarbe mindestens 4.5. Ein
  Theme, das das nicht erfüllt, kommt nicht in die Auswahl.
- Ein Theme setzt die Hauptfarbe, wenn es `accent` nennt; sonst gilt die des Boards.
- Wer ein Theme wählt, wählt seine Fassung: «Hell / Dunkel» gilt wieder ohne Theme.

Die 53 mitgelieferten Themes (`plugins/themes.js`): hell Papier, Sand, Nebel, Morgenrot, Minze, Lavendel, Himmel, Zitrone,
Rosenquarz, Raster, Kork, Wiese, Solar, Pfirsich, Lagune, Zeitung, Notizblock, Kirschblüte, Gletscher, Herbst, Bonbon, Marmor,
Terrakotta, Retro-Desktop; dunkel Mitternacht, Wald, Aubergine, Ozean, Vulkan, Kosmos, Sonnensystem, Graphit, Hacker, Terminal, Blaupause,
Nordlicht, Kaffee, Wabe, Computer (grün auf schwarz), Cyberpunk, Synthwave, Outrun, Bernstein-Monitor, Vampir, Unterwasser,
Meeresgrund, Tiefsee, Kupfer, Polarnacht, Neon, Galaxie, Schiefer, Mondschein.

### Bewegung

Ein Theme kann Teile seines Hintergrunds bewegen (`packages/ui/motion.js`, `FollowUpMotion`). Wer es nicht will, nimmt unter
**Ansicht ▾ › Darstellung…** den Haken «Bewegung» weg (gilt für diesen Browser); ist im System «Bewegung reduzieren» gesetzt,
ist der Haken zuerst aus. Beim Drucken steht alles still. Tempo und Art legt das Theme als Standard fest; mit
**Bewegung anpassen…** stellt man sie für ein Theme selbst ein (gilt in diesem Browser, «Standard» nimmt es zurück).

```js
{
  id: 'kork', /* … wie oben … */
  motion: {
    kind: 'pan',                         // 'pan' (Hintergrund zieht), 'ripple' (Welle), 'elements' (einzelne Teile), 'depth' (falsches 3D)
    params: { speed: 10, angle: 45 },    // der Standard; build bekommt diese Werte, überschrieben von den eigenen
    controls: [                          // was man unter «Bewegung anpassen…» einstellen kann (ein Schlüssel aus params je Regler)
      { key: 'speed', type: 'range', label: 'Tempo', labels: { en: 'Speed' }, min: 1, max: 60, step: 1, unit: ' px/s' },
      { key: 'angle', type: 'select', label: 'Richtung', labels: { en: 'Direction' }, options: [[0, '→ nach rechts', { en: '→ right' }], [45, '↘ nach rechts unten', { en: '↘ down right' }]] },
    ],
    build: p => ({
      background: '…',                   // der ruhende Teil, solange die Bewegung läuft (ohne: background des Themes)
      layers: [
        { background: 'url("data:image/svg+xml,…")', extend: 132,   // eine Ebene aus CSS, extend: so viel grösser als das Board
          animation: { keyframes: [{ transform: 'translate(0, 0)' }, { transform: 'translate(132px, 132px)' }], duration: 13 } },
        { draw: (ctx, w, h, seconds) => { /* Canvas 2D */ }, fps: 30 },   // eine gezeichnete Ebene
      ],
    }),
  },
}
```

Die Ebenen liegen hinter dem Board, die erste zuunterst; das Board selbst ist dann durchsichtig. Eine CSS-Ebene läuft mit der Web
Animations API endlos (`duration` in Sekunden, wahlweise `easing`, `direction`, `delay`); ihr Hintergrund darf auch ein SVG mit
eigener Animation sein (`<animate>`, `<animateTransform>`). Eine gezeichnete Ebene bekommt Canvas, Breite, Höhe und Sekunden seit
dem Start; wirft `draw`, hält die Ebene an. Für die Ebenen gelten dieselben Regeln wie für `background`: nichts aus dem Netz.
Eigene Werte stehen je Browser in `followup.theme.motion.params`; es gelten nur Schlüssel aus `controls` und nur gültige Werte
(im Bereich, eine der Möglichkeiten), gespeichert wird nur, was vom Standard abweicht.

Die mitgelieferten Themes mit Bewegung (D101): Terminal (zieht diagonal, wendet alle 30 Sekunden um 90°), Unterwasser, Cyberpunk,
Galaxie, Mitternacht (der Hintergrund zieht), Graphit (die Welle von Kupfer, jede Welle in zufälliger Richtung), Hacker (Gruppen von Terminal-Fenstern gehen versetzt
nacheinander auf, Code scrollt durch, dann schliessen sie vorwärts oder rückwärts), Sonnensystem (alle Planeten kreisen, die äusseren
langsamer; wie zufällig alle 120–600 Sekunden fliegt ein Komet von oben links um die Sonne, der Schweif zeigt von ihr weg), Wabe (Wellen in wechselnder Richtung lösen die Waben aus, jede pulsiert kurz) und Kupfer (eine Welle läuft durch das Muster), Tiefsee (die Röhrenwürmer
wiegen sich bündelweise, Rauch steigt aus den Schloten), Kosmos (der Mond umkreist den Planeten), Nordlicht (die Schleier ziehen),
Meeresgrund (der Tang wiegt sich und schlängelt), Outrun (der Boden kommt auf einen zu) und Synthwave (dazu ein Sportwagen von
hinten, der ab und zu holpert und über den eine Spiegelung fährt).

Ein Theme kann einen Absturz als Spass tragen (D104): `crash: { min, max }` (Sekunden, 10 ≤ min ≤ max ≤ 604800). Wie zufällig
dazwischen nach dem Wählen oder Laden deckt ein blauer Bildschirm wie 1992 die ganze Seite zu (`packages/ui/crash.js`); er wartet,
solange ein Dialog offen ist, ein Feld den Fokus hat oder etwas gezogen wird, und geht nur mit Neuladen der Seite weg. Höchstens
einmal pro Woche je Theme und Browser (`followup.theme.crash.last`). Er ist immer
an, auch ohne «Bewegung»; wechselt das Theme vorher, fällt er aus. Mitgeliefert hat ihn nur Retro-Desktop (150 bis 86400 Sekunden).

Ein Hintergrund kann mehr als ein Muster sein: `plugins/themes.js` zeigt ein Bild, das nicht kachelt (ein Planet, `no-repeat` mit
Position und Grösse), eines am unteren Rand (`repeat-x`, eine Bergkette), eine nahtlose Kachel (Marmor: Wellen, die über die
Kanten weiterlaufen) und ein Bild, das sich über die ganze Fläche spannt (`preserveAspectRatio='none'`, das Fluchtpunkt-Raster).
Grosse Motive stehen hinter den Spalten und sind nur sichtbar, wo keine Spalte liegt. Die Datei ist zugleich das Beispiel für eigene Themes. `test/core.cjs` prüft jedes.
