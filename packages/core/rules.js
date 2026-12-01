/* FollowUp – Regeln ohne Datenbank und ohne Oberfläche.
   WIP-Limiten, Bereinigung von Eingaben, die Struktur eines Boards (Spalten und Unterstatus ohne Karten) und die Zuordnung bestehender
   Spalten bei der Übernahme einer Struktur. Reine Funktionen: sie laufen im Browser und in Node (test/core.cjs). */
(function (global) {
  'use strict';

  const WIP_MODES = ['warn', 'block']; // hinweisen | durchsetzen
  const NAME_MAX = 80;
  const TITLE_MAX = 300;
  const STRUCTURE_FORMAT = 3; // 2: Spalten mit zwei Unterstatus (subs); 3: Verträge zum Übergang (contract)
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

  // ---------- Vertrag zum Übergang: was eine Karte erfüllen muss, um in eine Spalte zu kommen ----------

  /** Regeln, die FollowUp selbst prüft, in fester Reihenfolge. */
  const CONTRACT_RULES = ['description', 'checklist', 'checklist_done'];
  const CONFIRM_MAX = 20;
  const CONFIRM_TEXT_MAX = 200;

  /** Bereinigt einen Vertrag: { rules: [<Regel>…], confirm: [<Punkt, den die Person bestätigt>…] }. Ohne Inhalt: null. */
  function cleanContract(contract) {
    const c = contract && typeof contract === 'object' ? contract : {};
    const wanted = Array.isArray(c.rules) ? c.rules : [];
    const rules = CONTRACT_RULES.filter(r => wanted.includes(r));
    const seen = new Set();
    const confirm = (Array.isArray(c.confirm) ? c.confirm : []).map(x => cleanLine(x, CONFIRM_TEXT_MAX))
      .filter(x => x && !seen.has(x) && seen.add(x)).slice(0, CONFIRM_MAX);
    return rules.length || confirm.length ? { rules, confirm } : null;
  }

  /** Prüft eine Karte ({ description }) gegen einen Vertrag: { auto: [{ rule, ok }], confirm: [Text…], ok }. ok: alle Regeln,
   *  die FollowUp selbst prüft, sind erfüllt; die Punkte in confirm bestätigt die Person beim Verschieben. */
  function checkContract(contract, card) {
    const c = cleanContract(contract);
    if (!c) return { auto: [], confirm: [], ok: true };
    const text = String(card && card.description != null ? card.description : '');
    const list = checklist(text);
    const tests = {
      description: () => text.trim() !== '',
      checklist: () => list.total > 0,
      checklist_done: () => list.done === list.total,
    };
    const auto = c.rules.map(rule => ({ rule, ok: tests[rule]() }));
    return { auto, confirm: c.confirm, ok: auto.every(a => a.ok) };
  }

  /** Name einer Spalte, wie man sie auswählt: ein Unterstatus trägt den Namen seiner Spalte davor («Doing › Ready»). */
  function leafLabel(parentName, name) { return parentName ? `${parentName} › ${name}` : name; }

  /** Bereinigt eine Struktur, wie sie aus einer anderen Datei kommt:
   *  { name, wipMode, columns: [{ name, wipLimit, isDone, contract, subs: [{ name, wipLimit, contract }, { … }] }] }.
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
      return { name, wipLimit: cleanWipLimit(c.wipLimit), isDone: !!c.isDone, contract: subs.length ? null : cleanContract(c.contract), subs };
    });
    if (!columns.length) throw fail('STRUCTURE_EMPTY');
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
  function dueState(due, today, isDone) {
    if (!due) return 'none';
    if (isDone) return 'done';
    if (due < today) return 'overdue';
    if (due === today) return 'today';
    return due <= addDays(today, SOON_DAYS) ? 'soon' : 'later';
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

  /** Bereinigt einen Filter: { q: Suchtext, person: null | 'none' | <id>, due: '' | 'overdue' | 'today' | 'week' | 'has' | 'none' }. */
  function cleanFilter(filter) {
    const f = filter && typeof filter === 'object' ? filter : {};
    const person = f.person === 'none' ? 'none' : f.person == null || f.person === '' || !Number.isInteger(Number(f.person)) ? null : Number(f.person);
    return { q: cleanLine(f.q, 200), person, due: DUE_FILTERS.includes(f.due) ? f.due : '' };
  }

  function filterActive(filter) {
    const f = cleanFilter(filter);
    return !!(f.q || f.person != null || f.due);
  }

  /** Passt die Karte zum Filter? card: { title, description, dueDate, people: [id…] }; ctx: { today, isDone, names: { <id>: Name } }.
   *  Der Suchtext gilt Wort für Wort (alle müssen vorkommen) in Titel, Beschreibung und den Namen der Personen. */
  function matchCard(card, filter, ctx) {
    const f = cleanFilter(filter);
    const c = ctx || {};
    const people = card.people || [];
    if (f.person === 'none' ? people.length > 0 : f.person != null && !people.includes(f.person)) return false;
    if (f.due) {
      const state = dueState(card.dueDate, c.today || isoDate(), !!c.isDone);
      if (f.due === 'has' ? !card.dueDate : f.due === 'none' ? !!card.dueDate
        : f.due === 'week' ? !['overdue', 'today', 'soon'].includes(state) : state !== f.due) return false;
    }
    if (f.q) {
      const names = people.map(id => (c.names && c.names[id]) || '').join(' ');
      const text = `${card.title}\n${card.description || ''}\n${names}`.toLowerCase();
      if (!f.q.toLowerCase().split(' ').every(word => text.includes(word))) return false;
    }
    return true;
  }

  global.FollowUpRules = {
    SOON_DAYS, DUE_FILTERS, cleanDate, isoDate, addDays, dueState, initials, cleanFilter, filterActive, matchCard,
    WIP_MODES, NAME_MAX, TITLE_MAX, STRUCTURE_FORMAT, SUB_COUNT,
    CONTRACT_RULES, CONFIRM_MAX, CONFIRM_TEXT_MAX,
    fail, cleanName, cleanTitle, cleanWipLimit, wipState, wipAllows, leafLabel,
    checklist, checklistItems, setChecklistItem, cleanContract, checkContract,
    cleanStructure, structureLeaves, suggestMapping, checkMapping, previewMapping,
  };
})(typeof window !== 'undefined' ? window : globalThis);
