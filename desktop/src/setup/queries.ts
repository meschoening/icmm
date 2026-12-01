/**
 * What the Active platform's agent says about its Data folder's setup, as
 * queries keyed by the platform: its Platform settings, the scheduler lookup
 * and folder checks. Each connection fetches them afresh, and while it's
 * down, reconnecting or not connected, the pages keep showing what the
 * session last read (`useAgentDataFollowsConnection`).
 * A change the runs database's feed reports, from this computer or another,
 * reads its topic again (`useAgentDataFollowsChanges`).
 */
import {
  notifyManager,
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { inApp } from "../ipc";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  backOf,
  getConnection,
  holdWent,
  lastBack,
  useConnection,
  watchConnection,
  type ConnectionState,
} from "../shell/connection";
import { commands } from "../wire/api.gen";
import { sameFailure } from "./form";
import type { ChangeTopic, Changes, SavedPlatformSettings, WireError } from "../wire/types.gen";

/** Every agent query's key starts with this and the platform's id. */
export const agentKey = (platformId: string, ...rest: unknown[]) => ["agent", platformId, ...rest];

/** The platform an agent query asks, by id; "" with none. */
export const platformOf = (c: ConnectionState) => (c.status === "none" ? "" : c.platformId);

/**
 * Keeps the agent queries to the connection they came from. While it's
 * down they stay, so a page left and opened again shows what it read, as
 * of when the connection went (RF15, #368). A connection that comes back
 * from reconnecting refetches them; any other that comes up forgets them
 * first, since it may reach another Data folder, even on the same platform.
 * It watches the store itself, so no change is lost to a batched render.
 */
export function useAgentDataFollowsConnection(): void {
  const queries = useQueryClient();
  useEffect(() => {
    let was = getConnection().status;
    return watchConnection(() => {
      const before = was;
      const now = getConnection().status;
      was = now;
      // Gone again before the screen read again: what it shows is still as of the contact
      // before, not this one (#591). Its queries are still on, as the page last rendered.
      const c = getConnection();
      if (before === "connected" && c.status !== "connected" && c.status !== "none") {
        const back = lastBack(c.platformId);
        if (back !== null && readBefore(queries, back.platformId, back.at, true)) {
          holdWent(back.platformId, back.heardAt);
        }
      }
      if (now === before || now !== "connected") return;
      if (before === "reconnecting") {
        void queries.invalidateQueries({ queryKey: ["agent"] });
      } else {
        queries.removeQueries({ queryKey: ["agent"] });
      }
    });
  }, [queries]);
}

/**
 * Whether a query of the platform's, observed (`active`: and enabled), holds
 * what it read before `at` and was asked again since without an answer (a
 * failure leaves it so). A read that has landed since doesn't, so a clock set
 * back can't hold the marks.
 */
function readBefore(queries: QueryClient, platformId: string, at: number, active: boolean) {
  return queries
    .getQueryCache()
    .findAll({ queryKey: ["agent", platformId] })
    .filter((q) => (active ? q.isActive() : q.getObserversCount() > 0))
    .some((q) => heldFrom(q, at));
}

/** Whether `q` holds what it read before `at`, asked again since without an answer. */
const heldFrom = ({ state: s }: Query, at: number) =>
  s.data !== undefined && s.isInvalidated && s.dataUpdatedAt < at;

/**
 * Until the screen has read again after a reconnect: from "connected", while
 * any agent query on screen (an enabled one, observed) still holds what it
 * read before the connection came back, when the lost connection was last
 * heard; else `undefined`. A page's marks say "as of" it till then, and all go
 * together, so no region reads as live on values from before (#591). A read
 * that fails after the connect still holds what it read before, so its marks
 * stay. A page opened later, on reads cached from before, holds them too until
 * they're read again.
 */
export function useNotReadAgain(): number | undefined {
  const queries = useQueryClient();
  const back = backOf(useConnection());
  const subscribe = useCallback(
    (onChange: () => void) =>
      // Batched, as TanStack's own hooks subscribe, so a query made in a render tells it after.
      back === null
        ? () => {}
        : queries.getQueryCache().subscribe(notifyManager.batchCalls(onChange)),
    [queries, back],
  );
  return useSyncExternalStore(subscribe, () => {
    if (back === null) return undefined;
    // The first render connected, the page's queries are still off as they were while it
    // reconnected (they turn on in its effects): the ones it observes speak for it till then.
    const on = queries
      .getQueryCache()
      .findAll({ queryKey: ["agent", back.platformId], type: "active" }).length;
    return readBefore(queries, back.platformId, back.at, on > 0) ? back.heardAt : undefined;
  });
}

/**
 * `useNotReadAgain` for the reads at `keys`, observed or not: ⌘K's, whose
 * observers never fetch (#599). After a reconnect, while any of them holds
 * what it read before the connection came back, when the lost connection was
 * last heard; else `undefined`. A read that fails after the connect still
 * holds what it read before. Gone again before they're read again, they're
 * still as of then, not of the contact since.
 */
export function useNotReadAgainOf(keys: readonly QueryKey[]): number | undefined {
  const queries = useQueryClient();
  const c = useConnection();
  const back = c.status === "none" ? null : lastBack(c.platformId);
  const subscribe = useCallback(
    (onChange: () => void) =>
      back === null
        ? () => {}
        : queries.getQueryCache().subscribe(notifyManager.batchCalls(onChange)),
    [queries, back],
  );
  return useSyncExternalStore(subscribe, () => {
    if (back === null) return undefined;
    const cache = queries.getQueryCache();
    const held = keys.some((queryKey) => {
      const q = cache.find({ queryKey, exact: true });
      return q !== undefined && heldFrom(q, back.at);
    });
    return held ? back.heardAt : undefined;
  });
}

