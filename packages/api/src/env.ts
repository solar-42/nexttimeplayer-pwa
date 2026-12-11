export interface RateLimitKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface ApiEnv {
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  TURNSTILE_SECRET?: string;
  RATE_LIMIT?: RateLimitKV;
  /** B站 元数据中转（家用 cloudflared 出口）；未配置时直连 B站。见 README《B站 家用中转》 */
  BILI_RELAY_BASE?: string;
  BILI_RELAY_KEY?: string;
}

export type AppBindings = { Bindings: ApiEnv };
