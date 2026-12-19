/* FollowUp – Darstellung: helle oder dunkle Fassung (oder wie das System), die Hauptfarbe des Boards und, wo eine Erweiterung
   welche anbietet, ein Theme. Setzt data-theme am Wurzelelement und hält ein Stylesheet aktuell; die Werte und die Prüfung der
   Lesbarkeit stehen in packages/core/colors.js.

   Die Wahl (Fassung, Theme) gilt für diesen Browser (localStorage); die Hauptfarbe gehört dem Board (in seiner Datei).
   Ein Theme hat eine feste Fassung: ist es gewählt, gilt seine. */
(function (global) {
  'use strict';

  const C = global.FollowUpColors;
  const MODES = ['system', 'light', 'dark'];
  const KEY_MODE = 'followup.theme.mode';
  const KEY_THEME = 'followup.theme.id';

  const themes = new Map(); // id → { theme, owner }
  let accent = null;
  let style = null;
  let listeners = [];

  const read = key => { try { return global.localStorage.getItem(key); } catch (e) { return null; } };
  const write = (key, value) => { try { if (value == null) global.localStorage.removeItem(key); else global.localStorage.setItem(key, value); } catch (e) { /* gilt dann für die Sitzung */ } };
  const media = () => (global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null);

  function mode() { const m = read(KEY_MODE); return MODES.includes(m) ? m : 'system'; }
  /** Das gewählte Theme, wenn es (noch) angeboten wird; sonst null. */
  function active() { const hit = themes.get(read(KEY_THEME) || ''); return hit ? hit.theme : null; }
  /** Die Fassung, die gilt: die des Themes, sonst die gewählte, sonst die des Systems. */
  function scheme() {
    const theme = active();
    if (theme) return theme.scheme;
    const m = mode();
    if (m !== 'system') return m;
    const q = media();
    return q && q.matches ? 'dark' : 'light';
  }

  function apply() {
    const root = document.documentElement;
    const now = scheme();
    root.dataset.theme = now;
    root.style.colorScheme = now;
    const theme = active();
    root.dataset.themeId = theme ? theme.id : '';
    if (!style) {
      style = document.createElement('style');
      style.id = 'followupTheme';
      document.head.append(style);
    }
    // Reihenfolge: Grundfarben, Hauptfarbe des Boards, Theme (ein Theme darf auch die Hauptfarbe setzen)
    style.textContent = C.baseCss(global.NoNotesPalette) + C.accentCss(accent, global.NoNotesPalette) + (theme ? C.themeCss(theme) : '');
    if (global.FollowUpMotion) global.FollowUpMotion.apply(theme);
    if (global.FollowUpCrash) global.FollowUpCrash.apply(theme);
    for (const fn of listeners) fn();
  }

  function init() {
    const q = media();
    if (q && q.addEventListener) q.addEventListener('change', () => { if (mode() === 'system' && !active()) apply(); });
    apply();
  }

  function setMode(next) { write(KEY_MODE, MODES.includes(next) && next !== 'system' ? next : null); apply(); }
  function setAccent(id) { if (id !== accent) { accent = id; apply(); } }
  /** Wählt ein Theme (null: keines). options.transition (Millisekunden): weich überblenden statt hart wechseln. Die Farben
   *  gleiten, weil board.css die Farbvariablen als Farben anmeldet (@property) und die Klasse theme-fading ihnen einen Übergang
   *  gibt; der Hintergrund des Boards blendet über eine Ebene mit dem alten Hintergrund, die verschwindet. Die Seite bleibt
   *  dabei bedienbar (anders als mit der View Transition des Browsers, die Klicks schluckt). Wer im System «Bewegung
   *  reduzieren» gesetzt hat, bekommt den harten Wechsel. */
  let fadeTimer = null;
  function endFade() {
    if (fadeTimer != null) global.clearTimeout(fadeTimer);
    fadeTimer = null;
    document.documentElement.classList.remove('theme-fading');
    for (const old of document.querySelectorAll('.theme-fade-layer')) old.remove();
  }
  function choose(id, options) {
    const run = () => { write(KEY_THEME, id && themes.has(id) ? id : null); apply(); };
    const ms = Math.max(0, Math.min(10000, Number(options && options.transition) || 0));
    const calm = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    endFade();
    if (!ms || calm) { run(); return; }
    const root = document.documentElement;
    root.style.setProperty('--theme-fade', ms + 'ms');
    const board = document.querySelector('.board');
    let layer = null;
    if (board) {
      // bewegt sich das Theme, liegt der ruhende Hintergrund auf der Ebene dahinter
      const cs = global.getComputedStyle(board.classList.contains('board-moving') && board.previousElementSibling && board.previousElementSibling.classList.contains('board-motion') ? board.previousElementSibling : board);
      const box = board.getBoundingClientRect();
      layer = document.createElement('div');
      layer.className = 'theme-fade-layer';
      layer.setAttribute('aria-hidden', 'true');
      for (const key of ['backgroundColor', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) layer.style[key] = cs[key];
      Object.assign(layer.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
      board.prepend(layer);
    }
    root.classList.add('theme-fading');
    void root.offsetWidth; // der Übergang gilt ab jetzt, vor dem Wechsel
    run();
    if (layer) global.requestAnimationFrame(() => { layer.style.opacity = '0'; });
    fadeTimer = global.setTimeout(endFade, ms + 80);
  }

  /** Eine Erweiterung bietet Themes an. Jedes wird geprüft (Form, Lesbarkeit); ein abgelehntes kommt nicht in die Auswahl.
   *  Ergibt [{ id, error }] der abgelehnten. */
  function add(owner, list) {
    const rejected = [];
    for (const theme of Array.isArray(list) ? list : [list]) {
      const error = C.validateTheme(theme) || (global.FollowUpMotion ? global.FollowUpMotion.validate(theme.motion) : null) || (global.FollowUpCrash ? global.FollowUpCrash.validate(theme.crash) : null);
      if (error) { rejected.push({ id: theme && theme.id, error }); continue; }
      themes.set(theme.id, { owner, theme: { id: theme.id, name: theme.name.trim(), names: theme.names || null, scheme: theme.scheme, colors: Object.assign({}, theme.colors), background: theme.background || '', motion: theme.motion || null, crash: theme.crash || null } });
    }
    apply();
    return rejected;
  }

  /** Nimmt die Themes einer Erweiterung wieder weg (sie wurde ausgeschaltet); ein gewähltes fällt auf die Standardfarben zurück. */
  function removeOwner(owner) {
    for (const [id, entry] of [...themes]) if (entry.owner === owner) themes.delete(id);
    apply();
  }

  function list() {
    const lang = global.NoNotesI18n.language().toLowerCase();
    return [...themes.values()].map(e => Object.assign({}, e.theme, { label: (e.theme.names && (e.theme.names[lang] || e.theme.names[lang.split('-')[0]])) || e.theme.name, resolved: C.themeColors(e.theme) }));
  }

  global.FollowUpTheme = { MODES, init, mode, setMode, scheme, setAccent, add, removeOwner, list, active, choose, onChange: fn => { listeners.push(fn); } };
})(window);
