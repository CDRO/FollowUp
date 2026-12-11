/* FollowUp – Erweiterung «Theme-Wechsler»: wechselt in einem Intervall zwischen Themes, mit weichem Überblenden.
   Braucht die Erweiterung «Themes» (requires): wer den Wechsler einschaltet, schaltet «Themes» mit ein.
   Einstellungen unter Ansicht ▾ › Erweiterungen… › «Einstellungen…»: Intervall, Reihenfolge, welche Themes mitmachen.
   Sie gelten für diesen Browser.

   Über der Statusleiste (seit 1.2.0, übernommen aus Cockpit): links «vorheriges Theme», rechts der Name des Themes mit einem
   Balken für die verbleibende Zeit, «anhalten/fortsetzen» und «nächstes Theme». Angehalten bleibt der Wechsel auch nach dem
   Neuladen; die Pfeile wechseln weiterhin von Hand. Der Balken steht, solange angehalten oder ein Dialog offen ist, und läuft
   danach mit der Restzeit weiter.

   Als Beispiel gedacht für eine Erweiterung mit Abhängigkeit, eigenen Einstellungen, eigenem Dialog und eigenen Knöpfen
   (docs/PLUGINS.md). */
(function () {
  'use strict';

  const INTERVALS = [30, 60, 300, 900, 1800, 3600]; // Sekunden
  const FADE = 2000; // Millisekunden Überblenden beim Wechsel im Intervall
  const FADE_MANUAL = 600; // … und beim Wechsel von Hand
  const TICK = 250; // so oft wird die verbleibende Zeit nachgeführt
  const TEXT = {
    de: {
      title: 'Theme-Wechsler', lead: 'Wechselt in einem Intervall zum nächsten Theme und blendet dabei weich über. Solange ein Dialog offen ist, wartet der Wechsel.',
      interval: 'Intervall', seconds: n => `${n} Sekunden`, minute: 'jede Minute', minutes: n => `alle ${n} Minuten`, hour: 'jede Stunde',
      order: 'Reihenfolge', sequence: 'Der Reihe nach', random: 'Zufällig', themes: 'Diese Themes machen mit',
      all: 'Alle', light: 'Nur helle', dark: 'Nur dunkle', none: 'Keine', save: 'Speichern', now: 'Jetzt wechseln',
      few: 'Bitte mindestens zwei Themes wählen.', count: (n, all) => `${n} von ${all} gewählt`,
      prev: 'Vorheriges Theme', next: 'Nächstes Theme', pause: 'Theme-Wechsel anhalten', resume: 'Theme-Wechsel fortsetzen', noTheme: 'Kein Theme',
    },
    en: {
      title: 'Theme rotation', lead: 'Switches to the next theme at an interval, with a soft cross-fade. While a dialog is open, the switch waits.',
      interval: 'Interval', seconds: n => `${n} seconds`, minute: 'every minute', minutes: n => `every ${n} minutes`, hour: 'every hour',
      order: 'Order', sequence: 'In sequence', random: 'Random', themes: 'These themes take part',
      all: 'All', light: 'Light only', dark: 'Dark only', none: 'None', save: 'Save', now: 'Switch now',
      few: 'Please choose at least two themes.', count: (n, all) => `${n} of ${all} chosen`,
      prev: 'Previous theme', next: 'Next theme', pause: 'Pause theme rotation', resume: 'Resume theme rotation', noTheme: 'No theme',
    },
  };

  let ctx = null;
  let timer = null;

  const text = () => TEXT[String(ctx.language()).toLowerCase().split('-')[0]] || TEXT.de;

  /** Die Einstellungen: { interval: Sekunden, order: 'sequence' | 'random', themes: [Kennung…] oder null (alle) }. */
  function settings() {
    const s = ctx.storage.get('settings') || {};
    const interval = Number(s.interval);
    return {
      interval: Number.isFinite(interval) && interval >= 1 ? interval : 300,
      order: s.order === 'random' ? 'random' : 'sequence',
      themes: Array.isArray(s.themes) ? s.themes.filter(x => typeof x === 'string') : null,
    };
  }

  /** Die Themes, die mitmachen, in der Reihenfolge der Auswahl unter «Darstellung». */
  function candidates(s) {
    const all = ctx.themes.list();
    return s.themes ? all.filter(x => s.themes.includes(x.id)) : all;
  }

  /** Das nächste Theme: der Reihe nach hinter dem jetzigen, oder zufällig ein anderes. */
  function next(s, back) {
    const list = candidates(s);
    if (!list.length) return null;
    const current = ctx.themes.active();
    const at = list.findIndex(x => x.id === current);
    if (s.order === 'random' && list.length > 1) {
      const others = list.filter(x => x.id !== current);
      return others[Math.floor(Math.random() * others.length)].id;
    }
    return list[(at + (back ? list.length - 1 : 1) + list.length) % list.length].id;
  }

  function step(force, back, fade) {
    if (!force && document.querySelector('dialog[open]')) return; // nicht unter einem offenen Dialog umfärben
    const id = next(settings(), back);
    if (id && id !== ctx.themes.active()) ctx.themes.choose(id, { transition: fade || FADE });
  }

  // Die Uhr: `remaining` zählt nur, solange weder angehalten noch ein Dialog offen ist; der Balken zeigt sie an.
  let total = 0;
  let remaining = 0;
  let last = 0;
  let bar = null;
  let pill = null;
  let run = null;
  let runTotal = 0;

  const paused = () => ctx.storage.get('paused') === true;
  const held = () => paused() || !!document.querySelector('dialog[open]');
  /** Das Intervall beginnt neu (Start, Wechsel von Hand, neue Einstellungen). */
  function start() {
    stop();
    total = settings().interval * 1000;
    remaining = total;
    last = Date.now();
    timer = setInterval(tick, TICK);
    sync(true);
  }
  function stop() {
    if (timer != null) clearInterval(timer);
    timer = null;
  }
  function tick() {
    const now = Date.now();
    if (!held()) {
      remaining -= now - last;
      if (remaining <= 0) { step(false); remaining = total; }
    }
    last = now;
    sync();
  }
  /** Der Balken folgt der Uhr: so breit wie der Rest des Intervalls, und er steht, wenn die Uhr steht. */
  function sync(exact) {
    if (!bar || !bar.animate) return;
    if (!run || runTotal !== total) {
      if (run) run.cancel();
      run = bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: total, easing: 'linear', fill: 'both' });
      runTotal = total;
    }
    const want = Math.min(total, Math.max(0, total - remaining));
    if (exact || Math.abs(Number(run.currentTime) - want) > 2 * TICK) run.currentTime = want;
    if (held()) run.pause(); else if (run.playState !== 'running') run.play();
    pill.classList.toggle('paused', paused());
  }

  // ---------- Knöpfe am unteren Rand, über der Statusleiste ----------

  const ICONS = { prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', pause: 'M8 5v14M16 5v14', resume: 'M8 5l11 7-11 7z' };
  const CSS = `.theme-rotation-controls{position:fixed;bottom:calc(var(--statusbar-h,0px) + 14px);z-index:40;display:flex;gap:8px}
.theme-rotation-controls.left{left:14px}.theme-rotation-controls.right{right:14px}
.theme-rotation-controls button{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;padding:0;border-radius:50%;
  border:1px solid var(--border);background:var(--panel);color:var(--text);
  box-shadow:0 2px 8px rgba(0,0,0,.18);opacity:.82;cursor:pointer}
.theme-rotation-controls button:hover,.theme-rotation-controls button:focus-visible{opacity:1;background:var(--hover)}
.theme-rotation-controls button[aria-pressed="true"]{background:var(--accent);color:var(--accent-contrast);opacity:1}
.theme-rotation-controls{align-items:center}
.theme-rotation-name{position:relative;overflow:hidden;height:38px;max-width:240px;padding:0 16px;display:flex;align-items:center;border-radius:19px;
  border:1px solid var(--border);background:var(--panel);color:var(--text);
  font-size:13px;font-weight:600;box-shadow:0 2px 8px rgba(0,0,0,.18);opacity:.9}
.theme-rotation-name span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.theme-rotation-name i{position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--accent);opacity:.55;transform-origin:left center}
.theme-rotation-name.paused i{opacity:.25}
@media print{.theme-rotation-controls{display:none}}`;
  let nodes = [];
  let name = null; // schreibt den Namen des Themes in die Anzeige, solange sie steht

  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 18, height: 18, fill: name === 'resume' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  function showControls() {
    hideControls();
    const T = text();
    const button = (action, label, run) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.rotation = action;
      b.title = label;
      b.setAttribute('aria-label', label);
      b.append(icon(action));
      b.addEventListener('click', run);
      return b;
    };
    const manual = back => () => { step(true, back, FADE_MANUAL); start(); }; // von Hand gewechselt: das Intervall beginnt neu
    // anhalten und fortsetzen: die Restzeit bleibt
    const pause = button('pause', T.pause, () => { ctx.storage.set('paused', paused() ? null : true); last = Date.now(); draw(); sync(); });
    const label = document.createElement('span');
    bar = document.createElement('i');
    pill = document.createElement('div');
    pill.className = 'theme-rotation-name';
    pill.setAttribute('role', 'status');
    pill.append(label, bar);
    name = () => {
      const hit = ctx.themes.list().find(x => x.id === ctx.themes.active());
      label.textContent = hit ? hit.label : T.noTheme;
      pill.title = label.textContent;
    };
    name();
    const draw = () => {
      const off = paused();
      pause.replaceChildren(icon(off ? 'resume' : 'pause'));
      pause.title = off ? T.resume : T.pause;
      pause.setAttribute('aria-label', pause.title);
      pause.setAttribute('aria-pressed', String(off));
    };
    draw();
    const group = (side, ...buttons) => { const d = document.createElement('div'); d.className = 'theme-rotation-controls ' + side; d.append(...buttons); return d; };
    const style = document.createElement('style');
    style.textContent = CSS;
    nodes = [style, group('left', button('prev', T.prev, manual(true))), group('right', pill, pause, button('next', T.next, manual(false)))];
    document.head.append(style);
    document.body.append(nodes[1], nodes[2]);
    sync();
  }
  function hideControls() {
    for (const n of nodes) n.remove();
    nodes = [];
    if (run) run.cancel();
    run = null; bar = null; pill = null; name = null;
  }

  function intervalLabel(seconds) {
    const T = text();
    if (seconds < 60) return T.seconds(seconds);
    if (seconds === 60) return T.minute;
    if (seconds === 3600) return T.hour;
    return T.minutes(seconds / 60);
  }

  async function openSettings() {
    const T = text();
    const { el, dialog, field } = ctx.ui;
    const s = settings();
    const all = ctx.themes.list();
    const steps = INTERVALS.includes(s.interval) ? INTERVALS : INTERVALS.concat([s.interval]).sort((a, b) => a - b);
    const interval = el('select', { name: 'rotationInterval' }, steps.map(n => el('option', { value: n, text: intervalLabel(n), selected: n === s.interval })));
    const order = ['sequence', 'random'].map(o => [o, el('input', { type: 'radio', name: 'rotationOrder', value: o, checked: s.order === o })]);
    const boxes = all.map(x => [x, el('input', { type: 'checkbox', name: 'rotationTheme', value: x.id, checked: !s.themes || s.themes.includes(x.id) })]);
    const count = el('span', { class: 'hint' });
    const draw = () => { count.textContent = T.count(boxes.filter(([, b]) => b.checked).length, boxes.length); };
    const pick = test => () => { for (const [x, b] of boxes) b.checked = test(x); draw(); };
    for (const [, b] of boxes) b.addEventListener('change', draw);
    draw();
    const quick = [[T.all, () => true], [T.light, x => x.scheme === 'light'], [T.dark, x => x.scheme === 'dark'], [T.none, () => false]]
      .map(([label, test]) => el('button', { type: 'button', class: 'small', text: label, on: { click: pick(test) } }));
    const save = () => {
      const chosen = boxes.filter(([, b]) => b.checked).map(([x]) => x.id);
      if (chosen.length < 2) throw new Error(T.few);
      ctx.storage.set('settings', { interval: Number(interval.value), order: order.find(([, r]) => r.checked)[0], themes: chosen.length === boxes.length ? null : chosen });
      start();
    };
    await dialog({
      title: T.title, lead: T.lead, submitLabel: T.save, wide: true, className: 'rotation-dialog',
      body: [
        el('div', { class: 'limit-row' }, field(T.interval, interval),
          el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: T.order }), el('div', { class: 'mode-row' }, order.map(([o, r]) => el('label', { class: 'mode-choice' }, r, el('span', { text: T[o] })))))),
        el('fieldset', { class: 'dialog-fieldset' }, el('legend', { text: T.themes }),
          el('div', { class: 'manage-add' }, quick, count),
          el('div', { class: 'rotation-themes' }, boxes.map(([x, b]) => el('label', { class: 'tag-choice', 'data-scheme': x.scheme }, b, el('span', { text: x.label }))))),
      ],
      extra: [{ label: T.now, run: () => { save(); step(true); return undefined; } }],
      onSubmit: () => { save(); return true; },
    });
  }

  FollowUpPlugins.register({
    id: 'theme-rotation',
    name: 'Theme-Wechsler',
    names: { de: 'Theme-Wechsler', en: 'Theme rotation' },
    version: '1.2.0',
    api: 1,
    requires: ['themes'],
    description: 'Wechselt in einem Intervall zwischen Themes. Unten am Bildschirm: Pfeile zum Wechseln von Hand, der Name des Themes mit der verbleibenden Zeit und ein Knopf zum Anhalten. Braucht die Erweiterung «Themes».',
    descriptions: { en: 'Switches between themes at an interval. At the bottom of the screen: arrows to switch by hand, the name of the theme with the time left and a button to pause. Needs the extension “Themes”.' },
    activate(context) {
      ctx = context;
      ctx.settings(openSettings);
      showControls();
      start();
      ctx.themes.onChange(() => { if (name) name(); });
    },
    deactivate() { stop(); hideControls(); },
  });
})();
