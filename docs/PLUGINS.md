# Erweiterungen (Plugins) und Themes

Eine **Erweiterung** ist eine Skriptdatei im Ordner `plugins/` neben der App. FollowUp bringt eine mit: `plugins/themes.js`,
52 Themes für das Board. Erweiterungen schaltet man unter **Board ▾ › Erweiterungen…** ein und aus; die Wahl merkt sich der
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
| `ctx.on(ereignis, fn)` → Funktion zum Abmelden | `ready` (`{ board }`, einmal nach dem Start), `board:rendered` (`{ board }`, nach jedem Zeichnen), `board:replaced` (`{ board }`, ein anderes Board wurde geöffnet oder neu geladen). |
| `await ctx.getBoard()` | Das Board wie `getBoard()` in `docs/BACKEND.md`. |
| `ctx.notify(text)` | Kurze Meldung in der Statusleiste. |

Ein Fehler in einer Erweiterung trifft nur sie: Er steht im Dialog «Erweiterungen» und in der Konsole.

## Themes

Ein Theme überschreibt die Farben der Oberfläche und legt einen Hintergrund hinter das Board. Gewählt wird es unter
**Board ▾ › Darstellung…** (gilt für diesen Browser). Die Farben der Karten, Spalten und Bahnen und die Regeln der Lesbarkeit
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

Die 52 mitgelieferten Themes (`plugins/themes.js`): hell Papier, Sand, Nebel, Morgenrot, Minze, Lavendel, Himmel, Zitrone,
Rosenquarz, Raster, Kork, Wiese, Solar, Pfirsich, Lagune, Zeitung, Notizblock, Kirschblüte, Gletscher, Herbst, Bonbon, Marmor,
Terrakotta, Retro-Desktop; dunkel Mitternacht, Wald, Aubergine, Ozean, Vulkan, Kosmos, Sonnensystem, Graphit, Terminal, Blaupause,
Nordlicht, Kaffee, Wabe, Computer (grün auf schwarz), Cyberpunk, Synthwave, Outrun, Bernstein-Monitor, Vampir, Unterwasser,
Meeresgrund, Tiefsee, Kupfer, Polarnacht, Neon, Galaxie, Schiefer, Mondschein.

Ein Hintergrund kann mehr als ein Muster sein: `plugins/themes.js` zeigt ein Bild, das nicht kachelt (ein Planet, `no-repeat` mit
Position und Grösse), eines am unteren Rand (`repeat-x`, eine Bergkette), eine nahtlose Kachel (Marmor: Wellen, die über die
Kanten weiterlaufen) und ein Bild, das sich über die ganze Fläche spannt (`preserveAspectRatio='none'`, das Fluchtpunkt-Raster).
Grosse Motive stehen hinter den Spalten und sind nur sichtbar, wo keine Spalte liegt. Die Datei ist zugleich das Beispiel für eigene Themes. `test/core.cjs` prüft jedes.
