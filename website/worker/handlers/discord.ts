import { verifyEd25519SignatureHex } from "../crypto.ts";
import type { WorkerEnv } from "../env.ts";

const APP_VERSION = "0.1.7";
const DOWNLOAD_BASE =
  "https://github.com/coderzero135-dev/replacer-downloads/releases/latest/download";
const BRAND_COLOR = 0x1d5c48;
const DARK_COLOR = 0x17231f;
const MAX_DISCORD_BODY_BYTES = 256 * 1024;
const DISCORD_TIMESTAMP_WINDOW_SECS = 5 * 60;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function isFreshDiscordTimestamp(timestamp: string, nowMs = Date.now()): boolean {
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  const timestampSecs = Number(timestamp);
  return (
    Number.isFinite(timestampSecs) &&
    Math.abs(Math.floor(nowMs / 1000) - timestampSecs) <= DISCORD_TIMESTAMP_WINDOW_SECS
  );
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

interface DiscordEmbed {
  title: string;
  color: number;
  description: string;
  footer?: { text: string };
}

function buildCommandEmbed(name: string): DiscordEmbed {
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

export async function handleDiscordRequest(
  request: Request,
  env: WorkerEnv,
  options?: { nowMs?: () => number }
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const publicKey = String(env.DISCORD_PUBLIC_KEY ?? "").trim();
  if (!publicKey) {
    return jsonResponse({ error: "Discord public key not configured" }, 500);
  }

  const signature = request.headers.get("x-signature-ed25519") ?? "";
  const timestamp = request.headers.get("x-signature-timestamp") ?? "";

  let rawBody: string;
  try {
    rawBody = await readBoundedText(request, MAX_DISCORD_BODY_BYTES);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "PAYLOAD_TOO_LARGE";
    return jsonResponse(
      { error: tooLarge ? "Interaction payload too large" : "Invalid request body" },
      tooLarge ? 413 : 400
    );
  }

  const nowMs = options?.nowMs ? options.nowMs() : Date.now();
  if (!isFreshDiscordTimestamp(timestamp, nowMs)) {
    return jsonResponse({ error: "Expired or invalid request timestamp" }, 401);
  }

  if (!verifyEd25519SignatureHex(publicKey, signature, `${timestamp}${rawBody}`)) {
    return jsonResponse({ error: "Invalid request signature" }, 401);
  }

  let interaction: Record<string, any>;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  if (interaction?.type === 1) {
    return jsonResponse({ type: 1 });
  }

  if (interaction?.type === 2) {
    const interactionId = String(interaction?.id ?? "");
    if (!/^\d{1,24}$/.test(interactionId)) {
      return jsonResponse({ error: "Invalid interaction ID" }, 400);
    }
    const commandName = String(interaction?.data?.name ?? "").toLowerCase();
    const embed = buildCommandEmbed(commandName);
    const ephemeral = commandName === "security";
    return jsonResponse({
      type: 4,
      data: {
        embeds: [embed],
        ...(ephemeral ? { flags: 64 } : {}),
      },
    });
  }

  return jsonResponse({ error: "Unsupported interaction type" }, 400);
}
