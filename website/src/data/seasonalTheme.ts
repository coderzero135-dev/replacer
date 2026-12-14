export type SeasonMode = "christmas" | "none";

const SEASON_STORAGE_KEY = "replacer.season.mode";

/**
 * Automatically enables the winter/Christmas seasonal theme between Dec 1 and Jan 7,
 * while honoring any explicit visitor toggle saved in localStorage.
 */
export function resolveInitialSeason(now: Date = new Date()): SeasonMode {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(SEASON_STORAGE_KEY);
      if (saved === "christmas" || saved === "none") {
        return saved;
      }
    } catch {
      // Ignore storage restrictions
    }
  }
  const month = now.getMonth(); // 0 = Jan, 11 = Dec
  const day = now.getDate();
  if (month === 11 || (month === 0 && day <= 7)) {
    return "christmas";
  }
  return "none";
}

export function saveSeasonPreference(mode: SeasonMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEASON_STORAGE_KEY, mode);
  } catch {
    // Ignore storage restrictions
  }
}
