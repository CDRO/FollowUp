/* FollowUp – Werkzeugkatalog für KI-Agenten (docs/AGENTS.md). i18n-ignore-file
   Muster: vendor/nonotes/packages/agent/catalog.js (Prüfung der Eingaben, result, failure, call); eigene Werkzeuge.

   Ein Agent sieht FollowUp nicht als Oberfläche, sondern als Satz von Werkzeugen: «Karten auflisten», «Karte verschieben»,
   «Punkt abhaken». Der Katalog beschreibt sie und führt sie über die Backend-Schnittstelle aus. Er ist reine Logik ohne
   Oberfläche und ohne Transport:
   - im Browser meldet NoNotesWebMcp (Kern) ihn beim Agenten des Browsers an (WebMCP),
   - NoNotesMcp (Kern, protocol.js) spricht damit MCP; editions/local/agent/followup-mcp.cjs ist das Programm dazu.

   Namen, Beschreibungen und Fehlermeldungen sind Englisch, weil Agenten sie lesen; Inhalte bleiben, wie sie auf dem Board stehen.

   Die Regeln des Boards gelten für Agenten hart, und zwar im Backend (db.js, withActor), nicht hier: ein Agent kann einen
   Vertrag weder bestätigen noch ändern noch umgehen. Der Katalog bietet solche Werkzeuge gar nicht erst an und erklärt eine
   Ablehnung so, dass der Agent weiss, was fehlt und was er tun kann. Das Backend, das er bekommt, muss das eines Agenten sein
   (FollowUpBackendLocal.create({ actor: { agent: true, name } })).

   Aufruf:  const catalog = FollowUpAgent.create(backend, { readOnly, now })
            catalog.list()                  → [{ name, title, description, inputSchema, annotations }]
            await catalog.call(name, input) → { content: [{ type: 'text', text }], structuredContent, isError? }  (wirft nie)
            catalog.resources(), catalog.resourceTemplates(), await catalog.readResource(uri) */
