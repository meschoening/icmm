/**
 * The Search shortcut (#687): the keys that open the ⌘K palette from any page,
 * this computer's to change in Settings' General. Stored the same on any OS,
 * as the main modifier (⌘ on macOS, Ctrl on Windows and Linux), ⇧ or not, and
 * one key; printed as the OS writes it.
 *
 * `hear` judges a key pressed while General's row listens for new keys: it
 * takes ⌘ (Ctrl) with one key, ⇧ if you like, and refuses, in words, a key
 * alone, ⌥ or ⌃ (Alt), and the keys ICMM or the computer already answers.
 */
import { isMac } from "../platform";
import type { SearchShortcut } from "../wire/types.gen";

/** ⌘K, Ctrl K on Windows and Linux: what a new install starts with. */
export const DEFAULT_SHORTCUT: SearchShortcut = { shift: false, key: "K" };

/** The shortcut in use: the saved one, or ⌘K before the preferences are read. */
export function shortcutInUse(
  preferences: { search_shortcut: SearchShortcut | null } | undefined,
): SearchShortcut | null {
  return preferences === undefined ? DEFAULT_SHORTCUT : preferences.search_shortcut;
}

export function sameShortcut(a: SearchShortcut | null, b: SearchShortcut | null): boolean {
  return a === b || (a !== null && b !== null && a.shift === b.shift && a.key === b.key);
}

/**
 * The keys as the OS writes them, with ⇧ for Shift everywhere (Max, 2026-12-09): `⇧⌘P` on
 * macOS (Apple's order), `Ctrl ⇧ P` on Windows and Linux (their order, words with spaces).
 */
export function shortcutKeys(shortcut: SearchShortcut, mac = isMac()): string {
  return mac
    ? `${shortcut.shift ? "⇧" : ""}⌘${shortcut.key}`
    : `Ctrl ${shortcut.shift ? "⇧ " : ""}${shortcut.key}`;
}

/** `aria-keyshortcuts`: `Meta+Shift+P`, `Control+Shift+P`. */
export function ariaKeys(shortcut: SearchShortcut, mac = isMac()): string {
  const key = shortcut.key === "↵" ? "Enter" : shortcut.key;
  return `${mac ? "Meta" : "Control"}+${shortcut.shift ? "Shift+" : ""}${key}`;
}

/** What a key press says: a `KeyboardEvent`'s keys. */
export type Pressed = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/** Keys named by the character on their cap, whatever ⇧ makes them type. */
const PUNCTUATION: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
};
const CAPS = new Set(Object.values(PUNCTUATION));
const FUNCTION_KEY = /^F([1-9]|1\d|2[0-4])$/;

/**
 * The key `e` pressed, as its cap is labeled (`K`, `7`, `/`, `F5`, `↵`), or
 * undefined for one a shortcut can't take (arrows, Space, the modifiers…).
 * A letter is the layout's own, so ⌘Z is ⌘Z on AZERTY too; a digit or a
 * punctuation key is its cap's, whatever ⇧ makes it type.
 */
export function keyOf(e: Pressed): string | undefined {
  if (/^[a-z]$/i.test(e.key)) return e.key.toUpperCase();
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter !== null) return letter[1];
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit !== null) return digit[1];
  if (e.code in PUNCTUATION) return PUNCTUATION[e.code];
  if (FUNCTION_KEY.test(e.code)) return e.code;
  if (/^\d$/.test(e.key) || CAPS.has(e.key) || FUNCTION_KEY.test(e.key)) return e.key;
  if (e.key === "Enter") return "↵";
  return undefined;
}

/** Whether `e` presses `shortcut`. */
export function presses(e: Pressed, shortcut: SearchShortcut, mac = isMac()): boolean {
  if (e.altKey || !(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return false;
  return e.shiftKey === shortcut.shift && keyOf(e) === shortcut.key;
}

/** What a key pressed while the row listens does. */
export type Heard =
  | { kind: "cancel" }
  | { kind: "off" }
  | { kind: "set"; shortcut: SearchShortcut }
  | { kind: "refused"; sentence: string }
  /** Nothing: the row goes on listening (a modifier on its way, a key no shortcut takes). */
  | { kind: "ignored" };

const MODIFIERS = new Set(["Shift", "Meta", "Control", "Alt", "AltGraph", "OS", "CapsLock", "Fn"]);

/** The keys ICMM or the computer answers already, with what they do. */
function taken(mac: boolean): [SearchShortcut | "↵", string][] {
  const k = (key: string, shift = false): SearchShortcut => ({ shift, key });
  return [
    [k(","), "opens Settings"],
    ["↵", "presses a page’s main button"],
    ...(mac
      ? ([
          [k("Q"), "quits ICMM"],
          [k("W"), "closes the window"],
          [k("H"), "hides ICMM"],
          [k("M"), "minimizes the window"],
        ] as [SearchShortcut, string][])
      : [[k("W"), "closes the window"] as [SearchShortcut, string]]),
    [k("C"), "copies"],
    [k("V"), "pastes"],
    [k("X"), "cuts"],
    [k("A"), "selects all"],
    [k("Z"), "undoes typing"],
    [k("Z", true), "redoes typing"],
    ...(mac ? [] : [[k("Y"), "redoes typing"] as [SearchShortcut, string]]),
  ];
}

/** The line under the row while it listens. */
export function listeningHelp(mac = isMac()): string {
  return `Hold ${mac ? "⌘" : "Ctrl"} and press a key. Esc cancels. ⌫ turns the shortcut off.`;
}

/**
 * What `e` does while the row listens. Tab, and Space or Enter on the row's
 * own button, are the row's to handle before it asks.
 */
export function hear(e: Pressed, mac = isMac()): Heard {
  if (e.key === "Escape") return { kind: "cancel" };
  if (e.key === "Backspace" || e.key === "Delete") return { kind: "off" };
  if (MODIFIERS.has(e.key)) return { kind: "ignored" };
  if (e.altKey || (mac && e.ctrlKey)) {
    return {
      kind: "refused",
      sentence: mac
        ? "⌥ and ⌃ can’t be part of it. Hold ⌘, with ⇧ if you like."
        : "Alt can’t be part of it. Hold Ctrl, with ⇧ if you like.",
    };
  }
  // The Windows key with Ctrl is the computer's.
  if (!mac && e.metaKey) return { kind: "ignored" };
  if (!(mac ? e.metaKey : e.ctrlKey)) {
    return {
      kind: "refused",
      sentence: `A key alone would open Search as you type. Hold ${mac ? "⌘" : "Ctrl"} with it.`,
    };
  }
  const key = keyOf(e);
  if (key === undefined) return { kind: "ignored" };
  const shortcut = { shift: e.shiftKey, key };
  const answered = taken(mac).find(([t]) =>
    t === "↵" ? key === "↵" : sameShortcut(t, shortcut),
  );
  if (answered !== undefined) {
    return {
      kind: "refused",
      sentence: `${shortcutKeys(shortcut, mac)} ${answered[1]}. Press another.`,
    };
  }
  return { kind: "set", shortcut };
}
