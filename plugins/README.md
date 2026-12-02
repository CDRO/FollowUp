# plugins/

Erweiterungen von FollowUp: je eine Skriptdatei. Ein- und ausschalten unter **Ansicht ▾ › Erweiterungen…**. Beschreibung der
Schnittstelle und der Themes: [docs/PLUGINS.md](../docs/PLUGINS.md).

- `themes.js` – 52 Themes (Farben und Hintergrund des Boards), Auswahl unter **Ansicht ▾ › Darstellung…**. Zugleich das Beispiel.
- `theme-wechsler.js` – wechselt in einem Intervall zwischen Themes, mit weichem Überblenden; braucht `themes.js` (`requires`).
  Zugleich das Beispiel für Abhängigkeit, Einstellungen und einen eigenen Dialog.
- `plugins.js` – die Liste der fest eingebauten Erweiterungen (normalerweise leer); der Build stellt ihr das Verzeichnis voran.

Eine Erweiterung läuft mit allen Rechten der Seite. Lege hier nur Dateien ab, denen du vertraust.
