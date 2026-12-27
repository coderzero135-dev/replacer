import crypto from "node:crypto";

// Discord HTTP Interactions endpoint for the Replacer Helper bot.
// Runs 100% free as a Vercel serverless function (no 24/7 bot hosting needed).
// Required env var: DISCORD_PUBLIC_KEY (hex string from Discord Developer Portal -> General Information).
export const config = {
  api: {
    bodyParser: false,
  },
};

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const APP_VERSION = "0.1.7";
const DOWNLOAD_BASE = "https://github.com/coderzero135-dev/replacer-downloads/releases/latest/download";
const BRAND_COLOR = 0x1d5c48;
const DARK_COLOR = 0x17231f;
const MAX_DISCORD_BODY_BYTES = 256 * 1024;
const DISCORD_TIMESTAMP_WINDOW_SECS = 5 * 60;
const MAX_RECENT_INTERACTIONS = 10_000;
const recentInteractions = new Map<string, number>();

async function readRawBody(req: any): Promise<string> {
  const contentLength = Number(req.headers?.["content-length"] ?? req.headers?.["Content-Length"]);
  if (Number.isFinite(contentLength) && contentLength > MAX_DISCORD_BODY_BYTES) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  const finish = (body: string) => {
    if (Buffer.byteLength(body, "utf8") > MAX_DISCORD_BODY_BYTES) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    return body;
  };
  if (Buffer.isBuffer(req.rawBody)) return finish(req.rawBody.toString("utf8"));
  if (typeof req.rawBody === "string") return finish(req.rawBody);
  if (typeof req.body === "string") return finish(req.body);
  if (req.body && typeof req.body === "object") return finish(JSON.stringify(req.body));
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_DISCORD_BODY_BYTES) throw new Error("PAYLOAD_TOO_LARGE");
    chunks.push(buf);
  }
  return finish(Buffer.concat(chunks).toString("utf8"));
}

function isFreshDiscordTimestamp(timestamp: string, nowMs = Date.now()): boolean {
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  const timestampSecs = Number(timestamp);
  return (
    Number.isFinite(timestampSecs) &&
    Math.abs(Math.floor(nowMs / 1000) - timestampSecs) <= DISCORD_TIMESTAMP_WINDOW_SECS
  );
}

function claimInteraction(id: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - DISCORD_TIMESTAMP_WINDOW_SECS * 1000;
  for (const [seenId, seenAt] of recentInteractions) {
    if (seenAt >= cutoff) break;
    recentInteractions.delete(seenId);
  }
  if (recentInteractions.has(id)) return false;
  if (recentInteractions.size >= MAX_RECENT_INTERACTIONS) return false;
  recentInteractions.set(id, nowMs);
  return true;
}

function headerValue(req: any, name: string): string | undefined {
  const val = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" ? val : undefined;
}

export function verifyDiscordSignature(
  publicKeyHex: string,
  signatureHex: string,
  timestamp: string,
  rawBody: string
): boolean {
  try {
    const cleanKey = publicKeyHex.trim();
    const cleanSig = signatureHex.trim();
    if (!/^[0-9a-fA-F]{64}$/.test(cleanKey) || !/^[0-9a-fA-F]{128}$/.test(cleanSig)) {
      return false;
    }
    const pubKey = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(cleanKey, "hex")]),
      format: "der",
      type: "spki",
    });
    return crypto.verify(
      null,
      Buffer.from(`${timestamp}${rawBody}`, "utf8"),
      pubKey,
      Buffer.from(cleanSig, "hex")
    );
  } catch {
    return false;
  }
}

interface DiscordEmbed {
  title: string;
  color: number;
  description: string;
  footer?: { text: string };
}

