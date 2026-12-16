/**
 * General's Search shortcut row (#687; LaptopSettings' `shortcut-*` views):
 * the keys that open Search or jump to… from any page, and Change… to record
 * new ones. Listening, the button keeps focus and reads Cancel, and the line
 * under the row's text says what to press, or, in red, why the keys pressed
 * can't be it. The next allowed keys are saved at once; ⌫ turns the shortcut
 * off. While it listens, ICMM's own shortcuts don't fire.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Keys } from "../shell/Keys";
import {
  DEFAULT_SHORTCUT,
  hear,
  listeningHelp,
  sameShortcut,
  shortcutInUse,
  shortcutKeys,
} from "../shell/searchShortcut";
import type { Preferences, SearchShortcut } from "../wire/types.gen";

export function SearchShortcutRow({
  preferences,
  save,
}: {
  preferences: Preferences | undefined;
  save: (shortcut: SearchShortcut | null) => void;
}) {
  const id = useId();
  const shortcut = shortcutInUse(preferences);
  const button = useRef<HTMLButtonElement>(null);
  const [listening, setListening] = useState(false);
  const [refusal, setRefusal] = useState<string | undefined>();
  /** What the last save set, for a screen reader. */
  const [said, setSaid] = useState("");
  const stop = useCallback(() => {
    setListening(false);
    setRefusal(undefined);
  }, []);
  const choose = useCallback(
    (next: SearchShortcut | null) => {
      save(next);
      setSaid(next === null ? "Search shortcut off." : `Search shortcut: ${shortcutKeys(next)}.`);
    },
    [save],
  );

  useEffect(() => {
    if (!listening) return;
    // On the window, capturing, so the keys reach no other listener: the palette's, ⌘, ,
    // a page's ⌘↵ and Configs' / stay quiet.
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      // Tab moves focus on, and ends listening.
      if (e.key === "Tab") return stop();
      // Space or Enter on the button presses Cancel.
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (plain && (e.key === "Enter" || e.key === " ") && e.target === button.current) return;
      e.preventDefault();
      if (e.repeat) return;
      const heard = hear(e);
      if (heard.kind === "refused") return setRefusal(heard.sentence);
      if (heard.kind === "ignored") return;
      stop();
      if (heard.kind === "off" && shortcut !== null) choose(null);
      if (heard.kind === "set" && !sameShortcut(heard.shortcut, shortcut)) choose(heard.shortcut);
    };
    // A press anywhere but the button ends listening.
    const onPointer = (e: PointerEvent) => {
      if (!(e.target instanceof Node && button.current?.contains(e.target) === true)) stop();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
    };
  }, [listening, shortcut, choose, stop]);

  const changed = !sameShortcut(shortcut, DEFAULT_SHORTCUT);
  const status = listening
    ? refusal !== undefined
      ? { className: "general-hint general-said ks-bad", text: refusal }
      : { className: "general-hint general-said", text: listeningHelp() }
    : { className: "sr-only", text: said };
  return (
    <div className="general-row hold">
      <div className="general-text">
        <span className="general-title">Search shortcut</span>
        <span id={`${id}-d`} className="general-hint">
          Opens Search or jump to… from any page.
        </span>
      </div>
      <div className="general-controls ks-controls">
        {changed && !listening && (
          <button
            type="button"
            className="btn-text btn-sm"
            onClick={() => {
              // Reset goes with the press: the button beside it keeps focus.
              button.current?.focus();
              choose(DEFAULT_SHORTCUT);
            }}
          >
            Reset to {shortcutKeys(DEFAULT_SHORTCUT)}
          </button>
        )}
        <span
          id={`${id}-k`}
          className={`ks-keys${listening ? " ks-rec" : shortcut === null ? " ks-none" : ""}`}
        >
          {listening ? (
            "Press a shortcut…"
          ) : shortcut === null ? (
            "Off"
          ) : (
            // One flex item, so the spaces in `Ctrl ⇧ P` stay.
            <span>
              <Keys shortcut={shortcut} />
            </span>
          )}
        </span>
        <button
          ref={button}
          type="button"
          className="btn btn-sm"
          aria-pressed={listening}
          aria-describedby={`${id}-d ${id}-k`}
          disabled={preferences === undefined}
          onClick={() => {
            if (listening) return stop();
            setSaid("");
            setListening(true);
          }}
        >
          {listening ? "Cancel" : shortcut === null ? "Set…" : "Change…"}
        </button>
      </div>
      {/* Kept from listening through the save, so a screen reader hears the new keys. */}
      {status.text !== "" && (
        <span role="status" className={status.className}>
          {status.text}
        </span>
      )}
    </div>
  );
}
