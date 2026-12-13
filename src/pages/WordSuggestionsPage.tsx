import { useReplacerStore } from "../app/store";
import { formatShortcut } from "../app/types";
import { PageIcon } from "../components/Icons";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";
import { Switch } from "../components/Switch";

export function WordSuggestionsPage() {
  const settings = useReplacerStore((s) => s.settings);
  const stats = useReplacerStore((s) => s.suggestionStats);
  const saveSettings = useReplacerStore((s) => s.saveSettings);
  const clearLearnedSuggestions = useReplacerStore((s) => s.clearLearnedSuggestions);
  const pushToast = useReplacerStore((s) => s.pushToast);

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Word suggestions</h1>
          <p className="page-subtitle">
            Prefix completions from the local dictionary and next-word predictions learned exclusively from accepted picks.
          </p>
        </div>
      </header>

      <SettingsSection caption="Suggestion engine">
        <SettingsRow
          icon={<PageIcon page="suggestions" />}
          title="Show word suggestions"
          description="Surfaces up to 3 prefix or next-word candidates in the caret pill."
          control={
            <Switch
              label="Show word suggestions"
              checked={settings.engine.suggestions_enabled}
              onChange={(enabled) =>
                void saveSettings({
                  ...settings,
                  engine: { ...settings.engine, suggestions_enabled: enabled },
                  suggestions: { ...settings.suggestions, enabled },
                })
              }
            />
          }
        />
        <SettingsRow
          title="Accept top pick with Tab"
          description="Inserts the highlighted #1 candidate when suggestions are visible."
          control={
            <Switch
              label="Accept top pick with Tab"
              checked={settings.suggestions.accept_with_tab}
              onChange={(accept_with_tab) =>
                void saveSettings({
                  ...settings,
                  suggestions: { ...settings.suggestions, accept_with_tab },
                })
              }
            />
          }
        />
        <SettingsRow
          title={`Accept picks with ${formatShortcut("pick1")}..3`}
          description="Jump directly to candidate 1, 2, or 3 without lifting from home row."
          control={
            <Switch
              label="Accept picks with numbered shortcut"
              checked={settings.suggestions.accept_with_alt_numbers}
              onChange={(accept_with_alt_numbers) =>
                void saveSettings({
                  ...settings,
                  suggestions: { ...settings.suggestions, accept_with_alt_numbers },
                })
              }
            />
          }
        />
      </SettingsSection>

      <SettingsSection caption="Local prediction memory">
        <SettingsRow
          title="Learned unigrams"
          description="Words explicitly accepted via Tab or numbered pick."
          control={<span className="badge tnum">{stats.learned_unigrams}</span>}
        />
        <SettingsRow
          title="Learned bigrams & trigrams"
          description="Local two-word and three-word context pairs stored in SQLite."
          control={
            <span className="badge accent tnum">
              {stats.learned_bigrams} / {stats.learned_trigrams}
            </span>
          }
        />
        <SettingsRow
          title="Reset learned predictions"
          description="Clears the local n-gram table without removing macros or Word Guard entries."
          control={
            <button
              type="button"
              className="btn danger"
              onClick={() =>
                void clearLearnedSuggestions().then(() =>
                  pushToast({ message: "Cleared local n-gram predictions." })
                )
              }
            >
              Reset predictions
            </button>
          }
        />
      </SettingsSection>
    </div>
  );
}
