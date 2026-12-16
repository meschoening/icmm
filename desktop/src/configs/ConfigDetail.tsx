/**
 * A config's detail on Configs (LaptopConfigs), beside the list: its name
 * with Edit, Submit run and ···, the work per run, then fit settings and
 * the five most recent runs side by side.
 *
 * Submit run says why it can't under the buttons: the config's dataset was
 * deleted, or its current revision can't be read (#180). ··· holds
 * Duplicate, which saves `<name>-copy` and opens it in the builder ready to
 * name, and Delete…, which asks in place, naming the config, then commits
 * its tombstone (`delete_config`) and lands on the Configs heading.
 *
 * Another computer's delete while it's open puts a note over the config as
 * it was, with its actions grayed; another computer's save shows at once.
 * A config this ICMM can't read says why, and can only be deleted.
 */
import { Link, useNavigate } from "@tanstack/react-router";
import { evaluationsPerStart } from "../submit/estimate";
import { workOf } from "../submit/plan";
import { ConfigRuns } from "./ConfigRuns";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNow } from "../connection/useNow";
import { FailureBox } from "../setup/FailureBox";
import { Reading } from "../setup/PlatformSetup";
import { inSentence } from "../setup/form";
import { useReadAgain } from "../setup/queries";
import { useHeldFailure } from "../datasets/detail/read";
import { count } from "../datasets/format";
import { savedWords } from "../requestKey";
import { useBlocker } from "../ui/blocker";
import { clock } from "../ui/clock";
import { besideProps } from "../ui/working";
import { commands } from "../wire/api.gen";
import type {
  ConfigCheck,
  ConfigSummary,
  DatasetSummary,
  SavedConfig,
  SavedPlatform,
  UnreadableError,
  WireError,
} from "../wire/types.gen";
import { MoreMenu } from "./MoreMenu";
import { useConfig, useTopologyCounts } from "./queries";
import { newerWords } from "../newer";
import { UnreadableBox } from "./UnreadableBox";
import { bound, idWords, submitBlocker, voltageWords, whole } from "./words";
import { VoltageLine } from "./VoltageLine";
import { useDelete } from "./useDelete";
import { useConfigWrite } from "./write";

type Platform = Pick<SavedPlatform, "type" | "name">;

/** Submit run's reason, under the buttons. */
const WHY_ID = "cfg-why";

export function ConfigDetail({
  id,
  listed,
  platform,
  datasets,
  onDeleted,
}: {
  id: string;
  /** The config as the list has it: its name while it's read, or when it can't be. */
  listed: ConfigSummary | undefined;
  platform: Platform;
  /** The platform's datasets, for the protocols its dataset has. */
  datasets: DatasetSummary[] | undefined;
  /** This page deleted it: the page goes back to the newest config, on its heading. */
  onDeleted: () => void;
}) {
  const q = useConfig(id);
  const error = q.isError ? (q.error as unknown as WireError) : undefined;
  const read = useReadAgain(q.data === undefined ? error : undefined, q.refetch);
  // When another computer's delete was first heard: each later read is `not_found` again.
  const [deletedAt, setDeletedAt] = useState<number>();
  if (q.data !== undefined && error?.code === "not_found" && deletedAt === undefined) {
    setDeletedAt(q.errorUpdatedAt);
  }
  const failure = useHeldFailure(read.failure, q.isFetching, id, q.data !== undefined);
  const name = q.data?.config.name ?? listed?.name;
  const unreadable =
    error?.code === "unreadable" ? error : failure?.code === "unreadable" ? failure : undefined;

  if (unreadable !== undefined) {
    return (
      <Unreadable
        id={id}
        name={name}
        platform={platform}
        error={unreadable}
        onDeleted={onDeleted}
      />
    );
  }
  if (q.data !== undefined) {
    return (
      <Shown
        saved={q.data}
        platform={platform}
        datasets={datasets}
        deletedAt={deletedAt}
        onDeleted={onDeleted}
      />
    );
  }
  if (failure?.code === "not_found") return <NotHere platform={platform} />;
  const called = name ?? "this config";
  if (failure !== undefined) {
    return (
      <Frame id={id} name={name} blocked={`ICMM couldn’t read ${called}`}>
        <FailureBox
          error={failure}
          task="config"
          platform={platform}
          onRetry={read.retry}
          again={read.again}
        />
      </Frame>
    );
  }
  return (
    <Frame id={id} name={name} blocked={`Waiting for ${called} to load`}>
      <Reading>
        {/* One flex item, so the name sits in the sentence. */}
        <span>
          Reading {name === undefined ? "the config" : <span className="mono">{name}</span>} on{" "}
          {inSentence(platform)}…
        </span>
      </Reading>
    </Frame>
  );
}

