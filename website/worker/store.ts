import type { D1DatabaseLike } from "./env.ts";
import { sha256Hex } from "./crypto.ts";

export const BACKUP_CHUNK_SIZE = 500_000;

export interface VersionedRecord<T> {
  data: T;
  version: number;
}

export interface WebhookEventRecord {
  status: "pending" | "completed" | "failed";
  provider: string;
  eventType: string;
  licenseId?: string | null;
  startedAt: string;
  updatedAt: string;
}

export interface PortalDataStore {
  getAccount<T>(email: string): Promise<VersionedRecord<T> | null>;
  saveAccount<T>(
    email: string,
    data: T,
    expectedVersion: number | null,
    nowIso: string
  ): Promise<{ ok: boolean; version: number }>;
  saveBackupJson(email: string, rawJson: string): Promise<void>;
  loadBackupJson(email: string): Promise<string | null>;
  consumeRateLimit(
    bucketRaw: string,
    limit: number,
    windowSecs: number,
    nowSecs: number
  ): Promise<{ allowed: boolean; retryAfterSecs: number }>;
  getWebhookEvent(eventHash: string): Promise<WebhookEventRecord | null>;
  claimWebhookEvent(
    eventHash: string,
    provider: string,
    eventType: string,
    nowIso: string,
    pendingLeaseSecs: number,
    nowMs: number
  ): Promise<"claimed" | "duplicate" | "in_progress">;
  finishWebhookEvent(
    eventHash: string,
    status: "completed" | "failed",
    provider: string,
    eventType: string,
    licenseId: string | null,
    nowIso: string
  ): Promise<void>;
}

