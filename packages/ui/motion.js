/* FollowUp – Bewegung in Themes: eine Ebene hinter dem Board, auf der sich Teile des Hintergrunds bewegen.

   Ein Theme kann neben background ein motion tragen (docs/PLUGINS.md):
     motion: {
       kind: 'pan' | 'ripple' | 'elements' | 'depth',   // Hintergrund zieht, Welle, einzelne Elemente, falsches 3D
       params: { speed: 1, … },                           // was das Theme festlegt (Tempo, Richtung, Art der Welle …)
       controls: [{ key, label, labels: { en }, type: 'range' | 'select', min, max, step, unit,
                    options: [[Wert, Text, { en }]…] }],          // was Benutzer selbst einstellen dürfen («Bewegung anpassen…»)
       build(params) → { background, layers: [Ebene…] },
     }
   build gibt den ruhenden Teil des Hintergrunds (background; ohne Angabe der des Themes) und die Ebenen darüber:
     { background, extend, animation: { keyframes: [{ transform, opacity }…], duration (s), easing, direction } }
       – eine Fläche mit eigenem Hintergrund; extend (px) macht sie grösser als das Board (zum Ziehen), animation läuft mit
         der Web Animations API endlos (nur transform und opacity: das bewegt der Grafikprozessor, nicht die Seite).
     { draw(ctx, width, height, seconds), fps }
       – eine Zeichenfläche (canvas), die das Theme in jedem Bild selbst zeichnet (für Wellen über einzelne Teile).
   Bewegte SVG-Bilder (SMIL im Bild) gehen als background einer Ebene; so zeichnet der Browser nur diese Ebene neu.

   Ob sich etwas bewegt, gilt je Browser (localStorage followup.theme.motion); ohne Wahl gilt «an», ausser im System ist
   «Bewegung reduzieren» gesetzt. Eigene Werte je Theme (followup.theme.motion.params: { Theme: { Schlüssel: Wert } })
   überschreiben die des Themes, aber nur für Schlüssel aus controls und nur gültige Werte. Beim Drucken und ohne Bewegung zeigt das Board den ruhenden Hintergrund des Themes. */