export function buildCommandEmbed(name: string): DiscordEmbed {
  const footer = { text: `Replacer v${APP_VERSION} · replacer.space` };
  switch (name) {
    case "download":
      return {
        title: `Download Replacer v${APP_VERSION}`,
        color: BRAND_COLOR,
        description:
          `Only download Replacer from official HTTPS links:\n\n` +
          `• **Windows (NSIS):** [Replacer_${APP_VERSION}_x64-setup.exe](${DOWNLOAD_BASE}/Replacer_${APP_VERSION}_x64-setup.exe)\n` +
          `• **Windows (MSI):** [Replacer_${APP_VERSION}_x64_en-US.msi](${DOWNLOAD_BASE}/Replacer_${APP_VERSION}_x64_en-US.msi)\n` +
          `• **macOS (Universal):** [Replacer_${APP_VERSION}_universal.dmg](${DOWNLOAD_BASE}/Replacer_${APP_VERSION}_universal.dmg)\n` +
          `• **Checksums:** [Windows SHA-256](${DOWNLOAD_BASE}/SHA256SUMS-x86_64-pc-windows-msvc.txt) · [macOS SHA-256](${DOWNLOAD_BASE}/SHA256SUMS-universal-apple-darwin.txt)\n\n` +
          `Use \`/checksum\` for verification commands.`,
        footer,
      };
    case "checksum":
      return {
        title: "Verify Your Download (SHA-256)",
        color: BRAND_COLOR,
        description:
          `Always compare your installer's hash against the published checksum file before running it.\n\n` +
          `**Windows PowerShell:**\n\`\`\`powershell\nGet-FileHash .\\Replacer_${APP_VERSION}_x64-setup.exe -Algorithm SHA256\n\`\`\`\n` +
          `**macOS Terminal:**\n\`\`\`bash\nshasum -a 256 ~/Downloads/Replacer_${APP_VERSION}_universal.dmg\n\`\`\`\n` +
          `If your OS shows an unexpected warning, do not bypass it — email \`support@replacer.space\`.`,
        footer,
      };
    case "pricing":
      return {
        title: "Replacer Pricing",
        color: BRAND_COLOR,
        description:
          `• **14-day free trial:** \`$0\` — every feature included, no card or account required.\n` +
          `• **Pro Yearly:** \`$10/year\` — 3 seats, all updates included.\n` +
          `• **Pro Lifetime:** \`$25 once\` — 3 seats, pay once and keep it.\n\n` +
          `Every paid plan includes a **30-day money-back guarantee**.\n` +
          `Buy or manage your license at [replacer.space/#pricing](https://replacer.space/#pricing).`,
        footer,
      };
    case "faq":
      return {
        title: "Frequently Asked Questions",
        color: DARK_COLOR,
        description:
          `**How does the trial work?**\n14 days with full features, no card required. Your saved macros and settings stay yours even after the trial ends.\n\n` +
          `**Does it touch password fields?**\nNo. Password controls and apps set to \`Off\` in App Rules are skipped automatically.\n\n` +
          `**Where is my data stored?**\nLocally in your user app-data SQLite database (\`replacer.db\`). Export anytime from **Backup and import**.\n\n` +
          `**How do I pause it?**\nPress \`Ctrl+Alt+A\` (Windows) or \`Ctrl+Option+A\` (macOS).`,
        footer,
      };
    case "shortcut":
      return {
        title: "Keyboard Shortcuts",
        color: DARK_COLOR,
        description:
          `• **Pause / Resume:** \`Ctrl+Alt+A\` (Windows) · \`Ctrl+Option+A\` (macOS)\n` +
          `• **Accept Caret Pill suggestion:** \`Tab\` or \`Alt+1..3\`\n` +
          `• **Undo last autocorrect:** \`Backspace\` within 2 seconds (repeating twice adds the word to Word Guard)\n` +
          `• **Command Palette (in app):** \`Ctrl+K\` (Windows) · \`Cmd+K\` (macOS)`,
        footer,
      };
    case "privacy":
      return {
        title: "Privacy Guarantees",
        color: DARK_COLOR,
        description:
          `• **Local-first storage:** Macros, settings, Word Guard, App Rules, and licenses stay in your local SQLite database (\`0700\`/\`0600\` on Unix/macOS).\n` +
          `• **No typed-text logging by default:** \`store_typed_text\` is \`false\` unless you explicitly enable it.\n` +
          `• **Password protection:** Password inputs and \`Off\` app rules bypass the engine completely.\n` +
          `• **Safe backups:** Exports never include license keys or trial anchor data.\n\n` +
          `Read more: [SECURITY.md](https://github.com/coderzero135-dev/replacer/blob/main/SECURITY.md)`,
        footer,
      };
    case "security":
      return {
        title: "Report a Security Issue",
        color: DARK_COLOR,
        description:
          `Please **do not** post vulnerabilities or \`RPL1\` license keys in public Discord channels.\n\n` +
          `• **Email:** \`support@replacer.space\` (subject: \`[SECURITY] Brief summary\`)\n` +
          `• **Acknowledgment:** within 48 hours\n` +
          `• **Policy:** [SECURITY.md](https://github.com/coderzero135-dev/replacer/blob/main/SECURITY.md)`,
        footer,
      };
    case "support":
    default:
      return {
        title: "Replacer Support",
        color: BRAND_COLOR,
        description:
          `Need help with installation, licensing, or a bug?\n\n` +
          `• **Website & Portal:** [replacer.space/#portal](https://replacer.space/#portal)\n` +
          `• **Support Email:** \`support@replacer.space\`\n` +
          `• **GitHub:** [coderzero135-dev/replacer](https://github.com/coderzero135-dev/replacer)\n\n` +
          `Never share your \`RPL1\` license key or payment receipt in public channels.`,
        footer,
      };
  }
}

