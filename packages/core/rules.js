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
