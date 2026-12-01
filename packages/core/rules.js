/* FollowUp – Regeln ohne Datenbank und ohne Oberfläche.
   WIP-Limiten, Bereinigung von Eingaben, die Struktur eines Boards (Spalten ohne Karten) und die Zuordnung bestehender
   Spalten bei der Übernahme einer Struktur. Reine Funktionen: sie laufen im Browser und in Node (test/core.cjs). */
(function (global) {
  'use strict';

  const WIP_MODES = ['warn', 'block']; // hinweisen | durchsetzen
  const NAME_MAX = 80;
  const TITLE_MAX = 300;
  const STRUCTURE_FORMAT = 1;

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

  /** Bereinigt eine Struktur, wie sie aus einer anderen Datei kommt: { name, columns: [{ name, wipLimit, isDone }] }. */
  function cleanStructure(structure) {
    const s = structure && typeof structure === 'object' ? structure : {};
    if (!Array.isArray(s.columns)) throw fail('STRUCTURE_INVALID');
    const columns = s.columns.map(c => {
      const name = cleanName(c && c.name);
      if (!name) throw fail('STRUCTURE_INVALID');
      return { name, wipLimit: cleanWipLimit(c.wipLimit), isDone: !!c.isDone };
    });
    if (!columns.length) throw fail('STRUCTURE_EMPTY');
    return { format: STRUCTURE_FORMAT, name: cleanName(s.name), wipMode: WIP_MODES.includes(s.wipMode) ? s.wipMode : 'warn', columns };
  }

  /** Vorschlag für die Zuordnung: gleicher Name (ohne Gross/Klein), sonst dieselbe Stelle, sonst die letzte neue Spalte.
   *  existing: [{ id, name }] in ihrer Reihenfolge; ergibt { <id>: <Stelle in structure.columns> }. */
  function suggestMapping(existing, structure) {
    const names = structure.columns.map(c => c.name.toLowerCase());
    const out = {};
    existing.forEach((col, i) => {
      const byName = names.indexOf(String(col.name).toLowerCase());
      out[col.id] = byName >= 0 ? byName : Math.min(i, names.length - 1);
    });
    return out;
  }

  /** Prüft die Zuordnung: jede bestehende Spalte braucht genau eine neue. Gibt sie bereinigt zurück ({ id: Stelle }). */
  function checkMapping(existing, structure, mapping) {
    const m = mapping && typeof mapping === 'object' ? mapping : {};
    const out = {};
    for (const col of existing) {
      const raw = m[col.id];
      const target = raw === '' || raw == null ? NaN : Number(raw);
      if (!Number.isInteger(target) || target < 0 || target >= structure.columns.length) {
        throw fail('MAPPING_INCOMPLETE', { spalte: col.name });
      }
      out[col.id] = target;
    }
    return out;
  }

  /** Was die Übernahme bewirkt, für die Vorschau: je neue Spalte die Zahl der Karten und der Zustand ihrer Limite.
   *  existing: [{ id, name, cards: <Zahl> }]. */
  function previewMapping(existing, structure, mapping) {
    const counts = structure.columns.map(() => 0);
    for (const col of existing) {
      const target = Number(mapping[col.id]);
      if (Number.isInteger(target) && counts[target] !== undefined) counts[target] += col.cards || 0;
    }
    return structure.columns.map((c, i) => ({ name: c.name, wipLimit: c.wipLimit, cards: counts[i], state: wipState(counts[i], c.wipLimit) }));
  }

  global.FollowUpRules = {
    WIP_MODES, NAME_MAX, TITLE_MAX, STRUCTURE_FORMAT,
    fail, cleanName, cleanTitle, cleanWipLimit, wipState, wipAllows,
    cleanStructure, suggestMapping, checkMapping, previewMapping,
  };
})(typeof window !== 'undefined' ? window : globalThis);