export function createDiscordHandler(publicKeyOverride?: string) {
  return async function handler(req: any, res: any) {
    res.setHeader("Cache-Control", "no-store");

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const publicKey = (publicKeyOverride ?? process.env.DISCORD_PUBLIC_KEY ?? "").trim();
    if (!publicKey) {
      return res.status(500).json({ error: "Discord public key not configured" });
    }

    const signature = headerValue(req, "x-signature-ed25519") ?? "";
    const timestamp = headerValue(req, "x-signature-timestamp") ?? "";
    let rawBody: string;
    try {
      rawBody = await readRawBody(req);
    } catch (err) {
      const tooLarge = err instanceof Error && err.message === "PAYLOAD_TOO_LARGE";
      return res.status(tooLarge ? 413 : 400).json({
        error: tooLarge ? "Interaction payload too large" : "Invalid request body",
      });
    }

    if (!isFreshDiscordTimestamp(timestamp)) {
      return res.status(401).json({ error: "Expired or invalid request timestamp" });
    }

    if (!verifyDiscordSignature(publicKey, signature, timestamp, rawBody)) {
      return res.status(401).json({ error: "Invalid request signature" });
    }

    let interaction: any;
    try {
      interaction = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ error: "Invalid JSON payload" });
    }

    // Type 1: Discord PING verification handshake
    if (interaction?.type === 1) {
      return res.status(200).json({ type: 1 });
    }

    // Type 2: APPLICATION_COMMAND
    if (interaction?.type === 2) {
      const interactionId = String(interaction?.id ?? "");
      if (!/^\d{1,24}$/.test(interactionId)) {
        return res.status(400).json({ error: "Invalid interaction ID" });
      }
      if (!claimInteraction(interactionId)) {
        return res.status(409).json({ error: "Interaction already handled" });
      }
      const commandName = String(interaction?.data?.name ?? "").toLowerCase();
      const embed = buildCommandEmbed(commandName);
      // Respond ephemerally for /security and /support so users stay private, public for docs/links.
      const ephemeral = commandName === "security";
      return res.status(200).json({
        type: 4, // CHANNEL_MESSAGE_WITH_SOURCE
        data: {
          embeds: [embed],
          ...(ephemeral ? { flags: 64 } : {}),
        },
      });
    }

    return res.status(400).json({ error: "Unsupported interaction type" });
  };
}

export default createDiscordHandler();
