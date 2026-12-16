/**
 * Optimization progress (LaptopTopology, #233; built in #286; pan, zoom and the
 * lit line in #657), laid out: each start's Progress curve, its best Train
 * RMSE so far against CMA-ES evaluations, as the coordinator keeps it (at most
 * 64 points). Evaluations run across, Train RMSE runs down a log scale. At
 * home the chart shows every evaluation a start runs, and its gridlines
 * bracket every line drawn, on 1s and 3s as the board draws them; a view
 * (`View`) shows part of that, with the ticks that fall inside it. The
 * finished starts' lines share one faint path, the running ones' are cobalt
 * with a dot where each is so far, the canceled ones' are dashed, and the Best
 * start's is drawn over them all; a failed start's never counts, so it isn't
 * drawn. The band view draws the finished starts' median and their middle
 * 80 % instead. In a 1216 × 236 view box that stretches to its column, with
 * its labels laid over it in HTML, placed in % of its width.
 *
 * Pure: a view in, a layout out. The page keeps the view, and asks here which
 * start's line the pointer is on (`onlyInReach`) and how the lit and kept
 * starts' lines draw (`litOf`).
 */
import { whole } from "../../configs/words";
import type { FailedStarts, StartCurve } from "../../wire/types.gen";
import { rmse } from "../words";
import type { Stage } from "./words";

export const PROGRESS_WIDTH = 1216;
export const PROGRESS_HEIGHT = 236;
const X0 = 52;
const X1 = 1066;
const Y0 = 24;
const Y1 = 204;
/** The plot's corners in the view box: lines are drawn, and the pointer is read, inside them. */
export const PLOT = { left: X0, right: X1, top: Y0, bottom: Y1 };
/** Where the band's median and quantiles are read, across the evaluations. */
const SAMPLES = 120;
/** The deepest zoom: a 250th of what a start runs across (8 evaluations at least), and 0.3 % of RMSE from foot to top. */
const DEEPEST_ACROSS = 1 / 250;
const DEEPEST_UP = 0.003;

/** What the chart shows: evaluations `from`–`to` across, and ln(Train RMSE) from `foot` up to `top`. */
export interface View {
  from: number;
  to: number;
  foot: number;
  top: number;
}

export interface ProgressLabel {
  t: string;
  /** Where it's placed, in % of the chart's width. */
  left: string;
  top: number;
  /** Its anchor: from `left`, centered on it, or ending at it. */
  align?: "mid" | "end";
  kind: "name" | "y" | "x" | "best" | "median" | "lit";
}

/** Each starts' points, as drawn: x across the evaluations, y down the log scale. */
export type Drawn = { x: number; y: number }[];

/** A start's line in the view: what the pointer is read against, and what a lit line draws from. */
export interface ProgressLine {
  start: number;
  /** Its points from the one before the view to the one after it. */
  points: Drawn;
  /** Whether its last point is where the start ended, or is so far. */
  ends: boolean;
  /** Its Train RMSE there. */
  last: number;
  best: boolean;
}

export interface Progress {
  /** What's shown, and the home view it's a part of. */
  view: View;
  home: View;
  zoomed: boolean;
  /** The horizontal gridlines, one a tick. */
  grid: string;
  /** Every finished start's line but the Best start's. */
  done: string;
  /** Canceled starts' lines, to where each stopped. */
  stopped: string;
  /** Running starts' lines, so far, and the dot each ends with. */
  live: string;
  liveEnds: string;
  /** The finished starts' middle 80 % and median, in the band view. */
  band: string;
  median: string;
  best: string;
  bestEnd: { x: number; y: number } | null;
  /** Every start's line in the All starts view; none in the band view, which has no line to light. */
  lines: ProgressLine[];
  labels: ProgressLabel[];
  counts: { finished: number; running: number; canceled: number };
  aria: string;
}

