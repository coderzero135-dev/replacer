export type SeasonMode = "christmas" | "none";
export type ThemePreference = "system" | "light" | "dark";

const SEASON_STORAGE_KEY = "replacer.season.mode";
const THEME_STORAGE_KEY = "replacer.theme.preference";

/**
 * Seasonal winter mode is opt-in and off by default unless saved by the visitor.
 */
export function resolveInitialSeason(): SeasonMode {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(SEASON_STORAGE_KEY);
      if (saved === "christmas") {
        return "christmas";
      }
    } catch {
      // Ignore storage restrictions
    }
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

export function resolveInitialTheme(): ThemePreference {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "system" || saved === "light" || saved === "dark") {
        return saved;
      }
    } catch {
      // Ignore storage restrictions
    }
  }
  return "system";
}

export function saveThemePreference(theme: ThemePreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage restrictions
  }
}
