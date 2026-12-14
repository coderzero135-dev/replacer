import { DictionaryLanguage, MacroRow, UpsertMacroInput } from "./types";

export interface StarterMacroTemplate {
  trigger: string;
  body: string;
  group: string;
}

export interface StarterPackSpec {
  id: string;
  name: string;
  summary: string;
  items: StarterMacroTemplate[];
}

export const STARTER_PACKS: StarterPackSpec[] = [
  {
    id: "chat",
    name: "Chat & Discord",
    summary: "Quick everyday replies",
    items: [
      { trigger: "omw", body: "on my way there now!", group: "Chat" },
      { trigger: "brb", body: "be right back in a few minutes", group: "Chat" },
      { trigger: "lgtm", body: "Looks good to me — ready to ship!", group: "Chat" },
    ],
  },
  {
    id: "support",
    name: "Support Desk",
    summary: "Ticket troubleshooting",
    items: [
      {
        trigger: "tysup",
        body: "Thanks for reaching out! We received your ticket and are checking this now.",
        group: "Support",
      },
      {
        trigger: "repro",
        body: "Could you share your OS version and a quick screenshot so we can reproduce this right away?",
        group: "Support",
      },
      {
        trigger: "fixed",
        body: "This fix is live now — please update to the latest build and let us know if everything looks good!",
        group: "Support",
      },
    ],
  },
  {
    id: "email",
    name: "Work Email & Dates",
    summary: "Signatures & follow-ups",
    items: [
      { trigger: "sig", body: "Best,\n{{your_name}} · {date}", group: "Email" },
      {
        trigger: "fup",
        body: "Hi {{name}},\n\nChecking in on this from earlier — let me know when works best for you by {{date+3d}}.",
        group: "Email",
      },
      { trigger: "todayd", body: "{date} @ {time}", group: "Email" },
    ],
  },
];

export const DICTIONARY_LANGUAGES: Array<{ id: DictionaryLanguage; label: string }> = [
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

export function nextLanguageList(
  current: DictionaryLanguage[] | undefined,
  lang: DictionaryLanguage
): DictionaryLanguage[] | null {
  const active = current && current.length > 0 ? current : (["en"] as DictionaryLanguage[]);
  const exists = active.includes(lang);
  if (exists && active.length === 1) {
    return null;
  }
  return exists ? active.filter((l) => l !== lang) : [...active, lang];
}

export async function installStarterPackMacros(
  packId: string,
  existingMacros: MacroRow[],
  upsertMacro: (input: UpsertMacroInput) => Promise<MacroRow | null>
): Promise<{ packName: string; added: number; firstCreated: MacroRow | null }> {
  const pack = STARTER_PACKS.find((p) => p.id === packId);
  if (!pack) return { packName: "Starter pack", added: 0, firstCreated: null };
  const existing = new Set(existingMacros.map((m) => m.trigger.toLowerCase()));
  let added = 0;
  let firstCreated: MacroRow | null = null;
  for (const item of pack.items) {
    if (existing.has(item.trigger.toLowerCase())) continue;
    const created = await upsertMacro({
      id: null,
      trigger: item.trigger,
      body: item.body,
      group: item.group,
      expand_on: "space",
    });
    if (!created) break;
    added += 1;
    if (!firstCreated) firstCreated = created;
  }
  return { packName: pack.name, added, firstCreated };
}
