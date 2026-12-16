/**
 * Making protocols' points on this computer's engine (ADR-0013): each
 * protocol whose measured points or live interpolation settings changed is
 * interpolated afresh and its split proposed again (`regenerate_dataset`,
 * ADR-0011), and Redraw proposes one protocol's split again
 * (`propose_split`), each at the protocol's own validation share (#166).
 * One whose held range alone moved, as when Normalize is turned off, is
 * interpolated again and keeps its marks (#683). What's made goes to the
 * caller, who keeps it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { commands } from "../wire/api.gen";
import type { Protocol, WireError } from "../wire/types.gen";
import { markedAs, rangeKeyOf, type Made } from "./points";

/**
 * A protocol to make: its measured points and interpolation settings, keyed
 * as `keyOf` keys them. The range its points are held to is its protocol's
 * (`rangeKeyOf`).
 */
export interface ToMake {
  id: string;
  key: string;
  protocol: Protocol;
}

export interface Making {
  /** The protocols whose points are being made. */
  pending: ReadonlySet<string>;
  /**
   * The protocols the engine couldn't make, with what it said. An `invalid`
   * answer's issues are `validate_dataset`'s too, so they show there.
   */
  failed: ReadonlyMap<string, Partial<WireError>>;
  /** Tries a failed protocol again. */
  retry: (id: string) => void;
}

/**
 * Makes each of `wanted` whose `made` is for another key or range, one call
 * each. A protocol back at the key and range of its `kept` points, as saved,
 * gets them back with their marks rather than a fresh proposal. One made
 * again, or given back, for a change to its range alone keeps the marks it has.
 */
export function useMaking(
  dataset: string,
  wanted: ToMake[],
  made: Readonly<Record<string, Made | undefined>>,
  onMade: (id: string, made: Made) => void,
  kept: Readonly<Record<string, Made | undefined>> = {},
): Making {
  /** The key and range each protocol is being made for (`aim`). */
  const flying = useRef(new Map<string, string>());
  const [failed, setFailed] = useState(
    () => new Map<string, { key: string; error: Partial<WireError> }>(),
  );
  const latest = useRef(new Map<string, string>());
  const onMadeRef = useRef(onMade);
  const madeRef = useRef(made);
  useEffect(() => {
    onMadeRef.current = onMade;
    madeRef.current = made;
  });
  /** What a protocol is made for: its key, and the range its points are held to. */
  const aim = (w: ToMake) => JSON.stringify([w.key, rangeKeyOf(w.protocol)]);
  const aimOf = (m: Made | undefined) =>
    m === undefined ? undefined : JSON.stringify([m.key, m.range]);
  // A protocol is being made while what's made is for another aim, and the engine hasn't failed it.
  const due = wanted.filter(
    (w) => aimOf(made[w.id]) !== aim(w) && failed.get(w.id)?.key !== aim(w),
  );
  const pending: ReadonlySet<string> = new Set(due.map((w) => w.id));
  const signature = JSON.stringify(due.map((w) => [w.id, aim(w)]));
  useEffect(() => {
    latest.current = new Map(wanted.map((w) => [w.id, aim(w)]));
    for (const w of due) {
      const to = aim(w);
      const back = kept[w.id];
      if (aimOf(back) === to) {
        // Whatever was being made for another aim is moot now.
        flying.current.delete(w.id);
        onMadeRef.current(w.id, remarked(back!, madeRef.current[w.id]));
        continue;
      }
      if (flying.current.get(w.id) === to) continue;
      flying.current.set(w.id, to);
      const settle = () => {
        if (flying.current.get(w.id) === to) flying.current.delete(w.id);
      };
      commands
        .regenerate_dataset({ before: null, after: { name: dataset, protocols: [w.protocol] } })
        .then((answer) => {
          if (latest.current.get(w.id) === to) {
            const fresh: Made = {
              key: w.key,
              range: rangeKeyOf(w.protocol),
              held: answer.held[0],
              interpolation: w.protocol.interpolation,
              share: w.protocol.validation_share,
              points: answer.content.protocols[0].points,
            };
            onMadeRef.current(w.id, remarked(fresh, madeRef.current[w.id]));
          }
          settle();
        })
        .catch((error: Partial<WireError>) => {
          if (latest.current.get(w.id) === to) {
            setFailed((was) => new Map(was).set(w.id, { key: to, error }));
          }
          settle();
        });
    }
    // `due` is in `signature`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const retry = useCallback((id: string) => {
    setFailed((was) => {
      const next = new Map(was);
      next.delete(id);
      return next;
    });
  }, []);
  const showing = new Map<string, Partial<WireError>>();
  for (const w of wanted) {
    const f = failed.get(w.id);
    if (f !== undefined && f.key === aim(w) && aimOf(made[w.id]) !== aim(w)) {
      showing.set(w.id, f.error);
    }
  }
  return { pending, failed: showing, retry };
}

/** `made` with the marks `was` has, when the two differ only in range and so have the same points. */
function remarked(made: Made, was: Made | undefined): Made {
  if (was?.key !== made.key) return made;
  return { ...made, points: markedAs(made.points, was.points), picked: was.picked };
}

/** Redraw: `protocol`'s split proposed afresh at its share on this computer's engine, as made points. */
export async function redrawn(protocol: Protocol, made: Made): Promise<Made> {
  const answer = await commands.propose_split({ protocol: { ...protocol, points: made.points } });
  return { ...made, points: answer.points, picked: false };
}

/**
 * Redraw's press: its proposal shows in the chart, so its button has no
 * working state but is gray from the press until the proposal lands
 * (`ui/gray.ts`), and a press then does nothing. What a failure said stays
 * until the next press.
 */
export function useRedraw(redraw: () => Promise<void>) {
  const busy = useRef(false);
  const [gray, setGray] = useState(false);
  const [error, setError] = useState<Partial<WireError>>();
  const press = async () => {
    if (busy.current) return;
    busy.current = true;
    setGray(true);
    setError(undefined);
    try {
      await redraw();
    } catch (e) {
      setError(e as Partial<WireError>);
    } finally {
      busy.current = false;
      setGray(false);
    }
  };
  return { gray, error, press };
}
