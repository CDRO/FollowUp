/* FollowUp – Ausprägung «lokal»: alles im Browser, das Board als SQLite-Datei auf dem eigenen Gerät. */
(function (global) {
  'use strict';
  global.FollowUpEdition = {
    id: 'local',
    createShell: host => global.FollowUpLocalShell.create(host),
  };
})(window);
