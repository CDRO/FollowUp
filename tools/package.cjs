#!/usr/bin/env node
/* FollowUp – Paket bauen: führt tools/build.cjs aus und packt den Inhalt von dist/FollowUp in dist/FollowUp-<Version>.zip.
   Die Dateien liegen im ZIP direkt an der Wurzel (index.html, css/, js/ …), ohne Ordner darum: in einen Ordner der eigenen
   Wahl entpacken, index.html öffnen. Ohne fremde Programme und Pakete (das ZIP
   schreibt dieses Skript selbst, mit zlib aus Node), damit derselbe Befehl lokal und im Release-Workflow dasselbe ergibt.

   Aufruf:  node tools/package.cjs [--version v0.2.0]     ohne Angabe: v<Version aus package.json>
   Ausgabe: der Pfad des ZIP in der letzten Zeile. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const FOLDER = 'FollowUp';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else out.push(abs);
  }
  return out;
}

/** ZIP mit Deflate, Namen in UTF-8, eine feste Zeit für alle Einträge (derselbe Stand ergibt dasselbe ZIP). */
function zip(files, time) {
  const dosTime = (time.getHours() << 11) | (time.getMinutes() << 5) | (time.getSeconds() >> 1);
  const dosDate = ((time.getFullYear() - 1980) << 9) | ((time.getMonth() + 1) << 5) | time.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = zlib.deflateRawSync(f.data, { level: 9 });
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);        // Version zum Entpacken
    local.writeUInt16LE(0x0800, 6);    // Namen in UTF-8
    local.writeUInt16LE(8, 8);         // Deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(dosTime, 12);
    entry.writeUInt16LE(dosDate, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(f.data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += local.length + name.length + data.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

function main() {
  const argv = process.argv.slice(2);
  let version = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--version') version = argv[++i];
    else throw new Error(`Unbekannte Option: ${argv[i]}`);
  }
  version = version || 'v' + JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(version)) throw new Error(`Ungültige Version: ${version}`);
  execFileSync(process.execPath, [path.join(__dirname, 'build.cjs'), '--version', version], { stdio: 'inherit' });
  const dist = path.join(ROOT, 'dist', FOLDER);
  const files = walk(dist).map(abs => ({ name: path.relative(dist, abs).split(path.sep).join('/'), data: fs.readFileSync(abs) }));
  const out = path.join(ROOT, 'dist', `${FOLDER}-${version}.zip`);
  fs.writeFileSync(out, zip(files, new Date(2026, 0, 1, 12, 0, 0)));
  console.log(`Gepackt: ${files.length} Dateien, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
  console.log(path.relative(ROOT, out).split(path.sep).join('/'));
}

try { main(); } catch (e) { console.error('Paket fehlgeschlagen:', e.message); process.exit(1); }
