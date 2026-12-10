/* Beispiel eines Gastgebers (packages/embed/demo.html): ein Backend im Speicher, das nur getBoard, createCard, moveCard und
   deleteCard kann, dazu eigene Karten, ein Zähler im Kopf jeder Spalte und eine eigene Ansicht der Karte. So bindet etwa Cockpit
   FollowUp ein (docs/EMBED.md). */
(function () {
  'use strict';

  let nextId = 13;
  const columns = [
    { id: 1, name: 'Eingang', cards: [{ id: 3, title: 'Offerte prüfen', priority: 'high' }, { id: 4, title: 'Anfrage Kunde Meier' }] },
    { id: 2, name: 'In Arbeit', wipLimit: 2, cards: [{ id: 7, title: 'Bericht schreiben', description: 'Entwurf\n\n- [x] Gliederung\n- [ ] Zahlen' }] },
    { id: 5, name: 'Erledigt', isDone: true, cards: [{ id: 12, title: 'Sitzung vorbereiten' }] },
  ];
  const lane = id => columns.find(c => c.id === id);
  const take = id => {
    for (const c of columns) {
      const i = c.cards.findIndex(x => x.id === id);
      if (i >= 0) return c.cards.splice(i, 1)[0];
    }
    throw Object.assign(new Error('Karte nicht gefunden'), { code: 'NOT_FOUND' });
  };
  const copy = value => JSON.parse(JSON.stringify(value));

  const backend = {
    async getBoard() { return { id: 'demo', name: 'Cockpit-Beispiel', cardPrefix: 'CP', columns: copy(columns) }; },
    async createCard(columnId, data) {
      const card = { id: nextId++, title: data.title };
      lane(columnId).cards.push(card);
      return copy(card);
    },
    async moveCard(id, columnId, options) {
      // wie FollowUp: eine Regel des Boards verweigert mit einem Fehler mit code (docs/BACKEND.md); hier eine volle Spalte
      const full = lane(columnId).wipLimit != null && lane(columnId).cards.length >= lane(columnId).wipLimit && !lane(columnId).cards.some(x => x.id === id);
      if (full) throw Object.assign(new Error('voll'), { code: 'WIP_LIMIT', params: { spalte: lane(columnId).name, limite: lane(columnId).wipLimit } });
      const card = take(id);
      const target = lane(columnId).cards;
      const at = options && options.beforeId != null ? target.findIndex(x => x.id === options.beforeId) : -1;
      if (at >= 0) target.splice(at, 0, card); else target.push(card);
      return copy(card);
    },
    async deleteCard(id) { take(id); },
  };

  const host = document.getElementById('host');
  const detail = document.getElementById('detail');
  const custom = document.getElementById('customCards');
  let view = null;

  function mount() {
    if (view) view.destroy();
    view = window.FollowUpEmbed.mount(host, {
      backend,
      theme: document.getElementById('theme').value,
      renderCard: custom.checked ? card => {
        const node = document.createElement('div');
        node.className = 'host-card';
        const key = document.createElement('span');
        key.className = 'host-card-key';
        key.textContent = card.key;
        const title = document.createElement('strong');
        title.textContent = card.title;
        node.append(key, title);
        return node;
      } : null,
      renderColumnHead: column => {
        const badge = document.createElement('span');
        badge.className = 'host-badge';
        badge.dataset.column = column.id;
        badge.textContent = 'Σ ' + column.count;
        return badge;
      },
      onCardOpen: card => {
        document.getElementById('detailTitle').textContent = card.title;
        document.getElementById('detailKey').textContent = card.key;
        detail.hidden = false;
      },
      cardLink: card => location.href.split('#')[0] + '#card=' + card.key,
    });
    window.demoView = view;
  }

  document.getElementById('detailClose').addEventListener('click', () => { detail.hidden = true; });
  custom.addEventListener('change', mount);
  document.getElementById('theme').addEventListener('change', ev => view.setTheme(ev.target.value));
  mount();
  const wanted = /[#&]card=([^&]+)/.exec(location.hash);
  if (wanted) view.ready.then(() => view.openCard(decodeURIComponent(wanted[1])));
})();