/**
 * The detail's head: the name, with Edit, Submit run and ···, and why Submit
 * run can't be used under them; then the rest. Without `actions`, each is
 * grayed with `blocked` as its reason.
 */
function Frame({
  id,
  name,
  deleted = false,
  blocked,
  actions,
  children,
}: {
  id: string;
  name: string | undefined;
  deleted?: boolean;
  /** Why the actions can't be used, where `actions` isn't given. */
  blocked?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article aria-labelledby="cfg-title" className="cf-detail" data-config={id}>
      <div className="cf-head">
        <div className="cf-title-row">
          <h2 id="cfg-title" className="mono cf-title">
            {name ?? "Config"}
            {deleted && <span className="del-word">deleted</span>}
          </h2>
          {actions ?? <BlockedActions name={name} blocked={blocked ?? ""} />}
        </div>
      </div>
      {children}
    </article>
  );
}

/** Edit, Submit run and ··· where none can be used yet, each saying why. */
function BlockedActions({ name, blocked }: { name: string | undefined; blocked: string }) {
  const edit = useBlocker(blocked);
  const submit = useBlocker(blocked);
  const more = useRef<HTMLButtonElement>(null);
  return (
    <div className="cf-actions">
      <div className="cf-buttons">
        <button type="button" className="btn" {...edit.props}>
          Edit
        </button>
        {edit.bubble}
        <button type="button" className="btn btn-primary" {...submit.props}>
          Submit run
        </button>
        {submit.bubble}
        <MoreMenu
          name={name ?? "this config"}
          duplicating={undefined}
          blocked={blocked}
          onDuplicate={() => Promise.resolve()}
          onDelete={() => {}}
          buttonRef={more}
        />
      </div>
    </div>
  );
}

/** A blocked action whose reason shows under the buttons (#180), rather than in a tooltip. */
function saysWhy(why: string | undefined): {
  "aria-disabled"?: true;
  "aria-describedby"?: string;
  onClick?: (e: React.MouseEvent) => void;
} {
  if (why === undefined) return {};
  return { "aria-disabled": true, "aria-describedby": WHY_ID, onClick: (e) => e.preventDefault() };
}

