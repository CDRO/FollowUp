/* FollowUp – Bausteine der Oberfläche: Elemente bauen, Dialoge, Bestätigen, Menüs. Nie innerHTML mit Daten. */
(function (global) {
  'use strict';

  const { t } = global.NoNotesI18n;

  /** Baut ein Element. props: class, text, hidden, on: { ereignis: fn }, alles andere als Attribut (false/null lässt es weg). */
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
      else if (k === 'value') node.value = v;
      else if (k === 'checked' || k === 'hidden' || k === 'disabled' || k === 'selected') node[k] = !!v;
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function errorText(e) { return global.FollowUpBackend.errorText(e); }

  /** Ein Feld mit Beschriftung. */
  function field(label, control, hint) {
    return el('label', { class: 'dialog-field' }, el('span', { text: label }), control, hint ? el('small', { class: 'field-hint', text: hint }) : null);
  }

  /** Eine Wahl (Radio oder Kästchen) mit Text und Erklärung. */
  function option(input, label, hint) {
    return el('label', { class: 'option' }, input, el('span', null, el('span', { text: label }), hint ? el('small', { text: hint }) : null));
  }

  let seq = 0;

  /** Zeigt einen Dialog. options: title, lead, body (Knoten), submitLabel, cancelLabel (false: kein Abbrechen), danger, wide,
   *  className, isDirty() (true: Esc und «Abbrechen» fragen erst, ob die Änderungen verworfen werden), onClose() (aufräumen),
   *  extra: [{ label, danger, run(api) }] weitere Knöpfe links, onSubmit(api) → Wert (darf werfen: die Meldung erscheint im Dialog).
   *  Ergibt den Wert von onSubmit oder null (abgebrochen). Der Fokus geht danach an den Auslöser zurück. */
  function dialog(options) {
    const o = options || {};
    const opener = document.activeElement;
    const id = 'dlg' + (++seq);
    return new Promise(resolve => {
      let result = null;
      let busy = false;
      const error = el('p', { class: 'hint form-error', role: 'alert' });
      const submit = el('button', { type: 'submit', class: o.danger ? 'primary danger-solid' : 'primary', text: o.submitLabel || t('Speichern') });
      let asking = false;
      const leave = async () => {
        if (asking) return;
        if (o.isDirty && o.isDirty()) {
          asking = true;
          const ok = await confirm(t('Die Änderungen verwerfen?'), t('Verwerfen'), { danger: true, title: t('Ungespeicherte Änderungen') });
          asking = false;
          if (!ok) return;
        }
        dlg.close();
      };
      const cancel = o.cancelLabel === false ? null : el('button', { type: 'button', text: o.cancelLabel || t('Abbrechen'), on: { click: leave } });
      const api = {
        close(value) { result = value === undefined ? null : value; dlg.close(); },
        setError(text) { error.textContent = text || ''; },
        setSubmitEnabled(on) { submit.disabled = !on; },
      };
      const run = async fn => {
        if (busy) return;
        busy = true;
        error.textContent = '';
        try {
          const value = await fn(api);
          if (value !== undefined && dlg.open) api.close(value);
        } catch (e) { error.textContent = errorText(e); }
        finally { busy = false; }
      };
      const extras = (o.extra || []).map(x => el('button', { type: 'button', class: x.danger ? 'danger' : '', text: x.label, on: { click: () => run(x.run) } }));
      const form = el('form', { method: 'dialog', novalidate: true, on: { submit: ev => { ev.preventDefault(); run(a => (o.onSubmit ? o.onSubmit(a) : true)); } } },
        el('h2', { id: id + 'Title', text: o.title || '' }),
        o.lead ? el('p', { class: 'dialog-lead', text: o.lead }) : null,
        o.body || null,
        error,
        el('div', { class: 'row dialog-buttons' }, extras, el('span', { class: 'spacer' }), cancel, o.onSubmit === null ? null : submit));
      const dlg = el('dialog', { class: 'dialog' + (o.wide ? ' dialog-wide' : '') + (o.className ? ' ' + o.className : ''), 'aria-labelledby': id + 'Title' }, form);
      dlg.addEventListener('cancel', ev => { if (o.isDirty) { ev.preventDefault(); leave(); } }); // Esc
      dlg.addEventListener('close', () => {
        if (o.onClose) { try { o.onClose(); } catch (e) { /* aufräumen darf nichts aufhalten */ } }
        dlg.remove();
        if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
        resolve(result);
      });
      overlayHost().append(dlg);
      dlg.showModal();
      const first = form.querySelector('[autofocus], input:not([type=radio]):not([type=checkbox]):not([type=file]), textarea, select');
      if (first) { first.focus(); if (typeof first.select === 'function' && first.tagName === 'INPUT') first.select(); }
      else (cancel || submit).focus();
    });
  }

  /** Ja-Nein-Frage. Ergibt true oder false. */
  async function confirm(text, okLabel, options) {
    const o = options || {};
    const value = await dialog({ title: o.title || t('Bitte bestätigen'), lead: text, submitLabel: okLabel || t('OK'), danger: !!o.danger, onSubmit: () => true });
    return value === true;
  }

  let openMenu = null;
  function closeMenus() {
    if (!openMenu) return;
    const m = openMenu;
    openMenu = null;
    m.panel.hidden = true;
    m.button.setAttribute('aria-expanded', 'false');
    if (m.temporary) m.panel.remove();
  }

  /** Öffnet oder schliesst ein Menü an seinem Knopf. Esc und ein Klick daneben schliessen; Pfeile wandern durch die Einträge. */
  function toggleMenu(button, panel, temporary) {
    const same = openMenu && openMenu.button === button;
    closeMenus();
    if (same) return;
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    openMenu = { button, panel, temporary: !!temporary };
    const first = panel.querySelector('button:not([hidden]):not(:disabled)');
    if (first) first.focus();
  }

  document.addEventListener('click', ev => {
    if (!openMenu) return;
    if (openMenu.button.contains(ev.target)) return;
    if (openMenu.panel.contains(ev.target) && !ev.target.closest('button')) return;
    closeMenus();
  });
  document.addEventListener('keydown', ev => {
    if (!openMenu) return;
    if (ev.key === 'Escape') {
      const b = openMenu.button;
      closeMenus();
      b.focus();
      ev.preventDefault();
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const items = [...openMenu.panel.querySelectorAll('button:not([hidden]):not(:disabled)')];
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      ev.preventDefault();
    }
  });

  /** Ein kleines Menü an einem Knopf: items = [{ label, run, danger, disabled }]. */
  function popupMenu(button, items) {
    if (openMenu && openMenu.button === button) { closeMenus(); return; }
    const panel = el('div', { class: 'menu-panel popup-menu', role: 'menu' },
      items.map(item => el('button', { type: 'button', role: 'menuitem', class: item.danger ? 'danger' : '', disabled: !!item.disabled, text: item.label, on: { click: () => { closeMenus(); item.run(); } } })));
    button.parentNode.append(panel);
    toggleMenu(button, panel, true);
    place(button, panel);
  }

  /** Ein Menü am Knopf, aber fest im Fenster (position: fixed): so schneidet es keine Spalte mit overflow ab (unterteilte
   *  Spalte, Raster der Bahnen). Rechtsbündig unter dem Knopf; was nicht passt, rückt ins Fenster oder öffnet nach oben. */
  function place(button, panel) {
    const b = button.getBoundingClientRect();
    const r = panel.getBoundingClientRect();
    const w = global.innerWidth, h = global.innerHeight;
    const left = Math.max(4, Math.min(b.right - r.width, w - r.width - 4));
    const below = b.bottom + 4;
    const top = below + r.height <= h - 4 ? below : Math.max(4, b.top - r.height - 4);
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
  }
  // ein festes Menü bliebe beim Rollen stehen, während der Knopf wandert: dann schliessen
  document.addEventListener('scroll', ev => {
    if (openMenu && openMenu.temporary && !openMenu.panel.contains(ev.target)) closeMenus();
  }, true);
  global.addEventListener('resize', () => { if (openMenu && openMenu.temporary) closeMenus(); });

  // ---------- Meldung unten links ----------

  const TOAST_MS = 8000;
  const TOAST_MAX = 3;
  /** Eine Meldung unten links, die nichts blockiert: Titel, Text, ein Balken für die verbleibende Zeit, ×. Fährt die Maus darüber
   *  (oder kommt der Fokus hinein), verschwindet der Balken und die Meldung bleibt, bis sie mit × oder Esc geschlossen wird.
   *  options: title, kind ('error' | ''), duration (ms). Rückgabe: { node, close }. Sie erscheint im Element des Gastgebers
   *  (setOverlayHost), sonst in der Seite; höchstens drei auf einmal, die älteste geht zuerst. */
  function toast(text, options) {
    const o = options || {};
    const host = overlayHost();
    let list = [...host.children].find(n => n.classList && n.classList.contains('toasts'));
    if (!list) { list = el('div', { class: 'toasts', role: 'region', 'aria-label': t('Meldungen') }); host.append(list); }
    const ms = Math.max(1000, Number(o.duration) || TOAST_MS);
    const bar = el('span', { class: 'toast-bar', 'aria-hidden': 'true' });
    let timer = null;
    let run = null;
    const close = () => {
      clearTimeout(timer);
      if (run) run.cancel();
      node.remove();
      if (!list.children.length) list.remove();
    };
    const node = el('div', { class: 'toast' + (o.kind === 'error' ? ' toast-error' : ''), role: o.kind === 'error' ? 'alert' : 'status', tabindex: '-1' },
      el('div', { class: 'toast-body' },
        o.title ? el('strong', { class: 'toast-title', text: o.title }) : null,
        el('span', { class: 'toast-text', text })),
      el('button', { type: 'button', class: 'ghost small toast-close', 'aria-label': t('Schliessen'), title: t('Schliessen'), text: '×', on: { click: close } }),
      bar);
    // angefasst: kein Timer mehr, die Meldung bleibt bis × oder Esc
    const hold = () => {
      if (node.classList.contains('toast-held')) return;
      node.classList.add('toast-held');
      clearTimeout(timer);
      if (run) run.cancel();
    };
    node.addEventListener('mouseenter', hold);
    node.addEventListener('focusin', hold);
    node.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } });
    list.append(node);
    while (list.children.length > TOAST_MAX) list.firstElementChild.remove();
    timer = setTimeout(close, ms);
    if (bar.animate) run = bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: ms, easing: 'linear', fill: 'forwards' });
    return { node, close };
  }

  /** Ein Menü an einer Stelle der Seite (Rechtsklick im Editor): items = [{ label, title, action } | 'sep']. Es hängt im
   *  obersten offenen Dialog, damit es über ihm liegt; ein Klick oder Esc schliesst es. */
  function contextMenu(items, x, y) {
    const dialogs = document.querySelectorAll('dialog[open]');
    const parent = dialogs.length ? dialogs[dialogs.length - 1] : overlayHost();
    const close = () => { panel.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
    const outside = ev => { if (!panel.contains(ev.target)) close(); };
    const key = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } };
    const panel = el('div', { class: 'menu-panel context-menu', role: 'menu' },
      items.map(item => (item === 'sep' ? el('div', { class: 'sep', role: 'separator' })
        : el('button', { type: 'button', role: 'menuitem', title: item.title || null, text: item.label, on: { click: () => { close(); item.action(); } } }))));
    parent.append(panel);
    const r = panel.getBoundingClientRect();
    panel.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
    panel.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    const first = panel.querySelector('button');
    if (first) first.focus();
  }

  /** Wohin Dialoge und Menüs kommen: sonst ans Ende der Seite; eingebettet in den Bereich des Gastgebers (setOverlayHost), damit
   *  die Stile von FollowUp, die nur dort gelten, auch für sie gelten. */
  let overlay = null;
  const overlayHost = () => (overlay && overlay.isConnected ? overlay : document.body);
  function setOverlayHost(node) { overlay = node || null; }

  global.FollowUpUI = { el, field, option, dialog, confirm, toggleMenu, closeMenus, popupMenu, contextMenu, errorText, setOverlayHost, toast };
})(window);
