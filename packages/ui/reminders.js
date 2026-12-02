/* FollowUp – Erinnerungen an fällige Karten. Gilt je Browser und je Person («Dein Name», je Board «Das bin ich»): Einstellungen in localStorage.
   Sieht alle Boards dieses Browsers durch (über die Hülle: dueCards) und meldet Karten, deren Termin in höchstens so vielen Tagen
   ist, wie eingestellt – als Mitteilung des Systems, wo der Browser sie erlaubt, sonst als Leiste in der Seite. Jede Karte
   meldet sich höchstens einmal am Tag. Erledigte Karten melden sich nicht.

   create({ shell, notify, showBanner, hideBanner, switchBoard }) → { settings(), save(patch), check(force), permission(), request() } */
(function (global) {
  'use strict';

  const { t, tn } = global.NoNotesI18n;
  const KEY = 'followup.reminders';
  const SENT = 'followup.reminders.sent';
  const EVERY_MS = () => Number(global.FOLLOWUP_REMINDER_MS) || 30 * 60 * 1000;
  const DEFAULTS = { on: false, days: 1, scope: 'mine' };

  const read = (key, fallback) => { try { const v = JSON.parse(global.localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; } };
  const write = (key, value) => { try { global.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* gilt dann für die Sitzung */ } };

  function create(host) {
    const R = global.FollowUpRules;
    let timer = null;

    /** { on, days (0 bis 30: 0 = am Tag selbst), scope: 'mine' | 'all' } */
    function settings() {
      const s = Object.assign({}, DEFAULTS, read(KEY, {}));
      const days = Number(s.days);
      return { on: !!s.on, days: Number.isInteger(days) && days >= 0 && days <= 30 ? days : DEFAULTS.days, scope: s.scope === 'all' ? 'all' : 'mine' };
    }
    function save(patch) {
      write(KEY, Object.assign(settings(), patch || {}));
      schedule();
      return check(true);
    }

    const supported = () => typeof global.Notification === 'function';
    const permission = () => (supported() ? global.Notification.permission : 'unsupported');
    async function request() {
      if (!supported()) return 'unsupported';
      try { return await global.Notification.requestPermission(); } catch (e) { return permission(); }
    }

    /** Welche Karten jetzt zu melden sind: [{ boardId, boardName, cardId, title, dueDate, state }]. */
    async function due() {
      const s = settings();
      const me = String(host.shell.author() || '').trim().toLowerCase();
      const today = R.isoDate();
      const until = R.addDays(today, s.days);
      // «Das bin ich» im Board gewählt: nur Karten dieser Person und Karten ohne Person – gleich, was «Welche Karten» sagt.
      const wanted = c => (c.me != null ? (!c.peopleIds.length || c.peopleIds.includes(c.me))
        : s.scope === 'all' || (!!me && c.people.some(p => p.trim().toLowerCase() === me)));
      return (await host.shell.dueCards()).filter(c => !c.done && c.dueDate && c.dueDate <= until && wanted(c))
        .map(c => Object.assign(c, { state: R.dueState(c.dueDate, today, false, s.days) }));
    }

    /** Meldet, was fällig ist und heute noch nicht gemeldet wurde. force: auch was heute schon gemeldet wurde (nach einer
     *  Änderung der Einstellungen) – aber nur in der Leiste, nicht noch einmal als Mitteilung. */
    async function check(force) {
      const s = settings();
      if (!s.on) { host.hideBanner('reminders'); return []; }
      const list = await due();
      const today = R.isoDate();
      const sent = read(SENT, {});
      for (const k of Object.keys(sent)) if (sent[k] !== today) delete sent[k];
      const fresh = list.filter(c => sent[`${c.boardId}:${c.cardId}:${c.dueDate}`] !== today);
      if (permission() === 'granted') {
        for (const c of fresh) {
          try {
            const n = new global.Notification(c.state === 'overdue' ? t('Überfällig: {karte}', { karte: c.title }) : t('Fällig: {karte}', { karte: c.title }), {
              body: t('{board} · Termin {datum}', { board: c.boardName || t('Unbenanntes Board'), datum: global.FollowUpExport.formatDate(c.dueDate) }),
              tag: `followup:${c.boardId}:${c.cardId}`,
            });
            n.onclick = () => { try { global.focus(); } catch (e) { /* nichts zu tun */ } host.switchBoard(c.boardId); n.close(); };
          } catch (e) { /* Mitteilungen gehen hier nicht: dann nur die Leiste */ }
        }
      }
      for (const c of fresh) sent[`${c.boardId}:${c.cardId}:${c.dueDate}`] = today;
      write(SENT, sent);
      const show = force ? list : fresh;
      if (show.length && (permission() !== 'granted' || force)) {
        const first = show[0];
        host.showBanner('reminders', tn('{n} Karte ist fällig oder bald fällig: {liste}', '{n} Karten sind fällig oder bald fällig: {liste}', show.length,
          { liste: show.slice(0, 3).map(c => `${c.title} (${global.FollowUpExport.formatDate(c.dueDate)})`).join(', ') + (show.length > 3 ? ' …' : '') }),
          [{ label: t('Zum Board «{board}»', { board: first.boardName || t('Unbenanntes Board') }), run: () => host.switchBoard(first.boardId) }, { label: t('Ausblenden'), run: () => host.hideBanner('reminders') }], '');
      } else if (!show.length) host.hideBanner('reminders');
      return list;
    }

    function schedule() {
      if (timer != null) global.clearInterval(timer);
      timer = settings().on ? global.setInterval(() => { check(false).catch(() => {}); }, EVERY_MS()) : null;
    }

    function start() {
      schedule();
      global.document.addEventListener('visibilitychange', () => { if (global.document.visibilityState === 'visible') check(false).catch(() => {}); });
      return check(false).catch(() => []);
    }

    return { settings, save, check, due, permission, request, supported, start };
  }

  global.FollowUpReminders = { create, KEY };
})(window);
