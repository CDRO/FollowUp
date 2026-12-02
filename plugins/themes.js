/* FollowUp – Erweiterung «Themes»: 24 Farbwelten für das Board, je mit einem Hintergrund hinter den Spalten.
   Ein- und ausschalten unter Board ▾ › Erweiterungen…; die Auswahl steht unter Board ▾ › Darstellung….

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
      colors: { bg: '#110d24', panel: '#1b1636', text: '#ebe7fb', accent: '#a78bfa', column: '#16122d' },
      background: `${stars('#ffffff')}, radial-gradient(600px 420px at 18% 22%, rgba(167,139,250,.28), transparent 70%), radial-gradient(700px 480px at 82% 78%, rgba(56,189,248,.2), transparent 70%), linear-gradient(160deg, #0c0920, #17102e)` },
    { id: 'graphit', name: 'Graphit', names: { en: 'Graphite' }, scheme: 'dark',
      colors: { bg: '#16181b', panel: '#212428', text: '#eceef0', accent: '#9fb3c8', 'accent-contrast': '#101418', column: '#1b1e22' },
      background: `${weave('#ffffff', '.06')}, linear-gradient(180deg, #1a1c20, #121416)` },
    { id: 'terminal', name: 'Terminal', names: { en: 'Terminal' }, scheme: 'dark',
      colors: { bg: '#060b08', panel: '#0e1611', text: '#d6f5df', muted: '#8fb89c', accent: '#3ddc84', 'accent-contrast': '#04140a', column: '#0a110d' },
      background: `${grid('#3ddc84', '.1', 22)}, linear-gradient(180deg, #050a07, #08110b)` },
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
  ];

  FollowUpPlugins.register({
    id: 'themes',
    name: 'Themes',
    names: { de: 'Themes', en: 'Themes' },
    version: '1.0.0',
    api: 1,
    description: '24 Farbwelten mit Hintergrund für das Board. Auswahl unter Board ▾ › Darstellung….',
    descriptions: { en: '24 colour worlds with a background for the board. Choose one under Board ▾ › Appearance….' },
    activate(ctx) { ctx.themes.add(THEMES); },
    deactivate() { /* die Seite nimmt die Themes dieser Erweiterung selbst wieder weg */ },
  });
})();
