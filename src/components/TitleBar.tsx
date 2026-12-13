import { getCurrentWindow } from "@tauri-apps/api/window";
import { useReplacerStore } from "../app/store";
import { formatShortcut, isMacPlatform } from "../app/types";
import {
  BrandMarkIcon,
  SearchIcon,
  WinCloseIcon,
  WinMaximizeIcon,
  WinMinimizeIcon,
} from "./Icons";

export function TitleBar() {
  const isMac = isMacPlatform();
  const paused = useReplacerStore((s) => s.settings.paused);
  const togglePaused = useReplacerStore((s) => s.togglePaused);
  const setCommandPaletteOpen = useReplacerStore((s) => s.setCommandPaletteOpen);

  async function handleMinimize() {
    try {
      await getCurrentWindow().minimize();
    } catch {
      // Browser preview fallback
    }
  }

  async function handleMaximize() {
    try {
      await getCurrentWindow().toggleMaximize();
    } catch {
      // Browser preview fallback
    }
  }

  async function handleClose() {
    try {
      await getCurrentWindow().close();
    } catch {
      // Browser preview fallback
    }
  }

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-left" data-tauri-drag-region>
        {isMac && <span className="titlebar-mac-spacer" aria-hidden="true" />}
        <div className="titlebar-brand" data-tauri-drag-region>
          <span className="brand-mark">
            <BrandMarkIcon />
          </span>
          <span>Replacer</span>
        </div>
      </div>

      <div className="titlebar-actions">
        <button
          type="button"
          className="cmd-trigger"
          onClick={() => setCommandPaletteOpen(true)}
          title={`Quick search (${formatShortcut("command")})`}
        >
          <SearchIcon size={13} />
          <span>Search settings & macros</span>
          <span className="kbd-chip">{formatShortcut("command")}</span>
        </button>

        <button
          type="button"
          className={`status-pill${paused ? " is-paused" : ""}`}
          onClick={() => void togglePaused()}
          title={`Toggle pause (${formatShortcut("pause")})`}
        >
          <span className="status-dot" aria-hidden="true" />
          <span>{paused ? "Paused" : "Active"}</span>
          <span className="kbd-chip">{formatShortcut("pause")}</span>
        </button>

        {!isMac && (
          <div className="caption-group">
            <button
              type="button"
              className="caption-btn"
              onClick={() => void handleMinimize()}
              aria-label="Minimize window"
            >
              <WinMinimizeIcon />
            </button>
            <button
              type="button"
              className="caption-btn"
              onClick={() => void handleMaximize()}
              aria-label="Maximize window"
            >
              <WinMaximizeIcon />
            </button>
            <button
              type="button"
              className="caption-btn close"
              onClick={() => void handleClose()}
              aria-label="Close window"
            >
              <WinCloseIcon />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
