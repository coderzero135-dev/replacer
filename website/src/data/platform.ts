import { INSTALLER_FILENAMES } from "./siteData";

export type ClientOs = "windows" | "macos";

const STORAGE_KEY = "replacer.os";

export function detectClientOs(): ClientOs {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "windows";
  }
  const uaDataPlatform = (
    navigator as Navigator & { userAgentData?: { platform?: string } }
  ).userAgentData?.platform;
  const raw = `${uaDataPlatform ?? ""} ${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`.toLowerCase();
  if (/(iphone|ipad|ipod)/.test(raw)) {
    return "windows";
  }
  if (raw.includes("mac")) {
    return "macos";
  }
  return "windows";
}

export function resolveInitialOs(): ClientOs {
  if (typeof window === "undefined") return "windows";
  const param = new URLSearchParams(window.location.search).get("os")?.toLowerCase();
  if (param === "mac" || param === "macos" || param === "darwin") return "macos";
  if (param === "win" || param === "windows") return "windows";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "macos" || saved === "windows") return saved;
  } catch {
    // Ignore storage access errors
  }
  return detectClientOs();
}

export function saveOsPreference(os: ClientOs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, os);
  } catch {
    // Ignore storage access errors
  }
}

export function getOsCopy(os: ClientOs) {
  const isMac = os === "macos";
  return {
    isMac,
    name: isMac ? "macOS" : "Windows",
    versionLabel: isMac ? "macOS 13+" : "Windows 11",
    otherVersionLabel: isMac ? "Windows 11" : "macOS 13+",
    pauseShortcut: isMac ? "Ctrl+Option+A" : "Ctrl+Alt+A",
    altKey: isMac ? "Option" : "Alt",
    downloadButtonLabel: isMac ? "Download for macOS" : "Download for Windows",
    installerName: isMac ? INSTALLER_FILENAMES.macosDmg : INSTALLER_FILENAMES.windowsExe,
    checksumName: isMac ? INSTALLER_FILENAMES.macosSums : INSTALLER_FILENAMES.windowsSums,
    devicePlaceholder: isMac ? "e.g. Main MacBook Pro" : "e.g. Main Windows PC",
    stepOneBody: isMac
      ? "Run the installer once (about 13 MB on macOS, 7 MB on Windows). Replacer stays in your menu bar and pauses anytime with Ctrl+Option+A."
      : "Run the installer once (about 7 MB on Windows, 13 MB on macOS). Replacer stays in your tray or menu bar and pauses anytime with Ctrl+Alt+A.",
  };
}
