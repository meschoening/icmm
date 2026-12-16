/**
 * Topology's Optimization progress (LaptopTopology, #233; built in #286):
 * each start's best Train RMSE so far against CMA-ES evaluations, from the
 * Progress curves its run's coordinator keeps (`topology_progress`), as All
 * starts or as the finished starts' Median · 10–90 %. Until a start has a
 * line to draw, it says why by the topology's stage.
 *
 * The chart zooms and pans (#657): a pinch, or a scroll with ⌘ or Ctrl held,
 * zooms around the pointer, a drag pans, and Reset view goes home; `+`, `−`,
 * `0` and the arrow keys do the same from the keyboard. In All starts, the
 * one line under the pointer lights with its square and its dot, and a click
 * keeps it lit, through any zoom, until a click away or Escape; while one is
 * kept, Open start opens it. Where two or more lines are under the pointer
 * nothing lights: zooming in is how they come apart.
 */
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { platformOf } from "../../shell/systemMenus";
import { evaluationsPerStart } from "../../submit/estimate";
import { useBlocker } from "../../ui/blocker";
import type { FailedStarts, Run, StartCurve, StartSummary, Topology } from "../../wire/types.gen";
import {
  litOf,
  onlyInReach,
  panView,
  PLOT,
  PROGRESS_HEIGHT,
  PROGRESS_WIDTH,
  progressOf,
  progressWords,
  zoomView,
  type Progress,
  type View,
} from "./progress";
import { segmentOf } from "./queries";
import type { Stage } from "./words";

/** The starts lit across the page: a start's square, its dot and its line light together (#359, #657). */
export interface Lit {
  /** The start the pointer or focus is on, if any. */
  start: number | null;
  /** The start a click on its line keeps lit, until a click away or Escape. */
  kept: number | null;
  set: (start: number | null) => void;
  keep: (start: number | null) => void;
}

const drawable = (c: StartCurve) => c.evaluations.length > 0;

/** How near a line the pointer lights it, in px, at every zoom. */
const REACH = 5;
/** A press that moves this far, in px, is a drag: it pans, and keeps nothing. */
const DRAG = 4;
/** One press of `+` or `−`, and of an arrow key, as a share of the view. */
const KEY_ZOOM = 1.5;
const KEY_PAN = 0.15;