/** The config as read: its facts, its settings and its runs. */
function Shown({
  saved,
  platform,
  datasets,
  deletedAt,
  onDeleted,
}: {
  saved: SavedConfig;
  platform: Platform;
  datasets: DatasetSummary[] | undefined;
  deletedAt: number | undefined;
  onDeleted: () => void;
}) {
  const navigate = useNavigate();
  const now = useNow([]);
  const { config, dataset } = saved;
  const name = config.name;
  const del = useDelete(saved.id, name, platform.name, onDeleted);
  // This page's delete landed though its answer was lost: it goes as a delete does.
  const landed = deletedAt !== undefined && del.sent;
  useEffect(() => {
    if (landed) onDeleted();
  }, [landed, onDeleted]);
  const gone =
    deletedAt !== undefined && !del.sent ? `Another computer deleted ${name}.` : undefined;
  const why = gone === undefined ? submitBlocker(dataset) : undefined;
  const duplicateWrite = useConfigWrite(platform.name);
  const alive = useRef(true);
  useEffect(() => {
    // Set again on each mount: StrictMode mounts twice.
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const duplicate = async () => {
    const done = await duplicateWrite.run(
      { id: saved.id },
      (key) => commands.duplicate_config({ request_key: key, id: saved.id }),
      { ...savedWords(`the copy of ${name}`), again: "Duplicating" },
    );
    if (done.ok && alive.current) {
      await navigate({
        to: "/configs/$id/edit",
        params: { id: done.value.id },
        state: { copyOf: name },
      });
    }
  };
  const edit = useBlocker(gone);
  const submit = useBlocker(gone);
  const busy = del.working.pending ? del.working : duplicateWrite.working;
  const message = duplicateWrite.message;

  return (
    <Frame
      id={saved.id}
      name={name}
      deleted={gone !== undefined}
      actions={
        <div className="cf-actions">
          <div className="cf-buttons">
            <Link
              to="/configs/$id/edit"
              params={{ id: saved.id }}
              className="btn"
              {...edit.props}
              {...besideProps(busy)}
            >
              Edit
            </Link>
            {edit.bubble}
            <Link
              to="/runs/submit"
              search={{ config: saved.id }}
              className="btn btn-primary"
              {...(gone !== undefined ? submit.props : saysWhy(why))}
              {...besideProps(busy)}
            >
              Submit run
            </Link>
            {submit.bubble}
            <MoreMenu
              name={name}
              duplicating={duplicateWrite.working}
              blocked={gone}
              onDuplicate={duplicate}
              onDelete={() => {
                duplicateWrite.setMessage(undefined);
                del.open();
              }}
              buttonRef={del.more}
            />
          </div>
          {why !== undefined && (
            <p id={WHY_ID} className="cf-why">
              {why}
            </p>
          )}
          {message !== undefined && (
            <p className="cf-why err" role="alert">
              {message}
            </p>
          )}
        </div>
      }
    >
      {gone === undefined && del.ask}
      {gone !== undefined && (
        <div className="note-ask" role="status">
          <p>
            Another computer deleted {name} at {clock(deletedAt!, now)}.
            <span className="hint">This page shows {name} as it was.</span>
          </p>
        </div>
      )}
      <Settings saved={saved} datasets={datasets} />
    </Frame>
  );
}

/** A run's workload first. Keep the variable-length ID list after all settings. */
function Settings({
  saved,
  datasets,
}: {
  saved: SavedConfig;
  datasets: DatasetSummary[] | undefined;
}) {
  const { config, dataset } = saved;
  const { search, bounds, topology } = config;
  const protocols = datasets?.find((d) => d.id === dataset.id)?.protocols.length;
  const voltage = voltageWords(bounds.sigmoid_min_mV, bounds.sigmoid_max_mV);
  return (
    <>
      <Workload saved={saved} />
      <div className="cf-sections">
        <section aria-labelledby="cfg-fit" className="cf-section">
          <h3 id="cfg-fit" className="label">
            Fit settings
          </h3>
          <dl className="cf-settings">
            <dt>Dataset</dt>
            <dd>
              {dataset.deleted ? (
                <>
                  <span className="mono">{dataset.name ?? dataset.id}</span>{" "}
                  <span className="del-word">deleted</span>
                </>
              ) : (
                <>
                  <Link to="/datasets/$id" params={{ id: dataset.id }} className="link mono">
                    {dataset.name ?? dataset.id}
                  </Link>
                  {protocols !== undefined && (
                    <span className="hint"> · {count(protocols, "protocol")}</span>
                  )}
                </>
              )}
            </dd>
            <dt>Start points</dt>
            <dd>{search.sobol_start_points ? "Sobol" : "Random"}</dd>
            <dt>Parameter bounds</dt>
            <dd>
              <span className="mono">{bound(bounds.rate_min)}</span> to{" "}
              <span className="mono">{bound(bounds.rate_max)}</span>
              {"\u00a0"}ln{"\u00a0"}units
            </dd>
            <dt>Voltage bounds</dt>
            <dd>
              <span className="mono">{bound(bounds.sigmoid_min_mV)}</span> to{" "}
              <span className="mono">{bound(bounds.sigmoid_max_mV)}</span>
              {"\u00a0"}mV
            </dd>
            {voltage !== null && (
              <dd className="hint cf-voltage">
                <VoltageLine {...voltage} />
              </dd>
            )}
          </dl>
          <dl className="cf-settings">
            <dt>Population size</dt>
            <dd className="mono">{whole(search.population)}</dd>
            <dt>Search seed</dt>
            <dd>
              {search.search_seed === null ? (
                "Drawn at submit"
              ) : (
                <span className="mono">{search.search_seed}</span>
              )}
            </dd>
            <dt>Log every</dt>
            <dd>
              <span className="mono">{whole(search.log_every_generations)}</span>
              {"\u00a0"}
              {search.log_every_generations === 1 ? "generation" : "generations"}
            </dd>
          </dl>
          <div className="cf-selection">
            {topology.which.kind === "ids" && (
              <p>
                <Which saved={saved} />
              </p>
            )}
            <p className="hint">Max cycle length and max degree are both fixed at 4.</p>
          </div>
        </section>
        <ConfigRuns id={saved.id} name={config.name} />
      </div>
    </>
  );
}

function Workload({ saved }: { saved: SavedConfig }) {
  const { search, topology } = saved.config;
  const counts = useTopologyCounts(saved.config).data;
  const work = workOf({ saved, search, counts });
  const pool = counts?.counts?.topologies;
  // The final generation runs to completion. Only the per-start count is a wire integer.
  const each =
    counts?.work.evaluations_per_start ??
    evaluationsPerStart(search.evaluation_budget, search.population);
  return (
    <section aria-label="Work per run">
      <dl className="cf-equation">
        <Quantity label="States per topology" value={topology.num_states} />
        <Quantity label="Topologies" value={work?.topologies} />
        <Quantity label="Starts per topology" value={search.starts_per_topology} />
        <Quantity label="Evaluation budget per start" value={search.evaluation_budget} />
      </dl>
      <div className="cf-totals">
        <span>
          {topology.which.kind === "sample" ? (
            <>
              Random sample
              {pool !== undefined && (
                <>
                  {" "}
                  from <span className="mono">{whole(pool)}</span>
                </>
              )}
            </>
          ) : topology.which.kind === "all" ? (
            "All topologies"
          ) : (
            "Specific IDs"
          )}
        </span>
        {work && (
          <span>
            <strong className="mono">{whole(work.starts)}</strong>{" "}
            {work.starts === 1 ? "start" : "starts"} <span className="cf-separator">·</span>{" "}
            <strong className="mono">{(BigInt(work.starts) * BigInt(each)).toLocaleString("en-US")}</strong>{" "}
            evaluations per run
          </span>
        )}
      </div>
      {each !== search.evaluation_budget && (
        <p className="hint cf-round">
          Each start finishes its last generation, rounding the budget up to{" "}
          <span className="mono">{whole(each)}</span> evaluations.
        </p>
      )}
    </section>
  );
}

function Quantity({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div>
      <dt className="th">{label}</dt>
      <dd className="mono">{value == null ? "—" : whole(value)}</dd>
    </div>
  );
}

/**
 * Which topologies it fits: "A random sample of 5 · of 66,282", "All 411",
 * or what its Specific IDs fit, as the builder says it. `kept`: the counts a
 * page held while connected (Submit run's), for when they can't be read again.
 */
export function Which({ saved, kept }: { saved: SavedConfig; kept?: ConfigCheck }) {
  const { which } = saved.config.topology;
  const counted = useTopologyCounts(saved.config).data ?? kept;
  if (which.kind === "sample") {
    return (
      <>
        A random sample of <span className="mono cf-v">{whole(which.count)}</span>
        {counted?.counts != null && (
          <span className="cf-aside">
            {" "}
            ·{"\u00a0"}of{"\u00a0"}
            {whole(counted.counts.topologies)}
          </span>
        )}
      </>
    );
  }
  if (which.kind === "all") {
    return (
      <>
        All{" "}
        <span className="mono cf-v">
          {whole(saved.topologies ?? counted?.counts?.topologies ?? 0)}
        </span>
      </>
    );
  }
  const perId = counted?.work.per_id;
  const fits = perId !== undefined && perId.length === which.ids.length;
  const total = fits ? perId.reduce((a, b) => a + b, 0) : undefined;
  return (
    <span className="cf-ids">
      {total !== undefined && <>{count(total, "topology", "topologies")}: </>}
      {which.ids.map((id, i) => (
        <span key={i}>
          {i > 0 && (i === which.ids.length - 1 ? " and " : ", ")}
          <span className="mono cf-v">{idWords(id)}</span>
          {fits && id.open_state === null && (
            <>
              {perId[i] === 1
                ? " at its one open state"
                : ` at each of its ${perId[i]} open states`}
            </>
          )}
        </span>
      ))}
      .
    </span>
  );
}

/** A config this platform doesn't have: deleted, or never saved here. */
function NotHere({ platform }: { platform: Platform }) {
  return (
    <article aria-labelledby="cfg-title" className="cf-detail">
      <div className="cf-head">
        <h2 id="cfg-title" className="cf-title cf-title-plain">
          Config not found
        </h2>
        <p className="facts">This config isn’t on {inSentence(platform)} any more.</p>
      </div>
    </article>
  );
}

/**
 * A config this ICMM can't read: why, in the three-line box. It can't be
 * edited, submitted or copied here, but it can be deleted.
 */
function Unreadable({
  id,
  name,
  platform,
  error,
  onDeleted,
}: {
  id: string;
  name: string | undefined;
  platform: Platform;
  error: UnreadableError;
  onDeleted: () => void;
}) {
  const called = name ?? "this config";
  const blocked =
    error.data.problem === "newer" ? newerWords(called) : `ICMM can’t read ${called}.`;
  const del = useDelete(id, called, platform.name, onDeleted);
  return (
    <Frame
      id={id}
      name={name}
      actions={
        <div className="cf-actions">
          <div className="cf-buttons">
            <button type="button" className="btn" {...saysWhy(blocked)}>
              Edit
            </button>
            <button type="button" className="btn btn-primary" {...saysWhy(blocked)}>
              Submit run
            </button>
            <MoreMenu
              name={called}
              duplicating={undefined}
              onDuplicate={() => Promise.resolve()}
              onDelete={del.open}
              buttonRef={del.more}
            />
          </div>
          {/* Under the buttons, as LaptopConfigs' `damaged` draws it (#452). */}
          <p id={WHY_ID} className="cf-why">
            {blocked}
          </p>
        </div>
      }
    >
      {del.ask}
      <UnreadableBox name={called} error={error} />
    </Frame>
  );
}
