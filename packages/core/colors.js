/* FollowUp – Farben, ohne Dokument: die Werte der hellen und der dunklen Fassung, die Farben der Karten, Kontrast, und die Prüfung
   und das Stylesheet eines Themes. Die Oberfläche (packages/ui/theme.js) setzt die Texte ein; die Tests rechnen hier nach, dass
   alles lesbar bleibt.

   Grundsatz: Farbe trägt nie allein die Bedeutung und nimmt dem Text nie den Kontrast. Karten bekommen eine zarte Füllung (die 16
   Hervorhebungsfarben des Editors, je hell und dunkel), der Text behält seine Farbe; ein Theme wird nur angenommen, wenn seine
   Farben die Mindestkontraste halten (WCAG AA: 4.5 für Text, 3 für blasse Angaben und Zeichen). */
(function (global) {
  'use strict';

  const R = global.FollowUpRules;
  const SCHEMES = ['light', 'dark'];

  /** Die Farben des Kerns (vendor/nonotes/packages/ui/app.css), je Fassung: gebraucht, wenn die Seite eine Fassung erzwingt
   *  (Hell oder Dunkel statt «wie das System»), denn das Stylesheet des Kerns kennt nur die Abfrage des Systems. */
  const BASE = {
    light: { bg: '#f4f5f7', panel: '#ffffff', text: '#1c1e22', muted: '#6b7280', border: '#e2e5ea', accent: '#2563eb', 'accent-contrast': '#ffffff',
      'accent-ink': '#2563eb', danger: '#b4350f', ok: '#15803d', warn: '#b45309', hover: '#eef1f5', active: '#e3ecfd',
      shadow: '0 1px 2px rgba(0, 0, 0, .06), 0 10px 28px rgba(0, 0, 0, .08)' },
    dark: { bg: '#101216', panel: '#171a20', text: '#e7e9ee', muted: '#98a2b3', border: '#262b34', accent: '#6ea8fe', 'accent-contrast': '#0b1220',
      'accent-ink': '#6ea8fe', danger: '#fb923c', ok: '#4ade80', warn: '#fbbf24', hover: '#1e232c', active: '#1d2a45',
      shadow: '0 1px 2px rgba(0, 0, 0, .4), 0 10px 28px rgba(0, 0, 0, .5)' },
  };

  /** Füllung der Karten je Farbe: [hell, dunkel] (die Werte der Hervorhebungen aus nonotes-editor, DESIGN.md §4d). */
  const CARD_FILLS = {
    rot: ['#fad6d6', '#421f1f'], orange: ['#fde4d3', '#442c1d'], bernstein: ['#fdeed3', '#44361d'], gelb: ['#fdf6d3', '#443e1d'],
    limette: ['#eef9d7', '#364120'], gruen: ['#daf6df', '#233e28'], smaragd: ['#d8f8eb', '#214033'], tuerkis: ['#d8f8f5', '#21403d'],
    cyan: ['#d6f5fa', '#1f3d42'], himmelblau: ['#d5edfc', '#1e3543'], blau: ['#d6e2fa', '#1f2b42'], indigo: ['#d9d9f7', '#22223f'],
    violett: ['#e4d8f8', '#2c2140'], purpur: ['#f0d9f7', '#37223f'], pink: ['#f9d7e8', '#412030'], grau: ['#e6e7ea', '#2f3032'],
  };
  const cardFill = (color, scheme) => (CARD_FILLS[color] ? CARD_FILLS[color][scheme === 'dark' ? 1 : 0] : null);
  /** Anteil der Textfarbe in den blassen Angaben einer farbigen Karte (Termin, Auszug): dunkler als --muted, damit sie lesbar bleiben. */
  const CARD_MUTED_MIX = 0.78;

  // ---------- Rechnen mit Farben ----------

  const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  function rgb(hex) {
    const h = hex.length === 4 ? hex.slice(1).split('').map(c => c + c).join('') : hex.slice(1);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  const toHex = parts => '#' + parts.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  /** Mischt zwei Farben: share ist der Anteil der ersten (wie color-mix in srgb). */
  function mix(a, b, share) {
    const x = rgb(a);
    const y = rgb(b);
    return toHex(x.map((v, i) => v * share + y[i] * (1 - share)));
  }
  function luminance(hex) {
    const [r, g, b] = rgb(hex).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  /** Kontrast zweier Farben nach WCAG (1 bis 21). */
  function contrast(a, b) {
    const x = luminance(a);
    const y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  // ---------- Themes ----------

  /** Farben, die ein Theme setzen darf (Namen wie die CSS-Variablen der Seite). bg, panel und text braucht es immer. */
  const THEME_COLORS = ['bg', 'panel', 'text', 'muted', 'border', 'hover', 'active', 'accent', 'accent-contrast', 'accent-ink', 'danger', 'ok', 'warn', 'column'];
  const BACKGROUND_MAX = 6000;
  const TEXT_MIN = 4.5;  // Text auf Fläche, Hintergrund, Spalte und Karten
  const FAINT_MIN = 3;   // blasse Angaben, Zeichen, Farbe als Schrift

  /** Die Farben eines Themes mit allem, was es nicht selbst setzt: aus seinen eigenen abgeleitet oder aus der Fassung des Kerns. */
  function themeColors(theme) {
    const c = Object.assign({}, theme.colors);
    const base = BASE[theme.scheme];
    if (!c.muted) c.muted = mix(c.text, c.panel, 0.68);
    if (!c.border) c.border = mix(c.text, c.panel, 0.14);
    if (!c.hover) c.hover = mix(c.text, c.panel, 0.07);
    if (!c.accent) c.accent = base.accent;
    if (!c['accent-contrast']) c['accent-contrast'] = contrast('#ffffff', c.accent) >= contrast('#111111', c.accent) ? '#ffffff' : '#111111';
    if (!c['accent-ink']) c['accent-ink'] = c.accent;
    if (!c.active) c.active = mix(c.accent, c.panel, 0.16);
    if (!c.column) c.column = mix(c.panel, c.bg, 0.72);
    for (const key of ['danger', 'ok', 'warn']) if (!c[key]) c[key] = base[key];
    return c;
  }

  /** Prüft ein Theme: { id, name, names?, scheme: 'light' | 'dark', colors: { bg, panel, text, … }, background? }.
   *  Ergibt null (in Ordnung) oder den Grund auf Englisch (für die Autorin der Erweiterung; die Oberfläche zeigt ihn an).
   *  Farben sind Hex-Werte, damit sich der Kontrast nachrechnen lässt; background ist ein CSS-Hintergrund aus Verläufen
   *  und eingebetteten SVG-Bildern (data:image/svg+xml, die Zeichen < und > als %3C und %3E) – nie eine Adresse im Netz. */
  function validateTheme(theme) {
    if (!theme || typeof theme !== 'object') return 'a theme must be an object';
    if (typeof theme.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(theme.id)) return 'id is missing or invalid (a-z, 0-9, hyphen)';
    if (typeof theme.name !== 'string' || !theme.name.trim()) return 'name is missing';
    if (!SCHEMES.includes(theme.scheme)) return 'scheme must be "light" or "dark"';
    const colors = theme.colors;
    if (!colors || typeof colors !== 'object') return 'colors must be an object';
    for (const [key, value] of Object.entries(colors)) {
      if (!THEME_COLORS.includes(key)) return `colors.${key}: unknown colour (allowed: ${THEME_COLORS.join(', ')})`;
      if (typeof value !== 'string' || !HEX_RE.test(value)) return `colors.${key}: must be a hex colour like #1c1e22`;
    }
    for (const key of ['bg', 'panel', 'text']) if (!colors[key]) return `colors.${key} is required`;
    if (theme.background != null) {
      const b = theme.background;
      if (typeof b !== 'string' || b.length > BACKGROUND_MAX) return `background must be text of at most ${BACKGROUND_MAX} characters`;
      if (/[{}<>;\\]|@import|expression\s*\(/i.test(b)) return 'background contains characters that are not allowed ({ } < > ; \\)';
      for (const m of b.matchAll(/url\(\s*(['"]?)([^'")]*)/gi)) {
        if (/^(?:#|%23)[\w-]+$/.test(m[2])) continue; // im eingebetteten SVG: ein Verweis auf ein eigenes Element (Filter, Verlauf), keine Adresse
        if (!/^data:image\/svg\+xml[,;]/i.test(m[2])) return 'background may only embed images as url("data:image/svg+xml,…"), never an address';
      }
    }
    const c = themeColors(theme);
    const need = (a, b, min, what) => (contrast(a, b) >= min ? null : `not readable: ${what} has contrast ${contrast(a, b).toFixed(2)}, needs ${min}`);
    const checks = [
      need(c.text, c.panel, TEXT_MIN, 'text on panel'), need(c.text, c.bg, TEXT_MIN, 'text on bg'), need(c.text, c.column, TEXT_MIN, 'text on column'),
      need(c.muted, c.panel, FAINT_MIN, 'muted on panel'), need(c.muted, c.column, FAINT_MIN, 'muted on column'),
      need(c['accent-contrast'], c.accent, TEXT_MIN, 'accent-contrast on accent'), need(c['accent-ink'], c.panel, FAINT_MIN, 'accent-ink on panel'),
      need(c.danger, c.panel, FAINT_MIN, 'danger on panel'),
    ];
    for (const color of R.CARD_COLORS) checks.push(need(c.text, cardFill(color, theme.scheme), TEXT_MIN, `text on a ${color} card`));
    return checks.find(Boolean) || null;
  }

  const block = (selector, vars) => `${selector} { ${Object.entries(vars).map(([k, v]) => `--${k}: ${v};`).join(' ')} }\n`;
  const root = scheme => `:root[data-theme="${scheme}"]`;

  /** Stylesheet der Grundfarben für die erzwungene Fassung, der Farben von Spalten und Bahnen ([data-color]) und der Karten
   *  ([data-card-color]), je für hell und dunkel. palette: NoNotesPalette (die acht Hauptfarben). */
  function baseCss(palette) {
    let out = '';
    for (const scheme of SCHEMES) {
      out += block(root(scheme), Object.assign({}, BASE[scheme], { 'col-bg': mix(BASE[scheme].panel, BASE[scheme].bg, 0.55) }));
      for (const id of R.ACCENTS) {
        const v = palette[scheme](id);
        out += block(`${root(scheme)} [data-color="${id}"]`, { 'c-accent': v.accent, 'c-ink': v.ink, 'c-tint': v.tint });
      }
      for (const color of R.CARD_COLORS) {
        out += block(`${root(scheme)} [data-card-color="${color}"]`, { 'card-fill': cardFill(color, scheme) });
        out += block(`${root(scheme)} .md-hl-${color}`, { hl: cardFill(color, scheme) }); // die Hervorhebungen des Editors folgen der Fassung der Seite
      }
      out += block(`${root(scheme)} .md-hl-gelb.md-hl-default`, { hl: scheme === 'dark' ? '#6b5a0c' : '#fff08a' });
    }
    return out;
  }

  /** Stylesheet der Hauptfarbe eines Boards (für beide Fassungen). Für die Vorgabe leer. */
  function accentCss(id, palette) {
    if (!R.ACCENTS.includes(id) || id === R.ACCENTS[0]) return '';
    return SCHEMES.map(scheme => {
      const v = palette[scheme](id);
      return block(root(scheme), { accent: v.accent, 'accent-contrast': v.contrast, 'accent-ink': v.ink, active: v.tint });
    }).join('');
  }

  /** Stylesheet eines geprüften Themes: seine Farben in seiner Fassung und sein Hintergrund hinter dem Board. */
  function themeCss(theme) {
    const c = themeColors(theme);
    const vars = {};
    for (const key of THEME_COLORS) if (key !== 'column') vars[key] = c[key];
    vars['col-bg'] = c.column;
    let out = block(root(theme.scheme), vars);
    if (theme.background) out += `${root(theme.scheme)} .board { background: ${theme.background}; }\n`;
    return out;
  }

  global.FollowUpColors = { SCHEMES, BASE, CARD_FILLS, CARD_MUTED_MIX, THEME_COLORS, TEXT_MIN, FAINT_MIN, cardFill, mix, contrast, themeColors, validateTheme, baseCss, accentCss, themeCss };
})(typeof window !== 'undefined' ? window : globalThis);
