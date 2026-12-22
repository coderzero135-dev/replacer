import { useState } from "react";
import { DICTIONARY_LANGUAGES, nextLanguageList } from "../app/starterPacks";
import { useReplacerStore } from "../app/store";
import { Aggressiveness, DictionaryLanguage } from "../app/types";
import { PageIcon } from "../components/Icons";
import { Segmented } from "../components/Segmented";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";
import { Switch } from "../components/Switch";

const SANDBOX_CORRECTIONS: Record<string, string> = {
  teh: "the",
  hte: "the",
  recieve: "receive",
  seperate: "separate",
  defiantly: "definitely",
  definately: "definitely",
  occured: "occurred",
  untill: "until",
  wierd: "weird",
  accomodate: "accommodate",
  acheive: "achieve",
  calender: "calendar",
  adress: "address",
  becuase: "because",
  dont: "don't",
  cant: "can't",
};

function previewAutocorrectText(
  input: string,
  spell: {
    enabled: boolean;
    aggressiveness: Aggressiveness;
    ignore_uppercase: boolean;
    ignore_capitalized: boolean;
  },
  rules: {
    fix_standalone_i: boolean;
    fix_two_initial_capitals: boolean;
    fix_caps_lock_inversion: boolean;
    remove_space_before_punctuation: boolean;
    double_space_to_period: boolean;
    fix_contractions?: boolean;
    fix_repeated_words?: boolean;
    fix_a_an?: boolean;
  }
): { output: string; changes: string[] } {
  const changes: string[] = [];
  let text = input;
  if (rules.double_space_to_period) {
    const next = text.replace(/([A-Za-z0-9])  (?=\s|$)/g, "$1. ");
    if (next !== text) changes.push("double-space → period");
    text = next;
  }
  if (rules.remove_space_before_punctuation) {
    const next = text.replace(/ +([.,;:!?])/g, "$1");
    if (next !== text) changes.push("trimmed space before punctuation");
    text = next;
  }
  const contractions: Record<string, string> = {
    dont: "don't",
    doesnt: "doesn't",
    didnt: "didn't",
    cant: "can't",
    wont: "won't",
    shouldnt: "shouldn't",
    couldnt: "couldn't",
    wouldnt: "wouldn't",
    isnt: "isn't",
    arent: "aren't",
    im: "I'm",
    ive: "I've",
    youre: "you're",
    theyre: "they're",
    thats: "that's",
    whats: "what's",
  };
  const minLen =
    spell.aggressiveness === "conservative" ? 5 : spell.aggressiveness === "balanced" ? 4 : 3;

  const output = text.replace(/\b([A-Za-z]+)\b/g, (word) => {
    if (rules.fix_standalone_i && word === "i") {
      changes.push("i → I");
      return "I";
    }
    if ((rules.fix_contractions ?? true) && contractions[word.toLowerCase()]) {
      const target = contractions[word.toLowerCase()];
      const fixed =
        word.length >= 2 && word === word.toUpperCase()
          ? target.toUpperCase()
          : target.startsWith("I'")
            ? target
            : word[0] === word[0].toUpperCase()
              ? target[0].toUpperCase() + target.slice(1)
              : target;
      changes.push(`${word} → ${fixed}`);
      return fixed;
    }
    if (
      rules.fix_caps_lock_inversion &&
      word.length >= 2 &&
      word[0] === word[0].toLowerCase() &&
      word.slice(1) === word.slice(1).toUpperCase()
    ) {
      const fixed = word[0].toUpperCase() + word.slice(1).toLowerCase();
      changes.push(`${word} → ${fixed}`);
      return fixed;
    }
    if (
      rules.fix_two_initial_capitals &&
      word.length >= 3 &&
      word[0] === word[0].toUpperCase() &&
      word[1] === word[1].toUpperCase() &&
      word[2] === word[2].toLowerCase()
    ) {
      const fixed = word[0] + word[1].toLowerCase() + word.slice(2);
      changes.push(`${word} → ${fixed}`);
      return fixed;
    }
    if (!spell.enabled) return word;
    if (spell.ignore_uppercase && word.length >= 2 && word === word.toUpperCase()) return word;
    if (
      spell.ignore_capitalized &&
      word[0] === word[0].toUpperCase() &&
      word.slice(1) === word.slice(1).toLowerCase()
    ) {
      return word;
    }
    if (word.length < minLen) return word;
    const replacement = SANDBOX_CORRECTIONS[word.toLowerCase()];
    if (replacement) {
      const matched =
        word[0] === word[0].toUpperCase()
          ? replacement[0].toUpperCase() + replacement.slice(1)
          : replacement;
      changes.push(`${word} → ${matched}`);
      return matched;
    }
    return word;
  });
  return { output, changes };
}

export function TypoCasingPage() {
  const settings = useReplacerStore((s) => s.settings);
  const saveSettings = useReplacerStore((s) => s.saveSettings);
  const [sandboxText, setSandboxText] = useState(
    "i think THis is teh definately best hELLO world ."
  );
  const sandboxResult = previewAutocorrectText(
    sandboxText,
    settings.engine.spell,
    settings.engine.rules
  );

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
    const next = nextLanguageList(settings.engine.spell.languages, lang);
    if (!next) return;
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

      <SettingsSection caption="Offline grammar">
        <SettingsRow
          title="Fix common contractions"
          description='Restores apostrophes like "dont" → "don’t", "im" → "I’m", and "youre" → "you’re".'
          control={
            <Switch
              label="Fix common contractions"
              checked={settings.engine.rules.fix_contractions ?? true}
              onChange={(v) => updateRule("fix_contractions", v)}
            />
          }
        />
        <SettingsRow
          title="Detect repeated words"
          description='Flags accidental duplicates like "the the" or "is is" while allowing "had had".'
          control={
            <Switch
              label="Detect repeated words"
              checked={settings.engine.rules.fix_repeated_words ?? true}
              onChange={(v) => updateRule("fix_repeated_words", v)}
            />
          }
        />
        <SettingsRow
          title='Check "a" vs "an" articles'
          description='Matches article sound exceptions like "an hour" and "a university".'
          control={
            <Switch
              label='Check "a" vs "an" articles'
              checked={settings.engine.rules.fix_a_an ?? true}
              onChange={(v) => updateRule("fix_a_an", v)}
            />
          }
        />
      </SettingsSection>

      <SettingsSection caption="Live autocorrect sandbox">
        <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <textarea
            className="text-area mono"
            aria-label="Test autocorrect rules"
            placeholder="Type sample typos like teh, recieve, THis, hELLO, or i..."
            value={sandboxText}
            onChange={(e) => setSandboxText(e.target.value)}
            style={{ minHeight: 72 }}
          />
          <div className="warn-banner" role="status">
            <strong>Preview:</strong> <span className="mono">{sandboxResult.output || "—"}</span>
            {sandboxResult.changes.length > 0 && (
              <div style={{ marginTop: 4, fontSize: 12.5, opacity: 0.85 }}>
                Applied ({sandboxResult.changes.length}): {sandboxResult.changes.join(" · ")}
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn"
              onClick={() => setSandboxText("i think THis is teh definately best hELLO world .")}
            >
              Load sample typos
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setSandboxText("becuase I didnt recieve teh seperate adress untill API")}
            >
              Test CAPS &amp; spelling
            </button>
          </div>
        </div>
      </SettingsSection>
    </div>
  );
}
