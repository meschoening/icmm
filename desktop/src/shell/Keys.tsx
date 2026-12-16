/**
 * A shortcut's keys as the OS writes them, with ⇧ in its own span, `.kbd-up`,
 * on every OS (#687; Max, 2026-12-09). Plex Mono has no ⇧ or ⌘, so a system
 * fallback draws them: Chromium's on macOS sits ⇧ low, which the canvas lifts
 * 1 px, but the app's WebViews draw it level unlifted. Measured over this
 * page at 12 px (the header's `.kbd`) and 13 px (Settings' `.ks-keys`):
 * macOS WebKit puts ⇧'s ink center within 0.13 px of ⌘'s and 0.00 px of the
 * key's; Edge 158 on Windows 11 (WebView2's Chromium) within 0.38 px of
 * Ctrl's and 0.25 px of the key's. Lifted 1 px it sits high in both, so the
 * span holds still; it stays the place to lift ⇧ should a WebView need it.
 */
import type { SearchShortcut } from "../wire/types.gen";
import { shortcutKeys } from "./searchShortcut";

export function Keys({ shortcut }: { shortcut: SearchShortcut }) {
  const keys = shortcutKeys(shortcut);
  const shift = keys.indexOf("⇧");
  if (shift < 0) return <>{keys}</>;
  return (
    <>
      {keys.slice(0, shift)}
      <span className="kbd-up">⇧</span>
      {keys.slice(shift + 1)}
    </>
  );
}
