/* FollowUp – kleine Testhilfe: Abschnitte, Prüfungen, Ergebnis. FOLLOWUP_TEST_ONLY=<Teil des Namens> lässt nur passende
   Abschnitte laufen. */
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const sections = [];

function section(name, fn) { sections.push({ name, fn }); }

async function run(title) {
  const only = process.env.FOLLOWUP_TEST_ONLY;
  let failed = 0;
  for (const s of sections) {
    if (only && !s.name.toLowerCase().includes(only.toLowerCase())) continue;
    const start = Date.now();
    try {
      await s.fn();
      console.log(`  ok    ${s.name} (${Date.now() - start} ms)`);
    } catch (e) {
      failed++;
      console.log(`  FEHLER ${s.name}\n${String(e && e.stack || e).split('\n').map(l => '        ' + l).join('\n')}`);
    }
  }
  console.log(failed ? `${title}: ${failed} Abschnitt(e) fehlgeschlagen` : `${title}: alles grün`);
  return failed;
}

/** Erwartet einen Fehler mit dieser Kennung (synchron oder als Promise). */
function throwsCode(fn, code) {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert.ok(err, `erwartet: Fehler ${code}`);
  assert.equal(err.code, code);
  return err;
}

module.exports = { ROOT, assert, section, run, throwsCode };
