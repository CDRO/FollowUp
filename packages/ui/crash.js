/* FollowUp – ein Absturz als Spass eines Themes: wie zufällig zwischen min und max Sekunden nach dem Wählen (oder Laden) deckt
   ein blauer Bildschirm im Stil von 1992 die ganze Seite zu. Weg geht er nur, wenn man die Seite neu lädt; er sagt das selbst.
   Höchstens einmal pro Woche je Theme und Browser (localStorage followup.theme.crash.last).

   Ein Theme trägt dazu crash: { min, max } (Sekunden, 10 ≤ min ≤ max ≤ 604800). Der Bildschirm wartet, solange ein Dialog offen
   ist, ein Feld den Fokus hat oder etwas gezogen wird: so geht nie ungespeicherter Text verloren. Er ist immer an (kein Schalter,
   auch nicht «Bewegung»); wechselt das Theme vorher, fällt er aus. Die Farben sind Tokens in board.css (.crash-screen). */
(function (global) {
  'use strict';

  const MAX = 7 * 24 * 3600;
  const WEEK = 7 * 24 * 3600 * 1000;     // höchstens einmal pro Woche je Theme und Browser
  const LAST_KEY = 'followup.theme.crash.last';   // { Theme: Zeitpunkt (ms) des letzten Absturzes }
  const RETRY = 2000;
  const readLast = () => { try { const v = JSON.parse(global.localStorage.getItem(LAST_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
  const writeLast = id => { try { global.localStorage.setItem(LAST_KEY, JSON.stringify(Object.assign(readLast(), { [id]: Date.now() }))); } catch (e) { /* dann gilt die Woche nur für diese Sitzung */ } };
  let dueAt = 0;
  let timer = 0;
  let themeId = null;
  let shown = false;

  function validate(crash) {
    if (crash == null) return null;
    if (typeof crash !== 'object') return 'crash must be an object { min, max }';
    const { min, max } = crash;
    if (!Number.isFinite(min) || !Number.isFinite(max)) return 'crash.min and crash.max must be numbers (seconds)';
    if (min < 10 || max > MAX || min > max) return `crash needs 10 <= min <= max <= ${MAX}`;
    return null;
  }

  const document = global.document;
  // beschäftigt: ein offener Dialog, ein Feld mit Fokus, etwas wird gezogen – dann wartet der Absturz
  function busy() {
    if (document.querySelector('dialog[open], .dragging')) return true;
    const el = document.activeElement;
    return !!(el && (el.isContentEditable || el.matches('input, textarea, select')));
  }

  function clear() { if (timer) global.clearTimeout(timer); timer = 0; }

  function fire() {
    timer = 0;
    if (shown) return;
    if (Date.now() < dueAt - 1000) { timer = global.setTimeout(fire, Math.min(dueAt - Date.now(), 0x7fffffff)); return; }
    if (busy()) { timer = global.setTimeout(fire, RETRY); return; }
    show();
  }

  // nur Neuladen geht noch (F5, Strg/Cmd+R); jede andere Taste bleibt hier hängen
  function onKey(ev) {
    const reload = ev.key === 'F5' || ((ev.ctrlKey || ev.metaKey) && (ev.key === 'r' || ev.key === 'R'));
    if (reload) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }

  function show() {
    if (shown) return;
    shown = true;
    clear();
    writeLast(themeId);
    const { t } = global.NoNotesI18n;
    for (const el of document.body.children) el.inert = true;
    const screen = document.createElement('div');
    screen.className = 'crash-screen';
    screen.setAttribute('role', 'alertdialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-labelledby', 'crashTitle');
    screen.tabIndex = -1;
    const box = document.createElement('div');
    box.className = 'crash-box';
    const title = document.createElement('p');
    title.className = 'crash-title';
    title.id = 'crashTitle';
    const label = document.createElement('span');
    label.textContent = 'FollowUp';
    title.append(label);
    const line = (text, cls) => { const p = document.createElement('p'); p.textContent = text; if (cls) p.className = cls; return p; };
    // technischer Kauderwelsch: Zahlen wie aus einem echten Absturz, bei jedem Mal andere
    const hex = () => Math.floor(Math.random() * 0x100000000).toString(16).toUpperCase().padStart(8, '0');
    const dump = document.createElement('pre');
    dump.className = 'crash-dump';
    dump.textContent = [
      `*** STOP: 0x0000007E (0xC0000005, 0x${hex()}, 0x${hex()}, 0x${hex()})`,
      'KANBAN_LANE_INTEGRITY_VIOLATION',
      '',
      `EAX=${hex()}  EBX=${hex()}  ECX=${hex()}  EDX=${hex()}`,
      `ESI=${hex()}  EDI=${hex()}  EBP=${hex()}  ESP=${hex()}`,
      'CS=0028  DS=0030  ES=0030  SS=0030  FS=0038  EFL=00010246',
      '',
      `${t('Stapel:')} ${hex()} ${hex()} ${hex()} ${hex()} ${hex()} ${hex()}`,
      `        ${hex()} ${hex()} ${hex()} ${hex()} ${hex()} ${hex()}`,
      '',
      `FOLLOWUP.EXE  @ C0FFEE00   KANBAN.DLL  @ ${hex()}`,
      `SQL-WASM.VXD  @ ${hex()}   LANES.SYS   @ ${hex()}`,
    ].join('\n');
    const memory = line('', 'crash-memory');
    let percent = 0;
    const count = () => { memory.textContent = t('Physisches Speicherabbild wird geschrieben: {n} %', { n: percent }); };
    count();
    const calm = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm) { percent = 100; count(); }
    else { const tick = global.setInterval(() => { percent = Math.min(100, percent + 1 + Math.floor(Math.random() * 4)); count(); if (percent >= 100) global.clearInterval(tick); }, 220); }
    const end = line(t('Lade die Seite neu, um weiterzuarbeiten'), 'crash-end');
    const cursor = document.createElement('span');
    cursor.className = 'crash-cursor';
    cursor.textContent = '_';
    end.append(' ', cursor);
    box.append(
      title,
      line(t('Ein schwerer Ausnahmefehler 0E ist bei 0028:C0FFEE42 in FOLLOWUP.EXE aufgetreten. Das Board wurde sofort angehalten, um weiteren Schaden zu verhindern.')),
      line(t('Der Zustand aller Spalten und Karten konnte nicht mehr überprüft werden. Wiederholt sich diese Meldung, wende dich an deinen Systemverwalter.')),
      dump,
      memory,
      line(t('*  Nur Neuladen der Seite entfernt diese Meldung (F5 oder Strg+R, auf dem Mac Cmd+R). Jede andere Taste bleibt wirkungslos.')),
      line(t('*  Dein Board bleibt erhalten: Was gespeichert ist, ist auch nach dem Neuladen da.')),
      end,
    );
    screen.append(box);
    document.body.append(screen);
    global.addEventListener('keydown', onKey, true);
    screen.focus();
  }

  // beim Wählen eines Themes (theme.js): ein neuer Zeitpunkt, wenn das Theme einen Absturz hat; sonst fällt er aus
  function apply(theme) {
    const crash = theme && theme.crash && !validate(theme.crash) ? theme.crash : null;
    const id = crash ? theme.id : null;
    if (id === themeId && (timer || shown)) return;
    clear();
    themeId = id;
    if (!crash || shown) return;
    // frühestens eine Woche nach dem letzten Absturz dieses Themes in diesem Browser
    const last = Number(readLast()[id]) || 0;
    dueAt = Math.max(Date.now() + (crash.min + Math.random() * (crash.max - crash.min)) * 1000, last + WEEK);
    timer = global.setTimeout(fire, Math.min(dueAt - Date.now(), 0x7fffffff));
  }

  // für Tests und die Werkstatt: der Zeitpunkt ist jetzt, auch innert der Woche (wartet trotzdem, solange etwas offen ist)
  function due() { if (themeId && !shown) { clear(); dueAt = 0; fire(); } }

  global.FollowUpCrash = { validate, apply, due, shown: () => shown, pending: () => !!timer, dueAt: () => dueAt };
})(typeof window !== 'undefined' ? window : globalThis);
