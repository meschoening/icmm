/**
 * Where Dataset detail's Protocol chart (`SweepsChart`) draws a protocol's
 * sweeps, and the sweep the pointer over it picks (#721): with a swept
 * voltage, the one nearest the pointer's height; with a swept duration, the
 * one whose swept step ends nearest the pointer's time. The first swept step
 * decides.
 */
import type { Protocol } from "../../wire/types.gen";
import { swept } from "./words";

/** The chart's axes: its voltage range, the holding before the first step, and its length. */
export interface SweepFrame {
  vmin: number;
  vmax: number;
  /** How long every sweep holds before its first step, in ms. */
  pre: number;
  /** The time axis's end, in ms. */
  tmax: number;
}

/** The axes `SweepsChart` draws `sweeps`, each sweep's x, on. */
export function sweepFrame(protocol: Protocol, sweeps: number[]): SweepFrame {
  const { holding_mV: holding, steps } = protocol;
  const voltages = [
    holding,
    ...steps.flatMap((s) => (s.voltage_mV === "swept" ? sweeps : [s.voltage_mV])),
  ];
  const vmin = Math.min(-130, Math.min(...voltages) - 10);
  const vmax = Math.max(55, Math.max(...voltages) + 10);
  const dmax = Math.max(0, ...sweeps);
  const total = steps.reduce((t, s) => t + (s.duration_ms === "swept" ? dmax : s.duration_ms), 0);
  const pre = total * 0.1;
  return { vmin, vmax, pre, tmax: total + 2 * pre || 1 };
}

/** Whether the pointer has a sweep to choose: more than one, and a swept step that tells them apart. */
export function picksSweep(protocol: Protocol, sweeps: number[]): boolean {
  return sweeps.length > 1 && swept(protocol) !== null;
}

/**
 * The sweep the pointer at `at` picks, as an index into `sweeps`, or
 * undefined when there's nothing to choose: one sweep, or no swept step.
 * `at` is the pointer's place in the plot, as fractions of its width and
 * height from its top left.
 */
export function nearestSweep(
  protocol: Protocol,
  sweeps: number[],
  at: { x: number; y: number },
): number | undefined {
  const step = swept(protocol);
  if (step === null || sweeps.length < 2) return undefined;
  const { vmin, vmax, pre, tmax } = sweepFrame(protocol, sweeps);
  let place: (x: number) => number;
  let pointer: number;
  if (step.quantity === "voltage") {
    place = (x) => x;
    pointer = vmax - at.y * (vmax - vmin);
  } else {
    // When sweep x's swept step ends: every swept duration in it lasts x.
    const before = protocol.steps.slice(0, step.index + 1);
    place = (x) =>
      pre + before.reduce((t, s) => t + (s.duration_ms === "swept" ? x : s.duration_ms), 0);
    pointer = at.x * tmax;
  }
  let best = 0;
  sweeps.forEach((x, i) => {
    if (Math.abs(place(x) - pointer) < Math.abs(place(sweeps[best]) - pointer)) best = i;
  });
  return best;
}
