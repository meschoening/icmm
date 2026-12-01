/**
 * What ⌘K searches (#408): every page of `list_runs`, `list_datasets` and
 * `list_configs`, and `runs_overview`, kept in the query cache under the keys
 * their pages keep them at where they share one. Open or closed, they follow
 * the feed as an on-screen page's queries do (#605): the shell observes them
 * (`usePaletteReadsFollow`), so each change `useAgentDataFollowsChanges`
 * reports reads its topic again, a reconnect reads them all again, and ⌘K
 * opens over what was current at the last change, or at the drop. Opening it
 * asks again only for a read that failed. Until its read of the runs is in,
 * it searches the runs Runs and Home hold (their first pages), "so far" while
 * its own read is out (KF03). While the connection is down, it searches what
 * was read, as of when it went. A topology or start typed whole takes one
 * `read_topology` or `read_start`, under the keys Topology and the Start page
 * keep them at. Connected again after a reconnect, it searches what was read
 * before until it has read again (#599); a read that fails meanwhile keeps its
 * group's rows, its failure above them.
 */
import {
  hashKey,
  useQuery,
  useQueryClient,
  type FetchQueryOptions,
  type QueryClient,
  type QueryKey,
  type InfiniteData,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { allConfigs } from "../../configs/queries";
import { allDatasets } from "../../datasets/queries";
import { agentKey, canAsk, platformOf } from "../../setup/queries";
import { commands } from "../../wire/api.gen";
import type { RunList, RunSummary } from "../../wire/types.gen";
import { getConnection, useConnection } from "../connection";
import type { GroupKind, Index } from "./search";

/** Every run on the platform, in Runs' order: in flight newest first, then ended latest first. */
export async function allRuns(): Promise<RunSummary[]> {
  const all: RunSummary[] = [];
  let after: string | null = null;
  do {
    const page: RunList = await commands.list_runs({
      filter: null,
      dataset: null,
      config: null,
      after,
    });
    all.push(...page.runs);
    after = page.next;
  } while (after !== null);
  return all;
}

/**
 * A read's state, for its group: in; still being read, with what pages hold searched meanwhile
 * ("so far"); still being read, which Try again asks again (KF04); failed, `kept` when what it
 * read before is still searched, below the failure (#599); or not read and can't be.
 */
export type ReadState =
  | { kind: "in" }
  | { kind: "so far" }
  | { kind: "reading"; retry: () => void }
  | { kind: "failed"; error: unknown; retry: () => void; kept: boolean }
  | { kind: "none" };

function stateOf(q: UseQueryResult<unknown>, ask: boolean, again: () => void): ReadState {
  // Not connected, what was read is searched as of when the connection went, whatever the last
  // ask came to.
  const failed = q.isError && !q.isFetching && (ask || q.data === undefined);
  if (failed) {
    return {
      kind: "failed",
      error: q.error,
      retry: () => void q.refetch(),
      kept: q.data !== undefined,
    };
  }
  if (q.data !== undefined) return { kind: "in" };
  return ask ? { kind: "reading", retry: again } : { kind: "none" };
}

/**
 * Asks `q` again: a refetch alone would wait on the read already asked, so it's dropped first,
 * as Home's Try again does (#399, HF12).
 */
const askAgain = (client: QueryClient, q: UseQueryResult<unknown>, queryKey: QueryKey) => () =>
  void client.cancelQueries({ queryKey, exact: true }).then(() => q.refetch());

/** ⌘K's four reads on `platform`. */
const paletteReads = (platform: string) =>
  [
    { queryKey: agentKey(platform, "runs", "all"), queryFn: allRuns },
    { queryKey: agentKey(platform, "runs", "overview"), queryFn: commands.runs_overview },
    { queryKey: agentKey(platform, "datasets", "all"), queryFn: allDatasets },
    { queryKey: agentKey(platform, "configs", "all"), queryFn: allConfigs },
  ] as const;

/**
 * Keeps ⌘K's reads following the feed whether it's open or not (#605): read as the connection
 * comes up, and read again whenever one is invalidated while connected (a change the feed
 * reports, a reconnect), as a page on screen reads its own. It reads them without observing
 * them, so they never count as on screen: a page's "as of" marks wait only on its own reads
 * (`useNotReadAgain`, #591). Its reads are of topics Home and Runs already read again on every
 * change, so a sweep costs one read per topic, not one per observer.
 */
export function usePaletteReadsFollow(): void {
  const client = useQueryClient();
  const c = useConnection();
  const ask = canAsk(c);
  const platform = platformOf(c);
  useEffect(() => {
    if (!ask) return;
    const reads = paletteReads(platform);
    const read = (i: number) => void client.prefetchQuery(reads[i] as FetchQueryOptions);
    reads.forEach((_, i) => read(i));
    const hashes = reads.map((r) => hashKey(r.queryKey));
    return client.getQueryCache().subscribe((e) => {
      if (e.type !== "updated" || e.action.type !== "invalidate") return;
      const i = hashes.indexOf(e.query.queryHash);
      // The connection's own state, as the invalidation comes in the middle of its change.
      if (i >= 0 && canAsk(getConnection())) read(i);
    });
  }, [client, ask, platform]);
}

/**
 * The palette's index, the state of each group's reads, and the keys of the reads it searches
 * (`useNotReadAgainOf`).
 */
export function usePaletteIndex(): {
  index: Index;
  reads: Record<GroupKind, ReadState>;
  searched: QueryKey[];
} {
  const c = useConnection();
  const platform = platformOf(c);
  const ask = canAsk(c);
  const client = useQueryClient();
  const reads = paletteReads(platform);
  // The shell keeps them read (`usePaletteReadsFollow`). Opening it, or the connection coming up
  // while it's open, asks again only for what isn't read: a read that failed, or one invalidated
  // while nothing observed it.
  useEffect(() => {
    if (!ask) return;
    for (const read of reads) void client.prefetchQuery(read as FetchQueryOptions);
    // `reads` is new each render; its keys follow `platform`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, ask, platform]);
  const runs = useQuery({ ...reads[0], enabled: false });
  const overview = useQuery({ ...reads[1], enabled: false });
  const datasets = useQuery({ ...reads[2], enabled: false });
  const configs = useQuery({ ...reads[3], enabled: false });
  // Until the palette's own read is in, the runs Runs and Home read (their first pages) are
  // searched: "so far" while its read is out, and, not connected, what was read.
  const listedKey = agentKey(platform, "runs", "list", "", null, null);
  const listedPages = client.getQueryData<InfiniteData<RunList>>(listedKey)?.pages;
  const listed = listedPages?.flatMap((p) => p.runs);
  const state = (q: UseQueryResult<unknown>, i: number) =>
    stateOf(q, ask, askAgain(client, q, reads[i].queryKey));
  const own = state(runs, 0);
  const runsRead = runs.data ?? (own.kind === "failed" ? undefined : listed);
  const runsState: ReadState =
    runs.data !== undefined
      ? own
      : runsRead === undefined
        ? own
        : own.kind === "reading"
          ? { kind: "so far" }
          : { kind: "in" };
  const overviewState = state(overview, 1);
  const datasetsState = state(datasets, 2);
  // A result needs the overview and the datasets, and the runs to match by them and name them:
  // without the runs, which Runs shows failed, results match by their dataset's name alone.
  const needs =
    runsState.kind === "failed"
      ? [overviewState, datasetsState]
      : [runsState, overviewState, datasetsState];
  const pending = needs.filter((x) => x.kind === "reading");
  const results: ReadState = needs.find((x) => x.kind === "failed") ??
    // Its Try again asks again for each of its reads still out.
    (pending.length > 0
      ? { kind: "reading", retry: () => pending.forEach((x) => x.retry()) }
      : undefined) ??
    needs.find((x) => x.kind === "none") ??
    needs.find((x) => x.kind === "so far") ?? { kind: "in" };
  return {
    index: {
      runs: runsRead,
      runsPartial: runs.data === undefined && listedPages?.at(-1)?.next != null,
      overview: overview.data,
      datasets: datasets.data,
      configs: configs.data,
    },
    reads: {
      runs: runsState,
      results,
      datasets: datasetsState,
      configs: state(configs, 3),
    },
    searched: [
      ...reads.map((r) => r.queryKey),
      ...(runs.data === undefined && runsRead !== undefined ? [listedKey] : []),
    ],
  };
}

/** Where Topology keeps a topology's read, and the palette with it. */
export const topologyKey = (
  platform: string,
  ref: { run: number; graph: number; openState: number } | undefined,
) => agentKey(platform, "runs", "topology", ref?.run, ref?.graph, ref?.openState);

/** Where the Start page keeps a start's read, and the palette with it. */
export const startKey = (
  platform: string,
  ref: { run: number; graph: number; openState: number; start: number } | undefined,
) =>
  agentKey(
    platform,
    "runs",
    "start",
    ref === undefined
      ? undefined
      : { run: ref.run, graph: ref.graph, openState: ref.openState, start: ref.start },
  );

/** A topology or start typed whole, read once; neither asks anything without its `ref`. */
export function useTypedReads(
  topology: { run: number; graph: number; openState: number } | undefined,
  start: { run: number; graph: number; openState: number; start: number } | undefined,
) {
  const c = useConnection();
  const platform = platformOf(c);
  const ask = canAsk(c);
  const client = useQueryClient();
  const t = useQuery({
    queryKey: topologyKey(platform, topology),
    queryFn: () =>
      commands.read_topology({
        run: topology!.run,
        graph: topology!.graph,
        open_state: topology!.openState,
      }),
    enabled: topology !== undefined && ask,
  });
  const s = useQuery({
    queryKey: startKey(platform, start),
    queryFn: () =>
      commands.read_start({
        run: start!.run,
        graph: start!.graph,
        open_state: start!.openState,
        start: start!.start,
      }),
    enabled: start !== undefined && ask,
  });
  const tState =
    topology === undefined
      ? undefined
      : stateOf(t, ask, askAgain(client, t, topologyKey(platform, topology)));
  const sState =
    start === undefined
      ? undefined
      : stateOf(s, ask, askAgain(client, s, startKey(platform, start)));
  // One the platform no longer has matches nothing, so what it read before isn't searched.
  const gone = (state: ReadState | undefined) =>
    state?.kind === "failed" && (state.error as { code?: string })?.code === "not_found";
  return {
    // A typed topology or start is searched too.
    searched: [
      ...(topology === undefined || gone(tState) ? [] : [topologyKey(platform, topology)]),
      ...(start === undefined || gone(sState) ? [] : [startKey(platform, start)]),
    ],
    topology: tState === undefined ? undefined : { data: t.data, state: tState },
    start: sState === undefined ? undefined : { data: s.data, state: sState },
  };
}
