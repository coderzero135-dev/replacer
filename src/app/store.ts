import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import {
  AppRuleMode,
  AppRuleRow,
  AppSettings,
  DiagnosticsSnapshot,
  ExpandOn,
  FixRow,
  ImportReport,
  isMacPlatform,
  LicenseStatus,
  MacroPreviewResult,
  MacroRow,
  OverviewStats,
  PageId,
  PasteMode,
  SuggestionStats,
  ThemeMode,
  ThemePalette,
  ToastMessage,
  UpsertMacroInput,
  WordGuardRow,
} from "./types";

export const DEFAULT_SETTINGS: AppSettings = {
  engine: {
    spell: {
      enabled: true,
      aggressiveness: "balanced",
      ignore_uppercase: true,
      ignore_capitalized: false,
      languages: ["en"],
    },
    rules: {
      capitalize_sentence_start: true,
      fix_standalone_i: true,
      fix_two_initial_capitals: true,
      fix_caps_lock_inversion: true,
      remove_space_before_punctuation: true,
      double_space_to_period: true,
    },
    suggestions_enabled: true,
    paste_mode: "auto",
  },
  suggestions: {
    enabled: true,
    accept_with_tab: true,
    accept_with_alt_numbers: true,
    max_items: 3,
  },
  caret_pill: {
    enabled: true,
    theme: "follow_app",
    placement: "below",
    opacity: 0.94,
    accent: "palette",
    vertical_offset: 8,
    auto_hide_seconds: 4,
    fade_ms: 150,
    show_shortcut_badges: true,
  },
  palette: "emerald",
  theme_mode: "system",
  pause_shortcut: isMacPlatform() ? "Ctrl+Option+A" : "Ctrl+Alt+A",
  voice_shortcut: isMacPlatform() ? "Ctrl+Option+V" : "Ctrl+Alt+V",
  store_typed_text: false,
  launch_at_login: true,
  onboarding_completed: false,
  paused: false,
};

export const EMPTY_OVERVIEW: OverviewStats = {
  total_fixes: 0,
  today_fixes: 0,
  macros_expanded: 0,
  autocorrects: 0,
  casing_fixes: 0,
  punctuation_fixes: 0,
  suggestion_accepts: 0,
  active_macros_count: 0,
  word_guard_count: 0,
  estimated_keystrokes_saved: 0,
  daily_counts: [],
};

export const EMPTY_SUGGESTION_STATS: SuggestionStats = {
  learned_unigrams: 0,
  learned_bigrams: 0,
  learned_trigrams: 0,
};

export const EMPTY_LICENSE_STATUS: LicenseStatus = {
  active: false,
  tier: "free",
  email: null,
  seats: 1,
  issued_at: null,
  updates_until: null,
  build_date: "2026-12-15",
  trial_active: true,
  trial_expired: false,
  tampered: false,
  trial_days_remaining: 14,
  trial_started_utc: null,
  trial_ends_at: null,
  error_kind: null,
  error: null,
};

