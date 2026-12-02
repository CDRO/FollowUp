/* FollowUp – Erweiterungen, die immer geladen werden.
   Normalerweise braucht es diese Datei nicht: Die Erweiterungen im Ordner plugins/ stehen im Dialog
   «Ansicht ▾ › Erweiterungen…» und werden dort ein- und ausgeschaltet; die Wahl merkt sich der Browser. Eigene Dateien
   legst du in diesen Ordner und gibst im Dialog ihren Namen ein («Weitere Datei laden»).

   Wer eine Erweiterung fest einbauen will (immer geladen, ohne Schalter), trägt sie hier ein, relativ zu diesem Ordner
   und in dieser Reihenfolge; Änderungen wirken nach dem Neuladen:

     FollowUpPlugins.list([
       'meine-erweiterung.js',
     ]);

   Der Build (tools/build.cjs) stellt dieser Datei das Verzeichnis des Ordners voran (FollowUpPlugins.catalog([...])).

   ACHTUNG: Eine Erweiterung läuft mit allen Rechten der Seite. Sie kann das ganze Board lesen und ändern.
   Trage nur Dateien ein, denen du vertraust. Beschreibung: docs/PLUGINS.md (im Ordner der App). */
FollowUpPlugins.list([
]);
