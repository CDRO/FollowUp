/* FollowUp – Erweiterung «Theme-Wechsler»: wechselt in einem Intervall zwischen Themes, mit weichem Überblenden.
   Braucht die Erweiterung «Themes» (requires): wer den Wechsler einschaltet, schaltet «Themes» mit ein.
   Einstellungen unter Ansicht ▾ › Erweiterungen… › «Einstellungen…»: Intervall, Reihenfolge, welche Themes mitmachen.
   Sie gelten für diesen Browser.

   Als Beispiel gedacht für eine Erweiterung mit Abhängigkeit, eigenen Einstellungen und eigenem Dialog (docs/PLUGINS.md). */
(function () {
  'use strict';

  const INTERVALS = [30, 60, 300, 900, 1800, 3600]; // Sekunden
  const FADE = 2000; // Millisekunden Überblenden
  const TEXT = {
    de: {
      title: 'Theme-Wechsler', lead: 'Wechselt in einem Intervall zum nächsten Theme und blendet dabei weich über. Solange ein Dialog offen ist, wartet der Wechsel.',
      interval: 'Intervall', seconds: n => `${n} Sekunden`, minute: 'jede Minute', minutes: n => `alle ${n} Minuten`, hour: 'jede Stunde',
      order: 'Reihenfolge', sequence: 'Der Reihe nach', random: 'Zufällig', themes: 'Diese Themes machen mit',
      all: 'Alle', light: 'Nur helle', dark: 'Nur dunkle', none: 'Keine', save: 'Speichern', now: 'Jetzt wechseln',
      few: 'Bitte mindestens zwei Themes wählen.', count: (n, all) => `${n} von ${all} gewählt`,
    },
    en: {
      title: 'Theme rotation', lead: 'Switches to the next theme at an interval, with a soft cross-fade. While a dialog is open, the switch waits.',
      interval: 'Interval', seconds: n => `${n} seconds`, minute: 'every minute', minutes: n => `every ${n} minutes`, hour: 'every hour',
      order: 'Order', sequence: 'In sequence', random: 'Random', themes: 'These themes take part',
      all: 'All', light: 'Light only', dark: 'Dark only', none: 'None', save: 'Save', now: 'Switch now',
      few: 'Please choose at least two themes.', count: (n, all) => `${n} of ${all} chosen`,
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
  function next(s) {
    const list = candidates(s);
    if (!list.length) return null;
    const current = ctx.themes.active();
    const at = list.findIndex(x => x.id === current);
    if (s.order === 'random' && list.length > 1) {
      const others = list.filter(x => x.id !== current);
      return others[Math.floor(Math.random() * others.length)].id;
    }
    return list[(at + 1) % list.length].id;
  }

  function step(force) {
    if (!force && document.querySelector('dialog[open]')) return; // nicht unter einem offenen Dialog umfärben
    const id = next(settings());
    if (id && id !== ctx.themes.active()) ctx.themes.choose(id, { transition: FADE });
  }

  function start() {
    stop();
    timer = setInterval(() => step(false), settings().interval * 1000);
  }
  function stop() {
    if (timer != null) clearInterval(timer);
    timer = null;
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
    version: '1.0.0',
    api: 1,
    requires: ['themes'],
    description: 'Wechselt in einem Intervall zwischen Themes und blendet weich über. Braucht die Erweiterung «Themes».',
    descriptions: { en: 'Switches between themes at an interval with a soft cross-fade. Needs the extension “Themes”.' },
    activate(context) {
      ctx = context;
      ctx.settings(openSettings);
      start();
    },
    deactivate() { stop(); },
  });
})();
