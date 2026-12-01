/* FollowUp – Regeln ohne Datenbank und ohne Oberfläche.
   WIP-Limiten, Bereinigung von Eingaben, die Struktur eines Boards (Spalten und Unterstatus ohne Karten) und die Zuordnung bestehender
   Spalten bei der Übernahme einer Struktur. Reine Funktionen: sie laufen im Browser und in Node (test/core.cjs). */
(function (global) {
  'use strict';

  const WIP_MODES = ['warn', 'block']; // hinweisen | durchsetzen
  const NAME_MAX = 80;
  const TITLE_MAX = 300;
  const STRUCTURE_FORMAT = 2; // 2: Spalten mit zwei Unterstatus (subs)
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

  /** Name einer Spalte, wie man sie auswählt: ein Unterstatus trägt den Namen seiner Spalte davor («Doing › Ready»). */
  function leafLabel(parentName, name) { return parentName ? `${parentName} › ${name}` : name; }

  /** Bereinigt eine Struktur, wie sie aus einer anderen Datei kommt:
   *  { name, wipMode, columns: [{ name, wipLimit, isDone, subs: [{ name, wipLimit }, { name, wipLimit }] }] }.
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
        return { name: subName, wipLimit: cleanWipLimit(x.wipLimit) };
      });
      return { name, wipLimit: cleanWipLimit(c.wipLimit), isDone: !!c.isDone, subs };
    });
    if (!columns.length) throw fail('STRUCTURE_EMPTY');
    return { format: STRUCTURE_FORMAT, name: cleanName(s.name), wipMode: WIP_MODES.includes(s.wipMode) ? s.wipMode : 'warn', columns };
  }

  /** Die Spalten einer Struktur, in denen Karten liegen können, von links nach rechts: gewöhnliche Spalten und die
   *  Unterstatus der unterteilten. [{ label, name, wipLimit, column: <Stelle der Spalte>, sub: <0|1|null> }]. */
  function structureLeaves(structure) {
    const out = [];
    structure.columns.forEach((c, i) => {
      if (c.subs && c.subs.length) c.subs.forEach((x, j) => out.push({ label: leafLabel(c.name, x.name), name: x.name, wipLimit: x.wipLimit, column: i, sub: j }));
      else out.push({ label: c.name, name: c.name, wipLimit: c.wipLimit, column: i, sub: null });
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

  global.FollowUpRules = {
    WIP_MODES, NAME_MAX, TITLE_MAX, STRUCTURE_FORMAT, SUB_COUNT,
    fail, cleanName, cleanTitle, cleanWipLimit, wipState, wipAllows, leafLabel,
    cleanStructure, structureLeaves, suggestMapping, checkMapping, previewMapping,
  };
})(typeof window !== 'undefined' ? window : globalThis);