const pct = (x: number) => `${((x / PROGRESS_WIDTH) * 100).toFixed(3)}%`;
const at = (n: number) => n.toFixed(1);
const pathOf = (line: Drawn) =>
  line.map((p, i) => `${i === 0 ? "M" : "L"}${at(p.x)} ${at(p.y)}`).join("");
const inPlot = (p: { x: number; y: number }) =>
  p.x >= X0 - 0.5 && p.x <= X1 + 0.5 && p.y >= Y0 - 0.5 && p.y <= Y1 + 0.5;

const drawable = (c: StartCurve) =>
  c.evaluations.length > 0 && ["finished", "running", "canceled"].includes(c.state);

/** `m × 10ᵈ` for each `m` of `steps`, over the decades around `lo`–`hi`. */
function decades(lo: number, hi: number, steps: number[]): number[] {
  const all: number[] = [];
  for (let d = Math.floor(Math.log10(lo)) - 1; d <= Math.ceil(Math.log10(hi)) + 1; d++) {
    for (const m of steps) all.push(Number((m * 10 ** d).toPrecision(6)));
  }
  return all;
}

/** `m × 10ᵈ` for each `m` of `steps`, from the one at or under `lo` to the one at or over `hi`. */
function bracket(lo: number, hi: number, steps: number[]): number[] {
  const all = decades(lo, hi, steps);
  const first = all.filter((v) => v <= lo).length - 1;
  const last = all.findIndex((v) => v >= hi);
  return all.slice(first, last + 1);
}

const STEPS = [
  [1, 3],
  [1, 2, 5],
  [1, 2, 3, 4, 5, 6, 7, 8, 9],
];

/** The home view's RMSE ticks, lowest first: 1s and 3s, or 1s, 2s and 5s over a narrow span, or whole decades over a wide one. */
function ticksFor(lo: number, hi: number): number[] {
  for (const steps of STEPS) {
    const ticks = bracket(lo, hi, steps);
    if (ticks.length > 7) return bracket(lo, hi, [1]);
    if (ticks.length >= 3) return ticks;
  }
  return bracket(lo, hi, STEPS[2]);
}

/** A tick's words: "1", "0.3", "0.05". */
function tickWords(v: number): string {
  return v >= 1 ? String(v) : v.toFixed(-Math.floor(Math.log10(v) + 1e-9));
}

/** A round step: 1, 2 or 5 × 10ᵈ, the largest at or under `raw`. */
function roundStep(raw: number): number {
  const decade = 10 ** Math.floor(Math.log10(raw));
  return [5, 2, 1].map((m) => m * decade).find((s) => s <= raw * (1 + 1e-9)) ?? decade;
}

/**
 * The RMSE ticks inside a zoomed view, lowest first, each with its words: by
 * home's rules while three of them fall inside, and once the view is too
 * narrow for that, round steps straight across it ("0.0415", "0.0420").
 */
function ticksInside(view: View): { v: number; t: string }[] {
  const [lo, hi] = [Math.exp(view.foot), Math.exp(view.top)];
  const inside = (x: number) => x >= lo * (1 - 1e-9) && x <= hi * (1 + 1e-9);
  const worded = (xs: number[]) => xs.map((v) => ({ v, t: tickWords(v) }));
  for (const steps of STEPS) {
    const ticks = decades(lo, hi, steps).filter(inside);
    if (ticks.length > 7 && steps === STEPS[0]) return worded(decades(lo, hi, [1]).filter(inside));
    if (ticks.length >= 3 && ticks.length <= 7) return worded(ticks);
  }
  const step = roundStep((hi - lo) / 3);
  const places = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const ticks: { v: number; t: string }[] = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi * (1 + 1e-9); i++) {
    ticks.push({ v: i * step, t: (i * step).toFixed(places) });
  }
  return ticks;
}

