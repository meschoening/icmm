/**
 * The tokens' contrast (#685, LaptopStyles' Color and Contrast sections):
 * both themes' values as `tokens.css` sets them, each pair held to a floor,
 * and the WCAG ratio and CIE L* they're measured in. `tokens.test.ts` fails
 * when a pair drops under its floor; the proto harness's `/components` sheet
 * draws every token and pair from the same values.
 */

/** An sRGB color, each channel 0–255. */
export type Rgb = readonly [number, number, number];

/** A theme's tokens by name without the `--` ("bg", "ink-2"), each resolved to a color. */
export type Tokens = Readonly<Record<string, Rgb>>;

export type Theme = "light" | "dark";

/**
 * A field's placeholder (#685): `--ink-3` toward the page, as `.input::placeholder`
 * in `controls.css` writes it (the test holds the two equal). ⌘K's keeps `--ink-3`.
 */
export const PLACEHOLDER = "color-mix(in srgb, var(--ink-3) 85%, var(--bg))";

/** How the sheet draws a pair's sample: an outline, a fill, or words. */
export type Sample = "edge" | "fill" | "text";

export interface Pair {
  /** A token's name, or "placeholder" for `PLACEHOLDER`. */
  readonly fg: string;
  readonly bg: string;
  /** The lowest WCAG contrast ratio it may have, in each theme. */
  readonly floor: number;
  readonly sample: Sample;
  /** What the pair draws, as the canvas's Contrast section says it. */
  readonly use: string;
}

/** LaptopStyles' Contrast section, in its order: every pair and its floor, in both themes. */
export const PAIRS: readonly Pair[] = [
  {
    fg: "line",
    bg: "surface",
    floor: 1.5,
    sample: "edge",
    use: "dividers, card and table rules",
  },
  {
    fg: "line",
    bg: "bg",
    floor: 1.5,
    sample: "edge",
    use: "the same, on the page",
  },
  {
    fg: "line-2",
    bg: "surface",
    floor: 2,
    sample: "edge",
    use: "button outlines, stronger rules",
  },
  {
    fg: "line-2",
    bg: "bg",
    floor: 2,
    sample: "edge",
    use: "the same, on the page",
  },
  {
    fg: "control",
    bg: "surface",
    floor: 3,
    sample: "edge",
    use: "field, chip, checkbox and radio edges",
  },
  {
    fg: "control",
    bg: "ground",
    floor: 3,
    sample: "edge",
    use: "the same, on a ground fill",
  },
  {
    fg: "track",
    bg: "bg",
    floor: 1.3,
    sample: "fill",
    use: "bar and slider tracks",
  },
  {
    fg: "ground",
    bg: "bg",
    floor: 1.1,
    sample: "fill",
    use: "hover, selected rows, recessed fills",
  },
  {
    fg: "ground",
    bg: "surface",
    floor: 1.1,
    sample: "fill",
    use: "the same, beside a card or control",
  },
  {
    fg: "cobalt-soft",
    bg: "bg",
    floor: 1.15,
    sample: "fill",
    use: "selected and cobalt tints",
  },
  { fg: "red-soft", bg: "bg", floor: 1.15, sample: "fill", use: "error tints" },
  {
    fg: "cobalt-mid",
    bg: "bg",
    floor: 3,
    sample: "fill",
    use: "the running part of a bar",
  },
  { fg: "ink", bg: "ground", floor: 7, sample: "text", use: "text" },
  {
    fg: "ink-2",
    bg: "ground",
    floor: 7,
    sample: "text",
    use: "secondary text, section heads",
  },
  {
    fg: "ink-3",
    bg: "ground",
    floor: 5.5,
    sample: "text",
    use: "column heads, small labels, hints",
  },
  {
    fg: "ink-3",
    bg: "bg",
    floor: 5.5,
    sample: "text",
    use: "the same, on the page",
  },
  {
    fg: "ink-4",
    bg: "ground",
    floor: 3,
    sample: "text",
    use: "the words of a control that can’t be used",
  },
  {
    fg: "placeholder",
    bg: "surface",
    floor: 4.5,
    sample: "text",
    use: "a field’s placeholder · ink-3 at 85 % over bg",
  },
  {
    fg: "cobalt",
    bg: "ground",
    floor: 4.5,
    sample: "text",
    use: "live numbers, links in cobalt",
  },
  {
    fg: "cobalt",
    bg: "cobalt-soft",
    floor: 4.5,
    sample: "text",
    use: "the same, on a cobalt tint",
  },
  { fg: "red", bg: "ground", floor: 4.5, sample: "text", use: "errors" },
  {
    fg: "red",
    bg: "red-soft",
    floor: 4.5,
    sample: "text",
    use: "the same, on an error tint",
  },
];

