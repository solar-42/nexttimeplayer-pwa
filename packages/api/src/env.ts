export interface RateLimitKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface ApiEnv {
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  TURNSTILE_SECRET?: string;
  RATE_LIMIT?: RateLimitKV;
}

export type AppBindings = { Bindings: ApiEnv };