(function (global) {
  'use strict';

  const KINDS = ['pan', 'ripple', 'elements', 'depth'];
  const KEY = 'followup.theme.motion';
  const read = () => { try { return global.localStorage.getItem(KEY); } catch (e) { return null; } };
  const write = value => { try { if (value == null) global.localStorage.removeItem(KEY); else global.localStorage.setItem(KEY, value); } catch (e) { /* gilt dann für die Sitzung */ } };
  const PARAMS_KEY = 'followup.theme.motion.params';
  const readParams = () => { try { const v = JSON.parse(global.localStorage.getItem(PARAMS_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
  const writeParams = all => { try { if (Object.keys(all).length) global.localStorage.setItem(PARAMS_KEY, JSON.stringify(all)); else global.localStorage.removeItem(PARAMS_KEY); } catch (e) { /* gilt dann für die Sitzung */ } };
  const calm = () => !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /** Bewegt sich etwas? Die eigene Wahl, sonst «an» (ausser das System will reduzierte Bewegung). */
  function enabled() { const v = read(); return v === 'on' ? true : v === 'off' ? false : !calm(); }
  function setEnabled(on) { write(on === true ? 'on' : on === false ? 'off' : null); refresh(); }

  /** Prüft motion eines Themes; ergibt einen Fehlertext oder null. */
  function validate(motion) {
    if (motion == null) return null;
    if (typeof motion !== 'object') return 'motion must be an object';
    if (!KINDS.includes(motion.kind)) return `motion.kind must be one of ${KINDS.join(', ')}`;
    if (typeof motion.build !== 'function') return 'motion.build must be a function';
    if (motion.params != null && typeof motion.params !== 'object') return 'motion.params must be an object';
    if (motion.controls != null) {
      if (!Array.isArray(motion.controls)) return 'motion.controls must be an array';
      for (const c of motion.controls) {
        if (!c || typeof c.key !== 'string' || typeof c.label !== 'string' || !c.label.trim()) return 'every control needs a key and a label';
        if (c.type === 'range') { if (!(Number(c.min) < Number(c.max)) || !(Number(c.step) > 0)) return `control ${c.key}: min < max and step > 0`; }
        else if (c.type === 'select') { if (!Array.isArray(c.options) || !c.options.length || c.options.some(x => !Array.isArray(x) || x.length < 2)) return `control ${c.key}: options [[value, label]…]`; }
        else return `control ${c.key}: type must be range or select`;
      }
    }
    return null;
  }

  /** Ein Wert für einen Regler, wenn er gilt (im Bereich, eine der Möglichkeiten); sonst undefined. */
  function clean(control, value) {
    if (control.type === 'range') { const n = Number(value); return Number.isFinite(n) ? Math.min(Number(control.max), Math.max(Number(control.min), n)) : undefined; }
    const hit = control.options.find(o => String(o[0]) === String(value));
    return hit ? hit[0] : undefined;
  }
  /** Die eigenen Werte eines Themes in diesem Browser (nur gültige, nur Schlüssel aus controls). */
  function userParams(theme) {
    const own = (theme && theme.motion && readParams()[theme.id]) || {};
    const out = {};
    for (const c of (theme && theme.motion && theme.motion.controls) || []) { const v = clean(c, own[c.key]); if (v !== undefined) out[c.key] = v; }
    return out;
  }
  /** Die Werte, mit denen sich das Theme bewegt: die des Themes, darüber die eigenen. */
  function paramsOf(theme) { return Object.assign({}, theme && theme.motion ? theme.motion.params : {}, userParams(theme)); }
  /** Speichert eigene Werte für ein Theme (nur, was vom Standard abweicht); null oder {} nimmt sie weg. */
  function setUserParams(theme, params) {
    const all = readParams();
    const own = {};
    for (const c of (theme.motion && theme.motion.controls) || []) {
      const v = params ? clean(c, params[c.key]) : undefined;
      if (v !== undefined && String(v) !== String(theme.motion.params[c.key])) own[c.key] = v;
    }
    if (Object.keys(own).length) all[theme.id] = own; else delete all[theme.id];
    writeParams(all);
    if (current && current.theme.id === theme.id) apply(current.theme, { force: current.force });
  }

  let host = null;
  let board = null;
  let current = null; // { theme, params }
  let frames = [];
  let animations = [];
  let observer = null;

  function stopLayers() {
    for (const a of animations) a.cancel();
    animations = [];
    for (const f of frames) f.stop();
    frames = [];
    if (host) host.replaceChildren();
  }

  function place() {
    if (!host || !board) return;
    const box = board.getBoundingClientRect();
    Object.assign(host.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
    for (const f of frames) f.resize();
  }

  function canvasLayer(spec) {
    const canvas = document.createElement('canvas');
    canvas.className = 'board-motion-layer';
    const ctx = canvas.getContext('2d');
    const fps = Math.max(5, Math.min(60, Number(spec.fps) || 30));
    let raf = 0;
    let last = 0;
    let w = 0;
    let h = 0;
    const start = global.performance.now();
    const resize = () => {
      const dpr = global.devicePixelRatio || 1;
      w = host.clientWidth; h = host.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      last = 0;
    };
    const tick = now => {
      raf = global.requestAnimationFrame(tick);
      if (now - last < 1000 / fps - 2) return;
      last = now;
      ctx.clearRect(0, 0, w, h);
      try { spec.draw(ctx, w, h, (now - start) / 1000); } catch (e) { stop(); }
    };
    const stop = () => { global.cancelAnimationFrame(raf); raf = 0; };
    host.append(canvas);
    resize();
    raf = global.requestAnimationFrame(tick);
    frames.push({ stop, resize });
  }

  function cssLayer(spec) {
    const layer = document.createElement('div');
    layer.className = 'board-motion-layer';
    const extend = Math.max(0, Math.min(2000, Number(spec.extend) || 0));
    if (extend) Object.assign(layer.style, { inset: `-${extend}px` });
    if (spec.background) layer.style.background = spec.background;
    host.append(layer);
    const a = spec.animation;
    if (a && Array.isArray(a.keyframes) && layer.animate) {
      const frames = a.keyframes.map(k => { const f = {}; if (k.transform) f.transform = String(k.transform); if (k.opacity != null) f.opacity = Number(k.opacity); if (k.offset != null) f.offset = Number(k.offset); return f; });
      animations.push(layer.animate(frames, { duration: Math.max(100, (Number(a.duration) || 10) * 1000), iterations: Infinity, easing: a.easing || 'linear', direction: a.direction || 'normal', delay: (Number(a.delay) || 0) * 1000 }));
    }
  }

  /** Zeigt die Bewegung des Themes hinter dem Board (oder nimmt sie weg). options.board: das Board-Element (Vorgabe #board),
   *  options.params: Werte für diesen Aufruf über den gespeicherten (die Vorschau beim Anpassen), options.force: auch wenn
   *  ausgeschaltet. */
  function apply(theme, options) {
    const o = options || {};
    current = theme && theme.motion ? { theme, params: Object.assign(paramsOf(theme), o.params), preview: o.params || null, force: !!o.force } : null;
    board = o.board || board || document.getElementById('board');
    stopLayers();
    const on = current && board && (current.force || enabled());
    if (board) board.classList.toggle('board-moving', !!on);
    if (!on) { if (host) host.hidden = true; return false; }
    if (!host) {
      host = document.createElement('div');
      host.className = 'board-motion';
      host.setAttribute('aria-hidden', 'true');
      board.before(host);
      global.addEventListener('resize', place);
      if (global.ResizeObserver) { observer = new global.ResizeObserver(place); observer.observe(board); }
    }
    host.hidden = false;
    let built;
    try { built = current.theme.motion.build(current.params) || {}; } catch (e) { board.classList.remove('board-moving'); host.hidden = true; return false; }
    host.style.background = built.background != null ? built.background : current.theme.background || '';
    place();
    for (const spec of built.layers || []) {
      if (typeof spec.draw === 'function') canvasLayer(spec);
      else cssLayer(spec);
    }
    return true;
  }

  function refresh() { if (current) apply(current.theme, { params: current.preview, force: current.force }); else apply(null); }

  global.FollowUpMotion = { KINDS, enabled, setEnabled, validate, apply, refresh, paramsOf, userParams, setUserParams };
})(window);
