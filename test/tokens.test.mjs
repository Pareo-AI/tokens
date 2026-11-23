import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../theme.css', import.meta.url)), 'utf8');
// Comments stripped once, so a block comment sitting between a `}` and the next
// selector cannot glue onto that selector when the prelude is split on commas.
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');

/* ---- tiny CSS helpers ------------------------------------------------------ */

// Parse `--name: value;` declarations from every flat (nesting-free) block whose
// selector list contains `selector` as one exact, comma-split entry, and merge
// them. A concern added later in the file (the chart palette) reopens
// `:root[data-theme="..."]` rather than growing one giant block, so a token for
// a given theme can live in either block; later declarations win, same as the
// CSS cascade for a repeated selector.
function block(selector) {
  let found = false;
  const out = {};
  for (const m of stripped.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const parts = m[1].split(',').map(p => p.trim());
    if (!parts.includes(selector)) continue;
    found = true;
    for (const decl of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[decl[1]] = decl[2].trim();
  }
  assert.ok(found, `selector not found: ${selector}`);
  return out;
}

const dark = block(':root[data-theme="dark"]');
const light = block(':root[data-theme="light"]');
const pro = block(':root[data-theme="pro"]');
const proLight = block(':root[data-theme="pro-light"]');
const theme = block('@theme');
const root = block(':root');

// A palette repaints one mode, so what renders is the mode's tokens with the palette's on top.
const PALETTES = ['christmas', 'banana'];
const paletteBlocks = PALETTES.flatMap(palette =>
  [
    ['dark', dark],
    ['light', light],
  ].map(([mode, base]) => {
    const own = block(`:root[data-palette="${palette}"][data-theme="${mode}"]`);
    return [`${palette}-${mode}`, own, { ...base, ...own }];
  })
);
const palettes = paletteBlocks.map(([name, , merged]) => [name, merged]);

/* ---- color math (sRGB → relative luminance → WCAG contrast) ---------------- */

const triplet = (obj, name) => obj[name].split(/\s+/).map(Number); // "10 10 18" -> [10,10,18]

function lin(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// composite an alpha foreground over an opaque background
const over = (fg, bg, a) => fg.map((c, i) => Math.round(a * c + (1 - a) * bg[i]));

// "hsl(142 70% 45%)" -> [r, g, b]
function hsl(value) {
  const m = value.match(/^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/);
  assert.ok(m, `not a plain hsl(): ${value}`);
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map(c => Math.round(c * 255));
}

/* ---- 1. contract completeness ---------------------------------------------- */

test('all required semantic tokens are defined in @theme', () => {
  const required = [
    '--color-background',
    '--color-foreground',
    '--color-card',
    '--color-popover',
    '--color-primary',
    '--color-primary-foreground',
    '--color-primary-light',
    '--color-primary-on-tint',
    '--color-primary-hover',
    '--color-secondary',
    '--color-muted',
    '--color-muted-foreground',
    '--color-accent',
    '--color-destructive',
    '--color-border',
    '--color-input',
    '--color-ring',
    '--color-ink',
    '--color-ink-soft',
    '--color-ink-faint',
    '--color-success',
    '--color-warning',
    '--color-info',
    '--color-purple',
    '--color-purple-dim',
    '--color-navy',
    '--color-surface',
    '--font-sans',
    '--font-display',
    '--font-mono',
    '--radius-sm',
    '--radius-md',
    '--radius-lg',
    '--radius-field',
    '--radius-button',
    '--radius-card',
    '--radius-panel',
    '--radius-pill',
    '--color-success-text',
    '--color-warning-text',
    '--color-info-text',
    '--color-danger-text',
    '--default-transition-duration',
    '--default-transition-timing-function',
  ];
  for (const key of required) assert.ok(key in theme, `missing @theme token: ${key}`);
});

test('motion is one ease and four durations on :root', () => {
  for (const key of ['--ease', '--dur-fast', '--dur-exit', '--dur-base', '--dur-slow'])
    assert.ok(key in root, `missing motion token: ${key}`);
  for (const key of ['--dur-fast', '--dur-exit', '--dur-base', '--dur-slow'])
    assert.match(root[key], /^\d+ms$/, `${key} is not a duration in ms`);
});

/* ---- type scale ------------------------------------------------------------ */

// Tailwind's own steps. A dense step with one of these sizes would be a second
// name for the same size, with a different line height: a trap, not a step.
const TAILWIND_STEPS = new Set([12, 14, 16, 18, 20, 24, 30, 36]);
const typeSteps = Object.entries(theme).filter(([k]) => /^--text-\d+$/.test(k));

test('the dense type steps are named by their pixel size', () => {
  assert.ok(typeSteps.length > 0, 'no dense type steps in @theme');
  for (const [key, value] of typeSteps) {
    assert.equal(value, `${key.slice('--text-'.length)}px`, `${key} must be its own size`);
  }
});

test('no dense type step duplicates a Tailwind step', () => {
  for (const [key, value] of typeSteps)
    assert.ok(!TAILWIND_STEPS.has(Number.parseInt(value, 10)), `${key} duplicates a Tailwind step`);
});

test('the dense type steps set the size only', () => {
  // A line height here would change every text-[Npx] the steps replace.
  const lineHeights = Object.keys(theme).filter(k => /^--text-\d+--/.test(k));
  assert.deepEqual(lineHeights, []);
});

test('the status text is defined in every theme', () => {
  const keys = ['--success-text', '--warning-text', '--info-text', '--danger-text'];
  for (const [name, obj] of [
    ['dark', dark],
    ['light', light],
    ['pro', pro],
    ['pro-light', proLight],
  ])
    for (const key of keys) assert.ok(key in obj, `${name} lacks ${key}`);
});

test('all required chart tokens are defined for dark and light', () => {
  const perTheme = [
    '--chart-1',
    '--chart-2',
    '--chart-3',
    '--chart-4',
    '--chart-5',
    '--chart-6',
    '--chart-success',
    '--chart-warning',
    '--chart-info',
    '--chart-danger',
  ];
  for (const key of perTheme) {
    assert.ok(key in dark, `missing dark chart token: ${key}`);
    assert.ok(key in light, `missing light chart token: ${key}`);
  }
  const shared = ['--chart-grid', '--chart-axis', '--chart-neutral'];
  for (const key of shared) assert.ok(key in root, `missing chart token: ${key}`);
});

/* ---- 2. light/dark parity — both themes define the same triplet set -------- */

test('light and dark define an identical set of palette triplets', () => {
  const dk = Object.keys(dark)
    .filter(k => k.endsWith('-rgb'))
    .sort();
  const lt = Object.keys(light)
    .filter(k => k.endsWith('-rgb'))
    .sort();
  assert.deepEqual(lt, dk, 'light theme is missing/adding triplets vs dark');
});

test('light and dark define an identical set of chart tokens', () => {
  const dk = Object.keys(dark)
    .filter(k => k.startsWith('--chart-'))
    .sort();
  const lt = Object.keys(light)
    .filter(k => k.startsWith('--chart-'))
    .sort();
  assert.deepEqual(lt, dk, 'light theme is missing/adding chart tokens vs dark');
});

test('pro and pro-light define the same palette triplets as dark', () => {
  const dk = Object.keys(dark)
    .filter(k => k.endsWith('-rgb'))
    .sort();
  for (const [name, obj] of [
    ['pro', pro],
    ['pro-light', proLight],
  ]) {
    const keys = Object.keys(obj)
      .filter(k => k.endsWith('-rgb'))
      .sort();
    assert.deepEqual(keys, dk, `${name} theme is missing/adding triplets vs dark`);
  }
});

test('every triplet is three 0–255 integers', () => {
  for (const obj of [dark, light, pro, proLight]) {
    for (const [k, v] of Object.entries(obj)) {
      if (!k.endsWith('-rgb')) continue;
      const ch = v.split(/\s+/).map(Number);
      assert.equal(ch.length, 3, `${k} is not 3 channels: "${v}"`);
      for (const c of ch)
        assert.ok(Number.isInteger(c) && c >= 0 && c <= 255, `${k} bad channel ${c}`);
    }
  }
});

/* ---- 3. brand is the canonical purple in both themes ----------------------- */

test('brand stays #7B5CF5 (123 92 245) in both themes', () => {
  assert.deepEqual(triplet(dark, '--brand-rgb'), [123, 92, 245]);
  assert.deepEqual(triplet(light, '--brand-rgb'), [123, 92, 245]);
});

// Pro is monochrome on purpose: the brand is the ink. A colour that crept in here
// would be a second brand.
test('pro brand is white and its ground is black', () => {
  assert.deepEqual(triplet(pro, '--brand-rgb'), [255, 255, 255]);
  assert.deepEqual(triplet(pro, '--bg-rgb'), [0, 0, 0]);
  assert.deepEqual(triplet(pro, '--primary-fg-rgb'), [0, 0, 0]);
});

test('pro-light brand is black and its primary label is white', () => {
  assert.deepEqual(triplet(proLight, '--brand-rgb'), [10, 10, 10]);
  assert.deepEqual(triplet(proLight, '--ink-rgb'), [10, 10, 10]);
  assert.deepEqual(triplet(proLight, '--primary-fg-rgb'), [255, 255, 255]);
});

/* ---- 4. WCAG contrast on the text hierarchy, per theme --------------------- */

for (const [name, p] of [
  ['dark', dark],
  ['light', light],
  ['pro', pro],
  ['pro-light', proLight],
  ...palettes,
]) {
  const bg = triplet(p, '--bg-rgb');
  const card = triplet(p, '--card-rgb');
  const ink = triplet(p, '--ink-rgb');
  const brandInk = triplet(p, '--brand-ink-rgb');
  const brand = triplet(p, '--brand-rgb');
  const brandSolid = triplet(p, '--brand-solid-rgb');
  const brandTintInk = triplet(p, '--brand-tint-ink-rgb');
  const primaryFg = triplet(p, '--primary-fg-rgb');

  test(`[${name}] foreground ink on background ≥ 7:1`, () => {
    assert.ok(contrast(ink, bg) >= 7, `ink/bg = ${contrast(ink, bg).toFixed(2)}`);
  });

  test(`[${name}] ink-soft (0.65) on background ≥ 4.5:1 (AA normal)`, () => {
    const c = contrast(over(ink, bg, 0.65), bg);
    assert.ok(c >= 4.5, `ink-soft/bg = ${c.toFixed(2)}`);
  });

  test(`[${name}] ink-faint (0.5) on background ≥ 3:1 (AA large / UI)`, () => {
    const c = contrast(over(ink, bg, 0.5), bg);
    assert.ok(c >= 3, `ink-faint/bg = ${c.toFixed(2)}`);
  });

  test(`[${name}] brand-ink on card ≥ 4.5:1 (links, inline code)`, () => {
    const c = contrast(brandInk, card);
    assert.ok(c >= 4.5, `brand-ink/card = ${c.toFixed(2)}`);
  });

  // --brand-rgb as a swatch, border or icon colour, and behind large display text
  // only: as a UI surface it has to clear 3:1 (WCAG 1.4.11).
  test(`[${name}] brand-fill against the canvas >= 3:1 (component boundary)`, () => {
    const c = contrast(brand, bg);
    assert.ok(c >= 3, `brand/bg = ${c.toFixed(2)}`);
  });

  // The fill that actually carries white button labels. Those labels ship at
  // 12-16px semibold, which is not WCAG "large text" (24px, or 18.66px bold), so
  // 1.4.3 asks for 4.5:1 and the 1.4.11 3:1 threshold does not apply to them.
  // --brand-rgb measures 4.47:1 and cannot pass; --brand-solid-rgb is the fill.
  test(`[${name}] primary label on brand-solid >= 4.5:1 (AA normal, button labels)`, () => {
    const c = contrast(primaryFg, brandSolid);
    assert.ok(c >= 4.5, `primary-fg/brand-solid = ${c.toFixed(2)}`);
  });

  // The two must stay the same violet to the eye; a big drift means someone
  // repainted the brand through the back door.
  test(`[${name}] brand-solid stays within a hair of brand`, () => {
    const drift = Math.max(...brand.map((c, i) => Math.abs(c - brandSolid[i])));
    assert.ok(drift <= 16, `brand-solid drifted ${drift}/255 from brand`);
  });

  // The console rail is not a card: it is a translucent navy over a canvas that
  // carries brand-tinted "atmosphere" gradients, so a brand tint sitting inside
  // it composites over a darker, already-brand-tinted surface. Measuring
  // brand-tint-ink against a plain card passes and hides the real failure.
  const gridAlpha = name.endsWith('light') ? 0.05 : 0.045;
  const bloom = 0.16; // brightest atmosphere ellipse alpha, worst case
  const rail = over(
    triplet(p, '--navy-rgb'),
    over(brand, over(brand, triplet(p, '--bg-rgb'), gridAlpha), bloom),
    0.72
  );

  test(`[${name}] brand-tint-ink on the 0.18 avatar tint over the rail >= 4.5:1`, () => {
    const bg = over(brand, over(ink, rail, 0.04), 0.18);
    const c = contrast(brandTintInk, bg);
    assert.ok(c >= 4.5, `brand-tint-ink/avatar-tint = ${c.toFixed(2)}`);
  });

  test(`[${name}] brand-tint-ink on the stacked 0.20/0.14 nav pill tint over the rail >= 4.5:1`, () => {
    const bg = over(brand, over(brand, rail, 0.14), 0.2);
    const c = contrast(brandTintInk, bg);
    assert.ok(c >= 4.5, `brand-tint-ink/nav-pill-tint = ${c.toFixed(2)}`);
  });

  for (const key of ['--success-text', '--warning-text', '--info-text', '--danger-text']) {
    test(`[${name}] ${key} on background and card >= 4.5:1 (AA normal)`, () => {
      const text = hsl(p[key]);
      for (const [ground, rgb] of [
        ['background', bg],
        ['card', card],
      ]) {
        const c = contrast(text, rgb);
        assert.ok(c >= 4.5, `${key}/${ground} = ${c.toFixed(2)}`);
      }
    });
  }

  test(`[${name}] brand-tint-ink stays in the brand violet family`, () => {
    // 40, not a round large number: the real drift is 29/255 (light) and 0 (dark), and a
    // bound loose enough to admit anything would admit an off-hue colour. A magenta at
    // 90/255 drift passed the first version of this guard.
    const drift = Math.max(...brandTintInk.map((c, i) => Math.abs(c - brandInk[i])));
    assert.ok(drift <= 40, `brand-tint-ink drifted ${drift}/255 from brand-ink`);
  });
}

test('pro and pro-light carry their own complete chart block', () => {
  const keys = [
    '--chart-1',
    '--chart-2',
    '--chart-3',
    '--chart-4',
    '--chart-5',
    '--chart-6',
    '--chart-success',
    '--chart-warning',
    '--chart-info',
    '--chart-danger',
    '--chart-grid',
    '--chart-axis',
    '--chart-neutral',
  ];
  for (const [name, obj] of [
    ['pro', pro],
    ['pro-light', proLight],
  ])
    for (const key of keys) assert.ok(key in obj, `${name} lacks ${key}`);
  assert.equal(pro['--chart-1'], 'rgb(var(--ink-rgb))');
});

test('every palette repaints the full triplet set of its mode', () => {
  const dk = Object.keys(dark)
    .filter(k => k.endsWith('-rgb'))
    .sort();
  for (const [name, own] of paletteBlocks) {
    const keys = Object.keys(own)
      .filter(k => k.endsWith('-rgb'))
      .sort();
    assert.deepEqual(keys, dk, `${name} is missing/adding triplets vs dark`);
    for (const k of keys) {
      const ch = own[k].split(/\s+/).map(Number);
      assert.ok(ch.length === 3 && ch.every(c => Number.isInteger(c) && c >= 0 && c <= 255), `${name} ${k}`);
    }
  }
});

test('a palette names light or dark only, so Pro never takes it', () => {
  for (const m of stripped.matchAll(/([^{}]*)\{/g))
    if (m[1].includes('data-palette'))
      assert.match(m[1].trim(), /^:root\[data-palette="[a-z]+"\]\[data-theme="(light|dark)"\]$/);
});