export function OptimizationProgress({
  run,
  topology: t,
  starts,
  curves,
  stage,
  causes,
  lit,
}: {
  run: Run;
  topology: Topology;
  starts: StartSummary[];
  curves: StartCurve[];
  stage: Stage;
  causes: FailedStarts[];
  lit: Lit;
}) {
  const [band, setBand] = useState(false);
  // What the chart shows, or `undefined` at home: home follows the lines as they arrive, a view stays.
  const [view, setView] = useState<View>();
  const section = useRef<HTMLElement>(null);
  const search = run.settings?.search;
  // Without its settings, a start runs as far as the furthest line goes.
  const perStart =
    search === undefined
      ? Math.max(1, ...curves.map((c) => c.evaluations[c.evaluations.length - 1] ?? 0))
      : evaluationsPerStart(search.evaluation_budget, search.population);
  const words = progressWords(stage, {
    starts: t.starts,
    queued: t.starts_queued,
    ended: starts.filter((s) => s.state === "finished" || s.state === "canceled").length,
    curves,
    causes,
  });
  const finished = curves.filter((c) => c.state === "finished" && drawable(c)).length;
  const toggles = words === undefined && finished > 0;
  const banded = toggles && band;
  const best = useMemo(
    () =>
      t.best === null || t.best.train_rmse === null
        ? null
        : { start: t.best.start, train: t.best.train_rmse },
    [t.best],
  );
  const name = `#${run.id}/${segmentOf(t)}`;
  const p = useMemo(
    () => progressOf(curves, { best, perStart, band: banded, name, view }),
    [curves, best, perStart, banded, name, view],
  );
  const reset = useBlocker(p.zoomed ? undefined : "Nothing to reset yet.");
  // The kept start, while it has a line here: the band view has none.
  const kept = words === undefined && p.lines.some((l) => l.start === lit.kept) ? lit.kept : null;
  const switchTo = (to: boolean) => {
    setBand(to);
    setView(undefined);
  };

  // A click away from the chart, or Escape, lets the kept start go.
  const { kept: keeping, keep } = lit;
  useEffect(() => {
    if (keeping === null) return;
    const click = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !section.current?.contains(e.target)) keep(null);
    };
    const key = (e: KeyboardEvent) => {
      // A dialog's Escape is its own.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[aria-modal=true]") === null) keep(null);
    };
    document.addEventListener("click", click);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      window.removeEventListener("keydown", key);
    };
  }, [keeping, keep]);

  return (
    <section className="topo-progress" ref={section}>
      <div className="topo-h topo-progress-h">
        <h2 className="label">Optimization progress</h2>
        <span className="topo-hint">best train RMSE so far against CMA-ES evaluations</span>
        {words === undefined && (
          <div className="topo-progress-tools">
            {kept !== null && (
              <Link
                to="/runs/$id/$topology/$start"
                params={{ id: String(run.id), topology: segmentOf(t), start: String(kept) }}
                className="btn btn-sm"
              >
                Open start {kept}
              </Link>
            )}
            <button
              type="button"
              className="btn btn-sm"
              {...reset.props}
              onClick={(e) => {
                reset.props.onClick(e);
                if (p.zoomed) setView(undefined);
              }}
            >
              Reset view
            </button>
            {reset.bubble}
            {toggles && (
              <div className="seg" role="group" aria-label="Progress view">
                <button type="button" aria-pressed={!band} onClick={() => switchTo(false)}>
                  All starts
                </button>
                <button type="button" aria-pressed={band} onClick={() => switchTo(true)}>
                  Median · 10–90 %
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {words === undefined ? (
        <ProgressChart p={p} band={banded} lit={lit} starts={starts} setView={setView} />
      ) : (
        <div className="chart-empty topo-empty topo-progress-empty">
          <p>{words.lead}</p>
          {words.meta !== "" && <p className="meta">{words.meta}</p>}
        </div>
      )}
    </section>
  );
}

/** The key that zooms with a scroll, as this computer names it. */
const zoomKey = () => (platformOf(navigator.userAgent) === "macos" ? "⌘" : "Ctrl");

function ProgressChart({
  p,
  band,
  lit,
  starts,
  setView,
}: {
  p: Progress;
  band: boolean;
  lit: Lit;
  starts: StartSummary[];
  setView: (view: View | undefined) => void;
}) {
  const chart = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  /** The start whose line the pointer is on, alone. */
  const [over, setOver] = useState<number | null>(null);
  const [panning, setPanning] = useState(false);
  /** A press on the plot: where, on what, and whether it has become a drag. */
  const press = useRef<{ x: number; y: number; view: View; over: number | null; moved: boolean }>(
    null,
  );
  // A finished start's label says its Train RMSE as its square and its dot do.
  const marked = litOf(p, {
    lit: lit.start,
    kept: lit.kept,
    train: (n) => starts.find((s) => s.start === n && s.state === "finished")?.train_rmse ?? undefined,
  });
  const go = (view: View) => setView(view === p.home ? undefined : view);

  /** Where a pointer is: in px from the chart's corner, as a point of the plot (0–1 each way), and the plot's size in px. */
  const where = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    const scale = { x: r.width / PROGRESS_WIDTH, y: r.height / PROGRESS_HEIGHT };
    const px = { x: e.clientX - r.left, y: e.clientY - r.top };
    const plot = { w: (PLOT.right - PLOT.left) * scale.x, h: (PLOT.bottom - PLOT.top) * scale.y };
    const point = {
      x: (px.x - PLOT.left * scale.x) / plot.w,
      y: (px.y - PLOT.top * scale.y) / plot.h,
    };
    const inside = point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
    return { px, scale, plot, point, inside };
  };

  // The wheel and the pinch read the latest view without listening again.
  const now = useRef({ p, go });
  useEffect(() => {
    now.current = { p, go };
  });
  useEffect(() => {
    const el = chart.current;
    if (el === null) return;
    // Listened for here, not through React: a wheel that zooms has to stop the page's own.
    const wheel = (e: WheelEvent) => {
      // A plain scroll is the page's. A trackpad's pinch arrives as a wheel with Ctrl held.
      if (!e.ctrlKey && !e.metaKey) return;
      const at = where(e);
      if (!at.inside) return;
      e.preventDefault();
      const { p, go } = now.current;
      const lines = e.deltaMode === 1 ? 16 : 1;
      go(zoomView(p.view, p.home, at.point, Math.exp(e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0025))));
    };
    // WebKit (macOS's WebView) sends a pinch as gesture events instead, with its scale since it began.
    let from: View | null = null;
    const gestureStart = (e: Event) => {
      e.preventDefault();
      from = now.current.p.view;
    };
    const gestureChange = (e: Event) => {
      e.preventDefault();
      if (from === null) return;
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      const at = where(g);
      const { p, go } = now.current;
      go(zoomView(from, p.home, at.inside ? at.point : { x: 0.5, y: 0.5 }, 1 / g.scale));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", gestureStart);
    el.addEventListener("gesturechange", gestureChange);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gestureStart);
      el.removeEventListener("gesturechange", gestureChange);
    };
  }, []);

  /** Lights the start whose line the pointer is on, and its square and dot with it. */
  const light = (start: number | null) => {
    if (start === over) return;
    setOver(start);
    lit.set(start);
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const at = where(e);
    if (e.button !== 0 || !at.inside) return;
    press.current = { x: e.clientX, y: e.clientY, view: p.view, over, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const at = where(e);
    const pressed = press.current;
    if (pressed !== null) {
      const [dx, dy] = [e.clientX - pressed.x, e.clientY - pressed.y];
      if (!pressed.moved && Math.hypot(dx, dy) < DRAG) return;
      pressed.moved = true;
      setPanning(true);
      light(null);
      go(panView(pressed.view, p.home, dx / at.plot.w, dy / at.plot.h));
      return;
    }
    light(at.inside ? onlyInReach(p.lines, at.px, REACH, at.scale) : null);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pressed = press.current;
    press.current = null;
    if (pressed === null) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setPanning(false);
    // A click on a line keeps it lit; a click on anything else in the plot lets it go. A drag does neither.
    if (!pressed.moved && !band) lit.keep(pressed.over);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const center = { x: 0.5, y: 0.5 };
    const keys: Record<string, () => View> = {
      "+": () => zoomView(p.view, p.home, center, 1 / KEY_ZOOM),
      "=": () => zoomView(p.view, p.home, center, 1 / KEY_ZOOM),
      "-": () => zoomView(p.view, p.home, center, KEY_ZOOM),
      "−": () => zoomView(p.view, p.home, center, KEY_ZOOM),
      "0": () => p.home,
      ArrowLeft: () => panView(p.view, p.home, KEY_PAN, 0),
      ArrowRight: () => panView(p.view, p.home, -KEY_PAN, 0),
      ArrowUp: () => panView(p.view, p.home, 0, KEY_PAN),
      ArrowDown: () => panView(p.view, p.home, 0, -KEY_PAN),
    };
    const act = keys[e.key];
    // At home an arrow has nowhere to go, so it scrolls the page as ever.
    if (act === undefined || (e.key.startsWith("Arrow") && !p.zoomed)) return;
    e.preventDefault();
    go(act());
  };

  const classes = [
    "topo-prog",
    marked.lines.length > 0 && "is-lit",
    over !== null && "is-over",
    panning && "is-panning",
  ];
  return (
    <>
      <div
        ref={chart}
        className={classes.filter(Boolean).join(" ")}
        role="group"
        aria-label="Optimization progress chart"
        aria-describedby="topo-prog-keys"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          if (press.current === null) light(null);
        }}
        onKeyDown={onKeyDown}
      >
        <svg
          ref={svg}
          width="100%"
          height={PROGRESS_HEIGHT}
          viewBox={`0 0 ${PROGRESS_WIDTH} ${PROGRESS_HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={p.aria}
        >
          <defs>
            {/* A line leaves the plot at its edges; its stroke's own width stays whole at them. */}
            <clipPath id="topo-prog-clip">
              <rect
                x={PLOT.left - 1}
                y={PLOT.top - 2}
                width={PLOT.right - PLOT.left + 2}
                height={PLOT.bottom - PLOT.top + 4}
              />
            </clipPath>
          </defs>
          <path className="topo-prog-grid" d={p.grid} />
          {p.zoomed && (
            <rect
              className="topo-prog-frame"
              x={PLOT.left}
              y={PLOT.top}
              width={PLOT.right - PLOT.left}
              height={PLOT.bottom - PLOT.top}
            />
          )}
          <g clipPath="url(#topo-prog-clip)">
            {band ? (
              <>
                <path className="topo-prog-band" d={p.band} />
                <path className="topo-prog-median" d={p.median} />
              </>
            ) : (
              <>
                <path className="topo-prog-done" d={p.done} />
                <path className="topo-prog-stopped" d={p.stopped} />
                <path className="topo-prog-live" d={p.live} />
              </>
            )}
            <path className="topo-prog-best" d={p.best} />
            {marked.lines.map((l) => (
              <g key={l.start} data-start={l.start}>
                <path className="topo-prog-halo" d={l.d} />
                <path
                  className={["topo-prog-lit", l.best && "best", l.kept && "kept"]
                    .filter(Boolean)
                    .join(" ")}
                  d={l.d}
                />
              </g>
            ))}
          </g>
          {!band && <path className="topo-prog-end" d={p.liveEnds} />}
          {p.bestEnd !== null && (
            <circle className="topo-prog-bestend" cx={p.bestEnd.x} cy={p.bestEnd.y} r="3.5" />
          )}
          {marked.lines.map(
            (l) =>
              l.end !== null && (
                <circle key={l.start} className="topo-prog-litend" cx={l.end.x} cy={l.end.y} r="3" />
              ),
          )}
        </svg>
        {[...p.labels, ...marked.labels].map((l) => (
          <span
            key={`${l.kind} ${l.t}`}
            className={`topo-tlab topo-plab-${l.kind}${l.align ? ` ${l.align}` : ""}`}
            style={{ left: l.left, top: l.top }}
            aria-hidden="true"
          >
            {l.t}
          </span>
        ))}
      </div>
      <div className="topo-prog-foot">
        <div className="topo-dotkey topo-prog-key" aria-hidden="true">
          {p.best !== "" && (
            <span>
              <span className="topo-key-line best" />
              best start
            </span>
          )}
          {band ? (
            <span>
              <span className="topo-key-line band" />
              middle 80 % of finished starts
            </span>
          ) : (
            <>
              {p.counts.finished > 0 && (
                <span>
                  <span className="topo-key-line" />
                  <span>
                    finished · <span className="n">{p.counts.finished}</span>
                  </span>
                </span>
              )}
              {p.counts.running > 0 && (
                <span>
                  <span className="topo-key-line live" />
                  <span>
                    running, so far · <span className="n">{p.counts.running}</span>
                  </span>
                </span>
              )}
              {p.counts.canceled > 0 && (
                <span>
                  <span className="topo-key-line stopped" />
                  <span>
                    canceled, where they stopped · <span className="n">{p.counts.canceled}</span> ·
                    not counted
                  </span>
                </span>
              )}
            </>
          )}
        </div>
        <p className="topo-prog-how">
          pinch or {zoomKey()} scroll to zoom · drag to pan
          {!band && " · click a line to keep it highlighted"}
        </p>
        <p className="sr-only" id="topo-prog-keys">
          With the chart focused, + and − zoom, the arrow keys move the view, and 0 resets it.
        </p>
      </div>
    </>
  );
}