export function createD1PortalStore(db: D1DatabaseLike): PortalDataStore {
  return {
    async getAccount<T>(email: string): Promise<VersionedRecord<T> | null> {
      const emailHash = await sha256Hex(email);
      const row = await db
        .prepare("SELECT data_json, version FROM accounts WHERE email_hash = ?1")
        .bind(emailHash)
        .first<{ data_json: string; version: number }>();
      if (!row) return null;
      return {
        data: JSON.parse(row.data_json) as T,
        version: Number(row.version),
      };
    },

    async saveAccount<T>(
      email: string,
      data: T,
      expectedVersion: number | null,
      nowIso: string
    ): Promise<{ ok: boolean; version: number }> {
      const emailHash = await sha256Hex(email);
      const serialized = JSON.stringify(data);
      if (expectedVersion === null) {
        const res = await db
          .prepare(
            "INSERT OR IGNORE INTO accounts (email_hash, email, data_json, version, updated_at) VALUES (?1, ?2, ?3, 1, ?4)"
          )
          .bind(emailHash, email, serialized, nowIso)
          .run();
        const inserted = (res.meta?.changes ?? 0) > 0;
        return { ok: inserted, version: 1 };
      }
      const nextVersion = expectedVersion + 1;
      const res = await db
        .prepare(
          "UPDATE accounts SET data_json = ?1, version = ?2, updated_at = ?3 WHERE email_hash = ?4 AND version = ?5"
        )
        .bind(serialized, nextVersion, nowIso, emailHash, expectedVersion)
        .run();
      const updated = (res.meta?.changes ?? 0) > 0;
      return { ok: updated, version: nextVersion };
    },

    async saveBackupJson(email: string, rawJson: string): Promise<void> {
      const emailHash = await sha256Hex(email);
      const chunks: string[] = [];
      for (let i = 0; i < rawJson.length; i += BACKUP_CHUNK_SIZE) {
        chunks.push(rawJson.slice(i, i + BACKUP_CHUNK_SIZE));
      }
      const stmts = [
        db.prepare("DELETE FROM backup_chunks WHERE email_hash = ?1").bind(emailHash),
        ...chunks.map((chunk, idx) =>
          db
            .prepare(
              "INSERT INTO backup_chunks (email_hash, chunk_index, chunk_data) VALUES (?1, ?2, ?3)"
            )
            .bind(emailHash, idx, chunk)
        ),
      ];
      await db.batch(stmts);
    },

    async loadBackupJson(email: string): Promise<string | null> {
      const emailHash = await sha256Hex(email);
      const res = await db
        .prepare(
          "SELECT chunk_data FROM backup_chunks WHERE email_hash = ?1 ORDER BY chunk_index ASC"
        )
        .bind(emailHash)
        .all<{ chunk_data: string }>();
      if (!res.results || res.results.length === 0) return null;
      return res.results.map((r) => r.chunk_data).join("");
    },

    async consumeRateLimit(
      bucketRaw: string,
      limit: number,
      windowSecs: number,
      nowSecs: number
    ): Promise<{ allowed: boolean; retryAfterSecs: number }> {
      const bucketHash = await sha256Hex(bucketRaw);
      const row = await db
        .prepare("SELECT window_start, count FROM rate_limits WHERE bucket_hash = ?1")
        .bind(bucketHash)
        .first<{ window_start: number; count: number }>();

      if (!row || nowSecs - Number(row.window_start) >= windowSecs) {
        await db
          .prepare(
            "INSERT INTO rate_limits (bucket_hash, window_start, count) VALUES (?1, ?2, 1) " +
              "ON CONFLICT(bucket_hash) DO UPDATE SET window_start = ?2, count = 1"
          )
          .bind(bucketHash, nowSecs)
          .run();
        return { allowed: true, retryAfterSecs: 0 };
      }

      const windowStart = Number(row.window_start);
      const currentCount = Number(row.count);
      if (currentCount >= limit) {
        return {
          allowed: false,
          retryAfterSecs: Math.max(1, windowSecs - (nowSecs - windowStart)),
        };
      }

      const updateRes = await db
        .prepare(
          "UPDATE rate_limits SET count = count + 1 WHERE bucket_hash = ?1 AND window_start = ?2 AND count < ?3"
        )
        .bind(bucketHash, windowStart, limit)
        .run();
      if ((updateRes.meta?.changes ?? 0) === 0) {
        return {
          allowed: false,
          retryAfterSecs: Math.max(1, windowSecs - (nowSecs - windowStart)),
        };
      }
      return { allowed: true, retryAfterSecs: 0 };
    },

    async getWebhookEvent(eventHash: string): Promise<WebhookEventRecord | null> {
      const row = await db
        .prepare(
          "SELECT status, provider, event_type, license_id, started_at, updated_at FROM webhook_events WHERE event_hash = ?1"
        )
        .bind(eventHash)
        .first<{
          status: "pending" | "completed" | "failed";
          provider: string;
          event_type: string;
          license_id: string | null;
          started_at: string;
          updated_at: string;
        }>();
      if (!row) return null;
      return {
        status: row.status,
        provider: row.provider,
        eventType: row.event_type,
        licenseId: row.license_id,
        startedAt: row.started_at,
        updatedAt: row.updated_at,
      };
    },

    async claimWebhookEvent(
      eventHash: string,
      provider: string,
      eventType: string,
      nowIso: string,
      pendingLeaseSecs: number,
      nowMs: number
    ): Promise<"claimed" | "duplicate" | "in_progress"> {
      const existing = await this.getWebhookEvent(eventHash);
      if (!existing) {
        const res = await db
          .prepare(
            "INSERT OR IGNORE INTO webhook_events (event_hash, status, provider, event_type, license_id, started_at, updated_at) " +
              "VALUES (?1, 'pending', ?2, ?3, NULL, ?4, ?4)"
          )
          .bind(eventHash, provider, eventType, nowIso)
          .run();
        return (res.meta?.changes ?? 0) > 0 ? "claimed" : "in_progress";
      }

      if (existing.status === "completed") return "duplicate";

      if (existing.status === "pending") {
        const startedMs = Date.parse(existing.startedAt);
        const ageSecs = Number.isFinite(startedMs)
          ? Math.floor((nowMs - startedMs) / 1000)
          : pendingLeaseSecs + 1;
        if (ageSecs < pendingLeaseSecs) {
          return "in_progress";
        }
      }

      const reclaimRes = await db
        .prepare(
          "UPDATE webhook_events SET status = 'pending', provider = ?1, event_type = ?2, started_at = ?3, updated_at = ?3 " +
            "WHERE event_hash = ?4 AND status = ?5 AND updated_at = ?6"
        )
        .bind(provider, eventType, nowIso, eventHash, existing.status, existing.updatedAt)
        .run();
      return (reclaimRes.meta?.changes ?? 0) > 0 ? "claimed" : "in_progress";
    },

    async finishWebhookEvent(
      eventHash: string,
      status: "completed" | "failed",
      provider: string,
      eventType: string,
      licenseId: string | null,
      nowIso: string
    ): Promise<void> {
      await db
        .prepare(
          "UPDATE webhook_events SET status = ?1, provider = ?2, event_type = ?3, license_id = ?4, updated_at = ?5 WHERE event_hash = ?6"
        )
        .bind(status, provider, eventType, licenseId, nowIso, eventHash)
        .run();
    },
  };
}