/** An evaluation count, short: "250k", "612.5k", "1.5 M". */
function short(n: number): string {
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toPrecision(5))} M`;
  if (n >= 1_000) return `${Number((n / 1_000).toPrecision(5))}k`;
  return String(n);
}

/** What each start runs, as the axis ends it: "1" " M", or its whole number. */
export function budgetParts(perStart: number): { n: string; unit: string } {
  return perStart >= 1_000_000 && perStart % 100_000 === 0
    ? { n: String(perStart / 1_000_000), unit: " M" }
    : { n: whole(perStart), unit: "" };
}

/** The evaluations axis's ticks inside a view: a round step near a quarter of what it shows. */
function evaluationTicks(view: View): number[] {
  const quarter = (view.to - view.from) / 4;
  const decade = 10 ** Math.floor(Math.log10(quarter));
  // A count of evaluations is whole, so its ticks are.
  const whole = (s: number) => s >= 1 && Number.isInteger(s);
  const step = [5, 2.5, 2, 1].map((m) => m * decade).find((s) => s <= quarter && whole(s)) ?? 1;
  const ticks: number[] = [];
  for (let i = Math.ceil(view.from / step - 1e-9); i * step <= view.to * (1 + 1e-9); i++) {
    ticks.push(i * step);
  }
  return ticks;
}

/** The value at `x` along a line, read straight between its points, or `undefined` before it begins. */
export function along(line: Drawn, x: number): number | undefined {
  if (line.length === 0 || x < line[0].x) return undefined;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (x <= b.x) return b.x === a.x ? b.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return line[line.length - 1].y;
}

/** The `f` quantile of sorted `xs`, read between its neighbors. */
export function quantile(xs: number[], f: number): number {
  const at = f * (xs.length - 1);
  const lo = Math.floor(at);
  return xs[lo] + (xs[Math.min(lo + 1, xs.length - 1)] - xs[lo]) * (at - lo);
}

/** Home: every evaluation a start runs, and the RMSE ticks that bracket every line drawn. */
function homeOf(curves: StartCurve[], perStart: number): { view: View; ticks: number[] } {
  // A loop, not a spread: thousands of starts' points outnumber what a call may take.
  let [lo, hi] = [Infinity, -Infinity];
  for (const c of curves) {
    if (!drawable(c)) continue;
    for (const v of c.train_rmse) {
      if (v > 0) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
    }
  }
  if (lo === Infinity) [lo, hi] = [0.01, 1];
  if (hi <= lo) [lo, hi] = [lo / 1.5, hi * 1.5];
  const ticks = ticksFor(lo, hi);
  return {
    view: { from: 0, to: perStart, foot: Math.log(ticks[0]), top: Math.log(ticks[ticks.length - 1]) },
    ticks,
  };
}

/** The home view of `curves`, each start running `perStart` evaluations. */
export const homeView = (curves: StartCurve[], perStart: number): View =>
  homeOf(curves, perStart).view;

export const sameView = (a: View, b: View) =>
  a.from === b.from && a.to === b.to && a.foot === b.foot && a.top === b.top;

/** The narrowest a view gets across and up, never wider than home. */
function deepest(home: View): { across: number; up: number } {
  const across = home.to - home.from;
  return {
    across: Math.min(across, Math.max(across * DEEPEST_ACROSS, 8)),
    up: Math.min(home.top - home.foot, DEEPEST_UP),
  };
}

/** A span of `size` from `from`, moved to sit inside `lo`–`hi`. */
function inside(from: number, size: number, lo: number, hi: number): [number, number] {
  const start = Math.min(Math.max(from, lo), hi - size);
  return [start, start + size];
}

/**
 * `view` held to home: no wider than it, no deeper than the deepest zoom, and
 * never past its first evaluation, what a start runs, or its RMSE ticks. A
 * view within a rounding of home is home itself.
 */
export function clampView(view: View, home: View): View {
  const [across, up] = [home.to - home.from, home.top - home.foot];
  const min = deepest(home);
  const w = Math.min(Math.max(view.to - view.from, min.across), across);
  const h = Math.min(Math.max(view.top - view.foot, min.up), up);
  const [from, to] = inside(view.from + (view.to - view.from - w) / 2, w, home.from, home.to);
  const [foot, top] = inside(view.foot + (view.top - view.foot - h) / 2, h, home.foot, home.top);
  const near = (a: number, b: number, span: number) => Math.abs(a - b) <= span * 1e-9;
  return near(from, home.from, across) &&
    near(to, home.to, across) &&
    near(foot, home.foot, up) &&
    near(top, home.top, up)
    ? home
    : { from, to, foot, top };
}

/**
 * `view` zoomed by `by` (under 1 zooms in) around a point of the plot, `x`
 * and `y` each 0–1 from its left and its top: what's under that point stays
 * under it, until home's edges hold the view.
 */
export function zoomView(view: View, home: View, point: { x: number; y: number }, by: number): View {
  const min = deepest(home);
  const w = Math.min(Math.max((view.to - view.from) * by, min.across), home.to - home.from);
  const h = Math.min(Math.max((view.top - view.foot) * by, min.up), home.top - home.foot);
  const e = view.from + point.x * (view.to - view.from);
  const l = view.top - point.y * (view.top - view.foot);
  return clampView(
    { from: e - point.x * w, to: e + (1 - point.x) * w, foot: l - (1 - point.y) * h, top: l + point.y * h },
    home,
  );
}

/** `view` moved with a drag of `dx`, `dy` of the plot's width and height: the lines follow the pointer, as far as home goes. */
export function panView(view: View, home: View, dx: number, dy: number): View {
  const [w, h] = [view.to - view.from, view.top - view.foot];
  const [from, to] = inside(view.from - dx * w, w, home.from, home.to);
  const [foot, top] = inside(view.foot + dy * h, h, home.foot, home.top);
  return clampView({ from, to, foot, top }, home);
}

/**
 * The one start whose line passes within `reach` px of the pointer `p`, or
 * `null` when none does, or when two or more do: a target that isn't one
 * line lights nothing, and zooming in is how the lines come apart. `lines`
 * are in the view box, `p` and `reach` in px, and `scale` is px per view box
 * unit each way, so the reach is the same at every zoom and width.
 */
export function onlyInReach(
  lines: ProgressLine[],
  p: { x: number; y: number },
  reach: number,
  scale: { x: number; y: number },
): number | null {
  let found: number | null = null;
  for (const line of lines) {
    const pts = line.points;
    let near = pts.length === 1 && distance(p, pts[0], pts[0], scale) <= reach;
    for (let i = 1; i < pts.length && !near; i++) {
      // A segment wholly to one side of the reach can't be in it.
      if (Math.max(pts[i - 1].x, pts[i].x) * scale.x < p.x - reach) continue;
      if (Math.min(pts[i - 1].x, pts[i].x) * scale.x > p.x + reach) break;
      near = distance(p, pts[i - 1], pts[i], scale) <= reach;
    }
    if (!near) continue;
    if (found !== null) return null;
    found = line.start;
  }
  return found;
}

/** How far `p` (px) is from the segment `a`–`b` (view box), in px. */
function distance(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
  scale: { x: number; y: number },
): number {
  const [ax, ay, bx, by] = [a.x * scale.x, a.y * scale.y, b.x * scale.x, b.y * scale.y];
  const [dx, dy] = [bx - ax, by - ay];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy) / len));
  return Math.hypot(p.x - (ax + t * dx), p.y - (ay + t * dy));
}

/**
 * The chart for `curves`, of the topology `name` whose Best start is `best`
 * (by Train RMSE), each start running `perStart` evaluations; its band view
 * with `band`; and `view` of it, home when there's none.
 */
export function progressOf(
  curves: StartCurve[],
  a: {
    best: { start: number; train: number } | null;
    perStart: number;
    band: boolean;
    name: string;
    view?: View;
  },
): Progress {
  const shown = curves.filter(drawable);
  const home = homeOf(curves, a.perStart);
  const view = a.view === undefined ? home.view : clampView(a.view, home.view);
  const zoomed = !sameView(view, home.view);
  const ticks = zoomed ? ticksInside(view) : home.ticks.map((v) => ({ v, t: tickWords(v) }));
  const X = (e: number) =>
    X0 + ((Math.min(e, a.perStart) - view.from) / (view.to - view.from)) * (X1 - X0);
  // An exact fit, at 0, sits at home's foot.
  const Y = (r: number) =>
    Y0 + ((view.top - Math.log(Math.max(r, home.ticks[0]))) / (view.top - view.foot)) * (Y1 - Y0);
  const rmseAt = (y: number) =>
    Math.exp(view.top - ((y - Y0) / (Y1 - Y0)) * (view.top - view.foot));
  // From the point before the view to the one after it: a line crosses the plot's edges, and no further.
  const lineOf = (c: StartCurve): { points: Drawn; ends: boolean } => {
    const es = c.evaluations;
    let first = 0;
    while (first < es.length - 1 && es[first + 1] < view.from) first++;
    let last = es.length - 1;
    while (last > first && es[last - 1] > view.to) last--;
    const points: Drawn = [];
    for (let i = first; i <= last; i++) points.push({ x: X(es[i]), y: Y(c.train_rmse[i]) });
    return { points, ends: last === es.length - 1 };
  };

  const isBest = (c: StartCurve) => a.best !== null && c.start === a.best.start;
  const finished = shown.filter((c) => c.state === "finished");
  const running = shown.filter((c) => c.state === "running");
  const canceled = shown.filter((c) => c.state === "canceled");
  const bestCurve = finished.find(isBest);
  const lines: (ProgressLine & { state: StartCurve["state"] })[] = shown.map((c) => ({
    start: c.start,
    state: c.state,
    ...lineOf(c),
    last: c.train_rmse[c.train_rmse.length - 1],
    best: c === bestCurve,
  }));
  const endOf = (l: ProgressLine) => {
    const end = l.points[l.points.length - 1];
    return l.ends && inPlot(end) ? end : null;
  };
  const bestLine = lines.find((l) => l.best);
  const bestEnd = bestLine === undefined ? null : endOf(bestLine);
  const bestExit = bestLine === undefined ? null : exitOf(bestLine);

  let liveEnds = "";
  for (const l of lines) {
    const end = l.state === "running" ? endOf(l) : null;
    if (end !== null) liveEnds += `M${at(end.x - 2)} ${at(end.y)}a2 2 0 1 0 4 0a2 2 0 1 0 -4 0`;
  }
  const joined = (keep: (l: (typeof lines)[number]) => boolean) =>
    lines
      .filter(keep)
      .map((l) => pathOf(l.points))
      .join("");

  const labels: ProgressLabel[] = [{ t: "Train RMSE (log)", left: "0%", top: 0, kind: "name" }];
  for (const tick of [...ticks].reverse()) {
    labels.push({ t: tick.t, left: pct(44), top: Y(tick.v) - 6.5, align: "end", kind: "y" });
  }
  const xs = evaluationTicks(view);
  if (view.to >= a.perStart) {
    // The axis ends at what each start runs, which names it.
    const ends = Math.abs(xs[xs.length - 1] - a.perStart) <= a.perStart * 1e-9;
    const exact =
      short(a.perStart) === `${budgetParts(a.perStart).n}${budgetParts(a.perStart).unit}`;
    for (const v of xs) {
      const last = ends && v === xs[xs.length - 1];
      if (last || (!ends && X(v) > X1 - 90)) continue;
      labels.push({
        t: short(v),
        left: pct(X(v)),
        top: 216,
        align: v === view.from ? undefined : "mid",
        kind: "x",
      });
    }
    labels.push({
      t: `${exact ? short(a.perStart) : whole(a.perStart)} evaluations`,
      left: pct(X1),
      top: 216,
      align: "end",
      kind: "x",
    });
  } else {
    // Short of it, the last tick names the axis.
    xs.forEach((v, i) => {
      const last = i === xs.length - 1;
      labels.push({
        t: last ? `${short(v)} evaluations` : short(v),
        left: pct(X(v)),
        top: 216,
        align: v === view.from ? undefined : last && X(v) > X1 - 60 ? "end" : "mid",
        kind: "x",
      });
    });
  }
  if (bestExit !== null && a.best !== null) {
    labels.push({
      t: `start ${a.best.start} · ${rmse(a.best.train)}`,
      left: pct(X1 + 8),
      top: bestExit.y - 7,
      kind: "best",
    });
  }

  let band = "";
  let median = "";
  if (a.band && finished.length > 0) {
    const drawn = lines.filter((l) => l.state === "finished").map((l) => l.points);
    const from = Math.max(X0, Math.min(...drawn.map((l) => l[0].x)));
    const up: string[] = [];
    const down: string[] = [];
    const mid: string[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const x = from + ((X1 - from) * i) / SAMPLES;
      // Each line is read where it's drawn, and its quantiles in RMSE, not on the log scale.
      const rs = drawn
        .map((l) => along(l, x))
        .filter((y): y is number => y !== undefined)
        .map(rmseAt)
        .sort((p, q) => p - q);
      if (rs.length === 0) continue;
      up.push(`${at(x)} ${at(Y(quantile(rs, 0.9)))}`);
      mid.push(`${at(x)} ${at(Y(quantile(rs, 0.5)))}`);
      down.push(`${at(x)} ${at(Y(quantile(rs, 0.1)))}`);
    }
    if (mid.length > 0) {
      band = `M${up.join("L")}L${down.reverse().join("L")}Z`;
      median = `M${mid.join("L")}`;
      const endY = Number(mid[mid.length - 1].split(" ")[1]);
      // Zoomed past it, the median leaves the plot with no label to follow it.
      if (endY >= Y0 && endY <= Y1) {
        const bestTop = bestExit === null ? undefined : bestExit.y - 7;
        let top = endY - 15;
        if (bestTop !== undefined && Math.abs(top - bestTop) < 16) top = bestTop - 16;
        labels.push({
          t: `median of ${finished.length} finished`,
          left: pct(X1 + 8),
          top,
          kind: "median",
        });
      }
    }
  }

  const kinds = [
    `${finished.length} finished`,
    ...(running.length > 0 ? [`${running.length} running`] : []),
    ...(canceled.length > 0 ? [`${canceled.length} canceled`] : []),
  ];
  return {
    view,
    home: home.view,
    zoomed,
    grid: ticks.map((tick) => `M${X0} ${at(Y(tick.v) + 0.5)}H${X1}`).join(""),
    done: a.band ? "" : joined((l) => l.state === "finished" && !l.best),
    stopped: a.band ? "" : joined((l) => l.state === "canceled"),
    live: a.band ? "" : joined((l) => l.state === "running"),
    liveEnds: a.band ? "" : liveEnds,
    band,
    median,
    best: bestLine === undefined ? "" : pathOf(bestLine.points),
    bestEnd,
    lines: a.band
      ? []
      : lines.map(({ start, points, ends, last, best }) => ({ start, points, ends, last, best })),
    labels,
    counts: { finished: finished.length, running: running.length, canceled: canceled.length },
    aria:
      `Train RMSE so far against evaluations for ${a.name}’s starts: ${kinds.join(", ")}.` +
      (bestCurve !== undefined && a.best !== null
        ? ` The best start, ${a.best.start}, ends at ${rmse(a.best.train)}.`
        : ""),
  };
}

/** Where a line's label goes, beside the plot: level with its end, or with where it leaves the view's right edge. */
function exitOf(line: ProgressLine): { x: number; y: number } | null {
  const end = line.points[line.points.length - 1];
  if (line.ends && end.x <= X1 + 0.5) return inPlot(end) ? end : null;
  const y = along(line.points, X1);
  return y !== undefined && y >= Y0 - 0.5 && y <= Y1 + 0.5 ? { x: X1, y } : null;
}

/** A lit or kept start's line, drawn over the rest. */
export interface LitLine {
  start: number;
  d: string;
  /** Where it ends, when that's in view; the Best start's has its own dot. */
  end: { x: number; y: number } | null;
  kept: boolean;
  best: boolean;
}

/**
 * How the lit start's line (the one the pointer or focus is on, here or on
 * its square or dot) and the kept start's (the one a click keeps lit) draw
 * over `p`: each line again in ink, the kept one last, and each one's start
 * and Train RMSE beside the plot as the Best start's is, moved clear of it
 * and of each other: `train` is a finished start's Train RMSE, and a start
 * without one says where its line is so far. The Best start keeps its own label.
 */
export function litOf(
  p: Progress,
  a: { lit: number | null; kept: number | null; train?: (start: number) => number | undefined },
): { lines: LitLine[]; labels: ProgressLabel[] } {
  const starts = [a.lit === a.kept ? null : a.lit, a.kept].filter((s) => s !== null);
  const lines: LitLine[] = [];
  const labels: ProgressLabel[] = [];
  const taken = p.labels.filter((l) => l.kind === "best").map((l) => l.top);
  for (const start of starts) {
    const line = p.lines.find((l) => l.start === start);
    if (line === undefined) continue;
    const end = line.points[line.points.length - 1];
    lines.push({
      start,
      d: pathOf(line.points),
      end: !line.best && line.ends && inPlot(end) ? end : null,
      kept: start === a.kept,
      best: line.best,
    });
    const exit = line.best ? null : exitOf(line);
    if (exit === null) continue;
    let top = exit.y - 7;
    for (const other of taken) {
      if (Math.abs(top - other) < 15) top = other + (top < other ? -15 : 15);
    }
    taken.push(top);
    labels.push({
      t: `start ${start} · ${rmse(a.train?.(start) ?? line.last)}`,
      left: pct(X1 + 8),
      top,
      kind: "lit",
    });
  }
  return { lines, labels };
}

/**
 * What Optimization progress says in place of its chart, by the topology's
 * stage; `undefined` once a start has a line to draw. `ended` counts the
 * starts that finished or were canceled, which their coordinator keeps a
 * curve for unless an older engine fit them; `queued` those waiting at the
 * scheduler.
 */
export function progressWords(
  stage: Stage,
  a: {
    starts: number;
    queued: number;
    ended: number;
    curves: StartCurve[];
    causes: FailedStarts[];
  },
): { lead: string; meta: string } | undefined {
  const drawn = a.curves.some(
    (c) => c.evaluations.length > 0 && ["finished", "running", "canceled"].includes(c.state),
  );
  if (drawn && stage !== "failed") return undefined;
  const n = whole(a.starts);
  switch (stage) {
    case "failed": {
      const logged = a.curves.some((c) => c.evaluations.length > 0);
      return !logged && a.causes.length === 1 && a.causes[0].cause === "error"
        ? {
            lead: `No start logged a point. All ${n} stopped with an error before their first generation.`,
            meta: "",
          }
        : {
            lead: "No start finished, so there’s nothing to show here.",
            meta: `All ${n} failed. Each one’s cause and log are below.`,
          };
    }
    case "queued":
    case "held":
      if (a.queued === a.starts) {
        return { lead: `Nothing has run yet. All ${n} starts are queued.`, meta: "" };
      }
      return { lead: "Nothing has run yet.", meta: "" };
    case "next":
    case "waiting":
      return { lead: "Nothing has run yet.", meta: "" };
    case "not fitted":
      return { lead: "Nothing has run yet.", meta: "Resume fits it with the rest of the run." };
    default:
      if (a.ended > 0) {
        return {
          lead: "These starts’ progress wasn’t kept.",
          meta: "The engine that fit them didn’t keep it.",
        };
      }
      if (stage === "unfinished") {
        return { lead: "Nothing has run yet.", meta: "Resume fits it with the rest of the run." };
      }
      return {
        lead: "No start has logged its first point yet.",
        meta: "Each start’s best so far draws here once it does.",
      };
  }
}
