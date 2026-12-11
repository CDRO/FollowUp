/* FollowUp – Backend-Schnittstelle (Muster: vendor/nonotes/packages/core/backend.js).
   Alles, was die Oberfläche mit Daten tut, läuft über ein Backend: ein Objekt mit asynchronen Methoden. Die lokale
   Ausprägung hat eines über SQLite im Browser (packages/store-local/backend-local.js). Die Methoden entsprechen den
   Funktionen in packages/data/db.js ohne das erste Argument (die Datenbank). Beschreibung: docs/BACKEND.md.

   Regeln für jedes Backend: alle Methoden sind asynchron; Fehler kommen als abgelehntes Promise mit Error und einem Feld
   code (und params für die Platzhalter der Meldung); Rückgabewerte sind einfache, JSON-taugliche Daten. */
(function (global) {
  'use strict';

  const N_ = global.NoNotesI18n.N_;

  const METHODS = [
    // Board
    'getBoard', 'setBoardName', 'setWipMode', 'setBoardSettings', 'counts',
    // Spalten
    'createColumn', 'updateColumn', 'moveColumn', 'deleteColumn', 'splitColumn', 'unsplitColumn', 'setContract', 'sortColumnByPriority',
    // Karten
    'createCard', 'updateCard', 'moveCard', 'deleteCard', 'checkMove', 'splitCard',
    // Kommentare und Arbeit
    'addComment', 'listComments', 'deleteComment',
    // Personen
    'createPerson', 'updatePerson', 'deletePerson',
    // Tags
    'createTag', 'updateTag', 'moveTag', 'deleteTag',
    // Bahnen (Swimlanes)
    'createSwimlane', 'updateSwimlane', 'setSwimlaneContract', 'moveSwimlane', 'deleteSwimlane',
    // Verlauf
    'listHistory',
    // Struktur (Spalten ohne Karten)
    'getStructure', 'applyStructure', 'setBacklogColumn',
    // Import aus einer Tabelle
    'importCards', 'previewImport',
  ];

  /** Methoden, die Daten ändern: danach meldet das Backend eine Änderung, damit die Hülle speichert. */
  const MUTATING = new Set([
    'setBoardName', 'setWipMode', 'createColumn', 'updateColumn', 'moveColumn', 'deleteColumn', 'splitColumn', 'unsplitColumn', 'setContract',
    'createPerson', 'updatePerson', 'deletePerson', 'createSwimlane', 'updateSwimlane', 'setSwimlaneContract', 'moveSwimlane', 'deleteSwimlane',
    'setBoardSettings', 'sortColumnByPriority', 'createTag', 'updateTag', 'moveTag', 'deleteTag',
    'createCard', 'updateCard', 'moveCard', 'deleteCard', 'applyStructure',
    'splitCard', 'addComment', 'deleteComment', 'setBacklogColumn', 'importCards',
  ]);

  const ERRORS = {
    NOT_FOLLOWUP_FILE: N_('Diese SQLite-Datei stammt nicht von FollowUp.'),
    NOT_SQLITE_FILE: N_('Diese Datei ist keine SQLite-Datenbank.'),
    SCHEMA_TOO_NEW: N_('Dieses Board hat Schema-Version {version}, diese App versteht nur bis {unterstuetzt}. Bitte App aktualisieren.'),
    NAME_REQUIRED: N_('Bitte einen Namen eingeben.'),
    TITLE_REQUIRED: N_('Bitte einen Titel eingeben.'),
    INVALID_WIP: N_('Die WIP-Limite ist eine ganze Zahl von 1 bis 999 oder bleibt leer.'),
    INVALID_WIP_MODE: N_('Unbekannte Einstellung für WIP-Limiten.'),
    COLUMN_NOT_FOUND: N_('Spalte nicht gefunden.'),
    CARD_NOT_FOUND: N_('Karte nicht gefunden.'),
    COLUMN_NOT_EMPTY: N_('Die Spalte «{spalte}» enthält noch Karten. Bitte wählen, wohin sie kommen.'),
    COLUMN_IS_SPLIT: N_('Die Spalte «{spalte}» ist unterteilt. Karten liegen in einem ihrer Unterstatus.'),
    ALREADY_SPLIT: N_('Die Spalte «{spalte}» ist schon unterteilt.'),
    NOT_SPLIT: N_('Die Spalte «{spalte}» ist nicht unterteilt.'),
    SUB_NOT_SPLITTABLE: N_('Ein Unterstatus lässt sich nicht weiter unterteilen.'),
    SUB_NOT_DELETABLE: N_('Ein Unterstatus lässt sich nicht einzeln löschen. Hebe dafür die Unterteilung der Spalte auf.'),
    CONTRACT_DESCRIPTION: N_('Vertrag von «{spalte}»: Die Karte braucht eine Beschreibung.'),
    CONTRACT_CHECKLIST: N_('Vertrag von «{spalte}»: Die Karte braucht eine Checkliste.'),
    CONTRACT_CHECKLIST_DONE: N_('Vertrag von «{spalte}»: Alle Punkte der Checkliste müssen erledigt sein.'),
    CONTRACT_CONFIRM: N_('Vertrag von «{spalte}»: Die Punkte des Vertrags müssen bestätigt werden.'),
    INVALID_DATE: N_('Dieses Datum gibt es nicht. Erwartet wird Jahr-Monat-Tag, zum Beispiel 2026-12-31.'),
    PERSON_NOT_FOUND: N_('Person nicht gefunden.'),
    TAG_NOT_FOUND: N_('Tag nicht gefunden.'),
    TAG_EXISTS: N_('Den Tag «{tag}» gibt es schon.'),
    SWIMLANE_NOT_FOUND: N_('Bahn nicht gefunden.'),
    CONTRACT_PEOPLE: N_('Vertrag von «{spalte}»: Der Karte müssen mindestens {n} Personen zugeteilt sein.'),
    CONTRACT_DUE: N_('Vertrag von «{spalte}»: Die Karte braucht einen Termin.'),
    CONTRACT_DUE_PAST: N_('Vertrag von «{spalte}»: Der Termin der Karte darf nicht in der Vergangenheit liegen.'),
    CONTRACT_DUE_DAYS: N_('Vertrag von «{spalte}»: Der Termin der Karte muss mindestens {n} Tage voraus liegen.'),
    CONTRACT_PRIORITY: N_('Vertrag von «{spalte}»: Die Priorität der Karte ist zu tief.'),
    CONTRACT_NO_SKIP: N_('Vertrag von «{spalte}»: Die Karte darf keine Spalte überspringen.'),
    CONTRACT_NO_BACKWARD: N_('Vertrag von «{spalte}»: Die Karte darf nicht zurück nach links.'),
    SWIMLANE_WIP: N_('Die Bahn «{bahn}» ist voll (höchstens {limite} Karten gleichzeitig in Arbeit).'),
    PERSON_WIP: N_('{person} hat schon {limite} Karten in Arbeit (Limite je Person).'),
    INVALID_PRIORITY: N_('Unbekannte Priorität.'),
    INVALID_COLOR: N_('Unbekannte Farbe.'),
    INVALID_NUMBER: N_('Hier steht eine ganze Zahl ab 1, oder das Feld bleibt leer.'),
    CONTRACT_AGENT: N_('Vertrag von «{spalte}»: Diese Punkte bestätigt ein Mensch, kein Agent: {punkte}'),
    CONTRACT_AGENT_CREATE: N_('Die Spalte «{spalte}» hat einen Vertrag. Ein Agent legt Karten nur in Spalten ohne Vertrag an.'),
    AGENT_NOT_ALLOWED: N_('Das darf nur ein Mensch in der App, kein Agent: {aktion}'),
    CHECKLIST_ITEM_NOT_FOUND: N_('Diesen Punkt der Checkliste gibt es nicht.'),
    WIP_LIMIT: N_('Die Spalte «{spalte}» ist voll (WIP-Limite {limite}).'),
    STRUCTURE_INVALID: N_('Diese Struktur lässt sich nicht lesen.'),
    STRUCTURE_EMPTY: N_('Das gewählte Board hat keine Spalten. Es gibt nichts zu übernehmen.'),
    COMMENT_BACKLOG: N_('Die Karte «{karte}» liegt noch in der Ideensammlung. Kommentare gibt es, sobald sie daraus gezogen ist.'),
    COMMENT_EMPTY: N_('Bitte einen Kommentar schreiben oder eine Zeit erfassen.'),
    COMMENT_NOT_FOUND: N_('Kommentar nicht gefunden.'),
    TIME_TRACKING_OFF: N_('Dieses Board protokolliert keine Arbeit. Einschalten unter «Board ▾ › Einstellungen…».'),
    ESTIMATES_OFF: N_('Dieses Board hat keine Zeitschätzungen. Einschalten unter «Board ▾ › Einstellungen…».'),
    INVALID_DURATION: N_('«{angabe}» ist keine Zeitangabe. Beispiele: 30m, 1h 30m, 2d, 1w 2d (ein Tag hat 8 Stunden, eine Woche 5 Tage).'),
    INVALID_COMMAND: N_('Diese Zeile lässt sich nicht lesen: «{zeile}». Beispiele: /protocol 1h 30m Testlauf, /estimate 1d 4h.'),
    TIME_FUTURE: N_('Arbeit lässt sich nicht für ein Datum in der Zukunft erfassen ({datum}).'),
    TIME_NEGATIVE: N_('So viel lässt sich nicht abziehen: erfasst sind {erfasst}.'),
    SPLIT_COUNT: N_('Eine Karte lässt sich in 2 bis {max} Karten teilen.'),
    INVALID_PREFIX: N_('Das Kürzel hat 1 bis 6 Zeichen: Buchstaben A–Z und Ziffern, vorne ein Buchstabe.'),
    IMPORT_TOO_MANY: N_('Höchstens {n} Zeilen auf einmal. Bitte die Datei aufteilen.'),
    IMPORT_NO_COLUMN: N_('Das Board hat noch keine Spalte. Bitte in der Tabelle eine Spalte angeben.'),
    CSV_EMPTY: N_('Die Datei ist leer.'),
    CSV_NO_TITLE: N_('Die erste Zeile braucht eine Spalte «{spalte}» mit dem Titel der Karte.'),
    BACKLOG_DONE: N_('Die Spalte «{spalte}» ist eine Erledigt-Spalte und kann nicht die Ideensammlung sein.'),
    MAPPING_INCOMPLETE: N_('Bitte für die Spalte «{spalte}» wählen, in welche neue Spalte ihre Karten kommen.'),
  };

  /** Ein Verschieben, das eine Regel des Boards verweigert: Vertrag einer Spalte oder Bahn, WIP-Limite der Spalte, der Bahn oder
   *  einer Person. Die Oberfläche meldet es unten links und löst das Ereignis «card:move-refused» aus (docs/PLUGINS.md, EMBED.md). */
  const MOVE_REFUSALS = ['WIP_LIMIT', 'SWIMLANE_WIP', 'PERSON_WIP', 'CONTRACT_DESCRIPTION', 'CONTRACT_CHECKLIST', 'CONTRACT_CHECKLIST_DONE',
    'CONTRACT_CONFIRM', 'CONTRACT_PEOPLE', 'CONTRACT_DUE', 'CONTRACT_DUE_PAST', 'CONTRACT_DUE_DAYS', 'CONTRACT_PRIORITY', 'CONTRACT_NO_SKIP',
    'CONTRACT_NO_BACKWARD', 'CONTRACT_AGENT'];
  const isMoveRefusal = e => !!(e && MOVE_REFUSALS.includes(e.code));

  function registerErrors(more) {
    for (const [code, text] of Object.entries(more || {})) {
      if (Object.prototype.hasOwnProperty.call(ERRORS, code)) throw new Error(`Fehlerkennung ${code} gibt es schon`); // i18n-ignore
      ERRORS[code] = text;
    }
  }

  function missing(backend) {
    return METHODS.filter(name => typeof backend[name] !== 'function');
  }

  /** Text eines Fehlers in der Sprache der Oberfläche. Kennt das Backend die Kennung nicht, bleibt seine Meldung. */
  function errorText(e) {
    const I18n = global.NoNotesI18n;
    if (e && e.code && ERRORS[e.code]) return I18n.t(ERRORS[e.code], e.params); // i18n-dynamic
    if (e && e.message) return String(e.message);
    return I18n.t('Unbekannter Fehler');
  }

  global.FollowUpBackend = { METHODS, MUTATING, ERRORS, MOVE_REFUSALS, isMoveRefusal, registerErrors, missing, errorText };
})(typeof window !== 'undefined' ? window : globalThis);
