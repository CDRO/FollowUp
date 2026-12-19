/* FollowUp – Erweiterung «Themes»: 53 Farbwelten für das Board, je mit einem Hintergrund hinter den Spalten.
   Ein- und ausschalten unter Ansicht ▾ › Erweiterungen…; die Auswahl steht unter Ansicht ▾ › Darstellung….

   Ein Theme setzt die Farben der Seite (colors) und den Hintergrund des Boards (background). Es hat eine feste Fassung
   (scheme: hell oder dunkel). FollowUp nimmt ein Theme nur an, wenn es lesbar bleibt: Text auf Fläche, Spalten und allen
   Kartenfarben mindestens 4.5:1 (docs/PLUGINS.md). Hintergründe sind Verläufe und eingebettete SVG-Muster – keine Bilder aus dem
   Netz, die Seite bleibt eine Datei auf dem eigenen Gerät.

   Als Beispiel gedacht: ein eigenes Theme ist ein weiterer Eintrag in THEMES oder eine eigene Datei mit ctx.themes.add(…). */
(function () {
  'use strict';

  /** Ein SVG-Muster als Kachel für den Hintergrund. */
  const tile = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`)}")`;
  const dots = (color, opacity, size) => tile(size, size, `<circle cx='${size / 2}' cy='${size / 2}' r='1.2' fill='${color}' fill-opacity='${opacity}'/>`);
  const grid = (color, opacity, size) => tile(size, size, `<path d='M ${size} 0 L 0 0 0 ${size}' fill='none' stroke='${color}' stroke-opacity='${opacity}' stroke-width='1'/>`);
  const stripes = (color, opacity) => tile(28, 28, `<path d='M-7 7 L7 -7 M0 28 L28 0 M21 35 L35 21' stroke='${color}' stroke-opacity='${opacity}' stroke-width='6'/>`);
  const waves = (color, opacity) => tile(120, 40, `<path d='M0 20 Q 30 0 60 20 T 120 20' fill='none' stroke='${color}' stroke-opacity='${opacity}' stroke-width='2'/>`);
  const stars = (color) => tile(220, 220, `<g fill='${color}'><circle cx='20' cy='30' r='1' fill-opacity='.9'/><circle cx='95' cy='14' r='.7' fill-opacity='.7'/><circle cx='170' cy='48' r='1.2' fill-opacity='.8'/><circle cx='60' cy='96' r='.8' fill-opacity='.6'/><circle cx='130' cy='120' r='1' fill-opacity='.9'/><circle cx='200' cy='150' r='.7' fill-opacity='.7'/><circle cx='34' cy='170' r='1.1' fill-opacity='.8'/><circle cx='104' cy='196' r='.8' fill-opacity='.6'/><circle cx='188' cy='206' r='1' fill-opacity='.5'/></g>`);
  const hex = (color, opacity) => tile(56, 98, `<path d='M28 0 L56 16 V49 L28 65 L0 49 V16 Z M28 65 V98 M0 49 L-28 65 M56 49 L84 65' fill='none' stroke='${color}' stroke-opacity='${opacity}' stroke-width='1'/>`);
  const weave = (color, opacity) => tile(24, 24, `<path d='M0 6 H12 M12 18 H24 M6 12 V24 M18 0 V12' stroke='${color}' stroke-opacity='${opacity}' stroke-width='2'/>`);

  // Motive: ein Bild, das nicht kachelt (svg), eines, das sich über die Fläche spannt (stretch), und die Zeichnungen der Themes
  const svg = (w, h, body, extra) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'${extra || ''}>${body}</svg>`)}")`;
  const stretch = (w, h, body) => svg(w, h, body, " preserveAspectRatio='none'");
  const R = n => Math.round(n);

  // ---------- Kosmos ----------
  const planetBody = `<ellipse cx='180' cy='150' rx='168' ry='38' fill='none' stroke='#f3d2ff' stroke-opacity='.55' stroke-width='10' transform='rotate(-18 180 150)'/>
  <circle cx='180' cy='150' r='92' fill='#e58a5a'/><circle cx='160' cy='128' r='62' fill='#ffd6a8' fill-opacity='.55'/><circle cx='150' cy='116' r='34' fill='#ffe9cf' fill-opacity='.5'/>
  <path d='M180 58 A92 92 0 0 1 180 242 A120 92 0 0 0 180 58 Z' fill='#6b2f5e' fill-opacity='.6'/>
  <path d='M94 130 Q180 108 268 126 M90 158 Q180 140 271 152 M100 186 Q180 172 262 180' fill='none' stroke='#7a2f52' stroke-opacity='.4' stroke-width='7'/>
  <path d='M21 203 A168 38 -18 0 0 339 97' fill='none' stroke='#f3d2ff' stroke-opacity='.9' stroke-width='10'/>
  `;
  const planet = svg(360, 300, planetBody + `<circle cx='318' cy='48' r='13' fill='#d9c7f5'/>`);
  const fewStars = svg(300, 300, `<g fill='#ffffff'><circle cx='40' cy='60' r='1.1' fill-opacity='.8'/><circle cx='210' cy='30' r='.8' fill-opacity='.6'/><circle cx='150' cy='190' r='1.3' fill-opacity='.7'/><circle cx='270' cy='240' r='.8' fill-opacity='.5'/><circle cx='96' cy='252' r='1' fill-opacity='.6'/><circle cx='18' cy='170' r='.7' fill-opacity='.5'/></g>`);
  const orbitRings = `<g fill='none' stroke='#c9b8ff' stroke-opacity='.34' transform='rotate(-14 1000 700)'>
  <ellipse cx='1000' cy='700' rx='180' ry='70' stroke-width='1.5'/><ellipse cx='1000' cy='700' rx='340' ry='132' stroke-width='1.5'/><ellipse cx='1000' cy='700' rx='520' ry='202' stroke-width='1.5' stroke-dasharray='3 9'/><ellipse cx='1000' cy='700' rx='720' ry='280' stroke-width='1.5'/><ellipse cx='1000' cy='700' rx='940' ry='366' stroke-width='1.5' stroke-dasharray='14 10'/></g>`;
  const sunBody = `<circle cx='1000' cy='700' r='46' fill='#ffcf7a'/><circle cx='1000' cy='700' r='70' fill='#ffcf7a' fill-opacity='.18'/>`;
  // [Halbachse x, Halbachse y, Radius, Farbe, Deckkraft, x, y]: die Planeten auf ihren Bahnen (ohne Bewegung an dieser Stelle)
  const PLANETS = [[180, 70, 9, '#8ec5ff', 1, 820, 700], [340, 132, 13, '#ff9ec4', 1, 1000, 568], [520, 202, 17, '#b79bff', 1, 560, 600], [720, 280, 11, '#7fe0c8', 1, 330, 780], [940, 366, 8, '#ffffff', '.8', 1000, 334]];
  const planetsStill = PLANETS.map(([, , r, color, op, x, y]) => `<circle cx='${x}' cy='${y}' r='${r}' fill='${color}'${op !== 1 ? ` fill-opacity='${op}'` : ''}/>`).join('');
  const orbits = svg(1100, 760, `${orbitRings}
  <g transform='rotate(-14 1000 700)'>${sunBody}${planetsStill}</g>`);

  // ---------- Polarnacht ----------
  const mountains = svg(720, 230, `<path d='M0 230 V150 L70 96 L120 132 L210 44 L290 126 L350 92 L430 150 L520 60 L600 128 L660 100 L720 150 V230 Z' fill='#4c566a'/>
  <path d='M210 44 L182 72 L204 66 L214 80 L232 68 Z M520 60 L494 86 L514 80 L526 94 L542 82 Z M70 96 L54 108 L72 106 L84 110 Z' fill='#eceff4' fill-opacity='.85'/>
  <path d='M0 230 V190 L90 140 L170 190 L250 150 L340 200 L440 142 L540 198 L630 160 L720 190 V230 Z' fill='#353c4a'/>
  <path d='M0 230 V214 L120 196 L260 216 L400 198 L560 218 L720 204 V230 Z' fill='#2a303b'/>`);
  const flakes = svg(120, 120, `<g fill='none' stroke='#d8dee9' stroke-linecap='round'><g stroke-opacity='.3' stroke-width='1.4'><path d='M30 12 V48 M14.4 21 L45.6 39 M14.4 39 L45.6 21'/><path d='M30 18 l-4 -4 M30 18 l4 -4 M30 42 l-4 4 M30 42 l4 4 M19.6 24 l-5.5 1.5 M19.6 24 l-1.5 -5.5 M40.4 36 l5.5 -1.5 M40.4 36 l1.5 5.5 M19.6 36 l-5.5 -1.5 M19.6 36 l-1.5 5.5 M40.4 24 l5.5 1.5 M40.4 24 l1.5 -5.5'/></g>
  <g stroke-opacity='.2' stroke-width='1.1'><path d='M90 74 V98 M79.6 80 L100.4 92 M79.6 92 L100.4 80'/></g><circle cx='84' cy='22' r='1.4' fill='#d8dee9' fill-opacity='.3' stroke='none'/><circle cx='22' cy='92' r='1.1' fill='#d8dee9' fill-opacity='.25' stroke='none'/></g>`);

  // ---------- Tiefsee ----------
  const bubbles = svg(200, 260, `<g fill='none' stroke='#bff3ff'><circle cx='40' cy='210' r='7' stroke-opacity='.4' stroke-width='1.4'/><circle cx='52' cy='176' r='4' stroke-opacity='.35' stroke-width='1.2'/><circle cx='36' cy='150' r='2.5' stroke-opacity='.3'/><circle cx='150' cy='90' r='9' stroke-opacity='.32' stroke-width='1.4'/><circle cx='162' cy='52' r='5' stroke-opacity='.28' stroke-width='1.2'/><circle cx='146' cy='24' r='3' stroke-opacity='.24'/></g>`);
  const kelp = svg(360, 300, `<g fill='none' stroke-linecap='round'><path d='M40 300 C10 250 70 220 40 170 S70 90 44 40' stroke='#0f6b5c' stroke-width='14' stroke-opacity='.75'/><path d='M96 300 C120 260 70 230 98 190 S76 140 100 110' stroke='#12806b' stroke-width='10' stroke-opacity='.65'/><path d='M190 300 C160 240 220 210 190 150 S222 70 196 20' stroke='#0c5a50' stroke-width='16' stroke-opacity='.75'/><path d='M250 300 C272 262 232 236 254 204 S236 170 252 150' stroke='#15907a' stroke-width='9' stroke-opacity='.6'/><path d='M320 300 C296 256 344 226 318 180 S342 120 322 84' stroke='#0f6b5c' stroke-width='12' stroke-opacity='.7'/></g>`);
  const plankton = svg(240, 240, `<g fill='#7fffe6'><circle cx='30' cy='40' r='1.6' fill-opacity='.8'/><circle cx='120' cy='20' r='1' fill-opacity='.6'/><circle cx='200' cy='96' r='1.8' fill-opacity='.7'/><circle cx='76' cy='150' r='1.2' fill-opacity='.6'/><circle cx='160' cy='206' r='1.5' fill-opacity='.7'/></g><g fill='#ff9ee0'><circle cx='96' cy='84' r='1.2' fill-opacity='.6'/><circle cx='214' cy='180' r='1' fill-opacity='.5'/></g>`);

  // ---------- Terminal / Computer ----------
  const prompts = svg(132, 84, `<g fill='none' stroke='#4ade80' stroke-opacity='.16' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'><path d='M12 14 L22 23 L12 32 M28 32 H44'/><path d='M78 56 L88 65 L78 74 M94 74 H110'/></g>`);
  const scan = svg(6, 6, `<path d='M0 5.5 H6' stroke='#39ff6a' stroke-opacity='.09' stroke-width='1'/>`);

  // ---------- Marmor ----------
  function seamless() {
    const W = 420, H = 360, N = 28, TAU = Math.PI * 2;
    const wave = (y0, a1, k1, p1, a2, k2, p2) => Array.from({ length: N + 1 }, (_, i) => { const x = W * i / N; return `${i ? 'L' : 'M'}${R(x)} ${R(y0 + a1 * Math.sin(TAU * k1 * i / N + p1) + a2 * Math.sin(TAU * k2 * i / N + p2))}`; }).join(' ');
    const flip = d => d.replace(/([ML])(-?\d+) (-?\d+)/g, (m, c, a, b) => `${c}${R(b * W / H)} ${R(a * H / W)}`); // dieselbe Welle senkrecht (periodisch in y)
    const horizontal = `<path d='${wave(70, 26, 1, .4, 9, 3, 1.2)}' stroke-width='2.2' stroke-opacity='.5'/><path d='${wave(96, 22, 1, .7, 7, 4, 2.1)}' stroke-width='.9' stroke-opacity='.4'/><path d='${wave(236, 34, 2, 2.2, 8, 5, .3)}' stroke-width='1.5' stroke-opacity='.42'/><path d='${wave(300, 16, 1, 4.1, 10, 3, 3.3)}' stroke-width='.8' stroke-opacity='.36'/>`;
    const vertical = `<path d='${flip(wave(110, 30, 1, 1.1, 8, 3, .5))}' stroke-width='1.2' stroke-opacity='.34'/><path d='${flip(wave(290, 20, 2, 3.0, 6, 5, 1.9))}' stroke-width='.8' stroke-opacity='.3'/>`;
    return svg(W, H, `<g fill='none' stroke='#5d6672' stroke-linecap='round'><g id='h'>${horizontal}</g><use href='#h' y='-${H}'/><use href='#h' y='${H}'/><g id='v'>${vertical}</g><use href='#v' x='-${W}'/><use href='#v' x='${W}'/></g>`);
  }

  // ---------- Cyberpunk ----------
  const rain = svg(110, 220, `<g stroke-linecap='round' stroke-width='1.6'><path d='M12 0 V70 M12 150 V190' stroke='#00f0ff' stroke-opacity='.4'/><path d='M40 40 V150' stroke='#ff2bd6' stroke-opacity='.4'/><path d='M66 10 V50 M66 120 V220' stroke='#00f0ff' stroke-opacity='.28'/><path d='M92 80 V170' stroke='#ff2bd6' stroke-opacity='.28'/></g>`);
  const skyline = svg(520, 190, `<path d='M0 190 V120 H36 V70 H70 V120 H96 V40 H104 V20 H112 V40 H140 V130 H170 V90 H210 V150 H236 V60 H286 V110 H312 V30 H350 V110 H380 V140 H410 V80 H446 V126 H480 V100 H520 V190 Z' fill='#0a0f1e'/>
  <g fill='#00f0ff' fill-opacity='.75'><rect x='44' y='82' width='4' height='6'/><rect x='56' y='98' width='4' height='6'/><rect x='110' y='60' width='4' height='6'/><rect x='122' y='92' width='4' height='6'/><rect x='246' y='74' width='4' height='6'/><rect x='270' y='96' width='4' height='6'/><rect x='322' y='44' width='4' height='6'/><rect x='420' y='94' width='4' height='6'/></g>
  <g fill='#ff2bd6' fill-opacity='.8'><rect x='100' y='110' width='4' height='6'/><rect x='258' y='120' width='4' height='6'/><rect x='334' y='70' width='4' height='6'/><rect x='184' y='104' width='4' height='6'/><rect x='432' y='110' width='4' height='6'/><rect x='490' y='116' width='4' height='6'/></g>`);

  // ---------- Synthwave ----------
  // die Sonne in Scheiben: oben durchgehend, unten mit Lücken; die Farbe läuft von Gelb über Orange nach Pink
  function sunSvg() {
    const r = 200, c = 210, slices = [];
    const mix = (a, b, t) => '#' + a.map((v, i) => R(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
    const color = t => (t < .55 ? mix([255, 230, 109], [255, 138, 91], t / .55) : mix([255, 138, 91], [255, 61, 154], (t - .55) / .45));
    const gaps = [[214, 228], [250, 268], [288, 310], [326, 352], [364, 392]];
    for (let y = 10; y < 410; y += 9) {
      const y2 = Math.min(y + 9.4, 410);
      if (gaps.some(([a, b]) => y >= a && y < b)) continue;
      const half = yy => Math.sqrt(Math.max(0, r * r - (yy - c) * (yy - c)));
      const a = half(y), b = half(y2);
      slices.push(`<path d='M${R(c - a)} ${y} H${R(c + a)} L${R(c + b)} ${R(y2)} H${R(c - b)} Z' fill='${color((y - 10) / 400)}'/>`);
    }
    return svg(420, 420, slices.join(''));
  }
  const sun = sunSvg();
  const floor = (color, opacity) => stretch(400, 100, `<g stroke='${color}' stroke-opacity='${opacity}' stroke-width='.7' fill='none'>${Array.from({ length: 25 }, (_, i) => `<path d='M200 0 L${-400 + i * 50} 100'/>`).join('')}${[2, 7, 14, 24, 38, 56, 78, 100].map(y => `<path d='M0 ${y} H400'/>`).join('')}</g>`);
  const wire = svg(640, 200, `<g fill='none' stroke='#2de2e6' stroke-opacity='.8' stroke-width='1.5' stroke-linejoin='round'><path d='M0 200 L90 96 L150 150 L250 40 L340 140 L400 104 L500 30 L580 124 L640 200'/><path d='M90 96 L110 200 M150 150 L170 200 M250 40 L230 200 M250 40 L290 200 M340 140 L350 200 M400 104 L420 200 M500 30 L470 200 M500 30 L540 200 M580 124 L590 200 M90 96 L250 40 M150 150 L340 140 M250 40 L400 104 M400 104 L580 124 M340 140 L500 30'/></g>`);

  const snow = svg(260, 260, `<g fill='#cfe9ff'><circle cx='24' cy='40' r='1' fill-opacity='.5'/><circle cx='140' cy='22' r='.7' fill-opacity='.4'/><circle cx='210' cy='98' r='1.2' fill-opacity='.35'/><circle cx='78' cy='128' r='.8' fill-opacity='.45'/><circle cx='176' cy='190' r='1' fill-opacity='.4'/><circle cx='40' cy='222' r='.7' fill-opacity='.35'/><circle cx='120' cy='246' r='.9' fill-opacity='.3'/></g>`);
  const ventsGlow = `<g fill='#ff7a2e'><ellipse cx='150' cy='96' rx='120' ry='70' fill-opacity='.07'/><ellipse cx='150' cy='104' rx='60' ry='34' fill-opacity='.16'/><ellipse cx='470' cy='130' rx='110' ry='60' fill-opacity='.07'/><ellipse cx='470' cy='138' rx='52' ry='28' fill-opacity='.15'/></g>`;
  const ventsSmoke = `<g fill='#27323c' fill-opacity='.75'><ellipse cx='146' cy='60' rx='40' ry='22'/><ellipse cx='170' cy='26' rx='54' ry='24'/><ellipse cx='468' cy='96' rx='36' ry='20'/><ellipse cx='446' cy='62' rx='48' ry='22'/></g>`;
  // die Kante nur oben gezogen: an den Rändern der Kachel kein senkrechter Strich zwischen zwei Bergen
  const ridge = 'M0 236 L60 228 L96 200 L118 130 L128 104 H170 L182 140 L204 204 L250 226 L330 234 L400 214 L428 170 L446 138 H492 L504 176 L536 218 L610 230 L680 236';
  const ventsHills = `<path d='${ridge} V280 H0 Z' fill='#0b1218'/><path d='${ridge}' fill='none' stroke='#27343f' stroke-width='2' stroke-linejoin='round'/>
  <path d='M128 104 H170 M446 138 H492' stroke='#ff9a52' stroke-width='4' stroke-linecap='round'/>
  `;
  const ventsBody = ventsGlow + ventsSmoke + ventsHills;
  const vents = svg(680, 280, ventsBody + `<g stroke-linecap='round'><path d='M262 228 V200 M274 230 V194 M286 230 V204 M580 232 V206 M592 232 V198 M604 232 V210' stroke='#e9edf0' stroke-width='3'/><path d='M262 200 V192 M274 194 V184 M286 204 V196 M580 206 V198 M592 198 V188 M604 210 V202' stroke='#ff4d4d' stroke-width='4'/></g>`);
  // der Mond: Mondmeere und Krater weichgezeichnet (Filter im Bild selbst), dahinter sein Schein
  const moon = svg(760, 760, `<defs><filter id='soft' x='-20%' y='-20%' width='140%' height='140%'><feGaussianBlur stdDeviation='9'/></filter><filter id='glow' x='-30%' y='-30%' width='160%' height='160%'><feGaussianBlur stdDeviation='26'/></filter></defs>
<circle cx='380' cy='380' r='330' fill='#c7d6ff' fill-opacity='.55' filter='url(#glow)'/>
<circle cx='380' cy='380' r='296' fill='#e3e7ee'/>
<g filter='url(#soft)'><g fill='#b9bfca' fill-opacity='.8'><ellipse cx='290' cy='270' rx='92' ry='70' transform='rotate(-24 290 270)'/><ellipse cx='410' cy='230' rx='70' ry='48'/><ellipse cx='480' cy='330' rx='66' ry='86' transform='rotate(18 480 330)'/><ellipse cx='330' cy='410' rx='74' ry='54' transform='rotate(12 330 410)'/><ellipse cx='230' cy='380' rx='40' ry='58'/><ellipse cx='440' cy='490' rx='58' ry='38'/></g>
<g fill='#f1f3f8' fill-opacity='.9'><circle cx='410' cy='550' r='26'/><circle cx='276' cy='510' r='14'/><circle cx='550' cy='440' r='12'/><circle cx='200' cy='300' r='10'/><circle cx='510' cy='220' r='9'/></g></g>
<path d='M380 84 A296 296 0 0 1 380 676 A380 296 0 0 0 380 84 Z' fill='#0e1626' fill-opacity='.16'/>`);

  const THEMES = [
    // ---------- hell ----------
    { id: 'papier', name: 'Papier', names: { en: 'Paper' }, scheme: 'light',
      colors: { bg: '#f3ede2', panel: '#fffdf8', text: '#2b2620', accent: '#8a5a2b', column: '#f8f3ea' },
      background: `${dots('#6b5a44', '.22', 18)}, linear-gradient(180deg, #f6f0e4, #ece4d4)` },
    { id: 'sand', name: 'Sand', names: { en: 'Sand' }, scheme: 'light',
      colors: { bg: '#efe2c9', panel: '#fffaf0', text: '#33291a', accent: '#b45f06', column: '#f7efdd' },
      background: `${waves('#a8843f', '.28')}, linear-gradient(160deg, #f6ead2 0%, #e9d4ab 60%, #dcc08c 100%)` },
    { id: 'nebel', name: 'Nebel', names: { en: 'Mist' }, scheme: 'light',
      colors: { bg: '#e6eaee', panel: '#ffffff', text: '#1f2933', accent: '#4a6fa5', column: '#f1f4f7' },
      background: 'radial-gradient(900px 500px at 15% 10%, rgba(255,255,255,.9), transparent 70%), radial-gradient(800px 600px at 85% 90%, rgba(255,255,255,.7), transparent 70%), linear-gradient(180deg, #dfe5ea, #cfd8e0)' },
    { id: 'morgenrot', name: 'Morgenrot', names: { en: 'Sunrise' }, scheme: 'light',
      colors: { bg: '#fbe3d6', panel: '#fffaf7', text: '#33201c', accent: '#c2410c', column: '#fdf1ea' },
      background: 'linear-gradient(180deg, #ffd9c2 0%, #fcc5b0 35%, #f6b1c0 70%, #d9b8e6 100%)' },
    { id: 'minze', name: 'Minze', names: { en: 'Mint' }, scheme: 'light',
      colors: { bg: '#dff3ea', panel: '#fbfffd', text: '#16302a', accent: '#0f766e', column: '#eefaf5' },
      background: `${stripes('#0f766e', '.07')}, linear-gradient(135deg, #e6f7ef, #cdebdd)` },
    { id: 'lavendel', name: 'Lavendel', names: { en: 'Lavender' }, scheme: 'light',
      colors: { bg: '#ebe6f7', panel: '#fdfcff', text: '#261f3d', accent: '#6d3fd0', column: '#f4f0fb' },
      background: 'radial-gradient(700px 500px at 80% 0%, rgba(255,255,255,.75), transparent 70%), linear-gradient(200deg, #e9e2fa 0%, #d8cdf3 55%, #c9c4ee 100%)' },
    { id: 'himmel', name: 'Himmel', names: { en: 'Sky' }, scheme: 'light',
      colors: { bg: '#dbeefc', panel: '#ffffff', text: '#11293d', accent: '#0369a1', column: '#edf6fd' },
      background: 'radial-gradient(420px 150px at 22% 24%, rgba(255,255,255,.95), transparent 72%), radial-gradient(520px 170px at 74% 14%, rgba(255,255,255,.85), transparent 72%), radial-gradient(460px 160px at 55% 62%, rgba(255,255,255,.7), transparent 72%), linear-gradient(180deg, #a9d6f7 0%, #cfe8fb 60%, #eaf5fd 100%)' },
    { id: 'zitrone', name: 'Zitrone', names: { en: 'Lemon' }, scheme: 'light',
      colors: { bg: '#fbf3c4', panel: '#fffef6', text: '#2e2a12', accent: '#8a6a00', 'accent-contrast': '#ffffff', column: '#fdf9e0' },
      background: `${dots('#a88f00', '.3', 22)}, linear-gradient(150deg, #fff6b8, #f6e58a)` },
    { id: 'rosenquarz', name: 'Rosenquarz', names: { en: 'Rose quartz' }, scheme: 'light',
      colors: { bg: '#f8e3ea', panel: '#fffbfc', text: '#3a1f2a', accent: '#be185d', column: '#fcf0f4' },
      background: 'radial-gradient(600px 400px at 20% 80%, rgba(255,255,255,.7), transparent 70%), linear-gradient(140deg, #fbe4ec 0%, #f3cbd9 60%, #e9bfd6 100%)' },
    { id: 'raster', name: 'Raster', names: { en: 'Grid' }, scheme: 'light',
      colors: { bg: '#eef1f4', panel: '#ffffff', text: '#1b2430', accent: '#1d4ed8', column: '#f6f8fa' },
      background: `${grid('#5b6b7c', '.22', 24)}, ${grid('#5b6b7c', '.14', 120)}, linear-gradient(#f1f4f7, #e7ebef)` },
    { id: 'kork', name: 'Kork', names: { en: 'Cork' }, scheme: 'light',
      colors: { bg: '#e2c9a6', panel: '#fffaf2', text: '#33230f', accent: '#9a3412', column: '#f3e6d2' },
      background: `${dots('#6f4a1f', '.35', 9)}, ${dots('#3f2a10', '.2', 23)}, linear-gradient(120deg, #e6cfae, #d6b78c)` },
    { id: 'wiese', name: 'Wiese', names: { en: 'Meadow' }, scheme: 'light',
      colors: { bg: '#dcefc9', panel: '#fdfffa', text: '#1e2d14', accent: '#3f7d1c', column: '#eff7e4' },
      background: 'linear-gradient(180deg, #cdeafc 0%, #e3f3d6 38%, #c6e3a1 70%, #a9d279 100%)' },

    // ---------- dunkel ----------
    { id: 'mitternacht', name: 'Mitternacht', names: { en: 'Midnight' }, scheme: 'dark',
      colors: { bg: '#0a1024', panel: '#141b33', text: '#e6eaf7', accent: '#7aa2ff', column: '#101730' },
      background: `${stars('#ffffff')}, radial-gradient(900px 500px at 80% -10%, #1d2a5c, transparent 70%), linear-gradient(180deg, #060a1c, #0d1430)` },
    { id: 'wald', name: 'Wald', names: { en: 'Forest' }, scheme: 'dark',
      colors: { bg: '#0d1f16', panel: '#15291e', text: '#e2efe6', accent: '#5fd18b', column: '#11241a' },
      background: 'radial-gradient(700px 500px at 20% 0%, rgba(120,200,140,.16), transparent 70%), linear-gradient(170deg, #0b1d14 0%, #12301f 60%, #0a1a12 100%)' },
    { id: 'aubergine', name: 'Aubergine', names: { en: 'Aubergine' }, scheme: 'dark',
      colors: { bg: '#1d1226', panel: '#291a35', text: '#efe6f6', accent: '#d08cf5', column: '#23162e' },
      background: 'radial-gradient(800px 500px at 90% 100%, rgba(208,140,245,.18), transparent 70%), linear-gradient(200deg, #24142f, #150c1d)' },
    { id: 'ozean', name: 'Ozean', names: { en: 'Ocean' }, scheme: 'dark',
      colors: { bg: '#07212b', panel: '#0f2f3b', text: '#def1f5', accent: '#4fd1e6', column: '#0b2833' },
      background: `${waves('#7fe3f2', '.14')}, linear-gradient(180deg, #0a3140 0%, #062029 55%, #04161d 100%)` },
    { id: 'vulkan', name: 'Vulkan', names: { en: 'Volcano' }, scheme: 'dark',
      colors: { bg: '#1a1210', panel: '#261a17', text: '#f4e9e4', accent: '#ff8a4c', column: '#201613' },
      background: 'radial-gradient(900px 420px at 50% 115%, rgba(255,110,40,.42), transparent 70%), radial-gradient(500px 300px at 12% 100%, rgba(255,60,30,.25), transparent 70%), linear-gradient(180deg, #120c0b, #1f1411)' },
    { id: 'kosmos', name: 'Kosmos', names: { en: 'Cosmos' }, scheme: 'dark',
      colors: { bg: '#150a2b', panel: '#241445', text: '#f1e9ff', accent: '#ffb37a', 'accent-contrast': '#2a1200', column: '#1c0f38' },
      background: `${planet} no-repeat right 5% top 10% / 360px 300px, ${fewStars}, radial-gradient(700px 460px at 86% 14%, rgba(255,140,90,.26), transparent 70%), radial-gradient(800px 520px at 10% 90%, rgba(140,90,255,.3), transparent 70%), linear-gradient(160deg, #1d0d3b 0%, #0d0620 100%)` },
    { id: 'sonnensystem', name: 'Sonnensystem', names: { en: 'Solar system' }, scheme: 'dark',
      colors: { bg: '#12102e', panel: '#1f1c47', text: '#edeaff', accent: '#b79bff', 'accent-contrast': '#150a35', column: '#181539' },
      background: `${orbits} no-repeat right bottom / 1100px 760px, linear-gradient(200deg, #1a1740 0%, #0d0b24 100%)` },
    { id: 'graphit', name: 'Graphit', names: { en: 'Graphite' }, scheme: 'dark',
      colors: { bg: '#16181b', panel: '#212428', text: '#eceef0', accent: '#9fb3c8', 'accent-contrast': '#101418', column: '#1b1e22' },
      background: `${weave('#ffffff', '.06')}, linear-gradient(180deg, #1a1c20, #121416)` },
    { id: 'terminal', name: 'Terminal', names: { en: 'Terminal' }, scheme: 'dark',
      colors: { bg: '#0e1113', panel: '#20262b', text: '#e8eef0', muted: '#9eabb1', accent: '#4ade80', 'accent-contrast': '#052e16', column: '#171b1f', border: '#39424a' },
      background: `${prompts}, radial-gradient(700px 420px at 100% 0%, rgba(74,222,128,.12), transparent 70%), linear-gradient(180deg, #111518, #0a0c0e)` },
    { id: 'blaupause', name: 'Blaupause', names: { en: 'Blueprint' }, scheme: 'dark',
      colors: { bg: '#0d2a52', panel: '#143564', text: '#e6f0ff', accent: '#8cc4ff', 'accent-contrast': '#06203f', column: '#103060' },
      background: `${grid('#ffffff', '.14', 20)}, ${grid('#ffffff', '.2', 100)}, linear-gradient(#0e2d58, #0a2446)` },
    { id: 'nordlicht', name: 'Nordlicht', names: { en: 'Aurora' }, scheme: 'dark',
      colors: { bg: '#081a22', panel: '#10262f', text: '#e2f4f1', accent: '#5eead4', 'accent-contrast': '#04201c', column: '#0c2028' },
      background: 'radial-gradient(900px 260px at 30% 18%, rgba(94,234,212,.34), transparent 70%), radial-gradient(800px 240px at 70% 34%, rgba(167,139,250,.28), transparent 70%), radial-gradient(700px 220px at 45% 6%, rgba(96,165,250,.22), transparent 70%), linear-gradient(180deg, #05121a, #0a1f28)' },
    { id: 'kaffee', name: 'Kaffee', names: { en: 'Coffee' }, scheme: 'dark',
      colors: { bg: '#1f1611', panel: '#2b1f18', text: '#f3e9df', accent: '#e0a66a', 'accent-contrast': '#2a1708', column: '#251a14' },
      background: `${dots('#f3e9df', '.07', 14)}, linear-gradient(150deg, #261a13, #17100c)` },
    { id: 'wabe', name: 'Wabe', names: { en: 'Honeycomb' }, scheme: 'dark',
      colors: { bg: '#1c1708', panel: '#28210d', text: '#f7efd2', accent: '#f5c542', 'accent-contrast': '#2a2003', column: '#221c0a' },
      background: `${hex('#f5c542', '.16')}, linear-gradient(180deg, #1f1a09, #151104)` },

    // ---------- v0.7.0: 24 weitere, hell ----------
    { id: 'solar', name: 'Solar', names: { en: 'Solar' }, scheme: 'light',
      colors: { bg: '#fdf6e3', panel: '#fffdf4', text: '#073642', accent: '#1c6ea8', column: '#f7efd6' },
      background: 'radial-gradient(700px 420px at 85% 0%, rgba(203,75,22,.16), transparent 70%), radial-gradient(600px 400px at 0% 100%, rgba(42,161,152,.18), transparent 70%), linear-gradient(180deg, #fdf6e3, #eee8d5)' },
    { id: 'pfirsich', name: 'Pfirsich', names: { en: 'Peach' }, scheme: 'light',
      colors: { bg: '#ffe4cf', panel: '#fffaf5', text: '#3a2216', accent: '#c2500e', column: '#fff0e3' },
      background: 'radial-gradient(520px 320px at 20% 15%, rgba(255,255,255,.8), transparent 70%), linear-gradient(140deg, #ffd9bd 0%, #ffc7a8 45%, #ffb4a1 100%)' },
    { id: 'lagune', name: 'Lagune', names: { en: 'Lagoon' }, scheme: 'light',
      colors: { bg: '#d3f3ee', panel: '#fbfffe', text: '#0f2e2c', accent: '#0b7a75', column: '#e6f8f5' },
      background: `${waves('#0b7a75', '.2')}, linear-gradient(180deg, #e2f9f4 0%, #b6ebe2 55%, #8fdcd2 100%)` },
    { id: 'zeitung', name: 'Zeitung', names: { en: 'Newspaper' }, scheme: 'light',
      colors: { bg: '#e9e7e1', panel: '#fbfaf7', text: '#161616', accent: '#1f1f1f', column: '#f1efea' },
      background: `${dots('#161616', '.3', 7)}, linear-gradient(180deg, #efede7, #dddad2)` },
    { id: 'notizblock', name: 'Notizblock', names: { en: 'Legal pad' }, scheme: 'light',
      colors: { bg: '#fff6b8', panel: '#fffef2', text: '#2c2a12', accent: '#b3261e', column: '#fff9cf' },
      background: `${tile(40, 28, "<path d='M0 27.5 H40' stroke='#5b8fd1' stroke-opacity='.45' stroke-width='1'/>")}, linear-gradient(90deg, transparent 0 63px, rgba(200,60,60,.45) 63px 65px, transparent 65px), linear-gradient(#fff7bd, #fff1a0)` },
    { id: 'kirschbluete', name: 'Kirschblüte', names: { en: 'Cherry blossom' }, scheme: 'light',
      colors: { bg: '#fde3ee', panel: '#fffbfd', text: '#3a1c2a', accent: '#b8245f', column: '#fef0f6' },
      background: `${tile(120, 120, "<g fill='#e56b9c' fill-opacity='.4'><circle cx='20' cy='24' r='5'/><circle cx='28' cy='18' r='5'/><circle cx='30' cy='28' r='5'/><circle cx='84' cy='80' r='4'/><circle cx='91' cy='75' r='4'/><circle cx='92' cy='84' r='4'/></g><g fill='#fff' fill-opacity='.7'><circle cx='26' cy='23' r='2'/><circle cx='89' cy='80' r='1.6'/></g>")}, linear-gradient(160deg, #fff0f6 0%, #fbd3e3 60%, #f6bcd3 100%)` },
    { id: 'gletscher', name: 'Gletscher', names: { en: 'Glacier' }, scheme: 'light',
      colors: { bg: '#e2f0f9', panel: '#fcfeff', text: '#12283a', accent: '#17689e', column: '#eef6fb' },
      background: 'linear-gradient(115deg, rgba(255,255,255,.75) 0 18%, transparent 18% 42%, rgba(255,255,255,.55) 42% 55%, transparent 55%), linear-gradient(180deg, #f2f9fd 0%, #cfe6f4 55%, #a9d2ea 100%)' },
    { id: 'herbst', name: 'Herbst', names: { en: 'Autumn' }, scheme: 'light',
      colors: { bg: '#f6dfc0', panel: '#fffaf2', text: '#3b2412', accent: '#a8410b', column: '#faebd5' },
      background: `${tile(140, 140, "<g fill-opacity='.45'><path d='M20 30 q10 -14 20 0 q-10 14 -20 0z' fill='#c2410c'/><path d='M90 20 q8 -10 16 0 q-8 10 -16 0z' fill='#b45309'/><path d='M60 90 q12 -16 24 0 q-12 16 -24 0z' fill='#9a3412'/><path d='M112 104 q7 -10 14 0 q-7 10 -14 0z' fill='#ca8a04'/></g>")}, linear-gradient(170deg, #fbe7c8 0%, #f1c995 60%, #e6ad6e 100%)` },
    { id: 'bonbon', name: 'Bonbon', names: { en: 'Candy' }, scheme: 'light',
      colors: { bg: '#fdeaf4', panel: '#ffffff', text: '#33203a', accent: '#a21caf', column: '#fef3f9' },
      background: 'repeating-linear-gradient(135deg, #ffe0ee 0 26px, #e3f4ff 26px 52px, #fff6cf 52px 78px, #e2f9e7 78px 104px)' },
    { id: 'marmor', name: 'Marmor', names: { en: 'Marble' }, scheme: 'light',
      colors: { bg: '#eeeeec', panel: '#ffffff', text: '#22252a', accent: '#55606e', column: '#f5f5f3' },
      background: `${seamless()}, linear-gradient(135deg, #f7f7f5, #e4e5e3)` },
    { id: 'terrakotta', name: 'Terrakotta', names: { en: 'Terracotta' }, scheme: 'light',
      colors: { bg: '#f1d2bf', panel: '#fff8f3', text: '#3a1e12', accent: '#9c3d1b', column: '#f7e2d4' },
      background: `${tile(64, 64, "<path d='M0 0 H64 V64 H0 Z M32 0 V64 M0 32 H64' fill='none' stroke='#9c3d1b' stroke-opacity='.28' stroke-width='2'/>")}, linear-gradient(180deg, #f3d6c3, #e5b79c)` },
    { id: 'retro-desktop', name: 'Retro-Desktop', names: { en: 'Retro desktop' }, scheme: 'light',
      colors: { bg: '#3fa9a3', panel: '#ffffff', text: '#101010', accent: '#000a80', column: '#d4d0c8', border: '#808080' },
      background: `${dots('#000000', '.12', 4)}, linear-gradient(#45ada7, #3a9f99)`,
      crash: { min: 150, max: 86400 } },   // wie zufällig ein blauer Bildschirm wie 1992, weg nur mit Neuladen (packages/ui/crash.js)

    // ---------- v0.7.0: 24 weitere, dunkel ----------
    { id: 'computer', name: 'Computer', names: { en: 'Computer' }, scheme: 'dark',
      colors: { bg: '#020a04', panel: '#0d2a15', text: '#d2ffdd', muted: '#86d69b', accent: '#39ff6a', 'accent-contrast': '#00210a', 'accent-ink': '#5cff86', column: '#07190c', border: '#237f3c', hover: '#123a1d', active: '#174a25', warn: '#e6ff5c', danger: '#ffb347' },
      background: `${scan}, radial-gradient(1100px 700px at 50% 45%, rgba(57,255,106,.14), transparent 70%), linear-gradient(#031006, #010502)` },
    // v0.18.0: hinter dem Board gehen Terminal-Fenster auf, Code scrollt durch, dann schliessen sie wieder
    { id: 'hacker', name: 'Hacker', names: { en: 'Hacker' }, scheme: 'dark',
      colors: { bg: '#000000', panel: '#06120a', text: '#c6ffd6', muted: '#7fcf98', accent: '#20ff70', 'accent-contrast': '#001a08', 'accent-ink': '#4dff8f', column: '#030b06', border: '#1b5e33', hover: '#0b2414', active: '#0f2f1a', warn: '#e8ff4d', danger: '#ff6b6b' },
      background: `${tile(40, 40, "<path d='M40 0 H0 V40' fill='none' stroke='#20ff70' stroke-opacity='.07'/>")}, radial-gradient(1000px 640px at 50% 40%, rgba(32,255,112,.07), transparent 70%), linear-gradient(#010402, #000000)` },
    { id: 'cyberpunk', name: 'Cyberpunk', names: { en: 'Cyberpunk' }, scheme: 'dark',
      colors: { bg: '#060912', panel: '#141b2e', text: '#eef4ff', accent: '#00f0ff', 'accent-contrast': '#00222a', 'accent-ink': '#ff6be6', column: '#0c1222', border: '#2a3655' },
      background: `${skyline} repeat-x left bottom / 520px 190px, ${rain}, radial-gradient(1000px 300px at 50% 100%, rgba(255,43,214,.3), transparent 70%), linear-gradient(180deg, #05070f 0%, #0b1226 100%)` },
    { id: 'synthwave', name: 'Synthwave', names: { en: 'Synthwave' }, scheme: 'dark',
      colors: { bg: '#2a1150', panel: '#3a1a68', text: '#fff0fb', accent: '#ff7ac8', 'accent-contrast': '#2d0320', column: '#30145b' },
      background: `${floor('#ff6ac1', '.75')} no-repeat left bottom / 100% 34%, linear-gradient(180deg, transparent 0 66%, #1a0b36 66%), ${sun} no-repeat right 6% bottom 33% / 420px 420px, linear-gradient(180deg, #24104f 0%, #6b2a7d 38%, #e0566f 58%, #ffa35c 66%, #1a0b36 66%)` },
    { id: 'outrun', name: 'Outrun', names: { en: 'Outrun' }, scheme: 'dark',
      colors: { bg: '#170c33', panel: '#27174f', text: '#f6eeff', accent: '#ff9e3d', 'accent-contrast': '#2b1300', 'accent-ink': '#ff8bd8', column: '#1e103f' },
      background: `${floor('#ff4fd8', '.8')} no-repeat left bottom / 100% 30%, ${wire} repeat-x left 70% / 640px 200px, linear-gradient(180deg, #100724 0%, #2b1259 55%, #4a1a6e 70%, #12082a 70.2%)` },
    { id: 'bernstein-monitor', name: 'Bernstein-Monitor', names: { en: 'Amber monitor' }, scheme: 'dark',
      colors: { bg: '#0d0700', panel: '#1a1002', text: '#ffc66d', muted: '#c8923f', accent: '#ffb000', 'accent-contrast': '#1f1400', column: '#130b01', border: '#5a3c0a', hover: '#2a1a03', active: '#3a2504' },
      background: `${tile(4, 4, "<path d='M0 3.5 H4' stroke='#ffb000' stroke-opacity='.15' stroke-width='1'/>")}, radial-gradient(900px 600px at 50% 40%, rgba(255,176,0,.16), transparent 70%), linear-gradient(#0f0800, #070400)` },
    { id: 'vampir', name: 'Vampir', names: { en: 'Vampire' }, scheme: 'dark',
      colors: { bg: '#1e1f29', panel: '#282a36', text: '#f8f8f2', accent: '#bd93f9', 'accent-contrast': '#1b1030', column: '#232530' },
      background: 'radial-gradient(700px 420px at 90% 0%, rgba(255,121,198,.2), transparent 70%), radial-gradient(700px 460px at 0% 100%, rgba(139,233,253,.14), transparent 70%), linear-gradient(180deg, #21222c, #191a21)' },
    { id: 'unterwasser', name: 'Unterwasser', names: { en: 'Underwater' }, scheme: 'dark',
      colors: { bg: '#04262e', panel: '#0c3a44', text: '#e2f6f8', accent: '#5ee0d0', 'accent-contrast': '#01221d', column: '#083039' },
      background: `linear-gradient(180deg, transparent 0%, rgba(2,20,24,.55) 60%, #021418 100%), ${bubbles}, linear-gradient(104deg, transparent 0 12%, rgba(160,235,255,.16) 12% 19%, transparent 19% 31%, rgba(160,235,255,.1) 31% 35%, transparent 35% 52%, rgba(160,235,255,.14) 52% 61%, transparent 61% 78%, rgba(160,235,255,.08) 78% 83%, transparent 83%), linear-gradient(180deg, #0e5b6b 0%, #063540 100%)` },
    { id: 'meeresgrund', name: 'Meeresgrund', names: { en: 'Seabed' }, scheme: 'dark',
      colors: { bg: '#021a1a', panel: '#0a2e2c', text: '#def5f0', accent: '#7fffe6', 'accent-contrast': '#01241d', column: '#062423' },
      background: `${kelp} repeat-x left bottom / 360px 300px, ${plankton}, radial-gradient(500px 300px at 78% 30%, rgba(127,255,230,.14), transparent 70%), radial-gradient(420px 260px at 20% 60%, rgba(255,158,224,.1), transparent 70%), linear-gradient(180deg, #05302f 0%, #010e0e 100%)` },
    { id: 'tiefsee', name: 'Tiefsee', names: { en: 'Deep sea' }, scheme: 'dark',
      colors: { bg: '#01070f', panel: '#0c1b2b', text: '#e3f1fb', accent: '#ff9a52', 'accent-contrast': '#2a1000', 'accent-ink': '#7fe9ff', column: '#06111d', border: '#1d3246' },
      background: `${vents} repeat-x left bottom / 680px 280px, ${snow}, linear-gradient(180deg, #02090f 0%, #010509 70%, #0a0705 100%)` },
    { id: 'kupfer', name: 'Kupfer', names: { en: 'Copper' }, scheme: 'dark',
      colors: { bg: '#141a1a', panel: '#1e2727', text: '#f2e9e1', accent: '#e08a55', 'accent-contrast': '#2a1205', column: '#192020' },
      background: `${weave('#e08a55', '.14')}, radial-gradient(800px 500px at 100% 0%, rgba(224,138,85,.22), transparent 70%), linear-gradient(160deg, #1a2222, #0f1414)` },
    { id: 'polarnacht', name: 'Polarnacht', names: { en: 'Polar night' }, scheme: 'dark',
      colors: { bg: '#2b313d', panel: '#3b4252', text: '#eceff4', accent: '#88c0d0', 'accent-contrast': '#10222a', column: '#323947' },
      background: `${mountains} repeat-x left bottom / 720px 230px, radial-gradient(1200px 300px at 50% 100%, rgba(136,192,208,.3), transparent 70%), linear-gradient(180deg, #232832 0%, #3a4354 100%)` },
    { id: 'neon', name: 'Neon', names: { en: 'Neon' }, scheme: 'dark',
      colors: { bg: '#050505', panel: '#121212', text: '#f5f5f5', accent: '#39ff14', 'accent-contrast': '#031a00', column: '#0b0b0b', border: '#333333' },
      background: 'linear-gradient(115deg, transparent 0 30%, rgba(57,255,20,.28) 30% 31%, transparent 31% 52%, rgba(255,0,200,.3) 52% 53%, transparent 53% 74%, rgba(0,220,255,.3) 74% 75%, transparent 75%), radial-gradient(700px 400px at 0% 0%, rgba(255,0,200,.16), transparent 70%), radial-gradient(700px 400px at 100% 100%, rgba(0,220,255,.16), transparent 70%), linear-gradient(#070707, #020202)' },
    { id: 'galaxie', name: 'Galaxie', names: { en: 'Galaxy' }, scheme: 'dark',
      colors: { bg: '#0b0620', panel: '#17103a', text: '#f1eaff', accent: '#ff8bd1', 'accent-contrast': '#2a0620', column: '#110a2d' },
      background: `${stars('#ffffff')}, radial-gradient(520px 320px at 30% 30%, rgba(255,139,209,.3), transparent 70%), radial-gradient(620px 380px at 72% 62%, rgba(96,165,250,.3), transparent 70%), radial-gradient(420px 260px at 55% 20%, rgba(167,139,250,.28), transparent 70%), linear-gradient(180deg, #080418, #120a30)` },
    { id: 'schiefer', name: 'Schiefer', names: { en: 'Slate' }, scheme: 'dark',
      colors: { bg: '#1f262d', panel: '#2a323b', text: '#eef2f5', accent: '#f0b429', 'accent-contrast': '#231800', column: '#242c34' },
      background: `${stripes('#ffffff', '.035')}, linear-gradient(180deg, #252d35, #1a2026)` },
    { id: 'mondschein', name: 'Mondschein', names: { en: 'Moonlight' }, scheme: 'dark',
      colors: { bg: '#0e1626', panel: '#18233a', text: '#e9eefb', accent: '#c7d6ff', 'accent-contrast': '#0e1a3a', column: '#131c30' },
      background: `${moon} no-repeat right -636px top 68% / auto 290%, radial-gradient(ellipse 120% 150% at 82% 8%, rgba(199,214,255,.3), rgba(199,214,255,.1) 55%, transparent 80%), ${stars('#ffffff')}, linear-gradient(180deg, #0a1120 0%, #162238 100%)` },
  ];

  // ---------- Bewegung (FollowUpMotion, packages/ui/motion.js) ----------
  // Je Theme: die Art (kind), die festgelegten Werte (params) und build(params) → { background: der ruhende Teil, layers }.
  // Ohne Bewegung (ausgeschaltet, Drucken) gilt background des Themes, wie es oben steht.

  /** Teilt einen Hintergrund an einem Bild: was davor liegt, die Lage des Bildes (z. B. « no-repeat right / 360px 300px») und
   *  was danach kommt. Die Bilder sind kodiert, ihre Kommas auch: das nächste «, » nach dem Bild beendet seine Lage. */
  function split(background, image) {
    const at = background.indexOf(image);
    const end = background.indexOf(', ', at + image.length);
    return { before: background.slice(0, at).replace(/, $/, ''), place: background.slice(at + image.length, end < 0 ? undefined : end), after: end < 0 ? '' : background.slice(end + 2) };
  }
  const join = (...parts) => parts.filter(Boolean).join(', ');
  const DIRECTIONS = { 0: [1, 0], 45: [1, 1], 90: [0, 1], 135: [-1, 1], 180: [-1, 0], 225: [-1, -1], 270: [0, -1], 315: [1, -1] };
  /** Eine Kachel zieht in eine Richtung (Grad im Uhrzeigersinn ab «nach rechts»; 45 = nach rechts unten), speed in px/s. Sie
   *  verschiebt sich um eine Kachel und beginnt von vorn: das sieht man nicht. */
  function pan(image, tw, th, angle, speed, place) {
    const [x, y] = DIRECTIONS[angle] || DIRECTIONS[45];
    const dx = x * tw, dy = y * th;
    return { background: image + (place || ''), extend: Math.max(tw, th), animation: { keyframes: [{ transform: 'translate(0px, 0px)' }, { transform: `translate(${dx}px, ${dy}px)` }], duration: Math.hypot(dx, dy) / Math.max(.5, Number(speed) || 1) } };
  }
  const f2 = n => Math.round(n * 100) / 100;
  const spline = n => Array.from({ length: n }, () => '.45 0 .55 1').join(';');

  /** Der Ursprung einer radialen Welle: eine Ecke, die Mitte oder frei (ox, oy in Prozent der Fläche). */
  const ORIGINS = { center: [.5, .5], top: [.5, 0], topleft: [0, 0], topright: [1, 0], bottomleft: [0, 1], bottomright: [1, 1] };
  function origin(p, w, h) {
    const clamp = n => Math.min(100, Math.max(0, Number.isFinite(Number(n)) ? Number(n) : 50)) / 100;
    const [fx, fy] = p.origin === 'custom' ? [clamp(p.ox), clamp(p.oy)] : ORIGINS[p.origin] || ORIGINS.center;
    return [fx * w, fy * h];
  }
  /** Die Welle über eine Fläche: ergibt (x, y) → 0…1 (0: Ruhe, 1: mitten in der Welle). p: { shape: 'linear' | 'radial',
   *  speed (px/s), width (px), pause (s zwischen zwei Wellen), angle (linear: Richtung in Grad), origin (radial: Ursprung, s. origin) }. */
  /** Die Richtung der Welle k bei direction 'random': in Schritten von 15°, wie zufällig, aber fest. */
  const randomAngle = k => { const x = Math.sin((k + 1) * 12.9898) * 43758.5453; return Math.floor((x - Math.floor(x)) * 24) * 15; };
  function wave(p, w, h, t) {
    const width = Math.max(20, Number(p.width) || 160);
    const speed = Math.max(5, Number(p.speed) || 120);
    const pause = Math.max(0, Number(p.pause) || 0);
    let at, from, to;
    if (p.shape !== 'radial' && p.direction === 'random') {
      // jede Welle in eine eigene Richtung; jede Runde gleich lang (die Diagonale), damit sich die Welle k berechnen lässt
      const cycle = (Math.hypot(w, h) + width) / speed + pause, k = Math.floor(t / cycle);
      return wave(Object.assign({}, p, { direction: 'fix', angle: randomAngle(k), pause: 1e9 }), w, h, t - k * cycle);   // läuft einmal durch
    }
    if (p.shape === 'radial') {
      const [ox, oy] = origin(p, w, h);
      at = (x, y) => Math.hypot(x - ox, y - oy);
      from = 0; to = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => at(x, y)));
    } else {
      const r = (Number(p.angle) || 0) * Math.PI / 180;
      const c = Math.cos(r), s = Math.sin(r);
      at = (x, y) => x * c + y * s;
      const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => at(x, y));
      from = Math.min(...corners); to = Math.max(...corners);
    }
    const travel = to - from + width;
    const cycle = travel / speed + pause;
    const front = from - width / 2 + (t % cycle) * speed;
    const level = (x, y) => { const d = at(x, y) - front; return Math.abs(d) < width / 2 ? (1 + Math.cos(2 * Math.PI * d / width)) / 2 : 0; };
    level.progress = (x, y) => { const d = front - at(x, y); return Math.abs(d) < width / 2 ? d / width + .5 : -1; };
    return level;
  }
  /** Zeichnet Linien in Stufen der Welle: jede Stufe ein Pfad (überlappende Kanten im selben Pfad werden nicht doppelt hell). */
  function strokeLevels(ctx, color, alpha, lift, levels) {
    levels.forEach((path, i) => {
      if (!path.length) return;
      ctx.beginPath();
      for (const seg of path) { ctx.moveTo(seg[0], seg[1]); for (let k = 2; k < seg.length; k += 2) ctx.lineTo(seg[k], seg[k + 1]); if (seg.closed) ctx.closePath(); }
      ctx.globalAlpha = Math.min(1, alpha + lift * i / (levels.length - 1));
      ctx.strokeStyle = color;
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }

  // Tiefsee: Röhrenwürmer, gebogen, die sich langsam wiegen
  function wormsSvg(p) {
    const speed = Math.max(.2, Number(p.speed) || 1), bend = Number(p.bend) || 1;
    // [x, Fuss, Höhe, Bündel]: die Würmer eines Bündels stehen in derselben Strömung und wiegen sich gemeinsam
    const list = [[262, 230, 30, 0], [274, 231, 38, 0], [286, 231, 28, 0], [580, 232, 28, 1], [592, 232, 36, 1], [604, 232, 24, 1]];
    const bundles = [{ period: 9.4, sign: 1, begin: 0 }, { period: 10.2, sign: -1, begin: 3.4 }];
    const shape = (x, y0, hgt, b) => {
      const ex = x + b, ey = y0 - hgt + Math.abs(b) * .18;
      const c1 = [x + b * .05, y0 - hgt * .45], c2 = [x + b * .6, y0 - hgt * .82];
      const len = Math.hypot(ex - c2[0], ey - c2[1]) || 1;
      const tx = ex + (ex - c2[0]) / len * 9, ty = ey + (ey - c2[1]) / len * 9;
      return [`M${x} ${y0} C${f2(c1[0])} ${f2(c1[1])} ${f2(c2[0])} ${f2(c2[1])} ${f2(ex)} ${f2(ey)}`, `M${f2(ex)} ${f2(ey)} L${f2(tx)} ${f2(ty)}`];
    };
    const body = list.map(([x, y0, hgt, n], i) => {
      const { period, sign, begin } = bundles[n];
      const k = hgt * .32 * bend * sign;
      const a = shape(x, y0, hgt, k), b = shape(x, y0, hgt, -k * .55), c = shape(x, y0, hgt, k * .35);
      const anim = n => `<animate attributeName='d' values='${a[n]};${b[n]};${c[n]};${a[n]}' keyTimes='0;.45;.75;1' calcMode='spline' keySplines='${spline(3)}' dur='${f2(period / speed)}s' begin='-${f2(begin + (i % 3) * .25)}s' repeatCount='indefinite'/>`;
      return `<path d='${a[0]}' stroke='#e9edf0' stroke-width='3'>${anim(0)}</path><path d='${a[1]}' stroke='#ff4d4d' stroke-width='4.5'>${anim(1)}</path>`;
    }).join('');
    // Rauch: Schwaden steigen aus den beiden Schloten, werden grösser und verblassen
    const smoke = [[149, 102, 0], [469, 136, 1]].map(([cx, cy, n]) => Array.from({ length: 4 }, (_, k) => {
      const dur = f2(14 / speed), begin = f2(-(k * 3.5 + n * 1.7) / speed), drift = n ? -22 : 20;
      return `<ellipse cx='${cx}' cy='${cy}' rx='12' ry='7' fill='#27323c' fill-opacity='0'><animate attributeName='cy' values='${cy};${cy - 95}' dur='${dur}s' begin='${begin}s' repeatCount='indefinite'/><animate attributeName='cx' values='${cx};${cx + drift * .4};${cx + drift}' dur='${dur}s' begin='${begin}s' repeatCount='indefinite'/><animate attributeName='rx' values='12;62' dur='${dur}s' begin='${begin}s' repeatCount='indefinite'/><animate attributeName='ry' values='7;27' dur='${dur}s' begin='${begin}s' repeatCount='indefinite'/><animate attributeName='fill-opacity' values='0;.75;.5;0;0' keyTimes='0;.15;.5;.8;1' dur='${dur}s' begin='${begin}s' repeatCount='indefinite'/></ellipse>`;
    }).join('')).join('');
    return svg(680, 280, `${smoke}<g fill='none' stroke-linecap='round'>${body}</g>`);
  }

  // Kosmos: der Mond umkreist den Planeten (hinter ihm kleiner, vor ihm grösser)
  function planetSvg(p) {
    const period = Math.max(6, Number(p.period) || 48);
    const rx = 166, ry = 54;
    const orbit = `M${180 + rx} 150 A${rx} ${ry} 0 1 1 ${180 - rx} 150 A${rx} ${ry} 0 1 1 ${180 + rx} 150`;
    const moon = extra => `<circle r='11' fill='#d9c7f5'><animateMotion dur='${period}s' repeatCount='indefinite' path='${orbit}'/><animate attributeName='r' values='11;13;11;8.5;11' keyTimes='0;.25;.5;.75;1' dur='${period}s' repeatCount='indefinite'/>${extra || ''}</circle>`;
    return svg(360, 300, `<g transform='rotate(-18 180 150)'>${moon()}</g>${planetBody}<g transform='rotate(-18 180 150)'>${moon(`<animate attributeName='visibility' values='visible;hidden' keyTimes='0;.5' calcMode='discrete' dur='${period}s' repeatCount='indefinite'/>`)}</g>`);
  }

  // Sonnensystem: alle Planeten kreisen um die Sonne; period ist die Umlaufzeit des innersten, die äusseren brauchen länger
  // (ratio 'kepler': wie im Sonnensystem, mit der Halbachse hoch 1.5; 'calm': nur mit der Halbachse)
  function solarSvg(p) {
    const period = Math.max(5, Number(p.period) || 40), power = p.ratio === 'calm' ? 1 : 1.5;
    const planets = PLANETS.map(([rx, ry, r, color, op, x, y]) => {
      const dur = f2(period * Math.pow(rx / PLANETS[0][0], power));
      // dort beginnen, wo der Planet ohne Bewegung steht: Anteil des Winkels auf der Bahn (im Uhrzeigersinn ab rechts)
      const angle = Math.atan2((y - 700) / ry, (x - 1000) / rx);
      const share = ((angle / (2 * Math.PI)) + 1) % 1;
      const path = `M${1000 + rx} 700 A${rx} ${ry} 0 1 1 ${1000 - rx} 700 A${rx} ${ry} 0 1 1 ${1000 + rx} 700`;
      return `<circle r='${r}' fill='${color}'${op !== 1 ? ` fill-opacity='${op}'` : ''}><animateMotion dur='${dur}s' begin='-${f2(share * dur)}s' repeatCount='indefinite' path='${path}'/></circle>`;
    }).join('');
    return svg(1100, 760, `${orbitRings}<g transform='rotate(-14 1000 700)'>${sunBody}${planets}</g>`);
  }

  // Sonnensystem: ein Komet kommt wie zufällig alle cometMin bis cometMax Sekunden von oben links, läuft auf einer
  // langgezogenen Ellipse einmal um die Sonne (sie steht in einem Brennpunkt) und zieht wieder hinaus; die Bahn ist nicht
  // gezeichnet. Der Schweif zeigt von der Sonne weg und wird nahe bei ihr länger. cometDur: Sekunden für einen Vorbeiflug.
  function comet(p) {
    const min = Math.max(10, Number(p.cometMin) || 120), max = Math.max(min, Number(p.cometMax) || 600);
    const dur = Math.max(5, Number(p.cometDur) || 40);
    let seed = 11;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const starts = [Number.isFinite(Number(p.cometFirst)) && p.cometFirst !== '' ? Number(p.cometFirst) : min + rnd() * (max - min)];   // cometFirst: nur zum Prüfen
    return (ctx, w, h, t) => {
      while (starts[starts.length - 1] + dur < t) starts.push(starts[starts.length - 1] + dur + min + rnd() * (max - min));
      const s0 = starts.find(x => t >= x && t <= x + dur);
      if (s0 == null) return;
      // die Sonne: das Bild steht rechts unten (1100 × 760), die Sonne bei (1000, 700) darin
      const sx = w - 100, sy = h - 60;
      const reach = Math.hypot(sx, sy) * 1.06;                 // so weit draussen beginnt und endet der Vorbeiflug
      // am nächsten Punkt bleibt er 80 px vom Mittelpunkt der Sonne (ihr Schein reicht 70 px): er fliegt um sie herum, nicht durch sie
      const far = reach * 1.2, near = 80, a = (far + near) / 2, e = (far - near) / (far + near), b = a * Math.sqrt(1 - e * e);
      const cosE0 = Math.max(-1, Math.min(1, (1 - reach / a) / e)), E0 = Math.acos(cosE0), M0 = E0 - e * Math.sin(E0);
      // die Zeit läuft gleichmässig in der mittleren Anomalie: nahe der Sonne schnell, draussen langsam (wie bei Kepler)
      const M = -M0 + 2 * M0 * (t - s0) / dur;
      let lo = -Math.PI, hi = Math.PI;                         // E − e·sin E = M: steigt stetig, also halbieren
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (mid - e * Math.sin(mid) < M) lo = mid; else hi = mid; }
      const E = (lo + hi) / 2;
      const px = a * (Math.cos(E) - e), py = b * Math.sin(E);
      // die lange Achse liegt nahe der Diagonale, um 22° geneigt: von oben links im Bogen zur Sonne, rechts von ihr sichtbar die Wende, unten hinaus
      const phi = Math.atan2(-sy, -sx) - Math.PI - 22 * Math.PI / 180, c = Math.cos(phi), sn = Math.sin(phi);
      const x = sx + px * c - py * sn, y = sy + px * sn + py * c;
      const r = Math.hypot(x - sx, y - sy), ux = (x - sx) / r, uy = (y - sy) / r;
      const tail = 70 + Math.min(190, 19000 / Math.max(60, r));   // der Schweif zeigt immer von der Sonne weg, schon weit draussen sichtbar, nahe der Sonne länger
      const fade = Math.min(1, (t - s0) / 3, (s0 + dur - t) / 3);
      ctx.save();
      ctx.globalAlpha = fade;
      const g = ctx.createLinearGradient(x, y, x + ux * tail, y + uy * tail);
      g.addColorStop(0, 'rgba(220, 238, 255, .7)');
      g.addColorStop(1, 'rgba(220, 238, 255, 0)');
      ctx.strokeStyle = g;
      ctx.lineCap = 'round';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ux * tail, y + uy * tail); ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (ux * .96 - uy * .28) * tail * .7, y + (uy * .96 + ux * .28) * tail * .7); ctx.stroke();
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 9);
      glow.addColorStop(0, 'rgba(255, 255, 255, .95)');
      glow.addColorStop(1, 'rgba(200, 230, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(x, y, 9, 0, 2 * Math.PI); ctx.fill();
      ctx.restore();
    };
  }

  // Outrun, Synthwave: die Querlinien des Bodens kommen vom Horizont nach vorn (falsches 3D)
  function floorSvg(color, opacity, p) {
    const period = Math.max(.2, Number(p.period) || 1.2);
    const n = 8;
    const keys = Array.from({ length: 11 }, (_, k) => k / 10);
    const ys = keys.map(u => f2(100 * u * u)).join(';');
    const ops = keys.map(u => f2(Math.min(1, .1 + u * 1.6))).join(';');
    const lines = Array.from({ length: n }, (_, i) => `<rect x='0' width='400' height='.7' fill='${color}' fill-opacity='${opacity}'><animate attributeName='y' values='${ys}' keyTimes='${keys.join(';')}' dur='${f2(period * n)}s' begin='-${f2(period * i)}s' repeatCount='indefinite'/><animate attributeName='opacity' values='${ops}' keyTimes='${keys.join(';')}' dur='${f2(period * n)}s' begin='-${f2(period * i)}s' repeatCount='indefinite'/></rect>`).join('');
    return stretch(400, 100, `<g stroke='${color}' stroke-opacity='${opacity}' stroke-width='.7' fill='none'>${Array.from({ length: 25 }, (_, i) => `<path d='M200 0 L${-400 + i * 50} 100'/>`).join('')}</g>${lines}`);
  }

  // Synthwave: ein Keil-Sportwagen von hinten, eine Spiegelung fährt in Abständen über ihn, die Strasse ist holprig
  function carSvg(p) {
    const bump = Number.isFinite(Number(p.bump)) ? Number(p.bump) : 2;
    const rate = Math.max(.2, Number(p.bumpRate) || 1);
    const min = Math.max(2, Number(p.shineMin) || 15), max = Math.max(min, Number(p.shineMax) || 30), dur = Math.max(.3, Number(p.shine) || 1.5);
    // Zeitpunkte der Spiegelung: wie zufällig zwischen min und max, aber fest (ein Zyklus von gut zwei Minuten)
    let seed = 7, t = 3;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const starts = [];
    while (t < 130) { starts.push(t); t += dur + min + rnd() * (max - min); }
    const cycle = t;
    const xs = ['-120'], kt = ['0'];
    for (const s0 of starts) { xs.push('-120', '380', '-120'); kt.push(f2(s0 / cycle), f2((s0 + dur) / cycle), f2((s0 + dur + .01) / cycle)); }
    xs.push('-120'); kt.push('1');
    // Holpern als Akzent: ein kurzer Stoss, dann eine Pause von pauseMin bis pauseMax Sekunden (wie zufällig, fest)
    const jolt = [0, -1, .4, -.6, 0, -.9, .3, -.2, 0];
    const joltDur = 1.1 / rate, pMin = Math.max(.5, Number(p.pauseMin) || 4), pMax = Math.max(pMin, Number(p.pauseMax) || 12);
    const bumpAt = [];
    let tb = 1;
    while (tb < 120) { bumpAt.push(tb); tb += joltDur + pMin + rnd() * (pMax - pMin); }
    const bumpCycle = tb, bv = ['0 0'], bk = ['0'];
    for (const b0 of bumpAt) jolt.forEach((v, k) => { bv.push(`0 ${f2(v * bump)}`); bk.push(String(Math.round((b0 + joltDur * k / (jolt.length - 1)) / bumpCycle * 10000) / 10000)); });
    bv.push('0 0'); bk.push('1');
    const bodyPath = 'M10 118 L18 82 Q20 74 30 72 L290 72 Q300 74 302 82 L310 118 Q311 127 300 128 L20 128 Q9 127 10 118 Z';
    const cabin = 'M80 72 L105 39 Q108 35 114 35 L206 35 Q212 35 215 39 L240 72 Z';
    const louvres = [44, 51, 58, 65].map(y => { const k = (y - 37) / 35; return `M${f2(106 - 26 * k)} ${y} H${f2(214 + 26 * k)}`; }).join(' ');
    const outline = `<path d='${bodyPath}'/><path d='${cabin}'/><path d='M24 22 H296 V30 H24 Z M20 15 V34 M300 15 V34'/><path d='M112 30 L120 39 M208 30 L200 39'/>`;
    const art = `<defs><linearGradient id='shine' x1='0' x2='1'><stop offset='0' stop-color='#ffffff' stop-opacity='0'/><stop offset='.5' stop-color='#ffffff' stop-opacity='.75'/><stop offset='1' stop-color='#ffffff' stop-opacity='0'/></linearGradient>
<filter id='glow' x='-20%' y='-40%' width='140%' height='180%'><feGaussianBlur stdDeviation='3'/></filter>
<clipPath id='car'><path d='${bodyPath}'/><path d='${cabin}'/><path d='M24 22 H296 V30 H24 Z'/></clipPath></defs>
<ellipse cx='160' cy='145' rx='156' ry='6' fill='#05020f' fill-opacity='.6'/>
<g><animateTransform attributeName='transform' type='translate' values='${bv.join(';')}' keyTimes='${bk.join(';')}' dur='${f2(bumpCycle)}s' repeatCount='indefinite'/>
<g fill='#0d0620' stroke='#2de2e6' stroke-width='2'><rect x='22' y='108' width='50' height='38' rx='6'/><rect x='248' y='108' width='50' height='38' rx='6'/></g>
<g fill='#1a0b36'><path d='${bodyPath}'/><path d='${cabin}'/><path d='M24 22 H296 V30 H24 Z'/></g>
<g fill='none' stroke='#ff4fd8' stroke-width='5' stroke-opacity='.55' filter='url(#glow)'>${outline}</g>
<g fill='none' stroke='#ff7ac8' stroke-width='2' stroke-linejoin='round'>${outline}<path d='${louvres}' stroke='#ff7ac8' stroke-opacity='.6' stroke-width='1.5'/></g>
<g fill='#ff2a6d' filter='url(#glow)' fill-opacity='.8'><rect x='26' y='84' width='82' height='14' rx='2'/><rect x='212' y='84' width='82' height='14' rx='2'/></g>
<g fill='#ff2a6d' stroke='#ffd0e4' stroke-width='1'><rect x='26' y='84' width='82' height='14' rx='2'/><rect x='212' y='84' width='82' height='14' rx='2'/></g>
<path d='M54 84 V98 M80 84 V98 M240 84 V98 M266 84 V98' stroke='#1a0b36' stroke-width='2'/>
<g fill='none' stroke='#2de2e6' stroke-width='1.5'><rect x='122' y='84' width='76' height='14' rx='2'/><rect x='136' y='104' width='48' height='12' rx='1'/><circle cx='138' cy='122' r='3.5'/><circle cx='150' cy='122' r='3.5'/><circle cx='170' cy='122' r='3.5'/><circle cx='182' cy='122' r='3.5'/><path d='M60 128 L70 118 M260 128 L250 118'/></g>
<g clip-path='url(#car)'><rect x='-120' y='0' width='70' height='150' fill='url(#shine)' transform='skewX(-24)'><animate attributeName='x' values='${xs.join(';')}' keyTimes='${kt.join(';')}' dur='${f2(cycle)}s' repeatCount='indefinite'/></rect></g></g>`;
    return svg(320, 150, art);
  }

  // Wabe: das Gitter bleibt das ruhende Hintergrundbild. Die Welle löst die Waben aus: radial Ring um Ring (alle Waben eines
  // Rings um die Ursprungswabe zugleich), linear Reihe um Reihe (direction 'random': jede Welle in eine neue Richtung). Eine ausgelöste Wabe pulsiert pulse Sekunden lang: ein
  // Abbild zieht sich zusammen (um zoom), wird bis peak deckend, der Strich dicker (um stroke px), und verblasst wieder.
  function honeycomb(p) {
    const zoom = Number.isFinite(Number(p.zoom)) ? Number(p.zoom) : .35;
    const pulse = Math.max(.2, Number(p.pulse) || 1.5), peak = Math.min(1, Math.max(.05, Number(p.peak) || .5));
    const stroke = Number.isFinite(Number(p.stroke)) ? Math.max(0, Number(p.stroke)) : 1;
    const speed = Math.max(5, Number(p.speed) || 80), pause = Math.max(0, Number(p.pause) || 0);
    const pts = [[0, -32.5], [28, -16], [28, 16.5], [0, 32.5], [-28, 16.5], [-28, -16]];
    // die Wabe (axial q, r) zu einem Punkt: Mitte der Zeile 0 bei y 32.5, gerade Zeilen um 28 nach rechts
    const axial = (x, y) => { const r = (y - 32.5) / 49; return [(x - 28) / 56 - r / 2, r]; };
    const round = ([q, r]) => {
      let rq = Math.round(q), rr = Math.round(r); const rs = Math.round(-q - r);
      const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs + q + r);
      if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
      return [rq, rr];
    };
    const rings = ([q, r], [q0, r0]) => (Math.abs(q - q0) + Math.abs(r - r0) + Math.abs(q - q0 + r - r0)) / 2;
    const corners = (w, h) => [[0, 0], [w, 0], [0, h], [w, h]];
    // linear mit direction 'random': jede Welle in eine eigene Richtung (in Schritten von 15°, wie zufällig, aber fest)
    const linear = (angle, w, h) => {
      const a = angle * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
      const from = Math.min(...corners(w, h).map(([x, y]) => x * c + y * sn));
      return (cx, cy) => (cx * c + cy * sn - from) / speed;
    };
    return (ctx, w, h, t) => {
      // wann die Welle k eine Wabe auslöst (Sekunden ab Beginn ihrer Runde)
      let timing, cycle;
      if (p.shape === 'radial') {
        const home = round(axial(...origin(p, w, h)));
        const when = (cx, cy) => rings(round(axial(cx, cy)), home) * 56 / speed;
        timing = () => when;
        cycle = Math.max(...corners(w, h).map(([x, y]) => when(x, y))) + pulse + pause;
      } else if (p.direction === 'random') {
        timing = k => linear(randomAngle(k), w, h);
        cycle = Math.hypot(w, h) / speed + pulse + pause;
      } else {
        const when = linear(Number(p.angle) || 0, w, h);
        timing = () => when;
        cycle = Math.max(...corners(w, h).map(([x, y]) => when(x, y))) + pulse + pause;
      }
      const k = Math.floor(t / cycle), now = t - k * cycle, current = timing(k), previous = timing(k - 1);
      ctx.strokeStyle = '#f5c542';
      ctx.lineJoin = 'round';
      for (let row = -1; row * 49 < h + 49; row++) {
        const cy = 32.5 + row * 49, off = row % 2 ? 0 : 28;
        for (let cx = off - 56; cx < w + 56; cx += 56) {
          let q = (now - current(cx, cy)) / pulse;
          if (q < 0 || q > 1) q = (now + cycle - previous(cx, cy)) / pulse;   // ein Puls der letzten Welle, der noch nachklingt
          if (q < 0 || q > 1) continue;
          const rise = Math.min(1, q / .4);
          const light = rise * rise * (1 - q) * (1 - q) / .36;     // leise auftauchen, dann langsam verblassen; 1 am Höhepunkt
          if (light < .01) continue;
          const sc = 1 - zoom * Math.sin(Math.PI * q);
          ctx.beginPath();
          pts.forEach(([x, y], k) => (k ? ctx.lineTo : ctx.moveTo).call(ctx, cx + x * sc, cy + y * sc));
          ctx.closePath();
          ctx.globalAlpha = peak * light;
          ctx.lineWidth = 1 + stroke * light;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    };
  }

  // Kupfer: die Teile des Geflechts gehen auseinander und wieder ineinander
  function copperWeave(p, color = '#e08a55', alpha = .14, lift = .4) {
    const spread = Number(p.spread) || 5;
    const parts = [[0, 6, 12, 6, -1, -1], [12, 18, 24, 18, 1, 1], [6, 12, 6, 24, -1, 1], [18, 0, 18, 12, 1, -1]];
    return (ctx, w, h, t) => {
      const a = wave(p, w, h, t);
      const levels = Array.from({ length: 6 }, () => []);
      for (let y = 0; y < h; y += 24) for (let x = 0; x < w; x += 24) {
        const v = a(x + 12, y + 12), d = spread * v * .7071;
        const level = levels[Math.round(v * 5)];
        for (const [x1, y1, x2, y2, sx, sy] of parts) level.push([x + x1 + sx * d, y + y1 + sy * d, x + x2 + sx * d, y + y2 + sy * d]);
      }
      ctx.lineWidth = 2;
      ctx.lineCap = 'butt';
      strokeLevels(ctx, color, alpha, lift, levels);
    };
  }

  // Meeresgrund: der Tang wiegt sich und schlängelt (eine Welle läuft vom Fuss zur Spitze)
  /** Glatter Pfad durch Punkte (Catmull-Rom als kubische Bézier-Stücke), immer gleich viele Befehle: so lässt er sich animieren. */
  function smooth(pts) {
    let d = `M${f2(pts[0][0])} ${f2(pts[0][1])}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      d += ` C${f2(p1[0] + (p2[0] - p0[0]) / 6)} ${f2(p1[1] + (p2[1] - p0[1]) / 6)} ${f2(p2[0] - (p3[0] - p1[0]) / 6)} ${f2(p2[1] - (p3[1] - p1[1]) / 6)} ${f2(p2[0])} ${f2(p2[1])}`;
    }
    return d;
  }
  function kelpSvg(p) {
    const speed = Math.max(.2, Number(p.speed) || 1), sway = Number(p.sway) || 3;
    const wiggle = Number.isFinite(Number(p.wiggle)) ? Number(p.wiggle) : 8;
    // [Fuss x, Spitze y, Breite, Farbe, Deckkraft, Biegung, Phase]
    const strands = [[40, 40, 14, '#0f6b5c', .75, 22, 0], [96, 110, 10, '#12806b', .65, 18, 2.2], [190, 20, 16, '#0c5a50', .75, 24, 4.1], [250, 150, 9, '#15907a', .6, 14, 1.3], [320, 84, 12, '#0f6b5c', .7, 20, 3.2]];
    // acht Kacheln nebeneinander und 40 px Luft oben: ein Hintergrundbild schneidet ab, was über seinen Rand hinausgeht
    const F = 12, N = 9, COPIES = 8, TOP = 40;
    const all = [];
    for (let c = 0; c < COPIES; c++) strands.forEach(([x0, top, ...rest], i) => all.push([x0 + c * 360, top + TOP, ...rest, i]));
    return svg(360 * COPIES, 300 + TOP, `<g fill='none' stroke-linecap='round'>${all.map(([x0, top, width, color, op, curl, phase, i]) => {
      const B = 300 + TOP;
      const frame = f => smooth(Array.from({ length: N + 1 }, (_, k) => {
        const u = k / N, y = B - u * (B - top);
        return [x0 + curl * Math.sin(u * Math.PI * 1.7 + phase) * Math.min(1, u * 3) + wiggle * u * Math.sin(2 * Math.PI * (u * 1.1 - f / F)), y];
      }));
      const frames = Array.from({ length: F + 1 }, (_, f) => frame(f % F)).join(';');
      return `<g><animateTransform attributeName='transform' type='rotate' values='-${sway} ${x0} ${B};${sway} ${x0} ${B};-${sway} ${x0} ${B}' keyTimes='0;.5;1' calcMode='spline' keySplines='${spline(2)}' dur='${f2((7 + i * 1.3) / speed)}s' begin='-${f2(i * 2.1)}s' repeatCount='indefinite'/><path d='${frame(0)}' stroke='${color}' stroke-width='${width}' stroke-opacity='${op}'><animate attributeName='d' values='${frames}' dur='${f2((4.2 + i * .7) / speed)}s' begin='-${f2(i * 1.3)}s' repeatCount='indefinite'/></path></g>`;
    }).join('')}</g>`);
  }

  // Terminal (Modus «wechselt»): der Hintergrund zieht diagonal; alle turn Sekunden wendet er um 90°. Dabei bremst nur die
  // Achse, die ihre Richtung wechselt, und fährt in der neuen wieder an; die andere zieht gleichmässig weiter.
  function turningPan(image, tile, p) {
    const img = new Image();
    img.src = image.slice(5, -2);
    const v = Math.max(.5, Number(p.speed) || 10) / Math.SQRT2, T = Math.max(4, Number(p.turn) || 30), R = Math.min(3, T / 4);
    const S = x => x * x * x - x * x * x * x / 2;                 // Weg beim Anfahren (Integral von smoothstep), S(1) = 1/2
    // Weg einer Achse nach s Sekunden im Abschnitt: volle Fahrt, ausser sie fährt am Anfang an (rampIn) oder bremst am Ende (rampOut)
    const run = (s, rampIn, rampOut) => {
      let d = s;
      if (rampIn) d -= s < R ? s - R * S(s / R) : R / 2;
      if (rampOut && s > T - R) d -= s - (T - R / 2 - R * S((T - s) / R));
      return d;
    };
    // nur die Diagonalen, jede Wende um 90° (nie dieselbe, nie die Gegenrichtung), fest gemischt
    const steps = [0, 90, 180, 90, 0, 270, 180, 270];
    const base = 45 + 90 * Math.round(((Number(p.angle) || 45) - 45) / 90);
    const dir = k => { const a = (base + steps[k % steps.length]) * Math.PI / 180; return [Math.sign(Math.round(Math.cos(a) * 1e6)), Math.sign(Math.round(Math.sin(a) * 1e6))]; };
    let pattern = null;
    return (ctx, w, h, t) => {
      if (!pattern) { if (!img.complete || !img.naturalWidth) return; pattern = ctx.createPattern(img, 'repeat'); }
      const n = Math.floor(t / T);
      const pos = [0, 0];
      for (let k = 0; k <= n; k++) {
        const c = dir(k), before = k ? dir(k - 1) : c, after = dir(k + 1), s = k < n ? T : t - n * T;
        for (let i = 0; i < 2; i++) pos[i] = (pos[i] + c[i] * v * run(s, before[i] !== c[i], after[i] !== c[i])) % tile;
      }
      const [x, y] = pos;
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = pattern;
      ctx.fillRect(-x - tile, -y - tile, w + 2 * tile, h + 2 * tile);
      ctx.restore();
    };
  }

  // Hacker: Terminal-Fenster gehen wie zufällig auf, darin scrollt Code durch, dann schliessen sie (gezeichnet, ein Canvas)
  const HACK = [
    '$ ssh -i ~/.keys/id_ed25519 root@10.0.13.37', 'Last login: Fri Dec 18 03:14:15 from 192.168.0.42', '# cd /var/lib/followup && ls -la',
    'drwx------  4 root root 4096 lanes/', '-rw-------  1 root root 8192 board.sqlite', '# ./decrypt --key 0xDEADBEEF board.sqlite',
    '[*] loading modules ........ ok', '[*] bypassing firewall ...... ok', '[+] handshake accepted (TLS 1.3, AES-256-GCM)',
    'for (let i = 0; i < lanes.length; i++) {', '  const wip = lanes[i].cards.filter(c => !c.done);', '  if (wip.length > limit) throw new Error("WIP");', '}',
    'mov eax, [ebp+8]', 'xor ecx, ecx', 'cmp eax, 0x7FFFFFFF', 'jne 0x0040F00D', 'call _kanban_pull',
    'SELECT id, title FROM cards WHERE lane = ?;', '0000: 53 51 4C 69 74 65 20 66 6F 72 6D 61 74 20 33 00', '0010: 10 00 02 02 00 40 20 20 00 00 01 3A 00 00 00 2E',
    '$ nmap -sS -p 1-65535 backlog.local', 'PORT     STATE SERVICE', '22/tcp   open  ssh', '443/tcp  open  https', '8443/tcp open  kanban',
    'def pull(card):', '    return card.move(to="In Arbeit")', '[!] trace detected – rerouting via 7 proxies', '[*] proxy 1/7 ... 7/7 ok',
    'git log --oneline | head', 'f00dcafe pull: limit respected', 'c0ffee42 lanes: split column', '[+] access granted', '$ exit',
  ];
  function hackerWindows(p) {
    // Gruppen wie neue Fenster am Bildschirm: jedes um eine Titelzeile nach rechts und unten versetzt, eines nach dem andern
    const most = Math.max(1, Math.round(Number(p.groups) || 2));
    const fewest = Math.max(1, Math.round(Number(p.windowsMin) || 3)), most2 = Math.max(fewest, Math.round(Number(p.windowsMax) || 6));   // Fenster je Gruppe: zufällig dazwischen
    const stagger = Math.max(.05, Number(p.stagger) || .5), every = Math.max(.5, Number(p.every) || 6);
    const life = Math.max(1, Number(p.life) || 8), speed = Math.max(.5, Number(p.speed) || 6);
    const order = ['forward', 'backward'].includes(p.close) ? p.close : 'random';
    const bar = 18, lineH = 15;
    let seed = 1337;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const groups = [];
    let next = .5;
    const titles = ['root@followup: ~', 'bash — 80×24', 'ssh root@10.0.13.37', 'decrypt.sh', 'tail -f /var/log/kanban.log', 'nmap', 'gdb ./followup', 'python3 exploit.py'];
    const ends = g => g.closeAt + (g.wins.length - 1) * stagger + .2;
    return (ctx, w, h, t) => {
      while (next <= t) {
        if (groups.filter(g => ends(g) > next).length < most) {
          const size = fewest + Math.floor(rnd() * (most2 - fewest + 1));
          const ww = 280 + rnd() * 200, hh = 160 + rnd() * 120, span = (size - 1) * bar;
          const backward = order === 'backward' || (order === 'random' && rnd() < .5);
          groups.push({ start: next, closeAt: next + (size - 1) * stagger + life, backward, ww, hh,
            x: rnd() * Math.max(1, w - ww - span), y: rnd() * Math.max(1, h - hh - span),
            wins: Array.from({ length: size }, () => ({ from: Math.floor(rnd() * HACK.length), title: titles[Math.floor(rnd() * titles.length)] })) });
        }
        next += every * (.5 + rnd());
      }
      for (let i = groups.length - 1; i >= 0; i--) if (ends(groups[i]) < t) groups.splice(i, 1);
      ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
      ctx.textBaseline = 'top';
      for (const g of groups) g.wins.forEach((win, i) => {
        const open = g.start + i * stagger, close = g.closeAt + (g.backward ? g.wins.length - 1 - i : i) * stagger;
        if (t < open || t > close + .2) return;
        const k = Math.min(1, (t - open) / .2, (close + .2 - t) / .2);
        const x = g.x + i * bar, y = g.y + i * bar, ww = g.ww, hh = g.hh;
        const s = .94 + .06 * k, cx = x + ww / 2, cy = y + hh / 2;
        ctx.save();
        ctx.globalAlpha = k;
        ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
        ctx.fillStyle = 'rgba(0, 14, 6, .9)';
        ctx.fillRect(x, y, ww, hh);
        ctx.strokeStyle = 'rgba(32, 255, 112, .55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + .5, y + .5, ww - 1, hh - 1);
        ctx.fillStyle = 'rgba(32, 255, 112, .22)';
        ctx.fillRect(x, y, ww, bar);
        ctx.fillStyle = 'rgba(198, 255, 214, .85)';
        ctx.fillText(win.title, x + 8, y + 3);
        ctx.fillText('×', x + ww - 14, y + 3);
        // der Code scrollt von unten nach oben durch, sobald das Fenster offen ist
        const top = y + bar + 4, rows = Math.floor((hh - bar - 8) / lineH), shown = (Math.min(t, close) - open) * speed;
        ctx.beginPath(); ctx.rect(x + 1, top, ww - 2, hh - bar - 6); ctx.clip();
        const n = Math.floor(shown), frac = shown - n;
        ctx.fillStyle = 'rgba(77, 255, 143, .82)';
        for (let r = 0; r <= rows; r++) {
          const idx = n - rows + r;
          if (idx >= 0) ctx.fillText(HACK[(win.from + idx) % HACK.length], x + 8, top + (r - frac) * lineH + 2);
        }
        const last = HACK[(win.from + n) % HACK.length];   // der Cursor blinkt hinter der untersten Zeile
        if (Math.floor(t * 2) % 2) ctx.fillRect(x + 10 + ctx.measureText(last).width, top + (rows - frac) * lineH + 2, 7, 12);
        ctx.restore();
      });
    };
  }

  const promptsSquare = svg(132, 132, `<g fill='none' stroke='#4ade80' stroke-opacity='.16' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'><path d='M12 14 L22 23 L12 32 M28 32 H44'/><path d='M78 82 L88 91 L78 100 M94 100 H110'/></g>`);

  const MOTION = {
    tiefsee: t => ({ kind: 'elements', params: { speed: 1, bend: 1 }, build: p => {
      const v = split(t.background, vents);
      return { background: join(v.before, svg(680, 280, ventsGlow) + v.place, v.after), layers: [{ background: svg(680, 280, ventsHills) + v.place }, { background: wormsSvg(p) + v.place }] };
    } }),
    hacker: t => ({ kind: 'elements', params: { groups: 6, windowsMin: 3, windowsMax: 11, stagger: .3, every: 20, life: 4, close: 'random', speed: 30 }, build: p => ({ layers: [{ draw: hackerWindows(p), fps: 30 }] }) }),
    terminal: t => ({ kind: 'pan', params: { speed: 10, angle: 45, mode: 'turn', turn: 30 }, build: p => ({ background: split(t.background, prompts).after, layers: [p.mode === 'turn' ? { draw: turningPan(promptsSquare, 132, p), fps: 30 } : pan(promptsSquare, 132, 132, Number(p.angle), p.speed)] }) }),
    kosmos: t => ({ kind: 'elements', params: { period: 120 }, build: p => {
      const v = split(t.background, planet);
      return { background: join(v.before, v.after), layers: [{ background: planetSvg(p) + v.place }] };
    } }),
    outrun: t => ({ kind: 'depth', params: { period: 10 }, build: p => {
      const image = floor('#ff4fd8', '.8'), v = split(t.background, image);
      return { background: join(v.before, v.after), layers: [{ background: floorSvg('#ff4fd8', '.8', p) + v.place }] };
    } }),
    synthwave: t => ({ kind: 'elements', params: { bump: 2, bumpRate: .7, pauseMin: 4, pauseMax: 12, shineMin: 15, shineMax: 30, shine: 1, road: 'on', period: 6 }, build: p => {
      const image = floor('#ff6ac1', '.75'), v = split(t.background, image);
      const road = p.road === 'on';
      return { background: road ? join(v.before, v.after) : t.background, layers: [road ? { background: floorSvg('#ff6ac1', '.75', p) + v.place } : null, { background: carSvg(p) + ' no-repeat center bottom 3% / 300px 140px' }].filter(Boolean) };
    } }),
    wabe: t => ({ kind: 'ripple', params: { shape: 'linear', direction: 'random', origin: 'bottomright', ox: 50, oy: 50, angle: 60, speed: 100, pause: 6, pulse: 3, zoom: .35, peak: .2, stroke: 1.5 }, build: p => ({ background: t.background, layers: [{ draw: honeycomb(p), fps: 30 }] }) }),
    kupfer: t => ({ kind: 'ripple', params: { shape: 'radial', direction: 'fix', origin: 'topleft', ox: 50, oy: 50, angle: 45, speed: 90, width: 100, pause: 8, spread: 2 }, build: p => ({ background: split(t.background, weave('#e08a55', '.14')).after, layers: [{ draw: copperWeave(p), fps: 30 }] }) }),
    graphit: t => ({ kind: 'ripple', params: { shape: 'linear', direction: 'random', origin: 'topleft', ox: 50, oy: 50, angle: 45, speed: 90, width: 100, pause: 8, spread: 2 }, build: p => ({ background: split(t.background, weave('#ffffff', '.06')).after, layers: [{ draw: copperWeave(p, '#ffffff', .06, .26), fps: 30 }] }) }),
    sonnensystem: t => ({ kind: 'elements', params: { period: 40, ratio: 'kepler', comet: 'on', cometMin: 120, cometMax: 600, cometDur: 40 }, build: p => {
      const v = split(t.background, orbits);
      return { background: join(v.before, v.after), layers: [{ background: solarSvg(p) + v.place }, p.comet === 'off' ? null : { draw: comet(p), fps: 30 }].filter(Boolean) };
    } }),
    // Vorschläge
    unterwasser: t => ({ kind: 'pan', params: { speed: 14, angle: 270 }, build: p => {
      const v = split(t.background, bubbles);
      return { background: v.after, layers: [pan(bubbles, 200, 260, Number(p.angle), p.speed), { background: v.before }] };
    } }),
    cyberpunk: t => ({ kind: 'pan', params: { speed: 70, angle: 90 }, build: p => {
      const v = split(t.background, rain);
      return { background: v.after, layers: [pan(rain, 110, 220, Number(p.angle), p.speed), { background: v.before }] };
    } }),
    galaxie: t => ({ kind: 'pan', params: { speed: 5, angle: 180 }, build: p => ({ background: split(t.background, stars('#ffffff')).after, layers: [pan(stars('#ffffff'), 220, 220, Number(p.angle), p.speed)] }) }),
    mitternacht: t => ({ kind: 'pan', params: { speed: 4, angle: 180 }, build: p => ({ background: split(t.background, stars('#ffffff')).after, layers: [pan(stars('#ffffff'), 220, 220, Number(p.angle), p.speed)] }) }),
    nordlicht: t => ({ kind: 'elements', params: { period: 30, drift: 5 }, build: p => {
      const parts = t.background.split(/, (?=radial-gradient|linear-gradient)/);
      const period = Math.max(3, Number(p.period) || 16), drift = Number(p.drift) || 4;
      const veil = (bg, dur, delay, dir) => ({ background: bg, extend: 80, animation: { keyframes: [{ transform: `translateX(${-dir * drift}%) scaleY(1)` }, { transform: `translateX(${dir * drift}%) scaleY(1.18)` }], duration: dur, easing: 'ease-in-out', direction: 'alternate', delay } });
      return { background: parts[parts.length - 1], layers: [veil(parts[0], period, 0, 1), veil(join(parts[1], parts[2]), period * 1.3, -period * .4, -1)] };
    } }),
    meeresgrund: t => ({ kind: 'elements', params: { speed: .7, sway: 3, wiggle: 5 }, build: p => {
      const v = split(t.background, kelp);
      return { background: join(v.before, v.after), layers: [{ background: kelpSvg(p) + ' repeat-x left bottom / 2880px 340px' }] };
    } }),
  };

  // Was Benutzer selbst einstellen dürfen («Ansicht ▾ › Darstellung… › Bewegung anpassen…»); der Standard steht in params oben
  const range = (key, label, en, min, max, step, unit) => ({ key, type: 'range', label, labels: { en }, min, max, step, unit: unit || '' });
  const choice = (key, label, en, options) => ({ key, type: 'select', label, labels: { en }, options: options.map(([v, de, e]) => [v, de, { en: e }]) });
  const speedPx = max => range('speed', 'Tempo', 'Speed', 1, max, 1, ' px/s');
  const direction = choice('angle', 'Richtung', 'Direction', [[0, '→ nach rechts', '→ right'], [45, '↘ nach rechts unten', '↘ down right'], [90, '↓ nach unten', '↓ down'], [135, '↙ nach links unten', '↙ down left'], [180, '← nach links', '← left'], [225, '↖ nach links oben', '↖ up left'], [270, '↑ nach oben', '↑ up'], [315, '↗ nach rechts oben', '↗ up right']]);
  const origins = [['center', 'Mitte', 'centre'], ['top', 'oben Mitte', 'top centre'], ['topleft', 'oben links', 'top left'], ['topright', 'oben rechts', 'top right'], ['bottomleft', 'unten links', 'bottom left'], ['bottomright', 'unten rechts', 'bottom right'], ['custom', 'frei (X und Y)', 'free (X and Y)']];
  const rippleControls = extra => [
    choice('shape', 'Art der Welle', 'Kind of wave', [['linear', 'linear', 'linear'], ['radial', 'radial', 'radial']]),
    choice('origin', 'Ursprung (radial)', 'Origin (radial)', origins),
    range('ox', 'Ursprung frei: X', 'Free origin: X', 0, 100, 1, ' %'), range('oy', 'Ursprung frei: Y', 'Free origin: Y', 0, 100, 1, ' %'),
    choice('direction', 'Richtung (linear)', 'Direction (linear)', [['fix', 'fest', 'fixed'], ['random', 'jede Welle zufällig', 'each wave at random']]),
    range('angle', 'Feste Richtung (linear)', 'Fixed direction (linear)', 0, 345, 15, '°'),
    range('speed', 'Tempo der Welle', 'Speed of the wave', 20, 400, 5, ' px/s'),
    ...extra];
  const CONTROLS = {
    tiefsee: [range('speed', 'Tempo', 'Speed', .3, 3, .1, '×'), range('bend', 'Biegung', 'Bend', .3, 2, .1, '×')],
    hacker: [range('groups', 'Gruppen gleichzeitig', 'Groups at once', 1, 6, 1, ''), range('windowsMin', 'Fenster je Gruppe: mindestens', 'Windows per group: at least', 1, 10, 1, ''), range('windowsMax', 'Fenster je Gruppe: höchstens', 'Windows per group: at most', 1, 12, 1, ''), range('stagger', 'Nächstes Fenster nach', 'Next window after', .1, 3, .1, ' s'), range('every', 'Eine neue Gruppe etwa alle', 'A new group about every', 1, 30, .5, ' s'), range('life', 'Eine Gruppe bleibt offen', 'A group stays open', 2, 30, 1, ' s'), choice('close', 'Schliessen', 'Closing', [['random', 'je Gruppe zufällig', 'random per group'], ['forward', 'vom ersten zum letzten Fenster', 'first window to last'], ['backward', 'vom letzten zum ersten Fenster', 'last window to first']]), range('speed', 'Code scrollt (Zeilen pro Sekunde)', 'Code scrolls (lines per second)', 1, 30, 1, '')],
    terminal: [speedPx(60), direction, choice('mode', 'Modus', 'Mode', [['fix', 'feste Richtung', 'fixed direction'], ['turn', 'Richtung wechselt', 'direction changes']]), range('turn', 'Richtung wechselt alle', 'Direction changes every', 10, 120, 5, ' s')],
    kosmos: [range('period', 'Umlaufzeit des Mondes', 'Orbit of the moon', 10, 300, 5, ' s')],
    sonnensystem: [range('period', 'Umlaufzeit des innersten Planeten', 'Orbit of the innermost planet', 10, 300, 5, ' s'), choice('ratio', 'Die äusseren Planeten', 'The outer planets', [['kepler', 'viel langsamer (wie im Sonnensystem)', 'much slower (as in the solar system)'], ['calm', 'etwas langsamer', 'a little slower']]), choice('comet', 'Komet', 'Comet', [['on', 'ja', 'yes'], ['off', 'nein', 'no']]), range('cometMin', 'Komet frühestens alle', 'Comet at the earliest every', 30, 600, 10, ' s'), range('cometMax', 'Komet spätestens alle', 'Comet at the latest every', 60, 1200, 10, ' s'), range('cometDur', 'Komet: Dauer des Vorbeiflugs', 'Comet: length of its pass', 10, 120, 1, ' s')],
    outrun: [range('period', 'Zeit je Querlinie', 'Time per line', .4, 20, .1, ' s')],
    synthwave: [range('bump', 'Holpern: Höhe', 'Bumps: height', 0, 5, .5, ' px'), range('bumpRate', 'Holpern: Tempo des Stosses', 'Bumps: speed of a jolt', .3, 3, .1, '×'), range('pauseMin', 'Holpern: Pause frühestens', 'Bumps: pause at least', .5, 30, .5, ' s'), range('pauseMax', 'Holpern: Pause spätestens', 'Bumps: pause at most', .5, 60, .5, ' s'), range('shineMin', 'Spiegelung frühestens nach', 'Reflection at the earliest after', 5, 60, 1, ' s'), range('shineMax', 'Spiegelung spätestens nach', 'Reflection at the latest after', 5, 90, 1, ' s'), range('shine', 'Dauer der Spiegelung', 'Length of the reflection', .5, 4, .1, ' s'), choice('road', 'Boden zieht mit', 'Floor moves too', [['on', 'ja', 'yes'], ['off', 'nein', 'no']]), range('period', 'Boden: Zeit je Querlinie', 'Floor: time per line', .4, 10, .1, ' s')],
    wabe: [
      choice('shape', 'Art der Welle', 'Kind of wave', [['linear', 'linear', 'linear'], ['radial', 'radial (Ring um Ring)', 'radial (ring by ring)']]),
      choice('origin', 'Ursprung (radial)', 'Origin (radial)', origins),
      range('ox', 'Ursprung frei: X', 'Free origin: X', 0, 100, 1, ' %'), range('oy', 'Ursprung frei: Y', 'Free origin: Y', 0, 100, 1, ' %'),
      choice('direction', 'Richtung (linear)', 'Direction (linear)', [['fix', 'fest', 'fixed'], ['random', 'jede Welle zufällig', 'each wave at random']]),
      range('angle', 'Feste Richtung (linear)', 'Fixed direction (linear)', 0, 345, 15, '°'),
      range('speed', 'Tempo der Welle', 'Speed of the wave', 20, 400, 5, ' px/s'),
      range('pause', 'Pause zwischen zwei Wellen', 'Pause between two waves', 0, 30, 1, ' s'),
      range('pulse', 'Dauer eines Pulses', 'Length of a pulse', .3, 6, .1, ' s'),
      range('zoom', 'Puls: wie weit er sich zusammenzieht', 'Pulse: how far it shrinks', 0, .6, .01),
      range('peak', 'Puls: Deckkraft am Höhepunkt', 'Pulse: opacity at its peak', .1, 1, .05),
      range('stroke', 'Puls: Strich dicker um', 'Pulse: line thicker by', 0, 4, .25, ' px')],
    kupfer: rippleControls([range('width', 'Breite der Welle', 'Width of the wave', 60, 500, 10, ' px'), range('pause', 'Pause zwischen zwei Wellen', 'Pause between two waves', 0, 30, 1, ' s'), range('spread', 'Teile gehen auseinander um', 'Parts move apart by', 1, 12, .5, ' px')]),
    unterwasser: [speedPx(60), direction], cyberpunk: [speedPx(200), direction], galaxie: [speedPx(40), direction], mitternacht: [speedPx(40), direction],
    nordlicht: [range('period', 'Dauer einer Bewegung', 'Length of one sweep', 4, 60, 1, ' s'), range('drift', 'Ausschlag', 'Reach', 0, 10, .5, ' %')],
    meeresgrund: [range('speed', 'Tempo', 'Speed', .3, 3, .1, '×'), range('sway', 'Wiegen', 'Sway', .5, 8, .5, '°'), range('wiggle', 'Schlängeln', 'Wiggle', 0, 20, 1, ' px')],
  };
  CONTROLS.graphit = CONTROLS.kupfer;
  for (const theme of THEMES) if (MOTION[theme.id]) theme.motion = Object.assign(MOTION[theme.id](theme), { controls: CONTROLS[theme.id] || [] });

  FollowUpPlugins.register({
    id: 'themes',
    name: 'Themes',
    names: { de: 'Themes', en: 'Themes' },
    version: '1.5.0',
    api: 1,
    description: '53 Farbwelten mit Hintergrund für das Board. Auswahl unter Ansicht ▾ › Darstellung….',
    descriptions: { en: '53 colour worlds with a background for the board. Choose one under View ▾ › Appearance….' },
    activate(ctx) { ctx.themes.add(THEMES); },
    deactivate() { /* die Seite nimmt die Themes dieser Erweiterung selbst wieder weg */ },
  });
})();
