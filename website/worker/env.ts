export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<T[]>;
}

export interface FetcherLike {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: FetcherLike;
  DB: D1DatabaseLike;
  NODE_ENV?: string;
  PORTAL_SESSION_SECRET?: string;
  PORTAL_ALLOWED_ORIGINS?: string;
  REPLACER_ED25519_PRIVATE_KEY?: string;
  DODO_WEBHOOK_SECRET?: string;
  DODO_PRODUCT_LIFETIME_ID?: string;
  DODO_PRODUCT_YEARLY_ID?: string;
  LEMONSQUEEZY_WEBHOOK_SECRET?: string;
  LEMON_VARIANT_LIFETIME_ID?: string;
  LEMON_VARIANT_YEARLY_ID?: string;
  LEMON_VARIANT_TEAM_ID?: string;
  LICENSE_WEBHOOK_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}