/** The event each change in the Active platform's runs database comes as. */
const CHANGES_EVENT = "agent_changes";

/**
 * What else each topic's change touches: a config names its dataset as it is
 * now (its name, deleted, a revision ICMM can't read), so a dataset's change
 * reads the configs again. Config validation also uses its dataset’s protocol
 * count for file and Start log estimates, so that answer follows dataset changes
 * too. Each config lists its newest run, so a run’s change re-reads configs.
 * A run names its dataset and config as they are now, and whether it was fit
 * to the dataset's current data, which ranks it: their changes re-read runs.
 */
const ALSO: Partial<Record<ChangeTopic, (ChangeTopic | "validate_config")[]>> = {
  datasets: ["configs", "validate_config", "runs"],
  configs: ["runs"],
  runs: ["configs"],
};

/**
 * Reads again what each change the feed reports touches: the Active
 * platform's queries of its topic, and of the topics that show it (`ALSO`).
 * A feed that can't resume needs nothing more, since a reconnect reads
 * everything again.
 */
export function useAgentDataFollowsChanges(): void {
  const queries = useQueryClient();
  useEffect(() => {
    // Outside the app (plain `npm run dev`, tests without the IPC mock) there's no feed.
    if (!inApp()) return;
    const stop = listen<Changes>(CHANGES_EVENT, (e) => {
      const platform = platformOf(getConnection());
      const topics = e.payload.changes.flatMap((c) => [c.topic, ...(ALSO[c.topic] ?? [])]);
      for (const topic of new Set(topics)) {
        const filter = { queryKey: agentKey(platform, topic) };
        if (topic === "validate_config") {
          // Invalidation alone reuses an initial pending request with no cached data.
          // Cancel it first: its old protocol count must not become an infinitely fresh answer.
          void queries.cancelQueries(filter).then(() => queries.invalidateQueries(filter));
        } else {
          void queries.invalidateQueries(filter);
        }
      }
    }).catch(() => undefined);
    return () => {
      // A test's IPC mock may be gone by the time the page unmounts.
      void stop.then((unlisten) => unlisten?.()).catch(() => {});
    };
  }, [queries]);
}

/** Whether the agent can be asked now. */
export function canAsk(c: ConnectionState): boolean {
  return c.status === "connected";
}

export function usePlatformSettings() {
  const c = useConnection();
  return useQuery({
    queryKey: agentKey(platformOf(c), "platform_settings"),
    queryFn: commands.platform_settings,
    enabled: canAsk(c),
  });
}

export function useSchedulerLookup(enabled: boolean) {
  const c = useConnection();
  return useQuery({
    queryKey: agentKey(platformOf(c), "scheduler_lookup"),
    queryFn: commands.scheduler_lookup,
    enabled: enabled && canAsk(c),
  });
}

/** The Output folder's free space and refusal, once `folder` is set. */
export function useFolderCheck(folder: string) {
  const c = useConnection();
  return useQuery({
    queryKey: agentKey(platformOf(c), "check_folders", folder),
    queryFn: () => commands.check_folders({ output_folder: folder }),
    enabled: folder !== "" && canAsk(c),
    staleTime: 60_000,
  });
}

/**
 * The Active platform's setup, as First launch and the header need it:
 * `offline` until it can be asked, `needed` while its Data folder has no
 * Platform settings, `done` with them.
 */
export type Setup =
  | { kind: "offline" }
  | { kind: "loading" }
  | { kind: "error"; error: WireError; retry: () => Promise<unknown>; again?: number }
  | { kind: "needed" }
  | { kind: "done"; saved: SavedPlatformSettings };

export function useSetup(): Setup {
  const c = useConnection();
  const q = usePlatformSettings();
  const read = useReadAgain(q.isError ? (q.error as unknown as WireError) : undefined, q.refetch);
  const live = c.status === "connected" || c.status === "reconnecting";
  if (!live) return { kind: "offline" };
  if (q.data !== undefined) {
    return q.data.saved === null ? { kind: "needed" } : { kind: "done", saved: q.data.saved };
  }
  if (read.failure !== undefined) {
    return { kind: "error", error: read.failure, retry: read.retry, again: read.again };
  }
  return { kind: "loading" };
}

/**
 * A failed read, and Try again. A query that has no data forgets its error
 * once it asks again, so this keeps the failure until the answer: its note,
 * and Try again with focus and "Reading…", stay put instead of giving way to
 * a Reading line. `again` is when a retry last failed the same way.
 */
export function useReadAgain<E>(
  failure: E | undefined,
  refetch: () => Promise<{ error?: unknown } | unknown>,
) {
  const [kept, setKept] = useState<E>();
  const [again, setAgain] = useState<number>();
  // "Tried again" goes with the failure it was about: a later one wasn't retried.
  const failing = failure !== undefined || kept !== undefined;
  const [wasFailing, setWasFailing] = useState(failing);
  if (failing !== wasFailing) {
    setWasFailing(failing);
    if (!failing) setAgain(undefined);
  }
  return {
    failure: failure ?? kept,
    again: failing ? again : undefined,
    retry: async () => {
      setKept(failure);
      try {
        const answer = (await refetch()) as { error?: unknown } | undefined;
        const error = answer?.error ?? undefined;
        setAgain(error !== undefined && sameFailure(failure, error) ? Date.now() : undefined);
      } finally {
        setKept(undefined);
      }
    },
  };
}
