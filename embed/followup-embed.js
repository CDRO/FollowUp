/* FollowUp v0.18.0 – eingebettete Board-Ansicht (docs/EMBED.md). Von tools/embed.cjs erzeugt, nicht von Hand ändern.
   Enthält: FollowUp (MIT), den Kern NoNotes (Sprachen, Palette) und das Paket nonotes-editor 1.4.0 (MIT); Lizenzen in LICENSE,
   NOTICE und nonotes-editor-LICENSE.txt neben dieser Datei. */
globalThis.FOLLOWUP_EMBED_VERSION = "v0.18.0";

/* ---- vendor/nonotes/packages/core/i18n.js ---- */
/* NoNotes – Sprachen.
   Der deutsche Text im Quelltext ist der Schlüssel (wie bei gettext). Ohne Sprachpaket bleibt es deutsch.
   Weitere Sprachen liegen als Dateien in lang/ und werden mit register() angemeldet; extend() ergänzt ein Paket um Texte
   einer Ausprägung oder Erweiterung (auch wenn es erst später geladen wird) und ersetzt dabei seit v4.0.0 auch Texte, die das
   Paket schon hat: die Ergänzung gewinnt.

   Im Code:   t('Neue Notiz')                               einfacher Text
              t('{n} Treffer in {ort}', { n: 3, ort: 'X' })  mit Platzhaltern
              tn('{n} Notiz', '{n} Notizen', n)             Einzahl und Mehrzahl, {n} wird gesetzt
   Im Markup: Der feste Text der Seite wird beim Start über translateDom() ersetzt, ohne Auszeichnung:
              Elemente mit reinem Text oder Textauszeichnung (code, kbd, em ...) als Ganzes nach ihrem
              innerHTML, sonst die einzelnen Textknoten; dazu die Attribute title, placeholder, aria-label, alt.

   Wichtig für den Code: Schlüssel müssen Textliterale sein (keine Verkettung), damit das Werkzeug
   tools/i18n.cjs sie findet. Beschreibung: docs/LANGUAGES.md */
(function (global) {
  'use strict';

  const SOURCE = 'de';
  const STORAGE_KEY = 'nonotes.lang';
  // Die Wahl gilt nach dem Neuladen. Chromium verliert bei einem schnellen Neuladen gelegentlich den ganzen localStorage der Seite,
  // sessionStorage nicht: dort liegt die Wahl bis zum nächsten Start noch einmal, init() schreibt sie dann wieder fest.
  const PENDING_KEY = 'nonotes.lang.pending';
  const PSEUDO = 'qps'; // Entwicklungs-Sprache: umschliesst jeden Text mit ⟦ ⟧, um nicht übersetzte Stellen zu finden

  const packs = new Map();
  let current = SOURCE;
  let started = false; // init() läuft spätestens beim ersten Gebrauch, wenn alle Sprachpakete registriert sind

  const INLINE = new Set(['A', 'B', 'I', 'U', 'S', 'EM', 'STRONG', 'CODE', 'KBD', 'SPAN', 'SMALL', 'BR', 'ABBR', 'MARK', 'SUP', 'SUB', 'DEL']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'SVG', 'TEXTAREA', 'INPUT']);
  const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];

  const extras = new Map(); // code → Map(Text → Übersetzung): Ergänzungen von Ausprägungen und Erweiterungen

  function register(code, name, messages, options) {
    const map = new Map(Object.entries(messages || {}));
    // Ergänzungen, die vor dem Paket angemeldet wurden, kommen hinzu und gewinnen gegen die Texte des Pakets (seit v4.0.0).
    for (const [k, v] of extras.get(code) || []) map.set(k, v);
    const o = options || {};
    packs.set(code, {
      code, name, locale: o.locale || code, messages: map, source: !!o.source,
      flag: typeof o.flag === 'string' ? o.flag.toUpperCase() : '', // Land der Flagge im Sprachwechsel (ISO 3166, z. B. CH)
      regions: Array.isArray(o.regions) ? o.regions.map(r => String(r).toUpperCase()) : [], // Regionen der Browsersprache, die dieses Paket bekommen
    });
  }

  /** Ergänzt die Texte einer Sprache um weitere (zum Beispiel einer Ausprägung oder Erweiterung), egal ob das Paket schon
   *  geladen ist oder erst danach kommt. Seit v4.0.0 gewinnt die Ergänzung: ein Text, den das Paket schon hat, wird ersetzt
   *  (bis v3.x blieb der des Pakets). Ein späteres extend() ersetzt ein früheres. Leere Texte ('') und andere Werte als Text
   *  oder Mehrzahl-Objekt ersetzen nichts. */
  function extend(code, messages) {
    let more = extras.get(code);
    if (!more) extras.set(code, more = new Map());
    const pack = packs.get(code);
    for (const [k, v] of Object.entries(messages || {})) {
      if (v === '' || v == null || (typeof v !== 'string' && typeof v !== 'object')) continue;
      more.set(k, v);
      if (pack) pack.messages.set(k, v);
    }
  }

  function available() {
    return [...packs.values()].map(p => ({ code: p.code, name: p.name, flag: p.flag, locale: p.locale }));
  }

  /** Das Paket zu einer Browsersprache (de-CH, es-AR, pt …): genau dieselbe Kennung oder dasselbe Gebietsschema; sonst ein Paket
   *  derselben Sprache, das die Region nennt (es-AR → es-MX); sonst das Paket, das nur die Sprache heisst (de, en), oder das erste
   *  dieser Sprache. Ohne Treffer null. */
  function match(tag) {
    const want = String(tag || '').toLowerCase();
    if (!want) return null;
    const list = [...packs.values()];
    const exact = list.find(p => p.code.toLowerCase() === want) || list.find(p => p.locale.toLowerCase() === want);
    if (exact) return exact.code;
    const parts = want.split('-');
    const base = parts[0];
    const region = (parts.slice(1).find(x => /^([a-z]{2}|\d{3})$/.test(x)) || '').toUpperCase();
    const same = list.filter(p => p.code.toLowerCase().split('-')[0] === base);
    if (!same.length) return null;
    const byRegion = region && same.find(p => p.regions.includes(region));
    return (byRegion || same.find(p => p.code.toLowerCase() === base) || same[0]).code;
  }

  function format(text, params) {
    if (!params) return text;
    return text.replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  }

  function ensureStarted() { if (!started) init(); }

  function pack() { ensureStarted(); return packs.get(current) || null; }

  function wrap(s) { return current === PSEUDO ? `⟦${s}⟧` : s; }

  /** Markiert einen Text für die Extraktion, ohne ihn zu übersetzen (für Texte in Tabellen und Konstanten). */
  function N_(key) { return key; }

  function t(key, params) {
    const p = pack();
    let text = key;
    if (p && !p.source) {
      const v = p.messages.get(key);
      if (typeof v === 'string' && v !== '') text = v;
    }
    return wrap(format(text, params));
  }

  /** Einzahl und Mehrzahl. Der Schlüssel ist die deutsche Einzahl; im Sprachpaket steht ein Objekt mit den
   *  Kategorien von Intl.PluralRules (zero, one, two, few, many, other). */
  function tn(one, other, n, params) {
    const all = Object.assign({ n }, params || {});
    const p = pack();
    let text = n === 1 ? one : other;
    if (p && !p.source) {
      const v = p.messages.get(one);
      if (v && typeof v === 'object') {
        let cat = 'other';
        try { cat = new Intl.PluralRules(p.locale).select(n); } catch (e) { /* bleibt other */ }
        text = v[cat] || v.other || text;
      }
    }
    return wrap(format(text, all));
  }

  /** Übersetzung eines Texts in der Sprache der Oberfläche, roh (ohne Pseudo-Klammern), oder null, wenn es keine gibt. */
  function variant(key) {
    const p = pack();
    const v = p && !p.source ? p.messages.get(key) : null;
    return typeof v === 'string' && v !== '' ? v : null;
  }

  /** Alle Übersetzungen eines Texts über alle Sprachpakete (zum Beispiel die Namen der Platzhalter in Vorlagen). */
  function variants(key) {
    const out = [];
    for (const p of packs.values()) {
      const v = p.messages.get(key);
      if (typeof v === 'string' && v !== '' && !out.includes(v)) out.push(v);
    }
    return out;
  }

  function locale() {
    const p = pack();
    return p ? p.locale : 'de-CH';
  }

  function language() { ensureStarted(); return current; }

  function setLanguage(code, remember) {
    started = true;
    if (code !== PSEUDO && !packs.has(code)) code = SOURCE;
    current = code;
    if (global.document && global.document.documentElement) global.document.documentElement.lang = code === PSEUDO ? SOURCE : code;
    if (remember) {
      try { global.localStorage.setItem(STORAGE_KEY, code); } catch (e) { /* egal */ }
      try { global.sessionStorage.setItem(PENDING_KEY, code); } catch (e) { /* egal */ }
    }
  }

  /** Beim Start: gespeicherte Wahl, sonst Browsersprache (match), sonst Deutsch. */
  function init() {
    started = true;
    let wanted = null;
    let pending = null;
    try { pending = global.sessionStorage.getItem(PENDING_KEY); if (pending) global.sessionStorage.removeItem(PENDING_KEY); } catch (e) { /* egal */ }
    try { if (pending) global.localStorage.setItem(STORAGE_KEY, pending); wanted = global.localStorage.getItem(STORAGE_KEY); } catch (e) { /* egal */ }
    wanted = pending || wanted;
    if (!wanted) {
      for (const l of (global.navigator && global.navigator.languages) || []) {
        wanted = match(l);
        if (wanted) break;
      }
    }
    setLanguage(wanted || SOURCE, false);
  }

  // ---------- Festes Markup ----------

  const OPAQUE = new Set(['KBD', 'CODE']); // Tastenkürzel und Code zählen nicht als zu übersetzender Text

  function collapse(s) { return s.replace(/\s+/g, ' ').trim(); }
  function hasWords(s) { return /[A-Za-zÄÖÜäöüÀ-ÿ]{2}/.test(s); }

  /** Sichtbarer Text eines Elements ohne Tastenkürzel und Code. */
  function ownText(node) {
    let s = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) s += c.nodeValue;
      else if (c.nodeType === 1 && !OPAQUE.has(c.tagName)) s += ownText(c);
    }
    return s;
  }

  /** Nur Text und Textauszeichnung (ohne Elemente mit id, die das Programm anspricht). */
  function isInlineText(node) {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) continue;
      if (c.nodeType === 1 && INLINE.has(c.tagName) && !c.id && isInlineText(c)) continue;
      return false;
    }
    return true;
  }

  /** Geht das feste Markup durch. Mit apply === false werden nur die Schlüssel gesammelt.
   *  data-i18n-skip lässt ein Element samt Inhalt aus, data-i18n erzwingt die Übersetzung eines Elements,
   *  dessen Text nur aus Tastenkürzeln besteht (zum Beispiel <kbd data-i18n>Entf</kbd>). */
  function walk(root, apply) {
    const found = new Set();
    const p = pack();
    const lookup = key => (p && !p.source ? p.messages.get(key) : undefined);
    const emit = (key, set) => {
      if (!key) return;
      found.add(key);
      if (apply) {
        const v = lookup(key);
        const text = typeof v === 'string' && v !== '' ? v : key;
        set(current === PSEUDO ? `⟦${text}⟧` : text, v !== undefined || current === PSEUDO);
      }
    };
    const visit = elm => {
      if (elm.hasAttribute('data-i18n-skip')) return;
      for (const a of ATTRS) {
        if (elm.hasAttribute(a)) {
          const val = collapse(elm.getAttribute(a));
          if (hasWords(val)) emit(val, (text, ok) => { if (ok) elm.setAttribute(a, text); });
        }
      }
      if (SKIP.has(elm.tagName.toUpperCase())) return; // Inhalt von Skripten, Feldern usw. bleibt unberührt
      const forced = elm.hasAttribute('data-i18n');
      if (elm.tagName === 'OPTION' || (elm.childNodes.length && isInlineText(elm))) {
        if (forced || hasWords(ownText(elm))) {
          emit(collapse(elm.innerHTML), (text, ok) => { if (ok) elm.innerHTML = text; });
          return;
        }
        // Ohne eigenen Text (nur Tasten): erzwungene Teile trotzdem, z. B. <dt><kbd data-i18n>Entf</kbd></dt>
        for (const c of elm.querySelectorAll('[data-i18n]')) visit(c);
        return;
      }
      for (const c of [...elm.childNodes]) {
        if (c.nodeType === 3) {
          const val = collapse(c.nodeValue);
          if (hasWords(val)) emit(val, (text, ok) => { if (ok) c.nodeValue = text; });
        } else if (c.nodeType === 1) visit(c);
      }
    };
    visit(root);
    return [...found];
  }

  function translateDom(root) {
    ensureStarted();
    if (current === SOURCE && !(pack() && !pack().source)) return;
    walk(root || global.document.body, true);
  }

  function collect(root) { return walk(root || global.document.body, false); }

  global.NoNotesI18n = { SOURCE, PSEUDO, N_, register, extend, available, match, init, setLanguage, language, locale, t, tn, translateDom, collect, format, variant, variants };
})(window);

/* ---- vendor/nonotes/lang/de.js ---- */
/* Deutsch ist die Ausgangssprache: der Text im Quelltext ist der Schlüssel. Diese Datei meldet sie nur an. */
NoNotesI18n.register('de', 'Deutsch (Schweiz)', {}, { locale: 'de-CH', source: true, flag: 'CH', regions: ['CH', 'LI'] });

/* ---- vendor/nonotes/lang/en.js ---- */
/* NoNotes – Sprachpaket English (en). Mit tools/i18n.cjs erzeugt und abgeglichen; siehe docs/LANGUAGES.md.
   Schlüssel ist der deutsche Text. Leer lassen, was nicht übersetzt ist: dann erscheint der deutsche Text. */
NoNotesI18n.register('en', 'English', {
  'Diese SQLite-Datei stammt nicht von NoNotes (keine Tabelle "notes").': 'This SQLite file does not come from NoNotes (no "notes" table).',
  'Diese Datenbank hat Schema-Version {version}, diese App versteht nur bis {unterstuetzt}. Bitte App aktualisieren.': 'This database has schema version {version}, but this app only understands up to {unterstuetzt}. Please update the app.',
  'Unter einer archivierten Notiz lässt sich nichts anlegen.': 'Nothing can be created under an archived note.',
  'Archivierte Notizen lassen sich nicht umhängen.': 'Archived notes cannot be moved.',
  'Eine Notiz kann nicht unter sich selbst hängen.': 'A note cannot be placed under itself.',
  'Zielnotiz nicht gefunden.': 'Target note not found.',
  'Notiz nicht gefunden.': 'Note not found.',
  'Aufgabe nicht gefunden.': 'Task not found.',
  'Die Aufgabe steht nicht mehr so im Text.': 'The task no longer appears like that in the text.',
  'Frage nicht gefunden.': 'Question not found.',
  'Die Frage steht nicht mehr so im Text.': 'The question no longer appears like that in the text.',
  'Diese Fassung gibt es nicht mehr.': 'This version no longer exists.',
  'Archivierte Notizen sind schreibgeschützt. Erst zurückholen.': 'Archived notes are read-only. Unarchive them first.',
  'Die Notiz wurde inzwischen von jemand anderem geändert.': 'The note has been changed by someone else in the meantime.',
  'Nur lesen: In diesem Arbeitsbereich sind Änderungen nicht erlaubt.': 'Read only: changes are not allowed in this workspace.',
  'Die Vorlage ist leer.': 'The template is empty.',
  'Vorlage nicht gefunden.': 'Template not found.',
  'Diese Datei ist keine Vorlage (Markdown, höchstens 1 MB).': 'This file is not a template (Markdown, at most 1 MB).',
  'Dieser Link lässt sich nicht hinterlegen. Erlaubt sind Webadressen, Mailadressen, Pfade und Links auf Notizen oder Bereiche.': 'This link cannot be used. Web addresses, email addresses, paths and links to notes or workspaces are allowed.',
  'Unbekannter Fehler': 'Unknown error',
  'Ohne Titel': 'Untitled',
  'Entscheid (getroffen)': 'Decision (made)',
  'Offener Entscheid': 'Open decision',
  'Frage (beantwortet)': 'Question (answered)',
  'Offene Frage': 'Open question',
  'Entschieden {datum}': 'Decided {datum}',
  'Entschieden': 'Decided',
  'Antwort': 'Answer',
  'Pfad: {pfad}': 'Path: {pfad}',
  'Erstellt {erstellt} · Geändert {geaendert}': 'Created {erstellt} · Modified {geaendert}',
  'Archiviert {datum}': 'Archived {datum}',
  'Tags: {tags}': 'Tags: {tags}',
  'Link: {link}': 'Link: {link}',
  'archiviert': 'archived',
  'Keine offenen Entscheide.': 'No open decisions.',
  'Keine offenen Fragen.': 'No open questions.',
  'Teil von «{titel}»': 'Part of “{titel}”',
  'aus': 'from',
  'Keine offenen Aufgaben.': 'No open tasks.',
  'Frist der Hauptaufgabe': 'Deadline of the parent task',
  'Teil von „{aufgabe}“': 'Part of “{aufgabe}”',
  'Offene Fragen': 'Open questions',
  'Offene Entscheide': 'Open decisions',
  'Offene Aufgaben': 'Open tasks',
  'Exportiert am {datum} mit NoNotes {version}': 'Exported on {datum} with NoNotes {version}',
  'Noch keine Notizen.': 'No notes yet.',
  'Unternotizen': 'Subnotes',
  'Die Mindmap konnte nicht als Bild gerendert werden.': 'The mind map could not be rendered as an image.',
  'PNG konnte nicht erzeugt werden.': 'The PNG could not be created.',
  'Termine von Aufgaben und Fragen aus NoNotes': 'Due dates of tasks and questions from NoNotes',
  'Aufgabe': 'Task',
  'Frage': 'Question',
  'Erledigt: {text}': 'Done: {text}',
  'Beantwortet: {text}': 'Answered: {text}',
  'Aufgabe: {text}': 'Task: {text}',
  'Frage: {text}': 'Question: {text}',
  'Aufgabe aus NoNotes': 'Task from NoNotes',
  'Frage aus NoNotes': 'Question from NoNotes',
  'Notiz: {titel}': 'Note: {titel}',
  'Antwort: {antwort}': 'Answer: {antwort}',
  'Erinnerung: {text}': 'Reminder: {text}',
  'Entfernt: {text}': 'Removed: {text}',
  'Dieser Eintrag existiert in NoNotes nicht mehr (umformuliert, gelöscht oder Notiz im Papierkorb).': 'This entry no longer exists in NoNotes (reworded, deleted, or its note is in the trash).',
  'Türkis': 'Teal',
  'Grün': 'Green',
  'Gelb': 'Yellow',
  'Orange': 'Orange',
  'Rot': 'Red',
  'Violett': 'Violet',
  'Grau': 'Grey',
  'Blau': 'Blue',
  'theme muss ein Objekt sein': 'theme must be an object',
  'theme.{modus} muss ein Objekt sein': 'theme.{modus} must be an object',
  'theme.{modus}.{name}: unbekannte Variable (erlaubt: {erlaubt})': 'theme.{modus}.{name}: unknown variable (allowed: {erlaubt})',
  'theme.{modus}.{name}: ungültiger Wert': 'theme.{modus}.{name}: invalid value',
  'theme.css muss Text ohne <style> sein': 'theme.css must be text without <style>',
  'register() braucht ein Objekt': 'register() needs an object',
  'id fehlt oder ist ungültig (a-z, 0-9, Bindestrich, 2 bis 41 Zeichen)': 'id is missing or invalid (a-z, 0-9, hyphen, 2 to 41 characters)',
  'id «{id}» ist schon vergeben': 'id “{id}” is already taken',
  'api fehlt (Schnittstellenversion, heute 1)': 'api is missing (interface version, currently 1)',
  'braucht die Schnittstelle {api}, diese App bietet {angebot}': 'needs interface {api}, this app provides {angebot}',
  'api muss mindestens 1 sein': 'api must be at least 1',
  'activate muss eine Funktion sein': 'activate must be a function',
  'deactivate muss eine Funktion sein': 'deactivate must be a function',
  'help muss ein Markdown-Text oder ein Objekt mit einem Text je Sprache sein': 'help must be Markdown text or an object with one text per language',
  'Ungültiger Dateiname: erlaubt sind Buchstaben, Ziffern, Punkt, Unterstrich, Bindestrich und Unterordner innerhalb von plugins/, Endung .js': 'Invalid file name: allowed are letters, digits, dot, underscore, hyphen and subfolders inside plugins/, ending in .js',
  'Datei nicht gefunden oder nicht lesbar': 'File not found or not readable',
  'Die Datei hat sich nicht mit register() gemeldet': 'The file did not announce itself with register()',
  'Unbekanntes Ereignis «{ereignis}» (bekannt: {bekannt})': 'Unknown event “{ereignis}” (known: {bekannt})',
  'Der Rückruf muss eine Funktion sein': 'The callback must be a function',
  'platzhalter:datum': 'date',
  'platzhalter:zeit': 'time',
  'platzhalter:wochentag': 'weekday',
  'platzhalter:woche': 'week',
  'platzhalter:jahr': 'year',
  'platzhalter:vorlage': 'template',
  'platzhalter:bereich': 'area',
  'platzhalter:ich': 'me',
  'datumsstil:kurz': 'short',
  'datumsstil:mittel': 'medium',
  'datumsstil:lang': 'long',
  'datumsstil:voll': 'full',
  'datumsstil:iso': 'iso',
  'datumsformat:TT.MM.JJJJ': 'dd.mm.yyyy',
  'datumsformat:JJJJ-MM-TT': 'yyyy-mm-dd',
  'Vorlage': 'Template',
  'Der Browser-Speicher ist voll.': 'The browser storage is full.',
  'Der Browser-Speicher lässt sich gerade nicht beschreiben.': 'The browser storage cannot be written right now.',
  'Die Datei ist gerade nicht erreichbar, etwa weil das Netzlaufwerk fehlt oder die Datei verschoben wurde.': 'The file cannot be reached right now, for example because the network drive is missing or the file was moved.',
  'Keine Berechtigung für die Datei.': 'No permission for the file.',
  'Die Datei ist gesperrt, vielleicht hat ein anderes Programm sie offen.': 'The file is locked; perhaps another program has it open.',
  'Die Datei hat sich während des Zugriffs verändert.': 'The file changed while it was being accessed.',
  'Die Datei lässt sich gerade nicht lesen.': 'The file cannot be read right now.',
  'Auf dem Laufwerk ist kein Platz mehr.': 'There is no space left on the drive.',
  'Die Datei war nach dem Schreiben nicht vollständig.': 'The file was incomplete after writing.',
  'Der Zugriff wurde abgebrochen.': 'The access was cancelled.',
  'Unerwarteter Fehler beim Zugriff auf die Datei.': 'Unexpected error while accessing the file.',
  'SQLite konnte nicht geladen werden.': 'SQLite could not be loaded.',
  'Meine Notizen': 'My notes',
  'Aus „{name}“ geladen': 'Loaded from “{name}”',
  'Aus Browser-Speicher geladen ({label})': 'Loaded from browser storage ({label})',
  'Neue Datenbank': 'New database',
  'Achtung: kein Browser-Speicher verfügbar. Bitte eine Datenbankdatei anlegen oder regelmässig eine Kopie herunterladen.': 'Warning: no browser storage available. Please create a database file or download a copy regularly.',
  'Ungespeicherte Änderungen': 'Unsaved changes',
  'Speichern…': 'Saving…',
  'Noch nicht gespeichert: {grund}': 'Not saved yet: {grund}',
  'Noch nicht gespeichert – wird weiter versucht. {grund}': 'Not saved yet – still trying. {grund}',
  'Jetzt erneut versuchen': 'Try again now',
  'Kopie herunterladen': 'Download a copy',
  'Details': 'Details',
  'Eine ungespeicherte Änderung vom letzten Mal übernommen': { one: 'One unsaved change from last time applied', other: '{n} unsaved changes from last time applied' },
  'Eine ungespeicherte Änderung an „{titel}“ wurde nicht übernommen, weil die Notiz inzwischen anders geändert wurde.': { one: 'An unsaved change to “{titel}” was not applied because the note has been changed differently in the meantime.', other: '{n} unsaved changes (first to “{titel}”) were not applied because the notes have been changed differently in the meantime.' },
  'Text anzeigen…': 'Show text…',
  'Ungespeicherte Änderung vom letzten Mal': 'Unsaved change from last time',
  'Verwerfen': 'Discard',
  'Gespeichert {zeit}': 'Saved {zeit}',
  'Speichern fehlgeschlagen: {fehler}': 'Saving failed: {fehler}',
  'Fast alle Notizen wären weg: gespeichert sind {alt}, jetzt wären es {neu}. Gespeichert wird erst nach deiner Entscheidung.': 'Almost all notes would be gone: {alt} are saved, now there would be {neu}. Nothing is saved until you decide.',
  'Gespeicherten Stand laden': 'Load the saved version',
  'Trotzdem speichern': 'Save anyway',
  'Nicht gespeichert: bitte entscheiden (Leiste oben)': 'Not saved: please decide (bar at the top)',
  'Gespeicherter Stand geladen': 'Saved version loaded',
  'Die Datei „{name}“ wurde ausserhalb dieser Sitzung geändert. Gespeichert wird erst nach deiner Entscheidung.': 'The file “{name}” was changed outside this session. Nothing is saved until you decide.',
  'In einem anderen Tab dieses Browsers wurde inzwischen gespeichert. Gespeichert wird erst nach deiner Entscheidung.': 'Another tab of this browser has saved in the meantime. Nothing is saved until you decide.',
  'Datei laden (meine Änderungen verwerfen)': 'Load file (discard my changes)',
  'Stand dort laden (meine Änderungen verwerfen)': 'Load the state from there (discard my changes)',
  'Meine Fassung behalten (Datei überschreiben)': 'Keep my version (overwrite the file)',
  'Meine Fassung behalten (dort überschreiben)': 'Keep my version (overwrite there)',
  'Datei „{name}“ neu geladen': 'File “{name}” reloaded',
  'Aus dem anderen Tab übernommen': 'Taken over from the other tab',
  'Laden fehlgeschlagen: {fehler}': 'Loading failed: {fehler}',
  'Änderungen aus „{name}“ mit deinen zusammengeführt': 'Changes from “{name}” merged with yours',
  'Änderungen aus dem anderen Tab mit deinen zusammengeführt': 'Changes from the other tab merged with yours',
  '(nur diese Sitzung)': '(this session only)',
  'Änderungen werden in diese Datei und in den Browser-Speicher geschrieben.': 'Changes are written to this file and to browser storage.',
  '(nicht verbunden)': '(not connected)',
  'Die Datei ist gemerkt, aber noch nicht freigegeben.': 'The file is remembered but access has not been granted yet.',
  'Nur Browser-Speicher': 'Browser storage only',
  'Daten liegen im {label} dieses Browsers.': 'Data is kept in this browser’s {label}.',
  'Klicken: Bereich wechseln oder anlegen (Alt+1 … 9, Alt+0).': 'Click: switch or create a workspace (Alt+1 … 9, Alt+0).',
  'Empfohlen: eine Datenbankdatei anlegen. Dann liegt alles in einer echten .sqlite-Datei, die du sichern und mitnehmen kannst.': 'Recommended: create a database file. Then everything lives in a real .sqlite file that you can back up and take with you.',
  'Dieser Browser kann nicht direkt in Dateien schreiben. Sichere regelmässig eine Kopie und importiere sie bei Bedarf.': 'This browser cannot write to files directly. Save a copy regularly and import it when needed.',
  'Der Zugriff auf „{name}“ wurde verweigert. Änderungen landen vorerst nur im Browser-Speicher.': 'Access to “{name}” was denied. For now, changes are only stored in browser storage.',
  'Datenbankdatei „{name}“ gemerkt. Zum Weiterarbeiten in dieser Datei einmal verbinden.': 'Database file “{name}” remembered. Connect once to keep working in this file.',
  'Mit Datei verbinden': 'Connect to file',
  'Verbindung trennen': 'Disconnect',
  '„{name}“ lässt sich gerade nicht lesen: {grund}': '“{name}” cannot be read right now: {grund}',
  'Mit „{name}“ verbunden; der neuere Stand der Datei wurde geladen': 'Connected to “{name}”; the newer version of the file was loaded',
  'Mit „{name}“ verbunden': 'Connected to “{name}”',
  'Verbinden fehlgeschlagen: {fehler}': 'Connecting failed: {fehler}',
  '{n} MB': '{n} MB',
  '{n} KB': '{n} KB',
  '„{name}“ wird gelesen … {gelesen} von {gesamt}': 'Reading “{name}” … {gelesen} of {gesamt}',
  '„{name}“ wird gelesen …': 'Reading “{name}” …',
  'Abgleich mit der Datei „{name}“ … {gelesen} von {gesamt}': 'Syncing with the file “{name}” … {gelesen} of {gesamt}',
  'Abgleich mit der Datei „{name}“ …': 'Syncing with the file “{name}” …',
  'Abgleich mit „{name}“ abgebrochen; es gilt die Kopie im Browser-Speicher.': 'Syncing with “{name}” cancelled; the copy in the browser storage applies.',
  'Mit „{name}“ abgeglichen': 'Synced with “{name}”',
  'Kein Schreibzugriff auf die Datei': 'No write access to the file',
  'Datenbankdatei „{name}“ angelegt': 'Database file “{name}” created',
  'Datei anlegen fehlgeschlagen: {fehler}': 'Creating the file failed: {fehler}',
  '„{datei}“ gehört zum Bereich „{name}“. Dorthin wechseln?': '“{datei}” belongs to the workspace “{name}”. Switch to it?',
  '„{name}“ öffnen?': 'Open “{name}”?',
  'Die aktuell angezeigte Notiz wird durch den Inhalt der Datei ersetzt.': { one: 'The note currently shown will be replaced by the contents of the file.', other: 'The {n} notes currently shown will be replaced by the contents of the file.' },
  'Bei Bedarf vorher „Kopie herunterladen“.': 'If needed, use “Download copy” first.',
  '„{name}“ geöffnet': '“{name}” opened',
  'Datei öffnen fehlgeschlagen: {fehler}': 'Opening the file failed: {fehler}',
  'Dateiverbindung getrennt. Daten bleiben im Browser-Speicher.': 'File disconnected. Data stays in browser storage.',
  'Kopie heruntergeladen': 'Copy downloaded',
  '„{name}“ importieren?': 'Import “{name}”?',
  'Die aktuell angezeigte Notiz wird ersetzt': { one: 'The note currently shown will be replaced', other: 'The {n} notes currently shown will be replaced' },
  ', auch in der verbundenen Datei „{name}“.': ', also in the connected file “{name}”.',
  '„{name}“ importiert': '“{name}” imported',
  'Import fehlgeschlagen: {fehler}': 'Import failed: {fehler}',
  'Diese Daten wurden mit einer neueren NoNotes-Version gespeichert (Schema {n}); diese App ist {version} (Schema {m}). Bitte die neuere Version verwenden. Es wurde nichts verändert.': 'This data was saved by a newer NoNotes version (schema {n}); this app is {version} (schema {m}). Please use the newer version. Nothing was changed.',
  'Diese Daten sind keine NoNotes-Datenbank. Es wurde nichts verändert.': 'This data is not a NoNotes database. Nothing was changed.',
  'Diese Daten lassen sich nicht öffnen: sie sind beschädigt oder unvollständig. Es wurde nichts verändert. Bitte erneut versuchen; hilft das nicht, eine Sicherung verwenden.': 'This data cannot be opened: it is damaged or incomplete. Nothing was changed. Please try again; if that does not help, use a backup.',
  'Diese Daten konnten nicht gelesen werden, zum Beispiel weil das Netzlaufwerk gerade nicht erreichbar ist. Es wurde nichts verändert. Bitte erneut versuchen.': 'This data could not be read, for example because the network drive is not reachable right now. Nothing was changed. Please try again.',
  'Das Lesen wurde abgebrochen. Es wurde nichts verändert.': 'Reading was cancelled. Nothing was changed.',
  'Der Zugriff auf die Datei „{name}“ wurde verweigert. Ohne Zugriff wird nichts angezeigt und nichts gespeichert.': 'Access to the file “{name}” was denied. Without access, nothing is shown and nothing is saved.',
  'Die Daten liegen in der Datei „{name}“. Zum Öffnen einmal mit der Datei verbinden; bis dahin wird nichts angezeigt und nichts gespeichert.': 'The data is in the file “{name}”. Connect to the file once to open it; until then nothing is shown and nothing is saved.',
  'Betroffen: die Datei „{name}“.': 'Affected: the file “{name}”.',
  'Betroffen: die Kopie im Browser-Speicher.': 'Affected: the copy in the browser storage.',
  'Bereich: „{name}“': 'Workspace: “{name}”',
  'Meldung: {fehler}': 'Message: {fehler}',
  'Neuere Daten: bitte die neuere NoNotes-Version verwenden': 'Newer data: please use the newer NoNotes version',
  'Daten konnten nicht gelesen werden': 'Data could not be read',
  'Laden abgebrochen': 'Loading cancelled',
  'Mit der Datei verbinden': 'Connect to the file',
  'Daten lassen sich nicht öffnen': 'Data cannot be opened',
  'Dateiverbindung trennen': 'Disconnect file',
  'Erneut versuchen': 'Try again',
  'Bereich „{name}“ öffnen': 'Open workspace “{name}”',
  'Daten unverändert herunterladen': 'Download the data unchanged',
  'Sicherungen…': 'Backups…',
  'Bitte zuerst entscheiden, welche Fassung gilt (Leiste oben).': 'Please first decide which version applies (bar at the top).',
  'Die Änderungen in „{name}“ konnten nicht gespeichert werden. Trotzdem wechseln? Sie gehen dann verloren.': 'The changes in “{name}” could not be saved. Switch anyway? They will be lost.',
  'Bereich „{name}“: aus „{datei}“ geladen': 'Workspace “{name}”: loaded from “{datei}”',
  'Bereich „{name}“': 'Workspace “{name}”',
  'Neuer Bereich „{name}“. Empfohlen: eine eigene Datenbankdatei, damit die Notizen nicht nur im Browser liegen.': 'New workspace “{name}”. Recommended: a database file of its own, so the notes are not only stored in the browser.',
  'Datenbankdatei anlegen…': 'Create database file…',
  'Später': 'Later',
  'Name des neuen Bereichs:': 'Name of the new workspace:',
  'Bereich anlegen fehlgeschlagen: {fehler}': 'Creating the workspace failed: {fehler}',
  '„{datei}“ ist schon offen.': '“{datei}” is already open.',
  'Neuer Name für den Bereich „{name}“:': 'New name for the workspace “{name}”:',
  'Der Bereich heisst jetzt „{name}“.': 'The workspace is now called “{name}”.',
  'Umbenennen fehlgeschlagen: {fehler}': 'Renaming failed: {fehler}',
  'Bereich „{name}“ aus der Liste entfernen?': 'Remove the workspace “{name}” from the list?',
  'Die Kopie im Browser wird gelöscht. Die Datei „{datei}“ bleibt auf der Platte und lässt sich später wieder als Bereich öffnen.': 'The copy in the browser is deleted. The file “{datei}” stays on disk and can be opened as a workspace again later.',
  'Die Notizen dieses Bereichs liegen nur im Browser-Speicher und werden gelöscht. Vorher «Kopie herunterladen», wenn du sie behalten willst.': 'The notes of this workspace are only stored in the browser and will be deleted. Use “Download copy” first if you want to keep them.',
  'Entfernen fehlgeschlagen: {fehler}': 'Removing failed: {fehler}',
  'Der Bereich „{name}“ wurde in einem anderen Tab entfernt.': 'The workspace “{name}” was removed in another tab.',
  'Den Bereich „{name}“ gibt es in diesem Browser nicht. Geöffnet ist „{aktiv}“.': 'There is no workspace “{name}” in this browser. “{aktiv}” is open.',
  'Bereich „{name}“ anlegen': 'Create workspace “{name}”',
  'Schliessen': 'Close',
  'Adresse von „{name}“ kopiert': 'Address of “{name}” copied',
  'Adresse des Bereichs „{name}“ (mit Ctrl+C kopieren):': 'Address of the workspace “{name}” (copy with Ctrl+C):',
  'NoNotes öffnet den Bereich „{name}“.': 'NoNotes is opening the workspace “{name}”.',
  'Falls nichts geschieht: hier klicken.': 'If nothing happens: click here.',
  'Diese Datei wurde von NoNotes angelegt. Wird der Ordner der App verschoben, eine neue anlegen.': 'This file was created by NoNotes. If the app’s folder is moved, create a new one.',
  'Startdatei (HTML)': 'Start file (HTML)',
  'Startdatei „{datei}“ gespeichert. Ein Doppelklick öffnet den Bereich „{name}“.': 'Start file “{datei}” saved. A double-click opens the workspace “{name}”.',
  'Startdatei „{datei}“ heruntergeladen. Auf den Desktop verschieben; ein Doppelklick öffnet den Bereich „{name}“.': 'Start file “{datei}” downloaded. Move it to the desktop; a double-click opens the workspace “{name}”.',
  'Neuer Bereich…': 'New workspace…',
  'Datei als Bereich öffnen…': 'Open file as workspace…',
  'Bereich umbenennen…': 'Rename workspace…',
  'Adresse kopieren': 'Copy address',
  'Startdatei für den Desktop…': 'Start file for the desktop…',
  'Bereich entfernen…': 'Remove workspace…',
  'Bereich: „{name}“ (einer von {n}; Adresse: index.html#w={id})': 'Workspace: “{name}” (one of {n}; address: index.html#w={id})',
  'Browser-Speicher: {label}': 'Browser storage: {label}',
  '(Kopie vorhanden)': '(copy available)',
  'Datenbankdatei: „{name}“, verbunden': 'Database file: “{name}”, connected',
  ', wird gemerkt': ', remembered',
  'Datenbankdatei: „{name}“ gemerkt, noch nicht verbunden': 'Database file: “{name}” remembered, not connected yet',
  'Datenbankdatei: keine. Empfehlung: unter Datenbank → Datenbankdatei anlegen…': 'Database file: none. Recommendation: use Database → Create database file…',
  'Datenbankdatei: dieser Browser kann nicht direkt in Dateien schreiben; nutze Kopie herunterladen / importieren.': 'Database file: this browser cannot write to files directly; use Download copy / Import.',
  'Es gibt ungespeicherte Änderungen (werden gleich geschrieben).': 'There are unsaved changes (they will be written shortly).',
  'Alle Änderungen sind gespeichert.': 'All changes are saved.',
  'Diese Sicherung gibt es nicht mehr.': 'This backup no longer exists.',
  'Erst den Bereich öffnen, dann wiederherstellen.': 'Open the workspace first, then restore.',
  'Diese Sicherung lässt sich nicht öffnen.': 'This backup cannot be opened.',
  'IndexedDB nicht verfügbar': 'IndexedDB is not available',
  'IndexedDB konnte nicht geöffnet werden': 'IndexedDB could not be opened',
  'IndexedDB ist blockiert': 'IndexedDB is blocked',
  'IndexedDB-Transaktion fehlgeschlagen': 'IndexedDB transaction failed',
  'IndexedDB-Transaktion abgebrochen': 'IndexedDB transaction aborted',
  'kein Browser-Speicher': 'no browser storage',
  'Kein Browser-Speicher verfügbar': 'No browser storage available',
  'Ohne IndexedDB kann sich die App die Datei nicht merken': 'Without IndexedDB the app cannot remember the file',
  'Kalenderdatei (iCalendar)': 'Calendar file (iCalendar)',
  'Dieser Browser kann keine Ordner verbinden.': 'This browser cannot connect folders.',
  'Wird im Ordner «{ordner}» gespeichert und steht in allen Bereichen bereit.': 'Will be saved in the folder “{ordner}” and is available in all areas.',
  'Wird im Ordner «{ordner}» gespeichert; der Browser fragt dafür nach deiner Erlaubnis.': 'Will be saved in the folder “{ordner}”; the browser will ask for your permission.',
  'Wird als Datei heruntergeladen und in diesem Browser für alle Bereiche gemerkt. Unter «Datenbank → Vorlagen…» lässt sich der Ordner templates/ verbinden; dann landen neue Vorlagen direkt dort.': 'Will be downloaded as a file and kept in this browser for all areas. Under “Database → Templates…” you can connect the templates/ folder; new templates then go straight there.',
  'Der Ordner «{ordner}» ist verbunden, aber noch nicht freigegeben: unter «Vorlagen verwalten…» erlauben.': 'The folder “{ordner}” is connected but not yet allowed: allow it under “Manage templates…”.',
  'Im Ordner «{ordner}» liegen keine Vorlagen (.md).': 'There are no templates (.md) in the folder “{ordner}”.',
  'Noch keine Vorlagen. Verbinde unter «Vorlagen verwalten…» den Ordner templates/ neben index.html oder speichere eine Notiz über «Notiz → Als Vorlage speichern…».': 'No templates yet. Connect the templates/ folder next to index.html under “Manage templates…” or save a note via “Note → Save as template…”.',
  'Im Bereich «{bereich}» stellt NoNotes jetzt {n} Notiz um.': { one: 'In the area “{bereich}”, NoNotes now converts {n} note.', other: 'In the area “{bereich}”, NoNotes now converts {n} notes.' },
  'Kopiert': 'Copied',
  'vom ersten Speichern nach dem Öffnen': 'from the first save after opening',
  'regelmässig (alle 30 Minuten)': 'regularly (every 30 minutes)',
  'vor einem Import': 'before an import',
  'vor dem Öffnen einer anderen Datei': 'before opening another file',
  'vor dem Wiederherstellen': 'before restoring',
  'vor dem Zusammenführen': 'before merging',
  'vor dem Übernehmen eines Stands von aussen': 'before taking over a version from outside',
  'ein Stand von aussen, der überschrieben wurde': 'a version from outside that was overwritten',
  'ungespeicherte Änderungen': 'unsaved changes',
  'beschädigte Browser-Kopie': 'damaged browser copy',
  '{n} Notiz': { one: '{n} note', other: '{n} notes' },
  'Herunterladen': 'Download',
  'Wiederherstellen': 'Restore',
  'Den Stand vom {zeit} wiederherstellen? Der jetzige Stand wird vorher selbst gesichert.': 'Restore the version from {zeit}? The current version is backed up first.',
  'Stand vom {zeit} wiederhergestellt': 'Version from {zeit} restored',
  'Wiederherstellen fehlgeschlagen: {fehler}': 'Restoring failed: {fehler}',
  'Noch keine Sicherungen in diesem Bereich.': 'No backups in this workspace yet.',
  'Es ist keine Ausprägung geladen.': 'No edition is loaded.',
  'Sprache: {sprache}': 'Language: {sprache}',
  'Sprache': 'Language',
  'Es gibt noch keine Aufgaben oder Fragen mit Termin.': 'There are no tasks or questions with a due date yet.',
  '{n} Termin: {offen} offen': { one: '{n} event: {offen} open', other: '{n} events: {offen} open' },
  '{n} erledigt/beantwortet (als abgesagt)': '{n} done/answered (as cancelled)',
  '{n} entfernt (als abgesagt)': '{n} removed (as cancelled)',
  'Gemerkte Datei: „{name}“. «Kalenderdatei aktualisieren» überschreibt sie mit dem aktuellen Stand.': 'Remembered file: “{name}”. “Update calendar file” overwrites it with the current state.',
  'Noch keine Kalenderdatei gemerkt. «Kalenderdatei anlegen…» fragt einmal nach dem Speicherort und merkt ihn sich.': 'No calendar file remembered yet. “Create calendar file…” asks for the location once and remembers it.',
  'Kalenderdatei aktualisieren': 'Update calendar file',
  'Kalenderdatei anlegen…': 'Create calendar file…',
  'Kalenderdatei heruntergeladen: {gesamt} Termine (Version {version})': 'Calendar file downloaded: {gesamt} events (version {version})',
  'Kein Schreibzugriff auf die Kalenderdatei': 'No write access to the calendar file',
  'Kalenderdatei „{name}“ aktualisiert: {gesamt} Termine (Version {version})': 'Calendar file “{name}” updated: {gesamt} events (version {version})',
  'Kalenderexport fehlgeschlagen: {fehler}': 'Calendar export failed: {fehler}',
  'Dieser Browser kann nicht direkt in Ordner schreiben; das ZIP enthält dieselben Dateien.': 'This browser cannot write to folders directly; the ZIP contains the same files.',
  'Export wird vorbereitet…': 'Preparing export…',
  'Export gespeichert: {n} Dateien in „{name}“': 'Export saved: {n} files in “{name}”',
  'Export als ZIP heruntergeladen ({n} Dateien)': 'Export downloaded as ZIP ({n} files)',
  'Export fehlgeschlagen: {fehler}': 'Export failed: {fehler}',
  'PDF wird erstellt…': 'Creating PDF…',
  'PDF wird erstellt: {n} von {gesamt} Dateien…': 'Creating PDF: {n} of {gesamt} files…',
  'PDF heruntergeladen: {name} ({n} Seite)': { one: 'PDF downloaded: {name} ({n} page)', other: 'PDF downloaded: {name} ({n} pages)' },
  'PDF-Export gespeichert: {n} Dateien in „{name}“': 'PDF export saved: {n} files in “{name}”',
  'PDF-Export als ZIP heruntergeladen ({n} Dateien)': 'PDF export downloaded as ZIP ({n} files)',
  'PDF-Export fehlgeschlagen: {fehler}': 'PDF export failed: {fehler}',
  'Hauptfarbe: {farbe}': 'Accent colour: {farbe}',
  'Design: {name}': 'Theme: {name}',
  'Standard': 'Default',
  'Versand': 'Send',
  'Die Notiz als PDF per E-Mail oder über das Teilen-Fenster verschicken': 'Send the note as a PDF by email or through the share window',
  'Frühere Fassungen von «{titel}»': 'Earlier versions of “{titel}”',
  'Noch keine früheren Fassungen. Eine Fassung entsteht, sobald du nach einer Pause weiterarbeitest.': 'No earlier versions yet. A version is created as soon as you continue working after a pause.',
  '{datum}: Umstellung auf v3.0.0, Termine mit «>» statt «@». Ältere Fassungen zeigen sie teils noch mit «@».': '{datum}: conversion to v3.0.0, due dates with “>” instead of “@”. Older versions may still show them with “@”.',
  'von {name}': 'by {name}',
  'Titel danach geändert': 'Title changed afterwards',
  'danach +{plus} −{minus} Zeichen': 'afterwards +{plus} −{minus} characters',
  'Fassung vom {datum} von {name}: «{titel}»': 'Version from {datum} by {name}: “{titel}”',
  'Fassung vom {datum}: «{titel}»': 'Version of {datum}: “{titel}”',
  'Grün: kommt beim Wiederherstellen dazu. Rot, durchgestrichen: geht dabei verloren.': 'Green: added when restoring. Red, struck through: lost when restoring.',
  'Fassung vom {datum} wiederhergestellt': 'Version of {datum} restored',
  'Den Verlauf dieser Notiz löschen? Der aktuelle Text bleibt erhalten.': 'Delete the history of this note? The current text is kept.',
  'Erweiterung «{name}»: {fehler}': 'Extension “{name}”: {fehler}',
  '{was} braucht label (Text) und action (Funktion)': '{was} needs label (text) and action (function)',
  '{was} braucht ein Element': '{was} needs an element',
  '{was} braucht eine Funktion': '{was} needs a function',
  '{was} braucht label (Text) und entweder action oder panel (Funktion)': '{was} needs label (text) and either action or panel (function)',
  'tables.format braucht eine Funktion': 'tables.format needs a function',
  'Erweiterung «{name}» eingeschaltet': 'Extension “{name}” switched on',
  'Erweiterung «{name}» ausgeschaltet': 'Extension “{name}” switched off',
  'aktiv': 'active',
  'Fehler': 'Error',
  'geladen': 'loaded',
  'ausgeschaltet': 'off',
  'verfügbar': 'available',
  'Ein': 'On',
  'Bringt ein Design mit; Auswahl im Menü Datenbank.': 'Includes a theme; choose it in the Database menu.',
  'Fest eingetragen in plugins/plugins.js; lässt sich hier nicht ausschalten.': 'Listed permanently in plugins/plugins.js; cannot be switched off here.',
  'Ausgeschaltet. Was die Erweiterung selbst eingerichtet hat, verschwindet beim nächsten Laden der Seite.': 'Switched off. Whatever the extension set up itself disappears the next time the page is loaded.',
  'Im Ordner plugins/ wurde keine Erweiterung gefunden. Eine Datei dort ablegen und unten ihren Namen eingeben; Anleitung und Beispiele liegen im Ordner plugins/.': 'No extension was found in the plugins/ folder. Put a file there and enter its name below; instructions and examples are in the plugins/ folder.',
  'Eingeschaltet': 'Switched on',
  'Verfügbar im Ordner plugins/': 'Available in the plugins/ folder',
  'Aufgaben': 'Tasks',
  '{n} offene Aufgabe': { one: '{n} open task', other: '{n} open tasks' },
  '{n} überfällig': '{n} overdue',
  'Alle Tags': 'All tags',
  'Fragen': 'Questions',
  '{n} offene Frage': { one: '{n} open question', other: '{n} open questions' },
  'Entscheide': 'Decisions',
  '{n} offener Entscheid': { one: '{n} open decision', other: '{n} open decisions' },
  '{n} Treffer': { one: '{n} match', other: '{n} matches' },
  'Archiv ausblenden': 'Hide archive',
  'Archiv anzeigen': 'Show archive',
  'Verweise ausblenden': 'Hide references',
  'Verweise anzeigen': 'Show references',
  '{n} Notiz ausgewählt': { one: '{n} note selected', other: '{n} notes selected' },
  'Diese Notiz: „{titel}“': 'This note: “{titel}”',
  'Diese Notiz': 'This note',
  '„{titel}“ mit Unternotizen ({anzahl})': '“{titel}” with subnotes ({anzahl})',
  'Diese Notiz mit Unternotizen': 'This note with subnotes',
  'Ausgewählte Notizen ({anzahl})': 'Selected notes ({anzahl})',
  'Ausgewählte Notizen (keine Auswahl)': 'Selected notes (nothing selected)',
  'Alle Notizen ({gesamt})': 'All notes ({gesamt})',
  'offene Entscheide': 'open decisions',
  'getroffene Entscheide': 'decisions made',
  'alle Entscheide': 'all decisions',
  'offene Fragen': 'open questions',
  'beantwortete Fragen': 'answered questions',
  'alle Fragen': 'all questions',
  'Entscheide drucken': 'Print decisions',
  'Fragen und Antworten drucken': 'Print questions and answers',
  'Nur offene Entscheide': 'Open decisions only',
  'Nur offene Fragen': 'Open questions only',
  'Nur getroffene Entscheide': 'Decisions made only',
  'Nur beantwortete Fragen': 'Answered questions only',
  'Alle Entscheide': 'All decisions',
  'Alle Fragen': 'All questions',
  'Linien für handschriftliche Entscheide bei offenen Entscheiden': 'Lines for handwritten decisions under open decisions',
  'Linien für handschriftliche Antworten bei offenen Fragen': 'Lines for handwritten answers under open questions',
  'Wie angezeigt: {filter} ({anzahl})': 'As shown: {filter} ({anzahl})',
  'Tag „{tag}“': 'Tag “{tag}”',
  'an @{person}': 'to @{person}',
  'Suche „{suche}“': 'Search “{suche}”',
  'Treffer {n} von {anzahl}': 'Match {n} of {anzahl}',
  'Gelöscht {datum}': 'Deleted {datum}',
  'Keine Treffer.': 'No matches.',
  'Der Papierkorb ist leer.': 'The trash is empty.',
  'Das Archiv ist leer. Archivierte Notizen sind ausgeblendet, bleiben aber durchsuchbar.': 'The archive is empty. Archived notes are hidden but remain searchable.',
  'Noch keine Notizen. Lege mit „Neue Notiz“ los.': 'No notes yet. Get started with “New note”.',
  'Diese Notiz ist archiviert (seit {datum}) und schreibgeschützt.': 'This note is archived (since {datum}) and read-only.',
  'Tag „{name}“ entfernen': 'Remove tag “{name}”',
  'Tag {name} entfernen': 'Remove tag {name}',
  'Es gibt keine Notiz „{titel}“. Jetzt als Unternotiz anlegen?': 'There is no note “{titel}”. Create it now as a subnote?',
  'Es gibt keine Notiz „{titel}“': 'There is no note “{titel}”',
  '{n} Frage, alle beantwortet': { one: '{n} question, all answered', other: '{n} questions, all answered' },
  '{n} offene Frage von {gesamt}': { one: '{n} open question out of {gesamt}', other: '{n} open questions out of {gesamt}' },
  '{n} Entscheid, alle getroffen': { one: '{n} decision, made', other: '{n} decisions, all made' },
  '{n} offener Entscheid von {gesamt}': { one: '{n} open decision of {gesamt}', other: '{n} open decisions of {gesamt}' },
  'Erstellt {erstellt} · Geändert {geaendert} von {name}': 'Created {erstellt} · Changed {geaendert} by {name}',
  '{n} Notiz im Papierkorb': { one: '{n} note in the trash', other: '{n} notes in the trash' },
  '{n} Notiz im Archiv': { one: '{n} note in the archive', other: '{n} notes in the archive' },
  '{n} im Archiv': '{n} in the archive',
  'Diese Notiz liegt im Papierkorb.': 'This note is in the trash.',
  'Diese Notiz gibt es nicht (mehr).': 'This note does not exist (any more).',
  'Notiz in „{name}“ öffnen': 'Open note in “{name}”',
  'Notiz öffnen: {link}': 'Open note: {link}',
  'Öffnen: {pfad}': 'Open: {pfad}',
  'Pfad kopieren: {pfad}': 'Copy path: {pfad}',
  'Link öffnen: {link}': 'Open link: {link}',
  'Knoten „{titel}“': 'Node “{titel}”',
  'Link hinterlegt': 'Link saved',
  'Link entfernt': 'Link removed',
  '„{titel}“ mit {n} Unternotiz': { one: '“{titel}” with {n} subnote', other: '“{titel}” with {n} subnotes' },
  '„{titel}“ hat keine Unternotizen: der neue Bereich beginnt leer.': '“{titel}” has no subnotes: the new workspace starts empty.',
  'Bitte einen Namen angeben.': 'Please enter a name.',
  'Wird ausgelöst…': 'Detaching…',
  'Nicht ausgelöst': 'Not detached',
  '{n} Notiz in den neuen Bereich „{name}“ ausgelöst': { one: '{n} note detached into the new workspace “{name}”', other: '{n} notes detached into the new workspace “{name}”' },
  'Neuer Bereich „{name}“. Hier bleibt der Knoten mit einem Link dorthin; die ausgelösten Notizen liegen im Papierkorb.': 'New workspace “{name}”. The node stays here with a link to it; the detached notes are in the trash.',
  'Bereich öffnen': 'Open workspace',
  'Auslösen fehlgeschlagen: {fehler}': 'Detaching failed: {fehler}',
  'Pfad kopiert: {pfad}': 'Path copied: {pfad}',
  'Pfad kopiert – im Explorer einfügen: {pfad}': 'Path copied – paste it into Explorer: {pfad}',
  'Pfad (mit Ctrl+C kopieren):': 'Path (copy with Ctrl+C):',
  'Ordner öffnen': 'Open folder',
  'Öffnen': 'Open',
  'Pfad kopieren': 'Copy path',
  'Link zu „{titel}“ kopiert': 'Link to “{titel}” copied',
  'Link zu „{titel}“ (mit Ctrl+C kopieren):': 'Link to “{titel}” (copy with Ctrl+C):',
  'Unter einer archivierten Notiz lässt sich nichts anlegen. Erst zurückholen.': 'Nothing can be created under an archived note. Unarchive it first.',
  'Die letzten Änderungen an dieser Notiz konnten nicht gespeichert werden. Trotzdem wechseln? Sie gehen dann verloren.': 'The latest changes to this note could not be saved. Switch anyway? They will be lost.',
  'Änderungen von {name} wurden mit deinen zusammengeführt': 'Changes by {name} have been merged with yours',
  'Änderungen von jemand anderem wurden mit deinen zusammengeführt': 'Changes by someone else have been merged with yours',
  'Zu viele gleichzeitige Änderungen. Es wird gleich erneut versucht.': 'Too many simultaneous changes. Trying again in a moment.',
  'Die Notiz wurde inzwischen gelöscht. Dein Text bleibt im Editor.': 'The note has been deleted in the meantime. Your text stays in the editor.',
  '«{titel}» wurde von {name} geändert, während du daran gearbeitet hast. Beide haben dieselbe Stelle verschieden geändert:': '“{titel}” was changed by {name} while you were working on it. You both changed the same place differently:',
  '«{titel}» wurde von jemand anderem geändert, während du daran gearbeitet hast. Beide haben dieselbe Stelle verschieden geändert:': '“{titel}” was changed by someone else while you were working on it. You both changed the same place differently:',
  'Grün: deine Fassung. Blau: die neue Fassung der anderen. Die Stellen davor und danach sind schon zusammengeführt.': 'Green: your version. Blue: the other person’s new version. The places before and after are already merged.',
  'Titel: strittige Stelle {nummer}': 'Title: disputed place {nummer}',
  'Text: strittige Stelle {nummer}': 'Text: disputed place {nummer}',
  '(nichts)': '(nothing)',
  'Meine Fassung': 'My version',
  'Neue Fassung': 'New version',
  'Neue Fassung übernommen': 'New version taken over',
  'Beide Fassungen mit Markierungen gespeichert': 'Both versions saved with markers',
  'Deine Fassung behalten': 'Your version kept',
  'Diese Notiz wurde von jemand anderem geändert. Gespeichert wird erst nach deiner Entscheidung.': 'This note was changed by someone else. Nothing is saved until you decide.',
  'Konflikt anzeigen': 'Show conflict',
  'in sieben Tagen': 'in seven days',
  'Platzhalter, die beim Anlegen ersetzt werden: {liste}': 'Placeholders replaced when a note is created: {liste}',
  'Das Datum mit Format: {beispiele}': 'The date with a format: {beispiele}',
  'Unternotiz mitnehmen ({n})': { one: 'Include sub-note ({n})', other: 'Include sub-notes ({n})' },
  'Keine Unternotizen': 'No sub-notes',
  'Heutiges Datum ({datum}) durch {platzhalter} ersetzen': 'Replace today’s date ({datum}) with {platzhalter}',
  'Vorlage «{name}» im Ordner «{ordner}» gespeichert.': 'Template “{name}” saved in the folder “{ordner}”.',
  'Vorlage «{name}» heruntergeladen und in diesem Browser gemerkt.': 'Template “{name}” downloaded and kept in this browser.',
  'Vorlage «{name}» gespeichert.': 'Template “{name}” saved.',
  '{n} Bild weggelassen.': { one: '{n} image left out.', other: '{n} images left out.' },
  'Vorlage konnte nicht gespeichert werden: {fehler}': 'Template could not be saved: {fehler}',
  'Vorlage einfügen': 'Insert template',
  'Neue Notiz aus Vorlage': 'New note from template',
  'Einfügen': 'Insert',
  'Anlegen': 'Create',
  'Der Text der Vorlage kommt an die Stelle des Cursors, ihre Unternotizen unter diese Notiz.': 'The text of the template goes where the cursor is, its sub-notes under this note.',
  'Die neue Notiz kommt unter «{titel}».': 'The new note goes under “{titel}”.',
  'Die neue Notiz kommt auf die oberste Stufe.': 'The new note goes on the top level.',
  'im Ordner': 'in the folder',
  'nur in diesem Browser': 'only in this browser',
  'Noch keine Vorlagen.': 'No templates yet.',
  'Dazu {n} Unternotiz:': { one: 'Plus {n} sub-note:', other: 'Plus {n} sub-notes:' },
  'Vorlage «{name}» eingefügt.': 'Template “{name}” inserted.',
  'Notiz aus Vorlage «{name}» angelegt.': 'Note created from template “{name}”.',
  'Vorlage konnte nicht angewendet werden: {fehler}': 'Template could not be applied: {fehler}',
  'Dieser Browser kann keine Ordner verbinden: Vorlagen werden heruntergeladen und in diesem Browser gemerkt. In Edge oder Chrome lässt sich der Ordner templates/ verbinden.': 'This browser cannot connect folders: templates are downloaded and kept in this browser. In Edge or Chrome the templates/ folder can be connected.',
  'Kein Ordner verbunden. Verbinde den Ordner templates/ neben index.html: NoNotes liest dann die Vorlagen darin und speichert neue direkt dort, für alle Bereiche.': 'No folder connected. Connect the templates/ folder next to index.html: NoNotes then reads the templates in it and saves new ones straight there, for all areas.',
  'Ordner verbinden…': 'Connect folder…',
  'Verbunden mit dem Ordner «{ordner}».': 'Connected to the folder “{ordner}”.',
  'Anderen Ordner wählen…': 'Choose another folder…',
  'Trennen': 'Disconnect',
  '{n} Vorlage im Ordner schreibt Termine noch mit «@» (vor v3.0.0): {dateien}. NoNotes liest sie richtig; umgestellt steht in der Datei «>».': { one: '{n} template in the folder still writes due dates with “@” (before v3.0.0): {dateien}. NoNotes reads it correctly; converted, the file says “>”.', other: '{n} templates in the folder still write due dates with “@” (before v3.0.0): {dateien}. NoNotes reads them correctly; converted, the files say “>”.' },
  'Auf «>» umstellen': 'Convert to “>”',
  '{n} Vorlage umgestellt.': { one: '{n} template converted.', other: '{n} templates converted.' },
  'Verbunden mit dem Ordner «{ordner}». Der Browser braucht noch deine Erlaubnis, ihn zu lesen.': 'Connected to the folder “{ordner}”. The browser still needs your permission to read it.',
  'Zugriff erlauben': 'Allow access',
  'Der Browser hat den Zugriff auf den Ordner «{ordner}» verweigert.': 'The browser denied access to the folder “{ordner}”.',
  'Vorlagen sind Markdown-Dateien (.md) mit Titel, Text und Unternotizen. Sie gelten für alle Bereiche in diesem Browser.': 'Templates are Markdown files (.md) with title, text and sub-notes. They apply to all areas in this browser.',
  'Entfernen': 'Remove',
  'Vorlage «{name}» entfernen?': 'Remove template “{name}”?',
  'Vorlage «{name}» entfernt.': 'Template “{name}” removed.',
  '«{datei}»: {fehler}': '“{datei}”: {fehler}',
  '{n} Vorlage hinzugefügt.': { one: '{n} template added.', other: '{n} templates added.' },
  'Inhalt: {notizen}, {papierkorb} im Papierkorb, Bilder {kb} KB': 'Contents: {notizen}, {papierkorb} in the trash, images {kb} KB',
  'Beantwortet': 'Answered',
  'Entscheide durchsuchen…': 'Search decisions…',
  'Fragen durchsuchen…': 'Search questions…',
  'Entscheide drucken (Ctrl+P)': 'Print decisions (Ctrl+P)',
  'Fragen und Antworten drucken (Ctrl+P)': 'Print questions and answers (Ctrl+P)',
  'Alle Personen': 'All people',
  '{anzahl} von {gesamt} · {offen} offen': '{anzahl} of {gesamt} · {offen} open',
  'Notiz öffnen': 'Open note',
  '{n} Entscheid': { one: '{n} decision', other: '{n} decisions' },
  '{n} Frage': { one: '{n} question', other: '{n} questions' },
  'Keine offenen Entscheide. Eine Zeile, die mit „?!“ beginnt, wird zum Entscheid; „@kürzel“ nennt, wer entscheiden soll.': 'No open decisions. A line starting with “?!” becomes a decision; “@handle” names who should decide.',
  'Noch keine getroffenen Entscheide.': 'No decisions made yet.',
  'Noch keine Entscheide. Eine Zeile, die mit „?!“ beginnt, wird zum Entscheid.': 'No decisions yet. A line starting with “?!” becomes a decision.',
  'Keine offenen Fragen. Eine Zeile, die mit „?“ beginnt, wird zur Frage, optional mit „>15.10.2026“ am Ende.': 'No open questions. A line starting with “?” becomes a question, optionally with “>15.10.2026” at the end.',
  'Noch keine beantworteten Fragen.': 'No answered questions yet.',
  'Noch keine Fragen. Eine Zeile, die mit „?“ beginnt, wird zur Frage.': 'No questions yet. A line starting with “?” becomes a question.',
  'Mehr anzeigen': 'Show more',
  'Weniger anzeigen': 'Show less',
  'Entscheid bearbeiten': 'Edit decision',
  'Entscheiden': 'Decide',
  'Antwort bearbeiten': 'Edit answer',
  'Beantworten': 'Answer',
  'Zur Notiz': 'Go to note',
  'Gestellt {datum}': 'Asked {datum}',
  'Beantwortet {datum}': 'Answered {datum}',
  'Entscheid…': 'Decision…',
  'Antwort…': 'Answer…',
  'Entscheid': 'Decision',
  'Speichern': 'Save',
  'Abbrechen': 'Cancel',
  'Entscheid gespeichert': 'Decision saved',
  'Antwort gespeichert': 'Answer saved',
  'Entscheid entfernt': 'Decision removed',
  'Antwort entfernt': 'Answer removed',
  'Entscheid konnte nicht gespeichert werden: {fehler}': 'The decision could not be saved: {fehler}',
  'Antwort konnte nicht gespeichert werden: {fehler}': 'The answer could not be saved: {fehler}',
  '{n} Erinnerung, die nächste {datum}': { one: '{n} reminder, the next {datum}', other: '{n} reminders, the next {datum}' },
  'Erinnerung {datum}': 'Reminder {datum}',
  'Ohne Person': 'No person',
  '{n} Aufgabe': { one: '{n} task', other: '{n} tasks' },
  'Keine offenen Aufgaben. Eine Zeile „- [ ] Text“ wird zur Aufgabe, optional mit „>15.10.2026“ am Ende.': 'No open tasks. A line “- [ ] Text” becomes a task, optionally with “>15.10.2026” at the end.',
  'Noch keine erledigten Aufgaben.': 'No completed tasks yet.',
  'Noch keine Aufgaben. Eine Zeile „- [ ] Text“ wird zur Aufgabe.': 'No tasks yet. A line “- [ ] Text” becomes a task.',
  'Aufgabe wieder öffnen': 'Reopen task',
  'Aufgabe abhaken': 'Tick task',
  'Über die Hauptaufgabe': 'Via the parent task',
  'Doppelklick: Aufgabe samt Unteraufgaben abschliessen': 'Double-click: complete the task together with its subtasks',
  'Unteraufgaben offen': 'subtasks open',
  'Erledigt, aber {offen} von {gesamt} Unteraufgaben offen': 'Done, but {offen} of {gesamt} subtasks are still open',
  '{erledigt} von {gesamt} Unteraufgaben erledigt': '{erledigt} of {gesamt} subtasks done',
  'überfällig': 'overdue',
  'heute': 'today',
  'Erledigt {datum}': 'Done {datum}',
  'Erfasst {datum}': 'Added {datum}',
  'Aufgabe erledigt': 'Task done',
  'Aufgabe wieder geöffnet': 'Task reopened',
  'Aufgabe konnte nicht geändert werden: {fehler}': 'The task could not be changed: {fehler}',
  'Aufgabe mit allen Unteraufgaben erledigt': 'Task and all its subtasks done',
  'offene Aufgaben': 'open tasks',
  'erledigte Aufgaben': 'completed tasks',
  'alle Aufgaben': 'all tasks',
  '„{titel}“': '“{titel}”',
  'diese Notiz': 'this note',
  'Die Unternotiz rückt zum übergeordneten Knoten auf.': { one: 'The subnote moves up to the parent node.', other: '{n} subnotes move up to the parent node.' },
  'Soll {name} in den Papierkorb verschoben werden?{hinweis}': 'Move {name} to the trash?{hinweis}',
  'Nichts zu archivieren': 'Nothing to archive',
  '{name} und {n} Unternotiz archivieren?': { one: 'Archive {name} and {n} subnote?', other: 'Archive {name} and {n} subnotes?' },
  '{name} archivieren?': 'Archive {name}?',
  '{n} Notizen archivieren (mit Unternotizen insgesamt {gesamt})?': 'Archive {n} notes ({gesamt} including subnotes)?',
  '{n} Notizen archivieren?': 'Archive {n} notes?',
  'Archivierte Notizen sind ausgeblendet, bleiben aber durchsuchbar und lassen sich einzeln zurückholen.': 'Archived notes are hidden but remain searchable and can be unarchived one by one.',
  '{n} Notiz archiviert': { one: '{n} note archived', other: '{n} notes archived' },
  'Notiz': 'Note',
  '{name} zurückgeholt, dazu {n} übergeordnete Notiz': { one: '{name} unarchived, plus {n} parent note', other: '{name} unarchived, plus {n} parent notes' },
  '{name} zurückgeholt': '{name} unarchived',
  'Notiz wiederhergestellt (liegt weiterhin im Archiv)': 'Note restored (still in the archive)',
  'Notiz wiederhergestellt': 'Note restored',
  'Soll {name} endgültig gelöscht werden? Das lässt sich nicht rückgängig machen.': 'Permanently delete {name}? This cannot be undone.',
  'Die Notiz im Papierkorb endgültig löschen?': { one: 'Permanently delete the note in the trash?', other: 'Permanently delete all {n} notes in the trash?' },
  'Mindmap als Bild in die Zwischenablage kopiert': 'Mind map copied to the clipboard as an image',
  'Ab «{titel}» als Bild in die Zwischenablage kopiert': 'Copied from “{titel}” to the clipboard as an image',
  '{n} Ast als Bild in die Zwischenablage kopiert': { one: '{n} branch copied to the clipboard as an image', other: '{n} branches copied to the clipboard as an image' },
  'Dieser Browser legt keine Bilder in die Zwischenablage; das Bild wurde heruntergeladen.': 'This browser cannot put images on the clipboard; the image was downloaded instead.',
  'Neue Notiz aus Vorlage…': 'New note from template…',
  'Unternotiz aus Vorlage…': 'Sub-note from template…',
  'Neue Notiz': 'New note',
  'Einpassen': 'Fit',
  'Alles ausklappen': 'Expand all',
  'Alles einklappen': 'Collapse all',
  'Hauptäste neu verteilen': 'Rebalance main branches',
  'Verteilt die Hauptäste ausgewogen auf beide Seiten.': 'Spreads the main branches evenly over both sides.',
  'Als Bild kopieren': 'Copy as image',
  'Titel ändern': 'Change title',
  'Alles drucken…': 'Print all…',
  'Ansicht': 'View',
  'Unternotizen ausklappen': 'Expand subnotes',
  'Unternotizen einklappen': 'Collapse subnotes',
  'Einklappen': 'Collapse',
  'Die Notiz (bei einer Mehrfachauswahl alle markierten) unter dem übergeordneten Knoten ausblenden': 'Hide this note (or all selected notes) under its parent node',
  'Andere einklappen': 'Collapse others',
  'Alle anderen Notizen unter demselben übergeordneten Knoten ausblenden': 'Hide all other notes under the same parent node',
  'Alle wieder zeigen': 'Show all again',
  'Die ausgeblendeten Notizen dieses Knotens und seiner Nachbarn wieder zeigen': 'Show the hidden notes of this node and its neighbours again',
  'Den Weg von der Wurzel und diesen Ast als Bild in die Zwischenablage kopieren': 'Copy the path from the root and this branch to the clipboard as an image',
  'Zurückholen': 'Unarchive',
  'Löschen': 'Delete',
  'Entf': 'Del',
  'Unternotiz anlegen': 'Add subnote',
  'Umbenennen': 'Rename',
  'Ausgabe': 'Output',
  'Drucken…': 'Print…',
  'Link': 'Link',
  'Link kopieren': 'Copy link',
  'Link öffnen': 'Open link',
  'Link ändern…': 'Change link…',
  'Link entfernen': 'Remove link',
  'Link hinterlegen…': 'Add link…',
  'Am Knoten einen Link auf eine Webseite, eine Datei, eine Notiz oder einen Bereich hinterlegen': 'Give the node a link to a web page, a file, a note or a workspace',
  'Als Vorlage speichern…': 'Save as template…',
  'Ordnen': 'Arrange',
  'Nach oben': 'Move up',
  'Nach unten': 'Move down',
  'Auf die rechte Seite': 'Move to the right side',
  'Auf die linke Seite': 'Move to the left side',
  'In neuen Bereich auslösen…': 'Detach into new workspace…',
  'Diese Notiz wird die Wurzel eines neuen Bereichs, ihre Unternotizen ziehen mit': 'This note becomes the root of a new workspace; its subnotes move with it',
  'Archivieren…': 'Archive…',
  'Ausgefüllte Platzhalter bleiben stehen.': 'Filled-in placeholders are kept.',
  'Ausgefüllte Platzhalter werden zu Text.': 'Filled-in placeholders become plain text.',
  'NoNotes konnte nicht starten.': 'NoNotes could not start.',
  'In Unterknoten auslagern (Strg+Alt+U)': 'Move into a subnote (Ctrl+Alt+U)',
  'In Unterknoten auslagern': 'Move into a subnote',
  'Ausgelagerter Text': 'Moved text',
  '(Titel aus dem ersten Satz)': '(title from the first sentence)',
  'Der ausgewählte Text hat sich inzwischen geändert.': 'The selected text has changed in the meantime.',
  'Inzwischen ist eine andere Notiz offen.': 'Another note is open now.',
  'Text in {n} Unterknoten ausgelagert': { one: 'Text moved into {n} subnote', other: 'Text moved into {n} subnotes' },
  '{n} Unterknoten angelegt. Hier steht ein Verweis darauf.': { one: '{n} subnote created. A link to it stands here.', other: '{n} subnotes created. Links to them stand here.' },
  'Rückgängig': 'Undo',
  'Auslagern fehlgeschlagen: {fehler}': 'Moving into a subnote failed: {fehler}',
  'Die Verweise stehen nicht mehr so im Text; Rückgängig geht nicht mehr.': 'The links are no longer in the text as they were; undo is no longer possible.',
  'Auslagern rückgängig gemacht; die neuen Unterknoten liegen im Papierkorb.': 'Undone; the new subnotes are in the trash.',
  'Rückgängig fehlgeschlagen: {fehler}': 'Undo failed: {fehler}',
  'Ausklappen': 'Expand',
  '{n} ausgeblendete Notiz – Klick zeigt sie wieder': { one: '{n} hidden note – click to show it again', other: '{n} hidden notes – click to show them again' },
  'Verweis von „{von}“ auf „{nach}“': 'Reference from “{von}” to “{nach}”',
  'Inhalt': 'Contents',
  'Mindmap': 'Mind map',
  '{titel}: {n} Notiz': { one: '{titel}: {n} note', other: '{titel}: {n} notes' },
  'Gedruckt {datum}': 'Printed {datum}',
  'Keine Notizen ausgewählt.': 'No notes selected.',
  'Fragen und Antworten': 'Questions and answers',
  '{n} Entscheid, davon {offen} offen': { one: '{n} decision, {offen} open', other: '{n} decisions, {offen} open' },
  '{n} Frage, davon {offen} offen': { one: '{n} question, {offen} open', other: '{n} questions, {offen} open' },
  'Keine Entscheide in dieser Auswahl.': 'No decisions in this selection.',
  'Keine Fragen in dieser Auswahl.': 'No questions in this selection.',
  '(Frist der Hauptaufgabe)': '(deadline of the parent task)',
  'über die Hauptaufgabe: {personen}': 'via the parent task: {personen}',
  '{erledigt}/{gesamt} Unteraufgaben': '{erledigt}/{gesamt} subtasks',
  'erledigt {datum}': 'done {datum}',
  '{n} Aufgabe, davon {offen} offen': { one: '{n} task, {offen} open', other: '{n} tasks, {offen} open' },
  'Keine Aufgaben in dieser Auswahl.': 'No tasks in this selection.',
  'Anbei die Notiz «{titel}» als PDF.': 'Please find the note “{titel}” attached as a PDF.',
  'Mail-Entwurf «{datei}» heruntergeladen. Öffne ihn: er geht im Mail-Programm als neues Mail mit dem PDF auf.': 'Email draft “{datei}” downloaded. Open it: it opens in your mail program as a new email with the PDF attached.',
  'Versand fehlgeschlagen: {fehler}': 'Sending failed: {fehler}',
  '«{datei}» geteilt.': '“{datei}” shared.',
  'Teilen abgebrochen.': 'Sharing cancelled.',
  'Das PDF «{datei}» ist bereit.': 'The PDF “{datei}” is ready.',
  'Teilen': 'Share',
  'E-Mail': 'Email',
  'Die Notiz als PDF in einem Mail-Entwurf (.eml) herunterladen; geöffnet geht er als neues Mail mit Anhang auf (klassisches Outlook, Thunderbird)': 'Download the note as a PDF in an email draft (.eml); opened, it becomes a new email with the attachment (classic Outlook, Thunderbird)',
  'Die Notiz als PDF an das Teilen-Fenster des Systems geben, zum Beispiel an das Mail-Programm': 'Hand the note as a PDF to the system share window, for example to your mail program',
  'Dieser Browser kann keine Dateien teilen; es bleibt der Mail-Entwurf.': 'This browser cannot share files; the email draft remains.',
  'Datum wählen': 'Pick a date',
  'Heute': 'Today',
  'Morgen': 'Tomorrow',
  'Nächste Woche': 'Next week',
  'Voriger Monat': 'Previous month',
  'Nächster Monat': 'Next month',
  'Uhrzeit': 'Time',
  'Uhrzeit (leer = ohne)': 'Time (empty = none)',
  '←/→ Tag · ↑/↓ Woche · Bild↑/↓ Monat · Tab weiter · Enter einsetzen · Esc schliessen': '←/→ day · ↑/↓ week · PgUp/PgDn month · Tab next · Enter insert · Esc close',
  'bis {datum}': 'by {datum}',
  'Erinnerung {daten}': { one: 'Reminder {daten}', other: 'Reminders {daten}' },
  'Überfällig': 'Overdue',
  'Diese Woche': 'This week',
  'Ohne Termin': 'No due date',
  'Erledigt': 'Done',
  'Text': 'Text',
  'hervorgehoben': 'highlighted',
  'Code': 'Code',
  'Titel': 'Title',
  'Bearbeiten': 'Edit',
  'Geteilt': 'Split',
  'Vorschau': 'Preview',
  'Fett (Ctrl+B)': 'Bold (Ctrl+B)',
  'Fett': 'Bold',
  'Kursiv (Ctrl+I)': 'Italic (Ctrl+I)',
  'Kursiv': 'Italic',
  'Durchgestrichen': 'Strikethrough',
  'Hervorheben: Farbe wählen (Ctrl+Shift+H: gelb)': 'Highlight: choose colour (Ctrl+Shift+H: yellow)',
  'Hervorheben': 'Highlight',
  'Liste': 'List',
  'Nummerierte Liste': 'Numbered list',
  'Aufgabe (Kästchen zum Abhaken)': 'Task (checkbox to tick off)',
  'Termin am Zeilenende: Datum wählen (auch «>» tippen, Strg+Leertaste auf einem Termin ändert ihn)': 'Due date at the end of the line: pick a date (or type “>”; Ctrl+Space on a date changes it)',
  'Termin': 'Due date',
  'Zitat': 'Quote',
  'Codeblock': 'Code block',
  'Trennlinie': 'Horizontal rule',
  'Tabelle einfügen: Grösse im Raster wählen (bis 8 × 10)': 'Insert table: choose the size in the grid (up to 8 × 10)',
  'Tabelle einfügen': 'Insert table',
  'Link (Ctrl+K)': 'Link (Ctrl+K)',
  'Verweis auf eine Notiz [[Titel]]': 'Reference to a note [[Title]]',
  'Verweis auf Notiz': 'Reference to note',
  'Bild einfügen (auch per Einfügen aus der Zwischenablage oder Ablegen auf dem Text)': 'Insert image (also by pasting from the clipboard or dropping onto the text)',
  'Bild einfügen': 'Insert image',
  'Zeile als Frage markieren, mehrere Zeilen als Block (Ctrl+Shift+F)': 'Mark line as a question, several lines as a block (Ctrl+Shift+F)',
  'Zeile als Antwort markieren (Ctrl+Shift+A)': 'Mark line as an answer (Ctrl+Shift+A)',
  'Zeile als Entscheid markieren, mehrere Zeilen als Block (Ctrl+Shift+D)': 'Mark line as decision, several lines as a block (Ctrl+Shift+D)',
  'Überschrift…': 'Heading…',
  'Überschrift 1': 'Heading 1',
  'Überschrift 2': 'Heading 2',
  'Überschrift 3': 'Heading 3',
  'Überschrift 4': 'Heading 4',
  'Normaler Text': 'Normal text',
  'Notiz… (Markdown; Zeile mit ? = Frage, ?! = Entscheid, darunter Zeilen mit ! = Antwort; [[Titel]] verweist auf eine Notiz)': 'Note… (Markdown; a line with ? = question, ?! = decision, lines below it with ! = answer; [[Title]] refers to a note)',
  'Überschrift': 'Heading',
  'Überschrift setzen': 'Set heading',
  'Formatierung': 'Formatting',
  'Vorlage einfügen oder diesen Text als Vorlage speichern': 'Insert a template or save this text as a template',
  'Vorlagen': 'Templates',
  'Darstellung': 'Display',
  'Hilfe: alles, was der Editor kann (F1)': 'Help: everything the editor can do (F1)',
  'Hilfe': 'Help',
  'Frühere Fassungen dieses Texts': 'Earlier versions of this text',
  'Verlauf…': 'History…',
  'Aktionen': 'Actions',
  'Personen': 'People',
  'Notizen': 'Notes',
  'Anhänge': 'Attachments',
  'Termine stehen am Ende einer Zeile mit Text, etwa einer Aufgabe: «- [ ] Offerte einholen >30.10.2026».': 'Due dates go at the end of a line with text, such as a task: “- [ ] Get quotes >30.10.2026”.',
  '{n} passende Notiz': { one: '{n} matching note', other: '{n} matching notes' },
  'Keine passende Notiz': 'No matching note',
  'Grösse der Tabelle: Pfeiltasten, Enter fügt ein': 'Table size: arrow keys, Enter inserts',
  'Titelzeile': 'Header row',
  'Titelspalte': 'Header column',
  'Mit Rahmen (mehrzeilige Felder)': 'With borders (multi-line cells)',
  'Tabelle mit Rahmen aus «+---+»: Felder dürfen mehrere Zeilen haben und sich über mehrere Spalten ziehen. Ohne: einfache Tabelle wie bei GitHub': 'Table with borders drawn with “+---+”: cells can have several lines and span several columns. Without: a simple table as on GitHub',
  '{spalten} × {zeilen}': '{spalten} × {zeilen}',
  'Grösse wählen': 'Choose a size',
  'Spalte {n}': 'Column {n}',
  'Farbe der Hervorhebung': 'Highlight colour',
  'Hervorhebung entfernen': 'Remove highlight',
  '{farbe} (Vorgabe)': '{farbe} (default)',
  'Erste Zeile als Titel, bleibt beim Scrollen oben und steht im Druck auf jeder Seite': 'First row as header; stays at the top when scrolling and is printed on every page',
  'Erste Spalte als Titel': 'First column as header',
  'Titel hervorheben': 'Highlight headers',
  'Titelzeile und Titelspalte im Ton der Hauptfarbe': 'Header row and header column in a tint of the accent colour',
  'Zeile darüber einfügen': 'Insert row above',
  'Zeile darunter einfügen': 'Insert row below',
  'Zeile löschen': 'Delete row',
  'Spalte links einfügen': 'Insert column left',
  'Spalte rechts einfügen': 'Insert column right',
  'Spalte löschen': 'Delete column',
  'Mit dem Feld rechts verbinden': 'Merge with cell to the right',
  'Das Feld zieht sich über beide Spalten, der Text kommt untereinander': 'The cell spans both columns; the texts are stacked',
  'Das Feld zieht sich über beide Spalten; die Tabelle bekommt dafür einen Rahmen': 'The cell spans both columns; the table gets borders for this',
  'Feld teilen': 'Split cell',
  'Der Text bleibt im ersten Feld': 'The text stays in the first cell',
  'In einfache Tabelle umwandeln': 'Convert to simple table',
  'Ohne Rahmen, wie bei GitHub: verbundene Felder werden geteilt, Zeilen im Feld mit <br> verbunden': 'Without borders, as on GitHub: merged cells are split, lines in a cell are joined with <br>',
  'In Tabelle mit Rahmen umwandeln': 'Convert to table with borders',
  'Mit mehrzeiligen Feldern: aus <br> wird eine neue Zeile im Feld': 'With multi-line cells: each <br> becomes a new line in the cell',
  'In den Text einfügen': 'Insert into text',
  'Bild „{name}“ aus dieser Notiz entfernen? Verweise im Text zeigen danach ins Leere.': 'Remove image “{name}” from this note? References in the text will then point nowhere.',
  'Nur Bilder können angehängt werden.': 'Only images can be attached.',
  'Bild wird eingefügt…': { one: 'Inserting image…', other: 'Inserting {n} images…' },
  'Bild konnte nicht eingefügt werden: {fehler}': 'The image could not be inserted: {fehler}',
  'Platzhalter ausfüllen: Tab springt zum nächsten, Umschalt+Tab zurück, Esc beendet.': 'Fill in the placeholders: Tab jumps to the next, Shift+Tab back, Esc ends.',
  'Tab: nächster Platzhalter · Umschalt+Tab: voriger · Esc: fertig': 'Tab: next placeholder · Shift+Tab: previous · Esc: done',
  'Platzhalter «{name}» aufgelöst.': 'Placeholder “{name}” resolved.',
  'Alle Platzhalter dieser Notiz aufgelöst.': 'All placeholders of this note resolved.',
  'Platzhalter «{name}» auflösen': 'Resolve placeholder “{name}”',
  'Der Text bleibt, die Markierung als Platzhalter fällt weg': 'The text stays, only the placeholder marking goes',
  'Alle Platzhalter der Notiz auflösen': 'Resolve all placeholders of the note',
  'Vorlage einfügen…': 'Insert template…',
  'Bernstein': 'Amber',
  'Limette': 'Lime',
  'Smaragd': 'Emerald',
  'Cyan': 'Cyan',
  'Himmelblau': 'Sky',
  'Indigo': 'Indigo',
  'Purpur': 'Purple',
  'Pink': 'Pink',
  'Platzhalter «{name}»: noch auszufüllen': 'Placeholder “{name}”: still to fill in',
  'Platzhalter «{name}»': 'Placeholder “{name}”',
  'optional': 'optional',
  'Video: {anbieter}': 'Video: {anbieter}',
  'Anhang {nummer} fehlt': 'Attachment {nummer} is missing',
  '[Bild „{name}“ fehlt]': '[Image “{name}” is missing]',
  'Anhang': 'Attachment',
  'Video von {anbieter}': 'Video from {anbieter}',
  'Beim Laden erfährt {anbieter} deine IP-Adresse.': 'When it loads, {anbieter} learns your IP address.',
  'Hier lässt {anbieter} das Einbetten nicht zu. Öffne das Video auf der Seite des Anbieters.': '{anbieter} does not allow embedding here. Open the video on the provider’s site.',
  'Video laden': 'Load video',
  'Auf {anbieter} öffnen': 'Open on {anbieter}',
  '{offen} von {n} Unterentscheid offen': { one: '{offen} of {n} sub-decision open', other: '{offen} of {n} sub-decisions open' },
  '{n} Unterentscheid getroffen': { one: '{n} sub-decision taken', other: 'All {n} sub-decisions taken' },
  '{offen} von {n} Unterfrage offen': { one: '{offen} of {n} sub-question open', other: '{offen} of {n} sub-questions open' },
  '{n} Unterfrage beantwortet': { one: '{n} sub-question answered', other: 'All {n} sub-questions answered' },
  'Frist {datum}': 'Deadline {datum}',
  'erledigt': 'done',
  'offen': 'open',
  'provide braucht eine Funktion': 'provide needs a function',
  '{n} Unteraufgabe ist noch offen': { one: '{n} subtask is still open', other: '{n} subtasks are still open' },
  'Datenbank ▾': 'Database ▾',
  'Bereiche…': 'Workspaces…',
  'Datenbankdatei öffnen…': 'Open database file…',
  'Kopie herunterladen (.sqlite)': 'Download copy (.sqlite)',
  'Aus Datei importieren…': 'Import from file…',
  'Als Markdown exportieren…': 'Export as Markdown…',
  'Als PDF exportieren…': 'Export as PDF…',
  'Vorlagen…': 'Templates…',
  'Termine in Kalender exportieren (.ics)…': 'Export due dates to calendar (.ics)…',
  'Datenablage erklärt…': 'How your data is stored…',
  'Hilfe (F1)': 'Help (F1)',
  'Erweiterungen…': 'Extensions…',
  'Design': 'Theme',
  'Was im Kontextmenü eines Knotens unter «Ausgabe» steht (gilt für diesen Browser)': 'What appears under “Output” in the context menu of a node (applies to this browser)',
  'E-Mail und Teilen': 'Email and share',
  'Nur E-Mail (Entwurf)': 'Email only (draft)',
  'Nur Teilen': 'Share only',
  'Hauptfarbe': 'Accent colour',
  'Neue Notiz unter der Auswahl (Tab)': 'New note under the selection (Tab)',
  'Neue Notiz aus einer Vorlage unter der Auswahl': 'New note from a template under the selection',
  'Aus Vorlage…': 'From template…',
  'Alles einpassen (0)': 'Fit everything (0)',
  'Verkleinern (−)': 'Zoom out (−)',
  'Verkleinern': 'Zoom out',
  'Vergrössern (+)': 'Zoom in (+)',
  'Vergrössern': 'Zoom in',
  'Drucken (Ctrl+P)': 'Print (Ctrl+P)',
  'Die Mindmap so, wie sie zu sehen ist, als Bild in die Zwischenablage kopieren; ist ein Knoten gewählt, ab diesem Knoten (Ctrl+C)': 'Copy the mind map as you see it to the clipboard as an image; with a node selected, from that node (Ctrl+C)',
  'Archivierte Notizen in der Mindmap ein- oder ausblenden': 'Show or hide archived notes in the mind map',
  'Querverweise ([[Titel*]] im Text) als gestrichelte Linien ein- oder ausblenden': 'Show or hide cross-references ([[Title*]] in the text) as dashed lines',
  'Suchen…': 'Search…',
  'Notizen durchsuchen': 'Search notes',
  'Doppelklick öffnet · Rechtsklick für Aktionen · Ziehen hängt um': 'Double-click opens · Right-click for actions · Dragging moves',
  'Mindmap der Notizen': 'Mind map of the notes',
  'Titel bearbeiten': 'Edit title',
  'Filter': 'Filter',
  'Offen': 'Open',
  'Alle': 'All',
  'Sortierung': 'Sort order',
  'Nach Fälligkeit': 'By due date',
  'Nach Notiz': 'By note',
  'Fragen durchsuchen': 'Search questions',
  'Nach Tag filtern': 'Filter by tag',
  'Nach Person filtern': 'Filter by person',
  'Nach Person': 'By person',
  'Aufgaben durchsuchen…': 'Search tasks…',
  'Aufgaben durchsuchen': 'Search tasks',
  'Aufgaben als Checkliste drucken (Ctrl+P)': 'Print tasks as a checklist (Ctrl+P)',
  'Notizliste': 'Note list',
  'Neue Notiz (Alt+N)': 'New note (Alt+N)',
  'Bereich': 'Scope',
  'Archiv': 'Archive',
  'Papierkorb': 'Trash',
  'Papierkorb leeren': 'Empty trash',
  'Editor': 'Editor',
  'Wähle links eine Notiz oder lege eine neue an.': 'Choose a note on the left or create a new one.',
  'Zurück (Esc)': 'Back (Esc)',
  '← Zurück': '← Back',
  'Pfad': 'Path',
  'Aktionen zu dieser Notiz': 'Actions for this note',
  'Notiz ▾': 'Note ▾',
  'Eine neue Notiz unter dieser anlegen': 'Create a new note under this one',
  'Eine neue Notiz aus einer Vorlage unter dieser anlegen': 'Create a new note from a template under this one',
  'Den Text einer Vorlage an der Cursorstelle einfügen, ihre Unternotizen unter dieser Notiz': 'Insert the text of a template at the cursor, its sub-notes under this note',
  'Diese Notiz (mit Unternotizen) als Vorlage speichern': 'Save this note (with sub-notes) as a template',
  'Frühere Fassungen dieser Notiz ansehen und wiederherstellen': 'View and restore earlier versions of this note',
  'Link am Knoten…': 'Node link…',
  'Adresse dieser Notiz in die Zwischenablage kopieren': 'Copy the address of this note to the clipboard',
  'Diese Notiz drucken': 'Print this note',
  'Drucken… (Ctrl+P)': 'Print… (Ctrl+P)',
  'Notiz samt Unternotizen ins Archiv legen': 'Move this note and its subnotes to the archive',
  'Notiz in den Papierkorb legen': 'Move the note to the trash',
  'Diese Notiz ist archiviert.': 'This note is archived.',
  'Diese Notiz zurückholen, dazu alle archivierten Notizen darüber': 'Unarchive this note, together with all archived notes above it',
  'Endgültig löschen': 'Delete permanently',
  'Ändern…': 'Change…',
  'Tags': 'Tags',
  'Tag hinzufügen…': 'Add tag…',
  'Tag hinzufügen': 'Add tag',
  'Ausgewählte Notizen samt Unternotizen archivieren': 'Archive selected notes together with their subnotes',
  'Auswahl aufheben': 'Clear selection',
  'Drucken': 'Print',
  'Umfang': 'Range',
  'Ausgewählte Notizen': 'Selected notes',
  'Unternotizen der Auswahl mitdrucken': 'Also print the subnotes of the selection',
  'Alle Notizen': 'All notes',
  'Mindmap-Bild voranstellen': 'Put the mind map image first',
  'Inhaltsverzeichnis': 'Table of contents',
  'Jede Notiz auf einer neuen Seite': 'Start each note on a new page',
  'Archivierte Notizen mit einbeziehen': 'Include archived notes',
  'Im Druckdialog des Browsers lässt sich auch «Als PDF speichern» wählen.': 'In the browser’s print dialog you can also choose “Save as PDF”.',
  'Wie angezeigt': 'As shown',
  'Gruppierung': 'Grouping',
  'Nach Fälligkeit (Überfällig, Heute, Diese Woche, Später, Ohne Termin)': 'By due date (Overdue, Today, This week, Later, No due date)',
  'Keine Gruppierung': 'No grouping',
  'Aufgaben drucken': 'Print tasks',
  'Nur offene Aufgaben': 'Open tasks only',
  'Nur erledigte Aufgaben': 'Completed tasks only',
  'Alle Aufgaben': 'All tasks',
  'Nach Person (eine Aufgabe für zwei Personen steht bei beiden)': 'By person (a task for two people is listed under both)',
  'Verlauf': 'History',
  'Fassungen': 'Versions',
  'Unterschiede zur aktuellen Fassung markieren': 'Highlight differences from the current version',
  'Text der Fassung': 'Text of the version',
  'Diese Fassung wiederherstellen': 'Restore this version',
  'Verlauf dieser Notiz löschen': 'Delete this note’s history',
  'Eine neue Fassung entsteht, wenn du nach einer Pause weiterarbeitest. Gespeichert werden nur die Unterschiede; aufbewahrt werden höchstens 50 Fassungen und 180 Tage. Beim Wiederherstellen bleibt der aktuelle Stand als Fassung erhalten.': 'A new version is created when you continue working after a pause. Only the differences are stored; at most 50 versions and 180 days are kept. When you restore a version, the current state is kept as a version.',
  'Konflikt: Die Notiz wurde inzwischen geändert': 'Conflict: the note has been changed in the meantime',
  'Unterschiede': 'Differences',
  'Meine Fassung behalten': 'Keep my version',
  'Neue Fassung übernehmen': 'Take the new version',
  'Beide untereinander mit Markierungen': 'Both, one below the other, with markers',
  'Später entscheiden': 'Decide later',
  'Was sich zusammenführen liess, ist schon zusammengeführt; hier stehen nur die Stellen, die beide geändert haben. Bis zur Entscheidung wird diese Notiz nicht gespeichert, dein Text bleibt im Editor.': 'Whatever could be merged has been merged; only the places that both of you changed are shown here. Until you decide, this note is not saved and your text stays in the editor.',
  'Termine jetzt mit «&gt;»': 'Due dates now with “&gt;”',
  'Ab NoNotes 3.0.0 stehen Termine hinter <code>&gt;</code>: <code>- [ ] Offerte einholen &gt;30.10.2026</code>. <code>@</code> nennt nur noch Personen. Mehrere Termine am Zeilenende: der späteste ist die Frist, die früheren sind Erinnerungen.': 'From NoNotes 3.0.0, due dates follow <code>&gt;</code>: <code>- [ ] Get quotes &gt;30.10.2026</code>. <code>@</code> now only names people. Several dates at the end of a line: the latest is the deadline, the earlier ones are reminders.',
  'Ältere Versionen von NoNotes öffnen die Daten nach der Umstellung nicht mehr. Die Sicherung ist der Weg zurück.': 'Older versions of NoNotes can no longer open the data after the conversion. The backup is the way back.',
  'Sicherung herunterladen und umstellen': 'Download a backup and convert',
  'Ohne Sicherung umstellen': 'Convert without a backup',
  'Erweiterungen': 'Extensions',
  'Erweiterungen sind Skriptdateien im Ordner <code>plugins/</code> neben der App. Hier schaltest du sie ein und aus; die Wahl merkt sich dieser Browser. Die Datenbankdatei lädt nie Programmcode.': 'Extensions are script files in the <code>plugins/</code> folder next to the app. Switch them on and off here; this browser remembers your choice. The database file never loads program code.',
  '<strong>Achtung:</strong> Eine Erweiterung läuft mit allen Rechten dieser Seite. Sie kann alle Notizen lesen und ändern. Schalte nur Erweiterungen ein, denen du vertraust.': '<strong>Warning:</strong> An extension runs with all the rights of this page. It can read and change all your notes. Only switch on extensions you trust.',
  'Weitere Datei aus <code>plugins/</code> laden': 'Load another file from <code>plugins/</code>',
  'Laden': 'Load',
  'Termine in Kalender exportieren': 'Export due dates to calendar',
  'Erledigte, beantwortete und nicht mehr vorhandene Einträge als abgesagte Termine mitschreiben (damit sie im Kalender verschwinden)': 'Also write completed, answered and no longer existing entries as cancelled events (so they disappear from the calendar)',
  'Erinnerungen: 30 Minuten vorher, bei Ganztagesterminen am Vortag um 9 Uhr': 'Reminders: 30 minutes before; for all-day events at 9 am on the day before',
  'Kalenderdatei': 'Calendar file',
  'Andere Datei wählen…': 'Choose another file…',
  'Jeder Export erhöht die Versionsnummer der Termine; Kalenderprogramme aktualisieren bestehende Einträge anhand ihrer festen Kennung statt sie zu duplizieren. Anleitung unter Hilfe → Datenablage.': 'Every export raises the version number of the events; calendar programs update existing entries using their fixed identifier instead of duplicating them. Instructions under Help → Data storage.',
  'Als Vorlage speichern': 'Save as template',
  'Name': 'Name',
  'Beschreibung (wahlweise)': 'Description (optional)',
  'Unternotizen mitnehmen': 'Include sub-notes',
  'Antworten und Entscheide entfernen': 'Remove answers and decisions',
  'Erledigte Aufgaben wieder öffnen': 'Reopen completed tasks',
  'Termine am Zeilenende entfernen': 'Remove due dates at line ends',
  'Heutiges Datum durch einen Platzhalter ersetzen': 'Replace today’s date with a placeholder',
  'Link am Knoten': 'Node link',
  'Ziel': 'Target',
  'Oder einen Bereich wählen': 'Or choose a workspace',
  'Eine Webadresse, eine Mailadresse (mailto:), ein Pfad auf eine Datei oder einen Ordner, ein Link auf eine Notiz («Link kopieren») oder auf einen Bereich. Ein Klick auf ↗ am Knoten öffnet das Ziel.': 'A web address, an email address (mailto:), a path to a file or folder, a link to a note (“Copy link”) or to a workspace. Clicking ↗ on the node opens the target.',
  'In neuen Bereich auslösen': 'Detach into new workspace',
  'Name des neuen Bereichs': 'Name of the new workspace',
  'Der Knoten wird die Wurzel des neuen Bereichs, seine Unternotizen werden dessen Hauptäste – mit Tags, Bildern, Fragen, Aufgaben und Verlauf.': 'The node becomes the root of the new workspace, its subnotes become its main branches – with tags, images, questions, tasks and history.',
  'Hier bleibt der Knoten mit seinem eigenen Text und einem Link auf den neuen Bereich. Die Unternotizen kommen hier in den Papierkorb.': 'The node stays here with its own text and a link to the new workspace. Its subnotes go to the trash here.',
  'Verweise auf die ausgelösten Notizen werden zu Links in den neuen Bereich.': 'References to the detached notes become links into the new workspace.',
  'Auslösen': 'Detach',
  'Vorlagen verwalten…': 'Manage templates…',
  'Datei hinzufügen…': 'Add file…',
  'In der Organisation verwalten…': 'Manage in the organisation…',
  'Ausgefüllte Platzhalter behalten, um sie später wieder anzuspringen': 'Keep filled-in placeholders to jump back to them later',
  'Platzhalter zum Ausfüllen schreiben': 'Writing fill-in placeholders',
  'In einer Vorlage steht <code>{{?Name}}</code> für etwas, das du beim Einfügen selbst schreibst. Nach dem Einfügen ist der erste Platzhalter ausgewählt: Tippen ersetzt ihn, <kbd>Tab</kbd> springt zum nächsten, <kbd>Umschalt+Tab</kbd> zurück, <kbd>Esc</kbd> beendet. Was du überspringst, bleibt als Platzhalter stehen (gelb in der Vorschau).': 'In a template, <code>{{?Name}}</code> stands for something you write yourself when inserting it. After inserting, the first placeholder is selected: typing replaces it, <kbd>Tab</kbd> jumps to the next, <kbd>Shift+Tab</kbd> back, <kbd>Esc</kbd> ends. What you skip stays as a placeholder (yellow in the preview).',
  '<code>{{?Kunde: Muster AG}}</code> bringt einen Vorschlag mit. Gleiche Namen bekommen denselben Wert, auch im Titel und in den Unternotizen. Im Titel der Vorlage: <code>title: "Offerte {{?Kunde}}"</code>.': '<code>{{?Customer: Example Ltd}}</code> brings a suggestion. The same name gets the same value everywhere, also in the title and in sub-notes. In the template title: <code>title: "Offer {{?Customer}}"</code>.',
  'Eine Beschreibung erscheint beim Ausfüllen in einem Kasten unter der Zeile. Sie steht irgendwo in der Vorlage als Block mit dem Namen des Platzhalters:': 'A description appears in a box below the line while filling in. It is written anywhere in the template as a block named after the placeholder:',
  'Mit «behalten» bleibt ein ausgefüllter Platzhalter als <code>{{?Kunde: Muster AG}}</code> im Text: die Vorschau zeigt nur den Wert, ein Klick hinein wählt ihn wieder aus. Rechtsklick → <em>Platzhalter auflösen</em> macht daraus gewöhnlichen Text. Eine Vorlage kann es im Kopf selbst festlegen: <code>placeholders: "keep"</code> oder <code>"remove"</code>.': 'With “keep”, a filled-in placeholder stays in the text as <code>{{?Customer: Example Ltd}}</code>: the preview shows only the value, a click into it selects it again. Right-click → <em>Resolve placeholder</em> turns it into plain text. A template can decide this in its header: <code>placeholders: "keep"</code> or <code>"remove"</code>.',
  'Hilfethemen': 'Help topics',
  'Tastenkürzel': 'Keyboard shortcuts',
  'Datenablage': 'Data storage',
  'Schliessen (Esc)': 'Close (Esc)',
  'Markdown': 'Markdown',
  'Was': 'What',
  'Schreibweise': 'How to write it',
  'Ergebnis': 'Result',
  'Überschriften': 'Headings',
  '<strong style="font-size:1.1em">Titel</strong>': '<strong style="font-size:1.1em">Title</strong>',
  'Fett, kursiv': 'Bold, italic',
  '<strong>fett</strong>, <em>kursiv</em>': '<strong>bold</strong>, <em>italic</em>',
  '<del>alt</del>': '<del>old</del>',
  '<code>==Text==</code> (gelb), <code>==Text=={rot}</code> in einer von 16 Farben (<code>{limette}</code>, <code>{himmelblau}</code> …; deutsch oder englisch); Knopf in der Toolleiste, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> setzt gelb': '<code>==text==</code> (yellow), <code>==text=={rot}</code> in one of 16 colours (<code>{limette}</code>, <code>{himmelblau}</code> …; German or English); button in the toolbar, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> sets yellow',
  '<mark class="md-hl md-hl-default md-hl-gelb">Text</mark>': 'Text',
  '<code>`befehl`</code>, Block mit <code>```</code> davor und danach': '<code>`command`</code>, block with <code>```</code> before and after',
  '<code>- Punkt</code> oder <code>1. Punkt</code>, eingerückt für Unterpunkte; eine nummerierte Liste beginnt mit ihrer ersten Zahl (<code>4. Punkt</code> zählt ab 4)': '<code>- Item</code> or <code>1. Item</code>, indented for sub-items; a numbered list starts with its first number (<code>4. Item</code> counts from 4)',
  '• Punkt': '• Item',
  '<code>- [ ] offen</code>, <code>- [x] erledigt</code>, Termin am Ende: <code>- [ ] Offerte einholen @anna &gt;15.10.2026</code>, mit Uhrzeit <code>&gt;15.10.2026 14:30</code>': '<code>- [ ] open</code>, <code>- [x] done</code>, due date at the end: <code>- [ ] Get quotes @anna &gt;15.10.2026</code>, with a time <code>&gt;15.10.2026 14:30</code>',
  '☐ offen · ☑ erledigt. Erscheint in der Ansicht «Aufgaben», abhaken dort, in der Vorschau oder im Text. Mit Uhrzeit gilt der Zeitpunkt, ohne der ganze Tag. Tiefer eingerückte Aufgaben darunter sind <strong>Unteraufgaben</strong>. <code>@kürzel</code> nennt, wer die Aufgabe erledigt; eine Unteraufgabe ohne eigene Person gehört der Person der Hauptaufgabe.': '☐ open · ☑ done. Appears in the “Tasks” view; tick it there, in the preview or in the text. With a time the moment counts, without it the whole day. Tasks indented below are <strong>subtasks</strong>. <code>@handle</code> names who does the task; a subtask without its own person belongs to the person of its parent task.',
  '<em>│ Text</em>': '<em>│ Text</em>',
  '<code>[Google](https://google.com)</code>, Adressen wie <code>www.google.com</code> werden automatisch verlinkt': '<code>[Google](https://google.com)</code>, addresses such as <code>www.google.com</code> are linked automatically',
  '<u>Google</u>': '<u>Google</u>',
  'Bild aus dem Web': 'Image from the web',
  'Bild': 'Image',
  'Video': 'Video',
  'Adresse eines Videos von <strong>YouTube</strong>, <strong>Vimeo</strong> oder <strong>Dailymotion</strong> allein auf einer Zeile, oder <code>![Titel](Adresse)</code>': 'Address of a video on <strong>YouTube</strong>, <strong>Vimeo</strong> or <strong>Dailymotion</strong> on a line of its own, or <code>![Title](address)</code>',
  'Eine Karte «Video laden». Erst der Klick lädt das Video; vorher geht keine Anfrage an den Anbieter. Gedruckt erscheint ein Link.': 'A “Load video” card. Only the click loads the video; before that no request goes to the provider. Printing shows a link.',
  '<code>---</code> auf eigener Zeile': '<code>---</code> on a line of its own',
  'Besonderheiten von NoNotes': 'What is special about NoNotes',
  'Zeile beginnt mit <code>?</code>: <code>? Wie hoch ist das Budget?</code>, Termin am Ende: <code>? Offerte da? &gt;15.10.2026</code> oder <code>&gt;15.10.2026 14:30</code>': 'Line starts with <code>?</code>: <code>? How high is the budget?</code>, due date at the end: <code>? Is the quote in? &gt;15.10.2026</code> or <code>&gt;15.10.2026 14:30</code>',
  'Erscheint in der Ansicht «Fragen» und als Marker am Knoten; mit Termin sortiert nach Fälligkeit, überfällig wird markiert.': 'Appears in the “Questions” view and as a marker on the node; with a due date it is sorted by due date, and overdue ones are marked.',
  'Zeilen direkt darunter mit <code>!</code>: <code>! 20\'000 CHF</code>': 'Lines directly below it with <code>!</code>: <code>! CHF 20\'000</code>',
  'Die Frage gilt als beantwortet. Leer lassen macht sie wieder offen.': 'The question counts as answered. Leaving it empty makes it open again.',
  'Zeile beginnt mit <code>?!</code>: <code>?! Variante B oder C? @lea1234</code>, Termin am Ende wie bei Fragen': 'Line starts with <code>?!</code>: <code>?! Option B or C? @lea1234</code>, due date at the end as with questions',
  'Erscheint in der Ansicht «Entscheide» (der Reiter zeigt sich, sobald es welche gibt) und zählt in der Marke am Knoten mit.': 'Appears in the “Decisions” view (the tab shows up as soon as there are any) and counts in the badge on the node.',
  'Getroffener Entscheid': 'Decision made',
  'Zeilen direkt darunter mit <code>!!</code>, die erste mit dem Datum: <code>!! 14.10.2026: Variante B, weil …</code>': 'Lines directly below with <code>!!</code>, the first one with the date: <code>!! 14.10.2026: Option B, because …</code>',
  'Der Entscheid gilt als getroffen, das Datum steht im Text. «Entscheiden» in der Ansicht schreibt beides. Unter <code>?!</code> zählt auch <code>!</code>, unter <code>?</code> auch <code>!!</code>: die erste Zeile bestimmt die Art.': 'The decision counts as made and the date is part of the text. “Decide” in the view writes both. Under <code>?!</code> a plain <code>!</code> counts too, under <code>?</code> also <code>!!</code>: the first line determines the kind.',
  'In einer Liste': 'In a list',
  '<code>- ?! Neues Tool kaufen? @anna</code>, die Antwort eingerückt darunter: <code>&nbsp;&nbsp;!! 20.10.2026: Ja, Variante B</code>': '<code>- ?! Buy the new tool? @anna</code>, the answer indented below: <code>&nbsp;&nbsp;!! 2026-10-20: Yes, option B</code>',
  'Wie eine Zeile für sich, nur als Listenpunkt; gilt für <code>?</code> und <code>?!</code>.': 'Like a line on its own, just as a list item; works for <code>?</code> and <code>?!</code>.',
  'Mehrzeiliger Entscheid': 'Multi-line decision',
  '<code>?!```&nbsp;Titel @anna &gt;15.11.2026</code>, darunter die Beschreibung, am Schluss eine Zeile <code>```</code>; der Entscheid folgt direkt danach mit <code>!!</code>. Ohne Titel gilt die erste Zeile. Mit <code>?```</code> eine mehrzeilige Frage.': '<code>?!```&nbsp;Title @anna &gt;15.11.2026</code>, the description below, and a line <code>```</code> at the end; the decision follows right after with <code>!!</code>. Without a title, the first line is the title. <code>?```</code> makes a multi-line question.',
  'Ein Kasten mit Titel und Beschreibung; die Ansicht «Entscheide» zeigt die ersten Zeilen der Beschreibung, «Mehr anzeigen» den Rest. Mehrere Zeilen markieren und <strong>?!</strong> drücken macht daraus einen Block; <kbd>Enter</kbd> nach <code>?!```&nbsp;Titel</code> setzt das <code>```</code> darunter.': 'A box with title and description; the “Decisions” view shows the first lines of the description, “Show more” the rest. Selecting several lines and pressing <strong>?!</strong> turns them into a block; <kbd>Enter</kbd> after <code>?!```&nbsp;Title</code> adds the <code>```</code> below.',
  'Block in einer Liste': 'Block in a list',
  '<code>- ?!```&nbsp;Titel @anna</code>, Beschreibung und <code>```</code> eingerückt unter den Text des Punkts, der Entscheid gleich eingerückt danach mit <code>!!</code>': '<code>- ?!```&nbsp;Title @anna</code>, description and <code>```</code> indented under the item’s text, the decision indented the same way after it with <code>!!</code>',
  'Ein Kasten im Listenpunkt, die Liste geht danach weiter; auch nummeriert und in Unterlisten. Zum Block gehört alles bis zum <code>```</code>, auch eine Zeile ohne Einrückung. Markierte Listenpunkte werden mit <strong>?!</strong> ein Block im ersten Punkt.': 'A box in the list item; the list continues after it, also numbered and in sub-lists. Everything up to the <code>```</code> belongs to the block, even a line without indentation. Selected list items become a block in the first item with <strong>?!</strong>.',
  'Unterentscheid': 'Sub-decision',
  'Im Block eine Zeile <code>?! Wer migriert die Altdaten? @ben</code> mit <code>!!</code> darunter (auch <code>?</code> und <code>!</code>, auch in einer Liste)': 'Inside the block, a line <code>?! Who migrates the old data? @ben</code> with <code>!!</code> below (also <code>?</code> and <code>!</code>, also in a list)',
  'Ein eigener Entscheid, in der Ansicht unter dem Block eingerückt. Der Block zeigt «1 von 2 Unterentscheiden offen» und darf vorher entschieden werden. Code im Block steht zwischen <code>~~~</code> oder beginnt mit <code>```sprache</code>.': 'A decision of its own, indented below the block in the view. The block shows “1 of 2 sub-decisions open” and may be decided before them. Code inside the block goes between <code>~~~</code> or starts with <code>```language</code>.',
  '<code>&gt;</code> nach einem Leerzeichen am Ende einer Aufgabe, Frage oder eines Entscheids: <code>&gt;30.10.2026</code>, mit Uhrzeit <code>&gt;30.10.2026 14:00</code>; mehrere: <code>- [ ] Offerte &gt;30.10.2026 &gt;6.11.2026</code>': '<code>&gt;</code> after a space at the end of a task, question or decision: <code>&gt;30.10.2026</code>, with a time <code>&gt;30.10.2026 14:00</code>; several: <code>- [ ] Quote &gt;30.10.2026 &gt;6.11.2026</code>',
  'Beim Tippen von <code>&gt;</code> öffnet sich die <strong>Datumsauswahl</strong>: <kbd>←</kbd>/<kbd>→</kbd> ein Tag, <kbd>↑</kbd>/<kbd>↓</kbd> eine Woche, <kbd>Bild↑</kbd>/<kbd>Bild↓</kbd> ein Monat, <kbd>Tab</kbd> geht durch Heute, Morgen, Nächste Woche, Kalender und Uhrzeit, <kbd>Enter</kbd> setzt das Datum ein (immer ganz, TT.MM.JJJJ), <kbd>Esc</kbd> schliesst. Ziffern tippen geht auch, der Kalender folgt. Der späteste Termin ist die <strong>Frist</strong>, die früheren sind <strong>Erinnerungen</strong> (Glocke; im Dienst je eine Mail am Morgen). <kbd>Strg</kbd>+<kbd>Leertaste</kbd> auf einem Termin oder ein Klick auf sein Abzeichen in der Vorschau ändert ihn; der Knopf <em>Termin</em> setzt einen ans Zeilenende. Bis v2.x standen Termine hinter <code>@</code>; solche werden beim Speichern umgeschrieben.': 'Typing <code>&gt;</code> opens the <strong>date picker</strong>: <kbd>←</kbd>/<kbd>→</kbd> one day, <kbd>↑</kbd>/<kbd>↓</kbd> one week, <kbd>PgUp</kbd>/<kbd>PgDn</kbd> one month, <kbd>Tab</kbd> goes through Today, Tomorrow, Next week, calendar and time, <kbd>Enter</kbd> inserts the date (always in full, DD.MM.YYYY), <kbd>Esc</kbd> closes. Typing digits works too; the calendar follows. The latest date is the <strong>deadline</strong>, the earlier ones are <strong>reminders</strong> (bell; in the hosted service, one email each on that morning). <kbd>Ctrl</kbd>+<kbd>Space</kbd> on a date or a click on its badge in the preview changes it; the <em>Due date</em> button puts one at the end of the line. Up to v2.x, due dates followed <code>@</code>; such dates are rewritten when saving.',
  'Person': 'Person',
  '<code>@kürzel</code> im Text einer Frage, eines Entscheids oder einer Aufgabe, <code>(@kürzel)</code> für jemanden, der wahlweise dabei ist': '<code>@handle</code> in the text of a question, a decision or a task, <code>(@handle)</code> for someone who may take part',
  'Wer antworten, entscheiden oder die Aufgabe erledigen soll; mehrere sind gleichwertig. Beim Tippen von <code>@</code> schlägt der Editor bekannte Kürzel vor; die Ansichten «Fragen», «Entscheide» und «Aufgaben» filtern nach Person, die Aufgaben lassen sich auch nach Person ordnen.': 'Who should answer, decide or do the task; several are equal. When you type <code>@</code>, the editor suggests known handles; the “Questions”, “Decisions” and “Tasks” views filter by person, and tasks can also be sorted by person.',
  '<em>Notiz → Als Vorlage speichern…</em> (oder Rechtsklick in der Mindmap) macht aus einer Notiz samt Unternotizen eine Vorlage; <em>Aus Vorlage…</em>, <em>Unternotiz aus Vorlage…</em> und <em>Notiz → Vorlage einfügen…</em> wenden sie an': '<em>Note → Save as template…</em> (or right-click in the mind map) turns a note with its sub-notes into a template; <em>From template…</em>, <em>Sub-note from template…</em> and <em>Note → Insert template…</em> apply it',
  'Antworten, erledigte Aufgaben und das heutige Datum lassen sich beim Speichern bereinigen. Platzhalter für Datum, Zeit, Woche, Bereich und Person werden beim Anlegen ersetzt; die Liste steht unter <em>Datenbank → Vorlagen…</em>.': 'Answers, completed tasks and today’s date can be cleaned up when saving. Placeholders for date, time, week, area and person are replaced when a note is created; the list is under <em>Database → Templates…</em>.',
  'Platzhalter zum Ausfüllen': 'Fill-in placeholders',
  '<code>{{?Kunde}}</code> in der Vorlage, mit Vorschlag <code>{{?Kunde: Muster AG}}</code>; Beschreibung als Block <code>```template-description Kunde</code> … <code>```</code>': '<code>{{?Customer}}</code> in the template, with a suggestion <code>{{?Customer: Example Ltd}}</code>; a description as a block <code>```template-description Customer</code> … <code>```</code>',
  'Nach dem Einfügen ist der erste ausgewählt (zuerst der im Titel): Tippen ersetzt ihn, <kbd>Tab</kbd> springt zum nächsten, <kbd>Umschalt+Tab</kbd> zurück, <kbd>Esc</kbd> beendet; die Beschreibung steht in einem Kasten unter der Zeile. Gleiche Namen bekommen denselben Wert, auch im Titel und in Unternotizen. Übersprungene bleiben stehen (gelb in der Vorschau). Mit <em>Datenbank → Vorlagen… → Ausgefüllte Platzhalter behalten</em> bleibt <code>{{?Kunde: Wert}}</code> im Text: ein Klick hinein wählt den Wert, Rechtsklick → <em>Platzhalter auflösen</em> macht ihn zu Text. Aufgaben, Termine, Druck und Export sehen nur den Wert.': 'After inserting, the first one is selected (the one in the title first): typing replaces it, <kbd>Tab</kbd> jumps to the next, <kbd>Shift+Tab</kbd> back, <kbd>Esc</kbd> ends; the description is shown in a box below the line. The same name gets the same value, also in the title and in sub-notes. Skipped ones stay (yellow in the preview). With <em>Database → Templates… → Keep filled-in placeholders</em>, <code>{{?Customer: value}}</code> stays in the text: a click into it selects the value, right-click → <em>Resolve placeholder</em> turns it into text. Tasks, due dates, printing and export see only the value.',
  'Datumsformat': 'Date format',
  '<code>{{datum+2:JJJJ-MM-TT}}</code>, <code>{{datum:TTTT, T. MMMM JJJJ}}</code>, <code>{{datum:lang}}</code>': '<code>{{date+2:yyyy-mm-dd}}</code>, <code>{{date:dddd, d mmmm yyyy}}</code>, <code>{{date:long}}</code>',
  'Nach dem Doppelpunkt Kürzel für Jahr (JJJJ, JJ), Monat (MM, M, MMM, MMMM) und Tag (TT, T; TTT und TTTT für den Wochentag), gross oder klein, auch englisch (yyyy, mm, dd); Text in Hochkommas bleibt stehen. Oder ein Stil: kurz, mittel, lang, voll, iso.': 'After the colon, codes for year (yyyy, yy), month (mm, m, mmm, mmmm) and day (dd, d; ddd and dddd for the weekday), upper or lower case, German letters too (JJJJ, MM, TT); text in single quotes stays as it is. Or a style: short, medium, long, full, iso.',
  'Tabelle': 'Table',
  '<code>| Name | Wert |</code>, darunter <code>|---|---|</code>, dann je Zeile <code>| … | … |</code>; der Knopf <em>Tabelle einfügen</em> in der Toolleiste legt eine an (Grösse im Raster ziehen oder zeigen, bis 8 × 10)': '<code>| Name | Value |</code>, below it <code>|---|---|</code>, then one <code>| … | … |</code> per row; the <em>Insert table</em> button in the toolbar creates one (drag or point to the size in the grid, up to 8 × 10)',
  'Die Titelzeile bleibt beim Scrollen der Vorschau oben und steht im Druck auf jeder Seite. Ist die erste Zeile leer, gibt es keine Titelzeile. <code>:---:</code> zentriert eine Spalte, <code>---:</code> richtet sie rechts aus. In einer Tabelle springen <kbd>Tab</kbd> und <kbd>Umschalt+Tab</kbd> von Feld zu Feld, <kbd>Enter</kbd> fügt eine Zeile an (in einer leeren letzten Zeile endet die Tabelle); die Striche werden dabei ausgerichtet. Rechtsklick auf die Tabelle in der Vorschau: Titelzeile, Titelspalte und Hervorheben ein- und ausschalten, Zeilen und Spalten einfügen oder löschen. Das Format steht unsichtbar in einer Zeile <code>&lt;!-- tabelle: … --&gt;</code> darüber.': 'The header row stays at the top when the preview scrolls and is printed on every page. If the first row is empty, there is no header row. <code>:---:</code> centres a column, <code>---:</code> aligns it right. In a table, <kbd>Tab</kbd> and <kbd>Shift+Tab</kbd> jump from cell to cell, <kbd>Enter</kbd> adds a row (in an empty last row the table ends); the pipes are aligned as you type. Right-click the table in the preview to turn the header row, header column and highlighting on and off, or to insert and delete rows and columns. The format is stored invisibly in a line <code>&lt;!-- tabelle: … --&gt;</code> above the table.',
  'Tabelle mit Rahmen': 'Table with borders',
  '<code>+-----+-----+</code>, darunter <code>| Name | Wert |</code>, unter der Titelzeile <code>+=====+=====+</code>; jede Zeile der Tabelle endet mit einer Linie <code>+-----+-----+</code>': '<code>+-----+-----+</code>, below it <code>| Name | Value |</code>, under the header row <code>+=====+=====+</code>; every row of the table ends with a line <code>+-----+-----+</code>',
  'Seit 3.3.0, wie die «Grid Tables» von Pandoc. Ein Feld darf mehrere Zeilen haben: <kbd>Enter</kbd> beginnt eine neue Zeile im Feld, <kbd>Strg+Enter</kbd> eine neue Zeile der Tabelle (in einer leeren letzten Zeile endet sie). Beim Tippen bleiben die Striche untereinander. Rechtsklick in der Vorschau: <em>Mit dem Feld rechts verbinden</em> (das Feld zieht sich über mehrere Spalten), <em>Feld teilen</em>, <em>In einfache Tabelle umwandeln</em> und umgekehrt. Beim Einfügen wählt <em>Mit Rahmen</em> diese Art (vorgegeben). Jede Zeile im Feld ist ein Teil wie <code>&lt;br&gt;</code>: Aufgaben, Fragen und Antworten stehen je auf einer Zeile. Andere Markdown-Programme zeigen die Tabelle als Text; Pandoc liest sie.': 'Since 3.3.0, like Pandoc’s “Grid Tables”. A cell can have several lines: <kbd>Enter</kbd> starts a new line in the cell, <kbd>Ctrl+Enter</kbd> a new row of the table (in an empty last row the table ends). The borders stay aligned as you type. Right-click in the preview: <em>Merge with cell to the right</em> (the cell spans several columns), <em>Split cell</em>, <em>Convert to simple table</em> and back. When inserting, <em>With borders</em> selects this kind (on by default). Each line in a cell is a part, as with <code>&lt;br&gt;</code>: tasks, questions and answers each go on a line of their own. Other Markdown apps show the table as text; Pandoc reads it.',
  'In Tabellenfeldern': 'In table cells',
  '<code>&lt;br&gt;</code> (oder <kbd>Umschalt+Enter</kbd> im Feld) beginnt eine neue Zeile im Feld. Ein Teil, der mit <code>[ ]</code> beginnt, ist eine Aufgabe, mit <code>?</code> eine Frage, mit <code>?!</code> ein Entscheid; die Antwort folgt im selben Feld als <code>&lt;br&gt;! …</code> (Entscheid: <code>&lt;br&gt;!! Datum: …</code>). Sie erscheinen in den Ansichten wie alle anderen; eine Antwort aus der Liste wird ins Feld geschrieben. In einem Feld wirken die Knöpfe für Aufgabe, Frage, Entscheid und Antwort auf den Teil, in dem der Cursor steht. Ein <code>|</code> im Feld schreibt sich <code>\\|</code>.': '<code>&lt;br&gt;</code> (or <kbd>Shift+Enter</kbd> in the cell) starts a new line in the cell. A part starting with <code>[ ]</code> is a task, with <code>?</code> a question, with <code>?!</code> a decision; the answer follows in the same cell as <code>&lt;br&gt;! …</code> (decision: <code>&lt;br&gt;!! date: …</code>). They appear in the views like all others; an answer given in the list is written into the cell. In a cell, the task, question, decision and answer buttons act on the part the cursor is in. Write a <code>|</code> in a cell as <code>\\|</code>.',
  'Verweis': 'Reference',
  'Klick in der Vorschau öffnet die Notiz; fehlt sie, wird sie auf Wunsch als Unternotiz angelegt.': 'Clicking it in the preview opens the note; if it does not exist, it can be created as a subnote.',
  'Vorschläge für Verweise': 'Suggestions for references',
  '<code>[[</code> tippen oder der Knopf <code>[[ ]]</code>': 'Type <code>[[</code> or use the <code>[[ ]]</code> button',
  'Eine Liste mit den Notizen des Bereichs und ihrer Anzahl; Tippen schränkt sie ein. <kbd>↑</kbd> und <kbd>↓</kbd> wählen (auch über die ersten zehn hinaus), <kbd>Enter</kbd> oder <kbd>Tab</kbd> übernehmen, <kbd>Umschalt+Enter</kbd> als Querverweis, <kbd>Esc</kbd> schliesst. Gleichnamige Notizen zeigen ihren Eltern-Node, mit gedrückter <kbd>Strg</kbd>-Taste zeigen alle ihren Pfad. Gibt es den Titel mehrfach, kommt die Nummer dazu: <code>[[Protokoll#42]]</code> meint genau diese Notiz, auch nach Umbenennen oder Verschieben; die Vorschau zeigt nur «Protokoll».': 'A list of the notes in this area with their number; typing narrows it down. <kbd>↑</kbd> and <kbd>↓</kbd> select (also beyond the first ten), <kbd>Enter</kbd> or <kbd>Tab</kbd> accept, <kbd>Shift+Enter</kbd> as a cross-reference, <kbd>Esc</kbd> closes. Notes with the same title show their parent node; holding <kbd>Ctrl</kbd> shows everyone’s path. If the title exists more than once, the number is added: <code>[[Minutes#42]]</code> means exactly this note, even after renaming or moving it; the preview only shows “Minutes”.',
  'Link auf eine Notiz': 'Link to a note',
  '<em>Notiz → Link kopieren</em> (oder Rechtsklick in der Mindmap), die Adresse irgendwo einfügen': '<em>Note → Copy link</em> (or right-click in the mind map), paste the address anywhere',
  'Die Adresse nennt Nummer und Titel der Notiz und öffnet sie direkt, auch als Lesezeichen. In einer Notiz zeigt die Vorschau statt der Adresse den aktuellen Titel; ein Klick öffnet die Notiz in der App. Zurück und Vor im Browser (auch mit den Maustasten) gehen von Notiz zu Notiz und zwischen den Ansichten.': 'The address names the note’s number and title and opens it directly, also as a bookmark. In a note, the preview shows the current title instead of the address; a click opens the note in the app. Back and forward in the browser (also with the mouse buttons) go from note to note and between the views.',
  'Querverweis': 'Cross-reference',
  '<code>[[Titel einer Notiz*]]</code> (Stern am Ende)': '<code>[[Title of a note*]]</code> (asterisk at the end)',
  'Wie ein Verweis, dazu zieht die Mindmap eine gestrichelte Linie zu dieser Notiz, quer zur Hierarchie. Der Knopf «Verweise ausblenden» in der Mindmap-Leiste blendet alle Linien aus und wieder ein.': 'Like a reference, plus the mind map draws a dashed line to this note, across the hierarchy. The “Hide references” button in the mind map bar hides all lines and shows them again.',
  'Sicherungen': 'Backups',
  '<em>Datenbank → Sicherungen…</em>': '<em>Database → Backups…</em>',
  'Die letzten 5 Stände dieses Bereichs im Browser-Speicher: vor dem ersten Überschreiben nach dem Öffnen, alle 30 Minuten und vor Import, Öffnen, Wiederherstellen und Zusammenführen. Jeder lässt sich herunterladen oder wiederherstellen.': 'The last 5 versions of this area in the browser storage: before the first overwrite after opening, every 30 minutes and before importing, opening, restoring and merging. Each can be downloaded or restored.',
  'Notizen in der Mindmap ausblenden': 'Hiding notes in the mind map',
  'Rechtsklick auf einen Knoten → <em>Ansicht</em> → <em>Einklappen</em> (mit <kbd>Strg</kbd>+Klick auf mehrere: alle markierten) oder <em>Andere einklappen</em>': 'Right-click a node → <em>View</em> → <em>Collapse</em> (with <kbd>Ctrl</kbd>+click on several: all selected) or <em>Collapse others</em>',
  'Seit 4.8.0. Die Notiz verschwindet samt Unternotizen aus der Mindmap, ihre Geschwister bleiben. Der Elternknoten zeigt «+N»; ein Klick darauf oder <em>Ansicht</em> → <em>Alle wieder zeigen</em> holt sie zurück, ebenso <em>Alles ausklappen</em> und das Öffnen der Notiz aus der Liste. Offene Fragen und Aufgaben darin zählen beim Elternknoten weiter mit.': 'Since 4.8.0. The note disappears from the mind map together with its subnotes; its siblings stay. The parent node shows “+N”; a click on it or <em>View</em> → <em>Show all again</em> brings them back, as do <em>Expand all</em> and opening the note from the list. Open questions and tasks in them keep counting at the parent node.',
  'Versand per E-Mail oder Teilen': 'Send by email or share',
  'Rechtsklick auf einen Knoten → <em>Ausgabe</em> → <em>E-Mail</em> oder <em>Teilen</em>': 'Right-click a node → <em>Output</em> → <em>Email</em> or <em>Share</em>',
  '<em>E-Mail</em> lädt einen Mail-Entwurf (.eml) mit dem Titel als Betreff und der Notiz als PDF herunter; ein Klick darauf öffnet ihn als neues Mail (klassisches Outlook, Thunderbird). <em>Teilen</em> gibt das PDF an das Teilen-Fenster des Systems, dort wählst du zum Beispiel das Mail-Programm. Welche der beiden im Menü stehen, stellst du unter <em>Datenbank → Versand</em> ein.': '<em>Email</em> downloads an email draft (.eml) with the title as subject and the note as a PDF; clicking it opens it as a new email (classic Outlook, Thunderbird). <em>Share</em> hands the PDF to the system share window, where you pick your mail program, for example. Which of the two appear in the menu is set under <em>Database → Send</em>.',
  'Text auswählen, dann die runde Schaltfläche mit der Verzweigung am Ende der Auswahl oder <kbd>Strg+Alt+U</kbd>': 'Select text, then the round button with the branch at the end of the selection, or <kbd>Ctrl+Alt+U</kbd>',
  'Die Auswahl wird zu einer Unternotiz, an ihrer Stelle steht ein Verweis darauf. Beginnt sie mit einer Überschrift, wird diese der Titel; tiefere Überschriften bleiben im Text. Mehrere Überschriften der obersten Ebene geben je einen Unterknoten, ein Dialog fragt, welche. Ohne Überschrift ist der erste Satz der Titel (höchstens 80 Zeichen); beim ersten Öffnen ist er markiert. In der Vorschau zählen ganze Absätze und Listenpunkte. Bilder gehen mit, «Rückgängig» oben holt den Text zurück.': 'The selection becomes a subnote, and a link to it takes its place. If it starts with a heading, the heading becomes the title; deeper headings stay in the text. Several headings of the top level make one subnote each; a dialog asks which. Without a heading, the first sentence is the title (at most 80 characters); it is selected when you first open the note. In the preview, whole paragraphs and list items count. Images move along; “Undo” at the top brings the text back.',
  'Bild aus der Datenbank': 'Image from the database',
  '<code>![Name](att:ID)</code>, entsteht beim Einfügen über den Bild-Knopf, per <code>Ctrl+V</code> oder Ablegen': '<code>![Name](att:ID)</code>, created when you insert an image with the image button, with <code>Ctrl+V</code> or by dropping it',
  'Das Bild liegt in der SQLite-Datei und wird mitexportiert.': 'The image is stored in the SQLite file and is exported with it.',
  'Datei oder Ordner': 'File or folder',
  '<code>\\\\server\\freigabe\\Plan.pdf</code>, <code>Z:\\Team\\</code>, <code>file:///C:/Daten/</code>; mit Leerzeichen <code>&lt;\\\\server\\Projekte\\Angebot 2026.docx&gt;</code> oder <code>[Angebot](&lt;…&gt;)</code>': '<code>\\\\server\\share\\Plan.pdf</code>, <code>Z:\\Team\\</code>, <code>file:///C:/Data/</code>; with spaces <code>&lt;\\\\server\\Projects\\Offer 2026.docx&gt;</code> or <code>[Offer](&lt;…&gt;)</code>',
  'Wird ein Link mit einem Symbol für Datei oder Ordner. In der lokalen Version öffnet ein Klick die Datei in einem neuen Tab (PDF, Bild und Text zeigt der Browser, Word und Excel lädt er herunter, ein Ordner zeigt seinen Inhalt). Rechtsklick → <em>Pfad kopieren</em> für den Explorer. Im Dienst kopiert schon der Klick den Pfad, weil Browser dort keine Dateien öffnen. Ein Pfad endet beim ersten Leerzeichen; «Als Pfad kopieren» aus dem Explorer wird beim Einfügen von selbst in <code>&lt; &gt;</code> gesetzt. <code>![Plan](\\\\server\\…\\plan.png)</code> zeigt das Bild (nur lokal).': 'Becomes a link with a file or folder icon. In the local version a click opens the file in a new tab (the browser shows PDF, images and text, downloads Word and Excel, and lists a folder’s contents). Right-click → <em>Copy path</em> for Explorer. In the service a click copies the path, because browsers do not open files from there. A path ends at the first space; “Copy as path” from Explorer is put in <code>&lt; &gt;</code> automatically when pasted. <code>![Plan](\\\\server\\…\\plan.png)</code> shows the image (local version only).',
  'Link am Knoten und neuer Bereich': 'Node link and new workspace',
  'Ein Knoten kann einen Link tragen: Rechtsklick auf den Knoten (oder <em>Notiz → Link am Knoten…</em>) → <strong>Link hinterlegen…</strong>. Als Ziel gehen eine Webadresse, eine Mailadresse (<code>mailto:</code>), ein Pfad auf eine Datei oder einen Ordner, ein Link auf eine Notiz (<em>Link kopieren</em>) oder ein anderer Bereich. Der Knoten zeigt dann ↗; ein Klick darauf öffnet das Ziel, ein Doppelklick auf den Knoten wie immer den Editor. Unter dem Titel im Editor steht der Link ebenfalls.': 'A node can carry a link: right-click the node (or <em>Note → Node link…</em>) → <strong>Add link…</strong>. Possible targets are a web address, an email address (<code>mailto:</code>), a path to a file or folder, a link to a note (<em>Copy link</em>) or another workspace. The node then shows ↗; a click on it opens the target, while a double-click on the node opens the editor as usual. The link is also shown below the title in the editor.',
  '<strong>In neuen Bereich auslösen…</strong> (Rechtsklick auf einen Knoten): Der Knoten wird die Wurzel eines neuen Bereichs, seine Unternotizen werden dessen Hauptäste, mit Tags, Bildern, Fragen, Aufgaben und Verlauf. Im alten Bereich bleibt der Knoten mit seinem eigenen Text und einem Link auf den neuen Bereich; die Unternotizen liegen dort im Papierkorb und lassen sich zurückholen. Verweise auf ausgelöste Notizen werden in beiden Bereichen zu Links in den jeweils anderen.': '<strong>Detach into new workspace…</strong> (right-click a node): the node becomes the root of a new workspace, its subnotes become its main branches, with tags, images, questions, tasks and history. In the old workspace the node stays with its own text and a link to the new workspace; the subnotes are in the trash there and can be restored. In both workspaces, references to detached notes become links into the other one.',
  'Toolleiste und Schreiben': 'Toolbar and writing',
  'Die Knöpfe wirken auf den markierten Text oder die aktuelle Zeile. Ohne Markierung wird ein Platzhalter eingefügt und gleich markiert. Listen, Zitate, Fragen und Antworten lassen sich mit demselben Knopf wieder entfernen. Die Darstellung wechselt zwischen <strong>Bearbeiten</strong>, <strong>Geteilt</strong> und <strong>Vorschau</strong>. In der geteilten Ansicht scrollen Text und Vorschau gemeinsam; es führt jeweils die Seite, auf der die Maus liegt oder die den Fokus hat.': 'The buttons act on the selected text or the current line. Without a selection, a placeholder is inserted and selected straight away. Lists, quotes, questions and answers can be removed again with the same button. The display switches between <strong>Edit</strong>, <strong>Split</strong> and <strong>Preview</strong>. In the split view, text and preview scroll together; whichever side the mouse is over or has the focus leads.',
  'Beim Schreiben führt <kbd>Enter</kbd> Listen, Aufgaben, Zitate und Antwortzeilen weiter, <kbd>Tab</kbd> und <kbd>Shift</kbd>+<kbd>Tab</kbd> rücken Listenelemente ein und aus. Termine von Fragen und Aufgaben erscheinen in der Vorschau als Abzeichen, im Text bleibt <code>&gt;15.10.2026</code> stehen.': 'While typing, <kbd>Enter</kbd> continues lists, tasks, quotes and answer lines, and <kbd>Tab</kbd> and <kbd>Shift</kbd>+<kbd>Tab</kbd> indent and outdent list items. Due dates of questions and tasks appear in the preview as badges; in the text, <code>&gt;15.10.2026</code> stays as it is.',
  '<strong>Unteraufgaben:</strong> Eine Aufgabe, die tiefer eingerückt direkt unter einer anderen steht (<kbd>Tab</kbd>), gehört zu ihr, beliebig tief. Die Hauptaufgabe lässt sich erst abhaken, wenn alle Unteraufgaben erledigt sind; bis dahin bleibt das Kästchen offen und die Statuszeile nennt die Zahl der offenen. Ein <strong>Doppelklick auf den Aufgabentext</strong> (in der Vorschau oder in der Aufgabenliste) schliesst die Aufgabe und alle Unteraufgaben ab, bei einer vollständig erledigten Aufgabe öffnet er sie wieder. Öffnest du eine Unteraufgabe wieder, werden erledigte Hauptaufgaben darüber mit geöffnet. Ein Abzeichen wie <em>2/3</em> zeigt den Fortschritt. Tippst du <code>[x]</code> von Hand, lässt sich das nicht verhindern; die Liste zeigt dann den Hinweis «Unteraufgaben offen».': '<strong>Subtasks:</strong> A task indented deeper directly below another one (<kbd>Tab</kbd>) belongs to it, to any depth. The main task can only be ticked once all its subtasks are done; until then the box stays open and the status line shows the number of open ones. A <strong>double-click on the task text</strong> (in the preview or in the task list) completes the task and all its subtasks; for a fully completed task it reopens it. If you reopen a subtask, completed main tasks above it are reopened too. A badge such as <em>2/3</em> shows the progress. If you type <code>[x]</code> by hand, that cannot be prevented; the list then shows the note “subtasks open”.',
  '<strong>Frist der Hauptaufgabe:</strong> Eine Unteraufgabe ohne eigenes Datum hat die Frist ihrer Hauptaufgabe. Die Aufgabenliste zeigt sie blass und zählt sie für «überfällig»; ein eigenes Datum geht vor. In den Kalenderexport kommen nur eigene Fristen.': '<strong>Deadline of the parent task:</strong> A subtask without its own date has the deadline of its parent task. The task list shows it faded and counts it as “overdue”; a date of its own takes precedence. Only own deadlines go into the calendar export.',
  'KI-Agenten': 'AI agents',
  'NoNotes meldet seine Werkzeuge (Übersicht, Suche, Notizen anlegen und ergänzen, Fragen beantworten, Entscheide festhalten, Aufgaben abschliessen) beim Agenten des Browsers an, sobald der Browser das anbietet (WebMCP). Der Agent fragt vor Änderungen nach; gespeichert wird wie bei jeder Eingabe. Im Lesemodus gibt es nur lesende Werkzeuge.': 'NoNotes registers its tools (overview, search, creating and extending notes, answering questions, recording decisions, completing tasks) with the browser\'s agent as soon as the browser offers that (WebMCP). The agent asks before making changes; saving works like any other edit. In read-only mode only reading tools are available.',
  'Link einfügen': 'Insert link',
  'Zeile als Frage': 'Line as a question',
  'Zeile als Antwort': 'Line as an answer',
  'Zeile als Entscheid, mehrere markierte Zeilen als ein Block': 'Line as decision, several selected lines as one block',
  '<kbd>@</kbd> beim Schreiben': '<kbd>@</kbd> while writing',
  'Vorschläge für Kürzel; <kbd>↑</kbd> <kbd>↓</kbd> wählen, <kbd>Enter</kbd> oder <kbd>Tab</kbd> übernimmt, <kbd>Esc</kbd> schliesst': 'Suggestions for handles; <kbd>↑</kbd> <kbd>↓</kbd> select, <kbd>Enter</kbd> or <kbd>Tab</kbd> accepts, <kbd>Esc</kbd> closes',
  'Darstellung wechseln': 'Switch display',
  'Bild aus der Zwischenablage einfügen': 'Paste an image from the clipboard',
  'Doppelklick auf eine Aufgabe': 'Double-click on a task',
  'Schliesst die Aufgabe samt Unteraufgaben ab (in Vorschau und Aufgabenliste); ist schon alles erledigt, öffnet er die Aufgabe wieder': 'Completes the task together with its subtasks (in the preview and the task list); if everything is already done, it reopens the task',
  '<kbd>Enter</kbd> in einer Liste': '<kbd>Enter</kbd> in a list',
  'Nächstes Element mit gleichem Zeichen und gleicher Einrückung; leeres Element rückt aus bzw. beendet die Liste. Gilt auch für Aufgaben, Zitate und Antwortzeilen': 'Next item with the same marker and indentation; an empty item outdents or ends the list. Also applies to tasks, quotes and answer lines',
  'Listenelement ein- bzw. ausrücken (auch mehrere markierte Zeilen); nummerierte Listen zählen neu': 'Indent or outdent a list item (also several selected lines); numbered lists renumber',
  'Normale neue Zeile ohne Fortführung': 'Plain new line without continuing the list',
  '<kbd>Enter</kbd> im Titel': '<kbd>Enter</kbd> in the title',
  'In den Text springen': 'Jump into the text',
  'Vollbild-Editor schliessen': 'Close the full-screen editor',
  'Allgemein': 'General',
  'Sofort speichern': 'Save immediately',
  'Drucken (in «Fragen»: Fragen und Antworten, in «Entscheide»: die Entscheide)': 'Print (in “Questions”: questions and answers, in “Decisions”: the decisions)',
  'Suche der aktuellen Ansicht starten': 'Start the search of the current view',
  'Diese Hilfe': 'This help',
  'Unternotiz zur Auswahl (ohne Auswahl: zur Wurzel)': 'Subnote of the selection (without a selection: of the root)',
  'In den Papierkorb': 'Move to trash',
  'Durch den Baum wandern': 'Move through the tree',
  'Reihenfolge ändern': 'Change the order',
  'Zoom, Einpassen': 'Zoom, fit',
  '<kbd>Ctrl</kbd>+Klick': '<kbd>Ctrl</kbd>+click',
  'Mehrere Notizen auswählen': 'Select several notes',
  'Doppelklick': 'Double-click',
  'Notiz öffnen, auf der Wurzel: Titel ändern': 'Open the note; on the root: change the title',
  'Rechtsklick': 'Right-click',
  'Aktionen zum Knoten, auch <em>Archivieren…</em>; auf einer archivierten Notiz <em>Zurückholen</em>': 'Actions for the node, including <em>Archive…</em>; on an archived note <em>Unarchive</em>',
  'Ziehen': 'Drag',
  'Mitte: Unternotiz · oberer/unterer Rand: davor/danach einordnen': 'Middle: subnote · upper/lower edge: insert before/after',
  'Eine archivierte Notiz ist samt allen Unternotizen ausgeblendet, behält aber ihren Platz im Baum. Archivieren geht per Rechtsklick auf den Knoten, im Editor über <em>Notiz → Archivieren…</em> oder in der Auswahlleiste (mehrere Notizen). Der Schalter <em>Archiv anzeigen</em> in der Mindmap-Leiste blendet sie blass und gestrichelt ein, die Liste hat dafür den Bereich <em>Archiv</em>. Die Suche findet archivierte Notizen immer, auch bei ausgeblendetem Archiv. Archivierte Notizen sind schreibgeschützt, und ihre Fragen und Aufgaben fehlen in den Listen. Zurückgeholt wird Notiz für Notiz: <em>Zurückholen</em> holt genau diese Notiz und alle archivierten Notizen darüber, ihre archivierten Unternotizen bleiben im Archiv. Beim Drucken und Exportieren sind Archivierte nur mit dem Kästchen <em>Archivierte Notizen mit einbeziehen</em> dabei.': 'An archived note is hidden together with all its subnotes but keeps its place in the tree. Archive it by right-clicking the node, in the editor via <em>Note → Archive…</em> or in the selection bar (several notes). The <em>Show archive</em> switch in the mind map toolbar shows archived notes faded and dashed; the list has the <em>Archive</em> scope for them. The search always finds archived notes, even when the archive is hidden. Archived notes are read-only, and their questions and tasks are missing from the lists. Unarchiving works note by note: <em>Unarchive</em> brings back exactly this note and all archived notes above it; its archived subnotes stay in the archive. When printing and exporting, archived notes are only included with the <em>Include archived notes</em> box ticked.',
  '<strong>Verlauf:</strong> <em>Notiz → Verlauf…</em> im Editor zeigt frühere Fassungen der Notiz. Eine neue Fassung entsteht, wenn du nach einer Pause weiterarbeitest; gespeichert werden nur die Unterschiede. Die gewählte Fassung lässt sich ansehen (mit markierten Unterschieden zur aktuellen) und <em>wiederherstellen</em>; der Stand davor bleibt als Fassung erhalten.': '<strong>History:</strong> <em>Note → History…</em> in the editor shows earlier versions of the note. A new version is created when you continue working after a pause; only the differences are stored. You can view the chosen version (with the differences from the current one highlighted) and <em>restore</em> it; the state before stays as a version.',
  'Diese Hilfetexte stammen von den geladenen Erweiterungen.': 'These help texts come from the loaded extensions.',
  'Wo liegen meine Notizen?': 'Where are my notes?',
  'NoNotes läuft ohne Server. Alles, was du schreibst, liegt in einer <strong>SQLite-Datenbank</strong>, die die App im Browser führt und zweistufig sichert:': 'NoNotes runs without a server. Everything you write is kept in a <strong>SQLite database</strong> that the app runs in the browser and saves in two stages:',
  '<strong>Browser-Speicher (automatisch).</strong> Nach jeder Änderung schreibt die App die ganze Datenbank nach kurzer Pause in den Speicher dieses Browserprofils (IndexedDB). Du kannst sofort loslegen. Achtung: «Browserdaten löschen» entfernt auch diese Kopie, und ein anderer Browser oder ein anderes Profil sieht sie nicht.': '<strong>Browser storage (automatic).</strong> After every change, the app writes the whole database to the storage of this browser profile (IndexedDB) after a short pause. You can get started straight away. Warning: “Clear browsing data” also removes this copy, and another browser or profile cannot see it.',
  '<strong>Datenbankdatei (empfohlen).</strong> Mit <em>Datenbank → Datenbankdatei anlegen…</em> legst du eine <code>.sqlite</code>-Datei an einem Ort deiner Wahl an. Ab dann schreibt die App jede Änderung zusätzlich direkt in diese Datei. Sie ist eine normale SQLite-Datei, die du sichern, kopieren, mitnehmen oder mit anderen Werkzeugen öffnen kannst.': '<strong>Database file (recommended).</strong> With <em>Database → Create database file…</em> you create a <code>.sqlite</code> file in a place of your choice. From then on, the app also writes every change directly to this file. It is an ordinary SQLite file that you can back up, copy, take with you or open with other tools.',
  'Nach dem Neustart': 'After a restart',
  'Die App merkt sich die Datei. Der Browser verlangt für lokal geöffnete Seiten bei jedem Start eine Freigabe, deshalb erscheint oben eine Leiste mit <strong>Mit Datei verbinden</strong>. Bis zum Klick arbeitest du auf der Browser-Kopie; beim Verbinden gleicht die App beide Stände ab und fragt nur nach, wenn die Datei zwischenzeitlich von aussen verändert wurde.': 'The app remembers the file. For locally opened pages the browser asks for permission at every start, so a bar with <strong>Connect to file</strong> appears at the top. Until you click it, you work on the browser copy; when connecting, the app reconciles both states and only asks if the file was changed from outside in the meantime.',
  'Wenn die Datei sich von aussen ändert': 'When the file is changed from outside',
  'Beschreibt ein anderes Programm (etwa ein KI-Agent, siehe Hilfe «Editor») oder ein anderer Tab die verbundene Datei (oder den Browser-Speicher), merkt die App es beim Zurückkehren in den Tab, alle 30 Sekunden und kurz vor dem Speichern. Hast du nichts Ungesichertes, wird der neue Stand still geladen. Sonst führt die App beides Notiz für Notiz zusammen. Nur wenn dieselbe Notiz an derselben Stelle geändert wurde oder deine Änderung den Baum, Bilder, Papierkorb oder Archiv betrifft, fragt sie: <strong>Datei laden</strong> verwirft deine ungesicherten Änderungen, <strong>Meine Fassung behalten</strong> überschreibt die Datei. Bis zur Entscheidung wird nichts geschrieben.': 'If another program (for example an AI agent, see the “Editor” help) or another tab writes the connected file (or the browser storage), the app notices when you return to the tab, every 30 seconds and just before saving. If you have nothing unsaved, the new state is loaded silently. Otherwise the app merges both note by note. Only if the same note was changed at the same place, or your change affects the tree, images, the trash or the archive, does it ask: <strong>Load file</strong> discards your unsaved changes, <strong>Keep my version</strong> overwrites the file. Nothing is written until you decide.',
  'Mehrere Bereiche': 'Several workspaces',
  'Für getrennte Themen, etwa Arbeit und Privat, legst du <strong>Bereiche</strong> an: jeder ist eine eigene Datenbank mit eigener Browser-Kopie, eigener Datei und eigener Hauptfarbe. Bearbeitet wird immer der aktive Bereich; Listen, Fragen, Entscheide, Aufgaben und Suche zeigen nur ihn.': 'For separate topics such as work and private matters you create <strong>workspaces</strong>: each one is a database of its own with its own browser copy, its own file and its own main colour. You always edit the active workspace; lists, questions, decisions, tasks and search show only that one.',
  '<strong>Wechseln:</strong> Klick auf die Ablage unten links in der Statusleiste, <em>Datenbank → Bereiche…</em>, <kbd>Alt</kbd>+<kbd>1</kbd> … <kbd>9</kbd> für die Stelle in der Liste, <kbd>Alt</kbd>+<kbd>0</kbd> für das Menü. Die offene Notiz wird vorher gespeichert.': '<strong>Switch:</strong> click the storage indicator at the bottom left of the status bar, <em>Database → Workspaces…</em>, <kbd>Alt</kbd>+<kbd>1</kbd> … <kbd>9</kbd> for the position in the list, <kbd>Alt</kbd>+<kbd>0</kbd> for the menu. The open note is saved first.',
  '<strong>Anlegen:</strong> <em>Neuer Bereich…</em> beginnt leer; danach eine eigene Datenbankdatei anlegen. <em>Datei als Bereich öffnen…</em> nimmt eine vorhandene NoNotes-Datei als weiteren Bereich auf.': '<strong>Create:</strong> <em>New workspace…</em> starts empty; then create a database file of its own. <em>Open file as workspace…</em> adds an existing NoNotes file as another workspace.',
  '<strong>Über die Adresse:</strong> <code>index.html#w=arbeit</code> öffnet den Bereich «Arbeit» direkt, auch als Lesezeichen oder Verknüpfung. Die Kennung steht nach einem Wechsel in der Adresse; <code>#w=2</code> öffnet den zweiten Bereich der Liste. <code>?w=arbeit</code> geht auch, geht aber verloren, wenn ein Webserver weiterleitet (etwa <code>npx serve</code> von <code>index.html</code> auf <code>/</code>).': '<strong>By address:</strong> <code>index.html#w=arbeit</code> opens the workspace “Arbeit” directly, also as a bookmark or shortcut. After a switch the id appears in the address; <code>#w=2</code> opens the second workspace in the list. <code>?w=arbeit</code> works too, but is lost when a web server redirects (such as <code>npx serve</code> from <code>index.html</code> to <code>/</code>).',
  '<strong>Auf dem Desktop:</strong> im Menü der Bereiche <em>Startdatei für den Desktop…</em> legt eine kleine Datei wie <code>NoNotes Arbeit.html</code> an; ein Doppelklick öffnet im Browser genau diesen Bereich. Eine Windows-Verknüpfung auf die kopierte Adresse geht nicht zuverlässig: Windows wirft dabei den Teil nach <code>?</code> und <code>#</code> weg. Für Lesezeichen im Browser genügt <em>Adresse kopieren</em>.': '<strong>On the desktop:</strong> in the workspace menu, <em>Start file for the desktop…</em> creates a small file such as <code>NoNotes Arbeit.html</code>; a double-click opens exactly this workspace in the browser. A Windows shortcut to the copied address does not work reliably: Windows drops the part after <code>?</code> and <code>#</code>. For bookmarks in the browser, <em>Copy address</em> is enough.',
  '<strong>Zwei Tabs</strong> dürfen verschiedene Bereiche offen haben, ohne sich zu stören. Nach einem Neustart des Browsers fragt er für jede Datei einmal um Freigabe, beim ersten Wechsel in ihren Bereich.': '<strong>Two tabs</strong> may have different workspaces open without getting in each other’s way. After a browser restart it asks once for access to each file, the first time you switch to its workspace.',
  '<strong>Entfernen</strong> nimmt den Bereich aus der Liste und löscht seine Kopie im Browser; die Datei auf der Platte bleibt.': '<strong>Remove</strong> takes the workspace off the list and deletes its copy in the browser; the file on disk stays.',
  'Vorlagen sind Markdown-Dateien im Ordner <code>templates/</code> neben <code>index.html</code>, für alle Bereiche gleich. Unter <em>Datenbank → Vorlagen…</em> verbindest du den Ordner einmal; danach liest NoNotes die Vorlagen darin, und <em>Notiz → Als Vorlage speichern…</em> schreibt neue direkt dorthin. Nach einem Neustart fragt der Browser beim ersten Öffnen der Vorlagen wieder um Erlaubnis. Ohne verbundenen Ordner (oder in Firefox) wird die Vorlage heruntergeladen und in diesem Browser gemerkt; die Datei kannst du in den Ordner legen oder weitergeben.': 'Templates are Markdown files in the folder <code>templates/</code> next to <code>index.html</code>, the same for all areas. Under <em>Database → Templates…</em> you connect the folder once; NoNotes then reads the templates in it, and <em>Note → Save as template…</em> writes new ones straight there. After a restart the browser asks for permission again the first time you open the templates. Without a connected folder (or in Firefox) the template is downloaded and kept in this browser; you can put the file into the folder or pass it on.',
  'Kopien, Umzug, Export': 'Copies, moving, export',
  '<strong>Kopie herunterladen</strong> legt den aktuellen Stand als <code>NoNotes-Datum.sqlite</code> in den Download-Ordner, <strong>Aus Datei importieren…</strong> liest eine solche Kopie wieder ein.': '<strong>Download copy</strong> puts the current state into your downloads folder as <code>NoNotes-date.sqlite</code>; <strong>Import from file…</strong> reads such a copy back in.',
  '<strong>Datenbankdatei öffnen…</strong> wechselt zu einer anderen NoNotes-Datei, zum Beispiel auf einem anderen Rechner oder USB-Stick.': '<strong>Open database file…</strong> switches to another NoNotes file, for example on another computer or a USB stick.',
  '<strong>Als Markdown exportieren…</strong> schreibt alle Notizen samt Mindmap-Bild und Bildern als lesbare Textdateien, unabhängig von NoNotes.': '<strong>Export as Markdown…</strong> writes all notes, including the mind map image and images, as readable text files, independent of NoNotes.',
  'Bilder in Notizen liegen in derselben Datenbank. Grosse Bilder werden beim Einfügen verkleinert, damit die Datei handlich bleibt.': 'Images in notes are stored in the same database. Large images are scaled down when inserted so the file stays manageable.',
  'Termine in den Kalender (.ics)': 'Due dates in your calendar (.ics)',
  'Unter <em>Datenbank → Termine in Kalender exportieren…</em> schreibt NoNotes alle Aufgaben und Fragen mit Termin als Kalenderdatei. Jeder Termin hat eine feste Kennung (UID) und eine mit jedem Export steigende Versionsnummer. Erledigte und beantwortete Einträge werden als abgesagt mitgeschrieben, ebenso früher exportierte Einträge, die es nicht mehr gibt (umformuliert, gelöscht oder Notiz im Papierkorb). Mit Uhrzeit dauert ein Termin 30 Minuten, ohne Uhrzeit ist er ganztägig. Erinnerung 30 Minuten vorher bzw. am Vortag um 9 Uhr.': 'With <em>Database → Export due dates to calendar…</em>, NoNotes writes all tasks and questions with a due date as a calendar file. Each event has a fixed identifier (UID) and a version number that rises with every export. Completed and answered entries are written as cancelled, and so are previously exported entries that no longer exist (reworded, deleted, or their note is in the trash). With a time, an event lasts 30 minutes; without one it is an all-day event. Reminder 30 minutes before, or at 9 am on the day before.',
  '<strong>Empfohlen: feste Datei.</strong> Beim ersten Mal <em>Kalenderdatei anlegen…</em>, z. B. <code>NoNotes.ics</code>. Die App merkt sich die Datei; jeder weitere Export überschreibt sie mit dem aktuellen Stand, es entstehen nie Duplikate.': '<strong>Recommended: a fixed file.</strong> The first time, use <em>Create calendar file…</em>, e.g. <code>NoNotes.ics</code>. The app remembers the file; every further export overwrites it with the current state, so there are never duplicates.',
  '<strong>Thunderbird:</strong> Neuer Kalender → Im Netzwerk → Format iCalendar (ICS) → als Adresse den Pfad der Datei (<code>file:///C:/…/NoNotes.ics</code>). Der Kalender liest die Datei bei jeder Änderung neu.': '<strong>Thunderbird:</strong> New calendar → On the network → format iCalendar (ICS) → as the address, the path of the file (<code>file:///C:/…/NoNotes.ics</code>). The calendar re-reads the file whenever it changes.',
  '<strong>Outlook (Desktop):</strong> Datei → Öffnen und exportieren → Importieren/Exportieren → iCalendar-Datei importieren → <em>Importieren</em> (nicht «Als neu öffnen»). Beim erneuten Import werden Termine mit bekannter Kennung aktualisiert. Legt dein Outlook dennoch Duplikate an, lösche die NoNotes-Termine vor dem Import oder nutze einen eigenen Kalenderordner dafür.': '<strong>Outlook (desktop):</strong> File → Open &amp; Export → Import/Export → Import an iCalendar (.ics) file → <em>Import</em> (not “Open as New”). Importing again updates events with a known identifier. If your Outlook still creates duplicates, delete the NoNotes events before importing or use a calendar folder of their own.',
  '<strong>Google Kalender:</strong> Einstellungen → Importieren und exportieren → Datei wählen und in einen eigenen Kalender «NoNotes» importieren. Google erkennt die Kennung und aktualisiert bestehende Termine.': '<strong>Google Calendar:</strong> Settings → Import &amp; export → choose the file and import it into a calendar of its own called “NoNotes”. Google recognises the identifier and updates existing events.',
  '<strong>Apple Kalender:</strong> Datei → Importieren; bestehende Termine mit gleicher Kennung werden ersetzt.': '<strong>Apple Calendar:</strong> File → Import; existing events with the same identifier are replaced.',
  'Aktueller Stand': 'Current status',
  'Im Browser-Speicher liegen für diesen Bereich bis zu fünf frühere Stände: vom ersten Speichern nach dem Öffnen, danach alle 30 Minuten, und vor jedem Import, Wiederherstellen, Zusammenführen oder Überschreiben eines fremden Stands.': 'The browser storage keeps up to five earlier versions of this workspace: from the first save after opening, then every 30 minutes, and before every import, restore, merge or overwrite of a version from outside.',
  'Kopieren': 'Copy',
  'Als Markdown exportieren': 'Export as Markdown',
  'Das Bild der Mindmap wird mitexportiert und steht oben in der Übersicht.': 'The mind map image is exported as well and appears at the top of the overview.',
  '<strong>Eine Datei pro Notiz</strong><br><small><code>index.md</code> mit Mindmap und Inhaltsverzeichnis, dazu <code>notes/…</code> mit Ordnern wie im Baum, <code>mindmap.svg</code> und <code>mindmap.png</code></small>': '<strong>One file per note</strong><br><small><code>index.md</code> with the mind map and table of contents, plus <code>notes/…</code> with folders like the tree, <code>mindmap.svg</code> and <code>mindmap.png</code></small>',
  '<strong>Alles in einer Datei</strong><br><small>Eine Markdown-Datei mit dem Mindmap-Bild oben und allen Notizen als Abschnitte; die Bilder liegen als Anhänge daneben</small>': '<strong>Everything in one file</strong><br><small>One Markdown file with the mind map image at the top and all notes as sections; the images are next to it as attachments</small>',
  'In Ordner speichern…': 'Save to folder…',
  'Als ZIP herunterladen': 'Download as ZIP',
  'Als PDF exportieren': 'Export as PDF',
  'Gesetzt wie im Druck und lesbar ohne Markdown-Programm: die Mindmap quer auf der ersten Seite, die Bilder in den Dateien.': 'Typeset like the printout and readable without a Markdown app: the mind map in landscape on the first page, the images inside the files.',
  '<strong>Alles in einer Datei</strong><br><small>Eine PDF-Datei mit Mindmap, Inhaltsverzeichnis mit Seitenzahlen, offenen Fragen und Aufgaben und allen Notizen; Lesezeichen für jede Notiz</small>': '<strong>Everything in one file</strong><br><small>One PDF file with the mind map, a table of contents with page numbers, open questions and tasks, and all notes; a bookmark for each note</small>',
  '<strong>Eine Datei pro Notiz</strong><br><small><code>index.pdf</code> mit Mindmap und Inhaltsverzeichnis, dazu <code>notes/…</code> mit Ordnern wie im Baum; Verweise führen von Datei zu Datei</small>': '<strong>One file per note</strong><br><small><code>index.pdf</code> with the mind map and table of contents, plus <code>notes/…</code> with folders like the tree; references link from file to file</small>',
  'PDF herunterladen': 'Download PDF',
  'Die Auswahl hat mehrere Abschnitte. Mit Haken wird ein Abschnitt ein eigener Unterknoten; ohne Haken kommt er in den Knoten davor, der erste bleibt in dieser Notiz. An ihrer Stelle stehen Verweise auf die neuen Knoten.': 'The selection has several sections. A checked section becomes a subnote of its own; an unchecked one goes into the subnote before it, and the first one stays in this note. Links to the new notes take their place.',
  'Auslagern': 'Move',
  'Lade NoNotes…': 'Loading NoNotes…',
}, { locale: 'en-GB', flag: 'GB' });

/* ---- lang/en.js ---- */
/* FollowUp – Sprachpaket English (en). Ergänzt das Paket des Kerns (vendor/nonotes/lang/en.js) um die Texte von FollowUp.
   Schlüssel ist der deutsche Text. test/core.cjs und test/app.cjs prüfen, dass kein Text fehlt. */
NoNotesI18n.extend('en', {
  // Backend: Fehlermeldungen
  'Diese SQLite-Datei stammt nicht von FollowUp.': 'This SQLite file does not come from FollowUp.',
  'Diese Datei ist keine SQLite-Datenbank.': 'This file is not an SQLite database.',
  'Dieses Board hat Schema-Version {version}, diese App versteht nur bis {unterstuetzt}. Bitte App aktualisieren.': 'This board has schema version {version}, but this app only understands up to {unterstuetzt}. Please update the app.',
  'Bitte einen Namen eingeben.': 'Please enter a name.',
  'Bitte einen Titel eingeben.': 'Please enter a title.',
  'Die WIP-Limite ist eine ganze Zahl von 1 bis 999 oder bleibt leer.': 'The WIP limit is a whole number from 1 to 999, or stays empty.',
  'Unbekannte Einstellung für WIP-Limiten.': 'Unknown setting for WIP limits.',
  'Spalte nicht gefunden.': 'Column not found.',
  'Karte nicht gefunden.': 'Card not found.',
  'Die Spalte «{spalte}» enthält noch Karten. Bitte wählen, wohin sie kommen.': 'The column “{spalte}” still holds cards. Please choose where they go.',
  'Die Spalte «{spalte}» ist voll (WIP-Limite {limite}).': 'The column “{spalte}” is full (WIP limit {limite}).',
  'Diese Struktur lässt sich nicht lesen.': 'This structure cannot be read.',
  'Das gewählte Board hat keine Spalten. Es gibt nichts zu übernehmen.': 'The chosen board has no columns. There is nothing to take over.',
  'Bitte für die Spalte «{spalte}» wählen, in welche neue Spalte ihre Karten kommen.': 'Please choose the new column for the cards of “{spalte}”.',
  'Unbekannter Fehler': 'Unknown error',

  // Hülle: Speichern, Datei
  'Speichern fehlgeschlagen: {grund}': 'Saving failed: {grund}',
  'Erneut versuchen': 'Try again',
  'Die Datei «{datei}» wurde von aussen geändert, und hier gibt es Änderungen, die noch nicht in der Datei stehen.': 'The file “{datei}” was changed from outside, and there are changes here that are not in the file yet.',
  'Datei laden': 'Load the file',
  'Meine Fassung speichern': 'Save my version',
  'SQLite (sql.js) wurde nicht geladen.': 'SQLite (sql.js) was not loaded.',
  'Die Datei «{datei}» liess sich nicht lesen: {grund}': 'The file “{datei}” could not be read: {grund}',
  'Dieses Board gehört zur Datei «{datei}». Der Browser braucht einen Klick, um wieder in die Datei zu schreiben.': 'This board belongs to the file “{datei}”. The browser needs one click to write to the file again.',
  'Mit Datei verbinden': 'Connect to file',
  'Die Datei wurde von aussen geändert und neu geladen.': 'The file was changed from outside and has been reloaded.',
  'Das offene Board liegt nur in diesem Browser, nicht in einer Datei. Es wird ersetzt; eine Sicherung bleibt unter «Datei ▾ › Sicherungen…».': 'The open board lives only in this browser, not in a file. It will be replaced; a backup stays under “File ▾ › Backups…”.',
  'Ersetzen': 'Replace',
  'Sicherung': 'Backup',

  // Statusleiste und Leisten
  'Datei: {datei}': 'File: {datei}',
  'Datei: {datei} (nicht verbunden)': 'File: {datei} (not connected)',
  'Nur in diesem Browser': 'In this browser only',
  'Kein Speicher: Änderungen gehen beim Schliessen verloren': 'No storage: changes are lost when you close the page',
  'Das Board wird in diese Datei geschrieben und liegt zusätzlich als Kopie im Browser ({speicher}).': 'The board is written to this file and also kept as a copy in the browser ({speicher}).',
  'Das Board liegt als Kopie im Browser ({speicher}). Mit «Datei ▾ › Board-Datei anlegen…» kommt es in eine Datei.': 'The board is kept as a copy in the browser ({speicher}). “File ▾ › Create board file…” puts it into a file.',
  'Nicht gespeichert': 'Not saved',
  'Speichert …': 'Saving …',
  'Wartet auf deine Wahl': 'Waiting for your choice',
  'Im Browser gespeichert, noch nicht in der Datei': 'Saved in the browser, not in the file yet',
  'Ungespeichert': 'Unsaved',
  'Gespeichert': 'Saved',
  'Dieses Board liegt nur in diesem Browser. Lege eine Datei an, damit es auf deinem Gerät liegt und du es weitergeben kannst.': 'This board lives only in this browser. Create a file so it is on your device and you can pass it on.',
  'Board-Datei anlegen…': 'Create board file…',
  'Später': 'Later',
  'Unbenanntes Board': 'Untitled board',
  'Struktur übernommen: {teile}. Über der Limite: {spalten}.': 'Structure taken over: {teile}. Over the limit: {spalten}.',
  'Struktur übernommen: {teile}.': 'Structure taken over: {teile}.',
  'Neues Board angelegt.': 'New board created.',
  'Das Board liegt jetzt in der Datei «{datei}».': 'The board is now in the file “{datei}”.',
  'Board geöffnet.': 'Board opened.',
  'Dateiverbindung getrennt. Das Board liegt weiter im Browser.': 'File disconnected. The board stays in the browser.',
  '{n} Spalte': { one: '{n} column', other: '{n} columns' },
  '{n} Karte': { one: '{n} card', other: '{n} cards' },
  '{n} Karte zugeordnet': { one: '{n} card mapped', other: '{n} cards mapped' },

  // Board-Ansicht
  '{n} Karten, WIP-Limite {limite} überschritten': '{n} cards, WIP limit {limite} exceeded',
  '{n} von höchstens {limite} Karten': '{n} of at most {limite} cards',
  'Dieses Board hat noch keine Spalten.': 'This board has no columns yet.',
  'Beginne mit einer einfachen Aufteilung, baue deine eigene oder übernimm die Struktur eines anderen Boards.': 'Start with a simple layout, build your own, or take over the structure of another board.',
  'Einfaches Kanban anlegen': 'Create a simple Kanban',
  'Eigene Spalte anlegen…': 'Create your own column…',
  'Struktur übernehmen…': 'Take over structure…',
  'Karten in «{spalte}»': 'Cards in “{spalte}”',
  'Menü der Spalte «{spalte}»': 'Menu of the column “{spalte}”',
  'Bearbeiten…': 'Edit…',
  'Nach links': 'Move left',
  'Nach rechts': 'Move right',
  'Löschen…': 'Delete…',
  'Löschen': 'Delete',
  'Ziehen, um die Spalte zu verschieben': 'Drag to move the column',
  'Erledigt-Spalte': 'Done column',
  'Karte hinzufügen…': 'Add a card…',
  'Neue Karte in «{spalte}»': 'New card in “{spalte}”',
  'Die Karte «{karte}» löschen?': 'Delete the card “{karte}”?',
  'Karte löschen': 'Delete card',

  // Dialoge
  'Speichern': 'Save',
  'Abbrechen': 'Cancel',
  'Schliessen': 'Close',
  'Anlegen': 'Create',
  'Bitte bestätigen': 'Please confirm',
  'OK': 'OK',
  'Einfaches Kanban': 'Simple Kanban',
  'Zu erledigen': 'To do',
  'In Arbeit': 'In progress',
  'Erledigt': 'Done',
  '{name} (höchstens {n})': '{name} (at most {n})',
  'Spalten der Struktur': 'Columns of the structure',
  'Spalte bearbeiten': 'Edit column',
  'Neue Spalte': 'New column',
  'Name': 'Name',
  'WIP-Limite': 'WIP limit',
  'Höchstens so viele Karten gleichzeitig in dieser Spalte. Leer: keine Limite.': 'At most this many cards in this column at a time. Empty: no limit.',
  'Karten in dieser Spalte gelten als erledigt.': 'Cards in this column count as done.',
  'Die leere Spalte «{spalte}» löschen?': 'Delete the empty column “{spalte}”?',
  'Spalte löschen': 'Delete column',
  'Die Spalte «{spalte}» enthält Karten und ist die einzige Spalte. Lege zuerst eine andere Spalte an oder lösche die Karten.': 'The column “{spalte}” holds cards and is the only column. Create another column first, or delete the cards.',
  'Die Spalte «{spalte}» enthält {n} Karte. Wohin soll sie?': { one: 'The column “{spalte}” holds {n} card. Where should it go?', other: 'The column “{spalte}” holds {n} cards. Where should they go?' },
  'Karten verschieben und Spalte löschen': 'Move cards and delete column',
  'Karten verschieben nach': 'Move cards to',
  'Karte': 'Card',
  'Titel': 'Title',
  'Beschreibung': 'Description',
  'Spalte': 'Column',
  'Board-Einstellungen': 'Board settings',
  'Name des Boards': 'Name of the board',
  'WIP-Limiten': 'WIP limits',
  'Hinweisen': 'Warn',
  'Eine überfüllte Spalte wird rot. Karten lassen sich trotzdem hineinlegen.': 'An overfull column turns red. Cards can still be put into it.',
  'Durchsetzen': 'Enforce',
  'In eine volle Spalte kommt keine weitere Karte.': 'A full column takes no further card.',
  'Board-Datei wählen…': 'Choose board file…',
  'Struktur von «{board}» ({datei}):': 'Structure of “{board}” ({datei}):',
  'Neues Board': 'New board',
  'Ein Board ist eine Datei. Das neue Board ersetzt das offene in dieser Seite; dessen Datei bleibt, wie sie ist.': 'A board is a file. The new board replaces the open one in this page; its file stays as it is.',
  'Board anlegen': 'Create board',
  'Womit beginnen?': 'What to start with?',
  'Zu erledigen · In Arbeit · Erledigt': 'To do · In progress · Done',
  'Leer': 'Empty',
  'Ohne Spalten; du baust die Struktur selbst.': 'No columns; you build the structure yourself.',
  'Struktur eines anderen Boards': 'Structure of another board',
  'Übernimmt Spalten und Limiten aus einer Board-Datei, ohne deren Karten.': 'Takes over columns and limits from a board file, without its cards.',
  'Bitte zuerst eine Board-Datei wählen.': 'Please choose a board file first.',
  'Spalten nach der Übernahme': 'Columns after taking over',
  '{name} · {karten} (höchstens {n})': '{name} · {karten} (at most {n})',
  'Neue Spalte für «{spalte}»': 'New column for “{spalte}”',
  'Bitte wählen…': 'Please choose…',
  'Hinweis: Die gewählte Datei ist dieses Board selbst (ein anderer Stand).': 'Note: the chosen file is this board itself (another state of it).',
  'Die neuen Spalten ersetzen die bestehenden. Wähle für jede bestehende Spalte, in welche neue Spalte ihre Karten kommen.': 'The new columns replace the existing ones. For each existing column, choose the new column its cards go to.',
  'Bestehende Spalte': 'Existing column',
  'Ergebnis': 'Result',
  'Das Board hat noch keine Spalten. Es bekommt diese:': 'The board has no columns yet. It gets these:',
  'Übernommen werden Spalten, Unterstatus, Limiten, Verträge und der Umgang mit Limiten. Karten kommen keine mit.': 'Columns, sub-statuses, limits, contracts and the handling of limits are taken over. No cards come along.',
  'Struktur von «{board}» übernehmen': 'Take over the structure of “{board}”',
  'Struktur übernehmen': 'Take over structure',
  'vor dem Öffnen eines anderen Boards': 'before opening another board',
  'vor einem neuen Board': 'before a new board',
  'vor dem Laden der geänderten Datei': 'before loading the changed file',
  'Stand der Datei vor dem Überschreiben': 'state of the file before overwriting',
  'Sicherungen': 'Backups',
  'Herunterladen': 'Download',
  'Bevor ein Board in dieser Seite ersetzt wird, bleibt sein letzter Stand hier im Browser (höchstens fünf). Eine Sicherung ist eine Board-Datei: herunterladen und mit «Board-Datei öffnen…» öffnen.': 'Before a board is replaced in this page, its last state stays here in the browser (five at most). A backup is a board file: download it and open it with “Open board file…”.',
  'Noch keine Sicherungen.': 'No backups yet.',

  // Unterteilte Spalte (v0.2.0)
  'Die Spalte «{spalte}» ist unterteilt. Karten liegen in einem ihrer Unterstatus.': 'The column “{spalte}” is split. Cards live in one of its sub-statuses.',
  'Die Spalte «{spalte}» ist schon unterteilt.': 'The column “{spalte}” is already split.',
  'Die Spalte «{spalte}» ist nicht unterteilt.': 'The column “{spalte}” is not split.',
  'Ein Unterstatus lässt sich nicht weiter unterteilen.': 'A sub-status cannot be split further.',
  'Ein Unterstatus lässt sich nicht einzeln löschen. Hebe dafür die Unterteilung der Spalte auf.': 'A sub-status cannot be deleted on its own. Remove the split of the column instead.',
  'Unterteilung aufheben': 'Remove the split',
  'Unterteilen…': 'Split…',
  'Unterteilen': 'Split',
  'Menü des Unterstatus «{status}»': 'Menu of the sub-status “{status}”',
  '{spalte}, Unterstatus {status}': '{spalte}, sub-status {status}',
  'Unterstatus bearbeiten': 'Edit sub-status',
  'Höchstens so viele Karten gleichzeitig in beiden Unterstatus zusammen. Leer: keine Limite.': 'At most this many cards in both sub-statuses together at a time. Empty: no limit.',
  'Bereit': 'Ready',
  'Spalte «{spalte}» unterteilen': 'Split the column “{spalte}”',
  'Die Spalte bekommt zwei Unterstatus nebeneinander. Ihre {n} Karte kommt in den linken.': { one: 'The column gets two sub-statuses side by side. Its {n} card goes to the left one.', other: 'The column gets two sub-statuses side by side. Its {n} cards go to the left one.' },
  'Die Spalte bekommt zwei Unterstatus nebeneinander.': 'The column gets two sub-statuses side by side.',
  'Linker Unterstatus': 'Left sub-status',
  'Rechter Unterstatus': 'Right sub-status',
  'Jeder Unterstatus kann eine eigene WIP-Limite haben oder keine.': 'Each sub-status can have its own WIP limit, or none.',
  'Jeder Unterstatus kann eine eigene WIP-Limite haben oder keine. Die Limite der Spalte ({n}) gilt weiter für beide zusammen.': 'Each sub-status can have its own WIP limit, or none. The limit of the column ({n}) still applies to both together.',
  'Die Unterteilung von «{spalte}» aufheben? Die Karten beider Unterstatus bleiben in der Spalte; die Namen und Limiten der Unterstatus entfallen.': 'Remove the split of “{spalte}”? The cards of both sub-statuses stay in the column; the names and limits of the sub-statuses are dropped.',
  'Eine Spalte unterteilen': 'Splitting a column',
  'Eine Spalte lässt sich in zwei Unterstatus teilen, zum Beispiel «Doing» in «In Arbeit» und «Bereit»: Menü <kbd>⋯</kbd> der Spalte, «Unterteilen…». Die beiden stehen nebeneinander unter dem Kopf der Spalte, getrennt durch eine gestrichelte Linie, und verhalten sich wie Spalten: Karten lassen sich hineinziehen, jeder Unterstatus kann eine eigene WIP-Limite haben oder keine. Die Limite der Spalte selbst gilt für beide zusammen.': 'A column can be split into two sub-statuses, for example “Doing” into “In progress” and “Ready”: menu <kbd>⋯</kbd> of the column, “Split…”. The two stand side by side under the head of the column, separated by a dashed line, and behave like columns: cards can be dragged into them, and each sub-status can have its own WIP limit, or none. The limit of the column itself applies to both together.',
  '«Unterteilung aufheben» legt die Karten beider Unterstatus wieder in die Spalte.': '“Remove the split” puts the cards of both sub-statuses back into the column.',

  // Seite: Kopf, Menü
  '+ Spalte': '+ Column',
  'Board ▾': 'Board ▾',
  'Board': 'Board',
  'Neues Board…': 'New board…',
  'Board-Einstellungen…': 'Board settings…',
  'Board-Datei öffnen…': 'Open board file…',
  'Dateiverbindung trennen': 'Disconnect file',
  'Kopie herunterladen (.sqlite)': 'Download a copy (.sqlite)',
  'Sicherungen…': 'Backups…',
  'Hilfe': 'Help',
  'Sprache': 'Language',
  'FollowUp konnte nicht starten': 'FollowUp could not start',
  'Es wurde nichts überschrieben. Lade die Seite neu; bleibt der Fehler, öffne die Board-Datei mit einer neueren Version von FollowUp.': 'Nothing was overwritten. Reload the page; if the error stays, open the board file with a newer version of FollowUp.',

  // Hilfe
  'Board, Spalten, Karten': 'Board, columns, cards',
  // v0.3.0: Editor und Checkliste, Verträge zum Übergang, Bau-Hilfen
  'Vertrag von «{spalte}»: Die Karte braucht eine Beschreibung.': 'Contract of “{spalte}”: the card needs a description.',
  'Vertrag von «{spalte}»: Die Karte braucht eine Checkliste.': 'Contract of “{spalte}”: the card needs a checklist.',
  'Vertrag von «{spalte}»: Alle Punkte der Checkliste müssen erledigt sein.': 'Contract of “{spalte}”: all items of the checklist must be done.',
  'Vertrag von «{spalte}»: Die Punkte des Vertrags müssen bestätigt werden.': 'Contract of “{spalte}”: the items of the contract must be confirmed.',
  'Todo-Liste': 'To-do list',
  'Zwei Spalten: was offen ist und was erledigt ist. Der einfachste Anfang.': 'Two columns: what is open and what is done. The simplest start.',
  'Drei Spalten mit einer Limite für das, was gleichzeitig in Arbeit ist.': 'Three columns with a limit for what is in progress at the same time.',
  'Persönliche Planung': 'Personal planning',
  'Vom Vorrat über die Woche zum Tag: wenig für heute, damit es fertig wird.': 'From the stock through the week to the day: little for today, so that it gets done.',
  'Offen': 'Open',
  'Irgendwann': 'Someday',
  'Diese Woche': 'This week',
  'Heute': 'Today',
  'Kanban mit Puffer und Verträgen': 'Kanban with buffer and contracts',
  'Für ein Team: ein begrenzter Vorrat «Bereit», Arbeit mit Übergabe an die Abnahme, Verträge für Eintritt und Abschluss.': 'For a team: a limited stock “Ready”, work with a hand-over to acceptance, contracts for entry and completion.',
  'Backlog': 'Backlog',
  'Klein genug für wenige Tage': 'Small enough for a few days',
  'Umsetzung': 'Implementation',
  'Bereit zur Abnahme': 'Ready for acceptance',
  'Abnahme': 'Acceptance',
  'Abgenommen': 'Accepted',
  'Software-Entwicklung': 'Software development',
  'Analyse, Entwicklung und Test, je mit einem Puffer «Bereit» für die nächste Stufe, mit Definition of Ready und Definition of Done.': 'Analysis, development and test, each with a buffer “Ready” for the next stage, with a definition of ready and a definition of done.',
  'Analyse': 'Analysis',
  'Akzeptanzkriterien sind beschrieben': 'Acceptance criteria are described',
  'Entwicklung': 'Development',
  'Code ist reviewt': 'Code is reviewed',
  'Automatische Tests sind grün': 'Automated tests are green',
  'Test': 'Test',
  'Ausgeliefert': 'Shipped',
  'Das Board hat noch keine Spalten. Beginne mit einer mitgelieferten Struktur und passe sie an.': 'The board has no columns yet. Start with a built-in structure and adapt it.',
  '«{spalte}» ist über der WIP-Limite ({n} von {limite}). Erst abschliessen, dann Neues beginnen.': '“{spalte}” is over its WIP limit ({n} of {limite}). Finish first, then start something new.',
  'Keine Spalte ist als «Erledigt-Spalte» markiert. Markiere die letzte Spalte, damit klar ist, wo die Arbeit endet.': 'No column is marked as “Done column”. Mark the last column so it is clear where work ends.',
  'Die Erledigt-Spalte «{spalte}» steht nicht am Schluss. Ein Board liest sich von links (offen) nach rechts (erledigt).': 'The done column “{spalte}” is not at the end. A board reads from left (open) to right (done).',
  'Keine Spalte zwischen Vorrat und Abschluss hat eine WIP-Limite. Eine Limite für die Arbeit, die gleichzeitig läuft, ist der Kern von Kanban.': 'No column between stock and completion has a WIP limit. A limit on the work that runs at the same time is the core of Kanban.',
  '«{spalte}» hat {n} Karten und keine Limite. Eine Limite hält die Spalte überschaubar.': '“{spalte}” has {n} cards and no limit. A limit keeps the column manageable.',
  'Die Liste wird lang. Eine Spalte «In Arbeit» mit einer Limite zeigt, woran gerade gearbeitet wird.': 'The list is getting long. A column “In progress” with a limit shows what is being worked on right now.',
  'Das Board hat {n} Spalten. Prüfe, ob sich Schritte zusammenlegen oder als Unterstatus einer Spalte führen lassen.': 'The board has {n} columns. Check whether steps can be merged or kept as sub-statuses of one column.',
  'Wartet Arbeit zwischen zwei Schritten? Unterteile eine Spalte in «In Arbeit» und «Bereit», damit man sieht, was auf den nächsten Schritt wartet.': 'Does work wait between two steps? Split a column into “In progress” and “Ready” to see what is waiting for the next step.',
  'Keine Spalte hat einen Vertrag. Ein Vertrag hält fest, was eine Karte erfüllen muss, um in eine Spalte zu kommen (Definition of Ready, Definition of Done).': 'No column has a contract. A contract states what a card must meet to enter a column (definition of ready, definition of done).',
  'Der Name «{spalte}» kommt mehrmals vor. Eindeutige Namen vermeiden Missverständnisse.': 'The name “{spalte}” occurs more than once. Unique names avoid misunderstandings.',
  'Nichts aufgefallen: Limiten, Abschluss und Verträge sind gesetzt.': 'Nothing to note: limits, completion and contracts are set.',
  'Struktur': 'Structure',
  'Vertrag: {punkte}': 'Contract: {punkte}',
  'Vertrag von «{spalte}» bearbeiten': 'Edit the contract of “{spalte}”',
  'Struktur wählen…': 'Choose a structure…',
  'Vertrag…': 'Contract…',
  'Checkliste: {erledigt} von {alle} erledigt': 'Checklist: {erledigt} of {alle} done',
  'Checkliste: eine Zeile «- [ ] Punkt» je Schritt': 'Checklist: one line “- [ ] item” per step',
  'Die Änderungen verwerfen?': 'Discard the changes?',
  'Verwerfen': 'Discard',
  'Ungespeicherte Änderungen': 'Unsaved changes',
  'Die Karte hat eine Beschreibung': 'The card has a description',
  'Die Karte hat eine Checkliste': 'The card has a checklist',
  'Alle Punkte der Checkliste sind erledigt': 'All items of the checklist are done',
  'Zum Beispiel: Von einer zweiten Person geprüft': 'For example: checked by a second person',
  'Vertrag von «{spalte}»': 'Contract of “{spalte}”',
  'Der Vertrag hält fest, was eine Karte erfüllen muss, um in diese Spalte zu kommen. Ohne erfüllten Vertrag lässt sie sich nicht hineinschieben.': 'The contract states what a card must meet to enter this column. Without a met contract it cannot be moved in.',
  'FollowUp prüft': 'FollowUp checks',
  'Beim Verschieben zu bestätigen': 'To confirm when moving',
  'Ein Punkt pro Zeile. Wer eine Karte in die Spalte schiebt, hakt jeden Punkt ab.': 'One item per line. Whoever moves a card into the column ticks every item.',
  'Vertrag entfernen': 'Remove the contract',
  'Bestätige jeden Punkt, um die Karte zu verschieben.': 'Confirm every item to move the card.',
  'Verschieben': 'Move',
  'Bitte jeden Punkt bestätigen.': 'Please confirm every item.',
  'Übernimmt Spalten, Limiten und Verträge aus einer Board-Datei, ohne deren Karten.': 'Takes over columns, limits and contracts from a board file, without its cards.',
  'Mitgelieferte Struktur wählen': 'Choose a built-in structure',
  'Jede Struktur lässt sich danach frei anpassen: Spalten, Unterstatus, Limiten und Verträge.': 'Every structure can be adapted freely afterwards: columns, sub-statuses, limits and contracts.',
  'Weiter': 'Continue',
  'Mitgelieferte Strukturen': 'Built-in structures',
  'Board prüfen': 'Check the board',
  'Hinweise zum Aufbau dieses Boards. Nichts wird geändert.': 'Notes on how this board is built. Nothing is changed.',
  'Struktur aus Board-Datei übernehmen…': 'Take over structure from board file…',
  'Mitgelieferte Struktur…': 'Built-in structure…',
  'Board prüfen…': 'Check the board…',
  'Struktur ohne Karten herunterladen': 'Download the structure without cards',
  'Die Beschreibung einer Karte ist Markdown, geschrieben im Editor mit Toolleiste und Vorschau: Überschriften, Listen, Tabellen, Links, Hervorhebungen. Eine Checkliste steht direkt im Text, je Schritt eine Zeile <code>- [ ] Punkt</code>; in der Vorschau hakst du die Punkte ab. Die Karte zeigt auf dem Board, wie viele Punkte erledigt sind.': 'The description of a card is Markdown, written in the editor with toolbar and preview: headings, lists, tables, links, highlights. A checklist lives right in the text, one line <code>- [ ] item</code> per step; in the preview you tick the items off. On the board the card shows how many items are done.',
  'Verträge zum Übergang': 'Transition contracts',
  'Ein Vertrag hält fest, was eine Karte erfüllen muss, um in eine Spalte oder einen Unterstatus zu kommen (Definition of Ready, Definition of Done): Menü <kbd>⋯</kbd>, «Vertrag…». FollowUp prüft selbst, ob die Karte eine Beschreibung hat, eine Checkliste hat und ob alle Punkte der Checkliste erledigt sind. Weitere Punkte schreibst du frei; wer eine Karte in die Spalte schiebt, bestätigt jeden davon.': 'A contract states what a card must meet to enter a column or a sub-status (definition of ready, definition of done): menu <kbd>⋯</kbd>, “Contract…”. FollowUp itself checks whether the card has a description, has a checklist, and whether all items of the checklist are done. You write further items freely; whoever moves a card into the column confirms each of them.',
  'Ist der Vertrag nicht erfüllt, bleibt die Karte, wo sie ist, und die Statusleiste nennt den Grund. Das Zeichen <kbd>§</kbd> im Kopf zeigt, dass eine Spalte einen Vertrag hat. Neue Karten lassen sich in jeder Spalte anlegen; der Vertrag gilt für das Verschieben.': 'If the contract is not met, the card stays where it is and the status bar names the reason. The sign <kbd>§</kbd> in the head shows that a column has a contract. New cards can be created in any column; the contract applies to moving.',
  'Das eigene Kanban bauen': 'Building your own Kanban',
  '«Board ▾ › Mitgelieferte Struktur…» bietet fertige Aufteilungen, von der Todo-Liste bis zum Board mit Puffern, Limiten und Verträgen; jede lässt sich danach anpassen. «Board prüfen…» gibt Hinweise zum Aufbau des Boards: fehlende Limiten, überfüllte Spalten, ein fehlender Abschluss. «Struktur ohne Karten herunterladen» gibt eine Board-Datei nur mit deiner Struktur, zum Weitergeben als Vorlage.': '“Board ▾ › Built-in structure…” offers ready-made layouts, from the to-do list to the board with buffers, limits and contracts; each can be adapted afterwards. “Check the board…” gives notes on how the board is built: missing limits, overfull columns, a missing completion. “Download the structure without cards” gives a board file with only your structure, to pass on as a template.',

  'Ein Board besteht aus Spalten, in denen Karten liegen. Eine Karte entsteht im Feld «Karte hinzufügen…» unten in jeder Spalte: Titel tippen, <kbd>Enter</kbd>. Ein Klick auf eine Karte öffnet sie.': 'A board consists of columns that hold cards. A card is created in the field “Add a card…” at the bottom of each column: type the title, <kbd>Enter</kbd>. A click on a card opens it.',
  'Karten und Spalten lassen sich mit der Maus ziehen. Das Menü <kbd>⋯</kbd> einer Spalte bearbeitet, verschiebt oder löscht sie.': 'Cards and columns can be dragged with the mouse. The menu <kbd>⋯</kbd> of a column edits, moves or deletes it.',
  'Tastatur': 'Keyboard',
  'Neue Karte in der ersten Spalte': 'New card in the first column',
  'Die gewählte Karte öffnen': 'Open the selected card',
  'Zur nächsten Karte wechseln': 'Go to the next card',
  'Die Karte in die Spalte daneben verschieben': 'Move the card to the neighbouring column',
  'Die Karte in ihrer Spalte verschieben': 'Move the card within its column',
  'Die gewählte Karte löschen': 'Delete the selected card',
  'Entf': 'Del',
  'Diese Hilfe': 'This help',
  'Eine Spalte kann eine WIP-Limite tragen: höchstens so viele Karten gleichzeitig. Die Zahl im Spaltenkopf zeigt Stand und Limite, eine überfüllte Spalte wird rot. In den Board-Einstellungen wählst du, ob die Limite nur hinweist oder durchgesetzt wird.': 'A column can carry a WIP limit: at most this many cards at a time. The number in the column head shows count and limit, an overfull column turns red. In the board settings you choose whether the limit only warns or is enforced.',
  'Struktur eines anderen Boards übernehmen': 'Taking over the structure of another board',
  '«Board ▾ › Struktur aus Board-Datei übernehmen…» liest aus einer anderen Board-Datei die Spalten mit ihren Unterstatus, ihre Limiten, ihre Verträge und den Umgang mit Limiten. Die Karten des anderen Boards kommen nicht mit, und die andere Datei bleibt, wie sie ist.': '“Board ▾ › Take over structure from board file…” reads the columns with their sub-statuses, their limits, their contracts and the handling of limits from another board file. The cards of the other board do not come along, and the other file stays as it is.',
  'Hat dein Board schon Spalten, ersetzt die neue Struktur sie. Du wählst für jede bestehende Spalte und jeden Unterstatus, in welche neue Spalte ihre Karten kommen; erst dann wird übernommen. Keine Karte geht verloren.': 'If your board already has columns, the new structure replaces them. For each existing column and each sub-status you choose the new column its cards go to; only then is it taken over. No card is lost.',
  'Wo liegt mein Board?': 'Where is my board?',
  'Ein Board ist genau eine SQLite-Datei auf deinem Gerät. «Datei ▾ › Board-Datei anlegen…» legt sie an; danach schreibt FollowUp jede Änderung direkt hinein (Chrome und Edge). Für ein weiteres Board legst du ein neues Board an und gibst ihm seine eigene Datei.': 'A board is exactly one SQLite file on your device. “File ▾ › Create board file…” creates it; after that FollowUp writes every change straight into it (Chrome and Edge). For another board, create a new board and give it its own file.',
  'Zusätzlich liegt das offene Board als Kopie im Browser. Solange du keine Datei angelegt hast, liegt es nur dort: Löschst du die Browserdaten, ist es weg. In Browsern ohne direkten Dateizugriff (Firefox, Safari) sicherst du mit «Kopie herunterladen (.sqlite)» und öffnest mit «Board-Datei öffnen…».': 'In addition, the open board is kept as a copy in the browser. As long as you have not created a file, it lives only there: if you clear the browser data, it is gone. In browsers without direct file access (Firefox, Safari) you save with “Download a copy (.sqlite)” and open with “Open board file…”.',
  'Ändert ein anderes Programm die Datei, lädt FollowUp sie neu. Gibt es hier zugleich ungespeicherte Änderungen, fragt FollowUp, welche Fassung gilt, und überschreibt nichts ungefragt. Es gibt keinen Server: nichts verlässt dein Gerät.': 'If another program changes the file, FollowUp reloads it. If there are unsaved changes here at the same time, FollowUp asks which version counts and overwrites nothing unasked. There is no server: nothing leaves your device.',

  // v0.4.0: Termine, Personen, Bahnen, Suche und Filter, Verlauf, Drucken, Export
  "(höchstens {n})": "(at most {n})",
  "Alle Termine": "All due dates",
  "Angelegt": "Created",
  "Bahn anlegen": "Create swimlane",
  "Bahn gewechselt von «{von}» nach «{nach}»": "swimlane changed from “{von}” to “{nach}”",
  "Bahn löschen": "Delete swimlane",
  "Bahn nicht gefunden.": "Swimlane not found.",
  "Bahn «{bahn}» angelegt": "swimlane “{bahn}” created",
  "Bahn «{bahn}» gelöscht": "swimlane “{bahn}” deleted",
  "Bahn": "Swimlane",
  "Bahn: {bahn}": "Swimlane: {bahn}",
  "Bahnen teilen das Board in Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. Karten ohne Bahn stehen zuunterst.": "Swimlanes divide the board into rows across all columns, for example per project, customer or urgency. Cards without a swimlane are at the bottom.",
  "Bahnen": "Swimlanes",
  "Bahnen…": "Swimlanes…",
  "Beschreibung geändert (Checkliste {erledigt} von {alle})": "description changed (checklist {erledigt} of {alle})",
  "Beschreibung geändert": "description changed",
  "Board drucken": "Print the board",
  "Board exportieren": "Export the board",
  "Checkliste Punkte": "Checklist items",
  "Checkliste erledigt": "Checklist done",
  "Dein Name": "Your name",
  "Die Bahn «{name}» löschen? Ihre Karten bleiben in ihren Spalten, ohne Bahn.": "Delete the swimlane “{name}”? Its cards stay in their columns, without a swimlane.",
  "Die Leiste über dem Board sucht in Titel, Beschreibung und Personen (<kbd>/</kbd> setzt den Cursor hinein) und filtert nach Person, Tag, Termin, Priorität und «blockiert». Der Filter blendet Karten nur aus; Zähler und Limiten rechnen weiter mit allen Karten.": "The bar above the board searches title, description and people (<kbd>/</kbd> puts the cursor into it) and filters by person, tag, due date, priority and “blocked”. The filter only hides cards; counters and limits keep counting all cards.",
  "Dieses Datum gibt es nicht. Erwartet wird Jahr-Monat-Tag, zum Beispiel 2026-12-31.": "This date does not exist. Expected is year-month-day, for example 2026-12-31.",
  "Ein lesbares Dokument: je Spalte ein Abschnitt, je Karte Titel, Angaben und Beschreibung.": "A readable document: one section per column, and per card its title, details and description.",
  "Eine Karte kann einen Termin haben und einer oder mehreren Personen zugeteilt sein; beides setzt du im Dialog der Karte. Auf dem Board zeigt die Karte den Termin (rot, wenn er überschritten ist, ausser in einer Erledigt-Spalte) und die Kürzel der Personen. «Board ▾ › Personen…» legt die Personen des Boards an.": "A card can have a due date and be assigned to one or more people; you set both in the card dialog. On the board the card shows the due date (red when it has passed, except in a done column) and the initials of the people. “Board ▾ › People…” creates the people of the board.",
  "Eine Zeile je Karte mit Spalte, Bahn, Termin, Personen und Checkliste; für Excel und andere Tabellenprogramme.": "One row per card with column, swimlane, due date, people and checklist; for Excel and other spreadsheet programs.",
  "Exportieren": "Export",
  "Exportieren…": "Export…",
  "Exportiert werden alle Karten des Boards, unabhängig vom Filter. Die Board-Datei selbst gibt «Kopie herunterladen (.sqlite)».": "All cards of the board are exported, regardless of the filter. For the board file itself use “Download a copy (.sqlite)”.",
  "Filter zurücksetzen": "Reset filter",
  "Format": "Format",
  "Fällig bis in 7 Tagen": "Due within 7 days",
  "Gedruckt werden alle Karten, nach Spalten geordnet.": "All cards are printed, ordered by column.",
  "Gedruckt werden die Karten, die der Filter zeigt, nach Spalten geordnet.": "The cards the filter shows are printed, ordered by column.",
  "Geändert": "Changed",
  "Heute fällig": "Due today",
  "Im Verlauf suchen": "Search the history",
  "Im Verlauf suchen…": "Search the history…",
  "Karten in «{spalte}», Bahn «{bahn}»": "Cards in “{spalte}”, swimlane “{bahn}”",
  "Karten suchen": "Search cards",
  "Karten suchen…": "Search cards…",
  "Keine Karten.": "No cards.",
  "Markdown (.md)": "Markdown (.md)",
  "Mit Beschreibungen": "With descriptions",
  "Mit Termin": "With a due date",
  "Ohne Termin": "Without a due date",
  "Überfällig": "Overdue",
  "überfällig": "overdue",
  "Name der Bahn": "Name of the swimlane",
  "Name der Person": "Name of the person",
  "Noch keine Bahnen: das Board hat eine einzige Zeile.": "No swimlanes yet: the board has a single row.",
  "Noch keine Personen. «Board ▾ › Personen…» legt sie an.": "No people yet. “Board ▾ › People…” creates them.",
  "Noch keine Personen.": "No people yet.",
  "Noch nichts im Verlauf.": "Nothing in the history yet.",
  "Ohne Bahn": "No swimlane",
  "Ohne Person": "Unassigned",
  "Alle Personen": "Everyone",
  "Person": "Person",
  "Personen": "People",
  "Termin": "Due date",
  "Person anlegen": "Create person",
  "Person löschen": "Delete person",
  "Person nicht gefunden.": "Person not found.",
  "Personen: {namen}": "People: {namen}",
  "Personen…": "People…",
  "Spalte «{spalte}» angelegt": "column “{spalte}” created",
  "Spalte «{spalte}» gelöscht": "column “{spalte}” deleted",
  "Spalte «{spalte}» gelöscht, {n} Karten nach «{nach}» verschoben": "column “{spalte}” deleted, {n} cards moved to “{nach}”",
  "Spalte «{spalte}» unterteilt in {namen}": "column “{spalte}” split into {namen}",
  "Spalte «{von}» umbenannt in «{nach}»": "column “{von}” renamed to “{nach}”",
  "Stand {datum} · gefiltert: {n} von {alle} Karten": "As of {datum} · filtered: {n} of {alle} cards",
  "Stand {datum}": "As of {datum}",
  "Steht im Verlauf neben deinen Änderungen. Gilt für diesen Browser, nicht für das Board.": "Shown in the history next to your changes. Applies to this browser, not to the board.",
  "Struktur von «{quelle}» übernommen ({n} Spalten)": "structure of “{quelle}” taken over ({n} columns)",
  "Suchen und filtern": "Searching and filtering",
  "Tabelle (.csv)": "Table (.csv)",
  "Termin geändert von {von} auf {nach}": "due date changed from {von} to {nach}",
  "Termin {datum}": "Due {datum}",
  "Termin {datum}: heute": "Due {datum}: today",
  "Termin {datum}: überfällig": "Due {datum}: overdue",
  "Termine, Personen, Bahnen": "Due dates, people, swimlanes",
  "Unter jeder Karte steht ihr Text mit der Checkliste. Ohne: eine Zeile je Karte.": "Under each card is its text with the checklist. Without: one line per card.",
  "Unterstatus": "Sub-status",
  "Unterteilung von «{spalte}» aufgehoben": "split of “{spalte}” removed",
  "Verlauf": "History",
  "Verlauf…": "History…",
  "Drucken…": "Print…",
  "Verlauf dieser Karte": "History of this card",
  "Verlauf, Drucken, Export": "History, printing, export",
  "Vertrag von «{spalte}» entfernt": "contract of “{spalte}” removed",
  "Vertrag von «{spalte}» geändert": "contract of “{spalte}” changed",
  "WIP-Limite von «{spalte}» geändert von {von} auf {nach}": "WIP limit of “{spalte}” changed from {von} to {nach}",
  "Was sich auf diesem Board geändert hat, das Neueste zuerst. Der Verlauf liegt in der Board-Datei.": "What has changed on this board, newest first. The history is kept in the board file.",
  "Weitere laden": "Load more",
  "Wer auf diesem Board arbeitet. Eine Karte kann einer oder mehreren Personen zugeteilt sein.": "Who works on this board. A card can be assigned to one or more people.",
  "angelegt in «{spalte}»": "created in “{spalte}”",
  "gelöscht aus «{spalte}»": "deleted from “{spalte}”",
  "kein Termin": "no due date",
  "keine": "none",
  "nicht mehr zugeteilt: {namen}": "no longer assigned: {namen}",
  "umbenannt von «{von}» in «{nach}»": "renamed from “{von}” to “{nach}”",
  "verschoben von «{von}» nach «{nach}»": "moved from “{von}” to “{nach}”",
  "zugeteilt: {namen}": "assigned: {namen}",
  "{n} von {alle} Karten": "{n} of {alle} cards",
  "Nach oben": "Move up",
  "Nach unten": "Move down",
  "«Board ▾ › Bahnen…» teilt das Board in Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. Karten ziehst du von Bahn zu Bahn wie von Spalte zu Spalte; Karten ohne Bahn stehen zuunterst. WIP-Limiten zählen je Spalte über alle Bahnen.": "“Board ▾ › Swimlanes…” divides the board into rows across all columns, for example per project, customer or urgency. You drag cards from swimlane to swimlane as from column to column; cards without a swimlane are at the bottom. WIP limits count per column across all swimlanes.",
  "«Board ▾ › Verlauf…» zeigt, was sich auf dem Board geändert hat; der Verlauf einer einzelnen Karte steht in ihrem Dialog. «Dein Name» in den Board-Einstellungen steht neben deinen Änderungen. «Drucken…» druckt die Karten nach Spalten, wahlweise mit Beschreibungen, so wie der Filter sie zeigt. «Exportieren…» gibt das Board als Markdown-Dokument oder als Tabelle (CSV).": "“Board ▾ › History…” shows what has changed on the board; the history of a single card is in its dialog. “Your name” in the board settings is shown next to your changes. “Print…” prints the cards by column, optionally with descriptions, the way the filter shows them. “Export…” gives the board as a Markdown document or as a table (CSV).",
  "«{name}» löschen? Die Karten bleiben, ohne diese Person.": "Delete “{name}”? The cards stay, without this person.",

  // v0.5.0: KI-Agenten (WebMCP, MCP-Programm)
  "Vertrag von «{spalte}»: Diese Punkte bestätigt ein Mensch, kein Agent: {punkte}": "Contract of “{spalte}”: these items are confirmed by a person, not by an agent: {punkte}",
  "Die Spalte «{spalte}» hat einen Vertrag. Ein Agent legt Karten nur in Spalten ohne Vertrag an.": "The column “{spalte}” has a contract. An agent creates cards only in columns without a contract.",
  "Das darf nur ein Mensch in der App, kein Agent: {aktion}": "Only a person may do this in the app, not an agent: {aktion}",
  "Diesen Punkt der Checkliste gibt es nicht.": "This checklist item does not exist.",
  "Ein Agent hat das Board geändert.": "An agent has changed the board.",
  "Der Agent dieses Browsers kann das Board lesen und Karten bearbeiten. Verträge, Limiten und die Struktur bleiben bei dir.": "The agent of this browser can read the board and work on cards. Contracts, limits and the structure stay with you.",
  "KI-Agenten": "AI agents",
  "Ein Agent kann das Board lesen und Karten bearbeiten: der Agent des Browsers direkt in dieser Seite (WebMCP, wo der Browser es kennt; die Statusleiste zeigt dann «Agent»), ein Agent auf deinem Rechner über das Programm <code>agent/followup-mcp.cjs</code> auf der Board-Datei. Beschreibung: <code>docs/AGENTS.md</code>.": "An agent can read the board and work on cards: the agent of the browser right in this page (WebMCP, where the browser knows it; the status bar then shows “Agent”), an agent on your computer through the program <code>agent/followup-mcp.cjs</code> on the board file. Description: <code>docs/AGENTS.md</code>.",
  "Für Agenten gelten die Regeln des Boards hart: Ein Vertrag muss erfüllt sein, Punkte zum Bestätigen bestätigt nur ein Mensch, und Verträge, Limiten und die Struktur kann ein Agent nicht ändern. Im Verlauf stehen seine Änderungen mit «(Agent)».": "For agents the rules of the board are strict: a contract must be met, items to confirm are confirmed only by a person, and an agent cannot change contracts, limits or the structure. In the history its changes are marked “(Agent)”.",
  'Agent: {n} Werkzeug': { one: 'Agent: {n} tool', other: 'Agent: {n} tools' },
  // v0.6.0: Prioritäten, Blockiert, Regeln und Limiten der Bahnen, Farben, Darstellung, Erweiterungen
  "Vertrag von «{spalte}»: Der Karte müssen mindestens {n} Personen zugeteilt sein.": "Contract of “{spalte}”: at least {n} people must be assigned to the card.",
  "Vertrag von «{spalte}»: Die Karte braucht einen Termin.": "Contract of “{spalte}”: the card needs a due date.",
  "Vertrag von «{spalte}»: Der Termin der Karte darf nicht in der Vergangenheit liegen.": "Contract of “{spalte}”: the due date of the card must not be in the past.",
  "Vertrag von «{spalte}»: Der Termin der Karte muss mindestens {n} Tage voraus liegen.": "Contract of “{spalte}”: the due date of the card must be at least {n} days ahead.",
  "Vertrag von «{spalte}»: Die Priorität der Karte ist zu tief.": "Contract of “{spalte}”: the priority of the card is too low.",
  "Vertrag von «{spalte}»: Die Karte darf keine Spalte überspringen.": "Contract of “{spalte}”: the card must not skip a column.",
  "Vertrag von «{spalte}»: Die Karte darf nicht zurück nach links.": "Contract of “{spalte}”: the card must not move back to the left.",
  "Die Bahn «{bahn}» ist voll (höchstens {limite} Karten gleichzeitig in Arbeit).": "The swimlane “{bahn}” is full (at most {limite} cards in progress at the same time).",
  "{person} hat schon {limite} Karten in Arbeit (Limite je Person).": "{person} already has {limite} cards in progress (limit per person).",
  "Unbekannte Priorität.": "Unknown priority.",
  "Unbekannte Farbe.": "Unknown colour.",
  "Hier steht eine ganze Zahl ab 1, oder das Feld bleibt leer.": "A whole number from 1 goes here, or the field stays empty.",
  "Kritisch": "Critical",
  "Hoch": "High",
  "Normal": "Normal",
  "Niedrig": "Low",
  "Priorität: {prioritaet}": "Priority: {prioritaet}",
  "Blockiert: {grund}": "Blocked: {grund}",
  "Blockiert": "Blocked",
  "Priorität": "Priority",
  "Ja": "Yes",
  "Fehler: {grund}": "Error: {grund}",
  "Ausgeschaltet; ganz weg ist sie nach dem Neuladen der Seite.": "Switched off; it is gone completely after reloading the page.",
  "{datei} (fest eingebaut)": "{datei} (built in)",
  "Im Ordner «plugins» liegt keine Erweiterung.": "There is no extension in the folder “plugins”.",
  "Dateiname im Ordner «plugins»": "File name in the folder “plugins”",
  "Bitte den Namen einer .js-Datei im Ordner «plugins» eingeben.": "Please enter the name of a .js file in the folder “plugins”.",
  "Eine Erweiterung ist eine Skriptdatei im Ordner «plugins» neben der App. Sie läuft mit allen Rechten der Seite und kann das Board lesen: Schalte nur ein, was du kennst. Die Wahl gilt für diesen Browser.": "An extension is a script file in the folder “plugins” next to the app. It runs with all rights of the page and can read the board: switch on only what you know. The choice applies to this browser.",
  "Weitere Datei laden": "Load another file",
  "Laden": "Load",
  "Erweiterungen": "Extensions",
  "Darstellung": "Appearance",
  "Wie das System": "Like the system",
  "Hell": "Light",
  "Dunkel": "Dark",
  "Theme": "Theme",
  "Dieses Theme ist dunkel; «Hell / Dunkel» gilt wieder, wenn kein Theme gewählt ist.": "This theme is dark; “Light / Dark” applies again when no theme is chosen.",
  "Dieses Theme ist hell; «Hell / Dunkel» gilt wieder, wenn kein Theme gewählt ist.": "This theme is light; “Light / Dark” applies again when no theme is chosen.",
  "Ein Theme setzt die Farben und den Hintergrund des Boards. Die Farben der Karten, Spalten und Bahnen bleiben.": "A theme sets the colours and the background of the board. The colours of cards, columns and swimlanes stay.",
  "Themes kommen aus der Erweiterung «Themes»: «Ansicht ▾ › Erweiterungen…».": "Themes come from the extension “Themes”: “View ▾ › Extensions…”.",
  "Kein Theme": "No theme",
  "Gilt für diesen Browser. Die Hauptfarbe und die Farben der Karten gehören zum Board und stehen in den Board-Einstellungen.": "Applies to this browser. The main colour and the colours of the cards belong to the board and are in the board settings.",
  "Hell / Dunkel": "Light / Dark",
  "{n} von höchstens {limite} Karten dieser Bahn in Arbeit": "{n} of at most {limite} cards of this swimlane in progress",
  "Karten dieser Bahn zählen nicht gegen die Limiten der Spalten": "Cards of this swimlane do not count against the limits of the columns",
  "ohne Spaltenlimite": "no column limit",
  "Regeln der Bahn: {punkte}": "Rules of the swimlane: {punkte}",
  "Regeln der Bahn «{bahn}» bearbeiten": "Edit the rules of the swimlane “{bahn}”",
  "Nach Priorität ordnen": "Sort by priority",
  "{name}: {n} Karten in Arbeit, über der Limite je Person": "{name}: {n} cards in progress, over the limit per person",
  "(dazu {n} Karte, die nicht gegen die Limite zählt)": {"one": "(plus {n} card that does not count against the limit)", "other": "(plus {n} cards that do not count against the limit)"},
  "Seit {n} Tag in dieser Spalte": {"one": "In this column for {n} day", "other": "In this column for {n} days"},
  "{n} Tag": {"one": "{n} day", "other": "{n} days"},
  "Farbe": "Colour",
  "Keine Farbe": "No colour",
  "Die Karte hat einen Termin": "The card has a due date",
  "Der Termin liegt nicht in der Vergangenheit": "The due date is not in the past",
  "Die Priorität ist mindestens «{prioritaet}»": "The priority is at least “{prioritaet}”",
  "Die Karte überspringt keine Spalte": "The card does not skip a column",
  "Die Karte geht nicht zurück nach links": "The card does not move back to the left",
  "Mindestens so viele Personen sind zugeteilt:": "At least this many people are assigned:",
  "Der Termin liegt mindestens so viele Tage voraus:": "The due date is at least this many days ahead:",
  "Die Priorität ist mindestens:": "The priority is at least:",
  "(ab «{spalte}»)": "(from “{spalte}”)",
  "Gilt ab Spalte": "Applies from column",
  "überall": "everywhere",
  "ab «{spalte}»": "from “{spalte}”",
  "Zum Beispiel: Mit der Kundin abgesprochen": "For example: agreed with the customer",
  "Bahn «{bahn}»": "Swimlane “{bahn}”",
  "Limiten": "Limits",
  "WIP-Limite der Bahn": "WIP limit of the swimlane",
  "Höchstens so viele Karten dieser Bahn gleichzeitig in Arbeit (ohne die erste Spalte und Erledigt-Spalten). Leer: keine.": "At most this many cards of this swimlane in progress at the same time (not counting the first column and done columns). Empty: none.",
  "Termin gilt als «bald»": "Due date counts as “soon”",
  "So viele Tage vor dem Termin wird die Karte markiert. Leer: sieben.": "The card is marked this many days before the due date. Empty: seven.",
  "Zählt nicht gegen die Limiten der Spalten": "Does not count against the limits of the columns",
  "Karten dieser Bahn dürfen in eine volle Spalte (Expedite).": "Cards of this swimlane may enter a full column (expedite).",
  "Der Vertrag der Bahn gilt zusätzlich zum Vertrag der Spalte, für die Karten dieser Bahn.": "The contract of the swimlane applies in addition to the contract of the column, for the cards of this swimlane.",
  "Ein Punkt pro Zeile.": "One item per line.",
  "Grund, zum Beispiel: wartet auf Antwort": "Reason, for example: waiting for an answer",
  "Grund": "Reason",
  "Dieses Board färbt Karten automatisch (Board-Einstellungen); die Farbe hier gilt, wenn «von Hand» gewählt ist.": "This board colours cards automatically (board settings); the colour here applies when “by hand” is chosen.",
  "Diese Karte ist blockiert": "This card is blocked",
  "Priorität geändert von «{von}» auf «{nach}»": "Priority changed from “{von}” to “{nach}”",
  "blockiert: {grund}": "blocked: {grund}",
  "blockiert": "blocked",
  "nicht mehr blockiert": "no longer blocked",
  "«{spalte}» nach Priorität geordnet": "“{spalte}” sorted by priority",
  "WIP-Limite der Bahn «{bahn}» geändert von {von} auf {nach}": "WIP limit of the swimlane “{bahn}” changed from {von} to {nach}",
  "Regeln der Bahn «{bahn}» geändert": "Rules of the swimlane “{bahn}” changed",
  "Regeln der Bahn «{bahn}» entfernt": "Rules of the swimlane “{bahn}” removed",
  "Bahnen teilen das Board in Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. Karten ohne Bahn stehen zuunterst. Eine Bahn kann eigene Limiten und Regeln haben (Expedite, Fixed Date).": "Swimlanes divide the board into rows across all columns, for example by project, customer or urgency. Cards without a swimlane are at the bottom. A swimlane can have its own limits and rules (expedite, fixed date).",
  "Farbe, Limiten, Regeln…": "Colour, limits, rules…",
  "Hauptfarbe des Boards": "Main colour of the board",
  "von Hand (je Karte)": "by hand (per card)",
  "nach Bahn": "by swimlane",
  "nach Priorität": "by priority",
  "nach Person": "by person",
  "Karten einfärben": "Colour the cards",
  "Die Farbe einer Karte: von Hand gewählt oder aus Bahn, Priorität oder Person abgeleitet.": "The colour of a card: chosen by hand or derived from swimlane, priority or person.",
  "Limite je Person": "Limit per person",
  "Höchstens so viele Karten je Person gleichzeitig in Arbeit. Leer: keine.": "At most this many cards per person in progress at the same time. Empty: none.",
  "Karte liegt lange": "Card stays long",
  "Ab so vielen Tagen in derselben Spalte wird eine Karte in Arbeit markiert. Leer: aus.": "A card in progress is marked after this many days in the same column. Empty: off.",
  "Mindestens {n} Person ist zugeteilt": {"one": "At least {n} person is assigned", "other": "At least {n} people are assigned"},
  "Der Termin liegt mindestens {n} Tag voraus": {"one": "The due date is at least {n} day ahead", "other": "The due date is at least {n} days ahead"},
  "Orange": "Orange",
  "Bernstein": "Amber",
  "Gelb": "Yellow",
  "Limette": "Lime",
  "Grün": "Green",
  "Smaragd": "Emerald",
  "Türkis": "Teal",
  "Cyan": "Cyan",
  "Himmelblau": "Sky blue",
  "Blau": "Blue",
  "Indigo": "Indigo",
  "Violett": "Violet",
  "Purpur": "Purple",
  "Pink": "Pink",
  "Grau": "Grey",
  "Darstellung…": "Appearance…",
  "Erweiterungen…": "Extensions…",
  "Alle Prioritäten": "All priorities",
  "Nur blockierte": "Blocked only",
  "Prioritäten, Blockiert, Alter": "Priorities, blocked, age",
  "Jede Karte hat eine Priorität: Kritisch, Hoch, Normal oder Niedrig. Das Board zeigt sie mit einem Zeichen vor dem Titel (<kbd>▲▲</kbd>, <kbd>▲</kbd>, <kbd>▽</kbd>; Normal bleibt ohne Zeichen) und einem Balken am linken Rand. «Nach Priorität ordnen» im Menü <kbd>⋯</kbd> einer Spalte legt die dringendsten Karten nach oben.": "Every card has a priority: Critical, High, Normal or Low. The board shows it with a mark before the title (<kbd>▲▲</kbd>, <kbd>▲</kbd>, <kbd>▽</kbd>; Normal has no mark) and a bar on the left edge. “Sort by priority” in the menu <kbd>⋯</kbd> of a column puts the most urgent cards on top.",
  "Eine Karte, an der gerade niemand weiterkommt, markierst du im Dialog der Karte als blockiert, mit dem Grund. Liegt eine Karte in Arbeit länger in einer Spalte, als du in den Board-Einstellungen festlegst («Karte liegt lange»), zeigt sie die Zahl der Tage.": "A card nobody can make progress on is marked as blocked in the card dialog, with the reason. If a card in progress stays in a column longer than you set in the board settings (“Card stays long”), it shows the number of days.",
  "Regeln und Limiten der Bahnen": "Rules and limits of swimlanes",
  "Eine Bahn kann eigene Regeln tragen, die zusätzlich zum Vertrag der Spalte gelten: «Board ▾ › Bahnen…», dann «Farbe, Limiten, Regeln…». Jede Regel gilt ab der Spalte, die du wählst. Beispiele: In der Bahn «Expedite» braucht eine Karte mindestens zwei Personen, um nach «Bereit» zu kommen; in der Bahn «Fixer Termin» braucht sie einen Termin. Weitere Regeln: der Termin liegt nicht in der Vergangenheit oder mindestens einige Tage voraus, eine Mindestpriorität, keine Spalte überspringen, nicht zurück nach links. Das Zeichen <kbd>§</kbd> im Titel der Bahn zeigt die Regeln.": "A swimlane can carry its own rules, which apply in addition to the contract of the column: “Board ▾ › Swimlanes…”, then “Colour, limits, rules…”. Each rule applies from the column you choose. Examples: in the swimlane “Expedite” a card needs at least two people to get to “Ready”; in the swimlane “Fixed date” it needs a due date. More rules: the due date is not in the past or at least some days ahead, a minimum priority, no skipping of columns, no moving back to the left. The mark <kbd>§</kbd> in the title of the swimlane shows the rules.",
  "Eine Bahn kann eine eigene Limite haben (höchstens so viele Karten gleichzeitig in Arbeit), von den Limiten der Spalten ausgenommen sein (Expedite fährt an der Schlange vorbei) und früher vor einem Termin warnen. In den Board-Einstellungen steht dazu die Limite je Person. «In Arbeit» sind alle Spalten ausser der ersten und den Erledigt-Spalten.": "A swimlane can have its own limit (at most this many cards in progress at the same time), be exempt from the limits of the columns (expedite passes the queue) and warn earlier before a due date. The board settings add the limit per person. “In progress” means every column except the first and the done columns.",
  "Farben und Themes": "Colours and themes",
  "Das Board hat eine Hauptfarbe; Spalten und Bahnen können eine eigene Farbe tragen, Karten eine von sechzehn. In den Board-Einstellungen wählst du, ob Karten von Hand, nach Bahn, nach Priorität oder nach Person eingefärbt werden. Die Schrift behält ihre Farbe, so bleibt jede Karte lesbar.": "The board has a main colour; columns and swimlanes can carry their own colour, cards one of sixteen. In the board settings you choose whether cards are coloured by hand, by swimlane, by priority or by person. The text keeps its colour, so every card stays readable.",
  "«Ansicht ▾ › Darstellung…» schaltet zwischen Hell, Dunkel und der Einstellung des Systems und bietet Themes: Farbwelten mit einem Hintergrund für das Board. Die Themes kommen aus einer Erweiterung, die sich unter «Ansicht ▾ › Erweiterungen…» ausschalten lässt. Darstellung und Erweiterungen gelten für diesen Browser, die Farben des Boards stehen in seiner Datei.": "“View ▾ › Appearance…” switches between light, dark and the setting of the system and offers themes: colour worlds with a background for the board. The themes come from an extension that can be switched off under “View ▾ › Extensions…”. Appearance and extensions apply to this browser; the colours of the board are in its file.",
  "Bahnen verwenden": "Use swimlanes",
  "Ausgeschaltet zeigt das Board eine einzige Zeile. Zuteilung, Regeln und Limiten der Bahnen bleiben gespeichert, gelten aber nicht, bis du die Bahnen wieder einschaltest.": "Switched off, the board shows a single row. Assignment, rules and limits of the swimlanes stay stored but do not apply until you switch the swimlanes on again.",
  "Bahnen ausgeschaltet": "Swimlanes switched off",
  "Bahnen eingeschaltet": "Swimlanes switched on",
  "«Bahnen verwenden» im Dialog «Bahnen» schaltet alle Bahnen aus und wieder ein. Ausgeschaltet zeigt das Board eine einzige Zeile; Zuteilung, Regeln und Limiten bleiben gespeichert, gelten aber nicht.": "“Use swimlanes” in the dialog “Swimlanes” switches all swimlanes off and on again. Switched off, the board shows a single row; assignment, rules and limits stay stored but do not apply.",

  // v0.7.0: Tags
  "Tag nicht gefunden.": "Tag not found.",
  "Den Tag «{tag}» gibt es schon.": "The tag “{tag}” already exists.",
  "Tags: {namen}": "Tags: {namen}",
  "Tags": "Tags",
  "Tag": "Tag",
  "Tags…": "Tags…",
  "Neuer Tag…": "New tag…",
  "Neuer Tag": "New tag",
  "Anlegen": "Create",
  "Tag dazu: {namen}": "tag added: {namen}",
  "Tag weg: {namen}": "tag removed: {namen}",
  "Tag «{tag}» angelegt": "Tag “{tag}” created",
  "Tag «{von}» umbenannt in «{nach}»": "Tag “{von}” renamed to “{nach}”",
  "Tag «{tag}» gelöscht": "Tag “{tag}” deleted",
  "nach Tag": "by tag",
  "Tags sind Stichworte für Karten, zum Beispiel «Bug», «Kunde» oder «Idee». Eine Karte kann mehrere tragen; die Leiste über dem Board filtert danach.": "Tags are keywords for cards, for example “Bug”, “Customer” or “Idea”. A card can carry several; the bar above the board filters by them.",
  "Tag anlegen": "Create tag",
  "Name des Tags": "Name of the tag",
  "Noch keine Tags.": "No tags yet.",
  "Farbe…": "Colour…",
  "Tag «{tag}»": "Tag “{tag}”",
  "Den Tag «{name}» löschen? {n} Karte verliert ihn.": {"one": "Delete the tag “{name}”? {n} card loses it.", "other": "Delete the tag “{name}”? {n} cards lose it."},
  "Tag löschen": "Delete tag",
  "Alle Tags": "All tags",
  "Ohne Tag": "Without tag",
  "Tags sind Stichworte für Karten, zum Beispiel «Bug», «Kunde» oder «Idee». «Board ▾ › Tags…» legt sie an, benennt, ordnet und färbt sie; im Dialog einer Karte kreuzt du sie an oder legst gleich einen neuen an. Die Karte zeigt ihre Tags über dem Text, die Leiste über dem Board filtert danach, und die Suche findet sie. In den Board-Einstellungen lassen sich Karten auch nach ihrem ersten farbigen Tag einfärben.": "Tags are keywords for cards, for example “Bug”, “Customer” or “Idea”. “Board ▾ › Tags…” creates, names, orders and colours them; in the dialog of a card you tick them or create a new one right there. The card shows its tags above the text, the bar above the board filters by them, and the search finds them. In the board settings cards can also be coloured by their first coloured tag.",

  // v0.8.0: Erweiterungen mit Abhängigkeit und Einstellungen
  "Braucht: {namen}. Wird mit eingeschaltet; ohne sie geht auch diese aus.": "Needs: {namen}. It is switched on along with this one; without it this one goes off too.",
  "Einstellungen…": "Settings…",

  // v0.9.0: mehrere Boards, Menüleiste
  "Boards verwalten…": "Manage boards…",
  "Boards verwalten": "Manage boards",
  "Board wechseln": "Switch board",
  "Datei": "File",
  "Ansicht": "View",
  "Menü": "Menu",
  "Das Board «{board}» aus diesem Browser entfernen? Seine Datei «{datei}» bleibt, wo sie ist; mit «Board-Datei öffnen…» kommt es zurück.": "Remove the board “{board}” from this browser? Its file “{datei}” stays where it is; “Open board file…” brings it back.",
  "Das Board «{board}» entfernen? Es liegt nur in diesem Browser und in keiner Datei: Es ist danach weg, mit seinen Sicherungen. Lade vorher eine Kopie herunter, wenn du es behalten willst.": "Remove the board “{board}”? It is only in this browser and in no file: it is gone afterwards, with its backups. Download a copy first if you want to keep it.",
  "Entfernen": "Remove",
  "Board entfernen": "Remove board",
  "offen · Datei: {datei}": "open · file: {datei}",
  "offen · nur in diesem Browser": "open · only in this browser",
  "Kopie herunterladen": "Download a copy",
  "Das letzte Board bleibt.": "The last board stays.",
  "Die Boards dieses Browsers. Jedes hat seine eigene Kopie im Browser, seine eigene Datei und seine eigenen Sicherungen. Umbenannt wird ein Board in seinen Einstellungen.": "The boards of this browser. Each has its own copy in the browser, its own file and its own backups. A board is renamed in its settings.",
  "Das Board «{board}» liess sich nicht öffnen: {grund}": "The board “{board}” could not be opened: {grund}",
  "Mehrere Boards": "Several boards",
  "FollowUp führt mehrere Boards nebeneinander. Ein Klick auf den Namen des Boards oben zeigt alle und wechselt dorthin; «Neues Board…» und «Board-Datei öffnen…» legen ein weiteres dazu, ohne das offene zu ersetzen. Jedes Board hat seine eigene Datei, seine eigene Kopie im Browser und seine eigenen Sicherungen. «Boards verwalten…» ordnet die Liste, lädt eine Kopie herunter und entfernt ein Board aus diesem Browser; seine Datei bleibt dabei, wo sie ist.": "FollowUp keeps several boards side by side. A click on the name of the board at the top shows them all and switches there; “New board…” and “Open board file…” add another one without replacing the open one. Each board has its own file, its own copy in the browser and its own backups. “Manage boards…” orders the list, downloads a copy and removes a board from this browser; its file stays where it is.",
  "Welches Board ein Tab zeigt, steht in seiner Adresse (<code>#b=…</code>): So lässt sich ein Board als Lesezeichen ablegen, und zwei Boards stehen in zwei Tabs nebeneinander. Die Menüs: «Board ▾» für das offene Board (Einstellungen, Personen, Tags, Bahnen, Struktur, Verlauf), «Datei ▾» für Dateien, Sicherungen, Drucken und Export, «Ansicht ▾» für Darstellung, Erweiterungen und Sprache.": "Which board a tab shows is in its address (<code>#b=…</code>): so a board can be kept as a bookmark, and two boards stand side by side in two tabs. The menus: “Board ▾” for the open board (settings, people, tags, swimlanes, structure, history), “File ▾” for files, backups, printing and export, “View ▾” for appearance, extensions and language.",
  "Datei ▾": "File ▾",
  "Ansicht ▾": "View ▾",
  "Hilfe (F1)": "Help (F1)",
  "Das neue Board kommt zu den bestehenden dazu; das offene bleibt und ist über den Namen oben wieder zu erreichen. Es liegt zuerst nur in diesem Browser.": "The new board is added to the existing ones; the open one stays and can be reached again through the name at the top. At first it is only in this browser.",

  // v0.9.1: Verbindungsstabilität, Alt+Zahl
  "Noch nicht in der Datei «{datei}» – wird weiter versucht. Deine Änderungen liegen in der Kopie im Browser. {grund}": "Not yet in the file “{datei}” – still trying. Your changes are in the copy in the browser. {grund}",
  "Fast alle Karten wären weg: gespeichert sind {alt}, jetzt wären es {neu}. Gespeichert wird erst nach deiner Entscheidung.": "Almost all cards would be gone: {alt} are saved, now there would be {neu}. Saving waits for your decision.",
  "Die Datei «{datei}» antwortet nicht (Netzlaufwerk nicht erreichbar?). Du arbeitest in der Kopie im Browser; sie wird mit der Datei abgeglichen, sobald diese wieder antwortet.": "The file “{datei}” does not respond (network drive not reachable?). You are working in the copy in the browser; it is synchronised with the file as soon as the file responds again.",
  "Die Datei «{datei}» liess sich nicht lesen: {grund}. Du arbeitest in der Kopie im Browser; es wird weiter versucht.": "The file “{datei}” could not be read: {grund}. You are working in the copy in the browser; it keeps trying.",
  "Die Datei «{datei}» ist wieder verbunden.": "The file “{datei}” is connected again.",
  "Die Datei «{datei}» antwortet nicht (Netzlaufwerk nicht erreichbar?). Du kannst weiterarbeiten: Änderungen liegen in der Kopie im Browser und kommen in die Datei, sobald sie wieder antwortet.": "The file “{datei}” does not respond (network drive not reachable?). You can keep working: changes are in the copy in the browser and reach the file as soon as it responds again.",
  "Die Datei antwortet nicht (Netzlaufwerk nicht erreichbar?).": "The file does not respond (network drive not reachable?).",
  "Im Browser gespeichert, noch nicht in der Datei – wird weiter versucht": "Saved in the browser, not yet in the file – still trying",
  "Noch nicht gespeichert – wird weiter versucht": "Not saved yet – still trying",
  "gespeicherter Stand beim Öffnen": "saved state when opened",
  "gespeicherter Stand, alle 30 Minuten": "saved state, every 30 minutes",
  "Zum Board an dieser Stelle der Auswahl wechseln; <kbd>Alt</kbd> + <kbd>0</kbd> öffnet die Auswahl": "Switch to the board at this position of the list; <kbd>Alt</kbd> + <kbd>0</kbd> opens the list",
  "Jetzt erneut versuchen": "Try again now",
  "Gespeicherten Stand laden": "Load the saved state",
  "Trotzdem speichern": "Save anyway",
  "Nicht gespeichert: bitte entscheiden (Leiste oben)": "Not saved: please decide (bar at the top)",
  "Noch nicht gespeichert – wird weiter versucht. {grund}": "Not saved yet – still trying. {grund}",

  // v0.10.0: Kommentare, Arbeit, Schätzung, Teilen, Ideensammlung, Erinnerungen
  "Die Karte «{karte}» liegt noch in der Ideensammlung. Kommentare gibt es, sobald sie daraus gezogen ist.": "The card “{karte}” is still in the backlog. Comments are possible once it has been moved out of it.",
  "Bitte einen Kommentar schreiben oder eine Zeit erfassen.": "Please write a comment or log some time.",
  "Kommentar nicht gefunden.": "Comment not found.",
  "Dieses Board protokolliert keine Arbeit. Einschalten unter «Board ▾ › Einstellungen…».": "This board does not log work. Switch it on under “Board ▾ › Settings…”.",
  "Dieses Board hat keine Zeitschätzungen. Einschalten unter «Board ▾ › Einstellungen…».": "This board has no time estimates. Switch them on under “Board ▾ › Settings…”.",
  "«{angabe}» ist keine Zeitangabe. Beispiele: 30m, 1h 30m, 2d, 1w 2d (ein Tag hat 8 Stunden, eine Woche 5 Tage).": "“{angabe}” is not a duration. Examples: 30m, 1h 30m, 2d, 1w 2d (a day has 8 hours, a week 5 days).",
  "Diese Zeile lässt sich nicht lesen: «{zeile}». Beispiele: /protocol 1h 30m Testlauf, /estimate 1d 4h.": "This line cannot be read: “{zeile}”. Examples: /protocol 1h 30m Test run, /estimate 1d 4h.",
  "Arbeit lässt sich nicht für ein Datum in der Zukunft erfassen ({datum}).": "Work cannot be logged for a date in the future ({datum}).",
  "So viel lässt sich nicht abziehen: erfasst sind {erfasst}.": "That much cannot be subtracted: {erfasst} is logged.",
  "Eine Karte lässt sich in 2 bis {max} Karten teilen.": "A card can be split into 2 to {max} cards.",
  "Die Spalte «{spalte}» ist eine Erledigt-Spalte und kann nicht die Ideensammlung sein.": "The column “{spalte}” is a done column and cannot be the backlog.",
  "Erfasst {erfasst} von {schaetzung}": "Logged {erfasst} of {schaetzung}",
  "Erfasst {erfasst}": "Logged {erfasst}",
  "Begonnen": "Started",
  "Abgeschlossen": "Finished",
  "Schätzung (Minuten)": "Estimate (minutes)",
  "Erfasst (Minuten)": "Logged (minutes)",
  "Mitteilungen erlauben": "Allow notifications",
  "Mitteilungen des Systems sind erlaubt.": "System notifications are allowed.",
  "Der Browser hat Mitteilungen für diese Seite gesperrt; die Erinnerung erscheint als Leiste in der Seite. Erlauben lässt es sich in den Einstellungen der Website im Browser.": "The browser has blocked notifications for this page; the reminder appears as a bar in the page. It can be allowed in the browser's site settings.",
  "Dieser Browser kennt keine Mitteilungen; die Erinnerung erscheint als Leiste in der Seite, solange FollowUp offen ist.": "This browser has no notifications; the reminder appears as a bar in the page while FollowUp is open.",
  "Erlaubst du Mitteilungen, meldet sich FollowUp auch, wenn die Seite im Hintergrund ist. Sonst erscheint eine Leiste in der Seite.": "If you allow notifications, FollowUp reports even while the page is in the background. Otherwise a bar appears in the page.",
  "Erinnerungen": "Reminders",
  "Erinnerungen…": "Reminders…",
  "An Karten erinnern, deren Termin naht – für dich, in diesem Browser, aus allen Boards hier. Jede Karte meldet sich höchstens einmal am Tag; erledigte nicht.": "Remind of cards whose due date is near – for you, in this browser, from all boards here. Each card reports at most once a day; done cards do not.",
  "An fällige Karten erinnern": "Remind me of due cards",
  "Wie viele Tage im Voraus": "How many days ahead",
  "0: am Tag selbst. Überfällige Karten melden sich in jedem Fall.": "0: on the day itself. Overdue cards always report.",
  "Welche Karten": "Which cards",
  "Meine Karten": "My cards",
  "Karten, denen «{name}» zugeteilt ist («Dein Name» in den Einstellungen des Boards).": "Cards assigned to “{name}” (“Your name” in the board settings).",
  "– niemand gewählt –": "– nobody selected –",
  "Das bin ich": "That’s me",
  "Wer du in diesem Board bist. Erinnerungen kommen dann nur für deine Karten und Karten ohne Person. Gilt für diesen Browser.": "Who you are on this board. Reminders then come only for your cards and cards without a person. Applies to this browser.",
  "Hast du in einem Board unter «Das bin ich» eine Person gewählt, kommen aus diesem Board nur ihre Karten und Karten ohne Person.": "If you picked a person under “That’s me” in a board, only their cards and cards without a person come from that board.",
  "Dafür braucht es «Dein Name» in den Einstellungen des Boards, und die Karte muss einer Person mit diesem Namen zugeteilt sein.": "This needs “Your name” in the board settings, and the card must be assigned to a person with this name.",
  "Alle Karten": "All cards",
  "Jede fällige Karte jedes Boards in diesem Browser.": "Every due card of every board in this browser.",
  "Bitte eine ganze Zahl von 0 bis 30 Tagen.": "Please a whole number from 0 to 30 days.",
  "Ideensammlung (Backlog): was hier liegt, ist noch nicht begonnen": "Backlog: what is here has not been started yet",
  "{n} Kommentar": {"one": "{n} comment", "other": "{n} comments"},
  "zum Beispiel 1d 4h": "for example 1d 4h",
  "noch in der Ideensammlung": "still in the backlog",
  "Kommentar … (eine Zeile «/protocol 1h 30m Testlauf» erfasst Arbeit)": "Comment … (a line “/protocol 1h 30m Test run” logs work)",
  "Kommentar …": "Comment …",
  "zum Beispiel 1h 30m": "for example 1h 30m",
  "Zeit": "Time",
  "Datum": "Date",
  "Arbeit protokollieren": "Log work",
  "Arbeit speichern": "Save work",
  "Kommentieren": "Comment",
  "Ohne Namen": "No name",
  "Kommentar löschen": "Delete comment",
  "Noch keine Kommentare.": "No comments yet.",
  "Diesen Kommentar löschen? Die mit ihm erfasste Arbeit fällt weg.": "Delete this comment? The work logged with it goes away.",
  "Diesen Kommentar löschen?": "Delete this comment?",
  "Kommentare": "Comments",
  "Ctrl+Enter": "Ctrl+Enter",
  "Kommentare gibt es, sobald die Karte aus der Ideensammlung gezogen ist.": "Comments are possible once the card has been moved out of the backlog.",
  "Schätzung": "Estimate",
  "Aufteilen…": "Split into…",
  "Teilen": "Split",
  "Titel von Teil {n}": "Title of part {n}",
  "Die Schätzung {schaetzung} wird verteilt: {erste} für die erste Karte, {andere} für jede weitere. Erfasste Arbeit und Kommentare bleiben bei der ersten.": "The estimate {schaetzung} is shared: {erste} for the first card, {andere} for each further one. Logged work and comments stay with the first.",
  "Jede Karte bekommt Beschreibung, Termin, Priorität, Personen und Tags. Erfasste Arbeit und Kommentare bleiben bei der ersten.": "Each card gets the description, due date, priority, people and tags. Logged work and comments stay with the first.",
  "Karte teilen": "Split card",
  "Karte aufteilen": "Split card into several",
  "Aus «{karte}» werden mehrere Karten in derselben Spalte.": "“{karte}” becomes several cards in the same column.",
  "Aufteilen": "Split",
  "In wie viele Karten?": "Into how many cards?",
  "Welche Spalte ist die Ideensammlung?": "Which column is the backlog?",
  "Seit dieser Version hält FollowUp fest, wann eine Karte begonnen und wann sie abgeschlossen wurde. Begonnen ist sie, sobald sie aus der Ideensammlung (dem Backlog) kommt. Welche Spalte ist das auf diesem Board? Ändern lässt es sich später in den Einstellungen des Boards.": "Since this version FollowUp records when a card was started and when it was finished. It is started as soon as it leaves the backlog. Which column is that on this board? It can be changed later in the board settings.",
  "Festlegen": "Set",
  "Ideensammlung (Backlog)": "Backlog",
  "angelegt in «{spalte}», geteilt aus «{karte}»": "created in “{spalte}”, split from “{karte}”",
  "kommentiert": "commented",
  "Kommentar gelöscht (mit {zeit} Arbeit)": "comment deleted (with {zeit} of work)",
  "Kommentar gelöscht": "comment deleted",
  "Arbeit abgezogen: {zeit}": "work subtracted: {zeit}",
  "Arbeit erfasst: {zeit}": "work logged: {zeit}",
  "Schätzung geändert von {von} auf {nach}": "estimate changed from {von} to {nach}",
  "Ideensammlung ist jetzt «{spalte}»": "the backlog is now “{spalte}”",
  "Was hier und links davon liegt, ist noch nicht begonnen. Kommt eine Karte heraus, gilt sie als begonnen; in einer Erledigt-Spalte als abgeschlossen.": "What is here and to its left has not been started. A card that leaves it counts as started; in a done column as finished.",
  "Arbeit und Zeit": "Work and time",
  "Kommentare können Arbeit mit Zeit erfassen: die Schaltfläche «Arbeit protokollieren» oder eine Zeile «/protocol 1h 30m Testlauf».": "Comments can log work with time: the button “Log work” or a line “/protocol 1h 30m Test run”.",
  "Zeitschätzungen": "Time estimates",
  "Jede Karte kann eine Schätzung tragen, zum Beispiel 1d 4h (ein Tag hat 8 Stunden, eine Woche 5 Tage).": "Each card can carry an estimate, for example 1d 4h (a day has 8 hours, a week 5 days).",
  "geteilt in {n} Karte": {"one": "split into {n} card", "other": "split into {n} cards"},
  "Überfällig: {karte}": "Overdue: {karte}",
  "Fällig: {karte}": "Due: {karte}",
  "{board} · Termin {datum}": "{board} · due {datum}",
  "Zum Board «{board}»": "To the board “{board}”",
  "Ausblenden": "Hide",
  "{n} Karte ist fällig oder bald fällig: {liste}": {"one": "{n} card is due or due soon: {liste}", "other": "{n} cards are due or due soon: {liste}"},
  "Ideensammlung, Kommentare, Arbeit": "Backlog, comments, work",
  "Eine Spalte des Boards ist die Ideensammlung (der Backlog), meist die erste; in den Einstellungen des Boards lässt sie sich wählen. Kommt eine Karte heraus, hält FollowUp fest, wann sie begonnen wurde; kommt sie in eine Erledigt-Spalte, wann sie abgeschlossen wurde. Beides steht im Dialog der Karte.": "One column of the board is the backlog, usually the first; it can be chosen in the board settings. When a card leaves it, FollowUp records when it was started; when it enters a done column, when it was finished. Both are shown in the card dialog.",
  "Sobald eine Karte begonnen ist, lässt sie sich kommentieren. Protokolliert das Board Arbeit (Einstellungen: «Arbeit protokollieren»), erfasst die Schaltfläche «Arbeit protokollieren» Zeit und Datum mit dem Kommentar; dasselbe tut eine Zeile im Kommentar wie bei GitLab: <code>/protocol 1h 30m Testlauf</code>, mit Datum <code>/protocol 45m 2026-12-01 Review</code>, abziehen mit <code>/protocol -15m</code> (auch <code>/spend</code>). Mit Zeitschätzungen (Einstellungen) setzt <code>/estimate 1d 4h</code> oder das Feld «Schätzung» die Schätzung. Einheiten: <code>w</code> (Woche = 5 Tage), <code>d</code> (Tag = 8 Stunden), <code>h</code>, <code>m</code>. Die Karte zeigt erfasste Zeit und Schätzung.": "As soon as a card is started, it can be commented on. If the board logs work (settings: “Log work”), the button “Log work” records time and date with the comment; a line in the comment does the same, as in GitLab: <code>/protocol 1h 30m Test run</code>, with a date <code>/protocol 45m 2026-12-01 Review</code>, subtract with <code>/protocol -15m</code> (also <code>/spend</code>). With time estimates (settings), <code>/estimate 1d 4h</code> or the field “Estimate” sets the estimate. Units: <code>w</code> (week = 5 days), <code>d</code> (day = 8 hours), <code>h</code>, <code>m</code>. The card shows logged time and estimate.",
  "«Teilen» im Dialog einer Karte macht aus ihr zwei Karten, «Aufteilen…» beliebig viele (bis 20): mit Beschreibung, Termin, Priorität, Personen und Tags; eine Schätzung wird verteilt, erfasste Arbeit und Kommentare bleiben bei der ersten.": "“Split” in the card dialog makes two cards of it, “Split into…” any number (up to 20): with description, due date, priority, people and tags; an estimate is shared, logged work and comments stay with the first.",
  "«Ansicht ▾ › Erinnerungen…» erinnert an Karten, deren Termin naht: wie viele Tage im Voraus, nur deine Karten (zugeteilt an «Dein Name») oder alle, aus allen Boards dieses Browsers. Erlaubst du Mitteilungen, meldet sich FollowUp auch im Hintergrund; sonst erscheint eine Leiste in der Seite. Hast du in den Einstellungen eines Boards unter «Das bin ich» eine Person gewählt, erinnert FollowUp aus diesem Board nur an ihre Karten und an Karten ohne Person. Die Einstellungen gelten für diesen Browser.": "“View ▾ › Reminders…” reminds of cards whose due date is near: how many days ahead, only your cards (assigned to “Your name”) or all, from all boards of this browser. If you allow notifications, FollowUp reports in the background too; otherwise a bar appears in the page. If you picked a person under “That’s me” in a board’s settings, FollowUp reminds you from that board only of their cards and of cards without a person. The settings apply to this browser.",
  // CSV-Import, Tastatur beim Anlegen
  "Höchstens {n} Zeilen auf einmal. Bitte die Datei aufteilen.": "At most {n} rows at once. Please split the file.",
  "Das Board hat noch keine Spalte. Bitte in der Tabelle eine Spalte angeben.": "The board has no column yet. Please give a column in the table.",
  "Die Datei ist leer.": "The file is empty.",
  "Die erste Zeile braucht eine Spalte «{spalte}» mit dem Titel der Karte.": "The first row needs a column “{spalte}” with the title of the card.",
  "Anforderungen sammeln": "Gather requirements",
  "Planung": "Planning",
  "Mit dem Team klären:": "Clarify with the team:",
  "Ziele": "Goals",
  "Termine": "Dates",
  "Angebot prüfen": "Check the offer",
  "Wartet auf Rückmeldung": "Waiting for feedback",
  "Einkauf": "Purchasing",
  "Idee ohne Details": "Idea without details",
  "Import: {neu}, {geaendert}.": "Import: {neu}, {geaendert}.",
  "{n} neue Karte": {"one": "{n} new card", "other": "{n} new cards"},
  "{n} Karte geändert": {"one": "{n} card changed", "other": "{n} cards changed"},
  "{n} Zeile nicht übernommen.": {"one": "{n} row not taken over.", "other": "{n} rows not taken over."},
  "Enter: Karte anlegen · Shift+Enter: anlegen und öffnen · Shift+Tab, Tab: zu den Karten": "Enter: add card · Shift+Enter: add and open · Shift+Tab, Tab: to the cards",
  "Noch keine Datei gewählt.": "No file chosen yet.",
  "Zeile {n}: {grund}": "Row {n}: {grund}",
  "Neue Spalten: {namen}": "New columns: {namen}",
  "Neue Personen: {namen}": "New people: {namen}",
  "Neue Tags: {namen}": "New tags: {namen}",
  "Neue Bahnen: {namen}": "New swimlanes: {namen}",
  "Nicht verwendete Spalten der Datei: {namen}": "Columns of the file not used: {namen}",
  "Karten aus CSV importieren": "Import cards from CSV",
  "Eine Zeile je Karte, mit Überschriften wie im CSV-Export. Zeilen mit einer ID aus diesem Board ändern die Karte (auch die Spalte), alle anderen werden neue Karten. Fehlende Spalten, Personen, Tags und Bahnen werden angelegt. Vor dem Import siehst du, was geschieht.": "One row per card, with headings as in the CSV export. Rows with an ID from this board change that card (also its column), all others become new cards. Missing columns, people, tags and swimlanes are created. Before the import you see what will happen.",
  "Importieren": "Import",
  "Datei wählen…": "Choose file…",
  "Beispiel-CSV herunterladen": "Download sample CSV",
  "FollowUp-Beispiel.csv": "FollowUp-sample.csv",
  "Bitte zuerst eine CSV-Datei wählen.": "Please choose a CSV file first.",
  "In der Datei ist keine Zeile, die sich übernehmen lässt.": "The file has no row that can be taken over.",
  "{n} Karte wird geändert": {"one": "{n} card will change", "other": "{n} cards will change"},
  "{n} Karte bleibt gleich": {"one": "{n} card stays the same", "other": "{n} cards stay the same"},
  "{n} Zeile wird nicht übernommen:": {"one": "{n} row will not be taken over:", "other": "{n} rows will not be taken over:"},
  "Im Feld «Karte hinzufügen»: die Karte anlegen und gleich öffnen, um sie zu beschreiben": "In the field “Add card”: add the card and open it right away to describe it",
  "Aus dem Feld «Karte hinzufügen» zur untersten Karte der Spalte, oder zur obersten der nächsten Spalte": "From the field “Add card” to the bottom card of the column, or to the top card of the next column",
  "«Datei ▾ › CSV importieren…» übernimmt Karten aus einer Tabelle: Überschriften wie im CSV-Export (eine Beispiel-CSV gibt es im Dialog). Eine Zeile mit der ID einer Karte dieses Boards ändert diese Karte, auch ihre Spalte; jede andere Zeile wird eine neue Karte. Fehlende Spalten, Personen, Tags und Bahnen werden angelegt. Die Vorschau zeigt vorher, was geschieht und welche Zeilen nicht gehen (etwa wegen einer Limite oder eines Vertrags).": "“File ▾ › Import CSV…” takes over cards from a table: headings as in the CSV export (a sample CSV is in the dialog). A row with the ID of a card of this board changes that card, also its column; every other row becomes a new card. Missing columns, people, tags and swimlanes are created. The preview shows beforehand what will happen and which rows do not work (for instance because of a limit or a contract).",
  "CSV importieren…": "Import CSV…",
  // Schlüssel der Karten
  "Das Kürzel hat 1 bis 6 Zeichen: Buchstaben A–Z und Ziffern, vorne ein Buchstabe.": "The prefix has 1 to 6 characters: letters A–Z and digits, starting with a letter.",
  "Die Karte «{schluessel}» gibt es in diesem Board nicht.": "There is no card “{schluessel}” on this board.",
  "Schlüssel der Karte": "Key of the card",
  "Schlüssel": "Key",
  "Kopieren geht hier nicht. Der Link: {link}": "Copying does not work here. The link: {link}",
  "Link kopiert.": "Link copied.",
  "Karte {schluessel}": "Card {schluessel}",
  "Kürzel der Karten: «{alt}» → «{neu}»": "Card prefix: “{alt}” → “{neu}”",
  "Aus CSV importiert: {neu} neu, {geaendert} geändert": "Imported from CSV: {neu} new, {geaendert} changed",
  "Kürzel der Karten": "Card prefix",
  "Vor der Nummer jeder Karte, etwa «{schluessel}». Links finden die Karte auch nach einer Änderung.": "Before the number of every card, for instance “{schluessel}”. Links still find the card after a change.",
  "Meldungen": "Messages",
  "«{karte}» nicht verschoben": "“{karte}” not moved",
  "Karte nicht verschoben": "Card not moved",
  "Ausstieg": "Exit",
  "Wer hierher verschiebt, muss nur den Vertrag dieser Spalte erfüllen, nicht die der übersprungenen Spalten (z. B. «Abgebrochen»).": "Moving a card here asks only for the contract of this column, not those of the columns it skips (for example “Cancelled”).",
  "«{spalte}» ist ein Ausstieg": "“{spalte}” is an exit",
  "«{spalte}» ist kein Ausstieg mehr": "“{spalte}” is no longer an exit",
  "Verträge bis «{spalte}»": "Contracts up to “{spalte}”",
  "Ausstieg: hier gilt nur der Vertrag dieser Spalte": "Exit: only the contract of this column applies",
  "Bewegung": "Motion",
  "Manche Themes bewegen Teile ihres Hintergrunds, langsam und leise. Ohne Haken steht alles still; ist im System «Bewegung reduzieren» gesetzt, ist er zuerst aus.": "Some themes move parts of their background, slowly and quietly. Unticked, everything stands still; if the system asks for reduced motion, it starts unticked.",
  "Bewegung anpassen…": "Adjust motion…",
  "Bewegung von «{name}»": "Motion of «{name}»",
  "Gilt für dieses Theme in diesem Browser. Was du verschiebst, siehst du gleich auf dem Board.": "Applies to this theme in this browser. Whatever you change shows right away on the board.",
  "Standard": "Default",
  "Lade die Seite neu, um weiterzuarbeiten": "Reload the page to continue",
  "Ein schwerer Ausnahmefehler 0E ist bei 0028:C0FFEE42 in FOLLOWUP.EXE aufgetreten. Das Board wurde sofort angehalten, um weiteren Schaden zu verhindern.": "A fatal exception 0E has occurred at 0028:C0FFEE42 in FOLLOWUP.EXE. The board has been halted at once to prevent further damage.",
  "Der Zustand aller Spalten und Karten konnte nicht mehr überprüft werden. Wiederholt sich diese Meldung, wende dich an deinen Systemverwalter.": "The state of all columns and cards could no longer be verified. If this message appears again, contact your system administrator.",
  "Stapel:": "Stack:",
  "Physisches Speicherabbild wird geschrieben: {n} %": "Writing physical memory dump: {n} %",
  "*  Nur Neuladen der Seite entfernt diese Meldung (F5 oder Strg+R, auf dem Mac Cmd+R). Jede andere Taste bleibt wirkungslos.": "*  Only reloading the page removes this message (F5 or Ctrl+R, Cmd+R on a Mac). Any other key has no effect.",
  "*  Dein Board bleibt erhalten: Was gespeichert ist, ist auch nach dem Neuladen da.": "*  Your board is safe: whatever is saved is still there after the reload.",
});

/* ---- nonotes-editor/src/labels.js ---- */
/* NoNotes-editor – Texte (Labels) des Pakets.
   Der deutsche Text im Quelltext ist der Schlüssel (wie bei NoNotesI18n). Das Paket bringt seine Texte selbst mit (lang/editor.de.js ist
   der Katalog aller Schlüssel, lang/editor.en.js die englische Fassung) und braucht kein NoNotesI18n. Jeder Gastgeber kann jeden Text
   ersetzen, Text für Text, und seinen eigenen Übersetzer einhängen. Ist NoNotesI18n auf der Seite (oder im vm-Kontext) und nennt der
   Gastgeber keinen Übersetzer, gilt NoNotesI18n (t, tn, Sprache, Gebietsschema): so laufen NoNotes, der Server von NoNotes-SaaS und das
   MCP-Programm ohne Zusatz wie mit v3.3.0. t: false schaltet das ab.

   Laden: diese Datei vor allen anderen des Pakets, danach die Sprachdateien (lang/editor.de.js, lang/editor.en.js), danach die Module.

   Im Code:   t('Fett')                                   einfacher Text
              t('Spalte {n}', { n: 3 })                   mit Platzhaltern
              tn('{n} Bild', '{n} Bilder', n)             Einzahl und Mehrzahl
              N_('Fett')                                  nur markieren (Tabellen, Konstanten), übersetzt wird später mit t()

   Gastgeber:
     NoNotesEditorLabels.configure({
       language: 'en' | () => 'en',       Sprache für den Katalog des Pakets (ohne Angabe: Sprache des Übersetzers, sonst <html lang>, sonst de)
       locale: 'en-GB' | () => 'en-GB',   Gebietsschema für Datum und Monat (ohne Angabe: aus dem Übersetzer, dem Katalog oder de-CH)
       t(key, params), tn(one, other, n, params),   Übersetzer des Gastgebers (Vorgabe: NoNotesI18n, falls vorhanden; false: keiner;
                                                    null: zurück zur Vorgabe)
       messages: { en: { 'Übernehmen': 'Apply' }, de: { 'Notiz': 'Eintrag' } },   einzelne Texte ersetzen (Mehrzahl: { one, other })
     })
   Reihenfolge für einen Schlüssel (der erste Treffer gewinnt):
     1. messages des Gastgebers für die aktuelle Sprache (configure, mehrfach aufrufbar; spätere Angaben ersetzen frühere)
     2. der Übersetzer des Gastgebers, wenn er etwas anderes liefert als den deutschen Text (er kennt den Schlüssel)
     3. der Katalog des Pakets für die aktuelle Sprache (lang/editor.en.js …)
     4. der deutsche Text selbst
   So gewinnt immer, was der Gastgeber ausdrücklich angibt; ein Text, den sein Übersetzer nicht kennt, kommt aus dem Paket.

   Weitere Sprachen: NoNotesEditorLabels.register('fr', { … }, { locale: 'fr-CH' }) (oder über den Übersetzer des Gastgebers).
   Keine DOM-Abhängigkeit: läuft auch in Node (vm), dort ohne <html lang> auf Deutsch. */
(function (global) {
  'use strict';

  const SOURCE = 'de';
  const catalog = new Map(); // Sprache → { locale, messages: Map }
  const overrides = new Map(); // Sprache → Map(Schlüssel → Text oder { one, other … })
  const conf = { language: null, locale: null, t: null, tn: null, auto: true };

  const call = v => (typeof v === 'function' ? v() : v);
  /** NoNotesI18n als Übersetzer, solange der Gastgeber keinen eigenen nennt (beim Aufruf nachgesehen: die Ladereihenfolge ist egal). */
  const bridge = () => (conf.auto && !conf.t && global.NoNotesI18n && typeof global.NoNotesI18n.t === 'function' ? global.NoNotesI18n : null);
  const hostT = () => conf.t || (bridge() ? bridge().t : null);
  const hostTn = () => conf.tn || (bridge() && typeof bridge().tn === 'function' ? bridge().tn : null);

  function format(text, params) {
    if (!params) return text;
    return String(text).replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  }

  /** Katalog einer Sprache anmelden (lang/editor.<code>.js); ein zweiter Aufruf ergänzt und ersetzt Texte. */
  function register(code, messages, options) {
    const c = String(code || '').toLowerCase();
    if (!c) return;
    const entry = catalog.get(c) || { locale: null, messages: new Map() };
    for (const [k, v] of Object.entries(messages || {})) if (v !== '' && v != null) entry.messages.set(k, v);
    if (options && options.locale) entry.locale = String(options.locale);
    catalog.set(c, entry);
  }

  /** Einstellungen des Gastgebers; jeder Aufruf ändert nur, was er nennt. t: null zurück zur Vorgabe (NoNotesI18n, falls vorhanden),
   *  t: false ohne Übersetzer. */
  function configure(o) {
    if (!o) return;
    if (o.language !== undefined) conf.language = o.language || null;
    if (o.locale !== undefined) conf.locale = o.locale || null;
    if (o.t !== undefined) { conf.t = typeof o.t === 'function' ? o.t : null; conf.auto = o.t !== false; }
    if (o.tn !== undefined) conf.tn = typeof o.tn === 'function' ? o.tn : null;
    if (o.messages && typeof o.messages === 'object') {
      for (const [code, map] of Object.entries(o.messages)) {
        const c = code.toLowerCase();
        if (!overrides.has(c)) overrides.set(c, new Map());
        for (const [k, v] of Object.entries(map || {})) {
          if (v == null || v === '') overrides.get(c).delete(k); else overrides.get(c).set(k, v);
        }
      }
    }
  }

  /** Aktuelle Sprache: angegeben, sonst die von NoNotesI18n (Vorgabe), sonst <html lang>, sonst Deutsch. Kennungen wie de-CH oder en-GB
   *  fallen im Katalog auf de/en zurück. */
  function language() {
    let lang = call(conf.language);
    const b = bridge();
    if (!lang && b && typeof b.language === 'function') lang = b.language();
    if (!lang && global.document && global.document.documentElement) lang = global.document.documentElement.lang;
    return String(lang || SOURCE).toLowerCase();
  }

  /** Einträge einer Sprache aus einer Quelle (Map je Sprache): genau die Kennung, sonst die Grundsprache (de-ch → de). */
  function lookup(store, lang, key) {
    const exact = store.get(lang);
    const read = s => (s ? (s.messages || s).get(key) : undefined);
    let v = read(exact);
    if (v === undefined && lang.includes('-')) v = read(store.get(lang.split('-')[0]));
    return v;
  }

  function locale() {
    const own = call(conf.locale);
    if (own) return String(own);
    const b = bridge();
    if (b && typeof b.locale === 'function') return b.locale();
    const lang = language();
    const c = catalog.get(lang) || catalog.get(lang.split('-')[0]);
    if (c && c.locale) return c.locale;
    if (lang === SOURCE) return 'de-CH';
    return lang;
  }

  function N_(key) { return key; }

  function t(key, params) {
    const lang = language();
    const own = lookup(overrides, lang, key);
    if (typeof own === 'string') return format(own, params);
    const ht = hostT();
    if (ht) {
      const v = ht(key, params);
      if (typeof v === 'string' && v !== format(key, params)) return v;
    }
    const pack = lookup(catalog, lang, key);
    return format(typeof pack === 'string' ? pack : key, params);
  }

  function plural(forms, n, fallback) {
    if (typeof forms === 'string') return forms;
    if (!forms || typeof forms !== 'object') return fallback;
    let cat = 'other';
    try { cat = new Intl.PluralRules(locale()).select(n); } catch (e) { /* bleibt other */ }
    return forms[cat] || forms.other || fallback;
  }

  function tn(one, other, n, params) {
    const all = Object.assign({ n }, params || {});
    const plain = n === 1 ? one : other;
    const lang = language();
    const own = lookup(overrides, lang, one);
    if (own !== undefined) return format(plural(own, n, plain), all);
    const htn = hostTn();
    if (htn) {
      const v = htn(one, other, n, params);
      if (typeof v === 'string' && v !== format(plain, all)) return v;
    }
    const pack = lookup(catalog, lang, one);
    return format(plural(pack, n, plain), all);
  }

  /** Alle Schlüssel des Katalogs (aus lang/editor.de.js), etwa für ein Werkzeug des Gastgebers. */
  function keys() {
    const de = catalog.get(SOURCE);
    return de ? [...de.messages.keys()] : [];
  }

  /** Die Texte einer Sprache im Katalog des Pakets als Objekt (ohne Ersetzungen des Gastgebers). */
  function messages(code) {
    const c = catalog.get(String(code || '').toLowerCase());
    return c ? Object.fromEntries(c.messages) : {};
  }

  global.NoNotesEditorLabels = { SOURCE, N_, t, tn, format, configure, register, language, locale, keys, messages };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- nonotes-editor/lang/editor.de.js ---- */
/* NoNotes-editor – Katalog aller Texte (Deutsch, Schweiz: die Ausgangssprache; der Text ist der Schlüssel).
   Mit tools/labels.cjs update erzeugt. Ein Gastgeber ersetzt einzelne Texte mit NoNotesEditor.configure({ messages: { de: { … } } }). */
NoNotesEditorLabels.register('de', {
  '[Bild „{name}“ fehlt]': '[Bild „{name}“ fehlt]',
  '{erledigt} von {gesamt} Unteraufgaben erledigt': '{erledigt} von {gesamt} Unteraufgaben erledigt',
  '{farbe} (Vorgabe)': '{farbe} (Vorgabe)',
  '{n} offene Aufgabe': { one: '{n} offene Aufgabe', other: '{n} offene Aufgaben' },
  '{n} offene Frage': { one: '{n} offene Frage', other: '{n} offene Fragen' },
  '{n} offener Entscheid': { one: '{n} offener Entscheid', other: '{n} offene Entscheide' },
  '{n} passende Notiz': { one: '{n} passende Notiz', other: '{n} passende Notizen' },
  '{n} Unteraufgabe ist noch offen': { one: '{n} Unteraufgabe ist noch offen', other: '{n} Unteraufgaben sind noch offen' },
  '{n} Unterentscheid getroffen': { one: '{n} Unterentscheid getroffen', other: 'Alle {n} Unterentscheide getroffen' },
  '{n} Unterfrage beantwortet': { one: '{n} Unterfrage beantwortet', other: 'Alle {n} Unterfragen beantwortet' },
  '{offen} von {n} Unterentscheid offen': { one: '{offen} von {n} Unterentscheid offen', other: '{offen} von {n} Unterentscheiden offen' },
  '{offen} von {n} Unterfrage offen': { one: '{offen} von {n} Unterfrage offen', other: '{offen} von {n} Unterfragen offen' },
  '{spalten} × {zeilen}': '{spalten} × {zeilen}',
  '←/→ Tag · ↑/↓ Woche · Bild↑/↓ Monat · Tab weiter · Enter einsetzen · Esc schliessen': '←/→ Tag · ↑/↓ Woche · Bild↑/↓ Monat · Tab weiter · Enter einsetzen · Esc schliessen',
  'Abbrechen': 'Abbrechen',
  'Aktionen': 'Aktionen',
  'Alle Platzhalter der Notiz auflösen': 'Alle Platzhalter der Notiz auflösen',
  'Alle Platzhalter dieser Notiz aufgelöst.': 'Alle Platzhalter dieser Notiz aufgelöst.',
  'Als Vorlage speichern…': 'Als Vorlage speichern…',
  'Anhang': 'Anhang',
  'Anhang {nummer} fehlt': 'Anhang {nummer} fehlt',
  'Anhänge': 'Anhänge',
  'Antwort': 'Antwort',
  'Antwort gespeichert': 'Antwort gespeichert',
  'Antwort…': 'Antwort…',
  'archiviert': 'archiviert',
  'Auf {anbieter} öffnen': 'Auf {anbieter} öffnen',
  'Aufgabe': 'Aufgabe',
  'Aufgabe (Kästchen zum Abhaken)': 'Aufgabe (Kästchen zum Abhaken)',
  'Aufgabe mit allen Unteraufgaben erledigt': 'Aufgabe mit allen Unteraufgaben erledigt',
  'Aufgabe wieder geöffnet': 'Aufgabe wieder geöffnet',
  'Beantworten': 'Beantworten',
  'Beantwortet': 'Beantwortet',
  'Bearbeiten': 'Bearbeiten',
  'Beim Laden erfährt {anbieter} deine IP-Adresse.': 'Beim Laden erfährt {anbieter} deine IP-Adresse.',
  'Bernstein': 'Bernstein',
  'Bild „{name}“ aus dieser Notiz entfernen? Verweise im Text zeigen danach ins Leere.': 'Bild „{name}“ aus dieser Notiz entfernen? Verweise im Text zeigen danach ins Leere.',
  'Bild einfügen': 'Bild einfügen',
  'Bild einfügen (auch per Einfügen aus der Zwischenablage oder Ablegen auf dem Text)': 'Bild einfügen (auch per Einfügen aus der Zwischenablage oder Ablegen auf dem Text)',
  'Bild konnte nicht eingefügt werden: {fehler}': 'Bild konnte nicht eingefügt werden: {fehler}',
  'Bild wird eingefügt…': { one: 'Bild wird eingefügt…', other: '{n} Bilder werden eingefügt…' },
  'bis {datum}': 'bis {datum}',
  'Blau': 'Blau',
  'Code': 'Code',
  'Codeblock': 'Codeblock',
  'Cyan': 'Cyan',
  'Darstellung': 'Darstellung',
  'Das Feld zieht sich über beide Spalten, der Text kommt untereinander': 'Das Feld zieht sich über beide Spalten, der Text kommt untereinander',
  'Das Feld zieht sich über beide Spalten; die Tabelle bekommt dafür einen Rahmen': 'Das Feld zieht sich über beide Spalten; die Tabelle bekommt dafür einen Rahmen',
  'Datum wählen': 'Datum wählen',
  'Der Text bleibt im ersten Feld': 'Der Text bleibt im ersten Feld',
  'Der Text bleibt, die Markierung als Platzhalter fällt weg': 'Der Text bleibt, die Markierung als Platzhalter fällt weg',
  'Diese Notiz gibt es nicht (mehr).': 'Diese Notiz gibt es nicht (mehr).',
  'Diese Woche': 'Diese Woche',
  'Durchgestrichen': 'Durchgestrichen',
  'Einfügen': 'Einfügen',
  'Entscheid': 'Entscheid',
  'Entscheid gespeichert': 'Entscheid gespeichert',
  'Entscheid…': 'Entscheid…',
  'Entscheiden': 'Entscheiden',
  'Entschieden {datum}': 'Entschieden {datum}',
  'Erinnerung {daten}': { one: 'Erinnerung {daten}', other: 'Erinnerungen {daten}' },
  'Erinnerung {datum}': 'Erinnerung {datum}',
  'erledigt': 'erledigt',
  'Erledigt': 'Erledigt',
  'Erledigt, aber {offen} von {gesamt} Unteraufgaben offen': 'Erledigt, aber {offen} von {gesamt} Unteraufgaben offen',
  'Erste Spalte als Titel': 'Erste Spalte als Titel',
  'Erste Zeile als Titel, bleibt beim Scrollen oben und steht im Druck auf jeder Seite': 'Erste Zeile als Titel, bleibt beim Scrollen oben und steht im Druck auf jeder Seite',
  'Farbe der Hervorhebung': 'Farbe der Hervorhebung',
  'Feld teilen': 'Feld teilen',
  'Fett': 'Fett',
  'Fett (Ctrl+B)': 'Fett (Ctrl+B)',
  'Formatierung': 'Formatierung',
  'Frage': 'Frage',
  'Frist {datum}': 'Frist {datum}',
  'Frühere Fassungen dieses Texts': 'Frühere Fassungen dieses Texts',
  'Gelb': 'Gelb',
  'Geteilt': 'Geteilt',
  'Grau': 'Grau',
  'Grösse der Tabelle: Pfeiltasten, Enter fügt ein': 'Grösse der Tabelle: Pfeiltasten, Enter fügt ein',
  'Grösse wählen': 'Grösse wählen',
  'Grün': 'Grün',
  'hervorgehoben': 'hervorgehoben',
  'Hervorheben': 'Hervorheben',
  'Hervorheben: Farbe wählen (Ctrl+Shift+H: gelb)': 'Hervorheben: Farbe wählen (Ctrl+Shift+H: gelb)',
  'Hervorhebung entfernen': 'Hervorhebung entfernen',
  'heute': 'heute',
  'Heute': 'Heute',
  'Hier lässt {anbieter} das Einbetten nicht zu. Öffne das Video auf der Seite des Anbieters.': 'Hier lässt {anbieter} das Einbetten nicht zu. Öffne das Video auf der Seite des Anbieters.',
  'Hilfe': 'Hilfe',
  'Hilfe: alles, was der Editor kann (F1)': 'Hilfe: alles, was der Editor kann (F1)',
  'Himmelblau': 'Himmelblau',
  'In den Text einfügen': 'In den Text einfügen',
  'In einfache Tabelle umwandeln': 'In einfache Tabelle umwandeln',
  'In Tabelle mit Rahmen umwandeln': 'In Tabelle mit Rahmen umwandeln',
  'Indigo': 'Indigo',
  'Inhalt': 'Inhalt',
  'Keine passende Notiz': 'Keine passende Notiz',
  'Kursiv': 'Kursiv',
  'Kursiv (Ctrl+I)': 'Kursiv (Ctrl+I)',
  'Limette': 'Limette',
  'Link': 'Link',
  'Link (Ctrl+K)': 'Link (Ctrl+K)',
  'Liste': 'Liste',
  'Löschen': 'Löschen',
  'Mit dem Feld rechts verbinden': 'Mit dem Feld rechts verbinden',
  'Mit mehrzeiligen Feldern: aus <br> wird eine neue Zeile im Feld': 'Mit mehrzeiligen Feldern: aus <br> wird eine neue Zeile im Feld',
  'Mit Rahmen (mehrzeilige Felder)': 'Mit Rahmen (mehrzeilige Felder)',
  'Morgen': 'Morgen',
  'Nächste Woche': 'Nächste Woche',
  'Nächster Monat': 'Nächster Monat',
  'Normaler Text': 'Normaler Text',
  'Notiz… (Markdown; Zeile mit ? = Frage, ?! = Entscheid, darunter Zeilen mit ! = Antwort; [[Titel]] verweist auf eine Notiz)': 'Notiz… (Markdown; Zeile mit ? = Frage, ?! = Entscheid, darunter Zeilen mit ! = Antwort; [[Titel]] verweist auf eine Notiz)',
  'Notizen': 'Notizen',
  'Nummerierte Liste': 'Nummerierte Liste',
  'Nur Bilder können angehängt werden.': 'Nur Bilder können angehängt werden.',
  'offen': 'offen',
  'Öffnen': 'Öffnen',
  'Ohne Rahmen, wie bei GitHub: verbundene Felder werden geteilt, Zeilen im Feld mit <br> verbunden': 'Ohne Rahmen, wie bei GitHub: verbundene Felder werden geteilt, Zeilen im Feld mit <br> verbunden',
  'Ohne Termin': 'Ohne Termin',
  'optional': 'optional',
  'Orange': 'Orange',
  'Ordner öffnen': 'Ordner öffnen',
  'Personen': 'Personen',
  'Pfad (mit Ctrl+C kopieren):': 'Pfad (mit Ctrl+C kopieren):',
  'Pfad kopieren': 'Pfad kopieren',
  'Pfad kopiert – im Explorer einfügen: {pfad}': 'Pfad kopiert – im Explorer einfügen: {pfad}',
  'Pfad kopiert: {pfad}': 'Pfad kopiert: {pfad}',
  'Pink': 'Pink',
  'Platzhalter «{name}»': 'Platzhalter «{name}»',
  'Platzhalter «{name}» aufgelöst.': 'Platzhalter «{name}» aufgelöst.',
  'Platzhalter «{name}» auflösen': 'Platzhalter «{name}» auflösen',
  'Platzhalter «{name}»: noch auszufüllen': 'Platzhalter «{name}»: noch auszufüllen',
  'Platzhalter ausfüllen: Tab springt zum nächsten, Umschalt+Tab zurück, Esc beendet.': 'Platzhalter ausfüllen: Tab springt zum nächsten, Umschalt+Tab zurück, Esc beendet.',
  'provide braucht eine Funktion': 'provide braucht eine Funktion',
  'Purpur': 'Purpur',
  'Rot': 'Rot',
  'Smaragd': 'Smaragd',
  'Spalte {n}': 'Spalte {n}',
  'Spalte links einfügen': 'Spalte links einfügen',
  'Spalte löschen': 'Spalte löschen',
  'Spalte rechts einfügen': 'Spalte rechts einfügen',
  'Später': 'Später',
  'Speichern': 'Speichern',
  'Tab: nächster Platzhalter · Umschalt+Tab: voriger · Esc: fertig': 'Tab: nächster Platzhalter · Umschalt+Tab: voriger · Esc: fertig',
  'Tabelle einfügen': 'Tabelle einfügen',
  'Tabelle einfügen: Grösse im Raster wählen (bis 8 × 10)': 'Tabelle einfügen: Grösse im Raster wählen (bis 8 × 10)',
  'Tabelle mit Rahmen aus «+---+»: Felder dürfen mehrere Zeilen haben und sich über mehrere Spalten ziehen. Ohne: einfache Tabelle wie bei GitHub': 'Tabelle mit Rahmen aus «+---+»: Felder dürfen mehrere Zeilen haben und sich über mehrere Spalten ziehen. Ohne: einfache Tabelle wie bei GitHub',
  'Termin': 'Termin',
  'Termin am Zeilenende: Datum wählen (auch «>» tippen, Strg+Leertaste auf einem Termin ändert ihn)': 'Termin am Zeilenende: Datum wählen (auch «>» tippen, Strg+Leertaste auf einem Termin ändert ihn)',
  'Termine stehen am Ende einer Zeile mit Text, etwa einer Aufgabe: «- [ ] Offerte einholen >30.10.2026».': 'Termine stehen am Ende einer Zeile mit Text, etwa einer Aufgabe: «- [ ] Offerte einholen >30.10.2026».',
  'Text': 'Text',
  'Titel': 'Titel',
  'Titel hervorheben': 'Titel hervorheben',
  'Titelspalte': 'Titelspalte',
  'Titelzeile': 'Titelzeile',
  'Titelzeile und Titelspalte im Ton der Hauptfarbe': 'Titelzeile und Titelspalte im Ton der Hauptfarbe',
  'Trennlinie': 'Trennlinie',
  'Türkis': 'Türkis',
  'überfällig': 'überfällig',
  'Überfällig': 'Überfällig',
  'Überschrift': 'Überschrift',
  'Überschrift 1': 'Überschrift 1',
  'Überschrift 2': 'Überschrift 2',
  'Überschrift 3': 'Überschrift 3',
  'Überschrift 4': 'Überschrift 4',
  'Überschrift setzen': 'Überschrift setzen',
  'Überschrift…': 'Überschrift…',
  'Uhrzeit': 'Uhrzeit',
  'Uhrzeit (leer = ohne)': 'Uhrzeit (leer = ohne)',
  'Unteraufgaben offen': 'Unteraufgaben offen',
  'Verlauf…': 'Verlauf…',
  'Verweis auf eine Notiz [[Titel]]': 'Verweis auf eine Notiz [[Titel]]',
  'Verweis auf Notiz': 'Verweis auf Notiz',
  'Video laden': 'Video laden',
  'Video von {anbieter}': 'Video von {anbieter}',
  'Video: {anbieter}': 'Video: {anbieter}',
  'Violett': 'Violett',
  'Voriger Monat': 'Voriger Monat',
  'Vorlage einfügen oder diesen Text als Vorlage speichern': 'Vorlage einfügen oder diesen Text als Vorlage speichern',
  'Vorlage einfügen…': 'Vorlage einfügen…',
  'Vorlagen': 'Vorlagen',
  'Vorschau': 'Vorschau',
  'Zeile als Antwort markieren (Ctrl+Shift+A)': 'Zeile als Antwort markieren (Ctrl+Shift+A)',
  'Zeile als Entscheid markieren, mehrere Zeilen als Block (Ctrl+Shift+D)': 'Zeile als Entscheid markieren, mehrere Zeilen als Block (Ctrl+Shift+D)',
  'Zeile als Frage markieren, mehrere Zeilen als Block (Ctrl+Shift+F)': 'Zeile als Frage markieren, mehrere Zeilen als Block (Ctrl+Shift+F)',
  'Zeile darüber einfügen': 'Zeile darüber einfügen',
  'Zeile darunter einfügen': 'Zeile darunter einfügen',
  'Zeile löschen': 'Zeile löschen',
  'Zitat': 'Zitat',
}, { locale: 'de-CH' });

/* ---- nonotes-editor/lang/editor.en.js ---- */
/* NoNotes-editor – English. Mit tools/labels.cjs update abgeglichen; Schlüssel ist der deutsche Text.
   Ein Gastgeber ersetzt einzelne Texte mit NoNotesEditor.configure({ messages: { en: { … } } }). */
NoNotesEditorLabels.register('en', {
  '[Bild „{name}“ fehlt]': '[Image “{name}” is missing]',
  '{erledigt} von {gesamt} Unteraufgaben erledigt': '{erledigt} of {gesamt} subtasks done',
  '{farbe} (Vorgabe)': '{farbe} (default)',
  '{n} offene Aufgabe': { one: '{n} open task', other: '{n} open tasks' },
  '{n} offene Frage': { one: '{n} open question', other: '{n} open questions' },
  '{n} offener Entscheid': { one: '{n} open decision', other: '{n} open decisions' },
  '{n} passende Notiz': { one: '{n} matching note', other: '{n} matching notes' },
  '{n} Unteraufgabe ist noch offen': { one: '{n} subtask is still open', other: '{n} subtasks are still open' },
  '{n} Unterentscheid getroffen': { one: '{n} sub-decision taken', other: 'All {n} sub-decisions taken' },
  '{n} Unterfrage beantwortet': { one: '{n} sub-question answered', other: 'All {n} sub-questions answered' },
  '{offen} von {n} Unterentscheid offen': { one: '{offen} of {n} sub-decision open', other: '{offen} of {n} sub-decisions open' },
  '{offen} von {n} Unterfrage offen': { one: '{offen} of {n} sub-question open', other: '{offen} of {n} sub-questions open' },
  '{spalten} × {zeilen}': '{spalten} × {zeilen}',
  '←/→ Tag · ↑/↓ Woche · Bild↑/↓ Monat · Tab weiter · Enter einsetzen · Esc schliessen': '←/→ day · ↑/↓ week · PgUp/PgDn month · Tab next · Enter insert · Esc close',
  'Abbrechen': 'Cancel',
  'Aktionen': 'Actions',
  'Alle Platzhalter der Notiz auflösen': 'Resolve all placeholders of the note',
  'Alle Platzhalter dieser Notiz aufgelöst.': 'All placeholders of this note resolved.',
  'Als Vorlage speichern…': 'Save as template…',
  'Anhang': 'Attachment',
  'Anhang {nummer} fehlt': 'Attachment {nummer} is missing',
  'Anhänge': 'Attachments',
  'Antwort': 'Answer',
  'Antwort gespeichert': 'Answer saved',
  'Antwort…': 'Answer…',
  'archiviert': 'archived',
  'Auf {anbieter} öffnen': 'Open on {anbieter}',
  'Aufgabe': 'Task',
  'Aufgabe (Kästchen zum Abhaken)': 'Task (checkbox to tick off)',
  'Aufgabe mit allen Unteraufgaben erledigt': 'Task and all its subtasks done',
  'Aufgabe wieder geöffnet': 'Task reopened',
  'Beantworten': 'Answer',
  'Beantwortet': 'Answered',
  'Bearbeiten': 'Edit',
  'Beim Laden erfährt {anbieter} deine IP-Adresse.': 'When it loads, {anbieter} learns your IP address.',
  'Bernstein': 'Amber',
  'Bild „{name}“ aus dieser Notiz entfernen? Verweise im Text zeigen danach ins Leere.': 'Remove image “{name}” from this note? References in the text will then point nowhere.',
  'Bild einfügen': 'Insert image',
  'Bild einfügen (auch per Einfügen aus der Zwischenablage oder Ablegen auf dem Text)': 'Insert image (also by pasting from the clipboard or dropping onto the text)',
  'Bild konnte nicht eingefügt werden: {fehler}': 'The image could not be inserted: {fehler}',
  'Bild wird eingefügt…': { one: 'Inserting image…', other: 'Inserting {n} images…' },
  'bis {datum}': 'by {datum}',
  'Blau': 'Blue',
  'Code': 'Code',
  'Codeblock': 'Code block',
  'Cyan': 'Cyan',
  'Darstellung': 'Display',
  'Das Feld zieht sich über beide Spalten, der Text kommt untereinander': 'The cell spans both columns; the texts are stacked',
  'Das Feld zieht sich über beide Spalten; die Tabelle bekommt dafür einen Rahmen': 'The cell spans both columns; the table gets borders for this',
  'Datum wählen': 'Pick a date',
  'Der Text bleibt im ersten Feld': 'The text stays in the first cell',
  'Der Text bleibt, die Markierung als Platzhalter fällt weg': 'The text stays, only the placeholder marking goes',
  'Diese Notiz gibt es nicht (mehr).': 'This note does not exist (any more).',
  'Diese Woche': 'This week',
  'Durchgestrichen': 'Strikethrough',
  'Einfügen': 'Insert',
  'Entscheid': 'Decision',
  'Entscheid gespeichert': 'Decision saved',
  'Entscheid…': 'Decision…',
  'Entscheiden': 'Decide',
  'Entschieden {datum}': 'Decided {datum}',
  'Erinnerung {daten}': { one: 'Reminder {daten}', other: 'Reminders {daten}' },
  'Erinnerung {datum}': 'Reminder {datum}',
  'erledigt': 'done',
  'Erledigt': 'Done',
  'Erledigt, aber {offen} von {gesamt} Unteraufgaben offen': 'Done, but {offen} of {gesamt} subtasks are still open',
  'Erste Spalte als Titel': 'First column as header',
  'Erste Zeile als Titel, bleibt beim Scrollen oben und steht im Druck auf jeder Seite': 'First row as header; stays at the top when scrolling and is printed on every page',
  'Farbe der Hervorhebung': 'Highlight colour',
  'Feld teilen': 'Split cell',
  'Fett': 'Bold',
  'Fett (Ctrl+B)': 'Bold (Ctrl+B)',
  'Formatierung': 'Formatting',
  'Frage': 'Question',
  'Frist {datum}': 'Deadline {datum}',
  'Frühere Fassungen dieses Texts': 'Earlier versions of this text',
  'Gelb': 'Yellow',
  'Geteilt': 'Split',
  'Grau': 'Gray',
  'Grösse der Tabelle: Pfeiltasten, Enter fügt ein': 'Table size: arrow keys, Enter inserts',
  'Grösse wählen': 'Choose a size',
  'Grün': 'Green',
  'hervorgehoben': 'highlighted',
  'Hervorheben': 'Highlight',
  'Hervorheben: Farbe wählen (Ctrl+Shift+H: gelb)': 'Highlight: choose a colour (Ctrl+Shift+H: yellow)',
  'Hervorhebung entfernen': 'Remove highlight',
  'heute': 'today',
  'Heute': 'Today',
  'Hier lässt {anbieter} das Einbetten nicht zu. Öffne das Video auf der Seite des Anbieters.': '{anbieter} does not allow embedding here. Open the video on the provider’s site.',
  'Hilfe': 'Help',
  'Hilfe: alles, was der Editor kann (F1)': 'Help: everything the editor can do (F1)',
  'Himmelblau': 'Sky',
  'In den Text einfügen': 'Insert into text',
  'In einfache Tabelle umwandeln': 'Convert to simple table',
  'In Tabelle mit Rahmen umwandeln': 'Convert to table with borders',
  'Indigo': 'Indigo',
  'Inhalt': 'Contents',
  'Keine passende Notiz': 'No matching note',
  'Kursiv': 'Italic',
  'Kursiv (Ctrl+I)': 'Italic (Ctrl+I)',
  'Limette': 'Lime',
  'Link': 'Link',
  'Link (Ctrl+K)': 'Link (Ctrl+K)',
  'Liste': 'List',
  'Löschen': 'Delete',
  'Mit dem Feld rechts verbinden': 'Merge with cell to the right',
  'Mit mehrzeiligen Feldern: aus <br> wird eine neue Zeile im Feld': 'With multi-line cells: each <br> becomes a new line in the cell',
  'Mit Rahmen (mehrzeilige Felder)': 'With borders (multi-line cells)',
  'Morgen': 'Tomorrow',
  'Nächste Woche': 'Next week',
  'Nächster Monat': 'Next month',
  'Normaler Text': 'Normal text',
  'Notiz… (Markdown; Zeile mit ? = Frage, ?! = Entscheid, darunter Zeilen mit ! = Antwort; [[Titel]] verweist auf eine Notiz)': 'Note… (Markdown; a line with ? = question, ?! = decision, lines below it with ! = answer; [[Title]] refers to a note)',
  'Notizen': 'Notes',
  'Nummerierte Liste': 'Numbered list',
  'Nur Bilder können angehängt werden.': 'Only images can be attached.',
  'offen': 'open',
  'Öffnen': 'Open',
  'Ohne Rahmen, wie bei GitHub: verbundene Felder werden geteilt, Zeilen im Feld mit <br> verbunden': 'Without borders, as on GitHub: merged cells are split, lines in a cell are joined with <br>',
  'Ohne Termin': 'No due date',
  'optional': 'optional',
  'Orange': 'Orange',
  'Ordner öffnen': 'Open folder',
  'Personen': 'People',
  'Pfad (mit Ctrl+C kopieren):': 'Path (copy with Ctrl+C):',
  'Pfad kopieren': 'Copy path',
  'Pfad kopiert – im Explorer einfügen: {pfad}': 'Path copied – paste it into Explorer: {pfad}',
  'Pfad kopiert: {pfad}': 'Path copied: {pfad}',
  'Pink': 'Pink',
  'Platzhalter «{name}»': 'Placeholder “{name}”',
  'Platzhalter «{name}» aufgelöst.': 'Placeholder “{name}” resolved.',
  'Platzhalter «{name}» auflösen': 'Resolve placeholder “{name}”',
  'Platzhalter «{name}»: noch auszufüllen': 'Placeholder “{name}”: still to fill in',
  'Platzhalter ausfüllen: Tab springt zum nächsten, Umschalt+Tab zurück, Esc beendet.': 'Fill in the placeholders: Tab jumps to the next, Shift+Tab back, Esc ends.',
  'provide braucht eine Funktion': 'provide needs a function',
  'Purpur': 'Purple',
  'Rot': 'Red',
  'Smaragd': 'Emerald',
  'Spalte {n}': 'Column {n}',
  'Spalte links einfügen': 'Insert column left',
  'Spalte löschen': 'Delete column',
  'Spalte rechts einfügen': 'Insert column right',
  'Später': 'Later',
  'Speichern': 'Save',
  'Tab: nächster Platzhalter · Umschalt+Tab: voriger · Esc: fertig': 'Tab: next placeholder · Shift+Tab: previous · Esc: done',
  'Tabelle einfügen': 'Insert table',
  'Tabelle einfügen: Grösse im Raster wählen (bis 8 × 10)': 'Insert table: choose the size in the grid (up to 8 × 10)',
  'Tabelle mit Rahmen aus «+---+»: Felder dürfen mehrere Zeilen haben und sich über mehrere Spalten ziehen. Ohne: einfache Tabelle wie bei GitHub': 'Table with borders drawn with “+---+”: cells can have several lines and span several columns. Without: a simple table as on GitHub',
  'Termin': 'Due date',
  'Termin am Zeilenende: Datum wählen (auch «>» tippen, Strg+Leertaste auf einem Termin ändert ihn)': 'Due date at the end of the line: pick a date (or type “>”; Ctrl+Space on a date changes it)',
  'Termine stehen am Ende einer Zeile mit Text, etwa einer Aufgabe: «- [ ] Offerte einholen >30.10.2026».': 'Due dates go at the end of a line with text, such as a task: “- [ ] Get quotes >30.10.2026”.',
  'Text': 'Text',
  'Titel': 'Title',
  'Titel hervorheben': 'Highlight headers',
  'Titelspalte': 'Header column',
  'Titelzeile': 'Header row',
  'Titelzeile und Titelspalte im Ton der Hauptfarbe': 'Header row and header column in a tint of the accent colour',
  'Trennlinie': 'Horizontal rule',
  'Türkis': 'Teal',
  'überfällig': 'overdue',
  'Überfällig': 'Overdue',
  'Überschrift': 'Heading',
  'Überschrift 1': 'Heading 1',
  'Überschrift 2': 'Heading 2',
  'Überschrift 3': 'Heading 3',
  'Überschrift 4': 'Heading 4',
  'Überschrift setzen': 'Set heading',
  'Überschrift…': 'Heading…',
  'Uhrzeit': 'Time',
  'Uhrzeit (leer = ohne)': 'Time (empty = none)',
  'Unteraufgaben offen': 'subtasks open',
  'Verlauf…': 'History…',
  'Verweis auf eine Notiz [[Titel]]': 'Reference to a note [[Title]]',
  'Verweis auf Notiz': 'Reference to note',
  'Video laden': 'Load video',
  'Video von {anbieter}': 'Video from {anbieter}',
  'Video: {anbieter}': 'Video: {anbieter}',
  'Violett': 'Violet',
  'Voriger Monat': 'Previous month',
  'Vorlage einfügen oder diesen Text als Vorlage speichern': 'Insert a template or save this text as a template',
  'Vorlage einfügen…': 'Insert template…',
  'Vorlagen': 'Templates',
  'Vorschau': 'Preview',
  'Zeile als Antwort markieren (Ctrl+Shift+A)': 'Mark line as an answer (Ctrl+Shift+A)',
  'Zeile als Entscheid markieren, mehrere Zeilen als Block (Ctrl+Shift+D)': 'Mark line as decision, several lines as a block (Ctrl+Shift+D)',
  'Zeile als Frage markieren, mehrere Zeilen als Block (Ctrl+Shift+F)': 'Mark line as a question, several lines as a block (Ctrl+Shift+F)',
  'Zeile darüber einfügen': 'Insert row above',
  'Zeile darunter einfügen': 'Insert row below',
  'Zeile löschen': 'Delete row',
  'Zitat': 'Quote',
}, { locale: 'en-GB' });

/* ---- nonotes-editor/src/placeholders.js ---- */
/* NoNotes – ausfüllbare Platzhalter in Vorlagen (v2.12.0, Beschluss 2026-10-27).
   Neben den automatischen Platzhaltern ({{datum}} …, templates.js) gibt es solche, die man beim Einfügen selbst ausfüllt:

     {{?Kunde}}              offen: beim Einfügen ausgewählt, Tippen ersetzt ihn, Tab springt zum nächsten, Enter ist eine neue Zeile im Wert
     {{?Kunde: Firma AG}}    ausgefüllt und stehen gelassen (Einstellung «Platzhalter behalten»), oder in einer Vorlage ein Vorschlag

   Gleiche Namen meinen dasselbe: einmal ausgefüllt, steht der Wert überall (auch im Titel und in den Unternotizen der Vorlage).
   Eine Beschreibung je Name steht als Block irgendwo in der Vorlage:

     ```template-description Kunde
     Firmenname wie im Handelsregister, **ohne** Rechtsform.
     ```

   Beim Einfügen wandern die Blöcke ans Ende der Notiz und bleiben dort unsichtbar (Vorschau, Druck und Export zeigen sie nicht), solange
   es Platzhalter mit diesem Namen gibt. In Code (``` … ``` und `…`) ist nichts ein Platzhalter.

   Für Aufgaben, Fragen, Personen und Termine zählt der Wert (flatten): «- [ ] Angebot @{{?Wer: anna}} @{{?Bis wann: 31.10.2026}}» ist eine
   Aufgabe für @anna bis 31.10.2026. Offene Platzhalter erscheinen dort als «[Name]». */
(function (global) {
  'use strict';

  // Ein Wert darf automatische Platzhalter enthalten: {{?Bis wann: {{datum+7}}}}
  const TOKEN_SRC = String.raw`\{\{\?([^{}:\n]+?)(?::[ \t]?((?:\{\{[^{}\n]*\}\}|[^\n])*?))?\}\}`;
  const TOKEN_RE = new RegExp(TOKEN_SRC, 'g');
  const DESC_OPEN_RE = /^[ \t]*```template-description[ \t]+(\S[^\n]*?)[ \t]*$/;
  const FENCE_RE = /^[ \t]*(```|~~~)/;
  const DESC_TAG = 'template-description';

  const clean = name => String(name || '').trim().replace(/\s+/g, ' ');
  const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

  /** Bereiche mit Code (Blöcke und `…` in der Zeile): [[von, bis)] als Zeichenpositionen. */
  function codeRanges(text) {
    const out = [];
    const lines = text.split('\n');
    let pos = 0, fence = null, start = 0;
    for (const line of lines) {
      const m = FENCE_RE.exec(line);
      if (fence) {
        if (m && m[1] === fence && /^[ \t]*(```|~~~)[ \t]*$/.test(line)) { out.push([start, pos + line.length]); fence = null; }
      } else if (m) { fence = m[1]; start = pos; }
      else {
        const re = /`[^`\n]*`/g;
        let c;
        while ((c = re.exec(line))) out.push([pos + c.index, pos + c.index + c[0].length]);
      }
      pos += line.length + 1;
    }
    if (fence) out.push([start, text.length]);
    return out;
  }

  /** Alle Platzhalter ausserhalb von Code: [{ name, value (null = offen), start, end, valueStart, valueEnd }]. */
  function scan(text) {
    const s = String(text == null ? '' : text);
    if (!s.includes('{{?')) return [];
    const code = codeRanges(s);
    const inCode = i => code.some(([a, b]) => i >= a && i < b);
    const out = [];
    TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = TOKEN_RE.exec(s))) {
      if (inCode(m.index)) continue;
      const name = clean(m[1]);
      if (!name) continue;
      const hasValue = m[2] !== undefined;
      const valueStart = hasValue ? m.index + m[0].length - 2 - m[2].length : m.index + m[0].length - 2;
      out.push({ name, value: hasValue ? m[2] : null, start: m.index, end: m.index + m[0].length, valueStart, valueEnd: m.index + m[0].length - 2 });
    }
    return out;
  }

  /** Der Platzhalter an dieser Stelle (pos zwischen start und end, Ränder eingeschlossen), oder null. */
  function at(text, pos) {
    return scan(text).find(p => pos >= p.start && pos <= p.end) || null;
  }

  const token = (name, value) => (value == null ? `{{?${name}}}` : `{{?${name}: ${value}}}`);
  const visible = p => (p.value == null ? `[${p.name}]` : p.value);

  /** Ersetzt Platzhalter von hinten nach vorn: fn(p) → neuer Text oder undefined (bleibt). */
  function replaceAll(text, fn) {
    let s = String(text == null ? '' : text);
    for (const p of scan(s).reverse()) {
      const r = fn(p);
      if (r !== undefined) s = s.slice(0, p.start) + r + s.slice(p.end);
    }
    return s;
  }

  /** Text, wie ihn Aufgaben, Fragen, Export und Druck sehen: Werte statt Platzhalter, offene als «[Name]». */
  function flatten(text, options) {
    const open = options && typeof options.open === 'function' ? options.open : n => `[${n}]`;
    if (!String(text || '').includes('{{?')) return text;
    return replaceAll(text, p => (p.value == null ? open(p.name) : p.value));
  }

  /** Für die Vorschau: ausgefüllte Platzhalter, die an einem anderen Zeichen hängen (@{{?Wer: anna}}, [[{{?Ziel: …}}]]), werden zum Wert,
   *  damit Personen, Termine und Verweise wirken; frei stehende bleiben Platzhalter (fein unterstrichen), offene immer. */
  function forPreview(text) {
    const s = String(text == null ? '' : text);
    if (!s.includes('{{?')) return s;
    return replaceAll(s, p => {
      if (p.value == null) return undefined;
      const before = p.start ? s[p.start - 1] : '';
      const after = s[p.end] || '';
      const free = (!before || /[\s("'«„*_~]/.test(before)) && (!after || /[\s.,;:!?)\]"'»“*_~]/.test(after));
      return free ? undefined : p.value;
    });
  }

  /** Setzt Werte ein: values { Name: Wert } (Gross-/Kleinschreibung egal); keep: als {{?Name: Wert}} stehen lassen. */
  function fill(text, values, options) {
    const keep = !!(options && options.keep);
    const entries = Object.entries(values || {}).filter(([, v]) => v != null);
    if (!entries.length) return text;
    return replaceAll(text, p => {
      const hit = entries.find(([k]) => same(k, p.name));
      if (!hit) return undefined;
      const v = String(hit[1]).replace(/\n+/g, ' ');
      return keep ? token(p.name, v) : v;
    });
  }

  /** Platzhalter auflösen: name (oder alle, wenn leer) → sichtbarer Text (Wert, bei offenen der Name). */
  function resolve(text, name) {
    return replaceAll(text, p => (!name || same(name, p.name) ? (p.value == null ? p.name : p.value) : undefined));
  }

  // ---------- Beschreibungen ----------

  /** Beschreibungsblöcke: [{ name, text, from, to }] (Zeilen from bis to, einschliesslich). */
  function blocks(text) {
    const lines = String(text == null ? '' : text).split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const m = DESC_OPEN_RE.exec(lines[i]);
      if (!m) {
        const f = FENCE_RE.exec(lines[i]); // anderer Codeblock: überspringen
        if (f) { let j = i + 1; while (j < lines.length && !/^[ \t]*(```|~~~)[ \t]*$/.test(lines[j])) j++; i = j; }
        continue;
      }
      let j = i + 1;
      while (j < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[j])) j++;
      out.push({ name: clean(m[1]), text: lines.slice(i + 1, j).join('\n').trim(), from: i, to: Math.min(j, lines.length - 1) });
      i = j;
    }
    return out;
  }

  /** Beschreibungen je Name (der erste Block eines Namens gilt): Map Name → Markdown. */
  function descriptions(text) {
    const map = new Map();
    for (const b of blocks(text)) if (!map.has(b.name.toLowerCase())) map.set(b.name.toLowerCase(), { name: b.name, text: b.text });
    return map;
  }

  /** Beschreibung zu einem Namen aus einer Map von descriptions() (oder null). */
  function describe(map, name) {
    const d = map && map.get(clean(name).toLowerCase());
    return d ? d.text : null;
  }

  /** Text ohne Beschreibungsblöcke (Leerzeilen, die dadurch am Ende stehen, fallen weg). */
  function stripDescriptions(text) {
    const s = String(text == null ? '' : text);
    const bs = blocks(s);
    if (!bs.length) return s;
    const lines = s.split('\n');
    for (const b of bs.reverse()) {
      let from = b.from;
      if (from > 0 && lines[from - 1].trim() === '' && (b.to + 1 >= lines.length || lines[b.to + 1].trim() === '')) from--; // eine Leerzeile davor mit
      lines.splice(from, b.to - from + 1);
    }
    return lines.join('\n').replace(/\s+$/, s.endsWith('\n') ? '\n' : '');
  }

  /** Hängt die Beschreibungen der Namen, die im Text (oder in extra, etwa dem Titel) als Platzhalter vorkommen und noch keinen Block
   *  haben, am Ende an. map aus descriptions(). */
  function appendDescriptions(text, map, extra) {
    const s = String(text == null ? '' : text);
    if (!map || !map.size) return s;
    const names = new Set(scan(s).concat(scan(extra || '')).map(p => p.name.toLowerCase()));
    const have = descriptions(s);
    const add = [];
    for (const [key, d] of map) if (names.has(key) && !have.has(key)) add.push('```' + DESC_TAG + ' ' + d.name + '\n' + d.text + '\n```');
    if (!add.length) return s;
    return s.replace(/\s+$/, '') + '\n\n' + add.join('\n') + '\n';
  }

  /** Entfernt Beschreibungen, zu denen es im Text (und in extra) keinen Platzhalter mehr gibt. */
  function pruneDescriptions(text, extra) {
    const s = String(text == null ? '' : text);
    const bs = blocks(s);
    if (!bs.length) return s;
    const names = new Set(scan(s).concat(scan(extra || '')).map(p => p.name.toLowerCase()));
    const gone = bs.filter(b => !names.has(b.name.toLowerCase()));
    if (!gone.length) return s;
    const lines = s.split('\n');
    for (const b of gone.slice().reverse()) {
      let from = b.from;
      // die Leerzeile davor nur mit, wenn danach nichts oder eine Leerzeile kommt (sonst rückt der nächste Block an den Text)
      if (from > 0 && lines[from - 1].trim() === '' && (b.to + 1 >= lines.length || lines[b.to + 1].trim() === '')) from--;
      lines.splice(from, b.to - from + 1);
    }
    // alle weg: auch der Zeilenumbruch, den das Anhängen gebracht hat
    return lines.join('\n').replace(/\s+$/, gone.length === bs.length ? '' : s.endsWith('\n') ? '\n' : '');
  }

  /** Für Export und Druck: Werte statt Platzhalter, ohne Beschreibungen. */
  function plain(text) {
    return flatten(stripDescriptions(text));
  }

  global.NoNotesPlaceholders = { TOKEN_RE, TOKEN_SRC, DESC_TAG, scan, at, token, visible, flatten, forPreview, fill, resolve, blocks, descriptions, describe, stripDescriptions, appendDescriptions, pruneDescriptions, plain, same };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- nonotes-editor/src/dates.js ---- */
/* NoNotes – gemeinsame Datumslogik für Fälligkeiten von Fragen und Aufgaben.
   Schreibweise im Text am Zeilenende (seit v3.0.0): ">15.10.2026", ">2026-10-15", optional mit Uhrzeit ">15.10.2026 14:30"
   (auch "14.30"). Vor ">" steht ein Leerzeichen (oder nichts): "->15.10.2026" ist kein Termin. Mehrere Termine stehen hintereinander:
   der späteste ist die Frist, die früheren sind Erinnerungen ("- [ ] Offerte >30.10.2026 >6.11.2026").
   Bis v2.x hiessen Termine "@15.10.2026"; die Umstellung beim ersten Öffnen schreibt sie um (rewriteLegacy), und wo noch eines steht
   (alter Text, eingefügte Mail), zählt es weiter als Termin.
   Gespeichert wird "YYYY-MM-DD" oder "YYYY-MM-DDTHH:MM", lokale Zeit ohne Zeitzone. */
(function (global) {
  'use strict';

  // Texte über das Label-Modul des Pakets (labels.js, wird zuerst geladen); der Gastgeber kann jeden Text ersetzen.
  const { t, tn } = global.NoNotesEditorLabels;

  const DATE_SRC = String.raw`(?:(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{4})-(\d{2})-(\d{2}))(?:[ T](\d{1,2})[:.](\d{2}))?`;
  // Ein Termin am Ende: Leerzeichen davor (Gruppe 1), Zeichen (2), Datum (3–8), Uhrzeit (9, 10)
  const TAIL_RE = new RegExp(String.raw`(\s*)([>@])` + DATE_SRC + String.raw`\s*$`);
  /** Bis v2.x: ein Termin mit "@" am Ende (für Vorlagen und Prüfungen von aussen). */
  const DUE_RE = new RegExp(String.raw`\s*@` + DATE_SRC + String.raw`\s*$`);

  function pad(n) { return String(n).padStart(2, '0'); }

  /** Datum aus den Gruppen eines Treffers (ab Index i: Tag, Monat, Jahr, Jahr, Monat, Tag, Stunde, Minute) als ISO oder null. */
  function isoOf(m, i) {
    let y, mo, d;
    if (m[i]) { d = Number(m[i]); mo = Number(m[i + 1]); y = Number(m[i + 2]); }
    else { y = Number(m[i + 3]); mo = Number(m[i + 4]); d = Number(m[i + 5]); }
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    let iso = `${y}-${pad(mo)}-${pad(d)}`;
    if (m[i + 6] != null) {
      const h = Number(m[i + 6]), mi = Number(m[i + 7]);
      if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) iso += `T${pad(h)}:${pad(mi)}`;
    }
    return iso;
  }

  /** Die Termine am Ende eines Texts: { text (ohne sie), dates: [{ iso (null = ungültig), mark ('>' | '@'), start, end }] } in der
   *  Reihenfolge im Text; start/end sind Stellen im Text (ohne das Leerzeichen davor). Ein ">" direkt nach einem anderen Zeichen
   *  beendet die Suche ("a->1.1.2026"); ein altes "@" darf wie bis v2.x direkt am Text hängen, aber nur als letzter Termin. */
  function tail(raw) {
    let s = String(raw == null ? '' : raw);
    const dates = [];
    for (;;) {
      const m = TAIL_RE.exec(s);
      if (!m) break;
      const at = m.index + m[1].length;
      if (!m[1] && m.index > 0 && (m[2] === '>' || dates.length)) break;
      dates.unshift({ iso: isoOf(m, 3), mark: m[2], start: at, end: at + m[0].trimEnd().length - m[1].length });
      s = s.slice(0, m.index);
    }
    return { text: s.trim(), dates };
  }

  /** Trennt die Termine am Zeilenende ab: { text, due, reminders, legacy } mit due (der späteste, die Frist) und reminders (die früheren,
   *  aufsteigend, ohne Doppel) als ISO; legacy: mindestens ein Termin ist noch mit "@" geschrieben. */
  function splitDue(raw) {
    const { text, dates } = tail(raw);
    const valid = [...new Set(dates.map(d => d.iso).filter(Boolean))].sort();
    return { text, due: valid.length ? valid[valid.length - 1] : null, reminders: valid.slice(0, -1), legacy: dates.some(d => d.mark === '@') };
  }

  /** Text eines Termins: "15.10.2026" oder "15.10.2026 14:30" (immer das volle Datum, so wie ihn die Auswahl schreibt). */
  function toText(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(iso || '');
    if (!m) return '';
    return `${m[3]}.${m[2]}.${m[1]}` + (m[4] ? ` ${m[4]}:${m[5]}` : '');
  }

  // ---------- Umstellung von "@" auf ">" (v3.0.0) ----------

  // Ein alter Termin "@Datum", auch "@{{datum+7}}" (Vorlage) und "@{{?Bis wann: 3.11.2026}}" (ausgefüllter Platzhalter): vor dem "@" ein
  // Leerzeichen oder der Anfang, damit "@" zu ">" werden kann, ohne dass sich die Länge des Texts ändert (der Verlauf rechnet mit Stellen).
  const DATE_NC = DATE_SRC.replace(/\((?!\?)/g, '(?:');
  const AUTO_DATE_SRC = String.raw`\{\{\s*(?:datum|date)(?:\s*[+-]\s*\d+)?(?::[^{}\n]*)?\s*\}\}`;
  const VALUE_SRC = `(?:${DATE_NC}|${AUTO_DATE_SRC})`;
  const TOKEN_SRC = String.raw`[>@](?:${VALUE_SRC}|\{\{\?[^{}:\n]+:[ \t]?${VALUE_SRC}\}\})`;
  // Die Termine am Ende: Anfang oder Leerzeichen (1), die Termine (2)
  const RUN_RE = new RegExp(String.raw`(^|\s)(${TOKEN_SRC}(?:\s+${TOKEN_SRC})*)\s*$`);

  /** Schreibt in einem Stück Text (eine Zeile oder ein Teil eines Tabellenfelds) die alten Termine am Ende zu ">" um. */
  function rewriteTail(s) {
    const m = RUN_RE.exec(s);
    if (!m || !m[2].includes('@')) return s;
    const start = m.index + m[1].length;
    return s.slice(0, start) + m[2].replace(/(^|\s)@/g, '$1>') + s.slice(start + m[2].length);
  }

  /** Eine Tabellenzeile: jedes Feld (getrennt durch "|", "\|" gehört zum Text) und darin jeder Teil (getrennt durch "<br>") für sich. */
  function rewriteRow(line) {
    const cells = [];
    let cur = '';
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '\\' && line[i + 1] === '|') { cur += '\\|'; i++; continue; }
      if (line[i] === '|') { cells.push(cur, '|'); cur = ''; continue; }
      cur += line[i];
    }
    cells.push(cur);
    return cells.map(c => (c === '|' ? c : c.split(/(<br\s*\/?>)/i).map((p, j) => (j % 2 ? p : rewriteTail(p))).join(''))).join('');
  }

  /** Zeilen in Code (```/~~~), ohne Frage- und Entscheidblöcke ("?!```" … "```"), die kein Code sind. */
  function codeMask(lines) {
    const tb = global.NoNotesTables;
    if (tb && tb.codeMask) return tb.codeMask(lines);
    const mask = [];
    let fence = null, block = false;
    for (const s of lines) {
      mask.push(!!fence);
      const f = /^\s*(`{3,}|~{3,})(.*)$/.exec(s);
      if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null; continue; }
      if (/^\s*(?:(?:[-*+]|\d+[.)])\s+)?\?!?\s?```/.test(s)) { block = true; continue; }
      if (block && /^\s*```\s*$/.test(s)) { block = false; continue; }
      if (f) fence = f[1];
    }
    return mask;
  }

  /** Alte Termine "@Datum" am Ende jeder Zeile ausserhalb von Code werden zu ">Datum", auch mehrere hintereinander, auch am Ende der Teile
   *  eines Tabellenfelds (getrennt durch "|" und "<br>") und in Vorlagen ("@{{datum+7}}"). Die Länge des Texts bleibt gleich.
   *  skipLine: diese Zeile (Index) bleibt, wie sie ist (die Zeile mit dem Cursor im Editor). */
  function rewriteLegacy(text, skipLine) {
    const s = String(text == null ? '' : text);
    if (!s.includes('@')) return s;
    const lines = s.split('\n');
    const code = codeMask(lines);
    let changed = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (code[i] || i === skipLine || !line.includes('@')) continue;
      const next = /^\s*\|/.test(line) ? rewriteRow(line) : rewriteTail(line);
      if (next !== line) { lines[i] = next; changed = true; }
    }
    return changed ? lines.join('\n') : s;
  }

  /** Gibt es noch alte Termine "@Datum" (ausserhalb von Code)? */
  function hasLegacy(text) {
    return rewriteLegacy(text) !== String(text == null ? '' : text);
  }

  // ---------- Heute, Format, Dringlichkeit ----------

  function hasTime(iso) { return !!iso && iso.length > 10; }
  function datePart(iso) { return iso ? iso.slice(0, 10) : ''; }
  function timePart(iso) { return hasTime(iso) ? iso.slice(11, 16) : null; }

  /** Heutiges Datum als ISO (lokale Zeit). */
  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** Jetzt als ISO mit Uhrzeit (lokale Zeit), z. B. 2026-10-15T14:30. */
  function nowIso() {
    const d = new Date();
    return `${todayIso()}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /** ISO → "15.10.2026" bzw. "15.10.2026, 14:30". */
  function formatDue(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return '';
    const date = `${Number(m[3])}.${Number(m[2])}.${m[1]}`;
    return hasTime(iso) ? `${date}, ${timePart(iso)}` : date;
  }

  /** ISO → Date-Objekt in lokaler Zeit (ohne Zeit: Mitternacht). */
  function toDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(iso || '');
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4] ? Number(m[4]) : 0, m[5] ? Number(m[5]) : 0);
  }

  /** Date-Objekt → ISO-Tag (lokale Zeit). */
  function isoDay(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** Dringlichkeit: 'overdue' | 'today' | 'week' | 'later' | 'none'.
   *  now darf ein Datum ("2026-10-15") oder Datum mit Uhrzeit ("2026-10-15T14:30") sein. */
  function urgency(iso, now) {
    if (!iso) return 'none';
    const ref = now || nowIso();
    const today = datePart(ref);
    const day = datePart(iso);
    if (day < today) return 'overdue';
    if (day === today) {
      if (hasTime(iso) && hasTime(ref) && timePart(iso) < timePart(ref)) return 'overdue';
      return 'today';
    }
    const d = new Date(today + 'T00:00:00');
    d.setDate(d.getDate() + 7);
    return day <= isoDay(d) ? 'week' : 'later';
  }

  /** Die nächste Erinnerung ab heute (ISO) oder null. */
  function nextReminder(reminders, now) {
    const today = datePart(now || nowIso());
    return (reminders || []).find(r => datePart(r) >= today) || null;
  }

  /** Kurztext für Listen, Export und Druck: «bis 6.11.2026», mit Erinnerungen «bis 6.11.2026, Erinnerung 30.10.2026». */
  function dueText(due, reminders) {
    if (!due) return '';
    const r = (reminders || []).map(formatDue);
    return t('bis {datum}', { datum: formatDue(due) }) + (r.length ? ', ' + tn('Erinnerung {daten}', 'Erinnerungen {daten}', r.length, { daten: r.join(', ') }) : '');
  }

  /** Überschrift einer Dringlichkeitsgruppe. */
  function urgencyLabel(key) {
    const labels = {
      overdue: t('Überfällig'), today: t('Heute'), week: t('Diese Woche'), later: t('Später'),
      none: t('Ohne Termin'), done: t('Erledigt'), answered: t('Beantwortet'),
    };
    return labels[key];
  }

  /** Text für ein Fälligkeits-Abzeichen, z. B. "überfällig · 4.10.2026, 14:30" oder "heute · 14:30". */
  function dueLabel(iso, now) {
    const u = urgency(iso, now);
    if (u === 'today') return t('heute') + ' · ' + (hasTime(iso) ? timePart(iso) : formatDue(iso));
    return (u === 'overdue' ? t('überfällig') + ' · ' : '') + formatDue(iso);
  }

  global.NoNotesDates = {
    splitDue, tail, toText, rewriteLegacy, hasLegacy, todayIso, nowIso, formatDue, toDate, isoDay, urgency, nextReminder, dueLabel, dueText,
    hasTime, datePart, timePart, pad, urgencyLabel, DUE_RE, TAIL_RE, DATE_SRC,
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- nonotes-editor/src/questions.js ---- */
/* NoNotes – Fragen, Entscheide und Antworten im Notiztext.
   Syntax: Eine Zeile, die mit "?" beginnt, ist eine Frage; eine Zeile, die mit "?!" beginnt, ein Entscheid. Dasselbe gilt in einer
   Liste ("- ?! Neues Tool kaufen?"). Beide dürfen am Zeilenende Termine tragen (">15.10.2026", siehe dates.js; mehrere: der späteste ist
   die Frist, die früheren sind Erinnerungen). Direkt darauf
   folgende Zeilen, die mit "!" oder "!!" beginnen (auch eingerückt), sind die Antwort beziehungsweise der getroffene Entscheid; die
   Zeile mit dem Öffner bestimmt die Art, der Antwortmarker ist nachsichtig. Bei einem Entscheid darf die erste Antwortzeile mit dem
   Datum beginnen ("!! 14.10.2026: Variante B"): es gilt als Tag des Entscheids.
   Mehrzeilig (v2.4.0): "?!```" (oder "?```") öffnet einen Block, eine Zeile "```" schliesst ihn. Der Rest der Öffnerzeile ist der Titel
   (mit Personen und Termin wie sonst), ohne ihn die erste Zeile im Block; die übrigen Zeilen sind die Beschreibung (Markdown). Im Block
   stehen einzeilige Unter-Einträge ("?! …", "? …", auch in Listen) mit ihren eigenen Antworten; Blöcke im Block gibt es nicht. Die
   Antwort des Blocks folgt direkt nach "```". Code im Block steht zwischen "~~~" oder beginnt mit "```sprache".
   In Listen (v2.6.0): "- ?!``` Titel" (auch "1.", "*", "+", in Unterlisten) öffnet denselben Block als Listenpunkt. Zum Block gehört
   alles bis zur Zeile "```", gleich wie eingerückt (nachsichtig; der Editor rückt auf den Text des Listenpunkts ein); die Antwort folgt
   nach "```", die Liste geht danach weiter.
   In Tabellen (v2.11.0): ein Teil eines Felds (Teile trennt "<br>"), der mit "?" oder "?!" beginnt, ist ein Eintrag; die Teile direkt
   danach, die mit "!" oder "!!" beginnen, sind seine Antwort ("| ?! Lieferant @anna<br>!! 14.10.2026: Müller |").
   "@kürzel" im Titel nennt, wer antworten oder entscheiden soll, "(@kürzel)" eine Person, die wahlweise dabei ist.
   Arten abschalten (v1.3.0): options.questionKinds = { questions: false } und/oder { decisions: false } (oder false für beide) lässt
   "? …" mit "! …" beziehungsweise "?! …" mit "!! …" (auch als Block, in Listen und in Tabellen) in parse, parseBlock und cellEntries
   nicht als Eintrag gelten; der Text bleibt, wie er ist. Ohne die Option gelten beide.
   Der Text bleibt die einzige Wahrheit; die Tabelle "questions" ist nur ein Index darüber. */
(function (global) {
  'use strict';

  /** Ausfüllbare Platzhalter (v2.12.0, placeholders.js): es zählt der Wert, offene als «[Name]»; die Zeilen bleiben, wie sie sind. */
  const flat = body => (global.NoNotesPlaceholders && body ? global.NoNotesPlaceholders.flatten(body) : body);

  const QUESTION_RE = /^\s*\?(!?)\s?(.*)$/;                          // Gruppe 1: "!" → Entscheid
  const LIST_RE = /^(\s*)((?:[-*+]|\d+[.)])\s+)\?(!?)\s?(.*)$/;     // "- ?! Text", "1. ? Text"
  const BLOCK_RE = /^(\s*)\?(!?)\s?```(.*)$/;                       // "?!``` Titel" öffnet einen Block
  const LIST_BLOCK_RE = /^(\s*)((?:[-*+]|\d+[.)])\s+)\?(!?)\s?```(.*)$/; // "- ?!``` Titel": derselbe Block als Listenpunkt
  const CLOSE_RE = /^\s*```\s*$/;                                   // "```" allein schliesst ihn
  const FENCE_RE = /^\s*(```|~~~)/;
  const ANSWER_RE = /^\s*(?:!!|!(?!\[))\s?(.*)$/;                   // "![" ist ein Bild, keine Antwort
  const FENCED_TEXT_RE = /^`{3}/;                                   // "?!```" ist nie ein einzeiliger Eintrag
  // "@kürzel" am Wortanfang: Buchstabe zuerst, dann Buchstaben, Ziffern, "_", "-" und "." (kein Datum, keine Mailadresse)
  const PERSON_RE = /(^|[\s(])(\(?)@(\p{L}[\p{L}\p{N}_.-]*)(\)?)/gu;
  const LEAD_DATE_RE = /^\s*(?:(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{4})-(\d{2})-(\d{2}))(?=$|\s|[:–—-])\s*(?:[:–—-]\s*)?/;

  /** Welche Arten gelten (v1.3.0): options.questionKinds ist true/false (beide) oder { questions, decisions } (je false schaltet ab,
   *  alles andere lässt die Art gelten). Ergebnis: { question, decision }. */
  function kindsOf(options) {
    const k = options && options.questionKinds;
    if (k === false) return { question: false, decision: false };
    if (!k || typeof k !== 'object') return { question: true, decision: true };
    return { question: k.questions !== false, decision: k.decisions !== false };
  }

  /** Gilt die Art des Eintrags (decision: true bei "?!")? kinds wie von kindsOf geliefert. */
  const allowed = (kinds, decision) => (decision ? kinds.decision : kinds.question);

  function normalize(text) {
    return text.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function validDate(y, m, d) {
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1000;
  }

  /** Personen im Text: [{ handle, optional }], jede nur einmal (Gross-/Kleinschreibung egal), in Reihenfolge. */
  function people(text) {
    const out = [];
    const seen = new Set();
    for (const m of String(text || '').matchAll(PERSON_RE)) {
      const handle = m[3].replace(/[.-]+$/, ''); // Satzzeichen am Ende gehören nicht dazu
      if (!handle) continue;
      const key = handle.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const optional = (m[1] === '(' || m[2] === '(') && m[4] === ')';
      out.push({ handle, optional });
    }
    return out;
  }

  /** Datum am Anfang der ersten Entscheidzeile: { decided: 'YYYY-MM-DD' | null, raw, text }. */
  function splitDecided(line) {
    const m = LEAD_DATE_RE.exec(line || '');
    if (m) {
      const y = Number(m[3] || m[4]);
      const mo = Number(m[2] || m[5]);
      const d = Number(m[1] || m[6]);
      if (validDate(y, mo, d)) {
        return { decided: `${y}-${pad(mo)}-${pad(d)}`, raw: m[0].trim().replace(/[\s:–—-]+$/, ''), text: line.slice(m[0].length) };
      }
    }
    return { decided: null, raw: null, text: line || '' };
  }

  /** Titel eines Eintrags: Text ohne Termine, Frist, Erinnerungen und genannte Personen. */
  function heading(kind, raw) {
    const D = global.NoNotesDates;
    const split = D ? D.splitDue(raw) : { text: String(raw).trim(), due: null, reminders: [] };
    return { kind, text: split.text, due: split.due, reminders: split.reminders, people: people(split.text) };
  }

  /** Antwortzeilen ab Zeile j (höchstens bis limit, exklusiv): { lines, end }. */
  function readAnswers(lines, j, limit) {
    const out = [];
    while (j < limit) {
      const a = ANSWER_RE.exec(lines[j]);
      if (!a) break;
      out.push(a[1]);
      j++;
    }
    return { lines: out, end: j };
  }

  /** Antwort und Tag des Entscheids aus den Antwortzeilen. */
  function answerOf(kind, answerLines) {
    let decided = null;
    let decidedRaw = null;
    const rows = answerLines.slice();
    if (kind === 'decision' && rows.length) {
      const first = splitDecided(rows[0]);
      decided = first.decided;
      decidedRaw = first.raw;
      rows[0] = first.text;
    }
    const answer = rows.map(l => l.trim()).join('\n').trim();
    return { answer: answer || null, decided: answer ? decided : null, decidedRaw: answer ? decidedRaw : null };
  }

  function leading(line) { return (/^\s*/.exec(line) || [''])[0]; }

  /** Einzeiliger Eintrag "? …" / "?! …" an Zeile i. */
  function lineEntry(lines, i, limit, kinds) {
    const m = QUESTION_RE.exec(lines[i]);
    if (!m || FENCED_TEXT_RE.test(m[2]) || (kinds && !allowed(kinds, !!m[1]))) return null;
    const head = heading(m[1] ? 'decision' : 'question', m[2]);
    if (!head.text) return null;
    const ans = readAnswers(lines, i + 1, limit);
    return Object.assign(head, answerOf(head.kind, ans.lines), { end: ans.end, answerStart: i + 1, indent: leading(lines[i]) });
  }

  /** Eintrag in einer Liste "- ? …" / "1. ?! …" an Zeile i; die Antwort steht eingerückt darunter. */
  function listEntry(lines, i, limit, kinds) {
    const m = LIST_RE.exec(lines[i]);
    if (!m || FENCED_TEXT_RE.test(m[4]) || (kinds && !allowed(kinds, !!m[3]))) return null;
    const head = heading(m[3] ? 'decision' : 'question', m[4]);
    if (!head.text) return null;
    const ans = readAnswers(lines, i + 1, limit);
    return Object.assign(head, answerOf(head.kind, ans.lines), { end: ans.end, answerStart: i + 1, indent: ' '.repeat(m[1].length + m[2].length), list: true });
  }

  /** Zeilen im Block (contentStart bis contentEnd), bei einem Block in einer Liste ohne die Einrückung des Listenpunkts (höchstens so
   *  viel, wie eine Zeile hat: eine Zeile ohne Einrückung gehört trotzdem dazu). Für Beschreibung, Vorschau und Export. */
  function contentLines(lines, qb) {
    const base = qb.list ? qb.indent.length : 0;
    return lines.slice(qb.contentStart, qb.contentEnd).map(l => l.slice(Math.min(base, leading(l).length)));
  }

  /** Beschreibung eines Blocks: gemeinsame Einrückung weg, Leerzeilen am Rand weg, mehrere Leerzeilen zu einer. */
  function tidy(rows) {
    const used = rows.filter(l => l.trim());
    if (!used.length) return null;
    const cut = Math.min(...used.map(l => leading(l).length));
    const out = [];
    for (const l of rows) {
      const line = l.trim() ? l.slice(cut).replace(/\s+$/, '') : '';
      if (!line && (!out.length || out[out.length - 1] === '')) continue;
      out.push(line);
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n') || null;
  }

  /** Einträge in den Feldern einer Tabellenzeile (Zeile L): je Feld die Teile "? …" / "?! …" mit den Antwort-Teilen danach.
   *  cell: { index (Feld), part (Teil des Eintrags), end (erster Teil nach der Antwort, exklusiv) }. */
  function cellEntries(line, cols, options) {
    const kinds = kindsOf(options);
    const tb = global.NoNotesTables;
    if (!tb) return [];
    const byCell = new Map();
    for (const p of tb.cellParts(line, cols)) {
      if (!byCell.has(p.cell)) byCell.set(p.cell, []);
      byCell.get(p.cell).push(p);
    }
    const out = [];
    for (const [cell, parts] of byCell) for (const e of entriesOfCell(cell, parts, kinds)) { delete e.line; out.push(e); }
    return out;
  }

  /** Einträge in einem Feld aus seinen Teilen ([{ text, line? }]; bei Tabellen mit Rahmen über mehrere Textzeilen): "? …" / "?! …" mit
   *  den Antwort-Teilen danach. cell: { index (das wievielte Feld seiner Textzeile), part, end }; line: Textzeile des Eintrags. */
  function entriesOfCell(cell, parts, kinds) {
    const out = [];
    const unescape = t => t.replace(/\\\|/g, '|'); // "\|" im Feld ist ein "|"
    for (let k = 0; k < parts.length; k++) {
      const m = QUESTION_RE.exec(parts[k].text);
      if (!m || FENCED_TEXT_RE.test(m[2]) || (kinds && !allowed(kinds, !!m[1]))) continue;
      const head = heading(m[1] ? 'decision' : 'question', unescape(m[2]));
      if (!head.text) continue;
      let j = k + 1;
      const answers = [];
      for (; j < parts.length; j++) {
        const a = ANSWER_RE.exec(parts[j].text);
        if (!a) break;
        answers.push(unescape(a[1]));
      }
      out.push(Object.assign(head, answerOf(head.kind, answers), { cell: { index: cell, part: k, end: j }, line: parts[k].line }));
      k = j - 1;
    }
    return out;
  }

  /** Zeile des Endes eines Blocks, der in Zeile i öffnet: die erste Zeile "```" ausserhalb eines Codes im Block ("~~~" oder
   *  "```sprache" bis zur nächsten Zeile mit demselben Zeichen); lines.length, wenn der Block nicht geschlossen ist. */
  function blockClose(lines, i) {
    let j = i + 1;
    let inner = null;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (inner) { if (l.trim().startsWith(inner)) inner = null; continue; }
      if (CLOSE_RE.test(l)) break;
      const f = FENCE_RE.exec(l);
      if (f) inner = f[1];
    }
    return j;
  }

  /** Öffnet in Zeile i ein Block einer abgeschalteten Art (v1.3.0)? Dann { close } mit der Zeile "```" am Ende (null, wenn nicht
   *  geschlossen): derselbe Umfang wie mit der Art an, damit die Vorschau die Zeilen dazwischen als gewöhnlichen Text zeichnen und die
   *  Schlusszeile weglassen kann. options.list: auch "- ?!``` …"; sonst null. */
  function disabledBlock(lines, i, options) {
    const o = options || {};
    const kinds = kindsOf(o);
    let decision = null;
    let m = BLOCK_RE.exec(lines[i] || '');
    if (m) decision = !!m[2];
    else if (o.list && (m = LIST_BLOCK_RE.exec(lines[i] || ''))) decision = !!m[3];
    if (decision == null || allowed(kinds, decision)) return null;
    const j = blockClose(lines, i);
    return { close: j < lines.length ? j : null };
  }

  /** Mehrzeiliger Eintrag "?!``` Titel" … "```" an Zeile i, samt Unter-Einträgen und der Antwort nach dem Block; mit list auch als
   *  Listenpunkt ("- ?!``` Titel", dann list: true und die Einrückung des Texts im Listenpunkt für die Antwort). */
  function blockEntry(lines, i, list, kinds) {
    let m = BLOCK_RE.exec(lines[i]);
    let indent = m ? m[1] : '';
    let inList = false;
    if (!m && list) {
      const l = LIST_BLOCK_RE.exec(lines[i]);
      if (l) { m = [l[0], l[1], l[3], l[4]]; indent = ' '.repeat(l[1].length + l[2].length); inList = true; }
    }
    if (!m || (kinds && !allowed(kinds, !!m[2]))) return null;
    const kind = m[2] ? 'decision' : 'question';
    let j = blockClose(lines, i);
    let inner = null;
    const closed = j < lines.length;
    const contentStart = i + 1;
    const contentEnd = j;
    // Unter-Einträge, einzeilig oder in Listen, ausserhalb von Code
    const children = [];
    const taken = new Set();
    inner = null;
    for (let k = contentStart; k < contentEnd; k++) {
      const l = lines[k];
      if (inner) { if (l.trim().startsWith(inner)) inner = null; continue; }
      const f = FENCE_RE.exec(l);
      if (f) { inner = f[1]; continue; }
      const c = lineEntry(lines, k, contentEnd, kinds) || listEntry(lines, k, contentEnd, kinds);
      if (!c) continue;
      c.lineIndex = k;
      children.push(c);
      for (let x = k; x < c.end; x++) taken.add(x);
      k = c.end - 1;
    }
    // Titel: Rest der Öffnerzeile, sonst die erste Textzeile im Block (ohne "#")
    let raw = m[3];
    let titleLine = null;
    if (!raw.trim()) {
      for (let k = contentStart; k < contentEnd; k++) {
        if (taken.has(k) || !lines[k].trim()) continue;
        if (FENCE_RE.test(lines[k])) break;
        titleLine = k;
        raw = lines[k].replace(/^\s*#{1,6}\s+/, '');
        break;
      }
    }
    const head = heading(kind, raw);
    const body = contentLines(lines, { list: inList, indent, contentStart, contentEnd });
    const rest = body.map((l, x) => (taken.has(contentStart + x) || contentStart + x === titleLine ? '' : l));
    const ans = closed ? readAnswers(lines, j + 1, lines.length) : { lines: [], end: lines.length };
    return Object.assign(head, answerOf(kind, ans.lines), {
      end: ans.end, answerStart: closed ? j + 1 : lines.length, indent,
      block: true, closed, contentStart, contentEnd, titleLine, details: tidy(rest), children, list: inList,
    });
  }

  /** Liest ab Zeile i eine Frage oder einen Entscheid samt Antwortzeilen; null, wenn dort keine steht.
   *  Ergebnis: { kind, text, due, reminders, people, answer, decided, decidedRaw, end, answerStart, indent } – end ist die erste Zeile danach
   *  (exklusiv). Ein Block hat dazu block: true, closed, contentStart, contentEnd (exklusiv), titleLine (oder null), details
   *  (Beschreibung ohne Unter-Einträge, oder null) und children (die Unter-Einträge mit lineIndex); sein Titel kann leer sein.
   *  options.list: auch "- ? …" und "- ?!``` …" (dann list: true); options.inner: keine Blöcke (im Block selbst);
   *  options.questionKinds (v1.3.0): abgeschaltete Arten sind keine Einträge (null). */
  function parseBlock(lines, i, options) {
    const o = options || {};
    const kinds = kindsOf(o);
    if (!kinds.question && !kinds.decision) return null;
    if (!o.inner) {
      const b = blockEntry(lines, i, !!o.list, kinds);
      if (b) return b;
    }
    if (o.list) {
      const l = listEntry(lines, i, lines.length, kinds);
      if (l) return l;
    }
    return lineEntry(lines, i, lines.length, kinds);
  }

  /** Zerlegt einen Notiztext in Fragen und Entscheide mit optionaler Antwort, in der Reihenfolge des Texts. Unter-Einträge eines
   *  Blocks folgen ihm und tragen in parent dessen Stelle in der Liste. Code (``` und ~~~) zählt nicht, wie in der Vorschau.
   *  options.questionKinds (v1.3.0): { questions, decisions } wie in kindsOf; abgeschaltete Arten fehlen in der Liste. */
  function parse(body, options) {
    const kinds = kindsOf(options);
    const lines = (flat(body) || '').split('\n');
    const result = [];
    const push = (b, lineIndex, parent) => {
      result.push({
        kind: b.kind,
        text: b.text,
        norm: normalize(b.text),
        due: b.due,
        reminders: b.reminders || [],
        people: b.people,
        answer: b.answer,
        decided: b.decided,
        decidedRaw: b.decidedRaw,
        lineIndex,
        answerStart: b.answerStart,
        answerEnd: b.end, // exklusiv
        indent: b.indent || '',
        block: !!b.block,
        closed: b.block ? b.closed : true,
        details: b.details || null,
        list: !!b.list,
        cell: b.cell || null,
        parent,
      });
      return result.length - 1;
    };
    const tb = global.NoNotesTables;
    let fence = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (fence) { if (line.trim().startsWith(fence)) fence = null; continue; }
      const b = parseBlock(lines, i, { list: true, questionKinds: options && options.questionKinds });
      if (b) {
        const own = b.text ? push(b, i, null) : null;
        if (b.block) for (const c of b.children) push(c, c.lineIndex, own);
        i = b.end - 1;
        continue;
      }
      const table = tb && (tb.isTableLine ? tb.isTableLine(line) : tb.isRow(line)) ? tb.parseAt(lines, i) : null;
      if (table) {
        // Einträge in den Feldern (nicht in der Titelzeile); bei Tabellen mit Rahmen darf die Antwort in der nächsten Textzeile stehen
        for (const cell of tb.cellsOf(table, lines)) {
          if (cell.r === 'h') continue;
          for (const e of entriesOfCell(cell.index, cell.parts, kinds)) {
            const L = e.line;
            delete e.line;
            push(Object.assign(e, { answerStart: L + 1, end: L + 1, indent: '' }), L, null);
          }
        }
        i = table.end - 1;
        continue;
      }
      const f = FENCE_RE.exec(line);
      if (f) fence = f[1];
    }
    return result;
  }

  /** Schreibt die Antwort (Frage: "!"-Zeilen) oder den Entscheid ("!!"-Zeilen, die erste mit Datum) unter den Eintrag.
   *  options.decided: Datum, wie es im Text stehen soll (zum Beispiel "14.10.2026"); fehlt es, bleibt das Datum aus dem
   *  Text, sonst gilt heute. Leerer Text entfernt die Antwort. */
  function writeAnswer(body, question, answerText, options) {
    if (question.cell) return writeCellAnswer(body, question, answerText, options);
    const lines = (body || '').split('\n');
    const decision = question.kind === 'decision';
    const marker = (question.indent || '') + (decision ? '!! ' : '! '); // eingerückt wie der Eintrag (in Listen unter dessen Text)
    const answerLines = (answerText || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => marker + l);
    if (decision && answerLines.length) answerLines[0] = marker + decidedText(question, options) + ': ' + answerLines[0].slice(marker.length);
    // Ein Block ohne "```" am Ende bekommt es vor der Antwort, sonst stünde sie im Block
    if (question.block && question.closed === false && answerLines.length) answerLines.unshift((question.indent || '') + '```');
    lines.splice(question.answerStart, question.answerEnd - question.answerStart, ...answerLines);
    return lines.join('\n');
  }

  /** Datum eines Entscheids, wie es im Text stehen soll: options.decided, sonst das aus dem Text, sonst heute. */
  function decidedText(question, options) {
    const wanted = options && typeof options.decided === 'string' ? splitDecided(options.decided) : { decided: null };
    return wanted.decided ? wanted.raw : question.decidedRaw || (global.NoNotesDates ? global.NoNotesDates.todayIso() : new Date().toISOString().slice(0, 10));
  }

  /** Antwort eines Eintrags in einem Tabellenfeld: die Antwort-Teile nach dem Eintrag werden ersetzt ("<br>! …", bei einem Entscheid
   *  "<br>!! Datum: …"), ein "|" in der Antwort wird zu "\|"; danach wird die Tabelle neu ausgerichtet. */
  function writeCellAnswer(body, question, answerText, options) {
    const tb = global.NoNotesTables;
    if (!tb) return body;
    const decision = question.kind === 'decision';
    const rows = (answerText || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => l.replace(/(^|[^\\])\|/g, '$1\\|'));
    if (decision && rows.length) rows[0] = decidedText(question, options) + ': ' + rows[0];
    // bei Tabellen mit Rahmen kommt jede Antwortzeile in eine eigene Textzeile des Felds (editCell richtet aus)
    const next = tb.editCell(body || '', question.lineIndex, question.cell.index, text => {
      const parts = tb.splitParts(text).map(p => p.text);
      return [...parts.slice(0, question.cell.part + 1), ...rows.map(r => (decision ? '!! ' : '! ') + r), ...parts.slice(question.cell.end)].join('<br>');
    });
    return next == null ? body : next;
  }

  /** Findet im Text den Eintrag, der zu einer Indexzeile passt: zuerst über die gemerkte Zeile, sonst über den
   *  normalisierten Text (gleicher Art). */
  function locate(body, row) {
    const parsed = parse(body);
    const kind = row.kind || 'question';
    let q = parsed.find(p => p.kind === kind && p.lineIndex === row.line_no && p.norm === row.norm);
    if (!q) q = parsed.find(p => p.kind === kind && p.norm === row.norm);
    return q || null;
  }

  /** Ordnet Indexzeilen (wie listQuestions sie liefert) so, dass Unter-Einträge direkt unter ihrem Block stehen, wenn er in derselben
   *  Liste ist, in der Reihenfolge des Texts: [{ row, nested }]. Die übrige Reihenfolge bleibt; ein Unter-Eintrag ohne seinen Block
   *  steht für sich (nested: false). */
  function nest(rows) {
    const ids = new Set(rows.map(r => r.id));
    const inside = r => r.parent_id != null && ids.has(r.parent_id);
    const kids = new Map();
    for (const r of rows) {
      if (!inside(r)) continue;
      if (!kids.has(r.parent_id)) kids.set(r.parent_id, []);
      kids.get(r.parent_id).push(r);
    }
    const out = [];
    for (const r of rows) {
      if (inside(r)) continue;
      out.push({ row: r, nested: false });
      for (const c of (kids.get(r.id) || []).sort((x, y) => x.line_no - y.line_no)) out.push({ row: c, nested: true });
    }
    return out;
  }

  /** Schaltet das Präfix einer Zeile um ("?", "?!" oder "!"). Gibt neuen Text und Cursorposition zurück. */
  function toggleLinePrefix(body, caret, prefix) {
    const text = body || '';
    const start = text.lastIndexOf('\n', caret - 1) + 1;
    let end = text.indexOf('\n', caret);
    if (end < 0) end = text.length;
    const line = text.slice(start, end);
    const RES = { '?': /^(\s*)\?(?!!)\s?/, '?!': /^(\s*)\?!\s?/, '!': /^(\s*)!(?!\[)!?\s?/ };
    const re = RES[prefix] || RES['!'];
    const others = Object.keys(RES).filter(k => k !== prefix).map(k => RES[k]);
    let newLine;
    if (re.test(line)) {
      newLine = line.replace(re, '$1');
    } else {
      const other = others.find(o => o.test(line));
      newLine = other ? line.replace(other, '$1' + prefix + ' ') : line.replace(/^(\s*)/, '$1' + prefix + ' ');
    }
    const delta = newLine.length - line.length;
    return {
      body: text.slice(0, start) + newLine + text.slice(end),
      caret: Math.max(start, caret + delta),
    };
  }

  /** Zeichenposition des Zeilenanfangs einer Zeile. */
  function offsetOfLine(body, lineIndex) {
    const lines = (body || '').split('\n');
    let offset = 0;
    for (let i = 0; i < lineIndex && i < lines.length; i++) offset += lines[i].length + 1;
    return offset;
  }

  global.NoNotesQuestions = { kindsOf, disabledBlock, parse, parseBlock, cellEntries, contentLines, nest, people, splitDecided, normalize, writeAnswer, locate, toggleLinePrefix, offsetOfLine, PERSON_RE, QUESTION_RE, ANSWER_RE };
})(window);

/* ---- nonotes-editor/src/mentions.js ---- */
/* NoNotes – Vorschläge für "@kürzel" (Personen) beim Schreiben.
   Wer Personen kennt, meldet einen Lieferanten: NoNotesMentions.provide(async prefix => [{ handle, name }]).
   Die lokale Version liefert die Kürzel, die in der Datei schon vorkommen; eine Ausprägung mit Konten kann die
   Mitglieder liefern, eine Erweiterung über ctx.people.provide(). Mehrere Lieferanten werden zusammengeführt,
   jedes Kürzel erscheint einmal. Keine DOM-Abhängigkeit. */
(function (global) {
  'use strict';

  // Übersetzung nur, wenn das Label-Modul (labels.js) geladen ist (die Datei läuft auch ohne Browser).
  const t = key => (global.NoNotesEditorLabels ? global.NoNotesEditorLabels.t(key) : key); // i18n-dynamic

  const providers = new Map();
  let seq = 0;

  /** Meldet einen Lieferanten an; die Rückgabe meldet ihn wieder ab. */
  function provide(fn) {
    if (typeof fn !== 'function') throw new Error(t('provide braucht eine Funktion'));
    const id = ++seq;
    providers.set(id, fn);
    return () => { providers.delete(id); };
  }

  function normalize(item) {
    if (typeof item === 'string') return { handle: item, name: '' };
    if (item && typeof item.handle === 'string') return { handle: item.handle, name: typeof item.name === 'string' ? item.name : '' };
    return null;
  }

  /** Vorschläge zu einem begonnenen Kürzel (ohne @): passende Kürzel oder Namen, zuerst die, die so beginnen. */
  async function suggest(prefix, limit) {
    const p = String(prefix || '').trim().toLowerCase();
    const out = [];
    const seen = new Set();
    for (const fn of [...providers.values()]) {
      let items;
      try { items = await fn(p); } catch (e) { continue; } // ein Lieferant, der scheitert, nimmt den anderen nichts
      for (const raw of Array.isArray(items) ? items : []) {
        const it = normalize(raw);
        if (!it || !it.handle.trim()) continue;
        const handle = it.handle.trim().replace(/^@/, '');
        const key = handle.toLowerCase();
        if (seen.has(key)) continue;
        if (p && !key.includes(p) && !it.name.toLowerCase().includes(p)) continue;
        seen.add(key);
        out.push({ handle, name: it.name.trim() });
      }
    }
    const rank = it => (it.handle.toLowerCase().startsWith(p) ? 0 : it.name.toLowerCase().startsWith(p) ? 1 : 2);
    out.sort((a, b) => rank(a) - rank(b) || a.handle.localeCompare(b.handle));
    return out.slice(0, limit || 8);
  }

  global.NoNotesMentions = { provide, suggest, count: () => providers.size };
})(window);

/* ---- nonotes-editor/src/tasks.js ---- */
/* NoNotes – Aufgaben im Notiztext.
   Syntax: Markdown-Checkbox "- [ ] Text" (offen) bzw. "- [x] Text" (erledigt), optional mit
   Termin am Zeilenende: ">15.10.2026" oder ">2026-10-15" (siehe dates.js); mehrere Termine: der späteste ist die Frist (due), die
   früheren sind Erinnerungen (reminders, seit v3.0.0). Der Text bleibt die einzige Wahrheit; die Tabelle "tasks" ist ein Index darüber.
   Unteraufgaben: Eine Checkbox-Zeile, die tiefer eingerückt direkt unter einer Aufgabe steht, gehört
   zu ihr (beliebig tief). Eine Zeile ohne Kästchen, die nicht tiefer eingerückt ist, beendet den
   Teilbaum; Leerzeilen und tiefer eingerückter Text tun das nicht. Eine Aufgabe lässt sich erst
   abschliessen, wenn alle Unteraufgaben erledigt sind.
   Personen (v2.11.0): "@kürzel" im Text ist verantwortlich, "(@kürzel)" beteiligt, wie bei Fragen (questions.js). Eine Unteraufgabe
   ohne eigene Person gehört den Personen ihrer Hauptaufgabe (inherited: true).
   In Tabellen (v2.11.0): ein Teil eines Felds "[ ] Text" (Teile trennt "<br>") ist eine Aufgabe; mehrere in einer Zeile unterscheidet
   slot (die wievielte Aufgabe der Zeile). Sie haben keine Unteraufgaben. */
(function (global) {
  'use strict';

  /** Ausfüllbare Platzhalter (v2.12.0, placeholders.js): es zählt der Wert, offene als «[Name]»; die Zeilen bleiben, wie sie sind. */
  const flat = body => (global.NoNotesPlaceholders && body ? global.NoNotesPlaceholders.flatten(body) : body);

  // Texte über das Label-Modul des Pakets (labels.js, wird zuerst geladen); der Gastgeber kann jeden Text ersetzen.
  const { t, tn } = global.NoNotesEditorLabels;

  const TASK_RE = /^(\s*)([-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/;
  const CELL_TASK_RE = /^\[([ xX])\]\s+(.*)$/;
  const D = () => global.NoNotesDates;
  const Tb = () => global.NoNotesTables;

  /** Genannte Personen im Text einer Aufgabe (ohne Termin): [{ handle, optional }]. */
  function peopleIn(text) {
    const Q = global.NoNotesQuestions;
    return Q ? Q.people(text) : [];
  }

  /** Aufgaben in den Feldern einer Tabellenzeile, in der Reihenfolge der Felder und Teile: [{ done, text, due, reminders, from }]; from ist die
   *  Lage von "[" in der Zeile. Ohne Text (nur Termin) ist es keine Aufgabe. cols: nur so viele Felder wie die Tabelle Spalten hat. */
  function cellTasks(line, cols) {
    const tb = Tb();
    if (!tb) return [];
    const out = [];
    for (const p of tb.cellParts(line, cols)) {
      const m = CELL_TASK_RE.exec(p.text);
      if (!m) continue;
      const { text, due, reminders } = D().splitDue(m[2]);
      if (text) out.push({ done: m[1] !== ' ', text, due, reminders, from: p.from });
    }
    return out;
  }

  function normalize(text) {
    return text.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /** Breite der Einrückung; ein Tabulator zählt vier. */
  function indentOf(ws) {
    let n = 0;
    for (const c of ws) n += c === '\t' ? 4 : 1;
    return n;
  }

  /** Alle Aufgaben eines Notiztexts, mit Einrückung, Tiefe und Verweis auf die Hauptaufgabe
   *  (parent = Index in der Ergebnisliste, -1 ohne Hauptaufgabe). */
  function parse(body) {
    const lines = (flat(body) || '').split('\n');
    const out = [];
    const stack = []; // offene Hauptaufgaben: { indent, index }
    const tb = Tb();
    const code = tb ? tb.codeMask(lines) : null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const table = tb && !code[i] && (tb.isTableLine ? tb.isTableLine(line) : tb.isRow(line)) ? tb.parseAt(lines, i) : null;
      if (table) {
        stack.length = 0; // eine Tabelle beendet jede Liste darüber
        // Aufgaben in den Feldern (nicht in der Titelzeile); slot zählt je Textzeile von links nach rechts, wie cellTasks(Zeile)
        const slots = new Map();
        for (const cell of tb.cellsOf(table, lines)) {
          if (cell.r === 'h') continue;
          for (const p of cell.parts) {
            const m = CELL_TASK_RE.exec(p.text);
            if (!m) continue;
            const { text, due, reminders } = D().splitDue(m[2]);
            if (!text) continue;
            const slot = slots.get(p.line) || 0;
            slots.set(p.line, slot + 1);
            out.push({ text, norm: normalize(text), done: m[1] !== ' ', due, reminders, lineIndex: p.line, slot, cell: true, indent: 0, parent: -1, depth: 0, people: peopleIn(text) });
          }
        }
        i = table.end - 1;
        continue;
      }
      const m = TASK_RE.exec(line);
      const indent = indentOf(m ? m[1] : /^\s*/.exec(line)[0]);
      if (!m || !D().splitDue(m[4]).text) {
        if (line.trim()) while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
        continue;
      }
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      const { text, due, reminders } = D().splitDue(m[4]);
      const parent = stack.length ? stack[stack.length - 1].index : -1;
      let people = peopleIn(text);
      if (!people.length && parent >= 0) people = out[parent].people.map(p => ({ handle: p.handle, optional: p.optional, inherited: true }));
      out.push({ text, norm: normalize(text), done: m[3] !== ' ', due, reminders, lineIndex: i, indent, parent, depth: stack.length, people });
      stack.push({ indent, index: out.length - 1 });
    }
    return out;
  }

  /** Indizes aller Unteraufgaben (jeder Tiefe) der Aufgabe an Position idx in der Ergebnisliste von parse. */
  function descendantIndexes(parsed, idx) {
    const found = [];
    for (let k = idx + 1; k < parsed.length; k++) {
      let p = parsed[k].parent;
      while (p > idx) p = parsed[p].parent;
      if (p !== idx) break; // der Teilbaum ist zusammenhängend
      found.push(k);
    }
    return found;
  }

  /** Indizes aller übergeordneten Aufgaben, von der nächsten bis zur obersten. */
  function ancestorIndexes(parsed, idx) {
    const found = [];
    for (let p = parsed[idx].parent; p >= 0; p = parsed[p].parent) found.push(p);
    return found;
  }

  /** Stelle der Aufgabe in parse(): über die Zeile, in einer Tabellenzeile dazu slot (ohne slot die erste der Zeile). */
  function indexOfLine(parsed, lineIndex, slot) {
    return parsed.findIndex(p => p.lineIndex === lineIndex && (slot == null || p.slot == null || p.slot === slot));
  }

  /** Kästchen einer Aufgabe setzen: in einer Liste das erste "[ ]" der Zeile, in einer Tabelle das der slot-ten Aufgabe der Zeile. */
  function mark(lines, task, done) {
    const line = lines[task.lineIndex];
    if (line == null) return;
    if (task.cell) {
      const c = cellTasks(line)[task.slot];
      if (c) lines[task.lineIndex] = line.slice(0, c.from + 1) + (done ? 'x' : ' ') + line.slice(c.from + 2);
    } else if (TASK_RE.test(line)) {
      lines[task.lineIndex] = line.replace(/\[([ xX])\]/, done ? '[x]' : '[ ]');
    }
  }

  /** Hinweistext, wenn eine Aufgabe wegen offener Unteraufgaben nicht abgeschlossen werden kann. */
  function openMessage(n) {
    return tn('{n} Unteraufgabe ist noch offen', '{n} Unteraufgaben sind noch offen', n);
  }

  /** Anzahl noch offener Unteraufgaben der Aufgabe in dieser Zeile (slot: in einer Tabellenzeile die wievielte Aufgabe). */
  function openSubtasks(body, lineIndex, slot) {
    const parsed = parse(body);
    const idx = indexOfLine(parsed, lineIndex, slot);
    if (idx < 0) return 0;
    return descendantIndexes(parsed, idx).filter(k => !parsed[k].done).length;
  }

  function setTasks(body, tasks, done) {
    const lines = (body || '').split('\n');
    for (const task of tasks) mark(lines, task, done);
    return lines.join('\n');
  }

  /** Schliesst die Aufgabe und alle ihre Unteraufgaben ab. */
  function completeTree(body, lineIndex, slot) {
    const parsed = parse(body);
    const idx = indexOfLine(parsed, lineIndex, slot);
    if (idx < 0) return body;
    return setTasks(body, [idx, ...descendantIndexes(parsed, idx)].map(k => parsed[k]), true);
  }

  /** Öffnet die Aufgabe wieder und mit ihr alle erledigten übergeordneten Aufgaben. Unteraufgaben bleiben. */
  function reopen(body, lineIndex, slot) {
    const parsed = parse(body);
    const idx = indexOfLine(parsed, lineIndex, slot);
    if (idx < 0) return body;
    return setTasks(body, [idx, ...ancestorIndexes(parsed, idx)].map(k => parsed[k]), false);
  }

  /** Doppelklick: Ist im Teilbaum etwas offen, wird alles abgeschlossen, sonst die Aufgabe wieder geöffnet.
   *  Gibt { body, action: 'completed' | 'reopened' } zurück. */
  function doubleClick(body, lineIndex, slot) {
    const parsed = parse(body);
    const idx = indexOfLine(parsed, lineIndex, slot);
    if (idx < 0) return { body, action: null };
    const anythingOpen = !parsed[idx].done || descendantIndexes(parsed, idx).some(k => !parsed[k].done);
    return anythingOpen ? { body: completeTree(body, lineIndex, slot), action: 'completed' } : { body: reopen(body, lineIndex, slot), action: 'reopened' };
  }

  /** Setzt das Kästchen einer Aufgabe auf erledigt/offen (slot: in einer Tabellenzeile die wievielte Aufgabe der Zeile). */
  function setDone(body, lineIndex, done, slot) {
    const lines = (body || '').split('\n');
    if (lines[lineIndex] == null) return body;
    if (slot != null) {
      const task = parse(body).find(p => p.lineIndex === lineIndex && p.slot === slot);
      if (!task) return body;
      mark(lines, task, done);
    } else {
      mark(lines, { lineIndex }, done);
    }
    return lines.join('\n');
  }

  /** Findet die Aufgabe zu einem Indexeintrag: zuerst über die Zeile, sonst über den Text. */
  function locate(body, row) {
    const parsed = parse(body);
    let found = parsed.find(p => p.lineIndex === row.line_no && p.norm === row.norm);
    if (!found) found = parsed.find(p => p.norm === row.norm);
    return found || null;
  }

  const splitDue = raw => D().splitDue(raw);
  const todayIso = () => D().todayIso();
  const formatDue = iso => D().formatDue(iso);
  const urgency = (iso, today) => D().urgency(iso, today);

  global.NoNotesTasks = {
    parse, setDone, locate, splitDue, normalize, todayIso, formatDue, urgency, TASK_RE, CELL_TASK_RE, cellTasks,
    descendantIndexes, ancestorIndexes, openSubtasks, openMessage, completeTree, reopen, doubleClick,
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- nonotes-editor/src/embeds.js ---- */
/* NoNotes – Videos von grossen Anbietern einbetten (YouTube, Vimeo, Dailymotion).
   Reine Funktionen ohne Datenzugriff und ohne Netz. Aus einer Internetadresse wird – nur wenn Host und Kennung genau zu einem Anbieter
   der Liste passen – eine Beschreibung: Anbieter, Kennung, Adresse zum Ansehen und Adresse zum Einbetten. Alles andere (fremde Hosts,
   Ähnlichkeiten wie youtube.com.boese.example, Adressen mit Zugangsdaten, Kennungen ausser Muster) ergibt null und bleibt ein normaler Link.
   Die Adressen zum Einbetten werden aus festen Bausteinen und der geprüften Kennung gebaut, nie aus Teilen der Eingabe.

   parse(url)    → { provider, name, id, watchUrl, embedUrl } | null
   frameHosts()  → Liste der Hosts, die ein Schutzkopf (frame-src) für das Einbetten zulassen muss
   providers     → Namen der Anbieter

   Ergänzen: eine Funktion in PARSERS und die Hosts in FRAME_HOSTS; Tests in test/engine.cjs (und in NoNotes test/extend.cjs). */
(function (global) {
  'use strict';

  const NAMES = { youtube: 'YouTube', vimeo: 'Vimeo', dailymotion: 'Dailymotion' }; // i18n-ignore: Markennamen

  // Hosts, die der Schutzkopf der Seite für Rahmen zulassen muss (frame-src). Dailymotion leitet auf geo.dailymotion.com weiter.
  const FRAME_HOSTS = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://www.dailymotion.com', 'https://geo.dailymotion.com'];

  /** Zeitangabe wie 90, 1m30s oder 1h2m3s in Sekunden (0 bis 12 Stunden), sonst 0. */
  function seconds(value) {
    const v = String(value || '').trim().toLowerCase();
    let total = 0;
    if (/^\d{1,6}s?$/.test(v)) total = parseInt(v, 10);
    else {
      const m = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/.exec(v);
      if (!m || !v) return 0;
      total = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    }
    return total > 0 && total <= 12 * 3600 ? total : 0;
  }

  function parseYouTube(u) {
    const host = u.hostname;
    let id = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com' || host === 'www.youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else { const m = /^\/(?:embed|shorts|live|v)\/([^/?#]+)\/?$/.exec(u.pathname); if (m) id = m[1]; }
    } else return null;
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) return null;
    const start = seconds(u.searchParams.get('t') || u.searchParams.get('start'));
    return {
      id,
      watchUrl: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ''}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0${start ? `&start=${start}` : ''}`,
    };
  }

  function parseVimeo(u) {
    const host = u.hostname;
    let id = null;
    let hash = null;
    if (host === 'vimeo.com' || host === 'www.vimeo.com') {
      const m = /^\/(\d{6,12})(?:\/([0-9a-f]{6,16}))?\/?$/.exec(u.pathname);
      if (m) { id = m[1]; hash = m[2] || null; }
    } else if (host === 'player.vimeo.com') {
      const m = /^\/video\/(\d{6,12})\/?$/.exec(u.pathname);
      if (m) { id = m[1]; const h = u.searchParams.get('h'); hash = /^[0-9a-f]{6,16}$/.test(h || '') ? h : null; }
    } else return null;
    if (!id) return null;
    return {
      id,
      watchUrl: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`,
      embedUrl: `https://player.vimeo.com/video/${id}?dnt=1${hash ? `&h=${hash}` : ''}`,
    };
  }

  function parseDailymotion(u) {
    const host = u.hostname;
    let id = null;
    if (host === 'dai.ly') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'dailymotion.com' || host === 'www.dailymotion.com') {
      const m = /^\/(?:embed\/)?video\/([^/?#]+)\/?$/.exec(u.pathname);
      if (m) id = m[1].split('_')[0]; // ältere Adressen: x7abc12_titel
    } else return null;
    if (!/^[a-z0-9]{5,12}$/i.test(id || '')) return null;
    return {
      id,
      watchUrl: `https://www.dailymotion.com/video/${id}`,
      embedUrl: `https://www.dailymotion.com/embed/video/${id}`,
    };
  }

  const PARSERS = { youtube: parseYouTube, vimeo: parseVimeo, dailymotion: parseDailymotion };

  /** Beschreibung eines Videos zu einer Adresse, oder null, wenn die Adresse zu keinem Anbieter der Liste passt. */
  function parse(url) {
    const text = String(url == null ? '' : url).trim();
    if (!text || text.length > 300 || /[\s<>"'`\\]/.test(text)) return null;
    let u;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : 'https://' + text); } catch (e) { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password || (u.port && u.port !== '80' && u.port !== '443')) return null;
    u.hostname = u.hostname.toLowerCase();
    for (const [provider, fn] of Object.entries(PARSERS)) {
      const r = fn(u);
      if (r) return Object.assign({ provider, name: NAMES[provider] }, r);
    }
    return null;
  }

  global.NoNotesEmbeds = { parse, frameHosts: () => FRAME_HOSTS.slice(), providers: Object.values(NAMES), seconds };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- nonotes-editor/src/tables.js ---- */
/* NoNotes – Tabellen (v2.10.0). Markdown-Tabellen wie bei GitHub: Zeilen beginnen mit «|», unter der Kopfzeile steht die
   Trennzeile («|---|:---:|», Doppelpunkte richten die Spalte aus). Eine leere Kopfzeile heisst: keine Titelzeile. Eine Zeile
   «<!-- tabelle: {…} -->» direkt über der Tabelle trägt ihr Format als JSON; andere Markdown-Programme blenden sie aus.
   Der Kern kennt «kopfspalte» (erste Spalte als Titel) und «hervorheben» (Titel im Ton der Hauptfarbe); Erweiterungen legen
   ihre Angaben unter ihrer Kennung ab (docs/PLUGINS.md in NoNotes). Was dort in «rows», «cols» und «cells» steht (Schlüssel «2», «h»
   für die Titelzeile, «2,1»), wandert beim Einfügen und Löschen von Zeilen und Spalten mit.
   Reine Funktionen ohne Datenzugriff: lesen (splitRow, parseAt, at), schreiben (format, insert) und die Schritte des Editors
   (Feld wechseln, Zeile anfügen, Zeilen und Spalten einfügen oder löschen, Titelzeile, Format). Jeder Schritt richtet die
   senkrechten Striche neu aus und liefert { text, selStart, selEnd } wie editing.js.

   Seit v3.3.0 auch Tabellen mit Rahmen («Grid Tables» wie bei Pandoc): Rahmen und Trennlinien aus «+» und «-», unter der Titelzeile
   «+===+»; jede Zeile der Tabelle steht zwischen zwei Trennlinien und darf mehrere Textzeilen haben, ein Feld kann sich über mehrere
   Spalten ziehen. Beide Arten liefern dasselbe Modell (kind 'pipe' oder 'grid'); siehe den Abschnitt «Tabellen mit Rahmen». */
(function (global) {
  'use strict';

  const META_RE = /^\s{0,3}<!--\s*(?:tabelle|table)\s*:\s*(\{.*\})\s*-->\s*$/i;
  const ROW_RE = /^\s{0,3}\|/;
  const DELIM_RE = /^\s*:?-+:?\s*$/;

  /** Felder einer Zeile mit ihrer Lage: [{ text, from, to }], text getrimmt und wie geschrieben, from/to die Lage dieses Texts
   *  in der Zeile. «\|» trennt nicht; was nach dem letzten «|» nur Leerraum ist, ist kein Feld. */
  function rowCells(line) {
    const s = String(line);
    let i = 0;
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] === '|') i++;
    const cells = [];
    const push = (a, b) => {
      while (a < b && /\s/.test(s[a])) a++;
      while (b > a && /\s/.test(s[b - 1])) b--;
      cells.push({ text: s.slice(a, b), from: a, to: b });
    };
    let start = i;
    for (; i < s.length; i++) {
      if (s[i] === '\\' && s[i + 1] === '|') { i++; continue; }
      if (s[i] === '|') { push(start, i); start = i + 1; }
    }
    if (s.slice(start).trim()) push(start, s.length);
    return cells;
  }

  /** Felder einer Zeile «| a | b |» → ['a', 'b'] (getrimmt, Text wie geschrieben); «\|» trennt nicht. */
  function splitRow(line) {
    return rowCells(line).map(c => c.text);
  }

  // ---------- Teile eines Felds (v2.11.0): «<br>» trennt Zeilen in einem Feld ----------

  const BR_RE = /<br\s*\/?>/gi;

  /** Teile eines Feldtexts, getrennt durch «<br>»: [{ text, from, to }] (getrimmt, Lage im Feldtext). */
  function splitParts(text) {
    const s = String(text);
    const out = [];
    const push = (a, b) => {
      while (a < b && /\s/.test(s[a])) a++;
      while (b > a && /\s/.test(s[b - 1])) b--;
      out.push({ text: s.slice(a, b), from: a, to: b });
    };
    let start = 0;
    BR_RE.lastIndex = 0;
    for (let m; (m = BR_RE.exec(s));) { push(start, m.index); start = m.index + m[0].length; }
    push(start, s.length);
    return out;
  }

  /** Alle Teile aller Felder einer Zeile: [{ cell, part, text, from }] mit from als Lage in der Zeile. Für Aufgaben, Fragen und
   *  Entscheide in Feldern (tasks.js, questions.js); höchstens cols Felder, wenn angegeben. */
  function cellParts(line, cols) {
    const out = [];
    rowCells(line).forEach((c, ci) => {
      if (cols != null && ci >= cols) return;
      splitParts(c.text).forEach((p, k) => out.push({ cell: ci, part: k, text: p.text, from: c.from + p.from }));
    });
    return out;
  }

  const isRow = line => ROW_RE.test(String(line || ''));
  const FENCE_RE = /^\s*(`{3,}|~{3,})(.*)$/;
  const BLOCK_OPEN_RE = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?\?!?\s?```/;

  /** Für jede Zeile: steht sie in einem Codeblock («```»/«~~~»)? Dort ist «|» nur Text. Blöcke «?!``` …» bis «```» sind kein Code. */
  function codeMask(lines) {
    const mask = new Array(lines.length);
    let fence = null, block = false;
    for (let k = 0; k < lines.length; k++) {
      mask[k] = !!fence;
      const s = lines[k];
      const m = FENCE_RE.exec(s);
      if (fence) { if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null; continue; }
      if (BLOCK_OPEN_RE.test(s)) { block = true; continue; }
      if (block && /^\s*```\s*$/.test(s)) { block = false; continue; }
      if (m) fence = m[1];
    }
    return mask;
  }

  /** Steht Zeile L in einem Codeblock? */
  function inCode(lines, L) {
    return !!codeMask(lines.slice(0, L + 1))[L];
  }
  function isDelimiter(line) {
    if (!isRow(line)) return false;
    const cells = splitRow(line);
    return cells.length > 0 && cells.every(c => DELIM_RE.test(c));
  }
  const alignOf = c => { const l = c.startsWith(':'), r = c.endsWith(':'); return l && r ? 'center' : r ? 'right' : l ? 'left' : null; };

  /** Format aus der Zeile «<!-- tabelle: {…} -->» (oder null, wenn die Zeile keine gültige ist). */
  function readMeta(line) {
    const m = META_RE.exec(String(line || ''));
    if (!m) return null;
    try {
      const v = JSON.parse(m[1]);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    } catch (e) { return null; }
  }

  /** Tabelle mit der Kopfzeile in lines[i]: { start (erste Zeile, mit Format-Zeile), head, end (exklusiv), meta, metaLine,
   *  header (Felder oder null bei leerer Kopfzeile), align, rows, cols } oder null. */
  function parseAt(lines, i, hint) {
    if (isBorder(lines[i])) return parseGrid(lines, i, hint);
    if (!isRow(lines[i]) || !isDelimiter(lines[i + 1])) return null;
    const head = splitRow(lines[i]);
    const delim = splitRow(lines[i + 1]);
    if (head.length !== delim.length) return null;
    const cols = delim.length;
    const fit = cells => { const c = cells.slice(0, cols); while (c.length < cols) c.push(''); return c; };
    const rows = [];
    let j = i + 2;
    while (j < lines.length && isRow(lines[j]) && !isDelimiter(lines[j])) rows.push(fit(splitRow(lines[j++])));
    const meta = i > 0 ? readMeta(lines[i - 1]) : null;
    return {
      kind: 'pipe', start: meta ? i - 1 : i, head: i, end: j, meta: meta || {}, metaLine: meta ? i - 1 : -1,
      header: head.every(c => !c) ? null : head, align: delim.map(alignOf), rows, cols,
    };
  }

  const width = s => Array.from(String(s)).length;
  const pad = (s, n) => s + ' '.repeat(Math.max(0, n - width(s)));

  /** Text einer Tabelle, ausgerichtet: { lines, cell(r, c) } mit r = -1 für die Kopfzeile; cell liefert { line, from, to }
   *  (Zeile in lines, Anfang und Ende des Feldinhalts in dieser Zeile). */
  function format(t) {
    if (t.kind === 'grid') return formatGrid(t);
    const cols = t.cols;
    const head = t.header || new Array(cols).fill('');
    const w = [];
    for (let c = 0; c < cols; c++) w[c] = Math.max(3, width(head[c] || ''), ...t.rows.map(r => width(r[c] || '')));
    const row = cells => '| ' + cells.map((x, c) => pad(x || '', w[c])).join(' | ') + ' |';
    const dash = (n, a) => (a === 'center' ? ':' + '-'.repeat(n - 2) + ':' : a === 'right' ? '-'.repeat(n - 1) + ':' : a === 'left' ? ':' + '-'.repeat(n - 1) : '-'.repeat(n));
    const keys = Object.keys(t.meta || {});
    const lines = [];
    if (keys.length) lines.push(`<!-- tabelle: ${JSON.stringify(t.meta)} -->`);
    const first = lines.length;
    lines.push(row(head), '| ' + w.map((n, c) => dash(n, t.align[c])).join(' | ') + ' |', ...t.rows.map(row));
    const cell = (r, c) => {
      const cells = r < 0 ? head : t.rows[r];
      let from = 2;
      for (let k = 0; k < c; k++) from += w[k] + 3;
      return { line: first + (r < 0 ? 0 : 2 + r), from, to: from + width(cells[c] || '') };
    };
    return { lines, cell };
  }

  // ---------- Tabellen mit Rahmen (v3.3.0, wie die «Grid Tables» von Pandoc) ----------
  //
  //   +----------+-------------+        Rahmen und Trennlinien aus «+» und «-», unter der Titelzeile «=»; «:» darin richtet die Spalte
  //   | Name     | Aufgaben    |        aus (ohne Titelzeile in der obersten Linie). Zwischen zwei Trennlinien steht eine Zeile der
  //   +==========+=============+        Tabelle, so viele Textzeilen hoch wie nötig: jede Textzeile eines Felds ist ein Teil (wie «<br>»
  //   | Anna     | [ ] Offerte |        in einfachen Tabellen). Ein Feld über mehrere Spalten hat dort keinen «|».
  //   |          | [ ] Termin  |
  //   +----------+-------------+        Gelesen wird nachsichtig: die Felder ergeben sich aus den «|» einer Textzeile; nur wenn eine
  //   | über beide Spalten     |        Zeile weniger Felder als Spalten hat, entscheidet die Lage der «|» zu den «+», welche Spalten
  //   +------------------------+        ein Feld umfasst. Auch «| --- | --- |» unter der Titelzeile gilt als deren Trennlinie.
  //
  // Modell wie bei einfachen Tabellen, dazu kind 'grid' und spans: { h, rows } je Spalte die Zahl der Spalten des Felds, das dort
  // beginnt (0: von einem Feld links überdeckt; dort steht ''). Der Text eines Felds sind seine Textzeilen, verbunden mit «<br>»
  // (leere am Ende fallen weg). Beim Lesen kommen frags (Lage jeder Textzeile eines Felds) und lineRows (Textzeilen je Zeile) dazu.

  const BORDER_RE = /^\s{0,3}\+(?:[-=: ]*[-=][-=: ]*\+)+\s*$/;
  const isBorder = line => BORDER_RE.test(String(line == null ? '' : line));
  /** Beginnt hier eine Tabelle oder gehört die Zeile zu einer (Zeile mit «|» oder Rahmen)? */
  const isTableLine = line => isRow(line) || isBorder(line);
  /** Enthält der Text eine Tabelle mit Rahmen (eine Randlinie neben einer Zeile mit «|»)? Für die Schrift des Editors. */
  function hasGrid(text) {
    const s = String(text || '');
    if (!/^\s{0,3}\+[-=: ]*[-=]/m.test(s)) return false;
    const lines = s.split('\n');
    return lines.some((l, i) => isBorder(l) && (isRow(lines[i + 1] || '') || isRow(lines[i - 1] || '')));
  }
  const ones = n => new Array(n).fill(1);
  const startCols = spans => spans.reduce((a, sp, c) => (sp > 0 ? a.concat(c) : a), []);
  const startOf = (spans, c) => { let s = Math.min(c, spans.length - 1); while (s > 0 && !spans[s]) s--; return s; };
  const spanWidth = (w, c, n) => { let x = 3 * (n - 1); for (let k = c; k < c + n; k++) x += w[k]; return x; };

  /** Spannen je Spalte prüfen: jedes Feld beginnt mit einer Zahl ≥ 1, danach so viele Nullen; sonst jede Spalte für sich. */
  function normSpans(spans, cols) {
    if (!Array.isArray(spans) || spans.length !== cols || !(spans[0] > 0)) return ones(cols);
    for (let c = 0; c < cols;) {
      const n = spans[c];
      if (!(n >= 1) || c + n > cols) return ones(cols);
      for (let k = c + 1; k < c + n; k++) if (spans[k] !== 0) return ones(cols);
      c += n;
    }
    return spans.slice();
  }

  /** Lage der Spaltengrenzen in einer Trennlinie, in Zeichen: die «+» eines Rahmens oder die «|» von «| --- | --- |»; dazu die
   *  Abschnitte dazwischen (für «:»). */
  function borderInfo(line) {
    const plus = [], segs = [];
    const mark = isBorder(line) ? '+' : '|';
    let c = 0, seg = null;
    for (const ch of String(line)) {
      if (ch === mark) { if (seg != null) segs.push(seg); seg = ''; plus.push(c); } else if (seg != null) seg += ch;
      c++;
    }
    return { plus, segs };
  }

  /** Lage der «|» einer Zeile in Zeichen (Code-Punkten); «\|» zählt nicht (wie rowCells). */
  function pipesAt(line) {
    const chars = Array.from(String(line));
    const out = [];
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === '\\' && chars[i + 1] === '|') { i++; continue; }
      if (chars[i] === '|') out.push(i);
    }
    return out;
  }

  /** Welche Spalten die Felder einer Textzeile umfassen: die «|» zwischen den Feldern (seps, in Zeichen) auf die Spaltengrenzen
   *  (bounds) legen, die am nächsten liegen, in der richtigen Reihenfolge. { spans: je Feld die Zahl der Spalten, cost }. */
  function fitSpans(seps, bounds, cols) {
    const m = seps.length;
    if (!m) return { spans: [cols], cost: 0 };
    const cost = [], back = [];
    for (let k = 0; k < m; k++) {
      cost.push(new Array(cols).fill(Infinity));
      back.push(new Array(cols).fill(-1));
      for (let b = k + 1; b <= cols - (m - k); b++) {
        const d = Math.abs(bounds[b] - seps[k]);
        if (k === 0) { cost[k][b] = d; continue; }
        for (let p = k; p < b; p++) if (cost[k - 1][p] + d < cost[k][b]) { cost[k][b] = cost[k - 1][p] + d; back[k][b] = p; }
      }
    }
    let b = -1, best = Infinity;
    for (let x = 1; x < cols; x++) if (cost[m - 1][x] < best) { best = cost[m - 1][x]; b = x; }
    const at = [];
    for (let k = m - 1; k >= 0; k--) { at.unshift(b); b = back[k][b]; }
    const edges = [0, ...at, cols];
    return { spans: edges.slice(1).map((e, k) => e - edges[k]), cost: best };
  }

  /** Spannen je Feld ([3, 1]) → je Spalte ([3, 0, 0, 1]). */
  function toColSpans(list, cols) {
    const out = new Array(cols).fill(0);
    let c = 0;
    for (const n of list) { out[c] = n; c += n; }
    return out;
  }

  const isGridDelimiter = line => isRow(line) && isDelimiter(line);

  /** Tabelle mit Rahmen, deren oberste Linie lines[i] ist (oder null). hint: eine vorher gelesene Fassung derselben Tabelle; stimmt die
   *  Zahl der Felder einer Zeile, gelten ihre Spannen (beim Tippen verschieben sich die «|», bis neu ausgerichtet wird). */
  function parseGrid(lines, i, hint) {
    if (!isBorder(lines[i])) return null;
    const borders = [i];
    const heads = new Set();
    const blocks = [];
    let cur = null;
    let k = i + 1;
    for (; k < lines.length; k++) {
      const line = lines[k];
      const delim = cur && isGridDelimiter(line);
      if (isBorder(line) || delim) {
        if (cur) { blocks.push(cur); cur = null; }
        borders.push(k);
        if (delim || String(line).includes('=')) heads.add(k);
        continue;
      }
      if (isRow(line)) { if (!cur) cur = { lines: [] }; cur.lines.push(k); continue; }
      break;
    }
    const open = !!cur;
    if (cur) blocks.push(cur);
    if (!blocks.length) return null;
    const end = open ? k : borders[borders.length - 1] + 1;

    // Spaltengrenzen: die Trennlinie mit den meisten «+»
    let bounds = [];
    for (const b of borders) { const p = borderInfo(lines[b]).plus; if (p.length > bounds.length) bounds = p; }
    const cols = bounds.length - 1;
    if (cols < 1) return null;
    const lastOf = bl => bl.lines[bl.lines.length - 1];
    const below0 = borders.find(b => b > lastOf(blocks[0]));
    const hasHeader = below0 != null && heads.has(below0);
    const ab = borderInfo(lines[hasHeader ? below0 : i]);
    const align = ab.segs.length === cols ? ab.segs.map(sg => alignOf(sg.trim().replace(/=/g, '-'))) : new Array(cols).fill(null);

    const readRow = (bl, hintSpans) => {
      const infos = bl.lines.map(L => ({ L, cells: rowCells(lines[L]), pipes: pipesAt(lines[L]) }));
      // Zahl der Felder: die häufigste unter den Textzeilen (bei Gleichstand die der ersten)
      const counts = new Map();
      for (const x of infos) counts.set(x.cells.length, (counts.get(x.cells.length) || 0) + 1);
      let n = 0, top = 0;
      for (const [cnt, f] of counts) if (f > top) { n = cnt; top = f; }
      n = Math.max(1, Math.min(cols, n));
      let spans;
      const hinted = hintSpans ? normSpans(hintSpans, cols) : null;
      if (hinted && startCols(hinted).length === n) spans = hinted;
      else if (n >= cols) spans = ones(cols);
      else {
        let fit = null;
        for (const x of infos) {
          if (x.cells.length !== n || x.pipes.length < n) continue;
          const f = fitSpans(x.pipes.slice(1, n), bounds, cols);
          if (!fit || f.cost < fit.cost) fit = f;
        }
        spans = toColSpans(fit ? fit.spans : [cols - n + 1, ...ones(n - 1)], cols);
      }
      const starts = startCols(spans);
      const texts = new Array(cols).fill('');
      const frags = new Array(cols).fill(null);
      starts.forEach((c, q) => {
        const list = infos.map(x => {
          let cell = x.cells[q];
          if (cell && q === starts.length - 1 && x.cells.length > starts.length) {
            // mehr «|» als Felder: der Rest gehört ins letzte Feld, das «|» darin gilt als Text
            const rest = x.cells.slice(q);
            cell = { text: rest.map(cc => cc.text).join(' \\| '), from: rest[0].from, to: rest[rest.length - 1].to };
          }
          return cell ? { line: x.L, text: cell.text, from: cell.from, to: cell.to } : { line: x.L, text: '', from: null, to: null };
        });
        let len = list.length;
        while (len > 1 && !list[len - 1].text) len--;
        frags[c] = list.slice(0, len);
        texts[c] = len === 1 && !list[0].text ? '' : list.slice(0, len).map(f => f.text).join('<br>');
      });
      return { texts, spans, frags, lines: bl.lines };
    };

    const hs = hint && hint.kind === 'grid' && hint.spans ? hint.spans : null;
    const bodyBlocks = hasHeader ? blocks.slice(1) : blocks;
    const h = hasHeader ? readRow(blocks[0], hs && hs.h) : null;
    const sameRows = hs && hs.rows && hs.rows.length === bodyBlocks.length;
    const body = bodyBlocks.map((bl, r) => readRow(bl, sameRows ? hs.rows[r] : null));
    const meta = i > 0 ? readMeta(lines[i - 1]) : null;
    return {
      kind: 'grid', start: meta ? i - 1 : i, head: i, end, meta: meta || {}, metaLine: meta ? i - 1 : -1,
      header: h ? h.texts : null, align, rows: body.map(b => b.texts), cols,
      spans: { h: h ? h.spans : null, rows: body.map(b => b.spans) },
      frags: { h: h ? h.frags : null, rows: body.map(b => b.frags) },
      lineRows: { h: h ? h.lines : null, rows: body.map(b => b.lines) },
    };
  }

  /** Textzeilen eines Felds aus seinem Text (Teile mit «<br>»), getrimmt; ein «|» darin wird zu «\|». */
  function cellLinesOf(text) {
    const esc = x => x.replace(/(^|[^\\])\|/g, '$1\\|').replace(/(^|[^\\])\|/g, '$1\\|');
    return text ? String(text).split(/<br\s*\/?>/i).map(x => esc(x.trim())) : [''];
  }

  /** Text einer Tabelle mit Rahmen, ausgerichtet: { lines, cell(r, c, k) } mit r = -1 für die Titelzeile, k der Textzeile im Feld. */
  function formatGrid(t) {
    const cols = t.cols;
    const spans = t.spans || {};
    const rowsAll = [];
    if (t.header) rowsAll.push({ r: -1, texts: t.header, spans: normSpans(spans.h, cols) });
    t.rows.forEach((texts, r) => rowsAll.push({ r, texts, spans: normSpans(spans.rows && spans.rows[r], cols) }));
    if (!rowsAll.length) rowsAll.push({ r: 0, texts: new Array(cols).fill(''), spans: ones(cols) });
    for (const row of rowsAll) row.cells = row.spans.map((n, c) => (n > 0 ? cellLinesOf(row.texts[c]) : null));
    const w = ones(cols).map(() => 3);
    for (const row of rowsAll) row.spans.forEach((n, c) => { if (n === 1) w[c] = Math.max(w[c], ...row.cells[c].map(width)); });
    // Felder über mehrere Spalten: reicht die Breite nicht, wird die letzte ihrer Spalten breiter
    for (const row of rowsAll) row.spans.forEach((n, c) => {
      if (n > 1) { const need = Math.max(...row.cells[c].map(width)); const have = spanWidth(w, c, n); if (need > have) w[c + n - 1] += need - have; }
    });
    const starts = sp => b => sp && sp[b] > 0;
    // Pandoc setzt «+» dort, wo darüber oder darunter ein Feld beginnt
    const border = (above, below, ch, withAlign) => {
      let line = '+';
      for (let c = 0; c < cols; c++) {
        let seg = ch.repeat(w[c] + 2);
        const a = withAlign ? t.align[c] : null;
        if (a === 'left' || a === 'center') seg = ':' + seg.slice(1);
        if (a === 'right' || a === 'center') seg = seg.slice(0, -1) + ':';
        line += seg + (c === cols - 1 ? '+' : starts(above)(c + 1) || starts(below)(c + 1) ? '+' : ch);
      }
      return line;
    };
    const lines = [];
    if (Object.keys(t.meta || {}).length) lines.push(`<!-- tabelle: ${JSON.stringify(t.meta)} -->`);
    const where = new Map();
    lines.push(border(null, rowsAll[0].spans, '-', !t.header));
    rowsAll.forEach((row, idx) => {
      const height = Math.max(1, ...row.cells.filter(Boolean).map(x => x.length));
      for (let k = 0; k < height; k++) {
        let line = '|';
        for (let c = 0; c < cols; c++) {
          const n = row.spans[c];
          if (!n) continue;
          const text = row.cells[c][k] || '';
          where.set(`${row.r},${c},${k}`, { line: lines.length, from: line.length + 1, to: line.length + 1 + text.length });
          line += ' ' + pad(text, spanWidth(w, c, n)) + ' |';
        }
        lines.push(line);
      }
      row.height = height;
      const next = rowsAll[idx + 1];
      lines.push(border(row.spans, next ? next.spans : null, row.r === -1 ? '=' : '-', row.r === -1));
    });
    const cell = (r, c, k) => {
      const row = rowsAll.find(x => x.r === r) || rowsAll[0];
      const s = startOf(row.spans, Math.max(0, Math.min(cols - 1, c)));
      const kk = Math.max(0, Math.min(row.height - 1, k || 0));
      return where.get(`${row.r},${s},${kk}`);
    };
    return { lines, cell };
  }

  /** Text eines Felds mit Teilen (Text mit «<br>») und Stelle darin → Textzeile k im Feld und Stelle in ihr (getrimmt). */
  function lineOffset(value, offset) {
    const re = /<br\s*\/?>/gi;
    let k = 0, from = 0, m;
    while ((m = re.exec(value)) && m.index + m[0].length <= offset) { k++; from = m.index + m[0].length; }
    re.lastIndex = from;
    const next = re.exec(value);
    const raw = value.slice(from, next ? next.index : value.length);
    const lead = raw.length - raw.trimStart().length;
    return { k, off: Math.max(0, Math.min(raw.trim().length, offset - from - lead)) };
  }

  /** Felder einer Tabelle mit ihren Teilen und deren Lage im Text (lines: die Zeilen, aus denen t gelesen wurde):
   *  [{ r ('h' für die Titelzeile, sonst die Zeile), c (erste Spalte), span, index (das wievielte Feld seiner Textzeile), text,
   *  parts: [{ text, line, from }] }], nach Zeilen, dann Spalten. Teile trennt «<br>», bei Tabellen mit Rahmen auch die Textzeile. */
  function cellsOf(t, lines) {
    const out = [];
    if (t.kind === 'grid') {
      const row = (r, texts, spans, frags) => {
        let index = 0;
        spans.forEach((n, c) => {
          if (!n) return;
          const parts = [];
          for (const f of frags[c] || []) {
            if (f.from == null) { parts.push({ text: '', line: f.line, from: null }); continue; }
            for (const p of splitParts(f.text)) parts.push({ text: p.text, line: f.line, from: f.from + p.from });
          }
          out.push({ r, c, span: n, index: index++, text: texts[c], parts });
        });
      };
      if (t.header && t.frags) row('h', t.header, t.spans.h, t.frags.h);
      if (t.frags) t.rows.forEach((texts, r) => row(r, texts, t.spans.rows[r], t.frags.rows[r]));
      return out;
    }
    const row = (r, L) => rowCells(lines[L] || '').slice(0, t.cols).forEach((cell, c) => out.push({
      r, c, span: 1, index: c, text: cell.text, parts: splitParts(cell.text).map(p => ({ text: p.text, line: L, from: cell.from + p.from })),
    }));
    if (t.header) row('h', t.head);
    t.rows.forEach((_, r) => row(r, t.head + 2 + r));
    return out;
  }

  // ---------- Text und Positionen ----------

  function linesOf(text) { return String(text).split('\n'); }
  function offsets(lines) { const o = []; let p = 0; for (const l of lines) { o.push(p); p += l.length + 1; } return o; }
  function lineAt(starts, pos) { let k = 0; while (k + 1 < starts.length && starts[k + 1] <= pos) k++; return k; }

  /** Tabelle, die in Zeile line (0-basiert) beginnt: mit der Format-Zeile oder, ohne sie, mit der Kopfzeile. Oder null.
   *  Diese erste Zeile bleibt, wo sie ist, wenn das Format dazukommt oder wegfällt. */
  function tableAtLine(text, line) {
    const lines = linesOf(text);
    const t = readMeta(lines[line]) ? parseAt(lines, line + 1) : parseAt(lines, line);
    return t ? { lines, t } : null;
  }

  // ---------- Angaben der Erweiterungen je Zeile, Spalte und Feld ----------

  const isMap = v => v && typeof v === 'object' && !Array.isArray(v);
  const CELL_KEY = /^(\d+|h),(\d+)$/;
  function rekey(obj, fn) {
    if (!isMap(obj)) return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) { const nk = fn(k); if (nk != null) out[nk] = v; }
    return out;
  }
  function eachPluginMeta(meta, fn) { for (const v of Object.values(meta || {})) if (isMap(v)) fn(v); }

  /** Zeilen (kind 'row') oder Spalten ('col') ab Nummer at um delta verschieben; mit delta < 0 fällt at weg. */
  function shift(meta, kind, at, delta) {
    const idx = k => {
      if (!/^\d+$/.test(k)) return k;
      const n = Number(k);
      if (n < at) return k;
      return delta < 0 && n === at ? null : String(n + delta);
    };
    eachPluginMeta(meta, ns => {
      if (kind === 'row') ns.rows = rekey(ns.rows, idx);
      else ns.cols = rekey(ns.cols, idx);
      ns.cells = rekey(ns.cells, k => {
        const m = CELL_KEY.exec(k);
        if (!m) return k;
        const r = kind === 'row' ? idx(m[1]) : m[1], c = kind === 'col' ? idx(m[2]) : m[2];
        return r == null || c == null ? null : `${r},${c}`;
      });
    });
  }

  /** Titelzeile aus (on false: «h» wird zu Zeile 0, die anderen rücken nach) oder an (Zeile 0 wird zu «h»). */
  function swapHeader(meta, on) {
    if (!on) shift(meta, 'row', 0, 1);
    const from = on ? '0' : 'h', to = on ? 'h' : '0';
    eachPluginMeta(meta, ns => {
      ns.rows = rekey(ns.rows, k => (k === from ? to : k === to ? null : k));
      ns.cells = rekey(ns.cells, k => { const m = CELL_KEY.exec(k); return !m ? k : m[1] === from ? `${to},${m[2]}` : m[1] === to ? null : k; });
    });
    if (on) shift(meta, 'row', 0, -1); // «0» ist schon «h», die übrigen rücken auf
  }

  /** Tabelle, zu der Zeile L gehört (einfach oder mit Rahmen), oder null. Mehrere Tabellen ohne Leerzeile dazwischen: die passende. */
  function tableAround(lines, L, hint) {
    if (!isTableLine(lines[L]) || inCode(lines, L)) return null;
    let h = L;
    while (h > 0 && isTableLine(lines[h - 1])) h--;
    for (let k = h; k <= L;) {
      const t = parseAt(lines, k, hint);
      if (!t) { k++; continue; }
      if (L < t.end) return L >= t.head ? t : null;
      k = t.end;
    }
    return null;
  }

  /** Tabelle am Cursor: { lines, t, row (-1 Kopf, -2 Trennzeile oder Rahmen, 0.. Zeile), col (erste Spalte des Felds), k (Textzeile im
   *  Feld), line } oder null. */
  function at(text, pos, hint) {
    const lines = linesOf(text);
    const starts = offsets(lines);
    const L = lineAt(starts, pos);
    const t = tableAround(lines, L, hint);
    if (!t) return null;
    const before = lines[L].slice(0, pos - starts[L]);
    const seps = (before.match(/(?<!\\)\|/g) || []).length;
    if (t.kind === 'grid') {
      let row = -2, k = 0;
      if (t.lineRows.h && t.lineRows.h.includes(L)) { row = -1; k = t.lineRows.h.indexOf(L); }
      t.lineRows.rows.forEach((ls, r) => { const j = ls.indexOf(L); if (j >= 0) { row = r; k = j; } });
      let col = 0;
      if (row !== -2) {
        const list = startCols(row === -1 ? t.spans.h : t.spans.rows[row]);
        col = list[Math.max(0, Math.min(list.length - 1, seps - 1))];
      }
      return { lines, t, row, col, k, line: L };
    }
    const row = L === t.head ? -1 : L === t.head + 1 ? -2 : L - t.head - 2;
    const col = Math.max(0, Math.min(t.cols - 1, seps - 1));
    return { lines, t, row, col, k: 0, line: L };
  }

  /** Richtet die Tabelle neu aus, in der Zeile lineIndex steht (nach einer Änderung an einem Feld); sonst bleibt der Text. */
  function realign(text, lineIndex) {
    const lines = linesOf(text);
    const a = at(text, offsets(lines)[lineIndex] || 0);
    if (!a) return text;
    return [...lines.slice(0, a.t.start), ...format(a.t).lines, ...lines.slice(a.t.end)].join('\n');
  }

  /** Ersetzt die Tabelle t in lines durch ihren neuen Stand und setzt die Auswahl ins Feld (r, c) – bei Tabellen mit Rahmen in dessen
   *  Textzeile k –, ganz (select) oder an den Anfang. */
  function replace(lines, t, r, c, select, k) {
    const f = format(t);
    const out = [...lines.slice(0, t.start), ...f.lines, ...lines.slice(t.end)];
    const starts = offsets(out);
    const pos = f.cell(r, c, k || 0);
    const base = starts[t.start + pos.line];
    return { text: out.join('\n'), selStart: base + pos.from, selEnd: base + (select ? pos.to : pos.from) };
  }

  const emptyRow = t => new Array(t.cols).fill('');
  const copy = t => Object.assign({}, t, {
    meta: JSON.parse(JSON.stringify(t.meta || {})), header: t.header && t.header.slice(), align: t.align.slice(), rows: t.rows.map(r => r.slice()),
    spans: t.spans ? { h: t.spans.h ? t.spans.h.slice() : null, rows: t.spans.rows.map(x => x.slice()) } : undefined,
  });
  /** Leere Zeile an Stelle i (Spannen 1 bei Tabellen mit Rahmen). */
  function addRow(t, i) {
    t.rows.splice(i, 0, emptyRow(t));
    if (t.spans) t.spans.rows.splice(i, 0, ones(t.cols));
  }
  function removeRow(t, i) {
    t.rows.splice(i, 1);
    if (t.spans) t.spans.rows.splice(i, 1);
  }
  const rowSpans = (t, r) => (t.spans ? normSpans(r < 0 ? t.spans.h : t.spans.rows[r], t.cols) : ones(t.cols));

  // ---------- Schritte im Editor ----------

  /** Tab (dir 1) und Umschalt+Tab (dir -1): ins nächste oder vorige Feld, Inhalt markiert (bei Tabellen mit Rahmen die erste Textzeile).
   *  Hinter dem letzten Feld kommt eine neue Zeile dazu. Ohne Titelzeile wird die (leere) Kopfzeile übersprungen. null ausserhalb. */
  function move(text, pos, dir) {
    const a = at(text, pos);
    if (!a) return null;
    const t = copy(a.t);
    const order = [];
    if (t.header) for (const c of startCols(rowSpans(t, -1))) order.push([-1, c]);
    for (let r = 0; r < t.rows.length; r++) for (const c of startCols(rowSpans(t, r))) order.push([r, c]);
    let row = a.row;
    if (row === -2) {
      if (t.kind === 'grid') {
        // auf einer Trennlinie: wie in der Zeile darunter (vorwärts) oder darüber (rückwärts)
        const firstLines = [t.header ? a.t.lineRows.h[0] : null, ...a.t.lineRows.rows.map(ls => ls[0])];
        const idx = firstLines.findIndex(L => L != null && L > a.line);
        const below = idx < 0 ? null : idx === 0 ? -1 : idx - 1;
        if (dir > 0) { if (below == null) { addRow(t, t.rows.length); return replace(a.lines, t, t.rows.length - 1, 0, false); } return replace(a.lines, t, below, 0, true); }
        const aboveRow = below == null ? t.rows.length - 1 : below - 1;
        if (aboveRow < -1 || (aboveRow === -1 && !t.header)) return replace(a.lines, t, t.header ? -1 : 0, 0, true);
        const cs = startCols(rowSpans(t, aboveRow));
        return replace(a.lines, t, aboveRow, cs[cs.length - 1], true);
      }
      row = -1; // in der Trennzeile wie im Kopf
    }
    let k = order.findIndex(([r, c]) => r === row && c === a.col);
    if (k < 0) k = dir > 0 ? -1 : 0;
    let next = k + dir;
    if (next >= order.length) { addRow(t, t.rows.length); return replace(a.lines, t, t.rows.length - 1, 0, false); }
    if (next < 0) next = 0;
    const [r, c] = order[next];
    return replace(a.lines, t, r, c, true);
  }

  /** Letzte Zeile entfernen und den Cursor eine Leerzeile unter die Tabelle setzen (die Tabelle endet). Die Leerzeile braucht es, sonst
   *  wäre der nächste Text nach GitHub-Markdown eine weitere Zeile der Tabelle; folgt Text, steht auch vor ihm eine. */
  function leave(a, t) {
    const last = t.rows.length - 1;
    removeRow(t, last);
    shift(t.meta, 'row', last, -1);
    const f = format(t);
    const after = a.lines.slice(a.t.end);
    let k = 0;
    while (k < after.length && !after[k].trim()) k++;
    const need = k < after.length ? 3 : 2; // Leerzeile, Zeile für den Cursor, (Leerzeile vor dem Text)
    const blanks = after.slice(0, k).concat(new Array(Math.max(0, need - k)).fill(''));
    const out = [...a.lines.slice(0, a.t.start), ...f.lines, ...blanks, ...after.slice(k)];
    const caret = offsets(out)[a.t.start + f.lines.length + 1];
    return { text: out.join('\n'), selStart: caret, selEnd: caret };
  }

  /** Neue Zeile der Tabelle unter der aktuellen (in der Kopf- oder Trennzeile als erste Zeile); in einer leeren letzten Zeile endet
   *  die Tabelle. Bei einfachen Tabellen Enter, bei beiden Strg+Enter. null ausserhalb einer Tabelle. */
  function newRow(text, pos) {
    const a = at(text, pos);
    if (!a) return null;
    const t = copy(a.t);
    const last = t.rows.length - 1;
    if (a.row >= 0 && a.row === last && t.rows[last].every(x => !x)) return leave(a, t);
    let at0 = a.row < 0 ? 0 : a.row + 1;
    if (a.row === -2 && t.kind === 'grid') {
      const firstLines = a.t.lineRows.rows.map(ls => ls[0]);
      at0 = firstLines.findIndex(L => L > a.line);
      if (at0 < 0) at0 = t.rows.length;
    }
    addRow(t, at0);
    shift(t.meta, 'row', at0, 1);
    return replace(a.lines, t, at0, 0, false);
  }

  /** Enter in einer Tabelle: einfache Tabelle – neue Zeile (wie newRow); mit Rahmen – neue Textzeile im Feld an der Stelle des Cursors
   *  (auf einer Trennlinie eine neue Zeile der Tabelle, auf der untersten nichts: dort geht es normal weiter). */
  function enter(text, pos) {
    const a = at(text, pos);
    if (!a) return null;
    if (a.t.kind !== 'grid') return newRow(text, pos);
    if (a.row === -2) return a.line === a.t.end - 1 ? null : newRow(text, pos);
    return lineBreak(text, pos);
  }

  /** Feld und Stelle des Cursors: { a, r, c, offset, text } – text der ganze Feldtext (Teile mit «<br>», bei Tabellen mit Rahmen die
   *  Textzeilen bis mindestens zu der des Cursors), offset die Stelle darin. null in Trennzeilen und ausserhalb. */
  function cellAt(text, pos, hint) {
    const a = at(text, pos, hint);
    if (!a || a.row === -2) return null;
    const starts = offsets(a.lines);
    const col = pos - starts[a.line];
    if (a.t.kind === 'grid') {
      const frs = (a.row === -1 ? a.t.frags.h : a.t.frags.rows[a.row])[a.col] || [];
      const blockLines = a.row === -1 ? a.t.lineRows.h : a.t.lineRows.rows[a.row];
      const list = blockLines.map((L, j) => frs[j] || { line: L, text: '', from: null, to: null });
      const upto = Math.max(frs.length, a.k + 1);
      const texts = list.slice(0, upto).map(f => f.text);
      const cur = list[a.k];
      const within = cur.from == null ? 0 : Math.max(0, Math.min(cur.text.length, col - cur.from));
      let offset = within;
      for (let j = 0; j < a.k; j++) offset += texts[j].length + 4;
      return { a, r: a.row, c: a.col, offset, text: texts.join('<br>') };
    }
    const cells = rowCells(a.lines[a.line]);
    const c = Math.min(a.col, a.t.cols - 1);
    const cell = cells[c] || { text: '', from: col, to: col };
    const offset = Math.max(0, Math.min(cell.text.length, col - cell.from));
    return { a, r: a.row, c, offset, text: cell.text };
  }

  /** Text des Felds (r, c) ersetzen, Tabelle ausrichten, Cursor an offset im neuen Feldtext. */
  function withCell(at0, value, offset) {
    const t = copy(at0.a.t);
    if (at0.r < 0) { if (!t.header) return null; t.header[at0.c] = value; } else t.rows[at0.r][at0.c] = value;
    if (t.kind === 'grid') {
      const { k, off } = lineOffset(value, offset);
      const r = replace(at0.a.lines, t, at0.r, at0.c, false, k);
      r.selStart += off;
      r.selEnd = r.selStart;
      return r;
    }
    const r = replace(at0.a.lines, t, at0.r, at0.c, false);
    r.selStart += offset;
    r.selEnd = r.selStart;
    return r;
  }

  /** Umschalt+Enter in einem Feld: eine neue Zeile im Feld an der Stelle des Cursors («<br>»; in Tabellen mit Rahmen eine neue
   *  Textzeile). null ausserhalb einer Tabelle. */
  function lineBreak(text, pos) {
    const at0 = cellAt(text, pos);
    if (!at0 || (at0.r < 0 && !at0.a.t.header)) return null;
    return withCell(at0, at0.text.slice(0, at0.offset) + '<br>' + at0.text.slice(at0.offset), at0.offset + 4);
  }

  /** Rücktaste (dir -1) am Anfang einer Textzeile im Feld und Entf (dir 1) an ihrem Ende, in Tabellen mit Rahmen: die Textzeile wird mit
   *  der davor oder danach im selben Feld verbunden; an der ersten oder letzten Zeile des Felds geschieht nichts (der Rahmen bleibt
   *  heil). null, wenn die Taste normal wirken soll (mitten im Text, einfache Tabelle, ausserhalb). */
  function joinLine(text, pos, dir) {
    const at0 = cellAt(text, pos);
    if (!at0 || at0.a.t.kind !== 'grid') {
      const a = !at0 && at(text, pos);
      if (a && a.t.kind === 'grid') return { text, selStart: pos, selEnd: pos }; // auf einer Trennlinie: nichts löschen
      return null;
    }
    const value = at0.text;
    const re = /<br\s*\/?>/gi;
    const marks = [];
    for (let m; (m = re.exec(value));) marks.push({ from: m.index, to: m.index + m[0].length });
    const k = marks.filter(m => m.to <= at0.offset).length;
    const lineFrom = k ? marks[k - 1].to : 0;
    const lineTo = k < marks.length ? marks[k].from : value.length;
    if (dir < 0 && at0.offset > lineFrom) return null;
    if (dir > 0 && at0.offset < lineTo) return null;
    if (dir < 0 && k === 0) return { text, selStart: pos, selEnd: pos };
    if (dir > 0 && k >= marks.length) return { text, selStart: pos, selEnd: pos };
    const m = dir < 0 ? marks[k - 1] : marks[k];
    return withCell(at0, value.slice(0, m.from) + value.slice(m.to), m.from);
  }

  const SPACE_MARK = '';

  /** Nach einer Eingabe in einer Tabelle mit Rahmen (prev: der Text davor, pos: Cursor danach): die «|» bleiben untereinander. Ist im
   *  Feld noch Platz, nimmt der Zwischenraum vor dem nächsten «|» auf, was hinzukam oder wegfiel; sonst wird die Tabelle neu
   *  ausgerichtet (mit den Spannen von vorher, getippte Leerzeichen vor dem Cursor bleiben). Ein getipptes «|» wird zu «\|».
   *  { text, selStart, selEnd } oder null, wenn nichts zu tun ist. */
  function typed(prev, text, pos) {
    const from = text.lastIndexOf('\n', pos - 1) + 1;
    if (!ROW_RE.test(text.slice(from, from + 8))) return null; // nur in Zeilen mit «|» (schnell, bei jeder Eingabe)
    const lines = linesOf(text);
    const before = linesOf(prev);
    if (lines.length !== before.length) return null;
    const starts = offsets(lines);
    const L = lineAt(starts, pos);
    const old = before[L];
    let line = lines[L];
    if (line === old || !ROW_RE.test(line) || !ROW_RE.test(old)) return null;
    const oldTable = tableAround(before, L);
    if (!oldTable || oldTable.kind !== 'grid') return null;
    let caret = pos - starts[L];
    // was hinzukam (zwischen gleichem Anfang und gleichem Ende): ein «|» darin gilt als Text
    let p = 0;
    while (p < old.length && p < line.length && old[p] === line[p]) p++;
    let q = 0;
    while (q < old.length - p && q < line.length - p && old[old.length - 1 - q] === line[line.length - 1 - q]) q++;
    const added = line.slice(p, line.length - q);
    if (added.includes('|')) {
      let fixed = '';
      for (let i = 0; i < added.length; i++) fixed += added[i] === '|' && (i ? added[i - 1] : line[p - 1]) !== '\\' ? '\\|' : added[i];
      line = line.slice(0, p) + fixed + line.slice(line.length - q);
      if (caret >= p) caret += fixed.length - added.length;
    }
    const done = next => {
      lines[L] = next;
      return { text: lines.join('\n'), selStart: starts[L] + caret, selEnd: starts[L] + caret };
    };
    const d = Array.from(line).length - Array.from(old).length;
    let next = -1;
    for (let i = caret; i < line.length; i++) {
      if (line[i] === '\\' && line[i + 1] === '|') { i++; continue; }
      if (line[i] === '|') { next = i; break; }
    }
    if (next > 0) {
      let sp = 0;
      while (next - 1 - sp >= caret && line[next - 1 - sp] === ' ') sp++;
      if (d === 0) return line === lines[L] ? null : done(line);
      if (d > 0 && sp - d >= 1) return done(line.slice(0, next - d) + line.slice(next));
      if (d < 0) return done(line.slice(0, next) + ' '.repeat(-d) + line.slice(next));
    }
    // kein Platz mehr im Feld: neu ausrichten
    lines[L] = line;
    const now = lines.join('\n');
    const at0 = cellAt(now, starts[L] + caret, oldTable);
    if (!at0) return null;
    const a = at0.a;
    let value = at0.text;
    let offset = at0.offset;
    const idx = startCols(a.row === -1 ? a.t.spans.h : a.t.spans.rows[a.row]).indexOf(a.col);
    const raw = rowCells(line)[idx];
    const gap = raw && caret > raw.to ? line.slice(raw.to, caret) : '';
    if (/^ +$/.test(gap)) {
      // Leerzeichen am Ende der Textzeile, vor dem Cursor: als Zeichen mitnehmen, damit die Ausrichtung sie nicht wegschneidet
      const parts = value.split('<br>');
      let end = 0;
      for (let j = 0; j < a.k; j++) end += parts[j].length + 4;
      end += (parts[a.k] || '').length;
      value = value.slice(0, end) + SPACE_MARK.repeat(gap.length) + value.slice(end);
      offset = end + gap.length;
    }
    const t = copy(a.t);
    if (a.row < 0) t.header[a.col] = value; else t.rows[a.row][a.col] = value;
    const f = format(t);
    const out = [...a.lines.slice(0, a.t.start), ...f.lines.map(x => x.split(SPACE_MARK).join(' ')), ...a.lines.slice(a.t.end)];
    const lo = lineOffset(value, offset);
    const cp = f.cell(a.row, a.col, lo.k);
    const caretAt = offsets(out)[a.t.start + cp.line] + cp.from + lo.off;
    return { text: out.join('\n'), selStart: caretAt, selEnd: caretAt };
  }

  /** Klick in den Zwischenraum hinter dem Text eines Felds (Tabelle mit Rahmen): die Stelle direkt hinter dem Text (in einem leeren
   *  Feld am Anfang), sonst null. */
  function snap(text, pos) {
    const a = at(text, pos);
    if (!a || a.t.kind !== 'grid' || a.row === -2) return null;
    const starts = offsets(a.lines);
    const line = a.lines[a.line];
    const col = pos - starts[a.line];
    const idx = startCols(a.row === -1 ? a.t.spans.h : a.t.spans.rows[a.row]).indexOf(a.col);
    const cell = rowCells(line)[idx];
    if (!cell) return null;
    let left = -1;
    for (let i = 0, n = -1; i < line.length; i++) {
      if (line[i] === '\\' && line[i + 1] === '|') { i++; continue; }
      if (line[i] === '|' && ++n === idx) { left = i; break; }
    }
    const target = cell.text ? cell.to : Math.min(left + 2, cell.to);
    if (left >= 0 && col < left + 2) return starts[a.line] + Math.min(left + 2, cell.text ? cell.from : target); // auf oder vor dem «|»
    return col > target ? starts[a.line] + target : null;
  }

  const PREFIXES = { task: /^\[[ xX]\]\s*/, decision: /^\?!\s?/, question: /^\?(?!!)\s?/, answer: /^!!?(?!\[)\s?/ };
  const PREFIX_TEXT = { task: '[ ] ', decision: '?! ', question: '? ', answer: '! ' };

  /** Knöpfe der Toolleiste in einem Feld (nicht in der Titelzeile): Aufgabe, Frage, Entscheid schalten das Zeichen am Anfang des Teils
   *  um, in dem der Cursor steht (ein anderes wird ersetzt); Antwort hängt einen Teil «<br>! » an (bei einem Entscheid «!! »), steht der
   *  Cursor schon in einer Antwort, fällt ihr Zeichen weg. null ausserhalb eines Felds. */
  function togglePrefix(text, pos, kind) {
    const at0 = cellAt(text, pos);
    if (!at0 || at0.r < 0 || !PREFIX_TEXT[kind]) return null;
    const parts = splitParts(at0.text);
    let k = parts.findIndex(p => at0.offset <= p.to + 4);
    if (k < 0) k = parts.length - 1;
    const part = parts[k];
    const value = at0.text;
    const has = kind => PREFIXES[kind].exec(part.text);
    if (kind === 'answer' && !has('answer')) {
      const isDecision = parts.some(p => PREFIXES.decision.test(p.text));
      const add = (value ? '<br>' : '') + (isDecision ? '!! ' : '! ');
      return withCell(at0, value + add, value.length + add.length);
    }
    const own = has(kind);
    const other = own ? null : ['task', 'decision', 'question', 'answer'].map(has).find(Boolean);
    const cut = own ? own[0].length : other ? other[0].length : 0;
    const insert = own ? '' : PREFIX_TEXT[kind];
    const next = value.slice(0, part.from) + insert + part.text.slice(cut) + value.slice(part.to);
    const caret = Math.max(part.from + insert.length, at0.offset - cut + insert.length);
    return withCell(at0, next, Math.min(caret, next.length));
  }

  /** Neue Tabelle an Stelle der Markierung: cols Spalten, rows Zeilen insgesamt (mit Titelzeile ist die erste davon der Kopf).
   *  options: { header (Titelzeile), headerColumn (Titelspalte), label(n) für die Spaltentitel, grid (mit Rahmen und mehrzeiligen
   *  Feldern, v3.3.0) }. Leerzeilen davor und danach, der erste Titel ist markiert (ohne Titelzeile steht der Cursor im ersten Feld). */
  function insert(text, s, e, cols, rows, options) {
    const o = options || {};
    cols = Math.max(1, Math.min(20, cols | 0));
    rows = Math.max(1, Math.min(50, rows | 0));
    const label = typeof o.label === 'function' ? o.label : n => `Spalte ${n}`; // i18n-ignore: Vorgabe, die App übergibt die Übersetzung
    const t = {
      kind: o.grid ? 'grid' : 'pipe',
      meta: o.headerColumn ? { kopfspalte: true } : {}, cols, align: new Array(cols).fill(null),
      header: o.header === false ? null : Array.from({ length: cols }, (_, c) => label(c + 1)),
    };
    t.rows = Array.from({ length: o.header === false ? rows : Math.max(0, rows - 1) }, () => new Array(cols).fill(''));
    if (!t.header && !t.rows.length) t.rows.push(new Array(cols).fill(''));
    if (o.grid) t.spans = { h: t.header ? ones(cols) : null, rows: t.rows.map(() => ones(cols)) };
    const f = format(t);
    const before = text.slice(0, s), after = text.slice(e);
    const pre = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const post = !after ? '\n' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const block = f.lines.join('\n');
    const base = s + pre.length;
    const lineStarts = offsets(f.lines);
    const pos = f.cell(t.header ? -1 : 0, 0, 0);
    const from = base + lineStarts[pos.line] + pos.from, to = base + lineStarts[pos.line] + pos.to;
    return { text: before + pre + block + post + after, selStart: from, selEnd: t.header ? to : from };
  }

  // ---------- Schritte per Rechtsklick in der Vorschau (line = erste Zeile der Tabelle, siehe tableAtLine) ----------

  /** Wendet fn(t) auf die Tabelle an, die in Zeile line beginnt; fn ändert t und liefert das Feld [r, c] für den Cursor (oder
   *  nichts: der Cursor bleibt, wo er war, verschoben um die Längenänderung, wenn er hinter der Tabelle stand). */
  function change(text, line, fn, caret) {
    const found = tableAtLine(text, line);
    if (!found) return null;
    const t = copy(found.t);
    const target = fn(t);
    if (target === false) return null;
    if (target) return replace(found.lines, t, target[0], target[1], false);
    const f = format(t);
    const out = [...found.lines.slice(0, found.t.start), ...f.lines, ...found.lines.slice(found.t.end)];
    const result = out.join('\n');
    const starts = offsets(found.lines);
    const tableStart = starts[found.t.start];
    const tableEnd = found.t.end < found.lines.length ? starts[found.t.end] : text.length;
    let pos = caret == null ? tableStart : caret;
    if (pos >= tableEnd) pos += result.length - text.length;
    else if (pos > tableStart) pos = tableStart;
    return { text: result, selStart: pos, selEnd: pos };
  }

  /** Format der Tabelle ändern: fn(meta) ändert das Objekt (oder liefert ein neues). Leere Angaben fallen weg. */
  function setMeta(text, line, fn, caret) {
    return change(text, line, t => {
      const next = fn(t.meta);
      t.meta = next && typeof next === 'object' && !Array.isArray(next) ? next : t.meta;
      for (const k of Object.keys(t.meta)) if (t.meta[k] == null || t.meta[k] === false) delete t.meta[k];
      return null;
    }, caret);
  }

  /** Titelzeile ein (die erste Zeile wird zum Kopf; ohne Zeilen Spaltentitel) oder aus (der Kopf wird zur ersten Zeile). */
  function toggleHeader(text, line, label, caret) {
    return change(text, line, t => {
      const name = c => (label ? label(c + 1) : `Spalte ${c + 1}`); // i18n-ignore: Vorgabe
      if (t.header) {
        t.rows.unshift(t.header);
        if (t.spans) { t.spans.rows.unshift(normSpans(t.spans.h, t.cols)); t.spans.h = null; }
        t.header = null;
      } else if (t.rows.length) {
        const sp = rowSpans(t, 0);
        t.header = t.rows.shift().map((x, c) => (sp[c] ? x || (label ? label(c + 1) : '') : ''));
        if (t.spans) { t.spans.h = sp; t.spans.rows.shift(); }
      } else {
        t.header = Array.from({ length: t.cols }, (_, c) => name(c));
        if (t.spans) t.spans.h = ones(t.cols);
      }
      swapHeader(t.meta, !!t.header);
      return null;
    }, caret);
  }

  /** Zeile einfügen über (where 'above') oder unter ('below') der Zeile r (-1 = Kopf: als erste Zeile). Cursor ins neue Feld. */
  function insertRow(text, line, r, where) {
    return change(text, line, t => {
      const i = r < 0 ? 0 : where === 'above' ? r : r + 1;
      addRow(t, i);
      shift(t.meta, 'row', i, 1);
      return [i, 0];
    });
  }

  function deleteRow(text, line, r, caret) {
    return change(text, line, t => {
      if (r >= 0 && r < t.rows.length) { removeRow(t, r); shift(t.meta, 'row', r, -1); }
      return null;
    }, caret);
  }

  /** Spalte i in einer Zeile einfügen: liegt i mitten in einem Feld über mehrere Spalten, wird dieses breiter, sonst kommt ein leeres
   *  Feld dazu. Liefert, ob dort ein neues Feld beginnt. */
  function insertColIn(texts, spans, i) {
    if (spans && i > 0 && i < spans.length && spans[i] === 0) {
      spans[startOf(spans, i)]++;
      spans.splice(i, 0, 0);
      texts.splice(i, 0, '');
      return false;
    }
    texts.splice(i, 0, '');
    if (spans) spans.splice(i, 0, 1);
    return true;
  }

  /** Spalte c einer Zeile löschen: ein Feld über mehrere Spalten wird schmaler (sein Text bleibt), ein einfaches fällt weg. */
  function deleteColIn(texts, spans, c) {
    if (spans) {
      if (spans[c] === 0) spans[startOf(spans, c)]--;
      else if (spans[c] > 1) { spans[c + 1] = spans[c] - 1; texts[c + 1] = texts[c]; }
      spans.splice(c, 1);
    }
    texts.splice(c, 1);
  }

  /** Spalte links ('left') oder rechts ('right') von Spalte c einfügen; Cursor in den Titel der neuen Spalte (oder ins erste Feld). */
  function insertColumn(text, line, c, where, label) {
    return change(text, line, t => {
      const i = where === 'left' ? c : c + 1;
      if (t.spans) {
        t.spans.h = t.header ? rowSpans(t, -1) : null;
        t.spans.rows = t.rows.map((_, r) => rowSpans(t, r));
      }
      if (t.header && insertColIn(t.header, t.spans ? t.spans.h : null, i)) t.header[i] = label ? label(i + 1) : '';
      t.align.splice(i, 0, null);
      t.rows.forEach((row, r) => insertColIn(row, t.spans ? t.spans.rows[r] : null, i));
      t.cols++;
      shift(t.meta, 'col', i, 1);
      return t.header ? [-1, i] : t.rows.length ? [0, i] : null;
    });
  }

  function deleteColumn(text, line, c, caret) {
    return change(text, line, t => {
      if (t.cols <= 1 || c < 0 || c >= t.cols) return null;
      if (t.spans) {
        t.spans.h = t.header ? rowSpans(t, -1) : null;
        t.spans.rows = t.rows.map((_, r) => rowSpans(t, r));
      }
      if (t.header) deleteColIn(t.header, t.spans ? t.spans.h : null, c);
      t.align.splice(c, 1);
      t.rows.forEach((row, r) => deleteColIn(row, t.spans ? t.spans.rows[r] : null, c));
      t.cols--;
      shift(t.meta, 'col', c, -1);
      return null;
    }, caret);
  }

  /** Einfache Tabelle in eine mit Rahmen umwandeln (Zeilen im Feld: aus «<br>» werden Textzeilen). */
  function toGrid(t) {
    t.kind = 'grid';
    t.spans = { h: t.header ? ones(t.cols) : null, rows: t.rows.map(() => ones(t.cols)) };
  }

  /** Feld (r, c; r = -1 für die Titelzeile) mit dem rechts daneben verbinden: der Text kommt untereinander, das Feld zieht sich über
   *  beide. Eine einfache Tabelle wird dafür zu einer mit Rahmen. Cursor ins Feld. */
  function mergeRight(text, line, r, c) {
    return change(text, line, t => {
      if (t.kind !== 'grid') toGrid(t);
      const texts = r < 0 ? t.header : t.rows[r];
      if (!texts) return false;
      const spans = rowSpans(t, r);
      const s = startOf(spans, c);
      const next = s + spans[s];
      if (next >= t.cols) return false;
      texts[s] = [texts[s], texts[next]].filter(Boolean).join('<br>');
      texts[next] = '';
      spans[s] += spans[next];
      spans[next] = 0;
      if (r < 0) t.spans.h = spans; else t.spans.rows[r] = spans;
      return [r, s];
    });
  }

  /** Feld über mehrere Spalten wieder teilen: der Text bleibt im ersten. */
  function splitCell(text, line, r, c) {
    return change(text, line, t => {
      if (t.kind !== 'grid') return false;
      const spans = rowSpans(t, r);
      const s = startOf(spans, c);
      if (spans[s] < 2) return false;
      for (let k = s; k < s + spans[s]; k++) spans[k] = 1;
      if (r < 0) t.spans.h = spans; else t.spans.rows[r] = spans;
      return [r, s];
    });
  }

  /** Tabelle umwandeln: 'grid' (mit Rahmen) oder 'pipe' (einfach; verbundene Felder werden geteilt, Textzeilen im Feld zu «<br>»). */
  function convert(text, line, kind, caret) {
    return change(text, line, t => {
      if (t.kind === kind) return false;
      if (kind === 'grid') toGrid(t);
      else { t.kind = 'pipe'; delete t.spans; }
      return null;
    }, caret);
  }

  /** Text eines Felds ändern, das in Zeile lineIndex steht (bei Tabellen mit Rahmen in einer seiner Textzeilen); cellIndex ist das
   *  wievielte Feld der Textzeile. fn(text) liefert den neuen Text (Teile mit «<br>»); danach wird die Tabelle ausgerichtet.
   *  Liefert den neuen Text oder null. */
  function editCell(text, lineIndex, cellIndex, fn) {
    const lines = linesOf(text);
    const a = at(text, offsets(lines)[lineIndex] || 0);
    if (!a || a.row === -2) return null;
    const t = copy(a.t);
    const spans = rowSpans(t, a.row);
    const c = startCols(spans)[cellIndex];
    if (c == null) return null;
    const texts = a.row < 0 ? t.header : t.rows[a.row];
    if (!texts) return null;
    const next = fn(texts[c] || '');
    if (next == null) return null;
    texts[c] = next;
    return [...lines.slice(0, a.t.start), ...format(t).lines, ...lines.slice(a.t.end)].join('\n');
  }

  global.NoNotesTables = {
    META_RE, rowCells, splitRow, splitParts, cellParts, cellsOf, isRow, isBorder, isTableLine, hasGrid, isDelimiter, codeMask, inCode, realign, readMeta,
    parseAt, format, at, tableAtLine, shift, swapHeader, normSpans,
    lineBreak, togglePrefix, joinLine, typed, snap, editCell,
    move, enter, newRow, insert, setMeta, toggleHeader, insertRow, deleteRow, insertColumn, deleteColumn, mergeRight, splitCell, convert,
  };
})(window);

/* ---- nonotes-editor/src/markdown.js ---- */
/* NoNotes – kleiner, sicherer Markdown-Renderer.
   Unterstützt Überschriften, Absätze mit Zeilenumbrüchen, Listen (auch verschachtelt, auch
   Aufgaben), Zitate, Codeblöcke, Trennlinien, fett/kursiv/durchgestrichen, Code, Links,
   Bilder, automatische Links, [[Titel]]-Verweise auf Notizen (auch [[Titel*]], Querverweis) sowie die NoNotes-Zeilen
   "? Frage" und "! Antwort" (auch in Listen und mehrzeilig als "?!```" … "```", siehe questions.js). Aller Text wird escaped; URLs
   sind auf sichere Schemata beschränkt.

   Videos (YouTube, Vimeo, Dailymotion; siehe embeds.js): Steht eine Zeile allein aus einer solchen Adresse oder aus ![Titel](Adresse) und
   ist options.embeds gesetzt, entsteht eine Karte «Video von … laden». Sie enthält keinen Rahmen und löst keine Anfrage aus; die Seite baut
   den Rahmen erst nach einem Klick (siehe docs/EMBEDS.md in NoNotes). Ohne options.embeds (Druck, Listen) wird aus ![Titel](Videoadresse) ein Link statt
   eines Bildes, damit der Browser die Seite des Anbieters nicht als Bild abruft. */
(function (global) {
  'use strict';

  // Texte über das Label-Modul des Pakets (labels.js, wird zuerst geladen); der Gastgeber kann jeden Text ersetzen.
  const { t, tn, N_ } = global.NoNotesEditorLabels;

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  const FILE_EXT_RE = /\.(md|markdown|txt|html?|png|jpe?g|gif|svg|webp|pdf|json|csv|js|css|zip|sqlite|db)$/i;

  /** Prüft und normalisiert eine Link-Adresse. Adressen ohne Schema wie www.beispiel.ch oder
   *  beispiel.ch/seite bekommen https://, relative Dateipfade bleiben erhalten. */
  function safeUrl(url) {
    const u = String(url || '').trim();
    if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return null; // andere Schemata (javascript:, data:) nicht zulassen
    if (/^www\./i.test(u)) return 'https://' + u;
    if (/^(#|\/|\.\/|\.\.\/)/.test(u)) return u; // relative Pfade und Anker
    const host = u.split(/[/?#]/)[0];
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}(:\d+)?$/i.test(host) && !FILE_EXT_RE.test(host)) return 'https://' + u;
    if (/^[\w.-]+(\/|$)/.test(u)) return u; // relative Dateipfade wie notes/x.md
    return null;
  }

  // ---------- Pfade auf Dateien und Ordner (v2.12.0) ----------
  // Netzwerkpfade \\server\freigabe\…, Laufwerkspfade C:\… und file://-Adressen werden zu Links. Frei im Text endet ein Pfad beim ersten
  // Leerzeichen (Satzzeichen am Ende gehören nicht dazu); mit Leerzeichen in spitzen Klammern <\\server\Projekte\Angebot 2026.docx> oder
  // als Ziel eines Links [Angebot](<…>). Lokal öffnet der Link die Datei im Browser; im Dienst sperren Browser solche Links, dort kopiert
  // ein Klick den Pfad (der Editor, editor.js). Bilder mit einem solchen Pfad zeigt nur die lokale Version (configure({ localFiles })).

  const conf = { localFiles: true };
  // wie TOKEN_SRC in placeholders.js: {{?Name}} oder {{?Name: Wert}}, der Wert darf {{datum+7}} enthalten
  const PH_RE = /^\{\{\?([^{}:\n]+?)(?::[ \t]?((?:\{\{[^{}\n]*\}\}|[^\n])*?))?\}\}/;
  /** Einstellungen der Ausprägung: localFiles = Pfade lassen sich öffnen (lokale Version, Seite aus einer Datei). */
  function configure(o) { if (o && typeof o.localFiles === 'boolean') conf.localFiles = o.localFiles; }

  const UNC_RE = /^\\\\([^\\/\s<>"|*?:]+)((?:\\[^\\<>"|*?:\n]*)*)$/;
  const DRIVE_RE = /^([A-Za-z]):\\([^<>"|*?:\n]*)$/;
  const FILE_URL_RE = /^file:\/\/[^<>"\n]*$/i;
  const encodeSeg = s => encodeURIComponent(s).replace(/%24/g, '$');

  /** Pfad oder file://-Adresse → { href (file://…), path (zum Kopieren, Windows-Schreibweise), folder } oder null. */
  function pathInfo(raw) {
    const p = String(raw == null ? '' : raw).trim();
    let m;
    const folderOf = last => !last || !/\.[A-Za-z0-9]{1,8}$/.test(last);
    if ((m = UNC_RE.exec(p))) {
      const segs = m[2].split('\\').slice(1);
      if (!segs.length || !segs[0]) return null; // mindestens \\server\freigabe
      return { href: 'file://' + m[1] + '/' + segs.map(encodeSeg).join('/'), path: p, folder: folderOf(segs[segs.length - 1]) };
    }
    if ((m = DRIVE_RE.exec(p))) {
      const segs = m[2].split('\\');
      return { href: 'file:///' + m[1].toUpperCase() + ':/' + segs.map(encodeSeg).join('/'), path: p, folder: folderOf(segs[segs.length - 1]) };
    }
    if (FILE_URL_RE.test(p)) {
      const href = p.replace(/ /g, '%20');
      let decoded = href;
      try { decoded = decodeURIComponent(href); } catch (e) { /* so lassen */ }
      const rest = decoded.replace(/^file:\/\//i, '').replace(/^localhost(?=\/)/i, '');
      let path;
      if (/^\/[A-Za-z]:\//.test(rest)) path = rest.slice(1).replace(/\//g, '\\');          // file:///C:/… → C:\…
      else if (rest.startsWith('/')) path = rest;                                            // file:///home/… (Linux, macOS)
      else path = '\\\\' + rest.replace(/\//g, '\\');                                        // file://server/… → \\server\…
      const last = rest.split('/').pop();
      return { href, path, folder: folderOf(last) };
    }
    return null;
  }

  /** Text aus der Zwischenablage, der nur aus Pfaden besteht (etwa «Als Pfad kopieren» im Explorer: "C:\Projekte\Angebot 2026.docx"):
   *  Pfade mit Leerzeichen in spitze Klammern, Anführungszeichen weg, einer je Zeile. Sonst null (normal einfügen). */
  function pastePaths(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length || lines.length > 50) return null;
    let changed = false;
    const out = [];
    for (const line of lines) {
      const bare = /^"(.*)"$/.exec(line) ? line.slice(1, -1) : line;
      if (!(UNC_RE.test(bare) || DRIVE_RE.test(bare))) return null;
      const next = /\s/.test(bare) ? `<${bare}>` : bare;
      if (next !== line) changed = true;
      out.push(next);
    }
    return changed ? out.join('\n') : null;
  }

  /** Link auf einen Pfad: Symbol für Ordner oder Datei, voller Pfad als Tooltip, öffnet in einem neuen Tab. */
  function pathLinkHtml(info, labelHtml) {
    return `<a href="${escapeHtml(info.href)}" class="md-path ${info.folder ? 'md-path-folder' : 'md-path-file'}" data-path="${escapeHtml(info.path)}" title="${escapeHtml(info.path)}" target="_blank" rel="noopener noreferrer">` +
      `<span class="md-path-icon" aria-hidden="true"></span>${labelHtml}</a>`;
  }

  /** Ein Pfad frei im Text ab dieser Stelle (\\server\… oder C:\… oder file://…), ohne Satzzeichen am Ende; sonst null. */
  function barePathAt(rest) {
    const m = /^(?:\\\\[^\\/\s<>"|*?:]+\\[^\s<>"|*?:]*|[A-Za-z]:\\[^\s<>"|*?:]*|file:\/\/[^\s<>"]+)/i.exec(rest);
    if (!m) return null;
    const raw = m[0].replace(/[.,;:!?)\]'"]+$/, '');
    return pathInfo(raw) ? raw : null;
  }

  const pathBoundary = c => c === undefined || /[\s(\["'>]/.test(c);

  // ---------- Hervorheben (v1.4.0): ==Text== und ==Text=={farbe} ----------
  // Die 16 Knotenfarben der Erweiterung «tag-colors» von NoNotes: Kennung (Deutsch), englischer Name, Anzeigename (Schlüssel für t()),
  // weitere Schreibweisen. Die Füllfarben stehen in editor.css (.md-hl-<kennung>), nicht hier.
  const HL_DEFS = [
    ['rot', 'red', N_('Rot'), []], ['orange', 'orange', N_('Orange'), []], ['bernstein', 'amber', N_('Bernstein'), []],
    ['gelb', 'yellow', N_('Gelb'), []], ['limette', 'lime', N_('Limette'), []], ['gruen', 'green', N_('Grün'), ['grün']],
    ['smaragd', 'emerald', N_('Smaragd'), []], ['tuerkis', 'teal', N_('Türkis'), ['türkis']], ['cyan', 'cyan', N_('Cyan'), []],
    ['himmelblau', 'sky', N_('Himmelblau'), []], ['blau', 'blue', N_('Blau'), []], ['indigo', 'indigo', N_('Indigo'), []],
    ['violett', 'violet', N_('Violett'), []], ['purpur', 'purple', N_('Purpur'), []], ['pink', 'pink', N_('Pink'), []],
    ['grau', 'gray', N_('Grau'), ['grey']],
  ];
  const HL_BY_NAME = new Map();
  for (const [id, en, , more] of HL_DEFS) for (const n of [id, en, ...more]) HL_BY_NAME.set(n, id);
  /** Kennung (Deutsch) zu einem Farbnamen, deutsch oder englisch, gross oder klein, mit Umlaut; sonst null. */
  function highlightId(name) { return HL_BY_NAME.get(String(name == null ? '' : name).trim().toLowerCase()) || null; }

  /** Ab Stelle i steht «==»: ein Hervorheben `==Text==` oder `==Text=={farbe}`? → { end, innerStart, innerEnd, color (Kennung oder null =
   *  gelb), name (der geschriebene Name oder null), suffixStart (Beginn von «{farbe}» oder end), known } oder null. Innen steht ein
   *  Zeichen ohne Leerraum am Rand; Code in Backticks wird übersprungen, «\==» schliesst nicht. Ein unbekannter Name im Suffix wird kein
   *  Teil davon (`{foo}` bleibt Text, die Farbe ist die vorgegebene). */
  function scanHighlight(src, i) {
    if (src[i] !== '=' || src[i + 1] !== '=') return null;
    const a = i + 2;
    if (a >= src.length || /[\s=]/.test(src[a])) return null;
    for (let j = a; j < src.length; j++) {
      const c = src[j];
      if (c === '`') { const close = src.indexOf('`', j + 1); if (close > j) j = close; continue; }
      if (c === '\\' && src[j + 1] === '=') { j++; continue; }
      if (c === '=' && src[j + 1] === '=' && j > a && !/\s/.test(src[j - 1])) {
        const sm = /^\{([^{}\n]*)\}/.exec(src.slice(j + 2));
        const id = sm ? highlightId(sm[1]) : null;
        const end = j + 2 + (id ? sm[0].length : 0);
        return { end, innerStart: a, innerEnd: j, color: id, name: id ? sm[1].trim() : null, suffixStart: j + 2, known: !!id };
      }
    }
    return null;
  }

  /** Alle Hervorhebungen einer Zeile (ohne Code, ohne «\==»), in der Reihenfolge ihres Auftretens: [{ start, end, innerStart, innerEnd, color, … }]. */
  function findHighlights(line) {
    const src = String(line == null ? '' : line);
    const out = [];
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === '`') { const close = src.indexOf('`', i + 1); if (close > i) i = close; continue; }
      if (c === '\\' && src[i + 1] === '=') { i++; continue; }
      if (c === '=' && src[i + 1] === '=') {
        const h = scanHighlight(src, i);
        if (h) { out.push(Object.assign({ start: i }, h)); i = h.end - 1; continue; }
        while (src[i + 1] === '=') i++; // eine Folge von «=» ist keine Öffnung
      }
    }
    return out;
  }

  /** Erzeugt den Textrenderer: escaped und hebt optional Suchtreffer hervor. */
  function makeText(highlight) {
    if (!highlight) return s => escapeHtml(s);
    const re = new RegExp(escapeRegExp(highlight), 'gi');
    return s => {
      let out = '';
      let last = 0;
      let m;
      const str = String(s);
      while ((m = re.exec(str))) {
        out += escapeHtml(str.slice(last, m.index)) + '<mark>' + escapeHtml(m[0]) + '</mark>';
        last = m.index + m[0].length;
        if (!m[0].length) re.lastIndex++;
      }
      return out + escapeHtml(str.slice(last));
    };
  }

  // ---------- Inline ----------

  /** Link auf eine Notiz dieser App (v2.7.0, ctx.noteLink): öffnet sich in der App; ohne eigenen Linktext steht der Titel der Notiz da. */
  function noteLinkHtml(nl, url, labelHtml, ctx) {
    const label = labelHtml || ctx.text(nl.title || url);
    return `<a href="${escapeHtml(url)}" class="md-note${nl.missing ? ' missing' : ''}"${nl.id != null ? ` data-note-id="${nl.id}"` : ''}${nl.area ? ` data-area="${escapeHtml(nl.area)}"` : ''}` +
      `${nl.missing ? ` title="${escapeHtml(t('Diese Notiz gibt es nicht (mehr).'))}"` : ''}>${label}</a>`;
  }

  /* Ziele von [[Verweisen]] (ctx.resolveRef → { id, label }, seit v1.1.0 wahlweise auch href, title, className, data): die Adresse geht
     durch safeUrl (sonst «#»), Klassen nur als Wörter aus Buchstaben, Ziffern, - und _, data als data-*-Attribute (Namen in camelCase
     oder mit Bindestrich; data-title und data-note-id bleiben dem Renderer). */
  const refHref = ref => (ref.href ? safeUrl(ref.href) || '#' : '#');
  const refClasses = ref => String(ref.className || '').split(/\s+/).filter(c => /^[A-Za-z_][\w-]*$/.test(c)).map(c => ' ' + c).join('');
  function refData(ref) {
    if (!ref.data || typeof ref.data !== 'object') return '';
    let out = '';
    for (const [k, v] of Object.entries(ref.data)) {
      if (v == null || v === false) continue;
      const name = String(k).replace(/[A-Z]/g, c => '-' + c.toLowerCase());
      if (!/^[a-z][a-z0-9-]*$/.test(name) || name === 'title' || name === 'note-id') continue;
      out += ` data-${name}="${escapeHtml(v === true ? '' : v)}"`;
    }
    return out;
  }

  function renderInline(src, ctx) {
    const text = ctx.text;
    let out = '';
    let i = 0;
    const n = src.length;

    const emit = s => { out += text(s); };

    while (i < n) {
      const ch = src[i];

      // Code
      if (ch === '`') {
        const close = src.indexOf('`', i + 1);
        if (close > i) {
          out += '<code>' + escapeHtml(src.slice(i + 1, close)) + '</code>';
          i = close + 1;
          continue;
        }
      }

      // Ausfüllbarer Platzhalter {{?Name}} (offen, gelb) oder {{?Name: Wert}} (ausgefüllt, fein unterstrichen); im Druck nur der Wert
      if (ch === '{' && src[i + 1] === '{' && src[i + 2] === '?') {
        const m = PH_RE.exec(src.slice(i));
        const name = m ? m[1].trim().replace(/\s+/g, ' ') : '';
        if (name) {
          if (ctx.options.placeholders === 'plain') out += m[2] === undefined ? text(`[${name}]`) : renderInline(m[2], ctx);
          else if (m[2] === undefined) out += `<span class="md-ph open" data-ph="${escapeHtml(name)}" title="${escapeHtml(t('Platzhalter «{name}»: noch auszufüllen', { name }))}">${text(name)}</span>`;
          else out += `<span class="md-ph" data-ph="${escapeHtml(name)}" title="${escapeHtml(t('Platzhalter «{name}»', { name }))}">${renderInline(m[2], ctx)}</span>`;
          i += m[0].length;
          continue;
        }
      }

      // @kürzel und (@kürzel) als Personen-Marke (nur in Fragen und Entscheiden: ctx.people)
      if (ctx.people && (ch === '@' || (ch === '(' && src[i + 1] === '@')) && (i === 0 || /[\s(]/.test(src[i - 1]))) {
        const m = /^(\(?)@(\p{L}[\p{L}\p{N}_.-]*)(\)?)/u.exec(src.slice(i));
        if (m) {
          const handle = m[2].replace(/[.-]+$/, ''); // Satzzeichen am Ende gehören nicht dazu
          const optional = m[1] === '(' && m[3] === ')' && handle === m[2];
          if (m[1] === '(' && !optional) { emit('('); i += 1; continue; } // "(@x" ohne Klammer zu: nur die Klammer ist Text
          out += `<span class="md-person${optional ? ' optional' : ''}" data-handle="${escapeHtml(handle)}"${optional ? ` title="${escapeHtml(t('optional'))}"` : ''}>@${escapeHtml(handle)}</span>`;
          i += (optional ? 2 : 0) + 1 + handle.length;
          continue;
        }
      }

      // Bild ![alt](src) – auch Anhänge att:ID
      if (ch === '!' && src[i + 1] === '[') {
        const m = /^!\[([^\]]*)\]\((?:<([^>\n]+)>|([^)\s]+))(?:\s+"([^"]*)")?\)/.exec(src.slice(i));
        const file = m ? pathInfo(m[2] || m[3]) : null;
        if (file) { // Bild mit einem Pfad (v2.12.0): lokal das Bild, im Dienst ein Link auf den Pfad
          out += conf.localFiles
            ? `<img src="${escapeHtml(file.href)}" alt="${escapeHtml(m[1])}" class="md-path-img" data-path="${escapeHtml(file.path)}"${m[4] ? ` title="${escapeHtml(m[4])}"` : ''}>`
            : pathLinkHtml(file, text(m[1] || file.path));
          i += m[0].length;
          continue;
        }
        if (m && m[2]) { emit(m[0]); i += m[0].length; continue; } // <…> nur für Pfade
        if (m) {
          m[2] = m[3]; m[3] = m[4];
          const att = /^att:(\d+)$/.exec(m[2]);
          let url = null;
          if (att) url = ctx.resolveAttachment ? ctx.resolveAttachment(Number(att[1])) : null;
          else url = safeUrl(m[2]);
          const video = !att && global.NoNotesEmbeds ? global.NoNotesEmbeds.parse(m[2]) : null;
          if (video) { // eine Videoadresse ist kein Bild: als Link zeigen
            out += `<a href="${escapeHtml(video.watchUrl)}" target="_blank" rel="noopener noreferrer" class="md-video-link">▶ ${text(m[1] || t('Video: {anbieter}', { anbieter: video.name }))}</a>`;
          } else if (url) out += `<img src="${escapeHtml(url)}" alt="${escapeHtml(m[1])}"${m[3] ? ` title="${escapeHtml(m[3])}"` : ''}${att ? ` class="md-att" data-attachment-id="${att[1]}"` : ''}>`;
          else if (att) out += `<span class="md-missing" title="${escapeHtml(t('Anhang {nummer} fehlt', { nummer: att[1] }))}">${text(t('[Bild „{name}“ fehlt]', { name: m[1] || t('Anhang') }))}</span>`;
          else emit(m[0]);
          i += m[0].length;
          continue;
        }
      }

      // [[Titel]] und [[Titel*]] (Querverweis: dazu eine gestrichelte Linie in der Mindmap, siehe links.js in NoNotes); [[Titel#42]]
      // meint genau die Notiz 42 und zeigt nur den Titel (ctx.resolveRef, seit 2.9.0)
      if (ch === '[' && src[i + 1] === '[') {
        const close = src.indexOf(']]', i + 2);
        if (close > i) {
          const raw = src.slice(i + 2, close).trim();
          const cross = raw.endsWith('*');
          const target = (cross ? raw.slice(0, -1) : raw).trim();
          const ref = (ctx.resolveRef ? ctx.resolveRef(target) : null) || { id: ctx.resolveTitle ? ctx.resolveTitle(target) : null, label: target };
          const id = ref.id, title = ref.label != null ? ref.label : target;
          out += `<a href="${escapeHtml(refHref(ref))}" class="md-wiki${cross ? ' md-wiki-cross' : ''}${id == null ? ' missing' : ''}${refClasses(ref)}" data-title="${escapeHtml(title)}"` +
            `${id != null ? ` data-note-id="${escapeHtml(id)}"` : ''}${refData(ref)}${ref.title ? ` title="${escapeHtml(ref.title)}"` : ''}>${text(title)}</a>`;
          i = close + 2;
          continue;
        }
      }

      // Link [text](url)
      if (ch === '[') {
        const m = /^\[([^\]]+)\]\((?:<([^>\n]+)>|([^)\s]+))(?:\s+"([^"]*)")?\)/.exec(src.slice(i));
        if (m) m.splice(2, 2, m[2] || m[3]); // Ziel mit oder ohne spitze Klammern: [0] alles, [1] Text, [2] Ziel, [3] Titel
        const nl = m && ctx.noteLink ? ctx.noteLink(m[2]) : null;
        const file = m && !nl ? pathInfo(m[2]) : null;
        if (file) { out += pathLinkHtml(file, renderInline(m[1], ctx)); i += m[0].length; continue; } // Pfad (v2.12.0)
        if (nl) {
          out += noteLinkHtml(nl, m[2], m[1] === m[2] ? null : renderInline(m[1], ctx), ctx);
          i += m[0].length;
          continue;
        }
        if (m) {
          const url = safeUrl(m[2]);
          if (url) out += `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"${m[3] ? ` title="${escapeHtml(m[3])}"` : ''}>${renderInline(m[1], ctx)}</a>`;
          else out += renderInline(m[1], ctx);
          i += m[0].length;
          continue;
        }
      }

      // Hervorheben ==Text== (gelb) und ==Text=={farbe}; «\==» bleibt Text (v1.4.0)
      if (ch === '=' && src[i + 1] === '=') {
        const hl = scanHighlight(src, i);
        if (hl) {
          out += `<mark class="md-hl md-hl-${hl.color || 'gelb'}${hl.color ? '' : ' md-hl-default'}">` + renderInline(src.slice(hl.innerStart, hl.innerEnd), ctx) + '</mark>';
          i = hl.end;
          continue;
        }
        let j = i; while (src[j] === '=') j++; // eine Folge von «=» ohne Hervorheben ist Text
        emit(src.slice(i, j));
        i = j;
        continue;
      }
      if (ch === '\\' && src[i + 1] === '=' && src[i + 2] === '=') { // «\==» schreibt «==» als Text
        let j = i + 1; while (src[j] === '=') j++;
        emit(src.slice(i, j));
        i = j;
        continue;
      }

      // Fett / kursiv / durchgestrichen
      const em = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/.exec(src.slice(i));
      if (em) { out += '<strong>' + renderInline(em[2], ctx) + '</strong>'; i += em[0].length; continue; }
      const del = /^~~(?=\S)([\s\S]*?\S)~~/.exec(src.slice(i));
      if (del) { out += '<del>' + renderInline(del[1], ctx) + '</del>'; i += del[0].length; continue; }
      const it = /^(\*|_)(?=\S)([^*_]*?\S)\1(?![\w*_])/.exec(src.slice(i));
      if (it && (i === 0 || !/\w/.test(src[i - 1]))) { out += '<em>' + renderInline(it[2], ctx) + '</em>'; i += it[0].length; continue; }

      // Pfad in spitzen Klammern, auch mit Leerzeichen: <\\server\Projekte\Angebot 2026.docx> (v2.12.0)
      if (ch === '<') {
        const m = /^<((?:\\\\|[A-Za-z]:\\|file:\/\/)[^<>\n]+)>/i.exec(src.slice(i));
        const file = m ? pathInfo(m[1]) : null;
        if (file) { out += pathLinkHtml(file, text(m[1])); i += m[0].length; continue; }
      }

      // Adresse einer Notiz dieser App (auch file:// in der lokalen Version): Link mit dem Titel der Notiz
      if (ctx.noteLink && (ch === 'h' || ch === 'f') && (i === 0 || !/[\w@]/.test(src[i - 1]))) {
        const um = /^(?:https?|file):\/\/[^\s<>()\]]+[^\s<>()\].,;:!?'"]/.exec(src.slice(i));
        const nl = um ? ctx.noteLink(um[0]) : null;
        if (nl) { out += noteLinkHtml(nl, um[0], null, ctx); i += um[0].length; continue; }
      }

      // Pfad frei im Text: \\server\freigabe\…, C:\… oder file://… (v2.12.0); endet beim Leerzeichen
      if ((ch === '\\' || ch === 'f' || ch === 'F' || src[i + 1] === ':') && pathBoundary(i === 0 ? undefined : src[i - 1])) {
        const raw = barePathAt(src.slice(i));
        if (raw) { out += pathLinkHtml(pathInfo(raw), text(raw)); i += raw.length; continue; }
      }

      // Automatischer Link (https://… oder www.…)
      const auto = /^(https?:\/\/|www\.)[^\s<>()\]]+[^\s<>()\].,;:!?'"]/.exec(src.slice(i));
      if (auto && (i === 0 || !/[\w@]/.test(src[i - 1]))) {
        const href = /^www\./i.test(auto[0]) ? 'https://' + auto[0] : auto[0];
        out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${text(auto[0])}</a>`;
        i += auto[0].length;
        continue;
      }

      // Normaler Text bis zum nächsten Sonderzeichen (mit Personen-Marken auch bis "@" und "(")
      const stops = (ctx.people ? '`![*_~hw@(' : '`![*_~hw') + 'f\\<{=';
      let j = i + 1;
      // ein Laufwerkspfad beginnt mit einem Buchstaben: vor «X:\» anhalten, wenn davor ein Leerzeichen oder der Anfang steht
      while (j < n && !stops.includes(src[j]) && !(src[j + 1] === ':' && src[j + 2] === '\\' && /[A-Za-z]/.test(src[j]) && pathBoundary(src[j - 1]))) j++;
      emit(src.slice(i, j));
      i = j;
    }
    return out;
  }

  // ---------- Blöcke ----------

  function makeCtx(options) {
    options = options || {};
    return { text: makeText(options.highlight), resolveTitle: options.resolveTitle, resolveRef: options.resolveRef, noteLink: options.noteLink || null, resolveAttachment: options.resolveAttachment, interactiveTasks: !!options.interactiveTasks, lineMap: !!options.lineMap, embeds: !!options.embeds, embedLoad: options.embedLoad, people: !!options.people,
      inBlock: !!options.inBlock, lineOffset: options.lineOffset || 0, options,
      // Tabellen: Format der Erweiterungen (tableFormat) und die Quellzeile (data-src) nur dort, wo sie im Text stimmt
      tableFormat: typeof options.tableFormat === 'function' ? options.tableFormat : null, tableSrc: options.tableSrc !== false && !options.inBlock,
      skip: new Set() }; // skip: Zeilen "```" am Ende von Blöcken einer abgeschalteten Art (v1.3.0), nicht gezeichnet
  }

  /** Nur Zeilenformatierung (fett, Code, Links, [[Verweise]]), z. B. für Listeneinträge und den Druck. */
  function inline(src, options) {
    return renderInline(String(src == null ? '' : src), makeCtx(options));
  }

  /** Karte für eine Zeile, die allein aus einer Videoadresse besteht (bloss oder als ![Titel](Adresse)); sonst null. */
  function embedCard(line, ctx, lineAttr) {
    const E = global.NoNotesEmbeds;
    if (!E) return null;
    const trimmed = line.trim();
    let url = null;
    let title = '';
    const img = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/.exec(trimmed);
    if (img) { url = img[2]; title = img[1].trim(); }
    else if (/^https?:\/\/\S+$/i.test(trimmed)) url = trimmed;
    const v = url ? E.parse(url) : null;
    if (!v) return null;
    const canLoad = ctx.embedLoad ? !!ctx.embedLoad(v.provider) : true;
    const name = escapeHtml(v.name);
    return `<div class="md-embed" data-provider="${escapeHtml(v.provider)}" data-embed="${escapeHtml(v.embedUrl)}" data-title="${escapeHtml(title || t('Video: {anbieter}', { anbieter: v.name }))}"${lineAttr}>` +
      '<div class="md-embed-card"><span class="md-embed-icon" aria-hidden="true">▶</span><div class="md-embed-text">' +
      `<strong>${escapeHtml(title || t('Video von {anbieter}', { anbieter: v.name }))}</strong>` +
      `<small>${escapeHtml(canLoad ? t('Beim Laden erfährt {anbieter} deine IP-Adresse.', { anbieter: v.name }) : t('Hier lässt {anbieter} das Einbetten nicht zu. Öffne das Video auf der Seite des Anbieters.', { anbieter: v.name }))}</small></div>` +
      (canLoad ? `<button type="button" class="md-embed-load">${escapeHtml(t('Video laden'))}</button>` : '') +
      `<a class="md-embed-open" href="${escapeHtml(v.watchUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('Auf {anbieter} öffnen', { anbieter: v.name }))}</a>` +
      '</div></div>';
  }

  /** Hinweis auf die Unter-Einträge eines Blocks: «2 von 3 Unterentscheiden offen» oder «Alle 3 Unterentscheide getroffen».
   *  counts: { decisions, decisionsOpen, questions, questionsOpen }; answered: der Block selbst ist entschieden (offene Unter-Einträge
   *  sind dann eine Warnung). Auch für die Übersicht und den Druck. */
  function subEntriesHtml(counts, answered) {
    const parts = [];
    const c = counts || {};
    for (const [n, open, kind] of [[c.decisions || 0, c.decisionsOpen || 0, 'decision'], [c.questions || 0, c.questionsOpen || 0, 'question']]) {
      if (!n) continue;
      const label = kind === 'decision'
        ? (open ? tn('{offen} von {n} Unterentscheid offen', '{offen} von {n} Unterentscheiden offen', n, { offen: open }) : tn('{n} Unterentscheid getroffen', 'Alle {n} Unterentscheide getroffen', n))
        : (open ? tn('{offen} von {n} Unterfrage offen', '{offen} von {n} Unterfragen offen', n, { offen: open }) : tn('{n} Unterfrage beantwortet', 'Alle {n} Unterfragen beantwortet', n));
      parts.push(`<span class="md-progress md-q-subs${open ? (answered ? ' warn' : '') : ' complete'}">${escapeHtml(label)}</span>`);
    }
    return parts.join('');
  }

  /** Zähler der Unter-Einträge aus den children eines Blocks (questions.js). */
  function countChildren(children) {
    const of = kind => children.filter(c => c.kind === kind);
    return { decisions: of('decision').length, decisionsOpen: of('decision').filter(c => !c.answer).length, questions: of('question').length, questionsOpen: of('question').filter(c => !c.answer).length };
  }

  /** Abzeichen der Termine einer Zeile (v3.0.0): die Erinnerungen klein mit Glocke, dann die Frist. done: erledigt oder beantwortet
   *  (ohne Dringlichkeit). data-date trägt den Termin (die Oberfläche öffnet bei einem Klick die Datumsauswahl). */
  function dueBadges(due, reminders, done) {
    const D = global.NoNotesDates;
    if (!D || !due) return '';
    const today = D.todayIso();
    const rem = (reminders || []).map(r => {
      const u = done || D.datePart(r) < today ? 'past' : D.urgency(r);
      return `<span class="md-due md-reminder due ${u}" data-date="${escapeHtml(r)}" title="${escapeHtml(t('Erinnerung {datum}', { datum: D.formatDue(r) }))}">${escapeHtml(D.formatDue(r))}</span>`;
    }).join('');
    return rem + `<span class="md-due due ${done ? 'none' : D.urgency(due)}" data-date="${escapeHtml(due)}"${rem ? ` title="${escapeHtml(t('Frist {datum}', { datum: D.formatDue(due) }))}"` : ''}>${escapeHtml(done ? D.formatDue(due) : D.dueLabel(due))}</span>`;
  }

  /** Öffnerzeile eines Blocks einer abgeschalteten Art (v1.3.0) als HTML: «?!```» bleibt wie geschrieben stehen, der Titel dahinter wird
   *  wie sonst gezeichnet. text: die Zeile ohne Listenzeichen. */
  function disabledOpenerHtml(text, ctx) {
    const m = /^(\s*\?!?\s?```)(.*)$/.exec(text);
    return m ? escapeHtml(m[1].trim()) + renderInline(m[2], ctx) : renderInline(text, ctx);
  }

  /** Kasten für eine Frage oder einen Entscheid (einzeilig, in einer Liste oder als Block); lines ist der Text, in dem qb steht. */
  function entryHtml(qb, lines, ctx, lineAttr) {
    const answered = !!qb.answer;
    const decision = qb.kind === 'decision';
    const D = global.NoNotesDates;
    const options = ctx.options || {};
    const dueHtml = dueBadges(qb.due, qb.reminders, answered);
    const decidedHtml = decision && answered && qb.decided && D
      ? `<div class="md-decided">${escapeHtml(t('Entschieden {datum}', { datum: D.formatDue(qb.decided) }))}</div>`
      : '';
    const mark = answered ? '✓' : decision ? '?!' : '?';
    let details = '';
    if (qb.block) {
      // Die Zeilen im Block bleiben an ihrem Platz (die Titelzeile wird leer), damit data-line und Aufgaben stimmen
      const inner = global.NoNotesQuestions.contentLines(lines, qb); // im Listenpunkt ohne dessen Einrückung
      if (qb.titleLine != null) inner[qb.titleLine - qb.contentStart] = '';
      const used = inner.filter(l => l.trim());
      const cut = used.length ? Math.min(...used.map(l => (/^\s*/.exec(l) || [''])[0].length)) : 0;
      const html = render(inner.map(l => l.slice(Math.min(cut, (/^\s*/.exec(l) || [''])[0].length))).join('\n'),
        Object.assign({}, options, { inBlock: true, lineOffset: ctx.lineOffset + qb.contentStart }));
      if (html.trim()) details = `<div class="md-q-details">${html}</div>`;
    }
    const subs = qb.block && qb.children.length ? subEntriesHtml(countChildren(qb.children), answered) : '';
    const title = qb.text ? renderInline(qb.text, Object.assign({}, ctx, { people: true })) : '';
    const answerOptions = Object.assign({}, options, { lineMap: false, inBlock: false, lineOffset: 0, interactiveTasks: false, tableSrc: false });
    return `<div class="md-q${decision ? ' md-decision' : ''}${qb.block ? ' md-q-block' : ''} ${answered ? 'answered' : 'open'}"${lineAttr}><span class="md-mark" aria-hidden="true">${mark}</span><div class="md-q-body"><div class="md-q-text">${title}${dueHtml}${subs}</div>` +
      details + (answered ? `<div class="md-a">${decidedHtml}${render(qb.answer, answerOptions)}</div>` : '') + '</div></div>';
  }

  // ---------- Tabellen (v2.10.0) ----------

  // Was Erweiterungen an einer Tabelle setzen dürfen (über tableFormat): Klassen und diese Eigenschaften, Werte ohne url() u. ä.
  const TABLE_PROPS = new Set(['width', 'min-width', 'max-width', 'height', 'min-height', 'background', 'background-color', 'color',
    'font-weight', 'font-style', 'text-decoration', 'text-align', 'vertical-align', 'white-space', 'border-color', 'padding']);
  const TABLE_VALUE = /^[#\w\s.,%()+-]+$/;
  const unescapePipe = s => String(s).replace(/\\\|/g, '|');

  /** { class: 'a b', 'font-weight': 'bold', fontStyle: … } → { classes, css } mit nur erlaubten Angaben. */
  function formatAttrs(spec) {
    const classes = [], css = [];
    if (!spec || typeof spec !== 'object') return { classes, css };
    for (const [k, v] of Object.entries(spec)) {
      if (k === 'class') { for (const c of String(v).split(/\s+/)) if (/^[a-z][a-z0-9_-]*$/i.test(c)) classes.push(c); continue; }
      const prop = k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
      const val = String(v == null ? '' : v).trim();
      if (TABLE_PROPS.has(prop) && val && TABLE_VALUE.test(val) && !/url\s*\(|expression|javascript/i.test(val)) css.push(`${prop}: ${val}`);
    }
    return { classes, css };
  }

  /** Eine Tabelle als HTML. Titelzeile in <thead> (bleibt beim Scrollen oben, wiederholt sich im Druck), Titelspalte als <th scope="row">.
   *  ctx.tableFormat(info) liefert Angaben von Erweiterungen (ein Objekt oder eine Liste davon): { table, header, columns: { c: … },
   *  rows: { r: … }, cells: { 'r,c': … } } mit r = 'h' für die Titelzeile. An einem Feld gelten Spalte, dann Zeile, dann Feld (das
   *  Spätere gewinnt); Klassen einer Zeile stehen am <tr>. */
  /** Inhalt eines Felds (v2.11.0): Teile getrennt durch «<br>»; in Zeilen (nicht in der Titelzeile) wird «[ ] Text» zur Aufgabe
   *  mit Kästchen (data-line und data-slot, wenn die Zeile im Text bekannt ist: line) und «? …» / «?! …» samt den Antwort-Teilen
   *  «! …» / «!! …» danach zum Eintrag. Personen und Termine wie in Listen und Fragen. */
  function cellContent(cellParts, r, slots, ctx, lineOffset) {
    const D = global.NoNotesDates, Q = global.NoNotesQuestions;
    const parts = cellParts.map(p => unescapePipe(p.text));
    if (r === 'h') return parts.map(p => renderInline(p, ctx)).join('<br>');
    const withPeople = Object.assign({}, ctx, { people: true });
    const badge = (split, quiet) => dueBadges(split.due, split.reminders, quiet);
    const out = [];
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k];
      const tm = /^\[( |x|X)\]\s+(.*)$/.exec(p);
      const task = tm && D ? D.splitDue(tm[2]) : null;
      if (task && task.text) {
        const done = tm[1] !== ' ';
        // Aufgaben einer Textzeile in der Reihenfolge der Felder (wie tasks.js sie zählt); bei Tabellen mit Rahmen hat jedes Feld
        // mehrere Textzeilen
        const line = cellParts[k].line;
        const slot = slots.get(line) || 0;
        slots.set(line, slot + 1);
        const src = lineOffset != null && line != null ? ` data-line="${line + lineOffset}" data-slot="${slot}"` : '';
        out.push(`<span class="md-cell-task task${done ? ' done' : ''}"${src}><input type="checkbox"${ctx.interactiveTasks && src ? '' : ' disabled'}${done ? ' checked' : ''} aria-label="${escapeHtml(done ? t('erledigt') : t('offen'))}"><span class="task-text">${renderInline(task.text, withPeople)}</span>${badge(task, done)}</span>`);
        continue;
      }
      let qm = Q ? Q.QUESTION_RE.exec(p) : null;
      if (qm) { const kk = Q.kindsOf(ctx.options); if (!(qm[1] ? kk.decision : kk.question)) qm = null; } // abgeschaltete Art: Text (v1.3.0)
      const head = qm && !/^`{3}/.test(qm[2]) ? (D ? D.splitDue(qm[2]) : { text: qm[2].trim(), due: null, reminders: [] }) : null;
      if (head && head.text) {
        let j = k + 1;
        const answers = [];
        for (; j < parts.length; j++) { const a = Q.ANSWER_RE.exec(parts[j]); if (!a) break; answers.push(a[1]); }
        const answered = answers.some(a => a.trim());
        const decision = !!qm[1];
        const mark = answered ? '✓' : decision ? '?!' : '?';
        out.push(`<span class="md-cell-q${decision ? ' md-decision' : ''} ${answered ? 'answered' : 'open'}"><span class="md-mark" aria-hidden="true">${mark}</span> ${renderInline(head.text, withPeople)}${badge(head, answered)}</span>`);
        for (const a of answers) out.push(`<span class="md-cell-a">${renderInline(a, ctx)}</span>`);
        k = j - 1;
        continue;
      }
      out.push(renderInline(p, ctx));
    }
    return out.join('<br>');
  }

  function tableHtml(tb, ctx, lineAttr, srcLine, lines) {
    const meta = tb.meta || {};
    const headCol = meta.kopfspalte === true;
    let results = [];
    if (ctx.tableFormat) {
      const info = {
        line: srcLine, meta: JSON.parse(JSON.stringify(meta)), header: !!tb.header, headerColumn: headCol, cols: tb.cols, rows: tb.rows.length,
        cells: { header: tb.header ? tb.header.map(unescapePipe) : null, rows: tb.rows.map(r => r.map(unescapePipe)) },
      };
      // Tabellen mit Rahmen (v3.3.0): dazu die Spannen je Spalte (0: von einem Feld links überdeckt)
      if (tb.kind === 'grid') Object.assign(info, { grid: true, spans: JSON.parse(JSON.stringify({ header: tb.spans.h, rows: tb.spans.rows })) });
      try { const r = ctx.tableFormat(info); results = (Array.isArray(r) ? r : [r]).filter(x => x && typeof x === 'object'); } catch (e) { results = []; }
    }
    const pick = fn => results.map(r => { try { return fn(r); } catch (e) { return null; } }).filter(Boolean);
    const attrs = (base, specs, firstCss) => {
      const classes = base ? [base] : [], css = firstCss ? [firstCss] : [];
      for (const spec of specs) { const a = formatAttrs(spec); classes.push(...a.classes); css.push(...a.css); }
      return (classes.length ? ` class="${escapeHtml(classes.join(' '))}"` : '') + (css.length ? ` style="${escapeHtml(css.join('; '))}"` : '');
    };
    const align = c => (tb.align[c] ? `text-align: ${tb.align[c]}` : '');
    // Klassen einer Zeile stehen am <tr>, ihre Werte an jedem Feld: sonst deckte der Hintergrund der Felder den der Zeile zu
    const rowSpecs = r => pick(x => (r === 'h' ? x.header : x.rows && x.rows[r]));
    const classOnly = spec => ({ class: spec.class });
    const withoutClass = spec => { const o = Object.assign({}, spec); delete o.class; return o; };
    const slots = new Map(); // Aufgaben je Textzeile in der Reihenfolge der Felder (wie tasks.js sie zählt)
    // Teile der Felder mit ihrer Textzeile (Tabellen mit Rahmen: mehrere je Feld); ohne die Zeilen des Texts nur der Feldtext
    const found = new Map();
    const Tb = global.NoNotesTables;
    if (Tb && lines) for (const x of Tb.cellsOf(tb, lines)) found.set(`${x.r},${x.c}`, x.parts);
    const partsOf = (text, r, c) => found.get(`${r},${c}`) || (Tb ? Tb.splitParts(text).map(p => ({ text: p.text, line: null })) : [{ text, line: null }]);
    const spanOf = (r, c) => (tb.kind === 'grid' ? (r === 'h' ? tb.spans.h : tb.spans.rows[r])[c] : 1);
    const cell = (tag, text, r, c, scope, inRow) => {
      const n = spanOf(r, c);
      return `<${tag}${scope ? ` scope="${scope}"` : ''} data-col="${c}"${n > 1 ? ` colspan="${n}"` : ''}`
        + attrs('', [...pick(x => x.columns && x.columns[c]), ...inRow, ...pick(x => x.cells && x.cells[`${r},${c}`])], align(c))
        + `>${cellContent(partsOf(text, r, c), r, slots, ctx, srcLine == null ? null : ctx.lineOffset)}</${tag}>`;
    };
    const tr = (r, extra, cells) => { const specs = rowSpecs(r); return `<tr${extra}${attrs('', specs.map(classOnly))}>` + cells(specs.map(withoutClass)) + '</tr>'; };
    const cls = ['md-table', headCol ? 'md-table-col' : '', meta.hervorheben === true ? 'md-table-mark' : '', tb.header ? '' : 'md-table-nohead'].filter(Boolean).join(' ');
    let html = `<table${attrs(cls, pick(x => x.table))}${lineAttr}${srcLine != null ? ` data-src="${srcLine}"` : ''}>`;
    // Felder über mehrere Spalten (Tabellen mit Rahmen, v3.3.0): die überdeckten Spalten fallen weg
    const shown = (r, c) => spanOf(r, c) > 0;
    if (tb.header) html += '<thead>' + tr('h', '', inRow => tb.header.map((x, c) => (shown('h', c) ? cell('th', x, 'h', c, 'col', inRow) : '')).join('')) + '</thead>';
    html += '<tbody>' + tb.rows.map((row, r) => tr(r, ` data-row="${r}"`,
      inRow => row.map((x, c) => (!shown(r, c) ? '' : headCol && c === 0 ? cell('th', x, r, c, 'row', inRow) : cell('td', x, r, c, '', inRow))).join(''))).join('') + '</tbody></table>';
    return html;
  }

  function render(markdown, options) {
    options = options || {};
    const ctx = makeCtx(options);
    // Ausfüllbare Platzhalter (v2.12.0): im Druck nur die Werte, sonst hängende Werte aufgelöst (Personen, Termine wirken)
    const P = global.NoNotesPlaceholders;
    const source = P ? (options.placeholders === 'plain' ? P.flatten(String(markdown || '')) : P.forPreview(String(markdown || ''))) : markdown;
    const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    const kinds = global.NoNotesQuestions ? global.NoNotesQuestions.kindsOf(options) : { question: true, decision: true }; // v1.3.0

    // Mit lineMap tragen die Blöcke data-line (Quellzeile), für das synchrone Scrollen der geteilten Ansicht.
    const la = n => ctx.lineMap ? ` data-line="${n + ctx.lineOffset}"` : '';
    const nested = Object.assign({}, options, { lineMap: false, tableSrc: false });
    const paragraph = [];
    let paragraphStart = 0;
    const flushParagraph = () => {
      if (!paragraph.length) return;
      out.push(`<p${la(paragraphStart)}>` + paragraph.map(l => renderInline(l, ctx)).join('<br>') + '</p>');
      paragraph.length = 0;
    };

    while (i < lines.length) {
      if (ctx.skip.has(i)) { i++; continue; } // Schlusszeile eines abgeschalteten Blocks
      const line = lines[i];

      // Leerzeile
      if (!line.trim()) { flushParagraph(); i++; continue; }

      // Video allein auf einer Zeile: Karte statt Bild oder Link
      if (ctx.embeds) {
        const card = embedCard(line, ctx, la(i));
        if (card) { flushParagraph(); out.push(card); i++; continue; }
      }

      // Codeblock
      const fence = /^\s*(```|~~~)\s*(\S*)/.exec(line);
      if (fence) {
        flushParagraph();
        const code = [];
        const start = i;
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
        i++;
        if (fence[2] === 'template-description') continue; // Beschreibung eines Platzhalters: unsichtbar
        out.push(`<pre${la(start)}><code${fence[2] ? ` class="lang-${escapeHtml(fence[2])}"` : ''}>${escapeHtml(code.join('\n'))}</code></pre>`);
        continue;
      }

      // Überschrift
      const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (h) { flushParagraph(); out.push(`<h${h[1].length}${la(i)}>${renderInline(h[2], ctx)}</h${h[1].length}>`); i++; continue; }

      // Trennlinie
      if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { flushParagraph(); out.push(`<hr${la(i)}>`); i++; continue; }

      // Frage oder Entscheid mit Antwortzeilen, auch als Block (Syntax: questions.js); im Block keine Blöcke
      const qb = global.NoNotesQuestions ? global.NoNotesQuestions.parseBlock(lines, i, { inner: ctx.inBlock, questionKinds: options.questionKinds }) : null;
      if (qb) {
        flushParagraph();
        out.push(entryHtml(qb, lines, ctx, la(i)));
        i = qb.end;
        continue;
      }

      // Block einer abgeschalteten Art (v1.3.0): kein Block; die Öffnerzeile ist ein Absatz, die Zeilen danach gewöhnliches Markdown,
      // die Schlusszeile "```" fällt weg (sonst begänne dort ein Codeblock)
      const off = !ctx.inBlock && global.NoNotesQuestions ? global.NoNotesQuestions.disabledBlock(lines, i, { questionKinds: options.questionKinds }) : null;
      if (off) {
        flushParagraph();
        out.push(`<p${la(i)}>${disabledOpenerHtml(line, ctx)}</p>`);
        if (off.close != null) ctx.skip.add(off.close);
        i++;
        continue;
      }

      // Antwort ohne Frage davor: als Hinweis darstellen
      // «!» gehört zur Frage, «!!» zum Entscheid: ist die Art abgeschaltet, ist die Zeile Text (v1.3.0)
      const loneAnswer = /^\s*(!!|!(?!\[))\s?(.*)$/.exec(line);
      if (loneAnswer && (loneAnswer[1] === '!!' ? kinds.decision : kinds.question)) {
        flushParagraph();
        out.push(`<div class="md-a md-a-lone"${la(i)}>${renderInline(loneAnswer[2].trim(), ctx)}</div>`);
        i++;
        continue;
      }

      // Tabelle (v2.10.0, tables.js): Zeilen mit «|», darunter die Trennzeile, oder (v3.3.0) mit Rahmen aus «+---+»;
      // «<!-- tabelle: {…} -->» direkt darüber trägt das Format
      const Tb = global.NoNotesTables;
      if (Tb && /^\s{0,3}(?:\||<!--|\+)/.test(line)) {
        const tb = Tb.readMeta(line) ? Tb.parseAt(lines, i + 1) : Tb.parseAt(lines, i);
        if (tb && (tb.head === i || tb.metaLine === i)) {
          flushParagraph();
          out.push(tableHtml(tb, ctx, la(tb.start), ctx.tableSrc ? tb.start + ctx.lineOffset : null, lines));
          i = tb.end;
          continue;
        }
      }

      // Zitat
      if (/^\s{0,3}>/.test(line)) {
        flushParagraph();
        const quoted = [];
        const start = i;
        while (i < lines.length && /^\s{0,3}>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
        out.push(`<blockquote${la(start)}>` + render(quoted.join('\n'), nested) + '</blockquote>');
        continue;
      }

      // Liste
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        flushParagraph();
        i = renderList(lines, i, out, ctx);
        continue;
      }

      if (!paragraph.length) paragraphStart = i;
      paragraph.push(line);
      i++;
    }
    flushParagraph();
    return out.join('\n');
  }

  function renderList(lines, start, out, ctx) {
    const items = [];
    const Q = global.NoNotesQuestions;
    let i = start;
    while (i < lines.length) {
      if (ctx.skip.has(i)) { i++; continue; } // Schlusszeile eines abgeschalteten Blocks
      const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
      if (!m) {
        // Fortsetzungszeile eines Listenpunkts (eingerückt) oder Ende; eine Frage oder ein Entscheid darin (auch ein Block, ausser
        // schon in einem Block) wird zum Kasten
        if (items.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*$/.test(lines[i])) {
          const qc = Q ? Q.parseBlock(lines, i, { inner: ctx.inBlock, questionKinds: ctx.options.questionKinds }) : null;
          if (qc) { items[items.length - 1].text += entryHtml(qc, lines, ctx, ''); i = qc.end; continue; }
          items[items.length - 1].text += '<br>' + renderInline(lines[i].trim(), ctx);
          i++;
          continue;
        }
        break;
      }
      // Frage oder Entscheid als Listenpunkt ("- ?! …", als Block "- ?!``` …" ausser im Block), die Antwort eingerückt darunter
      const qe = Q && /^\?/.test(m[3]) ? Q.parseBlock(lines, i, { list: true, inner: ctx.inBlock, questionKinds: ctx.options.questionKinds }) : null;
      if (qe && qe.list) {
        items.push({ indent: m[1].length, ordered: /\d/.test(m[2]), num: parseInt(m[2], 10), text: entryHtml(qe, lines, ctx, ''), task: null, line: i, entry: true });
        i = qe.end;
        continue;
      }
      let text = m[3];
      let opener = false;
      if (Q && /^\?/.test(m[3]) && !ctx.inBlock) {
        const off = Q.disabledBlock(lines, i, { list: true, questionKinds: ctx.options.questionKinds }); // Block einer abgeschalteten Art
        if (off) { opener = true; if (off.close != null) ctx.skip.add(off.close); }
      }
      let task = null;
      let dueHtml = '';
      const tm = /^\[( |x|X)\]\s+(.*)$/.exec(text);
      if (tm) {
        task = tm[1] !== ' ';
        text = tm[2];
        const D = global.NoNotesDates;
        if (D) {
          const split = D.splitDue(text);
          if (split.due) {
            text = split.text;
            dueHtml = dueBadges(split.due, split.reminders, task);
          }
        }
      }
      items.push({ indent: m[1].length, ordered: /\d/.test(m[2]), num: parseInt(m[2], 10), text: (opener ? disabledOpenerHtml(text, ctx) : renderInline(text, task != null ? Object.assign({}, ctx, { people: true }) : ctx)) + dueHtml, task, line: i });
      i++;
    }

    // Fortschritt der Unteraufgaben: alle tiefer eingerückten Aufgaben direkt darunter
    for (let k = 0; k < items.length; k++) {
      if (items[k].task == null) continue;
      let total = 0, done = 0;
      for (let j = k + 1; j < items.length && items[j].indent > items[k].indent; j++) {
        if (items[j].task != null) { total++; if (items[j].task) done++; }
      }
      items[k].sub = total ? { total, done } : null;
    }

    // Verschachtelung über Einrückung
    let html = '';
    const stack = [];
    const open = item => {
      stack.push({ indent: item.indent, ordered: item.ordered });
      // eine nummerierte Liste beginnt mit der Nummer ihres ersten Punkts (CommonMark; v1.4.0), die folgenden zählt der Browser
      html += item.ordered ? (item.num !== 1 && Number.isFinite(item.num) ? `<ol start="${item.num}">` : '<ol>') : '<ul>';
    };
    const close = () => { const s = stack.pop(); html += s.ordered ? '</ol>' : '</ul>'; };
    for (const item of items) {
      while (stack.length && item.indent < stack[stack.length - 1].indent) { html += '</li>'; close(); }
      // Wechsel zwischen Bullet und Nummer auf gleicher Einrückung beginnt eine neue Liste
      if (stack.length && item.indent === stack[stack.length - 1].indent && item.ordered !== stack[stack.length - 1].ordered) { html += '</li>'; close(); }
      if (!stack.length || item.indent > stack[stack.length - 1].indent) {
        open(item);
      } else {
        html += '</li>';
      }
      const box = item.task == null ? '' : `<input type="checkbox"${ctx.interactiveTasks ? '' : ' disabled'}${item.task ? ' checked' : ''} aria-label="${escapeHtml(item.task ? t('erledigt') : t('offen'))}"> `;
      let progress = '';
      if (item.sub) {
        const open = item.sub.total - item.sub.done;
        const warn = item.task && open > 0;
        const progressTitle = warn
          ? t('Erledigt, aber {offen} von {gesamt} Unteraufgaben offen', { offen: open, gesamt: item.sub.total })
          : t('{erledigt} von {gesamt} Unteraufgaben erledigt', { erledigt: item.sub.done, gesamt: item.sub.total });
        progress = `<span class="md-progress${warn ? ' warn' : open === 0 ? ' complete' : ''}" title="${escapeHtml(progressTitle)}">${item.sub.done}/${item.sub.total}${warn ? ' · ' + escapeHtml(t('Unteraufgaben offen')) : ''}</span>`;
      }
      const content = item.task == null ? `${item.text}${progress}` : `<span class="task-text">${box}${item.text}</span>${progress}`; // Durchstreichen nur am eigenen Text, nicht an Unteraufgaben
      const line = item.line + ctx.lineOffset;
      html += `<li${item.task == null ? `${item.entry ? ' class="q-li"' : ''}${ctx.lineMap ? ` data-line="${line}"` : ''}` : ` class="task${item.task ? ' done' : ''}" data-line="${line}"`}>${content}`;
    }
    while (stack.length) { html += '</li>'; close(); }
    out.push(html);
    return i;
  }

  /** Nur Suchtreffer hervorheben (ohne Markdown), für Listen und Fragen. */
  function highlightText(s, highlight) {
    return makeText(highlight)(s);
  }

    const markdown = { render, inline, escapeHtml, highlightText, subEntriesHtml, configure, pathInfo, pastePaths, highlightId, findHighlights, HIGHLIGHT_DEFAULT: 'gelb' };
  /** Die 16 Farben des Hervorhebens (v1.4.0): [{ id (Deutsch, wie geschrieben), en (englischer Name), name (Anzeigename in der Sprache der Texte,
   *  Gelb zuerst und als Vorgabe) }]; bei jedem Zugriff neu, damit der Name der Sprache folgt. */
  Object.defineProperty(markdown, 'HIGHLIGHTS', {
    enumerable: true,
    get: () => {
      const list = HL_DEFS.map(([id, en, label]) => ({ id, en, name: t(label), default: id === 'gelb' })); // i18n-dynamic: HL_DEFS
      return list.filter(x => x.default).concat(list.filter(x => !x.default));
    },
  });
  global.NoNotesMarkdown = markdown;
})(window);

/* ---- nonotes-editor/src/editing.js ---- */
/* NoNotes – reine Textfunktionen für die Toolleiste des Editors.
   Jede Funktion bekommt (text, selStart, selEnd) und liefert { text, selStart, selEnd }.
   Keine DOM-Abhängigkeit, damit sich alles in Node prüfen lässt. */
(function (global) {
  'use strict';

  // Übersetzung nur, wenn das Label-Modul (labels.js) geladen ist (die Funktionen laufen auch ohne Browser).
  const t = key => (global.NoNotesEditorLabels ? global.NoNotesEditorLabels.t(key) : key); // i18n-dynamic

  function lineBounds(text, start, end) {
    const from = text.lastIndexOf('\n', start - 1) + 1;
    let to = text.indexOf('\n', Math.max(end, start));
    if (to < 0) to = text.length;
    // Endet die Markierung genau am Zeilenanfang, gehört diese Zeile nicht mehr dazu.
    if (end > start && end > from && text[end - 1] === '\n') to = end - 1;
    return { from, to };
  }

  /** Umschliesst die Markierung mit before/after oder entfernt eine bestehende Umschliessung. */
  function wrap(text, s, e, before, after, placeholder) {
    after = after == null ? before : after;
    const sel = text.slice(s, e);
    // Bereits umschlossen (Marker innerhalb oder ausserhalb der Markierung)?
    if (sel.startsWith(before) && sel.endsWith(after) && sel.length >= before.length + after.length) {
      const inner = sel.slice(before.length, sel.length - after.length);
      return { text: text.slice(0, s) + inner + text.slice(e), selStart: s, selEnd: s + inner.length };
    }
    if (text.slice(s - before.length, s) === before && text.slice(e, e + after.length) === after) {
      return { text: text.slice(0, s - before.length) + sel + text.slice(e + after.length), selStart: s - before.length, selEnd: s - before.length + sel.length };
    }
    if (!sel) {
      const ph = placeholder || t('Text');
      return { text: text.slice(0, s) + before + ph + after + text.slice(e), selStart: s + before.length, selEnd: s + before.length + ph.length };
    }
    return { text: text.slice(0, s) + before + sel + after + text.slice(e), selStart: s + before.length, selEnd: s + before.length + sel.length };
  }

  // ---------- Hervorheben (v1.4.0): ==Text== und ==Text=={farbe} ----------
  // Die Syntax liest NoNotesMarkdown (findHighlights, dasselbe wie die Vorschau); hier nur die Textänderungen der Toolleiste.

  /** Die Hervorhebung, in der die Markierung (oder der Cursor) liegt: { start, end, innerStart, innerEnd, color (Kennung, null = gelb) } oder
   *  null. Nur innerhalb einer Zeile; ein Cursor unmittelbar vor oder nach der Hervorhebung liegt nicht darin, eine Markierung genau um
   *  sie herum schon. */
  function highlightAt(text, s, e) {
    const M = global.NoNotesMarkdown;
    if (!M || !M.findHighlights) return null;
    if (e == null) e = s;
    const from = text.lastIndexOf('\n', s - 1) + 1;
    let to = text.indexOf('\n', s);
    if (to < 0) to = text.length;
    if (e > to) return null;
    for (const h of M.findHighlights(text.slice(from, to))) {
      const a = from + h.start;
      const b = from + h.end;
      if (s >= a && e <= b && !(s === e && (s === a || s === b))) return { start: a, end: b, innerStart: from + h.innerStart, innerEnd: from + h.innerEnd, color: h.color };
    }
    return null;
  }

  /** Markierung hervorheben: `==sel==`, mit name (ein Farbname, so geschrieben wie er im Text stehen soll) als `==sel=={name}`; ohne name
   *  gelb. Liegt die Markierung (oder der Cursor) schon in einer Hervorhebung, bekommt diese die neue Farbe. Ohne Markierung steht der
   *  Platzhalter da (markiert). Leerraum am Rand der Markierung bleibt draussen. */
  function highlight(text, s, e, name, placeholder) {
    const suffix = name ? '{' + name + '}' : '';
    const h = highlightAt(text, s, e);
    if (h) {
      const inner = text.slice(h.innerStart, h.innerEnd);
      return { text: text.slice(0, h.start) + '==' + inner + '==' + suffix + text.slice(h.end), selStart: h.start + 2, selEnd: h.start + 2 + inner.length };
    }
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    const sel = text.slice(s, e) || placeholder || t('hervorgehoben');
    return { text: text.slice(0, s) + '==' + sel + '==' + suffix + text.slice(e), selStart: s + 2, selEnd: s + 2 + sel.length };
  }

  /** Hervorhebung entfernen, in der die Markierung (oder der Cursor) liegt; null, wenn dort keine ist. */
  function removeHighlight(text, s, e) {
    const h = highlightAt(text, s, e);
    if (!h) return null;
    const inner = text.slice(h.innerStart, h.innerEnd);
    return { text: text.slice(0, h.start) + inner + text.slice(h.end), selStart: h.start, selEnd: h.start + inner.length };
  }

  const LIST_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/;
  const PREFIX_RE = {
    quote: /^(\s*)>\s?/,
    question: /^(\s*)\?(?![?!])\s?/,
    decision: /^(\s*)\?!\s?/,
    answer: /^(\s*)!(?!\[)!?\s?/,
    heading: /^(\s*)#{1,6}\s+/,
  };

  /** Wendet fn auf jede Zeile der Markierung an und hält die Markierung auf den Zeilen. */
  function mapLines(text, s, e, fn) {
    const { from, to } = lineBounds(text, s, e);
    const lines = text.slice(from, to).split('\n');
    const out = lines.map((l, i) => fn(l, i, lines)).join('\n');
    return { text: text.slice(0, from) + out + text.slice(to), selStart: from, selEnd: from + out.length };
  }

  function stripLinePrefixes(line) {
    return line.replace(LIST_RE, '$1').replace(PREFIX_RE.quote, '$1').replace(PREFIX_RE.decision, '$1').replace(PREFIX_RE.question, '$1').replace(PREFIX_RE.answer, '$1');
  }

  /** Listen umschalten: kind = 'bullet' | 'ordered' | 'task'. */
  function toggleList(text, s, e, kind) {
    const { from, to } = lineBounds(text, s, e);
    const lines = text.slice(from, to).split('\n');
    const isKind = l => kind === 'task' ? /^\s*[-*+]\s+\[[ xX]\]\s+/.test(l)
      : kind === 'ordered' ? /^\s*\d+[.)]\s+(?!\[[ xX]\]\s)/.test(l)
      : /^\s*[-*+]\s+(?!\[[ xX]\]\s)/.test(l);
    const all = lines.filter(l => l.trim()).every(isKind);
    return mapLines(text, s, e, (l, i) => {
      if (!l.trim() && lines.length > 1) return l;
      const indent = (l.match(/^\s*/) || [''])[0];
      const body = stripLinePrefixes(l).replace(/^\s*/, '');
      if (all) return indent + body;
      if (kind === 'task') return indent + '- [ ] ' + body;
      if (kind === 'ordered') return indent + (i + 1) + '. ' + body;
      return indent + '- ' + body;
    });
  }

  const LIST_ITEM_RE = /^(\s*(?:[-*+]|\d+[.)])\s+)(?!\[[ xX]\]\s)/; // Listenpunkt ohne Kästchen
  const BLOCK_OPEN_RE = /^(\s*)((?:[-*+]|\d+[.)])\s+)?\?(!?)\s?```(.*)$/; // "?!``` Titel", auch als Listenpunkt "- ?!``` Titel" (v2.6.0)
  const BLOCK_CLOSE_RE = /^\s*```\s*$/;

  /** Mehrere Zeilen als Block "?!``` Titel" … "```" (die erste Zeile wird der Titel); ein markierter Block wird wieder Text, mit dem
   *  anderen Zeichen wechselt er die Art. Ist die erste Zeile ein Listenpunkt, wird der Block dieser Listenpunkt ("- ?!``` Titel"),
   *  die übrigen Zeilen rücken unter seinen Text (und zurück). null, wenn das nicht passt (dann gilt das Umschalten Zeile für Zeile). */
  function toggleBlock(text, s, e, kind) {
    const marker = kind === 'decision' ? '?!' : '?';
    const { from, to } = lineBounds(text, s, e);
    const lines = text.slice(from, to).split('\n');
    const filled = lines.map((l, i) => [l, i]).filter(([l]) => l.trim());
    if (filled.length < 2) return null;
    const [first, fi] = filled[0];
    const [last, li] = filled[filled.length - 1];
    const open = BLOCK_OPEN_RE.exec(first);
    let out;
    if (open && BLOCK_CLOSE_RE.test(last)) {
      const list = open[2] || '';
      const title = open[4].trim();
      if ((open[3] ? '?!' : '?') !== marker) {
        out = lines.slice();
        out[fi] = open[1] + list + marker + '```' + (title ? ' ' + title : '');
      } else {
        const unpad = ' '.repeat(list.length);
        const inner = lines.slice(fi + 1, li).map(l => (list && l.startsWith(unpad) ? l.slice(unpad.length) : l));
        out = lines.slice(0, fi).concat(title ? [open[1] + list + title] : [], inner, lines.slice(li + 1));
      }
    } else {
      const re = PREFIX_RE[kind];
      if (filled.every(([l]) => re.test(l.replace(LIST_ITEM_RE, '')))) return null; // alles schon markiert: Zeile für Zeile entfernen
      const indent = (first.match(/^\s*/) || [''])[0];
      const item = LIST_ITEM_RE.exec(first);
      if (item) {
        // Block als Listenpunkt: die weiteren Zeilen rücken um das Listenzeichen ein, unter den Text des Punkts
        const pad = ' '.repeat(item[1].length - indent.length);
        const inner = lines.slice(fi + 1, li + 1).map(l => (l.trim() ? pad + l : l));
        out = lines.slice(0, fi).concat([item[1] + marker + '``` ' + stripLinePrefixes(first).trim()], inner, [' '.repeat(item[1].length) + '```'], lines.slice(li + 1));
      } else {
        out = lines.slice(0, fi).concat([indent + marker + '``` ' + stripLinePrefixes(first).trim()], lines.slice(fi + 1, li + 1), [indent + '```'], lines.slice(li + 1));
      }
    }
    const joined = out.join('\n');
    return { text: text.slice(0, from) + joined + text.slice(to), selStart: from, selEnd: from + joined.length };
  }

  /** Zitat, Frage, Entscheid oder Antwort umschalten (kind = 'quote' | 'question' | 'decision' | 'answer'). Frage und Entscheid stehen
   *  in einer Liste hinter dem Listenzeichen ("- ?! …"); über mehrere Zeilen werden sie ein Block (toggleBlock). */
  function togglePrefix(text, s, e, kind) {
    if (kind === 'question' || kind === 'decision') {
      const block = toggleBlock(text, s, e, kind);
      if (block) return block;
    }
    const re = PREFIX_RE[kind];
    const marker = kind === 'quote' ? '> ' : kind === 'question' ? '? ' : kind === 'decision' ? '?! ' : '! ';
    const inList = kind === 'question' || kind === 'decision';
    const split = l => { const m = inList ? LIST_ITEM_RE.exec(l) : null; return m ? [m[1], l.slice(m[1].length)] : ['', l]; };
    const { from, to } = lineBounds(text, s, e);
    const lines = text.slice(from, to).split('\n');
    const all = lines.filter(l => l.trim()).every(l => re.test(split(l)[1]));
    return mapLines(text, s, e, l => {
      if (!l.trim() && lines.length > 1) return l;
      const [list, rest] = split(l);
      if (all) return list + rest.replace(re, '$1');
      if (re.test(rest)) return l;
      const others = kind === 'quote' ? [] : [PREFIX_RE.decision, PREFIX_RE.question, PREFIX_RE.answer].filter(o => o !== re);
      const base = others.reduce((acc, o) => acc.replace(o, '$1'), rest);
      return list + base.replace(/^(\s*)/, '$1' + marker);
    });
  }

  /** Überschrift setzen (level 1–6) oder entfernen (0). */
  function setHeading(text, s, e, level) {
    return mapLines(text, s, e, l => {
      const base = l.replace(PREFIX_RE.heading, '$1');
      if (!level) return base;
      return base.replace(/^(\s*)/, '$1' + '#'.repeat(level) + ' ');
    });
  }

  /** Codeblock um die markierten Zeilen oder leere Vorlage. */
  function codeBlock(text, s, e) {
    const { from, to } = lineBounds(text, s, e);
    const block = text.slice(from, to);
    if (!block.trim()) {
      const code = t('Code');
      const ins = '```\n' + code + '\n```';
      return { text: text.slice(0, from) + ins + text.slice(to), selStart: from + 4, selEnd: from + 4 + code.length };
    }
    if (/^```/.test(block) && /```\s*$/.test(block)) {
      const inner = block.replace(/^```[^\n]*\n?/, '').replace(/\n?```\s*$/, '');
      return { text: text.slice(0, from) + inner + text.slice(to), selStart: from, selEnd: from + inner.length };
    }
    const out = '```\n' + block + '\n```';
    return { text: text.slice(0, from) + out + text.slice(to), selStart: from, selEnd: from + out.length };
  }

  /** Link einfügen: markierte URL → [Text](url), markierter Text → [Text](https://), sonst Vorlage. */
  function link(text, s, e) {
    const sel = text.slice(s, e).trim();
    if (/^(https?:\/\/|www\.|mailto:)\S+$/i.test(sel)) {
      const url = /^www\./i.test(sel) ? 'https://' + sel : sel;
      const word = t('Text');
      const ins = `[${word}](${url})`;
      return { text: text.slice(0, s) + ins + text.slice(e), selStart: s + 1, selEnd: s + 1 + word.length };
    }
    const label = sel || t('Text');
    const ins = `[${label}](https://)`;
    const urlStart = s + label.length + 3;
    return { text: text.slice(0, s) + ins + text.slice(e), selStart: urlStart, selEnd: urlStart + 8 };
  }

  /** Verweis auf eine Notiz: [[Titel]]. Ohne Markierung «[[]]» mit dem Cursor dazwischen, mit Markierung «[[markiert]]» und dem Cursor
   *  vor «]]»; die Vorschlagsliste im Editor (seit 2.9.0) sucht dann nach dem Text. Steht der Verweis schon da, wird der Text wieder frei. */
  function wikiLink(text, s, e) {
    const sel = text.slice(s, e);
    const wrapped = (sel.startsWith('[[') && sel.endsWith(']]') && sel.length >= 4) || (text.slice(s - 2, s) === '[[' && text.slice(e, e + 2) === ']]');
    if (wrapped) return wrap(text, s, e, '[[', ']]', t('Titel'));
    const caret = s + 2 + sel.length;
    return { text: text.slice(0, s) + '[[' + sel + ']]' + text.slice(e), selStart: caret, selEnd: caret };
  }

  /** Trennlinie auf eigener Zeile. */
  function horizontalRule(text, s, e) {
    const before = text.slice(0, s);
    const after = text.slice(e);
    const pre = before.length && !before.endsWith('\n') ? '\n' : '';
    const post = after.startsWith('\n') || !after.length ? '\n' : '\n\n';
    const ins = pre + '---' + post;
    return { text: before + ins + after, selStart: s + ins.length, selEnd: s + ins.length };
  }

  // ---------- Listen weiterführen, ein- und ausrücken ----------

  const ITEM_RE = /^(\s*)(?:([-*+])|(\d+)([.)]))\s+(\[[ xX]\]\s+)?(.*)$/;
  const QUOTE_LINE_RE = /^(\s*)>\s?(.*)$/;
  const ANSWER_LINE_RE = /^(\s*)(!!|!(?!\[))\s?(.*)$/;

  /** Zerlegt eine Zeile in Einrückung, Marker und Inhalt, oder null. */
  function parseItem(line) {
    let m = ITEM_RE.exec(line);
    if (m) {
      const indent = m[1];
      const content = m[6] || '';
      const prefixLength = line.length - content.length;
      if (m[5]) return { kind: 'task', indent, bullet: m[2] || null, number: m[3] ? Number(m[3]) : null, delim: m[4] || null, content, prefixLength };
      if (m[3]) return { kind: 'ordered', indent, number: Number(m[3]), delim: m[4], content, prefixLength };
      return { kind: 'bullet', indent, bullet: m[2], content, prefixLength };
    }
    m = QUOTE_LINE_RE.exec(line);
    if (m) return { kind: 'quote', indent: m[1], content: m[2], prefixLength: line.length - m[2].length };
    m = ANSWER_LINE_RE.exec(line);
    if (m) return { kind: 'answer', indent: m[1], marker: m[2], content: m[3], prefixLength: line.length - m[3].length };
    return null;
  }

  function markerFor(item, next) {
    switch (item.kind) {
      case 'task': return item.number != null ? `${item.number + (next ? 1 : 0)}${item.delim} [ ] ` : `${item.bullet || '-'} [ ] `;
      case 'ordered': return `${item.number + (next ? 1 : 0)}${item.delim} `;
      case 'bullet': return `${item.bullet} `;
      case 'quote': return '> ';
      case 'answer': return (item.marker || '!') + ' ';
      default: return '';
    }
  }

  /** Nummerierte Listen im ganzen Text neu durchzählen; jeder Lauf behält seine Startnummer.
   *  Ein Lauf endet an Leerzeilen, Nicht-Listenzeilen, bei Aufzählungszeichen derselben Stufe
   *  oder beim Ausrücken. */
  function renumberAll(text) {
    const lines = text.split('\n');
    const counters = new Map(); // Einrückung → letzte Nummer
    for (let i = 0; i < lines.length; i++) {
      const item = parseItem(lines[i]);
      // eine eingerückte Fortsetzungszeile gehört zum Listenpunkt davor (wie in der Vorschau): die Zählung läuft weiter (v1.4.0)
      if (!item && counters.size && /^\s{2,}\S/.test(lines[i])) continue;
      if (!item || item.kind === 'quote' || item.kind === 'answer' || !lines[i].trim()) { counters.clear(); continue; }
      const level = item.indent.length;
      for (const k of [...counters.keys()]) if (k > level) counters.delete(k);
      const ordered = item.kind === 'ordered' || (item.kind === 'task' && item.number != null);
      if (!ordered) { counters.delete(level); continue; }
      const n = counters.has(level) ? counters.get(level) + 1 : item.number;
      counters.set(level, n);
      if (n !== item.number) {
        lines[i] = lines[i].replace(/^(\s*)\d+([.)])/, `$1${n}$2`);
      }
    }
    return lines.join('\n');
  }

  function offsetOfLine(lines, index) {
    let off = 0;
    for (let i = 0; i < index; i++) off += lines[i].length + 1;
    return off;
  }

  /** Enter am Ende von "?!``` Titel" ohne "```" weiter unten: eine leere Zeile für die Beschreibung und das "```" darunter. Als
   *  Listenpunkt ("- ?!``` Titel") eingerückt auf den Text des Punkts, und auch mit "```" weiter unten nur eingerückt (kein neuer Punkt). */
  function closeBlock(base, s, lineStart, lineEnd) {
    const line = base.slice(lineStart, lineEnd);
    const m = BLOCK_OPEN_RE.exec(line);
    if (!m || s !== lineEnd) return null;
    const pad = m[1] + ' '.repeat((m[2] || '').length);
    let closed = false;
    for (const l of base.slice(lineEnd + 1).split('\n')) {
      if (BLOCK_CLOSE_RE.test(l)) { closed = true; break; }
      if (BLOCK_OPEN_RE.test(l)) break;
    }
    if (closed && !m[2]) return null;
    const out = base.slice(0, s) + '\n' + pad + (closed ? '' : '\n' + pad + '```') + base.slice(s);
    const caret = s + 1 + pad.length;
    return { text: out, selStart: caret, selEnd: caret };
  }

  /** Enter in einer Listen-, Aufgaben-, Zitat- oder Antwortzeile. Liefert null, wenn der Browser
   *  die normale neue Zeile einfügen soll. */
  function continueLine(text, s, e) {
    const base = text.slice(0, s) + text.slice(e);
    const lineStart = base.lastIndexOf('\n', s - 1) + 1;
    let lineEnd = base.indexOf('\n', s);
    if (lineEnd < 0) lineEnd = base.length;
    const block = closeBlock(base, s, lineStart, lineEnd);
    if (block) return block;
    const line = base.slice(lineStart, lineEnd);
    const item = parseItem(line);
    if (!item) return null;
    if (s < lineStart + item.prefixLength) return null; // Cursor steht noch vor dem Inhalt

    let out, caret;
    if (!item.content.trim()) {
      // Leeres Element: zuerst ausrücken, dann beenden.
      if (item.indent.length >= 2 && item.kind !== 'quote' && item.kind !== 'answer') {
        const newIndent = item.indent.slice(0, item.indent.length - 2);
        const newLine = newIndent + markerFor(item, false);
        out = base.slice(0, lineStart) + newLine + base.slice(lineEnd);
        caret = lineStart + newLine.length;
      } else {
        out = base.slice(0, lineStart) + base.slice(lineEnd);
        caret = lineStart;
      }
    } else {
      const marker = item.indent + markerFor(item, true);
      out = base.slice(0, s) + '\n' + marker + base.slice(s);
      caret = s + 1 + marker.length;
    }

    if (item.kind === 'ordered' || (item.kind === 'task' && item.number != null)) {
      // Nach dem Neunummerieren den Cursor über Zeile und Spalte wiederfinden.
      const before = out.slice(0, caret).split('\n');
      const lineIdx = before.length - 1;
      const col = before[before.length - 1].length;
      out = renumberAll(out);
      const lines = out.split('\n');
      caret = offsetOfLine(lines, lineIdx) + Math.min(col, lines[lineIdx].length);
    }
    return { text: out, selStart: caret, selEnd: caret };
  }

  /** Tab / Shift+Tab: Listenzeilen in der Markierung ein- (delta 1) oder ausrücken (delta -1).
   *  Liefert null, wenn die Cursorzeile keine Listenzeile ist. */
  function indentLines(text, s, e, delta) {
    const { from, to } = lineBounds(text, s, e);
    const lines = text.slice(from, to).split('\n');
    const items = lines.map(parseItem);
    const isList = it => it && it.kind !== 'quote' && it.kind !== 'answer';
    const startLine = text.slice(0, from).split('\n').length - 1;
    const caretLine = text.slice(0, s).split('\n').length - 1;
    const k = caretLine - startLine;
    if (!isList(items[k])) return null;

    const changed = lines.map((l, i) => {
      if (!isList(items[i])) return l;
      if (delta > 0) {
        // Eine neu eingerückte Unterliste beginnt bei 1; renumberAll zählt dann hoch.
        return '  ' + l.replace(/^(\s*)\d+([.)])/, '$11$2');
      }
      return l.replace(/^ {1,2}/, '');
    });
    let out = text.slice(0, from) + changed.join('\n') + text.slice(to);
    out = renumberAll(out);
    const outLines = out.split('\n');

    if (e > s) {
      const endLine = startLine + lines.length - 1;
      return { text: out, selStart: offsetOfLine(outLines, startLine), selEnd: offsetOfLine(outLines, endLine) + outLines[endLine].length };
    }
    const col = s - (text.lastIndexOf('\n', s - 1) + 1);
    const shift = changed[k].length - lines[k].length;
    const caret = offsetOfLine(outLines, caretLine) + Math.max(0, Math.min(col + shift, outLines[caretLine].length));
    return { text: out, selStart: caret, selEnd: caret };
  }

  /** Text an der Cursorposition einfügen (ersetzt die Markierung). */
  function insert(text, s, e, snippet, selectInner) {
    const out = text.slice(0, s) + snippet + text.slice(e);
    if (selectInner) return { text: out, selStart: s + selectInner[0], selEnd: s + selectInner[1] };
    return { text: out, selStart: s + snippet.length, selEnd: s + snippet.length };
  }

  global.NoNotesEditing = { wrap, highlight, removeHighlight, highlightAt, toggleList, togglePrefix, setHeading, codeBlock, link, wikiLink, horizontalRule, insert, lineBounds, continueLine, indentLines, renumberAll, parseItem };
})(window);

/* ---- nonotes-editor/src/datepicker.js ---- */
/* NoNotes – Datumsauswahl (v3.0.0, Beschluss 2026-10-27).
   Ein kleiner Monatskalender unter der Zeile, wenn im Editor nach einem Leerzeichen ">" getippt wird (oder über den Knopf «Termin»,
   Strg+Leertaste auf einem Termin, ein Klick auf sein Abzeichen in der Vorschau). Oben drei Knöpfe Heute, Morgen, Nächste Woche
   (Montag), darunter der Kalender und ein Feld Uhrzeit (leer = ohne).
   Tasten (der Fokus bleibt im Text, ausser im Feld Uhrzeit): ←/→ ein Tag, ↑/↓ eine Woche, Bild↑/Bild↓ ein Monat, Tab und Umschalt+Tab
   gehen durch Heute, Morgen, Nächste Woche, Kalender, Uhrzeit; Enter setzt das gewählte Datum ein, Esc schliesst. Eingesetzt wird immer
   das volle Datum (TT.MM.JJJJ, mit Uhrzeit «TT.MM.JJJJ HH:MM»), damit es in einem Jahr noch eindeutig ist.

   NoNotesDatePicker.create(root, { onPick(iso), onClose(), refocus() }) → { open(iso, time), close(), isOpen(), key(e), follow(text), el }
     key(e)      eine Taste aus dem Textfeld: true, wenn die Auswahl sie verarbeitet hat (dann preventDefault)
     follow(t)   der Kalender folgt dem getippten Text nach dem ">" (Ziffern, "." und "-") */
(function (global) {
  'use strict';

  // Texte über das Label-Modul des Pakets (labels.js, wird zuerst geladen); der Gastgeber kann jeden Text ersetzen.
  const I18n = global.NoNotesEditorLabels;
  const { t } = I18n;
  const D = () => global.NoNotesDates;

  const ZONES = ['today', 'tomorrow', 'nextweek', 'calendar', 'time'];
  const TIME_RE = /^\s*(\d{1,2})[:.]?(\d{2})\s*$/; // 14:30, 14.30 oder 1430

  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const addMonths = (s, n) => {
    const d = parse(s);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return iso(d);
  };
  const today = () => iso(new Date());
  /** Nächster Montag (nie heute). */
  const nextMonday = () => { const d = new Date(); d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7)); return iso(d); };

  /** Getippter Teil nach ">" → Tag (ISO) oder null: «31.10.2026», «31.10.», «31.10», «31», «2026-10-31». */
  function guess(text, base) {
    const s = String(text || '').trim();
    const b = parse(base) || new Date();
    let m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s);
    if (m) return valid(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : 1);
    m = /^(\d{1,2})(?:\.(\d{1,2})?)?(?:\.(\d{0,4}))?$/.exec(s);
    if (!m || !m[1]) return null;
    const y = m[3] && m[3].length === 4 ? Number(m[3]) : b.getFullYear();
    return valid(y, m[2] ? Number(m[2]) : b.getMonth() + 1, Number(m[1]));
  }
  function valid(y, mo, d) {
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    const dt = new Date(y, mo - 1, d);
    return dt.getMonth() === mo - 1 ? iso(dt) : null;
  }

  function create(root, opts) {
    const o = opts || {};
    const locale = I18n.locale();
    const monthFmt = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
    const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const wdFmt = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const s = { open: false, sel: today(), zone: 3 };

    const el = document.createElement('div');
    el.className = 'dp';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', t('Datum wählen'));
    el.addEventListener('mousedown', e => { if (e.target !== timeInput) e.preventDefault(); }); // der Fokus bleibt im Text
    root.appendChild(el);

    const quick = document.createElement('div');
    quick.className = 'dp-quick';
    const quickBtns = [[t('Heute'), today], [t('Morgen'), () => addDays(today(), 1)], [t('Nächste Woche'), nextMonday]].map(([label, fn], i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.dataset.zone = ZONES[i];
      b.addEventListener('click', () => pick(fn()));
      quick.appendChild(b);
      return b;
    });

    const head = document.createElement('div');
    head.className = 'dp-head';
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'dp-nav';
    prev.textContent = '‹';
    prev.setAttribute('aria-label', t('Voriger Monat'));
    prev.addEventListener('click', () => { s.sel = addMonths(s.sel, -1); render(); });
    const title = document.createElement('span');
    title.className = 'dp-month';
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'dp-nav';
    next.textContent = '›';
    next.setAttribute('aria-label', t('Nächster Monat'));
    next.addEventListener('click', () => { s.sel = addMonths(s.sel, 1); render(); });
    head.append(prev, title, next);

    const grid = document.createElement('table');
    grid.className = 'dp-grid';
    grid.setAttribute('role', 'grid');
    grid.addEventListener('click', e => { const b = e.target.closest('button[data-iso]'); if (b) pick(b.dataset.iso); });

    const timeRow = document.createElement('label');
    timeRow.className = 'dp-time';
    const timeLabel = document.createElement('span');
    timeLabel.textContent = t('Uhrzeit');
    const timeInput = document.createElement('input');
    timeInput.type = 'text';
    timeInput.inputMode = 'numeric';
    timeInput.placeholder = '14:30';
    timeInput.maxLength = 5;
    timeInput.setAttribute('aria-label', t('Uhrzeit (leer = ohne)'));
    timeInput.addEventListener('focus', () => { s.zone = 4; mark(); });
    timeInput.addEventListener('keydown', e => {
      if (e.key === 'Tab' || e.key === 'Enter' || e.key === 'Escape') { if (key(e)) { e.preventDefault(); e.stopPropagation(); } }
    });
    timeRow.append(timeLabel, timeInput);

    const keys = document.createElement('div');
    keys.className = 'dp-keys';
    keys.textContent = t('←/→ Tag · ↑/↓ Woche · Bild↑/↓ Monat · Tab weiter · Enter einsetzen · Esc schliessen');

    el.append(quick, head, grid, timeRow, keys);

    function render() {
      const sel = parse(s.sel);
      title.textContent = monthFmt.format(sel);
      const first = new Date(sel.getFullYear(), sel.getMonth(), 1);
      const start = new Date(first);
      start.setDate(1 - ((first.getDay() + 6) % 7)); // Montag davor
      const now = today();
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (let i = 0; i < 7; i++) {
        const th = document.createElement('th');
        const d = new Date(start); d.setDate(start.getDate() + i);
        th.textContent = wdFmt.format(d).replace(/\.$/, '');
        th.setAttribute('scope', 'col');
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      const tbody = document.createElement('tbody');
      const d = new Date(start);
      for (let w = 0; w < 6; w++) {
        const tr = document.createElement('tr');
        for (let i = 0; i < 7; i++) {
          const td = document.createElement('td');
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.iso = iso(d);
          b.textContent = String(d.getDate());
          b.setAttribute('aria-label', dayFmt.format(d));
          if (d.getMonth() !== sel.getMonth()) b.classList.add('other');
          if (b.dataset.iso === now) b.classList.add('today');
          if (b.dataset.iso === s.sel) { b.classList.add('sel'); b.setAttribute('aria-selected', 'true'); }
          td.appendChild(b);
          tr.appendChild(td);
          d.setDate(d.getDate() + 1);
        }
        tbody.appendChild(tr);
        if (d.getMonth() !== sel.getMonth() && w >= 4) break;
      }
      grid.replaceChildren(thead, tbody);
      mark();
    }

    /** Welcher Bereich gerade dran ist (Tab). */
    function mark() {
      el.dataset.zone = ZONES[s.zone];
      quickBtns.forEach((b, i) => b.classList.toggle('active', s.zone === i));
      grid.classList.toggle('active', s.zone === 3);
      timeRow.classList.toggle('active', s.zone === 4);
    }

    function setZone(z) {
      s.zone = (z + ZONES.length) % ZONES.length;
      mark();
      if (s.zone === 4) timeInput.focus();
      else if (document.activeElement === timeInput && o.refocus) o.refocus();
    }

    /** Das Datum des Bereichs, der dran ist (Heute, Morgen, Nächste Woche oder der Kalender). */
    function zoneDate() {
      if (s.zone === 0) return today();
      if (s.zone === 1) return addDays(today(), 1);
      if (s.zone === 2) return nextMonday();
      return s.sel;
    }

    function pick(day) {
      const m = TIME_RE.exec(timeInput.value);
      const h = m ? Number(m[1]) : -1, mi = m ? Number(m[2]) : -1;
      const value = day + (h >= 0 && h <= 23 && mi >= 0 && mi <= 59 ? `T${pad(h)}:${pad(mi)}` : '');
      close();
      if (o.onPick) o.onPick(value);
    }

    function move(fn) {
      s.sel = fn(s.sel);
      if (s.zone !== 3) s.zone = 3;
      render();
    }

    /** Eine Taste (aus dem Text oder dem Feld Uhrzeit). true = verarbeitet. */
    function key(e) {
      if (!s.open || e.altKey || e.metaKey) return false;
      const inTime = e.target === timeInput;
      switch (e.key) {
        case 'Escape': close(); if (o.onClose) o.onClose(); return true;
        case 'Enter': pick(zoneDate()); return true;
        case 'Tab': setZone(s.zone + (e.shiftKey ? -1 : 1)); return true;
        default: break;
      }
      if (inTime || e.ctrlKey || e.shiftKey) return false;
      switch (e.key) {
        case 'ArrowLeft': move(x => addDays(x, -1)); return true;
        case 'ArrowRight': move(x => addDays(x, 1)); return true;
        case 'ArrowUp': move(x => addDays(x, -7)); return true;
        case 'ArrowDown': move(x => addDays(x, 7)); return true;
        case 'PageUp': move(x => addMonths(x, -1)); return true;
        case 'PageDown': move(x => addMonths(x, 1)); return true;
        default: return false;
      }
    }

    /** Öffnen mit einem Tag (ISO, sonst heute) und wahlweise einer Uhrzeit ("14:30"). */
    function open(day, time) {
      s.sel = parse(day) ? D().datePart(day) : today();
      s.zone = 3;
      timeInput.value = time || '';
      s.open = true;
      el.hidden = false;
      render();
    }

    function close() {
      if (!s.open) return;
      s.open = false;
      el.hidden = true;
      if (document.activeElement === timeInput && o.refocus) o.refocus();
    }

    /** Der Kalender folgt dem getippten Text nach dem ">". */
    function follow(text) {
      const g = guess(text, s.sel);
      if (g && g !== s.sel) { s.sel = g; s.zone = 3; render(); }
    }

    return { open, close, isOpen: () => s.open, key, follow, el, selected: () => s.sel };
  }

  global.NoNotesDatePicker = { create, guess };
})(window);

/* ---- nonotes-editor/src/scrollsync.js ---- */
/* NoNotes – Synchrones Scrollen in der geteilten Ansicht.
   Der Text des Editors wird in einem unsichtbaren Spiegel mit denselben Schriftmassen gemessen; so ist
   bekannt, auf welcher Pixelhöhe jede Quellzeile liegt, auch wenn Zeilen umbrechen. Die Vorschau trägt
   an ihren Blöcken data-line. Zwischen beiden Seiten wird linear interpoliert. Es führt immer die Seite,
   auf der der Benutzer zuletzt war (Zeiger, Rad, Fokus, Tastatur), damit sich beide nicht gegenseitig
   anstossen. */
(function (global) {
  'use strict';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function create(opts) {
    const textarea = opts.textarea;
    const preview = opts.preview;
    const mirror = opts.mirror;
    const isActive = opts.isActive || (() => true);
    let driver = 'editor';
    let cache = { text: null, width: 0, tops: null };

    /** Pixelhöhe jeder Quellzeile im Editor (Index = Zeile, letzter Eintrag = Ende des Textes). */
    function measure() {
      const text = textarea.value;
      const width = textarea.clientWidth;
      if (cache.tops && cache.text === text && cache.width === width) return cache.tops;
      const lines = text.split('\n');
      mirror.style.width = width + 'px';
      const frag = document.createDocumentFragment();
      for (const l of lines) {
        const d = document.createElement('div');
        if (l === '') d.appendChild(document.createElement('br'));
        else d.textContent = l;
        frag.appendChild(d);
      }
      mirror.replaceChildren(frag);
      const tops = new Float64Array(lines.length + 1);
      const kids = mirror.children;
      for (let i = 0; i < kids.length; i++) tops[i] = kids[i].offsetTop;
      const last = kids[kids.length - 1];
      tops[lines.length] = last ? last.offsetTop + last.offsetHeight : 0;
      cache = { text, width, tops };
      return tops;
    }

    const lineCount = () => measure().length - 1;
    const editorMax = () => Math.max(0, textarea.scrollHeight - textarea.clientHeight);
    const previewMax = () => Math.max(0, preview.scrollHeight - preview.clientHeight);

    /** Quellzeile (mit Bruchteil) an der Oberkante des Editors. */
    function lineAt(scrollTop) {
      const tops = measure();
      const n = tops.length - 1;
      if (n <= 0) return 0;
      let lo = 0, hi = n - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tops[mid] <= scrollTop) lo = mid; else hi = mid - 1; }
      const h = tops[lo + 1] - tops[lo];
      return lo + (h > 0 ? clamp((scrollTop - tops[lo]) / h, 0, 1) : 0);
    }

    /** scrollTop des Editors für eine Quellzeile (mit Bruchteil). */
    function topOfLine(pos) {
      const tops = measure();
      const n = tops.length - 1;
      if (n <= 0) return 0;
      const i = clamp(Math.floor(pos), 0, n - 1);
      return tops[i] + clamp(pos - i, 0, 1) * (tops[i + 1] - tops[i]);
    }

    /** Blöcke der Vorschau mit data-line, mit ihrer Höhe in Scroll-Koordinaten der Vorschau, aufsteigend. */
    function anchors() {
      const base = preview.getBoundingClientRect().top - preview.scrollTop;
      const found = [];
      for (const elm of preview.querySelectorAll('[data-line]')) {
        const line = Number(elm.dataset.line);
        if (Number.isFinite(line)) found.push({ line, top: elm.getBoundingClientRect().top - base });
      }
      found.sort((a, b) => a.line - b.line || a.top - b.top);
      const total = lineCount();
      const pts = [{ line: 0, top: 0 }];
      for (const a of found) {
        const prev = pts[pts.length - 1];
        if (a.line > prev.line && a.top >= prev.top) pts.push(a);
      }
      const end = pts[pts.length - 1];
      if (end.line < total || end.top < preview.scrollHeight) pts.push({ line: Math.max(total, end.line + 1), top: Math.max(preview.scrollHeight, end.top) });
      return pts;
    }

    function interpolate(pts, key, other, value) {
      let i = 0;
      while (i < pts.length - 2 && pts[i + 1][key] <= value) i++;
      const a = pts[i], b = pts[i + 1];
      const span = b[key] - a[key];
      const t = span > 0 ? clamp((value - a[key]) / span, 0, 1) : 0;
      return a[other] + t * (b[other] - a[other]);
    }

    const previewTopForLine = pos => interpolate(anchors(), 'line', 'top', pos);
    const lineForPreviewTop = top => interpolate(anchors(), 'top', 'line', top);

    function fromEditor() {
      if (!isActive()) return;
      const st = textarea.scrollTop;
      const target = st >= editorMax() - 1 ? previewMax() : clamp(previewTopForLine(lineAt(st)), 0, previewMax());
      if (Math.abs(preview.scrollTop - target) >= 1) preview.scrollTop = target;
    }

    function fromPreview() {
      if (!isActive()) return;
      const st = preview.scrollTop;
      const target = st >= previewMax() - 1 ? editorMax() : clamp(topOfLine(lineForPreviewTop(st)), 0, editorMax());
      if (Math.abs(textarea.scrollTop - target) >= 1) textarea.scrollTop = target;
    }

    const lead = who => () => { driver = who; };
    for (const ev of ['pointerenter', 'wheel', 'touchstart', 'focus', 'keydown', 'pointerdown']) {
      textarea.addEventListener(ev, lead('editor'), { passive: true });
      preview.addEventListener(ev, lead('preview'), { passive: true });
    }
    textarea.addEventListener('scroll', () => { if (driver === 'editor') fromEditor(); }, { passive: true });
    preview.addEventListener('scroll', () => { if (driver === 'preview') fromPreview(); }, { passive: true });

    return {
      fromEditor,
      fromPreview,
      /** Nach dem Neuzeichnen der Vorschau: an den Editor angleichen (ausser der Benutzer scrollt gerade die Vorschau). */
      afterRender() { if (driver !== 'preview') fromEditor(); },
      invalidate() { cache = { text: null, width: 0, tops: null }; },
      get driver() { return driver; },
      topOfLine,
      lineAt,
    };
  }

  global.NoNotesScrollSync = { create };
})(window);

/* ---- nonotes-editor/src/editor.js ---- */
/* NoNotes-editor – der Editor als Baustein (NoNotesEditor).
   Aus dem Editor von NoNotes v3.3.0 (packages/ui/app.js) herausgelöst: Toolleiste, drei Darstellungen (Bearbeiten, Geteilt, Vorschau),
   Tasten beim Schreiben (Listen, Tabellen, Fragen), Datumsauswahl hinter «>», Vorschläge für @kürzel und [[Verweise]], Tabellen
   (Raster zum Einfügen, Kontextmenü in der Vorschau, Tippen in Tabellen mit Rahmen), Aufgaben in der Vorschau abhaken, Bilder
   (einfügen, ablegen, verkleinern), Videos nach einem Klick, Pfade, ausfüllbare Platzhalter, synchrones Scrollen. Was der
   Gastgeber besitzt (Daten, Verweisziele, Speichern, Menüs, Dialoge, Verlauf, Vorlagen), kommt über Rückrufe herein.

   Benutzung:
     const ed = NoNotesEditor.create(host, {
       value, updatedAt, readOnly, mode: 'edit' | 'split' | 'preview', kind: 'note',   kind: unter diesem Namen merkt sich der Browser die Darstellung
       remember: false, onMode(mode, ed, { remember }),                               nicht merken / der Gastgeber merkt sie selbst (remember: die
                                                                                      Person hat gewählt, nicht der Editor selbst umgeschaltet)
       readOnlyTools: 'disable' | 'hide',                                             Schreibschutz: Toolleiste und Bilderleiste gesperrt (Vorgabe) oder verborgen
       ids: { root, body, preview, toolbar, heading, modeSwitch, help, attach, attachInput, attachments, mentionPopup, wikiPopup, wikiCount,
              wikiList, phHint, editorBody, mirror, tablePicker, questionBtn, answerBtn, decisionBtn },                                                     feste Kennungen für die Elemente (Tests, CSS des Gastgebers)
       placeholder, label,                                                            Platzhalter und Beschriftung des Textfelds
       onInput(text, ed),                                                             nach jeder Änderung, sofort (der Gastgeber speichert selbst)
       onChange(text, { baseUpdatedAt }) → Promise<{ updatedAt, text? }>              oder: das Paket speichert verzögert (saveDelay, Vorgabe 600 ms),
       reload() → Promise<{ text, updatedAt }>, resolveConflict({ mine, theirs }) → 'reload' | 'mine' | null      bei Fehler CONFLICT
       attachments: { list(), get(id) → { mime, bytes|data }, add({ name, mime, bytes }) → { id, name }, remove(id) },   Bilder (att:ID)
       refs: { list() → [{ title, insert?, parent?, path?, archived?, updated?, dup? }], resolver(text) → fn(target) → { id, label, href?, title?, className?, data? },
               open({ id, title, el, event }), cross: true },                         [[Verweise]]: Vorschläge, Auflösung, Klick
       render(text) → Promise<object>,                                                weitere Angaben für NoNotesMarkdown.render (highlight, noteLink …)
       afterRender(preview, ed),                                                      nach jedem Zeichnen der Vorschau (Nachbearbeitung durch den Gastgeber)
       onLinkClick(a, event) → true,                                                  eigene Links (z. B. a.md-note) selbst behandeln
       people: true | { keepTyped },                                                  @kürzel-Vorschläge (NoNotesMentions); false: keine
       placeholders: { keep() → boolean, field, onFill(name, value, keep, { field, data }), extraText() },   ausfüllbare Platzhalter ({{?Name}});
                                                                                      field: Eingabefeld davor (Titel), data: aus startPlaceholders
       history: { label, title, open(ed) }, help(ed), templates: { insert(ed), save(ed) },   Knöpfe des Gastgebers
       actions: [{ id, label, title, run(ed) }],                                      weitere Knöpfe neben der Toolleiste
       showMenu(items, x, y), confirm(text, { danger, yes }) → Promise<boolean>, hint(text), onError(e),
       counts: true, answers: true, modernizeDates: true, entity,                     Zähler, «Beantworten» in der Vorschau, alte «@Datum», Angaben für Erweiterungen
       questionKinds: { questions: true, decisions: true },                           Fragen «? …» / Entscheide «?! …» für diesen Editor ein- oder ausschalten (v1.3.0;
                                                                                      false: beide aus). Aus: kein Knopf, keine Taste, in der Vorschau und den Zählern
                                                                                      gewöhnlicher Text; der Text selbst bleibt unberührt
     })
     → { el, textarea, preview, get(), set(text, updatedAt), focus(), setReadOnly(b), isReadOnly(), mode(name?), insert(text, { keep }),
         insertAtCursor(text), selection(), replaceSelection(text), applyEdit({ text, selStart, selEnd }), runCommand(cmd), counts(),
         questionKinds(), setQuestionKinds({ questions, decisions }),
         isDirty(), flush(), renderPreview(), renderAttachments(), addAttachments(files), forgetAttachment(id?), fillPlaceholders({ keep, data }),
         startPlaceholders({ start, end, keep, data }), updateTableMeta(line, fn), selectLine(lineIndex), refresh(), refreshExtensions(), isWritable(), closePopups(),
         destroy() }
   NoNotesEditor.configure({ localFiles, embeds: 'ask' | 'off', storagePrefix, t, tn, messages, language, locale }): Einstellungen der Seite;
   storagePrefix (Vorgabe 'nonotes-editor') für die Schlüssel im localStorage (<prefix>.mode, <prefix>.tableGrid; NoNotesEditor.storageKey(name));
   die Texte gehen an NoNotesEditorLabels.configure (siehe labels.js).
   NoNotesEditor.extend({ toolbar(ed) → [{ plugin, label, title, run(ed) }], tableFormat(ed) → fn, tableMenu(target) → Einträge }):
   Rückrufe einer Erweiterungs-Schnittstelle (NoNotes ctx.ui.addToolbarButton, ctx.tables.format, ctx.ui.addTableMenuItem).
   NoNotesEditor.of(node), all(), focused(): der Editor um ein Element, alle auf der Seite, der zuletzt benutzte.

   Die reinen Textfunktionen kommen aus den Modulen des Pakets: NoNotesEditing, NoNotesTables, NoNotesTasks, NoNotesQuestions,
   NoNotesDates, NoNotesMarkdown, NoNotesMentions, NoNotesPlaceholders, NoNotesDatePicker, NoNotesScrollSync, NoNotesEditorLabels. */
(function (global) {
  'use strict';

  const L = global.NoNotesEditorLabels;
  const { t, tn, N_ } = L;
  const E = global.NoNotesEditing;
  const Tables = global.NoNotesTables;
  const Tasks = global.NoNotesTasks;
  const Q = global.NoNotesQuestions;
  const Dates = global.NoNotesDates;
  const M = global.NoNotesMarkdown;
  const PH = global.NoNotesPlaceholders;

  const VERSION = '1.1.0';
  // Schlüssel im localStorage: <storagePrefix>.mode = { [kind]: 'edit' | 'split' | 'preview' }, <storagePrefix>.tableGrid = «Mit Rahmen
  // (mehrzeilige Felder)» im Raster ('1' | '0'). Vorgabe nonotes-editor; configure({ storagePrefix }) trennt Apps im selben Browser.
  const STORAGE_PREFIX = 'nonotes-editor';
  const key = name => `${conf.storagePrefix}.${name}`;
  const MODES = [['edit', N_('Bearbeiten')], ['split', N_('Geteilt')], ['preview', N_('Vorschau')]];
  const SAVE_MS = 600;
  const PREVIEW_MS = 120;
  const PICK_COLS = 8;
  const PICK_ROWS = 10;
  const WIKI_PAGE = 50; // so viele Einträge auf einmal in die Liste, weitere beim Blättern
  const MAX_ATTACHMENT_BYTES = 400 * 1024;
  const MAX_ATTACHMENT_EDGE = 1600;
  let seq = 0;
  const editors = new WeakMap(); // Wurzel → Editor
  const live = new Set();
  let lastFocused = null;
  const ext = { toolbar: null, tableFormat: null, tableMenu: null };

  // Einstellungen der Seite: Pfade lassen sich öffnen (Seite aus einer Datei), Videos als Karte, die erst nach einem Klick lädt
  const conf = { localFiles: typeof location !== 'undefined' && location.protocol === 'file:', embeds: 'ask', storagePrefix: STORAGE_PREFIX };
  function configure(o) {
    if (!o) return;
    if (o.storagePrefix !== undefined) conf.storagePrefix = typeof o.storagePrefix === 'string' && o.storagePrefix.trim() ? o.storagePrefix.trim() : STORAGE_PREFIX;
    if (typeof o.localFiles === 'boolean') conf.localFiles = o.localFiles;
    if (o.embeds === 'ask' || o.embeds === 'off') conf.embeds = o.embeds;
    if (M && M.configure) M.configure({ localFiles: conf.localFiles });
    const labels = {};
    for (const k of ['t', 'tn', 'messages', 'language', 'locale']) if (o[k] !== undefined) labels[k] = o[k];
    if (Object.keys(labels).length) L.configure(labels);
  }
  const embedsOn = () => conf.embeds !== 'off';
  /** YouTube lässt das Einbetten in Seiten ohne Herkunft (geöffnete Datei, file://) nicht zu: dort nur der Link zum Anbieter. */
  const embedCanLoad = provider => !(provider === 'youtube' && global.location.protocol === 'file:');

  // ---------- Kleine Hilfen ----------

  /** Element bauen: h('button', { className, dataset, on: { click }, title, hidden … }, Kinder …). Text bleibt Text (kein HTML). */
  function h(tag, props, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'className') n.className = v;
      else if (k === 'dataset') { for (const [dk, dv] of Object.entries(v)) if (dv != null) n.dataset[dk] = dv; }
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
      else if (k === 'htmlFor') n.htmlFor = v;
      else if (k in n && typeof v !== 'string') n[k] = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    const add = c => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    };
    children.forEach(add);
    return n;
  }

  function readModes() {
    try { const v = JSON.parse(global.localStorage.getItem(key('mode')) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }
  function rememberMode(kind, mode) {
    try { const all = readModes(); all[kind] = mode; global.localStorage.setItem(key('mode'), JSON.stringify(all)); } catch (e) { /* ohne Speicher: nicht gemerkt */ }
  }

  // ---------- Toolleiste (wie die feste Toolleiste in NoNotes index.html) ----------

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svg(parts) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of parts) {
      const n = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      s.appendChild(n);
    }
    return s;
  }
  const stroke = w => ({ fill: 'none', stroke: 'currentColor', 'stroke-width': w });
  const glyph = (text, cls) => h('span', { className: 'tb-glyph' + (cls ? ' ' + cls : '') }, text);
  const ICONS = {
    bold: () => svg([['path', { d: 'M4 2h5a3.5 3.5 0 0 1 2.4 6A3.5 3.5 0 0 1 9.5 14H4V2zm2 2v3h3a1.5 1.5 0 0 0 0-3H6zm0 5v3h3.5a1.5 1.5 0 0 0 0-3H6z' }]]),
    italic: () => svg([['path', { d: 'M6 2h7v2h-2.5l-2 8H11v2H4v-2h2.5l2-8H6z' }]]),
    strike: () => glyph('S', 'tb-strike'),
    highlight: () => svg([['path', { d: 'M9.6 1.8l4.2 4.2-5.4 5.4H4.2V7.2z' }], ['rect', { x: 2, y: 12.8, width: 12, height: 2.2, rx: 0.6, class: 'tb-hl-bar' }]]),
    code: () => glyph('</>', 'tb-mono'),
    bullet: () => svg([['circle', { cx: 3, cy: 4, r: 1.3 }], ['rect', { x: 6, y: 3.2, width: 8, height: 1.6 }], ['circle', { cx: 3, cy: 8, r: 1.3 }],
      ['rect', { x: 6, y: 7.2, width: 8, height: 1.6 }], ['circle', { cx: 3, cy: 12, r: 1.3 }], ['rect', { x: 6, y: 11.2, width: 8, height: 1.6 }]]),
    ordered: () => glyph('1.'),
    task: () => svg([['rect', Object.assign({ x: 2, y: 2, width: 12, height: 12, rx: 2 }, stroke(1.6))], ['path', Object.assign({ d: 'M4.5 8.2l2.3 2.3 4.7-4.9' }, stroke(1.8))]]),
    date: () => svg([['rect', Object.assign({ x: 2, y: 3, width: 12, height: 11, rx: 2 }, stroke(1.5))], ['path', Object.assign({ d: 'M2 6.5h12 M5.2 1.6v2.8 M10.8 1.6v2.8' }, stroke(1.5))],
      ['rect', { x: 9, y: 8.6, width: 3, height: 3, rx: 0.6 }]]),
    quote: () => glyph('“', 'tb-quote'),
    codeblock: () => glyph('{ }', 'tb-mono'),
    hr: () => svg([['rect', { x: 2, y: 7.2, width: 12, height: 1.6 }]]),
    table: () => svg([['rect', Object.assign({ x: 2, y: 2.5, width: 12, height: 11, rx: 1.5 }, stroke(1.5))], ['path', Object.assign({ d: 'M2 6.2h12 M2 9.8h12 M6.2 2.5v11 M10 2.5v11' }, stroke(1.2))]]),
    link: () => svg([['path', Object.assign({ d: 'M6.5 9.5a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-1 1' }, stroke(1.6))], ['path', Object.assign({ d: 'M9.5 6.5a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l1-1' }, stroke(1.6))]]),
    wiki: () => glyph('[[ ]]', 'tb-mono'),
    image: () => svg([['rect', Object.assign({ x: 2, y: 3, width: 12, height: 10, rx: 1.5 }, stroke(1.5))], ['circle', { cx: 5.5, cy: 6.5, r: 1.3 }],
      ['path', Object.assign({ d: 'M3 12l3.5-3.5 2.5 2.5 2-2 3 3' }, stroke(1.5))]]),
    question: () => glyph('?', 'tb-q'),
    answer: () => glyph('!', 'tb-a'),
    decision: () => glyph('?!', 'tb-d'),
    template: () => svg([['path', Object.assign({ d: 'M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3 M5.5 7.5h5 M5.5 10h5 M5.5 12.5h3' }, stroke(1.4))]]),
  };
  /** [Befehl, Titel, Beschriftung, Kennung in NoNotes]; 'sep' trennt Gruppen. */
  const TOOLS = [
    'sep',
    ['bold', N_('Fett (Ctrl+B)'), N_('Fett')],
    ['italic', N_('Kursiv (Ctrl+I)'), N_('Kursiv')],
    ['strike', N_('Durchgestrichen'), N_('Durchgestrichen')],
    ['highlight', N_('Hervorheben: Farbe wählen (Ctrl+Shift+H: gelb)'), N_('Hervorheben')],
    ['code', N_('Code'), N_('Code')],
    'sep',
    ['bullet', N_('Liste'), N_('Liste')],
    ['ordered', N_('Nummerierte Liste'), N_('Nummerierte Liste')],
    ['task', N_('Aufgabe (Kästchen zum Abhaken)'), N_('Aufgabe')],
    ['date', N_('Termin am Zeilenende: Datum wählen (auch «>» tippen, Strg+Leertaste auf einem Termin ändert ihn)'), N_('Termin')],
    ['quote', N_('Zitat'), N_('Zitat')],
    ['codeblock', N_('Codeblock'), N_('Codeblock')],
    ['hr', N_('Trennlinie'), N_('Trennlinie')],
    ['table', N_('Tabelle einfügen: Grösse im Raster wählen (bis 8 × 10)'), N_('Tabelle einfügen')],
    'sep',
    ['link', N_('Link (Ctrl+K)'), N_('Link')],
    ['wiki', N_('Verweis auf eine Notiz [[Titel]]'), N_('Verweis auf Notiz')],
    ['image', N_('Bild einfügen (auch per Einfügen aus der Zwischenablage oder Ablegen auf dem Text)'), N_('Bild einfügen'), 'attach'],
    'sep',
    ['question', N_('Zeile als Frage markieren, mehrere Zeilen als Block (Ctrl+Shift+F)'), N_('Frage'), 'questionBtn'],
    ['answer', N_('Zeile als Antwort markieren (Ctrl+Shift+A)'), N_('Antwort'), 'answerBtn'],
    ['decision', N_('Zeile als Entscheid markieren, mehrere Zeilen als Block (Ctrl+Shift+D)'), N_('Entscheid'), 'decisionBtn'],
  ];
  const HEADINGS = [['', N_('Überschrift…')], ['1', N_('Überschrift 1')], ['2', N_('Überschrift 2')], ['3', N_('Überschrift 3')],
    ['4', N_('Überschrift 4')], ['0', N_('Normaler Text')]];

  // ---------- Textfunktionen ----------

  /** Zeile um die Stelle pos: { start, end, text }. */
  function lineAround(v, pos) {
    const start = v.lastIndexOf('\n', pos - 1) + 1;
    let end = v.indexOf('\n', pos);
    if (end < 0) end = v.length;
    return { start, end, text: v.slice(start, end) };
  }

  /** Alle Termine einer Zeile, auch in Tabellenfeldern: [{ iso, start (das «>»), end }], Stellen in der Zeile. */
  const DATE_TOKEN_RE = new RegExp(String.raw`(^|[\s|>])([>@])(` + Dates.DATE_SRC.replace(/\((?!\?)/g, '(?:') + String.raw`)(?=\s|$|\||<)`, 'g');
  function lineDates(line) {
    const out = [];
    DATE_TOKEN_RE.lastIndex = 0;
    for (let m; (m = DATE_TOKEN_RE.exec(line));) {
      const start = m.index + m[1].length;
      const iso = Dates.splitDue('x >' + m[3]).due;
      out.push({ iso, start, end: start + 1 + m[3].length });
      DATE_TOKEN_RE.lastIndex = start + 1;
    }
    return out;
  }

  /** Die Termine am Zeilenende nach Datum ordnen (der letzte ist die Frist); null, wenn sich nichts ändert. */
  function sortLineDates(line) {
    const tl = Dates.tail(line);
    if (tl.dates.length < 2) return null;
    const keyed = tl.dates.map(d => ({ key: d.iso || '9999', text: line.slice(d.start, d.end) }));
    if (keyed.every((x, i) => !i || keyed[i - 1].key <= x.key)) return null;
    keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return line.slice(0, tl.dates[0].start) + keyed.map(x => x.text).join(' ') + line.slice(tl.dates[tl.dates.length - 1].end);
  }

  // Ein begonnenes Kürzel direkt vor dem Cursor: «@» am Wortanfang (auch nach «(»), dann nichts oder ein Buchstabe und mehr.
  const MENTION_PREFIX_RE = /(?:^|[\s(])\(?@(\p{L}[\p{L}\p{N}_.-]*|)$/u;

  const fold = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
  const atWordStart = (text, q) => {
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])) return true;
    return false;
  };

  /** Passende Ziele: der Text kommt im Titel vor (ohne Gross-/Kleinschreibung, «ue» findet «ü»). Aktive vor archivierten, dann
   *  Titelanfang, Wortanfang, irgendwo; darin die zuletzt geänderten zuerst (NoNotes wikiMatches). */
  function refMatches(items, query) {
    const q = fold(query);
    const out = [];
    for (const n of items) {
      let rank = 0;
      if (q) {
        const at = n.fold.indexOf(q);
        if (at < 0) continue;
        rank = at === 0 ? 0 : atWordStart(n.fold, q) ? 1 : 2;
      }
      out.push({ n, rank });
    }
    out.sort((a, b) => (a.n.archived - b.n.archived) || (a.rank - b.rank)
      || (a.n.updated < b.n.updated ? 1 : a.n.updated > b.n.updated ? -1 : 0) || (a.n.order - b.n.order));
    return out.map(x => x.n);
  }

  const errorText = e => String(e && e.message ? e.message : e);
  /** Platzhalterwort der Toolleiste aus der Beschriftung eines Knopfs: klein geschrieben nach dem Gebietsschema der Texte. */
  function word(label) {
    try { return String(label).toLocaleLowerCase(L.locale()); } catch (e) { return String(label).toLowerCase(); }
  }

  // ============================================================

  function create(host, options) {
    const o = options || {};
    const uid = ++seq;
    const kind = o.kind || 'default';
    const ids = o.ids || {};
    const hideTools = o.readOnlyTools === 'hide'; // Schreibschutz: Toolleiste und Bilderleiste verborgen statt nur gesperrt
    const st = {
      mode: null, readOnly: !!o.readOnly, destroyed: false,
      base: o.updatedAt || null, sent: o.value || '', stored: o.value || '',
      saveTimer: null, chain: Promise.resolve(true),
      previewTimer: null, previewSeq: 0,
      mention: null, mentionSeq: 0, wiki: null, wikiSeq: 0, wikiData: null, dp: null,
      gridPrev: null, gridApplying: false, ph: null, modernizing: false,
      attUrls: new Map(), loadedEmbeds: new Set(), previewed: null,
      kinds: Q.kindsOf({ questionKinds: o.questionKinds }),                        // v1.3.0: { question, decision }
    };
    const kindsOption = () => ({ questions: st.kinds.question, decisions: st.kinds.decision });
    /** Gilt der Befehl der Toolleiste in diesem Editor (Fragen und Entscheide abschaltbar, die Antwort bleibt, solange eine Art gilt)? */
    const commandOn = cmd => (cmd === 'question' ? st.kinds.question : cmd === 'decision' ? st.kinds.decision
      : cmd === 'answer' ? st.kinds.question || st.kinds.decision : true);

    // ---------- Aufbau (wie der Editor in NoNotes index.html) ----------

    const bodyId = ids.body || `nn-editor-${uid}-body`;
    const ta = h('textarea', { className: 'body', id: bodyId, spellcheck: 'true',
      placeholder: o.placeholder != null ? o.placeholder : t('Notiz… (Markdown; Zeile mit ? = Frage, ?! = Entscheid, darunter Zeilen mit ! = Antwort; [[Titel]] verweist auf eine Notiz)'),
      'aria-label': o.label || t('Inhalt') });
    ta.value = o.value || '';
    const heading = h('select', { className: 'tb-select', id: ids.heading || null, 'aria-label': t('Überschrift'), title: t('Überschrift setzen') },
      HEADINGS.map(([v, label]) => h('option', { value: v }, t(label)))); // i18n-dynamic: HEADINGS
    const toolbar = h('div', { className: 'toolbar', id: ids.toolbar || null, role: 'toolbar', 'aria-label': t('Formatierung') }, heading,
      TOOLS.map(x => (x === 'sep' ? h('span', { className: 'tb-sep', 'aria-hidden': 'true' })
        : h('button', { type: 'button', id: (x[3] && ids[x[3]]) || null, dataset: x[0] === 'image' ? null : { cmd: x[0] }, className: x[0] === 'image' ? 'tb-image' : null,
          title: t(x[1]), 'aria-label': t(x[2]), // i18n-dynamic: TOOLS
          'aria-haspopup': x[0] === 'table' || x[0] === 'highlight' ? 'dialog' : null, hidden: (x[0] === 'image' && !o.attachments) || !commandOn(x[0]) }, ICONS[x[0]]()))));
    const kindSep = toolbar.querySelectorAll('.tb-sep')[3];   // vor Frage, Antwort und Entscheid: weg, wenn keiner der drei da ist
    const syncKindTools = () => {
      for (const cmd of ['question', 'answer', 'decision']) toolbar.querySelector(`[data-cmd="${cmd}"]`).hidden = !commandOn(cmd);
      if (kindSep) kindSep.hidden = !st.kinds.question && !st.kinds.decision;
    };
    syncKindTools();
    const attachBtn = toolbar.querySelector('.tb-image');
    const tplBtn = o.templates && typeof o.templates.insert === 'function'
      ? h('button', { type: 'button', className: 'nn-tpl-btn', title: t('Vorlage einfügen oder diesen Text als Vorlage speichern'), 'aria-label': t('Vorlagen'), 'aria-haspopup': 'menu' }, ICONS.template())
      : null;
    if (tplBtn) toolbar.append(h('span', { className: 'tb-sep', 'aria-hidden': 'true' }), tplBtn);
    const pluginTools = h('span', { className: 'nn-plugin-tools' }); // Knöpfe von Erweiterungen (extend.toolbar)
    toolbar.append(pluginTools);
    const modeSwitch = h('div', { className: 'segmented small nn-modes', id: ids.modeSwitch || null, role: 'tablist', 'aria-label': t('Darstellung') },
      MODES.map(([m, label]) => h('button', { type: 'button', role: 'tab', dataset: { mode: m }, 'aria-selected': 'false', 'aria-controls': bodyId,
        title: `${t(label)} (Ctrl+E)` }, t(label)))); // i18n-dynamic: MODES
    const helpBtn = o.help ? h('button', { type: 'button', className: 'help-btn', id: ids.help || null, title: t('Hilfe: alles, was der Editor kann (F1)'), 'aria-label': t('Hilfe') }, '?') : null;
    const historyBtn = o.history && typeof o.history.open === 'function'
      ? h('button', { type: 'button', className: 'ghost small nn-history-btn', title: o.history.title || t('Frühere Fassungen dieses Texts') }, o.history.label || t('Verlauf…'))
      : null;
    const actionBar = o.actions && o.actions.length ? h('div', { className: 'nn-actions', role: 'group', 'aria-label': o.actionsLabel || t('Aktionen') },
      o.actions.map(a => h('button', { type: 'button', className: 'small nn-action', id: a.id || null, title: a.title || null, 'data-write': true,
        on: { click: () => { if (!st.readOnly) a.run(api); } } }, a.label))) : null;
    const preview = h('div', { className: 'preview md', id: ids.preview || null, tabindex: 0, 'aria-label': t('Vorschau') });
    const mirror = h('div', { className: 'body body-mirror', id: ids.mirror || null, 'aria-hidden': 'true' });
    const mentionPopup = h('div', { className: 'mention-popup', id: ids.mentionPopup || null, role: 'listbox', 'aria-label': t('Personen'), hidden: true });
    const wikiCount = h('div', { className: 'wiki-count', id: ids.wikiCount || null, 'aria-live': 'polite' });
    const wikiList = h('div', { className: 'wiki-list', id: ids.wikiList || null, role: 'listbox', 'aria-label': t('Notizen') });
    const wikiPopup = h('div', { className: 'mention-popup wiki-popup', id: ids.wikiPopup || null, hidden: true }, wikiCount, wikiList);
    const phHint = h('div', { className: 'ph-hint', id: ids.phHint || null, role: 'note', 'aria-live': 'polite', hidden: true });
    const body = h('div', { className: 'editor-body', id: ids.editorBody || null }, ta, preview, mirror, mentionPopup, phHint, wikiPopup);
    const strip = h('div', { className: 'attachments', id: ids.attachments || null, 'aria-label': t('Anhänge'), hidden: true });
    const fileInput = h('input', { type: 'file', id: ids.attachInput || null, accept: 'image/*', multiple: true, hidden: true, className: 'nn-file' });
    const countsEl = o.counts ? h('span', { className: 'nn-counts' }) : null;
    const hintEl = h('span', { className: 'nn-hint', role: 'status' });
    const foot = h('div', { className: 'nn-foot', hidden: !o.counts && !!o.hint }, countsEl, hintEl);
    const tools = h('div', { className: 'editor-tools' }, toolbar, actionBar, modeSwitch, historyBtn, helpBtn);
    const root = h('div', { className: 'nn-editor', id: ids.root || null, dataset: { kind, state: 'saved' } }, tools, strip, body, foot, fileInput);
    host.append(root);

    const setState = s => { root.dataset.state = s; };
    /** Hinweis: an den Gastgeber (Statuszeile; kind 'error' bei Fehlern, 'saving' während Bilder eingefügt werden), sonst in die
     *  Fusszeile des Editors. */
    function hint(text, kind) {
      if (o.hint) { o.hint(text || '', kind || ''); return; }
      hintEl.textContent = text || '';
    }

    // ---------- Darstellungen und Vorschau ----------

    let sync = null;
    function setMode(mode, remember) {
      if (!MODES.some(([m]) => m === mode)) return;
      st.mode = mode;
      root.classList.remove('mode-edit', 'mode-split', 'mode-preview');
      root.classList.add('mode-' + mode);
      for (const b of modeSwitch.querySelectorAll('button[data-mode]')) b.setAttribute('aria-selected', String(b.dataset.mode === mode));
      if (remember && o.remember !== false) rememberMode(kind, mode);
      if (o.onMode) o.onMode(mode, api, { remember: !!remember }); // remember: von der Person gewählt (oder ed.mode(name)), nicht vom Editor selbst
      // der Fokus bleibt im Editor: ein verborgenes Textfeld gibt ihn an die Vorschau ab und bekommt ihn zurück
      if (mode === 'preview' && document.activeElement === ta) preview.focus();
      else if (mode !== 'preview' && document.activeElement === preview) ta.focus();
      if (mode !== 'edit') renderPreview();
      else closeDatePicker();
    }
    function cycleMode() {
      const order = MODES.map(([m]) => m);
      setMode(order[(order.indexOf(st.mode) + 1) % order.length], true);
    }

    function schedulePreview() {
      if (st.mode === 'edit') return;
      clearTimeout(st.previewTimer);
      st.previewTimer = setTimeout(renderPreview, PREVIEW_MS);
    }

    /** Zeichnet die Vorschau. Was ein synchroner Renderer braucht (Verweise, Bilder, Angaben des Gastgebers), wird vorher geholt;
     *  eine veraltete Antwort wird verworfen. */
    async function renderPreview() {
      clearTimeout(st.previewTimer);
      if (st.mode === 'edit' || st.destroyed) return;
      const mine = ++st.previewSeq;
      const text = ta.value;
      let resolveRef = null;
      let extra = null;
      try { if (o.refs && o.refs.resolver) resolveRef = await o.refs.resolver(text); } catch (e) { resolveRef = null; }
      try { if (o.render) extra = await o.render(text, api); } catch (e) { extra = null; }
      await prefetchAttachments(text);
      if (mine !== st.previewSeq || st.destroyed) return;
      const tableFormat = ext.tableFormat ? ext.tableFormat(api) : undefined;
      const opts = Object.assign({
        lineMap: true,
        tableFormat,
        interactiveTasks: !st.readOnly,
        resolveAttachment: id => st.attUrls.get(id) || null,
        embeds: embedsOn(),
        embedLoad: embedCanLoad,
      }, resolveRef ? { resolveRef } : {}, extra || {}, { questionKinds: kindsOption() }); // die Einstellung des Editors gilt immer
      preview.innerHTML = M.render(text, opts); // nur die Ausgabe von NoNotesMarkdown
      for (const box of preview.querySelectorAll('.md-embed')) if (st.loadedEmbeds.has(box.dataset.embed)) loadEmbed(box, false);
      if (o.answers) addAnswerButtons();
      if (o.afterRender) { try { o.afterRender(preview, api); } catch (e) { if (o.onError) o.onError(e); } }
      if (st.mode === 'split' && sync) sync.afterRender();
      root.dataset.previewSeq = String(mine);
      st.previewed = text;
    }

    // ---------- Zähler ----------

    function counts() {
      const text = ta.value;
      const qs = Q.parse(text, { questionKinds: kindsOption() });
      return {
        tasks: Tasks.parse(text).filter(x => !x.done).length,
        questions: qs.filter(q => q.kind !== 'decision' && !q.answer).length,
        decisions: qs.filter(q => q.kind === 'decision' && !q.answer).length,
      };
    }
    function renderCounts() {
      if (!countsEl) return;
      const c = counts();
      countsEl.textContent = [
        c.tasks ? tn('{n} offene Aufgabe', '{n} offene Aufgaben', c.tasks) : '',
        c.questions ? tn('{n} offene Frage', '{n} offene Fragen', c.questions) : '',
        c.decisions ? tn('{n} offener Entscheid', '{n} offene Entscheide', c.decisions) : '',
      ].filter(Boolean).join(' · ');
      root.dataset.counts = `${c.tasks}/${c.questions}/${c.decisions}`;
    }

    // ---------- Änderungen, Speichern, Konflikte ----------

    const isDirty = () => ta.value !== st.sent;

    function onEdit() {
      if (!o.hint) hint('');
      renderCounts();
      updateEditorFont();
      schedulePreview();
      if (o.onInput) o.onInput(ta.value, api);
      if (!o.onChange || st.readOnly) return;
      if (isDirty()) setState('dirty');
      clearTimeout(st.saveTimer);
      st.saveTimer = setTimeout(() => { st.saveTimer = null; saveNow(); }, o.saveDelay || SAVE_MS);
    }

    /** Gibt den Text jetzt an den Gastgeber; true, wenn er geschrieben ist (oder nichts zu tun war). Aufträge laufen nacheinander. */
    function saveNow() {
      clearTimeout(st.saveTimer);
      st.saveTimer = null;
      if (!o.onChange || st.readOnly) return Promise.resolve(true);
      st.chain = st.chain.catch(() => false).then(() => writeText(false));
      return st.chain;
    }

    async function writeText(retried) {
      const text = ta.value;
      if (text === st.sent || st.destroyed) return true;
      setState('saving');
      try {
        const r = await o.onChange(text, { baseUpdatedAt: st.base });
        st.sent = text;
        st.stored = r && typeof r.text === 'string' ? r.text : text;
        if (r && r.updatedAt) st.base = r.updatedAt;
        setState(isDirty() ? 'dirty' : 'saved');
        return true;
      } catch (e) {
        if (e && (e.code === 'CONFLICT' || e.code === 'NOTE_CONFLICT') && o.reload) return onConflict(retried);
        setState('error');
        if (o.onError) o.onError(e); else console.error(e);
        return false;
      }
    }

    async function onConflict(retried) {
      const fresh = await o.reload();
      // Der gespeicherte Text ist noch der, den dieser Editor zuletzt geschrieben hat (geändert hat sich etwas anderes): still nochmals
      if (!retried && fresh.text === st.stored) { st.base = fresh.updatedAt; return writeText(true); }
      setState('conflict');
      const choice = o.resolveConflict ? await o.resolveConflict({ mine: ta.value, theirs: fresh.text }) : null;
      if (choice === 'reload') { set(fresh.text, fresh.updatedAt); return true; }
      if (choice === 'mine') { st.base = fresh.updatedAt; st.stored = fresh.text; return writeText(true); }
      setState('dirty'); // später entschieden: die nächste Änderung versucht es wieder
      return false;
    }

    function set(text, updatedAt) {
      clearTimeout(st.saveTimer);
      st.saveTimer = null;
      ta.value = text || '';
      st.sent = ta.value;
      st.stored = ta.value;
      if (updatedAt !== undefined) st.base = updatedAt;
      setState('saved');
      endPlaceholders();
      closeMentionPopup();
      closeWikiPopup();
      closeDatePicker();
      renderCounts();
      updateEditorFont();
      if (st.mode !== 'edit') renderPreview();
    }

    // ---------- Änderungen anwenden ----------

    function applyEdit(result) {
      ta.value = result.text;
      ta.focus();
      ta.setSelectionRange(result.selStart, result.selEnd);
      onEdit();
    }

    /** Ersetzt den Text nach einer Aktion in der Vorschau (Kästchen, Doppelklick, Antwort, Tabellenmenü) und zeichnet die Vorschau
     *  gleich neu, damit eine schnelle zweite Aktion die neuen Zeilen trifft. Der Cursor bleibt, wo er war. */
    function replaceText(next, sel) {
      if (next === ta.value) return;
      const c = Math.min(ta.selectionStart || 0, next.length);
      ta.value = next;
      if (sel) ta.setSelectionRange(sel.selStart, sel.selEnd); else ta.setSelectionRange(c, c);
      onEdit();
      if (st.mode !== 'edit') renderPreview();
    }

    /** Fragen und Entscheide für diesen Editor ein- oder ausschalten (v1.3.0); nur die genannten Arten ändern sich, false schaltet beide
     *  aus, true beide ein. Der Text bleibt unberührt; Toolleiste, Zähler und Vorschau folgen sofort. Gibt die Einstellung zurück. */
    function setQuestionKinds(next) {
      const k = typeof next === 'boolean' ? { questions: next, decisions: next } : (next || {});
      const now = {
        question: k.questions == null ? st.kinds.question : k.questions !== false,
        decision: k.decisions == null ? st.kinds.decision : k.decisions !== false,
      };
      if (now.question === st.kinds.question && now.decision === st.kinds.decision) return kindsOption();
      st.kinds = now;
      syncKindTools();
      renderCounts();
      if (st.mode !== 'edit') renderPreview();
      return kindsOption();
    }

    function runCommand(cmd, anchor) {
      if (st.readOnly || !commandOn(cmd)) return;
      if (cmd === 'table') { openTablePicker(anchor || toolbar.querySelector('[data-cmd="table"]')); return; }
      if (cmd === 'highlight' && anchor) { openHighlightPicker(anchor); return; }   // der Knopf: Farbe wählen; ohne Knopf (Taste, Gastgeber): gelb
      if (cmd === 'date') { insertDateAtLineEnd(); return; }
      if (cmd === 'image') { if (o.attachments) { fileInput.value = ''; fileInput.click(); } return; }
      const text = ta.value;
      const s = ta.selectionStart || 0;
      const e = ta.selectionEnd || s;
      // In einem Tabellenfeld (v2.11.0): Aufgabe, Frage, Entscheid und Antwort wirken auf den Teil des Felds, nicht auf die Zeile
      if (Tables && ['task', 'question', 'decision', 'answer'].includes(cmd) && !text.slice(s, e).includes('\n')) {
        const cellEdit = Tables.togglePrefix(text, s, cmd);
        if (cellEdit) { applyEdit(cellEdit); return; }
      }
      let r = null;
      switch (cmd) {
        // ohne Auswahl ein Platzhalterwort: die Beschriftung des Knopfs klein geschrieben (fett, kursiv … ; bold, italic …)
        case 'bold': r = E.wrap(text, s, e, '**', '**', word(t('Fett'))); break;
        case 'italic': r = E.wrap(text, s, e, '*', '*', word(t('Kursiv'))); break;
        case 'strike': r = E.wrap(text, s, e, '~~', '~~', word(t('Durchgestrichen'))); break;
        case 'highlight': { // gelb; in einer gelben Hervorhebung nimmt es sie weg, in einer anderen färbt es sie gelb
          const h = E.highlightAt(text, s, e);
          r = h && !h.color ? E.removeHighlight(text, s, e) : E.highlight(text, s, e, '', t('hervorgehoben'));
          break;
        }
        case 'code': r = E.wrap(text, s, e, '`', '`', word(t('Code'))); break;
        case 'bullet': r = E.toggleList(text, s, e, 'bullet'); break;
        case 'ordered': r = E.toggleList(text, s, e, 'ordered'); break;
        case 'task': r = E.toggleList(text, s, e, 'task'); break;
        case 'quote': r = E.togglePrefix(text, s, e, 'quote'); break;
        case 'question': r = E.togglePrefix(text, s, e, 'question'); break;
        case 'answer': r = E.togglePrefix(text, s, e, 'answer'); break;
        case 'decision': r = E.togglePrefix(text, s, e, 'decision'); break;
        case 'codeblock': r = E.codeBlock(text, s, e); break;
        case 'hr': r = E.horizontalRule(text, s, e); break;
        case 'link': r = E.link(text, s, e); break;
        case 'wiki': r = E.wikiLink(text, s, e); break;
        default: return;
      }
      applyEdit(r);
      if (cmd === 'wiki') updateWikiPopup();
    }

    function setHeadingFromSelect() {
      const v = heading.value;
      heading.value = '';
      if (v === '' || st.readOnly) return;
      applyEdit(E.setHeading(ta.value, ta.selectionStart || 0, ta.selectionEnd || 0, Number(v)));
    }

    // ---------- Listen unter dem Cursor ----------

    /** Lage der Textstelle start im Textfeld, ohne zu scrollen: { top, left, lineH } (NoNotes bodyCaretBox). */
    function caretBox(start) {
      const cs = getComputedStyle(ta);
      const m = document.createElement('div');
      for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'boxSizing', 'tabSize', 'textIndent']) m.style[p] = cs[p];
      Object.assign(m.style, { position: 'absolute', top: '0', left: '0', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', border: '0', width: ta.clientWidth + 'px' });
      m.textContent = ta.value.slice(0, start);
      const marker = document.createElement('span');
      marker.textContent = ta.value.slice(start, start + 1) || '.';
      m.appendChild(marker);
      body.appendChild(m);
      const box = { top: marker.offsetTop, left: marker.offsetLeft, lineH: parseFloat(cs.lineHeight) || 20 };
      m.remove();
      return box;
    }

    /** Setzt eine Liste unter die Textstelle start (mit end: unter die Zeile, in der end steht); reicht der Platz nicht, darüber. */
    function placePopupAt(popup, start, end) {
      const c = caretBox(start);
      const e = end != null && end > start ? caretBox(end) : c;
      const lineTop = ta.offsetTop + e.top - ta.scrollTop;
      const left = ta.offsetLeft + Math.min(c.left, e.left) - ta.scrollLeft;
      const ph = popup.offsetHeight;
      let top = lineTop + c.lineH + 2;
      if (top + ph > body.clientHeight - 4 && lineTop - ph - 2 >= 0) top = lineTop - ph - 2;
      popup.style.left = Math.max(0, Math.min(left, body.clientWidth - popup.offsetWidth - 4)) + 'px';
      popup.style.top = Math.max(0, Math.min(top, body.clientHeight - ph - 4)) + 'px';
    }

    /** Scrollt das Textfeld so, dass die Stelle pos zu sehen ist. */
    function scrollTextTo(pos) {
      const c = caretBox(pos);
      if (c.top < ta.scrollTop || c.top + c.lineH > ta.scrollTop + ta.clientHeight) ta.scrollTop = Math.max(0, c.top - Math.round(ta.clientHeight / 3));
    }

    // ---------- Datumsauswahl (v3.0.0) ----------
    // «>» nach einem Leerzeichen (nicht am Zeilenanfang, nicht in Code) öffnet die Auswahl (datepicker.js); Ziffern, «.» und «-»
    // schreiben weiter, und der Kalender folgt, jedes andere Zeichen schliesst sie. Strg+Leertaste auf einem Termin, ein Klick auf
    // sein Abzeichen in der Vorschau oder der Knopf «Termin» öffnen sie ebenfalls. st.dp: { start (das «>»), end, edit }

    let datePick = null;
    function datePicker() {
      if (!datePick && global.NoNotesDatePicker) {
        datePick = global.NoNotesDatePicker.create(body, {
          onPick: value => insertPickedDate(value),
          onClose: () => closeDatePicker(),
          refocus: () => ta.focus(),
        });
      }
      return datePick;
    }
    function closeDatePicker() {
      const was = st.dp && st.dp.ph;
      st.dp = null;
      if (datePick) datePick.close();
      if (was) restorePhHint(); // die Beschreibung war für die Dauer der Auswahl verborgen
    }
    function placeDatePicker() {
      if (st.dp && datePick && datePick.isOpen()) placePopupAt(datePick.el, st.dp.start);
    }

    /** Öffnet die Auswahl für dp; vorgewählt: der Termin selbst (Ändern), sonst die Frist der Zeile, sonst heute. */
    function openDatePicker(dp) {
      const p = datePicker();
      if (!p || st.readOnly) return;
      closeMentionPopup();
      st.dp = dp;
      const l = lineAround(ta.value, dp.start);
      const dates = lineDates(l.text);
      let day = null;
      let time = '';
      const own = dp.edit ? dates.find(d => l.start + d.start === dp.start) : null;
      if (own && own.iso) { day = own.iso; time = Dates.timePart(own.iso) || ''; }
      else { const all = dates.map(d => d.iso).filter(Boolean).sort(); day = all.length ? all[all.length - 1] : null; }
      p.open(day, time);
      placeDatePicker();
    }

    /** Setzt das gewählte Datum ein (immer «TT.MM.JJJJ», mit Uhrzeit «TT.MM.JJJJ HH:MM») und ordnet die Termine der Zeile. */
    function insertPickedDate(value) {
      const dp = st.dp;
      st.dp = null;
      if (!dp) return;
      const text = Dates.toText(value);
      if (!text) return;
      if (dp.ph) { // Platzhalter: das Datum wird sein Wert, das Ausfüllen geht weiter (Tab springt zum nächsten)
        const f = st.ph && st.ph.field;
        if (!f || f.outer) return;
        const cur = ta.value;
        const caret = f.start + text.length;
        applyEdit({ text: cur.slice(0, f.start) + text + cur.slice(cur.length - f.tail), selStart: caret, selEnd: caret });
        restorePhHint();
        return;
      }
      let v = ta.value.slice(0, dp.start) + '>' + text + ta.value.slice(dp.end);
      let caret = dp.start + 1 + text.length;
      const l = lineAround(v, dp.start);
      const sorted = sortLineDates(l.text);
      if (sorted != null) {
        v = v.slice(0, l.start) + sorted + v.slice(l.end);
        const dates = Dates.tail(sorted).dates;
        caret = l.start + (dates.length ? dates[dates.length - 1].end : sorted.length);
      }
      applyEdit({ text: v, selStart: caret, selEnd: caret });
    }

    function onDateInput(e) {
      if (!global.NoNotesDatePicker || st.readOnly || o.dates === false) return;
      const v = ta.value;
      const caret = ta.selectionStart || 0;
      if (st.dp && st.dp.ph) { // Platzhalter: Tippen ersetzt den Wert, der Kalender folgt Ziffern, «.» und «-»
        const f = st.ph && st.ph.field;
        const typed = f && !f.outer ? v.slice(f.start, v.length - f.tail) : null;
        if (typed == null || !/^[\d.\-]*$/.test(typed)) { closeDatePicker(); return; }
        datePicker().follow(typed);
        placeDatePicker();
        return;
      }
      if (st.dp) {
        const typed = v.slice(st.dp.start + 1, caret);
        if (v[st.dp.start] !== '>' || caret <= st.dp.start || !/^[\d.\-]*$/.test(typed)) { closeDatePicker(); return; }
        st.dp.end = Math.max(caret, st.dp.start + 1);
        datePicker().follow(typed);
        placeDatePicker();
        return;
      }
      if (!e || e.inputType !== 'insertText' || e.data !== '>' || caret !== (ta.selectionEnd || 0)) return;
      const at = caret - 1;
      if (v[at] !== '>') return;
      const l = lineAround(v, at);
      const before = v.slice(l.start, at);
      if (!/\S/.test(before) || !/\s$/.test(before)) return; // nach einem Leerzeichen, nicht am Zeilenanfang
      if (Tables && Tables.inCode && Tables.inCode(v.split('\n'), v.slice(0, at).split('\n').length - 1)) return;
      if (/`[^`]*$/.test(before) && (before.match(/`/g) || []).length % 2) return; // in `Code`
      openDatePicker({ start: at, end: caret });
    }

    /** Strg+Leertaste: auf einem Termin diesen mit der Auswahl ändern. */
    function openDateAtCaret() {
      const v = ta.value;
      const c = ta.selectionStart || 0;
      const l = lineAround(v, c);
      const tok = lineDates(l.text).find(d => c >= l.start + d.start && c <= l.start + d.end);
      if (!tok) return false;
      openDatePicker({ start: l.start + tok.start, end: l.start + tok.end, edit: true });
      return true;
    }

    /** Klick auf das Abzeichen eines Termins in der Vorschau: zum Termin im Text und die Auswahl öffnen. */
    function openDateFromBadge(badge) {
      const holder = badge.closest('[data-line]');
      if (!holder || st.readOnly) return;
      const line = Number(holder.dataset.line);
      const lines = ta.value.split('\n');
      if (!Number.isInteger(line) || lines[line] == null) return;
      const ls = lines.slice(0, line).reduce((n, x) => n + x.length + 1, 0);
      const tok = lineDates(lines[line]).find(d => d.iso === badge.dataset.date);
      if (!tok) return;
      if (st.mode === 'preview') setMode('split', false);
      ta.focus();
      ta.setSelectionRange(ls + tok.end, ls + tok.end);
      scrollTextTo(ls + tok.start);
      openDatePicker({ start: ls + tok.start, end: ls + tok.end, edit: true });
    }

    /** Knopf «Termin»: « >» ans Zeilenende (in einer Tabelle ans Ende des Felds) und die Auswahl öffnen. */
    function insertDateAtLineEnd() {
      const v = ta.value;
      const s0 = ta.selectionStart || 0;
      const l = lineAround(v, s0);
      let end = l.end;
      if (/^\s*\|/.test(l.text)) {
        const rest = l.text.slice(s0 - l.start);
        const m = /(?:^|[^\\])(?:\||<br\s*\/?>)/i.exec(rest);
        if (m) end = s0 + m.index + (m[0][0] === '|' || m[0][0] === '<' ? 0 : 1);
      }
      const head = v.slice(l.start, end).replace(/\s+$/, '');
      if (!/\S/.test(head) || /^\s*\|$/.test(head)) {
        hint(t('Termine stehen am Ende einer Zeile mit Text, etwa einer Aufgabe: «- [ ] Offerte einholen >30.10.2026».'));
        ta.focus();
        return;
      }
      const at = l.start + head.length + 1;
      applyEdit({ text: v.slice(0, l.start) + head + ' >' + v.slice(end).replace(/^[ \t]+(?=\||<br)/i, ' '), selStart: at + 1, selEnd: at + 1 });
      openDatePicker({ start: at, end: at + 1 });
    }

    /** Alte Termine «@Datum» (bis v2.x) in der Zeile, die der Cursor verlassen hat, als «>Datum» schreiben (rückgängig machbar). */
    function modernizeDates() {
      const v = ta.value;
      if (!o.modernizeDates || st.modernizing || !v.includes('@') || st.readOnly || !Dates.rewriteLegacy) return false;
      const s0 = ta.selectionStart || 0, e0 = ta.selectionEnd || 0;
      const next = Dates.rewriteLegacy(v, v.slice(0, s0).split('\n').length - 1);
      if (next === v) return false;
      const focused = document.activeElement === ta;
      st.modernizing = true;
      try {
        for (let i = 0; i < v.length; i++) {
          if (v[i] === next[i]) continue;
          ta.setSelectionRange(i, i + 1);
          if (!(focused && document.execCommand && document.execCommand('insertText', false, next[i]))) { ta.value = next; break; }
        }
        ta.setSelectionRange(s0, e0);
      } finally {
        st.modernizing = false;
      }
      return true;
    }

    // ---------- Vervollständigung @kürzel ----------

    async function updateMentionPopup() {
      const Mentions = global.NoNotesMentions;
      if (!Mentions || o.people === false || st.readOnly || document.activeElement !== ta) { closeMentionPopup(); return; }
      const caret = ta.selectionStart || 0;
      if (caret !== (ta.selectionEnd || 0)) { closeMentionPopup(); return; }
      const m = MENTION_PREFIX_RE.exec(ta.value.slice(Math.max(0, caret - 120), caret));
      if (!m) { closeMentionPopup(); return; }
      const prefix = m[1];
      const token = ++st.mentionSeq;
      // das Kürzel, das gerade getippt wird, schlägt sich nicht selbst vor (es steht nach dem Speichern vielleicht schon im Index)
      // (people.keepTyped: der Gastgeber nimmt das getippte Wort selbst aus seinen Vorschlägen; ein gleiches Kürzel von anderswo bleibt)
      const keepTyped = !!(o.people && typeof o.people === 'object' && o.people.keepTyped);
      const items = keepTyped ? await Mentions.suggest(prefix, 8)
        : (await Mentions.suggest(prefix, 9)).filter(it => !(it.handle.toLowerCase() === prefix.toLowerCase() && !it.name)).slice(0, 8);
      if (token !== st.mentionSeq || document.activeElement !== ta) return;
      if (!items.length) { closeMentionPopup(); return; }
      st.mention = { start: caret - prefix.length, items, index: 0 };
      mentionPopup.replaceChildren(...items.map((it, i) => h('button', { type: 'button', role: 'option', dataset: { index: String(i) }, 'aria-selected': String(i === 0), tabindex: -1 },
        h('span', { className: 'mention-handle' }, '@' + it.handle), it.name ? h('span', { className: 'mention-name' }, it.name) : null)));
      mentionPopup.hidden = false;
      placePopupAt(mentionPopup, st.mention.start);
    }

    function closeMentionPopup() {
      st.mention = null;
      st.mentionSeq++;
      mentionPopup.hidden = true;
      mentionPopup.replaceChildren();
    }

    function handleMentionKey(e) {
      const m = st.mention;
      if (!m) return false;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        m.index = (m.index + (e.key === 'ArrowDown' ? 1 : m.items.length - 1)) % m.items.length;
        for (const b of mentionPopup.children) b.setAttribute('aria-selected', String(Number(b.dataset.index) === m.index));
        e.preventDefault();
        return true;
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acceptMention(m.index); return true; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMentionPopup(); return true; }
      return false;
    }

    function acceptMention(index) {
      const m = st.mention;
      if (!m || !m.items[index]) return;
      const text = ta.value;
      const after = text.slice(ta.selectionStart || 0);
      const ins = m.items[index].handle + (/^[\s)]/.test(after) ? '' : ' ');
      closeMentionPopup();
      applyEdit({ text: text.slice(0, m.start) + ins + after, selStart: m.start + ins.length, selEnd: m.start + ins.length });
    }

    // ---------- Vorschläge für Verweise [[…]] (v2.9.0) ----------
    // «[[» tippen oder der Knopf öffnet die Liste der Ziele des Gastgebers (refs.list); Tippen schränkt sie ein. Enter oder Tab übernehmen,
    // Umschalt+Enter als Querverweis (refs.cross). Gibt es einen Titel mehrfach (dup), steht das Übergeordnete dabei; Strg zeigt die Pfade.

    /** Steht der Cursor in einem begonnenen Verweis «[[…» (auch zwischen «[[» und «]]»)? { start, end, close, query, star } oder null. */
    function wikiContext() {
      const caret = ta.selectionStart || 0;
      if (caret !== (ta.selectionEnd || 0)) return null;
      const text = ta.value;
      const before = /\[\[([^[\]\n]*)$/.exec(text.slice(Math.max(0, caret - 200), caret));
      if (!before) return null;
      const after = /^([^[\]\n]*)\]\]/.exec(text.slice(caret, caret + 200));
      const start = caret - before[1].length;
      const end = caret + (after ? after[1].length : 0);
      return { start, end, close: !!after, query: before[1].replace(/\*\s*$/, '').trim(), star: /\*\s*$/.test(text.slice(start, end)) };
    }

    /** Ziele für die Liste, einmal je Öffnen. */
    function wikiItems() {
      if (!st.wikiData) {
        st.wikiData = (async () => {
          const rows = (o.refs && o.refs.list ? await o.refs.list(api) : []) || [];
          return rows.filter(r => r && String(r.title || '').trim()).map((r, i) => Object.assign({}, r, {
            title: String(r.title).trim(), insert: r.insert != null ? String(r.insert) : String(r.title).trim(), fold: fold(String(r.title).trim()),
            archived: !!r.archived, updated: r.updated || '', path: Array.isArray(r.path) ? r.path : [], order: i,
          }));
        })();
      }
      return st.wikiData;
    }

    async function updateWikiPopup() {
      if (!o.refs || !o.refs.list || st.readOnly || document.activeElement !== ta) { closeWikiPopup(); return; }
      const c = wikiContext();
      if (!c) { closeWikiPopup(); return; }
      const token = ++st.wikiSeq;
      let items;
      try { items = await wikiItems(); } catch (e) { closeWikiPopup(); return; }
      if (token !== st.wikiSeq || document.activeElement !== ta) return;
      closeMentionPopup();
      const before = st.wiki;
      const found = refMatches(items, c.query);
      // Bei gleichem Suchtext bleibt die Wahl (etwa nach einem Klick in den Text), sonst steht der erste Vorschlag oben
      const index = before && before.query === c.query && before.items.length === found.length ? before.index : 0;
      st.wiki = Object.assign(c, { items: found, index, shown: 0 });
      wikiCount.textContent = found.length ? tn('{n} passende Notiz', '{n} passende Notizen', found.length) : t('Keine passende Notiz');
      wikiList.replaceChildren();
      showMoreWiki(Math.max(WIKI_PAGE, index + 1));
      wikiPopup.hidden = false;
      placePopupAt(wikiPopup, Math.max(0, c.start - 2));
      markWikiSelected();
    }

    /** Hängt Einträge bis upto an (die Liste wächst beim Blättern, damit auch tausend Ziele schnell bleiben). */
    function showMoreWiki(upto) {
      const w = st.wiki;
      const end = Math.min(w.items.length, upto);
      for (let i = w.shown; i < end; i++) {
        const n = w.items[i];
        const parent = n.parent != null ? String(n.parent) : n.path.length ? n.path[n.path.length - 1] : '';
        let path = n.path.join(' › ') || parent;
        if (path.length > 48) { // vorne kürzen: der Teil nahe am Ziel unterscheidet
          const parts = [];
          for (let k = n.path.length - 1, len = 0; k >= 0 && (len + n.path[k].length < 44 || !parts.length); k--) { parts.unshift(n.path[k]); len += n.path[k].length + 3; }
          path = '… › ' + parts.join(' › ');
        }
        wikiList.appendChild(h('button', { type: 'button', role: 'option', tabindex: -1, className: n.archived ? 'archived' : null,
          dataset: { index: String(i), id: n.id != null ? String(n.id) : null }, 'aria-selected': 'false', title: [...n.path, n.title].join(' › ') },
        h('span', { className: 'wiki-title' }, n.title),
        n.dup && parent ? h('span', { className: 'wiki-parent' }, parent) : null,
        path ? h('span', { className: 'wiki-path' }, path) : null,
        n.archived ? h('span', { className: 'wiki-tag' }, t('archiviert')) : null));
      }
      w.shown = Math.max(w.shown, end);
    }

    function markWikiSelected() {
      const w = st.wiki;
      if (!w) return;
      const prev = wikiList.querySelector('[aria-selected="true"]');
      if (prev) prev.setAttribute('aria-selected', 'false');
      const cur = wikiList.children[w.index];
      if (cur) { cur.setAttribute('aria-selected', 'true'); cur.scrollIntoView({ block: 'nearest' }); }
    }

    function closeWikiPopup() {
      st.wiki = null;
      st.wikiData = null;
      st.wikiSeq++;
      wikiPopup.hidden = true;
      wikiPopup.classList.remove('with-path');
      wikiList.replaceChildren();
    }

    function handleWikiKey(e) {
      const w = st.wiki;
      if (!w) return false;
      if (e.key === 'Control') { wikiPopup.classList.add('with-path'); return false; }
      const n = w.items.length;
      const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
      if (n && step && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        w.index = Math.max(0, Math.min(n - 1, w.index + step));
        if (w.index >= w.shown) showMoreWiki(w.index + WIKI_PAGE);
        markWikiSelected();
        return true;
      }
      if (n && (e.key === 'Enter' || e.key === 'Tab') && !e.altKey) { e.preventDefault(); acceptWiki(w.index, e.key === 'Enter' && e.shiftKey); return true; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeWikiPopup(); return true; }
      return false;
    }

    /** Übernimmt den Vorschlag: der Inhalt zwischen «[[» und «]]» wird insert des Ziels; cross (oder ein schon getippter Stern) macht
     *  einen Querverweis, wenn der Gastgeber sie kennt. Der Cursor steht danach hinter «]]». */
    function acceptWiki(index, cross) {
      const w = st.wiki;
      const n = w && w.items[index];
      const c = wikiContext();
      if (!n || !c) { closeWikiPopup(); return; }
      const star = o.refs && o.refs.cross && (cross || c.star) ? '*' : '';
      const ins = `${n.insert}${star}]]`;
      const text = ta.value;
      const caret = c.start + ins.length;
      closeWikiPopup();
      applyEdit({ text: text.slice(0, c.start) + ins + text.slice(c.end + (c.close ? 2 : 0)), selStart: caret, selEnd: caret });
    }

    // ---------- Tabellen (v2.10.0): Raster zum Einfügen ----------

    let picker = null;
    const outsidePicker = e => {
      if (picker && !picker.box.hidden && !picker.box.contains(e.target) && !(picker.anchor && picker.anchor.contains(e.target))) closeTablePicker(false);
    };

    function tablePicker() {
      if (picker) return picker;
      const cells = [];
      const grid = h('div', { className: 'tp-grid', tabindex: 0, role: 'grid', 'aria-label': t('Grösse der Tabelle: Pfeiltasten, Enter fügt ein') });
      for (let r = 0; r < PICK_ROWS; r++) {
        for (let c = 0; c < PICK_COLS; c++) {
          const d = h('div', { className: 'tp-cell', dataset: { c: String(c + 1), r: String(r + 1) } });
          cells.push(d);
          grid.appendChild(d);
        }
      }
      const size = h('div', { className: 'tp-size' });
      const opts = h('div', { className: 'tp-opts' });
      const check = (text, on, cls) => {
        const i = h('input', { type: 'checkbox', className: cls, checked: on });
        opts.appendChild(h('label', {}, i, text));
        return i;
      };
      const head = check(t('Titelzeile'), true, 'tp-head');
      const headCol = check(t('Titelspalte'), false, 'tp-headcol');
      let gridOn = true;
      try { gridOn = global.localStorage.getItem(key('tableGrid')) !== '0'; } catch (e) { /* ohne Speicher: Vorgabe */ }
      const gridBox = check(t('Mit Rahmen (mehrzeilige Felder)'), gridOn, 'tp-grid-kind');
      gridBox.parentElement.title = t('Tabelle mit Rahmen aus «+---+»: Felder dürfen mehrere Zeilen haben und sich über mehrere Spalten ziehen. Ohne: einfache Tabelle wie bei GitHub');
      gridBox.addEventListener('change', () => { try { global.localStorage.setItem(key('tableGrid'), gridBox.checked ? '1' : '0'); } catch (e) { /* nicht gemerkt */ } });
      const box = h('div', { className: 'table-picker', id: ids.tablePicker || null, hidden: true, role: 'dialog', 'aria-label': t('Tabelle einfügen') }, grid, size, opts);
      root.appendChild(box);
      const p = { box, grid, cols: 0, rows: 0, drag: false, sel: null, anchor: null };
      const paint = () => {
        for (const d of cells) {
          const c = Number(d.dataset.c);
          const r = Number(d.dataset.r);
          const on = c <= p.cols && r <= p.rows;
          d.classList.toggle('on', on);
          d.classList.toggle('head', on && r === 1 && head.checked);
        }
        size.textContent = p.cols ? t('{spalten} × {zeilen}', { spalten: p.cols, zeilen: p.rows }) : t('Grösse wählen');
      };
      p.set = (c, r) => { p.cols = Math.max(1, Math.min(PICK_COLS, c)); p.rows = Math.max(1, Math.min(PICK_ROWS, r)); paint(); };
      p.paint = paint;
      const cellAt = (x, y) => { const d = document.elementFromPoint(x, y); return d && d.classList && d.classList.contains('tp-cell') && grid.contains(d) ? d : null; };
      const insertNow = () => {
        if (!p.cols) return;
        const r = Tables.insert(ta.value, p.sel.s, p.sel.e, p.cols, p.rows,
          { header: head.checked, headerColumn: headCol.checked, label: n => t('Spalte {n}', { n }), grid: gridBox.checked });
        closeTablePicker(false);
        applyEdit(r);
      };
      grid.addEventListener('pointermove', e => { const d = cellAt(e.clientX, e.clientY); if (d) p.set(Number(d.dataset.c), Number(d.dataset.r)); });
      grid.addEventListener('pointerdown', e => {
        const d = cellAt(e.clientX, e.clientY);
        if (!d) return;
        e.preventDefault();
        p.drag = true;
        p.set(Number(d.dataset.c), Number(d.dataset.r));
        try { grid.setPointerCapture(e.pointerId); } catch (err) { /* nicht nötig */ }
      });
      grid.addEventListener('pointerup', e => {
        if (!p.drag) return;
        p.drag = false;
        const d = cellAt(e.clientX, e.clientY);
        if (d) p.set(Number(d.dataset.c), Number(d.dataset.r));
        insertNow();
      });
      grid.addEventListener('keydown', e => {
        const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
        if (step) { e.preventDefault(); p.set((p.cols || 1) + step[0], (p.rows || 1) + step[1]); }
        else if (e.key === 'Enter') { e.preventDefault(); insertNow(); }
      });
      box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeTablePicker(true); } });
      head.addEventListener('change', paint);
      picker = p;
      return p;
    }

    function openTablePicker(anchor) {
      if (!Tables || st.readOnly) return;
      const p = tablePicker();
      if (!p.box.hidden) { closeTablePicker(true); return; }
      p.sel = { s: ta.selectionStart || 0, e: ta.selectionEnd || 0 };
      p.anchor = anchor || null;
      p.cols = 0;
      p.rows = 0;
      p.drag = false;
      p.paint();
      p.box.hidden = false;
      const a = (anchor || ta).getBoundingClientRect();
      const w = p.box.offsetWidth;
      const bh = p.box.offsetHeight;
      p.box.style.left = `${Math.max(8, Math.min(a.left, global.innerWidth - w - 8))}px`;
      p.box.style.top = `${a.bottom + 6 + bh <= global.innerHeight - 8 ? a.bottom + 6 : Math.max(8, a.top - bh - 6)}px`;
      if (anchor) anchor.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', outsidePicker, true);
      p.grid.focus();
    }

    function closeTablePicker(backToText) {
      document.removeEventListener('pointerdown', outsidePicker, true);
      if (!picker || picker.box.hidden) return;
      picker.box.hidden = true;
      if (picker.anchor) picker.anchor.setAttribute('aria-expanded', 'false');
      if (backToText) ta.focus();
    }

    // ---------- Hervorheben (v1.4.0): Auswahl der Farbe ----------
    // Knopf «Hervorheben» öffnet 16 Farbfelder (Gelb zuerst, die Vorgabe) und «Hervorhebung entfernen»; gebaut und geschlossen wie das Raster
    // der Tabellen. Geschrieben wird der deutsche Name, bei einer anderen Sprache der Texte der englische (==Text=={red}).

    let hlPicker = null;
    const outsideHl = e => {
      if (hlPicker && !hlPicker.box.hidden && !hlPicker.box.contains(e.target) && !(hlPicker.anchor && hlPicker.anchor.contains(e.target))) closeHighlightPicker(false);
    };

    function highlightPicker() {
      if (hlPicker) return hlPicker;
      const swatches = h('div', { className: 'hl-swatches', role: 'group', 'aria-label': t('Farbe der Hervorhebung') });
      const remove = h('button', { type: 'button', className: 'hl-remove' }, t('Hervorhebung entfernen'));
      const box = h('div', { className: 'hl-picker', id: ids.highlightPicker || null, hidden: true, role: 'dialog', 'aria-label': t('Hervorheben') }, swatches, remove);
      root.appendChild(box);
      const p = { box, swatches, remove, sel: null, anchor: null };
      const apply = id => {
        const sel = p.sel;
        const entry = M.HIGHLIGHTS.find(x => x.id === id);
        const name = !entry || id === M.HIGHLIGHT_DEFAULT ? '' : (L.language().split('-')[0] === 'de' ? id : entry.en);
        closeHighlightPicker(false);
        applyEdit(E.highlight(ta.value, sel.s, sel.e, name, t('hervorgehoben')));
      };
      swatches.addEventListener('click', e => { const b = e.target.closest('button[data-color]'); if (b) apply(b.dataset.color); });
      remove.addEventListener('click', () => {
        const sel = p.sel;
        const r = E.removeHighlight(ta.value, sel.s, sel.e);
        closeHighlightPicker(false);
        if (r) applyEdit(r); else ta.focus();
      });
      box.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeHighlightPicker(true); return; }
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8 }[e.key];
        const all = [...swatches.querySelectorAll('button')];
        const at = all.indexOf(document.activeElement);
        if (step && at >= 0) { e.preventDefault(); const next = at + step; if (next >= 0 && next < all.length) all[next].focus(); else if (step === 8) remove.focus(); }
        else if (step === -8 && document.activeElement === remove) { e.preventDefault(); all[all.length - 1].focus(); }
      });
      hlPicker = p;
      return p;
    }

    function openHighlightPicker(anchor) {
      if (st.readOnly) return;
      const p = highlightPicker();
      if (!p.box.hidden) { closeHighlightPicker(true); return; }
      p.sel = { s: ta.selectionStart || 0, e: ta.selectionEnd || 0 };
      p.anchor = anchor || null;
      const cur = E.highlightAt(ta.value, p.sel.s, p.sel.e);
      p.swatches.textContent = '';
      for (const c of M.HIGHLIGHTS) {
        const on = cur && (cur.color || M.HIGHLIGHT_DEFAULT) === c.id;
        p.swatches.appendChild(h('button', { type: 'button', className: `hl-sw md-hl-${c.id}${c.default ? ' md-hl-default' : ''}${on ? ' current' : ''}`, dataset: { color: c.id },
          title: c.default ? t('{farbe} (Vorgabe)', { farbe: c.name }) : c.name, 'aria-label': c.default ? t('{farbe} (Vorgabe)', { farbe: c.name }) : c.name, 'aria-pressed': on ? 'true' : 'false' }));
      }
      p.remove.disabled = !cur;
      p.box.hidden = false;
      const a = (anchor || ta).getBoundingClientRect();
      const w = p.box.offsetWidth;
      const bh = p.box.offsetHeight;
      p.box.style.left = `${Math.max(8, Math.min(a.left, global.innerWidth - w - 8))}px`;
      p.box.style.top = `${a.bottom + 6 + bh <= global.innerHeight - 8 ? a.bottom + 6 : Math.max(8, a.top - bh - 6)}px`;
      if (anchor) anchor.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', outsideHl, true);
      (p.swatches.querySelector('.current') || p.swatches.firstChild).focus();
    }

    function closeHighlightPicker(backToText) {
      document.removeEventListener('pointerdown', outsideHl, true);
      if (!hlPicker || hlPicker.box.hidden) return;
      hlPicker.box.hidden = true;
      if (hlPicker.anchor) hlPicker.anchor.setAttribute('aria-expanded', 'false');
      if (backToText) ta.focus();
    }

    // ---------- Aufgaben in der Vorschau ----------

    /** Kästchen in der Vorschau: genau diese Zeile (oder den Teil eines Tabellenfelds) umschalten. Abhaken geht erst, wenn alle
     *  Unteraufgaben erledigt sind; Öffnen einer Unteraufgabe öffnet erledigte Hauptaufgaben mit. */
    function onPreviewChange(e) {
      const input = e.target.closest('li.task[data-line] input[type="checkbox"], .md-cell-task[data-line] input[type="checkbox"]');
      if (!input || st.readOnly) return;
      const holder = input.closest('[data-line]');
      const line = Number(holder.dataset.line);
      const slot = holder.dataset.slot != null ? Number(holder.dataset.slot) : null;
      if (input.checked) {
        const open = Tasks.openSubtasks(ta.value, line, slot);
        if (open > 0) { input.checked = false; hint(Tasks.openMessage(open)); return; }
        replaceText(Tasks.setDone(ta.value, line, true, slot));
      } else {
        replaceText(Tasks.reopen(ta.value, line, slot));
      }
    }

    /** Doppelklick auf den Text einer Aufgabe in der Vorschau: Aufgabe samt Unteraufgaben abschliessen oder wieder öffnen. */
    function onPreviewDblClick(e) {
      if (st.readOnly || e.target.closest('a, input, button, textarea')) return;
      const li = e.target.closest('li'); // die nächste Zeile der Liste zählt (ein Punkt unter einer Aufgabe ist keine Aufgabe)
      if (!li || !li.matches('li.task[data-line]') || !preview.contains(li)) return;
      const r = Tasks.doubleClick(ta.value, Number(li.dataset.line));
      if (!r.action) return;
      global.getSelection().removeAllRanges();
      replaceText(r.body);
      hint(r.action === 'completed' ? t('Aufgabe mit allen Unteraufgaben erledigt') : t('Aufgabe wieder geöffnet'));
    }

    // ---------- Antworten und Entscheide aus der Vorschau (options.answers) ----------

    function addAnswerButtons() {
      if (st.readOnly) return;
      for (const card of preview.querySelectorAll('.md-q.open')) {
        const li = card.parentElement && card.parentElement.matches('li.q-li[data-line]') ? card.parentElement : null;
        const line = card.dataset.line != null ? card.dataset.line : li ? li.dataset.line : null;
        const qBody = card.querySelector(':scope > .md-q-body');
        if (line == null || !qBody) continue;
        const decision = card.classList.contains('md-decision');
        qBody.appendChild(h('div', { className: 'md-q-actions' },
          h('button', { type: 'button', className: 'small md-q-answer', 'data-write': true, dataset: { line } }, decision ? t('Entscheiden') : t('Beantworten'))));
      }
    }

    const questionAt = line => Q.parse(ta.value, { questionKinds: kindsOption() }).find(q => q.lineIndex === line && !q.cell) || null;

    /** Kleines Formular in der Karte: Ctrl+Enter oder «Speichern» schreibt die Antwort (den Entscheid) unter den Eintrag. */
    function openAnswerForm(button) {
      const card = button.closest('.md-q');
      const line = Number(button.dataset.line);
      const q = questionAt(line);
      const actions = card.querySelector('.md-q-actions');
      if (!q || !actions || st.readOnly) return;
      const decision = q.kind === 'decision';
      const area = h('textarea', { className: 'md-answer-text', rows: 2, placeholder: decision ? t('Entscheid…') : t('Antwort…'), 'aria-label': decision ? t('Entscheid') : t('Antwort') });
      const save = h('button', { type: 'button', className: 'primary small md-answer-save' }, t('Speichern'));
      const cancel = h('button', { type: 'button', className: 'ghost small md-answer-cancel' }, t('Abbrechen'));
      actions.replaceWith(h('div', { className: 'q-form md-answer-form' }, area, h('div', { className: 'row' }, save, cancel)));
      const finish = ok => {
        const now = questionAt(line);
        if (!ok || !now || !area.value.trim()) { renderPreview(); return; }
        const opts = decision && !now.decided ? { decided: Dates.toText(Dates.todayIso()) } : {};
        replaceText(Q.writeAnswer(ta.value, now, area.value, opts));
        hint(decision ? t('Entscheid gespeichert') : t('Antwort gespeichert'));
      };
      save.addEventListener('click', () => finish(true));
      cancel.addEventListener('click', () => finish(false));
      area.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      area.focus();
    }

    // ---------- Tabellen: Tippen, Kontextmenü ----------

    const tableLabel = n => t('Spalte {n}', { n });

    /** Ersetzt nur den Teil, der sich unterscheidet, über execCommand, damit Rückgängig weiter geht (Ausrichten beim Tippen in
     *  Tabellen mit Rahmen); danach die Auswahl. */
    function replaceKeepingUndo(next, selStart, selEnd) {
      const cur = ta.value;
      let p = 0;
      while (p < cur.length && p < next.length && cur[p] === next[p]) p++;
      let q = 0;
      while (q < cur.length - p && q < next.length - p && cur[cur.length - 1 - q] === next[next.length - 1 - q]) q++;
      const ins = next.slice(p, next.length - q);
      if (p < cur.length - q || ins) {
        ta.setSelectionRange(p, cur.length - q);
        st.gridApplying = true;
        let ok = false;
        try { ok = !!(document.execCommand && document.execCommand(ins ? 'insertText' : 'delete', false, ins)); } catch (e) { ok = false; }
        finally { st.gridApplying = false; }
        if (!ok || ta.value !== next) ta.value = next;
      }
      ta.setSelectionRange(selStart, selEnd);
    }

    /** Tabellen mit Rahmen brauchen gleich breite Zeichen: solange der Text eine enthält, schreibt der Editor in Festbreitenschrift. */
    function updateEditorFont() {
      body.classList.toggle('grid-font', !!(Tables && Tables.hasGrid && Tables.hasGrid(ta.value)));
    }

    /** Was ein Feld der Vorschau meint: { line, row (-1 Titelzeile), col, cols, rows, header, headerColumn, meta, grid, span } oder null. */
    function tableTarget(cellEl) {
      const table = cellEl.closest('table.md-table[data-src]');
      if (!table || !Tables) return null;
      const line = Number(table.dataset.src);
      const found = Tables.tableAtLine(ta.value, line);
      if (!found) return null;
      const tb = found.t;
      const tr = cellEl.parentElement;
      const row = tr.closest('thead') ? -1 : Number(tr.dataset.row);
      const col = Number(cellEl.dataset.col);
      const spans = tb.kind === 'grid' ? (row < 0 ? tb.spans.h : tb.spans.rows[row]) : null;
      return { line, row, col, cols: tb.cols, rows: tb.rows.length, header: !!tb.header, headerColumn: tb.meta.kopfspalte === true,
        meta: tb.meta, grid: tb.kind === 'grid', span: spans && spans[col] > 0 ? spans[col] : 1 };
    }

    /** Rechtsklick auf eine Tabelle der Vorschau: Titelzeile und -spalte, Hervorheben, Zeilen, Spalten, Verbinden, Teilen, Umwandeln;
     *  dazu die Einträge der Erweiterungen (extend.tableMenu). */
    function tableMenu(e, cellEl) {
      const tg = tableTarget(cellEl);
      if (!tg) return false;
      e.preventDefault();
      const caret = () => ta.selectionStart || 0;
      const run = fn => () => {
        const r = fn(ta.value);
        if (r && r.text !== ta.value) replaceText(r.text, r);
      };
      const items = [
        { write: true, label: t('Titelzeile'), checked: tg.header, title: t('Erste Zeile als Titel, bleibt beim Scrollen oben und steht im Druck auf jeder Seite'), action: run(text => Tables.toggleHeader(text, tg.line, tableLabel, caret())) },
        { write: true, label: t('Titelspalte'), checked: tg.headerColumn, title: t('Erste Spalte als Titel'), action: run(text => Tables.setMeta(text, tg.line, m => { m.kopfspalte = !tg.headerColumn; }, caret())) },
        { write: true, label: t('Titel hervorheben'), checked: tg.meta.hervorheben === true, title: t('Titelzeile und Titelspalte im Ton der Hauptfarbe'), action: run(text => Tables.setMeta(text, tg.line, m => { m.hervorheben = tg.meta.hervorheben !== true; }, caret())) },
        'sep',
      ];
      if (tg.row >= 0) items.push({ write: true, label: t('Zeile darüber einfügen'), action: run(text => Tables.insertRow(text, tg.line, tg.row, 'above')) });
      items.push({ write: true, label: t('Zeile darunter einfügen'), action: run(text => Tables.insertRow(text, tg.line, tg.row, 'below')) });
      if (tg.row >= 0) items.push({ write: true, label: t('Zeile löschen'), action: run(text => Tables.deleteRow(text, tg.line, tg.row, caret())) });
      items.push('sep',
        { write: true, label: t('Spalte links einfügen'), action: run(text => Tables.insertColumn(text, tg.line, tg.col, 'left', tg.header ? tableLabel : null)) },
        { write: true, label: t('Spalte rechts einfügen'), action: run(text => Tables.insertColumn(text, tg.line, tg.col, 'right', tg.header ? tableLabel : null)) });
      if (tg.cols > 1) items.push({ write: true, label: t('Spalte löschen'), action: run(text => Tables.deleteColumn(text, tg.line, tg.col, caret())) });
      items.push('sep');
      if (tg.col + tg.span < tg.cols) items.push({ write: true, label: t('Mit dem Feld rechts verbinden'), title: tg.grid ? t('Das Feld zieht sich über beide Spalten, der Text kommt untereinander') : t('Das Feld zieht sich über beide Spalten; die Tabelle bekommt dafür einen Rahmen'), action: run(text => Tables.mergeRight(text, tg.line, tg.row, tg.col)) });
      if (tg.span > 1) items.push({ write: true, label: t('Feld teilen'), title: t('Der Text bleibt im ersten Feld'), action: run(text => Tables.splitCell(text, tg.line, tg.row, tg.col)) });
      items.push(tg.grid
        ? { write: true, label: t('In einfache Tabelle umwandeln'), title: t('Ohne Rahmen, wie bei GitHub: verbundene Felder werden geteilt, Zeilen im Feld mit <br> verbunden'), action: run(text => Tables.convert(text, tg.line, 'pipe', caret())) }
        : { write: true, label: t('In Tabelle mit Rahmen umwandeln'), title: t('Mit mehrzeiligen Feldern: aus <br> wird eine neue Zeile im Feld'), action: run(text => Tables.convert(text, tg.line, 'grid', caret())) });
      const extra = ext.tableMenu ? ext.tableMenu(Object.assign({ editor: api, entity: o.entity }, tg)) || [] : [];
      if (extra.length) items.push('sep', ...extra);
      o.showMenu(items, e.clientX, e.clientY);
      return true;
    }

    /** Format einer Tabelle ändern (NoNotes ctx.tables.update): fn(meta) ändert das Objekt oder liefert ein neues; true bei Änderung. */
    function updateTableMeta(line, fn) {
      if (st.readOnly || !Tables) return false;
      const r = Tables.setMeta(ta.value, Number(line), fn, ta.selectionStart || 0);
      if (!r || r.text === ta.value) return false;
      replaceText(r.text, r);
      return true;
    }

    // ---------- Bilder (att:ID) ----------

    /** Objekt-URL für ein Bild des Gastgebers, gemerkt, damit sie nicht mehrfach angelegt wird (beim Zerstören freigegeben). */
    async function attachmentUrl(id) {
      if (st.attUrls.has(id)) return st.attUrls.get(id);
      if (!o.attachments || !o.attachments.get) return null;
      let row = null;
      try { row = await o.attachments.get(id); } catch (e) { row = null; }
      if (!row || st.destroyed) return null;
      if (st.attUrls.has(id)) return st.attUrls.get(id);
      const url = URL.createObjectURL(new Blob([row.bytes || row.data], { type: row.mime }));
      st.attUrls.set(id, url);
      return url;
    }

    /** Holt vorab die Bilder, auf die ein Text verweist, damit das Rendern danach ohne Warten auskommt. */
    async function prefetchAttachments(text) {
      if (!o.attachments) return;
      const found = [...new Set([...String(text || '').matchAll(/\(att:(\d+)\)/g)].map(m => Number(m[1])))];
      await Promise.all(found.map(id => attachmentUrl(id)));
    }

    function forgetAttachmentUrl(id) {
      if (id == null) { for (const x of [...st.attUrls.keys()]) forgetAttachmentUrl(x); return; } // ohne Kennung: alle (andere Datenbank)
      const url = st.attUrls.get(id);
      if (url) { URL.revokeObjectURL(url); st.attUrls.delete(id); }
    }

    /** Die Leiste über dem Text: jedes Bild mit «Einfügen» und «Löschen» (verborgen ohne Bilder). */
    async function renderAttachments() {
      if (!o.attachments || !o.attachments.list || st.destroyed) return;
      let rows = [];
      try { rows = (await o.attachments.list()) || []; } catch (e) { rows = []; }
      const urls = await Promise.all(rows.map(a => attachmentUrl(a.id)));
      if (st.destroyed) return;
      if (st.mode !== 'edit' && urls.some(Boolean) && preview.querySelector('.md-missing')) renderPreview();
      strip.dataset.count = String(rows.length);
      strip.hidden = rows.length === 0 || (hideTools && st.readOnly);
      strip.replaceChildren(...rows.map((a, i) => h('figure', { className: 'attachment', dataset: { id: String(a.id) } },
        h('img', { src: urls[i] || '', alt: a.name, title: t('In den Text einfügen'), on: { click: () => insertAttachmentRef(a) } }),
        h('div', { className: 'name', title: `${a.name} · ${Math.round((a.size || 0) / 1024)} KB` }, a.name),
        h('div', { className: 'row' },
          h('button', { type: 'button', className: 'att-insert', disabled: st.readOnly, on: { click: () => insertAttachmentRef(a) } }, t('Einfügen')),
          h('button', { type: 'button', className: 'danger att-delete', disabled: st.readOnly, on: { click: () => removeAttachment(a) } }, t('Löschen'))))));
    }

    /** Fügt Text auf einer eigenen Zeile an der Cursorstelle ein. */
    function insertAtCursor(text) {
      const start = ta.selectionStart || 0;
      const end = ta.selectionEnd || start;
      const before = ta.value.slice(0, start);
      const after = ta.value.slice(end);
      const insert = (before.length && !before.endsWith('\n') ? '\n' : '') + text + (after.startsWith('\n') || !after.length ? '' : '\n');
      const pos = before.length + insert.length;
      applyEdit({ text: before + insert + after, selStart: pos, selEnd: pos });
    }

    function insertAttachmentRef(a) {
      if (st.readOnly) return;
      const alt = String(a.name || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[[\]]/g, '');
      insertAtCursor(`![${alt}](att:${a.id})`);
    }

    const ask = (text, opts) => (o.confirm ? o.confirm(text, opts) : Promise.resolve(global.confirm(text)));

    async function removeAttachment(a) {
      if (st.readOnly || !o.attachments.remove) return;
      if (!(await ask(t('Bild „{name}“ aus dieser Notiz entfernen? Verweise im Text zeigen danach ins Leere.', { name: a.name }), { danger: true, yes: t('Löschen') }))) return;
      try { await o.attachments.remove(a.id); } catch (e) { hint(errorText(e), 'error'); return; }
      forgetAttachmentUrl(a.id);
      await renderAttachments();
      if (st.mode !== 'edit') renderPreview();
    }

    function imageSize(file) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve({ w: img.naturalWidth, h: img.naturalHeight }); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('no image')); }; // i18n-ignore: interner Fehler
        img.src = url;
      });
    }

    /** Verkleinert grosse Bilder (lange Kante 1600 px, JPEG; PNG bleibt, wenn klein genug), damit die Datenbank handlich bleibt. */
    async function prepareImage(file) {
      const mime = file.type || 'application/octet-stream';
      const bytes = new Uint8Array(await file.arrayBuffer());
      const maxBytes = o.attachments.maxBytes || MAX_ATTACHMENT_BYTES;
      const maxEdge = o.attachments.maxEdge || MAX_ATTACHMENT_EDGE;
      if (!mime.startsWith('image/') || mime === 'image/svg+xml' || mime === 'image/gif') return { name: file.name, mime, bytes };
      if (bytes.length <= maxBytes) {
        const dims = await imageSize(file).catch(() => null);
        if (!dims || Math.max(dims.w, dims.h) <= maxEdge) return { name: file.name, mime, bytes };
      }
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        if (bitmap.close) bitmap.close();
        const keepPng = mime === 'image/png' && bytes.length <= 2 * maxBytes;
        const outMime = keepPng ? 'image/png' : 'image/jpeg';
        const blob = await new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('toBlob'))), outMime, 0.85));
        const out = new Uint8Array(await blob.arrayBuffer());
        if (out.length >= bytes.length && scale === 1) return { name: file.name, mime, bytes };
        const name = outMime === 'image/jpeg' ? String(file.name || 'bild').replace(/\.[a-z0-9]{2,5}$/i, '') + '.jpg' : file.name;
        return { name, mime: outMime, bytes: out };
      } catch (e) {
        return { name: file.name, mime, bytes };
      }
    }

    /** Eingefügte, abgelegte oder gewählte Bilder: beim Gastgeber gespeichert, ein Verweis ![Name](att:ID) an der Cursorstelle. */
    async function addAttachments(files) {
      if (!o.attachments || !o.attachments.add || st.readOnly) return;
      const images = [...files].filter(f => f && f.type && f.type.startsWith('image/'));
      if (!images.length) { hint(t('Nur Bilder können angehängt werden.'), 'error'); return; }
      hint(tn('Bild wird eingefügt…', '{n} Bilder werden eingefügt…', images.length), 'saving');
      try {
        for (const file of images) {
          const prepared = await prepareImage(file);
          const name = prepared.name || `bild-${Date.now()}.png`;
          const added = await o.attachments.add({ name, mime: prepared.mime, bytes: prepared.bytes });
          insertAttachmentRef({ id: added.id, name: added.name || name });
        }
        hint('');
      } catch (e) {
        hint(t('Bild konnte nicht eingefügt werden: {fehler}', { fehler: errorText(e) }), 'error');
      }
      await renderAttachments();
    }

    // ---------- Videos (YouTube, Vimeo, Dailymotion) ----------

    /** Baut den Rahmen erst jetzt (nach dem Klick) und ersetzt die Karte. Der Rahmen ist abgeschottet (sandbox), sendet die Herkunft der
     *  Seite (YouTube verlangt sie), aber keinen Pfad, und darf selbst abspielen, weil die Person eben geklickt hat. */
    function loadEmbed(box, autoplay) {
      const url = box.dataset.embed;
      if (!url || box.querySelector('iframe')) return;
      const frame = h('iframe', { src: autoplay ? url + (url.includes('?') ? '&' : '?') + 'autoplay=1' : url, title: box.dataset.title || '',
        loading: 'lazy', referrerPolicy: 'strict-origin-when-cross-origin', allowFullscreen: true, className: 'md-embed-frame' });
      frame.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media'); // i18n-ignore: Berechtigungen des Rahmens
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms');
      box.replaceChildren(frame);
      st.loadedEmbeds.add(url);
    }

    // ---------- Pfade auf Dateien und Ordner (v2.12.0) ----------

    /** Pfad in die Zwischenablage (Windows-Schreibweise, zum Einfügen im Explorer); ohne Zwischenablage zum Kopieren gezeigt. */
    async function copyPath(path) {
      try {
        await global.navigator.clipboard.writeText(path);
        hint(conf.localFiles ? t('Pfad kopiert: {pfad}', { pfad: path }) : t('Pfad kopiert – im Explorer einfügen: {pfad}', { pfad: path }));
      } catch (e) {
        global.prompt(t('Pfad (mit Ctrl+C kopieren):'), path);
      }
    }

    /** Rechtsklick auf einen Pfad (Link oder Bild): «Öffnen» (nur lokal) und «Pfad kopieren». */
    function pathMenu(e, target) {
      e.preventDefault();
      const path = target.dataset.path;
      const href = target.tagName === 'IMG' ? target.getAttribute('src') : target.getAttribute('href');
      const items = [];
      if (conf.localFiles) items.push({ label: target.classList.contains('md-path-folder') ? t('Ordner öffnen') : t('Öffnen'), action: () => { global.open(href, '_blank', 'noopener'); } });
      items.push({ label: t('Pfad kopieren'), title: path, action: () => copyPath(path) });
      o.showMenu(items, e.clientX, e.clientY);
    }

    /** Einfügen von Pfaden (wie «Als Pfad kopieren» im Explorer): ohne Anführungszeichen, mit Leerzeichen in spitzen Klammern. */
    function pastePathText(e) {
      const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      const conv = text ? M.pastePaths(text) : null;
      if (!conv) return false;
      e.preventDefault();
      ta.focus();
      if (!document.execCommand || !document.execCommand('insertText', false, conv)) { // execCommand: Rückgängig bleibt
        ta.setRangeText(conv, ta.selectionStart, ta.selectionEnd, 'end');
        onEdit();
      }
      return true;
    }

    // ---------- Ausfüllbare Platzhalter (v2.12.0) ----------

    // Ein Feld des Gastgebers vor dem Text (in NoNotes der Titel, placeholders.field) macht mit: seine offenen Platzhalter kommen zuerst,
    // Tab springt von dort in den Text (Enter bestätigt und beendet), Umschalt+Tab aus dem ersten Platzhalter des Texts zurück; gleiche Namen werden in
    // beiden ausgefüllt (im Feld immer als Text, ohne «behalten»).
    const phField = (o.placeholders && o.placeholders.field) || null;
    const fieldText = () => (phField ? phField.value : '');
    /** Text ausserhalb des Editors, dessen Platzhalter ihre Beschreibung behalten: das Feld und placeholders.extraText(). */
    const outsideText = () => [fieldText(), o.placeholders && o.placeholders.extraText ? o.placeholders.extraText() : ''].filter(Boolean).join('\n');
    const openInField = () => (phField ? PH.scan(phField.value).find(p => p.value == null) || null : null);
    /** Gleiche Namen ausserhalb (Feld, weitere Texte des Gastgebers) füllt placeholders.onFill(name, value, keep, { field, data }). */
    const notifyFill = (name, value, fromField, kept) => {
      if (o.placeholders && o.placeholders.onFill) o.placeholders.onFill(name, value, kept == null ? (st.ph ? st.ph.keep : false) : kept, { field: !!fromField, data: st.ph ? st.ph.data : undefined });
    };

    async function keepPlaceholders() {
      try { return o.placeholders && o.placeholders.keep ? !!(await o.placeholders.keep()) : false; } catch (e) { return false; }
    }

    /** Verschiebt eine Stelle um die Änderungen davor: edits [{ start, end, len }]. */
    function shiftPos(pos, edits) {
      let p = pos;
      for (const x of edits) if (x.end <= pos) p += x.len - (x.end - x.start);
      return p;
    }

    /** Ein Wert für alle Platzhalter eines Namens: keep → {{?Name: Wert}}, sonst der Wert. */
    function fillName(text, name, value, keep) {
      const edits = [];
      let out = text;
      for (const p of PH.scan(text).filter(x => PH.same(x.name, name)).reverse()) {
        const r = keep ? PH.token(p.name, value) : value;
        out = out.slice(0, p.start) + r + out.slice(p.end);
        edits.push({ start: p.start, end: p.end, len: r.length });
      }
      return { text: out, edits };
    }

    /** Beginnt das Ausfüllen, nachdem ein Text mit Platzhaltern eingefügt wurde (start/end: der eingefügte Bereich). */
    async function startPlaceholders(opts) {
      if (!PH || st.readOnly) return false;
      const toks = PH.scan(ta.value);
      const fieldTok = openInField();
      if (!toks.length && !fieldTok) return false;
      if (st.mode === 'preview') setMode('split', false);
      st.ph = { keep: typeof opts.keep === 'boolean' ? opts.keep : await keepPlaceholders(), insTail: opts.end == null ? null : ta.value.length - opts.end, field: null, data: opts.data };
      hint(t('Platzhalter ausfüllen: Tab springt zum nächsten, Umschalt+Tab zurück, Esc beendet.'));
      if (fieldTok) { selectOuterField(fieldTok); return true; }
      selectField(toks.find(p => p.start >= (opts.start || 0)) || toks[0], true);
      return true;
    }

    /** Wählt einen Platzhalter: einen offenen ganz (Tippen ersetzt ihn), einen ausgefüllten seinen Wert. */
    function selectField(tok, select) {
      const ph = st.ph;
      if (!ph || !tok) return;
      if (st.dp) closeDatePicker();
      const v = ta.value;
      const open = tok.value == null;
      const a = open ? tok.start : tok.valueStart;
      const b = open ? tok.end : tok.valueEnd;
      if (document.activeElement !== ta) ta.focus();
      if (select || open) { ta.setSelectionRange(a, b); scrollTextTo(a); }
      ph.field = { name: tok.name, start: a, tail: v.length - b, open, token: v.slice(tok.start, tok.end), original: tok.value, tokStart: tok.start, tokTail: v.length - tok.end };
      showPhHint(tok.name, a, b);
      openPhDate(tok, v);
    }

    /** Ein Platzhalter nach «>» (Frist) oder mit einem Datum als Vorgabe (alles, was dates.js als Termin kennt) öffnet die Datumsauswahl;
     *  vorgewählt: die Vorgabe, sonst heute. Die Wahl setzt den Wert (insertPickedDate), Tab springt weiter, das erste Esc schliesst nur die Auswahl. */
    function openPhDate(tok, v) {
      const p = global.NoNotesDatePicker && o.dates !== false && !st.readOnly ? datePicker() : null;
      if (!p) return;
      const after = /(?:^|\s)>$/.test(v.slice(0, tok.start));
      let given = null;
      if (tok.value != null) {
        const d = Dates.tail('>' + tok.value);
        if (d.dates.length === 1 && d.dates[0].iso && !d.text) given = d.dates[0].iso;
      }
      if (!after && !given) return;
      const f = st.ph.field;
      closeMentionPopup();
      hidePhHint(); // die Auswahl steht an derselben Stelle
      st.dp = { ph: true, start: f.start, end: v.length - f.tail };
      p.open(given ? Dates.datePart(given) : null, given ? Dates.timePart(given) || '' : '');
      placeDatePicker();
    }

    /** Die Beschreibung des gewählten Platzhalters wieder zeigen (nach der Datumsauswahl). */
    function restorePhHint() {
      const f = st.ph && st.ph.field;
      if (f && !f.outer) showPhHint(f.name, f.start, ta.value.length - f.tail);
    }

    /** Wählt einen offenen Platzhalter im Feld des Gastgebers ganz aus. */
    function selectOuterField(tok) {
      const ph = st.ph;
      phField.focus();
      phField.setSelectionRange(tok.start, tok.end);
      ph.field = { name: tok.name, start: tok.start, tail: phField.value.length - tok.end, open: true, token: phField.value.slice(tok.start, tok.end), outer: true };
      showPhHint(tok.name, null);
    }

    /** Kasten mit der Beschreibung unter der Zeile des Platzhalters (pos null: unter dem Feld des Gastgebers); ohne Beschreibung keiner. */
    function showPhHint(name, pos, end) {
      const desc = PH.describe(PH.descriptions(ta.value), name);
      if (!desc) { hidePhHint(); return; }
      const descBox = h('div', { className: 'md' });
      descBox.innerHTML = M.render(desc, { embeds: false, placeholders: 'plain' }); // nur die Ausgabe von NoNotesMarkdown
      phHint.replaceChildren(h('div', { className: 'ph-hint-name' }, name), descBox,
        h('div', { className: 'ph-hint-keys' }, t('Tab: nächster Platzhalter · Umschalt+Tab: voriger · Esc: fertig')));
      phHint.hidden = false;
      if (pos == null && phField) { // unter das Feld, damit der Text frei bleibt
        const box = body.getBoundingClientRect(), fr = phField.getBoundingClientRect();
        phHint.style.left = Math.max(0, fr.left - box.left + 8) + 'px';
        phHint.style.top = Math.round(fr.bottom - box.top + 4) + 'px';
      } else placePopupAt(phHint, pos, end);
    }

    function hidePhHint() {
      phHint.hidden = true;
      phHint.replaceChildren();
    }

    /** Verlässt den aktuellen Platzhalter: setzt den Wert (keep: {{?Name: Wert}}), füllt gleiche Namen überall, lässt Beschreibungen
     *  weg, die kein Platzhalter mehr braucht. Liefert { start, end, name } des Felds danach oder null. */
    function leaveField() {
      const ph = st.ph;
      const f = ph && ph.field;
      if (!f) return null;
      ph.field = null;
      hidePhHint();
      if (f.outer) return leaveOuterField(f);
      const v = ta.value;
      const end = v.length - f.tail;
      if (end < f.start) return null;
      const typed = v.slice(f.start, end);
      const multi = /\n/.test(typed); // ein Wert über mehrere Zeilen: Text, nie {{?Name: …}} (das ist auf eine Zeile beschränkt)
      let text = v;
      let cut = null;
      if (f.open) {
        if (typed === f.token) return { start: f.start, end, name: f.name }; // übersprungen: bleibt offen
        if (ph.keep && !multi) cut = { start: f.start, end, len: PH.token(f.name, typed).length, repl: PH.token(f.name, typed) };
      } else if (multi) {
        const tokEnd = Math.max(end, v.length - f.tokTail);
        cut = { start: f.tokStart, end: tokEnd, len: typed.length, repl: typed }; // der ganze Platzhalter wird der Text
      } else if (!ph.keep) {
        if (typed === f.original) return { start: f.start, end, name: f.name };
        const tok = PH.at(v, f.start);
        if (tok) cut = { start: tok.start, end: tok.end, len: typed.length, repl: typed };
      }
      if (cut) text = v.slice(0, cut.start) + cut.repl + v.slice(cut.end);
      const map1 = pos => (cut && pos >= cut.end ? pos + cut.len - (cut.end - cut.start) : pos);
      let fStart = cut ? cut.start : f.start;
      let fEnd = cut ? cut.start + cut.len : end;
      const kept = ph.keep && !multi;
      const r = fillName(text, f.name, typed, kept);
      if (phField) {
        const fv = PH.flatten(fillName(phField.value, f.name, typed.replace(/\s*\n\s*/g, ' ').trim(), false).text, { open: n => `{{?${n}}}` });
        if (fv !== phField.value) phField.value = fv;
      }
      notifyFill(f.name, typed, false, kept); // gleiche Namen beim Gastgeber, vor dem Aufräumen der Beschreibungen; kept = false: als Text geschrieben
      const map2 = pos => shiftPos(pos, r.edits);
      fStart = map2(fStart);
      fEnd = map2(fEnd);
      const caret = map2(map1(ta.selectionStart));
      const next = PH.pruneDescriptions(r.text, outsideText());
      if (ph.insTail != null) {
        const insEnd = v.length - ph.insTail;
        let tail = ph.insTail;
        if (cut && cut.start >= insEnd) tail += cut.len - (cut.end - cut.start);
        const insEnd1 = map1(insEnd);
        for (const x of r.edits) if (x.start >= insEnd1) tail += x.len - (x.end - x.start);
        ph.insTail = Math.max(0, tail - (r.text.length - next.length));
      }
      if (next !== v) {
        ta.value = next;
        const c = Math.min(caret, next.length);
        ta.setSelectionRange(c, c);
        onEdit();
      }
      return { start: Math.min(fStart, ta.value.length), end: Math.min(fEnd, ta.value.length), name: f.name };
    }

    /** Verlässt einen Platzhalter im Feld des Gastgebers: der Wert kommt in alle gleichen Namen im Text (und beim Gastgeber). */
    function leaveOuterField(f) {
      const ph = st.ph;
      const v = phField.value;
      const end = v.length - f.tail;
      const typed = end >= f.start ? v.slice(f.start, end) : f.token;
      if (typed !== f.token && typed.trim()) {
        const before = ta.value;
        const r = fillName(before, f.name, typed, ph.keep);
        const fv = PH.flatten(fillName(v, f.name, typed, false).text, { open: n => `{{?${n}}}` });
        if (fv !== v) phField.value = fv;
        const next = PH.pruneDescriptions(r.text, outsideText());
        if (ph.insTail != null) {
          const insEnd = before.length - ph.insTail;
          let tail = ph.insTail;
          for (const x of r.edits) if (x.start >= insEnd) tail += x.len - (x.end - x.start);
          ph.insTail = Math.max(0, tail - (r.text.length - next.length));
        }
        ta.value = next;
        notifyFill(f.name, typed, true);
        onEdit();
      }
      return { start: -1, end: -1, outer: true, name: f.name };
    }

    /** Tab (dir 1) oder Umschalt+Tab (dir -1): zum nächsten oder vorigen Platzhalter; nach dem letzten ans Ende des eingefügten Texts. */
    function phJump(dir) {
      const ph = st.ph;
      if (!ph) return;
      const left = leaveField();
      if (!st.ph) return;
      const toks = PH.scan(ta.value).filter(p => !left || !PH.same(p.name, left.name)); // gleiche Namen sind schon ausgefüllt
      const at = left || { start: ta.selectionStart, end: ta.selectionEnd };
      let tok = null;
      if (at.outer) tok = dir > 0 ? toks[0] || null : null;
      else if (dir > 0) tok = toks.find(p => p.start >= at.end && (!left || p.start !== left.start)) || null;
      else tok = toks.filter(p => p.end <= at.start).pop() || null;
      if (!tok && dir < 0) {
        const fieldTok = openInField();
        if (fieldTok) { selectOuterField(fieldTok); return; }
        if (left) ta.setSelectionRange(left.start, left.start);
        return;
      }
      if (!tok) {
        const endAt = ph.insTail != null ? Math.max(0, ta.value.length - ph.insTail) : (left ? left.end : ta.selectionEnd);
        endPlaceholders();
        ta.focus();
        ta.setSelectionRange(endAt, endAt);
        return;
      }
      selectField(tok, true);
    }

    function endPlaceholders() {
      st.ph = null;
      hidePhHint();
    }

    /** Tasten beim Ausfüllen: Tab, Umschalt+Tab, Esc; Enter ist eine neue Zeile im Wert (v1.2.0). */
    function handlePhKey(e) {
      const ph = st.ph;
      if (!ph || e.ctrlKey || e.metaKey || e.altKey) return false;
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        phJump(e.shiftKey ? -1 : 1);
        return true;
      }
      if (e.key === 'Enter' && ph.field && !ph.field.outer) { // eine neue Zeile im Wert (kein Sprung, keine Fortsetzung von Listen und Tabellen)
        e.preventDefault();
        e.stopPropagation();
        const v = ta.value;
        const s0 = ta.selectionStart || 0, s1 = ta.selectionEnd || s0;
        let ok = false;
        try { ok = !!(document.execCommand && document.execCommand('insertText', false, '\n')); } catch (err) { ok = false; }
        if (!ok || ta.value === v) applyEdit({ text: v.slice(0, s0) + '\n' + v.slice(s1), selStart: s0 + 1, selEnd: s0 + 1 });
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        leaveField();
        endPlaceholders();
        return true;
      }
      return false;
    }

    /** Der Cursor hat sich bewegt (Klick, Pfeile): in einen Platzhalter hinein beginnt das Ausfüllen, hinaus beendet es. */
    async function phCaretMoved() {
      if (!PH || st.readOnly) return;
      const c = ta.selectionStart;
      if (c !== ta.selectionEnd) return;
      const ph = st.ph;
      if (ph && ph.field) {
        const end = ta.value.length - ph.field.tail;
        if (!ph.field.outer && c >= ph.field.start && c <= end) return; // noch im Feld
        leaveField();
      }
      const tok = PH.at(ta.value, ta.selectionStart);
      if (!tok) { if (st.ph) endPlaceholders(); return; }
      if (!st.ph) st.ph = { keep: await keepPlaceholders(), insTail: null, field: null, data: undefined };
      selectField(tok, tok.value == null);
    }

    /** «Platzhalter auflösen»: der Name (oder alle) wird Text; Beschreibungen ohne Platzhalter fallen weg. */
    function resolvePlaceholders(name) {
      if (st.readOnly) return;
      endPlaceholders();
      const v = ta.value;
      const fv = fieldText();
      const next = PH.pruneDescriptions(PH.resolve(v, name || null), outsideText());
      const nf = phField ? PH.resolve(fv, name || null) : fv;
      if (next === v && nf === fv) return;
      if (phField) phField.value = nf;
      if (next === v) onEdit(); else replaceText(next);
      hint(name ? t('Platzhalter «{name}» aufgelöst.', { name }) : t('Alle Platzhalter dieser Notiz aufgelöst.'));
    }

    /** Rechtsklick auf einen Platzhalter in der Vorschau oder im Text: einen oder alle auflösen. */
    function onPhContextMenu(e) {
      if (!PH || st.readOnly || !o.showMenu) return false;
      const span = e.target.closest && e.target.closest('.md-ph[data-ph]');
      let name = span && preview.contains(span) ? span.dataset.ph : null;
      if (!name && e.target === ta && ta.selectionStart === ta.selectionEnd) {
        const tok = PH.at(ta.value, ta.selectionStart);
        if (tok) name = tok.name;
      }
      if (!name) return false;
      e.preventDefault();
      e.stopPropagation();
      o.showMenu([
        { write: true, label: t('Platzhalter «{name}» auflösen', { name }), title: t('Der Text bleibt, die Markierung als Platzhalter fällt weg'), action: () => resolvePlaceholders(name) },
        { write: true, label: t('Alle Platzhalter der Notiz auflösen'), action: () => resolvePlaceholders(null) },
      ], e.clientX, e.clientY);
      return true;
    }

    /** Klick auf einen Platzhalter in der Vorschau: im Text auswählen (aus der Vorschau allein wird die geteilte Ansicht). */
    async function onPreviewPlaceholderClick(span) {
      if (st.readOnly) return;
      const toks = PH.scan(ta.value).filter(p => PH.same(p.name, span.dataset.ph));
      if (!toks.length) return;
      if (st.mode === 'preview') setMode('split', false);
      if (!st.ph) st.ph = { keep: await keepPlaceholders(), insTail: null, field: null, data: undefined };
      selectField(toks[0], true);
    }

    /** insert(text, { keep }): ein Text mit Platzhaltern beginnt das Ausfüllen (wie eine Vorlage in NoNotes). */
    function insertText(text, opts) {
      if (st.readOnly) return;
      const s0 = ta.selectionStart || 0;
      const r = E.insert(ta.value, s0, ta.selectionEnd || s0, String(text));
      applyEdit(r);
      if (PH && PH.scan(String(text)).length) startPlaceholders({ start: s0, end: r.selEnd, keep: opts && opts.keep });
    }

    // ---------- Tasten ----------

    function onTextKeydown(e) {
      const mod = e.ctrlKey || e.metaKey;
      if (e.isComposing || ta.readOnly) return;
      if (st.dp && st.dp.ph && e.key === 'Tab' && !mod && !e.altKey) { // Datumsauswahl eines Platzhalters: Tab springt weiter wie sonst
        e.preventDefault();
        e.stopPropagation();
        closeDatePicker();
        phJump(e.shiftKey ? -1 : 1);
        return;
      }
      if (st.dp && datePick && datePick.isOpen() && datePick.key(e)) { e.preventDefault(); e.stopPropagation(); return; }
      if (mod && e.key === ' ' && !e.shiftKey && !e.altKey && openDateAtCaret()) { e.preventDefault(); return; }
      if (st.wiki && handleWikiKey(e)) return;
      if (st.ph && st.ph.field && st.mention && e.key === 'Tab' && !mod && !e.altKey) {
        // Kürzel in einem Platzhalter: Tab übernimmt den Vorschlag (falls einer passt) und springt weiter
        e.preventDefault();
        e.stopPropagation();
        const m = st.mention;
        if (!e.shiftKey && m.items[m.index]) acceptMention(m.index); else closeMentionPopup();
        phJump(e.shiftKey ? -1 : 1);
        return;
      }
      if (st.mention && handleMentionKey(e)) return;
      if (st.ph && handlePhKey(e)) return;
      // Tabellen: Tab/Umschalt+Tab von Feld zu Feld, Enter eine neue Zeile (mit Rahmen: eine neue Zeile im Feld), Umschalt+Enter «<br>»,
      // Strg+Enter eine neue Zeile einer Tabelle mit Rahmen, Rücktaste/Entf an den Enden einer Zeile im Feld verbinden die Zeilen
      if (Tables && !e.altKey) {
        const value = ta.value;
        const s = ta.selectionStart || 0;
        const end = ta.selectionEnd || s;
        let r = null;
        if (!mod && (e.key === 'Tab' || e.key === 'Enter') && !value.slice(s, end).includes('\n')) {
          r = e.key === 'Tab' ? Tables.move(value, s, e.shiftKey ? -1 : 1) : e.shiftKey ? Tables.lineBreak(value, s) : Tables.enter(value, s);
        } else if (mod && !e.shiftKey && e.key === 'Enter' && s === end) {
          r = Tables.newRow(value, s);
        } else if (!mod && !e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete') && s === end) {
          r = Tables.joinLine(value, s, e.key === 'Backspace' ? -1 : 1);
        }
        if (r) { e.preventDefault(); if (r.text !== value || r.selStart !== s || r.selEnd !== end) applyEdit(r); return; }
      }
      // Listen, Aufgaben, Zitate und Antworten weiterführen; Umschalt+Enter bleibt die normale neue Zeile
      if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey) {
        const r = E.continueLine(ta.value, ta.selectionStart || 0, ta.selectionEnd || 0);
        if (r) { e.preventDefault(); applyEdit(r); }
        return;
      }
      if (e.key === 'Tab' && !mod && !e.altKey) {
        const r = E.indentLines(ta.value, ta.selectionStart || 0, ta.selectionEnd || 0, e.shiftKey ? -1 : 1);
        if (r) { e.preventDefault(); applyEdit(r); }
        return;
      }
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey) {
        const cmd = { f: 'question', a: 'answer', d: 'decision', h: 'highlight' }[k];
        if (cmd) { e.preventDefault(); runCommand(cmd); }
        return;
      }
      const cmd = { b: 'bold', i: 'italic', k: 'link' }[k];
      if (cmd) { e.preventDefault(); runCommand(cmd); }
    }

    /** Tasten im ganzen Editor: Ctrl+E wechselt die Darstellung, F1 öffnet die Hilfe des Gastgebers, Ctrl+S speichert sofort. */
    function onRootKeydown(e) {
      const mod = e.ctrlKey || e.metaKey;
      if (e.target.closest && e.target.closest('.table-picker, .hl-picker')) return;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e' && o.modeKeys !== false) { e.preventDefault(); e.stopPropagation(); cycleMode(); }
      else if (e.key === 'F1' && o.help) { e.preventDefault(); e.stopPropagation(); o.help(api); }
      else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's' && o.onChange) saveNow();
    }

    // ---------- Schreibschutz, Erweiterungen ----------

    function renderPluginTools() {
      const list = ext.toolbar ? ext.toolbar(api) || [] : [];
      pluginTools.replaceChildren(...list.map(x => h('button', { type: 'button', className: 'tb-plugin', dataset: { plugin: x.plugin || '' }, title: x.title || x.label,
        'aria-label': x.title || x.label, disabled: st.readOnly, on: { click: () => { if (!st.readOnly) x.run(api); } } }, x.label)));
    }

    function setReadOnly(b) {
      st.readOnly = !!b;
      ta.readOnly = st.readOnly;
      for (const x of toolbar.querySelectorAll('button')) x.disabled = st.readOnly;
      heading.disabled = st.readOnly;
      if (actionBar) actionBar.hidden = st.readOnly;
      root.classList.toggle('readonly', st.readOnly);
      if (hideTools) {
        toolbar.hidden = st.readOnly;
        strip.hidden = st.readOnly || !Number(strip.dataset.count || 0);
        root.classList.toggle('nn-tools-hidden', st.readOnly);
      }
      if (st.readOnly) { closeMentionPopup(); closeWikiPopup(); closeDatePicker(); closeTablePicker(false); closeHighlightPicker(false); endPlaceholders(); }
      for (const x of strip.querySelectorAll('button')) x.disabled = st.readOnly;
      if (st.mode && st.mode !== 'edit') renderPreview(); // Kästchen und Antwortknöpfe folgen
    }

    // ---------- Ereignisse ----------

    toolbar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); // Fokus und Markierung bleiben
    toolbar.addEventListener('click', e => {
      const b = e.target.closest('button[data-cmd]');
      if (b) { e.preventDefault(); runCommand(b.dataset.cmd, b); }
    });
    if (attachBtn) attachBtn.addEventListener('click', () => runCommand('image'));
    heading.addEventListener('change', setHeadingFromSelect);
    modeSwitch.addEventListener('click', e => {
      const b = e.target.closest('button[data-mode]');
      if (b) setMode(b.dataset.mode, true);
    });
    modeSwitch.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const order = MODES.map(([m]) => m);
      setMode(order[(order.indexOf(st.mode) + step + order.length) % order.length], true);
      modeSwitch.querySelector(`[data-mode="${st.mode}"]`).focus();
    });
    if (helpBtn) helpBtn.addEventListener('click', () => o.help(api));
    if (historyBtn) historyBtn.addEventListener('click', () => o.history.open(api));
    if (tplBtn) {
      tplBtn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation(); // die Seite schliesst offene Menüs bei einem Klick
        if (st.readOnly) return;
        const items = [{ write: true, label: t('Vorlage einfügen…'), action: () => o.templates.insert(api) }];
        if (o.templates.save) items.push({ label: t('Als Vorlage speichern…'), action: () => o.templates.save(api) });
        if (!o.showMenu) { items[0].action(); return; }
        const r = tplBtn.getBoundingClientRect();
        o.showMenu(items, r.left, r.bottom + 4);
      });
    }
    // Tasten im Feld des Gastgebers, solange dort ein Platzhalter gewählt ist: Tab in den Text, Umschalt+Tab zurück, Enter bestätigt den Wert
    // und beendet das Ausfüllen (v1.2.0), Esc beendet
    const onFieldKeydown = e => {
      const ph = st.ph;
      if (!ph || !ph.field || !ph.field.outer) return;
      if (e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); phJump(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); leaveField(); endPlaceholders(); }
    };
    if (phField) phField.addEventListener('keydown', onFieldKeydown);
    root.addEventListener('keydown', onRootKeydown);
    root.addEventListener('focusin', () => { lastFocused = api; });
    ta.addEventListener('keydown', onTextKeydown);
    // Tabellen mit Rahmen (v3.3.0): beim Tippen bleiben die Striche untereinander (Tables.typed); der Text davor kommt aus beforeinput.
    // Rückgängig und Wiederholen bleiben, wie sie sind (sonst entstünde dabei ein neuer Schritt)
    ta.addEventListener('beforeinput', e => {
      if (st.gridApplying) return;
      st.gridPrev = e.inputType && e.inputType.startsWith('history') ? null : ta.value;
    });
    ta.addEventListener('input', e => {
      const prev = st.gridPrev;
      st.gridPrev = null;
      if (Tables && Tables.typed && !st.gridApplying && prev != null) {
        const c = ta.selectionStart || 0;
        if (c === (ta.selectionEnd || c)) {
          const r = Tables.typed(prev, ta.value, c);
          if (r) replaceKeepingUndo(r.text, r.selStart, r.selEnd);
        }
      }
      if (st.gridApplying || st.modernizing) return;
      onEdit(); updateMentionPopup(); updateWikiPopup(); onDateInput(e);
    });
    ta.addEventListener('click', () => {
      // Klick in den Zwischenraum eines Felds einer Tabelle mit Rahmen: der Cursor kommt hinter den Text
      if (Tables && Tables.snap && ta.selectionStart === ta.selectionEnd) {
        const p = Tables.snap(ta.value, ta.selectionStart || 0);
        if (p != null) ta.setSelectionRange(p, p);
      }
      if (st.mention) updateMentionPopup();
      if (st.wiki) updateWikiPopup();
      if (st.dp) closeDatePicker();
      phCaretMoved();
      if (modernizeDates()) onEdit(); // alte «@Datum» in der Zeile, die der Cursor verlassen hat (v3.0.0)
    });
    ta.addEventListener('keyup', e => {
      if (/^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End|PageUp|PageDown)$/.test(e.key) && !st.mention && !st.wiki && !st.dp) {
        phCaretMoved();
        if (/^(ArrowUp|ArrowDown|PageUp|PageDown)$/.test(e.key) && modernizeDates()) onEdit();
      }
      if (e.key === 'Enter' && !st.dp && modernizeDates()) onEdit(); // die Zeile davor ist verlassen
      if (e.key === 'Control') wikiPopup.classList.remove('with-path');
      else if (st.wiki && /^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) updateWikiPopup(); // Cursor aus dem Verweis: Liste zu
    });
    ta.addEventListener('scroll', () => {
      if (st.mention) placePopupAt(mentionPopup, st.mention.start);
      if (st.wiki) placePopupAt(wikiPopup, Math.max(0, st.wiki.start - 2));
      if (st.dp) placeDatePicker();
      const f = st.ph && st.ph.field;
      if (f && !f.outer && !phHint.hidden) placePopupAt(phHint, f.start, ta.value.length - f.tail);
    });
    ta.addEventListener('contextmenu', onPhContextMenu);
    ta.addEventListener('paste', e => {
      if (st.readOnly) return;
      const items = e.clipboardData && e.clipboardData.items ? [...e.clipboardData.items] : [];
      const files = items.filter(i => i.kind === 'file' && i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean);
      if (files.length && o.attachments) { e.preventDefault(); addAttachments(files); return; }
      pastePathText(e);
    });
    ta.addEventListener('dragover', e => {
      if (!st.readOnly && o.attachments && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); ta.classList.add('drop-target'); }
    });
    ta.addEventListener('dragleave', () => ta.classList.remove('drop-target'));
    ta.addEventListener('drop', e => {
      ta.classList.remove('drop-target');
      if (!st.readOnly && o.attachments && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { e.preventDefault(); addAttachments(e.dataTransfer.files); }
    });
    fileInput.addEventListener('change', () => { const files = [...fileInput.files]; fileInput.value = ''; addAttachments(files); });
    ta.addEventListener('blur', () => setTimeout(() => {
      if (st.destroyed || document.activeElement === ta) return;
      closeMentionPopup();
      closeWikiPopup();
      if (st.dp && !(datePick && datePick.el.contains(document.activeElement))) closeDatePicker();
      if (o.onChange && !root.contains(document.activeElement) && isDirty()) saveNow(); // wer den Editor verlässt, speichert sofort
    }, 0));
    const offCtrl = e => { if (e.type === 'blur' || e.key === 'Control') wikiPopup.classList.remove('with-path'); };
    global.addEventListener('keyup', offCtrl);
    global.addEventListener('blur', offCtrl);
    mentionPopup.addEventListener('mousedown', e => e.preventDefault()); // der Fokus bleibt im Textfeld
    mentionPopup.addEventListener('click', e => { const b = e.target.closest('button[data-index]'); if (b) acceptMention(Number(b.dataset.index)); });
    wikiPopup.addEventListener('mousedown', e => e.preventDefault());
    wikiPopup.addEventListener('click', e => { const b = e.target.closest('button[data-index]'); if (b) acceptWiki(Number(b.dataset.index), e.shiftKey); });
    wikiList.addEventListener('scroll', () => {
      const w = st.wiki;
      if (w && w.shown < w.items.length && wikiList.scrollTop + wikiList.clientHeight > wikiList.scrollHeight - 60) showMoreWiki(w.shown + WIKI_PAGE);
    });
    preview.addEventListener('click', e => {
      if (e.target.closest('.md-answer-form')) return;
      const badge = e.target.closest('[data-date]');
      if (badge && preview.contains(badge) && !e.target.closest('a')) { openDateFromBadge(badge); return; }
      const phSpan = PH && e.target.closest('.md-ph[data-ph]');
      if (phSpan && !e.target.closest('a')) { onPreviewPlaceholderClick(phSpan); return; }
      const load = e.target.closest('.md-embed-load');
      if (load) { e.preventDefault(); loadEmbed(load.closest('.md-embed'), true); return; }
      const answer = e.target.closest('.md-q-answer');
      if (answer) { e.preventDefault(); openAnswerForm(answer); return; }
      const a = e.target.closest('a');
      if (!a) return;
      if (o.onLinkClick && o.onLinkClick(a, e, api)) return;
      if (a.classList.contains('md-path')) {
        // lokal öffnet der Link die Datei in einem neuen Tab (Vorgabe des Browsers); aus einer Webseite kopiert er den Pfad
        if (e.button !== 0 || conf.localFiles) return;
        e.preventDefault();
        copyPath(a.dataset.path);
        return;
      }
      if (a.classList.contains('md-wiki')) {
        // ein Ziel mit eigener Adresse (refs.resolver → { href }) öffnet mit Ctrl/Cmd/Umschalt wie ein Link (neuer Tab, neues Fenster)
        if ((e.ctrlKey || e.metaKey || e.shiftKey) && a.getAttribute('href') !== '#') return;
        e.preventDefault();
        if (o.refs && o.refs.open) o.refs.open({ id: a.dataset.noteId != null ? a.dataset.noteId : null, title: a.dataset.title || '', el: a, event: e });
      } else if (a.getAttribute('href') === '#') e.preventDefault();
    });
    preview.addEventListener('change', onPreviewChange);
    preview.addEventListener('dblclick', onPreviewDblClick);
    preview.addEventListener('contextmenu', e => {
      if (onPhContextMenu(e)) return;
      if (!o.showMenu) return;
      const path = e.target.closest('a.md-path, img.md-path-img');
      if (path) { pathMenu(e, path); return; }
      const cellEl = e.target.closest('table.md-table[data-src] th, table.md-table[data-src] td');
      if (cellEl && !st.readOnly) tableMenu(e, cellEl);
    });
    if (global.NoNotesScrollSync) {
      sync = global.NoNotesScrollSync.create({ textarea: ta, preview, mirror, isActive: () => st.mode === 'split' && root.isConnected });
    }

    const api = {
      el: root,
      textarea: ta,
      preview,
      toolbar,
      entity: o.entity,
      isWritable: () => !st.readOnly && !st.destroyed,
      isReadOnly: () => st.readOnly,
      updateTableMeta,
      refreshExtensions: () => { renderPluginTools(); if (st.mode !== 'edit') renderPreview(); },
      /** Wählt die Zeile lineIndex (0-basiert) im Text aus und scrollt sie ins obere Drittel (Sprung aus einer Liste, NoNotes jumpToLine). */
      selectLine(lineIndex) {
        const v = ta.value;
        const start = Q.offsetOfLine(v, lineIndex);
        let end = v.indexOf('\n', start);
        if (end < 0) end = v.length;
        ta.focus();
        ta.setSelectionRange(start, end);
        const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 24;
        const top = sync && st.mode !== 'preview' ? sync.topOfLine(lineIndex) : lineIndex * lineHeight;
        ta.scrollTop = Math.max(0, top - ta.clientHeight / 3);
      },
      /** Der Gastgeber hat textarea.value selbst gesetzt (etwa beim Zusammenführen, Cursor bleibt): Zähler, Schrift und Vorschau nachziehen. */
      refresh: () => { renderCounts(); updateEditorFont(); schedulePreview(); },
      get: () => ta.value,
      set,
      focus: () => ta.focus(),
      setReadOnly,
      mode: (name, remember) => { if (name) setMode(name, remember !== false); return st.mode; },
      insert: insertText,
      insertAtCursor: text => { if (!st.readOnly) insertAtCursor(String(text)); },
      fillPlaceholders: opts => startPlaceholders({ start: 0, end: PH ? PH.stripDescriptions(ta.value).replace(/\s+$/, '').length : ta.value.length, keep: opts && opts.keep, data: opts && opts.data }),
      startPlaceholders,
      selection: () => ({ start: ta.selectionStart || 0, end: ta.selectionEnd || 0, text: ta.value.slice(ta.selectionStart || 0, ta.selectionEnd || 0) }),
      replaceSelection: text => {
        if (st.readOnly) return false;
        applyEdit(E.insert(ta.value, ta.selectionStart || 0, ta.selectionEnd || 0, String(text)));
        return true;
      },
      applyEdit: r => { if (!st.readOnly) applyEdit(r); },
      runCommand,
      counts,
      questionKinds: kindsOption,
      setQuestionKinds,
      isDirty,
      flush: () => saveNow(),
      renderPreview,
      renderAttachments,
      addAttachments,
      forgetAttachment: forgetAttachmentUrl,
      closePopups: () => { closeMentionPopup(); closeWikiPopup(); closeDatePicker(); closeTablePicker(false); closeHighlightPicker(false); endPlaceholders(); },
      get previewed() { return st.previewed == null ? null : st.previewed; },
      destroy() {
        st.destroyed = true;
        clearTimeout(st.saveTimer);
        clearTimeout(st.previewTimer);
        closeTablePicker(false);
        closeHighlightPicker(false);
        closeDatePicker();
        if (phField) phField.removeEventListener('keydown', onFieldKeydown);
        global.removeEventListener('keyup', offCtrl);
        global.removeEventListener('blur', offCtrl);
        for (const url of st.attUrls.values()) URL.revokeObjectURL(url);
        st.attUrls.clear();
        live.delete(api);
        if (lastFocused === api) lastFocused = null;
        root.remove();
      },
    };
    editors.set(root, api);
    live.add(api);

    const remembered = o.remember === false ? null : readModes()[kind];
    setMode(o.mode || (MODES.some(([m]) => m === remembered) ? remembered : 'split'), false);
    setReadOnly(st.readOnly);
    renderCounts();
    updateEditorFont();
    renderAttachments();
    renderPluginTools();
    return api;
  }

  /** Der Editor um ein Element (seine Wurzel oder etwas darin) oder null. */
  function of(node) {
    const r = node && node.closest ? node.closest('.nn-editor') : null;
    return r ? editors.get(r) || null : null;
  }

  /** Die Editoren auf der Seite (entfernte fallen weg). */
  function all() {
    for (const x of [...live]) if (!x.el.isConnected) live.delete(x);
    return [...live];
  }

  /** Der Editor, der zuletzt den Fokus hatte, solange er auf der Seite ist. */
  const focused = () => (lastFocused && lastFocused.el.isConnected ? lastFocused : null);

  /** Rückrufe einer Erweiterungs-Schnittstelle; ein Aufruf ersetzt die genannten. Danach refreshExtensions() an den Editoren. */
  function extend(hooks) {
    for (const k of Object.keys(ext)) if (hooks && (typeof hooks[k] === 'function' || hooks[k] === null)) ext[k] = hooks[k];
    for (const x of all()) x.refreshExtensions();
  }

  /** Der Schlüssel im localStorage für name ('mode', 'tableGrid') mit dem aktuellen Präfix (configure({ storagePrefix })). */
  const storageKey = name => key(name);

  global.NoNotesEditor = {
    VERSION, MODES: MODES.map(([m]) => m), create, configure, of, all, focused, extend, h, storageKey,
    get MODE_KEY() { return key('mode'); }, // mit dem aktuellen Präfix (Vorgabe nonotes-editor.mode, wie bis v1.0.0)
    get GRID_KEY() { return key('tableGrid'); },
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- vendor/nonotes/packages/core/palette.js ---- */
/* NoNotes – Hauptfarbe. Acht Farben zur Wahl, jede mit einer hellen und einer dunklen Fassung.
   Pro Fassung gehören vier Werte zusammen:
     accent    Fläche (Wurzelknoten, Knöpfe, Abzeichen)
     contrast  Schrift auf dieser Fläche
     ink       die Farbe als Schrift auf dem Hintergrund (Links, Hinweise); bei Gelb dunkler als die Fläche
     tint      zarte Tönung (Auswahl, Tags)
   Gespeichert wird nur die Kennung (meta 'accent' in der Datenbank, dazu ein Zwischenspeicher im Browser).
   Dieses Modul kennt weder Datenbank noch Seite; die Oberfläche setzt css() ein, Export und Druck
   benutzen light() für das Mindmap-Bild, favicon() ist das Symbol im Tab. Blau ist die Vorgabe und entspricht dem Stylesheet. */
(function (global) {
  'use strict';

  const { t } = global.NoNotesI18n;

  const DEFAULT = 'blue';

  const COLORS = [
    { id: 'blue',   light: { accent: '#2563eb', contrast: '#ffffff', ink: '#2563eb', tint: '#e3ecfd' }, dark: { accent: '#6ea8fe', contrast: '#0b1220', ink: '#6ea8fe', tint: '#1d2a45' } },
    { id: 'teal',   light: { accent: '#0f766e', contrast: '#ffffff', ink: '#0f766e', tint: '#d8f1ee' }, dark: { accent: '#2dd4bf', contrast: '#04211e', ink: '#2dd4bf', tint: '#123230' } },
    { id: 'green',  light: { accent: '#15803d', contrast: '#ffffff', ink: '#15803d', tint: '#dcf2e2' }, dark: { accent: '#4ade80', contrast: '#052e16', ink: '#4ade80', tint: '#14301f' } },
    { id: 'yellow', light: { accent: '#eab308', contrast: '#1c1500', ink: '#a16207', tint: '#fbf0c7' }, dark: { accent: '#facc15', contrast: '#1c1500', ink: '#facc15', tint: '#3a3210' } },
    { id: 'orange', light: { accent: '#c2410c', contrast: '#ffffff', ink: '#c2410c', tint: '#fde8d9' }, dark: { accent: '#fb923c', contrast: '#1f0e03', ink: '#fb923c', tint: '#3b2412' } },
    { id: 'red',    light: { accent: '#dc2626', contrast: '#ffffff', ink: '#dc2626', tint: '#fde2e2' }, dark: { accent: '#f87171', contrast: '#2a0a0a', ink: '#f87171', tint: '#3d1919' } },
    { id: 'violet', light: { accent: '#7c3aed', contrast: '#ffffff', ink: '#7c3aed', tint: '#ece4fd' }, dark: { accent: '#a78bfa', contrast: '#140a2e', ink: '#a78bfa', tint: '#2a2147' } },
    { id: 'gray',   light: { accent: '#4b5563', contrast: '#ffffff', ink: '#4b5563', tint: '#e5e7eb' }, dark: { accent: '#9ca3af', contrast: '#111827', ink: '#9ca3af', tint: '#2b303a' } },
  ];

  const byId = new Map(COLORS.map(c => [c.id, c]));

  /** Gültige Kennung oder die Vorgabe. */
  function normalize(id) {
    return byId.has(id) ? id : DEFAULT;
  }

  /** Anzeigename einer Farbe in der Sprache der Oberfläche. */
  function name(id) {
    switch (normalize(id)) {
      case 'teal': return t('Türkis');
      case 'green': return t('Grün');
      case 'yellow': return t('Gelb');
      case 'orange': return t('Orange');
      case 'red': return t('Rot');
      case 'violet': return t('Violett');
      case 'gray': return t('Grau');
      default: return t('Blau');
    }
  }

  /** Werte der hellen Fassung (Export und Druck haben weissen Grund). */
  function light(id) { return Object.assign({}, byId.get(normalize(id)).light); }
  function dark(id) { return Object.assign({}, byId.get(normalize(id)).dark); }

  const declarations = v => `--accent: ${v.accent}; --accent-contrast: ${v.contrast}; --accent-ink: ${v.ink}; --active: ${v.tint};`;

  /** Stylesheet-Text, der die Farbvariablen der Seite überschreibt. Für die Vorgabe leer (das Stylesheet gilt). */
  function css(id) {
    id = normalize(id);
    if (id === DEFAULT) return '';
    const c = byId.get(id);
    return `:root { ${declarations(c.light)} }\n@media (prefers-color-scheme: dark) { :root { ${declarations(c.dark)} } }\n`;
  }

  /** Symbol im Tab (v2.7.1): das «N» auf der Fläche der Hauptfarbe, im dunklen Modus des Browsers in der dunklen Fassung (wie die Seite).
   *  Ergebnis ist eine data:-Adresse für <link rel="icon">; sie kommt ohne Datei aus und gilt auch unter file://. */
  function favicon(id) {
    const c = byId.get(normalize(id));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
      + `<style>rect{fill:${c.light.accent}}text{fill:${c.light.contrast}}`
      + `@media (prefers-color-scheme: dark){rect{fill:${c.dark.accent}}text{fill:${c.dark.contrast}}}</style>`
      + '<rect width="32" height="32" rx="8"/>'
      + '<text x="16" y="22" font-family="system-ui,sans-serif" font-size="18" font-weight="700" text-anchor="middle">N</text></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  global.NoNotesPalette = { DEFAULT, COLORS, ids: COLORS.map(c => c.id), normalize, name, light, dark, css, favicon };
})(window);

/* ---- packages/core/rules.js ---- */
/* FollowUp – Regeln ohne Datenbank und ohne Oberfläche.
   WIP-Limiten, Bereinigung von Eingaben, die Struktur eines Boards (Spalten und Unterstatus ohne Karten) und die Zuordnung bestehender
   Spalten bei der Übernahme einer Struktur. Reine Funktionen: sie laufen im Browser und in Node (test/core.cjs). */
(function (global) {
  'use strict';

  const WIP_MODES = ['warn', 'block']; // hinweisen | durchsetzen
  const NAME_MAX = 80;
  const TITLE_MAX = 300;
  const STRUCTURE_FORMAT = 4; // 4: die Ideensammlung (isBacklog) einer Spalte
  const STRUCTURE_FORMAT_3 = 3; // 2: Spalten mit zwei Unterstatus (subs); 3: Verträge zum Übergang (contract)
  const SUB_COUNT = 2;       // eine unterteilte Spalte hat genau zwei Unterstatus

  function fail(code, params) {
    const e = new Error(code); // i18n-ignore: die Meldung kommt über FollowUpBackend.errorText
    e.code = code;
    if (params) e.params = params;
    return e;
  }

  /** Text in einer Zeile: Leerraum zusammengefasst, gekürzt. */
  function cleanLine(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function cleanName(value) { return cleanLine(value, NAME_MAX); }
  function cleanTitle(value) { return cleanLine(value, TITLE_MAX); }

  /** WIP-Limite: ganze Zahl ab 1, sonst null (keine Limite). Ungültiges (Text, 0, negativ) meldet INVALID_WIP. */
  function cleanWipLimit(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 999) throw fail('INVALID_WIP');
    return n;
  }

  /** Zustand einer Spalte gegen ihre Limite: 'none' (keine Limite), 'ok', 'full' (genau erreicht), 'over'. */
  function wipState(count, limit) {
    if (limit == null) return 'none';
    if (count > limit) return 'over';
    return count === limit ? 'full' : 'ok';
  }

  /** Darf eine weitere Karte in die Spalte? Nur der Modus «durchsetzen» sagt nein. */
  function wipAllows(count, limit, mode) {
    return mode !== 'block' || limit == null || count < limit;
  }

  // ---------- Checkliste im Text einer Karte ----------

  const TASK_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+\S/; // wie NoNotesTasks (Paket nonotes-editor): «- [ ] Text», «1. [x] Text»
  const FENCE_RE = /^\s*(```|~~~)/;

  /** Zählt die Punkte der Checkliste in einer Beschreibung (Markdown): { total, done }. Zeilen in Codeblöcken zählen nicht. */
  function checklist(text) {
    let total = 0;
    let done = 0;
    let fence = null;
    for (const line of String(text == null ? '' : text).split('\n')) {
      const f = FENCE_RE.exec(line);
      if (f) { fence = fence === null ? f[1] : fence === f[1] ? null : fence; continue; }
      if (fence !== null) continue;
      const m = TASK_RE.exec(line);
      if (!m) continue;
      total++;
      if (m[1] !== ' ') done++;
    }
    return { total, done };
  }

  /** Die Punkte der Checkliste einer Beschreibung: [{ index (ab 1), text, done, line }]. Wie checklist(), mit dem Text. */
  function checklistItems(text) {
    const out = [];
    let fence = null;
    String(text == null ? '' : text).split('\n').forEach((line, i) => {
      const f = FENCE_RE.exec(line);
      if (f) { fence = fence === null ? f[1] : fence === f[1] ? null : fence; return; }
      if (fence !== null) return;
      const m = TASK_RE.exec(line);
      if (m) out.push({ index: out.length + 1, text: line.replace(/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+/, '').trim(), done: m[1] !== ' ', line: i });
    });
    return out;
  }

  /** Hakt den Punkt index (ab 1) der Checkliste ab oder öffnet ihn wieder; gibt den neuen Text. Gibt es den Punkt nicht:
   *  CHECKLIST_ITEM_NOT_FOUND. */
  function setChecklistItem(text, index, done) {
    const item = checklistItems(text).find(x => x.index === Number(index));
    if (!item) throw fail('CHECKLIST_ITEM_NOT_FOUND');
    const lines = String(text).split('\n');
    lines[item.line] = lines[item.line].replace(/\[[ xX]\]/, done ? '[x]' : '[ ]');
    return lines.join('\n');
  }

  // ---------- Prioritäten, Farben ----------

  /** Vier feste Stufen, die dringendste zuerst. */
  const PRIORITIES = ['critical', 'high', 'normal', 'low'];
  const PRIORITY_DEFAULT = 'normal';
  const priorityRank = p => { const i = PRIORITIES.indexOf(p); return i < 0 ? PRIORITIES.indexOf(PRIORITY_DEFAULT) : i; };
  function cleanPriority(value) {
    if (value == null || value === '') return PRIORITY_DEFAULT;
    if (!PRIORITIES.includes(value)) throw fail('INVALID_PRIORITY');
    return value;
  }

  /** Hauptfarben (Board, Spalte, Bahn): die acht der Palette von NoNotes. */
  const ACCENTS = ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'violet', 'gray'];
  /** Kartenfarben: die 16 Hervorhebungsfarben des Editors (zarte Füllung, der Text behält seine Farbe: immer lesbar). */
  const CARD_COLORS = ['rot', 'orange', 'bernstein', 'gelb', 'limette', 'gruen', 'smaragd', 'tuerkis', 'cyan', 'himmelblau', 'blau', 'indigo', 'violett', 'purpur', 'pink', 'grau'];
  /** Wonach Karten gefärbt werden: von Hand, nach Bahn, nach Priorität, nach Person. */
  const CARD_COLOR_MODES = ['manual', 'swimlane', 'priority', 'person', 'tag'];
  const ACCENT_TO_CARD = { blue: 'blau', teal: 'tuerkis', green: 'gruen', yellow: 'gelb', orange: 'orange', red: 'rot', violet: 'violett', gray: 'grau' };
  const PRIORITY_COLOR = { critical: 'rot', high: 'orange', normal: null, low: 'grau' };

  /** Farbe aus einer Liste oder null (keine). Anderes meldet INVALID_COLOR. */
  function cleanColor(value, list) {
    if (value == null || value === '') return null;
    if (!list.includes(value)) throw fail('INVALID_COLOR');
    return value;
  }

  /** Die Farbe einer Karte nach der Einstellung des Boards: card { color, swimlaneId, priority, people }, board { cardColors,
   *  swimlanes, people }. Ergibt eine Kennung aus CARD_COLORS oder null. */
  function cardColor(card, board) {
    const mode = board.cardColors;
    if (mode === 'swimlane') {
      if (board.swimlanesOn === false) return null;
      const lane = (board.swimlanes || []).find(s => s.id === card.swimlaneId);
      return lane && lane.color ? ACCENT_TO_CARD[lane.color] : null;
    }
    if (mode === 'priority') return PRIORITY_COLOR[card.priority] || null;
    if (mode === 'tag') {
      const first = (board.tags || []).find(x => x.color && (card.tags || []).includes(x.id)); // der erste farbige Tag in der Reihenfolge des Boards
      return first ? first.color : null;
    }
    if (mode === 'person') {
      const first = (board.people || []).find(p => (card.people || []).includes(p.id));
      return first ? first.color : null;
    }
    return card.color || null;
  }

  // ---------- Vertrag zum Übergang: was eine Karte erfüllen muss, um in eine Spalte zu kommen ----------

  /** Regeln, die FollowUp selbst prüft, in fester Reihenfolge. min_people und due_min_days tragen eine Zahl n, min_priority
   *  eine Priorität. Im Vertrag einer Bahn (quer) kann jede Regel «gilt ab Spalte» tragen (from: Kennung der Spalte). */
  const CONTRACT_RULES = ['description', 'checklist', 'checklist_done', 'min_people', 'due_set', 'due_not_past', 'due_min_days', 'min_priority', 'no_skip', 'no_backward'];
  const RULE_NUMBERS = { min_people: [1, 50], due_min_days: [1, 365] };
  const CONFIRM_MAX = 20;
  const CONFIRM_TEXT_MAX = 200;

  const ruleName = r => (typeof r === 'string' ? r : r && r.rule);

  /** Eine Regel bereinigt: der Name allein, oder { rule, n | priority, from } wo sie mehr trägt. Ungültiges: null. */
  function cleanRule(raw, withFrom) {
    const name = ruleName(raw);
    if (!CONTRACT_RULES.includes(name)) return null;
    const out = { rule: name };
    if (RULE_NUMBERS[name]) {
      const n = Number(raw && raw.n);
      const [min, max] = RULE_NUMBERS[name];
      if (!Number.isInteger(n) || n < min || n > max) return null;
      out.n = n;
    }
    if (name === 'min_priority') {
      if (!raw || !PRIORITIES.includes(raw.priority) || raw.priority === 'low') return null;
      out.priority = raw.priority;
    }
    if (withFrom && raw && raw.from != null && raw.from !== '' && Number.isInteger(Number(raw.from))) out.from = Number(raw.from);
    return Object.keys(out).length === 1 ? name : out;
  }

  /** Bereinigt einen Vertrag: { rules: [Regel…], confirm: [Punkt, den die Person bestätigt…] }. Ohne Inhalt: null.
   *  options.swimlane: der Vertrag einer Bahn quer – Regeln dürfen from tragen, die Punkte zum Bestätigen confirmFrom. */
  function cleanContract(contract, options) {
    const c = contract && typeof contract === 'object' ? contract : {};
    const swim = !!(options && options.swimlane);
    const seenRules = new Set();
    const rules = (Array.isArray(c.rules) ? c.rules : []).map(r => cleanRule(r, swim)).filter(Boolean)
      .filter(r => { const key = `${ruleName(r)}|${typeof r === 'string' ? '' : r.from == null ? '' : r.from}`; return !seenRules.has(key) && seenRules.add(key); })
      .sort((a, b) => CONTRACT_RULES.indexOf(ruleName(a)) - CONTRACT_RULES.indexOf(ruleName(b)));
    const seen = new Set();
    const confirm = (Array.isArray(c.confirm) ? c.confirm : []).map(x => cleanLine(x, CONFIRM_TEXT_MAX))
      .filter(x => x && !seen.has(x) && seen.add(x)).slice(0, CONFIRM_MAX);
    if (!rules.length && !confirm.length) return null;
    const out = { rules, confirm };
    if (swim && confirm.length && c.confirmFrom != null && c.confirmFrom !== '' && Number.isInteger(Number(c.confirmFrom))) out.confirmFrom = Number(c.confirmFrom);
    return out;
  }

  /** Prüft eine Karte gegen einen Vertrag: { auto: [{ rule, ok, n?, priority? }], confirm: [Text…], ok }.
   *  card: { description, dueDate, people: [id…], priority }. ctx (wahlweise): { today, fromIndex, toIndex: Stellen der Spalte,
   *  aus der die Karte kommt und in die sie geht (von links gezählt), indexOf(Spalte) → Stelle }. Regeln mit from gelten
   *  erst ab jener Spalte. ok: alle geprüften Regeln sind erfüllt; die Punkte in confirm bestätigt die Person. */
  function checkContract(contract, card, ctx) {
    const c = contract && typeof contract === 'object' ? contract : null;
    if (!c) return { auto: [], confirm: [], ok: true };
    const x = ctx || {};
    const text = String(card && card.description != null ? card.description : '');
    const list = checklist(text);
    const today = x.today || isoDate();
    const due = card && card.dueDate ? card.dueDate : null;
    const moved = Number.isInteger(x.fromIndex) && Number.isInteger(x.toIndex);
    const applies = from => from == null || !x.indexOf || x.indexOf(from) === undefined || !Number.isInteger(x.toIndex) || x.toIndex >= x.indexOf(from);
    const tests = {
      description: () => text.trim() !== '',
      checklist: () => list.total > 0,
      checklist_done: () => list.done === list.total,
      min_people: r => ((card && card.people) || []).length >= r.n,
      due_set: () => !!due,
      due_not_past: () => !!due && due >= today,
      due_min_days: r => !!due && due >= addDays(today, r.n),
      min_priority: r => priorityRank(card && card.priority) <= priorityRank(r.priority),
      no_skip: () => !moved || x.toIndex <= x.fromIndex + 1,
      no_backward: () => !moved || x.toIndex >= x.fromIndex,
    };
    const auto = [];
    for (const raw of c.rules || []) {
      const r = typeof raw === 'string' ? { rule: raw } : raw;
      if (!tests[r.rule] || !applies(r.from)) continue;
      const entry = { rule: r.rule, ok: !!tests[r.rule](r) };
      if (r.n != null) entry.n = r.n;
      if (r.priority) entry.priority = r.priority;
      auto.push(entry);
    }
    const confirm = applies(c.confirmFrom) ? (c.confirm || []).slice() : [];
    return { auto, confirm, ok: auto.every(a => a.ok) };
  }

  /** Name einer Spalte, wie man sie auswählt: ein Unterstatus trägt den Namen seiner Spalte davor («Doing › Ready»). */
  function leafLabel(parentName, name) { return parentName ? `${parentName} › ${name}` : name; }

  /** Bereinigt eine Struktur, wie sie aus einer anderen Datei kommt:
   *  { name, wipMode, columns: [{ name, wipLimit, isDone, isExit?, contract, subs: [{ name, wipLimit, contract }, { … }] }] }.
   *  subs fehlt oder ist leer (eine gewöhnliche Spalte) oder nennt genau zwei Unterstatus. */
  function cleanStructure(structure) {
    const s = structure && typeof structure === 'object' ? structure : {};
    if (!Array.isArray(s.columns)) throw fail('STRUCTURE_INVALID');
    const columns = s.columns.map(c => {
      const name = cleanName(c && c.name);
      if (!name) throw fail('STRUCTURE_INVALID');
      const raw = Array.isArray(c.subs) ? c.subs : [];
      if (raw.length !== 0 && raw.length !== SUB_COUNT) throw fail('STRUCTURE_INVALID');
      const subs = raw.map(x => {
        const subName = cleanName(x && x.name);
        if (!subName) throw fail('STRUCTURE_INVALID');
        return { name: subName, wipLimit: cleanWipLimit(x.wipLimit), contract: cleanContract(x.contract) };
      });
      // Karten liegen in den Unterstatus: eine unterteilte Spalte trägt selbst keinen Vertrag
      const out = { name, wipLimit: cleanWipLimit(c.wipLimit), isDone: !!c.isDone, contract: subs.length ? null : cleanContract(c.contract), subs };
      if (c.color && ACCENTS.includes(c.color)) out.color = c.color; // nur wo gesetzt: ältere Strukturen bleiben, wie sie sind
      if (c.isExit) out.isExit = true; // nur wo gesetzt
      out.isBacklog = !!c.isBacklog;
      return out;
    });
    if (!columns.length) throw fail('STRUCTURE_EMPTY');
    // genau eine Spalte ist die Ideensammlung (Backlog): die erste markierte, sonst (ältere Strukturen) die erste Spalte
    const backlog = Math.max(0, columns.findIndex(c => c.isBacklog));
    columns.forEach((c, i) => { if (i === backlog) c.isBacklog = true; else delete c.isBacklog; });
    return { format: STRUCTURE_FORMAT, name: cleanName(s.name), wipMode: WIP_MODES.includes(s.wipMode) ? s.wipMode : 'warn', columns };
  }

  /** Die Spalten einer Struktur, in denen Karten liegen können, von links nach rechts: gewöhnliche Spalten und die
   *  Unterstatus der unterteilten. [{ label, name, wipLimit, column: <Stelle der Spalte>, sub: <0|1|null> }]. */
  function structureLeaves(structure) {
    const out = [];
    structure.columns.forEach((c, i) => {
      if (c.subs && c.subs.length) c.subs.forEach((x, j) => out.push({ label: leafLabel(c.name, x.name), name: x.name, wipLimit: x.wipLimit, contract: x.contract || null, column: i, sub: j }));
      else out.push({ label: c.name, name: c.name, wipLimit: c.wipLimit, contract: c.contract || null, column: i, sub: null });
    });
    return out;
  }

  /** Vorschlag für die Zuordnung: gleiche Bezeichnung (ohne Gross/Klein), sonst gleicher Name, sonst dieselbe Stelle, sonst
   *  die letzte neue Spalte. existing: [{ id, name, label }] in ihrer Reihenfolge (nur Spalten, die Karten tragen);
   *  ergibt { <id>: <Stelle in structureLeaves(structure)> }. */
  function suggestMapping(existing, structure) {
    const leaves = structureLeaves(structure);
    const labels = leaves.map(l => l.label.toLowerCase());
    const names = leaves.map(l => l.name.toLowerCase());
    const out = {};
    existing.forEach((col, i) => {
      const byLabel = labels.indexOf(String(col.label || col.name).toLowerCase());
      const byName = byLabel >= 0 ? byLabel : names.indexOf(String(col.name).toLowerCase());
      out[col.id] = byName >= 0 ? byName : Math.min(i, leaves.length - 1);
    });
    return out;
  }

  /** Prüft die Zuordnung: jede bestehende Spalte braucht genau eine neue. Gibt sie bereinigt zurück ({ id: Stelle }). */
  function checkMapping(existing, structure, mapping) {
    const m = mapping && typeof mapping === 'object' ? mapping : {};
    const count = structureLeaves(structure).length;
    const out = {};
    for (const col of existing) {
      const raw = m[col.id];
      const target = raw === '' || raw == null ? NaN : Number(raw);
      if (!Number.isInteger(target) || target < 0 || target >= count) {
        throw fail('MAPPING_INCOMPLETE', { spalte: col.label || col.name });
      }
      out[col.id] = target;
    }
    return out;
  }

  /** Was die Übernahme bewirkt, für die Vorschau: je neue Spalte (structureLeaves) die Zahl der Karten und der Zustand ihrer
   *  Limite; bei einem Unterstatus dazu der Zustand der Limite seiner Spalte über beide (parentState).
   *  existing: [{ id, cards: <Zahl> }]. */
  function previewMapping(existing, structure, mapping) {
    const leaves = structureLeaves(structure);
    const counts = leaves.map(() => 0);
    for (const col of existing) {
      const target = Number(mapping[col.id]);
      if (mapping[col.id] !== '' && mapping[col.id] != null && Number.isInteger(target) && counts[target] !== undefined) counts[target] += col.cards || 0;
    }
    const totals = structure.columns.map((c, i) => leaves.reduce((n, l, k) => n + (l.column === i ? counts[k] : 0), 0));
    return leaves.map((l, k) => {
      const parent = structure.columns[l.column];
      return {
        label: l.label, name: l.name, wipLimit: l.wipLimit, cards: counts[k], state: wipState(counts[k], l.wipLimit),
        parentState: l.sub == null ? 'none' : wipState(totals[l.column], parent.wipLimit),
      };
    });
  }

  // ---------- Termine ----------

  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  /** Termin einer Karte: 'JJJJ-MM-TT' oder null (kein Termin). Anderes meldet INVALID_DATE. */
  function cleanDate(value) {
    if (value == null || value === '') return null;
    const m = DATE_RE.exec(String(value).trim());
    if (!m) throw fail('INVALID_DATE');
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) throw fail('INVALID_DATE');
    return m[0];
  }

  /** Das Datum eines Zeitpunkts in der Zeit des Geräts, als 'JJJJ-MM-TT'. */
  function isoDate(date) {
    const d = date || new Date();
    const two = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  }

  function addDays(iso, days) {
    const m = DATE_RE.exec(iso);
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
    return d.toISOString().slice(0, 10);
  }

  const SOON_DAYS = 7;

  /** Wie dringend ein Termin ist: 'none' (kein Termin), 'done' (die Karte liegt in einer Erledigt-Spalte), 'overdue', 'today',
   *  'soon' (in den nächsten sieben Tagen), 'later'. */
  function dueState(due, today, isDone, soonDays) {
    if (!due) return 'none';
    if (isDone) return 'done';
    if (due < today) return 'overdue';
    if (due === today) return 'today';
    return due <= addDays(today, Number.isInteger(soonDays) && soonDays > 0 ? soonDays : SOON_DAYS) ? 'soon' : 'later';
  }

  /** Ganze Tage zwischen zwei Zeitpunkten (ISO), nie negativ. */
  function daysBetween(fromIso, toIso) {
    const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 86400000) : 0;
  }

  /** Eine Zahl von 1 bis max oder null (aus); anderes meldet INVALID_NUMBER. */
  function cleanCount(value, max) {
    if (value == null || value === '') return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > (max || 999)) throw fail('INVALID_NUMBER');
    return n;
  }

  // ---------- Personen ----------

  /** Kürzel einer Person für die Karte: die Anfangsbuchstaben der ersten zwei Wörter, bei einem Wort dessen erste zwei Zeichen. */
  function initials(name) {
    const words = cleanName(name).split(' ').filter(Boolean);
    if (!words.length) return '?';
    const text = words.length === 1 ? [...words[0]].slice(0, 2).join('') : [...words[0]][0] + [...words[1]][0];
    return text.toUpperCase();
  }

  // ---------- Suche und Filter ----------

  const DUE_FILTERS = ['overdue', 'today', 'week', 'has', 'none'];

  /** Bereinigt einen Filter: { q: Suchtext, person: null | 'none' | <id>, due: '' | 'overdue' | 'today' | 'week' | 'has' | 'none',
   *  tag: null | 'none' | <id>, priority: '' | eine Priorität, blocked: nur blockierte Karten }. */
  function cleanFilter(filter) {
    const f = filter && typeof filter === 'object' ? filter : {};
    const person = f.person === 'none' ? 'none' : f.person == null || f.person === '' || !Number.isInteger(Number(f.person)) ? null : Number(f.person);
    const tag = f.tag === 'none' ? 'none' : f.tag == null || f.tag === '' || !Number.isInteger(Number(f.tag)) ? null : Number(f.tag);
    return { q: cleanLine(f.q, 200), person, tag, due: DUE_FILTERS.includes(f.due) ? f.due : '', priority: PRIORITIES.includes(f.priority) ? f.priority : '', blocked: !!f.blocked };
  }

  function filterActive(filter) {
    const f = cleanFilter(filter);
    return !!(f.q || f.person != null || f.tag != null || f.due || f.priority || f.blocked);
  }

  /** Passt die Karte zum Filter? card: { title, description, dueDate, people: [id…] }; ctx: { today, isDone, names: { <id>: Name } }.
   *  Der Suchtext gilt Wort für Wort (alle müssen vorkommen) in Titel, Beschreibung, den Namen der Personen und der Tags
   *  (ctx.tagNames: { <id>: Name }). */
  function matchCard(card, filter, ctx) {
    const f = cleanFilter(filter);
    const c = ctx || {};
    const people = card.people || [];
    if (f.person === 'none' ? people.length > 0 : f.person != null && !people.includes(f.person)) return false;
    const tags = card.tags || [];
    if (f.tag === 'none' ? tags.length > 0 : f.tag != null && !tags.includes(f.tag)) return false;
    if (f.priority && (card.priority || PRIORITY_DEFAULT) !== f.priority) return false;
    if (f.blocked && card.blocked == null) return false;
    if (f.due) {
      const state = dueState(card.dueDate, c.today || isoDate(), !!c.isDone, c.soonDays);
      if (f.due === 'has' ? !card.dueDate : f.due === 'none' ? !!card.dueDate
        : f.due === 'week' ? !['overdue', 'today', 'soon'].includes(state) : state !== f.due) return false;
    }
    if (f.q) {
      const names = people.map(id => (c.names && c.names[id]) || '').join(' ');
      const tagNames = tags.map(id => (c.tagNames && c.tagNames[id]) || '').join(' ');
      const text = `${card.title}\n${card.description || ''}\n${names}\n${tagNames}\n${card.blocked || ''}`.toLowerCase();
      if (!f.q.toLowerCase().split(' ').every(word => text.includes(word))) return false;
    }
    return true;
  }


  // ---------- Zeit: Schätzung und erfasste Arbeit im Format von GitLab ----------
  // Einheiten wie GitLab: mo (Monat = 4 Wochen), w (Woche = 5 Tage), d (Tag = 8 Stunden), h, m. «1d 4h 30m»; ein Minus
  // vorne zieht ab («-30m»). Gespeichert werden Minuten.

  const MINUTES = { mo: 4 * 5 * 8 * 60, w: 5 * 8 * 60, d: 8 * 60, h: 60, m: 1 };
  const DURATION_RE = /^(\d+)(mo|w|d|h|m)$/;
  const TIME_MAX = 100000 * 60; // eine Angabe höchstens so gross (gegen Tippfehler)

  /** Liest die Wörter einer Zeitangabe von vorne: ergibt { minutes, used } (used: so viele Wörter gehören dazu) oder null. */
  function readDuration(words) {
    let sign = 1;
    let i = 0;
    let total = 0;
    let first = words[0] || '';
    if (first === '-') { sign = -1; i = 1; first = words[1] || ''; }
    else if (first.startsWith('-')) { sign = -1; words = [first.slice(1)].concat(words.slice(1)); }
    for (; i < words.length; i++) {
      const m = DURATION_RE.exec(String(words[i]).toLowerCase());
      if (!m) break;
      total += Number(m[1]) * MINUTES[m[2]];
    }
    const start = words[0] === '-' ? 1 : 0;
    if (i === start || total <= 0 || total > TIME_MAX) return null;
    return { minutes: sign * total, used: i };
  }

  /** «1d 4h 30m» → 750; leer → null; sonst INVALID_DURATION. negative: erlaubt ein Minus vorne. */
  function parseDuration(value, options) {
    if (value == null || String(value).trim() === '') return null;
    if (typeof value === 'number') {
      if (!Number.isInteger(value) || value <= 0 || value > TIME_MAX) throw fail('INVALID_DURATION', { angabe: String(value) });
      return value;
    }
    const words = String(value).trim().split(/\s+/);
    const r = readDuration(words);
    if (!r || r.used !== words.length || (r.minutes < 0 && !(options && options.negative))) throw fail('INVALID_DURATION', { angabe: String(value).trim() });
    return r.minutes;
  }

  // ---------- Schlüssel einer Karte ----------
  // Jede Karte hat einen Schlüssel aus dem Kürzel des Boards und ihrer Nummer, etwa «FU-12» (wie bei Jira oder GitLab). Die Nummer
  // vergibt die Datei nie zweimal; das Kürzel lässt sich ändern, ein Link findet die Karte trotzdem (über die Nummer).
  const PREFIX_RE = /^[A-Z][A-Z0-9]{0,5}$/;
  /** Ein Kürzel: 1 bis 6 Zeichen, Buchstaben A–Z und Ziffern, vorne ein Buchstabe; klein geschrieben wird gross. */
  function cleanPrefix(value) {
    const v = String(value == null ? '' : value).trim().toUpperCase();
    if (!PREFIX_RE.test(v)) throw fail('INVALID_PREFIX');
    return v;
  }
  /** Ein Kürzel aus dem Namen eines Boards: die Anfangsbuchstaben der Wörter (2 bis 4), sonst die ersten drei Buchstaben, sonst «K». */
  function prefixFromName(name) {
    const plain = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9\s]/g, ' ');
    const words = plain.split(/\s+/).filter(w => /^[A-Z]/.test(w));
    if (words.length >= 2) return words.slice(0, 4).map(w => w[0]).join('');
    if (words.length === 1) return words[0].replace(/[^A-Z0-9]/g, '').slice(0, 3);
    return 'K';
  }
  const cardKey = (prefix, id) => `${prefix}-${id}`;
  /** Die Nummer aus einem Schlüssel («FU-12», «fu-12», «#12», «12»); sonst null. Das Kürzel zählt nicht. */
  function cardNumber(text) {
    const m = /^\s*(?:[A-Za-z][A-Za-z0-9]{0,5}-|#)?(\d{1,9})\s*$/.exec(String(text == null ? '' : text));
    return m ? Number(m[1]) : null;
  }

  /** 750 → «1d 4h 30m» (Wochen, Tage, Stunden, Minuten wie GitLab; ohne Monate). 0 → «0m». */
  function formatDuration(minutes) {
    let n = Math.abs(Math.round(Number(minutes) || 0));
    if (!n) return '0m';
    const out = [];
    for (const [unit, size] of [['w', MINUTES.w], ['d', MINUTES.d], ['h', MINUTES.h], ['m', 1]]) {
      const k = Math.floor(n / size);
      if (k) { out.push(k + unit); n -= k * size; }
    }
    return (minutes < 0 ? '-' : '') + out.join(' ');
  }

  /** Befehle in einem Kommentar, je eine Zeile (wie die «quick actions» von GitLab):
   *    /protocol 1h 30m [JJJJ-MM-TT] [Beschreibung]   Arbeit erfassen (auch /spend, /spend_time; Minus zieht ab)
   *    /estimate 1d 4h                                Schätzung setzen, ersetzt die alte (auch /estimate_time)
   *    /remove_estimate                               Schätzung entfernen
   *    /remove_time_spent                             alle erfasste Zeit entfernen
   *  Ergibt { body: der übrige Text, commands: [{ kind: 'spend' | 'estimate' | 'remove_estimate' | 'remove_spent', minutes,
   *  spentOn, note, line }] }. Eine Zeile, die mit einem dieser Befehle beginnt und nicht passt, ergibt INVALID_COMMAND.
   *  today: Datum JJJJ-MM-TT für «nicht in der Zukunft». */
  const SPEND = ['/protocol', '/spend', '/spend_time'];
  const ESTIMATE = ['/estimate', '/estimate_time'];
  function parseCommands(text, today) {
    const body = [];
    const commands = [];
    for (const raw of String(text == null ? '' : text).split(/\r?\n/)) {
      const line = raw.trim();
      const word = (/^\/[a-z_]+/i.exec(line) || [''])[0].toLowerCase();
      const rest = line.slice(word.length).trim();
      const words = rest ? rest.split(/\s+/) : [];
      const bad = () => fail('INVALID_COMMAND', { zeile: line });
      if (SPEND.includes(word)) {
        const d = readDuration(words);
        if (!d) throw bad();
        let spentOn = null;
        let at = d.used;
        if (words[at] && DATE_RE.test(words[at])) {
          spentOn = cleanDate(words[at]);
          if (today && spentOn > today) throw fail('TIME_FUTURE', { datum: spentOn });
          at++;
        }
        commands.push({ kind: 'spend', minutes: d.minutes, spentOn, note: cleanLine(words.slice(at).join(' '), 300), line });
      } else if (ESTIMATE.includes(word)) {
        const d = readDuration(words);
        if (!d || d.minutes < 0 || d.used !== words.length) throw bad();
        commands.push({ kind: 'estimate', minutes: d.minutes, line });
      } else if (word === '/remove_estimate' || word === '/remove_time_spent') {
        if (words.length) throw bad();
        commands.push({ kind: word === '/remove_estimate' ? 'remove_estimate' : 'remove_spent', line });
      } else {
        body.push(raw);
      }
    }
    return { body: body.join('\n').replace(/^\s+|\s+$/g, ''), commands };
  }

  global.FollowUpRules = {
    SOON_DAYS, DUE_FILTERS, cleanDate, isoDate, addDays, dueState, initials, cleanFilter, filterActive, matchCard,
    WIP_MODES, NAME_MAX, TITLE_MAX, STRUCTURE_FORMAT, SUB_COUNT,
    CONTRACT_RULES, RULE_NUMBERS, CONFIRM_MAX, CONFIRM_TEXT_MAX, ruleName,
    cleanPrefix, prefixFromName, cardKey, cardNumber,
    PRIORITIES, PRIORITY_DEFAULT, priorityRank, cleanPriority, ACCENTS, CARD_COLORS, CARD_COLOR_MODES, ACCENT_TO_CARD, PRIORITY_COLOR, cleanColor, cardColor,
    daysBetween, cleanCount, MINUTES, parseDuration, formatDuration, parseCommands,
    fail, cleanName, cleanTitle, cleanWipLimit, wipState, wipAllows, leafLabel,
    checklist, checklistItems, setChecklistItem, cleanContract, checkContract,
    cleanStructure, structureLeaves, suggestMapping, checkMapping, previewMapping,
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- packages/core/colors.js ---- */
/* FollowUp – Farben, ohne Dokument: die Werte der hellen und der dunklen Fassung, die Farben der Karten, Kontrast, und die Prüfung
   und das Stylesheet eines Themes. Die Oberfläche (packages/ui/theme.js) setzt die Texte ein; die Tests rechnen hier nach, dass
   alles lesbar bleibt.

   Grundsatz: Farbe trägt nie allein die Bedeutung und nimmt dem Text nie den Kontrast. Karten bekommen eine zarte Füllung (die 16
   Hervorhebungsfarben des Editors, je hell und dunkel), der Text behält seine Farbe; ein Theme wird nur angenommen, wenn seine
   Farben die Mindestkontraste halten (WCAG AA: 4.5 für Text, 3 für blasse Angaben und Zeichen). */
(function (global) {
  'use strict';

  const R = global.FollowUpRules;
  const SCHEMES = ['light', 'dark'];

  /** Die Farben des Kerns (vendor/nonotes/packages/ui/app.css), je Fassung: gebraucht, wenn die Seite eine Fassung erzwingt
   *  (Hell oder Dunkel statt «wie das System»), denn das Stylesheet des Kerns kennt nur die Abfrage des Systems. */
  const BASE = {
    light: { bg: '#f4f5f7', panel: '#ffffff', text: '#1c1e22', muted: '#6b7280', border: '#e2e5ea', accent: '#2563eb', 'accent-contrast': '#ffffff',
      'accent-ink': '#2563eb', danger: '#b4350f', ok: '#15803d', warn: '#b45309', hover: '#eef1f5', active: '#e3ecfd',
      shadow: '0 1px 2px rgba(0, 0, 0, .06), 0 10px 28px rgba(0, 0, 0, .08)' },
    dark: { bg: '#101216', panel: '#171a20', text: '#e7e9ee', muted: '#98a2b3', border: '#262b34', accent: '#6ea8fe', 'accent-contrast': '#0b1220',
      'accent-ink': '#6ea8fe', danger: '#fb923c', ok: '#4ade80', warn: '#fbbf24', hover: '#1e232c', active: '#1d2a45',
      shadow: '0 1px 2px rgba(0, 0, 0, .4), 0 10px 28px rgba(0, 0, 0, .5)' },
  };

  /** Füllung der Karten je Farbe: [hell, dunkel] (die Werte der Hervorhebungen aus nonotes-editor, DESIGN.md §4d). */
  const CARD_FILLS = {
    rot: ['#fad6d6', '#421f1f'], orange: ['#fde4d3', '#442c1d'], bernstein: ['#fdeed3', '#44361d'], gelb: ['#fdf6d3', '#443e1d'],
    limette: ['#eef9d7', '#364120'], gruen: ['#daf6df', '#233e28'], smaragd: ['#d8f8eb', '#214033'], tuerkis: ['#d8f8f5', '#21403d'],
    cyan: ['#d6f5fa', '#1f3d42'], himmelblau: ['#d5edfc', '#1e3543'], blau: ['#d6e2fa', '#1f2b42'], indigo: ['#d9d9f7', '#22223f'],
    violett: ['#e4d8f8', '#2c2140'], purpur: ['#f0d9f7', '#37223f'], pink: ['#f9d7e8', '#412030'], grau: ['#e6e7ea', '#2f3032'],
  };
  const cardFill = (color, scheme) => (CARD_FILLS[color] ? CARD_FILLS[color][scheme === 'dark' ? 1 : 0] : null);
  /** Anteil der Textfarbe in den blassen Angaben einer farbigen Karte (Termin, Auszug): dunkler als --muted, damit sie lesbar bleiben. */
  const CARD_MUTED_MIX = 0.78;

  // ---------- Rechnen mit Farben ----------

  const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  function rgb(hex) {
    const h = hex.length === 4 ? hex.slice(1).split('').map(c => c + c).join('') : hex.slice(1);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  const toHex = parts => '#' + parts.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  /** Mischt zwei Farben: share ist der Anteil der ersten (wie color-mix in srgb). */
  function mix(a, b, share) {
    const x = rgb(a);
    const y = rgb(b);
    return toHex(x.map((v, i) => v * share + y[i] * (1 - share)));
  }
  function luminance(hex) {
    const [r, g, b] = rgb(hex).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  /** Kontrast zweier Farben nach WCAG (1 bis 21). */
  function contrast(a, b) {
    const x = luminance(a);
    const y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  // ---------- Themes ----------

  /** Farben, die ein Theme setzen darf (Namen wie die CSS-Variablen der Seite). bg, panel und text braucht es immer. */
  const THEME_COLORS = ['bg', 'panel', 'text', 'muted', 'border', 'hover', 'active', 'accent', 'accent-contrast', 'accent-ink', 'danger', 'ok', 'warn', 'column'];
  const BACKGROUND_MAX = 6000;
  const TEXT_MIN = 4.5;  // Text auf Fläche, Hintergrund, Spalte und Karten
  const FAINT_MIN = 3;   // blasse Angaben, Zeichen, Farbe als Schrift

  /** Die Farben eines Themes mit allem, was es nicht selbst setzt: aus seinen eigenen abgeleitet oder aus der Fassung des Kerns. */
  function themeColors(theme) {
    const c = Object.assign({}, theme.colors);
    const base = BASE[theme.scheme];
    if (!c.muted) c.muted = mix(c.text, c.panel, 0.68);
    if (!c.border) c.border = mix(c.text, c.panel, 0.14);
    if (!c.hover) c.hover = mix(c.text, c.panel, 0.07);
    if (!c.accent) c.accent = base.accent;
    if (!c['accent-contrast']) c['accent-contrast'] = contrast('#ffffff', c.accent) >= contrast('#111111', c.accent) ? '#ffffff' : '#111111';
    if (!c['accent-ink']) c['accent-ink'] = c.accent;
    if (!c.active) c.active = mix(c.accent, c.panel, 0.16);
    if (!c.column) c.column = mix(c.panel, c.bg, 0.72);
    for (const key of ['danger', 'ok', 'warn']) if (!c[key]) c[key] = base[key];
    return c;
  }

  /** Prüft ein Theme: { id, name, names?, scheme: 'light' | 'dark', colors: { bg, panel, text, … }, background? }.
   *  Ergibt null (in Ordnung) oder den Grund auf Englisch (für die Autorin der Erweiterung; die Oberfläche zeigt ihn an).
   *  Farben sind Hex-Werte, damit sich der Kontrast nachrechnen lässt; background ist ein CSS-Hintergrund aus Verläufen
   *  und eingebetteten SVG-Bildern (data:image/svg+xml, die Zeichen < und > als %3C und %3E) – nie eine Adresse im Netz. */
  function validateTheme(theme) {
    if (!theme || typeof theme !== 'object') return 'a theme must be an object';
    if (typeof theme.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(theme.id)) return 'id is missing or invalid (a-z, 0-9, hyphen)';
    if (typeof theme.name !== 'string' || !theme.name.trim()) return 'name is missing';
    if (!SCHEMES.includes(theme.scheme)) return 'scheme must be "light" or "dark"';
    const colors = theme.colors;
    if (!colors || typeof colors !== 'object') return 'colors must be an object';
    for (const [key, value] of Object.entries(colors)) {
      if (!THEME_COLORS.includes(key)) return `colors.${key}: unknown colour (allowed: ${THEME_COLORS.join(', ')})`;
      if (typeof value !== 'string' || !HEX_RE.test(value)) return `colors.${key}: must be a hex colour like #1c1e22`;
    }
    for (const key of ['bg', 'panel', 'text']) if (!colors[key]) return `colors.${key} is required`;
    if (theme.background != null) {
      const b = theme.background;
      if (typeof b !== 'string' || b.length > BACKGROUND_MAX) return `background must be text of at most ${BACKGROUND_MAX} characters`;
      if (/[{}<>;\\]|@import|expression\s*\(/i.test(b)) return 'background contains characters that are not allowed ({ } < > ; \\)';
      for (const m of b.matchAll(/url\(\s*(['"]?)([^'")]*)/gi)) {
        if (/^(?:#|%23)[\w-]+$/.test(m[2])) continue; // im eingebetteten SVG: ein Verweis auf ein eigenes Element (Filter, Verlauf), keine Adresse
        if (!/^data:image\/svg\+xml[,;]/i.test(m[2])) return 'background may only embed images as url("data:image/svg+xml,…"), never an address';
      }
    }
    const c = themeColors(theme);
    const need = (a, b, min, what) => (contrast(a, b) >= min ? null : `not readable: ${what} has contrast ${contrast(a, b).toFixed(2)}, needs ${min}`);
    const checks = [
      need(c.text, c.panel, TEXT_MIN, 'text on panel'), need(c.text, c.bg, TEXT_MIN, 'text on bg'), need(c.text, c.column, TEXT_MIN, 'text on column'),
      need(c.muted, c.panel, FAINT_MIN, 'muted on panel'), need(c.muted, c.column, FAINT_MIN, 'muted on column'),
      need(c['accent-contrast'], c.accent, TEXT_MIN, 'accent-contrast on accent'), need(c['accent-ink'], c.panel, FAINT_MIN, 'accent-ink on panel'),
      need(c.danger, c.panel, FAINT_MIN, 'danger on panel'),
    ];
    for (const color of R.CARD_COLORS) checks.push(need(c.text, cardFill(color, theme.scheme), TEXT_MIN, `text on a ${color} card`));
    return checks.find(Boolean) || null;
  }

  const block = (selector, vars) => `${selector} { ${Object.entries(vars).map(([k, v]) => `--${k}: ${v};`).join(' ')} }\n`;
  const root = scheme => `:root[data-theme="${scheme}"]`;

  /** Stylesheet der Grundfarben für die erzwungene Fassung, der Farben von Spalten und Bahnen ([data-color]) und der Karten
   *  ([data-card-color]), je für hell und dunkel. palette: NoNotesPalette (die acht Hauptfarben). */
  function baseCss(palette) {
    let out = '';
    for (const scheme of SCHEMES) {
      out += block(root(scheme), Object.assign({}, BASE[scheme], { 'col-bg': mix(BASE[scheme].panel, BASE[scheme].bg, 0.55) }));
      for (const id of R.ACCENTS) {
        const v = palette[scheme](id);
        out += block(`${root(scheme)} [data-color="${id}"]`, { 'c-accent': v.accent, 'c-ink': v.ink, 'c-tint': v.tint });
      }
      for (const color of R.CARD_COLORS) {
        out += block(`${root(scheme)} [data-card-color="${color}"]`, { 'card-fill': cardFill(color, scheme) });
        out += block(`${root(scheme)} .md-hl-${color}`, { hl: cardFill(color, scheme) }); // die Hervorhebungen des Editors folgen der Fassung der Seite
      }
      out += block(`${root(scheme)} .md-hl-gelb.md-hl-default`, { hl: scheme === 'dark' ? '#6b5a0c' : '#fff08a' });
    }
    return out;
  }

  /** Stylesheet der Hauptfarbe eines Boards (für beide Fassungen). Für die Vorgabe leer. */
  function accentCss(id, palette) {
    if (!R.ACCENTS.includes(id) || id === R.ACCENTS[0]) return '';
    return SCHEMES.map(scheme => {
      const v = palette[scheme](id);
      return block(root(scheme), { accent: v.accent, 'accent-contrast': v.contrast, 'accent-ink': v.ink, active: v.tint });
    }).join('');
  }

  /** Stylesheet eines geprüften Themes: seine Farben in seiner Fassung und sein Hintergrund hinter dem Board. */
  function themeCss(theme) {
    const c = themeColors(theme);
    const vars = {};
    for (const key of THEME_COLORS) if (key !== 'column') vars[key] = c[key];
    vars['col-bg'] = c.column;
    let out = block(root(theme.scheme), vars);
    if (theme.background) out += `${root(theme.scheme)} .board { background: ${theme.background}; }\n`;
    return out;
  }

  global.FollowUpColors = { SCHEMES, BASE, CARD_FILLS, CARD_MUTED_MIX, THEME_COLORS, TEXT_MIN, FAINT_MIN, cardFill, mix, contrast, themeColors, validateTheme, baseCss, accentCss, themeCss };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- packages/core/templates.js ---- */
/* FollowUp – Hilfen zum Bau des eigenen Kanbans, ohne Datenbank und ohne Oberfläche:
   - mitgelieferte Strukturen (list): von der Todo-Liste bis zum Board mit Puffern, Limiten und Verträgen;
   - der Board-Check (review): Hinweise zu einem Board, wie es ist (fehlende Limiten, überfüllte Spalten, kein Abschluss …).
   Die Texte sind deutsch (Schlüssel) und werden beim Aufruf übersetzt. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const N_ = I18n.N_;
  const R = global.FollowUpRules;

  const col = (name, more) => Object.assign({ name, wipLimit: null, isDone: false, contract: null, subs: [] }, more || {});
  const sub = (name, more) => Object.assign({ name, wipLimit: null, contract: null }, more || {});

  /** Jede Struktur: id, name, description (wofür sie taugt), build(t) → Spalten in der Sprache der Oberfläche. */
  const TEMPLATES = [
    {
      id: 'todo', name: N_('Todo-Liste'),
      description: N_('Zwei Spalten: was offen ist und was erledigt ist. Der einfachste Anfang.'),
      build: t => [col(t('Offen')), col(t('Erledigt'), { isDone: true })],
    },
    {
      id: 'simple', name: N_('Einfaches Kanban'),
      description: N_('Drei Spalten mit einer Limite für das, was gleichzeitig in Arbeit ist.'),
      build: t => [col(t('Zu erledigen')), col(t('In Arbeit'), { wipLimit: 3 }), col(t('Erledigt'), { isDone: true })],
    },
    {
      id: 'personal', name: N_('Persönliche Planung'),
      description: N_('Vom Vorrat über die Woche zum Tag: wenig für heute, damit es fertig wird.'),
      build: t => [col(t('Irgendwann')), col(t('Diese Woche'), { wipLimit: 7 }), col(t('Heute'), { wipLimit: 3 }), col(t('Erledigt'), { isDone: true })],
    },
    {
      id: 'flow', name: N_('Kanban mit Puffer und Verträgen'),
      description: N_('Für ein Team: ein begrenzter Vorrat «Bereit», Arbeit mit Übergabe an die Abnahme, Verträge für Eintritt und Abschluss.'),
      build: t => [
        col(t('Backlog')),
        col(t('Bereit'), { wipLimit: 5, contract: { rules: ['description'], confirm: [t('Klein genug für wenige Tage')] } }),
        col(t('Umsetzung'), { wipLimit: 4, subs: [sub(t('In Arbeit')), sub(t('Bereit zur Abnahme'), { contract: { rules: ['checklist_done'], confirm: [] } })] }),
        col(t('Abnahme'), { wipLimit: 2 }),
        col(t('Erledigt'), { isDone: true, contract: { rules: [], confirm: [t('Abgenommen')] } }),
      ],
    },
    {
      id: 'software', name: N_('Software-Entwicklung'),
      description: N_('Analyse, Entwicklung und Test, je mit einem Puffer «Bereit» für die nächste Stufe, mit Definition of Ready und Definition of Done.'),
      build: t => [
        col(t('Backlog')),
        col(t('Analyse'), { wipLimit: 3, subs: [sub(t('In Arbeit'), { contract: { rules: ['description'], confirm: [] } }), sub(t('Bereit'), { contract: { rules: ['checklist'], confirm: [t('Akzeptanzkriterien sind beschrieben')] } })] }),
        col(t('Entwicklung'), { wipLimit: 4, subs: [sub(t('In Arbeit')), sub(t('Bereit'), { contract: { rules: [], confirm: [t('Code ist reviewt'), t('Automatische Tests sind grün')] } })] }),
        col(t('Test'), { wipLimit: 3 }),
        col(t('Ausgeliefert'), { isDone: true, contract: { rules: ['checklist_done'], confirm: [t('Abgenommen')] } }),
      ],
    },
  ];

  /** Die mitgelieferten Strukturen: [{ id, name, description, structure }] in der Sprache der Oberfläche. */
  function list() {
    return TEMPLATES.map(x => ({
      id: x.id, name: I18n.t(x.name), description: I18n.t(x.description), // i18n-dynamic
      structure: R.cleanStructure({ name: I18n.t(x.name), wipMode: 'warn', columns: x.build(I18n.t) }), // i18n-dynamic
    }));
  }

  function get(id) { return list().find(x => x.id === id) || null; }

  // ---------- Board-Check ----------

  const LONG_COLUMN = 12; // ab so vielen Karten ohne Limite lohnt sich eine
  const MANY_COLUMNS = 8;

  /** Hinweise zu einem Board (aus getBoard): [{ level: 'warn' | 'tip' | 'ok', code, text }]. Reine Funktion. */
  function review(board) {
    const t = I18n.t;
    const out = [];
    const add = (level, code, text) => out.push({ level, code, text });
    const columns = board.columns;
    const lanes = columns.flatMap(c => (c.subs.length ? c.subs.map(s => Object.assign({}, s, { label: R.leafLabel(c.name, s.name) })) : [Object.assign({}, c, { label: c.name })]));
    if (!columns.length) {
      add('tip', 'EMPTY', t('Das Board hat noch keine Spalten. Beginne mit einer mitgelieferten Struktur und passe sie an.'));
      return out;
    }
    for (const c of [...columns.filter(x => x.subs.length), ...lanes]) {
      if (c.wipState === 'over') add('warn', 'OVER', t('«{spalte}» ist über der WIP-Limite ({n} von {limite}). Erst abschliessen, dann Neues beginnen.', { spalte: c.label || c.name, n: c.count, limite: c.wipLimit }));
    }
    const last = columns[columns.length - 1];
    const done = columns.filter(c => c.isDone);
    if (!done.length) add('tip', 'NO_DONE', t('Keine Spalte ist als «Erledigt-Spalte» markiert. Markiere die letzte Spalte, damit klar ist, wo die Arbeit endet.'));
    else if (!last.isDone) add('tip', 'DONE_NOT_LAST', t('Die Erledigt-Spalte «{spalte}» steht nicht am Schluss. Ein Board liest sich von links (offen) nach rechts (erledigt).', { spalte: done[0].name }));
    const middle = columns.filter((c, i) => i > 0 && !c.isDone);
    const unlimited = middle.filter(c => c.wipLimit == null && !(c.subs.length && c.subs.every(s => s.wipLimit != null)));
    if (middle.length && unlimited.length === middle.length) {
      add('tip', 'NO_WIP', t('Keine Spalte zwischen Vorrat und Abschluss hat eine WIP-Limite. Eine Limite für die Arbeit, die gleichzeitig läuft, ist der Kern von Kanban.'));
    } else {
      for (const c of unlimited) if (c.count >= LONG_COLUMN) add('tip', 'LONG', t('«{spalte}» hat {n} Karten und keine Limite. Eine Limite hält die Spalte überschaubar.', { spalte: c.name, n: c.count }));
    }
    if (columns.length === 2 && columns[0].count >= LONG_COLUMN) add('tip', 'ADD_DOING', t('Die Liste wird lang. Eine Spalte «In Arbeit» mit einer Limite zeigt, woran gerade gearbeitet wird.'));
    if (columns.length > MANY_COLUMNS) add('tip', 'MANY', t('Das Board hat {n} Spalten. Prüfe, ob sich Schritte zusammenlegen oder als Unterstatus einer Spalte führen lassen.', { n: columns.length }));
    if (columns.length >= 4 && !columns.some(c => c.subs.length)) add('tip', 'SPLIT', t('Wartet Arbeit zwischen zwei Schritten? Unterteile eine Spalte in «In Arbeit» und «Bereit», damit man sieht, was auf den nächsten Schritt wartet.'));
    if (columns.length >= 3 && !lanes.some(l => l.contract)) add('tip', 'NO_CONTRACT', t('Keine Spalte hat einen Vertrag. Ein Vertrag hält fest, was eine Karte erfüllen muss, um in eine Spalte zu kommen (Definition of Ready, Definition of Done).'));
    const names = columns.map(c => c.name.toLowerCase());
    const twice = columns.find((c, i) => names.indexOf(c.name.toLowerCase()) !== i);
    if (twice) add('warn', 'DUPLICATE', t('Der Name «{spalte}» kommt mehrmals vor. Eindeutige Namen vermeiden Missverständnisse.', { spalte: twice.name }));
    if (!out.length) add('ok', 'FINE', t('Nichts aufgefallen: Limiten, Abschluss und Verträge sind gesetzt.'));
    return out;
  }

  global.FollowUpTemplates = { list, get, review };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- packages/core/export.js ---- */
/* FollowUp – Export eines Boards als Text, ohne Datenbank und ohne Oberfläche: Markdown (lesbar, mit Beschreibungen) und CSV
   (eine Zeile je Karte, für Tabellenprogramme); dazu das Lesen einer CSV für den Import (fromCsv) und eine Beispiel-CSV. Beide nehmen das Board aus getBoard(); cards(board) ist die flache Liste
   dahinter (auch für den Druck). Die Beschriftungen folgen der Sprache der Oberfläche. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const R = global.FollowUpRules;

  /** Ein Datum 'JJJJ-MM-TT' in der Schreibweise der Sprache. */
  function formatDate(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(I18n.locale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  }

  /** Alle Karten des Boards von links nach rechts, je Spalte von oben nach unten:
   *  [{ card, column, sub, lane (Bezeichnung «Spalte › Unterstatus»), isDone, swimlane (Name oder ''), people: [Name…], tags: [Name…] }]. */
  function cards(board) {
    const names = new Map(board.people.map(p => [p.id, p.name]));
    const tagNames = new Map((board.tags || []).map(x => [x.id, x.name]));
    const lanes = new Map(board.swimlanesOn === false ? [] : board.swimlanes.map(s => [s.id, s.name])); // ausgeschaltete Bahnen stehen nicht im Export
    const out = [];
    for (const col of board.columns) {
      for (const lane of (col.subs.length ? col.subs : [col])) {
        for (const card of lane.cards) {
          out.push({ card, column: col.name, sub: lane === col ? '' : lane.name, lane: lane === col ? col.name : R.leafLabel(col.name, lane.name), isDone: col.isDone,
            swimlane: card.swimlaneId == null ? '' : lanes.get(card.swimlaneId) || '', people: card.people.map(id => names.get(id)).filter(Boolean), tags: (card.tags || []).map(id => tagNames.get(id)).filter(Boolean) });
        }
      }
    }
    return out;
  }

  /** Name einer Priorität in der Sprache der Oberfläche. */
  function priorityName(id) {
    const t = I18n.t;
    return ({ critical: t('Kritisch'), high: t('Hoch'), normal: t('Normal'), low: t('Niedrig') })[id] || id;
  }

  /** Die Angaben einer Karte in einer Zeile: Priorität, Blockiert, Termin, Personen, Bahn, Checkliste (nur was es gibt). */
  function metaLine(entry) {
    const t = I18n.t;
    const parts = [];
    if (entry.card.priority && entry.card.priority !== R.PRIORITY_DEFAULT) parts.push(t('Priorität: {prioritaet}', { prioritaet: priorityName(entry.card.priority) }));
    if (entry.card.blocked != null) parts.push(entry.card.blocked ? t('Blockiert: {grund}', { grund: entry.card.blocked }) : t('Blockiert'));
    if (entry.card.dueDate) parts.push(t('Termin {datum}', { datum: formatDate(entry.card.dueDate) }));
    if (entry.people.length) parts.push(t('Personen: {namen}', { namen: entry.people.join(', ') }));
    if (entry.tags.length) parts.push(t('Tags: {namen}', { namen: entry.tags.join(', ') }));
    if (entry.swimlane) parts.push(t('Bahn: {bahn}', { bahn: entry.swimlane }));
    if (entry.card.estimate != null || entry.card.spent) parts.push(entry.card.estimate != null ? t('Erfasst {erfasst} von {schaetzung}', { erfasst: R.formatDuration(entry.card.spent || 0), schaetzung: R.formatDuration(entry.card.estimate) }) : t('Erfasst {erfasst}', { erfasst: R.formatDuration(entry.card.spent || 0) }));
    if (entry.card.checklist.total) parts.push(t('Checkliste: {erledigt} von {alle} erledigt', { erledigt: entry.card.checklist.done, alle: entry.card.checklist.total }));
    return parts.join(' · ');
  }

  /** Das Board als Markdown: je Spalte ein Abschnitt, je Unterstatus ein Unterabschnitt, je Karte Titel, Angaben, Beschreibung. */
  function toMarkdown(board) {
    const t = I18n.t;
    const all = cards(board);
    const out = [`# ${board.name || t('Unbenanntes Board')}`, ''];
    const limit = c => (c.wipLimit == null ? '' : ' ' + t('(höchstens {n})', { n: c.wipLimit }));
    const writeLane = (lane, label, level) => {
      const mine = all.filter(e => e.lane === label);
      if (!mine.length) { out.push(`_${t('Keine Karten.')}_`, ''); return; }
      for (const e of mine) {
        out.push(`${'#'.repeat(level)} ${e.card.title}`, '');
        const meta = metaLine(e);
        if (meta) out.push(`_${meta}_`, '');
        if (e.card.description.trim()) out.push(e.card.description.trim(), '');
      }
      void lane;
    };
    for (const col of board.columns) {
      out.push(`## ${col.name}${limit(col)}`, '');
      if (col.subs.length) {
        for (const sub of col.subs) {
          out.push(`### ${sub.name}${limit(sub)}`, '');
          writeLane(sub, R.leafLabel(col.name, sub.name), 4);
        }
      } else writeLane(col, col.name, 3);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  }

  function csvField(value) {
    const s = String(value == null ? '' : value);
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** Das Board als CSV: eine Zeile je Karte, Strichpunkt als Trennzeichen (so öffnet es Excel in der Schweiz und in Deutschland
   *  direkt), Datumsangaben als JJJJ-MM-TT, davor die Marke für UTF-8. */
  function toCsv(board) {
    const t = I18n.t;
    const head = [t('Karte'), t('Spalte'), t('Unterstatus'), t('Bahn'), t('Priorität'), t('Blockiert'), t('Termin'), t('Personen'), t('Tags'), t('Checkliste erledigt'), t('Checkliste Punkte'),
      t('Beschreibung'), t('Angelegt'), t('Geändert'), t('Begonnen'), t('Abgeschlossen'), t('Schätzung (Minuten)'), t('Erfasst (Minuten)'), 'ID'];
    const rows = cards(board).map(e => [e.card.title, e.column, e.sub, e.swimlane, priorityName(e.card.priority), e.card.blocked == null ? '' : (e.card.blocked || t('Ja')), e.card.dueDate || '', e.people.join(', '), e.tags.join(', '),
      e.card.checklist.total ? e.card.checklist.done : '', e.card.checklist.total || '', e.card.description, e.card.createdAt, e.card.updatedAt, e.card.startedAt || '', e.card.finishedAt || '', e.card.estimate != null ? e.card.estimate : '', e.card.spent || '', cardKey(board, e.card.id)]);
    return '﻿' + [head].concat(rows).map(r => r.map(csvField).join(';')).join('\r\n') + '\r\n';
  }

  /** Die Kennung einer Karte in der CSV: der Anfang der Kennung des Boards und die Nummer der Karte («3f2a9c1b-12»). Nur eine
   *  Zeile mit der Kennung dieses Boards ändert beim Import eine bestehende Karte. */
  const boardPrefix = board => String(board.id || '').replace(/[^0-9a-z]/gi, '').slice(0, 8).toLowerCase();
  const cardKey = (board, id) => `${boardPrefix(board)}-${id}`;

  /** Eine CSV-Datei in Zeilen und Felder: Anführungszeichen, Zeilenumbrüche in Feldern, Strichpunkt, Komma oder Tab (aus der
   *  ersten Zeile erkannt), die Marke für UTF-8. Ergibt [{ line (Zeile in der Datei, ab 1), fields: [Text…] }]. */
  function parseCsv(text) {
    const src = String(text == null ? '' : text).replace(/^﻿/, '');
    const firstLine = src.split(/\r?\n/, 1)[0] || '';
    const outside = firstLine.replace(/"[^"]*"/g, '');
    const counts = [';', ',', '\t'].map(d => [d, outside.split(d).length - 1]).sort((a, b) => b[1] - a[1]);
    const sep = counts[0][1] > 0 ? counts[0][0] : ';';
    const out = [];
    let fields = [];
    let field = '';
    let quoted = false;
    let line = 1;
    let start = 1;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (quoted) {
        if (ch === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
        else { if (ch === '\n') line++; field += ch; }
      } else if (ch === '"' && field === '') quoted = true;
      else if (ch === sep) { fields.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        fields.push(field); out.push({ line: start, fields }); fields = []; field = ''; line++; start = line;
      } else field += ch;
    }
    if (field !== '' || fields.length) { fields.push(field); out.push({ line: start, fields }); }
    return out.filter(r => r.fields.some(f => f.trim() !== ''));
  }

  // Welche Überschrift welches Feld meint: deutsch, in der Sprache der Oberfläche und ein paar gängige Namen
  const HEADERS = {
    title: ['Karte', 'Titel', 'Title', 'Card'], column: ['Spalte', 'Column', 'Status'], sub: ['Unterstatus', 'Sub-status'], swimlane: ['Bahn', 'Swimlane'],
    priority: ['Priorität', 'Priority'], blocked: ['Blockiert', 'Blocked'], dueDate: ['Termin', 'Due date', 'Fällig'], people: ['Personen', 'People', 'Person'],
    tags: ['Tags', 'Tag'], description: ['Beschreibung', 'Description'], estimate: ['Schätzung (Minuten)', 'Schätzung', 'Estimate (minutes)', 'Estimate'], id: ['ID'],
  };
  const norm = v => String(v == null ? '' : v).trim().toLocaleLowerCase();
  function headerField(name) {
    const want = norm(name);
    for (const [field, labels] of Object.entries(HEADERS)) {
      if (labels.some(l => norm(l) === want || norm(I18n.t(l)) === want)) return field;
    }
    return null;
  }

  /** Eine Priorität aus der Tabelle: Name (deutsch oder in der Sprache der Oberfläche) oder Kennung; leer = Normal. */
  function readPriority(value) {
    const v = norm(value);
    if (!v) return R.PRIORITY_DEFAULT;
    const hit = R.PRIORITIES.find(id => v === id || v === norm(priorityName(id)) || v === norm({ critical: 'Kritisch', high: 'Hoch', normal: 'Normal', low: 'Niedrig' }[id]));
    if (!hit) throw R.fail('INVALID_PRIORITY');
    return hit;
  }
  /** Ein Termin: JJJJ-MM-TT oder TT.MM.JJJJ; leer = keiner. */
  function readDate(value) {
    const v = String(value || '').trim();
    if (!v) return null;
    const ch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v);
    return R.cleanDate(ch ? `${ch[3]}-${ch[2].padStart(2, '0')}-${ch[1].padStart(2, '0')}` : v);
  }
  const YES = ['ja', 'yes', 'x', 'true', '1', 'oui', 'sì'];
  const readList = value => String(value || '').split(/[,;]/).map(x => x.trim()).filter(Boolean);

  /** Eine CSV für den Import ins Board board (aus getBoard): Überschriften in der ersten Zeile, Feldnamen wie im Export.
   *  Ergibt { rows (für importCards), fields (erkannte Felder), ignored (unbekannte Überschriften), errors: [{ line, code, params }] }.
   *  Eine Spalte, die in der Datei fehlt, bleibt bei bestehenden Karten unverändert. Eine ID gilt nur, wenn sie von diesem Board
   *  stammt und die Karte noch besteht; sonst wird die Zeile eine neue Karte. */
  function fromCsv(text, board) {
    const table = parseCsv(text);
    const result = { rows: [], fields: [], ignored: [], errors: [] };
    if (!table.length) { result.errors.push({ line: null, code: 'CSV_EMPTY', params: null }); return result; }
    const head = table[0].fields.map(headerField);
    table[0].fields.forEach((name, i) => { if (!head[i] && name.trim()) result.ignored.push(name.trim()); });
    result.fields = [...new Set(head.filter(Boolean))];
    if (!head.includes('title')) { result.errors.push({ line: table[0].line, code: 'CSV_NO_TITLE', params: { spalte: I18n.t('Karte') } }); return result; }
    const prefix = boardPrefix(board);
    const known = new Set(cards(board).map(e => e.card.id));
    for (const rec of table.slice(1)) {
      const get = field => { const i = head.indexOf(field); return i < 0 ? undefined : (rec.fields[i] == null ? '' : rec.fields[i]); };
      try {
        const row = { line: rec.line, id: null };
        const id = norm(get('id'));
        const m = /^([0-9a-z]+)-(\d+)$/.exec(id);
        if (m && prefix && m[1] === prefix && known.has(Number(m[2]))) row.id = Number(m[2]);
        const title = get('title').trim();
        if (title) row.title = title; else if (row.id == null) throw R.fail('TITLE_REQUIRED');
        for (const f of ['column', 'sub']) { const v = get(f); if (v !== undefined && v.trim()) row[f] = v.trim(); }
        if (get('swimlane') !== undefined) row.swimlane = get('swimlane').trim();
        if (get('priority') !== undefined) row.priority = readPriority(get('priority'));
        if (get('blocked') !== undefined) { const v = get('blocked').trim(); row.blocked = !v ? null : (YES.includes(norm(v)) || norm(v) === norm(I18n.t('Ja')) ? '' : v); }
        if (get('dueDate') !== undefined) row.dueDate = readDate(get('dueDate'));
        if (get('people') !== undefined) row.people = readList(get('people'));
        if (get('tags') !== undefined) row.tags = readList(get('tags'));
        if (get('description') !== undefined) row.description = get('description').replace(/\r\n/g, '\n');
        if (get('estimate') !== undefined) {
          const v = get('estimate').trim();
          row.estimate = !v ? null : (/^\d+$/.test(v) ? R.parseDuration(Number(v)) : R.parseDuration(v));
        }
        result.rows.push(row);
      } catch (e) {
        if (!e || !e.code) throw e;
        result.errors.push({ line: rec.line, code: e.code, params: e.params || null });
      }
    }
    return result;
  }

  /** Eine Beispiel-CSV zum Ausfüllen: die Felder, die der Import kennt, und drei Karten; Spalten aus diesem Board, wo es sie gibt. */
  function sampleCsv(board) {
    const t = I18n.t;
    const tops = (board && board.columns || []).filter(c => !c.isDone);
    const first = (board && board.columns || []).find(c => c.isBacklog) || tops[0];
    const second = tops.find(c => c !== first);
    const col1 = first ? first.name : t('Backlog');
    const col2 = second ? second.name : t('In Arbeit');
    const head = [t('Karte'), t('Spalte'), t('Unterstatus'), t('Bahn'), t('Priorität'), t('Blockiert'), t('Termin'), t('Personen'), t('Tags'), t('Beschreibung'), t('Schätzung (Minuten)'), 'ID'];
    const rows = [
      [t('Anforderungen sammeln'), col1, '', '', priorityName('high'), '', '2027-01-15', 'Anna Keller', t('Planung'), t('Mit dem Team klären:') + '\n- [ ] ' + t('Ziele') + '\n- [ ] ' + t('Termine'), '240', ''],
      [t('Angebot prüfen'), col2, '', '', priorityName('normal'), t('Wartet auf Rückmeldung'), '', 'Beat Meier, Anna Keller', t('Einkauf'), '', '90', ''],
      [t('Idee ohne Details'), '', '', '', '', '', '', '', '', '', '', ''],
    ];
    return '﻿' + [head].concat(rows).map(r => r.map(csvField).join(';')).join('\r\n') + '\r\n';
  }

  /** Dateiname aus dem Namen des Boards. */
  function fileName(board, extension) {
    const name = (board.name || 'Board').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Board';
    return `${name}.${extension}`;
  }

  global.FollowUpExport = { cards, metaLine, priorityName, formatDate, toMarkdown, toCsv, fileName, parseCsv, fromCsv, sampleCsv, cardKey };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- packages/core/backend.js ---- */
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

/* ---- packages/ui/components.js ---- */
/* FollowUp – Bausteine der Oberfläche: Elemente bauen, Dialoge, Bestätigen, Menüs. Nie innerHTML mit Daten. */
(function (global) {
  'use strict';

  const { t } = global.NoNotesI18n;

  /** Baut ein Element. props: class, text, hidden, on: { ereignis: fn }, alles andere als Attribut (false/null lässt es weg). */
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
      else if (k === 'value') node.value = v;
      else if (k === 'checked' || k === 'hidden' || k === 'disabled' || k === 'selected') node[k] = !!v;
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function errorText(e) { return global.FollowUpBackend.errorText(e); }

  /** Ein Feld mit Beschriftung. */
  function field(label, control, hint) {
    return el('label', { class: 'dialog-field' }, el('span', { text: label }), control, hint ? el('small', { class: 'field-hint', text: hint }) : null);
  }

  /** Eine Wahl (Radio oder Kästchen) mit Text und Erklärung. */
  function option(input, label, hint) {
    return el('label', { class: 'option' }, input, el('span', null, el('span', { text: label }), hint ? el('small', { text: hint }) : null));
  }

  let seq = 0;

  /** Zeigt einen Dialog. options: title, lead, body (Knoten), submitLabel, cancelLabel (false: kein Abbrechen), danger, wide,
   *  className, isDirty() (true: Esc und «Abbrechen» fragen erst, ob die Änderungen verworfen werden), onClose() (aufräumen),
   *  extra: [{ label, danger, run(api) }] weitere Knöpfe links, onSubmit(api) → Wert (darf werfen: die Meldung erscheint im Dialog).
   *  Ergibt den Wert von onSubmit oder null (abgebrochen). Der Fokus geht danach an den Auslöser zurück. */
  function dialog(options) {
    const o = options || {};
    const opener = document.activeElement;
    const id = 'dlg' + (++seq);
    return new Promise(resolve => {
      let result = null;
      let busy = false;
      const error = el('p', { class: 'hint form-error', role: 'alert' });
      const submit = el('button', { type: 'submit', class: o.danger ? 'primary danger-solid' : 'primary', text: o.submitLabel || t('Speichern') });
      let asking = false;
      const leave = async () => {
        if (asking) return;
        if (o.isDirty && o.isDirty()) {
          asking = true;
          const ok = await confirm(t('Die Änderungen verwerfen?'), t('Verwerfen'), { danger: true, title: t('Ungespeicherte Änderungen') });
          asking = false;
          if (!ok) return;
        }
        dlg.close();
      };
      const cancel = o.cancelLabel === false ? null : el('button', { type: 'button', text: o.cancelLabel || t('Abbrechen'), on: { click: leave } });
      const api = {
        close(value) { result = value === undefined ? null : value; dlg.close(); },
        setError(text) { error.textContent = text || ''; },
        setSubmitEnabled(on) { submit.disabled = !on; },
      };
      const run = async fn => {
        if (busy) return;
        busy = true;
        error.textContent = '';
        try {
          const value = await fn(api);
          if (value !== undefined && dlg.open) api.close(value);
        } catch (e) { error.textContent = errorText(e); }
        finally { busy = false; }
      };
      const extras = (o.extra || []).map(x => el('button', { type: 'button', class: x.danger ? 'danger' : '', text: x.label, on: { click: () => run(x.run) } }));
      const form = el('form', { method: 'dialog', novalidate: true, on: { submit: ev => { ev.preventDefault(); run(a => (o.onSubmit ? o.onSubmit(a) : true)); } } },
        el('h2', { id: id + 'Title', text: o.title || '' }),
        o.lead ? el('p', { class: 'dialog-lead', text: o.lead }) : null,
        o.body || null,
        error,
        el('div', { class: 'row dialog-buttons' }, extras, el('span', { class: 'spacer' }), cancel, o.onSubmit === null ? null : submit));
      const dlg = el('dialog', { class: 'dialog' + (o.wide ? ' dialog-wide' : '') + (o.className ? ' ' + o.className : ''), 'aria-labelledby': id + 'Title' }, form);
      dlg.addEventListener('cancel', ev => { if (o.isDirty) { ev.preventDefault(); leave(); } }); // Esc
      dlg.addEventListener('close', () => {
        if (o.onClose) { try { o.onClose(); } catch (e) { /* aufräumen darf nichts aufhalten */ } }
        dlg.remove();
        if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
        resolve(result);
      });
      overlayHost().append(dlg);
      dlg.showModal();
      const first = form.querySelector('[autofocus], input:not([type=radio]):not([type=checkbox]):not([type=file]), textarea, select');
      if (first) { first.focus(); if (typeof first.select === 'function' && first.tagName === 'INPUT') first.select(); }
      else (cancel || submit).focus();
    });
  }

  /** Ja-Nein-Frage. Ergibt true oder false. */
  async function confirm(text, okLabel, options) {
    const o = options || {};
    const value = await dialog({ title: o.title || t('Bitte bestätigen'), lead: text, submitLabel: okLabel || t('OK'), danger: !!o.danger, onSubmit: () => true });
    return value === true;
  }

  let openMenu = null;
  function closeMenus() {
    if (!openMenu) return;
    const m = openMenu;
    openMenu = null;
    m.panel.hidden = true;
    m.button.setAttribute('aria-expanded', 'false');
    if (m.temporary) m.panel.remove();
  }

  /** Öffnet oder schliesst ein Menü an seinem Knopf. Esc und ein Klick daneben schliessen; Pfeile wandern durch die Einträge. */
  function toggleMenu(button, panel, temporary) {
    const same = openMenu && openMenu.button === button;
    closeMenus();
    if (same) return;
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    openMenu = { button, panel, temporary: !!temporary };
    const first = panel.querySelector('button:not([hidden]):not(:disabled)');
    if (first) first.focus();
  }

  document.addEventListener('click', ev => {
    if (!openMenu) return;
    if (openMenu.button.contains(ev.target)) return;
    if (openMenu.panel.contains(ev.target) && !ev.target.closest('button')) return;
    closeMenus();
  });
  document.addEventListener('keydown', ev => {
    if (!openMenu) return;
    if (ev.key === 'Escape') {
      const b = openMenu.button;
      closeMenus();
      b.focus();
      ev.preventDefault();
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const items = [...openMenu.panel.querySelectorAll('button:not([hidden]):not(:disabled)')];
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      ev.preventDefault();
    }
  });

  /** Ein kleines Menü an einem Knopf: items = [{ label, run, danger, disabled }]. */
  function popupMenu(button, items) {
    if (openMenu && openMenu.button === button) { closeMenus(); return; }
    const panel = el('div', { class: 'menu-panel popup-menu', role: 'menu' },
      items.map(item => el('button', { type: 'button', role: 'menuitem', class: item.danger ? 'danger' : '', disabled: !!item.disabled, text: item.label, on: { click: () => { closeMenus(); item.run(); } } })));
    button.parentNode.append(panel);
    toggleMenu(button, panel, true);
    place(button, panel);
  }

  /** Ein Menü am Knopf, aber fest im Fenster (position: fixed): so schneidet es keine Spalte mit overflow ab (unterteilte
   *  Spalte, Raster der Bahnen). Rechtsbündig unter dem Knopf; was nicht passt, rückt ins Fenster oder öffnet nach oben. */
  function place(button, panel) {
    const b = button.getBoundingClientRect();
    const r = panel.getBoundingClientRect();
    const w = global.innerWidth, h = global.innerHeight;
    const left = Math.max(4, Math.min(b.right - r.width, w - r.width - 4));
    const below = b.bottom + 4;
    const top = below + r.height <= h - 4 ? below : Math.max(4, b.top - r.height - 4);
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
  }
  // ein festes Menü bliebe beim Rollen stehen, während der Knopf wandert: dann schliessen
  document.addEventListener('scroll', ev => {
    if (openMenu && openMenu.temporary && !openMenu.panel.contains(ev.target)) closeMenus();
  }, true);
  global.addEventListener('resize', () => { if (openMenu && openMenu.temporary) closeMenus(); });

  // ---------- Meldung unten links ----------

  const TOAST_MS = 8000;
  const TOAST_MAX = 3;
  /** Eine Meldung unten links, die nichts blockiert: Titel, Text, ein Balken für die verbleibende Zeit, ×. Fährt die Maus darüber
   *  (oder kommt der Fokus hinein), verschwindet der Balken und die Meldung bleibt, bis sie mit × oder Esc geschlossen wird.
   *  options: title, kind ('error' | ''), duration (ms). Rückgabe: { node, close }. Sie erscheint im Element des Gastgebers
   *  (setOverlayHost), sonst in der Seite; höchstens drei auf einmal, die älteste geht zuerst. */
  function toast(text, options) {
    const o = options || {};
    const host = overlayHost();
    let list = [...host.children].find(n => n.classList && n.classList.contains('toasts'));
    if (!list) { list = el('div', { class: 'toasts', role: 'region', 'aria-label': t('Meldungen') }); host.append(list); }
    const ms = Math.max(1000, Number(o.duration) || TOAST_MS);
    const bar = el('span', { class: 'toast-bar', 'aria-hidden': 'true' });
    let timer = null;
    let run = null;
    const close = () => {
      clearTimeout(timer);
      if (run) run.cancel();
      node.remove();
      if (!list.children.length) list.remove();
    };
    const node = el('div', { class: 'toast' + (o.kind === 'error' ? ' toast-error' : ''), role: o.kind === 'error' ? 'alert' : 'status', tabindex: '-1' },
      el('div', { class: 'toast-body' },
        o.title ? el('strong', { class: 'toast-title', text: o.title }) : null,
        el('span', { class: 'toast-text', text })),
      el('button', { type: 'button', class: 'ghost small toast-close', 'aria-label': t('Schliessen'), title: t('Schliessen'), text: '×', on: { click: close } }),
      bar);
    // angefasst: kein Timer mehr, die Meldung bleibt bis × oder Esc
    const hold = () => {
      if (node.classList.contains('toast-held')) return;
      node.classList.add('toast-held');
      clearTimeout(timer);
      if (run) run.cancel();
    };
    node.addEventListener('mouseenter', hold);
    node.addEventListener('focusin', hold);
    node.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } });
    list.append(node);
    while (list.children.length > TOAST_MAX) list.firstElementChild.remove();
    timer = setTimeout(close, ms);
    if (bar.animate) run = bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: ms, easing: 'linear', fill: 'forwards' });
    return { node, close };
  }

  /** Ein Menü an einer Stelle der Seite (Rechtsklick im Editor): items = [{ label, title, action } | 'sep']. Es hängt im
   *  obersten offenen Dialog, damit es über ihm liegt; ein Klick oder Esc schliesst es. */
  function contextMenu(items, x, y) {
    const dialogs = document.querySelectorAll('dialog[open]');
    const parent = dialogs.length ? dialogs[dialogs.length - 1] : overlayHost();
    const close = () => { panel.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
    const outside = ev => { if (!panel.contains(ev.target)) close(); };
    const key = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } };
    const panel = el('div', { class: 'menu-panel context-menu', role: 'menu' },
      items.map(item => (item === 'sep' ? el('div', { class: 'sep', role: 'separator' })
        : el('button', { type: 'button', role: 'menuitem', title: item.title || null, text: item.label, on: { click: () => { close(); item.action(); } } }))));
    parent.append(panel);
    const r = panel.getBoundingClientRect();
    panel.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
    panel.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    const first = panel.querySelector('button');
    if (first) first.focus();
  }

  /** Wohin Dialoge und Menüs kommen: sonst ans Ende der Seite; eingebettet in den Bereich des Gastgebers (setOverlayHost), damit
   *  die Stile von FollowUp, die nur dort gelten, auch für sie gelten. */
  let overlay = null;
  const overlayHost = () => (overlay && overlay.isConnected ? overlay : document.body);
  function setOverlayHost(node) { overlay = node || null; }

  global.FollowUpUI = { el, field, option, dialog, confirm, toggleMenu, closeMenus, popupMenu, contextMenu, errorText, setOverlayHost, toast };
})(window);

/* ---- packages/ui/dialogs.js ---- */
/* FollowUp – Dialoge: Spalte, Karte, Board, neues Board, Struktur übernehmen (mit Zuordnung der bestehenden Spalten),
   Sicherungen. Jeder Dialog spricht nur mit dem Backend und der Hülle (ctx.backend, ctx.shell). */
(function (global) {
  'use strict';

  const { t, tn } = global.NoNotesI18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const el = UI.el;

  const T = global.FollowUpTemplates;

  /** Die Struktur «Einfaches Kanban»: der schnellste Start von der Todo-Liste zum Board. */
  function simpleStructure() { return T.get('simple').structure; }

  function columnLabel(c) {
    return c.wipLimit == null ? c.name : t('{name} (höchstens {n})', { name: c.name, n: c.wipLimit });
  }

  /** Die Spalten einer Struktur als Reihe von Marken; eine unterteilte Spalte nennt ihre Unterstatus. */
  function structureChips(structure) {
    return el('ol', { class: 'structure-chips', 'aria-label': t('Spalten der Struktur') },
      structure.columns.map(c => {
        const lines = contractLines(c.contract).concat((c.subs || []).flatMap(x => contractLines(x.contract).map(line => `${x.name}: ${line}`)));
        return el('li', { class: c.isDone ? 'chip chip-done' : 'chip', title: lines.length ? t('Vertrag: {punkte}', { punkte: lines.join(' · ') }) : null },
          columnLabel(c), c.subs && c.subs.length ? el('span', { class: 'chip-subs', text: c.subs.map(columnLabel).join(' ┊ ') }) : null,
          lines.length ? el('span', { class: 'chip-contract', 'aria-hidden': 'true', text: '§' }) : null);
      }));
  }

  /** Die Bahnen eines Boards mit ihrer Bezeichnung: gewöhnliche Spalten und Unterstatus («Doing › Ready»). */
  function laneList(board) {
    return board.columns.flatMap(c => (c.subs.length
      ? c.subs.map(sub => ({ id: sub.id, name: sub.name, label: R.leafLabel(c.name, sub.name), cards: sub.count, top: c.id }))
      : [{ id: c.id, name: c.name, label: c.name, cards: c.count, top: c.id }]));
  }

  function wipInput(name, value) {
    return el('input', { type: 'number', name, min: 1, max: 999, step: 1, inputmode: 'numeric', value: value != null ? String(value) : '' });
  }

  function wipValue(input) {
    if (input.value === '' && input.validity && input.validity.badInput) throw R.fail('INVALID_WIP');
    return input.value.trim();
  }

  // ---------- Spalte ----------

  /** Spalte anlegen oder bearbeiten; auch für einen Unterstatus (dann ohne «Erledigt-Spalte»: das sagt seine Spalte). */
  async function column(ctx, col) {
    const sub = !!(col && col.parentId != null);
    const split = !!(col && col.subs && col.subs.length);
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: col ? col.name : '', autocomplete: 'off' });
    const wip = wipInput('wip', col ? col.wipLimit : null);
    const done = el('input', { type: 'checkbox', name: 'done', checked: !!(col && col.isDone) });
    const exit = el('input', { type: 'checkbox', name: 'exit', checked: !!(col && col.isExit) });
    const color = sub ? null : swatches('color', 'accent', col ? col.color : null, t('Farbe'));
    return UI.dialog({
      title: sub ? t('Unterstatus bearbeiten') : col ? t('Spalte bearbeiten') : t('Neue Spalte'),
      submitLabel: col ? t('Speichern') : t('Anlegen'),
      body: [
        UI.field(t('Name'), name),
        UI.field(t('WIP-Limite'), wip, split
          ? t('Höchstens so viele Karten gleichzeitig in beiden Unterstatus zusammen. Leer: keine Limite.')
          : t('Höchstens so viele Karten gleichzeitig in dieser Spalte. Leer: keine Limite.')),
        sub ? null : UI.option(done, t('Erledigt-Spalte'), t('Karten in dieser Spalte gelten als erledigt.')),
        sub ? null : UI.option(exit, t('Ausstieg'), t('Wer hierher verschiebt, muss nur den Vertrag dieser Spalte erfüllen, nicht die der übersprungenen Spalten (z. B. «Abgebrochen»).')),
        color ? color.node : null,
      ],
      onSubmit: async () => {
        const data = { name: name.value, wipLimit: wipValue(wip) };
        if (!sub) { data.isDone = done.checked; data.isExit = exit.checked; data.color = color.value(); }
        return col ? ctx.backend.updateColumn(col.id, data) : ctx.backend.createColumn(data);
      },
    });
  }

  /** Unterteilt eine Spalte in zwei Unterstatus, jeder mit eigenem Namen und eigener Limite (oder keiner). */
  async function split(ctx, col) {
    const nameA = el('input', { type: 'text', name: 'nameA', maxlength: R.NAME_MAX, value: t('In Arbeit'), autocomplete: 'off' });
    const nameB = el('input', { type: 'text', name: 'nameB', maxlength: R.NAME_MAX, value: t('Bereit'), autocomplete: 'off' });
    const wipA = wipInput('wipA', null);
    const wipB = wipInput('wipB', null);
    const side = (legend, name, wip) => el('fieldset', { class: 'dialog-fieldset split-side' },
      el('legend', { text: legend }), UI.field(t('Name'), name), UI.field(t('WIP-Limite'), wip));
    return UI.dialog({
      title: t('Spalte «{spalte}» unterteilen', { spalte: col.name }),
      lead: col.count
        ? tn('Die Spalte bekommt zwei Unterstatus nebeneinander. Ihre {n} Karte kommt in den linken.', 'Die Spalte bekommt zwei Unterstatus nebeneinander. Ihre {n} Karten kommen in den linken.', col.count)
        : t('Die Spalte bekommt zwei Unterstatus nebeneinander.'),
      submitLabel: t('Unterteilen'),
      body: [
        el('div', { class: 'split-sides' }, side(t('Linker Unterstatus'), nameA, wipA), side(t('Rechter Unterstatus'), nameB, wipB)),
        el('p', { class: 'hint', text: col.wipLimit == null
          ? t('Jeder Unterstatus kann eine eigene WIP-Limite haben oder keine.')
          : t('Jeder Unterstatus kann eine eigene WIP-Limite haben oder keine. Die Limite der Spalte ({n}) gilt weiter für beide zusammen.', { n: col.wipLimit }) }),
      ],
      onSubmit: () => ctx.backend.splitColumn(col.id, [{ name: nameA.value, wipLimit: wipValue(wipA) }, { name: nameB.value, wipLimit: wipValue(wipB) }]),
    });
  }

  async function unsplit(ctx, col) {
    const ok = await UI.confirm(
      t('Die Unterteilung von «{spalte}» aufheben? Die Karten beider Unterstatus bleiben in der Spalte; die Namen und Limiten der Unterstatus entfallen.', { spalte: col.name }),
      t('Unterteilung aufheben'), { title: t('Unterteilung aufheben') });
    return ok ? ctx.backend.unsplitColumn(col.id) : null;
  }

  async function deleteColumn(ctx, col, board) {
    const others = laneList(board).filter(l => l.top !== col.id);
    const count = col.count;
    if (!count) {
      const ok = await UI.confirm(t('Die leere Spalte «{spalte}» löschen?', { spalte: col.name }), t('Löschen'), { danger: true, title: t('Spalte löschen') });
      return ok ? ctx.backend.deleteColumn(col.id) : null;
    }
    if (!others.length) {
      await UI.dialog({ title: t('Spalte löschen'), lead: t('Die Spalte «{spalte}» enthält Karten und ist die einzige Spalte. Lege zuerst eine andere Spalte an oder lösche die Karten.', { spalte: col.name }), cancelLabel: t('Schliessen'), onSubmit: null });
      return null;
    }
    const target = el('select', { name: 'target' }, others.map(l => el('option', { value: l.id, text: l.label })));
    return UI.dialog({
      title: t('Spalte löschen'),
      lead: tn('Die Spalte «{spalte}» enthält {n} Karte. Wohin soll sie?', 'Die Spalte «{spalte}» enthält {n} Karten. Wohin sollen sie?', count, { spalte: col.name }),
      submitLabel: t('Karten verschieben und Spalte löschen'),
      danger: true,
      body: [UI.field(t('Karten verschieben nach'), target)],
      onSubmit: () => ctx.backend.deleteColumn(col.id, Number(target.value)),
    });
  }

  // ---------- Prioritäten, Farben ----------

  const PRIORITY_NAMES = { critical: () => t('Kritisch'), high: () => t('Hoch'), normal: () => t('Normal'), low: () => t('Niedrig') };
  const priorityName = p => (PRIORITY_NAMES[p] || PRIORITY_NAMES.normal)();
  /** Zeichen einer Priorität: Form statt Farbe, damit die Farbe der Karte frei bleibt. Normal hat keines. */
  const PRIORITY_MARKS = { critical: '▲▲', high: '▲', normal: '', low: '▽' };

  const accentName = id => global.NoNotesPalette.name(id);
  function cardColorName(id) {
    const hit = (global.NoNotesMarkdown.HIGHLIGHTS || []).find(h => h.id === id);
    return hit ? global.NoNotesI18n.t(hit.name) : id; // i18n-dynamic: die Namen der Hervorhebungen
  }

  /** Eine Farbwahl als Reihe von Punkten (Radio): kind 'accent' (die acht Hauptfarben) oder 'card' (die 16 Kartenfarben),
   *  dazu «keine». Ergibt { node, value() }. */
  function swatches(name, kind, current, legend) {
    const list = kind === 'card' ? R.CARD_COLORS : R.ACCENTS;
    const attr = kind === 'card' ? 'data-card-color' : 'data-color';
    const labelOf = kind === 'card' ? cardColorName : accentName;
    const make = (id, title) => {
      const input = el('input', { type: 'radio', name, value: id, checked: (current || '') === id, 'aria-label': title });
      const props = { class: 'swatch' + (id ? '' : ' swatch-none'), title };
      if (id) props[attr] = id;
      return [input, el('label', props, input, el('span', { class: 'swatch-dot', 'aria-hidden': 'true' }))];
    };
    const items = [make('', t('Keine Farbe'))].concat(list.map(id => make(id, labelOf(id))));
    const node = el('fieldset', { class: 'dialog-fieldset swatches', 'data-kind': kind }, el('legend', { text: legend }), el('div', { class: 'swatch-row' }, items.map(x => x[1])));
    return { node, value: () => { const hit = items.find(x => x[0].checked); return hit && hit[0].value ? hit[0].value : null; } };
  }

  // ---------- Vertrag zum Übergang ----------

  /** Eine Regel in Worten, mit ihrem Wert. r: der Name oder { rule, n, priority }. */
  function ruleLabel(r) {
    const x = typeof r === 'string' ? { rule: r } : r;
    switch (x.rule) {
      case 'description': return t('Die Karte hat eine Beschreibung');
      case 'checklist': return t('Die Karte hat eine Checkliste');
      case 'checklist_done': return t('Alle Punkte der Checkliste sind erledigt');
      case 'min_people': return tn('Mindestens {n} Person ist zugeteilt', 'Mindestens {n} Personen sind zugeteilt', x.n);
      case 'due_set': return t('Die Karte hat einen Termin');
      case 'due_not_past': return t('Der Termin liegt nicht in der Vergangenheit');
      case 'due_min_days': return tn('Der Termin liegt mindestens {n} Tag voraus', 'Der Termin liegt mindestens {n} Tage voraus', x.n);
      case 'min_priority': return t('Die Priorität ist mindestens «{prioritaet}»', { prioritaet: priorityName(x.priority) });
      case 'no_skip': return t('Die Karte überspringt keine Spalte');
      case 'no_backward': return t('Die Karte geht nicht zurück nach links');
      default: return String(x.rule);
    }
  }

  /** Beschriftung einer Regel im Editor, wo ihr Wert in einem Feld daneben steht. */
  const RULE_EDIT_LABELS = {
    min_people: () => t('Mindestens so viele Personen sind zugeteilt:'),
    due_min_days: () => t('Der Termin liegt mindestens so viele Tage voraus:'),
    min_priority: () => t('Die Priorität ist mindestens:'),
  };

  /** Der Vertrag in Worten, je Punkt eine Zeile (für Hinweise und die Vorschau einer Struktur). lanes (wahlweise): Bahnen des
   *  Boards, um «ab Spalte» zu nennen. */
  function contractLines(c, lanes) {
    if (!c) return [];
    const from = id => { const hit = id == null ? null : (lanes || []).find(l => l.id === id); return hit ? ' ' + t('(ab «{spalte}»)', { spalte: hit.label }) : ''; };
    return c.rules.map(r => ruleLabel(r) + from(typeof r === 'string' ? null : r.from)).concat(c.confirm.map(x => x + from(c.confirmFrom)));
  }

  /** Die Regeln eines Vertrags zum Ankreuzen. lanes: für den Vertrag einer Bahn quer die Bahnen der Spalten – jede Regel bekommt
   *  dann «gilt ab Spalte». Ergibt { node, value() → Regeln }. */
  function rulesEditor(current, lanes) {
    const have = new Map((current || []).map(r => [R.ruleName(r), typeof r === 'string' ? { rule: r } : r]));
    const rows = R.CONTRACT_RULES.map(rule => {
      const now = have.get(rule);
      const box = el('input', { type: 'checkbox', name: 'rule', value: rule, checked: !!now });
      let param = null;
      if (R.RULE_NUMBERS[rule]) param = el('input', { type: 'number', name: 'n-' + rule, min: R.RULE_NUMBERS[rule][0], max: R.RULE_NUMBERS[rule][1], step: 1, value: now && now.n ? String(now.n) : (rule === 'min_people' ? '2' : '3'), 'aria-label': ruleLabel({ rule, n: 2 }) });
      if (rule === 'min_priority') param = el('select', { name: 'priority-' + rule, 'aria-label': t('Priorität') }, ['critical', 'high', 'normal'].map(p => el('option', { value: p, text: priorityName(p), selected: (now ? now.priority : 'high') === p })));
      const from = lanes ? el('select', { name: 'from-' + rule, class: 'rule-from', 'aria-label': t('Gilt ab Spalte') },
        el('option', { value: '', text: t('überall') }), lanes.map(l => el('option', { value: l.id, text: t('ab «{spalte}»', { spalte: l.label }), selected: !!now && now.from === l.id }))) : null;
      if (param) param.addEventListener('input', () => { box.checked = true; });
      const node = el('div', { class: 'rule-row' }, el('label', { class: 'rule-main' }, box, el('span', { text: RULE_EDIT_LABELS[rule] ? RULE_EDIT_LABELS[rule]() : ruleLabel(rule) })), param, from);
      return { rule, box, param, from, node };
    });
    return {
      node: el('fieldset', { class: 'dialog-fieldset rules-editor' }, el('legend', { text: t('FollowUp prüft') }), rows.map(r => r.node)),
      value: () => rows.filter(r => r.box.checked).map(r => {
        const out = { rule: r.rule };
        if (R.RULE_NUMBERS[r.rule]) out.n = Number(r.param.value);
        if (r.rule === 'min_priority') out.priority = r.param.value;
        if (r.from && r.from.value !== '') out.from = Number(r.from.value);
        return out;
      }),
    };
  }

  /** Vertrag einer Spalte oder eines Unterstatus bearbeiten: Regeln, die FollowUp prüft, und Punkte, die man bestätigt. */
  async function contract(ctx, lane, label) {
    const current = lane.contract || { rules: [], confirm: [] };
    const rules = rulesEditor(current.rules, null);
    const confirmText = el('textarea', { name: 'confirm', rows: 4, placeholder: t('Zum Beispiel: Von einer zweiten Person geprüft') });
    confirmText.value = current.confirm.join('\n');
    return UI.dialog({
      title: t('Vertrag von «{spalte}»', { spalte: label }),
      lead: t('Der Vertrag hält fest, was eine Karte erfüllen muss, um in diese Spalte zu kommen. Ohne erfüllten Vertrag lässt sie sich nicht hineinschieben.'),
      className: 'contract-edit',
      body: [
        rules.node,
        UI.field(t('Beim Verschieben zu bestätigen'), confirmText, t('Ein Punkt pro Zeile. Wer eine Karte in die Spalte schiebt, hakt jeden Punkt ab.')),
      ],
      extra: lane.contract ? [{ label: t('Vertrag entfernen'), danger: true, run: () => ctx.backend.setContract(lane.id, null) }] : [],
      onSubmit: () => ctx.backend.setContract(lane.id, { rules: rules.value(), confirm: confirmText.value.split('\n') }),
    });
  }

  /** Eine Bahn quer bearbeiten: Name, Farbe, ihre Limiten und ihr Vertrag. Der Vertrag gilt zusätzlich zu dem der Spalte für
   *  die Karten dieser Bahn; jede Regel gilt überall oder erst ab einer Spalte. */
  async function swimlane(ctx, lane, board) {
    const lanes = laneList(board);
    const current = lane.contract || { rules: [], confirm: [] };
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: lane.name, autocomplete: 'off' });
    const color = swatches('color', 'accent', lane.color, t('Farbe'));
    const wip = wipInput('wip', lane.wipLimit);
    const ignores = el('input', { type: 'checkbox', name: 'ignoresWip', checked: lane.ignoresWip });
    const warn = el('input', { type: 'number', name: 'dueWarnDays', min: 1, max: 365, step: 1, inputmode: 'numeric', value: lane.dueWarnDays != null ? String(lane.dueWarnDays) : '' });
    const rules = rulesEditor(current.rules, lanes);
    const confirmText = el('textarea', { name: 'confirm', rows: 3, placeholder: t('Zum Beispiel: Mit der Kundin abgesprochen') });
    confirmText.value = current.confirm.join('\n');
    const confirmFrom = el('select', { name: 'confirmFrom', 'aria-label': t('Gilt ab Spalte') }, el('option', { value: '', text: t('überall') }),
      lanes.map(l => el('option', { value: l.id, text: t('ab «{spalte}»', { spalte: l.label }), selected: current.confirmFrom === l.id })));
    return UI.dialog({
      title: t('Bahn «{bahn}»', { bahn: lane.name }),
      wide: true,
      className: 'swimlane-dialog',
      body: [
        el('div', { class: 'card-fields' }, UI.field(t('Name'), name), color.node),
        el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Limiten') }),
          el('div', { class: 'limit-row' },
            UI.field(t('WIP-Limite der Bahn'), wip, t('Höchstens so viele Karten dieser Bahn gleichzeitig in Arbeit (ohne die erste Spalte und Erledigt-Spalten). Leer: keine.')),
            UI.field(t('Termin gilt als «bald»'), warn, t('So viele Tage vor dem Termin wird die Karte markiert. Leer: sieben.'))),
          UI.option(ignores, t('Zählt nicht gegen die Limiten der Spalten'), t('Karten dieser Bahn dürfen in eine volle Spalte (Expedite).'))),
        el('p', { class: 'dialog-lead', text: t('Der Vertrag der Bahn gilt zusätzlich zum Vertrag der Spalte, für die Karten dieser Bahn.') }),
        rules.node,
        el('div', { class: 'confirm-row' }, UI.field(t('Beim Verschieben zu bestätigen'), confirmText, t('Ein Punkt pro Zeile.')), UI.field(t('Gilt ab Spalte'), confirmFrom)),
      ],
      onSubmit: async () => {
        await ctx.backend.updateSwimlane(lane.id, { name: name.value, color: color.value(), wipLimit: wipValue(wip), ignoresWip: ignores.checked, dueWarnDays: warn.value.trim() === '' ? null : warn.value.trim() });
        return ctx.backend.setSwimlaneContract(lane.id, { rules: rules.value(), confirm: confirmText.value.split('\n'), confirmFrom: confirmFrom.value === '' ? null : Number(confirmFrom.value) });
      },
    });
  }

  /** Verschiebt eine Karte und hält dabei die Verträge ein (der Zielspalte, vorwärts auch der übersprungenen Spalten, und der Bahn
   *  quer): nicht erfüllte Regeln melden sich als Fehler, die übrigen Punkte bestätigt die Person in einem Dialog, je Spalte
   *  gruppiert, wenn mehrere etwas verlangen. Ergibt die Karte oder null (abgebrochen). */
  async function moveCard(ctx, cardId, columnId, options) {
    const o = options || {}; // { beforeId, swimlaneId }: wohin in der Spalte, siehe moveCard im Backend
    const check = await ctx.backend.checkMove(cardId, columnId, 'swimlaneId' in o ? { swimlaneId: o.swimlaneId } : {});
    if (!check.needed || !check.ok || !check.confirm.length) return ctx.backend.moveCard(cardId, columnId, null, o); // nicht erfüllt: das Backend nennt die Regel
    const boxes = [];
    const box = text => { const b = el('input', { type: 'checkbox', name: 'confirm' }); boxes.push(b); return el('li', null, el('label', { class: 'option compact' }, b, el('span', { text }))); };
    const steps = (check.steps || []).filter(s => s.auto.length || s.confirm.length);
    const swimAuto = check.auto.filter(a => a.swimlane);
    const swimConfirm = check.confirm.filter(x => !steps.some(s => s.confirm.includes(x)));
    const grouped = steps.length > 1;
    const items = grouped
      ? [...steps.map(s => [el('li', { class: 'contract-step', text: s.column }),
          s.auto.map(a => el('li', { class: 'contract-auto', text: '✓ ' + ruleLabel(a) })), s.confirm.map(box)]),
        swimAuto.length || swimConfirm.length ? [el('li', { class: 'contract-step', text: check.swimlane }),
          swimAuto.map(a => el('li', { class: 'contract-auto', text: '✓ ' + ruleLabel(a) })), swimConfirm.map(box)] : []]
      : [check.auto.map(a => el('li', { class: 'contract-auto', text: '✓ ' + ruleLabel(a) })), check.confirm.map(box)];
    return UI.dialog({
      title: grouped ? t('Verträge bis «{spalte}»', { spalte: check.column })
        : t('Vertrag von «{spalte}»', { spalte: check.auto.every(a => a.swimlane) && check.swimlane && !check.auto.length ? check.swimlane : steps.length ? steps[0].column : check.column }),
      lead: t('Bestätige jeden Punkt, um die Karte zu verschieben.'),
      submitLabel: t('Verschieben'),
      className: 'contract-dialog',
      body: [el('ul', { class: 'contract-list' }, items.flat(Infinity))],
      onSubmit: async () => {
        if (!boxes.every(b => b.checked)) throw new Error(t('Bitte jeden Punkt bestätigen.'));
        return ctx.backend.moveCard(cardId, columnId, null, Object.assign({}, o, { confirmed: true }));
      },
    });
  }

  // ---------- Karte ----------

  let editorReady = false;
  /** Der Editor des Pakets nonotes-editor mit unseren Einstellungen (einmal je Seite). */
  function setupEditor() {
    if (editorReady) return;
    editorReady = true;
    global.NoNotesEditor.configure({ storagePrefix: 'followup', embeds: 'off' });
  }

  /** Karte öffnen: Titel, Spalte und die Beschreibung als Markdown im Editor (Checklisten sind Aufgaben «- [ ] …» im Text). */
  /** options.describe: der Fokus kommt gleich in die Beschreibung (nach Shift+Enter beim Anlegen). */
  async function card(ctx, c, board, options) {
    setupEditor();
    const title = el('input', { type: 'text', name: 'title', maxlength: R.TITLE_MAX, value: c.title, autocomplete: 'off' });
    const columnSelect = el('select', { name: 'column' }, laneList(board).map(l => el('option', { value: l.id, text: l.label, selected: l.id === c.columnId })));
    const due = el('input', { type: 'date', name: 'due', value: c.dueDate || '' });
    const priority = el('select', { name: 'priority' }, R.PRIORITIES.map(p => el('option', { value: p, text: priorityName(p), selected: c.priority === p })));
    const blocked = el('input', { type: 'checkbox', name: 'blocked', checked: c.blocked != null });
    const reason = el('input', { type: 'text', name: 'blockedReason', maxlength: R.NAME_MAX, value: c.blocked || '', placeholder: t('Grund, zum Beispiel: wartet auf Antwort'), 'aria-label': t('Grund') });
    reason.addEventListener('input', () => { if (reason.value.trim()) blocked.checked = true; });
    const blockedNow = () => (blocked.checked ? reason.value.replace(/\s+/g, ' ').trim() : null);
    const color = swatches('cardColor', 'card', c.color, t('Farbe'));
    const colorHint = board.cardColors === 'manual' ? null : el('p', { class: 'hint', text: t('Dieses Board färbt Karten automatisch (Board-Einstellungen); die Farbe hier gilt, wenn «von Hand» gewählt ist.') });
    const swimlane = board.swimlanes.length && board.swimlanesOn !== false ? el('select', { name: 'swimlane' },
      board.swimlanes.map(x => el('option', { value: x.id, text: x.name, selected: x.id === c.swimlaneId })),
      el('option', { value: '', text: t('Ohne Bahn'), selected: c.swimlaneId == null })) : null;
    const people = board.people.map(p => [p, el('input', { type: 'checkbox', name: 'person', value: p.id, checked: c.people.includes(p.id) })]);
    const chosenPeople = () => people.filter(([, box]) => box.checked).map(([p]) => p.id);
    const peopleField = el('fieldset', { class: 'dialog-fieldset card-people-field' },
      el('legend', { text: t('Personen') }),
      people.length ? el('div', { class: 'person-choices' }, people.map(([p, box]) => el('label', { class: 'person-choice' }, box, el('span', { class: 'person-badge', 'aria-hidden': 'true', text: p.initials }), el('span', { text: p.name }))))
        : el('p', { class: 'hint', text: t('Noch keine Personen. «Board ▾ › Personen…» legt sie an.') }));
    // Tags: ankreuzen oder gleich hier einen neuen anlegen
    const tagBoxes = [];
    const tagList = el('div', { class: 'tag-choices' });
    const addTagChoice = (tag, checked) => {
      const box = el('input', { type: 'checkbox', name: 'tag', value: tag.id, checked });
      tagBoxes.push([tag, box]);
      tagList.append(el('label', { class: 'tag-choice' }, box, el('span', { class: 'card-tag', 'data-card-color': tag.color || null, text: tag.name })));
    };
    for (const tag of board.tags || []) addTagChoice(tag, (c.tags || []).includes(tag.id));
    const chosenTags = () => tagBoxes.filter(([, box]) => box.checked).map(([tag]) => tag.id);
    const newTag = el('input', { type: 'text', name: 'newTag', maxlength: R.NAME_MAX, autocomplete: 'off', placeholder: t('Neuer Tag…'), 'aria-label': t('Neuer Tag') });
    const tagError = el('span', { class: 'tag-error', role: 'alert' });
    const createTag = async () => {
      tagError.textContent = '';
      const name = newTag.value.trim();
      if (!name) return;
      const known = tagBoxes.find(([tag]) => tag.name.toLowerCase() === name.toLowerCase());
      if (known) { known[1].checked = true; newTag.value = ''; return; }
      try { addTagChoice(await ctx.backend.createTag({ name }), true); newTag.value = ''; }
      catch (e) { tagError.textContent = UI.errorText(e); }
    };
    newTag.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); createTag(); } });
    const tagField = el('fieldset', { class: 'dialog-fieldset card-tags-field' }, el('legend', { text: t('Tags') }), tagList,
      el('div', { class: 'tag-new' }, newTag, el('button', { type: 'button', class: 'small', text: t('Anlegen'), on: { click: createTag } })), tagError);
    // Schätzung (wenn das Board sie hat) und Beginn, Abschluss
    const estimate = board.estimates ? el('input', { type: 'text', name: 'estimate', value: c.estimate != null ? R.formatDuration(c.estimate) : '', placeholder: t('zum Beispiel 1d 4h'), autocomplete: 'off' }) : null;
    const dateTime = iso => (iso ? new Intl.DateTimeFormat(global.NoNotesI18n.locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '');
    const flow = el('dl', { class: 'card-flow' },
      el('dt', { text: t('Begonnen') }), el('dd', { 'data-flow': 'started', text: c.startedAt ? dateTime(c.startedAt) : t('noch in der Ideensammlung') }),
      c.finishedAt ? el('dt', { text: t('Abgeschlossen') }) : null, c.finishedAt ? el('dd', { 'data-flow': 'finished', text: dateTime(c.finishedAt) }) : null);
    // Kommentare und Arbeit: erst wenn die Karte aus der Ideensammlung gezogen wurde
    const commentList = el('ol', { class: 'comment-list' });
    const timeSum = el('p', { class: 'time-sum', hidden: !(board.timeTracking || board.estimates) });
    const drawSum = () => {
      const est = c.estimate != null ? R.formatDuration(c.estimate) : null;
      timeSum.textContent = est ? t('Erfasst {erfasst} von {schaetzung}', { erfasst: R.formatDuration(c.spent || 0), schaetzung: est }) : t('Erfasst {erfasst}', { erfasst: R.formatDuration(c.spent || 0) });
      timeSum.dataset.over = String(c.estimate != null && (c.spent || 0) > c.estimate);
    };
    const commentText = el('textarea', { name: 'comment', rows: 3, placeholder: board.timeTracking ? t('Kommentar … (eine Zeile «/protocol 1h 30m Testlauf» erfasst Arbeit)') : t('Kommentar …') });
    const spent = el('input', { type: 'text', name: 'spent', placeholder: t('zum Beispiel 1h 30m'), autocomplete: 'off', 'aria-label': t('Zeit') });
    const spentOn = el('input', { type: 'date', name: 'spentOn', value: R.isoDate(), max: R.isoDate(), 'aria-label': t('Datum') });
    const workRow = el('div', { class: 'work-row', hidden: true }, UI.field(t('Zeit'), spent), UI.field(t('Datum'), spentOn));
    const commentError = el('p', { class: 'comment-error', role: 'alert' });
    let working = false;
    const workBtn = board.timeTracking ? el('button', { type: 'button', class: 'small', name: 'workToggle', text: t('Arbeit protokollieren'), on: { click: () => {
      working = !working;
      workRow.hidden = !working;
      workBtn.setAttribute('aria-pressed', String(working));
      postBtn.textContent = working ? t('Arbeit speichern') : t('Kommentieren');
      if (working) spent.focus();
    } } }) : null;
    async function drawComments() {
      const list = await ctx.backend.listComments(c.id);
      commentList.replaceChildren(...(list.length ? list.map(x => el('li', { class: 'comment', 'data-comment': x.id },
        el('div', { class: 'comment-head' }, el('strong', { text: x.author || t('Ohne Namen') }), el('span', { text: dateTime(x.at) }),
          el('button', { type: 'button', class: 'ghost small comment-delete', title: t('Kommentar löschen'), 'aria-label': t('Kommentar löschen'), text: '×', on: { click: () => removeComment(x) } })),
        x.body ? el('p', { class: 'comment-body', text: x.body }) : null,
        x.time.length ? el('ul', { class: 'comment-time' }, x.time.map(e => el('li', { 'data-minutes': e.minutes },
          el('span', { class: 'time-chip', text: (e.minutes < 0 ? '−' : '') + R.formatDuration(Math.abs(e.minutes)) }),
          el('span', { text: global.FollowUpExport.formatDate(e.spentOn) }), e.note ? el('span', { text: e.note }) : null))) : null))
        : [el('li', { class: 'hint', text: t('Noch keine Kommentare.') })]));
      drawSum();
    }
    async function removeComment(x) {
      if (!(await UI.confirm(x.time.length ? t('Diesen Kommentar löschen? Die mit ihm erfasste Arbeit fällt weg.') : t('Diesen Kommentar löschen?'), t('Löschen'), { danger: true, title: t('Kommentar löschen') }))) return;
      try { const r = await ctx.backend.deleteComment(x.id); c.spent = r.spent; await drawComments(); }
      catch (e) { commentError.textContent = UI.errorText(e); }
    }
    const postBtn = el('button', { type: 'button', class: 'primary small', name: 'postComment', text: t('Kommentieren'), on: { click: async () => {
      commentError.textContent = '';
      try {
        const r = await ctx.backend.addComment(c.id, commentText.value, working ? { spent: spent.value, spentOn: spentOn.value || null } : {});
        c.spent = r.spent;
        // eine Zeile /estimate hat die Schätzung gesetzt: das Feld zeigt sie; sonst bleibt, was im Feld steht
        if (r.estimate !== c.estimate && estimate) estimate.value = r.estimate != null ? R.formatDuration(r.estimate) : '';
        c.estimate = r.estimate;
        commentText.value = '';
        spent.value = '';
        if (working) workBtn.click();
        await drawComments();
      } catch (e) { commentError.textContent = UI.errorText(e); }
    } } });
    commentText.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); postBtn.click(); } });
    const commentsBox = el('section', { class: 'card-comments', 'aria-label': t('Kommentare') },
      el('h3', { text: t('Kommentare') }), timeSum,
      c.startedAt ? [commentList, commentText, workRow, el('div', { class: 'comment-actions' }, workBtn, postBtn, el('span', { class: 'hint', text: t('Ctrl+Enter') })), commentError]
        : el('p', { class: 'hint', text: t('Kommentare gibt es, sobald die Karte aus der Ideensammlung gezogen ist.') }));
    if (c.startedAt) drawComments().catch(e => { commentError.textContent = UI.errorText(e); });
    else drawSum();
    const historyBox = el('details', { class: 'card-history' }, el('summary', { text: t('Verlauf dieser Karte') }), el('ul', { class: 'history-list' }));
    historyBox.addEventListener('toggle', async () => {
      if (!historyBox.open || historyBox.dataset.loaded) return;
      historyBox.dataset.loaded = '1';
      try { historyBox.querySelector('ul').replaceChildren(...historyItems(await ctx.backend.listHistory({ cardId: c.id, limit: 100 }), false)); }
      catch (e) { historyBox.querySelector('ul').replaceChildren(el('li', { class: 'form-error', text: UI.errorText(e) })); }
    });
    const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
    const host = el('div', { class: 'card-editor' });
    const progress = el('span', { class: 'checklist-progress' });
    const drawProgress = text => {
      const list = R.checklist(text);
      progress.textContent = list.total ? t('Checkliste: {erledigt} von {alle} erledigt', { erledigt: list.done, alle: list.total }) : t('Checkliste: eine Zeile «- [ ] Punkt» je Schritt');
      progress.dataset.done = String(list.total > 0 && list.done === list.total);
    };
    drawProgress(c.description);
    let ed = null;
    /** Teilen aus dem Dialog: zuerst speichern, dann die Teile wählen; danach schliesst sich der Dialog. */
    async function splitFromDialog(n) {
      const saved = await saveCard();
      if (!saved) return undefined;
      const done = await splitCard(ctx, Object.assign({}, c, saved), n);
      return done ? { split: done.cards.map(x => x.id) } : undefined;
    }
    /** Speichert die Karte, wie sie im Dialog steht (auch vor dem Teilen). Ergibt die Karte oder undefined (Vertrag nicht bestätigt). */
    async function saveCard() {
      // erst den Text sichern: der Vertrag der Zielspalte prüft die Karte, wie sie jetzt ist
      if (due.value === '' && due.validity && due.validity.badInput) throw R.fail('INVALID_DATE');
      const patch = { title: title.value, description: ed.get(), dueDate: due.value || null, people: chosenPeople(), tags: chosenTags(), priority: priority.value, blocked: blockedNow(), color: color.value() };
      if (estimate) patch.estimate = estimate.value.trim() || null;
      const saved = await ctx.backend.updateCard(c.id, patch);
      Object.assign(c, { title: saved.title, description: saved.description, dueDate: saved.dueDate, people: saved.people, tags: saved.tags, priority: saved.priority, blocked: saved.blocked, color: saved.color, estimate: saved.estimate });
      const target = Number(columnSelect.value);
      const lane = swimlane ? (swimlane.value === '' ? null : Number(swimlane.value)) : c.swimlaneId;
      if (target !== c.columnId || lane !== c.swimlaneId) {
        // Spalte oder Bahn wechseln: über das Verschieben, damit die Verträge gelten und ihre Punkte bestätigt werden können
        const moved = await moveCard(ctx, c.id, target, lane !== c.swimlaneId ? { swimlaneId: lane } : {});
        if (!moved) return undefined; // Vertrag nicht bestätigt: der Dialog bleibt offen
        Object.assign(c, { columnId: moved.columnId, swimlaneId: moved.swimlaneId });
      }
      return saved;
    }
    // Schlüssel der Karte und ein Link auf sie (die Ausprägung baut ihn: ctx.cardLink; eingebettet etwa die Seite des Gastgebers)
    const linkState = el('span', { class: 'hint card-link-state', 'aria-live': 'polite' });
    const link = c.key && ctx.cardLink ? ctx.cardLink(c) : null;
    const keyRow = c.key ? el('p', { class: 'card-key-row' },
      el('span', { class: 'card-key-label', text: t('Schlüssel') }), el('code', { class: 'card-key-value', text: c.key }),
      link ? el('button', { type: 'button', class: 'small', name: 'copyLink', text: t('Link kopieren'), on: { click: async () => {
        try { await global.navigator.clipboard.writeText(link); linkState.textContent = t('Link kopiert.'); }
        catch (e) { linkState.textContent = t('Kopieren geht hier nicht. Der Link: {link}', { link }); }
      } } }) : null, linkState) : null;
    const dialogDone = UI.dialog({
      title: c.key ? t('Karte {schluessel}', { schluessel: c.key }) : t('Karte'),
      wide: true,
      className: 'card-dialog',
      isDirty: () => !!ed && (ed.get() !== c.description || title.value !== c.title || (due.value || null) !== c.dueDate || !same(chosenPeople(), c.people) || !same(chosenTags(), c.tags || [])
        || priority.value !== c.priority || blockedNow() !== c.blocked || color.value() !== c.color
        || (!!estimate && estimate.value.trim() !== (c.estimate != null ? R.formatDuration(c.estimate) : ''))
        || (!!swimlane && (swimlane.value === '' ? null : Number(swimlane.value)) !== c.swimlaneId)),
      onClose: () => { if (ed) ed.destroy(); },
      body: [
        keyRow,
        el('div', { class: 'card-fields' }, UI.field(t('Titel'), title), UI.field(t('Spalte'), columnSelect)),
        cardGrid(
          [peopleField, tagField,
            el('fieldset', { class: 'dialog-fieldset blocked-field' }, el('legend', { text: t('Blockiert') }),
              el('div', { class: 'blocked-row' }, el('label', { class: 'person-choice' }, blocked, el('span', { text: t('Diese Karte ist blockiert') })), reason)),
            el('div', { class: 'color-field' }, color.node, colorHint)],
          [UI.field(t('Priorität'), priority), UI.field(t('Termin'), due), estimate ? UI.field(t('Schätzung'), estimate) : null, swimlane ? UI.field(t('Bahn'), swimlane) : null, flow]),
        el('div', { class: 'dialog-field' }, el('span', { text: t('Beschreibung') }), host, progress),
        commentsBox,
        historyBox,
      ],
      extra: [{
        label: t('Teilen'), run: () => splitFromDialog(2),
      }, {
        label: t('Aufteilen…'), run: () => splitFromDialog(null),
      }, {
        label: t('Löschen…'), danger: true,
        run: async () => {
          if (!(await UI.confirm(t('Die Karte «{karte}» löschen?', { karte: c.title }), t('Löschen'), { danger: true, title: t('Karte löschen') }))) return undefined;
          await ctx.backend.deleteCard(c.id);
          return { deleted: c.id };
        },
      }],
      onSubmit: saveCard,
    });
    // der Editor braucht sein Element in der Seite: der Dialog steht jetzt
    ed = global.NoNotesEditor.create(host, {
      value: c.description,
      kind: 'followup-card',
      mode: c.description.trim() ? 'preview' : 'edit',
      remember: false,
      people: false,
      questionKinds: false,
      onInput: text => drawProgress(text),
      confirm: (text, opts) => UI.confirm(text, opts && opts.okLabel),
      showMenu: (items, x, y) => UI.contextMenu(items, x, y),
      onError: e => { progress.textContent = UI.errorText(e); },
    });
    if (options && options.describe) ed.focus();
    else if (!c.description.trim()) title.focus();
    return dialogDone;
  }

  /** Die Felder des Kartendialogs in Zeilen: je Zeile links ein Feld, rechts eines, beide unten bündig – so stehen etwa der Grund
   *  für «Blockiert» und die Schätzung auf einer Linie. left und right: Felder (null fällt weg); fehlt rechts eines, bleibt die
   *  Stelle leer. */
  function cardGrid(left, right) {
    const l = left.filter(Boolean);
    const r = right.filter(Boolean);
    const cells = [];
    for (let i = 0; i < Math.max(l.length, r.length); i++) {
      cells.push(l[i] || el('div', { class: 'card-grid-gap', 'aria-hidden': 'true' }));
      cells.push(r[i] || el('div', { class: 'card-grid-gap', 'aria-hidden': 'true' }));
    }
    return el('div', { class: 'card-grid' }, cells);
  }

  /** Teilen einer Karte: n = 2 («Teilen») oder null («Aufteilen…»: die Zahl wird gefragt). Die Titel lassen sich anpassen; die
   *  Vorschau zeigt, wie sich eine Schätzung verteilt. Ergibt { cards } oder null. */
  async function splitCard(ctx, c, n) {
    const count = el('input', { type: 'number', name: 'parts', min: 2, max: 20, step: 1, value: String(n || 3), inputmode: 'numeric' });
    const list = el('ol', { class: 'split-titles' });
    const share = el('p', { class: 'hint split-share' });
    const base = c.title.replace(/\s*\(\d+\/\d+\)$/, '');
    let inputs = [];
    const draw = () => {
      const k = Math.max(2, Math.min(20, Number(count.value) || 2));
      const old = inputs.map(x => x.value);
      inputs = Array.from({ length: k }, (_, i) => el('input', { type: 'text', name: 'part', maxlength: R.TITLE_MAX, value: old[i] != null && old[i] !== `${base} (${i + 1}/${old.length})` ? old[i] : `${base} (${i + 1}/${k})`, 'aria-label': t('Titel von Teil {n}', { n: i + 1 }) }));
      list.replaceChildren(...inputs.map(x => el('li', null, x)));
      if (c.estimate != null) {
        const each = Math.floor(c.estimate / k);
        share.textContent = t('Die Schätzung {schaetzung} wird verteilt: {erste} für die erste Karte, {andere} für jede weitere. Erfasste Arbeit und Kommentare bleiben bei der ersten.', { schaetzung: R.formatDuration(c.estimate), erste: R.formatDuration(c.estimate - each * (k - 1)), andere: R.formatDuration(each) });
      } else share.textContent = t('Jede Karte bekommt Beschreibung, Termin, Priorität, Personen und Tags. Erfasste Arbeit und Kommentare bleiben bei der ersten.');
    };
    count.addEventListener('input', draw);
    draw();
    return UI.dialog({
      title: n ? t('Karte teilen') : t('Karte aufteilen'),
      lead: t('Aus «{karte}» werden mehrere Karten in derselben Spalte.', { karte: c.title }),
      submitLabel: n ? t('Teilen') : t('Aufteilen'),
      className: 'split-dialog',
      body: [n ? null : UI.field(t('In wie viele Karten?'), count), list, share],
      onSubmit: () => ctx.backend.splitCard(c.id, inputs.map(x => x.value)),
    });
  }

  /** Eine Datei aus der Zeit vor v0.10.0 ohne Spalte «Backlog»: welche Spalte ist die Ideensammlung? Ergibt true, wenn gewählt. */
  async function askBacklog(ctx, board) {
    const open = board.columns.filter(col => !col.isDone);
    if (!open.length) return false;
    const choice = el('select', { name: 'backlog' }, open.map((col, i) => el('option', { value: col.id, text: col.name, selected: i === 0 })));
    return UI.dialog({
      title: t('Welche Spalte ist die Ideensammlung?'),
      lead: t('Seit dieser Version hält FollowUp fest, wann eine Karte begonnen und wann sie abgeschlossen wurde. Begonnen ist sie, sobald sie aus der Ideensammlung (dem Backlog) kommt. Welche Spalte ist das auf diesem Board? Ändern lässt es sich später in den Einstellungen des Boards.'),
      submitLabel: t('Festlegen'),
      cancelLabel: t('Später'),
      className: 'backlog-dialog',
      body: [UI.field(t('Ideensammlung (Backlog)'), choice)],
      onSubmit: async () => { await ctx.backend.setBacklogColumn(Number(choice.value)); return true; },
    });
  }

  // ---------- Verlauf ----------

  const dueText = iso => (iso ? global.FollowUpExport.formatDate(iso) : t('kein Termin'));
  const laneText = name => name || t('Ohne Bahn');

  /** Der Satz zu einer Zeile des Verlaufs, in der Sprache der Oberfläche. */
  const HISTORY_TEXT = {
    'card.create': d => (d.splitFrom ? t('angelegt in «{spalte}», geteilt aus «{karte}»', { spalte: d.column, karte: d.splitFrom }) : t('angelegt in «{spalte}»', { spalte: d.column })),
    'card.move': d => t('verschoben von «{von}» nach «{nach}»', { von: d.from, nach: d.to }),
    'card.swimlane': d => t('Bahn gewechselt von «{von}» nach «{nach}»', { von: laneText(d.from), nach: laneText(d.to) }),
    'card.title': d => t('umbenannt von «{von}» in «{nach}»', { von: d.from, nach: d.to }),
    'card.description': d => (d.checklist && d.checklist.total ? t('Beschreibung geändert (Checkliste {erledigt} von {alle})', { erledigt: d.checklist.done, alle: d.checklist.total }) : t('Beschreibung geändert')),
    'card.due': d => t('Termin geändert von {von} auf {nach}', { von: dueText(d.from), nach: dueText(d.to) }),
    'card.people': d => [d.added && d.added.length ? t('zugeteilt: {namen}', { namen: d.added.join(', ') }) : '', d.removed && d.removed.length ? t('nicht mehr zugeteilt: {namen}', { namen: d.removed.join(', ') }) : ''].filter(Boolean).join('; '),
    'card.tags': d => [d.added && d.added.length ? t('Tag dazu: {namen}', { namen: d.added.join(', ') }) : '', d.removed && d.removed.length ? t('Tag weg: {namen}', { namen: d.removed.join(', ') }) : ''].filter(Boolean).join('; '),
    'tag.create': d => t('Tag «{tag}» angelegt', { tag: d.name }),
    'tag.rename': d => t('Tag «{von}» umbenannt in «{nach}»', { von: d.from, nach: d.to }),
    'tag.delete': d => t('Tag «{tag}» gelöscht', { tag: d.name }),
    'card.comment': () => t('kommentiert'),
    'card.comment.delete': d => (d.minutes ? t('Kommentar gelöscht (mit {zeit} Arbeit)', { zeit: R.formatDuration(d.minutes) }) : t('Kommentar gelöscht')),
    'card.time': d => (d.minutes < 0 ? t('Arbeit abgezogen: {zeit}', { zeit: R.formatDuration(-d.minutes) }) : t('Arbeit erfasst: {zeit}', { zeit: R.formatDuration(d.minutes) })) + (d.note ? ' – ' + d.note : ''),
    'card.estimate': d => t('Schätzung geändert von {von} auf {nach}', { von: d.from != null ? R.formatDuration(d.from) : t('keine'), nach: d.to != null ? R.formatDuration(d.to) : t('keine') }),
    'card.split': d => tn('geteilt in {n} Karte', 'geteilt in {n} Karten', (d.parts || []).length),
    'board.backlog': d => t('Ideensammlung ist jetzt «{spalte}»', { spalte: d.name }),
    'board.prefix': d => t('Kürzel der Karten: «{alt}» → «{neu}»', { alt: d.from, neu: d.to }),
    'board.import': d => t('Aus CSV importiert: {neu} neu, {geaendert} geändert', { neu: d.created, geaendert: d.updated }),
    'card.delete': d => t('gelöscht aus «{spalte}»', { spalte: d.column }),
    'column.create': d => t('Spalte «{spalte}» angelegt', { spalte: d.name }),
    'column.rename': d => t('Spalte «{von}» umbenannt in «{nach}»', { von: d.from, nach: d.to }),
    'column.wip': d => t('WIP-Limite von «{spalte}» geändert von {von} auf {nach}', { spalte: d.name, von: d.from == null ? t('keine') : d.from, nach: d.to == null ? t('keine') : d.to }),
    'column.split': d => t('Spalte «{spalte}» unterteilt in {namen}', { spalte: d.name, namen: (d.subs || []).join(', ') }),
    'column.unsplit': d => t('Unterteilung von «{spalte}» aufgehoben', { spalte: d.name }),
    'column.delete': d => (d.moved ? t('Spalte «{spalte}» gelöscht, {n} Karten nach «{nach}» verschoben', { spalte: d.name, n: d.moved, nach: d.to }) : t('Spalte «{spalte}» gelöscht', { spalte: d.name })),
    'column.contract': d => t('Vertrag von «{spalte}» geändert', { spalte: d.name }),
    'column.contract.remove': d => t('Vertrag von «{spalte}» entfernt', { spalte: d.name }),
    'column.exit': d => t('«{spalte}» ist ein Ausstieg', { spalte: d.name }),
    'column.exit.remove': d => t('«{spalte}» ist kein Ausstieg mehr', { spalte: d.name }),
    'structure.apply': d => t('Struktur von «{quelle}» übernommen ({n} Spalten)', { quelle: d.from || '?', n: d.columns }),
    'card.priority': d => t('Priorität geändert von «{von}» auf «{nach}»', { von: priorityName(d.from), nach: priorityName(d.to) }),
    'card.blocked': d => (d.reason ? t('blockiert: {grund}', { grund: d.reason }) : t('blockiert')),
    'card.unblocked': () => t('nicht mehr blockiert'),
    'column.sort': d => t('«{spalte}» nach Priorität geordnet', { spalte: d.name }),
    'swimlane.wip': d => t('WIP-Limite der Bahn «{bahn}» geändert von {von} auf {nach}', { bahn: d.name, von: d.from == null ? t('keine') : d.from, nach: d.to == null ? t('keine') : d.to }),
    'swimlanes.off': () => t('Bahnen ausgeschaltet'),
    'swimlanes.on': () => t('Bahnen eingeschaltet'),
    'swimlane.contract': d => t('Regeln der Bahn «{bahn}» geändert', { bahn: d.name }),
    'swimlane.contract.remove': d => t('Regeln der Bahn «{bahn}» entfernt', { bahn: d.name }),
    'swimlane.create': d => t('Bahn «{bahn}» angelegt', { bahn: d.name }),
    'swimlane.delete': d => t('Bahn «{bahn}» gelöscht', { bahn: d.name }),
  };

  /** Zeilen des Verlaufs als Listenpunkte; withCard: den Titel der Karte nennen (im Verlauf des ganzen Boards). */
  function historyItems(rows, withCard) {
    if (!rows.length) return [el('li', { class: 'hint', text: t('Noch nichts im Verlauf.') })];
    const fmt = new Intl.DateTimeFormat(global.NoNotesI18n.locale(), { dateStyle: 'medium', timeStyle: 'short' });
    return rows.map(r => {
      const make = HISTORY_TEXT[r.action];
      const text = make ? make(r.data || {}) : r.action;
      return el('li', { class: 'history-item', 'data-action': r.action },
        el('span', { class: 'history-when', text: fmt.format(new Date(r.at)) + (r.author ? ' · ' + r.author : '') }),
        el('span', { class: 'history-what' }, withCard && r.cardTitle ? el('strong', { text: r.cardTitle + ': ' }) : null, text));
    });
  }

  /** Verlauf des Boards: was sich geändert hat, das Neueste zuerst, mit Suche und «Weitere laden». */
  async function history(ctx) {
    const PAGE = 100;
    let rows = await ctx.backend.listHistory({ limit: PAGE });
    const list = el('ul', { class: 'history-list' });
    const search = el('input', { type: 'search', name: 'q', placeholder: t('Im Verlauf suchen…'), 'aria-label': t('Im Verlauf suchen') });
    const more = el('button', { type: 'button', class: 'small', text: t('Weitere laden') });
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const items = historyItems(rows, true);
      list.replaceChildren(...(q ? items.filter(li => li.textContent.toLowerCase().includes(q)) : items));
    };
    search.addEventListener('input', draw);
    more.hidden = rows.length < PAGE;
    more.addEventListener('click', async () => {
      const next = await ctx.backend.listHistory({ limit: PAGE, before: rows[rows.length - 1].id });
      rows = rows.concat(next);
      more.hidden = next.length < PAGE;
      draw();
    });
    draw();
    return UI.dialog({
      title: t('Verlauf'),
      wide: true,
      className: 'history-dialog',
      lead: t('Was sich auf diesem Board geändert hat, das Neueste zuerst. Der Verlauf liegt in der Board-Datei.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      body: [search, list, more],
    });
  }

  // ---------- Personen, Bahnen ----------

  /** Eine Liste zum Verwalten (Personen, Bahnen): anlegen, umbenennen, ordnen, löschen. Jede Änderung gilt sofort.
   *  spec: { title, lead, addLabel, placeholder, list() → [{ id, name }], create(name), rename(id, name), remove(item), move(id, index) }. */
  async function manageList(spec) {
    const list = el('ul', { class: 'manage-list' });
    const error = el('p', { class: 'hint form-error', role: 'alert' });
    const name = el('input', { type: 'text', name: 'newName', maxlength: R.NAME_MAX, autocomplete: 'off', placeholder: spec.placeholder, 'aria-label': spec.addLabel });
    const run = async fn => {
      error.textContent = '';
      try { await fn(); } catch (e) { error.textContent = UI.errorText(e); }
      await draw();
    };
    const draw = async () => {
      const items = await spec.list();
      list.replaceChildren(...(items.length ? items.map((item, i) => {
        const input = el('input', { type: 'text', maxlength: R.NAME_MAX, value: item.name, 'aria-label': t('Name') });
        input.addEventListener('change', () => run(() => spec.rename(item.id, input.value)));
        return el('li', { 'data-id': item.id }, input, spec.mark ? spec.mark(item) : null,
          spec.move ? el('button', { type: 'button', class: 'small ghost', title: t('Nach oben'), 'aria-label': t('Nach oben'), disabled: i === 0, text: '↑', on: { click: () => run(() => spec.move(item.id, i - 1)) } }) : null,
          spec.move ? el('button', { type: 'button', class: 'small ghost', title: t('Nach unten'), 'aria-label': t('Nach unten'), disabled: i === items.length - 1, text: '↓', on: { click: () => run(() => spec.move(item.id, i + 1)) } }) : null,
          spec.edit ? el('button', { type: 'button', class: 'small', text: spec.editLabel, on: { click: () => run(() => spec.edit(item)) } }) : null,
          el('button', { type: 'button', class: 'small danger', text: t('Löschen'), on: { click: () => run(() => spec.remove(item)) } }));
      }) : [el('li', { class: 'hint', text: spec.empty })]));
    };
    const add = () => run(async () => { await spec.create(name.value); name.value = ''; name.focus(); });
    name.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } });
    await draw();
    const head = spec.head ? await spec.head(run) : null;
    return UI.dialog({
      title: spec.title, lead: spec.lead, cancelLabel: t('Schliessen'), onSubmit: null,
      body: [head, list, el('div', { class: 'manage-add' }, name, el('button', { type: 'button', text: spec.addLabel, on: { click: add } })), error],
    });
  }

  /** Personen des Boards: wer Karten zugeteilt bekommen kann. */
  async function people(ctx) {
    return manageList({
      title: t('Personen'),
      lead: t('Wer auf diesem Board arbeitet. Eine Karte kann einer oder mehreren Personen zugeteilt sein.'),
      addLabel: t('Person anlegen'), placeholder: t('Name der Person'), empty: t('Noch keine Personen.'),
      list: async () => (await ctx.backend.getBoard()).people,
      create: n => ctx.backend.createPerson({ name: n }),
      rename: (id, n) => ctx.backend.updatePerson(id, { name: n }),
      remove: async item => { if (await UI.confirm(t('«{name}» löschen? Die Karten bleiben, ohne diese Person.', { name: item.name }), t('Löschen'), { danger: true, title: t('Person löschen') })) await ctx.backend.deletePerson(item.id); },
    });
  }

  /** Tags des Boards: Stichworte mit Farbe, beliebig viele je Karte. */
  async function tags(ctx) {
    return manageList({
      title: t('Tags'),
      lead: t('Tags sind Stichworte für Karten, zum Beispiel «Bug», «Kunde» oder «Idee». Eine Karte kann mehrere tragen; die Leiste über dem Board filtert danach.'),
      addLabel: t('Tag anlegen'), placeholder: t('Name des Tags'), empty: t('Noch keine Tags.'),
      list: async () => (await ctx.backend.getBoard()).tags,
      create: n => ctx.backend.createTag({ name: n }),
      rename: (id, n) => ctx.backend.updateTag(id, { name: n }),
      move: (id, index) => ctx.backend.moveTag(id, index),
      editLabel: t('Farbe…'),
      edit: async item => {
        const color = swatches('tagColor', 'card', item.color, t('Farbe'));
        await UI.dialog({ title: t('Tag «{tag}»', { tag: item.name }), className: 'tag-dialog', body: [color.node], onSubmit: () => ctx.backend.updateTag(item.id, { color: color.value() }) });
      },
      remove: async item => { if (await UI.confirm(tn('Den Tag «{name}» löschen? {n} Karte verliert ihn.', 'Den Tag «{name}» löschen? {n} Karten verlieren ihn.', item.count, { name: item.name }), t('Löschen'), { danger: true, title: t('Tag löschen') })) await ctx.backend.deleteTag(item.id); },
      mark: item => el('span', { class: 'card-tag', 'data-card-color': item.color || null, text: tn('{n} Karte', '{n} Karten', item.count) }),
    });
  }

  /** Bahnen des Boards: Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. */
  async function swimlanes(ctx) {
    return manageList({
      title: t('Bahnen'),
      lead: t('Bahnen teilen das Board in Zeilen quer über alle Spalten, zum Beispiel je Projekt, Kunde oder Dringlichkeit. Karten ohne Bahn stehen zuunterst. Eine Bahn kann eigene Limiten und Regeln haben (Expedite, Fixed Date).'),
      head: async run => {
        const on = el('input', { type: 'checkbox', name: 'swimlanesOn', checked: (await ctx.backend.getBoard()).swimlanesOn !== false });
        on.addEventListener('change', () => run(() => ctx.backend.setBoardSettings({ swimlanesOn: on.checked })));
        return UI.option(on, t('Bahnen verwenden'), t('Ausgeschaltet zeigt das Board eine einzige Zeile. Zuteilung, Regeln und Limiten der Bahnen bleiben gespeichert, gelten aber nicht, bis du die Bahnen wieder einschaltest.'));
      },
      addLabel: t('Bahn anlegen'), placeholder: t('Name der Bahn'), empty: t('Noch keine Bahnen: das Board hat eine einzige Zeile.'),
      list: async () => (await ctx.backend.getBoard()).swimlanes,
      create: n => ctx.backend.createSwimlane({ name: n }),
      rename: (id, n) => ctx.backend.updateSwimlane(id, { name: n }),
      move: (id, index) => ctx.backend.moveSwimlane(id, index),
      editLabel: t('Farbe, Limiten, Regeln…'),
      edit: async item => { const board = await ctx.backend.getBoard(); await swimlane(ctx, board.swimlanes.find(x => x.id === item.id), board); },
      remove: async item => { if (await UI.confirm(t('Die Bahn «{name}» löschen? Ihre Karten bleiben in ihren Spalten, ohne Bahn.', { name: item.name }), t('Löschen'), { danger: true, title: t('Bahn löschen') })) await ctx.backend.deleteSwimlane(item.id); },
    });
  }

  // ---------- Export ----------

  /** Board als Datei: Markdown (lesbar, mit Beschreibungen) oder CSV (eine Zeile je Karte). */
  async function exportBoard(ctx, board) {
    const X = global.FollowUpExport;
    const md = el('input', { type: 'radio', name: 'format', value: 'md', checked: true });
    const csv = el('input', { type: 'radio', name: 'format', value: 'csv' });
    return UI.dialog({
      title: t('Board exportieren'),
      lead: t('Exportiert werden alle Karten des Boards, unabhängig vom Filter. Die Board-Datei selbst gibt «Kopie herunterladen (.sqlite)».'),
      submitLabel: t('Exportieren'),
      body: [el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Format') }),
        UI.option(md, t('Markdown (.md)'), t('Ein lesbares Dokument: je Spalte ein Abschnitt, je Karte Titel, Angaben und Beschreibung.')),
        UI.option(csv, t('Tabelle (.csv)'), t('Eine Zeile je Karte mit Spalte, Bahn, Termin, Personen und Checkliste; für Excel und andere Tabellenprogramme.')))],
      onSubmit: () => {
        if (csv.checked) ctx.shell.downloadText(X.fileName(board, 'csv'), X.toCsv(board), 'text/csv;charset=utf-8');
        else ctx.shell.downloadText(X.fileName(board, 'md'), X.toMarkdown(board), 'text/markdown;charset=utf-8');
        return true;
      },
    });
  }

  /** Karten aus einer CSV ins offene Board: Beispiel herunterladen, Datei wählen, Vorschau (was entsteht, was sich ändert, welche
   *  Zeilen nicht gehen), dann importieren. Ergibt den Bericht von importCards oder null. */
  async function importCsv(ctx, board) {
    const X = global.FollowUpExport;
    let parsed = null;
    let chosen = '';
    const preview = el('div', { class: 'import-preview', 'aria-live': 'polite' },
      el('p', { class: 'hint', text: t('Noch keine Datei gewählt.') }));
    const lineText = err => (err.line ? t('Zeile {n}: {grund}', { n: err.line, grund: UI.errorText(err) }) : UI.errorText(err));
    const names = list => list.join(', ');
    async function draw() {
      const lines = [];
      const report = parsed.rows.length ? await ctx.backend.previewImport(parsed.rows) : { created: 0, updated: 0, unchanged: 0, columns: [], people: [], tags: [], swimlanes: [], errors: [] };
      const errors = parsed.errors.concat(report.errors).sort((a, b) => (a.line || 0) - (b.line || 0));
      lines.push(el('p', { class: 'import-file', text: t('Datei: {datei}', { datei: chosen }) }));
      const facts = [
        tn('{n} neue Karte', '{n} neue Karten', report.created),
        tn('{n} Karte wird geändert', '{n} Karten werden geändert', report.updated),
      ];
      if (report.unchanged) facts.push(tn('{n} Karte bleibt gleich', '{n} Karten bleiben gleich', report.unchanged));
      lines.push(el('p', { class: 'import-summary', text: facts.join(' · ') }));
      const made = [];
      if (report.columns.length) made.push(el('li', { text: t('Neue Spalten: {namen}', { namen: names(report.columns) }) }));
      if (report.people.length) made.push(el('li', { text: t('Neue Personen: {namen}', { namen: names(report.people) }) }));
      if (report.tags.length) made.push(el('li', { text: t('Neue Tags: {namen}', { namen: names(report.tags) }) }));
      if (report.swimlanes.length) made.push(el('li', { text: t('Neue Bahnen: {namen}', { namen: names(report.swimlanes) }) }));
      if (parsed.ignored.length) made.push(el('li', { text: t('Nicht verwendete Spalten der Datei: {namen}', { namen: names(parsed.ignored) }) }));
      if (made.length) lines.push(el('ul', { class: 'import-made' }, made));
      if (errors.length) {
        lines.push(el('p', { class: 'import-errors-head', text: tn('{n} Zeile wird nicht übernommen:', '{n} Zeilen werden nicht übernommen:', errors.length) }));
        lines.push(el('ul', { class: 'import-errors' }, errors.slice(0, 50).map(e => el('li', { text: lineText(e) })),
          errors.length > 50 ? el('li', { text: '…' }) : null));
      }
      preview.replaceChildren(...lines);
      return report;
    }
    const value = await UI.dialog({
      title: t('Karten aus CSV importieren'),
      lead: t('Eine Zeile je Karte, mit Überschriften wie im CSV-Export. Zeilen mit einer ID aus diesem Board ändern die Karte (auch die Spalte), alle anderen werden neue Karten. Fehlende Spalten, Personen, Tags und Bahnen werden angelegt. Vor dem Import siehst du, was geschieht.'),
      submitLabel: t('Importieren'),
      wide: true,
      className: 'import-dialog',
      body: [preview],
      extra: [
        { label: t('Datei wählen…'), run: async () => {
          const file = await ctx.shell.readTextFile('.csv,.txt');
          if (!file) return undefined;
          chosen = file.fileName;
          parsed = X.fromCsv(file.text, board);
          await draw();
          return undefined;
        } },
        { label: t('Beispiel-CSV herunterladen'), run: () => { ctx.shell.downloadText(t('FollowUp-Beispiel.csv'), X.sampleCsv(board), 'text/csv;charset=utf-8'); return undefined; } },
      ],
      onSubmit: async () => {
        if (!parsed) throw new Error(t('Bitte zuerst eine CSV-Datei wählen.'));
        if (!parsed.rows.length) throw new Error(t('In der Datei ist keine Zeile, die sich übernehmen lässt.'));
        const report = await ctx.backend.importCards(parsed.rows);
        // Zeilen, die schon beim Lesen nicht gingen, zählen mit
        return Object.assign(report, { errors: parsed.errors.concat(report.errors) });
      },
    });
    return value;
  }

  // ---------- Board ----------

  async function settings(ctx, board) {
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, value: board.name, autocomplete: 'off', placeholder: t('Unbenanntes Board') });
    const warn = el('input', { type: 'radio', name: 'wipMode', value: 'warn', checked: board.wipMode !== 'block' });
    const block = el('input', { type: 'radio', name: 'wipMode', value: 'block', checked: board.wipMode === 'block' });
    const author = el('input', { type: 'text', name: 'author', maxlength: R.NAME_MAX, value: ctx.shell.author(), autocomplete: 'name' });
    const meNow = ctx.shell.me ? ctx.shell.me() : null;
    const self = board.people.length ? el('select', { name: 'me', on: { change: () => { const p = board.people.find(x => String(x.id) === self.value); if (p) author.value = p.name; } } },
      [el('option', { value: '', text: t('– niemand gewählt –') })].concat(board.people.map(p => el('option', { value: String(p.id), text: p.name, selected: p.id === meNow })))) : null;
    const accent = swatches('accent', 'accent', board.accent, t('Hauptfarbe des Boards'));
    accent.node.querySelector('.swatch-none').hidden = true; // ein Board hat immer eine Hauptfarbe
    const COLOR_MODES = { manual: () => t('von Hand (je Karte)'), swimlane: () => t('nach Bahn'), priority: () => t('nach Priorität'), person: () => t('nach Person'), tag: () => t('nach Tag') };
    const cardColors = el('select', { name: 'cardColors' }, R.CARD_COLOR_MODES.map(m => el('option', { value: m, text: COLOR_MODES[m](), selected: board.cardColors === m })));
    const count = (inputName, value, max) => el('input', { type: 'number', name: inputName, min: 1, max, step: 1, inputmode: 'numeric', value: value != null ? String(value) : '' });
    const backlog = el('select', { name: 'backlog' }, board.columns.filter(col => !col.isDone).map(col => el('option', { value: col.id, text: col.name, selected: col.id === board.backlogColumn })));
    const timeTracking = el('input', { type: 'checkbox', name: 'timeTracking', checked: !!board.timeTracking });
    const estimates = el('input', { type: 'checkbox', name: 'estimates', checked: !!board.estimates });
    const prefix = el('input', { type: 'text', name: 'cardPrefix', maxlength: 6, value: board.cardPrefix || '', autocomplete: 'off', spellcheck: 'false', class: 'prefix-input' });
    const personWip = count('personWip', board.personWip, 99);
    const agingDays = count('agingDays', board.agingDays, 365);
    return UI.dialog({
      title: t('Board-Einstellungen'),
      wide: true,
      body: [
        el('div', { class: 'card-fields' }, UI.field(t('Name des Boards'), name),
          UI.field(t('Kürzel der Karten'), prefix, t('Vor der Nummer jeder Karte, etwa «{schluessel}». Links finden die Karte auch nach einer Änderung.', { schluessel: `${board.cardPrefix || 'FU'}-12` }))),
        self ? el('div', { class: 'card-fields' },
          UI.field(t('Das bin ich'), self, t('Wer du in diesem Board bist. Erinnerungen kommen dann nur für deine Karten und Karten ohne Person. Gilt für diesen Browser.')),
          UI.field(t('Dein Name'), author, t('Steht im Verlauf neben deinen Änderungen. Gilt für diesen Browser, nicht für das Board.')))
          : UI.field(t('Dein Name'), author, t('Steht im Verlauf neben deinen Änderungen. Gilt für diesen Browser, nicht für das Board.')),
        el('div', { class: 'card-fields' }, accent.node, UI.field(t('Karten einfärben'), cardColors, t('Die Farbe einer Karte: von Hand gewählt oder aus Bahn, Priorität oder Person abgeleitet.'))),
        el('div', { class: 'limit-row' },
          UI.field(t('Limite je Person'), personWip, t('Höchstens so viele Karten je Person gleichzeitig in Arbeit. Leer: keine.')),
          UI.field(t('Karte liegt lange'), agingDays, t('Ab so vielen Tagen in derselben Spalte wird eine Karte in Arbeit markiert. Leer: aus.'))),
        board.columns.length ? UI.field(t('Ideensammlung (Backlog)'), backlog, t('Was hier und links davon liegt, ist noch nicht begonnen. Kommt eine Karte heraus, gilt sie als begonnen; in einer Erledigt-Spalte als abgeschlossen.')) : null,
        el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: t('Arbeit und Zeit') }),
          UI.option(timeTracking, t('Arbeit protokollieren'), t('Kommentare können Arbeit mit Zeit erfassen: die Schaltfläche «Arbeit protokollieren» oder eine Zeile «/protocol 1h 30m Testlauf».')),
          UI.option(estimates, t('Zeitschätzungen'), t('Jede Karte kann eine Schätzung tragen, zum Beispiel 1d 4h (ein Tag hat 8 Stunden, eine Woche 5 Tage).'))),
        el('fieldset', { class: 'dialog-fieldset' },
          el('legend', { text: t('WIP-Limiten') }),
          UI.option(warn, t('Hinweisen'), t('Eine überfüllte Spalte wird rot. Karten lassen sich trotzdem hineinlegen.')),
          UI.option(block, t('Durchsetzen'), t('In eine volle Spalte kommt keine weitere Karte.'))),
      ],
      onSubmit: async () => {
        ctx.shell.setAuthor(author.value);
        if (self && ctx.shell.setMe) ctx.shell.setMe(self.value || null);
        await ctx.backend.setBoardName(name.value);
        await ctx.backend.setWipMode(block.checked ? 'block' : 'warn');
        if (board.columns.length && Number(backlog.value) !== board.backlogColumn) await ctx.backend.setBacklogColumn(Number(backlog.value));
        await ctx.backend.setBoardSettings({ accent: accent.value() || board.accent, cardColors: cardColors.value, personWip: personWip.value.trim() === '' ? null : personWip.value.trim(), agingDays: agingDays.value.trim() === '' ? null : agingDays.value.trim(), timeTracking: timeTracking.checked, estimates: estimates.checked, cardPrefix: prefix.value });
        return true;
      },
    });
  }

  /** Die mitgelieferten Strukturen als Auswahl: je eine Zeile mit Name, Zweck und den Spalten. Ergibt { nodes, chosen() }. */
  function templateChoice(name, preselect) {
    const entries = T.list().map(x => [x, el('input', { type: 'radio', name, value: x.id, checked: x.id === preselect })]);
    const nodes = entries.map(([x, radio]) => el('label', { class: 'option template-option' }, radio,
      el('span', null, el('span', { class: 'template-name', text: x.name }), el('small', { text: x.description }), structureChips(x.structure))));
    return { nodes, chosen: () => { const hit = entries.find(([, radio]) => radio.checked); return hit ? hit[0] : null; } };
  }

  /** Neues Board: mit einer mitgelieferten Struktur, leer oder mit der Struktur eines anderen Boards (aus dessen Datei, ohne Karten). */
  async function newBoard(ctx) {
    let fromFile = null;
    const name = el('input', { type: 'text', name: 'name', maxlength: R.NAME_MAX, autocomplete: 'off', placeholder: t('Unbenanntes Board') });
    const templates = templateChoice('start', 'simple');
    const empty = el('input', { type: 'radio', name: 'start', value: 'empty' });
    const file = el('input', { type: 'radio', name: 'start', value: 'file' });
    const chosen = el('div', { class: 'structure-chosen' });
    const pick = el('button', { type: 'button', class: 'small', text: t('Board-Datei wählen…'), on: { click: async () => {
      try {
        const picked = await ctx.shell.readStructureFile();
        if (!picked) return;
        R.cleanStructure(picked.structure); // ein Board ohne Spalten hat keine Struktur
        fromFile = picked;
        file.checked = true;
        chosen.replaceChildren(el('p', { class: 'hint', text: t('Struktur von «{board}» ({datei}):', { board: picked.structure.name, datei: picked.fileName }) }), structureChips(picked.structure));
      } catch (e) { chosen.replaceChildren(el('p', { class: 'hint form-error', text: UI.errorText(e) })); }
    } } });
    return UI.dialog({
      title: t('Neues Board'),
      wide: true,
      lead: t('Das neue Board kommt zu den bestehenden dazu; das offene bleibt und ist über den Namen oben wieder zu erreichen. Es liegt zuerst nur in diesem Browser.'),
      submitLabel: t('Board anlegen'),
      body: [
        UI.field(t('Name des Boards'), name),
        el('fieldset', { class: 'dialog-fieldset template-list' },
          el('legend', { text: t('Womit beginnen?') }),
          templates.nodes,
          UI.option(empty, t('Leer'), t('Ohne Spalten; du baust die Struktur selbst.')),
          UI.option(file, t('Struktur eines anderen Boards'), t('Übernimmt Spalten, Limiten und Verträge aus einer Board-Datei, ohne deren Karten.')),
          el('div', { class: 'suboption' }, pick),
          chosen),
      ],
      onSubmit: async () => {
        if (file.checked && !fromFile) throw new Error(t('Bitte zuerst eine Board-Datei wählen.'));
        const template = templates.chosen();
        const structure = file.checked ? fromFile.structure : empty.checked ? null : template.structure;
        const done = await ctx.shell.newBoard(name.value, structure);
        return done ? true : undefined;
      },
    });
  }

  /** Eine mitgelieferte Struktur wählen (für das offene Board). Ergibt { fileName, structure, sameBoard } wie readStructureFile oder null. */
  async function pickTemplate() {
    const templates = templateChoice('template', 'simple');
    return UI.dialog({
      title: t('Mitgelieferte Struktur wählen'),
      wide: true,
      lead: t('Jede Struktur lässt sich danach frei anpassen: Spalten, Unterstatus, Limiten und Verträge.'),
      submitLabel: t('Weiter'),
      body: [el('fieldset', { class: 'dialog-fieldset template-list' }, el('legend', { class: 'sr-only', text: t('Mitgelieferte Strukturen') }), templates.nodes)],
      onSubmit: () => ({ fileName: '', structure: templates.chosen().structure, sameBoard: false }),
    });
  }

  /** Board-Check: Hinweise zum Aufbau des offenen Boards. */
  async function review(ctx, board) {
    const marks = { warn: '!', tip: '→', ok: '✓' };
    const items = T.review(board).map(h => el('li', { class: 'review-item review-' + h.level, 'data-code': h.code },
      el('span', { class: 'review-mark', 'aria-hidden': 'true', text: marks[h.level] }), el('span', { text: h.text })));
    return UI.dialog({
      title: t('Board prüfen'),
      lead: t('Hinweise zum Aufbau dieses Boards. Nichts wird geändert.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      body: [el('ul', { class: 'review-list' }, items)],
    });
  }

  // ---------- Struktur übernehmen ----------

  /** Übernimmt die Struktur eines anderen Boards in das offene. Hat das offene Board Spalten, wird jede einer neuen Spalte
   *  zugeordnet: dorthin kommen ihre Karten. picked: { fileName, structure, sameBoard } aus shell.readStructureFile(). */
  async function applyStructure(ctx, board, picked) {
    const structure = R.cleanStructure(picked.structure);
    const existing = laneList(board);
    const leaves = R.structureLeaves(structure);
    const suggestion = R.suggestMapping(existing, structure);
    const preview = el('ol', { class: 'structure-chips', 'aria-label': t('Spalten nach der Übernahme') });
    const selects = new Map();
    const mapping = () => Object.fromEntries([...selects].map(([id, sel]) => [id, sel.value]));
    const drawPreview = () => {
      preview.replaceChildren(...R.previewMapping(existing, structure, mapping()).map(p => {
        const count = tn('{n} Karte', '{n} Karten', p.cards);
        const text = p.wipLimit == null ? `${p.label} · ${count}` : t('{name} · {karten} (höchstens {n})', { name: p.label, karten: count, n: p.wipLimit });
        const over = p.state === 'over' || p.parentState === 'over';
        return el('li', { class: 'chip' + (over ? ' chip-over' : ''), 'data-state': over ? 'over' : p.state, text });
      }));
    };
    const rows = existing.map(col => {
      const sel = el('select', { 'data-existing': col.id, 'aria-label': t('Neue Spalte für «{spalte}»', { spalte: col.label }), on: { change: drawPreview } },
        el('option', { value: '', text: t('Bitte wählen…') }),
        leaves.map((l, i) => el('option', { value: i, text: l.label, selected: suggestion[col.id] === i })));
      selects.set(col.id, sel);
      return el('tr', null,
        el('th', { scope: 'row' }, el('span', { class: 'map-name', text: col.label }), el('small', { text: tn('{n} Karte', '{n} Karten', col.cards) })),
        el('td', { class: 'map-arrow', 'aria-hidden': 'true', text: '→' }),
        el('td', null, sel));
    });
    drawPreview();
    const body = [];
    if (picked.sameBoard) body.push(el('p', { class: 'hint', text: t('Hinweis: Die gewählte Datei ist dieses Board selbst (ein anderer Stand).') }));
    if (existing.length) {
      body.push(
        el('p', { class: 'dialog-lead', text: t('Die neuen Spalten ersetzen die bestehenden. Wähle für jede bestehende Spalte, in welche neue Spalte ihre Karten kommen.') }),
        el('table', { class: 'map-table' },
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: t('Bestehende Spalte') }), el('th', { 'aria-hidden': 'true' }), el('th', { scope: 'col', text: t('Neue Spalte') }))),
          el('tbody', null, rows)),
        el('p', { class: 'map-preview-title', text: t('Ergebnis') }));
    } else {
      body.push(el('p', { class: 'dialog-lead', text: t('Das Board hat noch keine Spalten. Es bekommt diese:') }));
    }
    body.push(preview, el('p', { class: 'hint', text: t('Übernommen werden Spalten, Unterstatus, Limiten, Verträge und der Umgang mit Limiten. Karten kommen keine mit.') }));
    return UI.dialog({
      title: t('Struktur von «{board}» übernehmen', { board: structure.name || picked.fileName }),
      wide: true,
      submitLabel: t('Struktur übernehmen'),
      body,
      onSubmit: () => ctx.backend.applyStructure(structure, mapping()),
    });
  }

  // ---------- Sicherungen ----------

  const REASONS = {
    opened: () => t('gespeicherter Stand beim Öffnen'),
    periodic: () => t('gespeicherter Stand, alle 30 Minuten'),
    'opened-other': () => t('vor dem Öffnen eines anderen Boards'),
    'new-board': () => t('vor einem neuen Board'),
    'replaced-by-file': () => t('vor dem Laden der geänderten Datei'),
    'file-overwritten': () => t('Stand der Datei vor dem Überschreiben'),
  };

  async function backups(ctx) {
    const list = await ctx.shell.listBackups();
    const fmt = new Intl.DateTimeFormat(global.NoNotesI18n.locale(), { dateStyle: 'medium', timeStyle: 'short' });
    const items = list.map(b => el('li', null,
      el('span', { text: `${fmt.format(new Date(b.at))} – ${REASONS[b.reason] ? REASONS[b.reason]() : b.reason}` }),
      el('button', { type: 'button', class: 'small', text: t('Herunterladen'), on: { click: () => ctx.shell.downloadBackup(b.id) } })));
    return UI.dialog({
      title: t('Sicherungen'),
      lead: t('Bevor ein Board in dieser Seite ersetzt wird, bleibt sein letzter Stand hier im Browser (höchstens fünf). Eine Sicherung ist eine Board-Datei: herunterladen und mit «Board-Datei öffnen…» öffnen.'),
      cancelLabel: t('Schliessen'),
      onSubmit: null,
      body: [items.length ? el('ul', { class: 'backup-list' }, items) : el('p', { class: 'hint', text: t('Noch keine Sicherungen.') })],
    });
  }

  global.FollowUpDialogs = { simpleStructure, structureChips, laneList, contractLines, column, split, unsplit, contract, swimlane, moveCard, deleteColumn, card, history, people, tags, swimlanes, splitCard, askBacklog, exportBoard, importCsv, settings, priorityName, PRIORITY_MARKS, ruleLabel, swatches, accentName, newBoard, pickTemplate, review, applyStructure, backups };
})(window);

/* ---- packages/ui/board-view.js ---- */
/* FollowUp – die Board-Ansicht: Spalten nebeneinander, Karten darin, Ziehen mit der Maus, Bewegen mit der Tastatur.
   render(container, board, ctx, focus, view) zeichnet das ganze Board neu und gibt { shown, total } zurück (Karten nach dem Filter).
   ctx: { backend, act(fn, focus), moveCard(id, laneId, options), openCard, deleteCard, editColumn, editContract, editSwimlane, deleteColumn,
   splitColumn, unsplitColumn, addColumn, simpleStart, pickTemplate, pickStructure }; view: { filter, today }.

   Für einen Gastgeber, der FollowUp einbettet (packages/embed/embed.js, docs/EMBED.md), dazu wahlweise im ctx:
   - can: { addCard, moveCard, deleteCard, editColumns } – was die Ansicht anbietet (fehlt ein Eintrag, gilt er).
   - renderCard(card, { lane, board, column }) → Knoten oder null: der Inhalt der Karte (die Hülle mit Tastatur und Ziehen bleibt).
   - renderColumnHead(column, { board, parent }) → Knoten oder null: kommt in den Kopf der Spalte oder des Unterstatus.

   Eine unterteilte Spalte zeigt ihre zwei Unterstatus nebeneinander unter einem Kopf, getrennt durch eine gestrichelte Linie.
   Karten liegen in «Bahnen» der Spalten: gewöhnlichen Spalten und Unterstatus.

   Hat das Board Bahnen quer (Swimlanes), wird es ein Raster: oben die Köpfe der Spalten, darunter je Bahn eine Zeile mit einem
   Feld je Spalte, zuletzt «Ohne Bahn». Ein Feld, in das Karten kommen, trägt data-lane (Spalte oder Unterstatus) und im Raster
   data-swimlane (leer: ohne Bahn).

   Tastatur auf einer Karte: Enter öffnet, Pfeile wechseln die Karte, Alt+Pfeile verschieben sie, Entf löscht (mit Frage). */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const { t, tn } = I18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const el = UI.el;

  let drag = null; // { type: 'card' | 'column', id }
  const can = (ctx, what) => !ctx.can || ctx.can[what] !== false;
  /** Was ein Gastgeber in den Kopf einer Spalte legt (renderColumnHead); ein Fehler dort lässt die Spalte stehen. */
  function headExtra(ctx, col, extra) {
    if (typeof ctx.renderColumnHead !== 'function') return null;
    let node = null;
    try { node = ctx.renderColumnHead(col, extra); } catch (e) { global.console.warn(e); }
    return node && typeof node === 'object' && 'nodeType' in node ? el('span', { class: 'column-extra' }, node) : null;
  }

  /** Die Bahnen der Spalten von links nach rechts: gewöhnliche Spalten und die Unterstatus der unterteilten. */
  function lanes(board) {
    return board.columns.flatMap(c => (c.subs.length ? c.subs : [c]));
  }

  function clearMarks(container) {
    for (const n of container.querySelectorAll('.drop-marker')) n.remove();
    for (const n of container.querySelectorAll('.drop-before, .drop-after, .drop-target')) n.classList.remove('drop-before', 'drop-after', 'drop-target');
  }

  /** Die Karte, vor die eine gezogene Karte käme (null: ans Ende), nach der Höhe des Zeigers. */
  function cardBefore(list, y, draggedId) {
    const cards = [...list.querySelectorAll('.card')].filter(c => Number(c.dataset.id) !== draggedId);
    return cards.find(c => { const r = c.getBoundingClientRect(); return y <= r.top + r.height / 2; }) || null;
  }

  /** Zähler einer Spalte: gegen die Limite zählen die Karten ohne die der Bahnen, die nicht zählen (Expedite); die stehen als «+n». */
  function wipText(col) {
    if (col.wipLimit == null) return String(col.count);
    const extra = col.count - col.counted;
    return `${col.counted} / ${col.wipLimit}` + (extra > 0 ? ` +${extra}` : '');
  }

  function wipTitle(col) {
    const n = col.counted;
    if (col.wipLimit == null) return tn('{n} Karte', '{n} Karten', col.count);
    const extra = col.count - col.counted;
    const more = extra > 0 ? ' ' + tn('(dazu {n} Karte, die nicht gegen die Limite zählt)', '(dazu {n} Karten, die nicht gegen die Limite zählen)', extra) : '';
    if (col.wipState === 'over') return t('{n} Karten, WIP-Limite {limite} überschritten', { n, limite: col.wipLimit }) + more;
    return t('{n} von höchstens {limite} Karten', { n, limite: col.wipLimit }) + more;
  }

  function wipBadge(col) {
    return el('span', { class: 'wip', 'data-state': col.wipState, title: wipTitle(col), text: wipText(col) });
  }

  /** Erste Textzeile einer Beschreibung für die Karte: ohne Punkte der Checkliste und ohne Markdown-Zeichen. */
  function excerpt(text) {
    const line = String(text || '').split('\n').map(s => s.trim())
      .find(s => s && !/^(?:[-*+]|\d+[.)])\s+\[[ xX]\]/.test(s) && !/^(```|~~~|[-=*_]{3,}$|\|)/.test(s)) || '';
    const plain = line.replace(/^(#{1,6}|>|[-*+]|\d+[.)])\s+/, '').replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|==|`)/g, '').replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\s|$)/g, '$1$2').trim();
    return plain.length > 140 ? plain.slice(0, 139) + '…' : plain;
  }

  /** Ein Datum 'JJJJ-MM-TT' in der Schreibweise der Sprache; kurz: ohne Jahr, wenn es das laufende ist. */
  function formatDate(iso, short, today) {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const sameYear = short && today && today.slice(0, 4) === iso.slice(0, 4);
    const options = sameYear ? { day: '2-digit', month: '2-digit', timeZone: 'UTC' } : { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' };
    return new Intl.DateTimeFormat(I18n.locale(), options).format(date);
  }

  function dueTitle(state, iso) {
    const date = formatDate(iso);
    if (state === 'overdue') return t('Termin {datum}: überfällig', { datum: date });
    if (state === 'today') return t('Termin {datum}: heute', { datum: date });
    return t('Termin {datum}', { datum: date });
  }

  /** Marke «Vertrag» im Kopf einer Bahn: zeigt, dass der Eintritt geregelt ist; der Titel nennt die Punkte. */
  function contractMark(lane, ctx) {
    if (!lane.contract) return null;
    const lines = global.FollowUpDialogs.contractLines(lane.contract, ctx.lanes);
    if (!can(ctx, 'editColumns')) return el('span', { class: 'contract-mark contract-mark-static', title: t('Vertrag: {punkte}', { punkte: lines.join(' · ') }), text: '§' });
    return el('button', { type: 'button', class: 'contract-mark ghost small', title: t('Vertrag: {punkte}', { punkte: lines.join(' · ') }),
      'aria-label': t('Vertrag von «{spalte}» bearbeiten', { spalte: lane.name }), text: '§', on: { click: () => ctx.editContract(lane) } });
  }

  const hostSelector = (laneId, swimlaneId, grid) => `[data-lane="${Number(laneId)}"]` + (grid ? `[data-swimlane="${swimlaneId == null ? '' : Number(swimlaneId)}"]` : '');
  const hostKey = node => `${node.dataset.lane}|${node.dataset.swimlane || ''}`;

  function render(container, board, ctx, focus, view) {
    const v = view || {};
    const today = v.today || R.isoDate();
    const grid = board.swimlanes.length > 0 && board.swimlanesOn !== false;
    const state = {
      container, board, ctx, grid, today, shown: 0, total: 0,
      names: Object.fromEntries(board.people.map(p => [p.id, p.name])),
      tagNames: Object.fromEntries((board.tags || []).map(x => [x.id, x.name])),
      tags: new Map((board.tags || []).map(x => [x.id, x])),
      people: new Map(board.people.map(p => [p.id, p])),
      filter: R.cleanFilter(v.filter),
      all: lanes(board),
      rows: grid ? board.swimlanes.concat([{ id: null, name: t('Ohne Bahn') }]) : [{ id: null, name: '' }],
      soon: new Map(board.swimlanesOn === false ? [] : board.swimlanes.map(x => [x.id, x.dueWarnDays])), // «bald» je Bahn quer
    };
    ctx.lanes = global.FollowUpDialogs.laneList(board);
    const scroll = { left: container.scrollLeft, top: container.scrollTop,
      tops: new Map([...container.querySelectorAll('[data-lane]')].map(c => [hostKey(c), c.querySelector('.cards').scrollTop])) };
    // Angefangene Eingaben in «Karte hinzufügen» überstehen das Neuzeichnen (auch wenn es von aussen kommt); nur das Feld, aus
    // dem eben eine Karte entstand (focus.add ohne keep), wird leer.
    const drafts = new Map([...container.querySelectorAll('[data-lane]')].map(c => [hostKey(c), c.querySelector('.add-card input').value]));
    if (focus && focus.add != null && !focus.keep) drafts.delete(`${Number(focus.add)}|${focus.swimlane == null ? '' : Number(focus.swimlane)}`);
    const active = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.add-card') : null;
    const typing = active && container.contains(active) ? { key: hostKey(active.closest('[data-lane]')), at: document.activeElement.selectionStart } : null;

    container.replaceChildren();
    container.classList.toggle('board-empty', !board.columns.length);
    container.classList.toggle('board-lanes', grid && board.columns.length > 0);
    container.style.gridTemplateColumns = '';
    container.style.gridTemplateRows = '';
    if (!board.columns.length && !can(ctx, 'editColumns')) {
      container.append(el('div', { class: 'empty-state' }, el('h2', { text: t('Dieses Board hat noch keine Spalten.') })));
      return { shown: 0, total: 0 };
    }
    if (!board.columns.length) {
      container.append(el('div', { class: 'empty-state' },
        el('h2', { text: t('Dieses Board hat noch keine Spalten.') }),
        el('p', { text: t('Beginne mit einer einfachen Aufteilung, baue deine eigene oder übernimm die Struktur eines anderen Boards.') }),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'primary', id: 'emptySimpleBtn', text: t('Einfaches Kanban anlegen'), on: { click: ctx.simpleStart } }),
          el('button', { type: 'button', id: 'emptyTemplateBtn', text: t('Struktur wählen…'), on: { click: ctx.pickTemplate } }),
          el('button', { type: 'button', id: 'emptyColumnBtn', text: t('Eigene Spalte anlegen…'), on: { click: ctx.addColumn } }),
          el('button', { type: 'button', id: 'emptyStructureBtn', text: t('Struktur übernehmen…'), on: { click: ctx.pickStructure } }))));
      return { shown: 0, total: 0 };
    }
    if (grid) {
      container.style.gridTemplateColumns = `repeat(${state.all.length}, var(--col-w))`;
      container.style.gridTemplateRows = `auto auto repeat(${state.rows.length}, auto max-content)`; // max-content: eine Zeile ist so hoch wie ihre vollste Zelle, auch wenn das Board höher wird als das Fenster
    }
    let leaf = 0;
    board.columns.forEach((col, colIndex) => {
      const node = columnNode(state, col, colIndex);
      const width = col.subs.length || 1;
      if (grid) { node.style.gridColumn = `${leaf + 1} / span ${width}`; node.style.gridRow = '1 / -1'; }
      leaf += width;
      container.append(node);
    });
    if (grid) {
      state.rows.forEach((row, k) => {
        const count = state.all.reduce((n, lane) => n + lane.cards.filter(c => c.swimlaneId === row.id).length, 0);
        const D = global.FollowUpDialogs;
        const labels = D.laneList(board);
        const title = el('div', { class: 'swimlane-title' + (row.id == null ? ' swimlane-none' : ''), 'data-swimlane': row.id == null ? '' : row.id, 'data-color': row.color || null },
          el('h2', { class: 'swimlane-name', text: row.name }), el('span', { class: 'swimlane-count', text: tn('{n} Karte', '{n} Karten', count) }),
          row.id != null && row.wipLimit != null ? el('span', { class: 'wip swimlane-wip', 'data-state': row.wipState, title: t('{n} von höchstens {limite} Karten dieser Bahn in Arbeit', { n: row.count, limite: row.wipLimit }), text: `${row.count} / ${row.wipLimit}` }) : null,
          row.id != null && row.ignoresWip ? el('span', { class: 'swimlane-flag', title: t('Karten dieser Bahn zählen nicht gegen die Limiten der Spalten'), text: t('ohne Spaltenlimite') }) : null,
          row.id != null && row.contract && !can(ctx, 'editColumns') ? el('span', { class: 'contract-mark contract-mark-static', title: t('Regeln der Bahn: {punkte}', { punkte: D.contractLines(row.contract, labels).join(' · ') }), text: '§' }) : null,
          row.id != null && row.contract && can(ctx, 'editColumns') ? el('button', { type: 'button', class: 'contract-mark ghost small', title: t('Regeln der Bahn: {punkte}', { punkte: D.contractLines(row.contract, labels).join(' · ') }),
            'aria-label': t('Regeln der Bahn «{bahn}» bearbeiten', { bahn: row.name }), text: '§', on: { click: () => ctx.editSwimlane(row) } }) : null);
        title.style.gridRow = String(3 + 2 * k);
        container.append(title);
      });
    }

    container.scrollLeft = scroll.left;
    container.scrollTop = scroll.top;
    for (const c of container.querySelectorAll('[data-lane]')) {
      const top = scroll.tops.get(hostKey(c));
      if (top) c.querySelector('.cards').scrollTop = top;
      const draft = drafts.get(hostKey(c));
      if (draft) c.querySelector('.add-card input').value = draft;
    }
    const result = { shown: state.shown, total: state.total };
    let node = null;
    if (focus && focus.card != null) node = container.querySelector(`.card[data-id="${Number(focus.card)}"]`);
    else if (focus && focus.add != null) node = container.querySelector(`${hostSelector(focus.add, focus.swimlane, grid)} .add-card input`);
    else if (focus && focus.column != null) node = container.querySelector(`[data-menu-of="${Number(focus.column)}"]`);
    else if (!focus && typing) { // wer gerade tippt, tippt weiter
      node = [...container.querySelectorAll('[data-lane]')].find(c => hostKey(c) === typing.key);
      node = node ? node.querySelector('.add-card input') : null;
      if (node) { node.focus(); try { node.setSelectionRange(typing.at, typing.at); } catch (e) { /* ohne Auswahl */ } }
      return result;
    }
    if (node) node.focus();
    return result;
  }

  /** Der Knopf ⋯ einer Spalte oder eines Unterstatus mit seinem Menü. */
  function menuButton(col, label, items) {
    const button = el('button', {
      type: 'button', class: 'ghost small column-menu-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-menu-of': col.id,
      'aria-label': label, text: '⋯', on: { click: () => UI.popupMenu(button, items()) },
    });
    return el('div', { class: 'menu column-menu' }, button);
  }

  /** Füllt ein Feld (host) mit der Liste der Karten einer Bahn der Spalte – im Raster nur die der Bahn quer (row) – und dem Feld
   *  «Karte hinzufügen»; host nimmt gezogene Karten an. */
  function fillHost(state, lane, row, host) {
    const { container, ctx, grid } = state;
    const mine = grid ? lane.cards.filter(c => c.swimlaneId === row.id) : lane.cards;
    const cards = mine.filter(c => R.matchCard(c, state.filter, { today: state.today, isDone: lane.isDone, names: state.names, tagNames: state.tagNames, soonDays: state.soon.get(c.swimlaneId) }));
    state.total += mine.length;
    state.shown += cards.length;
    const where = grid && row.id != null ? t('Karten in «{spalte}», Bahn «{bahn}»', { spalte: lane.name, bahn: row.name }) : t('Karten in «{spalte}»', { spalte: lane.name });
    const list = el('ol', { class: 'cards', role: 'list', 'aria-label': where },
      cards.map((card, cardIndex) => cardNode(state, lane, row, cards, card, cardIndex)));
    const input = el('input', { type: 'text', maxlength: 300, autocomplete: 'off', placeholder: t('Karte hinzufügen…'), 'aria-label': t('Neue Karte in «{spalte}»', { spalte: lane.name }), 'aria-keyshortcuts': 'Enter Shift+Enter Tab Shift+Tab', title: t('Enter: Karte anlegen · Shift+Enter: anlegen und öffnen · Shift+Tab, Tab: zu den Karten') });
    const form = el('form', { class: 'add-card', hidden: !can(ctx, 'addCard'), on: { submit: ev => {
      ev.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      ctx.act(() => ctx.backend.createCard(lane.id, { title, swimlaneId: grid ? row.id : null }), { add: lane.id, swimlane: row.id });
    } } }, input);
    // Tastatur im Feld: Shift+Enter legt an und öffnet die Karte; Shift+Tab geht auf die unterste Karte dieser Spalte, Tab auf die
    // oberste der nächsten (dann weiter mit den Pfeilen); im leeren Feld führen auch die Pfeile zu den Karten.
    input.addEventListener('keydown', ev => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
      const laneIndex = state.all.indexOf(lane);
      const hostOf = li => (state.all[li] ? container.querySelector(hostSelector(state.all[li].id, row.id, grid)) : null);
      const cardsOf = li => { const h = hostOf(li); return h ? [...h.querySelectorAll('.card')] : []; };
      const go = (li, pick) => {
        const h = hostOf(li);
        if (!h) return false;
        const list = cardsOf(li);
        const next = list.length ? pick(list) : h.querySelector('.add-card input');
        if (!next) return false;
        next.focus();
        return true;
      };
      if (ev.key === 'Enter' && ev.shiftKey) {
        ev.preventDefault();
        const title = input.value.trim();
        if (title) ctx.createAndOpen(lane.id, { title, swimlaneId: grid ? row.id : null }, { add: lane.id, swimlane: row.id });
        return;
      }
      if (ev.key === 'Tab') {
        const done = ev.shiftKey ? (cardsOf(laneIndex).length ? go(laneIndex, l => l[l.length - 1]) : false) : go(laneIndex + 1, l => l[0]);
        if (done) ev.preventDefault();
        return;
      }
      if (input.value !== '' || ev.shiftKey) return;
      let moved = false;
      if (ev.key === 'ArrowUp') moved = cardsOf(laneIndex).length ? go(laneIndex, l => l[l.length - 1]) : false;
      else if (ev.key === 'ArrowLeft') moved = go(laneIndex - 1, l => l[l.length - 1]);
      else if (ev.key === 'ArrowRight') moved = go(laneIndex + 1, l => l[l.length - 1]);
      if (moved) ev.preventDefault();
    });

    host.dataset.lane = lane.id;
    if (grid) host.dataset.swimlane = row.id == null ? '' : row.id;
    const target = ev => { const before = cardBefore(list, ev.clientY, drag.id); return before; };
    host.addEventListener('dragover', ev => {
      if (!drag || drag.type !== 'card' || !can(ctx, 'moveCard')) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      clearMarks(container);
      const before = target(ev);
      const marker = el('li', { class: 'drop-marker', 'aria-hidden': 'true' });
      if (before) list.insertBefore(marker, before); else list.append(marker);
      host.classList.add('drop-target');
    });
    host.addEventListener('drop', ev => {
      if (!drag || drag.type !== 'card' || !can(ctx, 'moveCard')) return;
      ev.preventDefault();
      const d = drag;
      const before = target(ev);
      drag = null;
      clearMarks(container);
      const options = { beforeId: before ? Number(before.dataset.id) : null };
      if (grid) options.swimlaneId = row.id;
      ctx.moveCard(d.id, lane.id, options);
    });
    host.append(list, form);
  }

  /** Die Felder einer Bahn der Spalte: ohne Bahnen quer ist die Bahn selbst das Feld, im Raster je Bahn quer eines. */
  function laneFields(state, lane, node, firstRow) {
    if (!state.grid) { fillHost(state, lane, state.rows[0], node); return; }
    state.rows.forEach((row, k) => {
      const cell = el('div', { class: 'lane-cell' });
      cell.style.gridRow = String(firstRow + 2 * k);
      fillHost(state, lane, row, cell);
      node.append(cell);
    });
  }

  function columnNode(state, col, colIndex) {
    const { container, board, ctx, grid } = state;
    const columns = board.columns;
    const split = col.subs.length > 0;
    const move = delta => ctx.act(() => ctx.backend.moveColumn(col.id, colIndex + delta), { column: col.id });
    const menu = menuButton(col, t('Menü der Spalte «{spalte}»', { spalte: col.name }), () => [
      { label: t('Bearbeiten…'), run: () => ctx.editColumn(col) },
      split ? { label: t('Unterteilung aufheben'), run: () => ctx.unsplitColumn(col) } : { label: t('Unterteilen…'), run: () => ctx.splitColumn(col) },
      split ? null : { label: t('Vertrag…'), run: () => ctx.editContract(col) },
      split ? null : { label: t('Nach Priorität ordnen'), disabled: col.count < 2, run: () => ctx.act(() => ctx.backend.sortColumnByPriority(col.id), { column: col.id }) },
      { label: t('Nach links'), disabled: colIndex === 0, run: () => move(-1) },
      { label: t('Nach rechts'), disabled: colIndex === columns.length - 1, run: () => move(1) },
      { label: t('Löschen…'), danger: true, run: () => ctx.deleteColumn(col) },
    ].filter(Boolean));

    const columnsEditable = can(ctx, 'editColumns');
    const header = el('header', { class: 'column-head', draggable: columnsEditable ? 'true' : 'false', title: columnsEditable ? t('Ziehen, um die Spalte zu verschieben') : null },
      el('h2', { class: 'column-name', text: col.name }),
      col.isBacklog ? el('span', { class: 'backlog-mark', title: t('Ideensammlung (Backlog): was hier liegt, ist noch nicht begonnen'), text: t('Backlog') }) : null,
      col.isDone ? el('span', { class: 'done-mark', title: t('Erledigt-Spalte'), 'aria-label': t('Erledigt-Spalte'), text: '✓' }) : null,
      col.isExit ? el('span', { class: 'exit-mark', title: t('Ausstieg: hier gilt nur der Vertrag dieser Spalte'), 'aria-label': t('Ausstieg'), text: '⇥' }) : null,
      split ? null : contractMark(col, ctx),
      headExtra(ctx, col, { board, parent: null }),
      wipBadge(col),
      columnsEditable ? menu : null);

    const section = el('section', { class: 'column' + (split ? ' column-split' : ''), 'data-id': col.id, 'data-wip-state': col.wipState, 'data-color': col.color || null, 'aria-label': col.name }, header);
    if (split) {
      section.append(el('div', { class: 'subcolumns' }, col.subs.map((sub, subIndex) => {
        const subMenu = menuButton(sub, t('Menü des Unterstatus «{status}»', { status: sub.name }), () => [
          { label: t('Bearbeiten…'), run: () => ctx.editColumn(sub) },
          { label: t('Vertrag…'), run: () => ctx.editContract(sub, col) },
          { label: t('Nach Priorität ordnen'), disabled: sub.count < 2, run: () => ctx.act(() => ctx.backend.sortColumnByPriority(sub.id), { column: sub.id }) },
          { label: subIndex === 0 ? t('Nach rechts') : t('Nach links'), run: () => ctx.act(() => ctx.backend.moveColumn(sub.id, 1 - subIndex), { column: sub.id }) },
          { label: t('Unterteilung aufheben'), run: () => ctx.unsplitColumn(col) },
        ]);
        const node = el('div', { class: 'subcolumn', 'data-id': sub.id, 'data-wip-state': sub.wipState, role: 'group', 'aria-label': t('{spalte}, Unterstatus {status}', { spalte: col.name, status: sub.name }) },
          el('div', { class: 'sub-head' }, el('h3', { class: 'sub-name', text: sub.name }), contractMark(sub, { lanes: ctx.lanes, can: ctx.can, editContract: lane => ctx.editContract(lane, col) }), headExtra(ctx, sub, { board, parent: col }), wipBadge(sub), columnsEditable ? subMenu : null));
        if (grid) node.style.gridColumn = String(subIndex + 1);
        laneFields(state, sub, node, 3); // im Unterstatus beginnt das Raster bei seinem Kopf (Zeile 2 des Boards)
        return node;
      })));
    } else {
      laneFields(state, col, section, 4);
    }

    header.addEventListener('dragstart', ev => {
      drag = { type: 'column', id: col.id };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', col.name);
      section.classList.add('dragging');
    });
    header.addEventListener('dragend', () => { drag = null; section.classList.remove('dragging'); clearMarks(container); });

    const after = ev => { const r = section.getBoundingClientRect(); return ev.clientX >= r.left + r.width / 2; };
    section.addEventListener('dragover', ev => {
      if (!drag || drag.type !== 'column') return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      clearMarks(container);
      if (drag.id !== col.id) section.classList.add(after(ev) ? 'drop-after' : 'drop-before');
    });
    section.addEventListener('drop', ev => {
      if (!drag || drag.type !== 'column') return;
      ev.preventDefault();
      const d = drag;
      drag = null;
      clearMarks(container);
      if (d.id === col.id) return;
      const without = columns.map(c => c.id).filter(id => id !== d.id);
      const index = without.indexOf(col.id) + (after(ev) ? 1 : 0);
      ctx.act(() => ctx.backend.moveColumn(d.id, index), { column: d.id });
    });
    return section;
  }

  function cardNode(state, lane, row, cards, card, cardIndex) {
    const { container, ctx, grid, all } = state;
    const laneIndex = all.indexOf(lane);
    const D = global.FollowUpDialogs;
    const text = excerpt(card.description);
    const due = R.dueState(card.dueDate, state.today, lane.isDone, state.soon.get(card.swimlaneId));
    const people = card.people.map(id => state.people.get(id)).filter(Boolean);
    const mark = D.PRIORITY_MARKS[card.priority];
    const tags = (card.tags || []).map(id => state.tags.get(id)).filter(Boolean);
    const meta = [
      card.key ? el('span', { class: 'card-key', title: t('Schlüssel der Karte'), text: card.key }) : null,
      card.blocked != null ? el('span', { class: 'card-blocked', title: card.blocked ? t('Blockiert: {grund}', { grund: card.blocked }) : t('Blockiert'), text: card.blocked ? t('Blockiert: {grund}', { grund: card.blocked }) : t('Blockiert') }) : null,
      card.checklist.total ? el('span', { class: 'card-checklist', 'data-done': String(card.checklist.done === card.checklist.total),
        title: t('Checkliste: {erledigt} von {alle} erledigt', { erledigt: card.checklist.done, alle: card.checklist.total }),
        text: `☑ ${card.checklist.done}/${card.checklist.total}` }) : null,
      card.dueDate ? el('span', { class: 'card-due', 'data-state': due, title: dueTitle(due, card.dueDate), text: formatDate(card.dueDate, true, state.today) }) : null,
      (state.board.timeTracking || state.board.estimates) && (card.spent || card.estimate != null) ? el('span', { class: 'card-time', 'data-over': String(card.estimate != null && card.spent > card.estimate),
        title: card.estimate != null ? t('Erfasst {erfasst} von {schaetzung}', { erfasst: R.formatDuration(card.spent), schaetzung: R.formatDuration(card.estimate) }) : t('Erfasst {erfasst}', { erfasst: R.formatDuration(card.spent) }),
        text: '⏱ ' + (card.estimate != null ? `${R.formatDuration(card.spent)} / ${R.formatDuration(card.estimate)}` : R.formatDuration(card.spent)) }) : null,
      card.comments ? el('span', { class: 'card-comments-count', title: tn('{n} Kommentar', '{n} Kommentare', card.comments), text: '💬 ' + card.comments }) : null,
      card.aging ? el('span', { class: 'card-aging', title: tn('Seit {n} Tag in dieser Spalte', 'Seit {n} Tagen in dieser Spalte', card.age), text: tn('{n} Tag', '{n} Tage', card.age) }) : null,
      people.length ? el('span', { class: 'card-people', 'aria-label': t('Personen: {namen}', { namen: people.map(p => p.name).join(', ') }) },
        people.map(p => el('span', { class: 'person-badge' + (p.overloaded ? ' person-over' : ''), title: p.overloaded ? t('{name}: {n} Karten in Arbeit, über der Limite je Person', { name: p.name, n: p.load }) : p.name, 'data-person': p.id, 'data-card-color': p.color, text: p.initials }))) : null,
    ].filter(Boolean);
    const node = el('li', { class: 'card' + (card.blocked != null ? ' card-is-blocked' : ''), tabindex: '0', draggable: can(ctx, 'moveCard') ? 'true' : 'false', 'data-id': card.id, 'data-priority': card.priority,
      'data-card-color': R.cardColor(card, state.board) || null, 'aria-keyshortcuts': 'Enter Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Delete' },
      el('span', { class: 'card-head' },
        mark ? el('span', { class: 'card-priority', 'data-priority': card.priority, title: t('Priorität: {prioritaet}', { prioritaet: D.priorityName(card.priority) }), 'aria-label': t('Priorität: {prioritaet}', { prioritaet: D.priorityName(card.priority) }), text: mark }) : null,
        el('span', { class: 'card-title', text: card.title })),
      tags.length ? el('span', { class: 'card-tags', 'aria-label': t('Tags: {namen}', { namen: tags.map(x => x.name).join(', ') }) },
        tags.map(x => el('span', { class: 'card-tag', 'data-tag': x.id, 'data-card-color': x.color || null, text: x.name }))) : null,
      text ? el('span', { class: 'card-text', text }) : null,
      meta.length ? el('span', { class: 'card-meta' }, meta) : null);

    // ein Gastgeber kann den Inhalt der Karte selbst zeichnen; Tastatur, Ziehen und Öffnen bleiben bei der Ansicht
    if (typeof ctx.renderCard === 'function') {
      let custom = null;
      try { custom = ctx.renderCard(card, { lane, board: state.board, column: lane }); } catch (e) { global.console.warn(e); }
      if (custom && typeof custom === 'object' && 'nodeType' in custom) { node.replaceChildren(custom); node.classList.add('card-custom'); }
    }
    node.addEventListener('click', () => ctx.openCard(card));
    node.addEventListener('dragstart', ev => {
      drag = { type: 'card', id: card.id };
      ev.stopPropagation();
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', card.title);
      node.classList.add('dragging');
    });
    node.addEventListener('dragend', () => { drag = null; node.classList.remove('dragging'); clearMarks(container); });

    const host = li => (all[li] ? container.querySelector(hostSelector(all[li].id, row.id, grid)) : null);
    const focusCard = (li, index) => {
      const target = host(li);
      if (!target) return;
      const list = target.querySelectorAll('.card');
      const next = list.length ? list[Math.max(0, Math.min(list.length - 1, index))] : target.querySelector('.add-card input');
      if (next) next.focus();
    };
    node.addEventListener('keydown', ev => {
      if (ev.target !== node || ev.ctrlKey || ev.metaKey) return;
      const key = ev.key;
      if (key === 'Enter' || key === 'F2') { ev.preventDefault(); ctx.openCard(card); return; }
      if (key === 'Delete') { if (can(ctx, 'deleteCard')) { ev.preventDefault(); ctx.deleteCard(card); } return; }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
      ev.preventDefault();
      if (ev.altKey) {
        if (!can(ctx, 'moveCard')) return;
        // innerhalb des Felds: vor die sichtbare Karte darüber, oder hinter die darunter (vor die übernächste)
        if (key === 'ArrowUp' && cardIndex > 0) ctx.moveCard(card.id, lane.id, { beforeId: cards[cardIndex - 1].id });
        else if (key === 'ArrowDown' && cardIndex < cards.length - 1) ctx.moveCard(card.id, lane.id, { beforeId: cards[cardIndex + 2] ? cards[cardIndex + 2].id : null });
        else if (key === 'ArrowLeft' && laneIndex > 0) ctx.moveCard(card.id, all[laneIndex - 1].id, {});
        else if (key === 'ArrowRight' && laneIndex < all.length - 1) ctx.moveCard(card.id, all[laneIndex + 1].id, {});
        return;
      }
      if (key === 'ArrowUp') focusCard(laneIndex, cardIndex - 1);
      else if (key === 'ArrowDown') { if (cardIndex < cards.length - 1) focusCard(laneIndex, cardIndex + 1); else host(laneIndex).querySelector('.add-card input').focus(); }
      else if (key === 'ArrowLeft') focusCard(laneIndex - 1, cardIndex);
      else focusCard(laneIndex + 1, cardIndex);
    });
    return node;
  }

  /** Ein Verschieben, das eine Regel des Boards verweigert hat (FollowUpBackend.isMoveRefusal): löst am Board (container) das
   *  Ereignis «followup:move-refused» aus (bubbles, cancelable; detail: { code, params, message, card: { id, key, title },
   *  from, to: { id, name }, swimlaneId }), dann before(detail) (Erweiterungen, Gastgeber; false sagt ab), und zeigt, wenn
   *  niemand abgesagt hat (preventDefault), die Meldung unten links. Gibt detail zurück. */
  function moveRefused(container, board, error, cardId, laneId, options, before) {
    const list = global.FollowUpDialogs.laneList(board);
    const all = lanes(board);
    const card = all.flatMap(l => l.cards).find(c => c.id === cardId) || null;
    const lane = id => { const hit = list.find(l => l.id === id); return hit ? { id, name: hit.label } : { id, name: '' }; };
    const detail = {
      code: error.code, params: Object.assign({}, error.params), message: UI.errorText(error),
      card: card ? { id: card.id, key: card.key || null, title: card.title } : { id: cardId, key: null, title: '' },
      from: card ? lane(card.columnId) : null, to: lane(laneId),
      swimlaneId: options && 'swimlaneId' in options ? options.swimlaneId : card ? card.swimlaneId : null,
    };
    let shown = container.dispatchEvent(new CustomEvent('followup:move-refused', { detail, bubbles: true, cancelable: true }));
    if (typeof before === 'function') { try { if (before(detail) === false) shown = false; } catch (e) { global.console.warn(e); } }
    if (shown) {
      UI.toast(detail.message, { kind: 'error', title: detail.card.title ? t('«{karte}» nicht verschoben', { karte: detail.card.title }) : t('Karte nicht verschoben') });
    }
    return detail;
  }

  global.FollowUpBoardView = { render, lanes, formatDate, moveRefused };
})(window);

/* ---- packages/embed/embed.js ---- */
/* FollowUp – das Board eingebettet in eine fremde Seite (docs/EMBED.md). Ein Gastgeber (etwa Cockpit) lädt die Dateien aus embed/
   (npm run embed) und ruft

     const view = FollowUpEmbed.mount(element, { backend, can, renderCard, renderColumnHead, onCardOpen, onMoveRefused, cardLink, language, theme, accent });

   element bekommt die Klasse fu-embed; das Stylesheet embed/followup-embed.css gilt nur darin, Dialoge und Menüs erscheinen
   ebenfalls darin. backend braucht mindestens getBoard(); was es sonst kann, bestimmt zusammen mit can, was die Ansicht anbietet:
   - addCard   (createCard)   Feld «Karte hinzufügen»
   - moveCard  (moveCard)     Ziehen und Alt+Pfeile; mit checkMove gilt der Vertrag der Zielspalte wie im Board
   - deleteCard (deleteCard)  Entf auf einer Karte
   - editColumns              Spaltenmenü, Ziehen der Spalten, Verträge; nur wenn can.editColumns === true und das Backend die
                              Methoden der Spalten hat (Vorgabe: aus)
   getBoard() darf ein schlankes Board liefern ({ name, columns: [{ id, name, cards: [{ id, title }] }] }); normalize() ergänzt die
   übrigen Felder des Vertrags (docs/BACKEND.md) mit Vorgaben. Ids von Spalten und Karten sind ganze Zahlen; key (für Links) ist
   frei, sonst <cardPrefix>-<id> oder die Id.

   Rückgabe: { ready (Promise), refresh(), openCard(keyOrId), setTheme(theme), board(), destroy() }. */
(function (global) {
  'use strict';

  const I18n = global.NoNotesI18n;
  const { t } = I18n;
  const UI = global.FollowUpUI;
  const R = global.FollowUpRules;
  const C = global.FollowUpColors;

  const COLUMN_METHODS = ['createColumn', 'updateColumn', 'deleteColumn', 'moveColumn'];
  const mounted = new Set();

  // ---------- Board mit Vorgaben ----------

  function normalizeCard(raw, lane, index, prefix) {
    const card = Object.assign({
      columnId: lane.id, position: index, title: '', description: '', checklist: null, dueDate: null, swimlaneId: null,
      people: [], tags: [], priority: 'normal', blocked: null, color: null, age: 0, aging: false,
    }, raw);
    if (!card.checklist) card.checklist = R.checklist(card.description || '');
    if (!card.key) card.key = prefix ? R.cardKey(prefix, card.id) : String(card.id);
    return card;
  }

  function normalizeLane(raw, prefix, parent) {
    const lane = Object.assign({ parentId: parent ? parent.id : null, wipLimit: null, isDone: false, color: null, contract: null }, raw);
    lane.subs = parent ? [] : (raw.subs || []).map(sub => normalizeLane(sub, prefix, lane));
    lane.cards = lane.subs.length ? [] : (raw.cards || []).map((c, i) => normalizeCard(c, lane, i, prefix));
    if (lane.count == null) lane.count = lane.subs.length ? lane.subs.reduce((n, s) => n + s.count, 0) : lane.cards.length;
    if (lane.counted == null) lane.counted = lane.count;
    if (!lane.wipState) lane.wipState = R.wipState(lane.counted, lane.wipLimit);
    return lane;
  }

  /** Ergänzt ein Board, wie es ein Gastgeber liefert, zu dem, was die Ansicht erwartet. */
  function normalize(raw) {
    const board = Object.assign({
      id: '', name: '', wipMode: 'warn', accent: null, cardColors: 'manual', personWip: null, agingDays: null, swimlanesOn: true,
      timeTracking: false, estimates: false, cardPrefix: '',
    }, raw);
    board.people = (raw.people || []).map((p, i) => Object.assign({ position: i, initials: R.initials(p.name || ''), color: null, load: 0, overloaded: false }, p));
    board.tags = (raw.tags || []).map((x, i) => Object.assign({ position: i, color: null, count: 0 }, x));
    board.swimlanes = (raw.swimlanes || []).map((x, i) => {
      const lane = Object.assign({ position: i, color: null, wipLimit: null, ignoresWip: false, dueWarnDays: null, contract: null, count: 0 }, x);
      if (!lane.wipState) lane.wipState = R.wipState(lane.count, lane.wipLimit);
      return lane;
    });
    board.columns = (raw.columns || []).map((col, i) => Object.assign(normalizeLane(col, board.cardPrefix, null), { position: col.position == null ? i : col.position }));
    return board;
  }

  // ---------- Farben ----------

  /** Die Grundfarben stehen in followup-embed.css (tools/embed.cjs); hier nur die Hauptfarbe eines Boards, ohne Spezifität
   *  (:where), damit der Gastgeber jede Variable mit .fu-embed { --accent: … } überschreiben kann. */
  const scopeRoot = css => css.replace(/:root(\[[^\]]*\])/g, ':where(.fu-embed$1)');
  const accentCss = (id, scope) => scopeRoot(C.accentCss(id, global.NoNotesPalette)).replace(/:where\(\.fu-embed/g, `:where(${scope}`);

  function schemeOf(theme) {
    if (theme === 'light' || theme === 'dark') return theme;
    const q = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;
    return q && q.matches ? 'dark' : 'light';
  }

  // ---------- Einbetten ----------

  let seq = 0;

  function mount(element, options) {
    if (!element || element.nodeType !== 1) throw new Error('FollowUpEmbed.mount: element fehlt');
    const o = Object.assign({}, options);
    const backend = o.backend;
    if (!backend || typeof backend.getBoard !== 'function') throw new Error('FollowUpEmbed.mount: backend.getBoard() fehlt');
    // die Sprache der Ansicht; das lang der Seite des Gastgebers bleibt, das Element bekommt das eigene
    const hostLang = document.documentElement.getAttribute('lang');
    if (o.language) I18n.setLanguage(I18n.match(o.language) || I18n.SOURCE, false);
    const language = I18n.language();
    if (hostLang == null) document.documentElement.removeAttribute('lang'); else document.documentElement.setAttribute('lang', hostLang);
    element.lang = language;

    const id = 'fu-embed-' + (++seq);
    element.classList.add('fu-embed');
    element.dataset.fuEmbed = id;
    const has = name => typeof backend[name] === 'function';
    const wanted = o.can || {};
    const can = {
      addCard: wanted.addCard !== false && has('createCard'),
      moveCard: wanted.moveCard !== false && has('moveCard'),
      deleteCard: wanted.deleteCard !== false && has('deleteCard'),
      editColumns: wanted.editColumns === true && COLUMN_METHODS.every(has),
    };
    const accentStyle = document.createElement('style');
    document.head.append(accentStyle);
    const media = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;
    const applyScheme = () => { element.dataset.theme = schemeOf(o.theme); element.style.colorScheme = element.dataset.theme; };
    applyScheme();
    const onScheme = () => { if (!o.theme || o.theme === 'auto') applyScheme(); };
    if (media && media.addEventListener) media.addEventListener('change', onScheme);

    const container = UI.el('div', { class: 'board', role: 'region', 'aria-label': t('Board') });
    const status = UI.el('div', { class: 'fu-embed-status', role: 'status', 'aria-live': 'polite' });
    element.replaceChildren(container, status);

    let board = null;
    let alive = true;
    let statusTimer = null;
    const notify = (text, kind) => {
      clearTimeout(statusTimer);
      status.textContent = text;
      status.dataset.kind = kind || '';
      statusTimer = setTimeout(() => { status.textContent = ''; }, kind === 'error' ? 6000 : 3500);
      if (kind === 'error' && typeof o.onError === 'function') o.onError(text);
    };
    const guard = async fn => {
      try { return await fn(); }
      catch (e) { notify(UI.errorText(e), 'error'); return undefined; }
    };
    const withOverlay = fn => async (...args) => { UI.setOverlayHost(element); return fn(...args); };

    async function refresh(focus) {
      if (!alive) return;
      board = normalize(await backend.getBoard());
      if (!alive) return;
      accentStyle.textContent = accentCss(o.accent || board.accent, `[data-fu-embed="${id}"]`);
      UI.setOverlayHost(element);
      global.FollowUpBoardView.render(container, board, ctx, focus, { filter: o.filter });
    }
    async function act(fn, focus) {
      let failed = false;
      try { await fn(); }
      catch (e) { failed = true; notify(UI.errorText(e), 'error'); }
      await refresh(failed && focus ? Object.assign({}, focus, { keep: true }) : focus);
    }

    const dialogCtx = { backend, shell: null, cardLink: typeof o.cardLink === 'function' ? o.cardLink : null };
    const findCard = keyOrId => {
      if (!board) return null;
      const cards = global.FollowUpBoardView.lanes(board).flatMap(l => l.cards);
      const n = typeof keyOrId === 'number' ? keyOrId : R.cardNumber(String(keyOrId));
      return cards.find(c => c.key === keyOrId) || (n == null ? null : cards.find(c => c.id === n)) || null;
    };
    const ctx = {
      backend, can, act,
      renderCard: typeof o.renderCard === 'function' ? o.renderCard : null,
      renderColumnHead: typeof o.renderColumnHead === 'function' ? o.renderColumnHead : null,
      openCard: withOverlay((card, opts) => guard(async () => {
        if (typeof o.onCardOpen === 'function') { await o.onCardOpen(card, { board, refresh: () => refresh({ card: card.id }) }); return; }
        if (!has('updateCard')) return;
        const result = await global.FollowUpDialogs.card(dialogCtx, card, board, opts);
        await refresh(result && result.split ? { card: result.split[0] } : result && !result.deleted ? { card: card.id } : undefined);
      })),
      createAndOpen: (laneId, data, focus) => guard(async () => {
        let created = null;
        await act(async () => { created = await backend.createCard(laneId, data); }, focus);
        if (created) await ctx.openCard(findCard(created.id) || created, { describe: true });
      }),
      // verweigert eine Regel das Verschieben: Ereignis «followup:move-refused» am Element, onMoveRefused, dann die Meldung unten links
      moveCard: withOverlay((cardId, laneId, opts) => act(async () => {
        try {
          await (has('checkMove') ? global.FollowUpDialogs.moveCard(dialogCtx, cardId, laneId, opts) : backend.moveCard(cardId, laneId, opts || {}));
        } catch (e) {
          if (!global.FollowUpBackend.isMoveRefusal(e)) throw e;
          global.FollowUpBoardView.moveRefused(container, board, e, cardId, laneId, opts,
            typeof o.onMoveRefused === 'function' ? detail => o.onMoveRefused(detail) : null);
        }
      }, { card: cardId })),
      deleteCard: withOverlay(card => guard(async () => {
        if (!(await UI.confirm(t('Die Karte «{karte}» löschen?', { karte: card.title }), t('Löschen'), { danger: true, title: t('Karte löschen') }))) return;
        await act(() => backend.deleteCard(card.id));
      })),
      editColumn: withOverlay(col => guard(async () => { if (await global.FollowUpDialogs.column(dialogCtx, col)) await refresh({ column: col.id }); })),
      editContract: withOverlay((lane, parent) => guard(async () => {
        await global.FollowUpDialogs.contract(dialogCtx, lane, parent ? R.leafLabel(parent.name, lane.name) : lane.name);
        await refresh({ column: lane.id });
      })),
      editSwimlane: () => {},
      deleteColumn: withOverlay(col => guard(async () => { await global.FollowUpDialogs.deleteColumn(dialogCtx, col, board); await refresh(); })),
      splitColumn: withOverlay(col => guard(async () => { const done = await global.FollowUpDialogs.split(dialogCtx, col); await refresh(done ? { add: done.subs[0].id } : { column: col.id }); })),
      unsplitColumn: withOverlay(col => guard(async () => { await global.FollowUpDialogs.unsplit(dialogCtx, col); await refresh({ column: col.id }); })),
      addColumn: withOverlay(() => guard(async () => { const created = await global.FollowUpDialogs.column(dialogCtx, null); if (created) await refresh({ add: created.id }); })),
      simpleStart: () => act(() => backend.applyStructure(global.FollowUpDialogs.simpleStructure(), {})),
      pickTemplate: () => {},
      pickStructure: () => {},
    };

    const view = {
      /** Neu laden und zeichnen, etwa nachdem sich die Daten beim Gastgeber geändert haben. */
      refresh: () => guard(() => refresh()),
      /** Öffnet eine Karte nach Schlüssel («FU-12») oder Id; false, wenn es sie nicht gibt. */
      openCard: async keyOrId => {
        if (!board) await refresh();
        const card = findCard(keyOrId);
        if (!card) { notify(t('Die Karte «{schluessel}» gibt es in diesem Board nicht.', { schluessel: String(keyOrId) }), 'error'); return false; }
        await ctx.openCard(card);
        return true;
      },
      /** Fassung wechseln: 'light', 'dark' oder 'auto' (wie das System). */
      setTheme: theme => { o.theme = theme; applyScheme(); },
      /** Das Board, wie es zuletzt gezeichnet wurde (mit den Vorgaben). */
      board: () => board,
      destroy: () => {
        alive = false;
        clearTimeout(statusTimer);
        if (media && media.removeEventListener) media.removeEventListener('change', onScheme);
        accentStyle.remove();
        element.replaceChildren();
        element.classList.remove('fu-embed');
        delete element.dataset.fuEmbed;
        delete element.dataset.theme;
        element.removeAttribute('lang');
        element.style.colorScheme = '';
        mounted.delete(view);
        UI.setOverlayHost(null);
      },
      ready: null,
    };
    mounted.add(view);
    view.ready = guard(() => refresh());
    return view;
  }

  global.FollowUpEmbed = { mount, normalize, VERSION: global.FOLLOWUP_EMBED_VERSION || '' };
})(typeof window !== 'undefined' ? window : globalThis);