(function (global) {
  'use strict';

  const R = global.FollowUpRules;

  const INSTRUCTIONS = [
    'FollowUp is a Kanban board: columns from left to right, cards in them. One file is one board.',
    'A column can be split into two sub-statuses (for example "Doing › In Progress" and "Doing › Ready"); cards then live in the sub-statuses, not in the column itself. Everything a card can be in is called a lane and has a lane_id (see get_overview).',
    'A lane can have a WIP limit (at most that many cards; the limit of a split column counts both sub-statuses). The board either warns about a full lane or enforces the limit.',
    'A lane can have a transition contract: what a card must meet to be moved into it. Rules checked by FollowUp: the card has a description, has a checklist, all checklist items are done. A contract may also list items a person must confirm. Moving forward, a card must meet the contracts of every lane up to the target, including lanes it skips; moving back, only the contract of the target. An exit lane (for example "Cancelled") asks only for its own contract.',
    'You cannot confirm, change or bypass a contract. If move_card is refused, read the error: fix what the card lacks (update_card, check_item) and try again; if the contract needs confirmation by a person, tell the user which items and ask them to move the card in the FollowUp app. Do not delete and recreate the card elsewhere.',
    'You also cannot change WIP limits, contracts or the structure of the board (split, delete or replace columns); those belong to the people who own the board.',
    'The description of a card is Markdown. A checklist is written in it as lines "- [ ] item" / "- [x] item"; use check_item to tick one.',
    'A card can have a due date (YYYY-MM-DD), people assigned (ids from get_overview), a priority (critical, high, normal, low), tags (keywords of the board, ids from get_overview; create a missing one with create_tag), a colour and a swimlane (a row across all columns). A card can be marked as blocked with a reason; do that instead of leaving a stuck card silently in its lane.',
    'A swimlane is a class of service (for example "Expedite" or "Fixed date") and can carry its own rules in addition to the contract of the lane, each applying from a certain lane onward: a minimum number of people assigned, a due date set, a due date not in the past or some days ahead, a minimum priority, no skipping of lanes, no moving back. A swimlane can have its own WIP limit, and the board can limit the cards in progress per person; "in progress" means every lane except the first column and done columns. You cannot change these rules and limits, you cannot switch swimlanes on or off, and you cannot take a card out of a swimlane that has rules; ask the user.',
    'One column is the backlog (ideas); a card counts as started when it first leaves it and as finished when it enters a done column (started_at, finished_at). Comments are possible only once a card has been started (add_comment). If the board logs work, a comment line "/protocol 1h 30m [YYYY-MM-DD] what was done" (also /spend) records time; if it has estimates, "/estimate 1d 4h" sets the estimate (units mo, w, d, h, m; a day is 8 hours, a week 5 days, as in GitLab).',
    'Prefer append_to_card and check_item over rewriting a description; when you rewrite with update_card, pass base_updated_at from get_card so concurrent edits are detected.',
  ].join(' ');

  // Englische Meldungen zu den Fehlerkennungen des Backends (die Oberfläche übersetzt ihre eigenen)
  const ERRORS = {
    NOT_FOLLOWUP_FILE: 'This file is not a FollowUp board.',
    NOT_SQLITE_FILE: 'This file is not an SQLite database.',
    SCHEMA_TOO_NEW: 'The board was written by a newer version of FollowUp.',
    NAME_REQUIRED: 'A name is required.',
    TITLE_REQUIRED: 'A card needs a title.',
    INVALID_WIP: 'A WIP limit is a whole number from 1 to 999, or empty.',
    INVALID_PRIORITY: 'Unknown priority; use critical, high, normal or low.',
    INVALID_COLOR: 'Unknown colour; see the enum of the field.',
    INVALID_NUMBER: 'A whole number from 1 is expected, or empty.',
    INVALID_DATE: 'This is not a date; use YYYY-MM-DD, for example 2026-12-31.',
    COLUMN_NOT_FOUND: 'Lane not found; call get_overview for the lane ids.',
    CARD_NOT_FOUND: 'Card not found.',
    TAG_NOT_FOUND: 'Tag not found; call get_overview for the tags and their ids.',
    TAG_EXISTS: 'A tag with this name already exists; use its id from get_overview.',
    PERSON_NOT_FOUND: 'Person not found; call get_overview for the people and their ids.',
    COMMENT_BACKLOG: 'The card is still in the backlog; comments are possible once it has been moved out of the backlog (move_card).',
    COMMENT_EMPTY: 'Write a comment or log some time.',
    TIME_TRACKING_OFF: 'This board does not log work; time cannot be recorded. Ask the user to switch it on in the board settings.',
    ESTIMATES_OFF: 'This board has no estimates. Ask the user to switch them on in the board settings.',
    INVALID_DURATION: 'Not a duration; use units mo, w, d, h, m, for example 1h 30m or 2d (a day is 8 hours, a week 5 days).',
    INVALID_COMMAND: 'A command line could not be read; for example "/protocol 1h 30m Ran the tests" or "/estimate 1d 4h".',
    TIME_FUTURE: 'Time cannot be logged for a future date.',
    TIME_NEGATIVE: 'That would make the logged time negative.',
    SPLIT_COUNT: 'A card can be split into 2 to 20 cards.',
    SWIMLANE_NOT_FOUND: 'Swimlane not found; call get_overview for the swimlanes and their ids.',
    CHECKLIST_ITEM_NOT_FOUND: 'The card has no checklist item with this index; call get_card for the items.',
    CARD_CONFLICT: 'The card was changed in the meantime; read it again with get_card and retry with the new base_updated_at.',
    READ_ONLY: 'This board is read-only for you.',
    INVALID_INPUT: 'Invalid input.',
    UNKNOWN_TOOL: 'Unknown tool.',
  };

  const RULE_TEXT = {
    description: () => 'the card must have a description',
    checklist: () => 'the card must have a checklist (lines "- [ ] item" in the description)',
    checklist_done: () => 'all checklist items must be done',
    min_people: r => `at least ${r.n} ${r.n === 1 ? 'person' : 'people'} must be assigned to the card`,
    due_set: () => 'the card must have a due date',
    due_not_past: () => 'the due date of the card must not be in the past',
    due_min_days: r => `the due date of the card must be at least ${r.n} ${r.n === 1 ? 'day' : 'days'} ahead`,
    min_priority: r => `the priority of the card must be at least ${r.priority}`,
    no_skip: () => 'the card must not skip a lane (move it one lane at a time)',
    no_backward: () => 'the card must not move back to an earlier lane',
  };
  /** Eine Regel eines Vertrags (Text oder { rule, n, priority, from }) als { rule, n?, priority?, from_lane_id?, meaning }. */
  function ruleItem(r) {
    const o = typeof r === 'string' ? { rule: r } : r;
    const out = { rule: o.rule };
    if (o.n != null) out.n = o.n;
    if (o.priority != null) out.priority = o.priority;
    if (o.from != null) out.from_lane_id = o.from;
    out.meaning = (RULE_TEXT[o.rule] ? RULE_TEXT[o.rule](o) : o.rule) + (o.swimlane ? ` (rule of the swimlane ${quote(o.swimlane)})` : '');
    return out;
  }

  // ---------- Eingaben prüfen (kleine Teilmenge von JSON Schema, wie im Katalog des Kerns) ----------

  function typeOf(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return 'array';
    return typeof v;
  }

  /** Macht aus Texten Zahlen und Wahrheitswerte, wo das Schema sie verlangt (Agenten schicken gern "12" statt 12). */
  function coerce(schema, v) {
    const types = [].concat(schema.type || []);
    if (typeof v === 'string') {
      const s = v.trim();
      if ((types.includes('integer') || types.includes('number')) && /^-?\d+(\.\d+)?$/.test(s)) return Number(s);
      if (types.includes('boolean') && /^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
      if (types.includes('null') && (s === '' || s === 'null')) return null;
    }
    if (typeof v === 'number' && !types.includes('number') && !types.includes('integer') && types.includes('string')) return String(v);
    return v;
  }

  function check(schema, v, where, out) {
    if (!schema) return;
    const types = [].concat(schema.type || []);
    if (types.length) {
      const t = typeOf(v);
      const ok = types.some(x => x === t || (x === 'integer' && Number.isInteger(v)) || (x === 'number' && t === 'number'));
      if (!ok) { out.push(`${where}: expected ${types.join(' or ')}, got ${t}`); return; }
    }
    if (schema.enum && !schema.enum.includes(v)) { out.push(`${where}: must be one of ${schema.enum.map(e => JSON.stringify(e)).join(', ')}`); return; }
    if (typeof v === 'string') {
      if (schema.minLength != null && v.trim().length < schema.minLength) out.push(`${where}: must not be empty`);
      if (schema.maxLength != null && v.length > schema.maxLength) out.push(`${where}: at most ${schema.maxLength} characters`);
      if (schema.pattern && !new RegExp(schema.pattern).test(v)) out.push(`${where}: must match ${schema.pattern}`);
    }
    if (typeof v === 'number') {
      if (schema.minimum != null && v < schema.minimum) out.push(`${where}: at least ${schema.minimum}`);
      if (schema.maximum != null && v > schema.maximum) out.push(`${where}: at most ${schema.maximum}`);
    }
    if (Array.isArray(v)) {
      if (schema.maxItems != null && v.length > schema.maxItems) out.push(`${where}: at most ${schema.maxItems} items`);
      if (schema.items) v.forEach((item, i) => { v[i] = coerce(schema.items, item); check(schema.items, v[i], `${where}[${i}]`, out); });
    }
    if (v && typeOf(v) === 'object' && schema.properties) {
      for (const key of schema.required || []) if (v[key] === undefined) out.push(`${where ? where + '.' : ''}${key}: required`);
      for (const [key, sub] of Object.entries(schema.properties)) {
        if (v[key] === undefined) continue;
        v[key] = coerce(sub, v[key]);
        check(sub, v[key], where ? `${where}.${key}` : key, out);
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(v)) if (!schema.properties[key]) out.push(`${key}: unknown field`);
      }
    }
  }

  /** Prüft input gegen das Schema; gibt die bereinigte Eingabe oder wirft INVALID_INPUT mit allen Beanstandungen. */
  function validate(schema, input) {
    const v = input == null ? {} : (typeOf(input) === 'object' ? Object.assign({}, input) : input);
    const problems = [];
    check(schema, v, '', problems);
    if (problems.length) throw Object.assign(new Error(problems.join('; ')), { code: 'INVALID_INPUT' });
    return v;
  }

  const ID = desc => ({ type: 'integer', minimum: 1, description: desc });
  const STR = (desc, extra) => Object.assign({ type: 'string', description: desc }, extra || {});
  const DATE = desc => ({ type: ['string', 'null'], description: desc });
  const PRIORITY = desc => ({ type: 'string', enum: R.PRIORITIES.slice(), description: desc });
  const COLOR = desc => ({ type: ['string', 'null'], enum: R.CARD_COLORS.concat([null]), description: desc });
  const LIMIT = { type: 'integer', minimum: 1, maximum: 500, description: 'Maximum number of items to return (default 100).' };
  const schema = (properties, required) => ({ type: 'object', properties, required: required || [], additionalProperties: false });

  // ---------- Ausgaben ----------

  function result(text, structured) {
    const out = { content: [{ type: 'text', text: String(text) }] };
    if (structured !== undefined) out.structuredContent = structured;
    return out;
  }

  const quote = s => JSON.stringify(String(s == null ? '' : s));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const err = (code, message, more) => Object.assign(new Error(message || ERRORS[code] || code), { code }, more || {});

  function failure(e) {
    const code = e && typeof e.code === 'string' ? e.code : 'ERROR';
    const p = (e && e.params) || {};
    let message;
    const structured = { error: { code } };
    if (code === 'INVALID_INPUT') message = `Invalid input: ${e.message}`;
    else if (e && e.agentMessage) { message = e.agentMessage; Object.assign(structured.error, e.detail || {}); }
    else if (code === 'WIP_LIMIT') {
      message = `The lane ${quote(p.spalte)} is full (WIP limit ${p.limite}) and the board enforces limits. Move a card out of it first, or ask the user; you cannot change the limit.`;
      Object.assign(structured.error, { lane: p.spalte, wip_limit: p.limite });
    } else if (code === 'SWIMLANE_WIP') {
      message = `The swimlane ${quote(p.bahn)} is full: at most ${p.limite} of its cards may be in progress at the same time. Finish or move back one of its cards first, or ask the user; you cannot change the limit.`;
      Object.assign(structured.error, { swimlane: p.bahn, wip_limit: p.limite });
    } else if (code === 'PERSON_WIP') {
      message = `${p.person} already has ${p.limite} cards in progress, which is the limit per person on this board. Assign someone else, finish one of their cards first, or ask the user; you cannot change the limit.`;
      Object.assign(structured.error, { person: p.person, limit_per_person: p.limite });
    } else if (code === 'CONTRACT_AGENT_CREATE') {
      message = `A transition contract applies in the lane ${quote(p.spalte)} (its own, or the rules of the swimlane you chose), so a card cannot be created there by an agent. Create the card in a lane where no contract applies (see get_overview) and move it with move_card, which checks the contract.`;
      structured.error.lane = p.spalte;
    } else if (code === 'AGENT_NOT_ALLOWED') {
      message = `Not allowed for an agent: ${p.aktion}. WIP limits, contracts and the structure of the board belong to the people who own it; ask the user to do this in the FollowUp app.`;
    } else if (code === 'COLUMN_IS_SPLIT') {
      message = `The column ${quote(p.spalte)} is split into two sub-statuses; cards live in those. Use the lane_id of one of its sub-statuses (see get_overview).`;
    } else message = ERRORS[code] || (e && e.message) || 'Unknown error.';
    structured.error.message = message;
    return { content: [{ type: 'text', text: `Error (${code}): ${message}` }], structuredContent: structured, isError: true };
  }

  // ---------- Gemeinsames ----------

  /** Die Bahnen des Boards (gewöhnliche Spalten und Unterstatus) von links nach rechts, mit Bezeichnung und Spalte. */
  function lanesOf(board) {
    return board.columns.flatMap(c => (c.subs.length ? c.subs.map(s => Object.assign({ label: R.leafLabel(c.name, s.name), column: c }, s)) : [Object.assign({ label: c.name, column: c }, c)]));
  }

  function contractItem(c) {
    return c ? Object.assign({ checked_rules: c.rules.map(ruleItem), items_a_person_confirms: c.confirm }, c.confirmFrom != null ? { confirm_from_lane_id: c.confirmFrom } : {}) : null;
  }

  function contractText(c) {
    if (!c) return '';
    const parts = c.rules.map(r => { const i = ruleItem(r); return i.meaning + (i.from_lane_id != null ? ` (from lane ${i.from_lane_id} onward)` : ''); });
    if (c.confirm.length) parts.push(`a person confirms: ${c.confirm.map(quote).join(', ')}`);
    return `contract: ${parts.join('; ')}`;
  }

  function cardItem(board, lane, card, ctx) {
    const names = new Map(board.people.map(p => [p.id, p.name]));
    const swim = board.swimlanes.find(s => s.id === card.swimlaneId);
    const tagNames = new Map((board.tags || []).map(x => [x.id, x.name]));
    return {
      id: card.id, key: card.key || null, title: card.title, lane_id: lane.id, lane: lane.label, position: card.position,
      due_date: card.dueDate, due: R.dueState(card.dueDate, ctx.today(), lane.isDone, swim ? swim.dueWarnDays : undefined),
      started_at: card.startedAt, finished_at: card.finishedAt, estimate: card.estimate == null ? null : R.formatDuration(card.estimate), spent: card.spent ? R.formatDuration(card.spent) : null, comments: card.comments || 0,
      priority: card.priority, blocked: card.blocked != null, blocked_reason: card.blocked || null, color: card.color || null, days_in_lane: card.age,
      people: card.people.map(id => ({ id, name: names.get(id) })), tags: (card.tags || []).map(id => ({ id, name: tagNames.get(id) })), swimlane: swim ? { id: swim.id, name: swim.name } : null,
      checklist: card.checklist, has_description: card.description.trim() !== '', created_at: card.createdAt, updated_at: card.updatedAt,
    };
  }

  function cardLine(item) {
    const parts = [`[card ${item.id}] ${item.title}`, `in ${quote(item.lane)}`];
    if (item.priority && item.priority !== R.PRIORITY_DEFAULT) parts.push(`priority ${item.priority}`);
    if (item.spent || item.estimate) parts.push(`time ${item.spent || '0m'}${item.estimate ? ' of ' + item.estimate : ''}`);
    if (item.blocked) parts.push(`BLOCKED${item.blocked_reason ? ': ' + item.blocked_reason : ''}`);
    if (item.due_date) parts.push(`due ${item.due_date}${item.due === 'overdue' ? ' (overdue)' : item.due === 'today' ? ' (today)' : ''}`);
    if (item.people.length) parts.push(item.people.map(p => p.name).join(', '));
    if (item.tags.length) parts.push(item.tags.map(x => '#' + x.name).join(' '));
    if (item.swimlane) parts.push(`swimlane ${quote(item.swimlane.name)}`);
    if (item.checklist.total) parts.push(`checklist ${item.checklist.done}/${item.checklist.total}`);
    if (item.key) parts.push(`key ${item.key}`);
    return parts.join(' — ');
  }

  async function findCard(B, id, ctx) {
    const board = await B.getBoard();
    for (const lane of lanesOf(board)) {
      const card = lane.cards.find(c => c.id === id);
      if (card) return { board, lane, card, item: cardItem(board, lane, card, ctx) };
    }
    throw err('CARD_NOT_FOUND');
  }

  function findLane(board, id) {
    const lane = lanesOf(board).find(l => l.id === id);
    if (lane) return lane;
    const col = board.columns.find(c => c.id === id);
    if (col) throw err('COLUMN_IS_SPLIT', null, { params: { spalte: col.name } });
    throw err('COLUMN_NOT_FOUND');
  }

  async function overview(B, ctx) {
    const board = await B.getBoard();
    const lanes = lanesOf(board);
    const today = ctx.today();
    const all = lanes.flatMap(l => l.cards.map(c => ({ lane: l, card: c })));
    const overdue = all.filter(e => R.dueState(e.card.dueDate, today, e.lane.isDone) === 'overdue').length;
    const laneItem = l => ({ lane_id: l.id, name: l.label, cards: l.count, wip_limit: l.wipLimit, wip_state: l.wipState, done_column: l.isDone, exit_column: !!l.isExit, contract: contractItem(l.contract) });
    const structured = {
      board: board.name || '(untitled board)', today, cards: all.length, overdue,
      wip_limits: board.wipMode === 'block' ? 'enforced' : 'warn only',
      backlog_lane_id: board.backlogColumn, logs_work: !!board.timeTracking, estimates: !!board.estimates,
      lanes: lanes.map(laneItem),
      split_columns: board.columns.filter(c => c.subs.length).map(c => ({ name: c.name, cards: c.count, wip_limit: c.wipLimit, wip_state: c.wipState, sub_status_lane_ids: c.subs.map(s => s.id) })),
      limit_per_person: board.personWip == null ? null : board.personWip, swimlanes_enabled: board.swimlanesOn !== false,
      people: board.people.map(p => ({ id: p.id, name: p.name, cards_in_progress: p.load })),
      tags: (board.tags || []).map(x => ({ id: x.id, name: x.name, color: x.color, cards: x.count })),
      swimlanes: board.swimlanes.map(s => ({ id: s.id, name: s.name, cards_in_progress: s.count, wip_limit: s.wipLimit, wip_state: s.wipState, exempt_from_lane_limits: !!s.ignoresWip, rules: contractItem(s.contract) })),
    };
    const text = [
      `Board: ${structured.board} — ${plural(all.length, 'card', 'cards')}${overdue ? `, ${overdue} overdue` : ''}; WIP limits: ${structured.wip_limits}; today is ${today}`,
      'Lanes (left to right):',
      ...lanes.map(l => `  [lane ${l.id}] ${l.label} — ${plural(l.count, 'card', 'cards')}${l.wipLimit == null ? '' : ` of at most ${l.wipLimit}${l.wipState === 'over' ? ' (over the limit)' : l.wipState === 'full' ? ' (full)' : ''}`}${l.isDone ? ' — done column' : ''}${l.isExit ? ' — exit column (only its own contract applies)' : ''}${l.contract ? ' — ' + contractText(l.contract) : ''}`),
      ...structured.split_columns.map(c => `  Column ${quote(c.name)} is split: ${c.cards} cards in both sub-statuses${c.wip_limit == null ? '' : ` of at most ${c.wip_limit}`}`),
      `People: ${board.people.length ? board.people.map(p => `[person ${p.id}] ${p.name}`).join(', ') : 'none'}${board.personWip == null ? '' : ` — at most ${board.personWip} cards in progress per person`}`,
      `Tags: ${(board.tags || []).length ? board.tags.map(x => `[tag ${x.id}] ${x.name}`).join(', ') : 'none'}`,
      board.swimlanes.length ? (board.swimlanesOn === false ? 'Swimlanes (switched off by the owners of the board: their rules and limits do not apply at the moment):' : 'Swimlanes:') : 'Swimlanes: none',
      ...board.swimlanes.map(s => `  [swimlane ${s.id}] ${s.name}${s.wipLimit == null ? '' : ` — ${s.count} of at most ${s.wipLimit} cards in progress`}${s.ignoresWip ? ' — its cards do not count against lane limits' : ''}${s.contract ? ' — rules: ' + contractText(s.contract).replace(/^contract: /, '') : ''}`),
    ].join('\n');
    return { text, structured };
  }

  async function cardMarkdown(B, id, ctx) {
    const { card, item } = await findCard(B, id, ctx);
    return `# ${card.title}\n\n_${cardLine(item)}_\n\n${card.description}`;
  }

  /** Erklärt eine Ablehnung durch den Vertrag so, dass der Agent weiss, was fehlt und was er tun kann. */
  async function contractFailure(B, e, cardId, lane, swimlaneId) {
    let check = null;
    try { check = await B.checkMove(cardId, lane.id, swimlaneId === undefined ? {} : { swimlaneId }); } catch (x) { /* dann ohne Einzelheiten */ }
    const unmet = check ? check.auto.filter(a => !a.ok).map(ruleItem) : [];
    const confirm = check ? check.confirm : [];
    const where = check && check.swimlane ? `${quote(lane.label)} in the swimlane ${quote(check.swimlane)}` : quote(lane.label);
    const parts = [`The card cannot be moved into ${where}: the transition contract is not met.`];
    // was der Agent selbst richten kann, und was nicht (Reihenfolge der Spalten, Richtung)
    const fixed = unmet.filter(u => u.rule === 'no_skip' || u.rule === 'no_backward');
    if (unmet.length) parts.push(`Not met: ${unmet.map(u => u.meaning).join('; ')}.${unmet.length > fixed.length ? ' Fix the card (update_card, append_to_card, check_item) and try again.' : ''}${fixed.length ? ' A rule about the order of lanes cannot be met by changing the card: choose a lane the rule allows.' : ''}`);
    if (confirm.length) parts.push(`${unmet.length ? 'After that, the contract also has' : 'The contract has'} items that only a person can confirm: ${confirm.map(quote).join(', ')}. An agent cannot confirm them and there is no way around it: tell the user which items are open and ask them to move the card in the FollowUp app.`);
    return Object.assign(e, { agentMessage: parts.join(' '), detail: { lane: lane.label, lane_id: lane.id, unmet_rules: unmet, items_a_person_must_confirm: confirm, can_agent_resolve: unmet.length > 0 && confirm.length === 0 } });
  }

  // ---------- Die Werkzeuge ----------

  const TOOLS = [
    {
      name: 'get_overview', title: 'Board overview', readOnly: true,
      description: 'The board at a glance: lanes (columns and sub-statuses) with their lane_id, card counts, WIP limits and transition contracts; people and swimlanes with their ids. Call this first.',
      inputSchema: schema({}),
      async run(B, input, ctx) { const o = await overview(B, ctx); return result(o.text, o.structured); },
    },
    {
      name: 'list_cards', title: 'List or search cards', readOnly: true,
      description: 'Cards of the board, left to right and top to bottom. Filter by text (title, description, people, tags; every word must occur), lane, person, tag, swimlane, due date, priority and blocked.',
      inputSchema: schema({
        query: STR('Search text.'), lane_id: ID('Only this lane (see get_overview).'),
        person_id: ID('Only cards assigned to this person.'), unassigned: { type: 'boolean', description: 'Only cards without a person.' },
        swimlane_id: ID('Only cards in this swimlane.'), tag_id: ID('Only cards with this tag.'),
        due: { type: 'string', enum: ['overdue', 'today', 'week', 'has', 'none'], description: 'overdue; today; week = overdue or due within 7 days; has = any due date; none = without.' },
        priority: PRIORITY('Only cards of this priority.'), blocked: { type: 'boolean', description: 'true: only blocked cards.' },
        limit: LIMIT,
      }),
      async run(B, input, ctx) {
        const board = await B.getBoard();
        const names = Object.fromEntries(board.people.map(p => [p.id, p.name]));
        const tagNames = Object.fromEntries((board.tags || []).map(x => [x.id, x.name]));
        const filter = { q: input.query || '', person: input.unassigned ? 'none' : input.person_id == null ? null : input.person_id, tag: input.tag_id == null ? null : input.tag_id, due: input.due || '', priority: input.priority || '', blocked: input.blocked === true };
        const items = [];
        for (const lane of lanesOf(board)) {
          if (input.lane_id != null && lane.id !== input.lane_id) continue;
          for (const card of lane.cards) {
            if (input.swimlane_id != null && card.swimlaneId !== input.swimlane_id) continue;
            if (R.matchCard(card, filter, { today: ctx.today(), isDone: lane.isDone, names, tagNames })) items.push(cardItem(board, lane, card, ctx));
          }
        }
        const page = items.slice(0, input.limit || 100);
        return result([`${plural(items.length, 'card', 'cards')}${items.length > page.length ? `, showing the first ${page.length}` : ''}`, ...page.map(cardLine)].join('\n'), { total: items.length, items: page });
      },
    },
    {
      name: 'get_card', title: 'Read a card', readOnly: true,
      description: 'One card with its description (Markdown), checklist items with their index, due date, people, swimlane and the contract of the lane it is in.',
      inputSchema: schema({ card_id: ID('The card.') }, ['card_id']),
      async run(B, input, ctx) {
        const { card, item } = await findCard(B, input.card_id, ctx);
        const checklist = R.checklistItems(card.description).map(x => ({ index: x.index, text: x.text, done: x.done }));
        const comments = (await B.listComments(card.id)).map(c => ({ id: c.id, at: c.at, by: c.author || null, text: c.body,
          time: c.time.map(x => ({ spent: R.formatDuration(x.minutes), on: x.spentOn, note: x.note || null })) }));
        const text = [cardLine(item), `updated_at: ${card.updatedAt}`,
          checklist.length ? 'Checklist:\n' + checklist.map(x => `  ${x.index}. [${x.done ? 'x' : ' '}] ${x.text}`).join('\n') : 'No checklist.',
          card.description.trim() ? `Description:\n${card.description}` : 'No description.',
          comments.length ? 'Comments:\n' + comments.map(c => `  ${c.at}${c.by ? ' ' + c.by : ''}: ${c.text}${c.time.map(x => ` [${x.spent} on ${x.on}${x.note ? ': ' + x.note : ''}]`).join('')}`).join('\n') : 'No comments.'].join('\n');
        return result(text, Object.assign({}, item, { description: card.description, checklist_items: checklist, comment_list: comments }));
      },
    },
    {
      name: 'get_history', title: 'History', readOnly: true,
      description: 'What changed on the board, newest first: who, when, which card, what. With card_id only that card.',
      inputSchema: schema({ card_id: ID('Only this card.'), limit: LIMIT }),
      async run(B, input) {
        const rows = await B.listHistory({ cardId: input.card_id, limit: input.limit || 50 });
        const items = rows.map(r => ({ at: r.at, by: r.author || null, action: r.action, card_id: r.cardId, card_title: r.cardTitle, details: r.data }));
        return result([plural(items.length, 'entry', 'entries'), ...items.map(i => `${i.at}${i.by ? ' ' + i.by : ''}: ${i.action}${i.card_title ? ' ' + quote(i.card_title) : ''}${i.details ? ' ' + JSON.stringify(i.details) : ''}`)].join('\n'), { items });
      },
    },
    {
      name: 'review_board', title: 'Check the board', readOnly: true,
      description: 'Hints about how the board is built: lanes over their WIP limit, missing limits, no done column, no contracts. In the language of the board; changes nothing.',
      inputSchema: schema({}),
      async run(B) {
        const hints = global.FollowUpTemplates.review(await B.getBoard());
        return result(hints.map(h => `${h.level === 'warn' ? '!' : h.level === 'ok' ? 'ok' : '-'} ${h.text}`).join('\n'), { hints: hints.map(h => ({ level: h.level, code: h.code, text: h.text })) });
      },
    },
    {
      name: 'export_board', title: 'Export the board as text', readOnly: true,
      description: 'The whole board as one text: markdown (readable, with descriptions) or csv (one row per card, semicolon-separated).',
      inputSchema: schema({ format: { type: 'string', enum: ['markdown', 'csv'], description: 'Default markdown.' } }),
      async run(B, input) {
        const board = await B.getBoard();
        const X = global.FollowUpExport;
        return result(input.format === 'csv' ? X.toCsv(board).replace(/^﻿/, '') : X.toMarkdown(board));
      },
    },
    {
      name: 'create_card', title: 'Create a card', readOnly: false,
      description: 'A new card at the bottom of a lane. Only where no transition contract applies (neither of the lane nor of the swimlane at that lane) is a new card accepted from an agent; create it there and move it with move_card.',
      inputSchema: schema({
        lane_id: ID('The lane (see get_overview).'), title: STR('Title of the card.', { minLength: 1, maxLength: 300 }),
        description: STR('Markdown; a checklist as lines "- [ ] item".'), due_date: DATE('YYYY-MM-DD.'),
        people: { type: 'array', items: ID('Person id.'), maxItems: 50, description: 'Ids of the people the card is assigned to.' },
        swimlane_id: ID('Swimlane the card belongs to; its rules apply to the new card.'),
        priority: PRIORITY('Default normal.'), color: COLOR('Colour of the card.'),
        tags: { type: 'array', items: ID('Tag id.'), maxItems: 50, description: 'Ids of the tags of the card (replaces the list; [] removes all).' },
      }, ['lane_id', 'title']),
      async run(B, input, ctx) {
        const board = await B.getBoard();
        const lane = findLane(board, input.lane_id);
        const card = await B.createCard(lane.id, { title: input.title, description: input.description || '', dueDate: input.due_date || null, people: input.people || [], swimlaneId: input.swimlane_id == null ? null : input.swimlane_id, priority: input.priority || R.PRIORITY_DEFAULT, color: input.color || null, tags: input.tags || [] });
        const found = await findCard(B, card.id, ctx);
        return result(`Created ${cardLine(found.item)}`, found.item);
      },
    },
    {
      name: 'update_card', title: 'Change a card', readOnly: false,
      description: 'Changes the given fields of a card: title, description (replaces it), due date, people (replaces the assignment), tags (replaces them), priority, blocked, colour, swimlane (the rules of the new swimlane must be met; a card cannot be taken out of a swimlane that has rules). Does not move it to another lane (move_card). Pass base_updated_at from get_card when you replace the description.',
      inputSchema: schema({
        card_id: ID('The card.'), title: STR('New title.', { minLength: 1, maxLength: 300 }), description: STR('New description (Markdown), replacing the old one.'),
        due_date: DATE('YYYY-MM-DD, or null to remove the due date.'),
        people: { type: 'array', items: ID('Person id.'), maxItems: 50, description: 'The people the card is assigned to (replaces the list; [] removes all).' },
        swimlane_id: { type: ['integer', 'null'], description: 'Swimlane id, or null for no swimlane.' },
        priority: PRIORITY('New priority.'), color: COLOR('Colour of the card, or null for none.'),
        tags: { type: 'array', items: ID('Tag id.'), maxItems: 50, description: 'Ids of the tags of the card (replaces the list; [] removes all).' },
        blocked: { type: 'boolean', description: 'true marks the card as blocked, false clears it.' }, blocked_reason: STR('Why the card is blocked (with blocked: true).', { maxLength: 300 }),
        base_updated_at: STR('updated_at of the card as you read it; the change is refused if the card changed since.'),
      }, ['card_id']),
      async run(B, input, ctx) {
        const before = await findCard(B, input.card_id, ctx);
        if (input.base_updated_at && input.base_updated_at !== before.card.updatedAt) throw err('CARD_CONFLICT', null, { agentMessage: `${ERRORS.CARD_CONFLICT} Current updated_at: ${before.card.updatedAt}`, detail: { updated_at: before.card.updatedAt } });
        const patch = {};
        if (input.title !== undefined) patch.title = input.title;
        if (input.description !== undefined) patch.description = input.description;
        if (input.due_date !== undefined) patch.dueDate = input.due_date;
        if (input.people !== undefined) patch.people = input.people;
        if (input.swimlane_id !== undefined) patch.swimlaneId = input.swimlane_id;
        if (input.tags !== undefined) patch.tags = input.tags;
        if (input.priority !== undefined) patch.priority = input.priority;
        if (input.color !== undefined) patch.color = input.color;
        if (input.blocked !== undefined) patch.blocked = input.blocked ? (input.blocked_reason || '') : null;
        else if (input.blocked_reason !== undefined) patch.blocked = input.blocked_reason;
        if (!Object.keys(patch).length) throw err('INVALID_INPUT', 'nothing to change: give at least one field');
        try { await B.updateCard(input.card_id, patch); }
        catch (e) {
          if (e && typeof e.code === 'string' && e.code.startsWith('CONTRACT_') && patch.swimlaneId != null) throw await contractFailure(B, e, input.card_id, before.lane, patch.swimlaneId);
          throw e;
        }
        const after = await findCard(B, input.card_id, ctx);
        return result(`Updated ${cardLine(after.item)}`, after.item);
      },
    },
    {
      name: 'append_to_card', title: 'Append text to a card', readOnly: false,
      description: 'Appends Markdown to the description of a card (the safest way to add a note or checklist items).',
      inputSchema: schema({ card_id: ID('The card.'), text: STR('Markdown to append.', { minLength: 1 }) }, ['card_id', 'text']),
      async run(B, input, ctx) {
        const { card } = await findCard(B, input.card_id, ctx);
        const description = card.description.trim() ? card.description.replace(/\s+$/, '') + '\n\n' + input.text : input.text;
        await B.updateCard(card.id, { description });
        const after = await findCard(B, card.id, ctx);
        return result(`Appended to ${cardLine(after.item)}`, after.item);
      },
    },
    {
      name: 'check_item', title: 'Tick a checklist item', readOnly: false,
      description: 'Ticks (or reopens) one checklist item of a card. index is the number from get_card.',
      inputSchema: schema({ card_id: ID('The card.'), index: ID('Number of the item (1 = first).'), done: { type: 'boolean', description: 'true = done (default), false = open again.' } }, ['card_id', 'index']),
      async run(B, input, ctx) {
        const { card } = await findCard(B, input.card_id, ctx);
        const done = input.done !== false;
        await B.updateCard(card.id, { description: R.setChecklistItem(card.description, input.index, done) });
        const after = await findCard(B, card.id, ctx);
        const item = R.checklistItems(after.card.description).find(x => x.index === input.index);
        return result(`${done ? 'Done' : 'Reopened'}: ${quote(item.text)} — checklist ${after.card.checklist.done}/${after.card.checklist.total} on [card ${card.id}] ${card.title}`, after.item);
      },
    },
    {
      name: 'move_card', title: 'Move a card', readOnly: false,
      description: 'Moves a card into a lane (and optionally a swimlane), to the end or before another card. A full lane (enforced WIP limit) or an unmet transition contract refuses the move and says what is missing. Contract items that a person must confirm cannot be confirmed by an agent.',
      inputSchema: schema({
        card_id: ID('The card.'), lane_id: ID('The lane it goes to (see get_overview).'),
        before_card_id: ID('Put it before this card of the target lane; omit for the end.'),
        swimlane_id: { type: ['integer', 'null'], description: 'Swimlane it goes to; null for none; omit to keep its swimlane.' },
      }, ['card_id', 'lane_id']),
      async run(B, input, ctx) {
        const board = await B.getBoard();
        const lane = findLane(board, input.lane_id);
        const options = {};
        if (input.before_card_id != null) options.beforeId = input.before_card_id;
        if (input.swimlane_id !== undefined) options.swimlaneId = input.swimlane_id;
        try { await B.moveCard(input.card_id, lane.id, null, options); }
        catch (e) {
          if (e && typeof e.code === 'string' && e.code.startsWith('CONTRACT_')) throw await contractFailure(B, e, input.card_id, lane, input.swimlane_id);
          throw e;
        }
        const after = await findCard(B, input.card_id, ctx);
        return result(`Moved ${cardLine(after.item)}`, after.item);
      },
    },
    {
      name: 'delete_card', title: 'Delete a card', readOnly: false, destructive: true,
      description: 'Deletes a card for good (there is no trash). Its history stays. Do not use this to get around a contract.',
      inputSchema: schema({ card_id: ID('The card.') }, ['card_id']),
      async run(B, input, ctx) {
        const { card } = await findCard(B, input.card_id, ctx);
        await B.deleteCard(card.id);
        return result(`Deleted [card ${card.id}] ${card.title}`, { deleted: card.id });
      },
    },
    {
      name: 'create_column', title: 'Create a column', readOnly: false,
      description: 'A new column at the right end, without WIP limit and without contract (those are set by people in the app).',
      inputSchema: schema({ name: STR('Name of the column.', { minLength: 1, maxLength: 80 }) }, ['name']),
      async run(B, input) {
        const col = await B.createColumn({ name: input.name });
        return result(`Created column [lane ${col.id}] ${col.name}`, { lane_id: col.id, name: col.name });
      },
    },
    {
      name: 'rename_lane', title: 'Rename a column or sub-status', readOnly: false,
      description: 'Changes the name of a column or of a sub-status. Limits and contracts stay as they are.',
      inputSchema: schema({ lane_id: ID('The lane, or the id of a split column.'), name: STR('New name.', { minLength: 1, maxLength: 80 }) }, ['lane_id', 'name']),
      async run(B, input) {
        const col = await B.updateColumn(input.lane_id, { name: input.name });
        return result(`Renamed [lane ${col.id}] to ${col.name}`, { lane_id: col.id, name: col.name });
      },
    },
    {
      name: 'create_person', title: 'Add a person', readOnly: false,
      description: 'Adds a person to the board so cards can be assigned to them.',
      inputSchema: schema({ name: STR('Name of the person.', { minLength: 1, maxLength: 80 }) }, ['name']),
      async run(B, input) {
        const p = await B.createPerson({ name: input.name });
        return result(`Added [person ${p.id}] ${p.name}`, { id: p.id, name: p.name });
      },
    },
    {
      name: 'add_comment', title: 'Comment on a card, log work', readOnly: false,
      description: 'Adds a comment to a card that has left the backlog. Lines starting with a command log work or set the estimate, as GitLab quick actions: "/protocol 1h 30m [YYYY-MM-DD] what was done" (also /spend; a minus subtracts), "/estimate 1d 4h", "/remove_estimate", "/remove_time_spent". Units mo, w, d, h, m; a day is 8 hours, a week 5 days.',
      inputSchema: schema({ card_id: ID('The card.'), text: STR('The comment; may contain command lines.', { minLength: 1, maxLength: 20000 }) }, ['card_id', 'text']),
      async run(B, input, ctx) {
        const r = await B.addComment(input.card_id, input.text);
        const after = await findCard(B, input.card_id, ctx);
        const logged = r.comment ? r.comment.time.map(x => R.formatDuration(x.minutes)).join(', ') : '';
        return result(`${r.comment && r.comment.body ? 'Commented' : 'Updated'} [card ${input.card_id}]${logged ? ' — logged ' + logged : ''} — time ${R.formatDuration(r.spent)}${r.estimate != null ? ' of ' + R.formatDuration(r.estimate) : ''}`,
          Object.assign({}, after.item, { comment_id: r.comment ? r.comment.id : null }));
      },
    },
    {
      name: 'split_card', title: 'Split a card', readOnly: false,
      description: 'Splits a card into 2 to 20 cards with the given titles. The first title stays with the card; the others become new cards right after it in the same lane and swimlane, with its description, due date, priority, people and tags. An estimate is shared evenly; logged work and comments stay with the original. WIP limits apply as for new cards.',
      inputSchema: schema({ card_id: ID('The card.'), titles: { type: 'array', items: STR('Title of a part.', { minLength: 1, maxLength: 300 }), maxItems: 20, description: 'One title per resulting card, the first for the card itself (at least 2).' } }, ['card_id', 'titles']),
      async run(B, input, ctx) {
        const r = await B.splitCard(input.card_id, input.titles);
        const items = [];
        for (const c of r.cards) items.push((await findCard(B, c.id, ctx)).item);
        return result(['Split into ' + plural(items.length, 'card', 'cards'), ...items.map(cardLine)].join('\n'), { items });
      },
    },
    {
      name: 'create_tag', title: 'Add a tag', readOnly: false,
      description: 'Adds a tag (a keyword of the board) so cards can carry it. Tag names are unique; check get_overview first.',
      inputSchema: schema({ name: STR('Name of the tag.', { minLength: 1, maxLength: 80 }), color: COLOR('Colour of the tag.') }, ['name']),
      async run(B, input) {
        const x = await B.createTag({ name: input.name, color: input.color || null });
        return result(`Added [tag ${x.id}] ${x.name}`, { id: x.id, name: x.name, color: x.color });
      },
    },
    {
      name: 'create_swimlane', title: 'Add a swimlane', readOnly: false,
      description: 'Adds a swimlane: a row across all columns, for example per project or customer.',
      inputSchema: schema({ name: STR('Name of the swimlane.', { minLength: 1, maxLength: 80 }) }, ['name']),
      async run(B, input) {
        const s = await B.createSwimlane({ name: input.name });
        return result(`Added [swimlane ${s.id}] ${s.name}`, { id: s.id, name: s.name });
      },
    },
  ];

  // ---------- Der Katalog ----------

  function describe(tool) {
    return {
      name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema,
      annotations: { title: tool.title, readOnlyHint: !!tool.readOnly, destructiveHint: !!tool.destructive, idempotentHint: false, openWorldHint: false },
    };
  }

  function create(backend, options) {
    const o = options || {};
    const readOnly = !!o.readOnly;
    const ctx = { now: typeof o.now === 'function' ? o.now : () => new Date(), today: () => R.isoDate(ctx.now()) };
    const available = TOOLS.filter(t => !readOnly || t.readOnly);
    const byName = new Map(available.map(t => [t.name, t]));

    async function call(name, input) {
      const tool = byName.get(name);
      if (!tool) return failure({ code: 'UNKNOWN_TOOL', message: `Unknown tool: ${name}` });
      try {
        const clean = validate(tool.inputSchema, input);
        return await tool.run(backend, clean, ctx);
      } catch (e) {
        if (!(e && typeof e.code === 'string') && o.log) o.log('agent tool failed', name, e);
        return failure(e);
      }
    }

    const RESOURCES = [{ uri: 'followup://overview', name: 'overview', title: 'Board overview', description: 'Lanes with limits and contracts, people, swimlanes.', mimeType: 'text/plain' }];
    const TEMPLATES = [{ uriTemplate: 'followup://card/{id}', name: 'card', title: 'A card as Markdown', description: 'Title, details and description of one card.', mimeType: 'text/markdown' }];

    async function readResource(uri) {
      const u = String(uri || '');
      if (u === 'followup://overview') return { uri: u, mimeType: 'text/plain', text: (await overview(backend, ctx)).text };
      const m = /^followup:\/\/card\/(\d+)$/.exec(u);
      if (m) return { uri: u, mimeType: 'text/markdown', text: await cardMarkdown(backend, Number(m[1]), ctx) };
      throw Object.assign(new Error(`Unknown resource: ${u}`), { code: 'RESOURCE_NOT_FOUND' });
    }

    return {
      readOnly, instructions: INSTRUCTIONS,
      list: () => available.map(describe),
      has: name => byName.has(name),
      call,
      resources: () => RESOURCES.slice(),
      resourceTemplates: () => TEMPLATES.slice(),
      readResource,
    };
  }

  /** Wie ein Agent im Verlauf heisst: «<Name> (Agent)», ohne Namen «Agent». */
  function actorName(author) {
    const name = String(author || '').replace(/\s+/g, ' ').trim();
    return name ? `${name} (Agent)` : 'Agent';
  }

  global.FollowUpAgent = { create, actorName, INSTRUCTIONS, ERRORS, validate };
})(typeof window !== 'undefined' ? window : globalThis);
