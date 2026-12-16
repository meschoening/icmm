/**
 * Dataset detail's last section, Delete this dataset (#146, #728;
 * LaptopDatasetDetail views page, delete and deleted): one red panel that
 * says deleting is for good, with Delete dataset…. Its press turns the panel
 * into the question, in its own shape: the words name the dataset and say
 * it's for good (DS17), and Keep it and Delete open where Delete dataset… was
 * (#720), not a page's width away. Delete then commits its tombstone
 * (`delete_dataset`, ADR-0009) and goes to Datasets. Its runs keep the data
 * they were fit to; until there are runs, the question doesn't mention them.
 * It counts the configs that name the dataset, which can't submit until they
 * name another, and the count lists them on hover or focus (#213, CF11).
 * Another computer's delete leaves nothing to delete, so nothing's drawn.
 */
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useDatasetRuns } from "../../runs/queries";
import { deleteRunsWords } from "../../runs/words";
import { TipWord } from "../../ui/TipWord";
import { BesideButton, WorkingButton } from "../../ui/WorkingButton";
import { commands } from "../../wire/api.gen";
import { useDatasetWrite } from "./write";

export function DeleteSection({
  id,
  name,
  platform,
  configs,
  deleted = false,
  onPending,
  onLeave,
}: {
  id: string;
  name: string;
  platform: string;
  /** The names of the configs that name it, once they're read: Delete's question lists them. */
  configs: readonly string[] | undefined;
  /** Another computer deleted it: the section isn't drawn. */
  deleted?: boolean;
  /** Whether the delete is under way, for the leave question. */
  onPending?: (pending: boolean) => void;
  /** Lets the page go, once the dataset is deleted. */
  onLeave: () => void;
}) {
  const navigate = useNavigate();
  const runs = useDatasetRuns(id);
  const write = useDatasetWrite(platform);
  const [asking, setAsking] = useState(false);
  const askTitle = useRef<HTMLSpanElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const pending = write.working.pending;
  useEffect(() => onPending?.(pending), [pending, onPending]);

  const ask = () => {
    setAsking(true);
    setTimeout(() => askTitle.current?.focus());
  };
  const keep = () => {
    setAsking(false);
    write.setMessage(undefined);
    setTimeout(() => deleteButton.current?.focus());
  };
  const remove = async () => {
    const done = await write.run(
      { id },
      (key) => commands.delete_dataset({ request_key: key, id }),
      { words: { happened: `${name} deleted`, again: "Deleting" } },
    );
    // Deleted here or elsewhere first, it's gone either way.
    if (done.ok || done.code === "not_found") {
      onLeave();
      await navigate({ to: "/datasets" });
    }
  };

  // Drawn after the hooks, so a delete under way when another computer's is heard still finishes.
  if (deleted) return null;
  return (
    <section aria-labelledby="delete-h" className="dd-delete">
      {asking ? (
        <>
          {/* The section keeps its one heading while it asks. */}
          <h2 id="delete-h" className="sr-only">
            Delete this dataset
          </h2>
          <div
            className="dd-ask dd-delete-panel"
            role="alertdialog"
            aria-labelledby="delete-t"
            aria-describedby="delete-b"
          >
            <div className="dd-ask-text">
              <span id="delete-t" className="dd-ask-title" tabIndex={-1} ref={askTitle}>
                Delete {name}?
              </span>
              <span id="delete-b">
                It can’t be brought back.
                {deleteRunsWords(runs, name, runs?.runs_in_flight ?? 0)}
                {configs !== undefined && configs.length > 0 && (
                  <>
                    {" "}
                    The{" "}
                    <TipWord tip={configs}>
                      <span className="n">{configs.length}</span>{" "}
                      {configs.length === 1 ? "config" : "configs"}
                    </TipWord>{" "}
                    {configs.length === 1 ? "that uses it can’t submit" : "that use it can’t submit"}{" "}
                    until you choose another dataset.
                  </>
                )}
              </span>
              {write.message !== undefined && (
                <span className="dd-ask-message" role="alert">
                  {write.message}
                </span>
              )}
            </div>
            <div className="dd-ask-actions">
              <BesideButton
                type="button"
                className="btn btn-sm"
                working={write.working}
                onClick={keep}
              >
                Keep it
              </BesideButton>
              <WorkingButton
                type="button"
                className="btn btn-sm btn-danger"
                working={write.working}
                words="Deleting…"
                // It opens over where Delete dataset… was: a double click's second press
                // isn't an answer (#720). A key press has no click count.
                onClick={(e) => {
                  if (e.detail <= 1) void remove();
                }}
              >
                Delete {name}
              </WorkingButton>
            </div>
          </div>
        </>
      ) : (
        <div className="dd-ask dd-delete-panel">
          <h2 id="delete-h" className="dd-ask-title">
            Delete this dataset
          </h2>
          <span>Once deleted, {name} can’t be brought back.</span>
          <button
            type="button"
            className="btn btn-sm btn-danger-open"
            ref={deleteButton}
            onClick={ask}
          >
            Delete dataset…
          </button>
        </div>
      )}
    </section>
  );
}
