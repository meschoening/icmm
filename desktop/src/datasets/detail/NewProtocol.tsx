/**
 * New protocol…, the first of Dataset detail's head buttons (#728;
 * LaptopDatasetDetail): it opens the Protocol builder on this dataset. It's
 * there in every state the head is, so it never pops in (#449's SF07), and
 * grayed with why where it can't open. Beside Export, it does nothing from
 * Export's press and is grayed while Export's working state shows. Back from
 * the builder it opened, the page lands on it.
 */
import { Link } from "@tanstack/react-router";
import { useBlocker } from "../../ui/blocker";
import { PAGE_HEADING_ATTR } from "../../ui/pageChangeFocus";

/** The most protocols a dataset holds (ADR-0003). */
export const MAX_PROTOCOLS = 32;

export function NewProtocol({
  id,
  blocker,
  landing,
  beside,
}: {
  id: string;
  /** Why it can't open, if it can't. */
  blocker: string | undefined;
  /** The page lands on it, back from the builder it opened. */
  landing: boolean;
  /** What Export's working state does to the buttons beside it (`besideProps`). */
  beside: { "aria-disabled"?: true; onClickCapture?: (e: React.MouseEvent) => void };
}) {
  const b = useBlocker(blocker);
  return (
    <>
      <Link
        to="/datasets/$id/new-protocol"
        params={{ id }}
        className="btn"
        id="new-protocol"
        {...(landing ? { [PAGE_HEADING_ATTR]: "" } : {})}
        {...b.props}
        {...beside}
      >
        New protocol…
      </Link>
      {b.bubble}
    </>
  );
}