/**
 * Old ADR-0025: a status glyph's color stands ΔL* ≥ 3.5 from every fill it sits on, so it
 * reads by lightness as well as hue; and a drawing that breaks a rule (#222) marks its part in
 * `--red` against the rest in `--dim`.
 */
export const STATUS_DELTA_L = 3.5;
export const STATUS_GLYPHS = ["cobalt", "cobalt-mid", "ink-2", "ink-3", "red"] as const;
export const STATUS_GROUNDS = ["bg", "surface", "ground"] as const;
export const MARKED_PAIRS = [["red", "dim"]] as const;

// ── parsing ──────────────────────────────────────────────────────────────────

/** Each `--name: value;` in the first rule `selector` opens, comments dropped. */
function declarations(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const at = bare.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`tokens.css has no rule for ${selector}`);
  const body = bare.slice(bare.indexOf("{", at) + 1, bare.indexOf("}", at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const channels = (f: (i: 0 | 1 | 2) => number): Rgb => [f(0), f(1), f(2)];

const hex = (h: string): Rgb => {
  const s = h.length === 4 ? [...h.slice(1)].map((c) => c + c).join("") : h.slice(1);
  return channels((i) => parseInt(s.slice(2 * i, 2 * i + 2), 16));
};

/**
 * `a` at `p` (0–1) over `b`, per channel in sRGB, as `color-mix(in srgb, …)` mixes, rounded
 * to the 8 bits a screen draws it in (as the canvas measures it).
 */
export const mix = (a: Rgb, b: Rgb, p: number): Rgb =>
  channels((i) => Math.round(a[i] * p + b[i] * (1 - p)));

/**
 * `value` as a color, its `var()`s looked up in `raw`; `null` for what isn't one
 * (a font list, a translucent shadow).
 */
function resolve(value: string, raw: Record<string, string>, seen: string[] = []): Rgb | null {
  const v = value.trim();
  if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(v)) return hex(v);
  const ref = /^var\(--([\w-]+)\)$/.exec(v);
  if (ref) {
    const name = ref[1];
    if (seen.includes(name) || raw[name] === undefined) return null;
    return resolve(raw[name], raw, [...seen, name]);
  }
  const m = /^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*(.+)\)$/.exec(v);
  if (m) {
    const a = resolve(m[1], raw, seen);
    const b = resolve(m[3], raw, seen);
    return a && b ? mix(a, b, Number(m[2]) / 100) : null;
  }
  return null;
}

/**
 * Both themes' tokens from `tokens.css`'s text: `:root`'s, then dark's over them, each
 * resolved in its own theme (a `var()` takes the theme's value, as on `<html>`), plus
 * "placeholder", which `PLACEHOLDER` derives.
 */
export function themesOf(css: string): Record<Theme, Tokens> {
  const light = declarations(css, ":root");
  const dark = { ...light, ...declarations(css, ':root[data-theme="dark"]') };
  const theme = (raw: Record<string, string>): Tokens => {
    const out: Record<string, Rgb> = {};
    for (const [name, value] of Object.entries({
      ...raw,
      placeholder: PLACEHOLDER,
    })) {
      const c = resolve(value, raw);
      if (c) out[name] = c;
    }
    return out;
  };
  return { light: theme(light), dark: theme(dark) };
}

// ── measures ─────────────────────────────────────────────────────────────────

const linear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG 2's relative luminance. */
export const luminance = ([r, g, b]: Rgb) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** WCAG 2's contrast ratio, 1–21. */
export function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** CIE L*, 0–100 (D65). */
export function lightness(c: Rgb): number {
  const y = luminance(c);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (y * 24389) / 27;
}

/** `#rrggbb`, each channel rounded. */
export const hexOf = (c: Rgb) =>
  "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
