import { useReplacerStore } from "../app/store";
import { Aggressiveness, DictionaryLanguage } from "../app/types";

const DICTIONARY_LANGUAGES: Array<{ id: DictionaryLanguage; label: string }> = [
  { id: "en", label: "English (82k)" },
  { id: "es", label: "Spanish" },
  { id: "fr", label: "French" },
  { id: "de", label: "German" },
  { id: "pt", label: "Portuguese" },
  { id: "it", label: "Italian" },
  { id: "nl", label: "Dutch" },
  { id: "pl", label: "Polish" },
  { id: "tr", label: "Turkish" },
];
import { PageIcon } from "../components/Icons";
import { Segmented } from "../components/Segmented";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";
import { Switch } from "../components/Switch";

export function TypoCasingPage() {
  const settings = useReplacerStore((s) => s.settings);
  const saveSettings = useReplacerStore((s) => s.saveSettings);

  function updateSpell<K extends keyof typeof settings.engine.spell>(
    key: K,
    val: (typeof settings.engine.spell)[K]
  ) {
    void saveSettings({
      ...settings,
      engine: {
        ...settings.engine,
        spell: { ...settings.engine.spell, [key]: val },
      },
    });
  }

  const activeLanguages: DictionaryLanguage[] =
    settings.engine.spell.languages && settings.engine.spell.languages.length > 0
      ? settings.engine.spell.languages
      : ["en"];

  function toggleLanguage(lang: DictionaryLanguage) {
    const exists = activeLanguages.includes(lang);
    if (exists && activeLanguages.length === 1) {
      return;
    }
    const next = exists
      ? activeLanguages.filter((l) => l !== lang)
      : [...activeLanguages, lang];
    updateSpell("languages", next);
  }

  function updateRule<K extends keyof typeof settings.engine.rules>(
    key: K,
    val: (typeof settings.engine.rules)[K]
  ) {
    void saveSettings({
      ...settings,
      engine: {
        ...settings.engine,
        rules: { ...settings.engine.rules, [key]: val },
      },
    });
  }

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Typo and casing</h1>
          <p className="page-subtitle">
            Local SymSpell correction thresholds, smart exclusions, capitalization, and punctuation cleanup.
          </p>
        </div>
      </header>

      <SettingsSection caption="SymSpell autocorrect">
        <SettingsRow
          icon={<PageIcon page="typo_casing" />}
          title="Enable spelling autocorrect"
          description="Runs 100% offline using an 82,768-word English corpus plus 8 bundled languages."
          control={
            <Switch
              label="Enable spelling autocorrect"
              checked={settings.engine.spell.enabled}
              onChange={(v) => updateSpell("enabled", v)}
            />
          }
        />
        <SettingsRow
          title="Dictionary languages"
          description="Select one or combine multiple offline dictionaries simultaneously."
          control={
            <div className="swatch-grid" role="group" aria-label="Dictionary languages">
              {DICTIONARY_LANGUAGES.map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  className="swatch-btn"
                  aria-pressed={activeLanguages.includes(lang.id)}
                  onClick={() => toggleLanguage(lang.id)}
                >
                  <span>{lang.label}</span>
                </button>
              ))}
            </div>
          }
        />
        <SettingsRow
          title="Aggressiveness"
          description={
            settings.engine.spell.aggressiveness === "conservative"
              ? "Edit distance 1, minimum word length 5."
              : settings.engine.spell.aggressiveness === "balanced"
                ? "Edit distance 2, minimum word length 4."
                : "Edit distance 2, minimum word length 3."
          }
          control={
            <Segmented<Aggressiveness>
              id="typo-aggr"
              ariaLabel="Spell aggressiveness"
              value={settings.engine.spell.aggressiveness}
              options={[
                { value: "conservative", label: "Conservative" },
                { value: "balanced", label: "Balanced" },
                { value: "bold", label: "Bold" },
              ]}
              onChange={(v) => updateSpell("aggressiveness", v)}
            />
          }
        />
        <SettingsRow
          title="Ignore ALL CAPS words"
          description="Skip acronyms and uppercase identifiers like API or ASAP."
          control={
            <Switch
              label="Ignore ALL CAPS words"
              checked={settings.engine.spell.ignore_uppercase}
              onChange={(v) => updateSpell("ignore_uppercase", v)}
            />
          }
        />
        <SettingsRow
          title="Ignore Capitalized words"
          description="Skip proper nouns or TitleCase words from automatic spell replacement."
          control={
            <Switch
              label="Ignore Capitalized words"
              checked={settings.engine.spell.ignore_capitalized}
              onChange={(v) => updateSpell("ignore_capitalized", v)}
            />
          }
        />
      </SettingsSection>

      <SettingsSection caption="Capitalization">
        <SettingsRow
          title="Capitalize sentence start"
          description="Automatically capitalize the first word after sentence endings or newlines."
          control={
            <Switch
              label="Capitalize sentence start"
              checked={settings.engine.rules.capitalize_sentence_start}
              onChange={(v) => updateRule("capitalize_sentence_start", v)}
            />
          }
        />
        <SettingsRow
          title='Fix standalone "i" to "I"'
          description="Promotes lowercase standalone i on word boundaries."
          control={
            <Switch
              label='Fix standalone "i" to "I"'
              checked={settings.engine.rules.fix_standalone_i}
              onChange={(v) => updateRule("fix_standalone_i", v)}
            />
          }
        />
        <SettingsRow
          title="Fix two initial capitals"
          description='Normalizes accidental shift-hold like "THis" to "This".'
          control={
            <Switch
              label="Fix two initial capitals"
              checked={settings.engine.rules.fix_two_initial_capitals}
              onChange={(v) => updateRule("fix_two_initial_capitals", v)}
            />
          }
        />
        <SettingsRow
          title="Fix Caps Lock inversion"
          description='Reverses accidental Caps Lock shift like "hELLO" to "Hello".'
          control={
            <Switch
              label="Fix Caps Lock inversion"
              checked={settings.engine.rules.fix_caps_lock_inversion}
              onChange={(v) => updateRule("fix_caps_lock_inversion", v)}
            />
          }
        />
      </SettingsSection>

      <SettingsSection caption="Punctuation">
        <SettingsRow
          title="Remove stray space before punctuation"
          description="Trims accidental space typed directly before . , ; : ! ?"
          control={
            <Switch
              label="Remove stray space before punctuation"
              checked={settings.engine.rules.remove_space_before_punctuation}
              onChange={(v) => updateRule("remove_space_before_punctuation", v)}
            />
          }
        />
        <SettingsRow
          title="Double-space inserts period"
          description='Converts two consecutive spaces after a word into ". "'
          control={
            <Switch
              label="Double-space inserts period"
              checked={settings.engine.rules.double_space_to_period}
              onChange={(v) => updateRule("double_space_to_period", v)}
            />
          }
        />
      </SettingsSection>
    </div>
  );
}
