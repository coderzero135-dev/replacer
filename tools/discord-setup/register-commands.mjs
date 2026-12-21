#!/usr/bin/env node
// Registers all Replacer Helper slash commands with Discord (zero dependencies, Node 20+).
//
// Usage (PowerShell):
//   $env:DISCORD_APP_ID="your_application_id"
//   $env:DISCORD_BOT_TOKEN="your_bot_token"
//   $env:DISCORD_GUILD_ID="your_server_id"   # optional: instant guild registration
//   node tools/discord-setup/register-commands.mjs

const APP_ID = (process.env.DISCORD_APP_ID ?? "").trim();
const TOKEN = (process.env.DISCORD_BOT_TOKEN ?? "").trim();
const GUILD_ID = (process.env.DISCORD_GUILD_ID ?? "").trim();

if (!APP_ID || !TOKEN) {
  console.error("Set DISCORD_APP_ID and DISCORD_BOT_TOKEN before running.");
  process.exit(1);
}

const COMMANDS = [
  { name: "download", description: "Official Windows & macOS download links and checksums" },
  { name: "checksum", description: "PowerShell and macOS commands to verify SHA-256 hashes" },
  { name: "pricing", description: "14-day free trial, $10/yr Yearly, and $25 Lifetime details" },
  { name: "faq", description: "Quick answers about trial, privacy, and usage" },
  { name: "shortcut", description: "Keyboard shortcuts for pausing, Caret Pill, and undo" },
  { name: "privacy", description: "How Replacer keeps your data local and skips passwords" },
  { name: "support", description: "Get help with Replacer or open your license portal" },
  { name: "security", description: "How to privately report a security issue" },
];

const endpoint = GUILD_ID
  ? `https://discord.com/api/v10/applications/${APP_ID}/guilds/${GUILD_ID}/commands`
  : `https://discord.com/api/v10/applications/${APP_ID}/commands`;

const res = await fetch(endpoint, {
  method: "PUT",
  headers: {
    Authorization: `Bot ${TOKEN}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(COMMANDS),
});

if (!res.ok) {
  const text = await res.text().catch(() => "");
  console.error(`Failed (${res.status}): ${text}`);
  process.exit(1);
}

const registered = await res.json();
console.log(
  `Registered ${registered.length} slash commands${GUILD_ID ? ` in guild ${GUILD_ID}` : " globally"}:`
);
for (const cmd of registered) {
  console.log(`  /${cmd.name}`);
}