export function formatLocalDateYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatLocalTimeHm(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function applyLocalDateOffset(base: Date, sign: number, amount: number, unit: string): Date {
  const out = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const delta = sign * amount;
  switch (unit.toLowerCase()) {
    case "d":
      out.setDate(out.getDate() + delta);
      break;
    case "w":
      out.setDate(out.getDate() + delta * 7);
      break;
    case "m": {
      const targetDay = out.getDate();
      out.setDate(1);
      out.setMonth(out.getMonth() + delta);
      const lastDay = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
      out.setDate(Math.min(targetDay, lastDay));
      break;
    }
    case "y": {
      const targetDay = out.getDate();
      out.setDate(1);
      out.setFullYear(out.getFullYear() + delta);
      const lastDay = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
      out.setDate(Math.min(targetDay, lastDay));
      break;
    }
  }
  return out;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function invokeSafe<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  try {
    return await invoke<T>(command, args);
  } catch {
    return null;
  }
}

function errorMessage(err: unknown): string {
  return typeof err === "string" ? err : err instanceof Error ? err.message : String(err);
}

interface ReplacerStore {
  activePage: PageId;
  settings: AppSettings;
  overview: OverviewStats;
  macros: MacroRow[];
  wordGuard: WordGuardRow[];
  appRules: AppRuleRow[];
  fixes: FixRow[];
  suggestionStats: SuggestionStats;
  diagnostics: DiagnosticsSnapshot | null;
  license: LicenseStatus;
  commandPaletteOpen: boolean;
  toasts: ToastMessage[];
  loaded: boolean;

  setActivePage: (page: PageId) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  bootstrap: () => Promise<void>;
  refreshOverviewAndDiagnostics: () => Promise<void>;
  saveSettings: (next: AppSettings) => Promise<void>;
  setPalette: (palette: ThemePalette) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  togglePaused: () => Promise<void>;

  loadMacros: (search?: string, group?: string) => Promise<void>;
  upsertMacro: (input: UpsertMacroInput) => Promise<MacroRow | null>;
  deleteMacro: (id: number) => Promise<boolean>;
  previewMacro: (
    typedTrigger: string,
    body: string,
    expandOn: ExpandOn,
    pasteMode?: PasteMode | null
  ) => Promise<MacroPreviewResult>;

  loadWordGuard: () => Promise<void>;
  addWordGuard: (word: string) => Promise<WordGuardRow | null>;
  removeWordGuard: (id: number) => Promise<void>;

  loadAppRules: () => Promise<void>;
  upsertAppRule: (appId: string, mode: AppRuleMode) => Promise<AppRuleRow | null>;
  deleteAppRule: (id: number) => Promise<void>;

  loadFixes: () => Promise<void>;
  deleteFix: (id: number) => Promise<void>;
  clearHistory: () => Promise<void>;
  forgetEverything: () => Promise<void>;

  clearLearnedSuggestions: () => Promise<void>;
  exportBackupJson: () => Promise<string | null>;
  importBackupJson: (jsonStr: string, replaceExisting: boolean) => Promise<ImportReport | null>;
  importEspansoYaml: (yamlStr: string) => Promise<ImportReport | null>;
  activateLicense: (key: string) => Promise<{ ok: boolean; error?: string }>;
  deactivateLicense: () => Promise<void>;

  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
}

export const useReplacerStore = create<ReplacerStore>((set, get) => ({
  activePage: "overview",
  settings: DEFAULT_SETTINGS,
  overview: EMPTY_OVERVIEW,
  macros: [],
  wordGuard: [],
  appRules: [],
  fixes: [],
  suggestionStats: EMPTY_SUGGESTION_STATS,
  diagnostics: null,
  license: EMPTY_LICENSE_STATUS,
  commandPaletteOpen: false,
  toasts: [],
  loaded: false,

  setActivePage: (page) => set({ activePage: page }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  bootstrap: async () => {
    const [
      settings,
      overview,
      macros,
      wordGuard,
      appRules,
      fixes,
      suggestionStats,
      diagnostics,
      license,
    ] = await Promise.all([
      invokeSafe<AppSettings>("get_settings"),
      invokeSafe<OverviewStats>("get_overview_stats"),
      invokeSafe<MacroRow[]>("list_macros", { search: null, group: null }),
      invokeSafe<WordGuardRow[]>("list_word_guard"),
      invokeSafe<AppRuleRow[]>("list_app_rules"),
      invokeSafe<FixRow[]>("list_fixes", { limit: 100, offset: 0 }),
      invokeSafe<SuggestionStats>("get_suggestion_stats"),
      invokeSafe<DiagnosticsSnapshot>("get_diagnostics_info"),
      invokeSafe<LicenseStatus>("get_license_status"),
    ]);
    set({
      settings: settings ?? DEFAULT_SETTINGS,
      overview: overview ?? EMPTY_OVERVIEW,
      macros: macros ?? [],
      wordGuard: wordGuard ?? [],
      appRules: appRules ?? [],
      fixes: fixes ?? [],
      suggestionStats: suggestionStats ?? EMPTY_SUGGESTION_STATS,
      diagnostics,
      license: license ?? EMPTY_LICENSE_STATUS,
      loaded: true,
    });
  },

  refreshOverviewAndDiagnostics: async () => {
    const [overview, fixes, suggestionStats, diagnostics, wordGuard] = await Promise.all([
      invokeSafe<OverviewStats>("get_overview_stats"),
      invokeSafe<FixRow[]>("list_fixes", { limit: 100, offset: 0 }),
      invokeSafe<SuggestionStats>("get_suggestion_stats"),
      invokeSafe<DiagnosticsSnapshot>("get_diagnostics_info"),
      invokeSafe<WordGuardRow[]>("list_word_guard"),
    ]);
    set((s) => ({
      overview: overview ?? s.overview,
      fixes: fixes ?? s.fixes,
      suggestionStats: suggestionStats ?? s.suggestionStats,
      diagnostics: diagnostics ?? s.diagnostics,
      wordGuard: wordGuard ?? s.wordGuard,
    }));
  },

  saveSettings: async (next) => {
    if (isTauriRuntime()) {
      try {
        const persisted = await invoke<AppSettings>("update_settings", { settings: next });
        set({ settings: persisted });
      } catch (err) {
        get().pushToast({
          message: errorMessage(err),
          actionLabel: "License",
          onAction: () => get().setActivePage("preferences"),
        });
      }
      return;
    }
    set({ settings: next });
  },

  setPalette: async (palette) => {
    await get().saveSettings({ ...get().settings, palette });
  },

  setThemeMode: async (theme_mode) => {
    await get().saveSettings({ ...get().settings, theme_mode });
  },

  togglePaused: async () => {
    const serverPaused = await invokeSafe<boolean>("toggle_paused");
    const nextPaused = serverPaused ?? !get().settings.paused;
    set({
      settings: {
        ...get().settings,
        paused: nextPaused,
      },
    });
  },

  loadMacros: async (search, group) => {
    const rows = await invokeSafe<MacroRow[]>("list_macros", {
      search: search ?? null,
      group: group ?? null,
    });
    if (rows) set({ macros: rows });
  },

  upsertMacro: async (input) => {
    if (isTauriRuntime()) {
      try {
        const saved = await invoke<MacroRow>("upsert_macro", { input });
        await get().loadMacros();
        await get().refreshOverviewAndDiagnostics();
        return saved;
      } catch (err) {
        get().pushToast({
          message: errorMessage(err),
          actionLabel: "Upgrade",
          onAction: () => get().setActivePage("preferences"),
        });
        return null;
      }
    }
    // Browser preview fallback
    const now = Math.floor(Date.now() / 1000);
    const fallback: MacroRow = {
      id: input.id ?? Date.now(),
      trigger: input.trigger.trim(),
      body: input.body,
      group: input.group || "All",
      expand_on: input.expand_on,
      use_count: 0,
      created_at: now,
      updated_at: now,
    };
    set((s) => {
      const idx = s.macros.findIndex((m) => m.id === fallback.id);
      const next = [...s.macros];
      if (idx >= 0) next[idx] = fallback;
      else next.unshift(fallback);
      return { macros: next };
    });
    return fallback;
  },

  deleteMacro: async (id) => {
    const ok = await invokeSafe<boolean>("delete_macro", { id });
    if (ok !== null) {
      await get().loadMacros();
      await get().refreshOverviewAndDiagnostics();
      return ok;
    }
    set((s) => ({ macros: s.macros.filter((m) => m.id !== id) }));
    return true;
  },

  previewMacro: async (typedTrigger, body, expandOn, pasteModeOverride) => {
    const res = await invokeSafe<MacroPreviewResult>("preview_macro", {
      typedTrigger,
      body,
      expandOn,
      pasteMode: pasteModeOverride ?? null,
      clipboard: "clipboard-text",
      promptValues: null,
    });
    if (res) return res;
    const suffix = expandOn === "space" ? " " : "";
    const now = new Date();
    const todayStr = formatLocalDateYmd(now);
    const timeStr = formatLocalTimeHm(now);
    const fields: string[] = [];
    const seenFields = new Set<string>();
    const rendered = body
      .replace(/\{\{([^}]+)\}\}/g, (match, rawExpr: string) => {
        const expr = rawExpr.trim();
        if (expr === "cursor") return "";
        if (expr === "date") return todayStr;
        if (expr === "time") return timeStr;
        if (expr === "clipboard") return "clipboard-text";
        const offsetMatch = expr.match(/^date\s*([+-])\s*(\d+)\s*([dwmy])$/i);
        if (offsetMatch) {
          const sign = offsetMatch[1] === "-" ? -1 : 1;
          const amount = Number.parseInt(offsetMatch[2], 10);
          return formatLocalDateYmd(applyLocalDateOffset(now, sign, amount, offsetMatch[3]));
        }
        if (/^[a-zA-Z0-9_\- ]+$/.test(expr)) {
          if (!seenFields.has(expr)) {
            seenFields.add(expr);
            fields.push(expr);
          }
          return match;
        }
        return match;
      })
      .replace(/\{date\}/g, todayStr)
      .replace(/\{time\}/g, timeStr)
      .replace(/\{clipboard\}/g, "clipboard-text");
    const pasteMode = pasteModeOverride ?? get().settings.engine.paste_mode ?? "auto";
    return {
      rendered: rendered + suffix,
      needs_prompt: fields.length > 0,
      fields,
      caret_left_chars: 0,
      uses_clipboard_paste:
        pasteMode === "collective_paste" ||
        (pasteMode === "auto" && (rendered.includes("\n") || rendered.length > 200)),
    };
  },

  loadWordGuard: async () => {
    const rows = await invokeSafe<WordGuardRow[]>("list_word_guard");
    if (rows) set({ wordGuard: rows });
  },

  addWordGuard: async (word) => {
    const clean = word.trim().toLowerCase();
    if (!clean) return null;
    const saved = await invokeSafe<WordGuardRow>("add_word_guard", { word: clean });
    if (saved) {
      await get().loadWordGuard();
      await get().refreshOverviewAndDiagnostics();
      return saved;
    }
    const local: WordGuardRow = { id: Date.now(), word: clean };
    set((s) => ({ wordGuard: [...s.wordGuard, local] }));
    return local;
  },

  removeWordGuard: async (id) => {
    const ok = await invokeSafe<boolean>("remove_word_guard", { id });
    if (ok !== null) {
      await get().loadWordGuard();
      await get().refreshOverviewAndDiagnostics();
      return;
    }
    set((s) => ({ wordGuard: s.wordGuard.filter((w) => w.id !== id) }));
  },

  loadAppRules: async () => {
    const rows = await invokeSafe<AppRuleRow[]>("list_app_rules");
    if (rows) set({ appRules: rows });
  },

  upsertAppRule: async (appId, mode) => {
    const clean = appId.trim().toLowerCase();
    if (!clean) return null;
    if (isTauriRuntime()) {
      try {
        const saved = await invoke<AppRuleRow>("upsert_app_rule", { appId: clean, mode });
        await get().loadAppRules();
        await get().refreshOverviewAndDiagnostics();
        return saved;
      } catch (err) {
        get().pushToast({
          message: errorMessage(err),
          actionLabel: "Upgrade",
          onAction: () => get().setActivePage("preferences"),
        });
        return null;
      }
    }
    const local: AppRuleRow = { id: Date.now(), app_id: clean, mode };
    set((s) => ({
      appRules: [...s.appRules.filter((r) => r.app_id !== clean), local],
    }));
    return local;
  },

  deleteAppRule: async (id) => {
    const ok = await invokeSafe<boolean>("delete_app_rule", { id });
    if (ok !== null) {
      await get().loadAppRules();
      await get().refreshOverviewAndDiagnostics();
      return;
    }
    set((s) => ({ appRules: s.appRules.filter((r) => r.id !== id) }));
  },

  loadFixes: async () => {
    const rows = await invokeSafe<FixRow[]>("list_fixes", { limit: 100, offset: 0 });
    if (rows) set({ fixes: rows });
  },

  deleteFix: async (id) => {
    const ok = await invokeSafe<boolean>("delete_fix", { id });
    if (ok !== null) {
      await get().refreshOverviewAndDiagnostics();
      return;
    }
    set((s) => ({ fixes: s.fixes.filter((f) => f.id !== id) }));
  },

  clearHistory: async () => {
    await invokeSafe<void>("clear_history");
    await get().refreshOverviewAndDiagnostics();
  },

  forgetEverything: async () => {
    await invokeSafe<void>("forget_everything");
    await get().bootstrap();
  },

  clearLearnedSuggestions: async () => {
    await invokeSafe<void>("clear_learned_suggestions");
    await get().refreshOverviewAndDiagnostics();
  },

  exportBackupJson: async () => {
    return await invokeSafe<string>("export_backup_json_cmd");
  },

  importBackupJson: async (jsonStr, replaceExisting) => {
    const rep = await invokeSafe<ImportReport>("import_backup_json_cmd", {
      jsonStr,
      replaceExisting,
    });
    if (rep) await get().bootstrap();
    return rep;
  },

  importEspansoYaml: async (yamlStr) => {
    if (isTauriRuntime()) {
      try {
        const rep = await invoke<ImportReport>("import_espanso_yaml_cmd", { yamlStr });
        await get().bootstrap();
        return rep;
      } catch (err) {
        get().pushToast({
          message: errorMessage(err),
          actionLabel: "Upgrade",
          onAction: () => get().setActivePage("preferences"),
        });
        return null;
      }
    }
    return null;
  },

  activateLicense: async (key) => {
    try {
      const status = await invoke<LicenseStatus>("activate_license", { key });
      set({ license: status });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: typeof err === "string" ? err : String(err) };
    }
  },

  deactivateLicense: async () => {
    const status = await invokeSafe<LicenseStatus>("deactivate_license");
    set({ license: status ?? EMPTY_LICENSE_STATUS });
  },

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, 5000);
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));
